/* cspell:words oras eocd */
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const YAML = require('yaml');

const {
  archiveDesktopBase,
  archiveMobileBase,
  checkApprovalStillCurrent,
  computeDesktopRendererPackageSha256,
  encodePaxPathRecord,
  extractMobileBaseMetadataFromArchive,
  resolveApprovalTargets,
  resolveCodeownersForPath,
  validateDesktopReleaseApprovalRecord,
  validateEasBuildRecord,
  verifyDesktopReleaseRun,
  verifyMobileApprovalProvenance,
  verifyReleaseApprovalProvenance,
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

    const aabSha256 = crypto
      .createHash('sha256')
      .update(fs.readFileSync(aabPath))
      .digest('hex');
    const aabApprovalPath = path.join(tmpDir, 'v6.9.0-android.json');
    fs.writeFileSync(
      aabApprovalPath,
      JSON.stringify({
        schemaVersion: 1,
        platform: 'android',
        appVersion: '6.9.0',
        buildId: 'eas-android-store-001',
        project: '@onekeyhq/onekey-wallet',
        sourceCommit: VALID_COMMIT,
        buildNumber: '2026122001',
        packageSha256: aabSha256,
        approvedBy: '@release-manager',
        approvedAt: '2026-12-21T00:00:00Z',
        storeReleaseRef: 'play-console://releases/6.9.0',
      }),
    );

    let pushedMetadata;
    const androidPush = archiveMobileBase({
      platform: 'android',
      appVersion: '6.9.0',
      buildId: 'eas-android-store-001',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122001',
      artifactPath: aabPath,
      approvalRecordPath: aabApprovalPath,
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
        if (args[0] === 'resolve' || args[0] === 'pull') {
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
    assert.equal(androidPush.manifestDigest, `sha256:${'d'.repeat(64)}`);
    assert.equal(
      androidPush.pinnedRecordPath,
      '.github/ota-base-manifests/v6.9.0-android.json',
    );
    assert.equal(
      androidPush.pinnedRecord.manifestDigest,
      `sha256:${'d'.repeat(64)}`,
    );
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
        if (args[0] === 'resolve' || args[0] === 'pull') {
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
    assert.equal(result.manifestDigest, `sha256:${'e'.repeat(64)}`);
    assert.equal(
      result.pinnedRecordPath,
      '.github/ota-base-manifests/v6.9.0-desktop.json',
    );
    assert.deepEqual(Object.keys(pushedMetadata).toSorted(), [
      'index.html',
      'main.js',
    ]);
    assert.equal(
      pushedMetadata['index.html'],
      crypto.createHash('sha512').update('<html>ok</html>').digest('hex'),
    );
  }));

test('workflow separation of privilege: only live archive-base grants GITHUB_TOKEN packages:write under ota-base-archive-publish, and hot-update workflows fetch trusted resolver + digest-pinned records strictly from x', () => {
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
  const orchestratorWf = YAML.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/release-app-bundles.yml'),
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
    assert.equal(
      wf.on?.workflow_dispatch?.inputs?.base_manifest_digest,
      undefined,
    );
    assert.equal(wf.on?.workflow_call?.inputs?.base_manifest_digest, undefined);
  }
  const orchestratorInputs = orchestratorWf.on?.workflow_dispatch?.inputs || {};
  assert.equal(orchestratorInputs.desktop_base_manifest_digest, undefined);
  assert.equal(orchestratorInputs.ios_base_manifest_digest, undefined);
  assert.equal(orchestratorInputs.android_base_manifest_digest, undefined);

  // Hot-update pull steps must fetch ota-base-bundle-oci.js from branch x into RUNNER_TEMP
  // (never executing development/scripts/ota-base-bundle-oci.js from inputs.checkout_ref),
  // read pinned manifests strictly from ref=x, and pass bash -n cleanly.
  const nativePullStep = nativeWf.jobs['release-native-bundle'].steps.find(
    (s) => s.name === 'Pull Official OTA Base Bundle',
  );
  const desktopPullStep = desktopWf.jobs['release-desktop-bundle'].steps.find(
    (s) => s.name === 'Pull Base Manifest and Generate Diff Bundle',
  );
  assert.ok(nativePullStep && desktopPullStep);
  for (const [label, step] of [
    ['release-native-bundle', nativePullStep],
    ['release-desktop-bundle', desktopPullStep],
  ]) {
    const script = String(step.run || '');
    assert.match(
      script,
      /gh api "repos\/\$\{GITHUB_REPOSITORY\}\/contents\/development\/scripts\/ota-base-bundle-oci\.js\?ref=x"/,
      `${label} must fetch trusted resolver script from branch x`,
    );
    assert.doesNotMatch(
      script,
      /node development\/scripts\/ota-base-bundle-oci\.js/,
      `${label} must never execute ota-base-bundle-oci.js from inputs.checkout_ref`,
    );
    assert.match(
      script,
      /node "\$RESOLVER_SCRIPT" pull-pinned/,
      `${label} must run pull-pinned from the fetched trusted resolver`,
    );
    assert.match(script, /--trusted-ref x/);
    assert.doesNotMatch(script, /base_manifest_digest/i);
    const syntax = spawnSync('bash', ['-n'], {
      input: script,
      encoding: 'utf8',
    });
    assert.equal(syntax.status, 0, `${label} bash -n failed: ${syntax.stderr}`);
    assert.equal(
      syntax.stderr,
      '',
      `${label} bash -n stderr: ${syntax.stderr}`,
    );
  }

  assert.deepEqual(Object.keys(archiveWf.on).toSorted(), [
    'push',
    'workflow_dispatch',
  ]);
  assert.deepEqual(archiveWf.on.push.branches, ['x', 'release/*']);
  assert.deepEqual(archiveWf.on.push.paths, [
    '.github/ota-base-approvals/v*.json',
  ]);
  assert.equal(
    archiveWf.on.workflow_run,
    undefined,
    'release-ota-base-archive.yml must never auto-trigger on release-desktop-all or daily-build workflow_run completion',
  );
  assert.equal(archiveWf.jobs['resolve-targets'].permissions.contents, 'read');
  assert.equal(archiveWf.jobs['resolve-targets'].environment, undefined);
  assert.doesNotMatch(
    YAML.stringify(archiveWf.jobs['resolve-targets']),
    /secrets\./u,
  );
  assert.equal(
    archiveWf.jobs['archive-base-dry-run'].permissions.packages,
    'read',
  );
  assert.equal(archiveWf.jobs['archive-base-dry-run'].environment, undefined);
  assert.equal(
    archiveWf.jobs['archive-mobile-dry-run'].permissions.packages,
    'read',
  );
  assert.equal(archiveWf.jobs['archive-mobile-dry-run'].environment, undefined);
  assert.match(
    String(archiveWf.jobs['archive-mobile-dry-run'].if),
    /github\.ref_protected/,
  );
  assert.equal(archiveWf.jobs['archive-base'].permissions.packages, 'write');
  assert.equal(
    archiveWf.jobs['archive-base'].environment,
    'ota-base-archive-publish',
  );
  assert.match(
    String(archiveWf.jobs['archive-base'].concurrency.group),
    /^ota-base-archive-live-\$\{\{ matrix\.platform \}\}-\$\{\{ matrix\.app_version \}\}$/,
  );
  assert.equal(
    archiveWf.jobs['archive-base'].concurrency['cancel-in-progress'],
    false,
  );
  assert.match(
    String(archiveWf.jobs['archive-base'].if),
    /refs\/heads\/x.*startsWith\(github\.ref,\s*'refs\/heads\/release\/'\)/,
  );
  const approvalCurrencyStep = archiveWf.jobs['archive-base'].steps.find(
    (s) => s.id === 'approval-currency',
  );
  const liveMobileStep = archiveWf.jobs['archive-base'].steps.find(
    (s) =>
      s.name ===
      'Archive mobile official OTA base from approved EAS production-store build',
  );
  const liveDesktopStep = archiveWf.jobs['archive-base'].steps.find(
    (s) =>
      s.name ===
      'Archive desktop official OTA base from verified release renderer',
  );
  assert.ok(approvalCurrencyStep && liveMobileStep && liveDesktopStep);
  assert.match(String(approvalCurrencyStep.run || ''), /--package-sha256/);
  for (const [label, step] of [
    ['approval-currency', approvalCurrencyStep],
    ['live-mobile', liveMobileStep],
    ['live-desktop', liveDesktopStep],
  ]) {
    const syntax = spawnSync('bash', ['-n'], {
      input: String(step.run || ''),
      encoding: 'utf8',
    });
    assert.equal(syntax.status, 0, `${label} bash -n failed: ${syntax.stderr}`);
  }
  for (const [label, step] of [
    ['live-mobile', liveMobileStep],
    ['live-desktop', liveDesktopStep],
  ]) {
    assert.match(
      String(step.env?.GH_TOKEN || ''),
      /^\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}$/,
      `${label} must expose GH_TOKEN for pre-push canonical approval check`,
    );
    assert.match(String(step.run || ''), /--repo "\$GITHUB_REPOSITORY"/);
    assert.match(String(step.run || ''), /--ref "\$GITHUB_REF"/);
  }
  assert.ok(archiveWf.jobs['reject-unprotected-ref']);
  assert.equal(
    archiveWf.jobs['reject-unprotected-ref'].permissions.contents,
    'read',
  );
  assert.equal(
    archiveWf.jobs['reject-unprotected-ref'].permissions.packages,
    undefined,
  );
  assert.match(
    String(archiveWf.jobs['reject-unprotected-ref'].if),
    /!github\.ref_protected/,
  );
  assert.doesNotMatch(
    YAML.stringify(archiveWf.jobs['reject-unprotected-ref']),
    /secrets\./u,
  );
  for (const [jobName, job] of Object.entries(archiveWf.jobs)) {
    if (jobName === 'archive-base') {
      assert.equal(job?.permissions?.packages, 'write');
    } else {
      assert.notEqual(
        job?.permissions?.packages,
        'write',
        `release-ota-base-archive.yml non-live job "${jobName}" must never grant GITHUB_TOKEN packages:write`,
      );
    }
  }
  assert.equal(
    archiveWf.jobs['archive-base'].permissions['pull-requests'],
    'read',
  );
  const ghcrLoginStep = archiveWf.jobs['archive-base'].steps.find(
    (s) => s.name === 'Log in to GHCR',
  );
  assert.ok(ghcrLoginStep, 'missing Log in to GHCR step in archive-base');
  const ghcrLoginYaml = YAML.stringify(ghcrLoginStep);
  assert.match(ghcrLoginYaml, /secrets\.GITHUB_TOKEN/);
  assert.doesNotMatch(ghcrLoginYaml, /OTA_BASE_GHCR_PUBLISH_TOKEN/);
  assert.doesNotMatch(ghcrLoginYaml, /OTA_BASE_GHCR_PUBLISH_USERNAME/);
  const pinPrAppStep = archiveWf.jobs['archive-base'].steps.find(
    (s) => s.id === 'pin-pr-app-token',
  );
  assert.ok(pinPrAppStep, 'missing pin-pr-app-token step in archive-base');
  assert.match(
    String(pinPrAppStep.uses),
    /^actions\/create-github-app-token@[0-9a-f]{40}$/,
  );
  assert.equal(pinPrAppStep.with['permission-contents'], 'write');
  assert.equal(pinPrAppStep.with['permission-pull-requests'], 'write');
  assert.match(
    String(pinPrAppStep.with['client-id']),
    /^\$\{\{ vars\.OTA_BASE_PIN_PR_APP_CLIENT_ID \}\}$/,
  );
  assert.match(
    String(pinPrAppStep.with['private-key']),
    /^\$\{\{ secrets\.OTA_BASE_PIN_PR_APP_PRIVATE_KEY \}\}$/,
  );
  const liveArchiveYaml = YAML.stringify(archiveWf.jobs['archive-base']);
  assert.match(
    liveArchiveYaml,
    /\.github\/ota-base-approvals\/v\$\{APP_VERSION\}-\$\{PLATFORM\}\.json/,
  );
  assert.match(
    liveArchiveYaml,
    /\.github\/ota-base-approvals\/v\$\{APP_VERSION\}-desktop\.json/,
  );
  assert.match(liveArchiveYaml, /git ls-files --error-unmatch/);
  assert.match(liveArchiveYaml, /check-approval-current/);
  assert.match(liveArchiveYaml, /verify-approval/);
  assert.match(liveArchiveYaml, /--require-approval-record/);
  assert.match(liveArchiveYaml, /ota-base-pin-pr\.js sync/);
  assert.match(liveArchiveYaml, /--approval-ref "\$GITHUB_REF"/);
  assert.match(liveArchiveYaml, /can_approve_pull_request_reviews=false/);
  assert.match(liveArchiveYaml, /pinnedRecordPath/);
  assert.match(liveArchiveYaml, /manifestDigest/);
  const desktopLiveStep = archiveWf.jobs['archive-base'].steps.find((s) =>
    String(s.name || '').includes('Archive desktop official OTA base'),
  );
  assert.ok(desktopLiveStep, 'missing desktop live archive step');
  assert.match(
    String(desktopLiveStep.run),
    /--approval-record-path "\$APPROVAL_RECORD_PATH"\s+--require-approval-record/,
    'all live desktop archival paths (push and manual workflow_dispatch) must require a matching approval record',
  );
  assert.doesNotMatch(liveArchiveYaml, /refs\/tags\/v\*/);
  assert.doesNotMatch(liveArchiveYaml, /dry-run will compute packageSha256/);
  assert.doesNotMatch(liveArchiveYaml, /--dry-run/);
  const mobileDryRunYaml = YAML.stringify(
    archiveWf.jobs['archive-mobile-dry-run'],
  );
  assert.match(mobileDryRunYaml, /--dry-run/);
  assert.match(mobileDryRunYaml, /--approval-record-path/);
  assert.doesNotMatch(mobileDryRunYaml, /--require-approval-record/);
  assert.doesNotMatch(mobileDryRunYaml, /refs\/tags\/v\*/);
  assert.match(
    String(
      archiveWf.on.workflow_dispatch.inputs.expected_eas_project.description,
    ),
    /fullName.*UUID/i,
  );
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

test('hot-update base pull steps ignore stale checkout_ref resolver and fall back with warning when branch x resolver cannot be fetched', () =>
  withTempDir((tmpDir) => {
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
    const nativePullStep = nativeWf.jobs['release-native-bundle'].steps.find(
      (s) => s.name === 'Pull Official OTA Base Bundle',
    );
    const desktopPullStep = desktopWf.jobs['release-desktop-bundle'].steps.find(
      (s) => s.name === 'Pull Base Manifest and Generate Diff Bundle',
    );
    assert.ok(nativePullStep && desktopPullStep);

    // Simulate an older checkout_ref workspace whose local ota-base-bundle-oci.js rejects --repo.
    const fakeWorkspace = path.join(tmpDir, 'old-checkout');
    fs.mkdirSync(path.join(fakeWorkspace, 'development/scripts'), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(fakeWorkspace, 'development/scripts/ota-base-bundle-oci.js'),
      'console.error("Unknown argument: --repo"); process.exit(1);\n',
      'utf8',
    );

    const realResolverB64 = fs
      .readFileSync(
        path.join(REPO_ROOT, 'development/scripts/ota-base-bundle-oci.js'),
      )
      .toString('base64');

    const fakeBin = path.join(tmpDir, 'bin');
    fs.mkdirSync(fakeBin, { recursive: true });
    // Case 1: gh serves the reviewed resolver from x, pinned manifest returns 404 -> succeeds cleanly with warning (never hits local stale script).
    const ghScriptPath = path.join(fakeBin, 'gh');
    fs.writeFileSync(
      ghScriptPath,
      [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'if [ "$MOCK_GH_FAIL_RESOLVER" = "1" ]; then',
        '  echo "gh: Not Found (HTTP 404)" >&2',
        '  exit 1',
        'fi',
        'case "$2" in',
        '  *"contents/development/scripts/ota-base-bundle-oci.js?ref=x")',
        `    printf '{"type":"file","path":"development/scripts/ota-base-bundle-oci.js","encoding":"base64","content":"%s"}\\n' "${realResolverB64}"`,
        '    ;;',
        '  *"contents/.github/ota-base-manifests/v6.9.0-"*".json?ref=x")',
        '    echo "gh: Not Found (HTTP 404)" >&2',
        '    exit 1',
        '    ;;',
        '  *)',
        '    echo "unexpected gh api $*" >&2',
        '    exit 1',
        '    ;;',
        'esac',
      ].join('\n'),
      { mode: 0o755 },
    );
    const orasScriptPath = path.join(fakeBin, 'oras');
    fs.writeFileSync(orasScriptPath, '#!/usr/bin/env bash\nexit 0\n', {
      mode: 0o755,
    });

    const runnerTemp = path.join(tmpDir, 'runner-temp');
    fs.mkdirSync(runnerTemp, { recursive: true });
    const githubEnv = path.join(tmpDir, 'github-env');
    fs.writeFileSync(githubEnv, '', 'utf8');

    for (const [label, step, platform] of [
      ['native-ios', nativePullStep, 'ios'],
      ['desktop', desktopPullStep, 'desktop'],
    ]) {
      const commonEnv = {
        ...process.env,
        PATH: `${fakeBin}:${process.env.PATH || ''}`,
        RUNNER_TEMP: runnerTemp,
        GITHUB_ENV: githubEnv,
        GITHUB_REPOSITORY: 'OneKeyHQ/app-monorepo',
        GITHUB_ACTOR: 'octocat',
        GH_TOKEN: 'dummy',
        GHCR_TOKEN: 'dummy',
        PLATFORM: platform,
        BUILD_APP_VERSION: '6.9.0',
        INSTALL_ORAS_OUTCOME: 'success',
        MOCK_GH_FAIL_RESOLVER: '0',
      };

      const okRun = spawnSync('bash', ['-c', String(step.run)], {
        cwd: fakeWorkspace,
        env: commonEnv,
        encoding: 'utf8',
      });
      assert.equal(okRun.status, 0, `${label}: ${okRun.stderr}`);
      assert.doesNotMatch(okRun.stderr, /Unknown argument: --repo/);
      assert.match(okRun.stdout, /missingRecord":true/);
      assert.match(
        okRun.stdout,
        /::warning::No valid CODEOWNERS-reviewed pinned base bundle/,
      );

      // Case 2: resolver fetch from x fails -> emits warning and exits 0 (full-only fallback).
      const failRun = spawnSync('bash', ['-c', String(step.run)], {
        cwd: fakeWorkspace,
        env: { ...commonEnv, MOCK_GH_FAIL_RESOLVER: '1' },
        encoding: 'utf8',
      });
      assert.equal(failRun.status, 0, `${label}: ${failRun.stderr}`);
      assert.match(
        failRun.stdout,
        /::warning::Failed to fetch trusted OTA base resolver script from branch x/,
      );
    }
  }));

test('validateEasBuildRecord rejects bare project slug in expectedProject and accepts @owner/slug or UUID', () => {
  const validRecord = {
    id: '11111111-1111-4111-8111-111111111111',
    platform: 'IOS',
    status: 'FINISHED',
    buildProfile: 'production-store',
    appVersion: '6.9.0',
    appBuildVersion: '2026122001',
    gitCommitHash: VALID_COMMIT,
    project: {
      id: '22222222-2222-4222-8222-222222222222',
      slug: 'OneKey-Wallet',
      fullName: '@onekeyhq/OneKey-Wallet',
    },
    artifacts: { buildUrl: 'https://expo.dev/artifacts/app.ipa' },
  };

  assert.throws(
    () =>
      validateEasBuildRecord(validRecord, {
        platform: 'ios',
        appVersion: '6.9.0',
        buildId: validRecord.id,
        sourceCommit: VALID_COMMIT,
        expectedProject: 'OneKey-Wallet',
      }),
    /owner-qualified fullName.*UUID/i,
  );

  const byUuid = validateEasBuildRecord(validRecord, {
    platform: 'ios',
    appVersion: '6.9.0',
    buildId: validRecord.id,
    sourceCommit: VALID_COMMIT,
    expectedProject: '22222222-2222-4222-8222-222222222222',
  });
  assert.equal(byUuid.project, '@onekeyhq/OneKey-Wallet');
});

test('verifyDesktopReleaseRun enforces protected branch, allows pinned ancestor commits, and binds renderer + provenance artifacts', () => {
  const repo = 'OneKeyHQ/app-monorepo';
  const dispatchHeadSha = '9'.repeat(40);
  const pinnedCommitSha = '1'.repeat(40);
  const rendererDigest = `sha256:${'a'.repeat(64)}`;
  const provDigest = `sha256:${'b'.repeat(64)}`;

  const makeMockGh =
    (overrides = {}) =>
    (cmd, args) => {
      assert.equal(cmd, 'gh');
      assert.equal(args[0], 'api');
      const endpoint = args[1];
      if (endpoint === `repos/${repo}/actions/runs/9001`) {
        return JSON.stringify({
          id: 9001,
          path: '.github/workflows/release-desktop-all.yml',
          conclusion: 'success',
          head_branch: 'release/6.9.0',
          head_sha: dispatchHeadSha,
          head_repository: { full_name: repo },
          ...overrides.run,
        });
      }
      if (endpoint.startsWith(`repos/${repo}/branches/`)) {
        return JSON.stringify({
          protected: true,
          commit: { sha: dispatchHeadSha },
          ...overrides.branch,
        });
      }
      if (endpoint.startsWith(`repos/${repo}/compare/`)) {
        if (
          overrides.branchCompare &&
          endpoint.includes(`${dispatchHeadSha}...`)
        ) {
          return JSON.stringify({
            status: 'ahead',
            ...overrides.branchCompare,
          });
        }
        return JSON.stringify({
          status: 'ahead',
          ...overrides.compare,
        });
      }
      if (endpoint.includes('/jobs')) {
        assert.match(endpoint, /filter=all/);
        return JSON.stringify({
          jobs: overrides.jobs || [
            {
              id: 7001,
              name: 'renderer / build-renderer (24.x)',
              run_attempt: 1,
              status: 'completed',
              conclusion: 'success',
            },
            {
              id: 7002,
              name: 'package-win (24.x)',
              run_attempt: 1,
              status: 'completed',
              conclusion: 'failure',
            },
            {
              id: 7003,
              name: 'package-win (24.x)',
              run_attempt: 2,
              status: 'completed',
              conclusion: 'success',
            },
          ],
        });
      }
      if (endpoint.startsWith(`repos/${repo}/deployments?`)) {
        return JSON.stringify(
          overrides.deployments || [
            {
              id: 8801,
              sha: dispatchHeadSha,
              ref: 'release/6.9.0',
              environment: 'windows-release-signing',
              creator: { login: 'github-actions[bot]' },
            },
          ],
        );
      }
      if (endpoint.includes('/deployments/8801/statuses')) {
        return JSON.stringify(
          overrides.deploymentStatuses || [
            {
              state: 'success',
              environment: 'windows-release-signing',
              creator: { login: 'github-actions[bot]' },
              log_url: `https://github.com/${repo}/actions/runs/9001/job/7003`,
            },
          ],
        );
      }
      if (endpoint.includes('/artifacts')) {
        return JSON.stringify({
          artifacts: overrides.artifacts || [
            {
              id: 501,
              name: `desktop-renderer-${pinnedCommitSha}`,
              expired: false,
              digest: rendererDigest,
              workflow_run: { id: 9001 },
            },
            {
              id: 502,
              name: `desktop-renderer-provenance-${pinnedCommitSha}`,
              expired: false,
              digest: provDigest,
              workflow_run: { id: 9001 },
            },
          ],
        });
      }
      throw new Error(`Unexpected gh api endpoint: ${endpoint}`);
    };

  // 1. Pinned upstream desktop build (head_sha ahead of sourceCommit) succeeds.
  const pinnedResult = verifyDesktopReleaseRun({
    runId: '9001',
    sourceCommit: pinnedCommitSha,
    repo,
    execFileSyncImpl: makeMockGh(),
  });
  assert.equal(pinnedResult.rendererArtifactId, 501);
  assert.equal(pinnedResult.rendererArtifactDigest, rendererDigest);
  assert.equal(pinnedResult.provenanceArtifactId, 502);
  assert.equal(pinnedResult.provenanceArtifactDigest, provDigest);

  // 2. Unprotected branch masquerading as a release tag (v6.9.0) is rejected.
  assert.throws(
    () =>
      verifyDesktopReleaseRun({
        runId: '9001',
        sourceCommit: pinnedCommitSha,
        repo,
        execFileSyncImpl: makeMockGh({
          run: { head_branch: 'v6.9.0' },
          branch: { protected: false },
        }),
      }),
    /not an approved protected desktop release branch/,
  );

  // 3. Unprotected release/* branch is rejected via branch API.
  assert.throws(
    () =>
      verifyDesktopReleaseRun({
        runId: '9001',
        sourceCommit: pinnedCommitSha,
        repo,
        execFileSyncImpl: makeMockGh({
          branch: { protected: false },
        }),
      }),
    /is not protected/,
  );

  // 4. Non-ancestor commit (diverged) is rejected.
  assert.throws(
    () =>
      verifyDesktopReleaseRun({
        runId: '9001',
        sourceCommit: pinnedCommitSha,
        repo,
        execFileSyncImpl: makeMockGh({
          compare: { status: 'diverged' },
        }),
      }),
    /does not contain source_commit/,
  );

  // 5. Missing build-renderer or package-win signing job is rejected, as is a later failed attempt.
  assert.throws(
    () =>
      verifyDesktopReleaseRun({
        runId: '9001',
        sourceCommit: pinnedCommitSha,
        repo,
        execFileSyncImpl: makeMockGh({
          jobs: [
            {
              id: 7001,
              name: 'renderer / build-renderer (24.x)',
              run_attempt: 1,
              status: 'completed',
              conclusion: 'success',
            },
          ],
        }),
      }),
    /package-win release signing job/,
  );

  assert.throws(
    () =>
      verifyDesktopReleaseRun({
        runId: '9001',
        sourceCommit: pinnedCommitSha,
        repo,
        execFileSyncImpl: makeMockGh({
          jobs: [
            {
              id: 7001,
              name: 'renderer / build-renderer (24.x)',
              run_attempt: 1,
              status: 'completed',
              conclusion: 'success',
            },
            {
              id: 7004,
              name: 'renderer / build-renderer (24.x)',
              run_attempt: 2,
              status: 'completed',
              conclusion: 'failure',
            },
            {
              id: 7003,
              name: 'package-win (24.x)',
              run_attempt: 2,
              status: 'completed',
              conclusion: 'success',
            },
          ],
        }),
      }),
    /build-renderer job/,
  );

  // 6. Tag-named run matching a protected branch whose head_sha is not on the branch tip is rejected.
  assert.throws(
    () =>
      verifyDesktopReleaseRun({
        runId: '9001',
        sourceCommit: pinnedCommitSha,
        repo,
        execFileSyncImpl: makeMockGh({
          branch: { protected: true, commit: { sha: '8'.repeat(40) } },
          branchCompare: { status: 'diverged' },
        }),
      }),
    /is not on protected branch/,
  );

  // 7. Run without a bound windows-release-signing deployment status for this run/job is rejected.
  assert.throws(
    () =>
      verifyDesktopReleaseRun({
        runId: '9001',
        sourceCommit: pinnedCommitSha,
        repo,
        execFileSyncImpl: makeMockGh({
          deploymentStatuses: [
            {
              state: 'success',
              environment: 'windows-release-signing',
              creator: { login: 'github-actions[bot]' },
              log_url: `https://github.com/${repo}/actions/runs/9999/job/7003`,
            },
          ],
        }),
      }),
    /windows-release-signing deployment approval record/,
  );
});

test('packWhitelistedBaseBundleTar handles >100-byte ASCII basenames via PAX header within 100-byte ustar field', () =>
  withTempDir((tmpDir) => {
    const rendererDir = path.join(tmpDir, 'renderer');
    fs.mkdirSync(path.join(rendererDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(rendererDir, 'index.html'), '<html>ok</html>');
    const longBasename = `${'x'.repeat(105)}.png`;
    assert.ok(Buffer.byteLength(longBasename, 'utf8') > 100);
    const payload = 'over-100-byte-basename-payload';
    fs.writeFileSync(path.join(rendererDir, 'assets', longBasename), payload);

    let capturedTarGz;
    const res = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir,
      sourceCommit: VALID_COMMIT,
      buildId: 'gh-run-pax-101',
      buildNumber: '1',
      execFileSyncImpl: (cmd, args, opts) => {
        assert.equal(cmd, 'oras');
        if (args[0] === 'resolve' || args[0] === 'pull') {
          const err = new Error('not found');
          err.stderr = 'manifest unknown';
          throw err;
        }
        capturedTarGz = fs.readFileSync(
          path.join(opts.cwd, 'base-bundle.tar.gz'),
        );
        return `Digest: sha256:${'f'.repeat(64)}\n`;
      },
    });
    assert.equal(res.pushed, true);
    assert.ok(capturedTarGz && capturedTarGz.length > 0);

    const tarPath = path.join(tmpDir, 'out.tar.gz');
    const extractDir = path.join(tmpDir, 'extracted');
    fs.writeFileSync(tarPath, capturedTarGz);
    fs.mkdirSync(extractDir, { recursive: true });
    execFileSync('tar', ['-xzf', tarPath, '-C', extractDir], {
      stdio: 'pipe',
    });
    assert.equal(
      fs.readFileSync(
        path.join(extractDir, 'build', 'assets', longBasename),
        'utf8',
      ),
      payload,
    );
  }));

test('build-desktop-renderer loads OTA provenance helper from workflow revision checkout rather than pinned source tree', () => {
  const wf = YAML.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/build-desktop-renderer.yml'),
      'utf8',
    ),
  );
  const steps = wf.jobs['build-renderer'].steps;
  const helperCheckout = steps.find(
    (s) => s.name === 'Checkout workflow OTA provenance helper',
  );
  const exportMeta = steps.find((s) => s.name === 'Export build metadata');
  assert.ok(helperCheckout);
  assert.match(String(helperCheckout.with.ref), /github\.sha/);
  assert.equal(helperCheckout.with.path, '.ota-workflow-scripts');
  assert.equal(helperCheckout.with['sparse-checkout'], 'development/scripts');
  assert.equal(helperCheckout.with['persist-credentials'], false);
  assert.match(
    String(exportMeta.run),
    /\.\/\.ota-workflow-scripts\/development\/scripts\/archive-ota-base-bundle/,
  );
  assert.match(String(exportMeta.run), /rm -rf \.ota-workflow-scripts/);
});

