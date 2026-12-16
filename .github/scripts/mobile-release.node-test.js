const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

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

function releaseSteps(platform) {
  const workflow = YAML.parse(
    fs.readFileSync(
      path.join(ROOT, `.github/workflows/release-${platform}.yml`),
      'utf8',
    ),
  );
  return workflow.jobs[`release-${platform}`].steps;
}

function runRelease(t, platform, overrides = {}, legacyStep) {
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
  const historicalScript = process.env.ONEKEY_TEST_LEGACY_MOBILE_RELEASE;
  if (legacyStep && !historicalScript) {
    // Shallow checkouts can exercise the legacy EAS contract without Git history.
    fs.writeFileSync(
      script,
      `platform="$1"
cli="$PWD/.github/tools/eas-cli/node_modules/eas-cli/bin/run"
unset ${SIGNING_INPUTS.join(' ')}
cd apps/mobile
if [[ "\${IS_WORKFLOW_RUN:-false}" == true && "\${WORKFLOW_BUILD_NUMBER:-}" != 1000* ]]; then
  if [[ "$platform" == android ]]; then
    node "$cli" --profile=production
  fi
  node "$cli" --profile=production-store --auto-submit
else
  node "$cli" --profile=production
fi
`,
    );
  } else {
    fs.copyFileSync(
      legacyStep
        ? historicalScript
        : path.join(ROOT, '.github/scripts/mobile-release.sh'),
      script,
    );
  }
  fs.writeFileSync(
    cli,
    `
    const fs = require('node:fs');
    const files = ${JSON.stringify(SIGNING_FILES)};
    const inputs = ${JSON.stringify(SIGNING_INPUTS)};
    const record = {
      args: process.argv.slice(2),
      expoTokenPresent: Boolean(process.env.EXPO_TOKEN),
      signingInputs: inputs.filter(name => process.env[name]),
      files: Object.fromEntries(files.filter(name => fs.existsSync(name)).map(name => [name, {
        text: fs.readFileSync(name, 'utf8'), mode: fs.statSync(name).mode & 0o777,
      }])),
    };
    fs.appendFileSync(process.env.RECORD, JSON.stringify(record) + '\\n');
    process.exitCode = process.env.FAIL_EAS === 'true' ? 17 : 0;
  `,
  );
  const env = {
    PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
    RECORD: path.join(root, 'calls.jsonl'),
    EXPO_TOKEN: 'fixture-expo-token',
    MOBILE_RELEASE_SOURCE: 'manual',
    MOBILE_STORE_ELIGIBLE: 'false',
    UPGRADE_TEST_BUILD_NUMBER: '',
    BUILD_NUMBER: '',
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
  const bashArgs = legacyStep
    ? ['-e', '-o', 'pipefail', '-c', legacyStep.run]
    : [script, platform];
  const result = spawnSync('bash', bashArgs, {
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

const eligibleDaily = {
  MOBILE_RELEASE_SOURCE: 'daily',
  MOBILE_STORE_ELIGIBLE: 'true',
  WORKFLOW_BUILD_NUMBER: '2026110901',
  BUILD_NUMBER: '2026110901',
};
const confirmedUpgrade = {
  MOBILE_RELEASE_SOURCE: 'mobile-upgrade',
  MOBILE_STORE_ELIGIBLE: 'true',
  UPGRADE_TEST_BUILD_NUMBER: '2026110904',
  WORKFLOW_BUILD_NUMBER: '2026110904',
  BUILD_NUMBER: '2026110904',
};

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
    { MOBILE_RELEASE_SOURCE: 'dev', WORKFLOW_BUILD_NUMBER: '1000123' },
    ['production'],
  ],
  ['daily store workflow', eligibleDaily, ['production-store']],
  [
    'development workflow with a release build number and unexpected eligibility',
    { ...eligibleDaily, MOBILE_RELEASE_SOURCE: 'dev' },
    ['production'],
  ],
  [
    'missing daily build number',
    { ...eligibleDaily, WORKFLOW_BUILD_NUMBER: '' },
    ['production'],
  ],
  [
    'malformed daily build number',
    {
      ...eligibleDaily,
      WORKFLOW_BUILD_NUMBER: '2026110900',
      BUILD_NUMBER: '2026110900',
    },
    ['production'],
  ],
  [
    'unrecognized store eligibility',
    { ...eligibleDaily, MOBILE_STORE_ELIGIBLE: 'TRUE' },
    ['production'],
  ],
  [
    'unverified workflow',
    { ...eligibleDaily, MOBILE_RELEASE_SOURCE: '' },
    ['production'],
  ],
  [
    'unconfirmed upgrade build',
    { ...confirmedUpgrade, MOBILE_STORE_ELIGIBLE: 'false' },
    ['production'],
  ],
  ['confirmed upgrade store workflow', confirmedUpgrade, ['production-store']],
  [
    'upgrade approval for a different build number',
    { ...confirmedUpgrade, UPGRADE_TEST_BUILD_NUMBER: '2026110905' },
    ['production'],
  ],
  [
    'native build number differing from the approved upstream build number',
    { ...confirmedUpgrade, BUILD_NUMBER: '2026110905' },
    ['production'],
  ],
  [
    'upgrade store approval with GPG verification skipped',
    { ...confirmedUpgrade, ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'true' },
    ['qa-internal'],
  ],
  [
    'upgrade store approval without a GPG verification setting',
    { ...confirmedUpgrade, ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: '' },
    ['production'],
  ],
  [
    'QA store workflow',
    { ...eligibleDaily, ONEKEY_ALLOW_SKIP_GPG_VERIFICATION: 'true' },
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
    ...eligibleDaily,
    FAIL_EAS: 'true',
  });
  assert.equal(result.status, 17);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.includes('--auto-submit'), false);
});

