#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */
/* cspell:ignore eascli */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { stableStringify } = require('fast-safe-stringify');

const {
  isBuiltinNonPreservedFile,
  validateFullMetadataSpec,
} = require('./generate-ota-diff-bundle');
const {
  MIN_BASE_VERSION,
  OCI_REGISTRY,
  OCI_REPOSITORY,
  isIncrementalSupported,
  pushBaseManifest,
} = require('./ota-base-bundle-oci');

const OFFICIAL_MOBILE_PROFILE = 'production-store';
const OFFICIAL_DESKTOP_PROFILE = 'desktop-release';
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i;
const DESKTOP_IGNORE_SUFFIXES = [
  '.DS_Store',
  '.js.LICENSE.txt',
  '.LICENSE.txt',
  '.js.map',
  '.css.map',
];

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function hashFileWithAlgorithm(filePath, algorithm) {
  const hash = crypto.createHash(algorithm);
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function assertCommitSha(sha, label = 'sourceCommit') {
  const trimmed = typeof sha === 'string' ? sha.trim() : '';
  if (!COMMIT_SHA_RE.test(trimmed)) {
    throw new Error(`Invalid ${label}: expected 40-char hex SHA`);
  }
  return trimmed.toLowerCase();
}

function assertSupportedVersion(appVersion) {
  const trimmed =
    typeof appVersion === 'string' ? appVersion.trim().replace(/^v/, '') : '';
  if (!isIncrementalSupported(trimmed)) {
    throw new Error(
      `App version "${String(appVersion)}" is not eligible for OTA base archival (requires >= ${MIN_BASE_VERSION})`,
    );
  }
  return trimmed;
}

function sortObjectKeys(obj) {
  const sorted = {};
  for (const key of Object.keys(obj).toSorted()) {
    sorted[key] = obj[key];
  }
  return sorted;
}

function validateEasBuildRecord(
  record,
  {
    platform,
    appVersion,
    buildId,
    sourceCommit,
    buildNumber = '',
    expectedProject = '',
    allowLocalArtifactOnly = false,
  },
) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('EAS build view output must be a JSON object');
  }
  if (platform !== 'ios' && platform !== 'android') {
    throw new Error(`Unsupported mobile platform: ${String(platform)}`);
  }
  const validVersion = assertSupportedVersion(appVersion);
  const validCommit = assertCommitSha(sourceCommit);

  const actualId = String(record.id || '').trim();
  if (!buildId || actualId !== String(buildId).trim()) {
    throw new Error(
      `EAS build ID mismatch: expected "${String(buildId)}", got "${actualId}"`,
    );
  }

  const status = String(record.status || '').toUpperCase();
  if (status !== 'FINISHED') {
    throw new Error(
      `EAS build ${actualId} is not FINISHED (status=${status || 'unknown'}); refusing to archive official OTA base`,
    );
  }

  const actualPlatform = String(record.platform || '').toLowerCase();
  if (actualPlatform !== platform) {
    throw new Error(
      `EAS build ${actualId} platform mismatch: expected "${platform}", got "${actualPlatform}"`,
    );
  }

  const actualProfile = String(record.buildProfile || '').trim();
  if (actualProfile !== OFFICIAL_MOBILE_PROFILE) {
    throw new Error(
      `EAS build ${actualId} profile "${actualProfile}" is not approved; only "${OFFICIAL_MOBILE_PROFILE}" may publish official OTA baselines`,
    );
  }

  const envMap = record.env || record.metadata?.env || {};
  if (
    String(envMap.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION || '').toLowerCase() ===
      'true' ||
    String(record.metadata?.allowSkipGpgVerification || '').toLowerCase() ===
      'true'
  ) {
    throw new Error(
      `EAS build ${actualId} has ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=true; refusing to archive skip-GPG build as official OTA base`,
    );
  }

  const actualVersion = String(record.appVersion || '')
    .trim()
    .replace(/^v/, '');
  if (actualVersion !== validVersion) {
    throw new Error(
      `EAS build ${actualId} appVersion mismatch: expected "${validVersion}", got "${actualVersion}"`,
    );
  }

  if (buildNumber) {
    const actualBuildNumber = String(record.appBuildVersion || '').trim();
    if (actualBuildNumber !== String(buildNumber).trim()) {
      throw new Error(
        `EAS build ${actualId} appBuildVersion mismatch: expected "${String(buildNumber)}", got "${actualBuildNumber}"`,
      );
    }
  }

  const actualCommit = String(record.gitCommitHash || '')
    .trim()
    .toLowerCase();
  if (actualCommit !== validCommit) {
    throw new Error(
      `EAS build ${actualId} gitCommitHash mismatch: expected "${validCommit}", got "${actualCommit}"`,
    );
  }

  const projectCandidates = [
    record.project?.fullName,
    record.project?.slug,
    record.project?.id,
    record.projectId,
  ]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());

  if (expectedProject) {
    const trimmedExpected = expectedProject.trim();
    if (!projectCandidates.includes(trimmedExpected)) {
      throw new Error(
        `EAS build ${actualId} project mismatch: expected "${trimmedExpected}", got [${projectCandidates.join(', ')}]`,
      );
    }
  }

  const buildUrl = String(record.artifacts?.buildUrl || '').trim();
  if (!allowLocalArtifactOnly) {
    if (!buildUrl) {
      throw new Error(
        `EAS build ${actualId} is missing artifacts.buildUrl; refusing to archive`,
      );
    }
    let parsedUrl;
    try {
      parsedUrl = new URL(buildUrl);
    } catch {
      throw new Error(`EAS build ${actualId} has invalid buildUrl`);
    }
    if (parsedUrl.protocol !== 'https:') {
      throw new Error(`EAS build ${actualId} buildUrl must use HTTPS`);
    }
  }

  return {
    buildId: actualId,
    platform,
    appVersion: validVersion,
    buildNumber: String(record.appBuildVersion || buildNumber || '').trim(),
    profile: actualProfile,
    sourceCommit: validCommit,
    project: projectCandidates[0] || '',
    buildUrl,
  };
}

