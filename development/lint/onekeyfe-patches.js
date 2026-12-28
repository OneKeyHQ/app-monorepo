#!/usr/bin/env node

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PATCH_PROJECTS = ['.', 'apps/desktop/app'];
const ONEKEY_SCOPE = '@onekeyfe/';
const APP_MODULES_REPO_URL = 'https://github.com/OneKeyHQ/app-modules';

const PATCHABLE_FILE_RE = /\.[jt]sx?$/u;
const RELEASE_BRANCH_RE = /^release\/.+/u;

function getMergeGroupTargetBranch(env) {
  if (env.GITHUB_EVENT_NAME !== 'merge_group' || !env.GITHUB_EVENT_PATH) {
    return '';
  }
  try {
    const payload = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    const baseRef = payload?.merge_group?.base_ref;
    if (typeof baseRef !== 'string' || !baseRef) return '';
    return baseRef.replace(/^refs\/heads\//u, '');
  } catch {
    return '';
  }
}

// Only an explicit PR or merge_group base can grant the release exception in CI.
// Locally, null keeps file checks active when no open PR can be found.
function getTargetBranch(env, run = spawnSync) {
  if (env.GITHUB_BASE_REF) return env.GITHUB_BASE_REF;
  if (env.GITHUB_ACTIONS || env.CI === 'true') {
    return getMergeGroupTargetBranch(env);
  }

  const result = run(
    'gh',
    [
      'pr',
      'view',
      '--json',
      'state,baseRefName',
      '--jq',
      'select(.state == "OPEN") | .baseRefName',
    ],
    {
      cwd: path.resolve(__dirname, '../..'),
      encoding: 'utf8',
      env: { ...env, GH_PROMPT_DISABLED: '1' },
      timeout: 5000,
    },
  );
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim() || null;
}

const DIFF_HEADER_RE = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/gmu;

function getPackageNameFromLocator(locator) {
  const separatorIndex = locator.indexOf('@', 1);
  return separatorIndex === -1 ? locator : locator.slice(0, separatorIndex);
}

// Maps each dependency name (npm aliases included) to the packages it
// resolves to, e.g. `react-native-pager-view` ->
// `@onekeyfe/react-native-pager-view@3.0.140`.
function indexLockfilePackages(lockfileSource) {
  const index = new Map();
  let entry = null;

  const flushEntry = () => {
    if (!entry?.resolvedName) {
      return;
    }
    for (const dependencyName of entry.dependencyNames) {
      const resolutions = index.get(dependencyName) ?? [];
      resolutions.push({
        resolvedName: entry.resolvedName,
        version: entry.version,
      });
      index.set(dependencyName, resolutions);
    }
  };

  for (const line of lockfileSource.split(/\r?\n/u)) {
    if (/^\S.*:$/u.test(line)) {
      flushEntry();
      entry = {
        dependencyNames: new Set(
          line
            .slice(0, -1)
            .replace(/^"|"$/gu, '')
            .split(', ')
            .map(getPackageNameFromLocator),
        ),
        resolvedName: null,
        version: null,
      };
    } else if (entry) {
      const field = /^ {2}(version|resolution): "?([^"]+)"?$/u.exec(line);
      if (field?.[1] === 'version') {
        entry.version = field[2];
      } else if (field?.[1] === 'resolution') {
        entry.resolvedName = getPackageNameFromLocator(field[2]);
      }
    }
  }
  flushEntry();

  return index;
}

function getInstalledPackageName(filePath) {
  const segments = filePath.split('/');
  const nodeModulesIndex = segments.lastIndexOf('node_modules');
  if (nodeModulesIndex === -1) {
    return null;
  }
  const [scopeOrName, name] = segments.slice(nodeModulesIndex + 1);
  if (!scopeOrName?.startsWith('@')) {
    return scopeOrName || null;
  }
  return name ? `${scopeOrName}/${name}` : null;
}

// patch-package names patches `<scope>+<name>+<version>[+<seq>+<desc>]`,
// joining nested packages with `++`.
function getPatchTarget(patchFileName) {
  const lastSegment = patchFileName
    .replace(/(?:\.dev)?\.patch$/u, '')
    .split('++')
    .at(-1);
  const [first, second, third] = lastSegment.split('+');
  return first.startsWith('@')
    ? { name: `${first}/${second}`, version: third }
    : { name: first, version: second };
}

function resolveOneKeyPackageName(packageName, version, lockfileIndex) {
  if (packageName.startsWith(ONEKEY_SCOPE)) {
    return packageName;
  }
  const resolutions = lockfileIndex.get(packageName) ?? [];
  const versionResolutions = resolutions.filter(
    (resolution) => resolution.version === version,
  );
  const candidates =
    versionResolutions.length > 0 ? versionResolutions : resolutions;
  return (
    candidates.find(({ resolvedName }) => resolvedName.startsWith(ONEKEY_SCOPE))
      ?.resolvedName ?? null
  );
}

