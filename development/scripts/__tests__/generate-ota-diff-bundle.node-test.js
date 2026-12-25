/* cspell:ignore mdpi xhdpi */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const {
  HASH_ALGORITHMS,
  RESERVED_METADATA_KEYS,
  createArtifactReader,
  extractAndroidStaticAssetIndex,
  generateOtaDiffBundle,
  reconstructFromDiffBundle,
} = require('../generate-ota-diff-bundle');

const SCRIPT_PATH = path.resolve(__dirname, '../generate-ota-diff-bundle.js');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-diff-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeTestFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
  return Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
}

function hashData(data, algorithm) {
  return crypto.createHash(algorithm).update(data).digest('hex');
}

function listZipEntries(zipPath) {
  const output = execFileSync('unzip', ['-Z1', zipPath], {
    encoding: 'utf8',
  });
  return output
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .toSorted();
}

function readZipEntry(zipPath, entryName) {
  return execFileSync('unzip', ['-p', zipPath, entryName]);
}

test('generates electron diff bundle with sha512, sorted keys, build/ prefix, and valid .info files', () =>
  withTempDir((tmpDir) => {
    const baseDir = path.join(tmpDir, 'base');
    const targetBundleDir = path.join(tmpDir, 'apps/desktop/bundle');
    const buildDir = path.join(targetBundleDir, 'build');
    const outputDir = path.join(tmpDir, 'apps/desktop/bundle-zip');

    const unchangedJs = Buffer.from('console.log("unchanged");');
    const changedJs = Buffer.from('console.log("v2");');
    const addedCss = Buffer.from('body { color: #000; }');
    const indexHtml = Buffer.from('<html><body>v2</body></html>');

    const baseMetadata = {
      'index.html': hashData('<html><body>v1</body></html>', 'sha512'),
      'static/js/unchanged.js': hashData(unchangedJs, 'sha512'),
      'static/js/main.js': hashData('console.log("v1");', 'sha512'),
      'static/css/removed.css': hashData('body { color: #fff; }', 'sha512'),
    };
    const baseMetadataPath = path.join(baseDir, 'metadata.json');
    const baseRaw = writeTestFile(
      baseMetadataPath,
      JSON.stringify(baseMetadata, null, 2),
    );

    writeTestFile(path.join(buildDir, 'index.html'), indexHtml);
    writeTestFile(path.join(buildDir, 'static/js/unchanged.js'), unchangedJs);
    writeTestFile(path.join(buildDir, 'static/js/main.js'), changedJs);
    writeTestFile(path.join(buildDir, 'static/css/added.css'), addedCss);

    const targetMetadata = {
      'static/js/unchanged.js': hashData(unchangedJs, 'sha512'),
      'static/css/added.css': hashData(addedCss, 'sha512'),
      'index.html': hashData(indexHtml, 'sha512'),
      'static/js/main.js': hashData(changedJs, 'sha512'),
    };
    const targetMetadataPath = path.join(targetBundleDir, 'metadata.json');
    const targetRaw = writeTestFile(
      targetMetadataPath,
      JSON.stringify(targetMetadata, null, 2),
    );

    const outputZipPath = path.join(outputDir, 'electron-diff-bundle.zip');
    const outputDiffZipInfoPath = path.join(
      outputDir,
      'electron-diff-bundle.json.info',
    );
    const outputDiffManifestInfoPath = path.join(
      outputDir,
      'electron.diff-manifest.json.info',
    );
    const outputDiffManifestPath = path.join(outputDir, 'diff-manifest.json');

    const result = generateOtaDiffBundle({
      appType: 'electron',
      appVersion: '6.8.0',
      buildNumber: '2026111801',
      bundleVersion: '9197881',
      baseMetadataPath,
      targetBundleDir,
      outputZipPath,
      outputDiffZipInfoPath,
      outputDiffManifestInfoPath,
      outputDiffManifestPath,
      generatedAt: '2026-11-18T00:00:00.000Z',
    });

    const manifest = result.diffManifest;
    assert.equal(manifest.schemaVersion, 1);
    assert.equal(manifest.appType, 'electron');
    assert.equal(manifest.appVersion, '6.8.0');
    assert.equal(manifest.baseAppVersion, '6.8.0');
    assert.equal(manifest.baseMetadataSha256, hashData(baseRaw, 'sha256'));
    assert.equal(manifest.targetBundleVersion, '9197881');
    assert.equal(manifest.targetMetadataSha256, hashData(targetRaw, 'sha256'));
    assert.equal(manifest.hashAlgorithm, HASH_ALGORITHMS.electron);
    assert.deepEqual(Object.keys(manifest.changedFiles), [
      'index.html',
      'static/css/added.css',
      'static/js/main.js',
    ]);
    assert.deepEqual(Object.keys(manifest.reusedFiles), [
      'static/js/unchanged.js',
    ]);
    assert.deepEqual(manifest.deletedFiles, ['static/css/removed.css']);

    const entries = listZipEntries(outputZipPath);
    assert.deepEqual(entries, [
      'build/',
      'build/index.html',
      'build/static/',
      'build/static/css/',
      'build/static/css/added.css',
      'build/static/js/',
      'build/static/js/main.js',
      'diff-manifest.json',
      'metadata.json',
    ]);
    assert.equal(
      entries.includes('build/static/js/unchanged.js'),
      false,
      'reused files must not be packaged into diff zip',
    );

    assert.equal(
      readZipEntry(outputZipPath, 'diff-manifest.json').equals(
        fs.readFileSync(outputDiffManifestPath),
      ),
      true,
    );
    assert.equal(
      readZipEntry(outputZipPath, 'metadata.json').equals(targetRaw),
      true,
    );
    assert.equal(
      readZipEntry(outputZipPath, 'build/static/js/main.js').equals(changedJs),
      true,
    );

    const zipInfo = JSON.parse(fs.readFileSync(outputDiffZipInfoPath, 'utf8'));
    assert.deepEqual(zipInfo, {
      fileName: 'electron-diff-bundle.zip',
      sha256: hashData(fs.readFileSync(outputZipPath), 'sha256'),
      size: fs.statSync(outputZipPath).size,
      generatedAt: '2026-11-18T00:00:00.000Z',
      appType: 'electron',
      appVersion: '6.8.0',
      buildNumber: '2026111801',
      bundleVersion: '9197881',
    });

    const manifestInfo = JSON.parse(
      fs.readFileSync(outputDiffManifestInfoPath, 'utf8'),
    );
    const manifestBytes = fs.readFileSync(outputDiffManifestPath);
    assert.deepEqual(manifestInfo, {
      fileName: 'diff-manifest.json',
      sha256: hashData(manifestBytes, 'sha256'),
      size: manifestBytes.length,
      generatedAt: '2026-11-18T00:00:00.000Z',
      appType: 'electron',
      appVersion: '6.8.0',
      buildNumber: '2026111801',
      bundleVersion: '9197881',
    });
  }));

