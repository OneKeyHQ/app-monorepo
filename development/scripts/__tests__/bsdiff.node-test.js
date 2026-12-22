/* eslint-disable onekey/no-raw-error */
/* cspell:ignore AAPT Aapt BSDIFF Bsdiff Oras aapt mobileprovision mdpi nodpi oras rels xhdpi */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const zlib = require('node:zlib');

const {
  archiveDesktopBase,
  archiveMobileBase,
  validateEasBuildRecord,
} = require('../archive-ota-base-bundle');
const {
  PATCH_ALGORITHM_BSDIFF_ZLIB_1,
  applyBsdiffZ1Patch,
  createBsdiffZ1Patch,
} = require('../bsdiff');
const {
  extractAndroidStaticAssetIndex,
  generateOtaDiffBundle,
  normalizeHashedBundlePath,
  parseAapt2ResourcesDump,
  reconstructFromDiffBundle,
  sha256Buffer,
} = require('../generate-ota-diff-bundle');
const { checkOrPullBaseManifest } = require('../ota-base-bundle-oci');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-bsdiff-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function hashBuf(buf, alg = 'sha256') {
  return crypto.createHash(alg).update(buf).digest('hex');
}

function makeZipArchive(zipPath, entries) {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-zip-fixture-'));
  try {
    const rels = [];
    for (const [rel, data] of Object.entries(entries)) {
      const full = path.join(stage, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, data);
      rels.push(rel);
    }
    execFileSync('zip', ['-X', '-q', zipPath, ...rels.toSorted()], {
      cwd: stage,
    });
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

test('createBsdiffZ1Patch and applyBsdiffZ1Patch handle roundtrips, empty edge cases, and strict trailing-byte rejection', () => {
  // 1. Non-trivial binary with insertions, deletions, and modifications
  const oldBuf = Buffer.alloc(65_536);
  for (let i = 0; i < oldBuf.length; i += 1) {
    oldBuf[i] = (i * 37 + (i >> 8)) & 0xff;
  }
  const newBuf = Buffer.concat([
    oldBuf.subarray(0, 12_000),
    Buffer.from('---NEW-HERMES-FUNCTION-BODY---', 'utf8'),
    oldBuf.subarray(12_050, 40_000),
    Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    oldBuf.subarray(40_000),
  ]);
  newBuf[500] = (newBuf[500] + 13) & 0xff;
  newBuf[30_000] = (newBuf[30_000] + 29) & 0xff;

  const patch = createBsdiffZ1Patch(oldBuf, newBuf);
  assert.ok(
    patch.length < 4096,
    `Expected tiny patch, got ${patch.length} bytes`,
  );
  const reconstructed = applyBsdiffZ1Patch(oldBuf, patch, {
    expectedNewSize: newBuf.length,
  });
  assert.deepEqual(reconstructed, newBuf);

  // 2. Empty target (newSize === 0) and empty source (oldSize === 0)
  const toEmpty = createBsdiffZ1Patch(oldBuf, Buffer.alloc(0));
  assert.deepEqual(
    applyBsdiffZ1Patch(oldBuf, toEmpty, { expectedNewSize: 0 }),
    Buffer.alloc(0),
  );
  const fromEmpty = createBsdiffZ1Patch(Buffer.alloc(0), Buffer.from('hello'));
  assert.deepEqual(
    applyBsdiffZ1Patch(Buffer.alloc(0), fromEmpty, { expectedNewSize: 5 }),
    Buffer.from('hello'),
  );

  // 3. Reject upfront expectedNewSize mismatch
  assert.throws(
    () =>
      applyBsdiffZ1Patch(oldBuf, patch, {
        expectedNewSize: newBuf.length + 1,
      }),
    /expected targetSize/,
  );

  // 4. Reject trailing garbage and concatenated second zlib frame on extra stream
  assert.throws(
    () =>
      applyBsdiffZ1Patch(oldBuf, Buffer.concat([patch, Buffer.from('junk')])),
    /Unconsumed trailing bytes/,
  );
  const secondZlib = zlib.deflateSync(Buffer.from('second-frame'));
  assert.throws(
    () => applyBsdiffZ1Patch(oldBuf, Buffer.concat([patch, secondZlib])),
    /Unconsumed trailing bytes/,
  );
});

function pseudoRandomBytes(length, seed = 1) {
  const buf = Buffer.alloc(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    buf[i] = (state >>> 24) & 0xff;
  }
  return buf;
}

test('generateOtaDiffBundle generates BSDIFFZ1 patches for modified Hermes/JS chunks and reconstructs 1:1', () =>
  withTempDir((tmpDir) => {
    const baseDir = path.join(tmpDir, 'base');
    const targetDir = path.join(tmpDir, 'target');
    const outDir = path.join(tmpDir, 'out');
    fs.mkdirSync(path.join(baseDir, 'build/static'), { recursive: true });
    fs.mkdirSync(path.join(targetDir, 'build'), { recursive: true });

    const sharedChunk = pseudoRandomBytes(16_384, 42);
    const oldAppJs = Buffer.concat([
      sharedChunk,
      Buffer.from('console.log("v1");\n', 'utf8'),
    ]);
    const newAppJs = Buffer.concat([
      sharedChunk,
      Buffer.from('console.log("v2-hotfix");\n', 'utf8'),
    ]);
    const tinyHtml = Buffer.from('<html>v2</html>', 'utf8');
    const reusedIcon = Buffer.from('runtime-icon-png-bytes', 'utf8');

    fs.writeFileSync(
      path.join(baseDir, 'build/app.1111aaaa.chunk.js'),
      oldAppJs,
    );
    fs.writeFileSync(path.join(baseDir, 'build/index.html'), '<html>v1</html>');
    fs.writeFileSync(path.join(baseDir, 'build/static/icon.png'), reusedIcon);
    const baseMetadata = {
      'app.1111aaaa.chunk.js': hashBuf(oldAppJs, 'sha512'),
      'index.html': hashBuf(Buffer.from('<html>v1</html>'), 'sha512'),
      'static/icon.png': hashBuf(reusedIcon, 'sha512'),
    };
    const baseMetaPath = path.join(baseDir, 'metadata.json');
    fs.writeFileSync(baseMetaPath, JSON.stringify(baseMetadata, null, 2));

    fs.mkdirSync(path.join(targetDir, 'build/static'), { recursive: true });
    fs.writeFileSync(
      path.join(targetDir, 'build/app.2222bbbb.chunk.js'),
      newAppJs,
    );
    fs.writeFileSync(path.join(targetDir, 'build/index.html'), tinyHtml);
    fs.writeFileSync(path.join(targetDir, 'build/static/icon.png'), reusedIcon);
    const targetMetadata = {
      'app.2222bbbb.chunk.js': hashBuf(newAppJs, 'sha512'),
      'index.html': hashBuf(tinyHtml, 'sha512'),
      'static/icon.png': hashBuf(reusedIcon, 'sha512'),
    };
    fs.writeFileSync(
      path.join(targetDir, 'metadata.json'),
      JSON.stringify(targetMetadata, null, 2),
    );

    assert.equal(
      normalizeHashedBundlePath('app.1111aaaa.chunk.js'),
      'app.<hash>.chunk.js',
    );

    const outputZipPath = path.join(outDir, 'desktop-diff.zip');
    const res = generateOtaDiffBundle({
      appType: 'electron',
      appVersion: '6.9.0',
      buildNumber: '1',
      bundleVersion: '30382002',
      baseMetadataPath: baseMetaPath,
      baseBundleDir: baseDir,
      targetBundleDir: targetDir,
      outputZipPath,
      outputDiffZipInfoPath: `${outputZipPath}.info`,
      outputDiffManifestInfoPath: path.join(outDir, 'diff-manifest.info'),
    });

    assert.equal(
      res.diffManifest.patchAlgorithm,
      PATCH_ALGORITHM_BSDIFF_ZLIB_1,
    );
    assert.ok(res.diffManifest.patchedFiles['app.2222bbbb.chunk.js']);
    assert.equal(
      res.diffManifest.patchedFiles['app.2222bbbb.chunk.js'].basePath,
      'app.1111aaaa.chunk.js',
    );
    // Tiny index.html isn't worthwhile to BSDiff, stays in changedFiles
    assert.ok(res.diffManifest.changedFiles['index.html']);
    assert.ok(res.diffManifest.reusedFiles['static/icon.png']);

    // Extract diff zip and reconstruct 1:1
    const extracted = path.join(tmpDir, 'extracted');
    fs.mkdirSync(extracted, { recursive: true });
    execFileSync('unzip', ['-q', outputZipPath, '-d', extracted]);

    const reconstructed = reconstructFromDiffBundle({
      appType: 'electron',
      appVersion: '6.9.0',
      bundleVersion: '30382002',
      diffExtractedDir: extracted,
      builtinDir: baseDir,
    });
    assert.equal(reconstructed.reconstructedFilesCount, 3);
    assert.equal(fs.existsSync(path.join(extracted, '.patches')), false);
    assert.deepEqual(
      fs.readFileSync(path.join(extracted, 'build/app.2222bbbb.chunk.js')),
      newAppJs,
    );
  }));

test('Android APK/AAB static-asset index handles splitSafe, AAPT2 renamed reuse, and changed PNG BSDiff', () =>
  withTempDir((tmpDir) => {
    const rawMp4 = pseudoRandomBytes(2048, 7);
    const sharedPngBody = pseudoRandomBytes(12_000, 11);
    const basePng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      sharedPngBody,
      Buffer.from('V1_TAIL', 'utf8'),
    ]);
    const targetPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      sharedPngBody,
      Buffer.from('V2_TAIL', 'utf8'),
    ]);
    const sharedHermes = pseudoRandomBytes(24_000, 99);
    const baseHermes = Buffer.concat([
      sharedHermes,
      Buffer.from('BASE_END', 'utf8'),
    ]);
    const targetHermes = Buffer.concat([
      sharedHermes,
      Buffer.from('PATCHED_TAIL', 'utf8'),
    ]);
    const xhdpiIcon = pseudoRandomBytes(1024, 13);

    const aapt2Dump = [
      'resource 0x7f080001 drawable/hero_banner',
      '  (nodpi-v4) (file) res/ab.png type=PNG',
      'resource 0x7f080002 drawable/density_only',
      '  (xhdpi-v4) (file) res/cd.png type=PNG',
      'resource 0x7f090001 raw/intro_video',
      '  () (file) res/VT.mp4 type=RAW',
    ].join('\n');

    const parsedDump = parseAapt2ResourcesDump(aapt2Dump);
    assert.equal(
      parsedDump.get('res/ab.png')?.logicalPath,
      'assets/drawable-nodpi/hero_banner.png',
    );
    assert.equal(parsedDump.get('res/cd.png')?.density, 'xhdpi');

    // Build AAB archive: nodpi + raw are splitSafe, xhdpi is NOT splitSafe
    const aabPath = path.join(tmpDir, 'base.aab');
    makeZipArchive(aabPath, {
      'base/assets/index.android.bundle': baseHermes,
      'base/res/VT.mp4': rawMp4,
      'base/res/ab.png': basePng,
      'base/res/cd.png': xhdpiIcon,
    });
    const aabIndex = extractAndroidStaticAssetIndex({
      archivePath: aabPath,
      aapt2DumpText: aapt2Dump,
    });
    assert.equal(aabIndex.archiveType, 'aab');
    assert.equal(aabIndex.bySha256[sha256Buffer(rawMp4)][0].splitSafe, true);
    assert.equal(aabIndex.bySha256[sha256Buffer(basePng)][0].splitSafe, true);
    assert.equal(
      aabIndex.bySha256[sha256Buffer(xhdpiIcon)][0].splitSafe,
      false,
    );

    const aapt2DumpPath = path.join(tmpDir, 'aapt2-dump.txt');
    fs.writeFileSync(aapt2DumpPath, aapt2Dump);

    const baseMetaPath = path.join(tmpDir, 'base-metadata.json');
    fs.writeFileSync(
      baseMetaPath,
      JSON.stringify({ 'main.jsbundle.hbc': sha256Buffer(baseHermes) }),
    );
    const targetDir = path.join(tmpDir, 'target-android');
    fs.mkdirSync(path.join(targetDir, 'assets/raw'), { recursive: true });
    fs.mkdirSync(path.join(targetDir, 'assets/drawable-nodpi'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(targetDir, 'assets/drawable-xhdpi'), {
      recursive: true,
    });
    fs.writeFileSync(path.join(targetDir, 'main.jsbundle.hbc'), targetHermes);
    fs.writeFileSync(
      path.join(targetDir, 'assets/raw/intro_video.mp4'),
      rawMp4,
    );
    fs.writeFileSync(
      path.join(targetDir, 'assets/drawable-nodpi/hero_banner.png'),
      targetPng,
    );
    fs.writeFileSync(
      path.join(targetDir, 'assets/drawable-xhdpi/density_only.png'),
      xhdpiIcon,
    );
    const targetMeta = {
      'assets/drawable-nodpi/hero_banner.png': sha256Buffer(targetPng),
      'assets/drawable-xhdpi/density_only.png': sha256Buffer(xhdpiIcon),
      'assets/raw/intro_video.mp4': sha256Buffer(rawMp4),
      'main.jsbundle.hbc': sha256Buffer(targetHermes),
    };
    fs.writeFileSync(
      path.join(targetDir, 'metadata.json'),
      JSON.stringify(targetMeta, null, 2),
    );

    const outZip = path.join(tmpDir, 'android-diff.zip');
    const res = generateOtaDiffBundle({
      appType: 'android',
      appVersion: '6.9.0',
      buildNumber: '1',
      bundleVersion: '30382002',
      baseMetadataPath: baseMetaPath,
      baseArtifactPath: aabPath,
      aapt2DumpPath,
      targetBundleDir: targetDir,
      outputZipPath: outZip,
      outputDiffZipInfoPath: `${outZip}.info`,
      outputDiffManifestInfoPath: path.join(tmpDir, 'manifest.info'),
    });

    // Unchanged AAPT2-renamed raw video reused with reuseSources hint
    assert.ok(res.diffManifest.reusedFiles['assets/raw/intro_video.mp4']);
    assert.deepEqual(
      res.diffManifest.reuseSources['assets/raw/intro_video.mp4'],
      ['res/VT.mp4'],
    );
    // Density-specific xhdpi asset NOT splitSafe in AAB -> stays safely in changedFiles
    assert.ok(
      res.diffManifest.changedFiles['assets/drawable-xhdpi/density_only.png'],
    );
    // Hermes bundle and nodpi PNG BSDiff-patched with physical baseSourcePaths
    assert.ok(res.diffManifest.patchedFiles['main.jsbundle.hbc']);
    assert.ok(
      res.diffManifest.patchedFiles['assets/drawable-nodpi/hero_banner.png'],
    );
    assert.deepEqual(
      res.diffManifest.patchedFiles['assets/drawable-nodpi/hero_banner.png']
        .baseSourcePaths,
      ['res/ab.png'],
    );
  }));

