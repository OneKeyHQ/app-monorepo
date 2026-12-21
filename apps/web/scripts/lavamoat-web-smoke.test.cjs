/* eslint-disable onekey/no-raw-error -- standalone node:test smoke suite */
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const { InjectManifest } = require('@aaroon/workbox-rspack-plugin');

const { validateWebLavaMoatPolicy } = require('./validate-lavamoat-policy.cjs');

const LAVAMOAT_PLUGIN_CLASS_NAME = 'LavaMoatRspackPlugin';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const WEB_DIR = path.resolve(__dirname, '..');
const WEB_BUILD_DIR = path.join(WEB_DIR, 'web-build');
const POLICY_LOCATION = path.join(REPO_ROOT, 'lavamoat/rspack/web');
const WEB_INTRINSICS_SHIM = path.join(
  REPO_ROOT,
  'development/rspack/lavamoat-shims/web-intrinsics.js',
);
const LIT_SYMBOL_METADATA_SHIM = path.join(
  REPO_ROOT,
  'development/rspack/lavamoat-shims/lit-symbol-metadata.js',
);

function loadWebConfigWithEnv(envOverrides) {
  const jitiFactory = require('jiti');
  const prevEnv = {};
  for (const key of Object.keys(envOverrides)) {
    prevEnv[key] = process.env[key];
    if (envOverrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = envOverrides[key];
    }
  }

  try {
    // Use an isolated jiti instance so module-level `nodeEnv` in constant.ts is re-evaluated.
    const jiti = jitiFactory(__filename, {
      requireCache: false,
      interopDefault: true,
      nativeModules: ['@rspack/core', '@rspack/plugin-react-refresh'],
    });
    const { createWebConfig } = jiti(
      path.join(REPO_ROOT, 'development/rspack/rspack.web.config.ts'),
    );
    return createWebConfig({ basePath: WEB_DIR, platform: 'web' });
  } finally {
    for (const key of Object.keys(envOverrides)) {
      if (prevEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prevEnv[key];
      }
    }
  }
}

function getPluginNames(config) {
  return (config.plugins || []).map(
    (plugin) => plugin?.constructor?.name || plugin?.name || '<anonymous>',
  );
}

test('default production Web Rspack config enables LavaMoat without duplicating SRI', () => {
  const config = loadWebConfigWithEnv({
    NODE_ENV: 'production',
    ONEKEY_LAVAMOAT: undefined,
    ONEKEY_LAVAMOAT_GENERATE_POLICY: undefined,
  });

  const pluginNames = getPluginNames(config);
  assert.equal(
    pluginNames.filter((name) => name === LAVAMOAT_PLUGIN_CLASS_NAME).length,
    1,
    'default production Web build must inject exactly one LavaMoatRspackPlugin',
  );
  assert.equal(
    pluginNames.filter((name) => name === 'SubresourceIntegrityPlugin').length,
    1,
    'default production Web build must keep exactly one SubresourceIntegrityPlugin',
  );
  assert.equal(
    (config.plugins || []).some((plugin) => plugin instanceof InjectManifest),
    true,
    'default production Web build must keep InjectManifest',
  );
  assert.equal(
    config.optimization?.concatenateModules,
    false,
    'LavaMoat Web build must disable concatenateModules',
  );
  assert.equal(
    config.context,
    WEB_DIR,
    'LavaMoat Web build must pin context to apps/web for deterministic canonical names',
  );

  const lavamoatPlugin = (config.plugins || []).find(
    (plugin) => plugin?.constructor?.name === LAVAMOAT_PLUGIN_CLASS_NAME,
  );
  assert.equal(
    lavamoatPlugin?.options?.policyLocation,
    POLICY_LOCATION,
    'LavaMoatRspackPlugin must point to lavamoat/rspack/web',
  );
  assert.deepEqual(
    lavamoatPlugin?.options?.staticShims,
    [WEB_INTRINSICS_SHIM, LIT_SYMBOL_METADATA_SHIM],
    'LavaMoatRspackPlugin must register Web intrinsics and Lit Symbol.metadata pre-harden shims',
  );
});

