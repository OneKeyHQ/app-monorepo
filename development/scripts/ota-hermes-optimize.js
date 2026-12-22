/* eslint-disable onekey/no-raw-error */
/* cspell:ignore hermesc bytecode bsdiff */

const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const { createBsdiffZ1Patch } = require('./bsdiff');

const HBC_MAGIC = Buffer.from('c61fbc03c103191f', 'hex');
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

const capabilitiesCache = new Map();

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readHbcHeader(filePathOrBuffer) {
  let header;
  if (Buffer.isBuffer(filePathOrBuffer)) {
    if (filePathOrBuffer.length < 16) return null;
    header = filePathOrBuffer.subarray(0, 16);
  } else {
    const fd = fs.openSync(filePathOrBuffer, 'r');
    try {
      header = Buffer.alloc(16);
      const bytesRead = fs.readSync(fd, header, 0, 16, 0);
      if (bytesRead < 16) return null;
    } finally {
      fs.closeSync(fd);
    }
  }
  if (!header.subarray(0, 8).equals(HBC_MAGIC)) {
    return null;
  }
  return {
    magicHex: header.subarray(0, 8).toString('hex'),
    bytecodeVersion: header.readUInt32LE(8),
  };
}

function detectHermescCapabilities(
  hermescPath,
  { execFileSyncImpl = execFileSync } = {},
) {
  const resolved = String(hermescPath || '').trim();
  if (!resolved) {
    return {
      available: false,
      releaseVersion: '',
      bytecodeVersion: null,
      supportsBaseBytecode: false,
    };
  }
  if (execFileSyncImpl === execFileSync && capabilitiesCache.has(resolved)) {
    return capabilitiesCache.get(resolved);
  }
  try {
    const versionOut = String(
      execFileSyncImpl(resolved, ['--version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
    const helpOut = String(
      execFileSyncImpl(resolved, ['--help'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
    const relMatch = versionOut.match(/Hermes release version:\s*([^\r\n]+)/i);
    const bcMatch = versionOut.match(/HBC bytecode version:\s*(\d+)/i);
    const bytecodeVersion = bcMatch ? Number(bcMatch[1]) : null;
    const caps = {
      available: Number.isSafeInteger(bytecodeVersion) && bytecodeVersion > 0,
      releaseVersion: relMatch ? relMatch[1].trim() : '',
      bytecodeVersion,
      supportsBaseBytecode: /-base-bytecode(?:=|\b)/.test(helpOut),
    };
    if (execFileSyncImpl === execFileSync) {
      capabilitiesCache.set(resolved, caps);
    }
    return caps;
  } catch {
    return {
      available: false,
      releaseVersion: '',
      bytecodeVersion: null,
      supportsBaseBytecode: false,
    };
  }
}

function isSafeRelativeKey(relKey) {
  if (typeof relKey !== 'string' || !relKey) return false;
  if (
    relKey.startsWith('/') ||
    relKey.includes('\\') ||
    relKey.includes('\0')
  ) {
    return false;
  }
  const parts = relKey.split('/');
  return parts.every((p) => p.length > 0 && p !== '.' && p !== '..');
}

function resolveCandidateBaseRelPaths(platform, logicalKey) {
  if (!isSafeRelativeKey(logicalKey)) return [];
  const candidates = [logicalKey];
  if (logicalKey === 'main.jsbundle.hbc') {
    if (platform === 'ios') {
      candidates.push('main.jsbundle');
    } else if (platform === 'android') {
      candidates.push('index.android.bundle', 'assets/index.android.bundle');
    }
  } else if (platform === 'android' && !logicalKey.startsWith('assets/')) {
    candidates.push(`assets/${logicalKey}`);
  }
  return [...new Set(candidates)];
}

function resolveSafeRegularFile(baseRootDir, relPath) {
  if (!isSafeRelativeKey(relPath)) return null;
  const rootReal = fs.realpathSync(baseRootDir);
  const fullPath = path.resolve(rootReal, relPath);
  if (fullPath !== rootReal && !fullPath.startsWith(`${rootReal}${path.sep}`)) {
    return null;
  }
  if (!fs.existsSync(fullPath)) return null;
  const lst = fs.lstatSync(fullPath);
  if (lst.isSymbolicLink() || !lst.isFile()) return null;
  const realFull = fs.realpathSync(fullPath);
  if (realFull !== rootReal && !realFull.startsWith(`${rootReal}${path.sep}`)) {
    return null;
  }
  return realFull;
}

function normalizeAppVersion(v) {
  return String(v || '')
    .trim()
    .replace(/^v/i, '');
}

function readPackageAppVersion() {
  try {
    const pkgPath = path.resolve(__dirname, '../../package.json');
    if (!fs.existsSync(pkgPath)) return '';
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return normalizeAppVersion(pkg?.version || '');
  } catch {
    return '';
  }
}

function validateSourceMapFile(mapPath) {
  if (!fs.existsSync(mapPath)) return false;
  const st = fs.statSync(mapPath);
  if (!st.isFile() || st.size === 0) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
    return (
      Boolean(parsed) &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      parsed.version === 3 &&
      typeof parsed.mappings === 'string'
    );
  } catch {
    return false;
  }
}

function loadVerifiedHermesBaseContext({
  platform,
  appVersion = '',
  hermescPath,
  env = process.env,
  execFileSyncImpl = execFileSync,
  warn = (msg) => console.warn(msg),
} = {}) {
  const toggle = String(
    env.ONEKEY_OTA_HERMES_BASE_BYTECODE ?? 'true',
  ).toLowerCase();
  if (toggle === 'false' || toggle === '0') {
    return { enabled: false, reason: 'disabled_by_env' };
  }

  const baseDir = String(env.ONEKEY_OTA_BASE_DIR || '').trim();
  const explicitBundleDir = String(env.ONEKEY_OTA_BASE_BUNDLE_DIR || '').trim();
  const baseBundleDir =
    explicitBundleDir || (baseDir ? path.join(baseDir, 'base-bundle') : '');
  if (!baseBundleDir) {
    return { enabled: false, reason: 'no_base_dir' };
  }

  if (platform !== 'ios' && platform !== 'android') {
    warn(
      `[ota-hermes-optimize] Unsupported platform "${platform}"; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'unsupported_platform' };
  }

  if (
    !fs.existsSync(baseBundleDir) ||
    !fs.statSync(baseBundleDir).isDirectory()
  ) {
    warn(
      `[ota-hermes-optimize] Base bundle directory not found (${baseBundleDir}); falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'missing_base_bundle_dir' };
  }

  const caps = detectHermescCapabilities(hermescPath, { execFileSyncImpl });
  if (!caps.available || !caps.supportsBaseBytecode) {
    warn(
      `[ota-hermes-optimize] hermesc (${hermescPath}) does not support -base-bytecode; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'hermesc_unsupported' };
  }

  const targetAppVersion = normalizeAppVersion(
    appVersion || env.BUILD_APP_VERSION || readPackageAppVersion(),
  );
  if (!targetAppVersion) {
    warn(
      '[ota-hermes-optimize] Target appVersion is unknown; falling back to normal hermesc.',
    );
    return { enabled: false, reason: 'missing_target_app_version' };
  }

  const inferredBaseRoot =
    baseDir ||
    (path.basename(baseBundleDir) === 'base-bundle'
      ? path.dirname(baseBundleDir)
      : '');

  // Always require base-metadata.json so every base HBC file is verified by
  // exact SHA-256 against the published/audited manifest (never skip even with
  // explicit ONEKEY_OTA_BASE_BUNDLE_DIR).
  const baseMetadataPath =
    String(env.ONEKEY_OTA_BASE_METADATA_PATH || '').trim() ||
    (inferredBaseRoot ? path.join(inferredBaseRoot, 'base-metadata.json') : '');
  if (!baseMetadataPath || !fs.existsSync(baseMetadataPath)) {
    warn(
      `[ota-hermes-optimize] Missing base-metadata.json (${baseMetadataPath || 'unset'}); falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'missing_base_metadata' };
  }
  let baseMetadata;
  try {
    const parsed = JSON.parse(fs.readFileSync(baseMetadataPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('base-metadata.json must be a JSON object');
    }
    baseMetadata = parsed;
  } catch (error) {
    warn(
      `[ota-hermes-optimize] Invalid base-metadata.json (${baseMetadataPath}): ${error instanceof Error ? error.message : String(error)}; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'invalid_base_metadata' };
  }

  // Always require base-release.json (or explicit ONEKEY_OTA_BASE_RELEASE_PATH)
  // to bind the base bundle to the exact platform and appVersion (and Hermes
  // bytecode/compiler versions when recorded).
  const baseReleasePath =
    String(env.ONEKEY_OTA_BASE_RELEASE_PATH || '').trim() ||
    (inferredBaseRoot ? path.join(inferredBaseRoot, 'base-release.json') : '');
  if (!baseReleasePath || !fs.existsSync(baseReleasePath)) {
    warn(
      `[ota-hermes-optimize] Missing base-release.json (${baseReleasePath || 'unset'}); cannot verify base platform/appVersion, falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'missing_base_release' };
  }
  let baseRelease;
  try {
    baseRelease = JSON.parse(fs.readFileSync(baseReleasePath, 'utf8'));
  } catch (error) {
    warn(
      `[ota-hermes-optimize] Failed to parse base-release.json (${baseReleasePath}): ${error instanceof Error ? error.message : String(error)}; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'invalid_base_release' };
  }
  const relPlatform = String(baseRelease?.platform || '').trim();
  if (!relPlatform || relPlatform !== platform) {
    warn(
      `[ota-hermes-optimize] Base release platform mismatch: expected "${platform}", got "${relPlatform || '(missing)'}"; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'platform_mismatch' };
  }
  const relVersion = normalizeAppVersion(baseRelease?.appVersion || '');
  if (!relVersion || relVersion !== targetAppVersion) {
    warn(
      `[ota-hermes-optimize] Base release appVersion mismatch: expected "${targetAppVersion}", got "${relVersion || '(missing)'}"; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'version_mismatch' };
  }
  if (
    baseRelease?.hermesBytecodeVersion !== undefined &&
    Number(baseRelease.hermesBytecodeVersion) !== caps.bytecodeVersion
  ) {
    warn(
      `[ota-hermes-optimize] Base release Hermes bytecode version mismatch: expected ${caps.bytecodeVersion}, got ${baseRelease.hermesBytecodeVersion}; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'bytecode_version_mismatch' };
  }
  if (
    baseRelease?.hermesReleaseVersion &&
    caps.releaseVersion &&
    String(baseRelease.hermesReleaseVersion).trim() !== caps.releaseVersion
  ) {
    warn(
      `[ota-hermes-optimize] Base release Hermes compiler version mismatch: expected "${caps.releaseVersion}", got "${baseRelease.hermesReleaseVersion}"; falling back to normal hermesc.`,
    );
    return { enabled: false, reason: 'compiler_version_mismatch' };
  }

  return {
    enabled: true,
    platform,
    appVersion: targetAppVersion,
    baseBundleDir: fs.realpathSync(baseBundleDir),
    baseMetadata,
    baseRelease,
    hermesBytecodeVersion: caps.bytecodeVersion,
    hermesReleaseVersion: caps.releaseVersion,
  };
}

function resolveVerifiedBaseHbc(baseContext, logicalKey, warn) {
  if (!baseContext?.enabled || !baseContext.baseMetadata) return null;
  const rawExpected = baseContext.baseMetadata[logicalKey];
  if (typeof rawExpected !== 'string' || !SHA256_HEX_RE.test(rawExpected)) {
    return null;
  }
  const expectedSha256 = rawExpected.toLowerCase();

  const candidates = resolveCandidateBaseRelPaths(
    baseContext.platform,
    logicalKey,
  );
  for (const relPath of candidates) {
    const filePath = resolveSafeRegularFile(baseContext.baseBundleDir, relPath);
    if (filePath) {
      const bytes = fs.readFileSync(filePath);
      const header = readHbcHeader(bytes);
      if (
        !header ||
        header.bytecodeVersion !== baseContext.hermesBytecodeVersion
      ) {
        warn(
          `[ota-hermes-optimize] Skipping base HBC "${logicalKey}" (${relPath}): invalid header or bytecode version (got ${header?.bytecodeVersion ?? 'non-HBC'}, expected ${baseContext.hermesBytecodeVersion}).`,
        );
        return null;
      }
      const actualSha = sha256Buffer(bytes);
      if (actualSha !== expectedSha256) {
        warn(
          `[ota-hermes-optimize] Skipping base HBC "${logicalKey}" (${relPath}): SHA-256 mismatch (expected ${expectedSha256}, got ${actualSha}).`,
        );
        return null;
      }
      return {
        filePath,
        bytes,
        sha256: actualSha,
      };
    }
  }
  return null;
}

function runHermescSpawn(hermescPath, args, { spawnImpl = spawn } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawnImpl(hermescPath, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `hermesc failed (code=${code}, signal=${signal}): ${args.join(' ')}`,
          ),
        );
      }
    });
  });
}