test('archiveDesktopBase verifies rendererPackageSha256 digest binding and rejects tag refs under requireProtectedProvenance', () =>
  withTempDir((tmpDir) => {
    const rendererDir = path.join(tmpDir, 'renderer');
    fs.mkdirSync(rendererDir, { recursive: true });
    fs.writeFileSync(path.join(rendererDir, 'index.html'), '<html>ok</html>');
    fs.writeFileSync(path.join(rendererDir, 'main.js'), 'console.log(1);');

    const digest = computeDesktopRendererPackageSha256(rendererDir);
    const provPath = path.join(tmpDir, 'prov.json');
    fs.writeFileSync(
      provPath,
      JSON.stringify({
        schemaVersion: 1,
        appVersion: '6.9.0',
        buildNumber: '1',
        sourceCommit: VALID_COMMIT,
        allowSkipGpg: false,
        ref: 'refs/heads/release/6.9.0',
        refProtected: true,
        rendererPackageSha256: digest,
      }),
    );

    const ok = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir,
      provenancePath: provPath,
      requireProtectedProvenance: true,
      sourceCommit: VALID_COMMIT,
      buildId: 'gh-run-9001',
      buildNumber: '1',
      dryRun: true,
    });
    assert.equal(ok.dryRun, true);

    // Tampered renderer fails digest binding check
    fs.writeFileSync(path.join(rendererDir, 'main.js'), 'console.log(2);');
    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          provenancePath: provPath,
          requireProtectedProvenance: true,
          sourceCommit: VALID_COMMIT,
          buildId: 'gh-run-9001',
          buildNumber: '1',
          dryRun: true,
        }),
      /renderer content digest mismatch/,
    );

    // Unapproved tag ref is rejected under requireProtectedProvenance
    const tagProvPath = path.join(tmpDir, 'prov-tag.json');
    fs.writeFileSync(
      tagProvPath,
      JSON.stringify({
        schemaVersion: 1,
        appVersion: '6.9.0',
        buildNumber: '1',
        sourceCommit: VALID_COMMIT,
        allowSkipGpg: false,
        ref: 'refs/tags/v6.9.0',
        refProtected: true,
      }),
    );
    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          provenancePath: tagProvPath,
          requireProtectedProvenance: true,
          sourceCommit: VALID_COMMIT,
          buildId: 'gh-run-9001',
          buildNumber: '1',
          dryRun: true,
        }),
      /not an approved protected release branch ref/,
    );
  }));