test('archiveDesktopBase provenance validation and validateEasBuildRecord default trusted project check', () =>
  withTempDir((tmpDir) => {
    const rendererDir = path.join(tmpDir, 'renderer');
    fs.mkdirSync(rendererDir, { recursive: true });
    fs.writeFileSync(path.join(rendererDir, 'index.html'), '<html>ok</html>');

    const badSkipProv = path.join(tmpDir, 'prov-skip.json');
    fs.writeFileSync(
      badSkipProv,
      JSON.stringify({
        appVersion: '6.9.0',
        sourceCommit: 'a'.repeat(40),
        buildNumber: '10',
        allowSkipGpg: true,
      }),
    );
    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          provenancePath: badSkipProv,
          sourceCommit: 'a'.repeat(40),
          buildId: 'gh-run-1',
          buildNumber: '10',
          dryRun: true,
        }),
      /allowSkipGpg=true/,
    );

    const validProv = path.join(tmpDir, 'prov-ok.json');
    fs.writeFileSync(
      validProv,
      JSON.stringify({
        appVersion: '6.9.0',
        sourceCommit: 'a'.repeat(40),
        buildNumber: '10',
        allowSkipGpg: false,
      }),
    );
    const okRes = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir,
      provenancePath: validProv,
      sourceCommit: 'a'.repeat(40),
      buildId: 'gh-run-1',
      buildNumber: '10',
      dryRun: true,
    });
    assert.equal(okRes.dryRun, true);
    assert.equal(okRes.appVersion, '6.9.0');

    // Unrelated EAS project rejected even when expectedProject is omitted
    assert.throws(
      () =>
        validateEasBuildRecord(
          {
            id: 'build-rogue',
            status: 'FINISHED',
            platform: 'ios',
            buildProfile: 'production-store',
            appVersion: '6.9.0',
            gitCommitHash: 'a'.repeat(40),
            project: {
              fullName: '@evil/other-app',
              slug: 'other-app',
              id: '0000',
            },
            artifacts: { buildUrl: 'https://expo.dev/app.ipa' },
          },
          {
            platform: 'ios',
            appVersion: '6.9.0',
            buildId: 'build-rogue',
            sourceCommit: 'a'.repeat(40),
          },
        ),
      /project mismatch/,
    );
  }));