for (const platform of ['ios', 'android']) {
  test(`generates ${platform} diff bundle with sha256 and filters reserved metadata keys`, () =>
    withTempDir((tmpDir) => {
      const baseMetadataPath = path.join(tmpDir, 'base-metadata.json');
      const targetDistDir = path.join(
        tmpDir,
        `apps/mobile/out-dir-bundle/${platform}/dist`,
      );
      const outputZipDir = path.join(tmpDir, 'apps/mobile/out-dir-bundle-zip');

      const commonBundle = Buffer.from('common-hbc-v1');
      const seg1 = Buffer.from('segment-1-v1');
      const mainHbcV2 = Buffer.from('main-hbc-v2');
      const seg2V2 = Buffer.from('segment-2-v2');

      const baseMetadata = {
        'common.bundle': hashData(commonBundle, 'sha256'),
        'main.jsbundle.hbc': hashData('main-hbc-v1', 'sha256'),
        'segments/1.hbc': hashData(seg1, 'sha256'),
        'segments/legacy.hbc': hashData('legacy-seg', 'sha256'),
        requiresBackgroundBundle: 'true',
        backgroundProtocolVersion: '1',
        requiresCommonBundle: 'true',
        bundleFormat: 'three-bundle',
        storageSchemaVersion: 'mmkv-v1',
      };
      writeTestFile(baseMetadataPath, JSON.stringify(baseMetadata, null, 2));

      writeTestFile(path.join(targetDistDir, 'common.bundle'), commonBundle);
      writeTestFile(path.join(targetDistDir, 'main.jsbundle.hbc'), mainHbcV2);
      writeTestFile(path.join(targetDistDir, 'segments/1.hbc'), seg1);
      writeTestFile(path.join(targetDistDir, 'segments/2.hbc'), seg2V2);

      const targetMetadata = {
        'segments/2.hbc': hashData(seg2V2, 'sha256'),
        'common.bundle': hashData(commonBundle, 'sha256'),
        'main.jsbundle.hbc': hashData(mainHbcV2, 'sha256'),
        'segments/1.hbc': hashData(seg1, 'sha256'),
        requiresBackgroundBundle: 'true',
        backgroundProtocolVersion: '2',
        requiresCommonBundle: 'true',
        bundleFormat: 'three-bundle',
        storageSchemaVersion: 'mmkv-v1',
      };
      writeTestFile(
        path.join(targetDistDir, 'metadata.json'),
        JSON.stringify(targetMetadata, null, 2),
      );

      const outputZipPath = path.join(
        outputZipDir,
        `${platform}-diff-bundle.zip`,
      );
      const outputDiffZipInfoPath = path.join(
        outputZipDir,
        `${platform}-diff-bundle.zip.info`,
      );
      const outputDiffManifestInfoPath = path.join(
        outputZipDir,
        `${platform}.diff-manifest.json.info`,
      );

      const result = generateOtaDiffBundle({
        appType: platform,
        appVersion: '6.8.1',
        baseAppVersion: '6.8.0',
        buildNumber: '2026111802',
        bundleVersion: '9197999',
        baseMetadataPath,
        targetBundleDir: targetDistDir,
        outputZipPath,
        outputDiffZipInfoPath,
        outputDiffManifestInfoPath,
      });

      const manifest = result.diffManifest;
      assert.equal(manifest.appType, platform);
      assert.equal(manifest.appVersion, '6.8.1');
      assert.equal(manifest.baseAppVersion, '6.8.0');
      assert.equal(manifest.hashAlgorithm, 'sha256');
      assert.deepEqual(Object.keys(manifest.changedFiles), [
        'main.jsbundle.hbc',
        'segments/2.hbc',
      ]);
      assert.deepEqual(Object.keys(manifest.reusedFiles), [
        'common.bundle',
        'segments/1.hbc',
      ]);
      assert.deepEqual(manifest.deletedFiles, ['segments/legacy.hbc']);

      for (const reservedKey of RESERVED_METADATA_KEYS) {
        assert.equal(reservedKey in manifest.changedFiles, false);
        assert.equal(reservedKey in manifest.reusedFiles, false);
        assert.equal(manifest.deletedFiles.includes(reservedKey), false);
      }

      const entries = listZipEntries(outputZipPath);
      assert.deepEqual(entries, [
        'diff-manifest.json',
        'main.jsbundle.hbc',
        'metadata.json',
        'segments/',
        'segments/2.hbc',
      ]);
      assert.equal(
        readZipEntry(outputZipPath, 'segments/2.hbc').equals(seg2V2),
        true,
      );

      const zipInfo = JSON.parse(
        fs.readFileSync(outputDiffZipInfoPath, 'utf8'),
      );
      assert.equal(zipInfo.fileName, `${platform}-diff-bundle.zip`);
      assert.equal(zipInfo.appType, platform);

      const manifestInfo = JSON.parse(
        fs.readFileSync(outputDiffManifestInfoPath, 'utf8'),
      );
      assert.equal(manifestInfo.fileName, 'diff-manifest.json');
      assert.equal(manifestInfo.appType, platform);
    }));
}