test('verifyDesktopReleaseRun projects compare status via --jq and paginates jobs, deployments, statuses, and artifacts across pages', () => {
  const repo = 'OneKeyHQ/app-monorepo';
  const branchTipSha = '3'.repeat(40);
  const runHeadSha = '2'.repeat(40);
  const sourceCommitSha = '1'.repeat(40);
  const rendererDigest = `sha256:${'c'.repeat(64)}`;
  const provDigest = `sha256:${'d'.repeat(64)}`;

  const compareJqCalls = [];
  const requestedEndpoints = [];

  const mockGh = (cmd, args) => {
    assert.equal(cmd, 'gh');
    assert.equal(args[0], 'api');
    const endpoint = args[1];
    requestedEndpoints.push(endpoint);
    const pageNum = Number(
      new URL(`https://api.github.com/${endpoint}`).searchParams.get('page') ||
        '1',
    );

    if (endpoint === `repos/${repo}/actions/runs/9002`) {
      return JSON.stringify({
        id: 9002,
        path: '.github/workflows/release-desktop-all.yml',
        conclusion: 'success',
        head_branch: 'release/6.9.0',
        head_sha: runHeadSha,
        head_repository: { full_name: repo },
      });
    }
    if (endpoint.startsWith(`repos/${repo}/branches/`)) {
      return JSON.stringify({
        protected: true,
        commit: { sha: branchTipSha },
      });
    }
    if (endpoint.startsWith(`repos/${repo}/compare/`)) {
      const jqIndex = args.indexOf('--jq');
      assert.ok(jqIndex > 1, `compare call must pass --jq: ${args.join(' ')}`);
      assert.equal(args[jqIndex + 1], '{status: .status}');
      compareJqCalls.push(endpoint);
      return JSON.stringify({ status: 'ahead' });
    }
    if (endpoint.includes('/actions/runs/9002/jobs?')) {
      assert.match(endpoint, /filter=all/);
      if (pageNum === 1) {
        const failedJobs = Array.from({ length: 100 }, (_, i) => ({
          id: 7000 + i,
          name: 'package-win (24.x)',
          run_attempt: i + 1,
          status: 'completed',
          conclusion: 'failure',
        }));
        return JSON.stringify({ total_count: 102, jobs: failedJobs });
      }
      if (pageNum === 2) {
        return JSON.stringify({
          total_count: 102,
          jobs: [
            {
              id: 7101,
              name: 'renderer / build-renderer (24.x)',
              run_attempt: 1,
              status: 'completed',
              conclusion: 'success',
            },
            {
              id: 7102,
              name: 'package-win (24.x)',
              run_attempt: 101,
              status: 'completed',
              conclusion: 'success',
            },
          ],
        });
      }
      throw new Error(`Unexpected jobs page requested: ${endpoint}`);
    }
    if (endpoint.startsWith(`repos/${repo}/deployments?`)) {
      if (pageNum === 1) {
        // 100 non-matching deployments (wrong branch ref)
        return JSON.stringify(
          Array.from({ length: 100 }, (_, i) => ({
            id: 8000 + i,
            sha: runHeadSha,
            ref: 'other-branch',
            environment: 'windows-release-signing',
            creator: { login: 'github-actions[bot]' },
          })),
        );
      }
      if (pageNum === 2) {
        // Page 2 has the matching deployment followed by 99 more (should stop early without page 3)
        return JSON.stringify([
          {
            id: 8902,
            sha: runHeadSha,
            ref: 'release/6.9.0',
            environment: 'windows-release-signing',
            creator: { login: 'github-actions[bot]' },
          },
          ...Array.from({ length: 99 }, (_, i) => ({
            id: 8903 + i,
            sha: runHeadSha,
            ref: 'other-branch',
            environment: 'windows-release-signing',
            creator: { login: 'github-actions[bot]' },
          })),
        ]);
      }
      throw new Error(`Unexpected deployments page requested: ${endpoint}`);
    }
    if (endpoint.includes('/deployments/8902/statuses?')) {
      if (pageNum === 1) {
        return JSON.stringify(
          Array.from({ length: 100 }, () => ({
            state: 'in_progress',
            environment: 'windows-release-signing',
            creator: { login: 'github-actions[bot]' },
            log_url: `https://github.com/${repo}/actions/runs/9002/job/7102`,
          })),
        );
      }
      if (pageNum === 2) {
        return JSON.stringify([
          {
            state: 'success',
            environment: 'windows-release-signing',
            creator: { login: 'github-actions[bot]' },
            log_url: `https://github.com/${repo}/actions/runs/9002/job/7102`,
          },
        ]);
      }
      throw new Error(`Unexpected statuses page requested: ${endpoint}`);
    }
    if (endpoint.includes('/actions/runs/9002/artifacts?')) {
      if (pageNum === 1) {
        return JSON.stringify({
          total_count: 102,
          artifacts: Array.from({ length: 100 }, (_, i) => ({
            id: 9000 + i,
            name: `unrelated-artifact-${i}`,
            expired: false,
            workflow_run: { id: 9002 },
          })),
        });
      }
      if (pageNum === 2) {
        return JSON.stringify({
          total_count: 102,
          artifacts: [
            {
              id: 511,
              name: `desktop-renderer-${sourceCommitSha}`,
              expired: false,
              digest: rendererDigest,
              workflow_run: { id: 9002 },
            },
            {
              id: 512,
              name: `desktop-renderer-provenance-${sourceCommitSha}`,
              expired: false,
              digest: provDigest,
              workflow_run: { id: 9002 },
            },
          ],
        });
      }
      throw new Error(`Unexpected artifacts page requested: ${endpoint}`);
    }
    throw new Error(`Unexpected gh api endpoint: ${endpoint}`);
  };

  const result = verifyDesktopReleaseRun({
    runId: '9002',
    sourceCommit: sourceCommitSha,
    repo,
    execFileSyncImpl: mockGh,
  });

  assert.deepEqual(compareJqCalls, [
    `repos/${repo}/compare/${runHeadSha}...${branchTipSha}`,
    `repos/${repo}/compare/${sourceCommitSha}...${runHeadSha}`,
  ]);
  assert.equal(result.approvedDeploymentId, 8902);
  assert.equal(result.rendererArtifactId, 511);
  assert.equal(result.provenanceArtifactId, 512);
  assert.ok(
    !requestedEndpoints.some(
      (e) => e.includes('deployments?') && e.includes('page=3'),
    ),
    'deployments pagination must stop early once approval is found',
  );
});