test('End-to-End CI pipeline: whitelisted OCI base archival -> verified pull -> BSDIFFZ1 diff generation produces non-empty patchedFiles on all 3 platforms without archiving sensitive/native shell files', () =>
  withTempDir((tmpDir) => {
    const commitSha = 'a'.repeat(40);
    const sharedCode = pseudoRandomBytes(32_768, 777);
    const baseCode = Buffer.concat([
      sharedCode,
      Buffer.from('v1-release', 'utf8'),
    ]);
    const targetCode = Buffer.concat([
      sharedCode,
      Buffer.from('v2-hotfix!', 'utf8'),
    ]);
    const sharedAsset = pseudoRandomBytes(4096, 888);

    // Helper simulating GHCR OCI store between archive-ota-base-bundle.js and ota-base-bundle-oci.js
    const ociStore = new Map();
    const ociTagToDigest = new Map();
    const ociDigestToBundle = new Map();
    const makeOrasExec = () => (cmd, args, opts) => {
      if (cmd === 'unzip') {
        return execFileSync('unzip', args, opts);
      }
      assert.equal(cmd, 'oras');
      if (args[0] === 'resolve') {
        const ref = args[1];
        const digest = ociTagToDigest.get(ref);
        if (!digest) {
          const err = new Error('not found');
          err.stderr = 'Error: failed to resolve digest: not found';
          throw err;
        }
        return `${digest}\n`;
      }
      if (args[0] === 'pull') {
        const outDir = args[2];
        const ref = args[3];
        const stored = ref.includes('@')
          ? ociDigestToBundle.get(ref.split('@')[1])
          : ociStore.get(ref);
        if (!stored) {
          const err = new Error('manifest unknown');
          err.stderr = 'manifest unknown';
          throw err;
        }
        for (const [name, buf] of Object.entries(stored)) {
          fs.writeFileSync(path.join(outDir, name), buf);
        }
        return '';
      }
      if (args[0] === 'push') {
        const ref = args.find((a) => a.startsWith('ghcr.io/'));
        const bundle = {};
        for (const f of fs.readdirSync(opts.cwd)) {
          bundle[f] = fs.readFileSync(path.join(opts.cwd, f));
        }
        const hash = crypto.createHash('sha256');
        for (const name of Object.keys(bundle).toSorted()) {
          hash.update(name);
          hash.update(bundle[name]);
        }
        const digest = `sha256:${hash.digest('hex')}`;
        ociStore.set(ref, bundle);
        ociTagToDigest.set(ref, digest);
        ociDigestToBundle.set(digest, bundle);
        return `Pushed ${ref}\nDigest: ${digest}\n`;
      }
      throw new Error(`Unexpected cmd: ${cmd}`);
    };

    const orasExec = makeOrasExec();

    // 1. iOS: IPA contains sensitive/native Mach-O + Info.plist + mobileprovision alongside whitelisted JS bundle
    const ipaPath = path.join(tmpDir, 'OneKey.ipa');
    makeZipArchive(ipaPath, {
      'Payload/OneKey.app/OneKey': 'native-macho-binary-must-not-be-archived',
      'Payload/OneKey.app/Info.plist': '<plist>secret-config</plist>',
      'Payload/OneKey.app/embedded.mobileprovision': 'signing-profile-secret',
      'Payload/OneKey.app/main.jsbundle': baseCode,
      'Payload/OneKey.app/common.bundle': sharedAsset,
    });
    const iosArchiveRes = archiveMobileBase({
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-ios-1',
      sourceCommit: commitSha,
      artifactPath: ipaPath,
      approvalRecord: {
        schemaVersion: 1,
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: 'eas-ios-1',
        project: '@onekeyhq/OneKey-Wallet',
        sourceCommit: commitSha,
        packageSha256: crypto
          .createHash('sha256')
          .update(fs.readFileSync(ipaPath))
          .digest('hex'),
        approvedBy: '@release-manager',
        approvedAt: '2026-12-21T00:00:00Z',
        storeReleaseRef: 'appstoreconnect://releases/6.9.0',
      },
      easBuildRecord: {
        id: 'eas-ios-1',
        status: 'FINISHED',
        platform: 'IOS',
        buildProfile: 'production-store',
        appVersion: '6.9.0',
        gitCommitHash: commitSha,
        project: { fullName: '@onekeyhq/OneKey-Wallet' },
      },
      execFileSyncImpl: orasExec,
    });

    // 2. Android: AAB contains DEX/native/manifest/certs alongside whitelisted assets + splitSafe PNG
    const sharedPng = pseudoRandomBytes(16_384, 555);
    const basePng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      sharedPng,
      Buffer.from('PNG_V1', 'utf8'),
    ]);
    const targetPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      sharedPng,
      Buffer.from('PNG_V2', 'utf8'),
    ]);
    const aabPath = path.join(tmpDir, 'OneKey.aab');
    makeZipArchive(aabPath, {
      'base/manifest/AndroidManifest.xml': 'binary-manifest-must-not-archive',
      'base/dex/classes.dex': 'dalvik-bytecode-must-not-archive',
      'base/lib/arm64-v8a/libhermes.so': 'native-so-must-not-archive',
      'META-INF/CERT.RSA': 'signing-cert-must-not-archive',
      'base/assets/index.android.bundle': baseCode,
      'base/assets/common.bundle': sharedAsset,
      'base/res/drawable-nodpi-v4/banner.png': basePng,
    });
    const androidArchiveRes = archiveMobileBase({
      platform: 'android',
      appVersion: '6.9.0',
      buildId: 'eas-android-1',
      sourceCommit: commitSha,
      artifactPath: aabPath,
      approvalRecord: {
        schemaVersion: 1,
        platform: 'android',
        appVersion: '6.9.0',
        buildId: 'eas-android-1',
        project: '@onekeyhq/OneKey-Wallet',
        sourceCommit: commitSha,
        packageSha256: crypto
          .createHash('sha256')
          .update(fs.readFileSync(aabPath))
          .digest('hex'),
        approvedBy: '@release-manager',
        approvedAt: '2026-12-21T00:00:00Z',
        storeReleaseRef: 'play-console://releases/6.9.0',
      },
      easBuildRecord: {
        id: 'eas-android-1',
        status: 'FINISHED',
        platform: 'ANDROID',
        buildProfile: 'production-store',
        appVersion: '6.9.0',
        gitCommitHash: commitSha,
        project: { fullName: '@onekeyhq/OneKey-Wallet' },
      },
      execFileSyncImpl: orasExec,
    });

    // 3. Desktop: renderer dir contains installer icons & static/bin which MUST NOT be archived
    const desktopRenderer = path.join(tmpDir, 'desktop-renderer');
    fs.mkdirSync(path.join(desktopRenderer, 'static/images/icons'), {
      recursive: true,
    });
    fs.mkdirSync(path.join(desktopRenderer, 'static/bin/bridge'), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(desktopRenderer, 'index.html'),
      '<html>v690</html>',
    );
    fs.writeFileSync(path.join(desktopRenderer, 'main.1111aaaa.js'), baseCode);
    fs.writeFileSync(
      path.join(desktopRenderer, 'static/images/icons/512x512.png'),
      sharedAsset,
    );
    fs.writeFileSync(
      path.join(desktopRenderer, 'static/images/icons/icon.icns'),
      'installer-only-must-not-archive',
    );
    fs.writeFileSync(
      path.join(desktopRenderer, 'static/bin/bridge/onekeyd'),
      'native-bridge-must-not-archive',
    );
    const desktopArchiveRes = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir: desktopRenderer,
      sourceCommit: commitSha,
      buildId: 'gh-run-100',
      execFileSyncImpl: orasExec,
    });

    // Verify ZERO forbidden/sensitive files exist inside ANY pushed base-bundle.tar.gz
    for (const [ref, bundle] of ociStore.entries()) {
      const tarPath = path.join(
        tmpDir,
        `inspect-${ref.replace(/[^a-z0-9]/gi, '_')}.tar.gz`,
      );
      fs.writeFileSync(tarPath, bundle['base-bundle.tar.gz']);
      const tarEntries = execFileSync('tar', ['-tzf', tarPath], {
        encoding: 'utf8',
      });
      for (const forbidden of [
        'OneKey.app',
        'Info.plist',
        'mobileprovision',
        'classes.dex',
        'libhermes.so',
        'AndroidManifest.xml',
        'CERT.RSA',
        'icon.icns',
        'onekeyd',
      ]) {
        assert.equal(
          tarEntries.includes(forbidden),
          false,
          `Forbidden entry "${forbidden}" leaked into ${ref} base-bundle.tar.gz`,
        );
      }
    }

    // Now simulate CI digest-pinned pull + generate-ota-diff-bundle.js for ALL 3 platforms!
    for (const cfg of [
      {
        ociPlatform: 'ios',
        appType: 'ios',
        archived: iosArchiveRes,
      },
      {
        ociPlatform: 'android',
        appType: 'android',
        archived: androidArchiveRes,
      },
      {
        ociPlatform: 'desktop',
        appType: 'electron',
        archived: desktopArchiveRes,
      },
    ]) {
      const pullDir = path.join(tmpDir, `pull-${cfg.ociPlatform}`);
      const pulled = checkOrPullBaseManifest({
        appVersion: '6.9.0',
        platform: cfg.ociPlatform,
        outputDir: pullDir,
        expectedDigest: cfg.archived.manifestDigest,
        expectedPinnedRecord: cfg.archived.pinnedRecord,
        execFileSyncImpl: orasExec,
      });
      assert.equal(
        pulled.found,
        true,
        `OCI pull succeeded for ${cfg.ociPlatform}`,
      );
      assert.ok(pulled.baseBundleDir && fs.existsSync(pulled.baseBundleDir));

      const targetDir = path.join(tmpDir, `target-${cfg.ociPlatform}`);
      if (cfg.appType === 'electron') {
        fs.mkdirSync(path.join(targetDir, 'build/static/images/icons'), {
          recursive: true,
        });
        fs.writeFileSync(
          path.join(targetDir, 'build/index.html'),
          '<html>v690</html>',
        );
        fs.writeFileSync(
          path.join(targetDir, 'build/main.2222bbbb.js'),
          targetCode,
        );
        fs.writeFileSync(
          path.join(targetDir, 'build/static/images/icons/512x512.png'),
          sharedAsset,
        );
        fs.writeFileSync(
          path.join(targetDir, 'metadata.json'),
          JSON.stringify({
            'index.html': hashBuf(Buffer.from('<html>v690</html>'), 'sha512'),
            'main.2222bbbb.js': hashBuf(targetCode, 'sha512'),
            'static/images/icons/512x512.png': hashBuf(sharedAsset, 'sha512'),
          }),
        );
      } else {
        fs.mkdirSync(targetDir, { recursive: true });
        fs.writeFileSync(path.join(targetDir, 'main.jsbundle.hbc'), targetCode);
        fs.writeFileSync(path.join(targetDir, 'common.bundle'), sharedAsset);
        const meta = {
          'common.bundle': hashBuf(sharedAsset, 'sha256'),
          'main.jsbundle.hbc': hashBuf(targetCode, 'sha256'),
        };
        if (cfg.appType === 'android') {
          fs.mkdirSync(path.join(targetDir, 'assets/drawable-nodpi'), {
            recursive: true,
          });
          fs.writeFileSync(
            path.join(targetDir, 'assets/drawable-nodpi/banner.png'),
            targetPng,
          );
          meta['assets/drawable-nodpi/banner.png'] = hashBuf(
            targetPng,
            'sha256',
          );
        }
        fs.writeFileSync(
          path.join(targetDir, 'metadata.json'),
          JSON.stringify(meta),
        );
      }

      const outZip = path.join(tmpDir, `out-${cfg.ociPlatform}-diff.zip`);
      const genCliArgs = [
        path.resolve(__dirname, '../generate-ota-diff-bundle.js'),
        '--app-type',
        cfg.appType,
        '--app-version',
        '6.9.0',
        '--base-app-version',
        '6.9.0',
        '--build-number',
        '1',
        '--bundle-version',
        '30382002',
        '--base-metadata-path',
        pulled.metadataPath,
        '--base-bundle-dir',
        pulled.baseBundleDir,
        '--target-bundle-dir',
        targetDir,
        '--output-zip-path',
        outZip,
        '--output-diff-zip-info-path',
        `${outZip}.info`,
        '--output-diff-manifest-info-path',
        `${outZip}.manifest.info`,
        '--output-diff-manifest-path',
        `${outZip}.manifest.json`,
      ];
      if (pulled.assetIndexPath) {
        genCliArgs.push('--base-asset-index-path', pulled.assetIndexPath);
      }
      execFileSync(process.execPath, genCliArgs, { encoding: 'utf8' });

      const manifest = JSON.parse(
        fs.readFileSync(`${outZip}.manifest.json`, 'utf8'),
      );
      assert.equal(manifest.patchAlgorithm, PATCH_ALGORITHM_BSDIFF_ZLIB_1);
      assert.ok(
        Object.keys(manifest.patchedFiles).length > 0,
        `Expected non-empty patchedFiles for ${cfg.ociPlatform}`,
      );
      if (cfg.appType === 'android') {
        assert.ok(
          manifest.patchedFiles['assets/drawable-nodpi/banner.png'],
          'Android changed splitSafe PNG patched directly from OCI base-bundle/.android-res',
        );
      }
    }
  }));

