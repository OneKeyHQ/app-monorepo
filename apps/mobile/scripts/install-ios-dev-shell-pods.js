/* cspell:words COCOAPODS podspec podspecs */
/* eslint-disable onekey/no-raw-error */

const { execFileSync, spawnSync } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { isDeepStrictEqual } = require('util');

const yaml = require('yaml');

const { MOBILE_ROOT, runForOutput } = require('./mobile-dev-shell-build-utils');

function refreshStaleIosPodspecs(iosDirectory) {
  const lockPath = path.join(iosDirectory, 'Podfile.lock');
  const manifestPath = path.join(iosDirectory, 'Pods/Manifest.lock');
  if (!fs.existsSync(lockPath) || !fs.existsSync(manifestPath)) return;
  const lock = yaml.parse(fs.readFileSync(lockPath, 'utf8'));
  const installed = yaml.parse(fs.readFileSync(manifestPath, 'utf8'));
  for (const [name, source] of Object.entries(lock['EXTERNAL SOURCES'] || {})) {
    if (
      source[':podspec'] &&
      /^[A-Za-z0-9_.+-]+$/u.test(name) &&
      lock['SPEC CHECKSUMS']?.[name] !== installed['SPEC CHECKSUMS']?.[name]
    ) {
      // CocoaPods otherwise reuses an obsolete external spec after a branch switch.
      fs.rmSync(
        path.join(iosDirectory, 'Pods/Local Podspecs', `${name}.podspec.json`),
        {
          force: true,
        },
      );
    }
  }
}

const LOCKFILE_CHANGE_IN_DEPLOYMENT =
  'There were changes to the lockfile in deployment mode:';

function readSpecRepoPods(iosDirectory) {
  const lockPath = path.join(iosDirectory, 'Podfile.lock');
  if (!fs.existsSync(lockPath)) return new Set();
  const lock = yaml.parse(fs.readFileSync(lockPath, 'utf8'));
  return new Set(Object.values(lock?.['SPEC REPOS'] || {}).flat());
}

function hasSpecRepoChecksumChange(iosDirectory, output) {
  const diff = output.split(LOCKFILE_CHANGE_IN_DEPLOYMENT)[1];
  if (!diff) return false;
  const lines = diff.split('\n');
  const start = lines.indexOf('SPEC CHECKSUMS:');
  if (start === -1) return false;
  const changedPods = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(' ')) break;
    const name = line.match(/^ {2}([^\s:]+):$/u)?.[1];
    if (name) changedPods.push(name);
  }
  const specRepoPods = readSpecRepoPods(iosDirectory);
  return changedPods.some((name) => specRepoPods.has(name));
}