function runHermescSync(
  hermescPath,
  args,
  { execFileSyncImpl = execFileSync } = {},
) {
  execFileSyncImpl(hermescPath, args, { stdio: 'inherit' });
}

function buildHermescArgs({ outPath, inputPath, baseBytecodePath = '' }) {
  const args = ['-O', '-emit-binary', '-output-source-map'];
  if (baseBytecodePath) {
    args.push(`-base-bytecode=${baseBytecodePath}`);
  }
  args.push(`-out=${outPath}`, inputPath);
  return args;
}

class PairedSwapRollbackError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PairedSwapRollbackError';
  }
}

/**
 * Atomically swap outPath (+ optional outPath.map) with staged delta outputs
 * on the same filesystem. If replacing the paired sourcemap fails after outPath
 * moved, roll back BOTH files to their original normal copies; if rollback
 * itself fails, throw PairedSwapRollbackError to block the build rather than
 * silently shipping a mismatched HBC/sourcemap pair.
 */
function swapHbcAndMapWithRollback({
  outPath,
  normalMapPath,
  hasNormalMap,
  deltaOutPath,
  deltaMapPath,
  stageDir,
  renameSyncImpl = fs.renameSync,
  rollbackRenameSyncImpl = fs.renameSync,
}) {
  const backupHbcPath = path.join(stageDir, 'orig.hbc');
  const backupMapPath = path.join(stageDir, 'orig.hbc.map');

  let movedOrigHbc = false;
  let movedOrigMap = false;
  let movedDeltaHbc = false;
  let movedDeltaMap = false;

  try {
    renameSyncImpl(outPath, backupHbcPath);
    movedOrigHbc = true;
    if (hasNormalMap) {
      renameSyncImpl(normalMapPath, backupMapPath);
      movedOrigMap = true;
    }

    renameSyncImpl(deltaOutPath, outPath);
    movedDeltaHbc = true;
    if (hasNormalMap) {
      renameSyncImpl(deltaMapPath, normalMapPath);
      movedDeltaMap = true;
    }
  } catch (swapError) {
    const rollbackErrors = [];
    try {
      if (movedOrigMap && fs.existsSync(backupMapPath)) {
        rollbackRenameSyncImpl(backupMapPath, normalMapPath);
      } else if (movedDeltaMap && fs.existsSync(normalMapPath)) {
        fs.rmSync(normalMapPath, { force: true });
      }
    } catch (rbErr) {
      rollbackErrors.push(
        `map rollback failed: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`,
      );
    }
    try {
      if (movedOrigHbc && fs.existsSync(backupHbcPath)) {
        rollbackRenameSyncImpl(backupHbcPath, outPath);
      } else if (movedDeltaHbc && fs.existsSync(outPath)) {
        fs.rmSync(outPath, { force: true });
      }
    } catch (rbErr) {
      rollbackErrors.push(
        `hbc rollback failed: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`,
      );
    }
    if (rollbackErrors.length > 0) {
      throw new PairedSwapRollbackError(
        `Delta HBC/map swap failed (${swapError instanceof Error ? swapError.message : String(swapError)}) AND rollback failed (${rollbackErrors.join('; ')})`,
      );
    }
    throw swapError;
  }
}

