const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const YAML = require('yaml');

const ROOT = path.resolve(__dirname, '../..');
const SIGNING_INPUTS = [
  'ASC_API_KEY',
  'CREDENTIALS_JSON',
  'DIST_CERT_P12',
  'ADHOC_PROFILE',
  'ADHOC_SERVICE_EXTENSION_PROFILE',
  'ADHOC_APP_CLIP_PROFILE',
  'ADHOC_MARKET_WIDGET_PROFILE',
  'ADHOC_LIVE_ACTIVITY_PROFILE',
  'APPSTORE_PROFILE',
  'APPSTORE_SERVICE_EXTENSION_PROFILE',
  'APPSTORE_APP_CLIP_PROFILE',
  'APPSTORE_MARKET_WIDGET_PROFILE',
  'APPSTORE_LIVE_ACTIVITY_PROFILE',
];
const SIGNING_FILES = [
  'AscApiKey.p8',
  'credentials.json',
  'ios/certs/dist.p12',
  'ios/certs/profile.mobileprovision',
  'ios/certs/serviceextension-profile.mobileprovision',
  'ios/certs/appclip-profile.mobileprovision',
  'ios/certs/market-widget-profile.mobileprovision',
  'ios/certs/liveactivity-profile.mobileprovision',
];

function runRelease(t, platform, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-mobile-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = path.join(root, '.github/scripts/mobile-release.sh');
  const cli = path.join(
    root,
    '.github/tools/eas-cli/node_modules/eas-cli/bin/run',
  );
  const mobile = path.join(root, 'apps/mobile');
  for (const dir of [path.dirname(script), path.dirname(cli), mobile])
    fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, '.github/scripts/mobile-release.sh'), script);
  const helper = 'development/scripts/eas-project.js';
  fs.mkdirSync(path.dirname(path.join(root, helper)), { recursive: true });
  fs.copyFileSync(path.join(ROOT, helper), path.join(root, helper));
  fs.writeFileSync(
    cli,
    `
    const fs = require('node:fs');
    const files = ${JSON.stringify(SIGNING_FILES)};
    const inputs = ${JSON.stringify(SIGNING_INPUTS)};
    const profileArg = process.argv.find(arg => arg.startsWith('--profile='));
    const profile = profileArg ? profileArg.slice('--profile='.length) : '';
    const record = {
      args: process.argv.slice(2),
      expoTokenPresent: Boolean(process.env.EXPO_TOKEN),
      signingInputs: inputs.filter(name => process.env[name]),
      files: Object.fromEntries(files.filter(name => fs.existsSync(name)).map(name => [name, {
        text: fs.readFileSync(name, 'utf8'), mode: fs.statSync(name).mode & 0o777,
      }])),
    };
    fs.appendFileSync(process.env.RECORD, JSON.stringify(record) + '\\n');
    if (process.env.EMIT_EAS_JSON === 'true' && process.env.FAIL_EAS !== 'true') {
      process.stdout.write(JSON.stringify([{
        id: 'eas-build-' + profile,
        ...(profile === 'production'
          ? { project: { fullName: '@onekeyhq/onekey-wallet', slug: 'onekey-wallet' } }
          : { app: { id: '640c3c38-d160-48c3-b4a3-40d4fc8aeb08', ownerAccount: { name: 'onekeyhq' }, slug: 'onekey-wallet' } }),
      }]) + '\\n');
    }
    process.exitCode = process.env.FAIL_EAS === 'true' ? 17 : 0;
  `,
  );
  const env = {
    ...process.env,
    PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
    RECORD: path.join(root, 'calls.jsonl'),
    EXPO_TOKEN: 'fixture-expo-token',
    IS_WORKFLOW_RUN: 'false',
    ENABLE_STARTUP_PROFILE: 'false',
    ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'false',
    WORKFLOW_BUILD_NUMBER: '',
    FAIL_EAS: 'false',
  };
  for (const name of SIGNING_INPUTS)
    env[name] = Buffer.from(`fixture-${name}`).toString('base64');
  env.CREDENTIALS_JSON = Buffer.from(
    JSON.stringify({
      ios: {
        OneKeyWallet: {
          distributionCertificate: {
            path: 'ios/certs/dist.p12',
            password: 'fixture-password',
          },
        },
      },
    }),
  ).toString('base64');
  const result = spawnSync('bash', [script, platform], {
    cwd: root,
    env: { ...env, ...overrides },
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.ifError(result.error);
  const calls = fs.existsSync(env.RECORD)
    ? fs
        .readFileSync(env.RECORD, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    : [];
  for (const name of SIGNING_FILES)
    assert.equal(
      fs.existsSync(path.join(mobile, name)),
      false,
      `cleaned ${name}`,
    );
  for (const call of calls) {
    assert.equal(call.expoTokenPresent, true);
    assert.deepEqual(call.signingInputs, []);
  }
  assert.doesNotMatch(
    result.stdout + result.stderr,
    /fixture-(?:password|expo-token|ASC_API_KEY)/u,
  );
  return { result, calls };
}

/** @type {[string, Record<string, string>, string[]][]} */
const releaseCases = [
  ['manual production', {}, ['production']],
  [
    'manual QA',
    { ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'true' },
    ['qa-internal'],
  ],
  [
    'startup profiling',
    { ENABLE_STARTUP_PROFILE: 'true' },
    ['qa-internal-startup-profile'],
  ],
  [
    'development workflow',
    { IS_WORKFLOW_RUN: 'true', WORKFLOW_BUILD_NUMBER: '1000123' },
    ['production'],
  ],
  [
    'store workflow',
    { IS_WORKFLOW_RUN: 'true', WORKFLOW_BUILD_NUMBER: '2026110901' },
    ['production-store'],
  ],
  [
    'QA store workflow',
    { IS_WORKFLOW_RUN: 'true', ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'true' },
    ['qa-internal-store'],
  ],
];

for (const [name, env, profiles] of releaseCases) {
  for (const platform of ['ios', 'android']) {
    test(`${platform} preserves ${name} profiles and cleans credentials`, (t) => {
      const { result, calls } = runRelease(t, platform, env);
      assert.equal(result.status, 0, result.stderr);
      const expected =
        platform === 'android' && profiles[0].endsWith('-store')
          ? [profiles[0].replace('-store', ''), ...profiles]
          : profiles;
      assert.deepEqual(
        calls.map((call) =>
          call.args.find((arg) => arg.startsWith('--profile=')),
        ),
        expected.map((p) => `--profile=${p}`),
      );
      for (const call of calls) {
        assert.equal(
          call.args.includes('--auto-submit'),
          call.args.some((arg) => arg.endsWith('-store')),
        );
        assert.equal(
          call.args.includes('--resource-class'),
          platform === 'android',
        );
        assert.equal(call.args.includes('--no-wait'), true);
        assert.equal(call.args.includes('--json'), true);
        if (platform === 'ios') {
          assert.deepEqual(Object.keys(call.files), SIGNING_FILES);
          for (const file of Object.values(call.files))
            assert.equal(file.mode, 0o600);
          const store = expected[0].endsWith('-store');
          assert.equal(
            call.files['ios/certs/profile.mobileprovision'].text,
            `fixture-${store ? 'APPSTORE' : 'ADHOC'}_PROFILE`,
          );
          const credentials = JSON.parse(
            call.files['credentials.json'].text,
          ).ios;
          assert.deepEqual(
            credentials.OneKeyAppClip.distributionCertificate,
            credentials.OneKeyWallet.distributionCertificate,
          );
          assert.equal(
            credentials.OneKeyAppClip.provisioningProfilePath,
            'ios/certs/appclip-profile.mobileprovision',
          );
          assert.equal(
            call.files['ios/certs/market-widget-profile.mobileprovision'].text,
            `fixture-${store ? 'APPSTORE' : 'ADHOC'}_MARKET_WIDGET_PROFILE`,
          );
          assert.deepEqual(
            credentials.OneKeyMarketWidget.distributionCertificate,
            credentials.OneKeyWallet.distributionCertificate,
          );
          assert.equal(
            credentials.OneKeyMarketWidget.provisioningProfilePath,
            'ios/certs/market-widget-profile.mobileprovision',
          );
          assert.equal(
            call.files['ios/certs/liveactivity-profile.mobileprovision'].text,
            `fixture-${store ? 'APPSTORE' : 'ADHOC'}_LIVE_ACTIVITY_PROFILE`,
          );
          assert.deepEqual(credentials.LiveActivity, {
            distributionCertificate:
              credentials.OneKeyWallet.distributionCertificate,
            provisioningProfilePath:
              'ios/certs/liveactivity-profile.mobileprovision',
          });
        }
      }
    });
  }
}

test('cleans partial credentials when a required secret is missing', (t) => {
  const { result, calls } = runRelease(t, 'ios', { DIST_CERT_P12: '' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Missing DIST_CERT_P12/u);
  assert.deepEqual(calls, []);
});

test('cleans credentials and preserves a failed EAS exit status', (t) => {
  const { result, calls } = runRelease(t, 'ios', { FAIL_EAS: 'true' });
  assert.equal(result.status, 17);
  assert.equal(calls.length, 1);
});

test('does not submit Android after the internal build fails', (t) => {
  const { result, calls } = runRelease(t, 'android', {
    IS_WORKFLOW_RUN: 'true',
    FAIL_EAS: 'true',
  });
  assert.equal(result.status, 17);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.includes('--auto-submit'), false);
});

test('records per-invocation EAS build IDs and marks only production-store without skip-GPG as eligible for official OTA base', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-eas-rec-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const androidRecordPath = path.join(tmpDir, 'android-records.json');
  const { result: androidRes } = runRelease(t, 'android', {
    IS_WORKFLOW_RUN: 'true',
    WORKFLOW_BUILD_NUMBER: '2026110901',
    BUILD_APP_VERSION: '6.9.0',
    WORKFLOW_GITHUB_SHA: 'a'.repeat(40),
    EMIT_EAS_JSON: 'true',
    EAS_BUILD_RECORD_PATH: androidRecordPath,
  });
  assert.equal(androidRes.status, 0, androidRes.stderr);
  const androidRecords = JSON.parse(fs.readFileSync(androidRecordPath, 'utf8'));
  assert.equal(androidRecords.length, 2);
  assert.deepEqual(androidRecords[0], {
    project: '@onekeyhq/onekey-wallet',
    buildId: 'eas-build-production',
    platform: 'android',
    profile: 'production',
    sourceCommit: 'a'.repeat(40),
    appVersion: '6.9.0',
    buildNumber: '2026110901',
    autoSubmit: false,
    eligibleForOfficialOtaBase: false,
  });
  assert.deepEqual(androidRecords[1], {
    project: '@onekeyhq/onekey-wallet',
    buildId: 'eas-build-production-store',
    platform: 'android',
    profile: 'production-store',
    sourceCommit: 'a'.repeat(40),
    appVersion: '6.9.0',
    buildNumber: '2026110901',
    autoSubmit: true,
    eligibleForOfficialOtaBase: true,
  });

  const qaRecordPath = path.join(tmpDir, 'qa-records.json');
  const { result: qaRes } = runRelease(t, 'ios', {
    IS_WORKFLOW_RUN: 'true',
    ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'true',
    BUILD_APP_VERSION: '6.9.0',
    WORKFLOW_GITHUB_SHA: 'b'.repeat(40),
    EMIT_EAS_JSON: 'true',
    EAS_BUILD_RECORD_PATH: qaRecordPath,
  });
  assert.equal(qaRes.status, 0, qaRes.stderr);
  const qaRecords = JSON.parse(fs.readFileSync(qaRecordPath, 'utf8'));
  assert.equal(qaRecords.length, 1);
  assert.equal(qaRecords[0].profile, 'qa-internal-store');
  assert.equal(qaRecords[0].eligibleForOfficialOtaBase, false);
});

test('warns instead of aborting Android store release when recording EAS build metadata fails', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-eas-rec-err-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  // Point EAS_BUILD_RECORD_PATH to an existing directory so writeFileSync fails with EISDIR
  const { result, calls } = runRelease(t, 'android', {
    IS_WORKFLOW_RUN: 'true',
    WORKFLOW_BUILD_NUMBER: '2026110901',
    BUILD_APP_VERSION: '6.9.0',
    WORKFLOW_GITHUB_SHA: 'a'.repeat(40),
    EMIT_EAS_JSON: 'true',
    EAS_BUILD_RECORD_PATH: tmpDir,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /::warning::Failed to record EAS build metadata/);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].args.includes('--profile=production'), true);
  assert.equal(calls[1].args.includes('--profile=production-store'), true);
  assert.equal(calls[1].args.includes('--auto-submit'), true);
});

