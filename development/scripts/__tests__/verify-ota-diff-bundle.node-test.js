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

function bundleJobs(type) {
  return YAML.parse(
    fs.readFileSync(
      path.join(
        __dirname,
        `../../../.github/workflows/release-${type}-bundle.yml`,
      ),
      'utf8',
    ),
  ).jobs;
}

test('OTA size confirmation is a manual dispatch input on all three entry points', () => {
  for (const workflow of ['app-bundles', 'native-bundle', 'desktop-bundle']) {
    const wf = YAML.parse(
      fs.readFileSync(
        path.join(
          __dirname,
          `../../../.github/workflows/release-${workflow}.yml`,
        ),
        'utf8',
      ),
    );
    const input = wf.on.workflow_dispatch.inputs.confirm_large_diff;
    assert.equal(input.type, 'string');
    assert(!input.required && !input.default);
  }
});

for (const platform of ['ios', 'android', 'electron']) {
  test(`${platform} verifies each diff and gates uploads over 10 MiB`, (t) => {
    const type = platform === 'electron' ? 'desktop' : 'native';
    const dir = tempDir(t);
    const steps = bundleJobs(type)[`release-${type}-bundle`].steps;
    const index = steps.findIndex((step) =>
      step.run?.includes('generate-ota-diff-bundle.js'),
    );
    const step = steps[index];
    assert.ok(steps[index + 1].uses.startsWith('actions/upload-artifact@'));
    assert.ok(!step['continue-on-error']);
    assert.equal(
      step.env.CONFIRM_LARGE_DIFF,
      `\${{ github.event_name == 'workflow_dispatch' && github.event.inputs.confirm_large_diff || '' }}`,
    );
    assert.equal(
      step.env.PLATFORM,
      type === 'native' ? `\${{ matrix.platform }}` : 'electron',
    );
    const summary = path.join(dir, 'summary');
    const run = (size, confirmation = '') => {
      write(summary, '');
      return spawnSync('bash', ['-c', step.run], {
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          PLATFORM: platform,
          FIXTURE_BYTES: String(size),
          CONFIRM_LARGE_DIFF: confirmation,
          GITHUB_STEP_SUMMARY: summary,
          ONEKEY_OTA_BASE_DIR: size ? dir : '',
          BUILD_APP_VERSION: '6.9.0',
          BUILD_NUMBER: '100',
          BUILD_BUNDLE_VERSION: '200',
        },
      }).status;
    };
    assert.equal(run(), 0);
    const generator = path.join(
      dir,
      'development/scripts/generate-ota-diff-bundle.js',
    );
    const verifier = path.join(
      dir,
      'development/scripts/verify-ota-diff-bundle.js',
    );
    write(path.join(dir, 'base-metadata.json'), '{}');
    fs.mkdirSync(path.join(dir, 'base-bundle'));
    write(generator, 'process.exit(23)');
    write(verifier, 'process.exit(0)');
    assert.equal(run(1), 23);
    write(
      generator,
      `
      const fs = require('node:fs');
      const zip = process.argv[process.argv.indexOf('--output-zip-path') + 1];
      fs.mkdirSync(require('node:path').dirname(zip), { recursive: true });
      fs.writeFileSync(zip, '');
      fs.truncateSync(zip, Number(process.env.FIXTURE_BYTES));
    `,
    );
    const mib = 1024 * 1024;
    assert.equal(run(1), 0);
    assert.equal(run(10 * mib), 0);
    assert.equal(fs.readFileSync(summary, 'utf8'), '');
    const git = (...args) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
    git('init', '-q');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=fixture@example.com',
      '-c',
      'commit.gpgSign=false',
      'commit',
      '--allow-empty',
      '-qm',
      'fixture',
    );
    const commit = git('rev-parse', 'HEAD');
    const token = `${platform}@${commit}:11MiB`;
    assert.equal(run(10 * mib + 1), 1);
    assert.ok(fs.readFileSync(summary, 'utf8').includes(token));
    assert.equal(run(11 * mib, 'true'), 1);
    assert.equal(run(11 * mib, token.replace(commit, 'b'.repeat(40))), 1);
    assert.equal(run(11 * mib, token.replace(platform, 'other')), 1);
    assert.equal(run(11 * mib, token), 0);
    assert.equal(run(11 * mib, `other,${token}`), 0);
    assert.equal(run(11 * mib + 1, token), 1);
    write(verifier, 'process.exit(24)');
    assert.equal(run(11 * mib, token), 24);
    fs.unlinkSync(verifier);
    assert.notEqual(run(1), 0);
  });
}

test('native QA uploads survive a sibling failure only in the shared matrix', () => {
  const jobs = bundleJobs('native');
  const build = jobs['release-native-bundle'];
  const upload = jobs['qa-upload'];
  assert.equal(upload.needs, 'release-native-bundle');
  assert.equal(build.strategy['fail-fast'], false);
  assert.equal(upload.strategy['fail-fast'], false);
  assert.equal(upload.strategy.matrix.platform, build.strategy.matrix.platform);
  assert.equal(
    upload.if.replace(/\s+/g, ' ').trim(),
    `\${{ !cancelled() && (needs.release-native-bundle.result == 'success' || (inputs.platform == '' && needs.release-native-bundle.result == 'failure')) }}`,
  );
});

test('QA jobs check version and URLs only for paired uploads', (t) => {
  const dir = tempDir(t);
  const workflows = ['native', 'desktop'].map(bundleJobs);
  const checks = workflows.map((jobs) => {
    const steps = jobs['qa-upload'].steps;
    const upload = steps.findIndex((step) => step.id === 'qa_upload');
    assert(upload >= 0);
    const check = steps[upload + 1];
    assert.match(check.env.RESULTS, /steps\.qa_upload\.outputs\.results/);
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
  const full = { downloadUrl: 'full', bundleVersion: '42' };
  const diff = { isDiff: true, diffDownloadUrl: 'patch', bundleVersion: '42' };
  assert.equal(run([full]), 0);
  write(path.join(dir, 'bundle-zip/ios-diff-bundle.zip'), 'xy');
  assert.equal(run([diff, full]), 0);
  for (const rows of [
    [],
    [full],
    [full, diff, diff],
    [full, { ...diff, bundleVersion: '43' }],
    [full, { ...diff, diffDownloadUrl: 'full' }],
  ]) {
    assert.notEqual(run(rows), 0);
  }
});
