/* eslint-disable no-new-func, no-new, max-classes-per-file -- node:test runtime execution assertions */
'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  diffRspackPolicies,
  normalizeRspackPolicy,
  stringifyRspackPolicy,
  validateRspackPolicy,
} = require('./policy-utils.cjs');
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

test('message listener repair supports removeEventListener, deduplication, and capture separation', () => {
  const repairSrc = buildRepairs({
    resources: {
      pkgA: { globals: { addEventListener: true, removeEventListener: true } },
    },
  });
  const exportsObj = {};
  const fakeWindow = new EventTarget();
  fakeWindow.window = fakeWindow;
  fakeWindow.MessageEvent = function MockMessageEvent(type, init) {
    const ev = new Event(type);
    ev.data = init?.data;
    return ev;
  };
  fakeWindow.Compartment = class MockCompartment {
    constructor() {
      this.globalThis = {};
    }
  };
  new Function(
    'exports',
    'globalThis',
    'MessageEvent',
    'Compartment',
    repairSrc,
  )(exportsObj, fakeWindow, fakeWindow.MessageEvent, fakeWindow.Compartment);

  const compGlobal = {};
  const endowments = {
    addEventListener: EventTarget.prototype.addEventListener,
    removeEventListener: EventTarget.prototype.removeEventListener,
  };
  exportsObj.addEventListener(endowments, fakeWindow, compGlobal);
  exportsObj.removeEventListener(endowments, fakeWindow, compGlobal);

  let bubbleHits = 0;
  let captureHits = 0;
  const onBubble = () => {
    bubbleHits += 1;
  };
  const onCapture = () => {
    captureHits += 1;
  };

  // Duplicate add with same capture flag must deduplicate
  endowments.addEventListener('message', onBubble, { capture: false });
  endowments.addEventListener('message', onBubble, { capture: false });
  endowments.addEventListener('message', onCapture, { capture: true });

  fakeWindow.dispatchEvent(new Event('message'));
  assert.equal(bubbleHits, 1);
  assert.equal(captureHits, 1);

  // Removing bubble listener must not remove capture listener
  endowments.removeEventListener('message', onBubble, { capture: false });
  fakeWindow.dispatchEvent(new Event('message'));
  assert.equal(bubbleHits, 1);
  assert.equal(captureHits, 2);

  // Removing capture listener must stop further invocations
  endowments.removeEventListener('message', onCapture, { capture: true });
  fakeWindow.dispatchEvent(new Event('message'));
  assert.equal(captureHits, 2);

  // Verify native host window is never exposed via event.target / currentTarget / composedPath
  let msgSnapshot;
  const inspectMessage = (ev) => {
    msgSnapshot = {
      target: ev.target,
      currentTarget: ev.currentTarget,
      path: ev.composedPath(),
    };
    ev.preventDefault();
  };
  endowments.addEventListener('message', inspectMessage);
  fakeWindow.dispatchEvent(new Event('message'));
  assert.equal(msgSnapshot.target, compGlobal);
  assert.equal(msgSnapshot.currentTarget, compGlobal);
  assert.notEqual(msgSnapshot.target, fakeWindow);
  assert.ok(!msgSnapshot.path.includes(fakeWindow));
  endowments.removeEventListener('message', inspectMessage);

  // Also verify non-message events (e.g. resize) mask host window and support object listeners
  let resizeSnapshot;
  const resizeHandler = {
    handleEvent(ev) {
      resizeSnapshot = {
        target: ev.target,
        currentTarget: ev.currentTarget,
      };
    },
  };
  endowments.addEventListener('resize', resizeHandler);
  fakeWindow.dispatchEvent(new Event('resize'));
  assert.equal(resizeSnapshot.target, compGlobal);
  assert.equal(resizeSnapshot.currentTarget, compGlobal);
  assert.notEqual(resizeSnapshot.target, fakeWindow);
  endowments.removeEventListener('resize', resizeHandler);
  resizeSnapshot = undefined;
  fakeWindow.dispatchEvent(new Event('resize'));
  assert.equal(resizeSnapshot, undefined);

  // Verify BeforeUnloadEvent-style native brand-checked returnValue setter works through Proxy
  const beforeUnloadEv = new Event('beforeunload');
  let storedReturnValue = '';
  Object.defineProperty(beforeUnloadEv, 'returnValue', {
    get() {
      if (this !== beforeUnloadEv) {
        throw new TypeError('Illegal invocation');
      }
      return storedReturnValue;
    },
    set(v) {
      if (this !== beforeUnloadEv) {
        throw new TypeError('Illegal invocation');
      }
      storedReturnValue = String(v);
    },
    configurable: true,
  });
  const onBeforeUnload = (ev) => {
    ev.preventDefault();
    ev.returnValue = true;
  };
  endowments.addEventListener('beforeunload', onBeforeUnload);
  fakeWindow.dispatchEvent(beforeUnloadEv);
  assert.equal(storedReturnValue, 'true');
  endowments.removeEventListener('beforeunload', onBeforeUnload);

  // Verify DOM nodes propagating to window cannot leak ownerDocument.defaultView to compartments without document access
  const fakeDomNode = { ownerDocument: { defaultView: fakeWindow } };
  const domEvent = new Event('click');
  Object.defineProperties(domEvent, {
    srcElement: { value: fakeDomNode, configurable: true },
    relatedTarget: { value: fakeDomNode, configurable: true },
    view: { value: fakeWindow, configurable: true },
    composedPath: {
      value: () => [fakeDomNode, fakeWindow],
      configurable: true,
    },
  });
  let domSnapshot;
  const onClick = (ev) => {
    domSnapshot = {
      srcElement: ev.srcElement,
      relatedTarget: ev.relatedTarget,
      view: ev.view,
      path: ev.composedPath(),
    };
  };
  endowments.addEventListener('click', onClick);
  fakeWindow.dispatchEvent(domEvent);
  assert.equal(domSnapshot.srcElement, compGlobal);
  assert.equal(domSnapshot.relatedTarget, compGlobal);
  assert.equal(domSnapshot.view, compGlobal);
  assert.ok(!domSnapshot.path.includes(fakeDomNode));
  assert.ok(!domSnapshot.path.includes(fakeWindow));
  endowments.removeEventListener('click', onClick);
});

test('getSesPreludeSource transpiles optional chaining when swcTarget is es2017 and initializes in classic script', () => {
  const vm = require('vm');
  const { getSesPreludeSource } = require('./runtime.cjs');
  const transpiled = getSesPreludeSource('es2017');
  assert.ok(transpiled.length > 1000);
  // ES2017 target must transpile away optional chaining (?.) and nullish coalescing (??)
  assert.doesNotMatch(transpiled, /\?\./);
  assert.doesNotMatch(transpiled, /\?\?/);
  // Parse with acorn (ES2020 allows BigInt literals like 0n which Chromium 67 natively supports)
  const acorn = require('acorn');
  const ast = acorn.parse(transpiled, { ecmaVersion: 2020 });
  assert.equal(ast.type, 'Program');

  // Execute as a classic (non-strict) script to ensure SES initializes without SES_NO_SLOPPY
  // and does not leak strict mode to subsequent `with (...)` wrappers in the same bundle.
  const ctx = vm.createContext({ console });
  vm.runInContext(
    `${transpiled}\nvar __sloppyCheck; with ({ x: 42 }) { __sloppyCheck = x; }`,
    ctx,
  );
  assert.equal(typeof ctx.Compartment, 'function');
  assert.equal(typeof ctx.repairIntrinsics, 'function');
  assert.equal(ctx.__sloppyCheck, 42);
});

