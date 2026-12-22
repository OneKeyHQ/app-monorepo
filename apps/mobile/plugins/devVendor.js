/* cspell:words codegen Codegen Srcs */
/* eslint-disable onekey/no-raw-error */
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const devVendorConfig = require('../dev-vendor.config');

const {
  REPO_ROOT,
  compareModuleKeys,
  getModuleIdDomain,
  loadRegistry,
} = require('./moduleIdRegistry');

const MANIFEST_NAME = 'manifest.json';
const SUPPORTED_PLATFORMS = new Set(['android', 'ios']);
const SUPPORTED_RUNTIME_TARGETS = new Set(['main', 'background']);
const DEV_SESSION_ID_PATTERN =
  /^wk-[0-9a-f]{12}-dev-[0-9a-f]{12}-[0-9a-f]{16}$/u;
const NATIVE_CONTRACT_SOURCE_EXTENSIONS = {
  android: new Set(['.c', '.cc', '.cpp', '.h', '.hpp', '.java', '.kt']),
  ios: new Set(['.c', '.cc', '.cpp', '.h', '.hpp', '.m', '.mm', '.swift']),
};
const SHELL_INPUT_BINARY_EXTENSIONS = new Set([
  '.aar',
  '.bin',
  '.dat',
  '.gif',
  '.gz',
  '.ico',
  '.icns',
  '.jar',
  '.jpeg',
  '.jpg',
  '.keystore',
  '.pdf',
  '.png',
  '.so',
  '.ttf',
  '.woff',
  '.woff2',
]);
const NATIVE_ABI_SOURCE_EXTENSIONS = new Set([
  '.c',
  '.cc',
  '.cpp',
  '.h',
  '.hpp',
  '.java',
  '.js',
  '.jsx',
  '.kt',
  '.m',
  '.mm',
  '.swift',
  '.ts',
  '.tsx',
]);
const NATIVE_ABI_EXCLUDED_DIRECTORIES = new Set([
  '.git',
  '__tests__',
  'build',
  'dist',
  'docs',
  'example',
  'examples',
  'generated',
  'lib',
  'node_modules',
  'prebuilds',
  'test',
  'tests',
  'vendor',
]);
const runtimeCache = new Map();

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function isDevVendorEnabled(env = process.env) {
  return env.ONEKEY_DEV_VENDOR === 'true';
}

function listDirectoryFiles(repoRoot, relativeDirectory) {
  const absoluteDirectory = path.resolve(repoRoot, relativeDirectory);
  if (!fs.existsSync(absoluteDirectory)) {
    return [];
  }
  const pending = [absoluteDirectory];
  const files = [];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolutePath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(absolutePath);
      } else if (entry.isFile()) {
        files.push(
          path.relative(repoRoot, absolutePath).split(path.sep).join('/'),
        );
      }
    }
  }
  return files.toSorted();
}

function compareStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function stableJsonValue(value) {
  if (Array.isArray(value)) return value.map(stableJsonValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([left], [right]) => compareStrings(left, right))
      .map(([key, child]) => [key, stableJsonValue(child)]),
  );
}

function stableJsonStringify(value) {
  return JSON.stringify(stableJsonValue(value));
}

const METRO_DEV_TOOL_DEPENDENCY_PATTERN =
  /^(?:@babel\/|babel-|@metro\/|metro(?:-|$)|@react-native\/|@expo\/|expo(?:-|$)|@tamagui\/|tamagui$|@rozenite\/|@lavamoat\/react-native-lockdown$|@storybook\/(?:react-native|addon-ondevice-)|hermes-compiler$|react-native-svg-transformer$|patch-package$)/u;

function unquoteYarnLockToken(rawToken) {
  const trimmed = rawToken.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  return trimmed;
}

function extractYarnPackageName(descriptor) {
  const clean = unquoteYarnLockToken(descriptor);
  const atIndex = clean.startsWith('@')
    ? clean.indexOf('@', 1)
    : clean.indexOf('@');
  return atIndex > 0 ? clean.slice(0, atIndex) : clean;
}

function splitYarnLockDescriptors(rawKey) {
  const descriptors = [];
  let buffer = '';
  let inQuotes = false;
  for (let index = 0; index < rawKey.length; index += 1) {
    const char = rawKey[index];
    if (char === '"' && rawKey[index - 1] !== '\\') {
      inQuotes = !inQuotes;
    }
    if (!inQuotes && char === ',' && rawKey[index + 1] === ' ') {
      descriptors.push(unquoteYarnLockToken(buffer));
      buffer = '';
      index += 1;
    } else {
      buffer += char;
    }
  }
  if (buffer.trim()) {
    descriptors.push(unquoteYarnLockToken(buffer));
  }
  return descriptors;
}

function parseYarnLockEntries(lockContent) {
  const entries = [];
  let current = null;
  let activeSection = null;

  for (const rawLine of lockContent.split(/\r?\n/u)) {
    if (rawLine && !rawLine.startsWith('#')) {
      if (!rawLine.startsWith(' ')) {
        if (rawLine.endsWith(':')) {
          const keyString = rawLine.slice(0, -1);
          if (keyString === '__metadata') {
            current = null;
            activeSection = null;
          } else {
            const descriptors = splitYarnLockDescriptors(keyString);
            current = {
              checksum: null,
              dependencies: [],
              descriptors,
              names: new Set(descriptors.map(extractYarnPackageName)),
              optionalDependencies: [],
              resolution: null,
              version: null,
            };
            entries.push(current);
            activeSection = null;
          }
        }
      } else if (current) {
        if (rawLine.startsWith('  ') && !rawLine.startsWith('    ')) {
          const match = rawLine.match(/^  ([a-zA-Z0-9_-]+):(.*)$/u);
          if (match) {
            const [, field, rest] = match;
            const value = rest.trim();
            if (!value) {
              activeSection = field;
            } else {
              activeSection = null;
              if (
                field === 'version' ||
                field === 'resolution' ||
                field === 'checksum'
              ) {
                current[field] = unquoteYarnLockToken(value);
                if (field === 'resolution') {
                  current.names.add(extractYarnPackageName(current.resolution));
                }
              }
            }
          }
        } else if (
          rawLine.startsWith('    ') &&
          (activeSection === 'dependencies' ||
            activeSection === 'optionalDependencies')
        ) {
          const colonIndex = rawLine.indexOf(':');
          if (colonIndex > 4) {
            const dependencyName = unquoteYarnLockToken(
              rawLine.slice(4, colonIndex),
            );
            const dependencyRange = unquoteYarnLockToken(
              rawLine.slice(colonIndex + 1),
            );
            if (dependencyName) {
              current[activeSection].push([dependencyName, dependencyRange]);
            }
          }
        }
      }
    }
  }
  return entries;
}

function expandYarnLockClosure(entries, seedNames) {
  const entriesByName = new Map();
  for (const entry of entries) {
    for (const name of entry.names) {
      let list = entriesByName.get(name);
      if (!list) {
        list = [];
        entriesByName.set(name, list);
      }
      list.push(entry);
    }
  }

  const visitedNames = new Set();
  const visitedEntries = new Set();
  const pending = [...seedNames];
  while (pending.length > 0) {
    const name = pending.pop();
    if (name && !visitedNames.has(name)) {
      visitedNames.add(name);
      for (const entry of entriesByName.get(name) || []) {
        if (!visitedEntries.has(entry)) {
          visitedEntries.add(entry);
          for (const [depName] of entry.dependencies) {
            if (!visitedNames.has(depName)) {
              pending.push(depName);
            }
          }
          for (const [depName] of entry.optionalDependencies) {
            if (!visitedNames.has(depName)) {
              pending.push(depName);
            }
          }
          for (const aliasName of entry.names) {
            if (!visitedNames.has(aliasName)) {
              pending.push(aliasName);
            }
          }
        }
      }
    }
  }

  return {
    entries: [...visitedEntries],
    names: visitedNames,
  };
}

function hashYarnLockEntries(entries) {
  const canonical = entries
    .map((entry) => ({
      checksum: entry.checksum,
      dependencies: [...entry.dependencies].toSorted(([left], [right]) =>
        compareStrings(left, right),
      ),
      descriptors: [...entry.descriptors].toSorted(compareStrings),
      optionalDependencies: [...entry.optionalDependencies].toSorted(
        ([left], [right]) => compareStrings(left, right),
      ),
      resolution: entry.resolution,
      version: entry.version,
    }))
    .toSorted((left, right) => {
      const leftKey = `${left.resolution || ''}\0${left.version || ''}\0${left.descriptors.join(',')}`;
      const rightKey = `${right.resolution || ''}\0${right.version || ''}\0${right.descriptors.join(',')}`;
      return compareStrings(leftKey, rightKey);
    });
  return sha256(stableJsonStringify(canonical));
}

function readPackageJson(relativePath, repoRoot) {
  const absolutePath = path.resolve(repoRoot, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(
      `[devVendor] Required manifest is missing: ${relativePath}`,
    );
  }
  return JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
}

function readYarnLockEntries(repoRoot = REPO_ROOT) {
  const lockPath = path.resolve(repoRoot, 'yarn.lock');
  if (!fs.existsSync(lockPath)) {
    throw new Error('[devVendor] Required lockfile is missing: yarn.lock');
  }
  return parseYarnLockEntries(fs.readFileSync(lockPath, 'utf8'));
}