test('handles identical base and target metadata with zero changed files', () =>
  withTempDir((tmpDir) => {
    const baseMetadataPath = path.join(tmpDir, 'base.json');
    const targetBundleDir = path.join(tmpDir, 'dist');
    const fileHash = hashData('same', 'sha256');

    writeTestFile(
      baseMetadataPath,
      JSON.stringify({ 'common.bundle': fileHash }, null, 2),
    );
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify({ 'common.bundle': fileHash }, null, 2),
    );
    writeTestFile(path.join(targetBundleDir, 'common.bundle'), 'same');

    const outputZipPath = path.join(tmpDir, 'out/ios-diff-bundle.zip');
    const result = generateOtaDiffBundle({
      appType: 'ios',
      appVersion: '6.8.0',
      buildNumber: '1',
      bundleVersion: '100',
      baseMetadataPath,
      targetBundleDir,
      outputZipPath,
      outputDiffZipInfoPath: path.join(tmpDir, 'out/ios-diff-bundle.zip.info'),
      outputDiffManifestInfoPath: path.join(
        tmpDir,
        'out/ios.diff-manifest.json.info',
      ),
    });

    assert.deepEqual(result.diffManifest.changedFiles, {});
    assert.deepEqual(result.diffManifest.deletedFiles, []);
    assert.deepEqual(result.diffManifest.reusedFiles, {
      'common.bundle': fileHash,
    });
    assert.deepEqual(listZipEntries(outputZipPath), [
      'diff-manifest.json',
      'metadata.json',
    ]);
  }));

