/* eslint-disable no-continue, onekey/no-raw-error -- standalone build plugin */

const { rspack } = require('@rspack/core');

const { validateRspackPolicy } = require('./policy-utils.cjs');
const {
  buildCanonicalNameMap,
  analyzeRspackModules,
  generateRspackPolicy,
  loadRspackPolicy,
  generateIdentifierLookup,
} = require('./policy.cjs');
const {
  DEFAULT_LOCKDOWN_OPTIONS,
  createLavaMoatRuntimeModules,
  getSesPreludeSource,
  createGlobalStringTable,
  compactPolicyResources,
  toCompactId,
} = require('./runtime.cjs');
const { wrapChunkAssets } = require('./wrapAssets.cjs');

const PLUGIN_NAME = 'LavaMoatRspackPlugin';

class LavaMoatRspackPlugin {
  constructor(options = {}) {
    this.options = {
      rootDir: options.rootDir,
      policyLocation: options.policyLocation,
      policy: options.policy,
      generatePolicy: Boolean(options.generatePolicy),
      generatePolicyOnly: Boolean(options.generatePolicyOnly),
      readableResourceIds: options.readableResourceIds ?? true,
      lockdown: options.lockdown || DEFAULT_LOCKDOWN_OPTIONS,
      lockdownWorkerChildCompilations: Boolean(
        options.lockdownWorkerChildCompilations,
      ),
      staticShims: options.staticShims || [],
      swcTarget: options.swcTarget || null,
      splitAsyncPolicy: Boolean(options.splitAsyncPolicy),
      excludeMatchers: options.excludeMatchers || [],
      isBuiltin: options.isBuiltin || (() => false),
      onMetrics: options.onMetrics || null,
    };

    if (
      !this.options.generatePolicy &&
      !this.options.policy &&
      !this.options.policyLocation
    ) {
      throw new Error(
        `${PLUGIN_NAME}: Either "policy" or "policyLocation" must be provided when "generatePolicy" is false.`,
      );
    }
  }