function getPatchedFilePaths(patchSource) {
  const filePaths = new Set();
  for (const [, fromPath, toPath] of patchSource.matchAll(DIFF_HEADER_RE)) {
    filePaths.add(fromPath);
    filePaths.add(toPath);
  }
  // patch-package also accepts unified diffs without a diff --git line.
  for (const [, filePath] of patchSource.matchAll(
    /^(?:(?:---|\+\+\+) "?[ab]\/|rename (?:from|to) "?)([^\t\r\n]+?)"?(?:\t.*)?$/gmu,
  )) {
    filePaths.add(filePath);
  }
  return [...filePaths];
}

function findOneKeyPatchViolations({ lockfileSource, patches, targetBranch }) {
  const allowJs = targetBranch === null || RELEASE_BRANCH_RE.test(targetBranch);
  const lockfileIndex = indexLockfilePackages(lockfileSource);

  return patches.flatMap(({ fileName, source }) => {
    const violationsByPackage = new Map();

    const target = getPatchTarget(fileName);
    const paths = getPatchedFilePaths(source);
    const filePaths = allowJs
      ? paths.filter((filePath) => !PATCHABLE_FILE_RE.test(filePath))
      : paths;

    function checkPackage(installedName, filePath) {
      const packageName = resolveOneKeyPackageName(
        installedName,
        installedName === target.name ? target.version : null,
        lockfileIndex,
      );
      if (packageName) {
        const violation = violationsByPackage.get(installedName) ?? {
          filePaths: [],
          installedName,
          packageName,
          patchFileName: fileName,
        };
        if (filePath) violation.filePaths.push(filePath);
        violationsByPackage.set(installedName, violation);
      }
    }

    // Check both the declared package and the actual paths. An unreadable
    // target cannot qualify for a JS-only release exception.
    if (!allowJs || paths.length === 0 || filePaths.length > 0) {
      checkPackage(target.name);
    }
    for (const filePath of filePaths) {
      const installedName = getInstalledPackageName(filePath);
      if (installedName) checkPackage(installedName, filePath);
    }
    return [...violationsByPackage.values()];
  });
}

function formatViolation({
  filePaths,
  installedName,
  packageName,
  patchFileName,
}) {
  const packageLabel =
    installedName === packageName
      ? packageName
      : `${installedName} -> ${packageName}`;
  return [
    `- ${patchFileName} (${packageLabel})`,
    ...filePaths.map((filePath) => `    ${filePath}`),
  ].join('\n');
}

function checkProject(rootDir, project, targetBranch) {
  const patchesDir = path.join(rootDir, project, 'patches');
  const patches = fs
    .readdirSync(patchesDir)
    .filter((fileName) => fileName.endsWith('.patch'))
    .toSorted()
    .map((fileName) => ({
      fileName,
      source: fs.readFileSync(path.join(patchesDir, fileName), 'utf8'),
    }));
  const violations = findOneKeyPatchViolations({
    lockfileSource: fs.readFileSync(
      path.join(rootDir, project, 'yarn.lock'),
      'utf8',
    ),
    patches,
    targetBranch,
  });
  return violations.map((violation) =>
    formatViolation({
      ...violation,
      patchFileName: path.posix.join(
        project,
        'patches',
        violation.patchFileName,
      ),
    }),
  );
}

function main() {
  const rootDir = path.resolve(__dirname, '../..');
  const targetBranch = getTargetBranch(process.env);
  const label =
    targetBranch === null
      ? 'file types only, no PR base'
      : targetBranch || 'unknown CI target';
  const violations = PATCH_PROJECTS.flatMap((project) =>
    checkProject(rootDir, project, targetBranch),
  );
  if (violations.length > 0) {
    console.error(
      [
        `[onekeyfe-patches] failed (${label}). ${ONEKEY_SCOPE}* patches are forbidden outside release/*.`,
        'Only .js, .jsx, .ts and .tsx files are allowed on release/* for hot updates.',
        ...violations,
        `Move changes to ${APP_MODULES_REPO_URL}, publish a release and upgrade the dependency here.`,
      ].join('\n'),
    );
    process.exitCode = 1;
    return;
  }
  console.log(`[onekeyfe-patches] passed (${label})`);
}

if (require.main === module) {
  main();
}

module.exports = {
  findOneKeyPatchViolations,
  getTargetBranch,
  indexLockfilePackages,
};
