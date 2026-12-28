const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const YAML = require('yaml');

const {
  buildFileInfo,
  generateOtaDiffBundle,
  sha256Buffer,
} = require('../generate-ota-diff-bundle');
const { verifyOtaDiffBundle } = require('../verify-ota-diff-bundle');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-verify-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

for (const appType of ['ios', 'android', 'electron']) {
  test(`verifies ${appType} from the archived baseline alone and rejects stale artifacts`, (t) => {
    const baseDir = tempDir(t);
    const zipDir = path.join(baseDir, 'bundle-zip');
    const targetBundleDir = path.join(baseDir, 'target');
    const desktop = appType === 'electron';
    const prefix = desktop ? 'build/' : '';
    const ext = desktop ? 'json' : 'zip';
    const identity = {
      appVersion: '6.9.0',
      buildNumber: '100',
      bundleVersion: '200',
      appType,
    };
    const hash = (bytes) =>
      crypto
        .createHash(desktop ? 'sha512' : 'sha256')
        .update(bytes)
        .digest('hex');
    const shared = appType === 'android' ? 'assets/raw/clip.mp4' : 'shared.js';
    const main = desktop ? 'index.html' : 'main.jsbundle.hbc';
    const baseMetadataPath = path.join(baseDir, 'base-metadata.json');
    const baseBundleDir = path.join(baseDir, 'base-bundle');
    const baseAssetIndexPath = path.join(baseDir, 'base-asset-index.json');
    const source = path.join(
      baseBundleDir,
      appType === 'android' ? '.android-res/res/raw/clip.mp4' : prefix + shared,
    );
    write(source, 'video');
    if (appType === 'android') {
      write(
        baseAssetIndexPath,
        JSON.stringify({
          archiveType: 'aab',
          bySha256: {
            [hash('video')]: [
              { physicalPath: 'res/raw/clip.mp4', splitSafe: true },
            ],
          },
        }),
      );
    }
    const base = JSON.stringify({
      [main]: hash('old'),
      ...(appType === 'android' ? {} : { [shared]: hash('video') }),
    });
    write(baseMetadataPath, base);
    write(path.join(baseBundleDir, prefix + main), 'old');
    write(path.join(targetBundleDir, prefix + main), 'new');
    write(path.join(targetBundleDir, prefix + shared), 'video');
    const metadata = Buffer.from(
      JSON.stringify({ [main]: hash('new'), [shared]: hash('video') }),
    );
    write(path.join(targetBundleDir, 'metadata.json'), metadata);
    const fullName = `${appType}-bundle.zip`;
    const fullPath = path.join(zipDir, fullName);
    const pack = () => {
      execFileSync('zip', ['-qr', fullPath, '.'], { cwd: targetBundleDir });
      write(
        path.join(zipDir, `${appType}-bundle.${ext}.info`),
        JSON.stringify(
          buildFileInfo({
            ...identity,
            fileName: fullName,
            buffer: fs.readFileSync(fullPath),
          }),
        ),
      );
    };
    write(
      path.join(zipDir, `${appType}.metadata.json.info`),
      JSON.stringify(
        buildFileInfo({
          ...identity,
          fileName: 'metadata.json',
          buffer: metadata,
        }),
      ),
    );
    pack();
    generateOtaDiffBundle({
      ...identity,
      baseMetadataPath,
      baseBundleDir,
      targetBundleDir,
      baseAssetIndexPath,
      outputZipPath: path.join(zipDir, `${appType}-diff-bundle.zip`),
      outputDiffZipInfoPath: path.join(
        zipDir,
        `${appType}-diff-bundle.${ext}.info`,
      ),
      outputDiffManifestInfoPath: path.join(
        zipDir,
        `${appType}.diff-manifest.json.info`,
      ),
    });
    const verify = (overrides = {}) =>
      verifyOtaDiffBundle({ ...identity, baseDir, zipDir, ...overrides });
    assert.equal(verify().reused, 1);
    assert.throws(
      () => verify({ bundleVersion: '201' }),
      /bundleVersion mismatch/,
    );
    write(baseMetadataPath, `${base} `);
    assert.throws(() => verify(), /Base metadata mismatch/);
    write(baseMetadataPath, base);
    write(source, 'corrupt');
    assert.throws(() => verify(), /Unable to reconstruct reused/);
    write(source, 'video');
    write(path.join(targetBundleDir, prefix + main), 'wrong full bytes');
    pack();
    assert.throws(() => verify(), /Full ZIP content mismatch/);
    fs.appendFileSync(fullPath, 'bad');
    assert.throws(() => verify(), /size mismatch/);
  });
}

test('isolated upload jobs require matching full-only or paired receipts', (t) => {
  const dir = tempDir(t);
  const workflows = ['native', 'desktop'].map(
    (type) =>
      YAML.parse(
        fs.readFileSync(
          path.join(
            __dirname,
            `../../../.github/workflows/release-${type}-bundle.yml`,
          ),
          'utf8',
        ),
      ).jobs,
  );
  const checks = workflows.map((jobs) => {
    const steps = jobs['qa-upload'].steps;
    const upload = steps.findIndex((step) => step.id === 'qa_upload');
    assert(upload >= 0);
    const check = steps[upload + 1];
    assert.match(check.env.RESULTS, /steps\.qa_upload\.outputs\.results/);
    const build = Object.values(jobs).find((job) =>
      job.steps?.some((step) =>
        step.run?.includes('generate-ota-diff-bundle.js'),
      ),
    );
    const verify = build.steps.findIndex((step) =>
      step.run?.includes('verify-ota-diff-bundle.js'),
    );
    assert(
      verify >= 0 &&
        build.steps[verify + 1].uses.startsWith('actions/upload-artifact@'),
    );
    return check.run;
  });
  assert.equal(checks[0], checks[1]);
  const run = (rows) =>
    spawnSync('bash', ['-c', checks[0]], {
      cwd: dir,
      env: {
        PATH: process.env.PATH,
        PLATFORM: 'ios',
        RESULTS: JSON.stringify(rows),
      },
    }).status;
  const full = {
    platform: 'ios',
    downloadUrl: 'full',
    bundleVersion: '42',
    sha256: sha256Buffer(Buffer.from('abc')),
    fileSize: '3',
  };
  const diff = {
    platform: 'ios',
    isDiff: true,
    diffDownloadUrl: 'patch',
    bundleVersion: '42',
    diffSha256: sha256Buffer(Buffer.from('xy')),
    diffFileSize: '2',
  };
  write(path.join(dir, 'bundle-zip/ios-bundle.zip'), 'abc');
  assert.equal(run([full]), 0);
  assert.notEqual(run([full, diff]), 0);
  write(path.join(dir, 'bundle-zip/ios-diff-bundle.zip'), 'xy');
  assert.equal(run([diff, full]), 0);
  for (const rows of [
    [],
    [full],
    [full, diff, diff],
    [full, { ...diff, bundleVersion: '43' }],
    [full, { ...diff, diffDownloadUrl: 'full' }],
    [full, { ...diff, diffSha256: full.sha256 }],
    [{ ...full, fileSize: '2' }, diff],
    [{ ...full, platform: 'android' }, diff],
  ]) {
    assert.notEqual(run(rows), 0);
  }
});