test('archiveMobileBase rejects live publication without a matching release approval record binding buildId, project, sourceCommit, and packageSha256', () =>
  withTempDir((tmpDir) => {
    const ipaPath = createZipFromFiles(
      tmpDir,
      path.join(tmpDir, 'OneKey.ipa'),
      {
        'Payload/OneKeyWallet.app/main.jsbundle': 'ios-main-hbc',
        'Payload/OneKeyWallet.app/common.bundle': 'ios-common',
        'Payload/OneKeyWallet.app/background.bundle': 'ios-bg',
      },
    );
    const actualSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(ipaPath))
      .digest('hex');
    const validApproval = {
      schemaVersion: 1,
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-build-store-001',
      project: '@onekeyhq/onekey-wallet',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122001',
      packageSha256: actualSha,
      approvedBy: '@release-manager',
      approvedAt: '2026-12-21T00:00:00Z',
      storeReleaseRef: 'appstoreconnect://releases/6.9.0',
    };

    let registryPushCalled = false;
    const mockExec = (cmd, args, opts) => {
      if (cmd === 'unzip') return execFileSync(cmd, args, opts);
      if (cmd === 'oras' && (args[0] === 'resolve' || args[0] === 'pull')) {
        const err = new Error('not found');
        err.stderr = 'manifest unknown';
        throw err;
      }
      if (cmd === 'oras' && args[0] === 'push') {
        registryPushCalled = true;
        return `Digest: sha256:${'e'.repeat(64)}\n`;
      }
      throw new Error(`Unexpected command: ${cmd} ${args.join(' ')}`);
    };

    // 1. Live archival without approval record fails closed before touching EAS/GHCR
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          buildNumber: '2026122001',
          artifactPath: ipaPath,
          easBuildRecord: makeEasRecord(),
          execFileSyncImpl: mockExec,
        }),
      /requires a verified release approval record/,
    );
    assert.equal(registryPushCalled, false);

    // 2. Wrong buildId rejected
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          artifactPath: ipaPath,
          approvalRecord: { ...validApproval, buildId: 'eas-other-build' },
          easBuildRecord: makeEasRecord(),
          execFileSyncImpl: mockExec,
        }),
      /approval buildId mismatch/,
    );

    // 3. Bare project slug or wrong project rejected
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          artifactPath: ipaPath,
          approvalRecord: { ...validApproval, project: 'onekey-wallet' },
          easBuildRecord: makeEasRecord(),
          execFileSyncImpl: mockExec,
        }),
      /must be owner-qualified/,
    );
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          artifactPath: ipaPath,
          approvalRecord: { ...validApproval, project: '@evil/onekey-wallet' },
          easBuildRecord: makeEasRecord(),
          execFileSyncImpl: mockExec,
        }),
      /approval project mismatch/,
    );

    // 4. Wrong sourceCommit rejected
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          artifactPath: ipaPath,
          approvalRecord: { ...validApproval, sourceCommit: 'f'.repeat(40) },
          easBuildRecord: makeEasRecord(),
          execFileSyncImpl: mockExec,
        }),
      /approval sourceCommit mismatch/,
    );

    // 5. Wrong packageSha256 (artifact digest tamper) rejected BEFORE registry push
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          artifactPath: ipaPath,
          approvalRecord: { ...validApproval, packageSha256: '0'.repeat(64) },
          easBuildRecord: makeEasRecord(),
          execFileSyncImpl: mockExec,
        }),
      /Mobile artifact digest mismatch/,
    );
    assert.equal(registryPushCalled, false);

    // 6. Symlinked approval file rejected
    const realFile = path.join(tmpDir, 'real-approval.json');
    const linkFile = path.join(tmpDir, 'link-approval.json');
    fs.writeFileSync(realFile, JSON.stringify(validApproval));
    fs.symlinkSync(realFile, linkFile);
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          artifactPath: ipaPath,
          approvalRecordPath: linkFile,
          easBuildRecord: makeEasRecord(),
          execFileSyncImpl: mockExec,
        }),
      /regular non-symlink file/,
    );

    // 7. Matching checked-in approval record succeeds and publishes
    const res = archiveMobileBase({
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-build-store-001',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122001',
      artifactPath: ipaPath,
      approvalRecordPath: realFile,
      easBuildRecord: makeEasRecord(),
      execFileSyncImpl: mockExec,
    });
    assert.equal(res.pushed, true);
    assert.equal(registryPushCalled, true);

    // 8. Cross-form project identifiers (@owner/slug in approval + UUID in expectedProject, or vice versa)
    // succeed when the same EAS build record owns both, and fail when the UUID belongs to a different project.
    const projectUuid = '640c3c38-d160-48c3-b4a3-40d4fc8aeb08';
    const easWithUuid = makeEasRecord({
      project: {
        id: projectUuid,
        slug: 'onekey-wallet',
        fullName: '@onekeyhq/onekey-wallet',
      },
    });
    const crossFormOk = archiveMobileBase({
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-build-store-001',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122001',
      expectedProject: projectUuid,
      artifactPath: ipaPath,
      approvalRecord: validApproval, // @onekeyhq/onekey-wallet
      easBuildRecord: easWithUuid,
      dryRun: true,
    });
    assert.equal(crossFormOk.dryRun, true);

    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-build-store-001',
          sourceCommit: VALID_COMMIT,
          buildNumber: '2026122001',
          expectedProject: '11111111-1111-1111-1111-111111111111',
          artifactPath: ipaPath,
          approvalRecord: validApproval,
          easBuildRecord: easWithUuid,
          dryRun: true,
        }),
      /EAS build eas-build-store-001 project mismatch/,
    );
  }));

