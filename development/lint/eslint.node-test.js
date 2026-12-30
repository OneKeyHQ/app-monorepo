const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const util = require('node:util');

const {
  OXLINT_CONFIG_PATH,
  createCspellOnlyOxlintConfig,
  createOxlintConfigWithoutCspell,
  createSignalCleanupHandler,
  createTypeAwareOxlintConfig,
  filterOxlintTargetFiles,
  getCspellFullScanReason,
  getJsPluginRulePrefix,
  getTempTypeAwareConfigName,
  getTempTypeAwareConfigPath,
  listChangedFiles,
  parseOxlintConfig,
  parseOxlintCounts,
  resolveCspellScope,
  resolveLintPasses,
  resolvePackageBinary,
} = require('./eslint');

test('derives rule prefixes for named, package, and file-path oxlint jsPlugins', () => {
  assert.equal(
    getJsPluginRulePrefix({
      name: '@cspell',
      specifier: 'oxlint-plugin-cspell',
    }),
    '@cspell/',
  );
  assert.equal(
    getJsPluginRulePrefix('eslint-plugin-import-path'),
    'import-path/',
  );
  assert.equal(
    getJsPluginRulePrefix('./development/plugins/eslint-plugin-onekey.js'),
    'onekey/',
  );
});

test('strips jsPlugins and their rules from .oxlintrc.json while preserving native and type-aware rules', () => {
  const rawConfig = fs.readFileSync(OXLINT_CONFIG_PATH, 'utf8');
  const parsed = parseOxlintConfig(rawConfig);
  const typeAwareConfig = createTypeAwareOxlintConfig(parsed);

  assert.deepEqual(typeAwareConfig.jsPlugins, []);
  assert.equal(
    typeAwareConfig.rules['typescript/no-floating-promises'][0],
    'error',
  );
  assert.equal(typeAwareConfig.rules['typescript/no-unsafe-call'], 'error');
  assert.equal(typeAwareConfig.rules['no-restricted-imports'][0], 'error');

  for (const ruleName of Object.keys(typeAwareConfig.rules)) {
    assert.equal(
      ruleName.startsWith('@cspell/') ||
        ruleName.startsWith('import-path/') ||
        ruleName.startsWith('props-checker/') ||
        ruleName.startsWith('ban/') ||
        ruleName.startsWith('use-effect-no-deps/') ||
        ruleName.startsWith('import-js/') ||
        ruleName.startsWith('onekey/'),
      false,
      `Expected jsPlugin rule ${ruleName} to be removed from root rules`,
    );
  }

  for (const override of typeAwareConfig.overrides ?? []) {
    for (const ruleName of Object.keys(override.rules ?? {})) {
      assert.equal(
        ruleName.startsWith('onekey/'),
        false,
        `Expected jsPlugin rule ${ruleName} to be removed from override rules`,
      );
    }
  }

  assert.deepEqual(typeAwareConfig.ignorePatterns, parsed.ignorePatterns);
});

test('parses warning and error counts from oxlint summary output', () => {
  assert.deepEqual(
    parseOxlintCounts('Found 0 warnings and 0 errors.\nFinished in 9.3s'),
    { warnings: 0, errors: 0 },
  );
  assert.deepEqual(
    parseOxlintCounts('Found 1 warning and 3 errors.\nFinished in 12.1s'),
    { warnings: 1, errors: 3 },
  );
});

test('selects oxlint passes so CI can split the type-aware pass into its own job', () => {
  const all = { standard: true, typeAware: true, format: true };
  assert.deepEqual(resolveLintPasses(undefined), all);
  assert.deepEqual(resolveLintPasses(''), all);
  assert.deepEqual(resolveLintPasses('all'), all);
  assert.deepEqual(resolveLintPasses('standard'), {
    standard: true,
    typeAware: false,
    format: true,
  });
  assert.deepEqual(resolveLintPasses('type-aware'), {
    standard: false,
    typeAware: true,
    format: false,
  });
  assert.throws(() => resolveLintPasses('typeaware'), /ONEKEY_OXLINT_PASS/);
});

test('scopes temporary type-aware config path by pid to prevent concurrent run collisions', () => {
  assert.equal(
    getTempTypeAwareConfigName(12_345),
    '.oxlintrc.type-aware.12345.tmp.json',
  );
  assert.notEqual(
    getTempTypeAwareConfigPath('/repo', 1001),
    getTempTypeAwareConfigPath('/repo', 1002),
  );
});

