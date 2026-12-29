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
  const globalTable = [];
  const globalIndex = new Map();
  const internGlobal = (name) => {
    let idx = globalIndex.get(name);
    if (idx === undefined) {
      idx = globalTable.length;
      globalIndex.set(name, idx);
      globalTable.push(name);
    }
    return idx;
  };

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
            readGlobals.push(internGlobal(gKey));
          } else if (gVal === 'write') {
            specialGlobals[gKey] = 2;
          } else if (gVal !== false) {
            specialGlobals[gKey] = gVal;
          }
        }
        if (readGlobals.length > 0) {
          next.g = readGlobals.toSorted((a, b) => a - b);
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
          next.p = allowed;
        }
      }
      if (Object.keys(next).length > 0) {
        resources[resId] = next;
      }
    }
  }
  return {
    ...(globalTable.length > 0 ? { gs: globalTable } : {}),
    resources,
  };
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

  const endowmentsToolkitSource = minifyJsSource(
    'endowmentsToolkit',
    fs.readFileSync(
      require.resolve('lavamoat-core/src/endowmentsToolkit.js'),
      'utf8',
    ),
  );
  const kernelSource = minifyJsSource(
    'runtime-kernel',
    fs.readFileSync(path.join(__dirname, 'runtime-kernel.js'), 'utf8'),
  );
  const rawRepairs = buildRepairs(policyData);
  const repairsSource = rawRepairs
    ? minifyJsSource(`repairs:${rawRepairs.length}`, rawRepairs)
    : '';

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

const minifiedCache = new Map();

function minifyJsSource(cacheKey, rawSource, swcTarget) {
  const fullKey = swcTarget ? `${cacheKey}:${swcTarget}` : cacheKey;
  if (minifiedCache.has(fullKey)) {
    return minifiedCache.get(fullKey);
  }
  let output = rawSource;
  try {
    const swc = require('@swc/core');
    if (swcTarget) {
      const transformed = swc.transformSync(rawSource, {
        isModule: false,
        jsc: {
          parser: { syntax: 'ecmascript' },
          target: swcTarget,
          minify: {
            compress: true,
            mangle: true,
          },
        },
        minify: true,
      });
      if (transformed.code) {
        output = transformed.code;
      }
    } else {
      const minified = swc.minifySync(rawSource, {
        compress: true,
        mangle: true,
      });
      if (minified.code) {
        output = minified.code;
      }
    }
  } catch {
    output = rawSource;
  }
  minifiedCache.set(fullKey, output);
  return output;
}

function getSesPreludeSource(swcTarget) {
  const rawSes = fs.readFileSync(require.resolve('ses'), 'utf8');
  const minified = minifyJsSource('ses-prelude', rawSes, swcTarget);
  // Keep SES initialization inside its own strict IIFE so classic-script runtime
  // bundles satisfy SES_NO_SLOPPY without making outer `with (...)` wrappers strict.
  return `(function(){"use strict";${minified}})();`;
}

module.exports = {
  RUNTIME_KEY,
  RUNTIME_ENUM,
  DEFAULT_LOCKDOWN_OPTIONS,
  VirtualRuntimeModule,
  createLavaMoatRuntimeModules,
  getSesPreludeSource,
};
