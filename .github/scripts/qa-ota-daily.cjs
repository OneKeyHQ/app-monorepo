// Only for QA on the 6.9.0 daily. This fixture must never become an official pin.
const assert = require('node:assert/strict');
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
} = process.env;
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_REF, 'refs/heads/test/ota-690-31325251');
assert.equal(appVersion, '6.9.0');
assert(['ios', 'android', 'electron'].includes(appType));
assert(Number(bundleVersion) > 31_325_251);
const desktop = appType === 'electron';
const base = path.join(temp, 'qa-daily');
const builtinDir = path.join(base, 'base-bundle');
const physical = path.join(builtinDir, '.android-res');
const archivePath = path.join(temp, 'qa-shell');
function desktopDigest() {
  const prov = JSON.parse(
    fs.readFileSync(
      path.join(temp, 'qa-source', 'desktop-renderer-provenance.json'),
      'utf8',
    ),
  );
  assert.equal(prov.sourceCommit, '473d9fd698fa9a2b231505c4f797e9800f9b01d3');
  assert.equal(prov.appVersion, appVersion);
  assert.equal(prov.buildNumber, '2026122903');
  assert.equal(prov.buildBundleVersion, '31325251');
  return prov.rendererPackageSha256;
}
const digest = desktop ? desktopDigest() : process.env.QA_INSTALLER_SHA256;
assert.match(digest, /^[0-9a-f]{64}$/);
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
        assert(dest.startsWith(physical + path.sep));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data);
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
    sourceCommit: '473d9fd698fa9a2b231505c4f797e9800f9b01d3',
    buildNumber: '2026122903',
    bundleVersion: '31325251',
    eligibleForOfficialOtaBase: false,
    ...(header ? { hermesBytecodeVersion: header.bytecodeVersion } : {}),
  });
  console.log(
    'Verified daily 31325251',
    appType,
    Object.keys(metadata).length,
    digest,
  );
  fs.appendFileSync(process.env.GITHUB_ENV, `ONEKEY_OTA_BASE_DIR=${base}\n`);
}

if (mode === 'stage') stage();
else {
  assert.equal(mode, 'size');
  const dir = desktop
    ? 'apps/desktop/bundle-zip'
    : 'apps/mobile/out-dir-bundle-zip';
  const full = fs.statSync(path.join(dir, `${appType}-bundle.zip`)).size;
  const diff = fs.statSync(path.join(dir, `${appType}-diff-bundle.zip`)).size;
  assert(diff > 0 && diff * 20 < full, 'QA diff must be below 5% of full ZIP');
}