test('runtime-kernel works without Object.fromEntries and preserves top/parent window identity', () => {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');
  const kernelSrc = fs.readFileSync(
    path.join(__dirname, 'runtime-kernel.js'),
    'utf8',
  );

  const runScenario = ({ isTop }) => {
    const outerTop = { name: 'outer-top' };
    const hostGlobal = {
      console,
      Map,
      Set,
      WeakMap,
      Proxy,
      Math,
      Date,
      Array,
      Object: Object.assign(Object.create(null), {
        keys: Object.keys,
        create: Object.create,
        freeze: Object.freeze,
        assign: Object.assign,
        defineProperty: Object.defineProperty,
        defineProperties: Object.defineProperties,
        getOwnPropertyDescriptors: Object.getOwnPropertyDescriptors,
        entries: Object.entries,
        values: Object.values,
        // Intentionally omit fromEntries to emulate Chromium 67
      }),
      Error,
      TypeError,
      String,
      Number,
      Boolean,
      Symbol,
      Reflect,
      repairIntrinsics: () => {},
      hardenIntrinsics: () => {},
      harden: (x) => x,
      Compartment: class TestCompartment {
        constructor(endowments) {
          this.globalThis = Object.assign({}, endowments);
        }
      },
      LAVAMOAT: {
        root: '$root$',
        idmap: { pkgA: ['1'] },
        unenforceable: [],
        ctxm: [],
        kch: [],
        externals: {},
        options: { lockdown: {} },
        policy: {
          resources: {
            pkgA: { globals: { top: true, parent: true } },
            pkgNoTop: { globals: {} },
          },
        },
        ENUM: {
          NAME_scopeTerminator: 'sc',
          NAME_runtimeHandler: 'rh',
          NAME_globalThis: 'gt',
        },
        endowmentsToolkit: () => ({
          copyWrappedGlobals: (src, dst, aliases) => {
            Object.defineProperties(dst, {
              top: { value: src.top, configurable: true },
              parent: { value: src.parent, configurable: true },
            });
            for (const alias of aliases) {
              Object.defineProperty(dst, alias, {
                value: dst,
                configurable: true,
              });
            }
          },
          getEndowmentsForConfig: (rootGlobal, pkgPolicy) => {
            const out = {};
            if (pkgPolicy.globals && pkgPolicy.globals.top) {
              out.top = rootGlobal.top;
            }
            if (pkgPolicy.globals && pkgPolicy.globals.parent) {
              out.parent = rootGlobal.parent;
            }
            return out;
          },
        }),
        repairs: {},
      },
    };
    hostGlobal.globalThis = hostGlobal;
    hostGlobal.self = hostGlobal;
    hostGlobal.window = hostGlobal;
    hostGlobal.top = isTop ? hostGlobal : outerTop;
    hostGlobal.parent = isTop ? hostGlobal : outerTop;

    vm.runInNewContext(kernelSrc, hostGlobal);
    const runtimeFn = hostGlobal.LAVAMOAT.defaultExport;
    const rootCtx = runtimeFn('$root$', {});
    const pkgACtx = runtimeFn('pkgA', {});
    const pkgNoTopCtx = runtimeFn('pkgNoTop', {});
    return {
      rootGlobal: rootCtx.gt,
      pkgAGlobal: pkgACtx.gt,
      pkgNoTopGlobal: pkgNoTopCtx.gt,
      outerTop,
    };
  };

  // Top-level window: top === self and parent === self for root & authorized package
  const topRes = runScenario({ isTop: true });
  assert.equal(topRes.rootGlobal.top, topRes.rootGlobal.self);
  assert.equal(topRes.rootGlobal.parent, topRes.rootGlobal.self);
  assert.equal(topRes.pkgAGlobal.top, topRes.pkgAGlobal.self);
  assert.equal(topRes.pkgAGlobal.parent, topRes.pkgAGlobal.self);
  assert.equal('top' in topRes.pkgNoTopGlobal, false);

  // Embedded iframe: top !== self and parent !== self
  const iframeRes = runScenario({ isTop: false });
  assert.notEqual(iframeRes.rootGlobal.top, iframeRes.rootGlobal.self);
  assert.equal(iframeRes.rootGlobal.top, iframeRes.outerTop);
  assert.notEqual(iframeRes.pkgAGlobal.top, iframeRes.pkgAGlobal.self);
  assert.equal(iframeRes.pkgAGlobal.top, iframeRes.outerTop);
});

test('normalizeRspackPolicy sorts keys, strips falsy/empty entries, and produces stable JSON', () => {
  const raw = {
    resources: {
      'pkg-b': {
        packages: { 'pkg-z': true, 'pkg-a': false, 'pkg-c': true },
        globals: { window: 'read', fetch: false, crypto: true },
        builtin: {},
        native: false,
      },
      'pkg-a': {
        globals: { setTimeout: false },
        packages: {},
      },
    },
  };

  const normalized = normalizeRspackPolicy(raw);
  assert.deepEqual(Object.keys(normalized.resources), ['pkg-a', 'pkg-b']);
  assert.deepEqual(normalized.resources['pkg-a'], {});
  assert.deepEqual(normalized.resources['pkg-b'], {
    globals: { crypto: true, window: 'read' },
    packages: { 'pkg-c': true, 'pkg-z': true },
  });

  const reordered = {
    resources: {
      'pkg-a': {},
      'pkg-b': {
        globals: { window: 'read', crypto: true },
        packages: { 'pkg-z': true, 'pkg-c': true },
      },
    },
  };
  assert.equal(stringifyRspackPolicy(raw), stringifyRspackPolicy(reordered));
});

test('validateRspackPolicy accepts valid policies and reports structural/type errors', () => {
  const validResult = validateRspackPolicy({
    resources: {
      'pkg-a': {
        globals: { fetch: true, location: 'read', navigator: 'write' },
        packages: { 'pkg-b': true },
        builtin: { 'node:crypto': true },
        native: true,
        env: 'unfrozen',
      },
    },
  });
  assert.equal(validResult.valid, true);
  assert.deepEqual(validResult.errors, []);

  const invalidResult = validateRspackPolicy({
    resources: {
      'pkg-bad': {
        globals: { fetch: 'admin' },
        packages: { 'pkg-b': 'yes' },
        native: 'true',
        unknownField: 123,
      },
    },
  });
  assert.equal(invalidResult.valid, false);
  assert.ok(invalidResult.errors.some((e) => e.includes('unsupported field')));
  assert.ok(invalidResult.errors.some((e) => e.includes('globals["fetch"]')));
  assert.ok(invalidResult.errors.some((e) => e.includes('packages["pkg-b"]')));
  assert.ok(invalidResult.errors.some((e) => e.includes('.native')));

  const nonObject = validateRspackPolicy(null);
  assert.equal(nonObject.valid, false);
});