function hasMissingSpecRepoPod(iosDirectory, output) {
  const patterns = [
    /CocoaPods could not find compatible versions for pod ["'`]([^\s"'`(/]+)/gu,
    /Unable to find a specification for [`'"]([^\s`'"(/]+)/gu,
  ];
  const missingPods = [];
  for (const pattern of patterns) {
    for (const match of output.matchAll(pattern)) {
      if (match[1]) missingPods.push(match[1]);
    }
  }
  if (missingPods.length === 0) return false;
  const specRepoPods = readSpecRepoPods(iosDirectory);
  return missingPods.some((name) => specRepoPods.has(name));
}

function canonicalTrunkPath(trunk) {
  try {
    // CocoaPods homes may be aliases, but the trunk entry itself must be a
    // real directory. The helper opens the canonical path without following links.
    return path.join(fs.realpathSync(path.dirname(trunk)), 'trunk');
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR', 'ELOOP'].includes(error.code)) throw error;
    return undefined;
  }
}

function runTrunkSpecHelper(...args) {
  try {
    return JSON.parse(
      execFileSync(
        '/usr/bin/python3',
        ['-I', '-S', path.join(__dirname, 'repair-ios-trunk-spec.py'), ...args],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ),
    );
  } catch {
    // The cache can only be repaired with descriptor-relative operations.
    return undefined;
  }
}

function findCorruptTrunkSpec(iosDirectory, output, runPod) {
  const reportedPath = output.match(
    /Failed to parse JSON at file: '([^\r\n]+\.podspec\.json)'\./u,
  )?.[1];
  if (!reportedPath || !path.isAbsolute(reportedPath)) return undefined;

  const name = path.basename(reportedPath, '.podspec.json');
  const version = path.basename(path.dirname(reportedPath));
  if (
    !/^[A-Za-z0-9_+-][A-Za-z0-9_.+-]*$/u.test(name) ||
    !/^\d[A-Za-z0-9_.+-]*$/u.test(version)
  )
    return undefined;

  const lockPath = path.join(iosDirectory, 'Podfile.lock');
  if (!fs.existsSync(lockPath)) return undefined;
  const lock = yaml.parse(fs.readFileSync(lockPath, 'utf8'));
  const trunkPods = lock?.['SPEC REPOS']?.trunk;
  if (
    !Array.isArray(trunkPods) ||
    !trunkPods.includes(name) ||
    Object.hasOwn(lock['EXTERNAL SOURCES'] || {}, name) ||
    !Array.isArray(lock.PODS) ||
    !lock.PODS.some((pod) => {
      const title = typeof pod === 'string' ? pod : Object.keys(pod || {})[0];
      const entry = title?.match(/^([^\s(/]+)(?:\/[^ ]+)? \(([^)]+)\)$/u);
      return entry?.[1] === name && entry?.[2] === version;
    })
  )
    return undefined;

  // Ask the same CocoaPods executable for its configured source so custom
  // CocoaPods home and repo directories resolve the same way as install.
  const repos = runPod(['repo', 'list', '--no-ansi']);
  if (repos.status !== 0 || repos.error) return undefined;
  const trunk = repos.stdout?.match(
    /^trunk\r?\n[ \t]*- Type: CDN\r?\n[ \t]*- URL: +https:\/\/cdn\.cocoapods\.org\/?\r?\n[ \t]*- Path: ([^\r\n]+)$/mu,
  )?.[1];
  if (!trunk || !path.isAbsolute(trunk) || path.basename(trunk) !== 'trunk') {
    return undefined;
  }

  if (!reportedPath.startsWith(`${path.join(trunk, 'Specs')}${path.sep}`))
    return undefined;
  const canonicalTrunk = canonicalTrunkPath(trunk);
  if (!canonicalTrunk) return undefined;
  const metadata = runTrunkSpecHelper('inspect', canonicalTrunk);
  if (!metadata) return undefined;
  const prefixes = yaml.parse(metadata.contents)?.prefix_lengths;
  if (
    !Array.isArray(prefixes) ||
    !prefixes.every((length) => /^\d+$/u.test(length) && Number(length) > 0) ||
    prefixes.reduce((sum, length) => sum + Number(length), 0) > 32
  )
    return undefined;

  // CocoaPods shards its public cache using slices of the pod name's MD5.
  const hash = createHash('md5').update(name).digest('hex');
  let offset = 0;
  const shards = prefixes.map((length) => {
    const start = offset;
    offset += Number(length);
    return hash.slice(start, offset);
  });
  const directories = ['Specs', ...shards, name, version];
  const specFile = `${name}.podspec.json`;
  if (reportedPath !== path.join(trunk, ...directories, specFile))
    return undefined;

  return {
    trunk,
    canonicalTrunk,
    directories,
    specFile,
    snapshot: metadata.snapshot,
  };
}

async function retryCorruptTrunkSpec(iosDirectory, output, runPod, install) {
  const candidate = findCorruptTrunkSpec(iosDirectory, output, runPod);
  if (!candidate) return undefined;
  const { trunk, canonicalTrunk, directories, specFile, snapshot } = candidate;
  const versionDirectory = path.join(canonicalTrunk, ...directories);
  const specPath = path.join(versionDirectory, specFile);
  const lockKey = createHash('sha256').update(specPath).digest('hex');
  // withCacheLock makes its parent private. Keep that directory in OneKey's
  // per-user cache, since CocoaPods' version directory may be group-shared.
  const lockDirectory = path.join(
    os.homedir(),
    'Library/Caches/OneKey/cocoapods-repair-locks',
    `${lockKey}.lock`,
  );
  const { withCacheLock } = require('./metro-dev-prebundle');
  return withCacheLock(lockDirectory, () => {
    if (canonicalTrunkPath(trunk) !== canonicalTrunk) return undefined;
    const result = runTrunkSpecHelper(
      'repair',
      canonicalTrunk,
      JSON.stringify(snapshot),
      specFile,
      ...directories,
    );
    if (result === 'foreign-owner') {
      throw new Error(
        `[buildMobileDevShell] CocoaPods spec directory is owned by another user: ${versionDirectory}.`,
      );
    }
    if (result !== 'retry' || canonicalTrunkPath(trunk) !== canonicalTrunk)
      return undefined;
    console.log(
      '[buildMobileDevShell] Retrying deployment install after a trunk spec parse failure.',
    );
    // CocoaPods fetches a missing spec unconditionally. Keep this retry under
    // the lock so another repair can reuse the refreshed cache.
    return install([]);
  });
}

function normalizePrivacyAccessedApis(plist) {
  const apis = plist?.NSPrivacyAccessedAPITypes;
  if (
    !Array.isArray(apis) ||
    !apis.every((api) => typeof api?.NSPrivacyAccessedAPIType === 'string')
  ) {
    return plist;
  }

  // React Native aggregates these categories and reason codes in pod traversal order.
  const sortedApis = apis
    .map((api) => {
      const reasons = api.NSPrivacyAccessedAPITypeReasons;
      if (
        !Array.isArray(reasons) ||
        !reasons.every((reason) => typeof reason === 'string')
      ) {
        return api;
      }
      return { ...api, NSPrivacyAccessedAPITypeReasons: reasons.toSorted() };
    })
    .toSorted((first, second) => {
      const left = first.NSPrivacyAccessedAPIType;
      const right = second.NSPrivacyAccessedAPIType;
      if (left < right) return -1;
      if (left > right) return 1;
      return 0;
    });
  return { ...plist, NSPrivacyAccessedAPITypes: sortedApis };
}

function restoreUnchangedPlistFiles(snapshots) {
  const parsePlist = (filePath, input) => {
    const plist = JSON.parse(
      runForOutput('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], {
        input,
      }),
    );
    return path.basename(filePath) === 'PrivacyInfo.xcprivacy'
      ? normalizePrivacyAccessedApis(plist)
      : plist;
  };
  for (const [filePath, originalBytes] of snapshots) {
    if (fs.existsSync(filePath)) {
      const installedBytes = fs.readFileSync(filePath);
      if (
        !installedBytes.equals(originalBytes) &&
        isDeepStrictEqual(
          parsePlist(filePath, originalBytes),
          parsePlist(filePath, installedBytes),
        )
      ) {
        // Preserve the checkout bytes when CocoaPods makes an equivalent rewrite.
        fs.writeFileSync(filePath, originalBytes);
      }
    }
  }
}

async function installIosPods(
  iosDirectory = path.join(MOBILE_ROOT, 'ios'),
  podVersion,
  { deployment = true } = {},
) {
  const protectedPlistFiles = [
    path.join(iosDirectory, 'OneKeyWallet.xcodeproj/project.pbxproj'),
    path.join(iosDirectory, 'PrivacyInfo.xcprivacy'),
  ];
  const snapshots = protectedPlistFiles
    .filter((filePath) => fs.existsSync(filePath))
    .map((filePath) => [filePath, fs.readFileSync(filePath)]);
  refreshStaleIosPodspecs(iosDirectory);
  const podArgs = podVersion ? [`_${podVersion}_`] : [];
  const baseInstallArgs = deployment
    ? ['install', '--deployment']
    : ['install'];
  const runPod = (args) =>
    spawnSync('pod', [...podArgs, ...args], {
      cwd: iosDirectory,
      // A cold CDN index fetches every published version of each pod.
      // CocoaPods' default 200 concurrent requests can time out in bursts.
      env: {
        ...process.env,
        COCOAPODS_CDN_MAX_CONCURRENCY:
          process.env.COCOAPODS_CDN_MAX_CONCURRENCY || '12',
      },
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
    });
  const install = (extraArgs) => {
    const result = runPod([...baseInstallArgs, ...extraArgs]);
    process.stdout.write(result.stdout || '');
    process.stderr.write(result.stderr || '');
    return result;
  };
  let result = install([]);
  const combinedOutput = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (deployment && result.status !== 0 && !result.error) {
    const recovered = await retryCorruptTrunkSpec(
      iosDirectory,
      combinedOutput,
      runPod,
      install,
    );
    if (recovered) {
      result = recovered;
    } else if (
      hasSpecRepoChecksumChange(iosDirectory, combinedOutput) ||
      hasMissingSpecRepoPod(iosDirectory, combinedOutput)
    ) {
      // A cached Specs checkout older or newer than the lockfile can lack a newly locked pod
      // version or hash changed podspecs differently. Refresh the spec repos once only after
      // deployment install fails so matching cached specs are never overwritten unnecessarily.
      console.log(
        '[buildMobileDevShell] Local spec repos are out of date for locked pods; updating them and retrying once.',
      );
      result = install(['--repo-update']);
    }
  }
  if (result.status !== 0 || result.error) {
    throw new Error('[buildMobileDevShell] Command failed: pod install', {
      cause: result.error,
    });
  }

  restoreUnchangedPlistFiles(snapshots);
}

module.exports = { installIosPods, refreshStaleIosPodspecs };