test('verifyMobileApprovalProvenance verifies CODEOWNERS authority, rejects bypass/non-codeowner/tag/hotfix/self/stale/dismissed reviews, and enforces workflow ref/dry-run rules', () => {
  const repo = 'OneKeyHQ/app-monorepo';
  const approvalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
  const branchHeadSha = '4'.repeat(40);
  const approvalCommitSha = '3'.repeat(40);
  const prHeadSha = '2'.repeat(40);
  const sourceCommitSha = '1'.repeat(40);
  const baseApproval = {
    schemaVersion: 1,
    platform: 'ios',
    appVersion: '6.9.0',
    buildId: 'eas-ios-001',
    project: '@onekeyhq/onekey-wallet',
    sourceCommit: sourceCommitSha,
    packageSha256: 'a'.repeat(64),
    approvedBy: '@reviewer-alice',
    approvedAt: '2026-12-21T00:00:00Z',
    storeReleaseRef: 'appstoreconnect://releases/6.9.0',
  };
  const sampleCodeowners = [
    '* @OneKeyHQ/big-fe',
    '/.github/ @OneKeyHQ/big-fe-reviewer',
  ].join('\n');

  // Verify CODEOWNERS last-match-wins & wildcard resolution against real repo .github/CODEOWNERS
  const realCodeowners = fs.readFileSync(
    path.join(REPO_ROOT, '.github/CODEOWNERS'),
    'utf8',
  );
  const resolvedOwners = resolveCodeownersForPath(realCodeowners, approvalPath);
  assert.deepEqual(resolvedOwners.teamOwners, ['onekeyhq/big-fe-reviewer']);
  assert.equal(resolvedOwners.matchedPattern, '/.github/');

  const privateKeyOwners = resolveCodeownersForPath(
    realCodeowners,
    'packages/core/src/MyPrivateKeyHelper.ts',
  );
  assert.equal(privateKeyOwners.matchedPattern, '*PrivateKey*.ts');
  assert.deepEqual(privateKeyOwners.teamOwners, ['onekeyhq/big-fe-reviewer']);

  const nonMatchingPrivateKey = resolveCodeownersForPath(
    realCodeowners,
    'packages/core/src/MyPrivateKeyHelper.js',
  );
  assert.notEqual(nonMatchingPrivateKey.matchedPattern, '*PrivateKey*.ts');

  const makeMockGh =
    (overrides = {}) =>
    (cmd, args) => {
      assert.equal(cmd, 'gh');
      assert.equal(args[0], 'api');
      const endpoint = args[1];
      if (endpoint === 'graphql') {
        const defaultNodes = [
          {
            state: 'APPROVED',
            commit: { oid: prHeadSha },
            author: { __typename: 'User', login: 'reviewer-alice' },
            onBehalfOf: {
              nodes: [{ combinedSlug: 'OneKeyHQ/big-fe-reviewer' }],
            },
          },
        ];
        return JSON.stringify({
          data: {
            repository: {
              pullRequest: {
                reviewDecision:
                  overrides.reviewDecision !== undefined
                    ? overrides.reviewDecision
                    : 'APPROVED',
                reviews: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: overrides.reviews || defaultNodes,
                },
              },
            },
          },
        });
      }
      if (endpoint.startsWith(`repos/${repo}/branches/`)) {
        return JSON.stringify({
          protected: true,
          commit: { sha: branchHeadSha },
          ...overrides.branch,
        });
      }
      if (endpoint.startsWith(`repos/${repo}/compare/`)) {
        const jqIdx = args.indexOf('--jq');
        assert.ok(jqIdx > 1 && args[jqIdx + 1] === '{status: .status}');
        return JSON.stringify({
          status: 'ahead',
          ...overrides.compare,
        });
      }
      if (endpoint.startsWith(`repos/${repo}/commits?`)) {
        return JSON.stringify(
          overrides.commits || [{ sha: approvalCommitSha }],
        );
      }
      if (endpoint.includes(`/commits/${approvalCommitSha}/pulls`)) {
        return JSON.stringify(
          overrides.pulls || [
            {
              number: 15_400,
              merged_at: '2026-12-21T01:00:00Z',
              merge_commit_sha: approvalCommitSha,
              user: { login: 'author-bob', type: 'User' },
              head: { sha: prHeadSha },
              base: {
                ref: 'release/6.9.0',
                repo: { full_name: repo },
              },
            },
          ],
        );
      }
      if (endpoint.includes('/pulls/15400/files')) {
        return JSON.stringify(
          overrides.files || [{ filename: approvalPath, status: 'added' }],
        );
      }
      if (endpoint.startsWith(`repos/${repo}/contents/${approvalPath}?ref=`)) {
        const liveObj =
          overrides.liveApproval !== undefined
            ? overrides.liveApproval
            : baseApproval;
        return JSON.stringify({
          type: 'file',
          path: approvalPath,
          encoding: 'base64',
          content: Buffer.from(JSON.stringify(liveObj), 'utf8').toString(
            'base64',
          ),
        });
      }
      throw new Error(`Unexpected gh api endpoint: ${endpoint}`);
    };

  // 1. Valid merged PR with CODEOWNER onBehalfOf approval succeeds
  const ok = verifyMobileApprovalProvenance({
    repo,
    ref: 'refs/heads/release/6.9.0',
    headSha: approvalCommitSha,
    sourceCommit: sourceCommitSha,
    approvalRecordPath: approvalPath,
    approvalRecord: baseApproval,
    codeownersContent: sampleCodeowners,
    execFileSyncImpl: makeMockGh(),
  });
  assert.equal(ok.pullRequestNumber, 15_400);
  assert.deepEqual(ok.approvers, ['reviewer-alice']);
  assert.deepEqual(ok.codeOwnerAuthority, {
    type: 'onBehalfOf',
    owner: '@onekeyhq/big-fe-reviewer',
  });

  // 1a. Stale rerun where live protected branch tip replaced buildId A with B is REJECTED fail-closed
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/heads/release/6.9.0',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: baseApproval,
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: makeMockGh({
          liveApproval: { ...baseApproval, buildId: 'eas-ios-superseded-B' },
        }),
      }),
    /Superseded approval record/,
  );

  // 1b. Non-CODEOWNER human approver (e.g. merged via bypass, only @OneKeyHQ/big-fe) is REJECTED fail-closed
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/heads/release/6.9.0',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: baseApproval,
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: makeMockGh({
          reviews: [
            {
              state: 'APPROVED',
              commit: { oid: prHeadSha },
              author: { __typename: 'User', login: 'reviewer-alice' },
              onBehalfOf: { nodes: [{ combinedSlug: 'OneKeyHQ/big-fe' }] },
            },
          ],
        }),
      }),
    /lacks verified time-of-approval CODEOWNERS authority[\s\S]*@onekeyhq\/big-fe/,
  );

  // 1c. reviewDecision !== APPROVED (e.g. REVIEW_REQUIRED merged via admin bypass) is REJECTED
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/heads/release/6.9.0',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: baseApproval,
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: makeMockGh({ reviewDecision: 'REVIEW_REQUIRED' }),
      }),
    /reviewDecision "REVIEW_REQUIRED"/,
  );

  // 1d. Older/comment/dismissed review onBehalfOf MUST NOT carry over to final-head APPROVED review lacking onBehalfOf
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/heads/release/6.9.0',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: baseApproval,
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: makeMockGh({
          reviews: [
            {
              state: 'COMMENTED',
              commit: { oid: '8'.repeat(40) },
              author: { __typename: 'User', login: 'reviewer-alice' },
              onBehalfOf: {
                nodes: [{ combinedSlug: 'OneKeyHQ/big-fe-reviewer' }],
              },
            },
            {
              state: 'DISMISSED',
              commit: { oid: '8'.repeat(40) },
              author: { __typename: 'User', login: 'reviewer-alice' },
              onBehalfOf: {
                nodes: [{ combinedSlug: 'OneKeyHQ/big-fe-reviewer' }],
              },
            },
            {
              state: 'APPROVED',
              commit: { oid: prHeadSha },
              author: { __typename: 'User', login: 'reviewer-alice' },
              onBehalfOf: { nodes: [] },
            },
          ],
        }),
      }),
    /lacks verified time-of-approval CODEOWNERS authority/,
  );

  // 1e. Final-head APPROVED review lacking matching onBehalfOf MUST fail closed and NEVER
  //     fall back to current org team membership (which cannot prove authority at approval time)
  const prevTeamToken = process.env.GH_TEAM_READ_TOKEN;
  process.env.GH_TEAM_READ_TOKEN = 'should-not-be-used';
  try {
    assert.throws(
      () =>
        verifyMobileApprovalProvenance({
          repo,
          ref: 'refs/heads/release/6.9.0',
          headSha: approvalCommitSha,
          sourceCommit: sourceCommitSha,
          approvalRecordPath: approvalPath,
          approvalRecord: baseApproval,
          codeownersContent: sampleCodeowners,
          execFileSyncImpl: makeMockGh({
            reviews: [
              {
                state: 'APPROVED',
                commit: { oid: prHeadSha },
                author: { __typename: 'User', login: 'reviewer-alice' },
                onBehalfOf: { nodes: [] },
              },
            ],
          }),
        }),
      /lacks verified time-of-approval CODEOWNERS authority/,
    );
  } finally {
    if (prevTeamToken === undefined) {
      delete process.env.GH_TEAM_READ_TOKEN;
    } else {
      process.env.GH_TEAM_READ_TOKEN = prevTeamToken;
    }
  }

  // 1f. Direct @user CODEOWNERS match succeeds when the named approver approved the final PR head
  const okDirectUser = verifyMobileApprovalProvenance({
    repo,
    ref: 'refs/heads/release/6.9.0',
    headSha: approvalCommitSha,
    sourceCommit: sourceCommitSha,
    approvalRecordPath: approvalPath,
    approvalRecord: baseApproval,
    codeownersContent: '/.github/ @reviewer-alice\n',
    execFileSyncImpl: makeMockGh({
      reviews: [
        {
          state: 'APPROVED',
          commit: { oid: prHeadSha },
          author: { __typename: 'User', login: 'reviewer-alice' },
          onBehalfOf: { nodes: [] },
        },
      ],
    }),
  });
  assert.deepEqual(okDirectUser.codeOwnerAuthority, {
    type: 'user',
    owner: '@reviewer-alice',
  });

  // 2. Tag ref (refs/tags/v6.9.0) is rejected before any GitHub API call
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/tags/v6.9.0',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: baseApproval,
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: () => {
          throw new Error('should not call gh');
        },
      }),
    /never tags or hotfix\/\*/,
  );

  // 3. hotfix/* branch (lacks CODEOWNERS review enforcement) is rejected
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/heads/hotfix/6.9.1',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: baseApproval,
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: () => {
          throw new Error('should not call gh');
        },
      }),
    /never tags or hotfix\/\*/,
  );

  // 4. Direct push bypassing PR merge (no merged PR matching approvalCommitSha) is rejected
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/heads/release/6.9.0',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: baseApproval,
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: makeMockGh({ pulls: [] }),
      }),
    /was not merged via a pull request/,
  );

  // 5. Self-approval or bot approval or stale review or dismissed review is rejected
  for (const [label, reviews] of [
    [
      'self-approval',
      [
        {
          state: 'APPROVED',
          commit: { oid: prHeadSha },
          author: { __typename: 'User', login: 'author-bob' },
          onBehalfOf: {
            nodes: [{ combinedSlug: 'OneKeyHQ/big-fe-reviewer' }],
          },
        },
      ],
    ],
    [
      'bot-approval',
      [
        {
          state: 'APPROVED',
          commit: { oid: prHeadSha },
          author: { __typename: 'Bot', login: 'reviewer-alice' },
          onBehalfOf: {
            nodes: [{ combinedSlug: 'OneKeyHQ/big-fe-reviewer' }],
          },
        },
      ],
    ],
    [
      'stale-commit',
      [
        {
          state: 'APPROVED',
          commit: { oid: '9'.repeat(40) },
          author: { __typename: 'User', login: 'reviewer-alice' },
          onBehalfOf: {
            nodes: [{ combinedSlug: 'OneKeyHQ/big-fe-reviewer' }],
          },
        },
      ],
    ],
    [
      'dismissed-later',
      [
        {
          state: 'APPROVED',
          commit: { oid: prHeadSha },
          author: { __typename: 'User', login: 'reviewer-alice' },
          onBehalfOf: {
            nodes: [{ combinedSlug: 'OneKeyHQ/big-fe-reviewer' }],
          },
        },
        {
          state: 'DISMISSED',
          commit: { oid: prHeadSha },
          author: { __typename: 'User', login: 'reviewer-alice' },
          onBehalfOf: { nodes: [] },
        },
      ],
    ],
  ]) {
    assert.throws(
      () =>
        verifyMobileApprovalProvenance({
          repo,
          ref: 'refs/heads/release/6.9.0',
          headSha: approvalCommitSha,
          sourceCommit: sourceCommitSha,
          approvalRecordPath: approvalPath,
          approvalRecord: baseApproval,
          codeownersContent: sampleCodeowners,
          execFileSyncImpl: makeMockGh({ reviews }),
        }),
      /lacks a current non-stale APPROVED review/,
      `expected failure for ${label}`,
    );
  }

  // 6. approvedBy mismatch against actual PR approvers is rejected
  assert.throws(
    () =>
      verifyMobileApprovalProvenance({
        repo,
        ref: 'refs/heads/release/6.9.0',
        headSha: approvalCommitSha,
        sourceCommit: sourceCommitSha,
        approvalRecordPath: approvalPath,
        approvalRecord: { ...baseApproval, approvedBy: '@someone-else' },
        codeownersContent: sampleCodeowners,
        execFileSyncImpl: makeMockGh(),
      }),
    /did not independently approve PR #15400/,
  );

  // 7. Workflow YAML rules: live archival requires protected x/release/* branches (never tags) for ALL platforms;
  // dry-run trims EAS_BUILD_ID and rejects unreadable/invalid/empty-buildId approval records.
  const archiveWf = YAML.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, '.github/workflows/release-ota-base-archive.yml'),
      'utf8',
    ),
  );
  const liveSteps = archiveWf.jobs['archive-base'].steps;
  const refGuardStep = liveSteps.find((s) =>
    /Enforce protected release branch/.test(String(s.name || '')),
  );
  assert.ok(refGuardStep, 'missing protected release branch guard step');
  assert.doesNotMatch(
    String(refGuardStep.run),
    /refs\/tags\/v\*/,
    'live archival inside protected environment ota-base-archive-publish must never execute from unreviewed v* tags',
  );
  assert.match(
    String(refGuardStep.run),
    /refs\/heads\/x\|refs\/heads\/release\/\*/,
  );

  const dryRunSteps = archiveWf.jobs['archive-mobile-dry-run'].steps;
  const dryRunMobileStep = dryRunSteps.find((s) =>
    /Dry-run verify mobile official OTA base/.test(String(s.name || '')),
  );
  assert.ok(dryRunMobileStep, 'missing dry-run mobile step');
  assert.match(
    String(dryRunMobileStep.run),
    /requestedBuildId.*trim\(\)/s,
    'dry-run must trim pasted EAS_BUILD_ID before comparing against record buildId',
  );
  assert.match(
    String(dryRunMobileStep.run),
    /missing a valid non-empty buildId/,
    'dry-run must fail closed when a checked-in approval record is corrupt or missing buildId',
  );

  // 8. All bash run blocks in release-ota-base-archive.yml must pass bash -n, and both
  //    desktop download steps must have column-0 NODE heredoc terminators and read all 4 fields cleanly.
  const desktopStepJobs = ['archive-base-dry-run', 'archive-base'];
  for (const [jobName, job] of Object.entries(archiveWf.jobs || {})) {
    for (const step of job.steps || []) {
      if (typeof step.run === 'string') {
        const syntaxCheck = spawnSync('bash', ['-n'], {
          input: step.run,
          encoding: 'utf8',
        });
        assert.equal(
          syntaxCheck.status,
          0,
          `bash -n failed for ${jobName} / ${step.name}: ${syntaxCheck.stderr}`,
        );
        assert.equal(
          syntaxCheck.stderr,
          '',
          `unexpected bash -n warning for ${jobName} / ${step.name}: ${syntaxCheck.stderr}`,
        );
      }
    }
  }

  for (const jobName of desktopStepJobs) {
    const step = archiveWf.jobs[jobName].steps.find((s) =>
      /Verify and download approved desktop release renderer artifact/.test(
        String(s.name || ''),
      ),
    );
    assert.ok(step, `missing desktop download step in ${jobName}`);
    const script = String(step.run);
    assert.match(
      script,
      /^NODE$/m,
      `${jobName} desktop heredoc terminator NODE must be at column 0 after YAML indentation removal`,
    );
    const readBlockMatch = script.match(
      /^read -r RENDERER_ARTIFACT_ID RENDERER_DIGEST PROV_ARTIFACT_ID PROV_DIGEST < <\([\s\S]*?^\)$/m,
    );
    assert.ok(
      readBlockMatch,
      `missing desktop artifact read block in ${jobName}`,
    );

    const mockCases = [
      {
        payload: {
          rendererArtifactId: 501,
          rendererArtifactDigest: 'sha256:aaa111',
          provenanceArtifactId: 502,
          provenanceArtifactDigest: 'sha256:bbb222',
        },
        expected: '501|sha256:aaa111|502|sha256:bbb222\n',
      },
      {
        payload: {
          rendererArtifactId: 601,
          rendererArtifactDigest: '',
          provenanceArtifactId: 602,
          provenanceArtifactDigest: null,
        },
        expected: '601|-|602|-\n',
      },
    ];
    for (const tc of mockCases) {
      const testScript = [
        'set -euo pipefail',
        readBlockMatch[0],
        'printf "%s|%s|%s|%s\\n" "$RENDERER_ARTIFACT_ID" "$RENDERER_DIGEST" "$PROV_ARTIFACT_ID" "$PROV_DIGEST"',
      ].join('\n');
      const res = spawnSync('bash', ['-c', testScript], {
        env: { ...process.env, VERIFIED_JSON: JSON.stringify(tc.payload) },
        encoding: 'utf8',
      });
      assert.equal(
        res.status,
        0,
        `${jobName} desktop read block failed: ${res.stderr}`,
      );
      assert.equal(
        res.stderr,
        '',
        `${jobName} desktop read block emitted stderr: ${res.stderr}`,
      );
      assert.equal(res.stdout, tc.expected);
    }
  }
});

