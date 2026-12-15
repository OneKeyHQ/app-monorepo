const assert = require('node:assert/strict');
const fs = require('node:fs');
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

test('requires target evidence only for PR desktop bundles', () => {
  const { jobs } = workflow('release-app-bundles');
  const desktop = jobs['desktop-bundle'];
  assert.match(desktop.if, /!inputs\.pr_number \|\|/u);
  assert.match(
    desktop.if,
    /needs\.resolve-desktop-target\.result == 'success'/u,
  );
  assert.equal(
    desktop.with.target_app_version,
    `\${{ needs.resolve-desktop-target.outputs.app_version }}`,
  );
  assert.equal(
    desktop.with.target_build_number,
    `\${{ needs.resolve-desktop-target.outputs.build_number }}`,
  );
  assert.equal(
    jobs['resolve-desktop-target'].steps[0].with.ref,
    `\${{ github.sha }}`,
  );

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

test('uses one native identity in the renderer build and both signing records', () => {
  const { jobs } = workflow('release-desktop-bundle');
  const { steps } = jobs['release-desktop-bundle'];
  const params = steps.find(
    ({ name }) => name === 'Override params from caller',
  );
  assert.match(params.run, /"\$TARGET_APP_VERSION" != "\$BUILD_APP_VERSION"/u);
  assert.match(params.run, /build_number="\$INPUT_BUILD_NUMBER"/u);
  assert.match(params.run, /build_number="\$TARGET_BUILD_NUMBER"/u);
  assert.match(params.run, /GITHUB_ENV"/u);
  assert.match(params.run, /CI_BUILD_NUMBER=\$build_number/u);

  const target = resolve([{ artifacts: [mac] }]);
  const candidateBundleVersion = '30100000';
  const qaBuildNumber = '1026121601';
  assert.notEqual(qaBuildNumber, target.buildNumber);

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
      BUILD_NUMBER: target.buildNumber,
      BUILD_BUNDLE_VERSION: candidateBundleVersion,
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