function finalizeDeltaCandidate({
  outPath,
  deltaOutPath,
  stageDir,
  baseInfo,
  normalBytes,
  expectedBytecodeVersion,
  logicalKey,
  renameSyncImpl = fs.renameSync,
  rollbackRenameSyncImpl = fs.renameSync,
  warn,
}) {
  const deltaBytes = fs.readFileSync(deltaOutPath);
  const deltaHeader = readHbcHeader(deltaBytes);
  if (!deltaHeader || deltaHeader.bytecodeVersion !== expectedBytecodeVersion) {
    warn(
      `[ota-hermes-optimize] Delta HBC output invalid for "${logicalKey}"; keeping normal build.`,
    );
    return {
      mode: 'normal-fallback',
      optimized: false,
      reusedUnchanged: false,
    };
  }
  const normalMapPath = `${outPath}.map`;
  const deltaMapPath = `${deltaOutPath}.map`;
  const hasNormalMap = fs.existsSync(normalMapPath);
  if (hasNormalMap && !validateSourceMapFile(deltaMapPath)) {
    warn(
      `[ota-hermes-optimize] Delta HBC sourcemap missing or invalid JSON for "${logicalKey}"; keeping normal build.`,
    );
    return {
      mode: 'normal-fallback',
      optimized: false,
      reusedUnchanged: false,
    };
  }

  const normalPatch = createBsdiffZ1Patch(baseInfo.bytes, normalBytes);
  const deltaPatch = createBsdiffZ1Patch(baseInfo.bytes, deltaBytes);
  if (deltaPatch.length < normalPatch.length) {
    swapHbcAndMapWithRollback({
      outPath,
      normalMapPath,
      hasNormalMap,
      deltaOutPath,
      deltaMapPath,
      stageDir,
      renameSyncImpl,
      rollbackRenameSyncImpl,
    });
    return {
      mode: 'delta-optimized',
      optimized: true,
      reusedUnchanged: false,
      normalPatchBytes: normalPatch.length,
      deltaPatchBytes: deltaPatch.length,
      savedPatchBytes: normalPatch.length - deltaPatch.length,
      normalSize: normalBytes.length,
      deltaSize: deltaBytes.length,
    };
  }
  return {
    mode: 'normal-smaller',
    optimized: false,
    reusedUnchanged: false,
    normalPatchBytes: normalPatch.length,
    deltaPatchBytes: deltaPatch.length,
    savedPatchBytes: 0,
    normalSize: normalBytes.length,
    deltaSize: deltaBytes.length,
  };
}

