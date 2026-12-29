#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */
/* cspell:words opencontainers oras */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OCI_REGISTRY = 'ghcr.io';
const OCI_REPOSITORY = 'onekeyhq/ota-base-bundle';
const OCI_ARTIFACT_TYPE = 'application/vnd.onekey.ota-base-bundle.v1';
const PINNED_MANIFESTS_DIR = '.github/ota-base-manifests';
const MIN_BASE_VERSION = '6.8.0';
const SUPPORTED_PLATFORMS = Object.freeze(['desktop', 'ios', 'android']);
const SHA256_DIGEST_RE = /^sha256:[0-9a-f]{64}$/i;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i;
const GITHUB_REPO_RE = /^[^/\s]+\/[^/\s]+$/;
const TRUSTED_PIN_REFS = new Set(['x', 'refs/heads/x']);
const STABLE_SEMVER_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function parseStableSemver(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(STABLE_SEMVER_RE);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemverTuple(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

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
  if (!parseStableSemver(trimmed)) {
    throw new Error(`Invalid semver appVersion: "${appVersion}"`);
  }
  return trimmed.replace(/^v/, '');
}

function isIncrementalSupported(appVersion) {
  const parsed = parseStableSemver(appVersion);
  const minTuple = parseStableSemver(MIN_BASE_VERSION);
  return Boolean(
    parsed && minTuple && compareSemverTuple(parsed, minTuple) >= 0,
  );
}

function getOciTag({ appVersion, platform }) {
  const validPlatform = assertValidPlatform(platform);
  const validVersion = assertValidAppVersion(appVersion);
  return `v${validVersion}-${validPlatform}`;
}

function getImmutableOciTag({
  appVersion,
  platform,
  metadataSha256,
  baseBundleSha256,
  buildId = '',
}) {
  const baseTag = getOciTag({ appVersion, platform });
  const suffix = crypto
    .createHash('sha256')
    .update(
      `${String(metadataSha256 || '').toLowerCase()}:${String(baseBundleSha256 || '').toLowerCase()}:${String(buildId || '').trim()}`,
    )
    .digest('hex')
    .slice(0, 12);
  return `${baseTag}-${suffix}`;
}

function getPinnedManifestRecordPath({ appVersion, platform }) {
  const validPlatform = assertValidPlatform(platform);
  const validVersion = assertValidAppVersion(appVersion);
  return `${PINNED_MANIFESTS_DIR}/v${validVersion}-${validPlatform}.json`;
}

function getOciReference({
  appVersion,
  platform,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  tag = '',
}) {
  if (typeof registry !== 'string' || registry.trim().length === 0) {
    throw new Error('registry must be a non-empty string');
  }
  if (typeof repository !== 'string' || repository.trim().length === 0) {
    throw new Error('repository must be a non-empty string');
  }
  const resolvedTag = tag || getOciTag({ appVersion, platform });
  return `${registry.trim()}/${repository.trim()}:${resolvedTag}`;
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
  const streamParts = [];
  if (error?.stderr) streamParts.push(String(error.stderr).trim());
  if (error?.stdout) streamParts.push(String(error.stdout).trim());
  const registryOutput =
    streamParts.filter(Boolean).join('\n') ||
    (error?.message ? String(error.message).trim() : '');
  return /manifest unknown|name unknown|reference not found|failed to resolve digest:\s*not found|:\s*not found(?:\s|$)|\b404\s+not\s+found\b|status(?:\s+code)?[:=\s]+404\b/i.test(
    registryOutput,
  );
}

const MAX_BASE_BUNDLE_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_BASE_BUNDLE_TAR_ENTRIES = 8192;

function sha256File(filePath) {
  return crypto
    .createHash('sha256')
    .update(fs.readFileSync(filePath))
    .digest('hex');
}

function validateAndExtractBaseBundleTar({
  archivePath,
  extractDir,
  validPlatform,
  parsedMetadata,
}) {
  const stat = fs.lstatSync(archivePath, { throwIfNoEntry: false });
  if (
    !stat?.isFile() ||
    stat.size <= 0 ||
    stat.size > MAX_BASE_BUNDLE_ARCHIVE_BYTES
  ) {
    return { valid: false, reason: 'Invalid or oversized base-bundle.tar.gz' };
  }
  let listing = '';
  try {
    listing = String(
      execFileSync('tar', ['-tvzf', archivePath], {
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      }) || '',
    );
  } catch (error) {
    return {
      valid: false,
      reason: `Failed to inspect base-bundle.tar.gz: ${formatExecError(error)}`,
    };
  }
  const lines = listing
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0 || lines.length > MAX_BASE_BUNDLE_TAR_ENTRIES) {
    return {
      valid: false,
      reason: `Invalid base-bundle.tar.gz entry count (${lines.length})`,
    };
  }
  for (const line of lines) {
    const modeChar = line[0];
    if (modeChar !== '-' && modeChar !== 'd') {
      return {
        valid: false,
        reason: `Refusing non-regular entry in base-bundle.tar.gz: ${line}`,
      };
    }
    const nameMatch =
      line.match(/^(?:\S+\s+){8}(.+)$/) || line.match(/^(?:\S+\s+){5}(.+)$/);
    const rawEntryPath = nameMatch ? nameMatch[1].trim() : '';
    const cleaned = rawEntryPath.replace(/^\.\//, '');
    if (
      cleaned.startsWith('/') ||
      cleaned.includes('\\') ||
      cleaned.includes('\0') ||
      cleaned.split('/').includes('..')
    ) {
      return {
        valid: false,
        reason: `Unsafe entry path in base-bundle.tar.gz: ${rawEntryPath}`,
      };
    }
  }

  fs.rmSync(extractDir, { recursive: true, force: true });
  fs.mkdirSync(extractDir, { recursive: true });
  try {
    execFileSync('tar', ['-xzf', archivePath, '-C', extractDir], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    fs.rmSync(extractDir, { recursive: true, force: true });
    return {
      valid: false,
      reason: `Failed to extract base-bundle.tar.gz: ${formatExecError(error)}`,
    };
  }

  const hashAlg = validPlatform === 'desktop' ? 'sha512' : 'sha256';
  const reservedKeys = new Set([
    'requiresBackgroundBundle',
    'backgroundProtocolVersion',
    'requiresCommonBundle',
    'bundleFormat',
    'storageSchemaVersion',
  ]);
  const contentRoot =
    validPlatform === 'desktop' ? path.join(extractDir, 'build') : extractDir;
  const resolvedRoot = path.resolve(contentRoot);

  for (const [key, expectedHash] of Object.entries(parsedMetadata)) {
    if (!reservedKeys.has(key)) {
      const filePath = path.resolve(resolvedRoot, key);
      if (!filePath.startsWith(`${resolvedRoot}${path.sep}`)) {
        fs.rmSync(extractDir, { recursive: true, force: true });
        return { valid: false, reason: `Unsafe metadata key: ${key}` };
      }
      const fstat = fs.lstatSync(filePath, { throwIfNoEntry: false });
      if (!fstat?.isFile()) {
        fs.rmSync(extractDir, { recursive: true, force: true });
        return {
          valid: false,
          reason: `base-bundle.tar.gz missing metadata file: ${key}`,
        };
      }
      const actualHash = crypto
        .createHash(hashAlg)
        .update(fs.readFileSync(filePath))
        .digest('hex');
      if (actualHash !== String(expectedHash).toLowerCase()) {
        fs.rmSync(extractDir, { recursive: true, force: true });
        return {
          valid: false,
          reason: `base-bundle.tar.gz hash mismatch for ${key}`,
        };
      }
    }
  }

  return { valid: true, baseBundleDir: extractDir };
}

function validatePinnedBaseRecord(
  rawRecord,
  {
    appVersion,
    platform,
    registry = OCI_REGISTRY,
    repository = OCI_REPOSITORY,
  },
) {
  if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) {
    throw new Error('Pinned OTA base record must be a JSON object');
  }
  if (rawRecord.schemaVersion !== 1) {
    throw new Error(
      `Pinned OTA base record schemaVersion must be 1 (got ${String(rawRecord.schemaVersion)})`,
    );
  }
  const validPlatform = assertValidPlatform(platform);
  const validVersion = assertValidAppVersion(appVersion);
  const expectedRegistry = String(registry || '').trim();
  const expectedRepository = String(repository || '').trim();

  if (
    String(rawRecord.appVersion || '')
      .trim()
      .replace(/^v/, '') !== validVersion
  ) {
    throw new Error(
      `Pinned OTA base record appVersion mismatch: expected ${validVersion}, got ${String(rawRecord.appVersion || '')}`,
    );
  }
  if (
    String(rawRecord.platform || '')
      .trim()
      .toLowerCase() !== validPlatform
  ) {
    throw new Error(
      `Pinned OTA base record platform mismatch: expected ${validPlatform}, got ${String(rawRecord.platform || '')}`,
    );
  }
  const recRegistry = String(rawRecord.registry || '').trim();
  if (recRegistry !== expectedRegistry) {
    throw new Error(
      `Pinned OTA base record registry mismatch: expected ${expectedRegistry}, got ${recRegistry}`,
    );
  }
  const recRepository = String(rawRecord.repository || '').trim();
  if (recRepository !== expectedRepository) {
    throw new Error(
      `Pinned OTA base record repository mismatch: expected ${expectedRepository}, got ${recRepository}`,
    );
  }
  const manifestDigest = assertValidDigest(rawRecord.manifestDigest);
  const expectedPublishedRef = getOciDigestReference({
    digest: manifestDigest,
    registry: expectedRegistry,
    repository: expectedRepository,
  });
  if (
    rawRecord.publishedReference !== undefined &&
    String(rawRecord.publishedReference || '').trim() !== expectedPublishedRef
  ) {
    throw new Error(
      `Pinned OTA base record publishedReference mismatch: expected ${expectedPublishedRef}, got ${String(rawRecord.publishedReference || '')}`,
    );
  }
  const metadataSha256 = String(rawRecord.metadataSha256 || '')
    .trim()
    .toLowerCase();
  if (!SHA256_HEX_RE.test(metadataSha256)) {
    throw new Error('Pinned OTA base record has invalid metadataSha256');
  }
  const baseBundleSha256 = String(rawRecord.baseBundleSha256 || '')
    .trim()
    .toLowerCase();
  if (!SHA256_HEX_RE.test(baseBundleSha256)) {
    throw new Error('Pinned OTA base record has invalid baseBundleSha256');
  }
  const assetIndexSha256 = rawRecord.assetIndexSha256
    ? String(rawRecord.assetIndexSha256).trim().toLowerCase()
    : '';
  if (assetIndexSha256 && !SHA256_HEX_RE.test(assetIndexSha256)) {
    throw new Error('Pinned OTA base record has invalid assetIndexSha256');
  }
  const sourceCommit = String(rawRecord.sourceCommit || '')
    .trim()
    .toLowerCase();
  if (!COMMIT_SHA_RE.test(sourceCommit)) {
    throw new Error('Pinned OTA base record has invalid sourceCommit');
  }
  const buildId = String(rawRecord.buildId || '').trim();
  if (!buildId) {
    throw new Error('Pinned OTA base record is missing buildId');
  }
  const packageSha256 = String(rawRecord.packageSha256 || '')
    .trim()
    .toLowerCase();
  if (!SHA256_HEX_RE.test(packageSha256)) {
    throw new Error('Pinned OTA base record has invalid packageSha256');
  }
  return {
    schemaVersion: 1,
    appVersion: validVersion,
    platform: validPlatform,
    registry: expectedRegistry,
    repository: expectedRepository,
    manifestDigest,
    publishedReference: expectedPublishedRef,
    metadataSha256,
    baseBundleSha256,
    ...(assetIndexSha256 ? { assetIndexSha256 } : {}),
    sourceCommit,
    buildId,
    ...(rawRecord.buildNumber
      ? { buildNumber: String(rawRecord.buildNumber).trim() }
      : {}),
    ...(rawRecord.profile ? { profile: String(rawRecord.profile).trim() } : {}),
    ...(rawRecord.project ? { project: String(rawRecord.project).trim() } : {}),
    packageSha256,
  };
}

function fetchTrustedPinnedBaseRecord({
  repo,
  appVersion,
  platform,
  trustedRef = 'x',
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  execFileSyncImpl = execFileSync,
}) {
  const expectedRepo = String(repo || '').trim();
  if (!GITHUB_REPO_RE.test(expectedRepo)) {
    throw new Error(`Invalid GitHub repository "${String(repo)}"`);
  }
  const normalizedRef = String(trustedRef || '').trim();
  if (!TRUSTED_PIN_REFS.has(normalizedRef)) {
    throw new Error(
      `Untrusted OTA base record ref "${normalizedRef}": only protected branch "x" is allowed`,
    );
  }
  const apiRef = 'x';
  const validPlatform = assertValidPlatform(platform);
  const validVersion = assertValidAppVersion(appVersion);
  const recordPath = getPinnedManifestRecordPath({
    appVersion: validVersion,
    platform: validPlatform,
  });

  let apiResponse;
  try {
    const raw = execFileSyncImpl(
      'gh',
      ['api', `repos/${expectedRepo}/contents/${recordPath}?ref=${apiRef}`],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    apiResponse = JSON.parse(String(raw || ''));
  } catch (error) {
    if (
      isManifestNotFoundError(error) ||
      /\b404\b/.test(formatExecError(error))
    ) {
      return {
        found: false,
        missingRecord: true,
        recordPath,
        trustedRef: apiRef,
        reason: `No CODEOWNERS-reviewed OTA base manifest record found at ${recordPath} on ${apiRef}`,
      };
    }
    return {
      found: false,
      invalid: true,
      recordPath,
      trustedRef: apiRef,
      reason: `Failed to fetch trusted OTA base record ${recordPath} from ${apiRef}: ${formatExecError(error)}`,
    };
  }

  if (
    !apiResponse ||
    apiResponse.type !== 'file' ||
    apiResponse.path !== recordPath ||
    apiResponse.encoding !== 'base64' ||
    typeof apiResponse.content !== 'string'
  ) {
    return {
      found: false,
      invalid: true,
      recordPath,
      trustedRef: apiRef,
      reason: `Unexpected GitHub Contents API payload for ${recordPath} on ${apiRef}`,
    };
  }

  let parsed;
  try {
    const decoded = Buffer.from(
      apiResponse.content.replace(/\s+/g, ''),
      'base64',
    ).toString('utf8');
    parsed = JSON.parse(decoded);
  } catch (error) {
    return {
      found: false,
      invalid: true,
      recordPath,
      trustedRef: apiRef,
      reason: `Invalid JSON in trusted OTA base record ${recordPath} on ${apiRef}: ${error.message}`,
    };
  }

  try {
    const record = validatePinnedBaseRecord(parsed, {
      appVersion: validVersion,
      platform: validPlatform,
      registry,
      repository,
    });
    return {
      found: true,
      record,
      recordPath,
      trustedRef: apiRef,
    };
  } catch (error) {
    return {
      found: false,
      invalid: true,
      recordPath,
      trustedRef: apiRef,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

function validatePulledBaseFiles({
  resolvedOutputDir,
  validVersion,
  validPlatform,
  expectedPinnedRecord = null,
  execFileSyncImpl = execFileSync,
}) {
  const metadataPath = path.join(resolvedOutputDir, 'base-metadata.json');
  const releasePath = path.join(resolvedOutputDir, 'base-release.json');
  const archivePath = path.join(resolvedOutputDir, 'base-bundle.tar.gz');
  const assetIndexPath = path.join(resolvedOutputDir, 'base-asset-index.json');
  const baseBundleDir = path.join(resolvedOutputDir, 'base-bundle');
  const invalidate = (reason) => {
    fs.rmSync(metadataPath, { force: true });
    fs.rmSync(archivePath, { force: true });
    fs.rmSync(baseBundleDir, { recursive: true, force: true });
    return { valid: false, reason };
  };

  if (
    !fs.existsSync(metadataPath) ||
    !fs.statSync(metadataPath).isFile() ||
    fs.statSync(metadataPath).size === 0
  ) {
    return invalidate(
      'Pulled OTA base manifest is missing or has empty base-metadata.json',
    );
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

  if (!fs.existsSync(releasePath) || !fs.statSync(releasePath).isFile()) {
    return invalidate(
      'Missing base-release.json provenance record in pulled OTA base manifest',
    );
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
  if (
    typeof baseRelease.baseBundleSha256 !== 'string' ||
    !SHA256_HEX_RE.test(baseRelease.baseBundleSha256)
  ) {
    return invalidate(
      'base-release.json missing valid baseBundleSha256 for whitelisted base bundle archive',
    );
  }
  if (
    !fs.existsSync(archivePath) ||
    !fs.statSync(archivePath).isFile() ||
    fs.statSync(archivePath).size === 0
  ) {
    return invalidate('Pulled OTA base manifest is missing base-bundle.tar.gz');
  }
  const actualArchiveSha256 = sha256File(archivePath);
  if (actualArchiveSha256 !== baseRelease.baseBundleSha256.toLowerCase()) {
    return invalidate(
      `base-bundle.tar.gz sha256 mismatch: expected ${baseRelease.baseBundleSha256}, got ${actualArchiveSha256}`,
    );
  }

  const hasAssetIndex =
    fs.existsSync(assetIndexPath) &&
    fs.statSync(assetIndexPath).isFile() &&
    fs.statSync(assetIndexPath).size > 0;
  let actualAssetIndexSha256 = '';
  if (hasAssetIndex) {
    actualAssetIndexSha256 = sha256File(assetIndexPath);
  }
  if (baseRelease.assetIndexSha256) {
    if (
      !hasAssetIndex ||
      actualAssetIndexSha256 !==
        String(baseRelease.assetIndexSha256).toLowerCase()
    ) {
      return invalidate(
        'base-asset-index.json missing or sha256 mismatch against base-release.json',
      );
    }
  }

  if (expectedPinnedRecord) {
    if (metadataSha256 !== expectedPinnedRecord.metadataSha256) {
      return invalidate(
        `Pulled base-metadata.json sha256 mismatch against pinned record: expected ${expectedPinnedRecord.metadataSha256}, got ${metadataSha256}`,
      );
    }
    if (actualArchiveSha256 !== expectedPinnedRecord.baseBundleSha256) {
      return invalidate(
        `Pulled base-bundle.tar.gz sha256 mismatch against pinned record: expected ${expectedPinnedRecord.baseBundleSha256}, got ${actualArchiveSha256}`,
      );
    }
    if (
      expectedPinnedRecord.assetIndexSha256 &&
      actualAssetIndexSha256 !== expectedPinnedRecord.assetIndexSha256
    ) {
      return invalidate(
        `Pulled base-asset-index.json sha256 mismatch against pinned record: expected ${expectedPinnedRecord.assetIndexSha256}, got ${actualAssetIndexSha256 || '(missing)'}`,
      );
    }
    if (
      String(baseRelease.sourceCommit || '')
        .trim()
        .toLowerCase() !== expectedPinnedRecord.sourceCommit
    ) {
      return invalidate(
        `Pulled base-release.json sourceCommit mismatch against pinned record: expected ${expectedPinnedRecord.sourceCommit}, got ${String(baseRelease.sourceCommit || '')}`,
      );
    }
    if (
      String(baseRelease.buildId || '').trim() !== expectedPinnedRecord.buildId
    ) {
      return invalidate(
        `Pulled base-release.json buildId mismatch against pinned record: expected ${expectedPinnedRecord.buildId}, got ${String(baseRelease.buildId || '')}`,
      );
    }
    if (
      String(baseRelease.packageSha256 || '')
        .trim()
        .toLowerCase() !== expectedPinnedRecord.packageSha256
    ) {
      return invalidate(
        `Pulled base-release.json packageSha256 mismatch against pinned record: expected ${expectedPinnedRecord.packageSha256}, got ${String(baseRelease.packageSha256 || '')}`,
      );
    }
  }

  const extracted = validateAndExtractBaseBundleTar({
    archivePath,
    extractDir: baseBundleDir,
    validPlatform,
    parsedMetadata,
    execFileSyncImpl,
  });
  if (!extracted.valid) {
    return invalidate(extracted.reason);
  }

  return {
    valid: true,
    metadataPath,
    metadataSha256,
    baseBundleArchivePath: archivePath,
    baseBundleSha256: actualArchiveSha256,
    baseBundleDir: extracted.baseBundleDir,
    baseRelease,
    ...(hasAssetIndex ? { assetIndexPath } : {}),
  };
}

function checkOrPullBaseManifest({
  appVersion,
  platform,
  outputDir,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  tag = '',
  expectedDigest = '',
  expectedPinnedRecord = null,
  requireReleaseRecord: _requireReleaseRecord = true,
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
        tag,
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
    expectedPinnedRecord,
    execFileSyncImpl,
  });
  if (validation.valid) {
    return {
      found: true,
      metadataPath: validation.metadataPath,
      baseBundleDir: validation.baseBundleDir,
      baseBundleArchivePath: validation.baseBundleArchivePath,
      baseBundleSha256: validation.baseBundleSha256,
      reference,
      ...(validation.assetIndexPath
        ? { assetIndexPath: validation.assetIndexPath }
        : {}),
      metadataSha256: validation.metadataSha256,
      baseRelease: validation.baseRelease,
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

function pullPinnedBaseManifest({
  repo,
  appVersion,
  platform,
  outputDir,
  trustedRef = 'x',
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  execFileSyncImpl = execFileSync,
}) {
  const lookup = fetchTrustedPinnedBaseRecord({
    repo,
    appVersion,
    platform,
    trustedRef,
    registry,
    repository,
    execFileSyncImpl,
  });
  if (!lookup.found) {
    return lookup;
  }
  const pulled = checkOrPullBaseManifest({
    appVersion,
    platform,
    outputDir,
    registry: lookup.record.registry,
    repository: lookup.record.repository,
    expectedDigest: lookup.record.manifestDigest,
    expectedPinnedRecord: lookup.record,
    execFileSyncImpl,
  });
  return {
    ...pulled,
    recordPath: lookup.recordPath,
    trustedRef: lookup.trustedRef,
    manifestDigest: lookup.record.manifestDigest,
    pinnedRecord: lookup.record,
  };
}

function resolveOrasReference(reference, execFileSyncImpl = execFileSync) {
  try {
    const out = execFileSyncImpl('oras', ['resolve', reference], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const digest = parseOrasDigest(String(out || ''));
    if (!digest) {
      throw new Error(
        `Failed to parse OCI manifest digest from oras resolve ${reference}`,
      );
    }
    return { found: true, digest };
  } catch (error) {
    if (isManifestNotFoundError(error)) {
      return { found: false, digest: '' };
    }
    throw new Error(
      `Failed to resolve OTA base manifest at ${reference}: ${formatExecError(error)}`,
      { cause: error },
    );
  }
}

function resolveOrasDigest(reference, execFileSyncImpl = execFileSync) {
  try {
    const resolved = resolveOrasReference(reference, execFileSyncImpl);
    return resolved.found ? resolved.digest : '';
  } catch {
    return '';
  }
}

function buildPinnedBaseRecord({
  appVersion,
  platform,
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  manifestDigest,
  baseRelease,
}) {
  const validDigest = assertValidDigest(manifestDigest);
  const pinnedReference = getOciDigestReference({
    digest: validDigest,
    registry,
    repository,
  });
  return {
    schemaVersion: 1,
    appVersion,
    platform,
    registry: String(registry || OCI_REGISTRY).trim(),
    repository: String(repository || OCI_REPOSITORY).trim(),
    manifestDigest: validDigest,
    publishedReference: pinnedReference,
    metadataSha256: baseRelease.metadataSha256,
    baseBundleSha256: baseRelease.baseBundleSha256,
    ...(baseRelease.assetIndexSha256
      ? { assetIndexSha256: baseRelease.assetIndexSha256 }
      : {}),
    sourceCommit: baseRelease.sourceCommit || '',
    ...(baseRelease.buildId ? { buildId: baseRelease.buildId } : {}),
    ...(baseRelease.buildNumber
      ? { buildNumber: baseRelease.buildNumber }
      : {}),
    ...(baseRelease.profile ? { profile: baseRelease.profile } : {}),
    ...(baseRelease.project ? { project: baseRelease.project } : {}),
    ...(baseRelease.packageSha256
      ? { packageSha256: baseRelease.packageSha256 }
      : {}),
    ...(baseRelease.hermesBytecodeVersion !== undefined
      ? { hermesBytecodeVersion: baseRelease.hermesBytecodeVersion }
      : {}),
    ...(baseRelease.hermesReleaseVersion
      ? { hermesReleaseVersion: baseRelease.hermesReleaseVersion }
      : {}),
  };
}

function pushBaseManifest({
  appVersion,
  platform,
  metadataPath,
  baseBundleArchivePath,
  assetIndexPath = '',
  sourceCommit = '',
  buildId = '',
  buildNumber = '',
  profile = '',
  project = '',
  packageSha256 = '',
  channel = '',
  hermesBytecodeVersion = null,
  hermesReleaseVersion = '',
  checkConflict = false,
  uniqueTag = false,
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
  if (
    typeof baseBundleArchivePath !== 'string' ||
    baseBundleArchivePath.trim().length === 0
  ) {
    throw new Error('baseBundleArchivePath must be a non-empty string');
  }
  if (
    !fs.existsSync(baseBundleArchivePath) ||
    !fs.statSync(baseBundleArchivePath).isFile() ||
    fs.statSync(baseBundleArchivePath).size === 0
  ) {
    throw new Error(
      `baseBundleArchivePath file not found or empty: ${baseBundleArchivePath}`,
    );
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
  const metadataSha256 = crypto
    .createHash('sha256')
    .update(metadataBytes)
    .digest('hex');
  const baseBundleSha256 = sha256File(baseBundleArchivePath);
  const tag = uniqueTag
    ? getImmutableOciTag({
        appVersion: validVersion,
        platform: validPlatform,
        metadataSha256,
        baseBundleSha256,
        buildId,
      })
    : getOciTag({ appVersion: validVersion, platform: validPlatform });
  const reference = getOciReference({
    appVersion: validVersion,
    platform: validPlatform,
    registry,
    repository,
    tag,
  });
  const pinnedRecordPath = getPinnedManifestRecordPath({
    appVersion: validVersion,
    platform: validPlatform,
  });
  let assetIndexSha256 = '';
  if (assetIndexPath) {
    if (
      !fs.existsSync(assetIndexPath) ||
      !fs.statSync(assetIndexPath).isFile()
    ) {
      throw new Error(`assetIndexPath file not found: ${assetIndexPath}`);
    }
    assetIndexSha256 = sha256File(assetIndexPath);
  }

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
  const validHermesBytecodeVersion =
    hermesBytecodeVersion !== null &&
    hermesBytecodeVersion !== undefined &&
    Number.isSafeInteger(Number(hermesBytecodeVersion)) &&
    Number(hermesBytecodeVersion) > 0
      ? Number(hermesBytecodeVersion)
      : null;
  const trimmedHermesReleaseVersion = hermesReleaseVersion
    ? String(hermesReleaseVersion).trim()
    : '';

  const baseRelease = {
    schemaVersion: 1,
    appVersion: validVersion,
    platform: validPlatform,
    sourceCommit: sourceCommit ? String(sourceCommit).trim() : '',
    metadataSha256,
    baseBundleSha256,
    ...(assetIndexSha256 ? { assetIndexSha256 } : {}),
    createdAt: createdAt || new Date().toISOString(),
    ...(trimmedBuildId ? { buildId: trimmedBuildId } : {}),
    ...(trimmedBuildNumber ? { buildNumber: trimmedBuildNumber } : {}),
    ...(trimmedProfile ? { profile: trimmedProfile } : {}),
    ...(trimmedProject ? { project: trimmedProject } : {}),
    ...(trimmedPackageSha256 ? { packageSha256: trimmedPackageSha256 } : {}),
    ...(trimmedChannel ? { channel: trimmedChannel } : {}),
    ...(validHermesBytecodeVersion !== null
      ? { hermesBytecodeVersion: validHermesBytecodeVersion }
      : {}),
    ...(trimmedHermesReleaseVersion
      ? { hermesReleaseVersion: trimmedHermesReleaseVersion }
      : {}),
  };

  if (checkConflict) {
    const resolvedExisting = resolveOrasReference(reference, execFileSyncImpl);
    if (resolvedExisting.found) {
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
          expectedDigest: resolvedExisting.digest,
          execFileSyncImpl,
        });
        if (existing.invalid) {
          throw new Error(
            `Refusing to overwrite invalid existing OTA base manifest at ${reference} (${resolvedExisting.digest}): ${existing.reason}`,
          );
        }
        if (!existing.found) {
          throw new Error(
            `Resolved existing OTA base manifest ${reference} to ${resolvedExisting.digest}, but manifest could not be pulled`,
          );
        }
        const existingSha256 =
          existing.metadataSha256 || sha256File(existing.metadataPath);
        const existingArchiveSha256 = existing.baseBundleSha256 || '';
        const existingAssetIndexSha256 = existing.baseRelease?.assetIndexSha256
          ? String(existing.baseRelease.assetIndexSha256).trim().toLowerCase()
          : '';
        const existingBuildId = String(
          existing.baseRelease?.buildId || '',
        ).trim();
        const existingBuildNumber = String(
          existing.baseRelease?.buildNumber || '',
        ).trim();
        const existingProfile = String(
          existing.baseRelease?.profile || '',
        ).trim();
        const existingProject = String(
          existing.baseRelease?.project || '',
        ).trim();
        const existingSourceCommit = String(
          existing.baseRelease?.sourceCommit || '',
        )
          .trim()
          .toLowerCase();
        const existingPackageSha256 = String(
          existing.baseRelease?.packageSha256 || '',
        )
          .trim()
          .toLowerCase();
        if (
          existingSha256 !== metadataSha256 ||
          existingArchiveSha256 !== baseBundleSha256 ||
          existingAssetIndexSha256 !== assetIndexSha256
        ) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} (${resolvedExisting.digest}) has metadataSha256=${existingSha256} baseBundleSha256=${existingArchiveSha256} assetIndexSha256=${existingAssetIndexSha256 || '(none)'}, refusing to overwrite`,
          );
        }
        if (trimmedBuildId && existingBuildId !== trimmedBuildId) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} (${resolvedExisting.digest}) has buildId=${existingBuildId || '(missing)'}, refusing to treat as idempotent for buildId=${trimmedBuildId}`,
          );
        }
        if (
          baseRelease.sourceCommit &&
          existingSourceCommit !== baseRelease.sourceCommit.toLowerCase()
        ) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} (${resolvedExisting.digest}) has sourceCommit=${existingSourceCommit || '(missing)'}, refusing to treat as idempotent for sourceCommit=${baseRelease.sourceCommit}`,
          );
        }
        if (
          trimmedPackageSha256 &&
          existingPackageSha256 !== trimmedPackageSha256
        ) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} (${resolvedExisting.digest}) has packageSha256=${existingPackageSha256 || '(missing)'}, refusing to treat as idempotent for packageSha256=${trimmedPackageSha256}`,
          );
        }
        if (trimmedBuildNumber && existingBuildNumber !== trimmedBuildNumber) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} (${resolvedExisting.digest}) has buildNumber=${existingBuildNumber || '(missing)'}, refusing to treat as idempotent for buildNumber=${trimmedBuildNumber}`,
          );
        }
        if (trimmedProfile && existingProfile !== trimmedProfile) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} (${resolvedExisting.digest}) has profile=${existingProfile || '(missing)'}, refusing to treat as idempotent for profile=${trimmedProfile}`,
          );
        }
        if (
          trimmedProject &&
          existingProject.toLowerCase() !== trimmedProject.toLowerCase()
        ) {
          throw new Error(
            `Conflict: existing OTA base manifest at ${reference} (${resolvedExisting.digest}) has project=${existingProject || '(missing)'}, refusing to treat as idempotent for project=${trimmedProject}`,
          );
        }
        const existingRelease = existing.baseRelease || baseRelease;
        const pinnedReference = getOciDigestReference({
          digest: resolvedExisting.digest,
          registry,
          repository,
        });
        const pinnedRecord = buildPinnedBaseRecord({
          appVersion: validVersion,
          platform: validPlatform,
          registry,
          repository,
          manifestDigest: resolvedExisting.digest,
          baseRelease: existingRelease,
        });
        return {
          pushed: false,
          alreadyExists: true,
          idempotent: true,
          reference,
          digest: resolvedExisting.digest,
          manifestDigest: resolvedExisting.digest,
          pinnedReference,
          pinnedRecordPath,
          pinnedRecord,
          metadataSha256,
          baseBundleSha256,
          baseRelease: existingRelease,
        };
      } finally {
        fs.rmSync(inspectDir, { recursive: true, force: true });
      }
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
    fs.copyFileSync(
      baseBundleArchivePath,
      path.join(stagingDir, 'base-bundle.tar.gz'),
    );
    if (assetIndexPath) {
      fs.copyFileSync(
        assetIndexPath,
        path.join(stagingDir, 'base-asset-index.json'),
      );
    }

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
      '--annotation',
      `org.onekey.ota.base_bundle_sha256=${baseBundleSha256}`,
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
      'base-bundle.tar.gz:application/vnd.onekey.ota-base-bundle.archive.v1+gzip',
    );
    if (assetIndexPath) {
      args.push(
        'base-asset-index.json:application/vnd.onekey.ota-base-bundle.asset-index.v1+json',
      );
    }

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

  const digest =
    parseOrasDigest(pushOutput) ||
    resolveOrasDigest(reference, execFileSyncImpl);
  if (uniqueTag && !digest) {
    throw new Error(
      `Failed to resolve immutable OCI manifest digest after pushing ${reference}`,
    );
  }
  const pinnedRecord = digest
    ? buildPinnedBaseRecord({
        appVersion: validVersion,
        platform: validPlatform,
        registry,
        repository,
        manifestDigest: digest,
        baseRelease,
      })
    : undefined;
  return {
    pushed: true,
    reference,
    ...(digest
      ? {
          digest,
          manifestDigest: digest,
          pinnedReference: getOciDigestReference({
            digest,
            registry,
            repository,
          }),
          pinnedRecordPath,
          pinnedRecord,
        }
      : {}),
    metadataSha256,
    baseBundleSha256,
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
    '--base-bundle-archive-path': 'baseBundleArchivePath',
    '--asset-index-path': 'assetIndexPath',
    '--source-commit': 'sourceCommit',
    '--build-id': 'buildId',
    '--build-number': 'buildNumber',
    '--profile': 'profile',
    '--project': 'project',
    '--package-sha256': 'packageSha256',
    '--channel': 'channel',
    '--expected-digest': 'expectedDigest',
    '--repo': 'repo',
    '--trusted-ref': 'trustedRef',
    '--registry': 'registry',
    '--repository': 'repository',
  };
  const boolFlags = {
    '--require-release-record': 'requireReleaseRecord',
    '--check-conflict': 'checkConflict',
    '--no-check-conflict': 'noCheckConflict',
    '--unique-tag': 'uniqueTag',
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
      '  pull-pinned --repo <owner/repo> --app-version <ver> --platform <desktop|ios|android> --output-dir <dir> [--trusted-ref x]',
      '  push --app-version <ver> --platform <desktop|ios|android> --metadata-path <path> [--unique-tag] [--source-commit <sha>] [--build-id <id>] [--build-number <num>] [--profile <name>] [--project <slug>] [--package-sha256 <hex>]',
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
    case 'pull-pinned': {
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
      const result = pullPinnedBaseManifest(options);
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
  PINNED_MANIFESTS_DIR,
  SUPPORTED_PLATFORMS,
  assertValidDigest,
  buildPinnedBaseRecord,
  checkOrPullBaseManifest,
  fetchTrustedPinnedBaseRecord,
  getImmutableOciTag,
  getOciDigestReference,
  getOciReference,
  getOciTag,
  getPinnedManifestRecordPath,
  isIncrementalSupported,
  parseCliArgs,
  parseOrasDigest,
  pullPinnedBaseManifest,
  pushBaseManifest,
  resolveOrasReference,
  runCli,
  validatePinnedBaseRecord,
};