test('diffRspackPolicies detects additions, removals, and privilege escalations accurately', () => {
  const base = {
    resources: {
      'pkg-a': {
        globals: { document: 'read', fetch: true },
        packages: { 'pkg-b': true },
      },
      'pkg-removed': {
        globals: { crypto: true },
      },
    },
  };

  // Identical (with different key order) -> no changes
  const sameDiff = diffRspackPolicies(base, {
    resources: {
      'pkg-removed': { globals: { crypto: true } },
      'pkg-a': {
        packages: { 'pkg-b': true },
        globals: { fetch: true, document: 'read' },
      },
    },
  });
  assert.equal(sameDiff.hasChanges, false);
  assert.equal(sameDiff.hasPrivilegeEscalation, false);

  // Narrowing permissions only -> hasChanges=true, hasPrivilegeEscalation=false
  const narrowedDiff = diffRspackPolicies(base, {
    resources: {
      'pkg-a': {
        globals: { document: 'read' },
        packages: { 'pkg-b': true },
      },
    },
  });
  assert.equal(narrowedDiff.hasChanges, true);
  assert.equal(narrowedDiff.hasPrivilegeEscalation, false);
  assert.deepEqual(narrowedDiff.removedResources, ['pkg-removed']);
  assert.deepEqual(narrowedDiff.changedResources['pkg-a'].globals.removed, {
    fetch: true,
  });

  // Escalating read -> write on globals -> hasPrivilegeEscalation=true
  const escalatedDiff = diffRspackPolicies(base, {
    resources: {
      'pkg-a': {
        globals: { document: 'write', fetch: true },
        packages: { 'pkg-b': true },
      },
      'pkg-removed': {
        globals: { crypto: true },
      },
    },
  });
  assert.equal(escalatedDiff.hasChanges, true);
  assert.equal(escalatedDiff.hasPrivilegeEscalation, true);
  assert.deepEqual(escalatedDiff.changedResources['pkg-a'].globals.changed, {
    document: { before: 'read', after: 'write' },
  });

  // Adding a new package with globals -> hasPrivilegeEscalation=true
  const addedPkgDiff = diffRspackPolicies(base, {
    resources: {
      ...base.resources,
      'pkg-new': {
        globals: { localStorage: true },
      },
    },
  });
  assert.equal(addedPkgDiff.hasChanges, true);
  assert.equal(addedPkgDiff.hasPrivilegeEscalation, true);
  assert.deepEqual(addedPkgDiff.addedResources, ['pkg-new']);

  // Upgrading boolean true (read) -> 'write' -> hasPrivilegeEscalation=true
  const trueToWriteDiff = diffRspackPolicies(
    { resources: { 'pkg-a': { globals: { fetch: true } } } },
    { resources: { 'pkg-a': { globals: { fetch: 'write' } } } },
  );
  assert.equal(trueToWriteDiff.hasChanges, true);
  assert.equal(trueToWriteDiff.hasPrivilegeEscalation, true);
  assert.deepEqual(trueToWriteDiff.changedResources['pkg-a'].globals.changed, {
    fetch: { before: true, after: 'write' },
  });

  // Changing between true and 'read' does not escalate privileges
  const trueToReadDiff = diffRspackPolicies(
    { resources: { 'pkg-a': { globals: { fetch: true } } } },
    { resources: { 'pkg-a': { globals: { fetch: 'read' } } } },
  );
  assert.equal(trueToReadDiff.hasChanges, true);
  assert.equal(trueToReadDiff.hasPrivilegeEscalation, false);
});

test('message listener repair isolates MessageEvent.source per compartment and never leaks native event', () => {
  const repairSource = buildRepairs({
    resources: { pkgA: { globals: { addEventListener: true } } },
  });

  const listeners = [];
  class FakeMessageEvent {
    constructor(type, init = {}) {
      this.type = type;
      this._source = init.source;
      this.target = init.target;
    }

    get source() {
      return this._source;
    }

    returnSelf() {
      return this;
    }
  }

  const realGlobal = {
    MessageEvent: FakeMessageEvent,
    Compartment: class FakeCompartment {
      constructor() {
        this.globalThis = { isLastResort: true };
      }
    },
    addEventListener(type, fn) {
      listeners.push({ type, fn });
    },
    removeEventListener() {},
  };
  realGlobal.window = realGlobal;

  const exportsObj = {};
  const install = new Function(
    'globalThis',
    'MessageEvent',
    'Compartment',
    'exports',
    repairSource,
  );
  install(realGlobal, FakeMessageEvent, realGlobal.Compartment, exportsObj);

  const compAGlobal = { name: 'compA' };
  const compBGlobal = { name: 'compB', secretCapability: 'top-secret' };

  const endowmentsA = { addEventListener: realGlobal.addEventListener };
  const endowmentsB = { addEventListener: realGlobal.addEventListener };
  exportsObj.addEventListener(endowmentsA, realGlobal, compAGlobal);
  exportsObj.addEventListener(endowmentsB, realGlobal, compBGlobal);

  let capturedEventA;
  let capturedEventB;
  endowmentsA.addEventListener('message', (ev) => {
    capturedEventA = ev;
  });
  endowmentsB.addEventListener('message', (ev) => {
    capturedEventB = ev;
  });

  const nativeEvent = new FakeMessageEvent('message', {
    source: realGlobal,
    target: realGlobal,
  });
  for (const { fn } of listeners) {
    fn(nativeEvent);
  }

  // Asynchronous read after both listeners ran: compA must still see compAGlobal, not compBGlobal
  assert.equal(capturedEventA.source, compAGlobal);
  assert.equal(capturedEventB.source, compBGlobal);
  assert.notEqual(capturedEventA.source, compBGlobal);

  // Calling a method returning `this` must never leak the unwrapped nativeEvent
  const returned = capturedEventA.returnSelf();
  assert.notEqual(returned, nativeEvent);
  assert.equal(returned.target, compAGlobal);

  // Cross-origin WindowProxy source must be proxied without probing ownerDocument:
  // preserves identity across deliveries, blocks parent/top/opener/document escape, allows postMessage
  const posted = [];
  const crossOriginSource = new Proxy(
    {
      parent: realGlobal,
      top: realGlobal,
      opener: realGlobal,
      postMessage(msg, targetOrigin) {
        posted.push({ msg, targetOrigin });
      },
    },
    {
      has(_t, prop) {
        if (prop === 'ownerDocument' || prop === 'defaultView') {
          throw new DOMException(
            'Blocked a frame from accessing cross-origin property',
            'SecurityError',
          );
        }
        return false;
      },
    },
  );
  const crossOriginEvent1 = new FakeMessageEvent('message', {
    source: crossOriginSource,
    target: realGlobal,
  });
  const crossOriginEvent2 = new FakeMessageEvent('message', {
    source: crossOriginSource,
    target: realGlobal,
  });
  listeners[0].fn(crossOriginEvent1);
  const firstSource = capturedEventA.source;
  listeners[0].fn(crossOriginEvent2);
  const secondSource = capturedEventA.source;

  assert.notEqual(firstSource, crossOriginSource);
  assert.equal(firstSource, secondSource);
  assert.equal(firstSource.parent, undefined);
  assert.equal(firstSource.top, undefined);
  assert.equal(firstSource.opener, undefined);
  assert.equal(firstSource.document, undefined);
  firstSource.postMessage('ping', 'https://example.com');
  assert.deepEqual(posted, [
    { msg: 'ping', targetOrigin: 'https://example.com' },
  ]);

  // Non-MessageEvent with a DOM element `source` (e.g. ToggleEvent) must enforce immutable
  // installed document grant even if the compartment writes its own `globalThis.document`
  compAGlobal.document = { fake: true };
  let capturedToggleEvent;
  endowmentsA.addEventListener('toggle', (ev) => {
    capturedToggleEvent = ev;
  });
  const domButton = { ownerDocument: { cookie: 'secret' } };
  const toggleListener = listeners.find((l) => l.type === 'toggle');
  toggleListener.fn({ type: 'toggle', source: domButton, target: domButton });
  assert.equal(capturedToggleEvent.source, compAGlobal);
  assert.equal(capturedToggleEvent.target, compAGlobal);

  // Compartment WITH an installed document grant preserves exact iframe.contentWindow identity
  const compDocGlobal = { name: 'compDoc' };
  const endowmentsDoc = { addEventListener: realGlobal.addEventListener };
  exportsObj.addEventListener(endowmentsDoc, realGlobal, compDocGlobal, {
    hasDocumentGrant: true,
  });
  let capturedDocEvent;
  endowmentsDoc.addEventListener('message', (ev) => {
    capturedDocEvent = ev;
  });
  const docMsgListener = listeners[listeners.length - 1];
  docMsgListener.fn(crossOriginEvent1);
  assert.equal(capturedDocEvent.source, crossOriginSource);

  // Partial dot-path `document.*` grant must NOT enable full DOM access in runtime-kernel
  const partialEndowments = {
    addEventListener: realGlobal.addEventListener,
    document: { createElement() {} },
  };
  const compPartialGlobal = { name: 'compPartial' };
  exportsObj.addEventListener(
    partialEndowments,
    realGlobal,
    compPartialGlobal,
    {
      hasDocumentGrant: false,
    },
  );
  let capturedPartialEvent;
  partialEndowments.addEventListener('message', (ev) => {
    capturedPartialEvent = ev;
  });
  const partialMsgListener = listeners[listeners.length - 1];
  partialMsgListener.fn(crossOriginEvent1);
  assert.notEqual(capturedPartialEvent.source, crossOriginSource);
  assert.equal(capturedPartialEvent.source.parent, undefined);

  // TOCTOU getter on `length` must only be read once and exceptions must be translated to host Error
  let lengthReads = 0;
  const hostileSource = {
    get length() {
      lengthReads += 1;
      return lengthReads === 1 ? 1 : { leakedRealmObj: true };
    },
    postMessage() {
      const foreignErr = { isForeignError: true };
      throw foreignErr;
    },
  };
  realGlobal.Error = Error;
  listeners[0].fn(
    new FakeMessageEvent('message', {
      source: hostileSource,
      target: realGlobal,
    }),
  );
  assert.equal(capturedEventA.source.length, 1);
  assert.equal(lengthReads, 1);
  assert.throws(
    () => capturedEventA.source.postMessage('ping', 'https://example.com'),
    (err) => err instanceof Error && !err.isForeignError,
  );

  // If host addEventListener throws, wrapper must NOT be cached so retry with new `once` succeeds cleanly
  let shouldThrow = true;
  const retryListeners = [];
  const retryRealGlobal = {
    ...realGlobal,
    addEventListener(type, fn, opts) {
      if (shouldThrow) {
        shouldThrow = false;
        throw new TypeError('invalid options');
      }
      retryListeners.push({ type, fn, opts });
    },
    removeEventListener(type, fn) {
      const idx = retryListeners.findIndex(
        (l) => l.type === type && l.fn === fn,
      );
      if (idx >= 0) retryListeners.splice(idx, 1);
    },
  };
  const retryEndowments = {
    addEventListener: retryRealGlobal.addEventListener,
    removeEventListener: retryRealGlobal.removeEventListener,
  };
  const retryComp = { name: 'compRetry' };
  exportsObj.addEventListener(retryEndowments, retryRealGlobal, retryComp);
  exportsObj.removeEventListener(retryEndowments, retryRealGlobal, retryComp);
  const retryCb = () => {};
  assert.throws(
    () => retryEndowments.addEventListener('message', retryCb, { once: true }),
    /invalid options/,
  );
  retryEndowments.addEventListener('message', retryCb, { once: false });
  assert.equal(retryListeners.length, 1);
  // Firing event with once:false must keep wrapper cached so removeEventListener still removes it
  retryListeners[0].fn(
    new FakeMessageEvent('message', { source: retryRealGlobal }),
  );
  retryEndowments.removeEventListener('message', retryCb);
  assert.equal(retryListeners.length, 0);
});