async function compileHbcWithOptionalBaseOptimizationAsync({
  hermescPath,
  inputPath,
  outPath,
  logicalKey,
  baseContext,
  spawnImpl = spawn,
  renameSyncImpl = fs.renameSync,
  rollbackRenameSyncImpl = fs.renameSync,
  warn = (msg) => console.warn(msg),
}) {
  await runHermescSpawn(hermescPath, buildHermescArgs({ outPath, inputPath }), {
    spawnImpl,
  });
  if (!baseContext?.enabled) {
    return { mode: 'normal', optimized: false, reusedUnchanged: false };
  }

  let stageDir = '';
  try {
    const baseInfo = resolveVerifiedBaseHbc(baseContext, logicalKey, warn);
    if (!baseInfo) {
      return {
        mode: 'normal-no-base',
        optimized: false,
        reusedUnchanged: false,
      };
    }
    const normalBytes = fs.readFileSync(outPath);
    const normalSha = sha256Buffer(normalBytes);
    if (normalSha === baseInfo.sha256) {
      return {
        mode: 'reused-unchanged',
        optimized: false,
        reusedUnchanged: true,
        normalSize: normalBytes.length,
      };
    }

    stageDir = fs.mkdtempSync(
      path.join(path.dirname(path.resolve(outPath)), '.ota-hermes-'),
    );
    const deltaOutPath = path.join(stageDir, 'delta.hbc');
    await runHermescSpawn(
      hermescPath,
      buildHermescArgs({
        outPath: deltaOutPath,
        inputPath,
        baseBytecodePath: baseInfo.filePath,
      }),
      { spawnImpl },
    );
    return finalizeDeltaCandidate({
      outPath,
      deltaOutPath,
      stageDir,
      baseInfo,
      normalBytes,
      expectedBytecodeVersion: baseContext.hermesBytecodeVersion,
      logicalKey,
      renameSyncImpl,
      rollbackRenameSyncImpl,
      warn,
    });
  } catch (error) {
    if (error instanceof PairedSwapRollbackError) {
      throw error;
    }
    warn(
      `[ota-hermes-optimize] WARNING: -base-bytecode optimization failed for "${logicalKey}": ${error instanceof Error ? error.message : String(error)}; keeping normal HBC.`,
    );
    return {
      mode: 'normal-fallback',
      optimized: false,
      reusedUnchanged: false,
    };
  } finally {
    if (stageDir) {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }
  }
}

