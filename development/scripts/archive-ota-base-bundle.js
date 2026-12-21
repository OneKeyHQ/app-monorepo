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
  sha256Buffer,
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
const MOBILE_ROOT_FILES = new Set([
  'common.bundle',
  'background.bundle',
  'module-id-map.json',
]);
const MOBILE_ROOT_PREFIXES = [
  'segments/',
  'segments-background/',
  'web-embed/',
];

const hashFile = (filePath, algorithm = 'sha256') =>
  crypto.createHash(algorithm).update(fs.readFileSync(filePath)).digest('hex');

const sortKeys = (obj) =>
  Object.fromEntries(
    Object.keys(obj)
      .toSorted()
      .map((k) => [k, obj[k]]),
  );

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
      `App version "${String(appVersion)}" requires >= ${MIN_BASE_VERSION}`,
    );
  }
  return trimmed;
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
  const status = String(record.status || '').toUpperCase();
  const actualPlatform = String(record.platform || '').toLowerCase();
  const actualProfile = String(record.buildProfile || '').trim();
  const actualVersion = String(record.appVersion || '')
    .trim()
    .replace(/^v/, '');
  const actualBuildNumber = String(record.appBuildVersion || '').trim();
  const actualCommit = String(record.gitCommitHash || '')
    .trim()
    .toLowerCase();
  const envMap = record.env || record.metadata?.env || {};

  if (!buildId || actualId !== String(buildId).trim()) {
    throw new Error(
      `EAS build ID mismatch: expected "${String(buildId)}", got "${actualId}"`,
    );
  }
  if (status !== 'FINISHED') {
    throw new Error(`EAS build ${actualId} is not FINISHED (status=${status})`);
  }
  if (actualPlatform !== platform) {
    throw new Error(
      `EAS build ${actualId} platform mismatch: expected "${platform}", got "${actualPlatform}"`,
    );
  }
  if (actualProfile !== OFFICIAL_MOBILE_PROFILE) {
    throw new Error(
      `EAS build ${actualId} profile "${actualProfile}" is not approved; only "${OFFICIAL_MOBILE_PROFILE}" is allowed`,
    );
  }
  if (
    String(envMap.ONEKEY_ALLOW_SKIP_GPG_VERIFICATION || '').toLowerCase() ===
      'true' ||
    String(record.metadata?.allowSkipGpgVerification || '').toLowerCase() ===
      'true'
  ) {
    throw new Error(
      `EAS build ${actualId} has ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=true`,
    );
  }
  if (actualVersion !== validVersion) {
    throw new Error(
      `EAS build ${actualId} appVersion mismatch: expected "${validVersion}", got "${actualVersion}"`,
    );
  }
  if (buildNumber && actualBuildNumber !== String(buildNumber).trim()) {
    throw new Error(
      `EAS build ${actualId} appBuildVersion mismatch: expected "${String(buildNumber)}", got "${actualBuildNumber}"`,
    );
  }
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
  if (expectedProject && !projectCandidates.includes(expectedProject.trim())) {
    throw new Error(
      `EAS build ${actualId} project mismatch: expected "${expectedProject.trim()}", got [${projectCandidates.join(', ')}]`,
    );
  }

  const buildUrl = String(record.artifacts?.buildUrl || '').trim();
  if (!allowLocalArtifactOnly) {
    if (!buildUrl || new URL(buildUrl).protocol !== 'https:') {
      throw new Error(`EAS build ${actualId} requires an HTTPS buildUrl`);
    }
  }

  return {
    buildId: actualId,
    platform,
    appVersion: validVersion,
    buildNumber: actualBuildNumber || String(buildNumber || '').trim(),
    profile: actualProfile,
    sourceCommit: validCommit,
    project: projectCandidates[0] || '',
    buildUrl,
  };
}

const isStandardMobileEntry = (rel) =>
  MOBILE_ROOT_FILES.has(rel) ||
  MOBILE_ROOT_PREFIXES.some((prefix) => rel.startsWith(prefix));