test('ONEKEY_LAVAMOAT=0 kill-switch disables LavaMoat in production Web Rspack config', () => {
  const config = loadWebConfigWithEnv({
    NODE_ENV: 'production',
    ONEKEY_LAVAMOAT: '0',
    ONEKEY_LAVAMOAT_GENERATE_POLICY: undefined,
  });

  const pluginNames = getPluginNames(config);
  assert.equal(
    pluginNames.includes(LAVAMOAT_PLUGIN_CLASS_NAME),
    false,
    'ONEKEY_LAVAMOAT=0 must disable LavaMoatRspackPlugin',
  );
  assert.equal(
    pluginNames.filter((name) => name === 'SubresourceIntegrityPlugin').length,
    1,
    'kill-switch Web build must still keep exactly one SubresourceIntegrityPlugin',
  );
  assert.equal(
    (config.plugins || []).some((plugin) => plugin instanceof InjectManifest),
    true,
    'kill-switch Web build must still keep InjectManifest',
  );
});

test('web-intrinsics staticShim installs missing Array.prototype.toSorted/toReversed before hardenIntrinsics()', () => {
  const shimSource = fs.readFileSync(WEB_INTRINSICS_SHIM, 'utf8');
  const script = `
    require('ses');
    delete Array.prototype.toSorted;
    delete Array.prototype.toReversed;
    repairIntrinsics({
      consoleTaming: 'unsafe',
      errorTaming: 'unsafe',
      evalTaming: 'no-eval',
      overrideTaming: 'severe',
      stackFiltering: 'concise',
    });
    ${shimSource}
    hardenIntrinsics();
    if (!Object.isFrozen(Array.prototype)) {
      throw new Error('Array.prototype must be frozen after hardenIntrinsics()');
    }
    const sorted = [3, 1, 2].toSorted((a, b) => a - b);
    if (sorted.join(',') !== '1,2,3') {
      throw new Error('toSorted shim failed');
    }
    const reversed = [1, 2, 3].toReversed();
    if (reversed.join(',') !== '3,2,1') {
      throw new Error('toReversed shim failed');
    }
    // Re-running app bootstrap webIntrinsics.js after freeze must be a no-op.
    require('./packages/shared/src/polyfills/webIntrinsics.js');
  `;
  execFileSync(process.execPath, ['-e', script], {
    cwd: REPO_ROOT,
    stdio: 'pipe',
  });
});

test('lit-symbol-metadata staticShim warms up Symbol.metadata before hardenIntrinsics()', () => {
  const shimSource = fs.readFileSync(LIT_SYMBOL_METADATA_SHIM, 'utf8');
  const script = `
    require('ses');
    delete Symbol.metadata;
    repairIntrinsics({
      consoleTaming: 'unsafe',
      errorTaming: 'unsafe',
      evalTaming: 'no-eval',
      overrideTaming: 'severe',
      stackFiltering: 'concise',
    });
    ${shimSource}
    hardenIntrinsics();
    if (!Object.isFrozen(Symbol)) {
      throw new Error('Symbol must be frozen after hardenIntrinsics()');
    }
    if (typeof Symbol.metadata !== 'symbol') {
      throw new Error('Symbol.metadata must be pre-initialized as a symbol');
    }
    // Simulate @lit/reactive-element lazy initialization after lockdown,
    // both on main realm and inside a Compartment sharing frozen Symbol.
    Symbol.metadata ??= Symbol('metadata');
    const c = new Compartment({ Symbol });
    if (typeof c.globalThis.Symbol.metadata !== 'symbol') {
      throw new Error('Compartment Symbol.metadata must be a symbol');
    }
    if (!Object.isFrozen(c.globalThis.Symbol)) {
      throw new Error('Compartment Symbol must remain frozen');
    }
    c.globalThis.Symbol.metadata ??= c.globalThis.Symbol('metadata');
  `;
  execFileSync(process.execPath, ['-e', script], {
    cwd: REPO_ROOT,
    stdio: 'pipe',
  });
});