function parsePatchPackageName(relativePath) {
  const baseName = path.posix.basename(relativePath);
  if (!baseName.endsWith('.patch')) {
    return undefined;
  }
  const stem = baseName.slice(0, -'.patch'.length);
  const parts = stem.split('+');
  const nameSegmentCount = parts[0]?.startsWith('@') ? 2 : 1;
  if (parts.length <= nameSegmentCount) {
    return undefined;
  }
  return parts.slice(0, nameSegmentCount).join('/');
}

function computeNativeShellYarnLockDigest(platform, repoRoot = REPO_ROOT) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`[devVendor] Unsupported native platform: ${platform}`);
  }
  const { selectNativeShellGraph } = require('./nativeShellYarnLock');
  const nativeByPlatform = devVendorConfig.nativeContractDependencies;
  const nativeNames = new Set([
    ...nativeByPlatform.shared,
    ...nativeByPlatform[platform],
  ]);
  const otherPlatform = platform === 'android' ? 'ios' : 'android';
  return sha256(
    stableJsonStringify(
      selectNativeShellGraph({
        lockContent: fs.readFileSync(
          path.resolve(repoRoot, 'yarn.lock'),
          'utf8',
        ),
        rootManifest: readPackageJson('package.json', repoRoot),
        mobileManifest: readPackageJson('apps/mobile/package.json', repoRoot),
        nativeNames,
        buildNames: devVendorConfig.nativeShellLockfileBuildSeeds,
        excludedRuntimeNames: new Set(
          nativeByPlatform[otherPlatform].filter(
            (name) => !nativeNames.has(name),
          ),
        ),
      }),
    ),
  );
}

function getMetroLockfileClosure(repoRoot = REPO_ROOT) {
  const seeds = new Set([
    ...devVendorConfig.nativeContractDependencies.shared,
    ...devVendorConfig.nativeContractDependencies.android,
    ...devVendorConfig.nativeContractDependencies.ios,
    ...devVendorConfig.nativeShellLockfileBuildSeeds,
    ...devVendorConfig.metroLockfileExtraSeeds,
  ]);

  const rootPackageJson = readPackageJson('package.json', repoRoot);
  for (const name of Object.keys(rootPackageJson.dependencies || {})) {
    if (!name.startsWith('@onekeyhq/')) {
      seeds.add(name);
    }
  }
  for (const name of Object.keys(rootPackageJson.devDependencies || {})) {
    if (METRO_DEV_TOOL_DEPENDENCY_PATTERN.test(name)) {
      seeds.add(name);
    }
  }
  for (const manifestPath of devVendorConfig.metroLockfileWorkspaceManifests) {
    const manifest = readPackageJson(manifestPath, repoRoot);
    for (const name of Object.keys(manifest.dependencies || {})) {
      if (!name.startsWith('@onekeyhq/')) {
        seeds.add(name);
      }
    }
    if (manifestPath === 'apps/mobile/package.json') {
      for (const name of Object.keys(manifest.devDependencies || {})) {
        if (METRO_DEV_TOOL_DEPENDENCY_PATTERN.test(name)) {
          seeds.add(name);
        }
      }
    }
  }
  return expandYarnLockClosure(readYarnLockEntries(repoRoot), seeds);
}

function getMetroPatchInputPaths(
  repoRoot = REPO_ROOT,
  closure = getMetroLockfileClosure(repoRoot),
) {
  return listDirectoryFiles(repoRoot, 'patches').filter((relativePath) => {
    if (!relativePath.endsWith('.patch')) {
      return false;
    }
    const packageName = parsePatchPackageName(relativePath);
    // Keep unparseable patch names conservatively so unknown patches cannot silently miss.
    return !packageName || closure.names.has(packageName);
  });
}

function getFingerprintInputPaths(
  repoRoot = REPO_ROOT,
  _registry = loadRegistry(),
  metroClosure,
) {
  const resolvedClosure = metroClosure || getMetroLockfileClosure(repoRoot);
  return [
    ...devVendorConfig.fingerprintFiles,
    ...devVendorConfig.fingerprintOptionalFiles.filter((relativePath) =>
      fs.existsSync(path.resolve(repoRoot, relativePath)),
    ),
    ...devVendorConfig.fingerprintDirectories.flatMap((relativeDirectory) =>
      listDirectoryFiles(repoRoot, relativeDirectory),
    ),
    ...getMetroPatchInputPaths(repoRoot, resolvedClosure),
  ].toSorted();
}

function listShellInputRepoFiles(repoRoot, inputScopes) {
  const result = spawnSync(
    'git',
    [
      '-C',
      repoRoot,
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      '--',
      ...inputScopes,
    ],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  if (result.status !== 0 || result.error) {
    throw new Error(
      `[devVendor] Unable to list shell inputs: ${result.stderr || result.error?.message || 'unknown error'}`,
    );
  }
  return [
    ...new Set(
      result.stdout
        .split('\0')
        .filter(
          (relativePath) =>
            relativePath && fs.existsSync(path.join(repoRoot, relativePath)),
        ),
    ),
  ].toSorted();
}

function isIgnoredShellInputFile(relativePath) {
  const baseName = path.posix.basename(relativePath);
  return (
    baseName.toLowerCase() === 'readme.md' || /\.test\.[^/]+$/iu.test(baseName)
  );
}

function isOtherPlatformNativePath(patchPath, platform) {
  return platform === 'android'
    ? /(?:^|\/)(?:apple|ios|React\/Fabric|ReactApple)(?:\/|$)|(?:^|\/)RCT[^/]+\.h$|\.(?:m|mm|podspec|swift)$/iu.test(
        patchPath,
      )
    : /(?:^|\/)android(?:\/|$)|\.(?:gradle|java|kt|kts)$/iu.test(patchPath);
}

function getNativePatchInputPaths(
  platform,
  repoRoot = REPO_ROOT,
  shellInputFiles = listShellInputRepoFiles(repoRoot, ['patches']),
) {
  const platformPathPattern =
    platform === 'android'
      ? /(?:^|\/)android(?:\/|$)|\.(?:gradle|java|kt|kts)$/iu
      : /(?:^|\/)(?:apple|ios)(?:\/|$)|\.(?:m|mm|podspec|swift)$/iu;
  const sharedNativePathPattern =
    /(?:^|\/)(?:common\/cpp|cpp)(?:\/|$)|\.(?:c|cc|cpp|h|hpp)$/iu;
  return shellInputFiles.filter((relativePath) => {
    if (!relativePath.startsWith('patches/')) return false;
    if (!relativePath.endsWith('.patch')) return false;
    const source = fs.readFileSync(
      path.resolve(repoRoot, relativePath),
      'utf8',
    );
    return source.split(/\r?\n/u).some((line) => {
      const match = line.match(/^diff --git a\/(.+) b\/(.+)$/u);
      return match
        ? [match[1], match[2]].some(
            (patchPath) =>
              platformPathPattern.test(patchPath) ||
              (!isOtherPlatformNativePath(patchPath, platform) &&
                sharedNativePathPattern.test(patchPath)),
          )
        : false;
    });
  });
}

function getNativeContractPatchInputPaths(platform, repoRoot, repoFiles) {
  const sourceExtensions = NATIVE_CONTRACT_SOURCE_EXTENSIONS[platform];
  const nativeBuildExtensions =
    platform === 'android'
      ? new Set(['.cmake', '.gradle', '.kts'])
      : new Set(['.podspec', '.xcconfig']);
  const nativeBuildFileNames =
    platform === 'android'
      ? new Set(['Android.mk', 'Application.mk', 'CMakeLists.txt'])
      : new Set(['Package.swift']);
  return repoFiles.filter((relativePath) => {
    if (!relativePath.startsWith('patches/')) return false;
    if (!relativePath.endsWith('.patch')) return false;
    const source = fs.readFileSync(
      path.resolve(repoRoot, relativePath),
      'utf8',
    );
    return source.split(/\r?\n/u).some((line) => {
      const match = line.match(/^diff --git a\/(.+) b\/(.+)$/u);
      return match
        ? [match[1], match[2]].some((patchPath) => {
            if (isOtherPlatformNativePath(patchPath, platform)) return false;
            const extension = path.extname(patchPath).toLowerCase();
            return (
              sourceExtensions.has(extension) ||
              nativeBuildExtensions.has(extension) ||
              nativeBuildFileNames.has(path.basename(patchPath))
            );
          })
        : false;
    });
  });
}

function getAppNativeContractInputPaths(platform, repoRoot = REPO_ROOT) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`[devVendor] Unsupported native platform: ${platform}`);
  }
  const inputDirectories = [
    ...devVendorConfig.nativeContractDirectories.shared,
    ...devVendorConfig.nativeContractDirectories[platform],
  ];
  const configuredFiles = [
    ...devVendorConfig.nativeContractFiles.shared,
    ...devVendorConfig.nativeContractFiles[platform],
  ];
  const sourceExtensions = NATIVE_CONTRACT_SOURCE_EXTENSIONS[platform];
  const configuredNativeSources = configuredFiles.filter((relativePath) =>
    sourceExtensions.has(path.extname(relativePath).toLowerCase()),
  );
  const directoryPrefixes = inputDirectories.map(
    (relativeDirectory) => `${relativeDirectory}/`,
  );
  const repoFiles = listShellInputRepoFiles(repoRoot, [
    ...inputDirectories,
    ...configuredNativeSources,
    'patches',
  ]);
  const nativeSources = repoFiles.filter(
    (relativePath) =>
      directoryPrefixes.some((directoryPrefix) =>
        relativePath.startsWith(directoryPrefix),
      ) && sourceExtensions.has(path.extname(relativePath).toLowerCase()),
  );
  return [
    ...new Set([
      ...configuredNativeSources,
      ...nativeSources,
      ...getNativeContractPatchInputPaths(platform, repoRoot, repoFiles),
    ]),
  ].toSorted();
}