test('throws descriptive error when a changed file is missing from targetBundleDir', () =>
  withTempDir((tmpDir) => {
    const baseMetadataPath = path.join(tmpDir, 'base.json');
    const targetBundleDir = path.join(tmpDir, 'bundle');

    writeTestFile(baseMetadataPath, JSON.stringify({}, null, 2));
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify(
        { 'static/missing.js': hashData('missing', 'sha512') },
        null,
        2,
      ),
    );

    assert.throws(
      () =>
        generateOtaDiffBundle({
          appType: 'electron',
          appVersion: '6.8.0',
          buildNumber: '1',
          bundleVersion: '100',
          baseMetadataPath,
          targetBundleDir,
          outputZipPath: path.join(tmpDir, 'out/diff.zip'),
          outputDiffZipInfoPath: path.join(tmpDir, 'out/diff.json.info'),
          outputDiffManifestInfoPath: path.join(
            tmpDir,
            'out/diff-manifest.json.info',
          ),
        }),
      /Missing changed file for electron diff bundle/,
    );
  }));

test('rejects path traversal entries in metadata.json', () =>
  withTempDir((tmpDir) => {
    const baseMetadataPath = path.join(tmpDir, 'base.json');
    const targetBundleDir = path.join(tmpDir, 'dist');

    writeTestFile(baseMetadataPath, JSON.stringify({}, null, 2));
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify({ '../evil.js': 'deadbeef' }, null, 2),
    );

    assert.throws(
      () =>
        generateOtaDiffBundle({
          appType: 'android',
          appVersion: '6.8.0',
          buildNumber: '1',
          bundleVersion: '100',
          baseMetadataPath,
          targetBundleDir,
          outputZipPath: path.join(tmpDir, 'out/diff.zip'),
          outputDiffZipInfoPath: path.join(tmpDir, 'out/diff.zip.info'),
          outputDiffManifestInfoPath: path.join(
            tmpDir,
            'out/diff-manifest.json.info',
          ),
        }),
      /path traversal/i,
    );
  }));

test('works when invoked as a CLI script', () =>
  withTempDir((tmpDir) => {
    const baseMetadataPath = path.join(tmpDir, 'base.json');
    const targetBundleDir = path.join(tmpDir, 'dist');
    const outputZipPath = path.join(tmpDir, 'zip/android-diff-bundle.zip');
    const outputDiffZipInfoPath = path.join(
      tmpDir,
      'zip/android-diff-bundle.zip.info',
    );
    const outputDiffManifestInfoPath = path.join(
      tmpDir,
      'zip/android.diff-manifest.json.info',
    );

    writeTestFile(
      baseMetadataPath,
      JSON.stringify({ 'a.js': hashData('old-a', 'sha256') }, null, 2),
    );
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify({ 'a.js': hashData('new-a', 'sha256') }, null, 2),
    );
    writeTestFile(path.join(targetBundleDir, 'a.js'), 'new-a');

    const stdout = execFileSync(
      process.execPath,
      [
        SCRIPT_PATH,
        '--app-type',
        'android',
        '--app-version=6.8.0',
        '--build-number',
        '2026111805',
        '--bundle-version',
        '9198000',
        '--base-metadata-path',
        baseMetadataPath,
        '--target-bundle-dir',
        targetBundleDir,
        '--output-zip-path',
        outputZipPath,
        '--output-diff-zip-info-path',
        outputDiffZipInfoPath,
        '--output-diff-manifest-info-path',
        outputDiffManifestInfoPath,
      ],
      { encoding: 'utf8' },
    );

    assert.match(stdout, /Generated OTA diff bundle \(android\): changed=1/);
    assert.equal(fs.existsSync(outputZipPath), true);
    assert.equal(fs.existsSync(outputDiffZipInfoPath), true);
    assert.equal(fs.existsSync(outputDiffManifestInfoPath), true);
  }));

