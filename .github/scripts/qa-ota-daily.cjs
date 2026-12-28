// Only for QA on the 6.9.0 daily. This fixture must never become an official pin.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const {
  buildDesktopBaseMetadataFromDir,
  computeDesktopRendererPackageSha256,
  extractMobileBaseMetadataFromArchive,
} = require('../../development/scripts/archive-ota-base-bundle');
const {
  deterministicStringify,
  extractAndroidStaticAssetIndex,
  reconstructFromDiffBundle,
  sha256Buffer,
} = require('../../development/scripts/generate-ota-diff-bundle');
const {
  readHbcHeader,
} = require('../../development/scripts/ota-hermes-optimize');

const [mode, appType] = process.argv.slice(2);
const {
  RUNNER_TEMP: temp,
  BUILD_APP_VERSION: appVersion,
  BUILD_BUNDLE_VERSION: bundleVersion,
  BUILD_NUMBER: buildNumber,
} = process.env;
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_REF, 'refs/heads/test/ota-690-31250720');
assert.equal(appVersion, '6.9.0');
assert(['ios', 'android', 'electron'].includes(appType));
assert(Number(bundleVersion) > 31_252_722);
const desktop = appType === 'electron';
const base = path.join(temp, 'qa-daily');
const builtinDir = path.join(base, 'base-bundle');
const physical = path.join(base, 'physical');
const archivePath = path.join(temp, 'qa-shell');
const digest = {
  ios: '0bd9af5e8509ffa39c6e7aa389b556fdec4cb49bb269a2f0e42b028b3cd67445',
  android: 'd7b1eb09c4e3fddab61b7ddbbebf75cb167bd6aa5efe4c0a5dee8c75686123d1',
  electron: '33e756cd151cf54cabe70818962c187695287ba454bc107f047f886d1e54de8d',
}[appType];
const hash = (file) => sha256Buffer(fs.readFileSync(file));
const write = (name, data) =>
  fs.writeFileSync(path.join(base, name), deterministicStringify(data));

function mobile() {
  assert.equal(hash(archivePath), digest);
  const Zip = require('adm-zip');
  const zip = new Zip(archivePath);
  const entries = zip.getEntries().map((e) => e.entryName);
  assert.equal(entries.length, new Set(entries).size);
  const execFileSyncImpl = (cmd, [op, src, key]) => {
    assert.equal(cmd, 'unzip');
    assert.equal(src, archivePath);
    if (op === '-Z1') return entries.join('\n');
    assert.equal(op, '-p');
    assert(!key.split('/').includes('..') && !path.isAbsolute(key));
    const data = zip.readFile(key);
    assert(data);
    return data;
  };
  const metadata = extractMobileBaseMetadataFromArchive({
    platform: appType,
    archivePath,
    stageBundleDir: builtinDir,
    execFileSyncImpl,
  });
  if (appType === 'android') {
    const idx = extractAndroidStaticAssetIndex({
      archivePath,
      execFileSyncImpl,
    });
    assert.equal(idx.archiveType, 'apk');
    for (const [sha, records] of Object.entries(idx.bySha256)) {
      for (const e of records) {
        const data = execFileSyncImpl('unzip', [
          '-p',
          archivePath,
          e.archiveEntry,
        ]);
        assert.equal(sha256Buffer(data), sha);
        const dest = path.join(physical, e.physicalPath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data);
        if (e.splitSafe && e.physicalPath.endsWith('.png')) {
          const png = path.join(builtinDir, '.android-res', e.physicalPath);
          fs.mkdirSync(path.dirname(png), { recursive: true });
          fs.linkSync(dest, png);
        }
      }
    }
    write('base-asset-index.json', idx);
  }
  return metadata;
}
function stage() {
  fs.mkdirSync(base);
  if (desktop)
    assert.equal(computeDesktopRendererPackageSha256(archivePath), digest);
  const metadata = desktop
    ? buildDesktopBaseMetadataFromDir(archivePath, builtinDir)
    : mobile();
  write('base-metadata.json', metadata);
  const header = desktop
    ? null
    : readHbcHeader(path.join(builtinDir, 'common.bundle'));
  if (!desktop) assert(header?.bytecodeVersion);
  write('base-release.json', {
    platform: appType,
    appVersion,
    packageSha256: digest,
    sourceCommit: '503d3e7a5b47ea80841933a8e397179470f3dbfa',
    buildNumber: '2026122802',
    bundleVersion: '31250720',
    eligibleForOfficialOtaBase: false,
    ...(header ? { hermesBytecodeVersion: header.bytecodeVersion } : {}),
  });
  console.log(
    'Verified daily 31250720',
    appType,
    Object.keys(metadata).length,
    digest,
  );
  fs.appendFileSync(process.env.GITHUB_ENV, `ONEKEY_OTA_BASE_DIR=${base}\n`);
}
function verify() {
  const dir = desktop
    ? 'apps/desktop/bundle-zip'
    : 'apps/mobile/out-dir-bundle-zip';
  const ext = desktop ? 'json' : 'zip';
  const read = (file) =>
    JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const check = (name) => {
    const file = path.join(dir, `${name}.zip`);
    const info = read(`${name}.${ext}.info`);
    for (const [k, v] of Object.entries({
      appVersion,
      appType,
      buildNumber,
      bundleVersion,
    }))
      assert.equal(info[k], v);
    assert.equal(info.sha256, hash(file));
    assert.equal(info.size, fs.statSync(file).size);
    return info.size;
  };
  const full = check(`${appType}-bundle`),
    diff = check(`${appType}-diff-bundle`);
  const diffExtractedDir = path.join(temp, 'qa-reconstructed');
  execFileSync('unzip', [
    '-q',
    path.join(dir, `${appType}-diff-bundle.zip`),
    '-d',
    diffExtractedDir,
  ]);
  // Reconstruction removes the manifest once it has checked every file.
  const manifest = JSON.parse(
    fs.readFileSync(path.join(diffExtractedDir, 'diff-manifest.json'), 'utf8'),
  );
  const receipt = reconstructFromDiffBundle({
    appType,
    appVersion,
    bundleVersion,
    diffExtractedDir,
    builtinDir,
    extraBuiltinDirs: appType === 'android' ? [physical] : [],
  });
  const dest = path.join(temp, 'target-metadata');
  execFileSync('unzip', [
    '-q',
    path.join(dir, `${appType}-bundle.zip`),
    'metadata.json',
    '-d',
    dest,
  ]);
  assert.equal(receipt.metadataSha256, hash(path.join(dest, 'metadata.json')));
  console.log({
    appType,
    ...receipt,
    full,
    diff,
    percent: (diff * 100) / full,
    reused: Object.keys(manifest.reusedFiles).length,
    patched: Object.keys(manifest.patchedFiles).length,
    changed: Object.keys(manifest.changedFiles).length,
  });
  assert(diff * 20 < full, 'QA marker change must stay below 5% of full ZIP');
}
if (mode === 'stage') stage();
else {
  assert.equal(mode, 'verify');
  verify();
}
