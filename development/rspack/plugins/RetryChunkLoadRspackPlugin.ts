import { RuntimeGlobals, RuntimeModule } from '@rspack/core';

import type { RspackPluginInstance } from '@rspack/core';

interface IRetryChunkLoadOptions {
  // delay in ms before retrying a failed chunk load
  retryDelay?: number | string;
  // maximum number of retries before giving up
  maxRetries?: number;
  // optional JS executed in the browser if all retries fail
  lastResortScript?: string;
}

const PLUGIN_NAME = 'RetryChunkLoadRspackPlugin';

export function createRetryChunkLoadRspackPlugin(
  options: IRetryChunkLoadOptions = {},
): RspackPluginInstance {
  const configuredRetries = Number(options.maxRetries);
  const maxRetries =
    Number.isInteger(configuredRetries) && configuredRetries > 0
      ? configuredRetries
      : 1;
  const retryDelay =
    typeof options.retryDelay === 'number' ? options.retryDelay : 0;
  const retryDelayCode =
    typeof options.retryDelay === 'string'
      ? options.retryDelay
      : `function() { return ${retryDelay}; }`;
  const { lastResortScript } = options;
  const onExhausted = lastResortScript
    ? `try { ${lastResortScript}\n } finally { throw error; }`
    : 'throw error;';
  const source = `
var originalEnsure = ${RuntimeGlobals.ensureChunk};
var originalGetScript = ${RuntimeGlobals.getChunkScriptFilename};
if (typeof originalEnsure === "function" && typeof originalGetScript === "function") {
  var activeLoads = new Map();
  var getRetryDelay = ${retryDelayCode};
  var handlers = ${RuntimeGlobals.ensureChunkHandlers};
  var guardedPrefetch;

  function guardPrefetch() {
    var prefetch = handlers.prefetch;
    if (typeof prefetch !== "function" || prefetch === guardedPrefetch) return;
    // Rspack may install prefetch after this runtime module. It attaches a
    // detached Promise.all to the current attempt, so invoke it only on success.
    guardedPrefetch = function (chunkId, promises) {
      Promise.all(promises).then(function () {
        prefetch(chunkId, []);
      }, function () {});
    };
    handlers.prefetch = guardedPrefetch;
  }

  ${RuntimeGlobals.getChunkScriptFilename} = function (chunkId) {
    var filename = originalGetScript(chunkId);
    var load = activeLoads.get(chunkId);
    if (!load || !load.attempt) return filename;
    var separator = filename.indexOf("?") === -1 ? "?" : "&";
    return filename + separator + "cache-bust=true&retry-attempt=" + load.attempt;
  };

  ${RuntimeGlobals.ensureChunk} = function (chunkId, fetchPriority) {
    var existing = activeLoads.get(chunkId);
    if (existing) return existing.promise;

    guardPrefetch();
    var load = { attempt: 0 };
    function ensure() {
      return originalEnsure(chunkId, fetchPriority).catch(function (error) {
        if (load.attempt >= ${maxRetries}) {
          ${onExhausted}
        }
        var nextAttempt = load.attempt + 1;
        return new Promise(function (resolve) {
          setTimeout(resolve, getRetryDelay(nextAttempt));
        }).then(function () {
          load.attempt = nextAttempt;
          return ensure();
        });
      });
    }

    load.promise = ensure().finally(function () {
      activeLoads.delete(chunkId);
    });
    activeLoads.set(chunkId, load);
    return load.promise;
  };
}
`;

  class RetryChunkLoadRuntimeModule extends RuntimeModule {
    constructor() {
      // Both the ensure function and the script filename generator must
      // already exist. Wrapping from the ensure module runs too early.
      super('onekey retry chunk load', RuntimeModule.STAGE_TRIGGER);
    }

    override generate() {
      return source;
    }
  }

  return {
    apply(compiler) {
      compiler.hooks.thisCompilation.tap(PLUGIN_NAME, (compilation) => {
        compilation.hooks.runtimeRequirementInTree
          .for(RuntimeGlobals.ensureChunkHandlers)
          .tap(PLUGIN_NAME, (chunk) => {
            compilation.addRuntimeModule(
              chunk,
              new RetryChunkLoadRuntimeModule(),
            );
          });
      });
    },
  };
}
