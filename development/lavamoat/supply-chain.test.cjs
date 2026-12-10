// cspell:ignore Syml npath fslib lavamoat NAPI

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { stripVTControlCharacters } = require('node:util');

const { packageManager } = require('../../package.json');

const checker = require('./supply-chain.cjs');

const root = path.resolve(__dirname, '../..');
const yarn = path.join(
  root,
  '.yarn/releases',
  `${packageManager.replace('@', '-')}.cjs`,
);

function json(filename, value) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, `${JSON.stringify(value, null, 2)}\n`);
}

function fixture(t) {
  const directory = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-supply-chain-')),
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.mkdirSync(path.join(directory, 'development/lavamoat'), {
    recursive: true,
  });
  for (const filename of [
    'supply-chain.cjs',
    'supply-chain-plugin.cjs',
    'error.cjs',
  ]) {
    fs.copyFileSync(
      path.join(__dirname, filename),
      path.join(directory, 'development/lavamoat', filename),
    );
  }
  fs.writeFileSync(
    path.join(directory, '.yarnrc.yml'),
    [
      'enableScripts: false',
      'enableGlobalCache: false',
      'enableMirror: false',
      'enableTelemetry: false',
      'nodeLinker: node-modules',
      'plugins:',
      '  - path: development/lavamoat/supply-chain-plugin.cjs',
      '',
    ].join('\n'),
  );
  json(path.join(directory, checker.POLICY_PATH), { version: 1, packages: [] });
  fs.writeFileSync(
    path.join(directory, 'yarn.lock'),
    '__metadata:\n  version: 8\n',
  );
  return directory;
}

function run(directory, ...args) {
  return spawnSync(process.execPath, [yarn, ...args], {
    cwd: directory,
    env: {
      ...process.env,
      YARN_IGNORE_PATH: '1',
      YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
      YARN_ENABLE_GLOBAL_CACHE: 'false',
      YARN_ENABLE_MIRROR: 'false',
      YARN_ENABLE_NETWORK: 'false',
      // The outer Yarn script forces this false; each fixture must exercise its
      // own effective enableScripts setting, including rejection of true.
      YARN_ENABLE_SCRIPTS: undefined,
      npm_lifecycle_event: undefined,
      npm_package_json: undefined,
    },
    encoding: 'utf8',
    timeout: 30_000,
  });
}

function traceEnvironments(directory) {
  fs.writeFileSync(
    path.join(directory, 'environment-trace.cjs'),
    `module.exports = {
      name: 'environment-trace',
      factory(require) {
        const fs = require('node:fs');
        const path = require('node:path');
        const { npath } = require('@yarnpkg/fslib');
        return { hooks: { setupScriptEnvironment(project, env) {
          fs.appendFileSync(path.join(npath.fromPortablePath(project.cwd), 'ENVIRONMENT'),
            JSON.stringify({ manifest: env.npm_package_json, lifecycle: env.npm_lifecycle_event || null }) + '\\n');
        } } };
      }
    };\n`,
  );
  fs.appendFileSync(
    path.join(directory, '.yarnrc.yml'),
    '  - path: environment-trace.cjs\n',
  );
  return () =>
    fs
      .readFileSync(path.join(directory, 'ENVIRONMENT'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
}

function postProcessing(directory) {
  fs.copyFileSync(
    path.join(root, '.yarn/plugins/@yarnpkg/plugin-after-install.cjs'),
    path.join(directory, 'after-install.cjs'),
  );
  fs.appendFileSync(
    path.join(directory, '.yarnrc.yml'),
    [
      '  - path: after-install.cjs',
      'afterInstall: node post-processing.cjs',
      '',
    ].join('\n'),
  );
  fs.writeFileSync(
    path.join(directory, 'post-processing.cjs'),
    "require('node:fs').writeFileSync('AFTER_INSTALL_RAN', 'yes');\n",
  );
  return path.join(directory, 'AFTER_INSTALL_RAN');
}

function approve(directory, allow) {
  const result = run(directory, 'supply-chain', 'inventory');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const policy = JSON.parse(result.stdout);
  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, 'package.json')),
  );
  manifest.dependenciesMeta = {};
  for (const entry of policy.packages) {
    entry.allow = allow;
    entry.reason = 'Reviewed local test fixture.';
    if (allow && !entry.resolution.includes('@workspace:')) {
      const name = /^(.+)@(?:file|npm):/.exec(entry.resolution)[1];
      manifest.dependenciesMeta[`${name}@${entry.version}`] = { built: true };
    }
  }
  json(path.join(directory, checker.POLICY_PATH), policy);
  json(path.join(directory, 'package.json'), manifest);
  return policy;
}