function listZipEntries(archivePath, execFileSyncImpl = execFileSync) {
  const output = execFileSyncImpl('unzip', ['-Z1', archivePath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.endsWith('/'));
}

function readZipEntrySha256(
  archivePath,
  entryName,
  execFileSyncImpl = execFileSync,
) {
  const bytes = execFileSyncImpl('unzip', ['-p', archivePath, entryName], {
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function mapIosEntryToMetadataKey(entryName, appRootPrefix) {
  if (!entryName.startsWith(appRootPrefix)) {
    return null;
  }
  const rel = entryName.slice(appRootPrefix.length);
  if (!rel || rel.includes('..') || rel.startsWith('/')) {
    return null;
  }
  if (rel === 'main.jsbundle' || rel === 'main.jsbundle.hbc') {
    return 'main.jsbundle.hbc';
  }
  if (
    rel === 'common.bundle' ||
    rel === 'background.bundle' ||
    rel === 'module-id-map.json' ||
    rel.startsWith('segments/') ||
    rel.startsWith('segments-background/') ||
    rel.startsWith('web-embed/')
  ) {
    return rel;
  }
  if (rel.startsWith('assets/')) {
    if (rel.startsWith('assets/assets/')) {
      return rel;
    }
    return `assets/${rel}`;
  }
  return null;
}

function mapAndroidAabEntryToMetadataKey(entryName) {
  const prefix = 'base/assets/';
  if (!entryName.startsWith(prefix)) {
    return null;
  }
  const rel = entryName.slice(prefix.length);
  if (!rel || rel.includes('..') || rel.startsWith('/')) {
    return null;
  }
  if (rel === 'index.android.bundle' || rel === 'main.jsbundle.hbc') {
    return 'main.jsbundle.hbc';
  }
  if (
    rel === 'common.bundle' ||
    rel === 'background.bundle' ||
    rel === 'module-id-map.json' ||
    rel.startsWith('segments/') ||
    rel.startsWith('segments-background/') ||
    rel.startsWith('web-embed/') ||
    rel.startsWith('assets/')
  ) {
    if (isBuiltinNonPreservedFile('android', rel)) {
      return null;
    }
    return rel;
  }
  return null;
}

function extractMobileBaseMetadataFromArchive({
  platform,
  archivePath,
  execFileSyncImpl = execFileSync,
}) {
  if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) {
    throw new Error(`Mobile artifact not found: ${archivePath}`);
  }
  const entries = listZipEntries(archivePath, execFileSyncImpl);
  let iosAppPrefix = '';
  if (platform === 'ios') {
    const appDirMatch = entries
      .map((entry) => entry.match(/^(Payload\/[^/]+\.app\/)/))
      .find(Boolean);
    if (!appDirMatch) {
      throw new Error(
        `Unable to locate Payload/<App>.app/ inside iOS IPA: ${archivePath}`,
      );
    }
    iosAppPrefix = appDirMatch[1];
  }

  const metadata = {};
  for (const entryName of entries) {
    const key =
      platform === 'ios'
        ? mapIosEntryToMetadataKey(entryName, iosAppPrefix)
        : mapAndroidAabEntryToMetadataKey(entryName);
    if (key && !key.endsWith('.DS_Store') && key !== 'metadata.json') {
      metadata[key] = readZipEntrySha256(
        archivePath,
        entryName,
        execFileSyncImpl,
      );
    }
  }

  if (!metadata['main.jsbundle.hbc']) {
    throw new Error(
      `Extracted ${platform} base metadata is missing main.jsbundle.hbc (from ${archivePath})`,
    );
  }

  const sorted = sortObjectKeys(metadata);
  validateFullMetadataSpec(sorted, platform, 'base-metadata.json');
  return sorted;
}

function buildDesktopBaseMetadataFromDir(rendererDir) {
  const resolvedDir = path.resolve(rendererDir);
  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    throw new Error(`Desktop renderer directory not found: ${resolvedDir}`);
  }
  const metadata = {};
  function walk(dirPath, relPrefix) {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    entries.sort((a, b) => {
      if (a.name < b.name) return -1;
      if (a.name > b.name) return 1;
      return 0;
    });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        throw new Error(
          `Refusing to archive symlink inside desktop renderer directory: ${relPath}`,
        );
      }
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (
        entry.isFile() &&
        relPath !== 'metadata.json' &&
        !DESKTOP_IGNORE_SUFFIXES.some((suffix) => relPath.endsWith(suffix)) &&
        !isBuiltinNonPreservedFile('electron', relPath)
      ) {
        metadata[relPath] = hashFileWithAlgorithm(fullPath, 'sha512');
      }
    }
  }
  walk(resolvedDir, '');

  if (!metadata['index.html']) {
    throw new Error(
      `Desktop renderer directory is missing index.html: ${resolvedDir}`,
    );
  }
  const sorted = sortObjectKeys(metadata);
  validateFullMetadataSpec(sorted, 'electron', 'base-metadata.json');
  return sorted;
}

