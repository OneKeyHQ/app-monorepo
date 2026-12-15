/* eslint-disable no-redeclare, no-param-reassign, onekey/no-raw-error -- injected runtime kernel */
/* global Compartment, LAVAMOAT, LOCKDOWN_SHIMS, hardenIntrinsics */

const { repairIntrinsics } = globalThis;
const warn = typeof console === 'object' ? console.warn : () => {};

const LOCKDOWN_ON = typeof repairIntrinsics !== 'undefined';
if (LOCKDOWN_ON) {
  repairIntrinsics(LAVAMOAT.options.lockdown);

  if (typeof LOCKDOWN_SHIMS !== 'undefined' && Array.isArray(LOCKDOWN_SHIMS)) {
    LOCKDOWN_SHIMS.forEach((shim) => {
      shim();
    });
  }

  hardenIntrinsics();
} else {
  if (typeof Compartment === 'undefined') {
    throw new Error(
      'LavaMoatRspackPlugin (Fail-Closed): SES runtime (repairIntrinsics / Compartment) is missing; refusing to execute unprotected bundle.',
    );
  }
  warn(
    'LavaMoatRspackPlugin: repairIntrinsics is absent; using ambient Compartment.',
  );
}

const {
  keys,
  create,
  freeze,
  assign,
  defineProperty,
  defineProperties,
  getOwnPropertyDescriptors,
  entries,
  values,
} = Object;

const { Proxy, Math, Date, Float32Array, Float64Array } = globalThis;
const { harden } = globalThis;

const sharedCompartmentEndowments = { Math, Date };
if (typeof Float32Array === 'function') {
  sharedCompartmentEndowments.Float32Array = Float32Array;
}
if (typeof Float64Array === 'function') {
  sharedCompartmentEndowments.Float64Array = Float64Array;
}

const knownWritableFields = new Set();
const internedGlobals = Array.isArray(LAVAMOAT.policy.gs)
  ? LAVAMOAT.policy.gs
  : null;

values(LAVAMOAT.policy.resources || {}).forEach((resource) => {
  if (Array.isArray(resource.g)) {
    const globalsObj = resource.globals || (resource.globals = {});
    for (let i = 0; i < resource.g.length; i += 1) {
      const entry = resource.g[i];
      const name =
        typeof entry === 'number' && internedGlobals
          ? internedGlobals[entry]
          : entry;
      if (name && !(name in globalsObj)) {
        globalsObj[name] = true;
      }
    }
    delete resource.g;
  }
  if (resource.p && !resource.packages) {
    resource.packages = resource.p;
    delete resource.p;
  }
  if (resource.globals && typeof resource.globals === 'object') {
    entries(resource.globals).forEach(([key, value]) => {
      if (value === 1) {
        resource.globals[key] = true;
      } else if (value === 2 || value === 'write') {
        resource.globals[key] = 'write';
        knownWritableFields.add(key);
      }
    });
  }
});

const allCompartmentGlobals = new WeakSet();

const { getEndowmentsForConfig, copyWrappedGlobals, getBuiltinForConfig } =
  LAVAMOAT.endowmentsToolkit({
    handleGlobalWrite: true,
    knownWritableFields,
    ...(typeof LAVAMOAT.endowmentsToolkit.defaultCreateFunctionWrapper ===
    'function'
      ? {
          createFunctionWrapper: (sourceValue, unwrapTest, unwrapTo) =>
            LAVAMOAT.endowmentsToolkit.defaultCreateFunctionWrapper(
              sourceValue,
              (thisValue) =>
                unwrapTest(thisValue) || allCompartmentGlobals.has(thisValue),
              unwrapTo,
            ),
        }
      : {}),
  });

const { NAME_globalThis, NAME_scopeTerminator, NAME_runtimeHandler } =
  LAVAMOAT.ENUM;

const stricterScopeTerminator = freeze(
  new Proxy(
    freeze(create(null)),
    freeze({
      has: freeze(() => true),
    }),
  ),
);

const idMapLookup = new Map();
if (Array.isArray(LAVAMOAT.idmap)) {
  for (let i = 0; i < LAVAMOAT.idmap.length; i += 1) {
    const [rawResId, moduleIds] = LAVAMOAT.idmap[i];
    const resourceId = String(rawResId);
    for (let j = 0; j < moduleIds.length; j += 1) {
      idMapLookup.set(moduleIds[j], resourceId);
      idMapLookup.set(String(moduleIds[j]), resourceId);
    }
  }
}

const allowedPackagesMap = new Map();
entries(LAVAMOAT.policy.resources || {}).forEach(([resId, cfg]) => {
  if (!cfg || !cfg.packages) return;
  const set = new Set();
  if (Array.isArray(cfg.packages)) {
    for (let i = 0; i < cfg.packages.length; i += 1) {
      set.add(String(cfg.packages[i]));
    }
  } else {
    entries(cfg.packages).forEach(([pkgId, allowed]) => {
      if (allowed) set.add(String(pkgId));
    });
  }
  allowedPackagesMap.set(String(resId), set);
});