test('Desktop normalizeHashedBundlePath matches .bundle.js, .bundle.worker.js, and .chunk.js and patches real desktop bundle names', () =>
  withTempDir((tmpDir) => {
    assert.equal(
      normalizeHashedBundlePath('main.0.c92d0b9812.bundle.js'),
      'main.0.<hash>.bundle.js',
    );
    assert.equal(
      normalizeHashedBundlePath('runtime.d070482dac.bundle.js'),
      'runtime.<hash>.bundle.js',
    );
    assert.equal(
      normalizeHashedBundlePath(
        'createAvatarList.worker.af3b237c38.bundle.worker.js',
      ),
      'createAvatarList.worker.<hash>.bundle.worker.js',
    );
    assert.equal(
      normalizeHashedBundlePath('static/js/123.abcdef0123.chunk.js'),
      'static/js/123.<hash>.chunk.js',
    );

    const sharedA = pseudoRandomBytes(32_768, 701);
    const sharedB = pseudoRandomBytes(16_384, 702);
    const baseMain = Buffer.concat([sharedA, Buffer.from('MAIN_V1', 'utf8')]);
    const targetMain = Buffer.concat([sharedA, Buffer.from('MAIN_V2', 'utf8')]);
    const baseRuntime = Buffer.concat([
      sharedB,
      Buffer.from('RUNTIME_V1', 'utf8'),
    ]);
    const targetRuntime = Buffer.concat([
      sharedB,
      Buffer.from('RUNTIME_V2', 'utf8'),
    ]);

    const baseDir = path.join(tmpDir, 'base-desktop');
    const targetDir = path.join(tmpDir, 'target-desktop');
    fs.mkdirSync(path.join(baseDir, 'build'), { recursive: true });
    fs.mkdirSync(path.join(targetDir, 'build'), { recursive: true });

    fs.writeFileSync(
      path.join(baseDir, 'build/main.0.c92d0b9812.bundle.js'),
      baseMain,
    );
    fs.writeFileSync(
      path.join(baseDir, 'build/runtime.d070482dac.bundle.js'),
      baseRuntime,
    );
    fs.writeFileSync(
      path.join(targetDir, 'build/main.0.1122334455.bundle.js'),
      targetMain,
    );
    fs.writeFileSync(
      path.join(targetDir, 'build/runtime.66778899aa.bundle.js'),
      targetRuntime,
    );

    const baseMeta = {
      'main.0.c92d0b9812.bundle.js': hashBuf(baseMain, 'sha512'),
      'runtime.d070482dac.bundle.js': hashBuf(baseRuntime, 'sha512'),
    };
    const targetMeta = {
      'main.0.1122334455.bundle.js': hashBuf(targetMain, 'sha512'),
      'runtime.66778899aa.bundle.js': hashBuf(targetRuntime, 'sha512'),
    };
    const baseMetaPath = path.join(tmpDir, 'base-metadata.json');
    fs.writeFileSync(baseMetaPath, JSON.stringify(baseMeta));
    fs.writeFileSync(
      path.join(targetDir, 'metadata.json'),
      JSON.stringify(targetMeta),
    );

    const outZip = path.join(tmpDir, 'desktop-bundle-js-diff.zip');
    const res = generateOtaDiffBundle({
      appType: 'electron',
      appVersion: '6.9.0',
      buildNumber: '1',
      bundleVersion: '30373729',
      baseMetadataPath: baseMetaPath,
      baseBundleDir: baseDir,
      targetBundleDir: targetDir,
      outputZipPath: outZip,
      outputDiffZipInfoPath: `${outZip}.info`,
      outputDiffManifestInfoPath: `${outZip}.manifest.info`,
    });

    assert.equal(
      res.diffManifest.patchedFiles['main.0.1122334455.bundle.js']?.basePath,
      'main.0.c92d0b9812.bundle.js',
    );
    assert.equal(
      res.diffManifest.patchedFiles['runtime.66778899aa.bundle.js']?.basePath,
      'runtime.d070482dac.bundle.js',
    );
    assert.equal(Object.keys(res.diffManifest.changedFiles).length, 0);
  }));

