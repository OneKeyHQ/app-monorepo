/* eslint-disable import/first */

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('react-native-webview-cleaner', () => ({
  __esModule: true,
  default: {
    clearAll: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/utils/imageUtils', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/shared/src/utils/swrCacheUtils', () => ({
  prefixOf: jest.fn((namespace: string) => `${namespace}:`),
  swrCacheNamespaces: {
    discoveryHomeBookmarks: 'disHomeBookmarks',
  },
  swrCacheUtils: {
    removeByPrefix: jest.fn(),
    flushNow: jest.fn(),
  },
}));

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { swrCacheUtils } from '@onekeyhq/shared/src/utils/swrCacheUtils';

import ServiceDiscovery from './ServiceDiscovery';

describe('ServiceDiscovery', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reports more history only when there are entries past the loaded page', async () => {
    const entries = Array.from({ length: 50 }, (_, index) => ({
      id: `history-${index}`,
      url: `https://example.com/${index}`,
      title: `Entry ${index}`,
      logo: 'data:image/png;base64,abc',
      createdAt: index,
    }));
    const service = {
      backgroundApi: {
        simpleDb: {
          browserHistory: {
            getPage: jest.fn(
              ({ limit, offset = 0 }: { limit: number; offset?: number }) =>
                Promise.resolve({
                  data: entries.slice(offset, offset + limit),
                  total: entries.length,
                }),
            ),
          },
        },
      },
    } as unknown as ServiceDiscovery;

    await expect(
      ServiceDiscovery.prototype.fetchHistoryData.call(service, 1),
    ).resolves.toEqual({ data: entries.slice(0, 25), hasMore: true });
    await expect(
      ServiceDiscovery.prototype.fetchHistoryData.call(service, 2),
    ).resolves.toEqual({ data: entries, hasMore: false });
  });

  it('uses browserHistory.search instead of getRawData when keyword is given and preserves Fuse highlights', async () => {
    const candidates = [
      {
        id: 'history-1',
        url: 'https://app.uniswap.org',
        title: 'Uniswap Interface',
        logo: 'https://app.uniswap.org/favicon.ico',
        createdAt: 200,
      },
    ];
    const search = jest.fn().mockResolvedValue(candidates);
    const getRawData = jest.fn();
    const service = {
      backgroundApi: {
        simpleDb: {
          browserHistory: {
            search,
            getRawData,
          },
        },
      },
    } as unknown as ServiceDiscovery;

    const result = await ServiceDiscovery.prototype.getHistoryData.call(
      service,
      {
        keyword: 'uniswap',
        sliceCount: 200,
        generateIcon: false,
      },
    );

    expect(search).toHaveBeenCalledWith({ keyword: 'uniswap', limit: 200 });
    expect(getRawData).not.toHaveBeenCalled();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('history-1');
    expect(result[0].titleMatch?.key).toBe('title');
    expect(result[0].urlMatch?.key).toBe('url');
  });

  it('uses getPage instead of getRawData in getHistoryData when no keyword is given', async () => {
    const entries = [
      {
        id: 'history-1',
        url: 'https://example.com/1',
        title: 'Entry 1',
        logo: 'https://example.com/1.png',
        createdAt: 100,
      },
    ];
    const getPage = jest.fn().mockResolvedValue({ data: entries, total: 50 });
    const getRawData = jest.fn();
    const service = {
      backgroundApi: {
        simpleDb: {
          browserHistory: {
            getPage,
            getRawData,
          },
        },
      },
    } as unknown as ServiceDiscovery;

    const result = await ServiceDiscovery.prototype.getHistoryData.call(
      service,
      {
        sliceCount: 6,
        generateIcon: false,
      },
    );

    expect(result).toEqual(entries);
    expect(getPage).toHaveBeenCalledWith({ limit: 6, offset: 0 });
    expect(getRawData).not.toHaveBeenCalled();
  });

  it('drops stored bookmark logos when icons are disabled', async () => {
    const buildWebsiteIconUrl = jest.fn();
    const service = {
      backgroundApi: {
        simpleDb: {
          browserBookmarks: {
            getRawData: jest.fn().mockResolvedValue({
              data: [
                {
                  title: 'OneKey',
                  url: 'https://onekey.so',
                  logo: 'data:image/png;base64,abc',
                  sortIndex: 0,
                },
              ],
            }),
          },
        },
      },
      buildWebsiteIconUrl,
    } as unknown as ServiceDiscovery;

    const result = await ServiceDiscovery.prototype.getBookmarkData.call(
      service,
      {
        generateIcon: false,
      },
    );

    expect(result).toEqual([
      {
        title: 'OneKey',
        url: 'https://onekey.so',
        logo: undefined,
        sortIndex: 0,
      },
    ]);
    expect(buildWebsiteIconUrl).not.toHaveBeenCalled();
  });

  it('announces a bookmark write without touching the store', async () => {
    const emitSpy = jest.spyOn(appEventBus, 'emit');
    const addAndUpdateSyncItems = jest.fn(
      async ({ fn }: { fn: () => Promise<void> }) => {
        await fn();
      },
    );
    const saveBookmarks = jest.fn().mockResolvedValue(undefined);
    const addChangeHistory = jest.fn().mockResolvedValue(undefined);
    const service = Object.assign(Object.create(ServiceDiscovery.prototype), {
      backgroundApi: {
        localDb: {
          addAndUpdateSyncItems,
        },
        servicePrimeCloudSync: {
          syncManagers: {},
        },
        simpleDb: {
          browserBookmarks: {
            getRawData: jest.fn().mockResolvedValue({ data: [] }),
            saveBookmarks,
          },
          changeHistory: {
            addChangeHistory,
          },
        },
      },
    }) as ServiceDiscovery;

    await ServiceDiscovery.prototype.setBrowserBookmarks.call(service, {
      bookmarks: [
        {
          title: 'OneKey',
          url: 'https://onekey.so',
          logo: undefined,
          sortIndex: undefined,
        },
      ],
      skipSaveLocalSyncItem: true,
      skipEventEmit: true,
    });

    expect(saveBookmarks).toHaveBeenCalledTimes(1);
    expect(addAndUpdateSyncItems).toHaveBeenCalledWith(
      expect.objectContaining({ items: [] }),
    );
    // The namespace is dropped by the UI runtime on this event; bg owns none
    // of these entries and no longer touches the store.
    expect(swrCacheUtils.removeByPrefix).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.InvalidateDiscoveryHomeBookmarksPrefetch,
      undefined,
    );
    expect(emitSpy).not.toHaveBeenCalledWith(
      EAppEventBusNames.RefreshBookmarkList,
      undefined,
    );
  });

  it('announces a discovery data wipe without touching the store', async () => {
    const emitSpy = jest.spyOn(appEventBus, 'emit');
    const clearRawData = jest.fn().mockResolvedValue(undefined);
    const service = Object.assign(Object.create(ServiceDiscovery.prototype), {
      backgroundApi: {
        simpleDb: {
          browserTabs: {
            clearRawData,
          },
          browserBookmarks: {
            clearRawData,
          },
          browserHistory: {
            clearRawData,
          },
          dappConnection: {
            clearRawData,
          },
          browserRiskWhiteList: {
            clearRawData,
          },
        },
      },
      _isUrlExistInRiskWhiteList: {
        clear: jest.fn(),
      },
    }) as ServiceDiscovery;

    await ServiceDiscovery.prototype.clearDiscoveryPageData.call(service);

    expect(clearRawData).toHaveBeenCalledTimes(5);
    expect(swrCacheUtils.removeByPrefix).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.RefreshBookmarkList,
      undefined,
    );
  });
});