test('Yarn disables unknown workspace-only dependencies and executes only reviewed exact versions', (t) => {
  const directory = fixture(t);
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
    workspaces: ['apps/*'],
  });
  json(path.join(directory, 'apps/mobile/package.json'), {
    name: 'mobile-fixture',
    version: '1.0.0',
    devDependencies: { 'install-fixture': 'file:../../fixture' },
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'install-fixture',
    version: '1.0.0',
    scripts: {
      postinstall: "node -e \"require('fs').writeFileSync('RAN', 'yes')\"",
    },
  });
  const marker = path.join(directory, 'node_modules/install-fixture/RAN');
  let result = run(directory, 'install');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /explicit review decision/);
  assert.equal(fs.existsSync(marker), false);
  approve(directory, false);
  result = run(directory, 'install');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.existsSync(marker), false);
  approve(directory, true);
  result = run(directory, 'install');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.existsSync(marker), true);

  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, 'package.json')),
  );
  manifest.dependenciesMeta = { 'install-fixture': { built: true } };
  json(path.join(directory, 'package.json'), manifest);
  result = run(directory, 'install');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /Unreviewed or unpinned built:true/);
});

test('Yarn blocks modified lifecycle text before execution and refuses to carry approval into inventory', (t) => {
  const directory = fixture(t);
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
    dependencies: { 'install-fixture': 'file:./fixture' },
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'install-fixture',
    version: '1.0.0',
    scripts: { install: 'node -e "process.exit(0)"' },
  });
  run(directory, 'install');
  approve(directory, true);
  const installedPath = path.join(
    directory,
    'node_modules/install-fixture/package.json',
  );
  const installed = JSON.parse(fs.readFileSync(installedPath));
  installed.scripts.install =
    "node -e \"require('fs').writeFileSync('UNREVIEWED', 'yes')\"";
  json(installedPath, installed);
  const result = run(directory, 'rebuild', 'install-fixture');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /Reviewed scripts changed/);
  assert.equal(
    fs.existsSync(
      path.join(directory, 'node_modules/install-fixture/UNREVIEWED'),
    ),
    false,
  );
  const proposed = run(directory, 'supply-chain', 'inventory');
  assert.equal(proposed.status, 0, proposed.stdout + proposed.stderr);
  assert.equal(JSON.parse(proposed.stdout).packages[0].allow, false);
});

test('implicit binding.gyp is inventoried and guarded without a lifecycle event', (t) => {
  const directory = fixture(t);
  const environments = traceEnvironments(directory);
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
    dependencies: { 'native-fixture': 'file:./fixture' },
    scripts: { 'node-gyp': 'node -e "process.exit(0)"' },
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'native-fixture',
    version: '1.0.0',
  });
  fs.writeFileSync(
    path.join(directory, 'fixture/binding.gyp'),
    '{"targets": []}\n',
  );
  const initial = run(directory, 'install');
  assert.notEqual(initial.status, 0);
  const policy = approve(directory, true);
  assert.equal(policy.packages[0].implicitNodeGyp, true);
  assert.deepEqual(policy.packages[0].scripts, { install: 'node-gyp rebuild' });
  const result = run(directory, 'install');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(
    environments().some(
      (env) =>
        env.manifest ===
          path.join(directory, 'node_modules/native-fixture/package.json') &&
        env.lifecycle === null,
    ),
  );

  const actualDirectory = path.join(directory, 'node_modules/native-fixture');
  const actual = { ...policy.packages[0], directory: actualDirectory };
  const context = {
    root: directory,
    resolutions: new Map([
      [
        actual.resolution,
        { version: actual.version, checksum: actual.checksum },
      ],
    ]),
    approvals: new Map([[actual.resolution, { ...actual, allow: false }]]),
    parseSyml: () => ({
      __metadata: { version: 1 },
      [actual.resolution]: { locations: ['node_modules/native-fixture'] },
    }),
  };
  assert.throws(
    () =>
      checker.checkExecution(
        context,
        path.join(actualDirectory, 'package.json'),
      ),
    /Lifecycle execution is denied/,
  );
});