test('iOS generator resolves main.jsbundle in unpacked .app baseBundleDir to logical main.jsbundle.hbc', () =>
  withTempDir((tmpDir) => {
    const shared = pseudoRandomBytes(32_768, 801);
    const baseMain = Buffer.concat([shared, Buffer.from('IOS_V1', 'utf8')]);
    const targetMain = Buffer.concat([shared, Buffer.from('IOS_V2', 'utf8')]);

    // Unpacked .app directory has physical main.jsbundle, while metadata uses main.jsbundle.hbc
    const appDir = path.join(tmpDir, 'ios-local.app');
    const targetDir = path.join(tmpDir, 'target-ios');
    fs.mkdirSync(appDir, { recursive: true });
    fs.mkdirSync(targetDir, { recursive: true });
    fs.writeFileSync(path.join(appDir, 'main.jsbundle'), baseMain);
    fs.writeFileSync(path.join(targetDir, 'main.jsbundle.hbc'), targetMain);

    const baseMetaPath = path.join(tmpDir, 'ios-base-meta.json');
    fs.writeFileSync(
      baseMetaPath,
      JSON.stringify({ 'main.jsbundle.hbc': hashBuf(baseMain, 'sha256') }),
    );
    fs.writeFileSync(
      path.join(targetDir, 'metadata.json'),
      JSON.stringify({ 'main.jsbundle.hbc': hashBuf(targetMain, 'sha256') }),
    );

    const outZip = path.join(tmpDir, 'ios-app-diff.zip');
    const res = generateOtaDiffBundle({
      appType: 'ios',
      appVersion: '6.9.0',
      buildNumber: '1',
      bundleVersion: '30381000',
      baseMetadataPath: baseMetaPath,
      baseBundleDir: appDir,
      targetBundleDir: targetDir,
      outputZipPath: outZip,
      outputDiffZipInfoPath: `${outZip}.info`,
      outputDiffManifestInfoPath: `${outZip}.manifest.info`,
    });

    assert.ok(res.diffManifest.patchedFiles['main.jsbundle.hbc']);
    assert.equal(
      res.diffManifest.patchedFiles['main.jsbundle.hbc'].basePath,
      'main.jsbundle.hbc',
    );
    assert.equal(Object.keys(res.diffManifest.changedFiles).length, 0);
  }));