function fetchEasBuildRecord({
  buildId,
  easCliPath,
  cwd,
  execFileSyncImpl = execFileSync,
}) {
  const cli =
    easCliPath ||
    path.resolve(
      __dirname,
      '../../.github/tools/eas-cli/node_modules/eas-cli/bin/run',
    );
  if (!fs.existsSync(cli)) {
    throw new Error(`Locked EAS CLI not found at ${cli}`);
  }
  const output = execFileSyncImpl(
    process.execPath,
    [cli, 'build:view', String(buildId).trim(), '--json'],
    {
      cwd: cwd || path.resolve(__dirname, '../../apps/mobile'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const trimmed = String(output || '').trim();
  const firstBrace = trimmed.indexOf('{');
  if (firstBrace < 0) {
    throw new Error('EAS build:view returned no JSON object');
  }
  return JSON.parse(trimmed.slice(firstBrace));
}

function downloadArtifactHttps(url, destPath, execFileSyncImpl = execFileSync) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') {
    throw new Error(`Refusing non-HTTPS artifact URL: ${url}`);
  }
  execFileSyncImpl(
    'curl',
    [
      '--fail',
      '--silent',
      '--show-error',
      '--location',
      '--output',
      destPath,
      url,
    ],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

function archiveMobileBase({
  platform,
  appVersion,
  buildId,
  sourceCommit,
  buildNumber = '',
  expectedProject = '',
  artifactPath = '',
  easBuildRecord,
  easCliPath,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  dryRun = false,
  execFileSyncImpl = execFileSync,
}) {
  const record =
    easBuildRecord ||
    fetchEasBuildRecord({ buildId, easCliPath, execFileSyncImpl });
  const verified = validateEasBuildRecord(record, {
    platform,
    appVersion,
    buildId,
    sourceCommit,
    buildNumber,
    expectedProject,
    allowLocalArtifactOnly: Boolean(artifactPath),
  });

  const tmpDir = fs.mkdtempSync(
    path.join(os.tmpdir(), `ota-archive-${platform}-`),
  );
  try {
    let resolvedArtifactPath = artifactPath ? path.resolve(artifactPath) : '';
    if (!resolvedArtifactPath) {
      const ext = platform === 'ios' ? 'ipa' : 'aab';
      resolvedArtifactPath = path.join(tmpDir, `${verified.buildId}.${ext}`);
      downloadArtifactHttps(
        verified.buildUrl,
        resolvedArtifactPath,
        execFileSyncImpl,
      );
    }

    const packageSha256 = sha256File(resolvedArtifactPath);
    const metadata = extractMobileBaseMetadataFromArchive({
      platform,
      archivePath: resolvedArtifactPath,
      execFileSyncImpl,
    });
    const metadataJson = stableStringify(metadata, undefined, 2);
    const metadataPath = path.join(tmpDir, 'base-metadata.json');
    fs.writeFileSync(metadataPath, metadataJson, 'utf8');
    const metadataSha256 = crypto
      .createHash('sha256')
      .update(metadataJson, 'utf8')
      .digest('hex');

    if (dryRun) {
      return {
        dryRun: true,
        pushed: false,
        platform: verified.platform,
        appVersion: verified.appVersion,
        buildId: verified.buildId,
        buildNumber: verified.buildNumber,
        profile: verified.profile,
        project: verified.project,
        sourceCommit: verified.sourceCommit,
        packageSha256,
        metadataSha256,
        fileCount: Object.keys(metadata).length,
      };
    }

    return {
      ...pushBaseManifest({
        appVersion: verified.appVersion,
        platform: verified.platform,
        metadataPath,
        sourceCommit: verified.sourceCommit,
        buildId: verified.buildId,
        buildNumber: verified.buildNumber,
        profile: verified.profile,
        project: verified.project,
        packageSha256,
        checkConflict: true,
        registry,
        repository,
        execFileSyncImpl,
      }),
      fileCount: Object.keys(metadata).length,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function archiveDesktopBase({
  appVersion,
  rendererDir,
  sourceCommit,
  buildId,
  buildNumber = '',
  allowSkipGpg = false,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  dryRun = false,
  execFileSyncImpl = execFileSync,
}) {
  if (allowSkipGpg === true || String(allowSkipGpg).toLowerCase() === 'true') {
    throw new Error(
      'Refusing to archive desktop build with ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=true as official OTA base',
    );
  }
  const validVersion = assertSupportedVersion(appVersion);
  const validCommit = assertCommitSha(sourceCommit);
  const trimmedBuildId = typeof buildId === 'string' ? buildId.trim() : '';
  if (!trimmedBuildId) {
    throw new Error('Desktop base archival requires a non-empty buildId');
  }

  const metadata = buildDesktopBaseMetadataFromDir(rendererDir);
  const metadataJson = stableStringify(metadata, undefined, 2);
  const metadataSha256 = crypto
    .createHash('sha256')
    .update(metadataJson, 'utf8')
    .digest('hex');
  const packageSha256 = crypto
    .createHash('sha256')
    .update(
      Object.entries(metadata)
        .map(([k, v]) => `${k}:${v}\n`)
        .join(''),
      'utf8',
    )
    .digest('hex');

  if (dryRun) {
    return {
      dryRun: true,
      pushed: false,
      platform: 'desktop',
      appVersion: validVersion,
      buildId: trimmedBuildId,
      buildNumber: String(buildNumber || '').trim(),
      profile: OFFICIAL_DESKTOP_PROFILE,
      sourceCommit: validCommit,
      packageSha256,
      metadataSha256,
      fileCount: Object.keys(metadata).length,
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-archive-desktop-'));
  try {
    const metadataPath = path.join(tmpDir, 'base-metadata.json');
    fs.writeFileSync(metadataPath, metadataJson, 'utf8');
    return {
      ...pushBaseManifest({
        appVersion: validVersion,
        platform: 'desktop',
        metadataPath,
        sourceCommit: validCommit,
        buildId: trimmedBuildId,
        buildNumber: String(buildNumber || '').trim(),
        profile: OFFICIAL_DESKTOP_PROFILE,
        packageSha256,
        checkConflict: true,
        registry,
        repository,
        execFileSyncImpl,
      }),
      fileCount: Object.keys(metadata).length,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    return { command: 'help', options: {} };
  }
  const command = argv[0];
  const flagMap = {
    '--platform': 'platform',
    '--app-version': 'appVersion',
    '--build-id': 'buildId',
    '--build-number': 'buildNumber',
    '--source-commit': 'sourceCommit',
    '--expected-project': 'expectedProject',
    '--artifact-path': 'artifactPath',
    '--renderer-dir': 'rendererDir',
    '--allow-skip-gpg': 'allowSkipGpg',
    '--registry': 'registry',
    '--repository': 'repository',
  };
  const options = {};
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else {
      const eqIndex = arg.indexOf('=');
      let flag = arg;
      let value;
      if (eqIndex !== -1) {
        flag = arg.slice(0, eqIndex);
        value = arg.slice(eqIndex + 1);
      } else {
        if (i + 1 >= argv.length) {
          throw new Error(`Missing value for argument: ${flag}`);
        }
        i += 1;
        value = argv[i];
      }
      const key = flagMap[flag];
      if (!key) {
        throw new Error(`Unknown argument: ${flag}`);
      }
      options[key] = value;
    }
  }
  return { command, options };
}

function runCli(argv = process.argv.slice(2)) {
  const { command, options } = parseCliArgs(argv);
  if (command === 'help') {
    console.log(
      [
        'Usage: node development/scripts/archive-ota-base-bundle.js <mobile|desktop> [options]',
        '',
        '  mobile  --platform <ios|android> --app-version <ver> --build-id <easId> --source-commit <40-hex> [--build-number <num>] [--expected-project <slug>] [--artifact-path <file>] [--dry-run]',
        '  desktop --app-version <ver> --renderer-dir <dir> --build-id <runId> --source-commit <40-hex> [--build-number <num>] [--allow-skip-gpg <bool>] [--dry-run]',
      ].join('\n'),
    );
    return 0;
  }
  if (command === 'mobile') {
    console.log(JSON.stringify(archiveMobileBase(options), null, 2));
    return 0;
  }
  if (command === 'desktop') {
    console.log(JSON.stringify(archiveDesktopBase(options), null, 2));
    return 0;
  }
  throw new Error(`Unknown command: ${command}`);
}

if (require.main === module) {
  try {
    process.exit(runCli());
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

module.exports = {
  OFFICIAL_DESKTOP_PROFILE,
  OFFICIAL_MOBILE_PROFILE,
  archiveDesktopBase,
  archiveMobileBase,
  buildDesktopBaseMetadataFromDir,
  extractMobileBaseMetadataFromArchive,
  mapAndroidAabEntryToMetadataKey,
  mapIosEntryToMetadataKey,
  validateEasBuildRecord,
};