test('all explicit lifecycle events provide a package manifest; missing metadata fails closed', (t) => {
  const directory = fixture(t);
  const environments = traceEnvironments(directory);
  const scripts = Object.fromEntries(
    ['preinstall', 'install', 'postinstall'].map((event) => [
      event,
      'node -e "process.exit(0)"',
    ]),
  );
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    version: '1.0.0',
    private: true,
    dependencies: { 'lifecycle-fixture': 'file:./fixture' },
    scripts,
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'lifecycle-fixture',
    version: '1.0.0',
    scripts,
  });
  run(directory, 'install');
  approve(directory, true);
  const result = run(directory, 'install');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const manifest of [
    path.join(directory, 'package.json'),
    path.join(directory, 'node_modules/lifecycle-fixture/package.json'),
  ]) {
    assert.deepEqual(
      environments()
        .filter((env) => env.manifest === manifest)
        .map((env) => env.lifecycle),
      ['preinstall', 'install', 'postinstall'],
    );
  }
  for (const event of ['preinstall', 'install', 'postinstall']) {
    assert.throws(
      () => checker.checkExecution({}, undefined, event),
      /Cannot identify package before/,
    );
  }
});

test('manual setup validates the complete installed inventory before post-processing', (t) => {
  const directory = fixture(t);
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
    dependencies: { 'unreviewed-fixture': 'file:./fixture' },
    scripts: {
      'setup:dependencies':
        "node -e \"require('fs').writeFileSync('SETUP_RAN', 'yes')\"",
    },
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'unreviewed-fixture',
    version: '1.0.0',
    scripts: { postinstall: 'node -e "process.exit(0)"' },
  });
  run(directory, 'install');
  const result = run(directory, 'setup:dependencies');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /explicit review decision/);
  assert.equal(fs.existsSync(path.join(directory, 'SETUP_RAN')), false);
  approve(directory, false);
  const approved = run(directory, 'setup:dependencies');
  assert.equal(approved.status, 0, approved.stdout + approved.stderr);
  assert.equal(fs.existsSync(path.join(directory, 'SETUP_RAN')), true);
});

test('official lockfile-only mode skips linking and post-processing without admitting scripts', (t) => {
  const directory = fixture(t);
  const afterInstallMarker = postProcessing(directory);
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
    dependencies: { 'unreviewed-fixture': 'file:./fixture' },
    scripts: {
      'setup:dependencies':
        "node -e \"require('fs').writeFileSync('SETUP_RAN', 'yes')\"",
    },
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'unreviewed-fixture',
    version: '1.0.0',
    scripts: {
      postinstall: "node -e \"require('fs').writeFileSync('RAN', 'yes')\"",
    },
  });
  const result = run(directory, 'install', '--mode=update-lockfile');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(
    stripVTControlCharacters(result.stdout),
    /Skipped due to mode=update-lockfile/,
  );
  assert.match(
    fs.readFileSync(path.join(directory, 'yarn.lock'), 'utf8'),
    /unreviewed-fixture@file:/,
  );
  assert.equal(fs.existsSync(path.join(directory, 'node_modules')), false);
  assert.equal(fs.existsSync(afterInstallMarker), false);
  const manual = run(directory, 'setup:dependencies');
  assert.notEqual(manual.status, 0);
  assert.match(manual.stdout, /installation is incomplete/);
  assert.equal(fs.existsSync(path.join(directory, 'SETUP_RAN')), false);

  for (const options of [[], ['--mode=skip-build']]) {
    const install = run(directory, 'install', ...options);
    assert.notEqual(install.status, 0);
    assert.match(install.stdout, /explicit review decision/);
    assert.equal(fs.existsSync(afterInstallMarker), false);
    assert.equal(
      fs.existsSync(
        path.join(directory, 'node_modules/unreviewed-fixture/RAN'),
      ),
      false,
    );
  }
  approve(directory, false);
  const approved = run(directory, 'install');
  assert.equal(approved.status, 0, approved.stdout + approved.stderr);
  assert.equal(fs.existsSync(afterInstallMarker), true);
});

