const mockPerpConstructor = jest.fn();
const mockGetPerpData = jest.fn(async () => ({ tradingUniverse: [] }));
let mockPerpModuleLoadCount = 0;
const mockCustomTokensConstructor = jest.fn();
let mockCustomTokensModuleLoadCount = 0;
const mockAppStatusConstructor = jest.fn();
const mockAppStatusStorageGetItem = jest.fn(async (key: string) => key);
const mockAppStatusGetRawData = jest.fn(async () => ({ ready: true }));
let mockAppStatusModuleLoadCount = 0;
const mockCloudIssuesConstructor = jest.fn();
const mockGetCloudIssues = jest.fn(async () => null);
let mockCloudIssuesModuleLoadCount = 0;

jest.mock('../entity/SimpleDbEntityCloudSyncAccountIssues', () => {
  mockCloudIssuesModuleLoadCount += 1;
  return {
    SimpleDbEntityCloudSyncAccountIssues: jest.fn().mockImplementation(() => {
      mockCloudIssuesConstructor();
      return { getRawData: mockGetCloudIssues };
    }),
  };
});

jest.mock('../entity/SimpleDbEntityPerp', () => {
  mockPerpModuleLoadCount += 1;
  return {
    SimpleDbEntityPerp: jest.fn().mockImplementation(() => {
      mockPerpConstructor();
      return {
        getPerpData: mockGetPerpData,
      };
    }),
  };
});

jest.mock('../entity/SimpleDbEntityCustomTokens', () => {
  mockCustomTokensModuleLoadCount += 1;
  return {
    SimpleDbEntityCustomTokens: jest.fn().mockImplementation(() => {
      mockCustomTokensConstructor();
      return {};
    }),
  };
});

jest.mock('../entity/SimpleDbEntityAppStatus', () => {
  mockAppStatusModuleLoadCount += 1;
  return {
    SimpleDbEntityAppStatus: jest.fn().mockImplementation(() => {
      mockAppStatusConstructor();
      return {
        appStorage: {
          getItem: mockAppStatusStorageGetItem,
        },
        getRawData: mockAppStatusGetRawData,
      };
    }),
  };
});

