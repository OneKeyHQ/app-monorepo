const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { parse } = require('yaml');

const {
  resolveDesktopBundleTarget,
} = require('./resolve-desktop-bundle-target');

function workflow(name) {
  return parse(
    fs.readFileSync(
      path.join(__dirname, '..', 'workflows', `${name}.yml`),
      'utf8',
    ),
  );
}

const appVersion = '6.9.0';
const nativeBuildNumber = '2026121601';
const nativeBundleVersion = '30000000';
const nativeSha = 'a'.repeat(40);
const repository = 'OneKeyHQ/app-monorepo';
const branch = 'x';
const run = {
  repository: { full_name: repository },
  head_repository: { full_name: repository },
  head_branch: branch,
  path: '.github/workflows/release-desktop-all.yml',
  event: 'workflow_dispatch',
  status: 'completed',
  conclusion: 'success',
};

function artifact(prefix, buildNumber = nativeBuildNumber) {
  return {
    name: `${prefix}-${appVersion}-${buildNumber}-${nativeBundleVersion}-${nativeSha}`,
    expired: false,
    size_in_bytes: 42,
  };
}

const mac = artifact('onekey-desktop-mac-universal-dmg');
const win = artifact('onekey-desktop-win-x64');
const linux = artifact('onekey-desktop-linux-appimage-amd64');

function resolve(artifactPages, overrides = {}) {
  return resolveDesktopBundleTarget({
    run,
    artifactPages,
    repository,
    branch,
    ...overrides,
  });
}

test('uses a consistent native identity across artifact pages', () => {
  assert.deepEqual(
    resolve([{ artifacts: [mac, win] }, { artifacts: [linux] }]),
    { appVersion, buildNumber: nativeBuildNumber },
  );
});

test('rejects missing, expired, and conflicting installer evidence', () => {
  for (const artifacts of [
    [],
    [{ ...mac, expired: true }],
    [{ ...mac, size_in_bytes: 0 }],
    [artifact('onekey-desktop-mac-autoupdate')],
    [mac, artifact('onekey-desktop-win-x64', '2026121602')],
    [mac, { ...linux, name: linux.name.replace(nativeSha, 'b'.repeat(40)) }],
  ]) {
    assert.match(resolve([{ artifacts }]).error, /consistent identity/u);
  }
});

test('rejects records outside the successful protected-branch desktop workflow', () => {
  for (const changes of [
    { head_branch: 'another-branch' },
    { repository: { full_name: 'fork/app-monorepo' } },
    { event: 'pull_request' },
    { head_repository: { full_name: 'fork/app-monorepo' } },
    { path: '.github/workflows/daily-build.yml' },
    { status: 'in_progress' },
    { conclusion: 'failure' },
  ]) {
    assert.match(
      resolve([{ artifacts: [mac] }], { run: { ...run, ...changes } }).error,
      /protected dispatch branch/u,
    );
  }
});

test('honors a fixed release build number and rejects a conflicting target', () => {
  const artifactPages = [{ artifacts: [mac] }];
  assert.deepEqual(
    resolve(artifactPages, { fixedBuildNumber: nativeBuildNumber }),
    {
      appVersion,
      buildNumber: nativeBuildNumber,
    },
  );
  assert.match(
    resolve(artifactPages, { fixedBuildNumber: '2026121602' }).error,
    /conflicts with the fixed release build number/u,
  );
});

test('requires native target evidence for PR and development desktop bundles', () => {
  const { jobs } = workflow('release-app-bundles');
  const desktop = jobs['desktop-bundle'];
  const resolver = jobs['resolve-desktop-target'];

  assert.match(
    resolver.if,
    /inputs\.pr_number \|\| inputs\.desktop_target_run_id \|\| needs\.prepare-params\.outputs\.build_source == 'bundle-dev'/u,
  );
  assert.match(
    desktop.if,
    /needs\.resolve-desktop-target\.result == 'success' &&\s+needs\.resolve-desktop-target\.outputs\.app_version && needs\.resolve-desktop-target\.outputs\.build_number/u,
  );
  assert.match(
    desktop.if,
    /needs\.resolve-desktop-target\.result == 'skipped' && needs\.prepare-params\.outputs\.build_source == 'bundle-release' &&\s+!inputs\.pr_number && !inputs\.desktop_target_run_id/u,
  );
  assert.equal(
    desktop.with.target_app_version,
    `\${{ needs.resolve-desktop-target.outputs.app_version }}`,
  );
  assert.equal(
    desktop.with.target_build_number,
    `\${{ needs.resolve-desktop-target.outputs.build_number }}`,
  );
  assert.equal(resolver.steps[0].with.ref, `\${{ github.sha }}`);
  assert.equal(resolver.steps[0].with['persist-credentials'], false);
  const action = resolver.steps[1];
  assert.equal(action.uses, './.github/actions/resolve-desktop-bundle-target');
  assert.equal(
    action.with.target_run_id,
    `\${{ inputs.desktop_target_run_id }}`,
  );
  assert.match(action.with.fixed_build_number, /== 'bundle-release'/u);

  // iOS, Android, and web continue to receive the orchestrator build number.
  for (const name of [
    'native-bundle-ios',
    'native-bundle-android',
    'web-bundle',
  ]) {
    const job = jobs[name];
    assert.ok(![].concat(job.needs).includes('resolve-desktop-target'));
    assert.equal(
      job.with.build_number,
      `\${{ needs.prepare-params.outputs.build_number }}`,
    );
    assert.equal(job.with.target_build_number, undefined);
  }
});