test('normal and skip-build modes reject missing install state before the later after-install plugin', (t) => {
  for (const options of [[], ['--mode=skip-build']]) {
    const directory = fixture(t);
    json(path.join(directory, 'package.json'), {
      name: 'supply-chain-fixture',
      private: true,
    });
    fs.writeFileSync(
      path.join(directory, 'damage-state.cjs'),
      `module.exports = {
        name: 'damage-state',
        factory(require) {
          const fs = require('node:fs');
          const path = require('node:path');
          const { npath } = require('@yarnpkg/fslib');
          return { hooks: { validateProjectAfterInstall(project) {
            fs.unlinkSync(path.join(npath.fromPortablePath(project.cwd), 'node_modules/.yarn-state.yml'));
          } } };
        }
      };\n`,
    );
    fs.appendFileSync(
      path.join(directory, '.yarnrc.yml'),
      '  - path: damage-state.cjs\n',
    );
    const afterInstallMarker = postProcessing(directory);
    const result = run(directory, 'install', ...options);
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /installation is incomplete/);
    assert.equal(fs.existsSync(afterInstallMarker), false);
  }
});

test('lockfile-only mode preserves configuration and Git admission before resolution or fetch', (t) => {
  for (const invalid of ['scripts', 'git']) {
    const directory = fixture(t);
    json(path.join(directory, 'package.json'), {
      name: 'supply-chain-fixture',
      private: true,
      ...(invalid === 'git'
        ? {
            dependencies: { unsafe: 'https://github.com/unknown/package#main' },
          }
        : {}),
    });
    if (invalid === 'scripts') {
      const config = path.join(directory, '.yarnrc.yml');
      fs.writeFileSync(
        config,
        fs
          .readFileSync(config, 'utf8')
          .replace('enableScripts: false', 'enableScripts: true'),
      );
    }
    const result = run(directory, 'install', '--mode=update-lockfile');
    assert.notEqual(result.status, 0);
    assert.match(
      result.stdout,
      invalid === 'scripts' ? /enableScripts/ : /HTTPS and a full commit SHA/,
    );
    assert.doesNotMatch(result.stdout, /Request to|git clone/);
    assert.equal(fs.existsSync(path.join(directory, 'node_modules')), false);
  }
});

test('standalone EAS CLI validates its own lockfile and denies unreviewed lifecycle execution', (t) => {
  const directory = fixture(t);
  const easProject = path.join(directory, '.github/tools/eas-cli');
  const manifestFile = path.join(easProject, 'package.json');
  const manifest = { name: '@onekeyhq/ci-eas-cli', private: true };
  json(path.join(directory, 'package.json'), { name: 'supply-chain-fixture' });
  json(manifestFile, manifest);
  json(path.join(easProject, checker.POLICY_PATH), {
    version: 1,
    packages: [],
  });
  fs.writeFileSync(
    path.join(easProject, 'yarn.lock'),
    '__metadata:\n  version: 8\n',
  );

  const install = run(easProject, 'install');
  assert.equal(install.status, 0, install.stdout + install.stderr);
  const check = run(easProject, 'supply-chain', 'check');
  assert.equal(check.status, 0, check.stdout + check.stderr);

  json(manifestFile, {
    ...manifest,
    dependenciesMeta: { 'unreviewed@1.0.0': { built: true } },
  });
  const denied = run(easProject, 'install');
  assert.notEqual(denied.status, 0);
  assert.match(denied.stdout, /Unreviewed or unpinned built:true/);
});

test('incomplete node_modules fails closed instead of silently omitting dependencies', (t) => {
  const directory = fixture(t);
  const context = { root: directory, parseSyml: JSON.parse };
  assert.throws(
    () => checker.readInstalled(context),
    /installation is incomplete/,
  );
});
test('reviewed optional dependency failures keep Yarn native optional semantics', (t) => {
  const directory = fixture(t);
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
    optionalDependencies: { 'optional-fixture': 'file:./fixture' },
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'optional-fixture',
    version: '1.0.0',
    scripts: { install: 'node -e "process.exit(1)"' },
  });
  run(directory, 'install');
  approve(directory, true);
  const result = run(directory, 'install');
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /couldn't be built successfully/);
});

