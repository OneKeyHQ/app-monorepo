#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */
/* cspell:words opencontainers oras */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const semver = require('semver');

const OCI_REGISTRY = 'ghcr.io';
const OCI_REPOSITORY = 'onekeyhq/ota-base-bundle';
const OCI_ARTIFACT_TYPE = 'application/vnd.onekey.ota-base-bundle.v1';
const MIN_BASE_VERSION = '6.8.0';
const SUPPORTED_PLATFORMS = Object.freeze(['desktop', 'ios', 'android']);
const SHA256_DIGEST_RE = /^sha256:[0-9a-f]{64}$/i;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

function assertValidPlatform(platform) {
  if (typeof platform !== 'string' || !SUPPORTED_PLATFORMS.includes(platform)) {
    throw new Error(
      `Unsupported platform "${String(platform)}". Expected one of: ${SUPPORTED_PLATFORMS.join(', ')}`,
    );
  }
  return platform;
}

function assertValidAppVersion(appVersion) {
  if (typeof appVersion !== 'string' || appVersion.trim().length === 0) {
    throw new Error('appVersion must be a non-empty string');
  }
  const trimmed = appVersion.trim();
  if (!semver.valid(trimmed)) {
    throw new Error(`Invalid semver appVersion: "${appVersion}"`);
  }
  return trimmed.replace(/^v/, '');
}

function isIncrementalSupported(appVersion) {
  if (typeof appVersion !== 'string') {
    return false;
  }
  const parsed = semver.valid(appVersion.trim());
  return Boolean(parsed && semver.gte(parsed, MIN_BASE_VERSION));
}

function getOciTag({ appVersion, platform }) {
  const validPlatform = assertValidPlatform(platform);
  const validVersion = assertValidAppVersion(appVersion);
  return `v${validVersion}-${validPlatform}`;
}

function getOciReference({
  appVersion,
  platform,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
}) {
  if (typeof registry !== 'string' || registry.trim().length === 0) {
    throw new Error('registry must be a non-empty string');
  }
  if (typeof repository !== 'string' || repository.trim().length === 0) {
    throw new Error('repository must be a non-empty string');
  }
  const tag = getOciTag({ appVersion, platform });
  return `${registry.trim()}/${repository.trim()}:${tag}`;
}

function assertValidDigest(digest) {
  if (typeof digest !== 'string' || !SHA256_DIGEST_RE.test(digest.trim())) {
    throw new Error(
      `Invalid OCI digest "${String(digest)}". Expected sha256:<64-hex>`,
    );
  }
  return digest.trim().toLowerCase();
}

function getOciDigestReference({
  digest,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
}) {
  if (typeof registry !== 'string' || registry.trim().length === 0) {
    throw new Error('registry must be a non-empty string');
  }
  if (typeof repository !== 'string' || repository.trim().length === 0) {
    throw new Error('repository must be a non-empty string');
  }
  return `${registry.trim()}/${repository.trim()}@${assertValidDigest(digest)}`;
}

function parseOrasDigest(output) {
  if (typeof output !== 'string') {
    return '';
  }
  const digestMatch = output.match(/Digest:\s*(sha256:[0-9a-f]{64})/i);
  if (digestMatch) {
    return digestMatch[1].toLowerCase();
  }
  const bareMatch = output.match(/\b(sha256:[0-9a-f]{64})\b/i);
  return bareMatch ? bareMatch[1].toLowerCase() : '';
}

function formatExecError(error) {
  const parts = [];
  if (error?.stderr) {
    parts.push(String(error.stderr).trim());
  }
  if (error?.stdout) {
    parts.push(String(error.stdout).trim());
  }
  if (error?.message) {
    parts.push(String(error.message).trim());
  }
  return parts.filter(Boolean).join('\n');
}

function isManifestNotFoundError(error) {
  const combined = formatExecError(error);
  return /manifest unknown|not found|name unknown|404/i.test(combined);
}