function mapIosEntryToMetadataKey(entryName, appRootPrefix) {
  if (!entryName.startsWith(appRootPrefix)) return null;
  const rel = entryName.slice(appRootPrefix.length);
  if (!rel || rel.includes('..') || rel.startsWith('/')) return null;
  if (rel === 'main.jsbundle' || rel === 'main.jsbundle.hbc') {
    return 'main.jsbundle.hbc';
  }
  if (isStandardMobileEntry(rel)) return rel;
  if (rel.startsWith('assets/')) {
    return rel.startsWith('assets/assets/') ? rel : `assets/${rel}`;
  }
  return null;
}

function mapAndroidAabEntryToMetadataKey(entryName) {
  if (!entryName.startsWith('base/assets/')) return null;
  const rel = entryName.slice('base/assets/'.length);
  if (!rel || rel.includes('..') || rel.startsWith('/')) return null;
  if (rel === 'index.android.bundle' || rel === 'main.jsbundle.hbc') {
    return 'main.jsbundle.hbc';
  }
  if (
    (isStandardMobileEntry(rel) || rel.startsWith('assets/')) &&
    !isBuiltinNonPreservedFile('android', rel)
  ) {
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
  const entries = execFileSyncImpl('unzip', ['-Z1', archivePath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.endsWith('/'));

  let iosAppPrefix = '';
  if (platform === 'ios') {
    const match = entries
      .map((entry) => entry.match(/^(Payload\/[^/]+\.app\/)/))
      .find(Boolean);
    if (!match) {
      throw new Error(`Unable to locate Payload/<App>.app/ in ${archivePath}`);
    }
    iosAppPrefix = match[1];
  }

  const metadata = {};
  for (const entryName of entries) {
    const key =
      platform === 'ios'
        ? mapIosEntryToMetadataKey(entryName, iosAppPrefix)
        : mapAndroidAabEntryToMetadataKey(entryName);
    if (key && !key.endsWith('.DS_Store') && key !== 'metadata.json') {
      const bytes = execFileSyncImpl('unzip', ['-p', archivePath, entryName], {
        maxBuffer: 256 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      metadata[key] = sha256Buffer(bytes);
    }
  }
  if (!metadata['main.jsbundle.hbc']) {
    throw new Error(
      `Extracted ${platform} metadata is missing main.jsbundle.hbc`,
    );
  }
  const sorted = sortKeys(metadata);
  validateFullMetadataSpec(sorted, platform, 'base-metadata.json');
  return sorted;
}

function buildDesktopBaseMetadataFromDir(rendererDir) {
  const resolvedDir = path.resolve(rendererDir);
  if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
    throw new Error(`Desktop renderer directory not found: ${resolvedDir}`);
  }
  const metadata = {};
  const walk = (dirPath, relPrefix) => {
    const entries = fs
      .readdirSync(dirPath, { withFileTypes: true })
      .toSorted((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)));
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) {
        throw new Error(`Refusing symlink in desktop renderer: ${relPath}`);
      }
      if (entry.isDirectory()) {
        walk(fullPath, relPath);
      } else if (
        entry.isFile() &&
        relPath !== 'metadata.json' &&
        !DESKTOP_IGNORE_SUFFIXES.some((s) => relPath.endsWith(s)) &&
        !isBuiltinNonPreservedFile('electron', relPath)
      ) {
        metadata[relPath] = hashFile(fullPath, 'sha512');
      }
    }
  };
  walk(resolvedDir, '');
  if (!metadata['index.html']) {
    throw new Error(`Desktop renderer is missing index.html: ${resolvedDir}`);
  }
  const sorted = sortKeys(metadata);
  validateFullMetadataSpec(sorted, 'electron', 'base-metadata.json');
  return sorted;
}

