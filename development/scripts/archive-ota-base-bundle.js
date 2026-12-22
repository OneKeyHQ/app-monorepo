#!/usr/bin/env node
/* eslint-disable onekey/no-raw-error */
/* cspell:ignore eascli aapt ustar typeflag */

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const {
  assertSafeArchiveSubpath,
  assertSafeRelativePath,
  deterministicStringify,
  extractAndroidStaticAssetIndex,
  isBuiltinNonPreservedFile,
  resolveContainedPath,
  sha256Buffer,
  validateFullMetadataSpec,
  withZipArchive,
} = require('./generate-ota-diff-bundle');
const {
  MIN_BASE_VERSION,
  OCI_REGISTRY,
  OCI_REPOSITORY,
  isIncrementalSupported,
  pushBaseManifest,
  validatePinnedBaseRecord,
} = require('./ota-base-bundle-oci');
const { readHbcHeader } = require('./ota-hermes-optimize');

function loadDefaultTrustedEasProjectIdentifiers() {
  try {
    const appJsonPath = path.resolve(__dirname, '../../apps/mobile/app.json');
    if (!fs.existsSync(appJsonPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
    const expo = parsed?.expo || {};
    const projectId = String(expo?.extra?.eas?.projectId || '').trim();
    const slug = String(expo?.slug || '').trim();
    const owner = String(expo?.owner || '').trim();
    const ids = [];
    if (projectId) ids.push(projectId);
    if (owner && slug) ids.push(`@${owner}/${slug}`);
    return ids;
  } catch {
    return [];
  }
}

const DEFAULT_TRUSTED_EAS_PROJECTS = Object.freeze(
  loadDefaultTrustedEasProjectIdentifiers(),
);

const OFFICIAL_MOBILE_PROFILE = 'production-store';
const OFFICIAL_DESKTOP_PROFILE = 'desktop-release';
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i;
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const MAX_EAS_ARTIFACT_DOWNLOAD_BYTES = 1024 * 1024 * 1024;

function isValidGitHubRepo(value) {
  return (
    GITHUB_REPO_RE.test(value) &&
    !value.split('/').some((seg) => seg === '.' || seg === '..')
  );
}
const APPROVED_DESKTOP_RELEASE_BRANCH_RE = /^(?:x|release\/.+|hotfix\/.+)$/;
const APPROVED_DESKTOP_RELEASE_REF_RE =
  /^refs\/heads\/(?:x|release\/.+|hotfix\/.+)$/;
const APPROVED_MOBILE_APPROVAL_BRANCH_RE = /^(?:x|release\/.+)$/;
const APPROVED_MOBILE_APPROVAL_REF_RE = /^refs\/heads\/(?:x|release\/.+)$/;
const QUALIFIED_EAS_PROJECT_RE = /^@[^/\s]+\/[^/\s]+$/;
const EAS_PROJECT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
    requiredProjects = [],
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

  const normalizedRequired = [
    ...(Array.isArray(requiredProjects) ? requiredProjects : []),
    ...(typeof expectedProject === 'string' && expectedProject.trim()
      ? [expectedProject]
      : []),
  ]
    .map((p) => String(p || '').trim())
    .filter((p) => p.length > 0);
  const uniqueRequired = [...new Set(normalizedRequired)];
  for (const reqProj of uniqueRequired) {
    if (
      !QUALIFIED_EAS_PROJECT_RE.test(reqProj) &&
      !EAS_PROJECT_UUID_RE.test(reqProj)
    ) {
      throw new Error(
        `Invalid --expected-project "${reqProj}": must be an owner-qualified fullName (@owner/slug) or Expo project UUID (bare slugs are rejected)`,
      );
    }
  }
  const projectCandidates = [
    record.project?.fullName,
    record.project?.id,
    record.projectId,
  ]
    .filter((v) => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim());
  const candidateLower = new Set(projectCandidates.map((c) => c.toLowerCase()));
  if (uniqueRequired.length > 0) {
    for (const reqProj of uniqueRequired) {
      if (!candidateLower.has(reqProj.toLowerCase())) {
        throw new Error(
          `EAS build ${actualId} project mismatch: expected "${reqProj}", got [${projectCandidates.join(', ')}]`,
        );
      }
    }
  } else if (DEFAULT_TRUSTED_EAS_PROJECTS.length > 0) {
    const allowedLower = new Set(
      DEFAULT_TRUSTED_EAS_PROJECTS.map((p) => p.toLowerCase()),
    );
    if (!projectCandidates.some((c) => allowedLower.has(c.toLowerCase()))) {
      throw new Error(
        `EAS build ${actualId} project mismatch: expected one of [${DEFAULT_TRUSTED_EAS_PROJECTS.join(', ')}], got [${projectCandidates.join(', ')}]`,
      );
    }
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

function hasUnsafePathCharsOrTraversal(rel) {
  if (
    typeof rel !== 'string' ||
    rel.length === 0 ||
    rel.startsWith('/') ||
    rel.includes('\\') ||
    rel.includes('\0') ||
    rel.includes('\r') ||
    rel.includes('\n')
  ) {
    return true;
  }
  return rel
    .split('/')
    .some((seg) => seg.length === 0 || seg === '.' || seg === '..');
}

function mapIosEntryToMetadataKey(entryName, appRootPrefix) {
  if (!entryName.startsWith(appRootPrefix)) return null;
  const rel = entryName.slice(appRootPrefix.length);
  if (hasUnsafePathCharsOrTraversal(rel)) return null;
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
  let rel = '';
  if (entryName.startsWith('base/assets/')) {
    rel = entryName.slice('base/assets/'.length);
  } else if (entryName.startsWith('assets/')) {
    rel = entryName.slice('assets/'.length);
  } else {
    return null;
  }
  if (hasUnsafePathCharsOrTraversal(rel)) return null;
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

const DETERMINISTIC_TAR_MTIME_SEC = Math.floor(
  Date.parse('2020-01-01T00:00:00.000Z') / 1000,
);

function buildUstarHeader({ name, prefix = '', size, mode, typeflag }) {
  const header = Buffer.alloc(512, 0);
  const writeStr = (str, offset, maxLen) => {
    const buf = Buffer.from(str, 'utf8');
    if (buf.length > maxLen) {
      throw new Error(`Tar header field exceeds ${maxLen} bytes: ${str}`);
    }
    buf.copy(header, offset);
  };
  const writeOctal = (num, offset, width) => {
    const oct = Math.floor(num)
      .toString(8)
      .padStart(width - 1, '0');
    header.write(`${oct}\0`, offset, width, 'ascii');
  };
  writeStr(name, 0, 100);
  writeOctal(mode, 100, 8);
  writeOctal(0, 108, 8);
  writeOctal(0, 116, 8);
  writeOctal(size, 124, 12);
  writeOctal(DETERMINISTIC_TAR_MTIME_SEC, 136, 12);
  header.fill(0x20, 148, 156);
  header.write(typeflag, 156, 1, 'ascii');
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefix) {
    writeStr(prefix, 345, 155);
  }
  let checksum = 0;
  for (let i = 0; i < 512; i += 1) {
    checksum += header[i];
  }
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii');
  return header;
}

function splitUstarPath(relPath) {
  if (Buffer.byteLength(relPath, 'utf8') <= 100) {
    return { name: relPath, prefix: '', needsPax: false };
  }
  let idx = relPath.lastIndexOf('/');
  while (idx > 0) {
    const prefix = relPath.slice(0, idx);
    const name = relPath.slice(idx + 1);
    if (
      Buffer.byteLength(prefix, 'utf8') <= 155 &&
      Buffer.byteLength(name, 'utf8') <= 100
    ) {
      return { name, prefix, needsPax: false };
    }
    idx = relPath.lastIndexOf('/', idx - 1);
  }
  return { name: '', prefix: '', needsPax: true };
}

function encodePaxPathRecord(relPath) {
  if (
    typeof relPath !== 'string' ||
    relPath.length === 0 ||
    relPath.includes('\n') ||
    relPath.includes('\r') ||
    relPath.includes('\0')
  ) {
    throw new Error(
      `Invalid PAX path record (newlines and NUL bytes are disallowed): ${JSON.stringify(relPath)}`,
    );
  }
  const body = ` path=${relPath}\n`;
  let len = Buffer.byteLength(body, 'utf8') + 1;
  while (Buffer.byteLength(`${len}${body}`, 'utf8') !== len) {
    len = Buffer.byteLength(`${len}${body}`, 'utf8');
  }
  return Buffer.from(`${len}${body}`, 'utf8');
}

function padTarBlock(buf) {
  const rem = buf.length % 512;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(512 - rem, 0)]);
}

function packWhitelistedBaseBundleTar(bundleStageDir, archiveOutPath) {
  const entries = [];
  const walk = (dir, rel) => {
    for (const entry of fs
      .readdirSync(dir, { withFileTypes: true })
      .toSorted((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)))) {
      if (entry.isSymbolicLink()) {
        throw new Error(
          `Refusing symlink in base bundle staging: ${entry.name}`,
        );
      }
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, nextRel);
      } else if (entry.isFile()) {
        entries.push({ rel: nextRel, full });
      }
    }
  };
  walk(bundleStageDir, '');
  entries.sort((a, b) => (a.rel < b.rel ? -1 : Number(a.rel > b.rel)));

  const tarChunks = [];
  for (const { rel, full } of entries) {
    const content = fs.readFileSync(full);
    const split = splitUstarPath(rel);
    if (split.needsPax) {
      const paxData = encodePaxPathRecord(rel);
      const paxPrefix = 'PaxHeaders/';
      const maxPaxFallbackBytes = 100 - paxPrefix.length;
      const fallbackName =
        path.posix
          .basename(rel)
          .replace(/[^\x20-\x7e]/g, '_')
          .slice(0, maxPaxFallbackBytes) || 'entry';
      tarChunks.push(
        buildUstarHeader({
          name: `${paxPrefix}${fallbackName}`,
          size: paxData.length,
          mode: 0o644,
          typeflag: 'x',
        }),
        padTarBlock(paxData),
        buildUstarHeader({
          name: fallbackName,
          size: content.length,
          mode: 0o644,
          typeflag: '0',
        }),
      );
    } else {
      tarChunks.push(
        buildUstarHeader({
          name: split.name,
          prefix: split.prefix,
          size: content.length,
          mode: 0o644,
          typeflag: '0',
        }),
      );
    }
    if (content.length > 0) {
      tarChunks.push(padTarBlock(content));
    }
  }
  tarChunks.push(Buffer.alloc(1024, 0));

  const gz = zlib.gzipSync(Buffer.concat(tarChunks), { level: 6 });
  // Canonicalize gzip MTIME (bytes 4..7 = 0) and OS byte (byte 9 = 3 Unix)
  gz.writeUInt32LE(0, 4);
  gz[9] = 3;
  fs.writeFileSync(archiveOutPath, gz);
  return archiveOutPath;
}