function getNativeContractInputPaths(platform, repoRoot = REPO_ROOT) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`[devVendor] Unsupported native platform: ${platform}`);
  }
  return [
    ...new Set([
      ...devVendorConfig.nativeContractFiles.shared,
      ...devVendorConfig.nativeContractFiles[platform],
      ...getAppNativeContractInputPaths(platform, repoRoot),
    ]),
  ].toSorted();
}

function getShellInputPaths(platform, repoRoot = REPO_ROOT) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`[devVendor] Unsupported native platform: ${platform}`);
  }
  const ignoredDirectories = devVendorConfig.shellInputIgnoredDirectories.map(
    (relativeDirectory) => `${relativeDirectory}/`,
  );
  const inputDirectories = [
    ...devVendorConfig.shellInputDirectories.shared,
    ...devVendorConfig.shellInputDirectories[platform],
  ];
  const directoryPrefixes = inputDirectories.map(
    (relativeDirectory) => `${relativeDirectory}/`,
  );
  const configuredFiles = [
    ...devVendorConfig.shellInputFiles.shared,
    ...devVendorConfig.shellInputFiles[platform],
  ];
  const shellInputFiles = listShellInputRepoFiles(repoRoot, [
    ...inputDirectories,
    ...configuredFiles,
    'patches',
  ]);
  const shellInputFileSet = new Set(shellInputFiles);
  const excludedConfiguredFile = configuredFiles.find(
    (relativePath) => !shellInputFileSet.has(relativePath),
  );
  if (excludedConfiguredFile) {
    throw new Error(
      `[devVendor] Configured shell input is missing or excluded: ${excludedConfiguredFile}`,
    );
  }
  const directoryFiles = shellInputFiles
    .filter((relativePath) =>
      directoryPrefixes.some((directoryPrefix) =>
        relativePath.startsWith(directoryPrefix),
      ),
    )
    .filter(
      (relativePath) =>
        !isIgnoredShellInputFile(relativePath) &&
        !ignoredDirectories.some((ignoredDirectory) =>
          relativePath.startsWith(ignoredDirectory),
        ),
    );
  return [
    ...new Set([
      ...configuredFiles,
      ...directoryFiles,
      ...getNativePatchInputPaths(platform, repoRoot, shellInputFiles),
    ]),
  ].toSorted();
}

function readKeyValueProperties(filePath) {
  return Object.fromEntries(
    fs
      .readFileSync(filePath, 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && line.includes('='))
      .map((line) => {
        const separator = line.indexOf('=');
        return [
          line.slice(0, separator).trim(),
          line.slice(separator + 1).trim(),
        ];
      }),
  );
}

function readCocoaPodsLockScalar(rawValue) {
  const value = rawValue.trim();
  if (value.startsWith('"')) {
    const parsed = JSON.parse(value);
    if (typeof parsed !== 'string') {
      throw new Error('[devVendor] Invalid CocoaPods lock resolution.');
    }
    return parsed;
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replaceAll("''", "'");
  }
  return value;
}

function getCocoaPodsLockSections(source) {
  const sections = new Map();
  let activeSection;
  for (const line of source.split(/\r?\n/u)) {
    const section = line.match(/^([A-Z][A-Z ]+):$/u);
    if (section) {
      activeSection = section[1];
      sections.set(activeSection, []);
    } else if (activeSection && line.startsWith(' ')) {
      sections.get(activeSection).push(line);
    } else if (line.trim()) {
      activeSection = undefined;
    }
  }
  return sections;
}

function assertIosNativeDependenciesLinked(dependencyNames, repoRoot) {
  const sections = getCocoaPodsLockSections(
    fs.readFileSync(
      path.join(repoRoot, 'apps/mobile/ios/Podfile.lock'),
      'utf8',
    ),
  );
  const dependencyLines = sections.get('DEPENDENCIES');
  if (!dependencyLines) {
    throw new Error('[devVendor] Invalid CocoaPods lock resolution.');
  }
  const dependencyNameSet = new Set(dependencyNames);
  const linkedPackages = new Set();
  for (const line of dependencyLines) {
    if (!line.startsWith('  - ')) {
      throw new Error('[devVendor] Invalid CocoaPods lock resolution.');
    }
    const dependency = readCocoaPodsLockScalar(line.slice(4));
    const packageMatch = dependency.match(
      /node_modules\/((?:@[^/`]+\/)?[^/`]+)/u,
    );
    if (packageMatch && dependencyNameSet.has(packageMatch[1])) {
      linkedPackages.add(packageMatch[1]);
    }
  }
  const missingPackage = dependencyNames.find(
    (name) => name !== 'hermes-compiler' && !linkedPackages.has(name),
  );
  if (missingPackage) {
    throw new Error(
      `[devVendor] Native ABI dependency is missing from Podfile.lock: ${missingPackage}`,
    );
  }
}

function getInstalledPackageRoot(packageName, repoRoot) {
  const searchPaths = [path.join(repoRoot, 'apps/mobile'), repoRoot];
  try {
    return path.dirname(
      require.resolve(`${packageName}/package.json`, { paths: searchPaths }),
    );
  } catch (error) {
    // A package whose "exports" leaves out package.json still has it on disk.
    const installedRoot = searchPaths
      .map((searchPath) => path.join(searchPath, 'node_modules', packageName))
      .find((packageRoot) =>
        fs.existsSync(path.join(packageRoot, 'package.json')),
      );
    if (installedRoot) {
      return installedRoot;
    }
    throw new Error(
      `[devVendor] Install dependencies before resolving the native ABI: ${packageName}`,
      { cause: error },
    );
  }
}

function listAbsoluteFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  const pending = [directory];
  const files = [];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const excludedDirectory =
        entry.isDirectory() &&
        NATIVE_ABI_EXCLUDED_DIRECTORIES.has(entry.name) &&
        (!['build', 'dist', 'lib'].includes(entry.name) ||
          current === directory);
      const absolutePath = path.join(current, entry.name);
      if (entry.isDirectory() && !excludedDirectory) {
        pending.push(absolutePath);
      } else if (entry.isFile()) {
        files.push(absolutePath);
      }
    }
  }
  return files.toSorted(compareStrings);
}

function isFileForPlatform(filePath, platform) {
  const normalized = filePath.split(path.sep).join('/').toLowerCase();
  if (platform === 'android') {
    return !/(?:^|\/)(?:apple|ios)(?:\/|$)|\.ios\.[^/]+$/u.test(normalized);
  }
  return !/(?:^|\/)android(?:\/|$)|\.android\.[^/]+$/u.test(normalized);
}

function getPackageSourceFiles(packageRoot, platform) {
  const sourceRoots = ['android/src', 'apple', 'binding', 'ios', 'js', 'src']
    .map((relativePath) => path.join(packageRoot, relativePath))
    .filter((absolutePath) => fs.existsSync(absolutePath));
  const rootFiles = fs
    .readdirSync(packageRoot, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(packageRoot, entry.name));
  return [...new Set([...rootFiles, ...sourceRoots.flatMap(listAbsoluteFiles)])]
    .filter(
      (filePath) =>
        NATIVE_ABI_SOURCE_EXTENSIONS.has(
          path.extname(filePath).toLowerCase(),
        ) && isFileForPlatform(path.relative(packageRoot, filePath), platform),
    )
    .toSorted(compareStrings);
}

function getCodegenConfigurations(packageJson) {
  if (!packageJson.codegenConfig) return [];
  return packageJson.codegenConfig.libraries || [packageJson.codegenConfig];
}

function getCodegenAbiDescriptor({ packageJson, packageRoot, platform }) {
  const {
    combineSchemas,
  } = require('@react-native/codegen/lib/cli/combine/combine-js-to-schema.js');
  const {
    filterJSFile,
  } = require('@react-native/codegen/lib/cli/combine/combine-utils.js');
  return getCodegenConfigurations(packageJson).map((config) => {
    const sourceRoot = path.resolve(packageRoot, config.jsSrcsDir || '.');
    if (!fs.existsSync(sourceRoot)) {
      throw new Error(
        `[devVendor] Native codegen source directory is missing: ${packageJson.name}/${config.jsSrcsDir}`,
      );
    }
    const sourceFiles = listAbsoluteFiles(sourceRoot).filter((filePath) => {
      if (!/\.(?:js|ts|tsx)$/u.test(filePath)) return false;
      if (!filterJSFile(filePath, platform, null)) return false;
      const source = fs.readFileSync(filePath, 'utf8');
      return (
        /\bextends\s+TurboModule\b/u.test(source) ||
        /\bcodegenNativeComponent\s*</u.test(source)
      );
    });
    const schema = combineSchemas(sourceFiles, config.name);
    return {
      name: config.name,
      schemaDigest: sha256(stableJsonStringify(schema)),
      type: config.type,
    };
  });
}

function canonicalAstDigest(filePath) {
  const parser = require('@babel/parser');
  const source = fs.readFileSync(filePath, 'utf8');
  const commonPlugins = [
    'classProperties',
    'decorators-legacy',
    'dynamicImport',
    'importMeta',
    'jsx',
    'topLevelAwait',
  ];
  let ast;
  try {
    ast = parser.parse(source, {
      plugins: [...commonPlugins, 'typescript'],
      sourceType: 'unambiguous',
    });
  } catch {
    ast = parser.parse(source, {
      plugins: [...commonPlugins, 'flow', 'flowComments'],
      sourceType: 'unambiguous',
    });
  }
  const stripMetadata = (value) => {
    if (Array.isArray(value)) return value.map(stripMetadata);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([key]) =>
            ![
              'comments',
              'end',
              'errors',
              'extra',
              'leadingComments',
              'loc',
              'start',
              'tokens',
              'trailingComments',
            ].includes(key),
        )
        .map(([key, child]) => [key, stripMetadata(child)]),
    );
  };
  return sha256(stableJsonStringify(stripMetadata(ast.program)));
}