test('Web LavaMoat policy and policy-override are valid and documented', () => {
  const summary = validateWebLavaMoatPolicy({
    policyLocation: POLICY_LOCATION,
  });
  assert.ok(
    summary.overrideResourceCount > 0,
    'policy-override.json must contain documented override entries',
  );
  assert.ok(
    summary.policyResourceCount > 0,
    'policy.json must contain generated resource entries',
  );

  const { loadRspackPolicy } = require(
    path.join(REPO_ROOT, 'development/lavamoat-rspack/policy.cjs'),
  );
  const merged = loadRspackPolicy({ policyLocation: POLICY_LOCATION });
  for (const transportResource of [
    'external:../../node_modules/@mysten/sui/dist/grpc/grpc-web-pull.mjs',
    'external:../../node_modules/@mysten/sui/dist/grpc/transport.mjs',
    'external:../../node_modules/@protobuf-ts/grpcweb-transport/build/es2015/grpc-web-transport.js',
  ]) {
    assert.equal(
      merged.resources?.[transportResource]?.globals?.fetch,
      false,
      `Expected ambient fetch grant to be revoked in merged policy for ${transportResource}`,
    );
  }
});

test('Web LavaMoat build artifacts contain SES lockdown, runtime kernel, SRI, and service worker', (t) => {
  const requireBuild = process.env.ONEKEY_LAVAMOAT_SMOKE_REQUIRE_BUILD === '1';
  const indexHtmlPath = path.join(WEB_BUILD_DIR, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    if (requireBuild) {
      assert.fail(
        `Missing Web build output at ${indexHtmlPath}. Run "yarn workspace @onekeyhq/web build:lavamoat" first.`,
      );
    }
    t.skip('web-build not present; skipping artifact smoke assertions');
    return;
  }

  const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
  assert.ok(
    fs.existsSync(path.join(WEB_BUILD_DIR, '404.html')),
    '404.html must exist in web-build',
  );
  assert.ok(
    fs.existsSync(path.join(WEB_BUILD_DIR, 'service-worker.js')),
    'service-worker.js must exist in web-build',
  );

  const scriptTags = [...indexHtml.matchAll(/<script\b[^>]*>/gi)].map(
    (match) => match[0],
  );
  const srcScripts = scriptTags.filter((tag) => /\bsrc="/i.test(tag));
  assert.ok(
    srcScripts.length > 0,
    'index.html must reference built script assets',
  );

  for (const tag of srcScripts) {
    assert.match(
      tag,
      /\bintegrity="sha384-[A-Za-z0-9+/=]+"/,
      `Expected SRI sha384 integrity attribute on script tag: ${tag}`,
    );
  }

  const jsFiles = fs
    .readdirSync(WEB_BUILD_DIR)
    .filter((file) => file.endsWith('.js'));
  const runtimeFiles = jsFiles.filter((file) => file.startsWith('runtime'));
  assert.ok(
    runtimeFiles.length > 0,
    'web-build must emit a runtime chunk JS asset',
  );

  const runtimeContent = runtimeFiles
    .map((file) => fs.readFileSync(path.join(WEB_BUILD_DIR, file), 'utf8'))
    .join('\n');

  const hasLavaMoatRuntime =
    runtimeContent.includes('_LM_') || runtimeContent.includes('LAVAMOAT');
  if (!hasLavaMoatRuntime && !requireBuild) {
    t.skip(
      'existing web-build is a non-LavaMoat build; run build:lavamoat to verify LavaMoat runtime',
    );
    return;
  }

  assert.ok(
    hasLavaMoatRuntime,
    'runtime chunk must contain LavaMoat runtime kernel markers',
  );
  assert.ok(
    runtimeContent.includes('lockdown'),
    'runtime chunk must contain SES lockdown prelude',
  );
});