  apply(compiler) {
    // Mandatory: disable scope hoisting so every module keeps its own compartment boundary
    if (compiler.options.optimization) {
      compiler.options.optimization.concatenateModules = false;
    } else {
      compiler.options.optimization = { concatenateModules: false };
    }

    const store = {
      canonicalNameMap: null,
      moduleAnalysis: null,
      identifierLookup: null,
      runtimeOptimizedPolicy: null,
      metrics: {},
    };

    const initCanonicalNameMap = (_compiler, callback) => {
      const t0 = performance.now();
      buildCanonicalNameMap({
        rootDir: this.options.rootDir || compiler.context,
      })
        .then((map) => {
          store.canonicalNameMap = map;
          store.metrics.canonicalNameMapMs = performance.now() - t0;
          callback();
        })
        .catch(callback);
    };

    compiler.hooks.beforeRun.tapAsync(PLUGIN_NAME, initCanonicalNameMap);
    compiler.hooks.watchRun.tapAsync(PLUGIN_NAME, initCanonicalNameMap);

    if (this.options.lockdownWorkerChildCompilations) {
      compiler.hooks.compilation.tap(
        `${PLUGIN_NAME}_workerLockdown`,
        (compilation) => {
          if (
            compilation.compiler === compiler ||
            !compilation.compiler?.name?.startsWith('worker-loader ')
          ) {
            return;
          }
          compilation.hooks.processAssets.tap(
            {
              name: `${PLUGIN_NAME}_workerSesInject`,
              stage: rspack.Compilation.PROCESS_ASSETS_STAGE_DEV_TOOLING - 1,
            },
            (assets) => {
              const sesSource = getSesPreludeSource(this.options.swcTarget);
              const lockdownCall = `\n;if (typeof repairIntrinsics === 'function') { repairIntrinsics(${JSON.stringify(this.options.lockdown)}); hardenIntrinsics(); }\n;\n`;
              for (const [filename, orig] of Object.entries(assets)) {
                if (!filename.endsWith('.js')) continue;
                compilation.updateAsset(
                  filename,
                  new rspack.sources.ConcatSource(
                    new rspack.sources.RawSource(`${sesSource}${lockdownCall}`),
                    orig,
                  ),
                );
                store.metrics.lockedWorkerAssets = [
                  ...(store.metrics.lockedWorkerAssets || []),
                  `${compilation.compiler.name} -> ${filename}`,
                ];
              }
            },
          );
        },
      );
    }

    compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
      if (compilation.compiler !== compiler) return;

      // Reset per-compilation state so watch-mode failed rebuilds never leak prior mappings
      store.moduleAnalysis = null;
      store.identifierLookup = null;
      store.runtimeOptimizedPolicy = null;

      let analyzed = false;
      const runtimeInjectedChunks = new WeakSet();

      compilation.hooks.additionalTreeRuntimeRequirements.tap(
        PLUGIN_NAME,
        (chunk, set) => {
          if (compilation.compiler !== compiler) return;

          if (!analyzed) {
            analyzed = true;
            const tAnalyze = performance.now();
            const moduleAnalysis = analyzeRspackModules(compilation, {
              excludeMatchers: this.options.excludeMatchers,
            });
            store.metrics.analyzeModulesMs = performance.now() - tAnalyze;
            store.moduleAnalysis = moduleAnalysis;

            const tPolicy = performance.now();
            const policyToApply = this.options.generatePolicy
              ? generateRspackPolicy({
                  compilation,
                  canonicalNameMap: store.canonicalNameMap,
                  policyLocation: this.options.policyLocation,
                  isBuiltin: this.options.isBuiltin,
                  modulesToInspect: moduleAnalysis.inspectable,
                  writePolicy: true,
                }).finalPolicy
              : loadRspackPolicy({
                  policyFromOptions: this.options.policy,
                  policyLocation: this.options.policyLocation,
                });
            store.metrics.policyMs = performance.now() - tPolicy;

            const policyValidation = validateRspackPolicy(policyToApply);
            if (!policyValidation.valid) {
              throw new Error(
                `${PLUGIN_NAME} (Fail-Closed): Invalid policy:\n${policyValidation.errors.join('\n')}`,
              );
            }

            if (this.options.generatePolicyOnly) {
              return;
            }

            const identifierLookup = generateIdentifierLookup({
              paths: moduleAnalysis.knownPaths,
              policy: policyToApply,
              canonicalNameMap: store.canonicalNameMap,
              contextModules: moduleAnalysis.contextModules,
              readableResourceIds: this.options.readableResourceIds,
            });

            store.identifierLookup = identifierLookup;
            store.runtimeOptimizedPolicy =
              identifierLookup.getTranslatedPolicy();
            store.splitPolicyData = null;

            if (this.options.splitAsyncPolicy) {
              const cg = compilation.chunkGraph;
              const fullResources =
                store.runtimeOptimizedPolicy.resources || {};
              const rootId = String(identifierLookup.root);
              const initialModuleIds = new Set(
                Object.keys(moduleAnalysis.externals || {}),
              );
              const initialResourceIds = new Set([rootId]);

              for (const [
                resId,
                mids,
              ] of identifierLookup.identifiersForModuleIds) {
                if (String(resId) === rootId) {
                  for (const mid of mids) {
                    initialModuleIds.add(mid);
                  }
                }
              }

              const asyncChunks = [];
              for (const c of compilation.chunks) {
                if (c.canBeInitial() || c.hasRuntime()) {
                  for (const mod of cg.getChunkModules(c)) {
                    const mid = cg.getModuleId(mod);
                    if (mid !== null && mid !== undefined) {
                      initialModuleIds.add(mid);
                      const rid =
                        identifierLookup.moduleIdToResourceId.get(mid);
                      if (rid !== undefined) {
                        initialResourceIds.add(String(rid));
                      }
                    }
                  }
                } else {
                  asyncChunks.push(c);
                }
              }

              if (asyncChunks.length > 0) {
                const stringTable = createGlobalStringTable();
                // Compact all resources with a single shared global string table
                // so initial runtime and async chunks reuse the same `gs` indices.
                const allCompacted = compactPolicyResources(
                  fullResources,
                  stringTable.internGlobal,
                );

                const initialCompactedResources = {};
                for (const [resId, cfg] of Object.entries(allCompacted)) {
                  if (initialResourceIds.has(String(resId))) {
                    initialCompactedResources[resId] = cfg;
                  }
                }

                const initialIdentifiersForModuleIds = [];
                for (const [
                  resId,
                  mids,
                ] of identifierLookup.identifiersForModuleIds) {
                  const kept = mids.filter((mid) => initialModuleIds.has(mid));
                  if (kept.length > 0) {
                    initialIdentifiersForModuleIds.push([resId, kept]);
                  }
                }

                const asyncChunkDeltas = new Map();
                for (const asyncChunk of asyncChunks) {
                  const chunkIdMapRecord = new Map();
                  const chunkDeltaResources = {};
                  for (const mod of cg.getChunkModules(asyncChunk)) {
                    const mid = cg.getModuleId(mod);
                    if (mid === null || mid === undefined) continue;
                    if (initialModuleIds.has(mid)) continue;
                    const rid = identifierLookup.moduleIdToResourceId.get(mid);
                    if (rid === undefined) continue;
                    const ridStr = String(rid);
                    if (ridStr === rootId) continue;
                    let list = chunkIdMapRecord.get(ridStr);
                    if (!list) {
                      list = [];
                      chunkIdMapRecord.set(ridStr, list);
                    }
                    if (!list.includes(mid)) {
                      list.push(mid);
                    }
                    if (
                      !initialResourceIds.has(ridStr) &&
                      Object.hasOwn(allCompacted, ridStr)
                    ) {
                      chunkDeltaResources[ridStr] = allCompacted[ridStr];
                    }
                  }

                  const deltaIdMap = [...chunkIdMapRecord.entries()]
                    .toSorted(([a], [b]) => a.localeCompare(b))
                    .map(([ridStr, mids]) => [
                      toCompactId(ridStr),
                      [...mids].toSorted(),
                    ]);

                  if (
                    deltaIdMap.length > 0 ||
                    Object.keys(chunkDeltaResources).length > 0
                  ) {
                    asyncChunkDeltas.set(asyncChunk, {
                      deltaIdMap,
                      deltaResources: chunkDeltaResources,
                    });
                  }
                }

                store.splitPolicyData = {
                  initialIdentifiersForModuleIds,
                  initialCompactedPolicy: {
                    ...(stringTable.globalTable.length > 0
                      ? { gs: stringTable.globalTable }
                      : {}),
                    resources: initialCompactedResources,
                  },
                  asyncChunkDeltas,
                };
              }
            }
          }

          if (this.options.generatePolicyOnly) return;

          if (chunk.hasRuntime() && !runtimeInjectedChunks.has(chunk)) {
            runtimeInjectedChunks.add(chunk);
            // Ensure standalone single-module Worker chunks also emit __webpack_require__ and __webpack_modules__
            if (set) {
              set.add(rspack.RuntimeGlobals.require);
              set.add(rspack.RuntimeGlobals.moduleFactories);
            }
            const tRuntime = performance.now();
            const splitData = store.splitPolicyData;
            const runtimeModules = createLavaMoatRuntimeModules({
              root: store.identifierLookup.root,
              identifiersForModuleIds: splitData
                ? splitData.initialIdentifiersForModuleIds
                : store.identifierLookup.identifiersForModuleIds,
              unenforceableModuleIds:
                store.moduleAnalysis.unenforceableModuleIds,
              contextModuleIds: store.moduleAnalysis.contextModules.map(
                (c) => c.moduleId,
              ),
              chunkIds: store.moduleAnalysis.chunkIds,
              externals: store.moduleAnalysis.externals,
              policyData: store.runtimeOptimizedPolicy,
              compactedPolicy: splitData
                ? splitData.initialCompactedPolicy
                : undefined,
              repairsPolicyData: store.runtimeOptimizedPolicy,
              lockdownOptions: this.options.lockdown,
              staticShims: this.options.staticShims,
            });
            for (const rtMod of runtimeModules) {
              compilation.addRuntimeModule(chunk, rtMod);
            }
            store.metrics.runtimeInjectMs =
              (store.metrics.runtimeInjectMs || 0) +
              (performance.now() - tRuntime);
          }
        },
      );

      if (this.options.generatePolicyOnly) return;

      // Stage 1: After SWC minification (OPTIMIZE_SIZE = 400) and before SourceMapDevToolPlugin
      // (DEV_TOOLING = 500) so ReplaceSource / ConcatSource preserve accurate .js.map offsets
      // (and before SRI hashing), AST-scan and wrap all protectable modules + Fail-Closed assertion.
      compilation.hooks.processAssets.tap(
        {
          name: `${PLUGIN_NAME}_wrapAssets`,
          stage: rspack.Compilation.PROCESS_ASSETS_STAGE_DEV_TOOLING - 2,
        },
        (assets) => {
          if (compilation.compiler !== compiler) return;
          let asyncChunkDeltasByFile;
          if (store.splitPolicyData?.asyncChunkDeltas?.size > 0) {
            asyncChunkDeltasByFile = new Map();
            for (const [
              asyncChunk,
              delta,
            ] of store.splitPolicyData.asyncChunkDeltas.entries()) {
              for (const file of asyncChunk.files) {
                if (file.endsWith('.js')) {
                  asyncChunkDeltasByFile.set(file, delta);
                }
              }
            }
          }
          const wrapMetrics = wrapChunkAssets({
            compilation,
            assets,
            moduleAnalysis: store.moduleAnalysis,
            identifierLookup: store.identifierLookup,
            asyncChunkDeltasByFile,
          });
          store.metrics.wrapAssets = wrapMetrics;
        },
      );

      // Stage 2: After wrapping (still before SourceMapDevToolPlugin and SRI hashing),
      // prepend untouched SES prelude to runtime chunk(s).
      compilation.hooks.processAssets.tap(
        {
          name: `${PLUGIN_NAME}_inlineSes`,
          stage: rspack.Compilation.PROCESS_ASSETS_STAGE_DEV_TOOLING - 1,
        },
        (assets) => {
          if (compilation.compiler !== compiler) return;
          const tSes = performance.now();
          const sesSource = getSesPreludeSource(this.options.swcTarget);
          const runtimeChunks = [...compilation.chunks].filter((c) =>
            c.hasRuntime(),
          );
          const runtimeJsFiles = runtimeChunks.flatMap((c) =>
            [...c.files].filter((f) => f.endsWith('.js')),
          );
          if (runtimeJsFiles.length === 0) {
            throw new Error(
              `${PLUGIN_NAME} (Fail-Closed): No runtime JS chunk found to inject SES prelude.`,
            );
          }
          for (const filename of runtimeJsFiles) {
            const orig = assets[filename];
            if (!orig) {
              throw new Error(
                `${PLUGIN_NAME} (Fail-Closed): Runtime JS asset "${filename}" missing from compilation assets.`,
              );
            }
            compilation.updateAsset(
              filename,
              new rspack.sources.ConcatSource(
                new rspack.sources.RawSource(`${sesSource}\n;\n`),
                orig,
              ),
            );
          }
          store.metrics.sesInjectMs = performance.now() - tSes;
          store.metrics.runtimeJsFiles = runtimeJsFiles;
        },
      );
    });

    compiler.hooks.done.tap(PLUGIN_NAME, () => {
      if (typeof this.options.onMetrics === 'function') {
        this.options.onMetrics(store.metrics);
      }
    });
  }
}

module.exports = {
  LavaMoatRspackPlugin,
};
