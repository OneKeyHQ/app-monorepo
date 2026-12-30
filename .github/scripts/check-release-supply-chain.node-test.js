const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const { checkReleaseSupplyChain } = require('./check-release-supply-chain');

const SHA = 'a'.repeat(40);

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-release-policy-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write(
    '.github/workflows/release-test.yml',
    `jobs:\n  build:\n    steps:\n      - uses: actions/checkout@${SHA}\n`,
  );
  write('package.json', '{"scripts":{}}');
  write('.yarnrc.yml', 'yarnPath: .yarn/releases/yarn-4.18.1.cjs\n');
  write(
    '.github/tools/eas-cli/package.json',
    '{"dependencies":{"eas-cli":"27.2.0"}}',
  );
  write(
    '.github/tools/eas-cli/yarn.lock',
    '"eas-cli@npm:27.2.0":\n  version: 27.2.0\n  checksum: fixture\n',
  );
  write(
    '.github/tools/eas-cli/.yarnrc.yml',
    "enableScripts: false\nafterInstall: ''\n",
  );
  return { root, write, check: () => checkReleaseSupplyChain(root) };
}

test('checks the selected EAS patch even when the registry source is valid', (t) => {
  const f = fixture(t);
  const patch = 'patch:eas-cli@npm%3A27.2.0#~/.yarn/patches/eas.patch';
  f.write(
    '.github/tools/eas-cli/package.json',
    JSON.stringify({
      dependencies: { 'eas-cli': '27.2.0' },
      resolutions: { 'eas-cli@27.2.0': patch },
    }),
  );
  const checkPatch = (selected) => {
    f.write(
      '.github/tools/eas-cli/yarn.lock',
      JSON.stringify({
        'eas-cli@npm:27.2.0': { version: '27.2.0', checksum: 'source' },
        [`eas-cli@${patch}`]: selected,
      }),
    );
    return f.check().errors;
  };
  assert.deepEqual(checkPatch({ version: '27.2.0', checksum: 'patch' }), []);
  for (const entry of [
    undefined,
    { version: '27.2.0' },
    { version: '27.2.0', checksum: ' ' },
    { version: '27.1.0', checksum: 'patch' },
  ]) {
    assert.match(checkPatch(entry).join('\n'), /checksummed/u);
  }
});

test('accepts immutable references and ignores action-looking run content', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/release-test.yml',
    `jobs:\n  build:\n    steps:\n      - uses: 'actions/checkout@${SHA}' # pinned\n      - run: |\n          echo 'uses: example/action@main'\n`,
  );
  assert.deepEqual(f.check().errors, []);
});

test('walks reusable workflows and nested composite actions, including cycles', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/release-test.yml',
    'jobs:\n  build:\n    uses: ./.github/workflows/build.yaml\n',
  );
  f.write(
    '.github/workflows/build.yaml',
    'jobs:\n  build:\n    steps:\n      - uses: ./.github/actions/nested\n',
  );
  f.write(
    '.github/actions/nested/action.yaml',
    'runs:\n  using: composite\n  steps:\n    - uses: ./.github/actions/nested\n    - uses: actions/cache/restore@v4\n',
  );
  const result = f.check();
  assert.equal(result.files.length, 3);
  assert.match(
    result.errors.join('\n'),
    /nested\/action.yaml: unpinned action actions\/cache\/restore@v4/u,
  );
});

for (const reference of [
  'actions/checkout@v4',
  'actions/checkout@main',
  `actions/checkout@${SHA.slice(1)}`,
  'docker://alpine:latest',
]) {
  test(`rejects mutable or incomplete reference ${reference}`, (t) => {
    const f = fixture(t);
    f.write(
      '.github/workflows/release-test.yml',
      `jobs:\n  build:\n    steps:\n      - uses: ${reference}\n`,
    );
    assert.match(f.check().errors.join('\n'), /unpinned action/u);
  });
}

test('rejects unresolved local actions and duplicate YAML keys', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/release-test.yml',
    'jobs:\n  build:\n    steps:\n      - uses: ./.github/actions/missing\n',
  );
  assert.notEqual(f.check().errors.length, 0);
  f.write('.github/workflows/release-test.yml', 'jobs: {}\njobs: {}\n');
  assert.match(f.check().errors.join('\n'), /unique/u);
});

test('checks security-checks and package scripts for implicit downloads', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/security-checks.yml',
    'jobs:\n  check:\n    steps:\n      - run: npx tsx check.ts\n',
  );
  f.write(
    'package.json',
    '{"scripts":{"release":"yarn dlx eas-cli@latest build"}}',
  );
  assert.equal(f.check().errors.length, 2);
});

test('rejects package-manager downloads for all release tools', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/release-test.yml',
    'jobs:\n  build:\n    steps:\n      - run: npx sentry-cli releases list\n',
  );
  assert.match(f.check().errors.join('\n'), /locked local tools/u);
});

