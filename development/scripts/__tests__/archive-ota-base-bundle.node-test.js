const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const YAML = require('yaml');

const {
  archiveDesktopBase,
  archiveMobileBase,
  validateEasBuildRecord,
} = require('../archive-ota-base-bundle');

const REPO_ROOT = path.resolve(__dirname, '../../..');

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ota-archive-test-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function createZipFromFiles(rootDir, zipPath, files) {
  const stageDir = path.join(rootDir, `stage-${Date.now()}-${Math.random()}`);
  fs.mkdirSync(stageDir, { recursive: true });
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(stageDir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content);
  }
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: stageDir });
  return zipPath;
}

const VALID_COMMIT = 'a'.repeat(40);

function makeEasRecord(overrides = {}) {
  return {
    id: 'eas-build-store-001',
    status: 'FINISHED',
    platform: 'IOS',
    buildProfile: 'production-store',
    appVersion: '6.9.0',
    appBuildVersion: '2026122001',
    gitCommitHash: VALID_COMMIT,
    project: {
      id: 'proj-1',
      slug: 'onekey-wallet',
      fullName: '@onekeyhq/onekey-wallet',
    },
    artifacts: {
      buildUrl: 'https://expo.dev/artifacts/eas/build-store-001.ipa',
    },
    ...overrides,
  };
}

test('validateEasBuildRecord rejects failed, non-production-store, skip-GPG, wrong-project, wrong-commit, and wrong-version builds', () => {
  const valid = validateEasBuildRecord(makeEasRecord(), {
    platform: 'ios',
    appVersion: '6.9.0',
    buildId: 'eas-build-store-001',
    sourceCommit: VALID_COMMIT,
    buildNumber: '2026122001',
    expectedProject: '@onekeyhq/onekey-wallet',
  });
  assert.equal(valid.profile, 'production-store');

  assert.throws(
    () =>
      validateEasBuildRecord(makeEasRecord({ status: 'ERRORED' }), {
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: 'eas-build-store-001',
        sourceCommit: VALID_COMMIT,
      }),
    /not FINISHED/,
  );

  for (const rejectedProfile of [
    'production',
    'qa-internal',
    'qa-internal-store',
    'qa-internal-startup-profile',
    'simulator',
  ]) {
    assert.throws(
      () =>
        validateEasBuildRecord(
          makeEasRecord({ buildProfile: rejectedProfile }),
          {
            platform: 'ios',
            appVersion: '6.9.0',
            buildId: 'eas-build-store-001',
            sourceCommit: VALID_COMMIT,
          },
        ),
      /not approved/,
    );
  }

  assert.throws(
    () =>
      validateEasBuildRecord(
        makeEasRecord({ env: { ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'true' } }),
        {
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
        },
      ),
    /ONEKEY_ALLOW_SKIP_GPG_VERIFICATION/,
  );

  assert.throws(
    () =>
      validateEasBuildRecord(makeEasRecord(), {
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: 'eas-build-store-001',
        sourceCommit: VALID_COMMIT,
        expectedProject: '@other-org/other-app',
      }),
    /project mismatch/,
  );

  assert.throws(
    () =>
      validateEasBuildRecord(makeEasRecord({ gitCommitHash: 'b'.repeat(40) }), {
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: 'eas-build-store-001',
        sourceCommit: VALID_COMMIT,
      }),
    /gitCommitHash mismatch/,
  );

  assert.throws(
    () =>
      validateEasBuildRecord(makeEasRecord({ appVersion: '6.9.1' }), {
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: 'eas-build-store-001',
        sourceCommit: VALID_COMMIT,
      }),
    /appVersion mismatch/,
  );
});

test('archiveMobileBase extracts iOS IPA and Android AAB safely while excluding non-preserved Android resources', () =>
  withTempDir((tmpDir) => {
    const ipaPath = createZipFromFiles(tmpDir, path.join(tmpDir, 'app.ipa'), {
      'Payload/OneKeyWallet.app/main.jsbundle': 'ios-main-hbc',
      'Payload/OneKeyWallet.app/common.bundle': 'ios-common',
      'Payload/OneKeyWallet.app/background.bundle': 'ios-bg',
      'Payload/OneKeyWallet.app/segments/seg_1.seg.hbc': 'ios-seg-1',
      'Payload/OneKeyWallet.app/web-embed/index.html': '<html>ios</html>',
      'Payload/OneKeyWallet.app/assets/images/logo.png': 'png-bytes',
      'Payload/OneKeyWallet.app/OneKeyWallet': 'native-binary-ignored',
    });

    const iosDryRun = archiveMobileBase({
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-build-store-001',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122001',
      artifactPath: ipaPath,
      easBuildRecord: makeEasRecord(),
      dryRun: true,
    });
    assert.equal(iosDryRun.dryRun, true);
    assert.equal(iosDryRun.fileCount, 6);

    const aabPath = createZipFromFiles(tmpDir, path.join(tmpDir, 'app.aab'), {
      'base/assets/index.android.bundle': 'android-main-hbc',
      'base/assets/common.bundle': 'android-common',
      'base/assets/background.bundle': 'android-bg',
      'base/assets/web-embed/index.html': '<html>android</html>',
      'base/assets/assets/raw/keep.xml': '<resources/>',
      'base/assets/assets/raw/animation.gif': 'gif-bytes',
      'base/assets/assets/drawable-xhdpi/icon.png': 'png-bytes',
      'base/res/VT.gif': 'aapt-shortened-ignored',
    });

    let pushedMetadata;
    const androidPush = archiveMobileBase({
      platform: 'android',
      appVersion: '6.9.0',
      buildId: 'eas-android-store-001',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122001',
      artifactPath: aabPath,
      easBuildRecord: makeEasRecord({
        id: 'eas-android-store-001',
        platform: 'ANDROID',
        artifacts: { buildUrl: 'https://expo.dev/artifacts/eas/app.aab' },
      }),
      execFileSyncImpl: (cmd, args, opts) => {
        if (cmd === 'unzip') {
          return execFileSync(cmd, args, opts);
        }
        assert.equal(cmd, 'oras');
        if (args[0] === 'pull') {
          const err = new Error('not found');
          err.stderr = 'manifest unknown';
          throw err;
        }
        pushedMetadata = JSON.parse(
          fs.readFileSync(path.join(opts.cwd, 'base-metadata.json'), 'utf8'),
        );
        return `Digest: sha256:${'d'.repeat(64)}\n`;
      },
    });

    assert.equal(androidPush.pushed, true);
    assert.equal(androidPush.digest, `sha256:${'d'.repeat(64)}`);
    assert.deepEqual(Object.keys(pushedMetadata).toSorted(), [
      'background.bundle',
      'common.bundle',
      'main.jsbundle.hbc',
      'web-embed/index.html',
    ]);
    assert.equal(
      pushedMetadata['main.jsbundle.hbc'],
      crypto.createHash('sha256').update('android-main-hbc').digest('hex'),
    );
  }));