const isPackageAllowed = (referrerResourceId, requestedResourceId) => {
  const set = allowedPackagesMap.get(String(referrerResourceId));
  return Boolean(set && set.has(String(requestedResourceId)));
};

const findResourceId = (moduleId) => idMapLookup.get(moduleId);

const unenforceableSet = new Set(LAVAMOAT.unenforceable || []);
const ctxmSet = new Set(LAVAMOAT.ctxm || []);
const knownChunksSet = new Set(LAVAMOAT.kch || []);

const enforcePolicy = (specifier, referrerResourceId, wrappedRequire) => {
  if (typeof specifier === 'undefined') {
    throw Error('Requested specifier is undefined');
  }
  if (
    unenforceableSet.has(specifier) ||
    unenforceableSet.has(String(specifier)) ||
    referrerResourceId === LAVAMOAT.root
  ) {
    return wrappedRequire();
  }

  const referrerPolicy = LAVAMOAT.policy.resources[referrerResourceId] || {};
  if (LAVAMOAT.externals && LAVAMOAT.externals[specifier]) {
    const externalName = LAVAMOAT.externals[specifier];
    if (referrerPolicy.builtin) {
      if (referrerPolicy.builtin[externalName]) {
        return wrappedRequire();
      }
      if (
        externalName &&
        !externalName.includes('.') &&
        keys(referrerPolicy.builtin).some((key) =>
          key.startsWith(`${externalName}.`),
        )
      ) {
        return getBuiltinForConfig(
          wrappedRequire(),
          externalName,
          referrerPolicy.builtin,
        );
      }
    }
    if (referrerPolicy.packages) {
      const requestedResourceId = findResourceId(externalName);
      if (
        requestedResourceId &&
        isPackageAllowed(referrerResourceId, requestedResourceId)
      ) {
        return wrappedRequire();
      }
    }
  }

  const requestedResourceId = findResourceId(specifier);
  if (!requestedResourceId) {
    if (ctxmSet.has(specifier) || ctxmSet.has(String(specifier))) {
      throw Error(
        `'${referrerResourceId}' is trying to load a module dynamically from a dependency it has not been allowed using Context Module: '${specifier}'`,
      );
    }
    throw Error(
      `Requested specifier '${specifier}' is not allowed as a builtin and is not a known dependency of '${referrerResourceId}'; regenerate policy or add it to policy-override.json.`,
    );
  }

  if (requestedResourceId === referrerResourceId) {
    return wrappedRequire();
  }
  if (isPackageAllowed(referrerResourceId, requestedResourceId)) {
    return wrappedRequire();
  }

  throw Error(
    `Policy does not allow importing ${requestedResourceId} from ${referrerResourceId}`,
  );
};

const theRealGlobalThis = globalThis;
let rootCompartmentGlobalThis;
// Always keep `globalThis` and `global` (required by RN Web libs such as
// react-native-reanimated / react-native-screens), while filtering browser-only
// aliases (`window`, `frames`, `self`) by host presence so Service Workers keep
// `typeof window === 'undefined'`.
const globalAliases = [
  'window',
  'self',
  'global',
  'globalThis',
  'frames',
].filter(
  (alias) =>
    alias === 'globalThis' || alias === 'global' || alias in theRealGlobalThis,
);
const isHostTopWindow = (() => {
  try {
    return (
      'top' in theRealGlobalThis &&
      'self' in theRealGlobalThis &&
      theRealGlobalThis.top === theRealGlobalThis.self
    );
  } catch {
    return false;
  }
})();
const isHostSelfParent = (() => {
  try {
    return (
      'parent' in theRealGlobalThis &&
      'self' in theRealGlobalThis &&
      theRealGlobalThis.parent === theRealGlobalThis.self
    );
  } catch {
    return false;
  }
})();
const rootGlobalAliases = [
  ...globalAliases,
  ...(isHostTopWindow ? ['top'] : []),
  ...(isHostSelfParent ? ['parent'] : []),
];
const repairsAvailable = keys(LAVAMOAT.repairs || {});

const installGlobalsForPolicy = (resourceId, packageCompartmentGlobal) => {
  allCompartmentGlobals.add(packageCompartmentGlobal);
  if (resourceId === LAVAMOAT.root) {
    rootCompartmentGlobalThis = packageCompartmentGlobal;
    copyWrappedGlobals(
      theRealGlobalThis,
      rootCompartmentGlobalThis,
      rootGlobalAliases,
    );
  } else {
    if (!rootCompartmentGlobalThis) {
      const rootComp = new Compartment(sharedCompartmentEndowments);
      installGlobalsForPolicy(LAVAMOAT.root, rootComp.globalThis);
      compartmentMap.set(LAVAMOAT.root, rootComp);
    }
    const packagePolicy = LAVAMOAT.policy.resources[resourceId] || {};
    const endowments = getEndowmentsForConfig(
      rootCompartmentGlobalThis,
      packagePolicy,
      globalThis,
      packageCompartmentGlobal,
    );

    if (
      repairsAvailable.length > 0 &&
      packagePolicy.globals &&
      keys(packagePolicy.globals).length > 0
    ) {
      const docGrant = packagePolicy.globals.document;
      const repairContext = {
        hasDocumentGrant:
          docGrant === true || docGrant === 'read' || docGrant === 'write',
      };
      repairsAvailable.forEach((repairName) => {
        if (endowments[repairName]) {
          const repair = LAVAMOAT.repairs[repairName];
          if (repair) {
            repair(
              endowments,
              theRealGlobalThis,
              packageCompartmentGlobal,
              repairContext,
            );
          }
        }
      });
    }

    const descriptors = assign(
      create(null),
      getOwnPropertyDescriptors(endowments),
    );
    for (let i = 0; i < globalAliases.length; i += 1) {
      descriptors[globalAliases[i]] = { value: packageCompartmentGlobal };
    }
    if (isHostTopWindow && 'top' in descriptors) {
      descriptors.top = { value: packageCompartmentGlobal };
    }
    if (isHostSelfParent && 'parent' in descriptors) {
      descriptors.parent = { value: packageCompartmentGlobal };
    }
    defineProperties(packageCompartmentGlobal, descriptors);
  }
};