test('runs sentry-cli from the checked-out node_modules for older refs', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/release-test.yml',
    'jobs:\n  build:\n    steps:\n      - run: yarn exec sentry-cli releases new 1\n',
  );
  assert.match(f.check().errors.join('\n'), /node_modules\/\.bin/u);
  f.write(
    '.github/workflows/release-test.yml',
    'jobs:\n  build:\n    steps:\n      - run: node_modules/.bin/sentry-cli releases new 1\n',
  );
  assert.deepEqual(f.check().errors, []);
});

test('requires release steps to call the Yarn release the repository ships', (t) => {
  const f = fixture(t);
  const install = (release) =>
    `jobs:\n  build:\n    steps:\n      - run: node ../../../.yarn/releases/${release} install --immutable\n`;
  f.write('.github/workflows/release-test.yml', install('yarn-4.12.0.cjs'));
  assert.match(
    f.check().errors.join('\n'),
    /release \.yarn\/releases\/yarn-4\.18\.1\.cjs, not \.yarn\/releases\/yarn-4\.12\.0\.cjs/u,
  );
  f.write('.github/workflows/release-test.yml', install('yarn-4.18.1.cjs'));
  assert.deepEqual(f.check().errors, []);
  f.write('.yarnrc.yml', 'yarnPath: .yarn/bin/yarn-4.18.1.cjs\n');
  assert.match(
    f.check().errors.join('\n'),
    /release \.yarn\/bin\/yarn-4\.18\.1\.cjs, not \.yarn\/releases\/yarn-4\.18\.1\.cjs/u,
  );
});

test('checks cache-refresh because release jobs reuse its package archive cache', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/cache-refresh.yml',
    'jobs:\n  refresh:\n    steps:\n      - uses: actions/cache/save@v4\n',
  );
  assert.match(
    f.check().errors.join('\n'),
    /cache-refresh\.yml: unpinned action actions\/cache\/save@v4/u,
  );
});

test('rejects EAS action installers even when their action is pinned', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/release-test.yml',
    `jobs:\n  build:\n    steps:\n      - uses: expo/expo-github-action@${SHA}\n        with:\n          eas-version: latest\n`,
  );
  assert.match(f.check().errors.join('\n'), /locked CI EAS project/u);
});

test('requires exact EAS version, matching integrity and disabled install hooks', (t) => {
  const f = fixture(t);
  f.write(
    '.github/tools/eas-cli/package.json',
    '{"dependencies":{"eas-cli":"^27.2.0"}}',
  );
  assert.match(f.check().errors.join('\n'), /exact version/u);
  f.write(
    '.github/tools/eas-cli/package.json',
    '{"dependencies":{"eas-cli":"27.2.0"}}',
  );
  f.write(
    '.github/tools/eas-cli/yarn.lock',
    '"eas-cli@npm:27.2.0":\n  version: 27.2.0\n',
  );
  assert.match(f.check().errors.join('\n'), /checksummed/u);
  f.write(
    '.github/tools/eas-cli/.yarnrc.yml',
    'enableScripts: true\nafterInstall: yarn postinstall\n',
  );
  assert.match(f.check().errors.join('\n'), /disable dependency scripts/u);
});

test('forbids snapshot install mode in privileged release, reusable release, and cache-refresh workflows', (t) => {
  for (const manifestName of ['action.yml', 'action.yaml']) {
    const f = fixture(t);
    f.write(
      `.github/actions/install-dependencies/${manifestName}`,
      'runs:\n  using: composite\n  steps:\n    - run: echo ok\n',
    );
    f.write(
      '.github/workflows/release-test.yml',
      'jobs:\n  build:\n    uses: ./.github/workflows/build-helper.yml\n  direct:\n    steps:\n      - uses: ./.github/actions/install-dependencies\n        with:\n          mode: snapshot\n',
    );
    f.write(
      '.github/workflows/build-helper.yml',
      'jobs:\n  render:\n    steps:\n      - uses: ./.github/actions/install-dependencies\n        with:\n          mode: snapshot\n',
    );
    f.write(
      '.github/workflows/lint.yml',
      'jobs:\n  lint:\n    steps:\n      - uses: ./.github/actions/install-dependencies\n        with:\n          mode: snapshot\n',
    );
    const errors = f.check().errors;
    assert.equal(errors.length, 2);
    assert.match(
      errors.join('\n'),
      /release-test\.yml: privileged release\/cache workflows .* must use strict install mode, not snapshot/u,
    );
    assert.match(
      errors.join('\n'),
      /build-helper\.yml: privileged release\/cache workflows .* must use strict install mode, not snapshot/u,
    );
  }
});

test('checks both CLI entry points and rejects implicit secret inheritance', (t) => {
  const f = fixture(t);
  f.write(
    '.github/workflows/cli-publish.yml',
    'jobs:\n  standalone:\n    uses: ./.github/workflows/cli-macos-standalone.yml\n    secrets: inherit\n',
  );
  f.write(
    '.github/workflows/cli-macos-standalone.yml',
    'jobs:\n  package:\n    steps:\n      - uses: actions/checkout@v4\n',
  );
  const { errors } = f.check();
  assert.equal(errors.length, 2);
  assert.match(errors.join('\n'), /pass named secrets to standalone/u);
  assert.match(errors.join('\n'), /unpinned action actions\/checkout@v4/u);
});