test('archiveDesktopBase hashes renderer output with SHA-512, excludes asar-excluded files, and rejects skip-GPG builds', () =>
  withTempDir((tmpDir) => {
    const rendererDir = path.join(tmpDir, 'build');
    fs.mkdirSync(path.join(rendererDir, 'static/bin'), { recursive: true });
    fs.mkdirSync(path.join(rendererDir, 'static/images/icons'), {
      recursive: true,
    });
    fs.writeFileSync(path.join(rendererDir, 'index.html'), '<html>ok</html>');
    fs.writeFileSync(path.join(rendererDir, 'main.js'), 'console.log(1);');
    fs.writeFileSync(path.join(rendererDir, 'main.js.map'), '{}');
    fs.writeFileSync(path.join(rendererDir, 'static/bin/helper'), 'bin');
    fs.writeFileSync(
      path.join(rendererDir, 'static/images/icons/icon.icns'),
      'icns',
    );

    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          sourceCommit: VALID_COMMIT,
          buildId: 'run-100',
          allowSkipGpg: true,
          dryRun: true,
        }),
      /ONEKEY_ALLOW_SKIP_GPG_VERIFICATION/,
    );

    let pushedMetadata;
    const result = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir,
      sourceCommit: VALID_COMMIT,
      buildId: 'run-100',
      buildNumber: '2026122001',
      execFileSyncImpl: (cmd, args, opts) => {
        assert.equal(cmd, 'oras');
        if (args[0] === 'pull') {
          const err = new Error('not found');
          err.stderr = 'manifest unknown';
          throw err;
        }
        pushedMetadata = JSON.parse(
          fs.readFileSync(path.join(opts.cwd, 'base-metadata.json'), 'utf8'),
        );
        return `Digest: sha256:${'e'.repeat(64)}\n`;
      },
    });

    assert.equal(result.pushed, true);
    assert.equal(result.digest, `sha256:${'e'.repeat(64)}`);
    assert.deepEqual(Object.keys(pushedMetadata).toSorted(), [
      'index.html',
      'main.js',
    ]);
    assert.equal(
      pushedMetadata['index.html'],
      crypto.createHash('sha512').update('<html>ok</html>').digest('hex'),
    );
  }));

test('workflow separation of privilege: hot-update workflows stay packages:read while release-ota-base-archive holds protected packages:write', () => {
  const nativeWf = YAML.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/release-native-bundle.yml'),
      'utf8',
    ),
  );
  const desktopWf = YAML.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/release-desktop-bundle.yml'),
      'utf8',
    ),
  );
  const archiveWf = YAML.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/release-ota-base-archive.yml'),
      'utf8',
    ),
  );

  assert.equal(nativeWf.permissions.packages, 'read');
  assert.equal(desktopWf.permissions.packages, 'read');
  for (const wf of [nativeWf, desktopWf]) {
    for (const job of Object.values(wf.jobs || {})) {
      assert.notEqual(job.permissions?.packages, 'write');
    }
  }

  assert.deepEqual(Object.keys(archiveWf.on), ['workflow_dispatch']);
  assert.equal(
    archiveWf.jobs['archive-base-dry-run'].permissions.packages,
    'read',
  );
  assert.equal(
    archiveWf.jobs['archive-mobile-dry-run'].permissions.packages,
    'read',
  );
  assert.match(
    String(archiveWf.jobs['archive-mobile-dry-run'].if),
    /github\.ref_protected/,
  );
  assert.equal(archiveWf.jobs['archive-base'].permissions.packages, 'write');
  const steps = archiveWf.jobs['archive-base'].steps;
  const easInstallIdx = steps.findIndex(
    (s) => s.name === 'Install locked EAS CLI',
  );
  const mobileArchiveIdx = steps.findIndex((s) =>
    String(s.name || '').includes('Archive mobile official OTA base'),
  );
  assert.ok(easInstallIdx >= 0 && mobileArchiveIdx > easInstallIdx);
  for (const step of steps.slice(0, mobileArchiveIdx)) {
    assert.doesNotMatch(YAML.stringify(step), /secrets\.EXPO_TOKEN/u);
  }
});
