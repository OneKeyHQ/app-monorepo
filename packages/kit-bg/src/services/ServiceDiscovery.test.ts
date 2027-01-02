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
    const entries = Array.from({ length: 30 }, (_, index) => ({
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
            getRawData: jest.fn().mockResolvedValue({ data: entries }),
          },
        },
      },
    } as unknown as ServiceDiscovery;

    await expect(
      ServiceDiscovery.prototype.fetchHistoryData.call(service, 1),
    ).resolves.toEqual({ data: entries.slice(0, 15), hasMore: true });
    await expect(
      ServiceDiscovery.prototype.fetchHistoryData.call(service, 2),
    ).resolves.toEqual({ data: entries, hasMore: false });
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

// Public test vectors: a BIP39 reference phrase and private key 1.
const WORD_LIST_TEXT = `${'abandon '.repeat(11)}about`;
const HEX_32 = `0x${'0'.repeat(63)}1`;
// 64 bytes, like a transaction signature.
const BASE58_64_BYTES = '4'.repeat(87);

describe('ServiceDiscovery dApp search', () => {
  function search(keyword: string) {
    const get = jest.fn(async () => ({ data: { data: [] } }));
    const service = Object.assign(Object.create(ServiceDiscovery.prototype), {
      getClient: async () => ({ get }),
    }) as ServiceDiscovery;
    return { get, result: service.searchDApp(keyword) };
  }

  it.each([WORD_LIST_TEXT, HEX_32, BASE58_64_BYTES])(
    'requests nothing for %s',
    async (keyword) => {
      const { get, result } = search(keyword);
      await expect(result).resolves.toEqual([]);
      expect(get).not.toHaveBeenCalled();
    },
  );

  it('requests an ordinary keyword', async () => {
    const { get, result } = search('uniswap');
    await result;
    expect(get).toHaveBeenCalledWith('/utility/v1/discover/dapp/search', {
      params: { keyword: 'uniswap' },
    });
  });
});
