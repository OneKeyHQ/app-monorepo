/* eslint-disable no-new-func, no-new -- node:test runtime execution assertions */
'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { buildRepairs } = require('./repairs.cjs');
const { wrapChunkAssets } = require('./wrapAssets.cjs');

function makeMockCompilation(assets) {
  const updated = {};
  return {
    chunks: [{ files: new Set(Object.keys(assets)) }],
    updateAsset(name, src) {
      updated[name] = src.source().toString();
    },
    getUpdated: () => updated,
  };
}

function makeRawAsset(code) {
  return { source: () => code };
}

test('Fail-Closed aborts build when 1 protectable module is missing', () => {
  const assets = {
    'chunk.js': makeRawAsset(
      `"use strict";\n(self["rspackChunkweb"] = self["rspackChunkweb"] || []).push([[1], {\n100(module, exports, __webpack_require__) { exports.a = 1; }\n}]);`,
    ),
  };
  const compilation = makeMockCompilation(assets);
  const moduleAnalysis = {
    protectableModuleIds: new Set([100, 101]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([
      [100, { moduleId: 100, isEsm: false, resource: '/a.js' }],
      [101, { moduleId: 101, isEsm: false, resource: '/missing.js' }],
    ]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([
      [100, 'pkg-a'],
      [101, 'pkg-b'],
    ]),
  };

  assert.throws(
    () =>
      wrapChunkAssets({
        compilation,
        assets,
        moduleAnalysis,
        identifierLookup,
      }),
    /Fail-Closed Assertion Failed.*wrapped=1, expected=2.*missing\.js/,
  );
});

test('Fail-Closed aborts build on unknown moduleId in chunk', () => {
  const assets = {
    'chunk.js': makeRawAsset(
      `(self["rspackChunkweb"] = self["rspackChunkweb"] || []).push([[1], {\n100(module) { module.exports = 1; },\n999(module) { module.exports = 2; }\n}]);`,
    ),
  };
  const compilation = makeMockCompilation(assets);
  const moduleAnalysis = {
    protectableModuleIds: new Set([100]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([
      [100, { moduleId: 100, isEsm: false, resource: '/a.js' }],
    ]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([[100, 'pkg-a']]),
  };

  assert.throws(
    () =>
      wrapChunkAssets({
        compilation,
        assets,
        moduleAnalysis,
        identifierLookup,
      }),
    /Unknown moduleId "999"/,
  );
});

test('wraps CJS this-binding, ESM strict this=undefined, and async TLA modules', async () => {
  const assets = {
    'chunk.js': makeRawAsset(
      `"use strict";\n(self["rspackChunkweb"] = self["rspackChunkweb"] || []).push([[1], {\n` +
        `100(module, exports) { this.cjsVal = 42; exports.ok = (this === exports); },\n` +
        `101(__unused_rspack_module, __webpack_exports__, __webpack_require__) { __webpack_exports__.esmThis = this; },\n` +
        `102: async function(module, __webpack_exports__, __webpack_require__) { const v = await Promise.resolve(7); __webpack_exports__.val = v; }\n` +
        `}]);`,
    ),
  };
  const compilation = makeMockCompilation(assets);
  const moduleAnalysis = {
    protectableModuleIds: new Set([100, 101, 102]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([
      [100, { moduleId: 100, isEsm: false, resource: '/cjs.js' }],
      [101, { moduleId: 101, isEsm: true, resource: '/esm.mjs' }],
      [102, { moduleId: 102, isEsm: true, resource: '/tla.mjs' }],
    ]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([
      [100, 'pkg-cjs'],
      [101, 'pkg-esm'],
      [102, 'pkg-tla'],
    ]),
  };

  const metrics = wrapChunkAssets({
    compilation,
    assets,
    moduleAnalysis,
    identifierLookup,
  });
  assert.equal(metrics.wrappedCount, 3);
  assert.equal(metrics.totalAsyncModulesWrapped, 1);

  const out = compilation.getUpdated()['chunk.js'];
  const modules = {};
  const fakeSelf = {
    rspackChunkweb: { push: ([, mods]) => Object.assign(modules, mods) },
  };
  new Function('self', out)(fakeSelf);

  const lmFn = (_id, kit) => ({
    s: new Proxy(Object.create(null), { has: () => true }),
    r: kit,
    g: { Promise },
  });
  const fakeReq = Object.assign(() => {}, { _L: lmFn, _LM_: lmFn });

  const m100 = { exports: {} };
  modules[100].call(m100.exports, m100, m100.exports, fakeReq);
  assert.equal(m100.exports.cjsVal, 42);
  assert.equal(m100.exports.ok, true);

  const m101 = { exports: {} };
  modules[101].call(m101.exports, m101, m101.exports, fakeReq);
  assert.equal(m101.exports.esmThis, undefined);

  const m102 = { exports: {} };
  await modules[102].call(m102.exports, m102, m102.exports, fakeReq);
  assert.equal(m102.exports.val, 7);
});

test('buildRepairs includes targeted repairs based on policy globals', () => {
  const minimal = buildRepairs({ resources: {} });
  assert.ok(minimal.includes('elevateSecretPrototype'));
  assert.ok(!minimal.includes('MessageEvent'));

  const withMsg = buildRepairs({
    resources: { pkgA: { globals: { addEventListener: true, event: true } } },
  });
  assert.ok(withMsg.includes('MessageEvent'));
  assert.ok(withMsg.includes('globalThis.event = undefined'));
});

test('SES source transforms preserve function eval in strings and member .eval() calls', () => {
  const assets = {
    'chunk.js': makeRawAsset(
      `(self["rspackChunkweb"] = self["rspackChunkweb"] || []).push([[1], {\n` +
        `100(module) { const src = "function eval(x) { return x; }"; const obj = { eval: (v) => v }; module.exports = { src, a: obj.eval(1) }; }\n` +
        `}]);`,
    ),
  };
  const compilation = makeMockCompilation(assets);
  const moduleAnalysis = {
    protectableModuleIds: new Set([100]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([
      [100, { moduleId: 100, isEsm: false, resource: '/eval-safe.js' }],
    ]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([[100, 'pkg-eval']]),
  };
  wrapChunkAssets({ compilation, assets, moduleAnalysis, identifierLookup });
  const out = compilation.getUpdated()['chunk.js'];
  assert.doesNotMatch(out, /function\s*\(0,eval\)/);
  assert.doesNotMatch(out, /\.\(0,eval\)/);
  // Must parse without SyntaxError
  new Function('self', out);
});