test('rejects malformed target hashes and stale changed file contents', () =>
  withTempDir((tmpDir) => {
    const baseMetadataPath = path.join(tmpDir, 'base.json');
    const targetBundleDir = path.join(tmpDir, 'dist');
    writeTestFile(baseMetadataPath, JSON.stringify({}, null, 2));

    // Malformed hash in target metadata
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify({ 'a.js': 'not-a-sha256' }, null, 2),
    );
    writeTestFile(path.join(targetBundleDir, 'a.js'), 'content');
    assert.throws(
      () =>
        generateOtaDiffBundle({
          appType: 'android',
          appVersion: '6.8.0',
          buildNumber: '1',
          bundleVersion: '100',
          baseMetadataPath,
          targetBundleDir,
          outputZipPath: path.join(tmpDir, 'out/malformed.zip'),
          outputDiffZipInfoPath: path.join(tmpDir, 'out/malformed.zip.info'),
          outputDiffManifestInfoPath: path.join(
            tmpDir,
            'out/malformed-manifest.info',
          ),
        }),
      /invalid sha256 hash/i,
    );

    // Valid hash format, but file bytes on disk do not match target metadata
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify({ 'a.js': hashData('expected-bytes', 'sha256') }, null, 2),
    );
    writeTestFile(path.join(targetBundleDir, 'a.js'), 'stale-bytes');
    assert.throws(
      () =>
        generateOtaDiffBundle({
          appType: 'android',
          appVersion: '6.8.0',
          buildNumber: '1',
          bundleVersion: '100',
          baseMetadataPath,
          targetBundleDir,
          outputZipPath: path.join(tmpDir, 'out/stale.zip'),
          outputDiffZipInfoPath: path.join(tmpDir, 'out/stale.zip.info'),
          outputDiffManifestInfoPath: path.join(
            tmpDir,
            'out/stale-manifest.info',
          ),
        }),
      /Hash mismatch for changed file/i,
    );
  }));

test('produces byte-for-byte identical ZIP archives across repeated builds', () =>
  withTempDir((tmpDir) => {
    const baseMetadataPath = path.join(tmpDir, 'base.json');
    const targetBundleDir = path.join(tmpDir, 'dist');
    const changed = Buffer.from('console.log("deterministic");');
    const nested = Buffer.from('export const x = 1;');

    writeTestFile(baseMetadataPath, JSON.stringify({}, null, 2));
    writeTestFile(path.join(targetBundleDir, 'main.jsbundle.hbc'), changed);
    writeTestFile(path.join(targetBundleDir, 'segments/1.hbc'), nested);
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify(
        {
          'main.jsbundle.hbc': hashData(changed, 'sha256'),
          'segments/1.hbc': hashData(nested, 'sha256'),
        },
        null,
        2,
      ),
    );

    const runBuild = (label) =>
      generateOtaDiffBundle({
        appType: 'ios',
        appVersion: '6.9.0',
        buildNumber: '2026121801',
        bundleVersion: '9200001',
        baseMetadataPath,
        targetBundleDir,
        outputZipPath: path.join(tmpDir, label, 'ios-diff-bundle.zip'),
        outputDiffZipInfoPath: path.join(
          tmpDir,
          label,
          'ios-diff-bundle.zip.info',
        ),
        outputDiffManifestInfoPath: path.join(
          tmpDir,
          label,
          'ios.diff-manifest.json.info',
        ),
        generatedAt: '2026-12-18T00:00:00.000Z',
      });

    const first = runBuild('run-a');
    // Touch target files with a different mtime before the second build.
    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(
      path.join(targetBundleDir, 'main.jsbundle.hbc'),
      later,
      later,
    );
    const second = runBuild('run-b');

    const firstBytes = fs.readFileSync(first.outputZipPath);
    const secondBytes = fs.readFileSync(second.outputZipPath);
    assert.equal(firstBytes.equals(secondBytes), true);
    assert.equal(first.diffZipInfo.sha256, second.diffZipInfo.sha256);
    assert.equal(first.diffManifestInfo.sha256, second.diffManifestInfo.sha256);
  }));