test('Android aapt2 Metro alignment: double-underscore prefix, short filenames, exact-first, ambiguity rejection, AAB splitSafe, and hash verification', () =>
  withTempDir((tmpDir) => {
    const sharedPoster = pseudoRandomBytes(24_576, 901);
    const basePoster = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      sharedPoster,
      Buffer.from('POSTER_V1', 'utf8'),
    ]);
    const targetPoster = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      sharedPoster,
      Buffer.from('POSTER_V2', 'utf8'),
    ]);
    const exactImg = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      pseudoRandomBytes(12_288, 902),
      Buffer.from('EXACT_V1', 'utf8'),
    ]);
    const exactImgTarget = Buffer.concat([
      exactImg.subarray(0, exactImg.length - 2),
      Buffer.from('V2', 'utf8'),
    ]);
    const shadowedImg = pseudoRandomBytes(8192, 903);
    const ambiguousA = pseudoRandomBytes(8192, 904);
    const ambiguousB = pseudoRandomBytes(8192, 905);
    const nightImg = pseudoRandomBytes(8192, 906);
    const shortGif = pseudoRandomBytes(8192, 907);

    const dumpText = [
      '  type anim id=01 entryCount=1',
      '    resource 0x7f010000 anim/abc_fade_in',
      '      () (file) res/y4.xml type=XML',
      '  type drawable id=08 entryCount=6',
      '    resource 0x7f080010 drawable/__packages_kit_assets_prime_transaction_security_check_poster',
      '      (mdpi) (file) res/O_.png type=PNG',
      '      (mdpi-night) (file) res/N-.png type=PNG',
      '    resource 0x7f080011 drawable/hero_icon',
      '      (mdpi) (file) res/e1.png type=PNG',
      '    resource 0x7f080012 drawable/__hero_icon',
      '      (mdpi) (file) res/e2.png type=PNG',
      '    resource 0x7f080013 drawable/_dup_icon',
      '      (mdpi) (file) res/d1.png type=PNG',
      '    resource 0x7f080014 drawable/__dup_icon',
      '      (mdpi) (file) res/d2.png type=PNG',
      '    resource 0x7f080015 drawable/__packages_kit_assets_onboarding_orbfallbackanimated',
      '      (mdpi) (file) res/VT.gif type=GIF',
      '  type xml id=15 entryCount=1',
      '    resource 0x7f150000 xml/network_security_config',
      '      () (file) res/k_.xml type=XML',
    ].join('\n');

    const parsed = parseAapt2ResourcesDump(dumpText);
    assert.equal(parsed.has('res/y4.xml'), false);
    assert.equal(parsed.has('res/k_.xml'), false);
    assert.equal(parsed.has('res/N-.png'), false);
    assert.equal(
      parsed.get('res/O_.png')?.normalizedLogicalPath,
      'assets/drawable-mdpi/packages_kit_assets_prime_transaction_security_check_poster.png',
    );

    const apkPath = path.join(tmpDir, 'shell.apk');
    makeZipArchive(apkPath, {
      'assets/index.android.bundle': Buffer.from('BASE_HBC'),
      'res/O_.png': basePoster,
      'res/N-.png': nightImg,
      'res/e1.png': exactImg,
      'res/e2.png': shadowedImg,
      'res/d1.png': ambiguousA,
      'res/d2.png': ambiguousB,
      'res/VT.gif': shortGif,
    });

    const apkIndex = extractAndroidStaticAssetIndex({
      archivePath: apkPath,
      aapt2DumpText: dumpText,
    });
    const posterKey =
      'assets/drawable-mdpi/packages_kit_assets_prime_transaction_security_check_poster.png';
    assert.equal(apkIndex.byLogicalPath[posterKey]?.physicalPath, 'res/O_.png');
    assert.equal(apkIndex.byLogicalPath[posterKey]?.splitSafe, true);
    // Exact match wins over normalized __hero_icon
    assert.equal(
      apkIndex.byLogicalPath['assets/drawable-mdpi/hero_icon.png']
        ?.physicalPath,
      'res/e1.png',
    );
    // Ambiguous normalized (_dup_icon vs __dup_icon) MUST NOT be guessed
    assert.equal(
      apkIndex.byLogicalPath['assets/drawable-mdpi/dup_icon.png'],
      undefined,
    );

    // End-to-end APK diff: short-named res/O_.png patched, res/e1.png exact-matched & patched,
    // ambiguous dup_icon.png carried as full changedFile, res/VT.gif reused by hash!
    const targetDir = path.join(tmpDir, 'target-android');
    fs.mkdirSync(path.join(targetDir, 'assets/drawable-mdpi'), {
      recursive: true,
    });
    const dupTarget = pseudoRandomBytes(8192, 908);
    fs.writeFileSync(path.join(targetDir, 'main.jsbundle.hbc'), 'BASE_HBC');
    fs.writeFileSync(path.join(targetDir, posterKey), targetPoster);
    fs.writeFileSync(
      path.join(targetDir, 'assets/drawable-mdpi/hero_icon.png'),
      exactImgTarget,
    );
    fs.writeFileSync(
      path.join(targetDir, 'assets/drawable-mdpi/dup_icon.png'),
      dupTarget,
    );
    fs.writeFileSync(
      path.join(
        targetDir,
        'assets/drawable-mdpi/packages_kit_assets_onboarding_orbfallbackanimated.gif',
      ),
      shortGif,
    );

    const baseMetaPath = path.join(tmpDir, 'android-base-meta.json');
    fs.writeFileSync(
      baseMetaPath,
      JSON.stringify({
        'main.jsbundle.hbc': hashBuf(Buffer.from('BASE_HBC'), 'sha256'),
      }),
    );
    fs.writeFileSync(
      path.join(targetDir, 'metadata.json'),
      JSON.stringify({
        'main.jsbundle.hbc': hashBuf(Buffer.from('BASE_HBC'), 'sha256'),
        [posterKey]: hashBuf(targetPoster, 'sha256'),
        'assets/drawable-mdpi/hero_icon.png': hashBuf(exactImgTarget, 'sha256'),
        'assets/drawable-mdpi/dup_icon.png': hashBuf(dupTarget, 'sha256'),
        'assets/drawable-mdpi/packages_kit_assets_onboarding_orbfallbackanimated.gif':
          hashBuf(shortGif, 'sha256'),
      }),
    );

    const dumpPath = path.join(tmpDir, 'apk-dump.txt');
    fs.writeFileSync(dumpPath, dumpText, 'utf8');
    const outZip = path.join(tmpDir, 'android-short-res-diff.zip');
    const apkRes = generateOtaDiffBundle({
      appType: 'android',
      appVersion: '6.9.0',
      buildNumber: '1',
      bundleVersion: '30381000',
      baseMetadataPath: baseMetaPath,
      baseArtifactPath: apkPath,
      aapt2DumpPath: dumpPath,
      targetBundleDir: targetDir,
      outputZipPath: outZip,
      outputDiffZipInfoPath: `${outZip}.info`,
      outputDiffManifestInfoPath: `${outZip}.manifest.info`,
    });

    assert.deepEqual(
      apkRes.diffManifest.patchedFiles[posterKey]?.baseSourcePaths,
      ['res/O_.png'],
    );
    assert.equal(
      apkRes.diffManifest.patchedFiles[posterKey]?.baseSha256,
      sha256Buffer(basePoster),
    );
    assert.deepEqual(
      apkRes.diffManifest.patchedFiles['assets/drawable-mdpi/hero_icon.png']
        ?.baseSourcePaths,
      ['res/e1.png'],
    );
    assert.ok(
      apkRes.diffManifest.changedFiles['assets/drawable-mdpi/dup_icon.png'],
      'Ambiguous normalized match must fall back to full changedFile',
    );
    assert.deepEqual(
      apkRes.diffManifest.reuseSources[
        'assets/drawable-mdpi/packages_kit_assets_onboarding_orbfallbackanimated.gif'
      ],
      ['res/VT.gif'],
    );

    // Same dump against an AAB MUST preserve splitSafe=false for density-specific drawable-mdpi!
    const aabPath = path.join(tmpDir, 'shell.aab');
    makeZipArchive(aabPath, {
      'base/assets/index.android.bundle': Buffer.from('BASE_HBC'),
      'base/res/O_.png': basePoster,
      'base/res/VT.gif': shortGif,
    });
    const aabIndex = extractAndroidStaticAssetIndex({
      archivePath: aabPath,
      aapt2DumpText: dumpText,
    });
    assert.equal(aabIndex.archiveType, 'aab');
    assert.equal(aabIndex.byLogicalPath[posterKey]?.splitSafe, false);
    const outAabZip = path.join(tmpDir, 'android-aab-splitsafe-diff.zip');
    const aabRes = generateOtaDiffBundle({
      appType: 'android',
      appVersion: '6.9.0',
      buildNumber: '1',
      bundleVersion: '30381000',
      baseMetadataPath: baseMetaPath,
      baseArtifactPath: aabPath,
      aapt2DumpPath: dumpPath,
      targetBundleDir: targetDir,
      outputZipPath: outAabZip,
      outputDiffZipInfoPath: `${outAabZip}.info`,
      outputDiffManifestInfoPath: `${outAabZip}.manifest.info`,
    });
    assert.equal(
      aabRes.diffManifest.patchedFiles[posterKey],
      undefined,
      'AAB density-specific drawable must NOT be patched when splitSafe=false',
    );
    assert.ok(aabRes.diffManifest.changedFiles[posterKey]);
  }));