test('resolves direct dispatch on its own checkout and preserves the daily-build path', () => {
  const desktop = workflow('release-desktop-bundle');
  const { steps } = desktop.jobs['release-desktop-bundle'];
  const targetInput = 'desktop_target_run_id';
  assert.equal(
    desktop.on.workflow_dispatch?.inputs[targetInput]?.required,
    true,
  );
  assert.equal(desktop.on.workflow_call.inputs[targetInput], undefined);
  const direct = steps.find(({ id }) => id === 'dispatch-target');
  assert.match(direct.if, /github.event_name == 'workflow_dispatch'/u);
  assert.match(
    direct.if,
    /github\.workflow_ref == format\('\{0\}\/\.github\/workflows\/release-desktop-bundle\.yml@\{1\}', github.repository, github.ref\)/u,
  );
  assert.equal(direct.uses, './.github/actions/resolve-desktop-bundle-target');
  assert.equal(
    direct.with.target_run_id,
    `\${{ inputs.desktop_target_run_id }}`,
  );

  const action = parse(
    fs.readFileSync(
      path.join(
        __dirname,
        '..',
        'actions',
        'resolve-desktop-bundle-target',
        'action.yml',
      ),
      'utf8',
    ),
  );
  const resolver = action.runs.steps[0];
  assert.match(
    resolver.run,
    /"\$REF_PROTECTED" != true \|\| "\$GITHUB_REF" != refs\/heads\//u,
  );
  assert.match(
    resolver.run,
    /"\$DESKTOP_TARGET_RUN_ID" =~ \^\[1-9\]\[0-9\]\*\$/u,
  );
  assert.match(resolver.run, /resolve-desktop-bundle-target\.js/u);

  const setup = steps.find(({ name }) => name === 'Run Shared Env Setup');
  assert.equal(
    setup.with.build_number,
    `\${{ steps.dispatch-target.outputs.build_number || inputs.target_build_number || inputs.build_number }}`,
  );
  assert.deepEqual(desktop.on.workflow_run.workflows, ['daily-build']);
  const params = steps.find(
    ({ name }) => name === 'Validate desktop build identity',
  );
  assert.equal(
    params.if,
    `\${{ steps.dispatch-target.outcome == 'success' || inputs.build_source || inputs.build_number }}`,
  );
  const trustedValidator = steps.find(
    ({ name }) =>
      name === 'Checkout desktop identity validator for a PR source',
  );
  assert.equal(trustedValidator.with.ref, `\${{ github.sha }}`);
  assert.equal(trustedValidator.with['persist-credentials'], false);
  assert.ok(
    steps.indexOf(trustedValidator) <
      steps.indexOf(steps.find(({ name }) => name === 'Checkout Source Code')),
  );
  assert.match(
    params.run,
    /bash "\$RUNNER_TEMP\/validate-desktop-bundle-identity.sh"/u,
  );
  assert.match(
    params.run,
    /bash \.github\/scripts\/validate-desktop-bundle-identity.sh/u,
  );
});

test('uses one native identity in the renderer build and both signing records', () => {
  const { steps } = workflow('release-desktop-bundle').jobs[
    'release-desktop-bundle'
  ];
  const params = steps.find(
    ({ name }) => name === 'Validate desktop build identity',
  );
  assert.ok(params, 'Missing desktop candidate identity validation');
  assert.equal(
    params.env.TARGET_APP_VERSION,
    `\${{ steps.dispatch-target.outputs.app_version || inputs.target_app_version }}`,
  );
  assert.equal(
    params.env.TARGET_BUILD_NUMBER,
    `\${{ steps.dispatch-target.outputs.build_number || inputs.target_build_number }}`,
  );
  const target = resolve([{ artifacts: [mac] }]);
  const candidateBundleVersion = '30100000';
  const candidate = validateCandidate({ target });
  assert.equal(candidate.status, 0, candidate.stdout + candidate.stderr);
  const { BUILD_NUMBER, BUILD_BUNDLE_VERSION } = candidate.output;
  assert.equal(candidate.renderer.CI_BUILD_NUMBER, BUILD_NUMBER);
  assert.equal(candidate.renderer.BUNDLE_VERSION, BUILD_BUNDLE_VERSION);

  for (const [stepName, fileVariable, fileName] of [
    ['Generate bundle info', 'BUNDLE_FILE', 'electron-bundle.zip'],
    ['Generate metadata.json.info', 'METADATA_FILE', 'metadata.json'],
  ]) {
    const step = steps.find(({ name }) => name === stepName);
    assert.match(step.run, /APP_VERSION="\$BUILD_APP_VERSION"/u);
    const template = /<< EOF\n([\s\S]+?)\nEOF/u.exec(step.run)?.[1];
    assert.ok(template);
    // Render the JSON template as data with synthetic values. No workflow step runs.
    const values = {
      [fileVariable]: fileName,
      BUNDLE_SHA256: 'a'.repeat(64),
      METADATA_SHA256: 'b'.repeat(64),
      BUNDLE_SIZE: '123',
      METADATA_SIZE: '24',
      GENERATED_AT: '2026-12-16T00:00:00.000Z',
      APP_VERSION: target.appVersion,
      BUILD_NUMBER,
      BUILD_BUNDLE_VERSION,
    };
    const info = JSON.parse(
      template.replace(/\$([A-Z_0-9]+)/gu, (_, key) => values[key]),
    );
    assert.equal(info.fileName, fileName);
    assert.equal(info.appType, 'electron');
    assert.equal(info.appVersion, appVersion);
    assert.equal(info.buildNumber, nativeBuildNumber);
    assert.equal(info.bundleVersion, candidateBundleVersion);
  }
});

