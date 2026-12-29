// Test-only OCI layouts. Never publish a daily to the release registry.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const {
  buildDesktopBaseMetadataFromDir,
  computeDesktopRendererPackageSha256,
  extractMobileBaseMetadataFromArchive,
  packWhitelistedBaseBundleTar,
} = require('../../development/scripts/archive-ota-base-bundle');
const {
  deterministicStringify,
  extractAndroidStaticAssetIndex,
  sha256Buffer,
} = require('../../development/scripts/generate-ota-diff-bundle');
const {
  pushBaseManifest,
  checkOrPullBaseManifest,
  validatePinnedBaseRecord,
} = require('../../development/scripts/ota-base-bundle-oci');
const {
  readHbcHeader,
} = require('../../development/scripts/ota-hermes-optimize');

const [mode, platform] = process.argv.slice(2);
const { RUNNER_TEMP: temp } = process.env;
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.GITHUB_REF, 'refs/heads/test/ota-690-pinned-31325251');
assert(['desktop', 'ios', 'android'].includes(platform));
const name = `v6.9.0-${platform}.json`;
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const source = read(path.join(__dirname, '../qa-ota-base/sources', name));
assert.equal(source.platform, platform);
assert.equal(source.channel, 'qa');
assert.equal(source.buildNumber, '2026122903');
assert.equal(source.bundleVersion, '31325251');
const { appVersion, sourceCommit, buildId, buildNumber, profile, project } =
  source;
const identity = {
  appVersion,
  platform,
  registry: 'qa-actions.invalid',
  repository: `ota-31325251/${platform}`,
};
const layout = path.join(temp, 'qa-oci');
const outputDir = path.join(temp, 'qa-verified');
function runLayout(cmd, args, options) {
  assert.equal(cmd, 'oras');
  const [command, ...rest] = args;
  assert(['push', 'pull'].includes(command));
  const root = `${identity.registry}/${identity.repository}`;
  const refs = rest.filter((s) => s.startsWith(root));
  assert.equal(refs.length, 1);
  assert.match(
    refs[0].slice(root.length),
    /^(:v[0-9a-z.-]+|@sha256:[0-9a-f]{64})$/,
  );
  return execFileSync(
    cmd,
    [
      command,
      '--oci-layout',
      ...rest.map((s) => (s === refs[0] ? layout + s.slice(root.length) : s)),
    ],
    options,
  );
}
function archive() {
  const archivePath = path.join(temp, 'qa-shell');
  const stageBundleDir = path.join(temp, 'qa-whitelist');
  fs.mkdirSync(stageBundleDir);
  const baseBundleArchivePath = path.join(temp, 'base-bundle.tar.gz');
  const metadataPath = path.join(temp, 'base-metadata.json');
  let packageSha256, metadata, assetIndexPath, hermesBytecodeVersion;
  if (platform === 'desktop') {
    const prov = read(
      path.join(temp, 'qa-source', 'desktop-renderer-provenance.json'),
    );
    assert.equal(prov.sourceCommit, sourceCommit);
    assert.equal(prov.appVersion, appVersion);
    assert.equal(prov.buildNumber, buildNumber);
    assert.equal(prov.buildBundleVersion, source.bundleVersion);
    packageSha256 = computeDesktopRendererPackageSha256(archivePath);
    assert.equal(packageSha256, source.rendererPackageSha256);
    assert.equal(packageSha256, prov.rendererPackageSha256);
    metadata = buildDesktopBaseMetadataFromDir(archivePath, stageBundleDir);
  } else {
    packageSha256 = sha256Buffer(fs.readFileSync(archivePath));
    assert.equal(packageSha256, process.env.QA_INSTALLER_SHA256);
    metadata = extractMobileBaseMetadataFromArchive({
      platform,
      archivePath,
      stageBundleDir,
    });
    hermesBytecodeVersion = readHbcHeader(
      path.join(stageBundleDir, 'common.bundle'),
    )?.bytecodeVersion;
    assert(hermesBytecodeVersion);
    if (platform === 'android') {
      const idx = extractAndroidStaticAssetIndex({
        archivePath,
        stageAssetDir: path.join(stageBundleDir, '.android-res'),
      });
      assert.equal(idx.archiveType, 'apk');
      assetIndexPath = path.join(temp, 'base-asset-index.json');
      fs.writeFileSync(assetIndexPath, deterministicStringify(idx));
    }
  }
  fs.writeFileSync(metadataPath, deterministicStringify(metadata));
  packWhitelistedBaseBundleTar(stageBundleDir, baseBundleArchivePath);
  const { pinnedRecord } = pushBaseManifest({
    ...identity,
    metadataPath,
    baseBundleArchivePath,
    assetIndexPath,
    sourceCommit,
    buildId,
    buildNumber,
    profile,
    project,
    channel: 'qa',
    packageSha256,
    hermesBytecodeVersion,
    uniqueTag: true,
    execFileSyncImpl: runLayout,
  });
  assert(pinnedRecord);
  return {
    ...pinnedRecord,
    channel: 'qa',
    bundleVersion: source.bundleVersion,
    archiveRunId: process.env.GITHUB_RUN_ID,
  };
}
function verify(record) {
  assert.equal(record.channel, 'qa');
  assert.equal(record.bundleVersion, source.bundleVersion);
  const pin = validatePinnedBaseRecord(record, identity);
  for (const key of [
    'sourceCommit',
    'buildId',
    'buildNumber',
    'profile',
    'project',
  ])
    assert.equal(pin[key], source[key]);
  if (platform === 'android') assert(pin.assetIndexSha256);
  const result = checkOrPullBaseManifest({
    ...identity,
    outputDir,
    expectedDigest: pin.manifestDigest,
    expectedPinnedRecord: pin,
    execFileSyncImpl: runLayout,
  });
  assert(result.found, result.reason);
  const release = read(path.join(outputDir, 'base-release.json'));
  assert.equal(release.buildNumber, buildNumber);
  assert.equal(release.channel, 'qa');
  console.log(
    'Verified daily 31325251',
    platform,
    pin.manifestDigest,
    pin.packageSha256,
  );
}
if (mode === 'archive') {
  const pin = archive();
  verify(pin);
  fs.writeFileSync(path.join(temp, name), `${JSON.stringify(pin, null, 2)}\n`);
} else {
  assert.equal(mode, 'pull');
  assert.equal(process.env.BUILD_APP_VERSION, appVersion);
  assert(
    Number(process.env.BUILD_BUNDLE_VERSION) > Number(source.bundleVersion),
  );
  const pin = read(path.join(__dirname, '../qa-ota-base/pins', name));
  assert.equal(pin.archiveRunId, process.env.QA_ARCHIVE_RUN);
  verify(pin);
  fs.appendFileSync(
    process.env.GITHUB_ENV,
    `ONEKEY_OTA_BASE_DIR=${outputDir}\n`,
  );
}