test('forces Android assets/raw/* and assets/drawable*/* (including non-PNG and non-keep.xml) into changedFiles without affecting iOS or electron', () =>
  withTempDir((tmpDir) => {
    const sharedResources = {
      'assets/drawable-mdpi/onboarding_animated.gif': Buffer.from('gif-bytes'),
      'assets/drawable-mdpi/private_send_guide.webp': Buffer.from('webp-bytes'),
      'assets/drawable-xhdpi/icon.png': Buffer.from('png-bytes'),
      'assets/drawable/fallback_banner.webp': Buffer.from('banner-webp'),
      'assets/raw/keep.xml': Buffer.from('<resources/>'),
      'assets/raw/brand_sans_regular.ttf': Buffer.from('ttf-bytes'),
      'assets/raw/onboarding_connect.mp4': Buffer.from('mp4-bytes'),
      'assets/raw/powered_by_dark.svg': Buffer.from('<svg/>'),
      'assets/raw/injected_native.txt': Buffer.from('injected-js'),
      'common.bundle': Buffer.from('common-bundle-bytes'),
      'web-embed/index.html': Buffer.from('<html>ok</html>'),
    };
    const androidResourceKeys = Object.keys(sharedResources)
      .filter(
        (key) =>
          key.startsWith('assets/raw/') || key.startsWith('assets/drawable'),
      )
      .toSorted();

    for (const appType of ['android', 'ios', 'electron']) {
      const alg = HASH_ALGORITHMS[appType];
      const platformRoot = path.join(tmpDir, appType);
      const baseMetadataPath = path.join(platformRoot, 'base.json');
      const targetBundleDir = path.join(platformRoot, 'target');
      const contentRoot =
        appType === 'electron'
          ? path.join(targetBundleDir, 'build')
          : targetBundleDir;

      const metadata = {};
      for (const [relPath, buf] of Object.entries(sharedResources)) {
        metadata[relPath] = hashData(buf, alg);
        writeTestFile(path.join(contentRoot, relPath), buf);
      }
      writeTestFile(baseMetadataPath, JSON.stringify(metadata, null, 2));
      writeTestFile(
        path.join(targetBundleDir, 'metadata.json'),
        JSON.stringify(metadata, null, 2),
      );

      const outputZipPath = path.join(
        platformRoot,
        `out/${appType}-diff-bundle.zip`,
      );
      const result = generateOtaDiffBundle({
        appType,
        appVersion: '6.9.0',
        buildNumber: '302',
        bundleVersion: '9200302',
        baseMetadataPath,
        targetBundleDir,
        outputZipPath,
        outputDiffZipInfoPath: path.join(
          platformRoot,
          `out/${appType}-diff-bundle.zip.info`,
        ),
        outputDiffManifestInfoPath: path.join(
          platformRoot,
          `out/${appType}.diff-manifest.json.info`,
        ),
      });

      if (appType === 'android') {
        assert.deepEqual(
          Object.keys(result.diffManifest.changedFiles),
          androidResourceKeys,
        );
        assert.deepEqual(Object.keys(result.diffManifest.reusedFiles), [
          'common.bundle',
          'web-embed/index.html',
        ]);
        const zipEntries = listZipEntries(outputZipPath);
        for (const relPath of androidResourceKeys) {
          assert.equal(
            zipEntries.includes(relPath),
            true,
            `expected ${relPath} to be packaged in android diff zip`,
          );
        }
      } else {
        assert.deepEqual(result.diffManifest.changedFiles, {});
        assert.deepEqual(
          Object.keys(result.diffManifest.reusedFiles),
          Object.keys(sharedResources).toSorted(),
        );
      }
    }
  }));