const compartmentMap = new Map();

const wrapRequireWithPolicy = (__webpack_require__, referrerResourceId) =>
  function (specifier, ...rest) {
    if (typeof specifier !== 'number') {
      specifier = `${specifier}`;
    }
    const requireThat = __webpack_require__.bind(this, specifier, ...rest);
    return enforcePolicy(specifier, referrerResourceId, requireThat);
  };

const lavamoatRuntimeWrapper = function lavamoatRuntimeWrapper(
  rawResourceId,
  runtimeKit,
  rawModule,
) {
  if (!LOCKDOWN_ON) {
    return create(null);
  }

  const resourceId = String(rawResourceId);

  if (!compartmentMap.has(resourceId)) {
    const c = new Compartment(sharedCompartmentEndowments);
    installGlobalsForPolicy(resourceId, c.globalThis);
    compartmentMap.set(resourceId, c);
  }

  const overrides = create(null);
  const __webpack_require__ =
    (typeof this === 'function' ? this : null) ||
    runtimeKit.__webpack_require__;
  const module = rawModule !== undefined ? rawModule : runtimeKit.module;

  if (__webpack_require__) {
    const policyRequire = wrapRequireWithPolicy(
      __webpack_require__,
      resourceId,
    );

    policyRequire.e = (chunkId) => {
      if (
        !knownChunksSet.has(chunkId) &&
        !knownChunksSet.has(String(chunkId))
      ) {
        throw Error(
          `Attempt to load a chunk that was not known at compile time: ${chunkId} from ${resourceId}`,
        );
      }
      return __webpack_require__.e(chunkId);
    };

    const supportedRuntimeItems = [
      'O',
      'n',
      'd',
      'o',
      'r',
      's',
      't',
      'b',
      'j',
      'p',
      'a',
      'v',
    ];
    for (let i = 0; i < supportedRuntimeItems.length; i += 1) {
      const item = supportedRuntimeItems[i];
      if (__webpack_require__[item] !== undefined) {
        policyRequire[item] =
          typeof harden === 'function'
            ? harden(__webpack_require__[item])
            : __webpack_require__[item];
      }
    }

    policyRequire.m = new Proxy(
      {},
      {
        has: (_target, prop) => {
          warn(
            `A module attempted to read ${String(prop)} directly from module cache`,
          );
          return false;
        },
      },
    );

    policyRequire.g = compartmentMap.get(resourceId).globalThis;

    policyRequire.nmd = (moduleReference) =>
      moduleReference === module
        ? __webpack_require__.nmd(module)
        : moduleReference;

    policyRequire.hmd = (moduleReference) =>
      moduleReference === module
        ? __webpack_require__.hmd(module)
        : moduleReference;

    overrides.__webpack_require__ = policyRequire;
    const kitKeys = keys(runtimeKit);
    for (let i = 0; i < kitKeys.length; i += 1) {
      if (runtimeKit[kitKeys[i]] === __webpack_require__) {
        overrides[kitKeys[i]] = policyRequire;
      }
    }
  }

  overrides.__import__ = freeze(async (specifier) => {
    throw Error(
      `LavaMoatRspackPlugin: Dynamic native import(${String(specifier)}) is not permitted in compartment "${resourceId}".`,
    );
  });

  const runtimeHandler = assign(create(null), runtimeKit, overrides);

  defineProperty(runtimeHandler, 'module', {
    get: () => module,
    set: () => {},
  });

  let exportsReference = runtimeHandler.exports;
  defineProperty(runtimeHandler, 'exports', {
    get: () => exportsReference,
    set: (value) => {
      exportsReference = value;
    },
  });

  freeze(runtimeHandler);

  return freeze(
    assign(create(null), {
      [NAME_scopeTerminator]: stricterScopeTerminator,
      [NAME_runtimeHandler]: runtimeHandler,
      [NAME_globalThis]: compartmentMap.get(resourceId).globalThis,
    }),
  );
};

LAVAMOAT.defaultExport = freeze(lavamoatRuntimeWrapper);