function extractMacroBodies(source, macroName) {
  const bodies = [];
  const marker = `${macroName}(`;
  let offset = 0;
  while ((offset = source.indexOf(marker, offset)) >= 0) {
    let depth = 1;
    let cursor = offset + marker.length;
    let quote;
    for (; cursor < source.length && depth > 0; cursor += 1) {
      const character = source[cursor];
      if (quote) {
        if (character === '\\') cursor += 1;
        else if (character === quote) quote = undefined;
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '(') {
        depth += 1;
      } else if (character === ')') {
        depth -= 1;
      }
    }
    if (depth === 0) {
      bodies.push(source.slice(offset + marker.length, cursor - 1));
      offset = cursor;
    } else {
      break;
    }
  }
  return bodies;
}

function stripNativeSignatureComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, ' ')
    .replace(/\/\/[^\n\r]*/gu, ' ');
}

function normalizeNativeSignatureToken(source) {
  return stripNativeSignatureComments(source)
    .replace(/\s+/gu, ' ')
    .replace(/\s*([,[\]<>*&?])\s*/gu, '$1')
    .trim();
}

function findMatchingDelimiter(source, openOffset, open, close) {
  let depth = 0;
  for (let offset = openOffset; offset < source.length; offset += 1) {
    if (source[offset] === open) depth += 1;
    if (source[offset] === close) {
      depth -= 1;
      if (depth === 0) return offset;
    }
  }
  return -1;
}

function findTopLevelCharacter(source, expected) {
  const closing = new Map([
    ['(', ')'],
    ['[', ']'],
    ['{', '}'],
    ['<', '>'],
  ]);
  const stack = [];
  for (let offset = 0; offset < source.length; offset += 1) {
    const character = source[offset];
    if (closing.has(character)) {
      stack.push(closing.get(character));
    } else if (stack.at(-1) === character) {
      stack.pop();
    } else if (character === expected && stack.length === 0) {
      return offset;
    }
  }
  return -1;
}

function splitTopLevel(source, delimiter) {
  const parts = [];
  let offset = 0;
  let remaining = source;
  while (remaining) {
    const delimiterOffset = findTopLevelCharacter(remaining, delimiter);
    if (delimiterOffset < 0) break;
    parts.push(source.slice(offset, offset + delimiterOffset));
    offset += delimiterOffset + 1;
    remaining = source.slice(offset);
  }
  parts.push(source.slice(offset));
  return parts;
}

function canonicalizeIosBridgeMethod(macroName, inputBody) {
  const body = stripNativeSignatureComments(inputBody).trim();
  let signature = body;
  let exportedName;
  if (macroName === 'RCT_REMAP_METHOD') {
    const commaOffset = findTopLevelCharacter(body, ',');
    if (commaOffset < 0) return normalizeNativeSignatureToken(body);
    exportedName = normalizeNativeSignatureToken(body.slice(0, commaOffset));
    signature = body.slice(commaOffset + 1);
  } else {
    exportedName = signature.match(/^([A-Za-z_$][\w$]*)/u)?.[1];
  }
  if (!exportedName) return normalizeNativeSignatureToken(body);

  const parameters = [];
  const selectorPattern = /([A-Za-z_$][\w$]*)\s*:\s*\(/gu;
  let match;
  while ((match = selectorPattern.exec(signature))) {
    const openOffset = signature.indexOf('(', match.index);
    const closeOffset = findMatchingDelimiter(signature, openOffset, '(', ')');
    if (closeOffset < 0) return normalizeNativeSignatureToken(body);
    parameters.push(
      `${match[1]}:${normalizeNativeSignatureToken(
        signature.slice(openOffset + 1, closeOffset),
      )}`,
    );
    selectorPattern.lastIndex = closeOffset + 1;
  }
  return `${exportedName}(${parameters.join(',')})`;
}

function canonicalizeAndroidParameter(inputParameter) {
  let parameter = stripNativeSignatureComments(inputParameter)
    .replace(/@[A-Za-z_$][\w$.]*(?:\([^)]*\))?\s*/gu, '')
    .trim();
  const defaultOffset = findTopLevelCharacter(parameter, '=');
  if (defaultOffset >= 0) parameter = parameter.slice(0, defaultOffset).trim();
  const kotlinTypeOffset = findTopLevelCharacter(parameter, ':');
  if (kotlinTypeOffset >= 0) {
    return normalizeNativeSignatureToken(parameter.slice(kotlinTypeOffset + 1));
  }
  parameter = parameter.replace(
    /^(?:(?:final|vararg|crossinline|noinline)\s+)+/gu,
    '',
  );
  const javaParameter = parameter.match(
    /^(.*?)\s+[A-Za-z_$][\w$]*(\s*(?:\[\s*\])*)$/u,
  );
  if (!javaParameter) return normalizeNativeSignatureToken(parameter);
  return normalizeNativeSignatureToken(
    `${javaParameter[1]}${javaParameter[2] || ''}`,
  );
}