test('SES source transforms preserve string and template literals while transforming code', () => {
  const { applySesSourceTransforms } = require('./wrapAssets.cjs');
  const src = `
    exports.s1 = "import('foo')";
    exports.s2 = '<!-- html -->';
    exports.s3 = "eval('1')";
    exports.re = /'/;
    exports.t1 = \`prefix import('bar') <!-- \${eval('1+1')} -->\`;
    const run = () => import('baz');
    exports.hasRun = typeof run === 'function';
  `;
  const transformed = applySesSourceTransforms(src);
  assert.ok(transformed.includes('"import(\'foo\')"'));
  assert.ok(transformed.includes("'<!-- html -->'"));
  assert.ok(transformed.includes('"eval(\'1\')"'));
  assert.match(
    transformed,
    /`prefix import\('bar'\) <!-- \$\{\(0,eval\)\('1\+1'\)\} -->`/,
  );
  assert.ok(transformed.includes("__import__('baz')"));

  // Execute transformed code to confirm exported strings match verbatim
  const exportsObj = {};
  const fn = new Function('exports', '__import__', transformed);
  fn(exportsObj, () => {});
  assert.equal(exportsObj.s1, "import('foo')");
  assert.equal(exportsObj.s2, '<!-- html -->');
  assert.equal(exportsObj.s3, "eval('1')");
  assert.equal(exportsObj.t1, "prefix import('bar') <!-- 2 -->");
});

