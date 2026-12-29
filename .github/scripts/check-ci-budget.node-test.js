/* cspell:words lavamoat prebundle codacy trivy codeql aquasecurity */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const YAML = require('yaml');

const { checkCiBudget } = require('./check-ci-budget');

function createFixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-budget-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const defaults = {
    '.github/actions/install-dependencies/action.yml': `
name: Install Dependencies
inputs:
  mode:
    default: 'strict'
  check-cache:
    default: 'false'
runs:
  using: composite
  steps: []
`,
    '.github/workflows/lint.yml': `
name: 01-lint
on:
  pull_request:
    branches: [x]
jobs:
  lint:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262
        with:
          lfs: false
      - uses: ./.github/actions/install-dependencies
        with:
          mode: snapshot
`,
  };
  for (const [relPath, content] of Object.entries({ ...defaults, ...files })) {
    const abs = path.join(root, relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content.trimStart());
  }
  return root;
}

test('passes on the real repository workflows', () => {
  const repoRoot = path.resolve(__dirname, '../..');
  const { errors } = checkCiBudget(repoRoot);
  assert.deepEqual(errors, []);
});

for (const platform of ['ios-simulator', 'android']) {
  test(`protects ${platform} dev shell queues and requires a successful exact-tag miss before building`, (t) => {
    const relPath = `.github/workflows/mobile-dev-shell-${platform}.yml`;
    const source = fs.readFileSync(
      path.join(__dirname, '../..', relPath),
      'utf8',
    );
    const root = createFixture(t, {
      '.github/workflows/dev-artifacts-dispatch.yml': `
name: Dispatch
on:
  push:
    branches: [x]
jobs:
  shell:
    uses: ./${relPath}
`,
      [relPath]: source,
    });
    assert.deepEqual(checkCiBudget(root).errors, []);
    const mutations = {
      'workflow groups only by ref': ({ concurrency }) => {
        concurrency.group = `shell-\${{ github.ref }}`;
      },
      'workflow cancels running builds': ({ concurrency }) => {
        concurrency['cancel-in-progress'] = true;
      },
      'Linux lookup loses the supplied tag': ({ jobs }) => {
        delete jobs.resolve.steps.find(({ id }) => id === 'shell').env
          .EXPECTED_SHELL_TAG;
      },
      'Linux lookup no longer gates the build job': (_doc, build) => {
        build.if = 'always()';
      },
      'build queue can replace distinct tags sharing a compatible shell': (
        _doc,
        build,
      ) => {
        delete build.concurrency.queue;
      },
      'build recheck swallows lookup failures': (_doc, build) => {
        build.steps.find(({ id }) => id === 'shell')['continue-on-error'] =
          true;
      },
      'native install proceeds after a lookup failure': (_doc, build) => {
        build.steps.find(({ name }) =>
          ['Install Dep', 'Install dependencies'].includes(name),
        ).if = 'always()';
      },
      'publishing no longer requires x': (_doc, build) => {
        build.steps.find(({ name }) => name.startsWith('Publish ')).if =
          "steps.shell.outputs.exists == 'false'";
      },
    };
    for (const [description, mutate] of Object.entries(mutations)) {
      const parsed = YAML.parse(source);
      mutate(parsed, parsed.jobs[`build-${platform}-dev-shell`]);
      fs.writeFileSync(path.join(root, relPath), YAML.stringify(parsed));
      assert.ok(
        checkCiBudget(root).errors.some((error) =>
          error.includes('DevShell queue'),
        ),
        description,
      );
    }
  });
}

test('rejects removing snapshot mode or enabling check-cache on core PR workflows', (t) => {
  const root = createFixture(t, {
    '.github/workflows/lint.yml': `
name: 01-lint
on:
  pull_request:
    branches: [x]
jobs:
  lint:
    runs-on: ubuntu-24.04
    steps:
      - uses: ./.github/actions/install-dependencies
        with:
          mode: strict
          check-cache: 'true'
`,
  });
  const { errors } = checkCiBudget(root);
  assert.ok(
    errors.some((e) =>
      e.includes('must invoke install-dependencies with mode: snapshot'),
    ),
  );
  assert.ok(errors.some((e) => e.includes('must not enable check-cache')));
});

test('rejects unauthorized push-to-x and pull_request-to-x workflows', (t) => {
  const root = createFixture(t, {
    '.github/workflows/new-heavy-scan.yml': `
name: Heavy Scan
on:
  push:
    branches: [x]
  pull_request:
    branches: [x]
jobs:
  scan:
    runs-on: ubuntu-24.04
    steps: []
`,
  });
  const { errors } = checkCiBudget(root);
  assert.ok(errors.some((e) => e.includes('unauthorized push-to-x trigger')));
  assert.ok(
    errors.some((e) => e.includes('unauthorized pull_request-to-x trigger')),
  );
});

