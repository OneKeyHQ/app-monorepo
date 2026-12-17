/* eslint-disable @typescript-eslint/no-var-requires */
import appGlobals from '../appGlobals';

import type { IDefaultLogger } from './loggerImpl';
import type { ILoggerScopeKey, ILoggerScopeMap } from './loggerRegistry';

type IScopeConstructor<T> = new () => T;

function createScopeFactory<
  T,
  TModule extends Record<TKey, IScopeConstructor<T>>,
  TKey extends keyof TModule,
>(loadModule: () => TModule, exportName: TKey): () => T {
  return () => {
    const scopeModule = loadModule();
    const ScopeConstructor = scopeModule[exportName];
    return new ScopeConstructor();
  };
}

// Keep web-embed scoped to the logger namespaces it actually uses so unrelated
// feature logger edits (swap, perps, market, etc.) do not invalidate the bundle.
const webEmbedScopeFactories: Partial<{
  [K in ILoggerScopeKey]: () => ILoggerScopeMap[K];
}> = {
  account: createScopeFactory(
    () =>
      require('./scopes/account') as {
        AccountScope: IScopeConstructor<ILoggerScopeMap['account']>;
      },
    'AccountScope',
  ),
  app: createScopeFactory(
    () =>
      require('./scopes/app') as {
        AppScope: IScopeConstructor<ILoggerScopeMap['app']>;
      },
    'AppScope',
  ),
  hardware: createScopeFactory(
    () =>
      require('./scopes/hardware') as {
        HardwareScope: IScopeConstructor<ILoggerScopeMap['hardware']>;
      },
    'HardwareScope',
  ),
  ipTable: createScopeFactory(
    () =>
      require('./scopes/ipTable') as {
        IpTableScope: IScopeConstructor<ILoggerScopeMap['ipTable']>;
      },
    'IpTableScope',
  ),
  prime: createScopeFactory(
    () =>
      require('./scopes/prime') as {
        PrimeScope: IScopeConstructor<ILoggerScopeMap['prime']>;
      },
    'PrimeScope',
  ),
};

function createNoopScopeProxy(): unknown {
  const noopTarget = function webEmbedNoopLoggerScope() {};
  const proxy: unknown = new Proxy(noopTarget, {
    get(_target, prop) {
      if (prop === 'then') {
        return undefined;
      }
      if (prop === Symbol.toStringTag) {
        return 'WebEmbedNoopLoggerScope';
      }
      return proxy;
    },
    apply() {
      return undefined;
    },
  });
  return proxy;
}

const noopScopeProxy = createNoopScopeProxy();
const scopeCache = new Map<PropertyKey, unknown>();

const defaultLogger = new Proxy(
  {
    getScope<K extends ILoggerScopeKey>(key: K): ILoggerScopeMap[K] {
      const existing = scopeCache.get(key);
      if (existing) {
        return existing as ILoggerScopeMap[K];
      }
      const factory = webEmbedScopeFactories[key];
      const instance = factory ? factory() : noopScopeProxy;
      scopeCache.set(key, instance);
      return instance as ILoggerScopeMap[K];
    },
  },
  {
    get(target, prop, receiver): unknown {
      if (prop === 'then') {
        return undefined;
      }
      if (prop in target) {
        return Reflect.get(target, prop, receiver) as unknown;
      }
      if (typeof prop === 'string') {
        return target.getScope(prop as ILoggerScopeKey);
      }
      return noopScopeProxy;
    },
  },
) as unknown as IDefaultLogger;

appGlobals.$defaultLogger = defaultLogger;

const webEmbedScopeKeys = Object.keys(
  webEmbedScopeFactories,
) as ILoggerScopeKey[];

export function getWebEmbedLoggerScopeKeys(): ILoggerScopeKey[] {
  return [...webEmbedScopeKeys];
}

export { defaultLogger };
export type { IDefaultLogger };
/* eslint-enable @typescript-eslint/no-var-requires */