function validatePulledBaseFiles({
  resolvedOutputDir,
  validVersion,
  validPlatform,
  requireReleaseRecord = false,
}) {
  const metadataPath = path.join(resolvedOutputDir, 'base-metadata.json');
  const releasePath = path.join(resolvedOutputDir, 'base-release.json');
  const invalidate = (reason) => {
    fs.rmSync(metadataPath, { force: true });
    return { valid: false, reason };
  };

  if (
    !fs.existsSync(metadataPath) ||
    !fs.statSync(metadataPath).isFile() ||
    fs.statSync(metadataPath).size === 0
  ) {
    return { valid: false, missing: true };
  }

  const metadataBytes = fs.readFileSync(metadataPath);
  let parsedMetadata;
  try {
    parsedMetadata = JSON.parse(metadataBytes.toString('utf8'));
  } catch (error) {
    return invalidate(`Invalid base-metadata.json: ${error.message}`);
  }
  if (
    !parsedMetadata ||
    typeof parsedMetadata !== 'object' ||
    Array.isArray(parsedMetadata) ||
    Object.keys(parsedMetadata).length === 0
  ) {
    return invalidate('base-metadata.json must be a non-empty JSON object');
  }

  const metadataSha256 = crypto
    .createHash('sha256')
    .update(metadataBytes)
    .digest('hex');

  const hasReleaseRecord =
    fs.existsSync(releasePath) && fs.statSync(releasePath).isFile();
  if (!hasReleaseRecord) {
    if (requireReleaseRecord) {
      return invalidate(
        'Missing base-release.json provenance record in pulled OTA base manifest',
      );
    }
    return { valid: true, metadataPath, metadataSha256 };
  }

  let baseRelease;
  try {
    baseRelease = JSON.parse(fs.readFileSync(releasePath, 'utf8'));
  } catch (error) {
    return invalidate(`Invalid base-release.json: ${error.message}`);
  }
  if (
    !baseRelease ||
    typeof baseRelease !== 'object' ||
    Array.isArray(baseRelease)
  ) {
    return invalidate('base-release.json must be a JSON object');
  }
  if (String(baseRelease.appVersion || '') !== validVersion) {
    return invalidate(
      `base-release.json appVersion mismatch: expected ${validVersion}, got ${String(baseRelease.appVersion || '')}`,
    );
  }
  if (String(baseRelease.platform || '') !== validPlatform) {
    return invalidate(
      `base-release.json platform mismatch: expected ${validPlatform}, got ${String(baseRelease.platform || '')}`,
    );
  }
  if (
    typeof baseRelease.metadataSha256 !== 'string' ||
    !SHA256_HEX_RE.test(baseRelease.metadataSha256) ||
    baseRelease.metadataSha256.toLowerCase() !== metadataSha256
  ) {
    return invalidate(
      `base-release.json metadataSha256 mismatch: expected ${metadataSha256}, got ${String(baseRelease.metadataSha256 || '')}`,
    );
  }

  return { valid: true, metadataPath, metadataSha256, baseRelease };
}