test('generateOtaDiffBundle uses zip -@ stdin list so dash-prefixed filenames like -TT cannot inject Info-ZIP flags', () =>
  withTempDir((tmpDir) => {
    const baseMetadataPath = path.join(tmpDir, 'base.json');
    const targetBundleDir = path.join(tmpDir, 'dist');
    const dashContent = Buffer.from('dash-prefixed-file-content');
    const normalContent = Buffer.from('normal-file-content');

    writeTestFile(baseMetadataPath, JSON.stringify({}, null, 2));
    writeTestFile(path.join(targetBundleDir, '-TT'), dashContent);
    writeTestFile(path.join(targetBundleDir, 'normal.js'), normalContent);
    writeTestFile(
      path.join(targetBundleDir, 'metadata.json'),
      JSON.stringify(
        {
          '-TT': hashData(dashContent, 'sha256'),
          'normal.js': hashData(normalContent, 'sha256'),
        },
        null,
        2,
      ),
    );

    let capturedZipArgs = null;
    let capturedZipInput = null;
    const outputZipPath = path.join(tmpDir, 'out/dash-diff.zip');
    const result = generateOtaDiffBundle({
      appType: 'ios',
      appVersion: '6.9.0',
      buildNumber: '1',
      bundleVersion: '100',
      baseMetadataPath,
      targetBundleDir,
      outputZipPath,
      outputDiffZipInfoPath: path.join(tmpDir, 'out/dash.zip.info'),
      outputDiffManifestInfoPath: path.join(tmpDir, 'out/dash-manifest.info'),
      execFileSyncImpl: (cmd, args, opts) => {
        if (cmd === 'zip') {
          capturedZipArgs = args;
          capturedZipInput = opts.input;
        }
        return execFileSync(cmd, args, opts);
      },
    });

    assert.ok(capturedZipArgs.includes('-@'));
    assert.equal(
      capturedZipArgs.includes('-TT'),
      false,
      '-TT must never be passed as a zip CLI argument',
    );
    assert.match(String(capturedZipInput), /(?:^|\n)-TT\n/);
    assert.ok('-TT' in result.diffManifest.changedFiles);
    assert.deepEqual(listZipEntries(outputZipPath), [
      '-TT',
      'diff-manifest.json',
      'metadata.json',
      'normal.js',
    ]);
  }));