test('desktop approval records and resolveApprovalTargets validate all 3 platforms, bind rendererPackageSha256, and reject malformed or mismatched records', () =>
  withTempDir((tmpDir) => {
    const approvalsDir = path.join(tmpDir, '.github/ota-base-approvals');
    fs.mkdirSync(approvalsDir, { recursive: true });
    fs.writeFileSync(path.join(approvalsDir, 'README.md'), '# docs\n', 'utf8');

    const rendererDir = path.join(tmpDir, 'desktop-renderer');
    fs.mkdirSync(rendererDir, { recursive: true });
    fs.writeFileSync(path.join(rendererDir, 'index.html'), '<html>690</html>');
    const rendererSha = computeDesktopRendererPackageSha256(rendererDir);

    const iosRecord = {
      schemaVersion: 1,
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-ios-store-1',
      project: '@onekeyhq/onekey-wallet',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122201',
      packageSha256: '1'.repeat(64),
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      storeReleaseRef: 'appstoreconnect://releases/6.9.0',
    };
    const androidRecord = {
      ...iosRecord,
      platform: 'android',
      buildId: 'eas-android-store-1',
      storeReleaseRef: 'play-console://releases/6.9.0',
    };
    const desktopRecord = {
      schemaVersion: 1,
      platform: 'desktop',
      appVersion: '6.9.0',
      desktopReleaseRunId: '987654321',
      sourceCommit: VALID_COMMIT,
      buildNumber: '2026122201',
      rendererPackageSha256: rendererSha,
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      releaseRef:
        'https://github.com/OneKeyHQ/app-monorepo/releases/tag/v6.9.0',
    };

    fs.writeFileSync(
      path.join(approvalsDir, 'v6.9.0-ios.json'),
      JSON.stringify(iosRecord),
    );
    fs.writeFileSync(
      path.join(approvalsDir, 'v6.9.0-android.json'),
      JSON.stringify(androidRecord),
    );
    const desktopApprovalPath = path.join(approvalsDir, 'v6.9.0-desktop.json');
    fs.writeFileSync(desktopApprovalPath, JSON.stringify(desktopRecord));

    // 1. Multi-platform push resolves all 3 targets deterministically and ignores README.md.
    const targets = resolveApprovalTargets({
      repoRoot: tmpDir,
      files: [
        '.github/ota-base-approvals/README.md',
        '.github/ota-base-approvals/v6.9.0-ios.json',
        '.github/ota-base-approvals/v6.9.0-desktop.json',
        '.github/ota-base-approvals/v6.9.0-android.json',
      ],
    });
    assert.deepEqual(
      targets.map((t) => `${t.app_version}:${t.platform}`),
      ['6.9.0:android', '6.9.0:desktop', '6.9.0:ios'],
    );
    assert.equal(targets[1].desktop_release_run_id, '987654321');
    assert.equal(targets[2].eas_build_id, 'eas-ios-store-1');

    // 2. archiveDesktopBase enforces requireApprovalRecord and rendererPackageSha256 match.
    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          sourceCommit: VALID_COMMIT,
          buildId: 'gh-run-987654321',
          requireApprovalRecord: true,
          dryRun: true,
        }),
      /requires a verified release approval record/,
    );
    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          sourceCommit: VALID_COMMIT,
          buildId: 'gh-run-987654321',
          approvalRecord: { ...desktopRecord, desktopReleaseRunId: '111111' },
          requireApprovalRecord: true,
          dryRun: true,
        }),
      /desktopReleaseRunId mismatch/,
    );
    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          sourceCommit: VALID_COMMIT,
          buildId: 'gh-run-987654321',
          approvalRecord: {
            ...desktopRecord,
            rendererPackageSha256: '0'.repeat(64),
          },
          requireApprovalRecord: true,
          dryRun: true,
        }),
      /digest mismatch against approval record/,
    );

    const desktopOk = archiveDesktopBase({
      appVersion: '6.9.0',
      rendererDir,
      sourceCommit: VALID_COMMIT,
      buildId: 'gh-run-987654321',
      // Intentionally omit optional buildNumber to verify it inherits from verifiedApproval.buildNumber.
      approvalRecordPath: desktopApprovalPath,
      requireApprovalRecord: true,
      dryRun: true,
    });
    assert.equal(desktopOk.dryRun, true);
    assert.equal(
      desktopOk.buildNumber,
      '2026122201',
      'desktop archive must inherit buildNumber from reviewed approval record when optional input is blank',
    );
    assert.equal(
      validateDesktopReleaseApprovalRecord(desktopRecord, {
        appVersion: '6.9.0',
        runId: 'gh-run-987654321',
        sourceCommit: VALID_COMMIT,
      }).desktopReleaseRunId,
      '987654321',
    );
    assert.equal(typeof verifyReleaseApprovalProvenance, 'function');

    // 3. Filename/payload mismatch fails closed in resolveApprovalTargets.
    fs.writeFileSync(
      path.join(approvalsDir, 'v6.9.1-desktop.json'),
      JSON.stringify(desktopRecord),
    );
    assert.throws(
      () =>
        resolveApprovalTargets({
          repoRoot: tmpDir,
          files: ['.github/ota-base-approvals/v6.9.1-desktop.json'],
        }),
      /appVersion mismatch/,
    );
  }));