// Public test vectors: the BIP39 reference phrase and secp256k1 private key 1.
const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_HEX_KEY = `0x${'0'.repeat(63)}1`;

describe('ServiceDiscovery dApp search', () => {
  const searchDApp = (keyword: string, getClient: jest.Mock) =>
    ServiceDiscovery.prototype.searchDApp.call(
      { getClient } as unknown as ServiceDiscovery,
      keyword,
    );

  it.each([
    ['recovery phrase', TEST_MNEMONIC],
    ['private key', TEST_HEX_KEY],
  ])('does not send a %s', async (_, keyword) => {
    const getClient = jest.fn();
    await expect(searchDApp(keyword, getClient)).resolves.toEqual([]);
    expect(getClient).not.toHaveBeenCalled();
  });

  it('sends an ordinary keyword', async () => {
    const dapps = [{ dappId: 'uniswap' }];
    const get = jest.fn().mockResolvedValue({ data: { data: dapps } });
    const getClient = jest.fn().mockResolvedValue({ get });
    await expect(searchDApp('uniswap', getClient)).resolves.toBe(dapps);
    expect(get).toHaveBeenCalledWith('/utility/v1/discover/dapp/search', {
      params: { keyword: 'uniswap' },
    });
  });
});

describe('ServiceDiscovery browser web search check', () => {
  const isWalletSecretSearchInput = (input: string) =>
    ServiceDiscovery.prototype.isWalletSecretSearchInput.call(
      {} as unknown as ServiceDiscovery,
      input,
    );

  it.each([
    ['recovery phrase', TEST_MNEMONIC],
    ['private key', TEST_HEX_KEY],
  ])('reports a %s', async (_, input) => {
    await expect(isWalletSecretSearchInput(input)).resolves.toBe(true);
  });

  it('passes ordinary search text', async () => {
    await expect(isWalletSecretSearchInput('how to stake eth')).resolves.toBe(
      false,
    );
  });
});