test('archive-ota-base-bundle rejects bare EAS slug impersonation, enforces protected provenance, and produces byte-identical tar.gz across re-runs', () =>
  withTempDir((tmpDir) => {
    const commitSha = 'c'.repeat(40);
    // 1. Bare slug from an untrusted owner MUST NOT pass default trusted EAS project check
    assert.throws(
      () =>
        validateEasBuildRecord(
          {
            id: 'eas-evil-1',
            status: 'FINISHED',
            platform: 'IOS',
            buildProfile: 'production-store',
            appVersion: '6.9.0',
            gitCommitHash: commitSha,
            project: {
              fullName: '@evil-owner/OneKey-Wallet',
              slug: 'OneKey-Wallet',
              id: 'evil-project-id',
            },
          },
          {
            platform: 'ios',
            appVersion: '6.9.0',
            buildId: 'eas-evil-1',
            sourceCommit: commitSha,
            allowLocalArtifactOnly: true,
          },
        ),
      /project mismatch/,
    );

    // 2. Repeated archival with fresh file timestamps + long (>100 char) path yields identical baseBundleSha256
    const rendererA = path.join(tmpDir, 'renderer-a');
    const rendererB = path.join(tmpDir, 'renderer-b');
    const longRel =
      'assets/assets/node_modules/@react-navigation/elements/lib/module/assets/very-long-back-icon-mask-filename-for-ustar-prefix-test.png';
    for (const [dir, mtimeSec] of [
      [rendererA, 1_700_000_000],
      [rendererB, 1_750_000_000],
    ]) {
      fs.mkdirSync(path.join(dir, path.posix.dirname(longRel)), {
        recursive: true,
      });
      const idxPath = path.join(dir, 'index.html');
      const longPath = path.join(dir, longRel);
      fs.writeFileSync(idxPath, '<html>deterministic</html>');
      fs.writeFileSync(longPath, 'png-payload-bytes');
      fs.utimesSync(idxPath, mtimeSec, mtimeSec);
      fs.utimesSync(longPath, mtimeSec, mtimeSec);
    }

    const provPath = path.join(tmpDir, 'prov.json');
    fs.writeFileSync(
      provPath,
      JSON.stringify({
        schemaVersion: 1,
        appVersion: '6.9.0',
        buildNumber: '1',
        sourceCommit: commitSha,
        allowSkipGpg: false,
        ref: 'refs/heads/release/6.9.0',
        refProtected: true,
      }),
    );

    const run1 = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir: rendererA,
      provenancePath: provPath,
      requireProtectedProvenance: true,
      sourceCommit: commitSha,
      buildId: 'gh-run-200',
      buildNumber: '1',
      dryRun: true,
    });
    const run2 = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir: rendererB,
      provenancePath: provPath,
      requireProtectedProvenance: true,
      sourceCommit: commitSha,
      buildId: 'gh-run-200',
      buildNumber: '1',
      dryRun: true,
    });
    assert.equal(run1.baseBundleSha256, run2.baseBundleSha256);
    assert.equal(run1.metadataSha256, run2.metadataSha256);

    // 3. Unprotected feature-branch provenance is rejected when requireProtectedProvenance=true
    const featureProvPath = path.join(tmpDir, 'prov-feature.json');
    fs.writeFileSync(
      featureProvPath,
      JSON.stringify({
        schemaVersion: 1,
        appVersion: '6.9.0',
        buildNumber: '1',
        sourceCommit: commitSha,
        allowSkipGpg: false,
        ref: 'refs/heads/feat/unapproved',
        refProtected: false,
      }),
    );
    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir: rendererA,
          provenancePath: featureProvPath,
          requireProtectedProvenance: true,
          sourceCommit: commitSha,
          buildId: 'gh-run-201',
          buildNumber: '1',
          dryRun: true,
        }),
      /refProtected is not true/,
    );
  }));