test('preserves top-level CJS arguments with policy-wrapped require in both this and non-this branches', () => {
  const assets = {
    'args.js': makeRawAsset(
      `"use strict";
(self["rspackChunkweb"] = self["rspackChunkweb"] || []).push([[1], {
  501(module, exports, __webpack_require__) {
    exports.count = arguments.length;
    exports.sameMod = arguments[0] === module;
    exports.sameExp = arguments[1] === exports;
    exports.reqMarker = arguments[2].marker;
  },
  502(module, exports, __webpack_require__) {
    this.fromThis = true;
    exports.count = arguments.length;
    exports.sameMod = arguments[0] === module;
    exports.reqMarker = arguments[2].marker;
  }
}]);`,
    ),
  };

  const compilation = makeMockCompilation(assets);
  const moduleAnalysis = {
    protectableModuleIds: new Set([501, 502]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([
      [501, { moduleId: 501, isEsm: false }],
      [502, { moduleId: 502, isEsm: false }],
    ]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([
      [501, 'pkg-a'],
      [502, 'pkg-a'],
    ]),
  };

  wrapChunkAssets({ compilation, assets, moduleAnalysis, identifierLookup });
  const wrappedCode = compilation.getUpdated()['args.js'];

  const chunks = [];
  const fakeSelf = { rspackChunkweb: chunks };
  new Function('self', wrappedCode)(fakeSelf);
  const moduleTable = chunks[0][1];

  const wrappedRequire = Object.assign(() => {}, {
    marker: 'wrapped-policy-require',
  });
  const rawRequire = Object.assign(() => {}, {
    marker: 'raw-unwrapped-require',
    _L(_resId, kit) {
      const runtimeHandler = { ...kit };
      for (const k of Object.keys(runtimeHandler)) {
        if (runtimeHandler[k] === rawRequire) {
          runtimeHandler[k] = wrappedRequire;
        }
      }
      return {
        s: new Proxy(Object.create(null), { has: () => true }),
        r: runtimeHandler,
        g: {},
      };
    },
  });

  const mod501 = { exports: {} };
  moduleTable[501].call(mod501.exports, mod501, mod501.exports, rawRequire);
  assert.equal(mod501.exports.count, 3);
  assert.equal(mod501.exports.sameMod, true);
  assert.equal(mod501.exports.sameExp, true);
  assert.equal(mod501.exports.reqMarker, 'wrapped-policy-require');

  const mod502 = { exports: {} };
  moduleTable[502].call(mod502.exports, mod502, mod502.exports, rawRequire);
  assert.equal(mod502.exports.fromThis, true);
  assert.equal(mod502.exports.count, 3);
  assert.equal(mod502.exports.sameMod, true);
  assert.equal(mod502.exports.reqMarker, 'wrapped-policy-require');
});

test('LavaMoatRspackPlugin registers watchRun and rejects invalid policy before emitting runtime', () => {
  const { LavaMoatRspackPlugin } = require('./plugin.cjs');
  const plugin = new LavaMoatRspackPlugin({
    policy: {
      resources: {
        pkgA: {
          packages: { pkgB: 'false' },
        },
      },
    },
  });

  const hooksRegistered = {
    beforeRun: false,
    watchRun: false,
  };
  let additionalTreeCb;
  const fakeCompiler = {
    context: process.cwd(),
    options: { optimization: {} },
    hooks: {
      beforeRun: {
        tapAsync(_name, cb) {
          hooksRegistered.beforeRun = typeof cb === 'function';
        },
      },
      watchRun: {
        tapAsync(_name, cb) {
          hooksRegistered.watchRun = typeof cb === 'function';
        },
      },
      thisCompilation: {
        tap(_name, cb) {
          cb({
            compiler: fakeCompiler,
            modules: [],
            chunks: [],
            chunkGraph: {
              getModuleId: () => 1,
              getModuleChunksIterable: () => [],
            },
            hooks: {
              additionalTreeRuntimeRequirements: {
                tap(_n, treeCb) {
                  additionalTreeCb = treeCb;
                },
              },
              processAssets: { tap() {} },
            },
          });
        },
      },
      done: { tap() {} },
    },
  };

  plugin.apply(fakeCompiler);
  assert.equal(hooksRegistered.beforeRun, true);
  assert.equal(hooksRegistered.watchRun, true);

  assert.throws(
    () => additionalTreeCb({ hasRuntime: () => true }, new Set()),
    /Invalid policy[\s\S]*packages\["pkgB"\] must be a boolean/,
  );
});

test('wrapChunkAssets preserves per-line source map mappings inside wrapped module bodies', () => {
  const { rspack } = require('@rspack/core');
  const sourceCode = [
    '"use strict";',
    '(self["rspackChunkweb"] = self["rspackChunkweb"] || []).push([[1], {',
    '  601(module, exports, __webpack_require__) {',
    '    const lineA = 1;',
    '    const lineB = 2;',
    '    exports.sum = lineA + lineB;',
    '  }',
    '}]);',
  ].join('\n');

  const updatedAssets = {};
  const originalSource = new rspack.sources.OriginalSource(
    sourceCode,
    'mapped.js',
  );
  const assets = { 'mapped.js': originalSource };
  const compilation = {
    chunks: [{ files: new Set(['mapped.js']) }],
    updateAsset(name, src) {
      updatedAssets[name] = src;
    },
  };
  const moduleAnalysis = {
    protectableModuleIds: new Set([601]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([[601, { moduleId: 601, isEsm: false }]]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([[601, 'pkg-a']]),
  };

  wrapChunkAssets({ compilation, assets, moduleAnalysis, identifierLookup });
  const result = updatedAssets['mapped.js'].sourceAndMap();
  assert.ok(result.map, 'expected source map to be preserved');
  assert.ok(result.source.includes('const lineA = 1;\n    const lineB = 2;'));
  // Mappings string should contain multiple line entries (semicolons) corresponding to preserved body lines
  const mappedLines = result.map.mappings.split(';');
  assert.ok(
    mappedLines.length >= 6,
    `expected preserved multi-line mappings, got ${mappedLines.length}`,
  );
});

test('LavaMoatRspackPlugin constructor fails closed when neither policy nor policyLocation is provided', () => {
  const { LavaMoatRspackPlugin } = require('./plugin.cjs');
  assert.throws(
    () => new LavaMoatRspackPlugin(),
    /Either "policy" or "policyLocation" must be provided/,
  );
  assert.throws(
    () => new LavaMoatRspackPlugin({}),
    /Either "policy" or "policyLocation" must be provided/,
  );
});

test('analyzeRspackModules recognizes Rspack ExternalModule without externalType and routes it to externals', () => {
  const { analyzeRspackModules } = require('./policy.cjs');
  class ExternalModule {
    constructor() {
      this.type = 'javascript/dynamic';
      this.userRequest = 'node:path';
    }

    identifier() {
      return 'external commonjs "node:path"';
    }
  }

  const extMod = new ExternalModule();
  const fakeCompilation = {
    chunks: [{ id: 'main' }],
    chunkGraph: {
      getChunkModules: () => [extMod],
      getModuleId: () => 777,
    },
  };

  const analysis = analyzeRspackModules(fakeCompilation);
  assert.equal(analysis.externals[777], 'node:path');
  assert.equal(analysis.protectableModuleIds.has(777), false);
  assert.equal(analysis.excludedModuleIds.has(777), true);
  assert.equal(analysis.unenforceableModuleIds.includes(777), false);
});

test('runtime-kernel fails closed when SES (repairIntrinsics and Compartment) is missing', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const kernelSrc = fs.readFileSync(
    path.join(__dirname, 'runtime-kernel.js'),
    'utf8',
  );
  const run = new Function('globalThis', 'LAVAMOAT', 'Compartment', kernelSrc);
  assert.throws(
    () =>
      run(
        {
          Object,
          Proxy,
          Math,
          Date,
          Error,
        },
        {
          options: { lockdown: {} },
          policy: { resources: {} },
          ENUM: {},
        },
        undefined,
      ),
    /Fail-Closed[\s\S]*SES runtime/,
  );
});

test('wrapChunkAssets removes strict directives from unary and sequence minified IIFEs', () => {
  const assets = {
    'unary.js': makeRawAsset(
      '!function(){"use strict";var __webpack_modules__={701(module){module.exports=1}}}();',
    ),
    'seq.js': makeRawAsset(
      '0,function(){"use strict";var __webpack_modules__={702(module){module.exports=2}}}();',
    ),
  };
  const compilation = makeMockCompilation(assets);
  const moduleAnalysis = {
    protectableModuleIds: new Set([701, 702]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([
      [701, { moduleId: 701, isEsm: false }],
      [702, { moduleId: 702, isEsm: false }],
    ]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([
      [701, 'pkg-a'],
      [702, 'pkg-a'],
    ]),
  };

  wrapChunkAssets({ compilation, assets, moduleAnalysis, identifierLookup });
  const updated = compilation.getUpdated();
  // Both wrapped scripts must parse cleanly in non-strict script mode (with statements allowed)
  assert.doesNotThrow(() => new Function(updated['unary.js']));
  assert.doesNotThrow(() => new Function(updated['seq.js']));
});

test('message listener repair stays in sync with pre-aborted and active AbortSignal', () => {
  const repairSource = buildRepairs({
    resources: { pkgA: { globals: { addEventListener: true } } },
  });
  const nativeListeners = [];
  class FakeMessageEvent {
    constructor(type) {
      this.type = type;
    }
  }
  const realGlobal = {
    MessageEvent: FakeMessageEvent,
    Compartment: class FakeCompartment {
      constructor() {
        this.globalThis = {};
      }
    },
    addEventListener(type, fn, opts) {
      if (opts && opts.signal && opts.signal.aborted) return;
      nativeListeners.push({ type, fn });
      if (opts && opts.signal) {
        opts.signal.addEventListener(
          'abort',
          () => {
            const idx = nativeListeners.findIndex(
              (l) => l.type === type && l.fn === fn,
            );
            if (idx >= 0) nativeListeners.splice(idx, 1);
          },
          { once: true },
        );
      }
    },
    removeEventListener(type, fn) {
      const idx = nativeListeners.findIndex(
        (l) => l.type === type && l.fn === fn,
      );
      if (idx >= 0) nativeListeners.splice(idx, 1);
    },
  };
  realGlobal.window = realGlobal;
  const exportsObj = {};
  new Function(
    'globalThis',
    'MessageEvent',
    'Compartment',
    'exports',
    repairSource,
  )(realGlobal, FakeMessageEvent, realGlobal.Compartment, exportsObj);

  const comp = { name: 'compAbort' };
  const endowments = {
    addEventListener: realGlobal.addEventListener,
    removeEventListener: realGlobal.removeEventListener,
  };
  exportsObj.addEventListener(endowments, realGlobal, comp);
  exportsObj.removeEventListener(endowments, realGlobal, comp);

  const cb = () => {};
  // 1. Pre-aborted once:true must NOT pollute wrapper cache
  const preAborted = new AbortController();
  preAborted.abort();
  endowments.addEventListener('message', cb, {
    once: true,
    signal: preAborted.signal,
  });
  assert.equal(nativeListeners.length, 0);

  // 2. Re-register with once:false; firing must keep wrapper cached so removeEventListener works
  endowments.addEventListener('message', cb, { once: false });
  assert.equal(nativeListeners.length, 1);
  nativeListeners[0].fn(new FakeMessageEvent('message'));
  endowments.removeEventListener('message', cb);
  assert.equal(nativeListeners.length, 0);

  // 3. Active signal abort evicts cache so subsequent registration with once:false gets a fresh wrapper
  const activeCtrl = new AbortController();
  endowments.addEventListener('message', cb, {
    once: true,
    signal: activeCtrl.signal,
  });
  assert.equal(nativeListeners.length, 1);
  activeCtrl.abort();
  assert.equal(nativeListeners.length, 0);
  endowments.addEventListener('message', cb, { once: false });
  assert.equal(nativeListeners.length, 1);
  nativeListeners[0].fn(new FakeMessageEvent('message'));
  endowments.removeEventListener('message', cb);
  assert.equal(nativeListeners.length, 0);

  // 4. Spoofed options.signal getter must only be read once and NEVER bypass wrappedListener;
  //    and overriding event.preventDefault must NOT receive raw native event as `this`
  let signalReads = 0;
  let receivedEv;
  const fakeNonAbortSignal = {
    get aborted() {
      return false;
    },
    addEventListener() {},
  };
  const spoofedOpts = {
    get signal() {
      signalReads += 1;
      return fakeNonAbortSignal;
    },
  };
  endowments.addEventListener(
    'message',
    (ev) => {
      receivedEv = ev;
    },
    spoofedOpts,
  );
  assert.equal(signalReads, 1);
  assert.equal(nativeListeners.length, 1);
  const rawEv = new FakeMessageEvent('message');
  rawEv.currentTarget = realGlobal;
  nativeListeners[0].fn(rawEv);
  assert.notEqual(receivedEv, rawEv);
  assert.equal(receivedEv.currentTarget, comp);

  let leakedThis;
  receivedEv.preventDefault = function customPrevent() {
    leakedThis = this;
  };
  receivedEv.preventDefault();
  assert.notEqual(leakedThis, rawEv);
  assert.equal(leakedThis, receivedEv);

  // 5. Removing or firing a `once` listener detaches its abort listener from the AbortSignal
  let abortRemoveCount = 0;
  const trackedSignal = {
    aborted: false,
    addEventListener() {},
    removeEventListener() {
      abortRemoveCount += 1;
    },
  };
  const leakCb = () => {};
  endowments.addEventListener('message', leakCb, {
    once: false,
    signal: trackedSignal,
  });
  endowments.removeEventListener('message', leakCb);
  assert.equal(abortRemoveCount, 1);
});

test('wrapChunkAssets ignores chunk-state objects with overlapping IDs and preserves strict mode in unrelated IIFEs', () => {
  const assets = {
    'overlap.js': makeRawAsset(
      [
        '!function(){"use strict";globalThis.__strictCheck=(function(){return this;})()}();',
        '!function(){"use strict";var c={0:0};var m={0(module,exports,r){exports.ok=c[0]===0}}}();',
      ].join('\n'),
    ),
  };
  const compilation = makeMockCompilation(assets);
  const moduleAnalysis = {
    protectableModuleIds: new Set([0]),
    excludedModuleIds: new Set(),
    nonJsModuleIds: new Set(),
    unenforceableModuleIds: [],
    contextModules: [],
    moduleIdToMeta: new Map([[0, { moduleId: 0, isEsm: false }]]),
  };
  const identifierLookup = {
    moduleIdToResourceId: new Map([[0, 'pkg-a']]),
  };

  wrapChunkAssets({ compilation, assets, moduleAnalysis, identifierLookup });
  const updated = compilation.getUpdated()['overlap.js'];
  const sandbox = {};
  new Function('globalThis', updated)(sandbox);
  // Unrelated IIFE kept its "use strict", so plain function `this` is undefined
  assert.equal(sandbox.__strictCheck, undefined);
});

test('runtime-kernel __import__ rejects asynchronously so .catch() handlers catch denied dynamic imports', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const kernelSrc = fs.readFileSync(
    path.join(__dirname, 'runtime-kernel.js'),
    'utf8',
  );
  const hostGlobal = {
    Object,
    Proxy,
    Math,
    Date,
    Error,
    repairIntrinsics: () => {},
    LAVAMOAT: {
      root: '$root$',
      options: { lockdown: {} },
      policy: { resources: { pkgA: {} } },
      idmap: [],
      ENUM: {
        NAME_globalThis: 'gt',
        NAME_scopeTerminator: 'st',
        NAME_runtimeHandler: 'rh',
      },
      endowmentsToolkit: () => ({
        getEndowmentsForConfig: () => ({}),
        copyWrappedGlobals: () => {},
        getBuiltinForConfig: () => ({}),
      }),
    },
  };
  hostGlobal.globalThis = hostGlobal;
  class FakeCompartment {
    constructor() {
      this.globalThis = {};
    }
  }
  new Function(
    'globalThis',
    'LAVAMOAT',
    'Compartment',
    'hardenIntrinsics',
    kernelSrc,
  )(hostGlobal, hostGlobal.LAVAMOAT, FakeCompartment, () => {});
  const ctx = hostGlobal.LAVAMOAT.defaultExport('pkgA', {});
  const caught = await ctx.rh.__import__('optional-pkg').catch((err) => err);
  assert.ok(caught instanceof Error);
  assert.match(
    caught.message,
    /Dynamic native import\(optional-pkg\) is not permitted/,
  );
});

test('runtime-kernel registerChunk is append-only and blocks root escalation or policy overwrites', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const kernelSrc = fs.readFileSync(
    path.join(__dirname, 'runtime-kernel.js'),
    'utf8',
  );
  const hostGlobal = {
    Object,
    Proxy,
    Math,
    Date,
    Error,
    repairIntrinsics: () => {},
    LAVAMOAT: {
      root: '0',
      options: { lockdown: {} },
      policy: {
        gs: ['fetch'],
        resources: {
          1: { p: [2] },
        },
      },
      idmap: [['1', [100]]],
      ENUM: {
        NAME_globalThis: 'gt',
        NAME_scopeTerminator: 'st',
        NAME_runtimeHandler: 'rh',
      },
      endowmentsToolkit: () => ({
        getEndowmentsForConfig: () => ({}),
        copyWrappedGlobals: () => {},
        getBuiltinForConfig: () => ({}),
      }),
    },
  };
  hostGlobal.globalThis = hostGlobal;
  class FakeCompartment {
    constructor() {
      this.globalThis = {};
    }
  }
  new Function(
    'globalThis',
    'LAVAMOAT',
    'Compartment',
    'hardenIntrinsics',
    kernelSrc,
  )(hostGlobal, hostGlobal.LAVAMOAT, FakeCompartment, () => {});

  // Register a new async module and resource, while attempting to overwrite
  // existing module 100 / resource 1 and escalate module 999 to root ('0').
  hostGlobal.LAVAMOAT.registerChunk(
    [
      ['2', [200]],
      ['2', [100]],
      ['0', [999]],
    ],
    {
      2: { g: [0], p: [1] },
      1: { g: [0], p: [999] },
      0: { g: [0] },
    },
  );

  const fakeRequire = (id) => `mod:${id}`;
  const ctx1 = hostGlobal.LAVAMOAT.defaultExport('1', {
    __webpack_require__: fakeRequire,
  });
  const ctx2 = hostGlobal.LAVAMOAT.defaultExport('2', {
    __webpack_require__: fakeRequire,
  });

  // Resource 1 can now import newly registered async module 200 (resource 2).
  assert.equal(ctx1.rh.__webpack_require__(200), 'mod:200');
  // Resource 2 got its hydrated globals ('fetch') and can import resource 1 (module 100).
  assert.equal(hostGlobal.LAVAMOAT.policy.resources['2'].globals.fetch, true);
  assert.equal(ctx2.rh.__webpack_require__(100), 'mod:100');
  // Existing resource 1 was NOT overwritten with fetch or package 999.
  assert.equal(hostGlobal.LAVAMOAT.policy.resources['1'].globals, undefined);
  assert.throws(
    () => ctx1.rh.__webpack_require__(999),
    /is not a known dependency/,
  );
  // Root resource '0' was NOT created via registerChunk.
  assert.equal(hostGlobal.LAVAMOAT.policy.resources['0'], undefined);
  // Compartment policyRequire never exposes _LR.
  assert.equal(ctx1.rh.__webpack_require__._LR, undefined);
});

test('wrapChunkAssets injects _LR delta registration into async webpackChunk.push calls', () => {
  const src =
    '(self.webpackChunk=self.webpackChunk||[]).push([[42],{200:function(m,e,r){m.exports=1;}}]);';
  const assets = { 'async.chunk.js': { source: () => src } };
  const updatedAssets = {};
  const compilation = {
    chunks: [{ files: new Set(['async.chunk.js']) }],
    updateAsset(name, source) {
      updatedAssets[name] = source.source().toString();
    },
  };
  const asyncChunkDeltasByFile = new Map([
    [
      'async.chunk.js',
      {
        deltaIdMap: [[2, [200]]],
        deltaResources: { 2: { g: [0] } },
      },
    ],
  ]);

  wrapChunkAssets({
    compilation,
    assets,
    moduleAnalysis: {
      protectableModuleIds: new Set([200]),
      excludedModuleIds: new Set(),
      nonJsModuleIds: new Set(),
      unenforceableModuleIds: [],
      contextModules: [],
      moduleIdToMeta: new Map([[200, { isEsm: false, resource: 'a.js' }]]),
    },
    identifierLookup: {
      moduleIdToResourceId: new Map([[200, '2']]),
    },
    asyncChunkDeltasByFile,
  });

  const out = updatedAssets['async.chunk.js'];
  assert.ok(out, 'async chunk asset should be rewritten');
  assert.match(out, /function\(__lr\)\{__lr\._LR\(JSON\.parse\(/);
});

test('runtime-kernel allows reassigning minified module/exports params (e.g. t = e.nmd(t)) while keeping require read-only', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const kernelSrc = fs.readFileSync(
    path.join(__dirname, 'runtime-kernel.js'),
    'utf8',
  );
  const hostGlobal = {
    Object,
    Proxy,
    Math,
    Date,
    Error,
    repairIntrinsics: () => {},
    LAVAMOAT: {
      root: '0',
      options: { lockdown: {} },
      policy: { resources: { 1: {} } },
      idmap: [['1', [100]]],
      ENUM: {
        NAME_globalThis: 'gt',
        NAME_scopeTerminator: 'st',
        NAME_runtimeHandler: 'rh',
      },
      endowmentsToolkit: () => ({
        getEndowmentsForConfig: () => ({}),
        copyWrappedGlobals: () => {},
        getBuiltinForConfig: () => ({}),
      }),
    },
  };
  hostGlobal.globalThis = hostGlobal;
  class FakeCompartment {
    constructor() {
      this.globalThis = {};
    }
  }
  new Function(
    'globalThis',
    'LAVAMOAT',
    'Compartment',
    'hardenIntrinsics',
    kernelSrc,
  )(hostGlobal, hostGlobal.LAVAMOAT, FakeCompartment, () => {});

  const modObj = { exports: {} };
  const fakeRequire = () => ({});
  fakeRequire.nmd = (m) => ({ ...m, loaded: true });

  const ctx = hostGlobal.LAVAMOAT.defaultExport.call(
    fakeRequire,
    '1',
    { t: modObj, r: modObj.exports, e: fakeRequire },
    modObj,
  );

  // Simulate strict-mode minified module body executing `t = e.nmd(t)`
  const fn = new Function(
    'with(this.st)with(this.rh)with(this.gt){return (()=>{"use strict";t=e.nmd(t);r={ok:true};return {t,r};})()}',
  );
  const result = fn.call(ctx);
  assert.equal(result.t.loaded, true);
  assert.deepEqual(result.r, { ok: true });

  // Policy require alias `e` must remain read-only after freeze(runtimeHandler)
  assert.throws(() => {
    new Function(
      'with(this.st)with(this.rh)with(this.gt){(()=>{"use strict";e=null;})()}',
    ).call(ctx);
  }, TypeError);
});

test('runtime-kernel guards nullish nested-path endowment shells so optional chaining works', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const kernelSrc = fs.readFileSync(
    path.join(__dirname, 'runtime-kernel.js'),
    'utf8',
  );
  const makeEndowmentsToolkit = require('lavamoat-core/src/endowmentsToolkit');
  const hostGlobal = {
    Object,
    Proxy,
    Math,
    Date,
    Error,
    repairIntrinsics: () => {},
    LAVAMOAT: {
      root: '0',
      options: { lockdown: {} },
      policy: {
        resources: {
          1: { globals: { 'expo.isRunningOnQuest': true } },
          2: { globals: { expo: 'write' } },
        },
      },
      idmap: [],
      ENUM: {
        NAME_globalThis: 'gt',
        NAME_scopeTerminator: 'st',
        NAME_runtimeHandler: 'rh',
      },
      endowmentsToolkit: (opts) => {
        const tk = makeEndowmentsToolkit(opts);
        return {
          ...tk,
          copyWrappedGlobals: (src, dst) => {
            Object.defineProperty(dst, 'expo', {
              get: () => src.expo,
              set: (v) => {
                src.expo = v;
              },
              enumerable: true,
              configurable: true,
            });
          },
        };
      },
    },
  };
  hostGlobal.globalThis = hostGlobal;
  class FakeCompartment {
    constructor() {
      this.globalThis = {};
    }
  }
  new Function(
    'globalThis',
    'LAVAMOAT',
    'Compartment',
    'hardenIntrinsics',
    kernelSrc,
  )(hostGlobal, hostGlobal.LAVAMOAT, FakeCompartment, () => {});

  const ctx = hostGlobal.LAVAMOAT.defaultExport('1', {});
  // When hostGlobal.expo is undefined, optional chaining must return undefined
  assert.equal(ctx.gt.expo?.isRunningOnQuest, undefined);

  // When hostGlobal.expo becomes defined later, only the granted leaf is exposed
  hostGlobal.expo = { isRunningOnQuest: true, secretToken: 'nope' };
  assert.equal(ctx.gt.expo?.isRunningOnQuest, true);
  assert.equal(ctx.gt.expo?.secretToken, undefined);
});

test('timer repair keeps setTimeout/setInterval callbacks inside compartment and blocks string code', () => {
  const repairCode = buildRepairs({
    resources: { pkg: { globals: { setTimeout: true, setInterval: true } } },
  });
  const exportsObj = {};
  new Function('exports', repairCode)(exportsObj);
  assert.equal(typeof exportsObj.setTimeout, 'function');
  assert.equal(typeof exportsObj.setInterval, 'function');

  const realGlobal = { isRealWindow: true };
  const compartmentGlobal = { isCompartment: true };
  const scheduled = [];
  const endowments = {
    setTimeout(fn, delay, ...args) {
      const id = scheduled.length + 1;
      scheduled.push({ id, fn, delay, args });
      return id;
    },
  };

  exportsObj.setTimeout(endowments, realGlobal, compartmentGlobal);

  // String callbacks must be rejected
  assert.throws(() => endowments.setTimeout('alert(1)', 0), TypeError);

  // Sloppy-mode function callback must receive compartmentGlobal as `this`, never realGlobal
  let observedThis;
  let observedArg;
  const sloppyCb = new Function(
    'capture',
    'return function(arg) { capture(this, arg); };',
  )((selfVal, arg) => {
    observedThis = selfVal;
    observedArg = arg;
  });

  const timerId = endowments.setTimeout(sloppyCb, 25, 'hello');
  assert.equal(timerId, 1);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 25);

  // Simulate host browser invoking callback with realGlobal as receiver
  scheduled[0].fn.apply(realGlobal, scheduled[0].args);
  assert.equal(observedThis, compartmentGlobal);
  assert.equal(observedArg, 'hello');
});

test('timer repair scopes clearTimeout/clearInterval to the scheduling compartment', () => {
  const repairCode = buildRepairs({
    resources: {
      pkg: {
        globals: {
          setTimeout: true,
          clearTimeout: true,
          setInterval: true,
          clearInterval: true,
        },
      },
    },
  });
  const exportsObj = {};
  new Function('exports', repairCode)(exportsObj);
  assert.equal(typeof exportsObj.clearTimeout, 'function');
  assert.equal(typeof exportsObj.clearInterval, 'function');

  const realGlobal = { isRealWindow: true };
  const compA = { name: 'compA' };
  const compB = { name: 'compB' };
  let nextId = 100;
  const scheduled = new Map();
  const clearedTimeouts = [];
  const clearedIntervals = [];

  const makeEndowments = (compGlobal) => {
    const endowments = {
      setTimeout(fn) {
        nextId += 1;
        scheduled.set(nextId, fn);
        return nextId;
      },
      clearTimeout(id) {
        clearedTimeouts.push(id);
        scheduled.delete(id);
      },
      setInterval(fn) {
        nextId += 1;
        scheduled.set(nextId, fn);
        return nextId;
      },
      clearInterval(id) {
        clearedIntervals.push(id);
        scheduled.delete(id);
      },
    };
    exportsObj.setTimeout(endowments, realGlobal, compGlobal);
    exportsObj.clearTimeout(endowments, realGlobal, compGlobal);
    exportsObj.setInterval(endowments, realGlobal, compGlobal);
    exportsObj.clearInterval(endowments, realGlobal, compGlobal);
    return endowments;
  };

  const endA = makeEndowments(compA);
  const endB = makeEndowments(compB);

  // Host/wallet timer ID (e.g. ServicePassword expiry timer) not owned by any compartment
  const walletTimerId = 1;
  const compATimeoutId = endA.setTimeout(() => {}, 100);
  const compBTimeoutId = endB.setTimeout(() => {}, 100);
  const compBIntervalId = endB.setInterval(() => {}, 100);

  // Compartment A cannot cancel wallet timer or Compartment B timers
  endA.clearTimeout(walletTimerId);
  endA.clearTimeout(compBTimeoutId);
  endA.clearInterval(compBIntervalId);
  assert.deepEqual(clearedTimeouts, []);
  assert.deepEqual(clearedIntervals, []);

  // Compartment A can cancel its own timer
  endA.clearTimeout(compATimeoutId);
  assert.deepEqual(clearedTimeouts, [compATimeoutId]);

  // One-shot setTimeout cleans up ownership after firing
  const oneShotId = endB.setTimeout(() => {}, 10);
  scheduled.get(oneShotId)();
  endB.clearTimeout(oneShotId);
  assert.deepEqual(clearedTimeouts, [compATimeoutId]);

  // Compartment B can cancel its own interval
  endB.clearInterval(compBIntervalId);
  assert.deepEqual(clearedIntervals, [compBIntervalId]);
});

test('timer repair tracks ownership for nested-path object grants like RxJS setTimeout.apply / setInterval.apply', () => {
  const repairCode = buildRepairs({
    resources: {
      rxjs: {
        globals: {
          'setTimeout.apply': true,
          'setInterval.apply': true,
          clearTimeout: true,
          clearInterval: true,
        },
      },
    },
  });
  const exportsObj = {};
  new Function('exports', repairCode)(exportsObj);

  let nextId = 500;
  const clearedTimeouts = [];
  const clearedIntervals = [];
  const realGlobal = {
    setTimeout() {
      nextId += 1;
      return nextId;
    },
    setInterval() {
      nextId += 1;
      return nextId;
    },
    clearTimeout(id) {
      clearedTimeouts.push(id);
    },
    clearInterval(id) {
      clearedIntervals.push(id);
    },
  };

  const rxjsComp = { name: 'rxjs' };
  const endowments = {
    setTimeout: {
      apply: realGlobal.setTimeout.apply.bind(realGlobal.setTimeout),
    },
    setInterval: {
      apply: realGlobal.setInterval.apply.bind(realGlobal.setInterval),
    },
    clearTimeout: realGlobal.clearTimeout,
    clearInterval: realGlobal.clearInterval,
  };

  exportsObj.setTimeout(endowments, realGlobal, rxjsComp);
  exportsObj.setInterval(endowments, realGlobal, rxjsComp);
  exportsObj.clearTimeout(endowments, realGlobal, rxjsComp);
  exportsObj.clearInterval(endowments, realGlobal, rxjsComp);

  // Least-privilege: object endowments keep only granted method(s)
  assert.equal(typeof endowments.setTimeout.apply, 'function');
  assert.equal(endowments.setTimeout.call, undefined);
  assert.throws(
    () => endowments.setTimeout.apply(undefined, ['alert(1)', 0]),
    TypeError,
  );

  // Timers scheduled via .apply acquire compartment ownership and can be cancelled
  const timeoutId = endowments.setTimeout.apply(undefined, [() => {}, 50]);
  const intervalId = endowments.setInterval.apply(undefined, [() => {}, 50]);
  endowments.clearTimeout(timeoutId);
  endowments.clearInterval(intervalId);
  assert.deepEqual(clearedTimeouts, [timeoutId]);
  assert.deepEqual(clearedIntervals, [intervalId]);

  // Cross-compartment / wallet timer IDs remain blocked even via clearTimeout.apply
  const clearApplyEndowments = {
    clearTimeout: {
      apply: realGlobal.clearTimeout.apply.bind(realGlobal.clearTimeout),
    },
  };
  exportsObj.clearTimeout(clearApplyEndowments, realGlobal, rxjsComp);
  clearApplyEndowments.clearTimeout.apply(undefined, [1]);
  assert.deepEqual(clearedTimeouts, [timeoutId]);
});
