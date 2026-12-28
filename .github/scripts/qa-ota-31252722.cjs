// One-off QA rehearsal. Never publish a daily package as an official base.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const {
  buildDesktopBaseMetadataFromDir,
  computeDesktopRendererPackageSha256,
} = require('../../development/scripts/archive-ota-base-bundle');
const {
  deterministicStringify,
  generateOtaDiffBundle,
  reconstructFromDiffBundle,
  sha256Buffer,
} = require('../../development/scripts/generate-ota-diff-bundle');

const appType = process.argv[2];
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_REF, 'refs/heads/test/ota-690-31250720');
assert(['ios', 'android', 'electron'].includes(appType));
const desktop = appType === 'electron';
const params = {
  appType,
  appVersion: '6.9.0',
  buildNumber: '1026122885',
  bundleVersion: '31252722',
};
const zipName = `${appType}-bundle.zip`;
const ext = desktop ? 'json' : 'zip';
const zipInfo = `${appType}-bundle.${ext}.info`;
const metadataInfo = `${appType}.metadata.json.info`;
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const hash = (file) => sha256Buffer(fs.readFileSync(file));

function extract(dir, dest, version) {
  const claim = read(path.join(dir, zipInfo));
  const meta = read(path.join(dir, metadataInfo));
  for (const info of [claim, meta]) {
    for (const [k, v] of Object.entries(version)) assert.equal(info[k], v);
  }
  const file = path.join(dir, zipName);
  assert.equal(claim.fileName, zipName);
  assert.equal(hash(file), claim.sha256);
  assert.equal(fs.statSync(file).size, claim.size);
  execFileSync('unzip', ['-q', file, '-d', dest]);
  const metadata = path.join(dest, 'metadata.json');
  assert.equal(hash(metadata), meta.sha256);
  assert.equal(fs.statSync(metadata).size, meta.size);
  return read(metadata);
}

function mobileBase() {
  const files = extract('baseline', 'daily', {
    ...params,
    buildNumber: '2026122802',
    bundleVersion: '31250720',
  });
  // Only reuse the subset verified byte-for-byte against the EAS IPA/APK.
  // The independent JS build can differ from the installed application.
  const result = Object.fromEntries(
    Object.entries(files).filter(([name, sha]) => {
      const excluded =
        name.startsWith('web-embed/') ||
        name === 'common.bundle' ||
        (appType === 'android' &&
          (name.startsWith('assets/') ||
            name ===
              'segments/kit.views.Setting.pages.Tab.DevSettingsSection.index.seg.hbc'));
      return !excluded && typeof sha === 'string' && /^[a-f0-9]{64}$/.test(sha);
    }),
  );
  const expected =
    appType === 'ios'
      ? '3aceb0f8fd420bf1ec277453bf288e2bc9cdabe8bc1bed80bd1a5e0e9dde0fbc'
      : '4a11becf1a6674bfc937240f49257f61c6544f38447dfe14b82519408911db2c';
  assert.equal(
    sha256Buffer(Buffer.from(deterministicStringify(result))),
    expected,
  );
  for (const [name, sha] of Object.entries(result)) {
    const src = path.join('daily', name);
    assert.equal(hash(src), sha);
    const dest = path.join('builtin', name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
  return result;
}

function desktopBase() {
  assert.equal(
    computeDesktopRendererPackageSha256('baseline'),
    '33e756cd151cf54cabe70818962c187695287ba454bc107f047f886d1e54de8d',
  );
  return buildDesktopBaseMetadataFromDir('baseline', 'builtin');
}

const base = desktop ? desktopBase() : mobileBase();
fs.writeFileSync('base.json', deterministicStringify(base));
extract('target', 'full', params);
fs.mkdirSync('delivery');
for (const file of [zipName, zipInfo, metadataInfo]) {
  fs.copyFileSync(path.join('target', file), path.join('delivery', file));
}
const outputZipPath = path.resolve(`delivery/${appType}-diff-bundle.zip`);
const { diffManifest, diffZipInfo } = generateOtaDiffBundle({
  ...params,
  baseMetadataPath: path.resolve('base.json'),
  baseBundleDir: path.resolve('builtin'),
  targetBundleDir: path.resolve('full'),
  outputZipPath,
  outputDiffZipInfoPath: path.resolve(
    `delivery/${appType}-diff-bundle.${ext}.info`,
  ),
  outputDiffManifestInfoPath: path.resolve(
    `delivery/${appType}.diff-manifest.json.info`,
  ),
});
assert(diffZipInfo.size < fs.statSync(path.join('target', zipName)).size);
execFileSync('unzip', ['-q', outputZipPath, '-d', 'verify']);
const receipt = reconstructFromDiffBundle({
  ...params,
  builtinDir: path.resolve('builtin'),
  diffExtractedDir: path.resolve('verify'),
});
assert.equal(receipt.metadataSha256, hash('full/metadata.json'));
console.log({
  appType,
  ...receipt,
  diffBytes: diffZipInfo.size,
  sha256: hash(outputZipPath),
  reused: Object.keys(diffManifest.reusedFiles).length,
  patched: Object.keys(diffManifest.patchedFiles).length,
  changed: Object.keys(diffManifest.changedFiles).length,
});