function checkOrPullBaseManifest({
  appVersion,
  platform,
  outputDir,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  expectedDigest = '',
  requireReleaseRecord = false,
  execFileSyncImpl = execFileSync,
}) {
  if (typeof outputDir !== 'string' || outputDir.trim().length === 0) {
    throw new Error('outputDir must be a non-empty string');
  }
  const validPlatform = assertValidPlatform(platform);
  const validVersion = assertValidAppVersion(appVersion);
  const resolvedOutputDir = path.resolve(outputDir);
  const reference = expectedDigest
    ? getOciDigestReference({ digest: expectedDigest, registry, repository })
    : getOciReference({
        appVersion: validVersion,
        platform: validPlatform,
        registry,
        repository,
      });

  fs.mkdirSync(resolvedOutputDir, { recursive: true });

  try {
    execFileSyncImpl(
      'oras',
      ['pull', '--output', resolvedOutputDir, reference],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  } catch (error) {
    if (isManifestNotFoundError(error)) {
      return { found: false, reference };
    }
    throw new Error(
      `Failed to pull OTA base manifest from ${reference}: ${formatExecError(error)}`,
      { cause: error },
    );
  }

  const validation = validatePulledBaseFiles({
    resolvedOutputDir,
    validVersion,
    validPlatform,
    requireReleaseRecord,
  });
  if (validation.valid) {
    return {
      found: true,
      metadataPath: validation.metadataPath,
      reference,
      ...(validation.baseRelease
        ? {
            metadataSha256: validation.metadataSha256,
            baseRelease: validation.baseRelease,
          }
        : {}),
    };
  }
  if (validation.reason) {
    return {
      found: false,
      invalid: true,
      reason: validation.reason,
      reference,
    };
  }

  return { found: false, reference };
}

function pushBaseManifest({
  appVersion,
  platform,
  metadataPath,
  sourceCommit = '',
  buildId = '',
  buildNumber = '',
  profile = '',
  project = '',
  packageSha256 = '',
  channel = '',
  checkConflict = false,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  createdAt,
  execFileSyncImpl = execFileSync,
}) {
  if (typeof metadataPath !== 'string' || metadataPath.trim().length === 0) {
    throw new Error('metadataPath must be a non-empty string');
  }
  if (!fs.existsSync(metadataPath) || !fs.statSync(metadataPath).isFile()) {
    throw new Error(`metadataPath file not found: ${metadataPath}`);
  }

  const metadataBytes = fs.readFileSync(metadataPath);
  if (metadataBytes.length === 0) {
    throw new Error(`metadataPath file is empty: ${metadataPath}`);
  }
  try {
    const parsed = JSON.parse(metadataBytes.toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('metadata.json must contain a JSON object');
    }
  } catch (error) {
    throw new Error(
      `Invalid metadata JSON at ${metadataPath}: ${error.message}`,
      { cause: error },
    );
  }

  const validPlatform = assertValidPlatform(platform);
  const validVersion = assertValidAppVersion(appVersion);
  const tag = getOciTag({ appVersion: validVersion, platform: validPlatform });
  const reference = getOciReference({
    appVersion: validVersion,
    platform: validPlatform,
    registry,
    repository,
  });
  const metadataSha256 = crypto
    .createHash('sha256')
    .update(metadataBytes)
    .digest('hex');

  const trimmedBuildId = buildId ? String(buildId).trim() : '';
  const trimmedBuildNumber = buildNumber ? String(buildNumber).trim() : '';
  const trimmedProfile = profile ? String(profile).trim() : '';
  const trimmedProject = project ? String(project).trim() : '';
  const trimmedPackageSha256 = packageSha256
    ? String(packageSha256).trim().toLowerCase()
    : '';
  if (trimmedPackageSha256 && !SHA256_HEX_RE.test(trimmedPackageSha256)) {
    throw new Error(
      `Invalid packageSha256 "${packageSha256}". Expected 64-char sha256 hex`,
    );
  }
  const trimmedChannel = channel ? String(channel).trim() : '';

  const baseRelease = {
    schemaVersion: 1,
    appVersion: validVersion,
    platform: validPlatform,
    sourceCommit: sourceCommit ? String(sourceCommit).trim() : '',
    metadataSha256,
    createdAt: createdAt || new Date().toISOString(),
    ...(trimmedBuildId ? { buildId: trimmedBuildId } : {}),
    ...(trimmedBuildNumber ? { buildNumber: trimmedBuildNumber } : {}),
    ...(trimmedProfile ? { profile: trimmedProfile } : {}),
    ...(trimmedProject ? { project: trimmedProject } : {}),
    ...(trimmedPackageSha256 ? { packageSha256: trimmedPackageSha256 } : {}),
    ...(trimmedChannel ? { channel: trimmedChannel } : {}),
  };

  if (checkConflict) {
    const inspectDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ota-base-oci-check-'),
    );
    try {
      const existing = checkOrPullBaseManifest({
        appVersion: validVersion,
        platform: validPlatform,
        outputDir: inspectDir,
        registry,
        repository,
        execFileSyncImpl,
      });
      if (existing.invalid) {
        throw new Error(
          `Refusing to overwrite invalid existing OTA base manifest at ${reference}: ${existing.reason}`,
        );
      }
      if (existing.found) {
        const existingSha256 =
          existing.metadataSha256 ||
          crypto
            .createHash('sha256')
            .update(fs.readFileSync(existing.metadataPath))
            .digest('hex');
        const existingBuildId = existing.baseRelease?.buildId || '';
        if (existingSha256 !== metadataSha256) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} has metadataSha256=${existingSha256}, refusing to overwrite with ${metadataSha256}`,
          );
        }
        if (
          trimmedBuildId &&
          existingBuildId &&
          existingBuildId !== trimmedBuildId
        ) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} belongs to buildId=${existingBuildId}, refusing to overwrite with buildId=${trimmedBuildId}`,
          );
        }
        return {
          pushed: false,
          alreadyExists: true,
          idempotent: true,
          reference,
          metadataSha256,
          baseRelease: existing.baseRelease || baseRelease,
        };
      }
    } finally {
      fs.rmSync(inspectDir, { recursive: true, force: true });
    }
  }

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-base-oci-'));
  let pushOutput = '';
  try {
    fs.writeFileSync(
      path.join(stagingDir, 'base-metadata.json'),
      metadataBytes,
    );
    fs.writeFileSync(
      path.join(stagingDir, 'base-release.json'),
      JSON.stringify(baseRelease, null, 2),
    );

    const args = [
      'push',
      '--artifact-type',
      OCI_ARTIFACT_TYPE,
      '--annotation',
      `org.opencontainers.image.version=${tag}`,
      '--annotation',
      `org.opencontainers.image.description=OneKey OTA base bundle metadata for ${validPlatform} ${validVersion}`,
      '--annotation',
      `org.onekey.ota.metadata_sha256=${metadataSha256}`,
    ];
    if (baseRelease.sourceCommit) {
      args.push(
        '--annotation',
        `org.opencontainers.image.revision=${baseRelease.sourceCommit}`,
      );
    }
    if (trimmedBuildId) {
      args.push('--annotation', `org.onekey.ota.build_id=${trimmedBuildId}`);
    }
    if (trimmedProfile) {
      args.push('--annotation', `org.onekey.ota.profile=${trimmedProfile}`);
    }
    if (trimmedPackageSha256) {
      args.push(
        '--annotation',
        `org.onekey.ota.package_sha256=${trimmedPackageSha256}`,
      );
    }
    args.push(
      reference,
      'base-metadata.json:application/vnd.onekey.ota-base-bundle.metadata.v1+json',
      'base-release.json:application/vnd.onekey.ota-base-bundle.release.v1+json',
    );

    try {
      pushOutput =
        execFileSyncImpl('oras', args, {
          cwd: stagingDir,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }) || '';
    } catch (error) {
      throw new Error(
        `Failed to push OTA base manifest to ${reference}: ${formatExecError(error)}`,
        { cause: error },
      );
    }
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }

  const digest = parseOrasDigest(pushOutput);
  return {
    pushed: true,
    reference,
    ...(digest ? { digest } : {}),
    metadataSha256,
    baseRelease,
  };
}