test('release-ota-base-archive resolve-targets YAML script resolves 3-platform merge commits, fails loudly when shallow PUSH_BEFORE fetch fails, and skips historical approvals on newly created release branch', () =>
  withTempDir((tmpDir) => {
    const archiveWf = YAML.parse(
      fs.readFileSync(
        path.join(REPO_ROOT, '.github/workflows/release-ota-base-archive.yml'),
        'utf8',
      ),
    );
    const resolveStep = archiveWf.jobs['resolve-targets'].steps.find(
      (s) => s.id === 'resolve',
    );
    assert.ok(resolveStep, 'missing resolve step in resolve-targets');

    const originDir = path.join(tmpDir, 'origin.git');
    execFileSync('git', ['init', '--bare', '-b', 'x', originDir], {
      stdio: 'pipe',
    });

    const workDir = path.join(tmpDir, 'work');
    fs.mkdirSync(workDir, { recursive: true });
    const gitIn = (dir, args) =>
      execFileSync('git', args, {
        cwd: dir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();

    gitIn(workDir, ['init', '-b', 'x']);
    gitIn(workDir, ['config', 'user.name', 'Test']);
    gitIn(workDir, ['config', 'user.email', 'test@example.com']);
    gitIn(workDir, ['remote', 'add', 'origin', originDir]);

    // Copy needed scripts into the simulated repo so the extracted YAML step runs verbatim.
    fs.mkdirSync(path.join(workDir, 'development/scripts'), {
      recursive: true,
    });
    for (const scriptName of [
      'archive-ota-base-bundle.js',
      'ota-base-bundle-oci.js',
      'ota-hermes-optimize.js',
      'generate-ota-diff-bundle.js',
      'bsdiff.js',
    ]) {
      fs.copyFileSync(
        path.join(REPO_ROOT, 'development/scripts', scriptName),
        path.join(workDir, 'development/scripts', scriptName),
      );
    }
    fs.mkdirSync(path.join(workDir, '.github/ota-base-approvals'), {
      recursive: true,
    });
    // Historical approval already on x (6.8.0) must NOT be re-triggered on new release branch!
    const historical680 = {
      schemaVersion: 1,
      platform: 'desktop',
      appVersion: '6.8.0',
      desktopReleaseRunId: '888888',
      sourceCommit: VALID_COMMIT,
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-01T00:00:00Z',
      releaseRef:
        'https://github.com/OneKeyHQ/app-monorepo/releases/tag/v6.8.0',
    };
    fs.writeFileSync(
      path.join(workDir, '.github/ota-base-approvals/v6.8.0-desktop.json'),
      JSON.stringify(historical680),
    );
    gitIn(workDir, ['add', '.']);
    gitIn(workDir, [
      'commit',
      '-m',
      'chore: initial base with historical 6.8.0',
    ]);
    const beforeSha = gitIn(workDir, ['rev-parse', 'HEAD']);
    gitIn(workDir, ['push', 'origin', 'x']);

    // Create a PR branch adding all 3 platforms for 6.9.0, then merge with --no-ff (true merge commit).
    gitIn(workDir, ['checkout', '-b', 'pr/approve-690']);
    const ios690 = {
      schemaVersion: 1,
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-ios-690',
      project: '@onekeyhq/onekey-wallet',
      sourceCommit: VALID_COMMIT,
      packageSha256: '1'.repeat(64),
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      storeReleaseRef: 'appstoreconnect://releases/6.9.0',
    };
    const android690 = {
      ...ios690,
      platform: 'android',
      buildId: 'eas-android-690',
      storeReleaseRef: 'play-console://releases/6.9.0',
    };
    const desktop690 = {
      schemaVersion: 1,
      platform: 'desktop',
      appVersion: '6.9.0',
      desktopReleaseRunId: '999999',
      sourceCommit: VALID_COMMIT,
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      releaseRef:
        'https://github.com/OneKeyHQ/app-monorepo/releases/tag/v6.9.0',
    };
    fs.writeFileSync(
      path.join(workDir, '.github/ota-base-approvals/v6.9.0-ios.json'),
      JSON.stringify(ios690),
    );
    fs.writeFileSync(
      path.join(workDir, '.github/ota-base-approvals/v6.9.0-android.json'),
      JSON.stringify(android690),
    );
    fs.writeFileSync(
      path.join(workDir, '.github/ota-base-approvals/v6.9.0-desktop.json'),
      JSON.stringify(desktop690),
    );
    gitIn(workDir, ['add', '.']);
    gitIn(workDir, ['commit', '-m', 'chore: add 6.9.0 approvals']);
    gitIn(workDir, ['checkout', 'x']);
    gitIn(workDir, [
      'merge',
      '--no-ff',
      'pr/approve-690',
      '-m',
      'Merge pull request #16000',
    ]);
    const mergeSha = gitIn(workDir, ['rev-parse', 'HEAD']);
    gitIn(workDir, ['push', 'origin', 'x']);

    // Shallow clone at depth=1 (matching actions/checkout fetch-depth: 1).
    const shallowDir = path.join(tmpDir, 'shallow');
    execFileSync(
      'git',
      [
        'clone',
        '--depth=1',
        '--branch',
        'x',
        `file://${originDir}`,
        shallowDir,
      ],
      { stdio: 'pipe' },
    );

    const runResolve = (cwd, envOverrides) => {
      const ghOutput = path.join(
        tmpDir,
        `gh-out-${Math.random().toString(16).slice(2)}`,
      );
      fs.writeFileSync(ghOutput, '', 'utf8');
      const res = spawnSync('bash', ['-c', String(resolveStep.run)], {
        cwd,
        env: {
          ...process.env,
          GITHUB_OUTPUT: ghOutput,
          EVENT_NAME: 'push',
          GITHUB_REF: 'refs/heads/x',
          PUSH_BEFORE: beforeSha,
          PUSH_AFTER: mergeSha,
          ...envOverrides,
        },
        encoding: 'utf8',
      });
      const outText = fs.readFileSync(ghOutput, 'utf8');
      return { ...res, outText };
    };

    // 1. Shallow clone with reachable origin fetches PUSH_BEFORE and resolves ALL 3 platforms (never 0!).
    const okShallow = runResolve(shallowDir, {});
    assert.equal(okShallow.status, 0, okShallow.stderr);
    assert.match(okShallow.outText, /has_targets=true/);
    const heredocMatch = okShallow.outText.match(
      /targets<<OTA_TARGETS_EOF\n([\s\S]*?)\nOTA_TARGETS_EOF/,
    );
    assert.ok(
      heredocMatch,
      `resolve-targets must emit multiline-safe heredoc output, got:\n${okShallow.outText}`,
    );
    const parsedTargets = JSON.parse(heredocMatch[1]);
    assert.deepEqual(
      parsedTargets.map((t) => `${t.app_version}:${t.platform}`),
      ['6.9.0:android', '6.9.0:desktop', '6.9.0:ios'],
    );

    // 2. Shallow clone where PUSH_BEFORE cannot be fetched MUST FAIL LOUDLY (exit != 0, never silently 0 targets!).
    const brokenShallow = path.join(tmpDir, 'shallow-broken');
    execFileSync(
      'git',
      [
        'clone',
        '--depth=1',
        '--branch',
        'x',
        `file://${originDir}`,
        brokenShallow,
      ],
      { stdio: 'pipe' },
    );
    gitIn(brokenShallow, [
      'remote',
      'set-url',
      'origin',
      '/nonexistent/origin.git',
    ]);
    const failShallow = runResolve(brokenShallow, {});
    assert.notEqual(failShallow.status, 0);
    assert.match(
      failShallow.stdout + failShallow.stderr,
      /Failed to fetch push base commit/,
    );

    // 3. Brand-new release/6.9.0 branch created from x (PUSH_BEFORE = 0000...) must NOT re-trigger historical approvals!
    gitIn(workDir, ['checkout', '-b', 'release/6.9.0', 'x']);
    gitIn(workDir, ['push', 'origin', 'release/6.9.0']);
    const newBranchShallow = path.join(tmpDir, 'shallow-new-branch');
    execFileSync(
      'git',
      [
        'clone',
        '--depth=1',
        '--branch',
        'release/6.9.0',
        `file://${originDir}`,
        newBranchShallow,
      ],
      { stdio: 'pipe' },
    );
    const newBranchRes = runResolve(newBranchShallow, {
      GITHUB_REF: 'refs/heads/release/6.9.0',
      PUSH_BEFORE: '0'.repeat(40),
      PUSH_AFTER: mergeSha,
    });
    assert.equal(newBranchRes.status, 0, newBranchRes.stderr);
    assert.match(newBranchRes.outText, /has_targets=false/);
    assert.match(newBranchRes.outText, /targets=\[\]/);

    // 4. Renamed approval record (draft -> v6.9.1-ios.json via git mv, status R) MUST still be discovered!
    gitIn(workDir, ['checkout', 'x']);
    const draftIos691 = {
      ...ios690,
      appVersion: '6.9.1',
      buildId: 'eas-ios-691',
      storeReleaseRef: 'appstoreconnect://releases/6.9.1',
    };
    fs.writeFileSync(
      path.join(workDir, '.github/ota-base-approvals/draft-6.9.1-ios.json'),
      JSON.stringify(draftIos691),
    );
    gitIn(workDir, ['add', '.github/ota-base-approvals/draft-6.9.1-ios.json']);
    gitIn(workDir, ['commit', '-m', 'chore: add draft approval file']);
    const beforeRenameSha = gitIn(workDir, ['rev-parse', 'HEAD']);
    gitIn(workDir, [
      'mv',
      '.github/ota-base-approvals/draft-6.9.1-ios.json',
      '.github/ota-base-approvals/v6.9.1-ios.json',
    ]);
    gitIn(workDir, [
      'commit',
      '-m',
      'chore: promote draft approval to v6.9.1-ios.json',
    ]);
    const afterRenameSha = gitIn(workDir, ['rev-parse', 'HEAD']);
    gitIn(workDir, ['push', 'origin', 'x']);

    const renameShallow = path.join(tmpDir, 'shallow-rename');
    execFileSync(
      'git',
      [
        'clone',
        '--depth=1',
        '--branch',
        'x',
        `file://${originDir}`,
        renameShallow,
      ],
      { stdio: 'pipe' },
    );
    const renameRes = runResolve(renameShallow, {
      GITHUB_REF: 'refs/heads/x',
      PUSH_BEFORE: beforeRenameSha,
      PUSH_AFTER: afterRenameSha,
    });
    assert.equal(renameRes.status, 0, renameRes.stderr);
    assert.match(renameRes.outText, /has_targets=true/);
    const renameHeredoc = renameRes.outText.match(
      /targets<<OTA_TARGETS_EOF\n([\s\S]*?)\nOTA_TARGETS_EOF/,
    );
    assert.ok(renameHeredoc, 'renamed approval must emit targets heredoc');
    assert.deepEqual(
      JSON.parse(renameHeredoc[1]).map((t) => `${t.app_version}:${t.platform}`),
      ['6.9.1:ios'],
      'git mv draft -> v6.9.1-ios.json must be discovered via --no-renames',
    );
  }));

test('checkApprovalStillCurrent detects current, superseded, and deleted approval records on live protected branch', () => {
  const repo = 'OneKeyHQ/app-monorepo';
  const branchSha = '9'.repeat(40);
  const approvalPath = '.github/ota-base-approvals/v6.9.0-desktop.json';

  const makeMockGh = (fileObj) => (_cmd, args) => {
    const endpoint = args[1];
    if (endpoint === `repos/${repo}/branches/x`) {
      return JSON.stringify({ protected: true, commit: { sha: branchSha } });
    }
    if (
      endpoint === `repos/${repo}/contents/${approvalPath}?ref=${branchSha}`
    ) {
      if (!fileObj) {
        const err = new Error('gh: Not Found (HTTP 404)');
        err.stderr = 'gh: Not Found (HTTP 404)';
        throw err;
      }
      return JSON.stringify({
        type: 'file',
        encoding: 'base64',
        content: Buffer.from(JSON.stringify(fileObj), 'utf8').toString(
          'base64',
        ),
      });
    }
    throw new Error(`Unexpected endpoint: ${endpoint}`);
  };

  const liveB = {
    schemaVersion: 1,
    platform: 'desktop',
    appVersion: '6.9.0',
    desktopReleaseRunId: '20002',
    sourceCommit: VALID_COMMIT,
    approvedBy: '@reviewer-alice',
    approvedAt: '2026-12-22T01:00:00Z',
    releaseRef: 'https://github.com/OneKeyHQ/app-monorepo/releases/tag/v6.9.0',
  };

  const okB = checkApprovalStillCurrent({
    repo,
    ref: 'refs/heads/x',
    approvalRecordPath: approvalPath,
    expectedRunId: '20002',
    expectedSourceCommit: VALID_COMMIT,
    execFileSyncImpl: makeMockGh(liveB),
  });
  assert.equal(okB.current, true);
  assert.equal(okB.superseded, false);

  const staleA = checkApprovalStillCurrent({
    repo,
    ref: 'refs/heads/x',
    approvalRecordPath: approvalPath,
    expectedRunId: '10001',
    expectedSourceCommit: VALID_COMMIT,
    execFileSyncImpl: makeMockGh(liveB),
  });
  assert.equal(staleA.current, false);
  assert.equal(staleA.superseded, true);
  assert.match(staleA.reason, /10001 -> 20002/);

  const deleted = checkApprovalStillCurrent({
    repo,
    ref: 'refs/heads/x',
    approvalRecordPath: approvalPath,
    expectedRunId: '20002',
    expectedSourceCommit: VALID_COMMIT,
    execFileSyncImpl: makeMockGh(null),
  });
  assert.equal(deleted.current, false);
  assert.equal(deleted.superseded, true);
  assert.equal(deleted.deleted, true);

  // Cross-branch canonical x precedence:
  // If release/6.9.0 still approves 10001 while canonical x already approves 20002,
  // checkApprovalStillCurrent on release/6.9.0 MUST report superseded (conflictBranch: 'x').
  const liveA = { ...liveB, desktopReleaseRunId: '10001' };
  const releaseSha = '7'.repeat(40);
  const makeCrossBranchGh =
    (xFileObj, xPathCommits = []) =>
    (_cmd, args) => {
      const endpoint = args[1];
      if (endpoint === `repos/${repo}/branches/release%2F6.9.0`) {
        return JSON.stringify({ protected: true, commit: { sha: releaseSha } });
      }
      if (endpoint === `repos/${repo}/branches/x`) {
        return JSON.stringify({ protected: true, commit: { sha: branchSha } });
      }
      if (
        endpoint === `repos/${repo}/contents/${approvalPath}?ref=${releaseSha}`
      ) {
        return JSON.stringify({
          type: 'file',
          encoding: 'base64',
          content: Buffer.from(JSON.stringify(liveA), 'utf8').toString(
            'base64',
          ),
        });
      }
      if (
        endpoint === `repos/${repo}/contents/${approvalPath}?ref=${branchSha}`
      ) {
        if (!xFileObj) {
          const err = new Error('gh: Not Found (HTTP 404)');
          err.stderr = 'gh: Not Found (HTTP 404)';
          throw err;
        }
        return JSON.stringify({
          type: 'file',
          encoding: 'base64',
          content: Buffer.from(JSON.stringify(xFileObj), 'utf8').toString(
            'base64',
          ),
        });
      }
      if (
        endpoint ===
        `repos/${repo}/commits?sha=${branchSha}&path=${encodeURIComponent(approvalPath)}&per_page=1`
      ) {
        return JSON.stringify(xPathCommits);
      }
      throw new Error(`Unexpected endpoint: ${endpoint}`);
    };

  const crossConflict = checkApprovalStillCurrent({
    repo,
    ref: 'refs/heads/release/6.9.0',
    approvalRecordPath: approvalPath,
    expectedRunId: '10001',
    expectedSourceCommit: VALID_COMMIT,
    execFileSyncImpl: makeCrossBranchGh(liveB),
  });
  assert.equal(crossConflict.current, false);
  assert.equal(crossConflict.superseded, true);
  assert.equal(crossConflict.conflictBranch, 'x');
  assert.match(crossConflict.reason, /canonical branch "x".*10001 -> 20002/);

  // When canonical x has NEVER had the approval file (404 + empty commit history), release/6.9.0 stays current.
  const crossNoXFile = checkApprovalStillCurrent({
    repo,
    ref: 'refs/heads/release/6.9.0',
    approvalRecordPath: approvalPath,
    expectedRunId: '10001',
    expectedSourceCommit: VALID_COMMIT,
    execFileSyncImpl: makeCrossBranchGh(null, []),
  });
  assert.equal(crossNoXFile.current, true);

  // When canonical x previously had the approval file and DELETED/REVOKED it (404 + commit history on x),
  // release/6.9.0 MUST be blocked so revoked approvals cannot be published from a stale release branch!
  const crossRevokedOnX = checkApprovalStillCurrent({
    repo,
    ref: 'refs/heads/release/6.9.0',
    approvalRecordPath: approvalPath,
    expectedRunId: '10001',
    expectedSourceCommit: VALID_COMMIT,
    execFileSyncImpl: makeCrossBranchGh(null, [{ sha: '6'.repeat(40) }]),
  });
  assert.equal(crossRevokedOnX.current, false);
  assert.equal(crossRevokedOnX.superseded, true);
  assert.equal(crossRevokedOnX.deleted, true);
  assert.equal(crossRevokedOnX.conflictBranch, 'x');
  assert.match(
    crossRevokedOnX.reason,
    /deleted\/revoked on canonical branch "x"/,
  );
});

test('live mobile/desktop archival and tip verify-approval enforce canonical x artifact digest before pushing to GHCR', () =>
  withTempDir((tmpDir) => {
    const repo = 'OneKeyHQ/app-monorepo';
    const releaseSha = '7'.repeat(40);
    const xSha = '8'.repeat(40);

    // 1. Mobile IPA: release/6.9.0 approves oldSha (matching downloaded IPA), while canonical x
    //    corrected packageSha256 for the exact same buildId + sourceCommit -> MUST reject BEFORE oras push!
    const ipaPath = path.join(tmpDir, 'app.ipa');
    const ipaStage = path.join(tmpDir, 'ipa-stage');
    fs.mkdirSync(path.join(ipaStage, 'Payload/OneKey.app'), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(ipaStage, 'Payload/OneKey.app/main.jsbundle'),
      'mobile-main-bundle-bytes',
    );
    execFileSync('zip', ['-qr', ipaPath, 'Payload'], { cwd: ipaStage });
    const actualIpaSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(ipaPath))
      .digest('hex');
    const correctedIpaSha = 'f'.repeat(64);
    assert.notEqual(actualIpaSha, correctedIpaSha);

    const mobileApprovalPath = '.github/ota-base-approvals/v6.9.0-ios.json';
    const releaseMobileApproval = {
      schemaVersion: 1,
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-ios-digest-001',
      project: '@onekeyhq/onekey-wallet',
      sourceCommit: VALID_COMMIT,
      packageSha256: actualIpaSha,
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      storeReleaseRef: 'appstoreconnect://releases/6.9.0',
    };
    const xMobileApproval = {
      ...releaseMobileApproval,
      packageSha256: correctedIpaSha,
    };

    const mobileOrasCalls = [];
    const mobileMockExec = (cmd, args, opts) => {
      if (cmd === 'oras') {
        mobileOrasCalls.push(args);
        throw new Error(
          'oras MUST NOT be invoked when canonical digest differs',
        );
      }
      if (cmd === 'gh' && args[0] === 'api') {
        const endpoint = args[1];
        if (endpoint === `repos/${repo}/branches/release%2F6.9.0`) {
          return JSON.stringify({
            protected: true,
            commit: { sha: releaseSha },
          });
        }
        if (endpoint === `repos/${repo}/branches/x`) {
          return JSON.stringify({ protected: true, commit: { sha: xSha } });
        }
        if (
          endpoint ===
          `repos/${repo}/contents/${mobileApprovalPath}?ref=${releaseSha}`
        ) {
          return JSON.stringify({
            type: 'file',
            encoding: 'base64',
            content: Buffer.from(
              JSON.stringify(releaseMobileApproval),
              'utf8',
            ).toString('base64'),
          });
        }
        if (
          endpoint ===
          `repos/${repo}/contents/${mobileApprovalPath}?ref=${xSha}`
        ) {
          return JSON.stringify({
            type: 'file',
            encoding: 'base64',
            content: Buffer.from(
              JSON.stringify(xMobileApproval),
              'utf8',
            ).toString('base64'),
          });
        }
        throw new Error(`Unexpected gh endpoint: ${endpoint}`);
      }
      return execFileSync(cmd, args, opts);
    };

    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'ios',
          appVersion: '6.9.0',
          buildId: 'eas-ios-digest-001',
          sourceCommit: VALID_COMMIT,
          expectedProject: '@onekeyhq/onekey-wallet',
          artifactPath: ipaPath,
          approvalRecord: releaseMobileApproval,
          approvalRecordPath: mobileApprovalPath,
          requireApprovalRecord: true,
          easBuildRecord: {
            id: 'eas-ios-digest-001',
            platform: 'IOS',
            status: 'FINISHED',
            appVersion: '6.9.0',
            appBuildVersion: '101',
            buildProfile: 'production-store',
            gitCommitHash: VALID_COMMIT,
            project: { fullName: '@onekeyhq/onekey-wallet' },
            artifacts: { buildUrl: 'https://expo.dev/mock.ipa' },
          },
          repo,
          ref: 'refs/heads/release/6.9.0',
          dryRun: false,
          execFileSyncImpl: mobileMockExec,
        }),
      /Refusing GHCR OTA base upload.*canonical branch "x".*packageSha256/,
    );
    assert.equal(
      mobileOrasCalls.length,
      0,
      'mobile GHCR push must never run when canonical x corrected packageSha256',
    );

    // 1b. verifyMobileApprovalProvenance running at exact tip of release/6.9.0
    //     (headSha === branchHeadSha) MUST also reject canonical x digest conflict!
    assert.throws(
      () =>
        verifyMobileApprovalProvenance({
          repo,
          ref: 'refs/heads/release/6.9.0',
          headSha: releaseSha,
          sourceCommit: VALID_COMMIT,
          approvalRecordPath: mobileApprovalPath,
          approvalRecord: releaseMobileApproval,
          codeownersContent: '/.github/ @OneKeyHQ/big-fe-reviewer\n',
          execFileSyncImpl: (cmd, args) => {
            if (cmd === 'gh' && args[0] === 'api') {
              const endpoint = args[1];
              if (
                endpoint === `repos/${repo}/branches/release%2F6.9.0` ||
                endpoint === `repos/${repo}/branches/x` ||
                endpoint.startsWith(`repos/${repo}/contents/`)
              ) {
                return mobileMockExec(cmd, args);
              }
            }
            throw new Error(`Unexpected call: ${cmd} ${args.join(' ')}`);
          },
        }),
      /Superseded approval record:.*canonical branch "x".*packageSha256/,
    );

    // 2. Desktop renderer: release/6.9.0 approval omits rendererPackageSha256 while canonical x
    //    pins a DIFFERENT rendererPackageSha256 for the same runId + sourceCommit -> MUST reject BEFORE oras push!
    const rendererDir = path.join(tmpDir, 'desktop-renderer');
    fs.mkdirSync(rendererDir, { recursive: true });
    fs.writeFileSync(path.join(rendererDir, 'index.html'), '<html>ok</html>');
    const desktopApprovalPath =
      '.github/ota-base-approvals/v6.9.0-desktop.json';
    const releaseDesktopApproval = {
      schemaVersion: 1,
      platform: 'desktop',
      appVersion: '6.9.0',
      desktopReleaseRunId: '777888',
      sourceCommit: VALID_COMMIT,
      approvedBy: '@reviewer-alice',
      approvedAt: '2026-12-22T00:00:00Z',
      releaseRef:
        'https://github.com/OneKeyHQ/app-monorepo/releases/tag/v6.9.0',
    };
    const xDesktopApproval = {
      ...releaseDesktopApproval,
      rendererPackageSha256: 'e'.repeat(64),
    };
    const desktopOrasCalls = [];
    const desktopMockExec = (cmd, args) => {
      if (cmd === 'oras') {
        desktopOrasCalls.push(args);
        throw new Error(
          'oras MUST NOT be invoked when canonical digest differs',
        );
      }
      if (cmd === 'gh' && args[0] === 'api') {
        const endpoint = args[1];
        if (endpoint === `repos/${repo}/branches/release%2F6.9.0`) {
          return JSON.stringify({
            protected: true,
            commit: { sha: releaseSha },
          });
        }
        if (endpoint === `repos/${repo}/branches/x`) {
          return JSON.stringify({ protected: true, commit: { sha: xSha } });
        }
        if (
          endpoint ===
          `repos/${repo}/contents/${desktopApprovalPath}?ref=${releaseSha}`
        ) {
          return JSON.stringify({
            type: 'file',
            encoding: 'base64',
            content: Buffer.from(
              JSON.stringify(releaseDesktopApproval),
              'utf8',
            ).toString('base64'),
          });
        }
        if (
          endpoint ===
          `repos/${repo}/contents/${desktopApprovalPath}?ref=${xSha}`
        ) {
          return JSON.stringify({
            type: 'file',
            encoding: 'base64',
            content: Buffer.from(
              JSON.stringify(xDesktopApproval),
              'utf8',
            ).toString('base64'),
          });
        }
      }
      throw new Error(`Unexpected call: ${cmd} ${args.join(' ')}`);
    };

    assert.throws(
      () =>
        archiveDesktopBase({
          appVersion: '6.9.0',
          rendererDir,
          sourceCommit: VALID_COMMIT,
          buildId: 'gh-run-777888',
          approvalRecord: releaseDesktopApproval,
          approvalRecordPath: desktopApprovalPath,
          requireApprovalRecord: true,
          repo,
          ref: 'refs/heads/release/6.9.0',
          dryRun: false,
          execFileSyncImpl: desktopMockExec,
        }),
      /Refusing GHCR OTA base upload.*canonical branch "x".*rendererPackageSha256/,
    );
    assert.equal(
      desktopOrasCalls.length,
      0,
      'desktop GHCR push must never run when canonical x specifies a different rendererPackageSha256',
    );
  }));