function extractNativeBridgeSymbols(source) {
  const symbols = new Set();
  const addMatches = (label, pattern) => {
    for (const match of source.matchAll(pattern)) {
      const name = match.slice(1).find(Boolean);
      if (name) symbols.add(`${label}:${name}`);
    }
  };
  addMatches(
    'js-module',
    /\bNativeModules(?:\.([A-Za-z_$][\w$]*)|\[['"]([^'"]+)['"]\])/gu,
  );
  addMatches(
    'js-native',
    /\b(?:createHybridObject|getHybridObjectConstructor|requireNativeComponent|requireNativeModule|requireNativeViewManager)\s*(?:<[^;()]*>)?\s*\(\s*['"]([^'"]+)['"]/gu,
  );
  addMatches(
    'jsi-property',
    /\b(?:PropNameID::forAscii|setProperty)\s*\([^,]+,\s*['"]([^'"]+)['"]/gu,
  );
  addMatches(
    'android-module',
    /\bgetName\s*\(\s*\)\s*(?:const\s*)?(?:override\s*)?(?:final\s*)?(?:->\s*[^{]+)?\{[\s\S]{0,300}?\breturn\s+['"]([^'"]+)['"]/gu,
  );
  addMatches(
    'android-module',
    /\b(?:const\s+val|static\s+final\s+String)\s+NAME\s*=\s*['"]([^'"]+)['"]/gu,
  );
  addMatches('expo-module', /\bName\s*\(\s*['"]([^'"]+)['"]\s*\)/gu);
  addMatches(
    'expo-member',
    /\b(?:AsyncFunction|Events|Function|Prop|Property)\s*\(\s*['"]([^'"]+)['"]/gu,
  );
  for (const macroName of ['RCT_EXPORT_MODULE', 'RCT_EXTERN_MODULE']) {
    for (const body of extractMacroBodies(source, macroName)) {
      const name = body.trim().split(/[\s,]/u, 1)[0];
      if (name) symbols.add(`ios-module:${name}`);
    }
  }
  for (const macroName of [
    'RCT_EXPORT_METHOD',
    'RCT_EXTERN_METHOD',
    'RCT_REMAP_METHOD',
  ]) {
    for (const body of extractMacroBodies(source, macroName)) {
      symbols.add(`ios-method:${canonicalizeIosBridgeMethod(macroName, body)}`);
    }
  }
  for (const match of source.matchAll(
    /@ReactMethod(?:\(([^)]*)\))?[\s\S]{0,300}?(?:\bfun\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)(?:\s*:\s*([^={\n\r]+))?|\b([A-Za-z_$][\w$.]*(?:\s*<[^;{}()]*>)?(?:\s*\[\s*\])*)\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\))/gu,
  )) {
    const name = match[2] || match[6];
    const parameterSource = match[3] ?? match[7] ?? '';
    const parameters = parameterSource.trim()
      ? splitTopLevel(parameterSource, ',').map(canonicalizeAndroidParameter)
      : [];
    const returnType = normalizeNativeSignatureToken(
      match[2] ? match[4] || 'Unit' : match[5],
    );
    const options = match[1]
      ? `;options=${normalizeNativeSignatureToken(match[1])}`
      : '';
    symbols.add(
      `android-method:${name}(${parameters.join(',')})->${returnType}${options}`,
    );
  }
  return [...symbols].toSorted(compareStrings);
}

function getExpoModuleTopology(packageRoot, platform) {
  const configPath = path.join(packageRoot, 'expo-module.config.json');
  if (!fs.existsSync(configPath)) return null;
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const platformKeys = platform === 'ios' ? ['apple', 'ios'] : ['android'];
  const selectTopology = (value = {}) =>
    Object.fromEntries(
      [
        'appDelegateSubscribers',
        'gradlePlugins',
        'modules',
        'reactDelegateHandlers',
        'services',
      ]
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, value[key]]),
    );
  return Object.fromEntries(
    platformKeys
      .filter((key) => config[key])
      .map((key) => [key, selectTopology(config[key])]),
  );
}

function getNativePackageAbiInputs(packageName, platform, repoRoot) {
  const packageRoot = getInstalledPackageRoot(packageName, repoRoot);
  const packageJsonPath = path.join(packageRoot, 'package.json');
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  const sourceFiles = getPackageSourceFiles(packageRoot, platform);
  const nitroConfigPath = path.join(packageRoot, 'nitro.json');
  const nitroSpecFiles = sourceFiles.filter((filePath) =>
    /\.nitro\.(?:ts|tsx)$/u.test(filePath),
  );
  const markerPattern =
    /NativeModules|TurboModule|codegenNative|createHybridObject|requireNative|RCT_(?:EXPORT|EXTERN|REMAP)|@ReactMethod|ModuleDefinition|PropNameID::forAscii|\.setProperty\s*\(/u;
  const bridgeFiles = sourceFiles.filter((filePath) => {
    const stat = fs.statSync(filePath);
    return (
      stat.size <= 8 * 1024 * 1024 &&
      markerPattern.test(fs.readFileSync(filePath, 'utf8'))
    );
  });
  return {
    bridgeFiles,
    expoConfigPath: fs.existsSync(
      path.join(packageRoot, 'expo-module.config.json'),
    )
      ? path.join(packageRoot, 'expo-module.config.json')
      : undefined,
    nitroConfigPath: fs.existsSync(nitroConfigPath)
      ? nitroConfigPath
      : undefined,
    nitroSpecFiles,
    packageJson,
    packageJsonPath,
    packageRoot,
  };
}

function getNativePackageAbiInputPaths(
  packageName,
  platform,
  repoRoot = REPO_ROOT,
) {
  const inputs = getNativePackageAbiInputs(packageName, platform, repoRoot);
  const hermesCompilerPath =
    packageName === 'hermes-compiler'
      ? getHermesCompilerExecutable(inputs.packageRoot)
      : undefined;
  return [
    inputs.packageJsonPath,
    inputs.expoConfigPath,
    hermesCompilerPath,
    inputs.nitroConfigPath,
    ...inputs.nitroSpecFiles,
    ...inputs.bridgeFiles,
  ]
    .filter(Boolean)
    .map((absolutePath) =>
      path.relative(repoRoot, absolutePath).split(path.sep).join('/'),
    )
    .toSorted(compareStrings);
}

function getNativePackageAbiDescriptor(packageName, platform, repoRoot) {
  const inputs = getNativePackageAbiInputs(packageName, platform, repoRoot);
  const nitroConfig = inputs.nitroConfigPath
    ? JSON.parse(fs.readFileSync(inputs.nitroConfigPath, 'utf8'))
    : undefined;
  const nitroTopology = nitroConfig
    ? {
        autolinking: nitroConfig.autolinking,
        cxxNamespace: nitroConfig.cxxNamespace,
        platform: nitroConfig[platform],
      }
    : null;
  return {
    bridgeSymbols: [
      ...new Set(
        inputs.bridgeFiles.flatMap((filePath) =>
          extractNativeBridgeSymbols(fs.readFileSync(filePath, 'utf8')),
        ),
      ),
    ].toSorted(compareStrings),
    codegen: getCodegenAbiDescriptor({
      packageJson: inputs.packageJson,
      packageRoot: inputs.packageRoot,
      platform,
    }),
    expo: getExpoModuleTopology(inputs.packageRoot, platform),
    name: packageName,
    nitro: nitroTopology,
    nitroSpecDigests: inputs.nitroSpecFiles
      .map(canonicalAstDigest)
      .toSorted(compareStrings),
  };
}

function getHermesCompilerExecutable(packageRoot) {
  let platformDirectory = 'linux64-bin';
  if (process.platform === 'win32') platformDirectory = 'win64-bin';
  if (process.platform === 'darwin') platformDirectory = 'osx-bin';
  return path.join(
    packageRoot,
    'hermesc',
    platformDirectory,
    process.platform === 'win32' ? 'hermesc.exe' : 'hermesc',
  );
}

function getHermesBytecodeVersion(repoRoot) {
  const packageRoot = getInstalledPackageRoot('hermes-compiler', repoRoot);
  const executable = getHermesCompilerExecutable(packageRoot);
  const result = spawnSync(executable, ['-version'], { encoding: 'utf8' });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const match = output.match(/HBC bytecode version:\s*(\d+)/u);
  if (result.status !== 0 || result.error || !match) {
    throw new Error(
      `[devVendor] Unable to read the Hermes bytecode ABI: ${result.stderr || result.error?.message || 'unknown error'}`,
    );
  }
  return Number(match[1]);
}

function getAppNativeAbiDescriptor(platform, repoRoot) {
  const sourceExtensions = NATIVE_CONTRACT_SOURCE_EXTENSIONS[platform];
  const files = getAppNativeContractInputPaths(platform, repoRoot).filter(
    (relativePath) =>
      sourceExtensions.has(path.extname(relativePath).toLowerCase()),
  );
  return {
    bridgeSymbols: [
      ...new Set(
        files.flatMap((relativePath) =>
          extractNativeBridgeSymbols(
            fs.readFileSync(path.join(repoRoot, relativePath), 'utf8'),
          ),
        ),
      ),
    ].toSorted(compareStrings),
  };
}

function getNativeContractDescriptor(platform, repoRoot = REPO_ROOT) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`[devVendor] Unsupported native platform: ${platform}`);
  }
  let dependencyNames = [
    ...devVendorConfig.nativeContractDependencies.shared,
    ...devVendorConfig.nativeContractDependencies[platform],
  ].toSorted();
  if (platform === 'ios' && process.env.ONEKEY_MAC_CATALYST === '1') {
    const { dependencies } = require(
      path.join(repoRoot, 'apps/mobile/react-native.config.js'),
    );
    dependencyNames = dependencyNames.filter(
      (name) => dependencies[name]?.platforms?.ios !== null,
    );
  }
  let engine;
  if (platform === 'android') {
    const properties = readKeyValueProperties(
      path.join(repoRoot, 'apps/mobile/android/gradle.properties'),
    );
    engine = {
      hermes: properties.hermesEnabled,
      newArchitecture: properties.newArchEnabled,
    };
  } else {
    const properties = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, 'apps/mobile/ios/Podfile.properties.json'),
        'utf8',
      ),
    );
    engine = {
      hermes: properties['expo.jsEngine'],
      newArchitecture: properties['expo.newArchEnabled'],
    };
  }
  if (!engine.hermes || !engine.newArchitecture) {
    throw new Error('[devVendor] Native engine ABI configuration is missing.');
  }
  if (platform === 'ios') {
    assertIosNativeDependenciesLinked(dependencyNames, repoRoot);
  }
  return {
    app: getAppNativeAbiDescriptor(platform, repoRoot),
    iconResources: hashRepoFiles(
      listShellInputRepoFiles(
        repoRoot,
        devVendorConfig.nativeIconResourceDirectories,
      ).filter((relativePath) => !isIgnoredShellInputFile(relativePath)),
      repoRoot,
    ),
    dependencies: dependencyNames.map((name) =>
      getNativePackageAbiDescriptor(name, platform, repoRoot),
    ),
    engine,
    hermesBytecodeVersion: getHermesBytecodeVersion(repoRoot),
    loaderProtocolVersion: devVendorConfig.NATIVE_LOADER_PROTOCOL_VERSION,
    platform,
    vendorSchemaVersion: devVendorConfig.SCHEMA_VERSION,
    vendorStrategyVersion: devVendorConfig.STRATEGY_VERSION,
  };
}

function hashRepoFiles(relativePaths, repoRoot = REPO_ROOT) {
  const hash = crypto.createHash('sha256');
  for (const relativePath of relativePaths) {
    const absolutePath = path.resolve(repoRoot, relativePath);
    if (!fs.existsSync(absolutePath)) {
      throw new Error(
        `[devVendor] Fingerprint input is missing: ${relativePath}`,
      );
    }
    hash.update(relativePath);
    hash.update('\0');
    hash.update(
      Buffer.from(
        fs
          .readFileSync(absolutePath)
          .toString('latin1')
          .replaceAll('\r\n', '\n'),
        'latin1',
      ),
    );
    hash.update('\0');
  }
  return hash.digest('hex');
}

function normalizeShellInputContent(relativePath, content) {
  if (
    SHELL_INPUT_BINARY_EXTENSIONS.has(path.extname(relativePath)) ||
    content.includes(0)
  ) {
    return content;
  }
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(content);
    return Buffer.from(source.replaceAll('\r\n', '\n'));
  } catch {
    return content;
  }
}

function hashShellInputFiles(relativePaths, repoRoot = REPO_ROOT) {
  const hash = crypto.createHash('sha256');
  for (const relativePath of relativePaths) {
    const absolutePath = path.resolve(repoRoot, relativePath);
    if (!fs.existsSync(absolutePath)) {
      throw new Error(`[devVendor] Shell input is missing: ${relativePath}`);
    }
    hash.update(relativePath);
    hash.update('\0');
    hash.update(
      normalizeShellInputContent(relativePath, fs.readFileSync(absolutePath)),
    );
    hash.update('\0');
  }
  return hash.digest('hex');
}

function computeRegistryInputsDigest(registry = loadRegistry()) {
  const selectRelevantEntries = (entries) =>
    Object.entries(entries)
      .filter(([moduleKey]) =>
        ['nodeModules', 'virtual'].includes(getModuleIdDomain(moduleKey)),
      )
      .toSorted(([first], [second]) => compareModuleKeys(first, second));

  return sha256(
    JSON.stringify({
      allocationVersion: registry.allocationVersion,
      modules: selectRelevantEntries(registry.modules),
      ranges: registry.ranges,
      registryEpoch: registry.registryEpoch,
      tombstones: selectRelevantEntries(registry.tombstones),
    }),
  );
}