function extractMobileBaseMetadataFromArchive({
  platform,
  archivePath,
  stageBundleDir = '',
}) {
  if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) {
    throw new Error(`Mobile artifact not found: ${archivePath}`);
  }
  return withZipArchive(archivePath, (zip) => {
    const entries = zip.entryNames;

    let iosAppPrefix = '';
    if (platform === 'ios') {
      const match = entries
        .map((entry) => entry.match(/^(Payload\/[^/]+\.app\/)/))
        .find(Boolean);
      if (!match) {
        throw new Error(
          `Unable to locate Payload/<App>.app/ in ${archivePath}`,
        );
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
        assertSafeRelativePath(key, `extracted ${platform} metadata`);
        const bytes = zip.readEntry(entryName);
        if (!bytes) {
          throw new Error(
            `Unable to read ${platform} archive entry: ${entryName}`,
          );
        }
        metadata[key] = sha256Buffer(bytes);
        if (stageBundleDir) {
          const destPath = resolveContainedPath(stageBundleDir, key);
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.writeFileSync(destPath, bytes);
        }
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
  });
}

function buildDesktopBaseMetadataFromDir(rendererDir, stageBundleDir = '') {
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
        if (stageBundleDir) {
          assertSafeRelativePath(relPath, 'desktop renderer');
          const destPath = resolveContainedPath(
            path.join(stageBundleDir, 'build'),
            relPath,
          );
          fs.mkdirSync(path.dirname(destPath), { recursive: true });
          fs.copyFileSync(fullPath, destPath);
        }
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
  bundleStageDir,
  assetIndex = null,
  dryRun,
  registry,
  repository,
  approvalRepo = '',
  approvalRef = '',
  approvalRecordPath = '',
  execFileSyncImpl,
  ...provenance
}) {
  const metadataJson = deterministicStringify(metadata, 2);
  const metadataSha256 = sha256Buffer(Buffer.from(metadataJson, 'utf8'));
  const fileCount = Object.keys(metadata).length;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-archive-push-'));
  try {
    const metadataPath = path.join(tmpDir, 'base-metadata.json');
    fs.writeFileSync(metadataPath, metadataJson, 'utf8');
    fs.writeFileSync(
      path.join(bundleStageDir, 'metadata.json'),
      metadataJson,
      'utf8',
    );
    const baseBundleArchivePath = packWhitelistedBaseBundleTar(
      bundleStageDir,
      path.join(tmpDir, 'base-bundle.tar.gz'),
    );
    const baseBundleSha256 = hashFile(baseBundleArchivePath, 'sha256');
    if (dryRun) {
      return {
        dryRun: true,
        pushed: false,
        ...provenance,
        metadataSha256,
        baseBundleSha256,
        fileCount,
        ...(assetIndex
          ? {
              indexedAssetsCount: Object.keys(assetIndex.bySha256 || {}).length,
            }
          : {}),
      };
    }
    if (approvalRepo || approvalRef) {
      const normalizedApprovalRepo = String(approvalRepo || '').trim();
      const normalizedApprovalRef = String(approvalRef || '').trim();
      if (!normalizedApprovalRepo || !normalizedApprovalRef) {
        throw new Error(
          'Live OTA base archival pre-push canonical check requires both --repo and --ref',
        );
      }
      const resolvedApprovalPath =
        String(approvalRecordPath || '').trim() ||
        `.github/ota-base-approvals/v${provenance.appVersion}-${provenance.platform}.json`;
      const liveStatus = checkApprovalStillCurrent({
        repo: normalizedApprovalRepo,
        ref: normalizedApprovalRef,
        approvalRecordPath: resolvedApprovalPath,
        expectedBuildId: String(provenance.buildId || ''),
        expectedRunId:
          provenance.platform === 'desktop'
            ? String(provenance.buildId || '').replace(/^gh-run-/, '')
            : '',
        expectedSourceCommit: String(provenance.sourceCommit || ''),
        expectedPackageSha256: String(provenance.packageSha256 || ''),
        execFileSyncImpl,
      });
      if (!liveStatus.current) {
        throw new Error(
          `Refusing GHCR OTA base upload (${provenance.platform} ${provenance.appVersion}): canonical/live approval disagrees with computed artifact digest (${liveStatus.reason})`,
        );
      }
    }
    let assetIndexPath = '';
    if (assetIndex) {
      assetIndexPath = path.join(tmpDir, 'base-asset-index.json');
      fs.writeFileSync(
        assetIndexPath,
        deterministicStringify(assetIndex, 2),
        'utf8',
      );
    }
    const pushResult = pushBaseManifest({
      ...provenance,
      metadataPath,
      baseBundleArchivePath,
      assetIndexPath,
      checkConflict: true,
      uniqueTag: true,
      registry,
      repository,
      execFileSyncImpl,
    });
    if (!pushResult.manifestDigest || !pushResult.pinnedRecord) {
      throw new Error(
        `Official OTA base archival succeeded for ${pushResult.reference} but did not return an immutable manifestDigest and pinnedRecord`,
      );
    }
    // Validate the generated pin against the reader schema before reporting success.
    validatePinnedBaseRecord(pushResult.pinnedRecord, {
      appVersion: provenance.appVersion,
      platform: provenance.platform,
      registry,
      repository,
    });
    return {
      ...pushResult,
      fileCount,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

function isQualifiedOrUuidEasProject(projectId) {
  const trimmed = String(projectId || '').trim();
  return (
    QUALIFIED_EAS_PROJECT_RE.test(trimmed) || EAS_PROJECT_UUID_RE.test(trimmed)
  );
}

function loadMobileReleaseApprovalRecord(approvalRecordPath) {
  const resolved = path.resolve(String(approvalRecordPath || '').trim());
  if (!approvalRecordPath || !fs.existsSync(resolved)) {
    throw new Error(
      `Mobile release approval record not found: ${approvalRecordPath || '(empty)'}`,
    );
  }
  const st = fs.lstatSync(resolved);
  if (st.isSymbolicLink() || !st.isFile()) {
    throw new Error(
      `Mobile release approval record must be a regular non-symlink file: ${approvalRecordPath}`,
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (error) {
    throw new Error(
      `Failed to parse mobile release approval record ${approvalRecordPath}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return parsed;
}

function validateMobileReleaseApprovalRecord(
  approval,
  {
    platform,
    appVersion,
    buildId,
    sourceCommit,
    buildNumber = '',
    expectedProject = '',
  },
) {
  if (!approval || typeof approval !== 'object' || Array.isArray(approval)) {
    throw new Error('Mobile release approval record must be a JSON object');
  }
  if (approval.schemaVersion !== 1) {
    throw new Error(
      `Mobile release approval record schemaVersion must be 1 (got ${String(approval.schemaVersion)})`,
    );
  }
  if (platform !== 'ios' && platform !== 'android') {
    throw new Error(`Unsupported mobile platform: ${String(platform)}`);
  }
  const validVersion = assertSupportedVersion(appVersion);
  const validCommit = assertCommitSha(sourceCommit);
  const trimmedBuildId = String(buildId || '').trim();
  if (!trimmedBuildId) {
    throw new Error('EAS buildId is required');
  }

  const recPlatform = String(approval.platform || '')
    .trim()
    .toLowerCase();
  if (recPlatform !== platform) {
    throw new Error(
      `Mobile release approval platform mismatch: expected "${platform}", got "${recPlatform}"`,
    );
  }
  const recVersion = String(approval.appVersion || '')
    .trim()
    .replace(/^v/, '');
  if (recVersion !== validVersion) {
    throw new Error(
      `Mobile release approval appVersion mismatch: expected "${validVersion}", got "${recVersion}"`,
    );
  }
  const recBuildId = String(approval.buildId || '').trim();
  if (!recBuildId || recBuildId !== trimmedBuildId) {
    throw new Error(
      `Mobile release approval buildId mismatch: expected "${trimmedBuildId}", got "${recBuildId}"`,
    );
  }
  const recProject = String(approval.project || '').trim();
  if (!isQualifiedOrUuidEasProject(recProject)) {
    throw new Error(
      `Mobile release approval project "${recProject}" must be owner-qualified (@owner/slug) or a project UUID`,
    );
  }
  const trimmedExpectedProject = String(expectedProject || '').trim();
  if (trimmedExpectedProject) {
    if (!isQualifiedOrUuidEasProject(trimmedExpectedProject)) {
      throw new Error(
        `Invalid --expected-project "${trimmedExpectedProject}": must be an owner-qualified fullName (@owner/slug) or Expo project UUID (bare slugs are rejected)`,
      );
    }
    const recIsUuid = EAS_PROJECT_UUID_RE.test(recProject);
    const expectedIsUuid = EAS_PROJECT_UUID_RE.test(trimmedExpectedProject);
    // Same-form identifiers must match directly; cross-form (@owner/slug vs UUID)
    // identifiers are cross-verified against the same EAS build record.
    if (
      recIsUuid === expectedIsUuid &&
      recProject.toLowerCase() !== trimmedExpectedProject.toLowerCase()
    ) {
      throw new Error(
        `Mobile release approval project mismatch: expected "${trimmedExpectedProject}", got "${recProject}"`,
      );
    }
  } else if (DEFAULT_TRUSTED_EAS_PROJECTS.length > 0) {
    const allowedLower = new Set(
      DEFAULT_TRUSTED_EAS_PROJECTS.map((p) => p.toLowerCase()),
    );
    if (!allowedLower.has(recProject.toLowerCase())) {
      throw new Error(
        `Mobile release approval project mismatch: expected one of [${DEFAULT_TRUSTED_EAS_PROJECTS.join(', ')}], got "${recProject}"`,
      );
    }
  }
  const recCommit = String(approval.sourceCommit || '')
    .trim()
    .toLowerCase();
  if (!COMMIT_SHA_RE.test(recCommit) || recCommit !== validCommit) {
    throw new Error(
      `Mobile release approval sourceCommit mismatch: expected "${validCommit}", got "${recCommit}"`,
    );
  }
  const recPackageSha256 = String(approval.packageSha256 || '')
    .trim()
    .toLowerCase();
  if (!SHA256_HEX_RE.test(recPackageSha256)) {
    throw new Error(
      `Mobile release approval packageSha256 is invalid: "${String(approval.packageSha256 || '')}"`,
    );
  }
  const recBuildNumber = String(approval.buildNumber || '').trim();
  if (
    buildNumber &&
    recBuildNumber &&
    recBuildNumber !== String(buildNumber).trim()
  ) {
    throw new Error(
      `Mobile release approval buildNumber mismatch: expected "${String(buildNumber).trim()}", got "${recBuildNumber}"`,
    );
  }
  const approvedBy = String(approval.approvedBy || '').trim();
  if (!approvedBy) {
    throw new Error('Mobile release approval record is missing approvedBy');
  }
  const approvedAt = String(approval.approvedAt || '').trim();
  if (
    !approvedAt ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      approvedAt,
    ) ||
    Number.isNaN(Date.parse(approvedAt))
  ) {
    throw new Error(
      `Mobile release approval record has invalid ISO-8601 approvedAt: "${approvedAt}"`,
    );
  }
  const storeReleaseRef = String(approval.storeReleaseRef || '').trim();
  if (!storeReleaseRef) {
    throw new Error(
      'Mobile release approval record is missing storeReleaseRef',
    );
  }

  return {
    schemaVersion: 1,
    platform: recPlatform,
    appVersion: recVersion,
    buildId: recBuildId,
    project: recProject,
    sourceCommit: recCommit,
    packageSha256: recPackageSha256,
    buildNumber: recBuildNumber,
    approvedBy,
    approvedAt,
    storeReleaseRef,
  };
}

function validateDesktopReleaseApprovalRecord(
  approval,
  { appVersion = '', runId = '', sourceCommit = '', buildNumber = '' } = {},
) {
  if (!approval || typeof approval !== 'object' || Array.isArray(approval)) {
    throw new Error('Desktop release approval record must be a JSON object');
  }
  if (approval.schemaVersion !== 1) {
    throw new Error(
      `Desktop release approval record schemaVersion must be 1 (got ${String(approval.schemaVersion)})`,
    );
  }
  const recPlatform = String(approval.platform || '')
    .trim()
    .toLowerCase();
  if (recPlatform !== 'desktop') {
    throw new Error(
      `Desktop release approval platform mismatch: expected "desktop", got "${recPlatform}"`,
    );
  }
  const recVersion = assertSupportedVersion(
    String(approval.appVersion || '')
      .trim()
      .replace(/^v/, ''),
  );
  if (appVersion) {
    const validVersion = assertSupportedVersion(appVersion);
    if (recVersion !== validVersion) {
      throw new Error(
        `Desktop release approval appVersion mismatch: expected "${validVersion}", got "${recVersion}"`,
      );
    }
  }
  const recRunId = String(approval.desktopReleaseRunId || '').trim();
  if (!/^\d+$/.test(recRunId) || Number(recRunId) <= 0) {
    throw new Error(
      `Desktop release approval desktopReleaseRunId is invalid: "${String(approval.desktopReleaseRunId || '')}"`,
    );
  }
  if (runId) {
    const normalizedRunId = String(runId)
      .trim()
      .replace(/^gh-run-/, '');
    if (recRunId !== normalizedRunId) {
      throw new Error(
        `Desktop release approval desktopReleaseRunId mismatch: expected "${normalizedRunId}", got "${recRunId}"`,
      );
    }
  }
  const recCommit = assertCommitSha(
    approval.sourceCommit,
    'desktop approval sourceCommit',
  );
  if (sourceCommit) {
    const validCommit = assertCommitSha(sourceCommit);
    if (recCommit !== validCommit) {
      throw new Error(
        `Desktop release approval sourceCommit mismatch: expected "${validCommit}", got "${recCommit}"`,
      );
    }
  }
  const recBuildNumber = String(approval.buildNumber || '').trim();
  if (recBuildNumber && !/^\d+$/.test(recBuildNumber)) {
    throw new Error(
      `Desktop release approval buildNumber must be numeric: "${recBuildNumber}"`,
    );
  }
  if (
    buildNumber &&
    recBuildNumber &&
    recBuildNumber !== String(buildNumber).trim()
  ) {
    throw new Error(
      `Desktop release approval buildNumber mismatch: expected "${String(buildNumber).trim()}", got "${recBuildNumber}"`,
    );
  }
  const recRendererPackageSha256 = approval.rendererPackageSha256
    ? String(approval.rendererPackageSha256).trim().toLowerCase()
    : '';
  if (
    recRendererPackageSha256 &&
    !SHA256_HEX_RE.test(recRendererPackageSha256)
  ) {
    throw new Error(
      `Desktop release approval rendererPackageSha256 is invalid: "${String(approval.rendererPackageSha256)}"`,
    );
  }
  const approvedBy = String(approval.approvedBy || '').trim();
  if (!approvedBy) {
    throw new Error('Desktop release approval record is missing approvedBy');
  }
  const approvedAt = String(approval.approvedAt || '').trim();
  if (
    !approvedAt ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      approvedAt,
    ) ||
    Number.isNaN(Date.parse(approvedAt))
  ) {
    throw new Error(
      `Desktop release approval record has invalid ISO-8601 approvedAt: "${approvedAt}"`,
    );
  }
  const releaseRef = String(
    approval.releaseRef || approval.storeReleaseRef || '',
  ).trim();
  if (!releaseRef) {
    throw new Error('Desktop release approval record is missing releaseRef');
  }

  return {
    schemaVersion: 1,
    platform: 'desktop',
    appVersion: recVersion,
    desktopReleaseRunId: recRunId,
    sourceCommit: recCommit,
    buildNumber: recBuildNumber,
    ...(recRendererPackageSha256
      ? { rendererPackageSha256: recRendererPackageSha256 }
      : {}),
    approvedBy,
    approvedAt,
    releaseRef,
  };
}

const APPROVAL_RECORD_FILENAME_RE =
  /^\.github\/ota-base-approvals\/v(\d+\.\d+\.\d+)-(ios|android|desktop)\.json$/;

function resolveApprovalTargets({ files = [], repoRoot = process.cwd() } = {}) {
  const normalizedList = Array.isArray(files) ? files : [];
  const seen = new Set();
  const targets = [];

  for (const rawFile of normalizedList) {
    const relPath = String(rawFile || '')
      .trim()
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');
    const match =
      relPath && !seen.has(relPath)
        ? relPath.match(APPROVAL_RECORD_FILENAME_RE)
        : null;
    if (match) {
      seen.add(relPath);

      const [, fileVersion, filePlatform] = match;
      const absPath = path.resolve(repoRoot, relPath);
      const parsed = loadMobileReleaseApprovalRecord(absPath);

      if (filePlatform === 'desktop') {
        const validated = validateDesktopReleaseApprovalRecord(parsed, {
          appVersion: fileVersion,
        });
        targets.push({
          platform: 'desktop',
          app_version: validated.appVersion,
          source_commit: validated.sourceCommit,
          build_number: validated.buildNumber || '',
          eas_build_id: '',
          expected_eas_project: '',
          desktop_release_run_id: validated.desktopReleaseRunId,
          approval_record_path: relPath,
          trigger_source: 'push',
          skip_pin_pr: 'false',
        });
      } else {
        const validated = validateMobileReleaseApprovalRecord(parsed, {
          platform: filePlatform,
          appVersion: fileVersion,
          buildId: parsed?.buildId,
          sourceCommit: parsed?.sourceCommit,
          buildNumber: parsed?.buildNumber || '',
          expectedProject: parsed?.project || '',
        });
        targets.push({
          platform: validated.platform,
          app_version: validated.appVersion,
          source_commit: validated.sourceCommit,
          build_number: validated.buildNumber || '',
          eas_build_id: validated.buildId,
          expected_eas_project: validated.project,
          desktop_release_run_id: '',
          approval_record_path: relPath,
          trigger_source: 'push',
          skip_pin_pr: 'false',
        });
      }
    }
  }

  targets.sort((a, b) =>
    `${a.app_version}:${a.platform}`.localeCompare(
      `${b.app_version}:${b.platform}`,
    ),
  );
  return targets;
}

function archiveMobileBase({
  platform,
  appVersion,
  buildId,
  sourceCommit,
  buildNumber = '',
  expectedProject = '',
  artifactPath = '',
  aapt2DumpPath = '',
  approvalRecordPath = '',
  approvalRecord = null,
  requireApprovalRecord,
  easBuildRecord,
  easCliPath,
  repo = '',
  ref = '',
  registry = OCI_REGISTRY,
  repository = OCI_REPOSITORY,
  dryRun = false,
  execFileSyncImpl = execFileSync,
}) {
  const mustVerifyApproval =
    requireApprovalRecord !== undefined
      ? Boolean(requireApprovalRecord)
      : !dryRun;
  let verifiedApproval = null;
  if (approvalRecord || approvalRecordPath) {
    const rawApproval =
      approvalRecord || loadMobileReleaseApprovalRecord(approvalRecordPath);
    verifiedApproval = validateMobileReleaseApprovalRecord(rawApproval, {
      platform,
      appVersion,
      buildId,
      sourceCommit,
      buildNumber,
      expectedProject,
    });
  } else if (mustVerifyApproval) {
    throw new Error(
      'Live mobile OTA base archival requires a verified release approval record (--approval-record-path) binding EAS buildId, project, sourceCommit, and packageSha256',
    );
  }

  const record =
    easBuildRecord ||
    fetchEasBuildRecord({ buildId, easCliPath, execFileSyncImpl });
  const requiredProjects = [
    ...(verifiedApproval ? [verifiedApproval.project] : []),
    ...(typeof expectedProject === 'string' && expectedProject.trim()
      ? [expectedProject.trim()]
      : []),
  ];
  const verified = validateEasBuildRecord(record, {
    platform,
    appVersion,
    buildId,
    sourceCommit,
    buildNumber: verifiedApproval?.buildNumber || buildNumber,
    requiredProjects,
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
          '--proto',
          '=https',
          '--proto-redir',
          '=https',
          '--connect-timeout',
          '30',
          '--max-time',
          '600',
          '--max-filesize',
          String(MAX_EAS_ARTIFACT_DOWNLOAD_BYTES),
          '--output',
          resolvedArtifact,
          verified.buildUrl,
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
    }
    const packageSha256 = hashFile(resolvedArtifact, 'sha256');
    if (verifiedApproval && packageSha256 !== verifiedApproval.packageSha256) {
      throw new Error(
        `Mobile artifact digest mismatch: release approval record requires packageSha256=${verifiedApproval.packageSha256}, actual artifact has ${packageSha256}`,
      );
    }
    const bundleStageDir = path.join(tmpDir, 'base-bundle');
    fs.mkdirSync(bundleStageDir, { recursive: true });
    const metadata = extractMobileBaseMetadataFromArchive({
      platform,
      archivePath: resolvedArtifact,
      stageBundleDir: bundleStageDir,
      execFileSyncImpl,
    });
    let assetIndex = null;
    if (platform === 'android') {
      const aapt2DumpText =
        aapt2DumpPath && fs.existsSync(aapt2DumpPath)
          ? fs.readFileSync(aapt2DumpPath, 'utf8')
          : '';
      assetIndex = extractAndroidStaticAssetIndex({
        archivePath: resolvedArtifact,
        aapt2DumpText,
        execFileSyncImpl,
      });
      // Stage ONLY whitelisted splitSafe PNGs for changed-PNG BSDiff (never DEX/native/manifests).
      const stagedPngPaths = new Set();
      const androidResRoot = path.join(bundleStageDir, '.android-res');
      withZipArchive(resolvedArtifact, (zip) => {
        for (const entry of Object.values(assetIndex.byLogicalPath || {})) {
          if (
            entry.splitSafe &&
            entry.archiveEntry &&
            entry.physicalPath?.toLowerCase().endsWith('.png') &&
            !stagedPngPaths.has(entry.physicalPath)
          ) {
            assertSafeArchiveSubpath(
              entry.physicalPath,
              'Android staged PNG physicalPath',
            );
            stagedPngPaths.add(entry.physicalPath);
            const pngBytes = zip.readEntry(entry.archiveEntry, {
              maxUncompressedBytes: 64 * 1024 * 1024,
            });
            if (!pngBytes) {
              throw new Error(
                `Unable to read Android PNG archive entry: ${entry.archiveEntry}`,
              );
            }
            fs.mkdirSync(androidResRoot, { recursive: true });
            const pngDest = resolveContainedPath(
              androidResRoot,
              entry.physicalPath,
            );
            fs.mkdirSync(path.dirname(pngDest), { recursive: true });
            fs.writeFileSync(pngDest, pngBytes);
          }
        }
      });
    }
    let hermesBytecodeVersion = null;
    for (const candidateRel of [
      'common.bundle',
      'main.jsbundle.hbc',
      'background.bundle',
    ]) {
      const candidatePath = path.join(bundleStageDir, candidateRel);
      if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
        const header = readHbcHeader(candidatePath);
        if (header) {
          hermesBytecodeVersion = header.bytecodeVersion;
          break;
        }
      }
    }
    return finalizeArchive({
      metadata,
      bundleStageDir,
      assetIndex,
      dryRun,
      registry,
      repository,
      approvalRepo: repo,
      approvalRef: ref,
      approvalRecordPath,
      execFileSyncImpl,
      appVersion: verified.appVersion,
      platform: verified.platform,
      sourceCommit: verified.sourceCommit,
      buildId: verified.buildId,
      buildNumber: verified.buildNumber,
      profile: verified.profile,
      project: verified.project,
      packageSha256,
      ...(hermesBytecodeVersion !== null ? { hermesBytecodeVersion } : {}),
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function computeDesktopMetadataPackageSha256(metadata) {
  return sha256Buffer(
    Buffer.from(
      Object.entries(metadata)
        .map(([k, v]) => `${k}:${v}\n`)
        .join(''),
      'utf8',
    ),
  );
}

function computeDesktopRendererPackageSha256(rendererDir) {
  const metadata = buildDesktopBaseMetadataFromDir(rendererDir, '');
  return computeDesktopMetadataPackageSha256(metadata);
}

function createGhApiHelpers(execFileSyncImpl = execFileSync) {
  const ghApiJson = (endpoint, { jq = '' } = {}) => {
    const args = ['api', endpoint];
    if (jq) {
      args.push('--jq', jq);
    }
    return JSON.parse(
      execFileSyncImpl('gh', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 16 * 1024 * 1024,
      }),
    );
  };

  const MAX_GH_PAGES = 50;
  const GH_PER_PAGE = 100;
  const fetchAllGhPages = (baseEndpoint, arrayKey) => {
    const items = [];
    const sep = baseEndpoint.includes('?') ? '&' : '?';
    for (let page = 1; page <= MAX_GH_PAGES; page += 1) {
      const resp = ghApiJson(
        `${baseEndpoint}${sep}per_page=${GH_PER_PAGE}&page=${page}`,
      );
      const rawItems = arrayKey ? resp?.[arrayKey] : resp;
      const pageItems = Array.isArray(rawItems) ? rawItems : [];
      items.push(...pageItems);
      const totalCount =
        arrayKey && typeof resp?.total_count === 'number'
          ? resp.total_count
          : null;
      if (
        pageItems.length < GH_PER_PAGE ||
        (totalCount !== null && items.length >= totalCount)
      ) {
        return items;
      }
    }
    throw new Error(
      `GitHub API pagination exceeded ${MAX_GH_PAGES} pages for ${baseEndpoint}`,
    );
  };

  const ghGraphqlJson = (query, variables = {}) => {
    const args = ['api', 'graphql', '-f', `query=${query}`];
    for (const [key, val] of Object.entries(variables)) {
      if (val !== undefined && val !== null) {
        if (typeof val === 'number' || typeof val === 'boolean') {
          args.push('-F', `${key}=${String(val)}`);
        } else {
          args.push('-f', `${key}=${String(val)}`);
        }
      }
    }
    const resp = JSON.parse(
      execFileSyncImpl('gh', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 16 * 1024 * 1024,
      }),
    );
    if (Array.isArray(resp?.errors) && resp.errors.length > 0) {
      throw new Error(
        `GitHub GraphQL error: ${resp.errors.map((e) => e?.message || 'unknown').join('; ')}`,
      );
    }
    return resp?.data;
  };

  return {
    GH_PER_PAGE,
    MAX_GH_PAGES,
    fetchAllGhPages,
    ghApiJson,
    ghGraphqlJson,
  };
}

function escapeRegExpSegment(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function codeownersPatternToRegex(rawPattern) {
  const pattern = String(rawPattern || '').trim();
  if (!pattern) return null;
  if (pattern === '*') return /^.*$/;
  const anchored = pattern.startsWith('/');
  const trailingSlash = pattern.endsWith('/');
  const body = pattern.replace(/^\/+/, '').replace(/\/+$/, '');
  if (!body) return /^.*$/;
  const globRegex = body
    .split('/')
    .map((segment) => {
      if (segment === '**') return '.*';
      return escapeRegExpSegment(segment)
        .replace(/\\\*/g, '[^/]*')
        .replace(/\\\?/g, '[^/]');
    })
    .join('/');
  const prefix = anchored ? '^' : '(?:^|/)';
  const suffix = trailingSlash ? '/.+$' : '(?:/.*|$)';
  return new RegExp(`${prefix}${globRegex}${suffix}`);
}

function resolveCodeownersForPath(codeownersContent, relPath) {
  const normalizedPath = String(relPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!normalizedPath) {
    throw new Error('Cannot resolve CODEOWNERS for empty path');
  }
  let matchedPattern = null;
  let matchedOwners = [];
  const lines = String(codeownersContent || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      // Strip inline comments (unescaped # preceded by whitespace)
      const commentIdx = trimmed.search(/\s#/);
      const effective =
        commentIdx >= 0 ? trimmed.slice(0, commentIdx).trim() : trimmed;
      const tokens = effective.split(/\s+/).filter(Boolean);
      if (tokens.length >= 2) {
        const [pattern, ...owners] = tokens;
        const regex = codeownersPatternToRegex(pattern);
        if (regex && regex.test(normalizedPath)) {
          matchedPattern = pattern;
          matchedOwners = owners.filter((o) =>
            /^@[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)?$/.test(o),
          );
        }
      }
    }
  }
  const userOwners = [];
  const teamOwners = [];
  for (const owner of matchedOwners) {
    const bare = owner.slice(1).toLowerCase();
    if (bare.includes('/')) {
      if (!teamOwners.includes(bare)) teamOwners.push(bare);
    } else if (!userOwners.includes(bare)) {
      userOwners.push(bare);
    }
  }
  return {
    matchedPattern,
    owners: matchedOwners,
    userOwners,
    teamOwners,
  };
}

function loadCodeownersForPath(codeownersPath, relPath) {
  const resolved = path.resolve(codeownersPath || '.github/CODEOWNERS');
  const stat = fs.lstatSync(resolved, { throwIfNoEntry: false });
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error(
      `CODEOWNERS file must be a regular non-symlink file: ${codeownersPath}`,
    );
  }
  const content = fs.readFileSync(resolved, 'utf8');
  return resolveCodeownersForPath(content, relPath);
}

const PR_REVIEWS_GRAPHQL_QUERY = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewDecision
      reviews(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          author { __typename login }
          state
          submittedAt
          commit { oid }
          onBehalfOf(first: 50) { nodes { combinedSlug } }
        }
      }
    }
  }
}`.trim();

function checkApprovalStillCurrent({
  repo,
  ref,
  approvalRecordPath,
  expectedBuildId = '',
  expectedRunId = '',
  expectedSourceCommit = '',
  expectedPackageSha256 = '',
  checkCanonicalBase = true,
  execFileSyncImpl = execFileSync,
}) {
  const expectedRepo = String(repo || '').trim();
  if (!isValidGitHubRepo(expectedRepo)) {
    throw new Error(`Invalid GitHub repository: "${repo}"`);
  }
  const normalizedRef = String(ref || '').trim();
  if (!APPROVED_MOBILE_APPROVAL_REF_RE.test(normalizedRef)) {
    throw new Error(
      `Disallowed approval ref "${normalizedRef}": expected refs/heads/x or refs/heads/release/*`,
    );
  }
  const headBranch = normalizedRef.slice('refs/heads/'.length);
  const normalizedRelPath = String(approvalRecordPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
  const match = normalizedRelPath.match(APPROVAL_RECORD_FILENAME_RE);
  if (!match) {
    throw new Error(
      `Invalid release approval record path "${approvalRecordPath}"`,
    );
  }
  const [, fileVersion, filePlatform] = match;
  const { ghApiJson } = createGhApiHelpers(execFileSyncImpl);
  const branchInfo = ghApiJson(
    `repos/${expectedRepo}/branches/${encodeURIComponent(headBranch)}`,
  );
  if (branchInfo?.protected !== true) {
    throw new Error(`Approval branch "${headBranch}" is not protected`);
  }
  const branchHeadSha = assertCommitSha(
    branchInfo?.commit?.sha || '',
    `protected branch "${headBranch}" tip commit`,
  );

  let contentsPayload;
  try {
    contentsPayload = ghApiJson(
      `repos/${expectedRepo}/contents/${normalizedRelPath}?ref=${branchHeadSha}`,
    );
  } catch (error) {
    const errText = [
      error?.stderr ? String(error.stderr) : '',
      error?.stdout ? String(error.stdout) : '',
      error?.message ? String(error.message) : '',
    ].join('\n');
    if (/\b404\b|not found/i.test(errText)) {
      return {
        current: false,
        superseded: true,
        deleted: true,
        branch: headBranch,
        branchHeadSha,
        approvalRecordPath: normalizedRelPath,
        reason: `Approval record ${normalizedRelPath} no longer exists on live branch "${headBranch}" (${branchHeadSha})`,
      };
    }
    throw error;
  }

  if (
    !contentsPayload ||
    contentsPayload.type !== 'file' ||
    contentsPayload.encoding !== 'base64' ||
    typeof contentsPayload.content !== 'string'
  ) {
    return {
      current: false,
      superseded: true,
      deleted: false,
      branch: headBranch,
      branchHeadSha,
      approvalRecordPath: normalizedRelPath,
      reason: `Unexpected GitHub Contents payload for ${normalizedRelPath} on "${headBranch}" (${branchHeadSha})`,
    };
  }

  let latest;
  try {
    latest = JSON.parse(
      Buffer.from(
        contentsPayload.content.replace(/\s+/g, ''),
        'base64',
      ).toString('utf8'),
    );
  } catch (error) {
    return {
      current: false,
      superseded: true,
      deleted: false,
      branch: headBranch,
      branchHeadSha,
      approvalRecordPath: normalizedRelPath,
      reason: `Unreadable JSON in ${normalizedRelPath} on "${headBranch}" (${branchHeadSha}): ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const latestVersion = String(latest?.appVersion || '')
    .trim()
    .replace(/^v/, '');
  const latestPlatform = String(latest?.platform || '')
    .trim()
    .toLowerCase();
  const latestCommit = String(latest?.sourceCommit || '')
    .trim()
    .toLowerCase();
  const normExpectedCommit = String(expectedSourceCommit || '')
    .trim()
    .toLowerCase();

  if (latestVersion !== fileVersion || latestPlatform !== filePlatform) {
    return {
      current: false,
      superseded: true,
      deleted: false,
      branch: headBranch,
      branchHeadSha,
      approvalRecordPath: normalizedRelPath,
      reason: `Live approval record on "${headBranch}" changed version/platform to ${latestVersion}/${latestPlatform}`,
    };
  }
  if (normExpectedCommit && latestCommit !== normExpectedCommit) {
    return {
      current: false,
      superseded: true,
      deleted: false,
      branch: headBranch,
      branchHeadSha,
      approvalRecordPath: normalizedRelPath,
      reason: `Live approval record on "${headBranch}" superseded sourceCommit (${normExpectedCommit} -> ${latestCommit})`,
    };
  }

  if (filePlatform === 'desktop') {
    const latestRunId = String(latest?.desktopReleaseRunId || '').trim();
    const normExpectedRunId = String(expectedRunId || expectedBuildId || '')
      .trim()
      .replace(/^gh-run-/, '');
    if (normExpectedRunId && latestRunId !== normExpectedRunId) {
      return {
        current: false,
        superseded: true,
        deleted: false,
        branch: headBranch,
        branchHeadSha,
        approvalRecordPath: normalizedRelPath,
        latestRunId,
        reason: `Live desktop approval record on "${headBranch}" was superseded (desktopReleaseRunId ${normExpectedRunId} -> ${latestRunId})`,
      };
    }
    const latestPkgSha = String(latest?.rendererPackageSha256 || '')
      .trim()
      .toLowerCase();
    const normExpectedPkgSha = String(expectedPackageSha256 || '')
      .trim()
      .toLowerCase();
    if (
      normExpectedPkgSha &&
      latestPkgSha &&
      latestPkgSha !== normExpectedPkgSha
    ) {
      return {
        current: false,
        superseded: true,
        deleted: false,
        branch: headBranch,
        branchHeadSha,
        approvalRecordPath: normalizedRelPath,
        reason: `Live desktop approval record on "${headBranch}" superseded rendererPackageSha256 (${normExpectedPkgSha} -> ${latestPkgSha})`,
      };
    }
  } else {
    const latestBuildId = String(latest?.buildId || '').trim();
    const normExpectedBuildId = String(expectedBuildId || '').trim();
    if (normExpectedBuildId && latestBuildId !== normExpectedBuildId) {
      return {
        current: false,
        superseded: true,
        deleted: false,
        branch: headBranch,
        branchHeadSha,
        approvalRecordPath: normalizedRelPath,
        latestBuildId,
        reason: `Live mobile approval record on "${headBranch}" was superseded (buildId ${normExpectedBuildId} -> ${latestBuildId})`,
      };
    }
    const latestPkgSha = String(latest?.packageSha256 || '')
      .trim()
      .toLowerCase();
    const normExpectedPkgSha = String(expectedPackageSha256 || '')
      .trim()
      .toLowerCase();
    if (normExpectedPkgSha && latestPkgSha !== normExpectedPkgSha) {
      return {
        current: false,
        superseded: true,
        deleted: false,
        branch: headBranch,
        branchHeadSha,
        approvalRecordPath: normalizedRelPath,
        reason: `Live mobile approval record on "${headBranch}" superseded packageSha256 (${normExpectedPkgSha} -> ${latestPkgSha})`,
      };
    }
  }

  if (checkCanonicalBase && normalizedRef !== 'refs/heads/x') {
    const canonical = checkApprovalStillCurrent({
      repo: expectedRepo,
      ref: 'refs/heads/x',
      approvalRecordPath: normalizedRelPath,
      expectedBuildId,
      expectedRunId,
      expectedSourceCommit,
      expectedPackageSha256,
      checkCanonicalBase: false,
      execFileSyncImpl,
    });
    if (!canonical.current && !canonical.deleted) {
      return {
        current: false,
        superseded: true,
        deleted: false,
        branch: headBranch,
        branchHeadSha,
        conflictBranch: 'x',
        conflictBranchHeadSha: canonical.branchHeadSha,
        approvalRecordPath: normalizedRelPath,
        reason: `Approval on "${headBranch}" conflicts with live approval on canonical branch "x": ${canonical.reason}`,
      };
    }
    if (canonical.deleted) {
      const historyCommits = ghApiJson(
        `repos/${expectedRepo}/commits?sha=${canonical.branchHeadSha}&path=${encodeURIComponent(normalizedRelPath)}&per_page=1`,
      );
      if (!Array.isArray(historyCommits)) {
        throw new Error(
          `Unexpected GitHub commits payload checking revocation history for ${normalizedRelPath} on "x" (${canonical.branchHeadSha})`,
        );
      }
      if (historyCommits.length > 0) {
        return {
          current: false,
          superseded: true,
          deleted: true,
          branch: headBranch,
          branchHeadSha,
          conflictBranch: 'x',
          conflictBranchHeadSha: canonical.branchHeadSha,
          approvalRecordPath: normalizedRelPath,
          reason: `Approval record ${normalizedRelPath} on "${headBranch}" was deleted/revoked on canonical branch "x" (${canonical.branchHeadSha})`,
        };
      }
    }
  }

  return {
    current: true,
    superseded: false,
    deleted: false,
    branch: headBranch,
    branchHeadSha,
    approvalRecordPath: normalizedRelPath,
    latestApproval: latest,
  };
}

function verifyMobileApprovalProvenance({
  repo,
  ref,
  headSha,
  sourceCommit,
  approvalRecordPath,
  approvalRecord = null,
  codeownersPath = '.github/CODEOWNERS',
  codeownersContent = '',
  execFileSyncImpl = execFileSync,
}) {
  const expectedRepo = String(repo || '').trim();
  if (!isValidGitHubRepo(expectedRepo)) {
    throw new Error(`Invalid GitHub repository: "${repo}"`);
  }
  const normalizedRef = String(ref || '').trim();
  if (!APPROVED_MOBILE_APPROVAL_REF_RE.test(normalizedRef)) {
    throw new Error(
      `Mobile OTA base archival ref "${normalizedRef}" is rejected; only protected branches refs/heads/x or refs/heads/release/* (never tags or hotfix/*) are allowed`,
    );
  }
  const headBranch = normalizedRef.slice('refs/heads/'.length);
  const validHeadSha = assertCommitSha(headSha, 'headSha');
  const validSourceCommit = assertCommitSha(sourceCommit, 'sourceCommit');
  const normalizedApprovalRelPath = String(approvalRecordPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
  if (!APPROVAL_RECORD_FILENAME_RE.test(normalizedApprovalRelPath)) {
    throw new Error(
      `Invalid release approval record path "${approvalRecordPath}": must match .github/ota-base-approvals/vX.Y.Z-<ios|android|desktop>.json`,
    );
  }
  const rawApproval =
    approvalRecord || loadMobileReleaseApprovalRecord(approvalRecordPath);
  const approvalApprovedBy = String(rawApproval?.approvedBy || '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();
  if (!approvalApprovedBy) {
    throw new Error('Mobile release approval record is missing approvedBy');
  }

  const { MAX_GH_PAGES, fetchAllGhPages, ghApiJson, ghGraphqlJson } =
    createGhApiHelpers(execFileSyncImpl);

  const codeOwners = codeownersContent
    ? resolveCodeownersForPath(codeownersContent, normalizedApprovalRelPath)
    : loadCodeownersForPath(codeownersPath, normalizedApprovalRelPath);
  if (
    codeOwners.userOwners.length === 0 &&
    codeOwners.teamOwners.length === 0
  ) {
    throw new Error(
      `No CODEOWNERS rule matched ${normalizedApprovalRelPath}; refusing live mobile OTA base publication without code-owner authority`,
    );
  }

  const branchInfo = ghApiJson(
    `repos/${expectedRepo}/branches/${encodeURIComponent(headBranch)}`,
  );
  if (branchInfo?.protected !== true) {
    throw new Error(
      `Mobile OTA base archival branch "${headBranch}" is not protected`,
    );
  }
  const branchHeadSha = assertCommitSha(
    branchInfo?.commit?.sha || '',
    `protected branch "${headBranch}" tip commit`,
  );
  if (validHeadSha !== branchHeadSha) {
    const headCompare = ghApiJson(
      `repos/${expectedRepo}/compare/${validHeadSha}...${branchHeadSha}`,
      { jq: '{status: .status}' },
    );
    const headCompareStatus = String(headCompare?.status || '');
    if (headCompareStatus !== 'ahead' && headCompareStatus !== 'identical') {
      throw new Error(
        `Checked-out commit ${validHeadSha} is not on protected branch "${headBranch}" tip ${branchHeadSha} (compare status: ${headCompareStatus})`,
      );
    }
  }
  // Always verify live approval currency (including canonical `x` digest agreement)
  // even when checked out at the current tip of a `release/*` branch.
  const liveStatus = checkApprovalStillCurrent({
    repo: expectedRepo,
    ref: normalizedRef,
    approvalRecordPath: normalizedApprovalRelPath,
    expectedBuildId: String(rawApproval?.buildId || ''),
    expectedRunId: String(rawApproval?.desktopReleaseRunId || ''),
    expectedSourceCommit: validSourceCommit,
    expectedPackageSha256: String(
      rawApproval?.packageSha256 || rawApproval?.rendererPackageSha256 || '',
    ),
    execFileSyncImpl,
  });
  if (!liveStatus.current) {
    throw new Error(`Superseded approval record: ${liveStatus.reason}`);
  }
  if (validSourceCommit !== branchHeadSha) {
    const sourceCompare = ghApiJson(
      `repos/${expectedRepo}/compare/${validSourceCommit}...${branchHeadSha}`,
      { jq: '{status: .status}' },
    );
    const sourceCompareStatus = String(sourceCompare?.status || '');
    if (
      sourceCompareStatus !== 'ahead' &&
      sourceCompareStatus !== 'identical'
    ) {
      throw new Error(
        `EAS sourceCommit ${validSourceCommit} is not on protected branch "${headBranch}" tip ${branchHeadSha} (compare status: ${sourceCompareStatus})`,
      );
    }
  }

  const commits = ghApiJson(
    `repos/${expectedRepo}/commits?sha=${validHeadSha}&path=${encodeURIComponent(normalizedApprovalRelPath)}&per_page=1`,
  );
  const approvalCommitSha = String(
    Array.isArray(commits) ? commits[0]?.sha || '' : '',
  )
    .trim()
    .toLowerCase();
  if (!COMMIT_SHA_RE.test(approvalCommitSha)) {
    throw new Error(
      `Unable to resolve git commit history for ${normalizedApprovalRelPath} at ${validHeadSha}`,
    );
  }

  const associatedPrs = fetchAllGhPages(
    `repos/${expectedRepo}/commits/${approvalCommitSha}/pulls`,
  );
  const mergedPr = associatedPrs.find((pr) => {
    const baseRef = String(pr?.base?.ref || '').trim();
    return (
      pr?.base?.repo?.full_name === expectedRepo &&
      Boolean(pr?.merged_at) &&
      String(pr?.merge_commit_sha || '')
        .trim()
        .toLowerCase() === approvalCommitSha &&
      APPROVED_MOBILE_APPROVAL_BRANCH_RE.test(baseRef) &&
      (baseRef === headBranch || baseRef === 'x')
    );
  });
  if (!mergedPr || !Number.isSafeInteger(mergedPr.number)) {
    throw new Error(
      `Approval commit ${approvalCommitSha} for ${normalizedApprovalRelPath} was not merged via a pull request targeting protected branch "${headBranch}" or "x"`,
    );
  }

  const prFiles = fetchAllGhPages(
    `repos/${expectedRepo}/pulls/${mergedPr.number}/files`,
  );
  const touchedApproval = prFiles.some(
    (f) => f?.filename === normalizedApprovalRelPath && f?.status !== 'removed',
  );
  if (!touchedApproval) {
    throw new Error(
      `Merged PR #${mergedPr.number} does not modify ${normalizedApprovalRelPath}`,
    );
  }

  const prAuthorLower = String(mergedPr?.user?.login || '')
    .trim()
    .toLowerCase();
  const prHeadSha = assertCommitSha(
    mergedPr?.head?.sha || '',
    `PR #${mergedPr.number} head sha`,
  );
  const [repoOwner, repoName] = expectedRepo.split('/');
  const allReviews = [];
  let reviewDecision = null;
  let cursor = null;
  for (let page = 1; page <= MAX_GH_PAGES; page += 1) {
    const gqlData = ghGraphqlJson(PR_REVIEWS_GRAPHQL_QUERY, {
      owner: repoOwner,
      name: repoName,
      number: mergedPr.number,
      ...(cursor ? { after: cursor } : {}),
    });
    const prNode = gqlData?.repository?.pullRequest;
    if (!prNode) {
      throw new Error(
        `Unable to read GraphQL review state for PR #${mergedPr.number}`,
      );
    }
    if (reviewDecision === null) {
      reviewDecision = prNode.reviewDecision
        ? String(prNode.reviewDecision).trim().toUpperCase()
        : '';
    }
    const reviewConn = prNode.reviews;
    const nodes = Array.isArray(reviewConn?.nodes) ? reviewConn.nodes : [];
    allReviews.push(...nodes);
    if (!reviewConn?.pageInfo?.hasNextPage) {
      break;
    }
    cursor = reviewConn.pageInfo.endCursor;
    if (!cursor) {
      break;
    }
    if (page === MAX_GH_PAGES) {
      throw new Error(
        `GitHub GraphQL review pagination exceeded ${MAX_GH_PAGES} pages for PR #${mergedPr.number}`,
      );
    }
  }
  if (reviewDecision !== 'APPROVED') {
    throw new Error(
      `Merged PR #${mergedPr.number} for ${normalizedApprovalRelPath} has reviewDecision "${reviewDecision || 'NONE'}" (expected "APPROVED"; branch-protection bypass or unresolved changes are rejected)`,
    );
  }

  const latestByReviewer = new Map();
  for (const review of allReviews) {
    const login = String(review?.author?.login || '')
      .trim()
      .toLowerCase();
    const authorType = String(review?.author?.__typename || '').trim();
    const state = String(review?.state || '')
      .trim()
      .toUpperCase();
    if (
      login &&
      login !== prAuthorLower &&
      authorType === 'User' &&
      (state === 'APPROVED' ||
        state === 'CHANGES_REQUESTED' ||
        state === 'DISMISSED')
    ) {
      const onBehalfNodes = Array.isArray(review?.onBehalfOf?.nodes)
        ? review.onBehalfOf.nodes
        : [];
      const onBehalfOfTeams = new Set();
      for (const teamNode of onBehalfNodes) {
        const slug = String(teamNode?.combinedSlug || '')
          .trim()
          .toLowerCase();
        if (slug) onBehalfOfTeams.add(slug);
      }
      latestByReviewer.set(login, {
        login,
        state,
        submittedAt: String(review?.submittedAt || '').trim(),
        commitId: String(review?.commit?.oid || '')
          .trim()
          .toLowerCase(),
        onBehalfOfTeams,
      });
    }
  }
  const activeReviewByLogin = new Map();
  for (const record of latestByReviewer.values()) {
    if (record.state === 'APPROVED' && record.commitId === prHeadSha) {
      activeReviewByLogin.set(record.login, record);
    }
  }
  const activeApprovers = [...activeReviewByLogin.keys()];
  if (activeApprovers.length === 0) {
    throw new Error(
      `Merged PR #${mergedPr.number} for ${normalizedApprovalRelPath} lacks a current non-stale APPROVED review from an independent human reviewer on PR head ${prHeadSha}`,
    );
  }
  const finalApprovalReview = activeReviewByLogin.get(approvalApprovedBy);
  if (!finalApprovalReview) {
    throw new Error(
      `Approval record approvedBy "${rawApproval.approvedBy}" did not independently approve PR #${mergedPr.number} head ${prHeadSha} (active approvers: [${activeApprovers.join(', ')}])`,
    );
  }

  let codeOwnerAuthority = null;
  if (codeOwners.userOwners.includes(approvalApprovedBy)) {
    codeOwnerAuthority = { type: 'user', owner: `@${approvalApprovedBy}` };
  }
  if (!codeOwnerAuthority) {
    // Bind team-based authority strictly to GitHub's time-of-approval onBehalfOf
    // team attestation on the reviewer's final-head APPROVED review. Never fall
    // back to current org team membership (which cannot prove authority at
    // approval time) or reuse onBehalfOf from older/comment/dismissed reviews.
    const matchedTeam = codeOwners.teamOwners.find((t) =>
      finalApprovalReview.onBehalfOfTeams.has(t),
    );
    if (matchedTeam) {
      codeOwnerAuthority = { type: 'onBehalfOf', owner: `@${matchedTeam}` };
    }
  }
  if (!codeOwnerAuthority) {
    const observedTeams = [...finalApprovalReview.onBehalfOfTeams]
      .map((t) => `@${t}`)
      .join(', ');
    throw new Error(
      `Approver "${rawApproval.approvedBy}" on PR #${mergedPr.number} lacks verified time-of-approval CODEOWNERS authority for ${normalizedApprovalRelPath} (required owners: [${codeOwners.owners.join(', ')}]; final-head APPROVED review onBehalfOf: [${observedTeams}])`,
    );
  }

  return {
    repo: expectedRepo,
    ref: normalizedRef,
    headBranch,
    headSha: validHeadSha,
    sourceCommit: validSourceCommit,
    approvalRecordPath: normalizedApprovalRelPath,
    approvalCommitSha,
    pullRequestNumber: mergedPr.number,
    pullRequestBaseRef: mergedPr.base.ref,
    approvers: activeApprovers,
    approvalReviewSubmittedAt: finalApprovalReview.submittedAt,
    requiredCodeOwners: codeOwners.owners,
    codeOwnerAuthority,
  };
}

function verifyDesktopReleaseRun({
  runId,
  sourceCommit,
  repo,
  execFileSyncImpl = execFileSync,
}) {
  const normalizedRunId = String(runId || '').trim();
  if (!/^\d+$/.test(normalizedRunId)) {
    throw new Error(`Invalid desktop release run ID: "${runId}"`);
  }
  const validCommit = assertCommitSha(sourceCommit);
  const expectedRepo = String(repo || '').trim();
  if (!isValidGitHubRepo(expectedRepo)) {
    throw new Error(`Invalid GitHub repository: "${repo}"`);
  }

  const { GH_PER_PAGE, MAX_GH_PAGES, fetchAllGhPages, ghApiJson } =
    createGhApiHelpers(execFileSyncImpl);

  const run = ghApiJson(
    `repos/${expectedRepo}/actions/runs/${normalizedRunId}`,
  );
  if (run?.head_repository?.full_name !== expectedRepo) {
    throw new Error(
      `Run ${normalizedRunId} belongs to fork/other repo ${run?.head_repository?.full_name}, expected ${expectedRepo}`,
    );
  }
  if (run?.path !== '.github/workflows/release-desktop-all.yml') {
    throw new Error(
      `Run ${normalizedRunId} belongs to ${run?.path}, expected .github/workflows/release-desktop-all.yml`,
    );
  }
  if (run?.conclusion !== 'success') {
    throw new Error(
      `Run ${normalizedRunId} conclusion is ${run?.conclusion}, expected success`,
    );
  }
  const headBranch = String(run?.head_branch || '').trim();
  if (!APPROVED_DESKTOP_RELEASE_BRANCH_RE.test(headBranch)) {
    throw new Error(
      `Run ${normalizedRunId} head_branch "${headBranch}" is not an approved protected desktop release branch (x, release/*, hotfix/*)`,
    );
  }
  const branchInfo = ghApiJson(
    `repos/${expectedRepo}/branches/${encodeURIComponent(headBranch)}`,
  );
  if (branchInfo?.protected !== true) {
    throw new Error(
      `Desktop release run branch "${headBranch}" is not protected`,
    );
  }
  const branchHeadSha = String(branchInfo?.commit?.sha || '')
    .trim()
    .toLowerCase();
  if (!COMMIT_SHA_RE.test(branchHeadSha)) {
    throw new Error(
      `Protected branch "${headBranch}" returned invalid tip commit "${branchInfo?.commit?.sha}"`,
    );
  }

  const runHeadSha = String(run?.head_sha || '')
    .trim()
    .toLowerCase();
  if (!COMMIT_SHA_RE.test(runHeadSha)) {
    throw new Error(
      `Run ${normalizedRunId} returned invalid head_sha "${run?.head_sha}"`,
    );
  }
  if (runHeadSha !== branchHeadSha) {
    const branchCompare = ghApiJson(
      `repos/${expectedRepo}/compare/${runHeadSha}...${branchHeadSha}`,
      { jq: '{status: .status}' },
    );
    const branchCompareStatus = String(branchCompare?.status || '');
    if (
      branchCompareStatus !== 'ahead' &&
      branchCompareStatus !== 'identical'
    ) {
      throw new Error(
        `Run ${normalizedRunId} head_sha ${runHeadSha} is not on protected branch "${headBranch}" tip ${branchHeadSha} (compare status: ${branchCompareStatus})`,
      );
    }
  }
  if (runHeadSha !== validCommit) {
    const compare = ghApiJson(
      `repos/${expectedRepo}/compare/${validCommit}...${runHeadSha}`,
      { jq: '{status: .status}' },
    );
    const compareStatus = String(compare?.status || '');
    if (compareStatus !== 'ahead' && compareStatus !== 'identical') {
      throw new Error(
        `Run ${normalizedRunId} head_sha ${runHeadSha} does not contain source_commit ${validCommit} (compare status: ${compareStatus})`,
      );
    }
  }

  const allJobs = fetchAllGhPages(
    `repos/${expectedRepo}/actions/runs/${normalizedRunId}/jobs?filter=all`,
    'jobs',
  );
  const latestJobByName = new Map();
  for (const job of allJobs) {
    if (typeof job?.name === 'string' && job.name) {
      const attempt = Number(job.run_attempt ?? 1);
      const prev = latestJobByName.get(job.name);
      if (!prev || attempt >= Number(prev.run_attempt ?? 1)) {
        latestJobByName.set(job.name, job);
      }
    }
  }
  const jobs = [...latestJobByName.values()];
  const hasSucceededRendererJob = jobs.some(
    (job) =>
      typeof job?.name === 'string' &&
      job.name.includes('build-renderer') &&
      job.status === 'completed' &&
      job.conclusion === 'success',
  );
  if (!hasSucceededRendererJob) {
    throw new Error(
      `Run ${normalizedRunId} does not have a completed successful build-renderer job`,
    );
  }
  const succeededPackageWinJobs = jobs.filter(
    (job) =>
      typeof job?.name === 'string' &&
      /\bpackage-win\b/.test(job.name) &&
      job.status === 'completed' &&
      job.conclusion === 'success' &&
      Number.isSafeInteger(job.id) &&
      job.id > 0,
  );
  if (succeededPackageWinJobs.length === 0) {
    throw new Error(
      `Run ${normalizedRunId} does not have a completed successful package-win release signing job`,
    );
  }
  const expectedSigningJobUrls = new Set(
    succeededPackageWinJobs.map(
      (job) =>
        `https://github.com/${expectedRepo}/actions/runs/${normalizedRunId}/job/${job.id}`,
    ),
  );
  let approvedDeploymentId = 0;
  for (let depPage = 1; depPage <= MAX_GH_PAGES; depPage += 1) {
    const deployments = ghApiJson(
      `repos/${expectedRepo}/deployments?sha=${runHeadSha}&environment=windows-release-signing&per_page=${GH_PER_PAGE}&page=${depPage}`,
    );
    const pageDeployments = Array.isArray(deployments) ? deployments : [];
    const candidateDeployments = pageDeployments.filter(
      (d) =>
        d?.environment === 'windows-release-signing' &&
        String(d?.sha || '')
          .trim()
          .toLowerCase() === runHeadSha &&
        String(d?.ref || '').trim() === headBranch &&
        d?.creator?.login === 'github-actions[bot]' &&
        Number.isSafeInteger(d?.id) &&
        d.id > 0,
    );
    for (const dep of candidateDeployments) {
      let hasBoundSuccess = false;
      for (let statusPage = 1; statusPage <= MAX_GH_PAGES; statusPage += 1) {
        const statuses = ghApiJson(
          `repos/${expectedRepo}/deployments/${dep.id}/statuses?per_page=${GH_PER_PAGE}&page=${statusPage}`,
        );
        const pageStatuses = Array.isArray(statuses) ? statuses : [];
        hasBoundSuccess = pageStatuses.some(
          (st) =>
            st?.state === 'success' &&
            st?.environment === 'windows-release-signing' &&
            st?.creator?.login === 'github-actions[bot]' &&
            expectedSigningJobUrls.has(String(st?.log_url || '').trim()),
        );
        if (hasBoundSuccess || pageStatuses.length < GH_PER_PAGE) {
          break;
        }
      }
      if (hasBoundSuccess) {
        approvedDeploymentId = dep.id;
        break;
      }
    }
    if (approvedDeploymentId || pageDeployments.length < GH_PER_PAGE) {
      break;
    }
  }
  if (!approvedDeploymentId) {
    throw new Error(
      `Run ${normalizedRunId} lacks a successful windows-release-signing deployment approval record bound to its package-win job on protected branch "${headBranch}"`,
    );
  }

  const artifacts = fetchAllGhPages(
    `repos/${expectedRepo}/actions/runs/${normalizedRunId}/artifacts`,
    'artifacts',
  );
  const expectedRunNum = Number(normalizedRunId);
  const findVerifiedArtifact = (expectedName) => {
    const matches = artifacts.filter(
      (a) =>
        typeof a?.name === 'string' &&
        a.name.toLowerCase() === expectedName.toLowerCase() &&
        a.expired !== true &&
        (a.workflow_run?.id === undefined ||
          Number(a.workflow_run.id) === expectedRunNum),
    );
    if (matches.length !== 1) {
      throw new Error(
        `Run ${normalizedRunId} expected exactly 1 non-expired artifact "${expectedName}", found ${matches.length}`,
      );
    }
    const found = matches[0];
    if (!Number.isSafeInteger(found.id) || found.id <= 0) {
      throw new Error(
        `Run ${normalizedRunId} artifact "${expectedName}" has invalid id`,
      );
    }
    const digest = typeof found.digest === 'string' ? found.digest.trim() : '';
    if (digest && !/^sha256:[0-9a-f]{64}$/i.test(digest)) {
      throw new Error(
        `Run ${normalizedRunId} artifact "${expectedName}" has invalid digest "${digest}"`,
      );
    }
    return {
      id: found.id,
      name: found.name,
      digest: digest.toLowerCase(),
    };
  };

  const rendererArtifact = findVerifiedArtifact(
    `desktop-renderer-${validCommit}`,
  );
  const provenanceArtifact = findVerifiedArtifact(
    `desktop-renderer-provenance-${validCommit}`,
  );

  return {
    runId: expectedRunNum,
    repo: expectedRepo,
    headBranch,
    runHeadSha,
    sourceCommit: validCommit,
    approvedDeploymentId,
    rendererArtifactId: rendererArtifact.id,
    rendererArtifactName: rendererArtifact.name,
    rendererArtifactDigest: rendererArtifact.digest,
    provenanceArtifactId: provenanceArtifact.id,
    provenanceArtifactName: provenanceArtifact.name,
    provenanceArtifactDigest: provenanceArtifact.digest,
  };
}

function archiveDesktopBase({
  appVersion,
  rendererDir,
  provenancePath = '',
  sourceCommit,
  buildId,
  buildNumber = '',
  approvalRecordPath = '',
  approvalRecord = null,
  requireApprovalRecord = false,
  allowSkipGpg = false,
  requireProtectedProvenance = false,
  repo = '',
  ref = '',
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
  let verifiedApproval = null;
  if (approvalRecord || approvalRecordPath) {
    const rawApproval =
      approvalRecord || loadMobileReleaseApprovalRecord(approvalRecordPath);
    verifiedApproval = validateDesktopReleaseApprovalRecord(rawApproval, {
      appVersion: validVersion,
      runId: trimmedBuildId,
      sourceCommit: validCommit,
      buildNumber,
    });
  } else if (requireApprovalRecord) {
    throw new Error(
      'Live desktop OTA base archival requires a verified release approval record (.github/ota-base-approvals/v<appVersion>-desktop.json)',
    );
  }
  let effectiveBuildNumber = String(
    buildNumber || verifiedApproval?.buildNumber || '',
  ).trim();
  let expectedRendererPackageSha256 = '';
  if (provenancePath) {
    if (
      !fs.existsSync(provenancePath) ||
      !fs.statSync(provenancePath).isFile()
    ) {
      throw new Error(`Desktop provenance file not found: ${provenancePath}`);
    }
    const prov = JSON.parse(fs.readFileSync(provenancePath, 'utf8'));
    if (
      prov?.allowSkipGpg === true ||
      String(prov?.allowSkipGpg || '').toLowerCase() === 'true'
    ) {
      throw new Error(
        'Refusing desktop build: provenance records allowSkipGpg=true',
      );
    }
    const provVersion = String(prov?.appVersion || '')
      .trim()
      .replace(/^v/, '');
    if (provVersion !== validVersion) {
      throw new Error(
        `Desktop provenance appVersion mismatch: expected "${validVersion}", got "${provVersion}"`,
      );
    }
    const provCommit = String(prov?.sourceCommit || '')
      .trim()
      .toLowerCase();
    if (provCommit !== validCommit) {
      throw new Error(
        `Desktop provenance sourceCommit mismatch: expected "${validCommit}", got "${provCommit}"`,
      );
    }
    const provBuildNumber = String(prov?.buildNumber || '').trim();
    if (effectiveBuildNumber && provBuildNumber !== effectiveBuildNumber) {
      throw new Error(
        `Desktop provenance buildNumber mismatch: expected "${effectiveBuildNumber}", got "${provBuildNumber}"`,
      );
    }
    if (!effectiveBuildNumber && provBuildNumber) {
      effectiveBuildNumber = provBuildNumber;
    }
    if (requireProtectedProvenance) {
      if (prov?.refProtected !== true) {
        throw new Error(
          'Refusing desktop build: provenance refProtected is not true',
        );
      }
      const provRef = String(prov?.ref || '').trim();
      if (!APPROVED_DESKTOP_RELEASE_REF_RE.test(provRef)) {
        throw new Error(
          `Refusing desktop build: provenance ref "${provRef}" is not an approved protected release branch ref`,
        );
      }
    }
    if (prov?.rendererPackageSha256 !== undefined) {
      const rawProvSha = String(prov.rendererPackageSha256 || '')
        .trim()
        .toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(rawProvSha)) {
        throw new Error(
          `Desktop provenance rendererPackageSha256 is invalid: "${prov.rendererPackageSha256}"`,
        );
      }
      expectedRendererPackageSha256 = rawProvSha;
    }
  } else if (requireProtectedProvenance) {
    throw new Error(
      'Desktop base archival requires --provenance-path when --require-protected-provenance is set',
    );
  }
  const bundleStageDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ota-archive-desktop-stage-'),
  );
  try {
    const metadata = buildDesktopBaseMetadataFromDir(
      rendererDir,
      bundleStageDir,
    );
    const packageSha256 = computeDesktopMetadataPackageSha256(metadata);
    if (
      expectedRendererPackageSha256 &&
      packageSha256 !== expectedRendererPackageSha256
    ) {
      throw new Error(
        `Desktop renderer content digest mismatch: provenance recorded ${expectedRendererPackageSha256}, computed ${packageSha256}`,
      );
    }
    if (
      verifiedApproval?.rendererPackageSha256 &&
      packageSha256 !== verifiedApproval.rendererPackageSha256
    ) {
      throw new Error(
        `Desktop renderer content digest mismatch against approval record: expected ${verifiedApproval.rendererPackageSha256}, computed ${packageSha256}`,
      );
    }
    return finalizeArchive({
      metadata,
      bundleStageDir,
      dryRun,
      registry,
      repository,
      approvalRepo: repo,
      approvalRef: ref,
      approvalRecordPath,
      execFileSyncImpl,
      appVersion: validVersion,
      platform: 'desktop',
      sourceCommit: validCommit,
      buildId: trimmedBuildId,
      buildNumber: effectiveBuildNumber,
      profile: OFFICIAL_DESKTOP_PROFILE,
      packageSha256,
    });
  } finally {
    fs.rmSync(bundleStageDir, { recursive: true, force: true });
  }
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
    '--aapt2-dump-path': 'aapt2DumpPath',
    '--approval-record-path': 'approvalRecordPath',
    '--renderer-dir': 'rendererDir',
    '--provenance-path': 'provenancePath',
    '--allow-skip-gpg': 'allowSkipGpg',
    '--registry': 'registry',
    '--repository': 'repository',
    '--run-id': 'runId',
    '--repo': 'repo',
    '--ref': 'ref',
    '--head-sha': 'headSha',
    '--files-json': 'filesJson',
    '--repo-root': 'repoRoot',
    '--package-sha256': 'packageSha256',
  };
  const options = {};
  const fileArgs = [];
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--require-approval-record') {
      options.requireApprovalRecord = true;
    } else if (arg === '--require-protected-provenance') {
      options.requireProtectedProvenance = true;
    } else if (arg === '--file') {
      fileArgs.push(argv[(i += 1)]);
    } else if (arg.startsWith('--file=')) {
      fileArgs.push(arg.slice('--file='.length));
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
  if (command === 'verify-desktop-run') {
    console.log(JSON.stringify(verifyDesktopReleaseRun(options), null, 2));
    return 0;
  }
  if (command === 'verify-mobile-approval' || command === 'verify-approval') {
    console.log(
      JSON.stringify(verifyMobileApprovalProvenance(options), null, 2),
    );
    return 0;
  }
  if (command === 'check-approval-current') {
    console.log(
      JSON.stringify(
        checkApprovalStillCurrent({
          repo: options.repo,
          ref: options.ref,
          approvalRecordPath: options.approvalRecordPath,
          expectedBuildId: options.buildId || '',
          expectedRunId: options.runId || '',
          expectedSourceCommit: options.sourceCommit || '',
          expectedPackageSha256: options.packageSha256 || '',
        }),
        null,
        2,
      ),
    );
    return 0;
  }
  if (command === 'resolve-approval-targets') {
    const files = options.filesJson ? JSON.parse(options.filesJson) : fileArgs;
    console.log(
      JSON.stringify(
        resolveApprovalTargets({
          files,
          repoRoot: options.repoRoot || process.cwd(),
        }),
      ),
    );
    return 0;
  }
  console.log(
    'Usage: node development/scripts/archive-ota-base-bundle.js <mobile|desktop|verify-desktop-run|verify-approval|verify-mobile-approval|resolve-approval-targets> [options]',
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
  checkApprovalStillCurrent,
  computeDesktopRendererPackageSha256,
  encodePaxPathRecord,
  extractMobileBaseMetadataFromArchive,
  loadMobileReleaseApprovalRecord,
  mapAndroidAabEntryToMetadataKey,
  mapIosEntryToMetadataKey,
  packWhitelistedBaseBundleTar,
  resolveApprovalTargets,
  resolveCodeownersForPath,
  validateDesktopReleaseApprovalRecord,
  validateEasBuildRecord,
  validateMobileReleaseApprovalRecord,
  verifyDesktopReleaseRun,
  verifyMobileApprovalProvenance,
  verifyReleaseApprovalProvenance: verifyMobileApprovalProvenance,
};