describe('SimpleDb lazy entities', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.clearAllMocks();
    mockPerpModuleLoadCount = 0;
    mockCustomTokensModuleLoadCount = 0;
    mockAppStatusModuleLoadCount = 0;
    mockCloudIssuesModuleLoadCount = 0;
  });

  test('keeps the perp API stable and loads one entity on concurrent use', async () => {
    const { SimpleDb } = await import('./SimpleDb');
    const simpleDb = new SimpleDb();

    const perp = simpleDb.perp;
    expect(simpleDb.perp).toBe(perp);
    expect(mockPerpModuleLoadCount).toBe(0);
    expect(mockPerpConstructor).not.toHaveBeenCalled();

    const [firstResult, secondResult] = await Promise.all([
      perp.getPerpData(),
      perp.getPerpData(),
    ]);

    expect(firstResult).toEqual({ tradingUniverse: [] });
    expect(secondResult).toEqual({ tradingUniverse: [] });
    expect(mockPerpModuleLoadCount).toBe(1);
    expect(mockPerpConstructor).toHaveBeenCalledTimes(1);
    expect(mockGetPerpData).toHaveBeenCalledTimes(2);
  });

  test('creates stable non-promise facades for every entity without loading them', async () => {
    const { SimpleDb } = await import('./SimpleDb');
    const simpleDb = new SimpleDb();
    const entityNames = Object.entries(
      Object.getOwnPropertyDescriptors(SimpleDb.prototype),
    )
      .filter(([, descriptor]) => typeof descriptor.get === 'function')
      .map(([name]) => name);

    expect(entityNames).toHaveLength(84);
    expect(entityNames).toContain('cloudSyncAccountIssues');
    expect(entityNames).toContain('swapTwapOrders');
    entityNames.forEach((entityName) => {
      const first = Reflect.get(simpleDb, entityName) as Record<
        PropertyKey,
        unknown
      >;
      expect(Reflect.get(simpleDb, entityName)).toBe(first);
      expect(first.then).toBeUndefined();
    });
    expect(mockPerpModuleLoadCount).toBe(0);
    expect(mockPerpConstructor).not.toHaveBeenCalled();
  });

  test('loads Cloud account issues only on use and shares the lazy instance', async () => {
    const { SimpleDb } = await import('./SimpleDb');
    const simpleDb = new SimpleDb();
    const issues = simpleDb.cloudSyncAccountIssues;
    expect(simpleDb.cloudSyncAccountIssues).toBe(issues);
    expect(mockCloudIssuesModuleLoadCount).toBe(0);
    expect(mockCloudIssuesConstructor).not.toHaveBeenCalled();
    await Promise.all([issues.getRawData(), issues.getRawData()]);
    expect(mockCloudIssuesModuleLoadCount).toBe(1);
    expect(mockCloudIssuesConstructor).toHaveBeenCalledTimes(1);
    expect(mockGetCloudIssues).toHaveBeenCalledTimes(2);
  });

  test('keeps legacy synchronous helpers on the facade without loading an entity', async () => {
    const { SimpleDb } = await import('./SimpleDb');
    const simpleDb = new SimpleDb();

    expect(
      simpleDb.customTokens.getXpubOrAddressFromAccountKey(
        'evm--1__account:0x1234',
      ),
    ).toBe('0x1234');
    expect(mockCustomTokensModuleLoadCount).toBe(0);
    expect(mockCustomTokensConstructor).not.toHaveBeenCalled();

    expect(simpleDb.appStatus.entityKey).toBe('simple_db_v5:appStatus');
    const entityStorage = simpleDb.appStatus.appStorage;
    expect(Reflect.get(entityStorage, 'flushGetRequests')).toBeUndefined();
    expect(mockAppStatusModuleLoadCount).toBe(0);
    expect(mockAppStatusConstructor).not.toHaveBeenCalled();

    const [storedKey, rawData] = await Promise.all([
      entityStorage.getItem(simpleDb.appStatus.entityKey),
      simpleDb.appStatus.getRawData(),
    ]);

    expect(storedKey).toBe('simple_db_v5:appStatus');
    expect(rawData).toEqual({ ready: true });
    expect(mockAppStatusModuleLoadCount).toBe(1);
    expect(mockAppStatusConstructor).toHaveBeenCalledTimes(1);
    expect(
      mockAppStatusStorageGetItem.mock.invocationCallOrder[0],
    ).toBeLessThan(mockAppStatusGetRawData.mock.invocationCallOrder[0]);
  });

  test('keeps the custom-token compatibility helper local on the UI proxy', async () => {
    const { SimpleDbProxy } = await import('./SimpleDbProxy');
    const callBackground = jest.fn(async () => undefined);
    const simpleDbProxy = new SimpleDbProxy({
      callBackground,
    } as unknown as ConstructorParameters<typeof SimpleDbProxy>[0]);

    expect(
      simpleDbProxy.customTokens.getXpubOrAddressFromAccountKey(
        'evm--1__account:0x1234',
      ),
    ).toBe('0x1234');
    expect(callBackground).not.toHaveBeenCalled();

    await simpleDbProxy.customTokens.getRawData();
    expect(callBackground).toHaveBeenCalledWith(
      'simpleDb@customTokens.getRawData',
    );
  });

  test('exposes inherited clearRawData on both RPC paths and keeps its hook private', async () => {
    const { createLazyServiceProxy, getLocalBackgroundServiceMethod } =
      await import('../../../apis/lazyServiceProxy');
    const { SimpleDbEntityBrowserTabs } =
      await import('../entity/SimpleDbEntityBrowserTabs');
    const storage = {
      getItem: jest.fn(async () => null),
      setItem: jest.fn(async () => undefined),
      removeItem: jest.fn(async () => undefined),
    };
    const realEntity = new SimpleDbEntityBrowserTabs(storage);
    const tabs = createLazyServiceProxy({
      serviceName: 'browserTabs',
      loader: async () => realEntity,
    });
    const resolveLocal = (methodName: string) =>
      getLocalBackgroundServiceMethod({
        serviceApi: tabs,
        methodName,
        backgroundMethodName: `INTERNAL_${methodName}`,
      });
    await expect(resolveLocal('clearRawData')?.()).resolves.toBeUndefined();
    const remoteClear = Reflect.get(
      tabs,
      'INTERNAL_clearRawData',
    ) as () => Promise<void>;
    await expect(remoteClear()).resolves.toBeUndefined();
    await expect(resolveLocal('onClearRawDataLocked')?.()).rejects.toThrow(
      'Background method not support',
    );
    const remoteHook = Reflect.get(
      tabs,
      'INTERNAL_onClearRawDataLocked',
    ) as () => Promise<void>;
    await expect(remoteHook()).rejects.toThrow('Background method not support');
    expect(
      Reflect.get(realEntity, 'INTERNAL_onClearRawDataLocked'),
    ).toBeUndefined();
    expect(storage.removeItem).toHaveBeenCalledTimes(2);
  });
});