function computeConfigInputsDigest(
  repoRoot = REPO_ROOT,
  env = process.env,
  registry = loadRegistry(),
) {
  const metroClosure = getMetroLockfileClosure(repoRoot);
  return sha256(
    stableJsonStringify({
      files: hashRepoFiles(
        getFingerprintInputPaths(repoRoot, registry, metroClosure),
        repoRoot,
      ),
      registry: computeRegistryInputsDigest(registry),
      transformationEnvironment:
        devVendorConfig.getTransformationEnvironment(env),
      yarnLock: hashYarnLockEntries(metroClosure.entries),
    }),
  );
}

function computeNativeContractKey(platform, repoRoot = REPO_ROOT) {
  const descriptor = getNativeContractDescriptor(platform, repoRoot);
  return sha256(
    [
      `onekey-native-dev-shell-contract-v${devVendorConfig.NATIVE_CONTRACT_VERSION}`,
      `platform=${descriptor.platform}`,
      `loader-protocol=${descriptor.loaderProtocolVersion}`,
      `vendor-schema=${descriptor.vendorSchemaVersion}`,
      `vendor-strategy=${descriptor.vendorStrategyVersion}`,
      `engine.hermes=${descriptor.engine.hermes}`,
      `engine.new-architecture=${descriptor.engine.newArchitecture}`,
      `hermes-bytecode-version=${String(descriptor.hermesBytecodeVersion)}`,
      `app=${stableJsonStringify(descriptor.app)}`,
      `icon-resources=${descriptor.iconResources}`,
      ...descriptor.dependencies.map(stableJsonStringify),
    ].join('\0'),
  );
}

function computeShellCompatibilityKey({ nativeContractKey, platform }) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`[devVendor] Unsupported native platform: ${platform}`);
  }
  if (!/^[0-9a-f]{64}$/u.test(nativeContractKey || '')) {
    throw new Error('[devVendor] Invalid native contract key.');
  }
  const architecture = platform === 'android' ? 'arm64-v8a' : 'arm64';
  return sha256(
    [
      'onekey-mobile-dev-shell-compatibility-v3',
      `platform=${platform}`,
      `architecture=${architecture}`,
      `native-contract=${nativeContractKey}`,
      '',
    ].join('\0'),
  );
}

function computeShellInputKey({
  nativeContractKey,
  nativeBuildDigest,
  platform,
}) {
  if (
    nativeBuildDigest !== undefined &&
    !/^[0-9a-f]{64}$/u.test(nativeBuildDigest)
  ) {
    throw new Error('[devVendor] Invalid native build digest.');
  }
  const shellCompatibilityKey = computeShellCompatibilityKey({
    nativeContractKey,
    platform,
  });
  return sha256(
    [
      'onekey-mobile-dev-shell-input-v3',
      `compatibility=${shellCompatibilityKey}`,
      ...(devVendorConfig.SHELL_BUILD_RULES_VERSION > 1
        ? [`build-rules=${String(devVendorConfig.SHELL_BUILD_RULES_VERSION)}`]
        : []),
      // Rebuild the exact iOS artifact when packaging requirements change without an ABI change.
      ...(platform === 'ios' ? ['simulator-signing=1'] : []),
      ...(nativeBuildDigest ? [`native-build=${nativeBuildDigest}`] : []),
      '',
    ].join('\0'),
  );
}

function computeReleaseCompatibilityKey(
  repoRoot = REPO_ROOT,
  env = process.env,
  registry = loadRegistry(),
) {
  return sha256(
    JSON.stringify({
      configInputsDigest: computeConfigInputsDigest(repoRoot, env, registry),
      nativeContractKeys: Object.fromEntries(
        [...SUPPORTED_PLATFORMS]
          .toSorted()
          .map((platform) => [
            platform,
            computeNativeContractKey(platform, repoRoot),
          ]),
      ),
      releaseInputsDigest: hashRepoFiles(
        devVendorConfig.releaseFingerprintFiles,
        repoRoot,
      ),
      registryEpoch: registry.registryEpoch,
      schemaVersion: devVendorConfig.SCHEMA_VERSION,
      strategyVersion: devVendorConfig.STRATEGY_VERSION,
    }),
  );
}

function getReleaseTag(repoRoot = REPO_ROOT, env = process.env) {
  return `${devVendorConfig.releaseTagPrefix}-${computeReleaseCompatibilityKey(
    repoRoot,
    env,
  )}`;
}

function computeModulesDigest(modules, repoRoot = REPO_ROOT) {
  const hash = crypto.createHash('sha256');
  for (const moduleRecord of modules) {
    const absolutePath = path.resolve(repoRoot, moduleRecord.path);
    if (!fs.existsSync(absolutePath)) {
      throw new Error(
        `[devVendor] Common module is missing: ${moduleRecord.path}`,
      );
    }
    const sourceSha256 = sha256(fs.readFileSync(absolutePath));
    hash.update(moduleRecord.path);
    hash.update('\0');
    hash.update(String(moduleRecord.id));
    hash.update('\0');
    hash.update(sourceSha256);
    hash.update('\0');
  }
  return hash.digest('hex');
}

function computeFingerprint(manifestFields) {
  return sha256(
    JSON.stringify({
      schemaVersion: manifestFields.schemaVersion,
      strategyVersion: manifestFields.strategyVersion,
      platform: manifestFields.platform,
      registryEpoch: manifestFields.registryEpoch,
      configInputsDigest: manifestFields.configInputsDigest,
      nativeContractKey: manifestFields.nativeContractKey,
      modulesDigest: manifestFields.modulesDigest,
      modules: manifestFields.modules.map(({ id, path: modulePath }) => ({
        id,
        path: modulePath,
      })),
      prependModules: manifestFields.prependModules.map(
        ({ id, path: modulePath }) => ({
          id,
          path: modulePath,
        }),
      ),
    }),
  );
}

function getPlatformOutputDirectory(projectRoot, platform) {
  return path.join(devVendorConfig.outputRoot(projectRoot), platform);
}

function getManifestPath(projectRoot, platform) {
  return path.join(
    getPlatformOutputDirectory(projectRoot, platform),
    MANIFEST_NAME,
  );
}

function getStubRoot(projectRoot, platform) {
  return path.join(getPlatformOutputDirectory(projectRoot, platform), 'stubs');
}

function getStubPath(projectRoot, platform, moduleId) {
  return path.join(getStubRoot(projectRoot, platform), `${moduleId}.js`);
}

function getRuntimeCacheKey(projectRoot, platform, repoRoot = REPO_ROOT) {
  return `${path.resolve(projectRoot)}:${platform}:${path.resolve(repoRoot)}:${devVendorConfig.outputRoot(projectRoot)}`;
}

function getFileIdentity(filePath) {
  const stat = fs.statSync(filePath, { bigint: true });
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}

function captureFileIdentities(filePaths) {
  return new Map(
    filePaths.map((filePath) => [filePath, getFileIdentity(filePath)]),
  );
}

function fileIdentitiesMatch(fileIdentities) {
  try {
    return [...fileIdentities].every(
      ([filePath, identity]) => getFileIdentity(filePath) === identity,
    );
  } catch {
    return false;
  }
}

function isPathInsideDirectory(filePath, directoryPath) {
  const relativePath = path.relative(directoryPath, filePath);
  return (
    relativePath === '' ||
    (!relativePath.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relativePath))
  );
}

function getDevVendorStubInfo(filePath, projectRoot) {
  const outputRoot = path.resolve(devVendorConfig.outputRoot(projectRoot));
  const relativePath = path.relative(outputRoot, path.resolve(filePath));
  if (
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  ) {
    return undefined;
  }
  const match = relativePath.match(/^(android|ios)[\\/]stubs[\\/](\d+)\.js$/);
  if (!match) {
    return undefined;
  }
  const moduleId = Number(match[2]);
  return Number.isSafeInteger(moduleId) && moduleId > 0
    ? { moduleId, platform: match[1] }
    : undefined;
}

function getDevVendorStubModuleId(filePath, projectRoot) {
  return getDevVendorStubInfo(filePath, projectRoot)?.moduleId;
}

function assertSortedUniqueModules(modules) {
  const paths = modules.map((moduleRecord) => moduleRecord.path);
  const sortedPaths = paths.toSorted(compareModuleKeys);
  if (paths.some((modulePath, index) => modulePath !== sortedPaths[index])) {
    throw new Error('[devVendor] Manifest modules must be sorted by path.');
  }
  if (new Set(paths).size !== paths.length) {
    throw new Error('[devVendor] Manifest contains duplicate module paths.');
  }
  const ids = modules.map((moduleRecord) => moduleRecord.id);
  if (
    ids.some((moduleId) => !Number.isSafeInteger(moduleId) || moduleId <= 0)
  ) {
    throw new Error('[devVendor] Manifest contains an invalid module ID.');
  }
  if (new Set(ids).size !== ids.length) {
    throw new Error('[devVendor] Manifest contains duplicate module IDs.');
  }
}

