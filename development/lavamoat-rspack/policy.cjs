/* eslint-disable no-continue, no-nested-ternary, no-plusplus, onekey/no-raw-error -- standalone build plugin */
const fs = require('node:fs');
const path = require('node:path');

const {
  loadCanonicalNameMap,
  getPackageNameForModulePath,
} = require('@lavamoat/aa');
const {
  createModuleInspector,
  LavamoatModuleRecord,
  loadPoliciesSync,
  jsonStringifySortedPolicy,
} = require('lavamoat-core');

const ROOT_IDENTIFIER = '$root$';

function findMonorepoRoot(startDir) {
  let current = path.resolve(startDir);
  while (true) {
    const pkgPath = path.join(current, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (pkg && pkg.workspaces) {
          return current;
        }
      } catch (err) {
        process.stderr.write(
          `[lavamoat-rspack] Ignoring unreadable package.json at ${pkgPath}: ${err?.message || err}\n`,
        );
      }
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

async function buildCanonicalNameMap({ rootDir, resolve }) {
  const resolveOpt = resolve ? { resolve } : {};
  const map = await loadCanonicalNameMap({
    rootDir,
    includeDevDeps: true,
    ...resolveOpt,
  });
  const productionMap = await loadCanonicalNameMap({
    rootDir,
    includeDevDeps: false,
    ...resolveOpt,
  });
  for (const [packageDir, canonicalName] of productionMap) {
    map.set(packageDir, canonicalName);
  }

  // In a Yarn workspace monorepo, an app's package.json may not directly list
  // every transitive sibling workspace (e.g. packages/core). Supplement missing
  // package directories from sibling packages/* without overriding existing
  // mappings or ever promoting another package to $root$.
  const resolvedRootDir = path.resolve(rootDir);
  const monorepoRoot = findMonorepoRoot(resolvedRootDir);
  if (monorepoRoot && monorepoRoot !== resolvedRootDir) {
    const packagesDir = path.join(monorepoRoot, 'packages');
    if (fs.existsSync(packagesDir)) {
      const entries = fs
        .readdirSync(packagesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .toSorted((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const pkgDir = path.join(packagesDir, entry.name);
        const pkgJsonPath = path.join(pkgDir, 'package.json');
        if (!fs.existsSync(pkgJsonPath)) continue;
        let pkgName;
        try {
          pkgName = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')).name;
        } catch (err) {
          process.stderr.write(
            `[lavamoat-rspack] Skipping workspace package with unreadable package.json at ${pkgJsonPath}: ${err?.message || err}\n`,
          );
          continue;
        }
        if (!pkgName) continue;
        const realPkgDir = fs.realpathSync(pkgDir);
        if (map.has(pkgDir) || map.has(realPkgDir)) continue;
        const subMap = await loadCanonicalNameMap({
          rootDir: pkgDir,
          includeDevDeps: false,
          ...resolveOpt,
        });
        for (const [depDir, depName] of subMap) {
          if (map.has(depDir)) continue;
          map.set(
            depDir,
            depName === ROOT_IDENTIFIER ? pkgName : `${pkgName}>${depName}`,
          );
        }
      }
    }
  }

  return map;
}

function getModulePath(mod) {
  if (typeof mod.resource === 'string' && mod.resource.length > 0) {
    return mod.resource;
  }
  if (typeof mod.userRequest === 'string' && mod.userRequest.length > 0) {
    return mod.userRequest;
  }
  if (typeof mod.context === 'string' && mod.context.length > 0) {
    return mod.context;
  }
  const ident = typeof mod.identifier === 'function' ? mod.identifier() : '';
  if (ident) {
    const parts = ident.split('|');
    if (parts[0] && parts[0].startsWith('/')) {
      return parts[0];
    }
  }
  return '<unknown>';
}

function isIgnoredModule(mod) {
  const ident = typeof mod.identifier === 'function' ? mod.identifier() : '';
  return ident.startsWith('ignored|') || ident.startsWith('ignored ');
}

function isContextModule(mod) {
  return mod.constructor?.name === 'ContextModule';
}

function isExternalModule(mod) {
  if (
    mod.constructor?.name === 'ExternalModule' ||
    mod.externalType !== undefined
  ) {
    return true;
  }
  const ident = typeof mod.identifier === 'function' ? mod.identifier() : '';
  return ident.startsWith('external ');
}

function isExcludedModule(mod, excludeMatchers = []) {
  const resource = typeof mod.resource === 'string' ? mod.resource : '';
  if (!resource) return false;
  if (/[\\/]node_modules[\\/]ses[\\/]/.test(resource)) return true;
  if (/\.css($|\?)/.test(resource)) return true;
  for (const matcher of excludeMatchers) {
    if (typeof matcher === 'function' && matcher(resource, mod)) return true;
    if (matcher instanceof RegExp && matcher.test(resource)) return true;
  }
  return false;
}

function isProtectableModule(mod, excludeMatchers = []) {
  if (isIgnoredModule(mod)) return false;
  if (isContextModule(mod)) return false;
  if (isExcludedModule(mod, excludeMatchers)) return false;
  const t = mod.type || '';
  return (
    t === 'javascript/auto' ||
    t === 'javascript/dynamic' ||
    t === 'javascript/esm'
  );
}

function analyzeRspackModules(compilation, { excludeMatchers = [] } = {}) {
  const cg = compilation.chunkGraph;
  const seen = new Set();
  const inspectable = [];
  const protectableModuleIds = new Set();
  const excludedModuleIds = new Set();
  const nonJsModuleIds = new Set();
  const unenforceableModuleIds = [];
  const contextModules = [];
  const externals = {};
  const knownPaths = [];
  const moduleIdToMeta = new Map();
  const chunkIds = [];

  for (const chunk of compilation.chunks) {
    if (chunk.id !== null && chunk.id !== undefined) {
      chunkIds.push(chunk.id);
    }
    for (const mod of cg.getChunkModules(chunk)) {
      if (seen.has(mod)) continue;
      seen.add(mod);

      const moduleId = cg.getModuleId(mod);
      if (moduleId === null || moduleId === undefined) continue;

      const ident =
        typeof mod.identifier === 'function' ? mod.identifier() : '';
      const resource = typeof mod.resource === 'string' ? mod.resource : '';
      const userRequest =
        typeof mod.userRequest === 'string' ? mod.userRequest : '';

      moduleIdToMeta.set(moduleId, {
        moduleId,
        type: mod.type,
        ctor: mod.constructor?.name,
        identifier: ident,
        resource,
        userRequest,
        isEsm:
          mod.type === 'javascript/esm' ||
          mod.buildMeta?.exportsType === 'namespace',
      });

      if (isIgnoredModule(mod)) {
        unenforceableModuleIds.push(moduleId);
        continue;
      }

      if (isContextModule(mod)) {
        const ctxPath =
          mod.context || (ident.includes('|') ? ident.split('|')[0] : '');
        if (ctxPath) {
          contextModules.push({ moduleId, context: ctxPath });
        } else {
          unenforceableModuleIds.push(moduleId);
        }
        continue;
      }

      if (isExternalModule(mod)) {
        const extName =
          userRequest ||
          (ident.startsWith('external ')
            ? ident.replace(
                /^external\s+(?:[a-z-]+\s+)?["']?([^"']+)["']?$/,
                '$1',
              )
            : '');
        if (extName) {
          externals[moduleId] = extName;
        }
        excludedModuleIds.add(moduleId);
        continue;
      }

      if (isExcludedModule(mod, excludeMatchers)) {
        excludedModuleIds.add(moduleId);
        // Excluded modules still need a path mapping if imported by others
        if (resource) {
          knownPaths.push({ path: resource, moduleId });
        }
        continue;
      }

      if (isProtectableModule(mod, excludeMatchers)) {
        protectableModuleIds.add(moduleId);
        inspectable.push(mod);
      } else {
        nonJsModuleIds.add(moduleId);
      }

      if (resource) {
        knownPaths.push({ path: resource, moduleId });
      }
    }
  }

  return {
    chunkIds,
    inspectable,
    protectableModuleIds,
    excludedModuleIds,
    nonJsModuleIds,
    unenforceableModuleIds,
    contextModules,
    externals,
    knownPaths,
    moduleIdToMeta,
  };
}

function generateRspackPolicy({
  compilation,
  canonicalNameMap,
  policyLocation,
  isBuiltin = () => false,
  modulesToInspect,
  writePolicy = true,
}) {
  const mg = compilation.moduleGraph;
  const resolvedModulePaths = new Map();

  const rememberModulePath = (mod) => {
    if (!mod) return;
    const key =
      typeof mod.userRequest === 'string' && mod.userRequest.length > 0
        ? mod.userRequest
        : typeof mod.identifier === 'function'
          ? mod.identifier()
          : '';
    if (key) {
      resolvedModulePaths.set(key, getModulePath(mod));
    }
  };

  const modulesWithConnections = modulesToInspect.map((mod) => {
    const connections = Array.from(mg.getOutgoingConnections(mod) || []);
    rememberModulePath(mod);
    for (const conn of connections) {
      rememberModulePath(conn.module);
      rememberModulePath(conn.resolvedModule);
    }
    return { module: mod, connections };
  });

  const moduleInspector = createModuleInspector({
    isBuiltin,
    includeDebugInfo: false,
    moduleToPackageFallback: (specifier) =>
      getPackageNameForModulePath(
        canonicalNameMap,
        resolvedModulePaths.get(specifier) || specifier,
      ),
  });

  let inspectedCount = 0;
  let skippedNoSource = 0;

  for (const { module: mod, connections } of modulesWithConnections) {
    const specifier = mod.userRequest || mod.resource;
    if (!specifier) continue;

    const origSource =
      typeof mod.originalSource === 'function' ? mod.originalSource() : null;
    const content = origSource ? origSource.source().toString() : undefined;
    if (content === undefined) {
      skippedNoSource++;
      continue;
    }

    const packageName = getPackageNameForModulePath(
      canonicalNameMap,
      getModulePath(mod),
    );

    const importMap = {};
    for (const conn of connections) {
      if (!conn.module) continue;
      // Filter inactive tree-shaken connections when possible
      if (typeof conn.getActiveState === 'function') {
        try {
          const activeState = conn.getActiveState(undefined);
          if (activeState === false) {
            continue;
          }
        } catch {
          // If Rspack requires runtime argument, keep connection conservatively
        }
      }
      const depSpec = conn.module.userRequest || conn.module.resource;
      if (depSpec) {
        importMap[depSpec] = depSpec;
      }
    }

    const fileForInspector =
      mod.type?.startsWith('javascript/') &&
      path.extname(specifier) &&
      !/\.(?:[cm]?js|ts)$/.test(specifier)
        ? `${specifier}.js`
        : specifier;

    const moduleRecord = new LavamoatModuleRecord({
      specifier,
      file: fileForInspector,
      type: isBuiltin(specifier) ? 'builtin' : 'js',
      packageName,
      content,
      importMap,
    });

    moduleInspector.inspectModule(moduleRecord);
    inspectedCount++;
  }

  const policy = moduleInspector.generatePolicy({});

  // Rspack DefinePlugin rewrites process.env.<RELEASE_ENV_KEY> -> globalThis.__ONEKEY_RELEASE_ENV__.<KEY>
  // during codegen (after originalSource()). Automatically grant __ONEKEY_RELEASE_ENV__ to packages
  // whose originalSource() references those release env keys so policy matches runtime behavior.
  const releaseEnvRefPattern =
    /\bprocess\.env\.(?:VERSION|BUNDLE_VERSION|BUILD_NUMBER|BUILD_TIME|GITHUB_SHA|WORKFLOW_GITHUB_SHA)\b/;
  for (const { module: mod } of modulesWithConnections) {
    const origSource =
      typeof mod.originalSource === 'function' ? mod.originalSource() : null;
    const content = origSource ? origSource.source().toString() : '';
    if (content && releaseEnvRefPattern.test(content)) {
      const pkgName = getPackageNameForModulePath(
        canonicalNameMap,
        getModulePath(mod),
      );
      if (pkgName && pkgName !== ROOT_IDENTIFIER) {
        if (!policy.resources[pkgName]) {
          policy.resources[pkgName] = {};
        }
        if (!policy.resources[pkgName].globals) {
          policy.resources[pkgName].globals = {};
        }
        policy.resources[pkgName].globals.__ONEKEY_RELEASE_ENV__ = true;
      }
    }
  }

  if (writePolicy && policyLocation) {
    fs.mkdirSync(policyLocation, { recursive: true });
    fs.writeFileSync(
      path.join(policyLocation, 'policy.json'),
      jsonStringifySortedPolicy(policy),
      'utf8',
    );
  }

  let finalPolicy = policy;
  if (policyLocation) {
    const { applyOverride } = loadPoliciesSync({
      policyPath: path.join(policyLocation, 'policy.json'),
      policyOverridePath: path.join(policyLocation, 'policy-override.json'),
      debugMode: false,
    });
    finalPolicy = applyOverride(policy);
  }

  return {
    policy,
    finalPolicy,
    inspectedCount,
    skippedNoSource,
  };
}

function loadRspackPolicy({ policyFromOptions, policyLocation }) {
  if (policyFromOptions) {
    return policyFromOptions;
  }
  if (!policyLocation) {
    throw new Error(
      'LavaMoatRspackPlugin: Either "policy" or "policyLocation" must be provided.',
    );
  }
  const { policy, applyOverride } = loadPoliciesSync({
    policyPath: path.join(policyLocation, 'policy.json'),
    policyOverridePath: path.join(policyLocation, 'policy-override.json'),
    debugMode: false,
  });
  return policy ? applyOverride(policy) : { resources: {} };
}

function generateIdentifierLookup({
  paths,
  policy,
  canonicalNameMap,
  contextModules,
  readableResourceIds = true,
}) {
  const pathLookup = {};
  for (const { path: modPath, moduleId } of paths) {
    if (!modPath) continue;
    if (pathLookup[modPath]) {
      if (!pathLookup[modPath].moduleIds.includes(moduleId)) {
        pathLookup[modPath].moduleIds.push(moduleId);
      }
    } else {
      pathLookup[modPath] = {
        aa: getPackageNameForModulePath(canonicalNameMap, modPath),
        moduleIds: [moduleId],
      };
    }
  }
  for (const c of contextModules) {
    const resourceId = getPackageNameForModulePath(canonicalNameMap, c.context);
    if (resourceId) {
      if (pathLookup[c.context]) {
        if (!pathLookup[c.context].moduleIds.includes(c.moduleId)) {
          pathLookup[c.context].moduleIds.push(c.moduleId);
        }
      } else {
        pathLookup[c.context] = {
          aa: resourceId,
          moduleIds: [c.moduleId],
        };
      }
    }
  }

  const usedIdentifiers = [
    ROOT_IDENTIFIER,
    ...Array.from(
      new Set([
        ...Object.keys(policy.resources || {}),
        ...Object.values(pathLookup).map(({ aa }) => aa),
        ...Object.values(policy.resources || {}).flatMap((res) =>
          Object.keys(res.packages || {}),
        ),
      ]),
    )
      .filter((id) => id !== ROOT_IDENTIFIER)
      .toSorted(),
  ];

  const usedIdentifiersIndex = Object.fromEntries(
    usedIdentifiers.map((id, idx) => [id, idx]),
  );

  const translate = readableResourceIds
    ? (id) => id
    : (id) => {
        if (!Object.hasOwn(usedIdentifiersIndex, id)) {
          throw new Error(
            `LavaMoatRspackPlugin: Unknown resource identifier: ${id}`,
          );
        }
        return `${usedIdentifiersIndex[id]}`;
      };

  const identifiersWithKnownPaths = new Set(
    Object.values(pathLookup).map((pl) => pl.aa),
  );

  const moduleIdToResourceId = new Map();
  const idMapRecord = {};
  for (const { aa, moduleIds } of Object.values(pathLookup)) {
    const key = translate(aa);
    if (!idMapRecord[key]) {
      idMapRecord[key] = [];
    }
    for (const mid of moduleIds) {
      if (!idMapRecord[key].includes(mid)) {
        idMapRecord[key].push(mid);
      }
      moduleIdToResourceId.set(mid, key);
    }
  }

  const identifiersForModuleIds = Object.entries(idMapRecord);

  const stripMeta = (res) => {
    const { meta: _meta, ...rest } = res;
    return rest;
  };

  const translateResource = (res) => ({
    ...stripMeta(res),
    ...(res.packages
      ? {
          packages: Object.fromEntries(
            Object.entries(res.packages).map(([id, val]) => [
              translate(id),
              val,
            ]),
          ),
        }
      : {}),
  });

  const getTranslatedPolicy = () => {
    const { resources = Object.create(null) } = policy;
    return {
      resources: Object.fromEntries(
        Object.entries(resources)
          .filter(([id]) => identifiersWithKnownPaths.has(id))
          .map(([id, res]) => [
            translate(id),
            readableResourceIds ? stripMeta(res) : translateResource(res),
          ]),
      ),
    };
  };

  return {
    root: translate(ROOT_IDENTIFIER),
    identifiersForModuleIds,
    moduleIdToResourceId,
    pathToResourceId: (p) => {
      const info = pathLookup[p];
      return info ? translate(info.aa) : undefined;
    },
    getTranslatedPolicy,
  };
}

module.exports = {
  ROOT_IDENTIFIER,
  buildCanonicalNameMap,
  analyzeRspackModules,
  generateRspackPolicy,
  loadRspackPolicy,
  generateIdentifierLookup,
  getModulePath,
};