test('signal cleanup handler kills active child process group, deletes temp config, and exits with 130/143', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-oxlint-test-'));
  const tempConfigPath = getTempTypeAwareConfigPath(tempDir, 4242);
  fs.writeFileSync(tempConfigPath, '{}');

  const processGroupKills = [];
  const exitCodes = [];
  const fakeChild = {
    pid: 9876,
    killed: false,
    kill() {
      this.killed = true;
    },
  };

  const handleSignal = createSignalCleanupHandler({
    tempConfigPath,
    getActiveChild: () => fakeChild,
    killProcess: (pid, signal) => processGroupKills.push({ pid, signal }),
    exitProcess: (code) => exitCodes.push(code),
  });

  handleSignal('SIGTERM');

  assert.equal(fs.existsSync(tempConfigPath), false);
  if (process.platform !== 'win32') {
    assert.deepEqual(processGroupKills, [{ pid: -9876, signal: 'SIGTERM' }]);
  }
  assert.deepEqual(exitCodes, [143]);

  fs.writeFileSync(tempConfigPath, '{}');
  fakeChild.killed = false;
  handleSignal('SIGINT');

  assert.equal(fs.existsSync(tempConfigPath), false);
  if (process.platform !== 'win32') {
    assert.deepEqual(processGroupKills, [
      { pid: -9876, signal: 'SIGTERM' },
      { pid: -9876, signal: 'SIGINT' },
    ]);
  }
  assert.deepEqual(exitCodes, [143, 130]);

  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('resolves package binary without requiring ./package.json in package exports', () => {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'onekey-oxlint-bin-test-'),
  );
  const pkgDir = path.join(tempDir, 'node_modules', 'mock-oxlint');
  const binFile = path.join(pkgDir, 'bin', 'mock-oxlint.js');
  fs.mkdirSync(path.dirname(binFile), { recursive: true });
  fs.writeFileSync(binFile, '#!/usr/bin/env node\n');
  fs.writeFileSync(
    path.join(pkgDir, 'package.json'),
    JSON.stringify({
      name: 'mock-oxlint',
      version: '1.0.0',
      exports: {
        '.': './dist/index.js',
      },
      bin: {
        'mock-oxlint': './bin/mock-oxlint.js',
      },
    }),
  );

  assert.equal(resolvePackageBinary('mock-oxlint', tempDir), binFile);

  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('splits .oxlintrc.json into a spellchecker-only config and the rest without losing or duplicating rules', () => {
  const parsed = parseOxlintConfig(fs.readFileSync(OXLINT_CONFIG_PATH, 'utf8'));
  const withoutCspell = createOxlintConfigWithoutCspell(parsed);
  const cspellOnly = createCspellOnlyOxlintConfig(parsed);

  const pluginPrefixes = (config) =>
    config.jsPlugins.map((pluginEntry) => getJsPluginRulePrefix(pluginEntry));
  assert.ok(!pluginPrefixes(withoutCspell).includes('@cspell/'));
  assert.deepEqual(pluginPrefixes(cspellOnly), ['@cspell/']);
  assert.equal(
    withoutCspell.jsPlugins.length + cspellOnly.jsPlugins.length,
    parsed.jsPlugins.length,
  );

  const ruleNames = (rules) => Object.keys(rules ?? {}).toSorted();
  assert.deepEqual(
    [
      ...ruleNames(withoutCspell.rules),
      ...ruleNames(cspellOnly.rules),
    ].toSorted(),
    ruleNames(parsed.rules),
  );
  assert.ok(
    ruleNames(cspellOnly.rules).every((rule) => rule.startsWith('@cspell/')),
  );
  assert.deepEqual(
    cspellOnly.rules['@cspell/spellchecker'],
    parsed.rules['@cspell/spellchecker'],
  );

  // Every native category and plugin is off in the spellchecker-only pass.
  assert.deepEqual(cspellOnly.plugins, []);
  assert.ok(
    Object.values(cspellOnly.categories).every((level) => level === 'off'),
  );
  assert.deepEqual(cspellOnly.ignorePatterns, parsed.ignorePatterns);
  assert.deepEqual(withoutCspell.ignorePatterns, parsed.ignorePatterns);
  assert.deepEqual(withoutCspell.categories, parsed.categories);
  assert.deepEqual(withoutCspell.plugins, parsed.plugins);
});

test('keeps spellchecker overrides only in the spellchecker-only config', () => {
  const config = {
    jsPlugins: [
      { name: '@cspell', specifier: 'oxlint-plugin-cspell' },
      'eslint-plugin-ban',
    ],
    categories: { correctness: 'error' },
    rules: { '@cspell/spellchecker': 'warn', 'ban/ban': 'error' },
    overrides: [
      {
        files: ['a/**'],
        rules: { '@cspell/spellchecker': 'off', 'ban/ban': 'off' },
      },
      { files: ['b/**'], rules: { 'no-console': 'error' } },
    ],
  };
  assert.deepEqual(createCspellOnlyOxlintConfig(config).overrides, [
    { files: ['a/**'], rules: { '@cspell/spellchecker': 'off' } },
  ]);
  assert.deepEqual(createOxlintConfigWithoutCspell(config).overrides, [
    { files: ['a/**'], rules: { 'ban/ban': 'off' } },
    { files: ['b/**'], rules: { 'no-console': 'error' } },
  ]);
});

test('forces a full spellchecker scan when its configuration, dictionaries or versions change', () => {
  for (const file of [
    'cspell.json',
    'development/spellCheckerSkipWords.txt',
    '.oxlintrc.json',
    'yarn.lock',
    'package.json',
    'development/lint/eslint.js',
    'packages/kit/.cspell.json',
    'packages/kit/package.json',
    'apps/web/cspell.config.yaml',
    'apps/web/cspell.config.ts',
    'apps/desktop/.vscode/cSpell.json',
  ]) {
    assert.equal(
      getCspellFullScanReason(['src/a.ts', file]),
      `${file} changed`,
    );
  }
  assert.equal(
    getCspellFullScanReason([
      'packages/kit/src/package.json.ts',
      'packages/kit/src/cspellUtils.ts',
      'docs/readme.md',
    ]),
    null,
  );
});

test('only spellchecks files oxlint lints', () => {
  assert.deepEqual(
    filterOxlintTargetFiles([
      'a.ts',
      'b.tsx',
      'c.js',
      'd.jsx',
      'e.mjs',
      'f.cjs',
      'g.mts',
      'h.cts',
      'i.json',
      'j.md',
      'k.d.ts',
    ]),
    [
      'a.ts',
      'b.tsx',
      'c.js',
      'd.jsx',
      'e.mjs',
      'f.cjs',
      'g.mts',
      'h.cts',
      'k.d.ts',
    ],
  );
});

test('falls back to a full spellchecker scan unless a clean diff is available', () => {
  const config = {
    jsPlugins: [{ name: '@cspell', specifier: 'oxlint-plugin-cspell' }],
  };
  const unexpectedDiff = () => {
    throw new Error('should not diff');
  };

  assert.equal(
    resolveCspellScope({ base: '', config, getChangedFiles: unexpectedDiff })
      .mode,
    'full',
  );
  assert.equal(
    resolveCspellScope({
      base: 'HEAD^1',
      config: { jsPlugins: [] },
      getChangedFiles: unexpectedDiff,
    }).mode,
    'full',
  );
  assert.deepEqual(
    resolveCspellScope({
      base: 'HEAD^1',
      config,
      getChangedFiles: () => {
        throw new Error("fatal: bad revision 'HEAD^1'\nmore");
      },
    }),
    {
      mode: 'full',
      reason: "cannot diff against HEAD^1: fatal: bad revision 'HEAD^1'",
    },
  );
  assert.deepEqual(
    resolveCspellScope({
      base: 'HEAD^1',
      config,
      getChangedFiles: () => ['src/a.ts', 'cspell.json'],
    }),
    { mode: 'full', reason: 'cspell.json changed' },
  );
  assert.deepEqual(
    resolveCspellScope({
      base: 'HEAD^1',
      config,
      getChangedFiles: () => ['src/a.ts', 'docs/b.md', 'src/c.tsx'],
      fileExists: () => true,
    }),
    { mode: 'changed', files: ['src/a.ts', 'src/c.tsx'] },
  );
});

function createGitRepo() {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cspell-scope-'));
  const git = (...args) =>
    execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(repoDir, file)), { recursive: true });
    fs.writeFileSync(path.join(repoDir, file), content);
  };
  write('cspell.json', '{}\n');
  write('development/spellCheckerSkipWords.txt', 'onekey\n');
  write('src/a.ts', 'export const a = 1;\n');
  write('src/b.ts', 'export const b = 1;\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  return { repoDir, git, write };
}