function verifyManifest({
  artifactDirectory,
  manifest,
  platform,
  projectRoot,
  repoRoot = REPO_ROOT,
}) {
  if (manifest.schemaVersion !== devVendorConfig.SCHEMA_VERSION) {
    throw new Error(
      `[devVendor] Unsupported manifest schema ${String(manifest.schemaVersion)}. Rebuild the dev vendor cache.`,
    );
  }
  if (manifest.strategyVersion !== devVendorConfig.STRATEGY_VERSION) {
    throw new Error(
      `[devVendor] Unsupported strategy ${String(manifest.strategyVersion)}. Rebuild the dev vendor cache.`,
    );
  }
  if (manifest.platform !== platform) {
    throw new Error(
      `[devVendor] Manifest platform ${String(manifest.platform)} does not match ${platform}.`,
    );
  }
  if (!Array.isArray(manifest.modules)) {
    throw new Error('[devVendor] Manifest modules must be an array.');
  }
  assertSortedUniqueModules(manifest.modules);
  if (!Array.isArray(manifest.prependModules)) {
    throw new Error('[devVendor] Manifest prependModules must be an array.');
  }
  assertSortedUniqueModules(manifest.prependModules);

  const registry = loadRegistry();
  if (manifest.registryEpoch !== registry.registryEpoch) {
    throw new Error(
      `[devVendor] Registry epoch mismatch for ${platform}. Rebuild the dev vendor cache.`,
    );
  }
  for (const moduleRecord of [
    ...manifest.modules,
    ...manifest.prependModules,
  ]) {
    if (registry.modules[moduleRecord.path] !== moduleRecord.id) {
      throw new Error(
        `[devVendor] Stable module ID mismatch for ${moduleRecord.path}. Rebuild the dev vendor cache.`,
      );
    }
  }

  const configInputsDigest = computeConfigInputsDigest(repoRoot);
  if (manifest.configInputsDigest !== configInputsDigest) {
    throw new Error(
      `[devVendor] Build configuration changed for ${platform}. Run the dev-vendor build again.`,
    );
  }
  const nativeContractKey = computeNativeContractKey(platform, repoRoot);
  if (manifest.nativeContractKey !== nativeContractKey) {
    throw new Error(
      `[devVendor] Native contract changed for ${platform}. Rebuild the dev vendor cache.`,
    );
  }
  const modulesDigest = computeModulesDigest(manifest.modules, repoRoot);
  if (manifest.modulesDigest !== modulesDigest) {
    throw new Error(
      `[devVendor] Common module sources changed for ${platform}. Run the dev-vendor build again.`,
    );
  }
  const fingerprint = computeFingerprint({
    ...manifest,
    configInputsDigest,
    modulesDigest,
  });
  if (manifest.fingerprint !== fingerprint) {
    throw new Error(
      `[devVendor] Fingerprint mismatch for ${platform}. Rebuild the dev vendor cache.`,
    );
  }

  const resolvedArtifactDirectory =
    artifactDirectory ?? getPlatformOutputDirectory(projectRoot, platform);
  for (const artifact of [manifest.common.source, manifest.common.bytecode]) {
    const artifactPath = path.join(resolvedArtifactDirectory, artifact.file);
    if (!fs.existsSync(artifactPath)) {
      throw new Error(
        `[devVendor] Cached artifact is missing: ${artifactPath}`,
      );
    }
    const bytes = fs.readFileSync(artifactPath);
    if (bytes.length !== artifact.bytes || sha256(bytes) !== artifact.sha256) {
      throw new Error(
        `[devVendor] Cached artifact integrity mismatch: ${artifactPath}`,
      );
    }
  }
  for (const moduleRecord of manifest.modules) {
    const stubPath = path.join(
      resolvedArtifactDirectory,
      'stubs',
      `${moduleRecord.id}.js`,
    );
    if (!fs.existsSync(stubPath)) {
      throw new Error(
        `[devVendor] External stub is missing for module ${moduleRecord.id}. Rebuild the dev vendor cache.`,
      );
    }
  }

  return manifest;
}

function loadRuntime(
  projectRoot,
  platform,
  { repoRoot = REPO_ROOT, validateArtifacts = false } = {},
) {
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(`[devVendor] Unsupported native platform: ${platform}`);
  }
  const cacheKey = getRuntimeCacheKey(projectRoot, platform, repoRoot);
  const cachedRuntime = runtimeCache.get(cacheKey);
  if (
    cachedRuntime &&
    (!validateArtifacts ||
      fileIdentitiesMatch(cachedRuntime.artifactFileIdentities))
  ) {
    return cachedRuntime;
  }
  runtimeCache.delete(cacheKey);
  const manifestPath = getManifestPath(projectRoot, platform);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `[devVendor] Missing ${platform} cache. Run \`yarn workspace @onekeyhq/mobile dev-vendor:build --platform ${platform}\` first.`,
    );
  }
  const manifest = verifyManifest({
    manifest: JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
    platform,
    projectRoot,
    repoRoot,
  });
  const moduleByAbsolutePath = new Map(
    manifest.modules.map((moduleRecord) => [
      path.resolve(repoRoot, moduleRecord.path),
      moduleRecord,
    ]),
  );
  const sourcePath = path.join(
    getPlatformOutputDirectory(projectRoot, platform),
    manifest.common.source.file,
  );
  const bytecodePath = path.join(
    getPlatformOutputDirectory(projectRoot, platform),
    manifest.common.bytecode.file,
  );
  const artifactPaths = [manifestPath, sourcePath, bytecodePath].map(
    (filePath) => path.resolve(filePath),
  );
  const runtime = {
    artifactFileIdentities: captureFileIdentities(artifactPaths),
    artifactPaths: new Set(artifactPaths),
    fingerprintDirectories: [
      ...devVendorConfig.fingerprintDirectories,
      'patches',
    ].map((relativeDirectory) => path.resolve(repoRoot, relativeDirectory)),
    fingerprintFiles: new Set(
      [
        ...devVendorConfig.fingerprintFiles,
        ...devVendorConfig.metroLockfileWorkspaceManifests,
        'package.json',
        'yarn.lock',
      ].map((relativePath) => path.resolve(repoRoot, relativePath)),
    ),
    manifest,
    moduleByAbsolutePath,
    sourceCode: fs.readFileSync(sourcePath, 'utf8'),
  };
  runtimeCache.set(cacheKey, runtime);
  console.log(
    `[devVendor] cache hit platform=${platform} fingerprint=${manifest.fingerprint} modules=${manifest.modules.length} commonBytes=${manifest.common.source.bytes}`,
  );
  return runtime;
}

function isRuntimeInputPath(runtime, filePath) {
  const absolutePath = path.resolve(filePath);
  return (
    runtime.artifactPaths.has(absolutePath) ||
    runtime.fingerprintFiles.has(absolutePath) ||
    runtime.moduleByAbsolutePath.has(absolutePath) ||
    runtime.fingerprintDirectories.some((directoryPath) =>
      isPathInsideDirectory(absolutePath, directoryPath),
    )
  );
}

function refreshRuntimeCacheForChanges({
  changedFiles,
  platform,
  projectRoot,
  repoRoot = REPO_ROOT,
}) {
  const cacheKey = getRuntimeCacheKey(projectRoot, platform, repoRoot);
  const runtime = runtimeCache.get(cacheKey);
  if (
    !runtime ||
    ![...changedFiles].some((filePath) => isRuntimeInputPath(runtime, filePath))
  ) {
    return runtime;
  }
  runtimeCache.delete(cacheKey);
  return loadRuntime(projectRoot, platform, { repoRoot });
}

function isDevVendorRequest(bundleOptions) {
  try {
    const sourceUrl = new URL(bundleOptions.sourceUrl);
    return sourceUrl.searchParams.get('resolver.devVendor') === 'true';
  } catch {
    return false;
  }
}

function assertNativeDevVendorResolverContract({
  customResolverOptions,
  env = process.env,
  manifest,
  platform,
}) {
  if (customResolverOptions?.devVendorNative !== 'true') {
    return;
  }
  const requestedFingerprint = customResolverOptions.devVendorFingerprint;
  if (
    typeof requestedFingerprint !== 'string' ||
    requestedFingerprint !== manifest.fingerprint
  ) {
    throw new Error(
      `[devVendor] Native ${platform} cache fingerprint mismatch. Rebuild the dev-vendor cache and native app.`,
    );
  }
  const runtimeTarget = customResolverOptions.runtimeTarget;
  if (!SUPPORTED_RUNTIME_TARGETS.has(runtimeTarget)) {
    throw new Error(
      `[devVendor] Native ${platform} request has an invalid runtime target: ${String(runtimeTarget)}.`,
    );
  }
  const requestedSessionId = customResolverOptions.devSessionId;
  const serverSessionId = env.ONEKEY_DEV_SESSION_ID;
  if (customResolverOptions.devVendorEmbedded === 'true') {
    // Xcode/Gradle Debug builds embed the validated common HBC + manifest and
    // run against a plain `yarn app:native-bundle` Metro. They have no
    // DevSession, so they may only be served by a Metro server that is not
    // bound to a DevSession either; DevSession isolation stays intact.
    if (requestedSessionId !== undefined) {
      throw new Error(
        `[devVendor] Native ${platform} embedded request must not carry a dev session ID.`,
      );
    }
    if (typeof serverSessionId === 'string' && serverSessionId.length > 0) {
      throw new Error(
        `[devVendor] Native ${platform} embedded request reached a DevSession Metro server.`,
      );
    }
    return;
  }
  if (
    typeof requestedSessionId !== 'string' ||
    !DEV_SESSION_ID_PATTERN.test(requestedSessionId)
  ) {
    throw new Error(
      `[devVendor] Native ${platform} request has an invalid dev session ID.`,
    );
  }
  if (
    typeof serverSessionId !== 'string' ||
    !DEV_SESSION_ID_PATTERN.test(serverSessionId)
  ) {
    throw new Error(
      `[devVendor] Native ${platform} Metro server has no valid ONEKEY_DEV_SESSION_ID.`,
    );
  }
  if (requestedSessionId !== serverSessionId) {
    throw new Error(
      `[devVendor] Native ${platform} request dev session does not match this Metro server.`,
    );
  }
}