test('guards release-ota-base-archive push-to-x trigger to approval paths, protected branches, and Linux runners', (t) => {
  const relPath = '.github/workflows/release-ota-base-archive.yml';
  const source = fs.readFileSync(
    path.join(__dirname, '../..', relPath),
    'utf8',
  );
  const root = createFixture(t, { [relPath]: source });
  assert.deepEqual(checkCiBudget(root).errors, []);

  const mutations = {
    'drops paths filter on push': (doc) => {
      delete doc.on.push.paths;
    },
    'broadens paths filter beyond approval JSON': (doc) => {
      doc.on.push.paths = ['.github/ota-base-approvals/**'];
    },
    'adds extra path to push filter': (doc) => {
      doc.on.push.paths.push('packages/**');
    },
    'broadens branches to include hotfix/*': (doc) => {
      doc.on.push.branches.push('hotfix/*');
    },
    'switches archive-base to macOS runner': (doc) => {
      doc.jobs['archive-base']['runs-on'] = 'macos-26';
    },
    'switches resolve-targets to Windows runner': (doc) => {
      doc.jobs['resolve-targets']['runs-on'] = 'windows-2022';
    },
    'drops github.ref_protected guard on resolve-targets': (doc) => {
      doc.jobs['resolve-targets'].if = "github.event_name == 'push'";
    },
    'drops protected publish environment on archive-base': (doc) => {
      delete doc.jobs['archive-base'].environment;
    },
  };

  for (const [description, mutate] of Object.entries(mutations)) {
    const parsed = YAML.parse(source);
    mutate(parsed);
    fs.writeFileSync(path.join(root, relPath), YAML.stringify(parsed));
    const { errors } = checkCiBudget(root);
    assert.ok(
      errors.some((e) => e.includes('OTA base archive push-to-x trigger')),
      `expected CI budget rejection when mutation: ${description}`,
    );
  }
});

test('rejects duplicate reusable-workflow concurrency groups with cancel-in-progress', (t) => {
  const root = createFixture(t, {
    '.github/workflows/dev-artifacts-dispatch.yml': `
name: Dispatch
on:
  push:
    branches: [x]
jobs:
  call-web:
    concurrency:
      group: web-embed-\${{ github.ref }}
      cancel-in-progress: true
    uses: ./.github/workflows/web-embed-prebundle.yml
`,
    '.github/workflows/web-embed-prebundle.yml': `
name: Web Embed
on:
  workflow_call:
concurrency:
  group: web-embed-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-24.04
    steps: []
`,
  });
  const { errors } = checkCiBudget(root);
  assert.ok(errors.some((e) => e.includes('duplicates concurrency group')));
});

test('rejects macOS dispatched workflow with cancel-in-progress: false and PR fetch-depth: 0 / lfs: true', (t) => {
  const root = createFixture(t, {
    '.github/workflows/dev-artifacts-dispatch.yml': `
name: Dispatch
on:
  push:
    branches: [x]
jobs:
  ios:
    uses: ./.github/workflows/mobile-dev-shell-ios-simulator.yml
`,
    '.github/workflows/mobile-dev-shell-ios-simulator.yml': `
name: iOS Shell
on:
  workflow_call:
concurrency:
  group: ios-shell-\${{ github.ref }}
  cancel-in-progress: false
jobs:
  build:
    runs-on: macos-26
    steps: []
`,
    '.github/workflows/unittest.yml': `
name: Unit Test
on:
  pull_request:
    branches: [x]
jobs:
  test:
    runs-on: ubuntu-24.04
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262
        with:
          fetch-depth: 0
          lfs: true
      - uses: ./.github/actions/install-dependencies
        with:
          mode: snapshot
`,
  });
  const { errors } = checkCiBudget(root);
  assert.ok(errors.some((e) => e.includes('macOS workflow')));
  assert.ok(errors.some((e) => e.includes('fetch-depth: 0')));
  assert.ok(errors.some((e) => e.includes('lfs: true')));
});

test('rejects cache-busting Trivy and CodeQL settings', (t) => {
  const root = createFixture(t, {
    '.github/workflows/trivy.yml': `
name: Trivy
on:
  pull_request:
    branches: [x]
jobs:
  scan:
    runs-on: ubuntu-24.04
    steps:
      - uses: aquasecurity/trivy-action@ed142fd0673e97e23eac54620cfb913e5ce36c25
        with:
          cache: true
`,
    '.github/workflows/codeql.yml': `
name: CodeQL
on:
  pull_request:
    branches: [x]
jobs:
  analyze:
    runs-on: ubuntu-24.04
    steps:
      - uses: github/codeql-action/init@915412ff23e8b7659517e607487dbeae018f2934
        with:
          languages: java-kotlin
`,
  });
  const { errors } = checkCiBudget(root);
  assert.ok(
    errors.some((e) => e.includes('trivy-action must set cache: false')),
  );
  assert.ok(errors.some((e) => e.includes('dependency-caching: none')));
  assert.ok(errors.some((e) => e.includes('trap-caching: false')));
});

test('rejects missing snapshot action, missing macOS cancel-in-progress, and respects branch exclusions', (t) => {
  const root = createFixture(t, {
    '.github/workflows/lint.yml': `
name: 01-lint
on:
  pull_request:
    branches: [x]
jobs:
  lint:
    runs-on: ubuntu-24.04
    steps:
      - run: yarn install --immutable
`,
    '.github/workflows/dev-artifacts-dispatch.yml': `
name: Dispatch
on:
  push:
    branches: [x]
jobs:
  ios:
    uses: ./.github/workflows/mobile-dev-shell-ios-simulator.yml
`,
    '.github/workflows/mobile-dev-shell-ios-simulator.yml': `
name: iOS Shell
on:
  workflow_call:
concurrency:
  group: ios-shell-\${{ github.ref }}
jobs:
  build:
    runs-on: macos-26
    steps: []
`,
    '.github/workflows/non-x-only.yml': `
name: Non X Only
on:
  push:
    branches-ignore: [x]
  pull_request:
    branches: ['*', '!x']
jobs:
  check:
    runs-on: ubuntu-24.04
    steps: []
`,
  });
  const { errors } = checkCiBudget(root);
  assert.ok(
    errors.some((e) =>
      e.includes(
        'core PR workflow must install dependencies via ./.github/actions/install-dependencies',
      ),
    ),
  );
  assert.ok(errors.some((e) => e.includes('macOS workflow')));
  assert.ok(!errors.some((e) => e.includes('non-x-only.yml')));
});