function resolveInRepo(repoDir) {
  return resolveCspellScope({
    base: 'HEAD^1',
    config: {
      jsPlugins: [{ name: '@cspell', specifier: 'oxlint-plugin-cspell' }],
    },
    getChangedFiles: (base) => listChangedFiles(base, repoDir),
    fileExists: (file) => fs.existsSync(path.join(repoDir, file)),
  });
}

test('deleting the spellchecker dictionary forces a full scan (real git diff)', () => {
  const { repoDir, git } = createGitRepo();
  try {
    git('rm', '-q', 'development/spellCheckerSkipWords.txt');
    git('commit', '-qm', 'delete dictionary');
    assert.deepEqual(resolveInRepo(repoDir), {
      mode: 'full',
      reason: 'development/spellCheckerSkipWords.txt changed',
    });
  } finally {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('renaming cspell.json away forces a full scan (real git diff)', () => {
  const { repoDir, git } = createGitRepo();
  try {
    fs.mkdirSync(path.join(repoDir, 'docs'));
    git('mv', 'cspell.json', 'docs/old-config.json');
    git('commit', '-qm', 'move config');
    assert.deepEqual(resolveInRepo(repoDir), {
      mode: 'full',
      reason: 'cspell.json changed',
    });
  } finally {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('changing a workspace package.json forces a full scan (real git diff)', () => {
  const { repoDir, git, write } = createGitRepo();
  try {
    write(
      'packages/kit/package.json',
      '{"cspell":{"flagWords":["navigator"]}}\n',
    );
    git('add', '-A');
    git('commit', '-qm', 'add workspace cspell settings');
    assert.deepEqual(resolveInRepo(repoDir), {
      mode: 'full',
      reason: 'packages/kit/package.json changed',
    });
  } finally {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('spellchecks changed files that still exist and skips deleted ones (real git diff)', () => {
  const { repoDir, git, write } = createGitRepo();
  try {
    git('rm', '-q', 'src/b.ts');
    write('src/a.ts', 'export const a = 2;\n');
    git('mv', 'src/a.ts', 'src/renamed.ts');
    write('src/c.tsx', 'export const c = 1;\n');
    git('add', '-A');
    git('commit', '-qm', 'change sources');
    assert.deepEqual(resolveInRepo(repoDir), {
      mode: 'changed',
      files: ['src/c.tsx', 'src/renamed.ts'],
    });
  } finally {
    fs.rmSync(repoDir, { recursive: true, force: true });
  }
});

test('checks Android Fabric props in local TSX spreads using oxlint scopes', () => {
  const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-fabric-'));
  const configPath = path.join(fixtureDir, 'oxlintrc.json');
  const fixturePath = path.join(fixtureDir, 'Transition.tsx');
  const pluginPath = require.resolve('../plugins/eslint-plugin-onekey');
  const oxlint = resolvePackageBinary(
    'oxlint',
    path.resolve(__dirname, '../..'),
  );
  const lint = () =>
    execFileSync(
      process.execPath,
      [oxlint, '--config', configPath, '--format', 'unix', fixturePath],
      { encoding: 'utf8' },
    );
  const write = (guard) =>
    fs.writeFileSync(
      fixturePath,
      `
      const transitionProps = {
        pointerEvents: shown ? ('auto' as const) : ('none' as const),
        ...(!platformEnv.isNative && { transition: 'quick' as const }),
      } as const;
      const props = { ...transitionProps, ...${guard} } as const;
      function Panel(transitionProps: object) {
        return <View {...(props as typeof props)} />;
      }
    `,
    );

  try {
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        jsPlugins: [pluginPath],
        categories: { correctness: 'off' },
        rules: { 'onekey/no-unsafe-android-fabric-flattening': 'error' },
      }),
    );
    write('{ collapsable: platformEnv.isNativeAndroid ? false : undefined }');
    assert.doesNotThrow(lint);
    write('{ collapsable: platformEnv.isNativeIOS ? false : undefined }');
    assert.throws(lint, { stdout: /Dynamic `pointerEvents` on <View>/ });
  } finally {
    fs.rmSync(fixtureDir, { recursive: true, force: true });
  }
});

test('warns without blocking on an Android opacity change in a TSX spread', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-opacity-'));
  const file = path.join(dir, 'Panel.tsx');
  const root = path.resolve(__dirname, '../..');
  try {
    fs.writeFileSync(
      file,
      `
      const dim = { opacity: busy ? 0.5 : 1 } as const;
      const panel = <Stack {...dim}><Text /></Stack>;
      const fixed = <Stack {...dim} collapsable={platformEnv.isNativeAndroid ? false : undefined}><Text /></Stack>;
    `,
    );
    const output = execFileSync(
      process.execPath,
      [
        resolvePackageBinary('oxlint', root),
        '--config',
        path.join(root, '.oxlintrc.android-fabric.json'),
        '--format',
        'unix',
        file,
      ],
      { cwd: root, encoding: 'utf8' },
    );
    assert.match(output, /Panel\.tsx:3:.*opacity.*Android Fabric/);
    assert.doesNotMatch(output, /Panel\.tsx:4:/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('oxlint no-restricted-imports overrides preserve global patterns and enforce package hierarchy', () => {
  const config = parseOxlintConfig(fs.readFileSync(OXLINT_CONFIG_PATH, 'utf8'));
  const rootRule = config.rules['no-restricted-imports'];
  assert.equal(rootRule[0], 'error');
  const rootPatterns = rootRule[1].patterns;
  assert.ok(rootPatterns.length >= 8, 'Expected at least 8 global patterns');

  const hdCorePattern = rootPatterns.find((p) =>
    p.group?.includes('@onekeyfe/hd-core'),
  );
  assert.ok(hdCorePattern, 'Expected @onekeyfe/hd-core global pattern');
  assert.equal(hdCorePattern.allowTypeImports, true);
  assert.ok(
    hdCorePattern.group.includes('@onekeyfe/hd-core/**'),
    'Expected @onekeyfe/hd-core/** subpath in global pattern',
  );

  const restrictedOverrides = (config.overrides ?? []).filter(
    (override) => override.rules?.['no-restricted-imports'],
  );
  assert.ok(
    restrictedOverrides.length >= 5,
    'Expected at least 5 overrides defining no-restricted-imports',
  );

  for (const override of restrictedOverrides) {
    const rule = override.rules['no-restricted-imports'];
    assert.equal(rule[0], 'error');
    const overridePatterns = rule[1].patterns;
    for (const rootPattern of rootPatterns) {
      assert.ok(
        overridePatterns.some((p) => util.isDeepStrictEqual(p, rootPattern)),
        `Override for ${override.files.join(', ')} is missing global no-restricted-imports pattern for ${JSON.stringify(rootPattern.group)}`,
      );
    }
  }

  const findPackageOverride = (pkgPrefix) => {
    const match = restrictedOverrides.find((override) =>
      override.files.some((pattern) => pattern.startsWith(pkgPrefix)),
    );
    assert.ok(match, `Missing no-restricted-imports override for ${pkgPrefix}`);
    return match.rules['no-restricted-imports'][1].patterns;
  };

  const assertBlocksPackage = (
    pkgPrefix,
    blockedPkg,
    { blockTypeImports = false } = {},
  ) => {
    const patterns = findPackageOverride(pkgPrefix);
    for (const target of [blockedPkg, `${blockedPkg}/**`]) {
      const matching = patterns.filter((p) => p.group?.includes(target));
      assert.ok(
        matching.length > 0,
        `${pkgPrefix} override must restrict ${target}`,
      );
      if (blockTypeImports) {
        assert.ok(
          matching.some((p) => !p.allowTypeImports),
          `${pkgPrefix} override must restrict ${target} including import type`,
        );
      }
    }
  };

  // packages/components -> shared only
  assertBlocksPackage('packages/components/', '@onekeyhq/kit', {
    blockTypeImports: true,
  });
  assertBlocksPackage('packages/components/', '@onekeyhq/kit-bg', {
    blockTypeImports: true,
  });
  assertBlocksPackage('packages/components/', '@onekeyhq/core', {
    blockTypeImports: true,
  });

  // packages/shared -> none
  assertBlocksPackage('packages/shared/', '@onekeyhq/kit', {
    blockTypeImports: true,
  });
  assertBlocksPackage('packages/shared/', '@onekeyhq/kit-bg');
  assertBlocksPackage('packages/shared/', '@onekeyhq/components');
  assertBlocksPackage('packages/shared/', '@onekeyhq/core');

  // packages/kit-bg -> shared, core only
  assertBlocksPackage('packages/kit-bg/', '@onekeyhq/kit', {
    blockTypeImports: true,
  });
  assertBlocksPackage('packages/kit-bg/', '@onekeyhq/components');

  // packages/kit -> shared, components, kit-bg (no core value imports)
  assertBlocksPackage('packages/kit/', '@onekeyhq/core');

  // packages/core -> shared for runtime imports
  assertBlocksPackage('packages/core/', '@onekeyhq/kit', {
    blockTypeImports: true,
  });
  assertBlocksPackage('packages/core/', '@onekeyhq/components', {
    blockTypeImports: true,
  });
  assertBlocksPackage('packages/core/', '@onekeyhq/kit-bg');
});

test('package overrides keep global, SDK, local DB, and package hierarchy import restrictions', (t) => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-imports-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const config = parseOxlintConfig(fs.readFileSync(OXLINT_CONFIG_PATH, 'utf8'));
  fs.writeFileSync(
    path.join(cwd, '.oxlintrc.json'),
    JSON.stringify(createTypeAwareOxlintConfig(config)),
  );

  const packageExtraCases = {
    components: {
      bad: [
        "import '@onekeyhq/core';",
        "import '@onekeyhq/core/src/foo';",
        "import type { CoreType } from '@onekeyhq/core/src/foo';",
        "import '@onekeyhq/kit-bg/src/foo';",
      ],
      good: [],
    },
    shared: {
      bad: [
        "import '@onekeyhq/kit-bg/src/foo';",
        "import '@onekeyhq/components/src/foo';",
        "import '@onekeyhq/core/src/foo';",
      ],
      good: [
        "import type { BgType } from '@onekeyhq/kit-bg/src/foo';",
        "import type { CompType } from '@onekeyhq/components/src/foo';",
        'export type SharedTypes = [BgType, CompType];',
      ],
    },
    'kit-bg': {
      bad: [
        "import '@onekeyhq/components/src/foo';",
        "import type { KitType } from '@onekeyhq/kit/src/foo';",
      ],
      good: [
        "import type { CompType } from '@onekeyhq/components/src/foo';",
        'export type BgTypes = [CompType];',
      ],
    },
    kit: {
      bad: ["import '@onekeyhq/core/src/foo';"],
      good: [
        "import type { CoreType } from '@onekeyhq/core/src/foo';",
        'export type KitTypes = [CoreType];',
      ],
    },
    core: {
      bad: [
        "import '@onekeyhq/kit-bg/src/foo';",
        "import type { CompType } from '@onekeyhq/components/src/foo';",
      ],
      good: [
        "import type { BgType } from '@onekeyhq/kit-bg/src/foo';",
        'export type CoreTypes = [BgType];',
      ],
    },
  };

  const packages = ['components', 'shared', 'kit-bg', 'kit', 'core'];
  const expected = [];
  for (const name of packages) {
    const dir = path.join(cwd, 'packages', name, 'src');
    fs.mkdirSync(dir, { recursive: true });
    const extra = packageExtraCases[name];
    const cases = {
      bad: [
        "import '@onekeyfe/hd-core';",
        "import '@onekeyfe/hd-core/dist/types';",
        "export * from '@onekeyfe/hd-core';",
        "export const sdk = import('@onekeyfe/hd-core');",
        "import './localDbInstance';",
        "import './localDbInstance.native';",
        "import '@onekeyhq/desktop/app/i18n';",
        "import './v4localDbInstance.native';",
        "import './v4ToV5Migration/v4appStorage';",
        "import './v4localDBStoreNames.native';",
        "import { atom } from 'jotai';",
        "import { useAtom } from 'jotai';",
        "import { useSetAtom } from 'jotai';",
        ...extra.bad,
      ],
      good: [
        "import type { CoreApi } from '@onekeyfe/hd-core';",
        "import type { SubType } from '@onekeyfe/hd-core/dist/types';",
        "import { type Device } from '@onekeyfe/hd-core';",
        "import './localDb';",
        "import { useAtomValue } from 'jotai';",
        'export type Pair = [CoreApi, Device, SubType];',
        'export const useVal = useAtomValue;',
        ...extra.good,
      ],
    };
    for (const [file, lines] of Object.entries(cases)) {
      fs.writeFileSync(path.join(dir, `${file}.ts`), lines.join('\n'));
    }
    expected.push(
      ...cases.bad.map((_, i) => `packages/${name}/src/bad.ts:${i + 1}`),
    );
  }

  const result = spawnSync(
    process.execPath,
    [resolvePackageBinary('oxlint'), '--format', 'json', 'packages'],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 1, result.stderr);
  const { diagnostics } = JSON.parse(result.stdout);
  const errors = diagnostics.filter(
    (d) => d.code === 'eslint(no-restricted-imports)' && d.severity === 'error',
  );
  assert.deepEqual(
    errors
      .map(
        (d) => `${d.filename.replaceAll('\\', '/')}:${d.labels[0].span.line}`,
      )
      .toSorted(),
    expected.toSorted(),
  );
});