function assertNativeDevVendorServerEnabled(customResolverOptions, enabled) {
  if (customResolverOptions?.devVendorNative === 'true' && !enabled) {
    throw new Error(
      '[devVendor] Native dev-vendor request reached a Metro server without ONEKEY_DEV_VENDOR=true.',
    );
  }
}

function getRuntimeTarget(entryPoint, projectRoot) {
  const resolvedEntryPoint = path.resolve(entryPoint);
  if (resolvedEntryPoint === path.resolve(projectRoot, 'index.ts')) {
    return 'main';
  }
  if (resolvedEntryPoint === path.resolve(projectRoot, 'background.ts')) {
    return 'background';
  }
  return undefined;
}

function inspectDevVendorGraph({ entryPoint, graph, projectRoot }) {
  const stubInfos = [...graph.dependencies.keys()]
    .map((modulePath) => getDevVendorStubInfo(modulePath, projectRoot))
    .filter(Boolean);
  if (stubInfos.length === 0) return undefined;

  const platform = graph.transformOptions?.platform;
  if (!SUPPORTED_PLATFORMS.has(platform)) {
    throw new Error(
      `[devVendor] External stubs found for unsupported platform: ${String(platform)}.`,
    );
  }
  const mismatchedStub = stubInfos.find(
    (stubInfo) => stubInfo.platform !== platform,
  );
  if (mismatchedStub) {
    throw new Error(
      `[devVendor] ${mismatchedStub.platform} external stub found in ${platform} graph.`,
    );
  }
  const runtimeTarget = getRuntimeTarget(entryPoint, projectRoot);
  if (!runtimeTarget) {
    throw new Error(
      `[devVendor] External stubs found for unsupported runtime entry: ${entryPoint}.`,
    );
  }
  return { platform, runtimeTarget, stubCount: stubInfos.length };
}

function shouldPrependCommon(bundleOptions, devVendorGraph) {
  return (
    bundleOptions.dev &&
    !bundleOptions.modulesOnly &&
    devVendorGraph !== undefined
  );
}

function composeDevVendorBundle({
  bundleOptions,
  commonSourceCode,
  devVendorGraph,
  serializedDelta,
}) {
  if (!shouldPrependCommon(bundleOptions, devVendorGraph)) {
    return serializedDelta;
  }
  const deltaCode =
    typeof serializedDelta === 'string'
      ? serializedDelta
      : serializedDelta.code;
  return `${commonSourceCode}\n${deltaCode}`;
}

function serializeDefault(entryPoint, prepend, graph, bundleOptions) {
  const metroRoot = path.resolve(__dirname, '../../../node_modules/metro/src');
  const baseJSBundle = require(
    path.join(metroRoot, 'DeltaBundler/Serializers/baseJSBundle'),
  ).default;
  const bundleToString = require(
    path.join(metroRoot, 'lib/bundleToString'),
  ).default;
  return bundleToString(baseJSBundle(entryPoint, prepend, graph, bundleOptions))
    .code;
}

function applyDevVendorConfig(config, projectRoot) {
  const enabled = isDevVendorEnabled();
  if (!enabled) {
    const previousResolveRequest = config.resolver.resolveRequest;
    config.resolver.resolveRequest = (context, moduleName, platform) => {
      assertNativeDevVendorServerEnabled(
        context.customResolverOptions,
        enabled,
      );
      return previousResolveRequest(context, moduleName, platform);
    };
    return config;
  }

  const previousResolveRequest = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const customResolverOptions = context.customResolverOptions;
    const isNativeRequest = customResolverOptions?.devVendorNative === 'true';
    if (isNativeRequest && customResolverOptions.devVendor !== 'true') {
      throw new Error(
        '[devVendor] Native request is missing resolver.devVendor=true.',
      );
    }
    if (isNativeRequest && !SUPPORTED_PLATFORMS.has(platform)) {
      throw new Error(
        `[devVendor] Native request has an unsupported platform: ${String(platform)}.`,
      );
    }
    if (
      customResolverOptions?.devVendor !== 'true' ||
      !SUPPORTED_PLATFORMS.has(platform)
    ) {
      return previousResolveRequest(context, moduleName, platform);
    }
    let runtime = loadRuntime(projectRoot, platform);
    if (
      isNativeRequest &&
      customResolverOptions.devVendorFingerprint !==
        runtime.manifest.fingerprint
    ) {
      runtimeCache.delete(getRuntimeCacheKey(projectRoot, platform));
      runtime = loadRuntime(projectRoot, platform);
    }
    assertNativeDevVendorResolverContract({
      customResolverOptions,
      manifest: runtime.manifest,
      platform,
    });
    const resolution = previousResolveRequest(context, moduleName, platform);
    if (resolution.type !== 'sourceFile') {
      return resolution;
    }
    const moduleRecord = runtime.moduleByAbsolutePath.get(
      path.resolve(resolution.filePath),
    );
    if (!moduleRecord) {
      return resolution;
    }
    return {
      type: 'sourceFile',
      filePath: getStubPath(projectRoot, platform, moduleRecord.id),
    };
  };

  const previousProcessModuleFilter =
    config.serializer.processModuleFilter || (() => true);
  config.serializer.processModuleFilter = (moduleData) =>
    getDevVendorStubModuleId(moduleData.path, projectRoot) === undefined &&
    previousProcessModuleFilter(moduleData);

  const previousExperimentalSerializerHook =
    config.serializer.experimentalSerializerHook || (() => {});
  config.serializer.experimentalSerializerHook = (graph, delta) => {
    previousExperimentalSerializerHook(graph, delta);
    const platform = graph.transformOptions?.platform;
    const changedFiles = delta?.unstable_changedFiles;
    if (
      SUPPORTED_PLATFORMS.has(platform) &&
      changedFiles instanceof Set &&
      changedFiles.size > 0
    ) {
      refreshRuntimeCacheForChanges({
        changedFiles,
        platform,
        projectRoot,
      });
    }
  };

  const previousCustomSerializer = config.serializer.customSerializer;
  config.serializer.customSerializer = async (
    entryPoint,
    prepend,
    graph,
    bundleOptions,
  ) => {
    const devVendorGraph = bundleOptions.dev
      ? inspectDevVendorGraph({ entryPoint, graph, projectRoot })
      : undefined;
    if (!devVendorGraph) {
      return previousCustomSerializer
        ? previousCustomSerializer(entryPoint, prepend, graph, bundleOptions)
        : serializeDefault(entryPoint, prepend, graph, bundleOptions);
    }
    const runtime = loadRuntime(projectRoot, devVendorGraph.platform, {
      validateArtifacts: true,
    });
    const deltaBundleOptions = {
      ...bundleOptions,
      modulesOnly: true,
    };
    const serializedDelta = previousCustomSerializer
      ? await previousCustomSerializer(
          entryPoint,
          prepend,
          graph,
          deltaBundleOptions,
        )
      : serializeDefault(entryPoint, prepend, graph, deltaBundleOptions);
    const deltaCode =
      typeof serializedDelta === 'string'
        ? serializedDelta
        : serializedDelta.code;
    const deltaModuleCount = graph.dependencies.size - devVendorGraph.stubCount;
    console.log(
      `[devVendor] serialize platform=${devVendorGraph.platform} runtime=${devVendorGraph.runtimeTarget} graph=${graph.dependencies.size} externalStubs=${devVendorGraph.stubCount} deltaModules=${deltaModuleCount} deltaBytes=${Buffer.byteLength(deltaCode)}`,
    );
    return composeDevVendorBundle({
      bundleOptions,
      commonSourceCode: runtime.sourceCode,
      devVendorGraph,
      serializedDelta,
    });
  };

  return config;
}

function resetRuntimeCacheForTests() {
  runtimeCache.clear();
}

module.exports = {
  MANIFEST_NAME,
  SUPPORTED_PLATFORMS,
  SUPPORTED_RUNTIME_TARGETS,
  applyDevVendorConfig,
  assertNativeDevVendorServerEnabled,
  assertNativeDevVendorResolverContract,
  assertSortedUniqueModules,
  computeConfigInputsDigest,
  computeNativeContractKey,
  computeNativeShellYarnLockDigest,
  computeShellCompatibilityKey,
  computeShellInputKey,
  computeFingerprint,
  computeModulesDigest,
  computeRegistryInputsDigest,
  computeReleaseCompatibilityKey,
  composeDevVendorBundle,
  getDevVendorStubModuleId,
  getFingerprintInputPaths,
  getHermesCompilerExecutable,
  getInstalledPackageRoot,
  getMetroLockfileClosure,
  getMetroPatchInputPaths,
  getNativeContractInputPaths,
  getNativeContractDescriptor,
  getNativePackageAbiInputPaths,
  getShellInputPaths,
  getManifestPath,
  getPlatformOutputDirectory,
  getReleaseTag,
  getStubPath,
  hashRepoFiles,
  hashShellInputFiles,
  isDevVendorEnabled,
  isDevVendorRequest,
  inspectDevVendorGraph,
  loadRuntime,
  parsePatchPackageName,
  parseYarnLockEntries,
  refreshRuntimeCacheForChanges,
  resetRuntimeCacheForTests,
  sha256,
  shouldPrependCommon,
  verifyManifest,
};