function compileHbcWithOptionalBaseOptimizationSync({
  hermescPath,
  inputPath,
  outPath,
  logicalKey,
  baseContext,
  execFileSyncImpl = execFileSync,
  renameSyncImpl = fs.renameSync,
  rollbackRenameSyncImpl = fs.renameSync,
  warn = (msg) => console.warn(msg),
}) {
  runHermescSync(hermescPath, buildHermescArgs({ outPath, inputPath }), {
    execFileSyncImpl,
  });
  if (!baseContext?.enabled) {
    return { mode: 'normal', optimized: false, reusedUnchanged: false };
  }

  let stageDir = '';
  try {
    const baseInfo = resolveVerifiedBaseHbc(baseContext, logicalKey, warn);
    if (!baseInfo) {
      return {
        mode: 'normal-no-base',
        optimized: false,
        reusedUnchanged: false,
      };
    }
    const normalBytes = fs.readFileSync(outPath);
    const normalSha = sha256Buffer(normalBytes);
    if (normalSha === baseInfo.sha256) {
      return {
        mode: 'reused-unchanged',
        optimized: false,
        reusedUnchanged: true,
        normalSize: normalBytes.length,
      };
    }

    stageDir = fs.mkdtempSync(
      path.join(path.dirname(path.resolve(outPath)), '.ota-hermes-'),
    );
    const deltaOutPath = path.join(stageDir, 'delta.hbc');
    runHermescSync(
      hermescPath,
      buildHermescArgs({
        outPath: deltaOutPath,
        inputPath,
        baseBytecodePath: baseInfo.filePath,
      }),
      { execFileSyncImpl },
    );
    return finalizeDeltaCandidate({
      outPath,
      deltaOutPath,
      stageDir,
      baseInfo,
      normalBytes,
      expectedBytecodeVersion: baseContext.hermesBytecodeVersion,
      logicalKey,
      renameSyncImpl,
      rollbackRenameSyncImpl,
      warn,
    });
  } catch (error) {
    if (error instanceof PairedSwapRollbackError) {
      throw error;
    }
    warn(
      `[ota-hermes-optimize] WARNING: -base-bytecode optimization failed for "${logicalKey}": ${error instanceof Error ? error.message : String(error)}; keeping normal HBC.`,
    );
    return {
      mode: 'normal-fallback',
      optimized: false,
      reusedUnchanged: false,
    };
  } finally {
    if (stageDir) {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }
  }
}

module.exports = {
  HBC_MAGIC,
  PairedSwapRollbackError,
  buildHermescArgs,
  compileHbcWithOptionalBaseOptimizationAsync,
  compileHbcWithOptionalBaseOptimizationSync,
  detectHermescCapabilities,
  loadVerifiedHermesBaseContext,
  readHbcHeader,
  resolveCandidateBaseRelPaths,
  resolveVerifiedBaseHbc,
  validateSourceMapFile,
};