for (const platform of ['ios', 'android']) {
  test(`${platform} installs tools before exposing Expo/signing secrets`, () => {
    const workflow = YAML.parse(
      fs.readFileSync(
        path.join(ROOT, `.github/workflows/release-${platform}.yml`),
        'utf8',
      ),
    );
    const steps = workflow.jobs[`release-${platform}`].steps;
    const install = steps.findIndex(
      (step) => step.name === 'Install locked EAS CLI',
    );
    const build = steps.findIndex((step) => step.name === 'Build on EAS');
    assert.ok(install >= 0 && build > install);
    assert.ok(steps.findIndex((step) => step.name === 'Install Dep') < install);
    assert.match(steps[install].run, /install --immutable$/u);
    assert.equal(
      steps[build].run,
      `bash .github/scripts/mobile-release.sh ${platform}`,
    );
    assert.match(steps[build].env.EXPO_TOKEN, /secrets\.EXPO_TOKEN/u);
    for (const step of steps.slice(0, build)) {
      const text = YAML.stringify(step);
      assert.doesNotMatch(
        text,
        /secrets\.(?:EXPO_TOKEN|ASC_API_KEY|CREDENTIALS_JSON|DIST_CERT_P12|ADHOC_|APPSTORE_)/u,
      );
    }
    if (platform === 'ios') {
      for (const name of [
        'ADHOC_LIVE_ACTIVITY_PROFILE',
        'APPSTORE_LIVE_ACTIVITY_PROFILE',
      ]) {
        assert.equal(steps[build].env[name], `\${{ secrets.${name} }}`);
      }
      assert.equal(
        steps.find((step) => step.name === 'Clean up signing credentials').if,
        'always()',
      );
    }
  });
}