test('published files under build/ are verified; generated outputs do not replace their hashes', (t) => {
  const directory = fixture(t);
  const packageDirectory = path.join(directory, 'fixture');
  json(path.join(packageDirectory, 'package.json'), {
    name: 'conditional-fixture',
    version: '1.0.0',
    scripts: { install: 'node build/payload.js' },
  });
  fs.mkdirSync(path.join(packageDirectory, 'build'), { recursive: true });
  fs.writeFileSync(
    path.join(packageDirectory, 'build/payload.js'),
    'process.exit(0);\n',
  );
  const archivePath = path.join(directory, 'conditional-fixture-1.0.0.zip');
  fs.writeFileSync(archivePath, 'reviewed-archive-bytes');
  const archiveSha512 = require('node:crypto')
    .createHash('sha512')
    .update('reviewed-archive-bytes')
    .digest('hex');
  const expected = checker.publishedFileHashes(packageDirectory, {
    'build/payload.js': '',
    'package.json': '',
  });
  const resolution = 'conditional-fixture@npm:1.0.0';
  const context = {
    root: directory,
    resolutions: new Map([[resolution, { version: '1.0.0' }]]),
    approvals: new Map([
      [
        resolution,
        {
          resolution,
          version: '1.0.0',
          scripts: { install: 'node build/payload.js' },
          implicitNodeGyp: false,
          checksum: null,
          allow: true,
          fileHashes: expected,
          archiveSha512,
        },
      ],
    ]),
    resolveArchivePath: () => archivePath,
    parseSyml: () => ({
      __metadata: { version: 1 },
      [resolution]: { locations: ['fixture'] },
    }),
  };
  json(path.join(directory, 'node_modules/.yarn-state.yml'), {});
  checker.checkExecution(
    context,
    path.join(packageDirectory, 'package.json'),
    'install',
  );
  // Pre-existing unexpected files (including build outputs left by a prior
  // rejected archive) must be rejected before running the lifecycle script.
  fs.writeFileSync(
    path.join(packageDirectory, 'build/generated-output'),
    'generated',
  );
  assert.throws(
    () =>
      checker.checkExecution(
        context,
        path.join(packageDirectory, 'package.json'),
        'install',
      ),
    /Unexpected file in checksum-less package: build\/generated-output/,
  );
  // Once installed, generated build outputs are permitted by checkInstalled
  // while published files under build/ remain verified and extra non-build
  // files are still rejected.
  assert.deepEqual(
    checker.publishedFileHashes(packageDirectory, expected),
    expected,
  );
  checker.checkInstalled(context);
  fs.writeFileSync(path.join(packageDirectory, 'unreviewed.js'), 'evil();\n');
  assert.throws(
    () => checker.checkInstalled(context),
    /Unexpected file in checksum-less package: unreviewed\.js/,
  );
  fs.rmSync(path.join(packageDirectory, 'unreviewed.js'));
  fs.rmSync(path.join(packageDirectory, 'build/generated-output'));
  fs.writeFileSync(archivePath, 'tampered-archive-with-extra-native-binary');
  assert.throws(
    () =>
      checker.checkExecution(
        context,
        path.join(packageDirectory, 'package.json'),
        'install',
      ),
    /Reviewed archiveSha512 changed/,
  );
  fs.rmSync(archivePath);
  assert.throws(
    () =>
      checker.checkExecution(
        context,
        path.join(packageDirectory, 'package.json'),
        'install',
      ),
    /Missing fetched archive/,
  );
  fs.writeFileSync(archivePath, 'reviewed-archive-bytes');
  fs.writeFileSync(
    path.join(packageDirectory, 'build/payload.js'),
    'process.exit(1);\n',
  );
  assert.notDeepEqual(
    checker.publishedFileHashes(packageDirectory, expected),
    expected,
  );
  assert.throws(
    () =>
      checker.checkExecution(
        context,
        path.join(packageDirectory, 'package.json'),
        'install',
      ),
    /Reviewed fileHashes changed/,
  );
});

test('non-GitHub hosts, floating Git refs and unapproved new transitive Git dependencies fail before fetching', (t) => {
  const sha = '1'.repeat(40);
  for (const specifier of [
    `https://gitlab.com/team/package.git#${sha}`,
    `git+https://github.com/team/package.git#${sha}`,
    'https://github.com/team/package#main',
    `ssh://git@example.com/team/package.git#${sha}`,
    'team/package#main',
    'exec:./unreviewed-generator.js',
  ]) {
    assert.throws(
      () => checker.gitUrl(specifier),
      /HTTPS and a full commit SHA/,
    );
  }
  assert.throws(
    () =>
      checker.gitUrl(
        'patch:package@https%3A%2F%2Fgithub.com%2Fteam%2Fpackage%23main#./change.patch',
      ),
    /Patched dependencies must reference npm registry sources/,
  );
  assert.equal(
    checker.gitUrl('patch:package@npm%3A1.0.0#./change.patch'),
    null,
  );
  const directory = fixture(t);
  json(path.join(directory, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
    dependencies: { 'dependency-fixture': 'file:./fixture' },
  });
  json(path.join(directory, 'fixture/package.json'), {
    name: 'dependency-fixture',
    version: '1.0.0',
    dependencies: {
      'new-git-dependency': `https://github.com/unknown/package#${sha}`,
    },
  });
  const result = run(directory, 'install');
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /Review new Git source before install/);
  assert.doesNotMatch(result.stdout, /Request to|git clone/);
});