for (const platform of ['ios', 'android']) {
  test(`${platform} keeps the pinned legacy EAS script compatible with verified daily releases`, (t) => {
    const build = releaseSteps(platform).find(
      (step) => step.name === 'Build on EAS',
    );
    const legacySwitch = build.env.IS_WORKFLOW_RUN.replace(
      /^\$\{\{\s*|\s*\}\}$/gu,
      '',
    );
    for (const [name, event, env, store] of [
      ['daily pinned ancestor', 'workflow_run', eligibleDaily, true],
      [
        'ineligible daily',
        'workflow_run',
        { ...eligibleDaily, MOBILE_STORE_ELIGIBLE: 'false' },
        false,
      ],
      [
        'dev',
        'workflow_run',
        { ...eligibleDaily, MOBILE_RELEASE_SOURCE: 'dev' },
        false,
      ],
      ['manual', 'workflow_dispatch', {}, false],
      ['manual with daily outputs', 'workflow_dispatch', eligibleDaily, false],
      [
        'unapproved upgrade',
        'workflow_run',
        { ...confirmedUpgrade, MOBILE_STORE_ELIGIBLE: 'false' },
        false,
      ],
      ['approved upgrade', 'workflow_dispatch', confirmedUpgrade, false],
      [
        'invalid daily number',
        'workflow_run',
        {
          ...eligibleDaily,
          BUILD_NUMBER: '2026110900',
          WORKFLOW_BUILD_NUMBER: '2026110900',
        },
        false,
      ],
      [
        'mismatched daily number',
        'workflow_run',
        { ...eligibleDaily, BUILD_NUMBER: '2026110902' },
        false,
      ],
      [
        'missing daily number',
        'workflow_run',
        { ...eligibleDaily, WORKFLOW_BUILD_NUMBER: '' },
        false,
      ],
    ]) {
      const { result, calls } = runRelease(
        t,
        platform,
        {
          ...env,
          IS_WORKFLOW_RUN: String(
            vm.runInNewContext(
              legacySwitch,
              {
                github: { event_name: event },
                needs: {
                  source: {
                    outputs: {
                      source_kind: env.MOBILE_RELEASE_SOURCE ?? 'manual',
                      mobile_store_eligible:
                        env.MOBILE_STORE_ELIGIBLE ?? 'false',
                    },
                  },
                },
              },
              { timeout: 1000 },
            ),
          ),
        },
        build,
      );
      assert.equal(result.status, 0, `${name}: ${result.stderr}`);
      const profiles = [store ? 'production-store' : 'production'];
      if (store && platform === 'android') profiles.unshift('production');
      assert.deepEqual(
        calls.map(({ args }) => args.includes('--auto-submit')),
        profiles.map((profile) => profile.endsWith('-store')),
        name,
      );
      assert.deepEqual(
        calls.map(({ args }) =>
          args.find((arg) => arg.startsWith('--profile=')),
        ),
        profiles.map((profile) => `--profile=${profile}`),
        name,
      );
    }
  });

  test(`${platform} installs tools before exposing Expo/signing secrets`, () => {
    const steps = releaseSteps(platform);
    const install = steps.findIndex(
      (step) => step.name === 'Install locked EAS CLI',
    );
    const build = steps.findIndex((step) => step.name === 'Build on EAS');
    assert.ok(install >= 0 && build > install);
    assert.ok(steps.findIndex((step) => step.name === 'Install Dep') < install);
    assert.match(steps[install].run, /install --immutable$/u);
    assert.equal(
      steps[build].run.trimEnd().split('\n').at(-1),
      `exec bash .github/scripts/mobile-release.sh ${platform}`,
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