test('extractAndroidStaticAssetIndex and createArtifactReader read wildcard/flag-named ZIP entries safely without glob expansion or flag injection', () =>
  withTempDir((tmpDir) => {
    const stageDir = path.join(tmpDir, 'apk-stage');
    const entries = {
      'res/raw/a1b.txt': 'ONE',
      'res/raw/a*b.txt': 'STAR',
      'res/raw/a?b.txt': 'QMARK',
      'res/raw/a[0]b.txt': 'BRACK',
      'res/raw/a0b.txt': 'ZERO',
      'assets/-x': 'DASH_X',
      'assets/-d': 'DASH_D',
      'assets/index.android.bundle': 'main-bundle',
    };
    for (const [rel, content] of Object.entries(entries)) {
      writeTestFile(path.join(stageDir, rel), content);
    }
    const apkPath = path.join(tmpDir, 'test.apk');
    execFileSync('zip', ['-X', '-q', apkPath, '-@'], {
      cwd: stageDir,
      input: `${Object.keys(entries).toSorted().join('\n')}\n`,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const index = extractAndroidStaticAssetIndex({ archivePath: apkPath });
    assert.equal(
      index.byLogicalPath['assets/raw/a*b.txt'].sha256,
      hashData('STAR', 'sha256'),
      'a*b.txt must hash ONLY its own bytes, never glob-concatenated files',
    );
    assert.equal(
      index.byLogicalPath['assets/raw/a?b.txt'].sha256,
      hashData('QMARK', 'sha256'),
    );
    assert.equal(
      index.byLogicalPath['assets/raw/a[0]b.txt'].sha256,
      hashData('BRACK', 'sha256'),
    );

    const reader = createArtifactReader('android', apkPath);
    try {
      assert.equal(
        reader.readArchiveEntry('res/raw/a*b.txt').toString(),
        'STAR',
      );
      assert.equal(reader.readArchiveEntry('assets/-x').toString(), 'DASH_X');
      assert.equal(reader.readArchiveEntry('assets/-d').toString(), 'DASH_D');
    } finally {
      reader.close();
    }
  }));

test('generateOtaDiffBundle and reconstructFromDiffBundle reject symlinks inside targetBundleDir, baseBundleDir, and builtinDir', () =>
  withTempDir((tmpDir) => {
    const outsideSecret = path.join(tmpDir, 'outside-secret.txt');
    writeTestFile(outsideSecret, 'TOP-SECRET');

    // 1. Symlink inside targetBundleDir
    const baseMetaPath = path.join(tmpDir, 'base.json');
    writeTestFile(baseMetaPath, JSON.stringify({}, null, 2));
    const targetDir = path.join(tmpDir, 'target');
    fs.mkdirSync(targetDir, { recursive: true });
    fs.symlinkSync(outsideSecret, path.join(targetDir, 'leak.js'));
    writeTestFile(
      path.join(targetDir, 'metadata.json'),
      JSON.stringify({ 'leak.js': hashData('TOP-SECRET', 'sha256') }, null, 2),
    );
    assert.throws(
      () =>
        generateOtaDiffBundle({
          appType: 'ios',
          appVersion: '6.9.0',
          buildNumber: '1',
          bundleVersion: '100',
          baseMetadataPath: baseMetaPath,
          targetBundleDir: targetDir,
          outputZipPath: path.join(tmpDir, 'out/leak.zip'),
          outputDiffZipInfoPath: path.join(tmpDir, 'out/leak.zip.info'),
          outputDiffManifestInfoPath: path.join(
            tmpDir,
            'out/leak-manifest.info',
          ),
        }),
      /Symlink not allowed/,
    );

    // 2. Symlink inside baseBundleDir (when resolving base source for patch)
    const bigBase = 'base-content-'.repeat(200);
    const bigTarget = `${bigBase}patched-tail`;
    const baseMeta2 = path.join(tmpDir, 'base2.json');
    writeTestFile(
      baseMeta2,
      JSON.stringify(
        { 'main.jsbundle.hbc': hashData(bigBase, 'sha256') },
        null,
        2,
      ),
    );
    const baseBundleDir = path.join(tmpDir, 'base-bundle');
    fs.mkdirSync(baseBundleDir, { recursive: true });
    fs.symlinkSync(
      outsideSecret,
      path.join(baseBundleDir, 'main.jsbundle.hbc'),
    );
    const targetDir2 = path.join(tmpDir, 'target2');
    writeTestFile(path.join(targetDir2, 'main.jsbundle.hbc'), bigTarget);
    writeTestFile(
      path.join(targetDir2, 'metadata.json'),
      JSON.stringify(
        { 'main.jsbundle.hbc': hashData(bigTarget, 'sha256') },
        null,
        2,
      ),
    );
    assert.throws(
      () =>
        generateOtaDiffBundle({
          appType: 'ios',
          appVersion: '6.9.0',
          buildNumber: '1',
          bundleVersion: '100',
          baseMetadataPath: baseMeta2,
          baseBundleDir,
          targetBundleDir: targetDir2,
          outputZipPath: path.join(tmpDir, 'out/base-sym.zip'),
          outputDiffZipInfoPath: path.join(tmpDir, 'out/base-sym.zip.info'),
          outputDiffManifestInfoPath: path.join(
            tmpDir,
            'out/base-sym-manifest.info',
          ),
        }),
      /Symlink not allowed/,
    );

    // 3. Symlink inside builtinDir during reconstructFromDiffBundle
    const reusedHash = hashData('TOP-SECRET', 'sha256');
    const meta3 = { 'common.bundle': reusedHash };
    const meta3Raw = Buffer.from(JSON.stringify(meta3, null, 2), 'utf8');
    const diffDir = path.join(tmpDir, 'diff-extracted');
    writeTestFile(path.join(diffDir, 'metadata.json'), meta3Raw);
    writeTestFile(
      path.join(diffDir, 'diff-manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        patchAlgorithm: 'bsdiff-zlib-1',
        appType: 'ios',
        appVersion: '6.9.0',
        baseAppVersion: '6.9.0',
        baseMetadataSha256: hashData(meta3Raw, 'sha256'),
        targetBundleVersion: '100',
        targetMetadataSha256: hashData(meta3Raw, 'sha256'),
        hashAlgorithm: 'sha256',
        changedFiles: {},
        reusedFiles: { 'common.bundle': reusedHash },
        patchedFiles: {},
        deletedFiles: [],
      }),
    );
    const builtinDir = path.join(tmpDir, 'builtin');
    fs.mkdirSync(builtinDir, { recursive: true });
    fs.symlinkSync(outsideSecret, path.join(builtinDir, 'common.bundle'));
    assert.throws(
      () =>
        reconstructFromDiffBundle({
          appType: 'ios',
          appVersion: '6.9.0',
          bundleVersion: '100',
          diffExtractedDir: diffDir,
          outputDir: path.join(tmpDir, 'reconstructed'),
          builtinDir,
        }),
      /Symlink not allowed/,
    );
  }));