test('an approved Git selector requires an active locked commit and checksum', () => {
  const range = 'https://github.com/team/package#legacy';
  const descriptor = `package@${range}`;
  const resolution = `package@https://github.com/team/package.git#commit=${'1'.repeat(
    40,
  )}`;
  const checksum = '10/reviewed-archive';
  const context = {
    gitDependencies: [{ lockDescriptor: descriptor, resolution, checksum }],
    resolutions: new Map([[resolution, { checksum }]]),
  };
  const locked = { descriptor, resolution, checksum };
  checker.checkGitSpecifier(context, range, locked);
  for (const activeLock of [
    undefined,
    { ...locked, descriptor: `other@${range}` },
    { ...locked, resolution: resolution.replace(/1$/, '2') },
    { ...locked, checksum: '10/unreviewed' },
  ]) {
    assert.throws(
      () => checker.checkGitSpecifier(context, range, activeLock),
      /HTTPS and a full commit SHA/,
    );
  }
  context.resolutions.delete(resolution);
  assert.throws(
    () => checker.checkGitSpecifier(context, range, locked),
    /HTTPS and a full commit SHA/,
  );
});

// Golden digests from the independent Python provenance audit.
test('platform digest matches canonical UTF-16 path order', (t) => {
  const directory = fixture(t);
  const packageDir = path.join(directory, 'package');
  fs.mkdirSync(path.join(packageDir, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(packageDir, 'z.txt'), 'first');
  fs.writeFileSync(path.join(packageDir, '\u{1f600}.txt'), 'second');
  fs.writeFileSync(path.join(packageDir, '\ue000.txt'), 'third');
  fs.writeFileSync(path.join(packageDir, 'nested/readme.md'), 'fourth');
  assert.equal(
    checker.platformBinaryDigest(packageDir),
    'd406af09d8e3c167dfabc8a700e5645e2644be13621ae3395f8c0dd37c188244',
  );
});

test(
  'platform digest matches canonical JSON path escaping',
  { skip: process.platform === 'win32' },
  (t) => {
    const directory = fixture(t);
    const packageDir = path.join(directory, 'package');
    fs.mkdirSync(packageDir);
    fs.writeFileSync(path.join(packageDir, 'tab\tshort\n"quote".txt'), 'first');
    fs.writeFileSync(
      path.join(packageDir, 'slash\\control\u0001.txt'),
      'second',
    );
    assert.equal(
      checker.platformBinaryDigest(packageDir),
      '0ff0ac864a638204718574825d06310721b040f450d63fc49e145d8c940690b2',
    );
  },
);

test('checks the full installed platform distribution before invoking build tools', (t) => {
  const project = fixture(t);
  const resolution = '@esbuild/linux-x64@npm:0.27.2';
  const location = 'node_modules/@esbuild/linux-x64';
  const directory = path.join(project, location);
  json(path.join(directory, 'package.json'), { version: '0.27.2' });
  const binary = path.join(directory, 'esbuild');
  fs.writeFileSync(binary, 'reviewed fixture bytes');
  const context = {
    root: project,
    resolutions: new Map([[resolution, { version: '0.27.2' }]]),
    approvals: new Map(),
    binaryResolutions: new Set([resolution]),
    binaryDigests: {
      [resolution]: checker.platformBinaryDigest(directory),
    },
    parseSyml: () => ({
      __metadata: { version: '1' },
      [resolution]: { locations: [location] },
    }),
  };
  fs.writeFileSync(path.join(project, 'node_modules/.yarn-state.yml'), '');
  assert.equal(checker.checkInstalled(context).length, 1);

  fs.writeFileSync(binary, 'different fixture bytes');
  assert.throws(
    () => checker.checkInstalled(context),
    /Reviewed build-tool package changed/,
  );
});

test('install admission checks the published wrapper and the resolved dependency location', (t) => {
  const project = fixture(t);
  const wrapper = 'esbuild@npm:0.27.2';
  const name =
    process.platform === 'win32' ? '@esbuild/win32-test' : '@esbuild/test';
  const subpath = process.platform === 'win32' ? 'esbuild.exe' : 'bin/esbuild';
  const dependency = `${name}@npm:0.27.2`;
  const locations = {
    [wrapper]: 'node_modules/esbuild',
    [dependency]: `node_modules/${name}`,
  };
  const wrapperDir = path.join(project, locations[wrapper]);
  const packageDir = path.join(project, locations[dependency]);
  for (const directory of [wrapperDir, packageDir]) {
    json(path.join(directory, 'package.json'), { version: '0.27.2' });
  }
  const wrapperFile = path.join(wrapperDir, 'index.js');
  const binary = path.join(packageDir, subpath);
  fs.mkdirSync(path.dirname(binary), { recursive: true });
  fs.writeFileSync(wrapperFile, 'reviewed wrapper fixture');
  fs.writeFileSync(binary, 'reviewed binary fixture');
  const context = {
    root: project,
    resolutions: new Map([
      [
        wrapper,
        {
          version: '0.27.2',
          dependencies: { [name]: 'npm:0.27.2' },
          dependenciesMeta: { [name]: { optional: true } },
        },
      ],
      [dependency, { version: '0.27.2' }],
    ]),
    approvals: new Map(),
    binaryResolutions: new Set([wrapper, dependency]),
    binaryDigests: {
      [wrapper]: checker.platformBinaryDigest(wrapperDir),
      [dependency]: checker.platformBinaryDigest(packageDir),
    },
    parseSyml: () => ({
      __metadata: { version: '1' },
      [wrapper]: { locations: [locations[wrapper]] },
      [dependency]: { locations: [locations[dependency]] },
    }),
  };
  fs.writeFileSync(path.join(project, 'node_modules/.yarn-state.yml'), '');
  json(path.join(project, 'apps/desktop/package.json'), {
    devDependencies: { esbuild: '0.27.2' },
  });
  assert.equal(checker.checkInstalled(context).length, 2);
  const originalState = context.parseSyml;
  context.parseSyml = () => {
    const state = originalState();
    delete state[wrapper];
    return state;
  };
  assert.throws(
    () => checker.checkInstalled(context),
    /Desktop release esbuild does not resolve to its reviewed wrapper/,
  );
  context.parseSyml = originalState;
  fs.writeFileSync(wrapperFile, 'changed wrapper fixture');
  assert.throws(
    () => checker.checkInstalled(context),
    /Reviewed build-tool package changed/,
  );
  fs.writeFileSync(wrapperFile, 'reviewed wrapper fixture');
  const fromState = context.parseSyml;
  context.parseSyml = () => {
    const state = fromState();
    delete state[dependency];
    return state;
  };
  assert.throws(
    () => checker.checkInstalled(context),
    /Build-tool distribution resolves outside its reviewed package/,
  );
  context.parseSyml = fromState;
  // A locally inserted fallback was not shipped in the published wrapper.
  fs.writeFileSync(
    path.join(wrapperDir, 'fallback-fixture'),
    'unreviewed bytes',
  );
  assert.throws(
    () => checker.checkInstalled(context),
    /Reviewed build-tool package changed/,
  );
});

test('requires reviewed platform-binaries digests for checksum-less npm packages and guards @rspack/binding overrides', (t) => {
  const project = fixture(t);
  const rspackWrapper = '@rspack/binding@npm:2.3.4';
  const rspackPlatform = '@rspack/binding-linux-x64-gnu@npm:2.3.4';
  const otherPlatform = '@oxlint/binding-linux-x64-gnu@npm:1.95.0';
  json(path.join(project, 'package.json'), {
    name: 'supply-chain-fixture',
    private: true,
  });
  fs.writeFileSync(
    path.join(project, 'yarn.lock'),
    [
      '__metadata:',
      '  version: 8',
      '',
      `"${rspackWrapper}":`,
      '  version: 2.3.4',
      `  resolution: "${rspackWrapper}"`,
      '  checksum: 10/reviewed',
      '  dependencies:',
      '    "@rspack/binding-linux-x64-gnu": "npm:2.3.4"',
      '  dependenciesMeta:',
      '    "@rspack/binding-linux-x64-gnu":',
      '      optional: true',
      '',
      `"${rspackPlatform}":`,
      '  version: 2.3.4',
      `  resolution: "${rspackPlatform}"`,
      '',
      `"${otherPlatform}":`,
      '  version: 1.95.0',
      `  resolution: "${otherPlatform}"`,
      '',
    ].join('\n'),
  );
  const parseSyml = (text) => {
    const entries = {};
    let current = null;
    for (const rawLine of text.split('\n')) {
      if (rawLine.trim()) {
        if (!rawLine.startsWith(' ')) {
          current = rawLine.replace(/^"|"?:$/g, '').replace(/:$/, '');
          entries[current] = {};
        } else if (rawLine.startsWith('  resolution:')) {
          entries[current].resolution = rawLine
            .split('resolution:')[1]
            .trim()
            .replace(/^"|"$/g, '');
        } else if (rawLine.startsWith('  checksum:')) {
          entries[current].checksum = rawLine.split('checksum:')[1].trim();
        } else if (rawLine.startsWith('  version:')) {
          entries[current].version = rawLine.split('version:')[1].trim();
        } else if (
          rawLine.startsWith('    "@rspack/binding-linux-x64-gnu": "npm:')
        ) {
          entries[current].dependencies = {
            '@rspack/binding-linux-x64-gnu': 'npm:2.3.4',
          };
        } else if (rawLine.startsWith('      optional: true')) {
          entries[current].dependenciesMeta = {
            '@rspack/binding-linux-x64-gnu': { optional: true },
          };
        }
      }
    }
    return entries;
  };

  // Fixture omits otherPlatform from lavamoat/supply-chain/platform-binaries.json.
  json(path.join(project, 'lavamoat/supply-chain/platform-binaries.json'), {
    [rspackWrapper]: 'a'.repeat(64),
    [rspackPlatform]: 'b'.repeat(64),
  });
  const localChecker = require(
    path.join(project, 'development/lavamoat/supply-chain.cjs'),
  );
  assert.throws(
    () => localChecker.loadContext(project, parseSyml),
    /Review the published platform distribution before install: @oxlint\/binding-linux-x64-gnu@npm:1\.95\.0/,
  );

  // Once all checksum-less npm packages are reviewed, loadContext succeeds and
  // includes all of them in binaryResolutions.
  json(path.join(project, 'lavamoat/supply-chain/platform-binaries.json'), {
    [rspackWrapper]: 'a'.repeat(64),
    [rspackPlatform]: 'b'.repeat(64),
    [otherPlatform]: 'c'.repeat(64),
  });
  const loaded = localChecker.loadContext(project, parseSyml);
  assert.ok(loaded.binaryResolutions.has(rspackWrapper));
  assert.ok(loaded.binaryResolutions.has(rspackPlatform));
  assert.ok(loaded.binaryResolutions.has(otherPlatform));

  // Verify NAPI_RS_NATIVE_LIBRARY_PATH override is rejected for @rspack/binding.
  const wrapperDir = path.join(project, 'node_modules/@rspack/binding');
  const platformDir = path.join(
    project,
    'node_modules/@rspack/binding-linux-x64-gnu',
  );
  json(path.join(wrapperDir, 'package.json'), { version: '2.3.4' });
  json(path.join(platformDir, 'package.json'), {
    version: '2.3.4',
    main: 'rspack.node',
  });
  fs.writeFileSync(path.join(platformDir, 'rspack.node'), 'reviewed binary');
  fs.writeFileSync(path.join(project, 'node_modules/.yarn-state.yml'), '');
  const context = {
    root: project,
    resolutions: loaded.resolutions,
    approvals: new Map(),
    binaryResolutions: new Set([rspackWrapper, rspackPlatform]),
    binaryDigests: {
      [rspackWrapper]: localChecker.platformBinaryDigest(wrapperDir),
      [rspackPlatform]: localChecker.platformBinaryDigest(platformDir),
    },
    parseSyml: () => ({
      __metadata: { version: 1 },
      [rspackWrapper]: { locations: ['node_modules/@rspack/binding'] },
      [rspackPlatform]: {
        locations: ['node_modules/@rspack/binding-linux-x64-gnu'],
      },
    }),
  };
  assert.equal(localChecker.checkInstalled(context).length, 2);
  const prevOverride = process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
  process.env.NAPI_RS_NATIVE_LIBRARY_PATH = '/tmp/evil.node';
  try {
    assert.throws(
      () => localChecker.checkInstalled(context),
      /Unreviewed build-tool override: @rspack\/binding/,
    );
  } finally {
    if (prevOverride === undefined)
      delete process.env.NAPI_RS_NATIVE_LIBRARY_PATH;
    else process.env.NAPI_RS_NATIVE_LIBRARY_PATH = prevOverride;
  }
});
