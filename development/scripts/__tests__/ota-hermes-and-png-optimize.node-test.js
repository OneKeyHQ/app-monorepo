/* eslint-disable onekey/no-raw-error */
/* cspell:ignore aapt hermesc bytecode bsdiff bsdiffz pngs uncrunched IHDR IEND IDAT nodpi mdpi xhdpi */

const assert = require('assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const test = require('node:test');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const { archiveMobileBase } = require('../archive-ota-base-bundle');
const { applyBsdiffZ1Patch, createBsdiffZ1Patch } = require('../bsdiff');
const { generateOtaDiffBundle } = require('../generate-ota-diff-bundle');
const {
  extractValidatedPngFromAapt2Flat,
  findAapt2Binary,
  optimizeAndroidDrawablePngs,
} = require('../ota-android-png-optimize');
const { pushBaseManifest } = require('../ota-base-bundle-oci');
const {
  HBC_MAGIC,
  PairedSwapRollbackError,
  compileHbcWithOptionalBaseOptimizationAsync,
  compileHbcWithOptionalBaseOptimizationSync,
  detectHermescCapabilities,
  loadVerifiedHermesBaseContext,
  readHbcHeader,
  validateSourceMapFile,
} = require('../ota-hermes-optimize');

const REPO_ROOT = path.resolve(__dirname, '../../..');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function findRepoHermesc() {
  let platformDir = 'win64-bin';
  if (process.platform === 'darwin') {
    platformDir = 'osx-bin';
  } else if (process.platform === 'linux') {
    platformDir = 'linux64-bin';
  }
  const exe = process.platform === 'win32' ? 'hermesc.exe' : 'hermesc';
  const candidates = [
    path.join(
      REPO_ROOT,
      'node_modules/hermes-compiler/hermesc',
      platformDir,
      exe,
    ),
    path.join(
      REPO_ROOT,
      'apps/mobile/node_modules/hermes-compiler/hermesc',
      platformDir,
      exe,
    ),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function makeFakeHbcBuffer(bytecodeVersion, payloadText) {
  const header = Buffer.alloc(16, 0);
  HBC_MAGIC.copy(header, 0);
  header.writeUInt32LE(bytecodeVersion, 8);
  return Buffer.concat([header, Buffer.from(payloadText, 'utf8')]);
}

function makeValidSourceMap(sourceName = 'index.js') {
  return JSON.stringify({
    version: 3,
    sources: [sourceName],
    names: [],
    mappings: 'AAAA',
  });
}

function crc32(buf) {
  let c = 0xff_ff_ff_ff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xed_b8_83_20 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xff_ff_ff_ff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Create a valid RGBA 16x16 PNG where every pixel is identical opaque red,
 * stored uncompressed (level 0) as 32-bit RGBA so AAPT2 crunching always
 * re-encodes it smaller (indexed/compressed).
 */
function makeUncrunchedTestPng(width = 16, height = 16) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowLen = 1 + width * 4;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * rowLen] = 0; // filter None
    for (let x = 0; x < width; x += 1) {
      const idx = y * rowLen + 1 + x * 4;
      raw[idx] = 220; // R
      raw[idx + 1] = 40; // G
      raw[idx + 2] = 40; // B
      raw[idx + 3] = 255; // A
    }
  }
  const idat = zlib.deflateSync(raw, { level: 0 });
  return Buffer.concat([
    sig,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idat),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeLargeSampleJs(variant) {
  const lines = [];
  for (let i = 0; i < 400; i += 1) {
    lines.push(
      `function fn_${i}(x) { return "onekey_symbol_table_entry_${i}_payload_" + (x + ${i}); }`,
    );
  }
  if (variant === 'changed') {
    lines.unshift(
      'function fn_inserted_prefix(z) { return "newly_added_prefix_string_constant_" + z; }',
    );
    lines[120] =
      'function fn_119(x) { return "onekey_symbol_table_entry_119_edited_" + (x + 999); }';
  }
  lines.push('globalThis.__entry = fn_0(1) + fn_399(2);');
  return lines.join('\n');
}

function createFakeHermescExec({
  bytecodeVersion = 99,
  releaseVersion = '260318099.0.4',
  supportsBaseBytecode = true,
  onCompile,
} = {}) {
  return (bin, args) => {
    if (args[0] === '--version') {
      return `Hermes JavaScript compiler.\n  Hermes release version: ${releaseVersion}\n  HBC bytecode version: ${bytecodeVersion}\n`;
    }
    if (args[0] === '--help') {
      return supportsBaseBytecode
        ? 'USAGE: hermesc [options]\n  -base-bytecode=<filename> - base bytecode\n'
        : 'USAGE: hermesc [options]\n  -emit-binary\n';
    }
    const outArg = args.find((a) => a.startsWith('-out='));
    const baseArg = args.find((a) => a.startsWith('-base-bytecode='));
    const outPath = outArg ? outArg.slice('-out='.length) : '';
    const basePath = baseArg ? baseArg.slice('-base-bytecode='.length) : '';
    const inputPath = args[args.length - 1];
    if (onCompile) {
      onCompile({ bin, args, outPath, basePath, inputPath });
    }
    return '';
  };
}

function stageVerifiedBaseDir(
  rootDir,
  {
    platform = 'ios',
    appVersion = '6.9.0',
    hermesBytecodeVersion = 99,
    hermesReleaseVersion = '',
    files = {},
    writeRelease = true,
    writeMetadata = true,
  },
) {
  const baseBundleDir = path.join(rootDir, 'base-bundle');
  fs.mkdirSync(baseBundleDir, { recursive: true });
  const metadata = {};
  for (const [relPath, buf] of Object.entries(files)) {
    const dest = path.join(baseBundleDir, relPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
    metadata[relPath] = sha256(buf);
  }
  if (writeMetadata) {
    fs.writeFileSync(
      path.join(rootDir, 'base-metadata.json'),
      JSON.stringify(metadata, null, 2),
      'utf8',
    );
  }
  if (writeRelease) {
    fs.writeFileSync(
      path.join(rootDir, 'base-release.json'),
      JSON.stringify(
        {
          schemaVersion: 1,
          platform,
          appVersion,
          ...(hermesBytecodeVersion !== undefined
            ? { hermesBytecodeVersion }
            : {}),
          ...(hermesReleaseVersion ? { hermesReleaseVersion } : {}),
        },
        null,
        2,
      ),
      'utf8',
    );
  }
  return { baseDir: rootDir, baseBundleDir, metadata };
}

test('loadVerifiedHermesBaseContext enforces base-metadata.json and base-release.json even with explicit ONEKEY_OTA_BASE_BUNDLE_DIR', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-hermes-ctx-'));
  try {
    const hbc = makeFakeHbcBuffer(99, 'base');
    const warnings = [];
    const execFileSyncImpl = createFakeHermescExec();

    // 1. Explicit ONEKEY_OTA_BASE_BUNDLE_DIR without metadata/release must be rejected
    const orphanBundleDir = path.join(tmpDir, 'orphan-bundle');
    fs.mkdirSync(orphanBundleDir, { recursive: true });
    fs.writeFileSync(path.join(orphanBundleDir, 'common.bundle'), hbc);
    const orphanCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_BUNDLE_DIR: orphanBundleDir },
      execFileSyncImpl,
      warn: (m) => warnings.push(m),
    });
    assert.equal(orphanCtx.enabled, false);
    assert.equal(orphanCtx.reason, 'missing_base_metadata');

    // 2. Metadata present but base-release.json missing -> rejected
    const noRelDir = path.join(tmpDir, 'no-release');
    stageVerifiedBaseDir(noRelDir, {
      files: { 'common.bundle': hbc },
      writeRelease: false,
    });
    const noRelCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: noRelDir },
      execFileSyncImpl,
      warn: (m) => warnings.push(m),
    });
    assert.equal(noRelCtx.enabled, false);
    assert.equal(noRelCtx.reason, 'missing_base_release');

    // 3. Platform mismatch -> rejected
    const wrongPlatDir = path.join(tmpDir, 'wrong-platform');
    stageVerifiedBaseDir(wrongPlatDir, {
      platform: 'android',
      files: { 'common.bundle': hbc },
    });
    const wrongPlatCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: wrongPlatDir },
      execFileSyncImpl,
      warn: (m) => warnings.push(m),
    });
    assert.equal(wrongPlatCtx.enabled, false);
    assert.equal(wrongPlatCtx.reason, 'platform_mismatch');

    // 4. Version mismatch -> rejected
    const wrongVerDir = path.join(tmpDir, 'wrong-ver');
    stageVerifiedBaseDir(wrongVerDir, {
      appVersion: '6.8.0',
      files: { 'common.bundle': hbc },
    });
    const wrongVerCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: wrongVerDir },
      execFileSyncImpl,
      warn: (m) => warnings.push(m),
    });
    assert.equal(wrongVerCtx.enabled, false);
    assert.equal(wrongVerCtx.reason, 'version_mismatch');

    // 5. Hermes bytecode version mismatch -> rejected
    const wrongBcDir = path.join(tmpDir, 'wrong-bc');
    stageVerifiedBaseDir(wrongBcDir, {
      hermesBytecodeVersion: 98,
      files: { 'common.bundle': hbc },
    });
    const wrongBcCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: wrongBcDir },
      execFileSyncImpl,
      warn: (m) => warnings.push(m),
    });
    assert.equal(wrongBcCtx.enabled, false);
    assert.equal(wrongBcCtx.reason, 'bytecode_version_mismatch');

    // 6. Explicit overrides with BOTH metadata + release valid -> enabled
    const validDir = path.join(tmpDir, 'valid');
    stageVerifiedBaseDir(validDir, {
      platform: 'ios',
      appVersion: '6.9.0',
      hermesBytecodeVersion: 99,
      files: { 'common.bundle': hbc },
    });
    const validCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: {
        ONEKEY_OTA_BASE_BUNDLE_DIR: path.join(validDir, 'base-bundle'),
        ONEKEY_OTA_BASE_METADATA_PATH: path.join(
          validDir,
          'base-metadata.json',
        ),
        ONEKEY_OTA_BASE_RELEASE_PATH: path.join(validDir, 'base-release.json'),
      },
      execFileSyncImpl,
      warn: (m) => warnings.push(m),
    });
    assert.equal(validCtx.enabled, true);
    assert.equal(validCtx.hermesBytecodeVersion, 99);

    // 7. Disabled via env toggle
    const disabledCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: {
        ONEKEY_OTA_BASE_DIR: validDir,
        ONEKEY_OTA_HERMES_BASE_BYTECODE: 'false',
      },
      execFileSyncImpl,
      warn: (m) => warnings.push(m),
    });
    assert.equal(disabledCtx.enabled, false);
    assert.equal(disabledCtx.reason, 'disabled_by_env');

    // 8. Unsupported hermesc
    const unsupportedCtx = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: validDir },
      execFileSyncImpl: createFakeHermescExec({ supportsBaseBytecode: false }),
      warn: (m) => warnings.push(m),
    });
    assert.equal(unsupportedCtx.enabled, false);
    assert.equal(unsupportedCtx.reason, 'hermesc_unsupported');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('real hermesc: unchanged HBC is reused without -base-bytecode, changed HBC adopts smaller delta patch and preserves v3 sourcemap', async () => {
  const hermescPath = findRepoHermesc();
  if (!hermescPath) {
    return;
  }
  const caps = detectHermescCapabilities(hermescPath);
  assert.equal(caps.available, true);
  assert.equal(caps.supportsBaseBytecode, true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-hermes-real-'));
  try {
    const baseJsPath = path.join(tmpDir, 'base.js');
    const changedJsPath = path.join(tmpDir, 'changed.js');
    fs.writeFileSync(baseJsPath, makeLargeSampleJs('base'), 'utf8');
    fs.writeFileSync(changedJsPath, makeLargeSampleJs('changed'), 'utf8');

    // Compile base HBC normally
    const baseHbcPath = path.join(tmpDir, 'base-compiled.hbc');
    const baseCompileRes = compileHbcWithOptionalBaseOptimizationSync({
      hermescPath,
      inputPath: baseJsPath,
      outPath: baseHbcPath,
      logicalKey: 'common.bundle',
      baseContext: { enabled: false },
    });
    assert.equal(baseCompileRes.mode, 'normal');
    const baseHbcBytes = fs.readFileSync(baseHbcPath);
    const baseHeader = readHbcHeader(baseHbcBytes);
    assert.equal(baseHeader?.bytecodeVersion, caps.bytecodeVersion);

    const baseDir = path.join(tmpDir, 'ota-base');
    stageVerifiedBaseDir(baseDir, {
      platform: 'ios',
      appVersion: '6.9.0',
      hermesBytecodeVersion: caps.bytecodeVersion,
      files: {
        'common.bundle': baseHbcBytes,
        'segments/1.seg.hbc': baseHbcBytes,
      },
    });
    const baseContext = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath,
      env: { ONEKEY_OTA_BASE_DIR: baseDir },
    });
    assert.equal(baseContext.enabled, true);

    // 1. Unchanged JS -> reused-unchanged, -base-bytecode NEVER invoked
    const unchangedOut = path.join(tmpDir, 'unchanged.bundle');
    const unchangedRes = compileHbcWithOptionalBaseOptimizationSync({
      hermescPath,
      inputPath: baseJsPath,
      outPath: unchangedOut,
      logicalKey: 'common.bundle',
      baseContext,
    });
    assert.equal(unchangedRes.mode, 'reused-unchanged');
    assert.equal(unchangedRes.reusedUnchanged, true);
    assert.equal(sha256(fs.readFileSync(unchangedOut)), sha256(baseHbcBytes));
    assert.equal(validateSourceMapFile(`${unchangedOut}.map`), true);

    // 2. Changed JS (sync) -> adopts -base-bytecode with strictly smaller BSDIFFZ1 patch
    const changedOut = path.join(tmpDir, 'changed.bundle');
    const changedRes = compileHbcWithOptionalBaseOptimizationSync({
      hermescPath,
      inputPath: changedJsPath,
      outPath: changedOut,
      logicalKey: 'common.bundle',
      baseContext,
    });
    assert.equal(changedRes.mode, 'delta-optimized');
    assert.equal(changedRes.optimized, true);
    assert.ok(
      changedRes.deltaPatchBytes < changedRes.normalPatchBytes,
      `expected delta patch (${changedRes.deltaPatchBytes}) < normal patch (${changedRes.normalPatchBytes})`,
    );
    const finalBytes = fs.readFileSync(changedOut);
    assert.equal(
      readHbcHeader(finalBytes)?.bytecodeVersion,
      caps.bytecodeVersion,
    );
    assert.equal(validateSourceMapFile(`${changedOut}.map`), true);
    // Verify BSDIFFZ1 roundtrip 1:1
    const patch = createBsdiffZ1Patch(baseHbcBytes, finalBytes);
    assert.deepEqual(applyBsdiffZ1Patch(baseHbcBytes, patch), finalBytes);

    // 3. Changed JS (async segment path) -> adopts -base-bytecode cleanly
    const segOut = path.join(tmpDir, '1.seg.hbc');
    const segRes = await compileHbcWithOptionalBaseOptimizationAsync({
      hermescPath,
      inputPath: changedJsPath,
      outPath: segOut,
      logicalKey: 'segments/1.seg.hbc',
      baseContext,
    });
    assert.equal(segRes.mode, 'delta-optimized');
    assert.equal(validateSourceMapFile(`${segOut}.map`), true);
    // Ensure no leftover staging directories remain
    const leftovers = fs
      .readdirSync(tmpDir)
      .filter((name) => name.startsWith('.ota-hermes-'));
    assert.deepEqual(leftovers, []);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('delta candidate rejects corrupt sourcemap and atomically rolls back paired HBC+map on swap failure; escalates PairedSwapRollbackError if rollback fails', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-hermes-rb-'));
  try {
    const baseBytes = makeFakeHbcBuffer(99, 'A'.repeat(2048));
    // Normal build has completely different payload -> large patch
    const normalBytes = makeFakeHbcBuffer(
      99,
      crypto.createHash('sha256').update('norm').digest('hex').repeat(64),
    );
    // Delta build matches base except 1 byte -> tiny patch so finalizeDeltaCandidate attempts swap
    const deltaBytes = makeFakeHbcBuffer(99, `${'A'.repeat(2047)}B`);
    const normalMap = makeValidSourceMap('normal.js');
    const deltaMap = makeValidSourceMap('delta.js');

    const baseDir = path.join(tmpDir, 'base');
    stageVerifiedBaseDir(baseDir, {
      files: { 'common.bundle': baseBytes },
    });

    // Helper fake compiler
    const makeExec = (deltaMapContent) =>
      createFakeHermescExec({
        onCompile: ({ outPath, basePath }) => {
          if (basePath) {
            fs.writeFileSync(outPath, deltaBytes);
            if (deltaMapContent !== null) {
              fs.writeFileSync(`${outPath}.map`, deltaMapContent, 'utf8');
            }
          } else {
            fs.writeFileSync(outPath, normalBytes);
            fs.writeFileSync(`${outPath}.map`, normalMap, 'utf8');
          }
        },
      });

    const inputPath = path.join(tmpDir, 'in.js');
    fs.writeFileSync(inputPath, 'console.log(1);', 'utf8');

    // Case A: corrupt delta sourcemap JSON -> rejected before swap
    const execCorruptMap = makeExec('{not-json');
    const ctxA = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: baseDir },
      execFileSyncImpl: execCorruptMap,
    });
    const outA = path.join(tmpDir, 'a.bundle');
    const warningsA = [];
    const resA = compileHbcWithOptionalBaseOptimizationSync({
      hermescPath: '/fake/hermesc',
      inputPath,
      outPath: outA,
      logicalKey: 'common.bundle',
      baseContext: ctxA,
      execFileSyncImpl: execCorruptMap,
      warn: (m) => warningsA.push(m),
    });
    assert.equal(resA.mode, 'normal-fallback');
    assert.deepEqual(fs.readFileSync(outA), normalBytes);
    assert.equal(fs.readFileSync(`${outA}.map`, 'utf8'), normalMap);
    assert.ok(
      warningsA.some((w) => w.includes('sourcemap missing or invalid')),
    );

    // Case B: rename fails when moving delta .map (after delta HBC already moved) -> BOTH rolled back
    const execGood = makeExec(deltaMap);
    const ctxB = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: baseDir },
      execFileSyncImpl: execGood,
    });
    const outB = path.join(tmpDir, 'b.bundle');
    const warningsB = [];
    let renameCalls = 0;
    const resB = compileHbcWithOptionalBaseOptimizationSync({
      hermescPath: '/fake/hermesc',
      inputPath,
      outPath: outB,
      logicalKey: 'common.bundle',
      baseContext: ctxB,
      execFileSyncImpl: execGood,
      renameSyncImpl: (src, dst) => {
        renameCalls += 1;
        if (renameCalls === 4) {
          throw new Error('simulated EIO on delta map rename');
        }
        fs.renameSync(src, dst);
      },
      warn: (m) => warningsB.push(m),
    });
    assert.equal(resB.mode, 'normal-fallback');
    assert.deepEqual(fs.readFileSync(outB), normalBytes);
    assert.equal(fs.readFileSync(`${outB}.map`, 'utf8'), normalMap);
    assert.ok(warningsB.some((w) => w.includes('simulated EIO')));

    // Case C: rollback itself fails -> throws PairedSwapRollbackError (build blocked, not swallowed)
    const outC = path.join(tmpDir, 'c.bundle');
    let renameCallsC = 0;
    assert.throws(
      () =>
        compileHbcWithOptionalBaseOptimizationSync({
          hermescPath: '/fake/hermesc',
          inputPath,
          outPath: outC,
          logicalKey: 'common.bundle',
          baseContext: ctxB,
          execFileSyncImpl: execGood,
          renameSyncImpl: (src, dst) => {
            renameCallsC += 1;
            if (renameCallsC === 4) {
              throw new Error('simulated EIO on delta map rename');
            }
            fs.renameSync(src, dst);
          },
          rollbackRenameSyncImpl: () => {
            throw new Error('simulated rollback EACCES');
          },
          warn: () => {},
        }),
      (err) => err instanceof PairedSwapRollbackError,
    );

    // Case D: base HBC tampered after base-metadata.json written -> SHA-256 mismatch skips delta
    const tamperedDir = path.join(tmpDir, 'tampered');
    stageVerifiedBaseDir(tamperedDir, {
      files: { 'common.bundle': baseBytes },
    });
    fs.writeFileSync(
      path.join(tamperedDir, 'base-bundle/common.bundle'),
      makeFakeHbcBuffer(99, 'TAMPERED'.repeat(256)),
    );
    const ctxD = loadVerifiedHermesBaseContext({
      platform: 'ios',
      appVersion: '6.9.0',
      hermescPath: '/fake/hermesc',
      env: { ONEKEY_OTA_BASE_DIR: tamperedDir },
      execFileSyncImpl: execGood,
    });
    const outD = path.join(tmpDir, 'd.bundle');
    const warningsD = [];
    const resD = compileHbcWithOptionalBaseOptimizationSync({
      hermescPath: '/fake/hermesc',
      inputPath,
      outPath: outD,
      logicalKey: 'common.bundle',
      baseContext: ctxD,
      execFileSyncImpl: execGood,
      warn: (m) => warningsD.push(m),
    });
    assert.equal(resD.mode, 'normal-no-base');
    assert.ok(warningsD.some((w) => w.includes('SHA-256 mismatch')));
    assert.deepEqual(fs.readFileSync(outD), normalBytes);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('extractValidatedPngFromAapt2Flat validates CRCs and rejects malformed PNG payloads', () => {
  const validPng = makeUncrunchedTestPng(8, 8);
  const flatWrapper = Buffer.concat([
    Buffer.from('AAPT\x00\x00\x00\x01meta-header-bytes', 'binary'),
    validPng,
    Buffer.from('trailing-flat-padding', 'ascii'),
  ]);
  const extracted = extractValidatedPngFromAapt2Flat(flatWrapper);
  assert.ok(extracted);
  assert.deepEqual(extracted, validPng);

  // Corrupt one byte in IDAT -> CRC mismatch must reject
  const badCrcFlat = Buffer.from(flatWrapper);
  badCrcFlat[badCrcFlat.indexOf(Buffer.from('IDAT')) + 5] ^= 0xff;
  assert.equal(extractValidatedPngFromAapt2Flat(badCrcFlat), null);

  // Truncated before IEND -> reject
  assert.equal(
    extractValidatedPngFromAapt2Flat(validPng.subarray(0, validPng.length - 4)),
    null,
  );
});