function parseCliArgs(argv) {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    return { command: 'help', options: {} };
  }

  const command = argv[0];
  const flagMap = {
    '--app-version': 'appVersion',
    '--platform': 'platform',
    '--output-dir': 'outputDir',
    '--metadata-path': 'metadataPath',
    '--source-commit': 'sourceCommit',
    '--build-id': 'buildId',
    '--build-number': 'buildNumber',
    '--profile': 'profile',
    '--project': 'project',
    '--package-sha256': 'packageSha256',
    '--channel': 'channel',
    '--expected-digest': 'expectedDigest',
    '--registry': 'registry',
    '--repository': 'repository',
  };
  const boolFlags = {
    '--require-release-record': 'requireReleaseRecord',
    '--check-conflict': 'checkConflict',
    '--no-check-conflict': 'noCheckConflict',
  };

  const options = {};
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      return { command: 'help', options: {} };
    }
    if (boolFlags[arg]) {
      options[boolFlags[arg]] = true;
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
      const optionKey = flagMap[flag];
      if (!optionKey) {
        throw new Error(`Unknown argument: ${flag}`);
      }
      options[optionKey] = value;
    }
  }

  return { command, options };
}

function printUsage() {
  console.log(
    [
      'Usage: node development/scripts/ota-base-bundle-oci.js <command> [options]',
      '',
      'Commands:',
      '  is-supported --app-version <ver>',
      '  tag --app-version <ver> --platform <desktop|ios|android>',
      '  reference --app-version <ver> --platform <desktop|ios|android> [--registry <reg>] [--repository <repo>]',
      '  pull --app-version <ver> --platform <desktop|ios|android> --output-dir <dir> [--expected-digest <sha256:...>] [--require-release-record]',
      '  push --app-version <ver> --platform <desktop|ios|android> --metadata-path <path> [--source-commit <sha>] [--build-id <id>] [--build-number <num>] [--profile <name>] [--project <slug>] [--package-sha256 <hex>]',
    ].join('\n'),
  );
}

function runCli(argv = process.argv.slice(2)) {
  const { command, options } = parseCliArgs(argv);
  switch (command) {
    case 'help': {
      printUsage();
      return 0;
    }
    case 'is-supported': {
      console.log(String(isIncrementalSupported(options.appVersion)));
      return 0;
    }
    case 'tag': {
      console.log(getOciTag(options));
      return 0;
    }
    case 'reference': {
      console.log(getOciReference(options));
      return 0;
    }
    case 'pull': {
      if (!isIncrementalSupported(options.appVersion)) {
        console.log(
          JSON.stringify({
            found: false,
            skipped: true,
            reason: `Incremental OTA requires version >= ${MIN_BASE_VERSION}`,
          }),
        );
        return 0;
      }
      const result = checkOrPullBaseManifest(options);
      console.log(JSON.stringify(result));
      return 0;
    }
    case 'push': {
      if (!isIncrementalSupported(options.appVersion)) {
        throw new Error(
          `Cannot push OTA base manifest for ${options.appVersion}: requires version >= ${MIN_BASE_VERSION}`,
        );
      }
      const result = pushBaseManifest({
        ...options,
        checkConflict: !options.noCheckConflict,
      });
      console.log(JSON.stringify(result));
      return 0;
    }
    default: {
      throw new Error(`Unknown command: ${command}`);
    }
  }
}

if (require.main === module) {
  try {
    const code = runCli();
    process.exit(code);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

module.exports = {
  MIN_BASE_VERSION,
  OCI_ARTIFACT_TYPE,
  OCI_REGISTRY,
  OCI_REPOSITORY,
  SUPPORTED_PLATFORMS,
  assertValidDigest,
  checkOrPullBaseManifest,
  getOciDigestReference,
  getOciReference,
  getOciTag,
  isIncrementalSupported,
  parseCliArgs,
  parseOrasDigest,
  pushBaseManifest,
  runCli,
};
