const fs = require('node:fs');
const path = require('node:path');

const { rspack } = require('@rspack/core');
const stableStringify = require('json-stable-stringify');

const { buildRepairs } = require('./repairs.cjs');

const RUNTIME_KEY = '_L';
const RUNTIME_COMPAT_KEY = '_LM_';
const RUNTIME_ENUM = {
  RUNTIME_KEY,
  NAME_globalThis: 'g',
  NAME_scopeTerminator: 's',
  NAME_runtimeHandler: 'r',
};

const DEFAULT_LOCKDOWN_OPTIONS = {
  consoleTaming: 'unsafe',
  errorTaming: 'unsafe',
  stackFiltering: 'verbose',
  overrideTaming: 'severe',
  localeTaming: 'unsafe',
  errorTrapping: 'none',
  reporting: 'none',
};

class VirtualRuntimeModule extends rspack.RuntimeModule {
  constructor({
    name,
    source,
    stage = rspack.RuntimeModule.STAGE_NORMAL,
    withoutClosure = false,
  }) {
    super(name, stage);
    this.withoutClosure = withoutClosure;
    this.virtualSource = `;${source};`;
  }

  shouldIsolate() {
    return !this.withoutClosure;
  }

  generate() {
    return this.virtualSource;
  }
}

function getDefensiveCodingPreamble() {
  const globals = [
    'location',
    'setTimeout',
    'clearTimeout',
    'document',
    'trustedTypes',
    'self',
  ];
  return `var ${globals.map((g) => `${g} = globalThis.${g}`).join(',')};
const LOCKDOWN_SHIMS = [];`;
}

function shimSource(sourceString, name) {
  return `;(()=>{
    const module = {exports: {}};
    const exports = module.exports;
    ${sourceString}
    ;
    LAVAMOAT[${JSON.stringify(name)}] = module.exports;
  })();`;
}

function toCompactId(id) {
  return /^\d+$/.test(String(id)) ? Number(id) : id;
}

function compactPolicyForRuntime(policyData) {
  const resources = {};
  for (const [resId, cfg] of Object.entries(policyData?.resources || {})) {
    if (!cfg || typeof cfg !== 'object') {
      // skip empty
    } else {
      const next = {};
      if (cfg.globals && Object.keys(cfg.globals).length > 0) {
        const readGlobals = [];
        const specialGlobals = {};
        for (const [gKey, gVal] of Object.entries(cfg.globals)) {
          if (gVal === true) {
            readGlobals.push(gKey);
          } else if (gVal === 'write') {
            specialGlobals[gKey] = 2;
          } else if (gVal !== false) {
            specialGlobals[gKey] = gVal;
          }
        }
        if (readGlobals.length > 0) {
          next.g = readGlobals.toSorted();
        }
        if (Object.keys(specialGlobals).length > 0) {
          next.globals = specialGlobals;
        }
      }
      if (cfg.builtin && Object.keys(cfg.builtin).length > 0) {
        next.builtin = cfg.builtin;
      }
      if (cfg.packages && Object.keys(cfg.packages).length > 0) {
        const allowed = Object.entries(cfg.packages)
          .filter(([, v]) => Boolean(v))
          .map(([k]) => toCompactId(k))
          .toSorted((a, b) => String(a).localeCompare(String(b)));
        if (allowed.length > 0) {
          next.packages = allowed;
        }
      }
      if (Object.keys(next).length > 0) {
        resources[resId] = next;
      }
    }
  }
  return { resources };
}