test('optimizeAndroidDrawablePngs replaces atomically, preserves raw PNGs on write failure, and crunches via real aapt2', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-png-opt-'));
  try {
    const assetsDir = path.join(tmpDir, 'assets');
    const mdpiDir = path.join(assetsDir, 'drawable-mdpi');
    fs.mkdirSync(mdpiDir, { recursive: true });
    const rawPng = makeUncrunchedTestPng(16, 16);
    const ninePatch = makeUncrunchedTestPng(8, 8);
    const pngPath = path.join(mdpiDir, 'icon_wallet.png');
    const ninePatchPath = path.join(mdpiDir, 'bg_card.9.png');
    const invalidNamePath = path.join(mdpiDir, 'Invalid-Name.png');
    fs.writeFileSync(pngPath, rawPng);
    fs.writeFileSync(ninePatchPath, ninePatch);
    fs.writeFileSync(invalidNamePath, rawPng);

    // 1. Atomic write failure leaves original PNG intact and cleans temp file
    const smallerPng = makeUncrunchedTestPng(4, 4);
    const warnings = [];
    const failRes = optimizeAndroidDrawablePngs({
      assetsDir,
      env: { ONEKEY_AAPT2_PATH: process.execPath },
      execFileSyncImpl: (_bin, args) => {
        const outDir = args[args.indexOf('-o') + 1];
        fs.writeFileSync(
          path.join(outDir, 'drawable-mdpi_icon_wallet.png.flat'),
          Buffer.concat([Buffer.from('AAPT'), smallerPng]),
        );
      },
      writeFileSyncImpl: () => {
        throw new Error('simulated ENOSPC during atomic temp write');
      },
      warn: (m) => warnings.push(m),
      log: () => {},
    });
    assert.equal(failRes.enabled, false);
    assert.equal(failRes.reason, 'aapt2_failed');
    assert.deepEqual(fs.readFileSync(pngPath), rawPng);
    assert.deepEqual(
      fs.readdirSync(mdpiDir).filter((n) => n.includes('.ota-png-')),
      [],
    );

    // 2. Disabled via env toggle
    const disabledRes = optimizeAndroidDrawablePngs({
      assetsDir,
      env: { ONEKEY_OTA_ANDROID_PNG_OPTIMIZE: 'false' },
    });
    assert.equal(disabledRes.enabled, false);
    assert.equal(disabledRes.reason, 'disabled_by_env');

    // 3. Real aapt2 crunch if installed on host
    const realAapt2 = findAapt2Binary(process.env);
    if (realAapt2) {
      const res = optimizeAndroidDrawablePngs({
        assetsDir,
        env: { ONEKEY_AAPT2_PATH: realAapt2 },
        log: () => {},
      });
      assert.equal(res.enabled, true);
      assert.equal(res.totalPngs, 1); // .9.png and Invalid-Name.png skipped
      assert.equal(res.optimizedCount, 1);
      assert.ok(res.savedBytes > 0);
      const crunched = fs.readFileSync(pngPath);
      assert.ok(crunched.length < rawPng.length);
      assert.deepEqual(extractValidatedPngFromAapt2Flat(crunched), crunched);
      // .9.png and Invalid-Name.png untouched
      assert.deepEqual(fs.readFileSync(ninePatchPath), ninePatch);
      assert.deepEqual(fs.readFileSync(invalidNamePath), rawPng);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Android AAB splitSafe restriction stays strict for density-qualified crunched PNGs while allowing nodpi exact-SHA reuse', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-aab-split-'));
  try {
    const mdpiPng = makeUncrunchedTestPng(8, 8);
    const nodpiPng = makeUncrunchedTestPng(4, 4);
    const commonHbc = makeFakeHbcBuffer(99, 'common-v1'.repeat(64));
    const commonHbcV2 = makeFakeHbcBuffer(99, 'common-v2'.repeat(64));

    const baseBundleDir = path.join(tmpDir, 'base-bundle');
    const targetDir = path.join(tmpDir, 'target');
    fs.mkdirSync(path.join(baseBundleDir, 'assets/drawable-mdpi'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(baseBundleDir, 'assets/drawable-nodpi'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(targetDir, 'assets/drawable-mdpi'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(targetDir, 'assets/drawable-nodpi'), {
      recursive: true,
    });

    fs.writeFileSync(path.join(baseBundleDir, 'common.bundle'), commonHbc);
    fs.writeFileSync(path.join(targetDir, 'common.bundle'), commonHbcV2);
    fs.writeFileSync(
      path.join(targetDir, 'assets/drawable-mdpi/icon_a.png'),
      mdpiPng,
    );
    fs.writeFileSync(
      path.join(targetDir, 'assets/drawable-nodpi/icon_b.png'),
      nodpiPng,
    );

    const baseMetadata = {
      'common.bundle': sha256(commonHbc),
      'assets/drawable-mdpi/icon_a.png': sha256(mdpiPng),
      'assets/drawable-nodpi/icon_b.png': sha256(nodpiPng),
    };
    const targetMetadata = {
      'common.bundle': sha256(commonHbcV2),
      'assets/drawable-mdpi/icon_a.png': sha256(mdpiPng),
      'assets/drawable-nodpi/icon_b.png': sha256(nodpiPng),
    };
    const baseMetaPath = path.join(tmpDir, 'base-metadata.json');
    fs.writeFileSync(baseMetaPath, JSON.stringify(baseMetadata, null, 2));
    fs.writeFileSync(
      path.join(targetDir, 'metadata.json'),
      JSON.stringify(targetMetadata, null, 2),
    );

    // AAB asset index: mdpi has splitSafe=false, nodpi has splitSafe=true
    const aabIndexPath = path.join(tmpDir, 'aab-index.json');
    fs.writeFileSync(
      aabIndexPath,
      JSON.stringify(
        {
          schemaVersion: 1,
          archiveType: 'aab',
          bySha256: {
            [sha256(mdpiPng)]: [
              {
                physicalPath: 'res/a1.png',
                archiveEntry: 'base/res/a1.png',
                size: mdpiPng.length,
                density: 'mdpi',
                splitSafe: false,
                logicalPath: 'assets/drawable-mdpi/icon_a.png',
              },
            ],
            [sha256(nodpiPng)]: [
              {
                physicalPath: 'res/b1.png',
                archiveEntry: 'base/res/b1.png',
                size: nodpiPng.length,
                density: 'nodpi',
                splitSafe: true,
                logicalPath: 'assets/drawable-nodpi/icon_b.png',
              },
            ],
          },
          byLogicalPath: {
            'assets/drawable-mdpi/icon_a.png': {
              physicalPath: 'res/a1.png',
              archiveEntry: 'base/res/a1.png',
              sha256: sha256(mdpiPng),
              size: mdpiPng.length,
              density: 'mdpi',
              splitSafe: false,
            },
            'assets/drawable-nodpi/icon_b.png': {
              physicalPath: 'res/b1.png',
              archiveEntry: 'base/res/b1.png',
              sha256: sha256(nodpiPng),
              size: nodpiPng.length,
              density: 'nodpi',
              splitSafe: true,
            },
          },
        },
        null,
        2,
      ),
    );

    const aabDiffManifestPath = path.join(tmpDir, 'aab-diff-manifest.json');
    generateOtaDiffBundle({
      appType: 'android',
      appVersion: '6.9.0',
      baseAppVersion: '6.9.0',
      buildNumber: '100',
      bundleVersion: '30385002',
      baseMetadataPath: baseMetaPath,
      baseBundleDir,
      baseAssetIndexPath: aabIndexPath,
      targetBundleDir: targetDir,
      outputZipPath: path.join(tmpDir, 'aab-diff.zip'),
      outputDiffZipInfoPath: path.join(tmpDir, 'aab-diff.zip.info'),
      outputDiffManifestInfoPath: path.join(tmpDir, 'aab-diff.manifest.info'),
      outputDiffManifestPath: aabDiffManifestPath,
    });
    const aabManifest = JSON.parse(
      fs.readFileSync(aabDiffManifestPath, 'utf8'),
    );
    // Density-qualified mdpi PNG MUST stay in changedFiles for AAB (not reused!)
    assert.equal(
      aabManifest.changedFiles['assets/drawable-mdpi/icon_a.png'],
      sha256(mdpiPng),
    );
    assert.equal(
      aabManifest.reusedFiles['assets/drawable-mdpi/icon_a.png'],
      undefined,
    );
    // nodpi PNG IS splitSafe and reused by exact SHA-256 with physicalPath hint
    assert.equal(
      aabManifest.reusedFiles['assets/drawable-nodpi/icon_b.png'],
      sha256(nodpiPng),
    );
    assert.deepEqual(
      aabManifest.reuseSources['assets/drawable-nodpi/icon_b.png'],
      ['res/b1.png'],
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('archiveMobileBase & pushBaseManifest record hermesBytecodeVersion in base-release.json and release-native-bundle.yml pulls base before Build Bundle', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-archive-hbc-'));
  try {
    // 1. pushBaseManifest persists hermesBytecodeVersion in base-release.json
    const metaPath = path.join(tmpDir, 'meta.json');
    const archivePath = path.join(tmpDir, 'base-bundle.tar.gz');
    fs.writeFileSync(
      metaPath,
      JSON.stringify({ 'common.bundle': 'a'.repeat(64) }),
      'utf8',
    );
    fs.writeFileSync(archivePath, Buffer.from('fake-tar-gz'));
    let capturedBaseRelease = null;
    pushBaseManifest({
      appVersion: '6.9.0',
      platform: 'ios',
      metadataPath: metaPath,
      baseBundleArchivePath: archivePath,
      hermesBytecodeVersion: 99,
      hermesReleaseVersion: '260318099.0.4',
      execFileSyncImpl: (_bin, _args, opts) => {
        capturedBaseRelease = JSON.parse(
          fs.readFileSync(path.join(opts.cwd, 'base-release.json'), 'utf8'),
        );
        return 'Digest: sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\n';
      },
    });
    assert.equal(capturedBaseRelease.hermesBytecodeVersion, 99);
    assert.equal(capturedBaseRelease.hermesReleaseVersion, '260318099.0.4');

    // 2. archiveMobileBase extracts hermesBytecodeVersion from APK/IPA HBC header
    const appDir = path.join(tmpDir, 'OneKey.app');
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(
      path.join(appDir, 'common.bundle'),
      makeFakeHbcBuffer(99, 'ios-common'),
    );
    fs.writeFileSync(
      path.join(appDir, 'main.jsbundle'),
      makeFakeHbcBuffer(99, 'ios-main'),
    );
    fs.writeFileSync(
      path.join(appDir, 'background.bundle'),
      makeFakeHbcBuffer(99, 'ios-bg'),
    );
    const ipaPath = path.join(tmpDir, 'OneKey.ipa');
    const payloadRoot = path.join(tmpDir, 'Payload');
    fs.mkdirSync(payloadRoot, { recursive: true });
    fs.renameSync(appDir, path.join(payloadRoot, 'OneKey.app'));
    require('child_process').execFileSync('zip', ['-qr', ipaPath, 'Payload'], {
      cwd: tmpDir,
    });
    const res = archiveMobileBase({
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-build-store-001',
      sourceCommit: 'a'.repeat(40),
      buildNumber: '2026122001',
      artifactPath: ipaPath,
      easBuildRecord: {
        id: 'eas-build-store-001',
        status: 'FINISHED',
        platform: 'IOS',
        buildProfile: 'production-store',
        appVersion: '6.9.0',
        appBuildVersion: '2026122001',
        gitCommitHash: 'a'.repeat(40),
        project: {
          id: 'proj-1',
          slug: 'onekey-wallet',
          fullName: '@onekeyhq/onekey-wallet',
        },
        artifacts: {
          buildUrl: 'https://expo.dev/artifacts/eas/build-store-001.ipa',
        },
      },
      dryRun: true,
    });
    assert.equal(res.hermesBytecodeVersion, 99);

    // 3. release-native-bundle.yml step ordering: Pull Official OTA Base Bundle BEFORE Build Bundle
    const wfPath = path.join(
      REPO_ROOT,
      '.github/workflows/release-native-bundle.yml',
    );
    const wfText = fs.readFileSync(wfPath, 'utf8');
    const pullIdx = wfText.indexOf('- name: Pull Official OTA Base Bundle');
    const buildIdx = wfText.indexOf('- name: Build Bundle');
    const validateIdx = wfText.indexOf(
      '- name: Validate split-bundle integrity',
    );
    const diffIdx = wfText.indexOf('- name: Generate Diff Bundle');
    assert.ok(pullIdx > 0, 'Pull Official OTA Base Bundle step must exist');
    assert.ok(
      pullIdx < buildIdx,
      'Pull Official OTA Base Bundle must run BEFORE Build Bundle',
    );
    assert.ok(
      buildIdx < validateIdx && validateIdx < diffIdx,
      'Generate Diff Bundle must run AFTER Build Bundle and Validate split-bundle integrity',
    );
    assert.ok(wfText.includes('ONEKEY_OTA_BASE_DIR=$BASE_DIR'));
    assert.ok(wfText.includes('$BASE_DIR/base-release.json'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