function buildStoredZip(entries) {
  const zlibMod = require('node:zlib');
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, data, mode = 0o10_0644 } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const crc = zlibMod.crc32(dataBuf) >>> 0;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04_03_4b_50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x08_00, 6);
    lfh.writeUInt16LE(0, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(dataBuf.length, 18);
    lfh.writeUInt32LE(dataBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    localParts.push(lfh, nameBuf, dataBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02_01_4b_50, 0);
    cd.writeUInt16LE(0x03_1e, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x08_00, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(dataBuf.length, 20);
    cd.writeUInt32LE(dataBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE((mode << 16) >>> 0, 38);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lfh.length + nameBuf.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06_05_4b_50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('archive-ota-base-bundle security hardening: blocks .android-res traversal, PAX newline injection, GITHUB_REPO_RE injection, unzip wildcard/flag injection, and bounds curl downloads', () =>
  withTempDir((tmpDir) => {
    // 1. encodePaxPathRecord rejects newlines, CR, NUL, and empty string
    for (const badPath of [
      '',
      'safe.txt\n20 linkpath=/etc/passwd',
      'safe\r.txt',
      'safe\0.txt',
    ]) {
      assert.throws(
        () => encodePaxPathRecord(badPath),
        /Invalid PAX path record/,
      );
    }

    // 2. GITHUB_REPO_RE rejects query/fragment/traversal across all 3 functions
    for (const badRepo of [
      'OneKeyHQ/app-monorepo?ref=evil',
      'OneKeyHQ/app-monorepo#frag',
      '../evil',
      'OneKeyHQ/..',
    ]) {
      assert.throws(
        () =>
          checkApprovalStillCurrent({
            repo: badRepo,
            ref: 'refs/heads/x',
            approvalRecordPath: '.github/ota-base-approvals/v6.9.0-ios.json',
            execFileSyncImpl: () => {
              throw new Error('must not call gh');
            },
          }),
        /Invalid GitHub repository/,
      );
      assert.throws(
        () =>
          verifyMobileApprovalProvenance({
            repo: badRepo,
            ref: 'refs/heads/x',
            headSha: VALID_COMMIT,
            sourceCommit: VALID_COMMIT,
            approvalRecordPath: '.github/ota-base-approvals/v6.9.0-ios.json',
            execFileSyncImpl: () => {
              throw new Error('must not call gh');
            },
          }),
        /Invalid GitHub repository/,
      );
      assert.throws(
        () =>
          verifyDesktopReleaseRun({
            runId: '12345',
            sourceCommit: VALID_COMMIT,
            repo: badRepo,
            execFileSyncImpl: () => {
              throw new Error('must not call gh');
            },
          }),
        /Invalid GitHub repository/,
      );
    }

    // 3. .android-res path traversal inside crafted AAB is rejected before any write
    const evilAabPath = path.join(tmpDir, 'evil-traversal.aab');
    fs.writeFileSync(
      evilAabPath,
      buildStoredZip([
        { name: 'base/assets/index.android.bundle', data: 'android-main' },
        { name: 'base/res/drawable-nodpi/../../escaped.png', data: 'pwn-png' },
      ]),
    );
    assert.throws(
      () =>
        archiveMobileBase({
          platform: 'android',
          appVersion: '6.9.0',
          buildId: 'eas-android-trav',
          sourceCommit: VALID_COMMIT,
          artifactPath: evilAabPath,
          easBuildRecord: makeEasRecord({
            id: 'eas-android-trav',
            platform: 'ANDROID',
          }),
          dryRun: true,
        }),
      /path traversal|unsafe path/i,
    );

    // 4. iOS IPA with wildcard/flag entry names extracts exact bytes without glob/flag injection,
    //    and ignores backslash/traversal entries
    const wildcardIpaPath = path.join(tmpDir, 'wildcard.ipa');
    fs.writeFileSync(
      wildcardIpaPath,
      buildStoredZip([
        { name: 'Payload/OneKey.app/main.jsbundle', data: 'main-hbc' },
        { name: 'Payload/OneKey.app/assets/icon*.png', data: 'STAR-ONLY' },
        { name: 'Payload/OneKey.app/assets/icon1.png', data: 'ONE-ONLY' },
        { name: 'Payload/OneKey.app/assets/-x', data: 'DASH-X' },
        {
          name: 'Payload/OneKey.app/assets/a\\..\\evil.png',
          data: 'BACKSLASH-IGNORED',
        },
      ]),
    );
    const stageDir = path.join(tmpDir, 'stage-ios');
    fs.mkdirSync(stageDir, { recursive: true });
    const meta = extractMobileBaseMetadataFromArchive({
      platform: 'ios',
      archivePath: wildcardIpaPath,
      stageBundleDir: stageDir,
    });
    assert.equal(
      meta['assets/assets/icon*.png'],
      crypto.createHash('sha256').update('STAR-ONLY').digest('hex'),
    );
    assert.equal(
      meta['assets/assets/-x'],
      crypto.createHash('sha256').update('DASH-X').digest('hex'),
    );
    assert.equal('assets/assets/a\\..\\evil.png' in meta, false);

    // 4b. Symlink entry inside IPA is rejected fail-closed
    const symlinkIpaPath = path.join(tmpDir, 'symlink.ipa');
    fs.writeFileSync(
      symlinkIpaPath,
      buildStoredZip([
        {
          name: 'Payload/OneKey.app/main.jsbundle',
          data: '/etc/passwd',
          mode: 0o12_0777,
        },
      ]),
    );
    assert.throws(
      () =>
        extractMobileBaseMetadataFromArchive({
          platform: 'ios',
          archivePath: symlinkIpaPath,
        }),
      /Refusing symbolic link ZIP entry/,
    );

    // 5. curl EAS download enforces --connect-timeout, --max-time, and --max-filesize
    const validIpaPath = createZipFromFiles(
      tmpDir,
      path.join(tmpDir, 'dl.ipa'),
      {
        'Payload/OneKeyWallet.app/main.jsbundle': 'ios-main-hbc',
      },
    );
    let capturedCurlArgs = null;
    archiveMobileBase({
      platform: 'ios',
      appVersion: '6.9.0',
      buildId: 'eas-build-store-001',
      sourceCommit: VALID_COMMIT,
      easBuildRecord: makeEasRecord(),
      dryRun: true,
      execFileSyncImpl: (cmd, args) => {
        assert.equal(cmd, 'curl');
        capturedCurlArgs = args;
        const outIdx = args.indexOf('--output');
        fs.copyFileSync(validIpaPath, args[outIdx + 1]);
        return '';
      },
    });
    assert.ok(capturedCurlArgs.includes('--connect-timeout'));
    assert.ok(capturedCurlArgs.includes('--max-time'));
    assert.ok(capturedCurlArgs.includes('--max-filesize'));
  }));