function parseEnv(text) {
  return Object.fromEntries(
    text
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('=')),
  );
}

function validateCandidate({
  target = {},
  direct = false,
  source = direct ? '' : 'bundle-dev',
  fixedBuildNumber,
  callerBuildNumber = '1026121601',
} = {}) {
  const dir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'desktop-bundle-identity-'),
  );
  try {
    const output = path.join(dir, 'build.env');
    fs.writeFileSync(output, '');
    const renderer = path.join(dir, '.env');
    fs.writeFileSync(renderer, 'BUNDLE_VERSION=0\nCI_BUILD_NUMBER=1\n');
    if (fixedBuildNumber) {
      fs.writeFileSync(
        path.join(dir, '.env.version'),
        `BUILD_NUMBER=${fixedBuildNumber}\n`,
      );
    }
    const result = spawnSync(
      'bash',
      [path.join(__dirname, 'validate-desktop-bundle-identity.sh')],
      {
        cwd: dir,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          GITHUB_ENV: output,
          DIRECT_DISPATCH: String(direct),
          BUILD_SOURCE: source,
          BUILD_APP_VERSION: appVersion,
          BUILD_BUNDLE_VERSION: '30100000',
          INPUT_BUILD_NUMBER: direct ? '' : callerBuildNumber,
          INPUT_BUNDLE_VERSION: direct ? '' : '30100000',
          TARGET_APP_VERSION: target.appVersion ?? '',
          TARGET_BUILD_NUMBER: target.buildNumber ?? '',
        },
      },
    );
    return {
      ...result,
      output: parseEnv(fs.readFileSync(output, 'utf8')),
      renderer: parseEnv(fs.readFileSync(renderer, 'utf8')),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('direct dispatch uses a verified target instead of the default build number', () => {
  const target = resolve([{ artifacts: [mac] }]);
  const direct = validateCandidate({ target, direct: true });
  assert.equal(direct.status, 0, direct.stdout + direct.stderr);
  assert.equal(direct.output.BUILD_NUMBER, nativeBuildNumber);
  assert.equal(direct.renderer.CI_BUILD_NUMBER, nativeBuildNumber);
  assert.equal(
    direct.renderer.BUNDLE_VERSION,
    direct.output.BUILD_BUNDLE_VERSION,
  );
});

test('manual candidates fail before writing build parameters for missing or mismatched targets', () => {
  const target = resolve([{ artifacts: [mac] }]);
  for (const direct of [false, true]) {
    for (const invalidTarget of [
      undefined,
      { ...target, appVersion: '6.8.0' },
      { ...target, buildNumber: '0' },
      { ...target, buildNumber: undefined },
    ]) {
      const candidate = validateCandidate({ target: invalidTarget, direct });
      assert.equal(candidate.status, 1, candidate.stderr);
      assert.match(
        candidate.stdout,
        /does not match the candidate app version/u,
      );
      assert.deepEqual(candidate.output, {});
      assert.equal(candidate.renderer.CI_BUILD_NUMBER, '1');
    }
    const conflict = validateCandidate({
      target,
      direct,
      fixedBuildNumber: '2026121602',
    });
    assert.equal(conflict.status, 1, conflict.stderr);
    assert.match(
      conflict.stdout,
      /conflicts with the fixed release build number/u,
    );
    assert.deepEqual(conflict.output, {});
  }
});

test('preserves explicit fixed release and daily-build parameters without a target override', () => {
  for (const source of ['bundle-release', 'daily-build']) {
    const candidate = validateCandidate({
      source,
      callerBuildNumber: nativeBuildNumber,
      fixedBuildNumber:
        source === 'bundle-release' ? nativeBuildNumber : undefined,
    });
    assert.equal(candidate.status, 0, candidate.stdout + candidate.stderr);
    assert.equal(candidate.output.BUILD_NUMBER, nativeBuildNumber);
    assert.equal(candidate.renderer.CI_BUILD_NUMBER, nativeBuildNumber);
  }
});