function fetchEasBuildRecord({
  buildId,
  easCliPath,
  execFileSyncImpl = execFileSync,
}) {
  const cli =
    easCliPath ||
    path.resolve(
      __dirname,
      '../../.github/tools/eas-cli/node_modules/eas-cli/bin/run',
    );
  if (!fs.existsSync(cli)) throw new Error(`Locked EAS CLI not found: ${cli}`);
  const out = String(
    execFileSyncImpl(
      process.execPath,
      [cli, 'build:view', String(buildId).trim(), '--json'],
      {
        cwd: path.resolve(__dirname, '../../apps/mobile'),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    ) || '',
  ).trim();
  const idx = out.indexOf('{');
  if (idx < 0) throw new Error('EAS build:view returned no JSON object');
  return JSON.parse(out.slice(idx));
}

function finalizeArchive({
  metadata,
  dryRun,
  registry,
  repository,
  execFileSyncImpl,
  ...provenance
}) {
  const metadataJson = stableStringify(metadata, undefined, 2);
  const metadataSha256 = sha256Buffer(Buffer.from(metadataJson, 'utf8'));
  const fileCount = Object.keys(metadata).length;
  if (dryRun) {
    return {
      dryRun: true,
      pushed: false,
      ...provenance,
      metadataSha256,
      fileCount,
    };
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-archive-push-'));
  try {
    const metadataPath = path.join(tmpDir, 'base-metadata.json');
    fs.writeFileSync(metadataPath, metadataJson, 'utf8');
    return {
      ...pushBaseManifest({
        ...provenance,
        metadataPath,
        checkConflict: true,
        registry,
        repository,
        execFileSyncImpl,
      }),
      fileCount,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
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
    let resolvedArtifact = artifactPath ? path.resolve(artifactPath) : '';
    if (!resolvedArtifact) {
      resolvedArtifact = path.join(
        tmpDir,
        `${verified.buildId}.${platform === 'ios' ? 'ipa' : 'aab'}`,
      );
      execFileSyncImpl(
        'curl',
        [
          '--fail',
          '--silent',
          '--show-error',
          '--location',
          '--output',
          resolvedArtifact,
          verified.buildUrl,
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
    }
    const packageSha256 = hashFile(resolvedArtifact, 'sha256');
    const metadata = extractMobileBaseMetadataFromArchive({
      platform,
      archivePath: resolvedArtifact,
      execFileSyncImpl,
    });
    return finalizeArchive({
      metadata,
      dryRun,
      registry,
      repository,
      execFileSyncImpl,
      appVersion: verified.appVersion,
      platform: verified.platform,
      sourceCommit: verified.sourceCommit,
      buildId: verified.buildId,
      buildNumber: verified.buildNumber,
      profile: verified.profile,
      project: verified.project,
      packageSha256,
    });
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
      'Refusing desktop build with ONEKEY_ALLOW_SKIP_GPG_VERIFICATION=true',
    );
  }
  const validVersion = assertSupportedVersion(appVersion);
  const validCommit = assertCommitSha(sourceCommit);
  const trimmedBuildId = typeof buildId === 'string' ? buildId.trim() : '';
  if (!trimmedBuildId)
    throw new Error('Desktop base archival requires buildId');
  const metadata = buildDesktopBaseMetadataFromDir(rendererDir);
  const packageSha256 = sha256Buffer(
    Buffer.from(
      Object.entries(metadata)
        .map(([k, v]) => `${k}:${v}\n`)
        .join(''),
      'utf8',
    ),
  );
  return finalizeArchive({
    metadata,
    dryRun,
    registry,
    repository,
    execFileSyncImpl,
    appVersion: validVersion,
    platform: 'desktop',
    sourceCommit: validCommit,
    buildId: trimmedBuildId,
    buildNumber: String(buildNumber || '').trim(),
    profile: OFFICIAL_DESKTOP_PROFILE,
    packageSha256,
  });
}

function runCli(argv = process.argv.slice(2)) {
  const command = argv[0] || 'help';
  const flags = {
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
      const eq = arg.indexOf('=');
      const flag = eq >= 0 ? arg.slice(0, eq) : arg;
      const key = flags[flag];
      if (!key) throw new Error(`Unknown argument: ${flag}`);
      options[key] = eq >= 0 ? arg.slice(eq + 1) : argv[(i += 1)];
    }
  }
  if (command === 'mobile') {
    console.log(JSON.stringify(archiveMobileBase(options), null, 2));
    return 0;
  }
  if (command === 'desktop') {
    console.log(JSON.stringify(archiveDesktopBase(options), null, 2));
    return 0;
  }
  console.log(
    'Usage: node development/scripts/archive-ota-base-bundle.js <mobile|desktop> [options]',
  );
  return 0;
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