function assembleLavaMoatRuntime({
  root,
  identifiersForModuleIds,
  unenforceableModuleIds,
  contextModuleIds,
  chunkIds,
  externals,
  policyData,
  lockdownOptions = DEFAULT_LOCKDOWN_OPTIONS,
}) {
  const sortedIdMap = identifiersForModuleIds.map(([id, mids]) => [
    toCompactId(id),
    [...mids].toSorted(),
  ]);
  const compactPolicy = compactPolicyForRuntime(policyData);

  const endowmentsToolkitSource = fs.readFileSync(
    require.resolve('lavamoat-core/src/endowmentsToolkit.js'),
    'utf8',
  );
  const kernelSource = fs.readFileSync(
    path.join(__dirname, 'runtime-kernel.js'),
    'utf8',
  );
  const repairsSource = buildRepairs(policyData);

  const fragments = [
    `const LAVAMOAT = Object.create(null);`,
    `LAVAMOAT['root'] = ${stableStringify(root)};`,
    `LAVAMOAT['idmap'] = ${stableStringify(sortedIdMap)};`,
    `LAVAMOAT['unenforceable'] = ${stableStringify([...unenforceableModuleIds].toSorted())};`,
    `LAVAMOAT['ctxm'] = ${stableStringify([...contextModuleIds].toSorted())};`,
    `LAVAMOAT['kch'] = ${stableStringify([...chunkIds].toSorted())};`,
    `LAVAMOAT['externals'] = ${stableStringify(externals || {})};`,
    `LAVAMOAT['options'] = ${stableStringify({ lockdown: lockdownOptions })};`,
    `LAVAMOAT['policy'] = ${stableStringify(compactPolicy)};`,
    `LAVAMOAT['ENUM'] = ${stableStringify(RUNTIME_ENUM)};`,
    shimSource(endowmentsToolkitSource, 'endowmentsToolkit'),
    ...(repairsSource ? [shimSource(repairsSource, 'repairs')] : []),
    shimSource(kernelSource, 'runtime'),
    `__webpack_require__.${RUNTIME_KEY} = __webpack_require__.${RUNTIME_COMPAT_KEY} = LAVAMOAT.defaultExport;`,
    `(typeof harden !== 'undefined') && harden(__webpack_require__.${RUNTIME_KEY});`,
  ];

  return fragments.join('\n');
}

function createStaticShimsModule(staticShims = []) {
  if (!staticShims || staticShims.length === 0) return null;
  const wrapped = staticShims.map((shimPath) => {
    const src = fs.readFileSync(shimPath, 'utf8');
    return `LOCKDOWN_SHIMS.push((LOCKDOWN_SHIMS)=>{ ${src}\n; });`;
  });
  return new VirtualRuntimeModule({
    name: 'LavaMoat/staticShims',
    source: `${wrapped.join('\n')}\nObject.freeze(LOCKDOWN_SHIMS);`,
    stage: rspack.RuntimeModule.STAGE_BASIC,
  });
}

function createLavaMoatRuntimeModules(params) {
  const modules = [
    new VirtualRuntimeModule({
      name: 'LavaMoat/defensive',
      source: getDefensiveCodingPreamble(),
      stage: rspack.RuntimeModule.STAGE_NORMAL,
      withoutClosure: true,
    }),
  ];

  const shimsMod = createStaticShimsModule(params.staticShims);
  if (shimsMod) {
    modules.push(shimsMod);
  }

  modules.push(
    new VirtualRuntimeModule({
      name: 'LavaMoat/runtime',
      source: assembleLavaMoatRuntime(params),
      stage: rspack.RuntimeModule.STAGE_TRIGGER,
    }),
  );

  return modules;
}

let cachedMinifiedSesSource = null;

function getSesPreludeSource() {
  if (cachedMinifiedSesSource !== null) {
    return cachedMinifiedSesSource;
  }
  const rawSes = fs.readFileSync(require.resolve('ses'), 'utf8');
  try {
    const swc = require('@swc/core');
    const minified = swc.minifySync(rawSes, {
      compress: true,
      mangle: true,
    });
    cachedMinifiedSesSource = minified.code || rawSes;
  } catch {
    cachedMinifiedSesSource = rawSes;
  }
  return cachedMinifiedSesSource;
}

module.exports = {
  RUNTIME_KEY,
  RUNTIME_ENUM,
  DEFAULT_LOCKDOWN_OPTIONS,
  VirtualRuntimeModule,
  createLavaMoatRuntimeModules,
  getSesPreludeSource,
};
