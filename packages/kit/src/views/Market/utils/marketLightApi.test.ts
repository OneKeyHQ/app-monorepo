import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import type { IMarketTokenListResponse } from '@onekeyhq/shared/types/marketV2';

import {
  fetchMarketAssetListLight,
  fetchMarketBasicConfigLight,
  fetchMarketTokenListBatchLight,
  fetchMarketTokenListLight,
} from './marketLightApi';

let mockTimeZone = 'Asia/Shanghai';
jest.mock('@onekeyhq/shared/src/utils/timeZoneUtils', () => ({
  getDeviceTimeZone: () => mockTimeZone,
}));

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockFetchBootstrapSeed = jest.fn<
  Promise<IMarketTokenListResponse & { __fromSeed: true }>,
  []
>();

jest.mock('./marketHomeTokenListSeed', () => ({
  fetchMarketHomeTokenListSeed: () => mockFetchBootstrapSeed(),
  shouldUseMarketHomeTokenListBootstrapSeed: () => true,
  preloadMarketHomeTokenListSeed: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/config/endpointsMap', () => ({
  getEndpointByServiceName: jest.fn(() => 'https://utility.example.com'),
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: {
      locale: 'zh-CN',
    },
  },
}));

jest.mock('@onekeyhq/shared/src/locale/getDefaultLocale', () => ({
  getDefaultLocale: jest.fn(() => 'fr-FR'),
}));

let mockSettingsLocale = 'zh-CN';

jest.mock('@onekeyhq/shared/src/request/requestHelper', () => ({
  __esModule: true,
  default: {
    getSettingsPersistAtom: async () => ({ locale: mockSettingsLocale }),
  },
}));

jest.mock('./marketPerf', () => ({
  markMarketPerf: jest.fn(),
}));

describe('marketLightApi', () => {
  beforeEach(() => {
    mockTimeZone = 'Asia/Shanghai';
    jest.clearAllMocks();
    jest.mocked(appApiClient.getClient).mockResolvedValue({
      get: mockGet,
      post: mockPost,
    } as unknown as Awaited<ReturnType<typeof appApiClient.getClient>>);
  });

  it('uses bootstrap rows for the default trending query while refreshing remotely', async () => {
    const seed: IMarketTokenListResponse & { __fromSeed: true } = {
      list: [{ address: '', name: 'Seed Token', symbol: 'SEED', decimals: 8 }],
      total: 20,
      __fromSeed: true,
    };
    mockFetchBootstrapSeed.mockResolvedValueOnce(seed);
    mockGet.mockReturnValueOnce(new Promise(() => undefined));

    await expect(
      fetchMarketTokenListLight({
        networkId: '',
        type: 'trending',
        timeFrame: '2',
        minLiquidity: 5000,
      }),
    ).resolves.toEqual(seed);

    expect(mockFetchBootstrapSeed).toHaveBeenCalledTimes(1);
  });

  it.each([
    { sortBy: 'v24hUSD', sortType: 'desc' as const },
    { sortBy: 'marketCap', sortType: 'desc' as const },
    { page: 2 },
    { timeFrame: '4' },
    { networkId: 'evm--1' },
  ])(
    'does not substitute default-order seed rows into a different query: %j',
    async (query) => {
      const remote: IMarketTokenListResponse = { list: [], total: 0 };
      mockGet.mockResolvedValueOnce({ data: { data: remote } });

      await expect(
        fetchMarketTokenListLight({
          networkId: '',
          type: 'trending',
          timeFrame: '2',
          minLiquidity: 5000,
          ...query,
        }),
      ).resolves.toEqual(remote);

      expect(mockFetchBootstrapSeed).not.toHaveBeenCalled();
    },
  );

  it('fetches Top Coins without the background API', async () => {
    const data = { list: [], total: 0 };
    mockGet.mockResolvedValueOnce({ data: { data } });

    await expect(
      fetchMarketAssetListLight({
        currency: 'usd',
        limit: 100,
        page: 1,
        type: 'top_coins_test',
      }),
    ).resolves.toBe(data);

    expect(mockGet).toHaveBeenCalledWith('/utility/v1/market/asset/list', {
      params: {
        currency: 'usd',
        limit: 100,
        page: 1,
        type: 'top_coins_test',
      },
    });
  });

  it('keeps a separate Top Coins cache entry per sub-category type', async () => {
    const chains = { list: [], total: 15 };
    const defi = { list: [], total: 7 };
    mockGet
      .mockResolvedValueOnce({ data: { data: chains } })
      .mockResolvedValueOnce({ data: { data: defi } });

    await expect(
      fetchMarketAssetListLight({ type: 'chains_cache_test' }),
    ).resolves.toBe(chains);
    await expect(
      fetchMarketAssetListLight({ type: 'defi_cache_test' }),
    ).resolves.toBe(defi);
    await expect(
      fetchMarketAssetListLight({
        currency: 'usd',
        limit: 100,
        page: 1,
        type: 'chains_cache_test',
      }),
    ).resolves.toBe(chains);

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet).toHaveBeenLastCalledWith('/utility/v1/market/asset/list', {
      params: {
        currency: 'usd',
        limit: 100,
        page: 1,
        type: 'defi_cache_test',
      },
    });
  });

  it('fetches a watchlist batch without the background API', async () => {
    const data = { list: [] };
    const tokenAddressList = [
      {
        chainId: 'evm--1',
        contractAddress: '0xtoken-test',
        isNative: false,
      },
    ];
    mockPost.mockResolvedValueOnce({ data: { data } });

    await expect(
      fetchMarketTokenListBatchLight({ tokenAddressList }),
    ).resolves.toEqual(data);

    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v2/market/token/list/batch',
      {
        tokenAddressList,
        currency: 'usd',
      },
      {
        headers: {
          'x-onekey-request-currency': 'usd',
          'x-onekey-request-locale': 'zh-cn',
        },
      },
    );
  });

  it('caches successful batch rows individually and retries missing rows', async () => {
    const firstToken = {
      chainId: 'evm--cache-test',
      contractAddress: '0xfirst-cache-test',
      isNative: false,
    };
    const secondToken = {
      chainId: 'evm--cache-test',
      contractAddress: '0xsecond-cache-test',
      isNative: false,
    };
    const firstItem = {
      address: firstToken.contractAddress,
      networkId: firstToken.chainId,
      isNative: false,
      symbol: 'FIRST',
    };
    const secondItem = {
      address: secondToken.contractAddress,
      networkId: secondToken.chainId,
      isNative: false,
      symbol: 'SECOND',
    };
    mockPost
      .mockResolvedValueOnce({ data: { data: { list: [secondItem] } } })
      .mockResolvedValueOnce({ data: { data: { list: [firstItem] } } });

    const partialResult = await fetchMarketTokenListBatchLight({
      tokenAddressList: [firstToken, secondToken],
    });
    expect(partialResult.list).toHaveLength(2);
    expect(partialResult.list[0]).toBeUndefined();
    expect(partialResult.list[1]).toEqual(secondItem);
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [firstToken, secondToken],
      }),
    ).resolves.toEqual({ list: [firstItem, secondItem] });
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [secondToken, firstToken],
      }),
    ).resolves.toEqual({ list: [secondItem, firstItem] });

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost.mock.calls[1]?.[1]).toEqual({
      tokenAddressList: [firstToken],
      currency: 'usd',
    });
  });

  it('includes the normalized locale in each token cache key', async () => {
    const token = {
      chainId: 'evm--locale-cache-test',
      contractAddress: '0xlocale-cache-test',
      isNative: false,
    };
    const zhItem = {
      address: token.contractAddress,
      networkId: token.chainId,
      isNative: false,
      symbol: 'ZH',
    };
    const enItem = {
      address: token.contractAddress,
      networkId: token.chainId,
      isNative: false,
      symbol: 'EN',
    };
    mockPost
      .mockResolvedValueOnce({ data: { data: { list: [zhItem] } } })
      .mockResolvedValueOnce({ data: { data: { list: [enItem] } } });

    await fetchMarketTokenListBatchLight({
      tokenAddressList: [token],
      requestLocale: 'zh-CN',
    });
    await expect(
      fetchMarketTokenListBatchLight({ tokenAddressList: [token] }),
    ).resolves.toEqual({ list: [zhItem] });
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [token],
        requestLocale: 'en-US',
      }),
    ).resolves.toEqual({ list: [enItem] });

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost.mock.calls[1]?.[2]).toEqual({
      headers: {
        'x-onekey-request-currency': 'usd',
        'x-onekey-request-locale': 'en-us',
      },
    });
  });

  it('resolves the system locale before sending and caching a batch', async () => {
    const token = {
      chainId: 'evm--system-locale-cache-test',
      contractAddress: '0xsystem-locale-cache-test',
      isNative: false,
    };
    const item = {
      address: token.contractAddress,
      networkId: token.chainId,
      isNative: false,
      symbol: 'SYSTEM_LOCALE',
    };
    mockPost.mockResolvedValueOnce({ data: { data: { list: [item] } } });

    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [token],
        requestLocale: 'system',
      }),
    ).resolves.toEqual({ list: [item] });
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [token],
        requestLocale: 'fr-FR',
      }),
    ).resolves.toEqual({ list: [item] });

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost.mock.calls[0]?.[2]).toEqual({
      headers: {
        'x-onekey-request-currency': 'usd',
        'x-onekey-request-locale': 'fr-fr',
      },
    });
  });

  it('matches a native response without network identity to its unique request', async () => {
    const token = {
      chainId: 'evm--native-cache-test',
      contractAddress: '0xnative',
      isNative: true,
    };
    const item = {
      address: token.contractAddress,
      name: 'Native Token',
      symbol: 'NATIVE',
      decimals: 18,
    };
    mockPost.mockResolvedValueOnce({ data: { data: { list: [item] } } });

    await expect(
      fetchMarketTokenListBatchLight({ tokenAddressList: [token] }),
    ).resolves.toEqual({
      list: [{ ...item, isNative: true, networkId: token.chainId }],
    });
    await expect(
      fetchMarketTokenListBatchLight({ tokenAddressList: [token] }),
    ).resolves.toEqual({
      list: [{ ...item, isNative: true, networkId: token.chainId }],
    });

    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('pairs multiple anonymous native rows by preserved API order', async () => {
    const firstToken = {
      chainId: 'evm--first-native-cache-test',
      contractAddress: '',
      isNative: true,
    };
    const secondToken = {
      chainId: 'sol--second-native-cache-test',
      contractAddress: '',
      isNative: true,
    };
    const firstItem = {
      address: '',
      name: 'First Native Token',
      symbol: 'FIRST',
      decimals: 18,
    };
    const secondItem = {
      address: '',
      name: 'Second Native Token',
      symbol: 'SECOND',
      decimals: 9,
    };
    mockPost.mockResolvedValueOnce({
      data: { data: { list: [firstItem, secondItem] } },
    });

    const firstNormalizedItem = {
      ...firstItem,
      isNative: true,
      networkId: firstToken.chainId,
    };
    const secondNormalizedItem = {
      ...secondItem,
      isNative: true,
      networkId: secondToken.chainId,
    };
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [firstToken, secondToken],
      }),
    ).resolves.toEqual({ list: [firstNormalizedItem, secondNormalizedItem] });
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [secondToken, firstToken],
      }),
    ).resolves.toEqual({ list: [secondNormalizedItem, firstNormalizedItem] });

    expect(mockPost).toHaveBeenCalledTimes(1);
  });

  it('does not cache incomplete anonymous native rows by response index', async () => {
    const firstNativeToken = {
      chainId: 'evm--first-incomplete-native-test',
      contractAddress: '',
      isNative: true,
    };
    const spotToken = {
      chainId: 'evm--incomplete-native-test',
      contractAddress: '0xspot-incomplete-native-test',
      isNative: false,
    };
    const secondNativeToken = {
      chainId: 'sol--second-incomplete-native-test',
      contractAddress: '',
      isNative: true,
    };
    const spotItem = {
      address: spotToken.contractAddress,
      networkId: spotToken.chainId,
      isNative: false,
      symbol: 'SPOT',
    };
    const firstNativeItem = {
      address: '',
      symbol: 'FIRST_NATIVE',
    };
    const secondNativeItem = {
      address: '',
      symbol: 'SECOND_NATIVE',
    };
    mockPost
      .mockResolvedValueOnce({
        data: { data: { list: [spotItem, secondNativeItem] } },
      })
      .mockResolvedValueOnce({
        data: { data: { list: [firstNativeItem, secondNativeItem] } },
      });
    const consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const partialResult = await fetchMarketTokenListBatchLight({
      tokenAddressList: [firstNativeToken, spotToken, secondNativeToken],
    });
    expect(partialResult.list).toHaveLength(2);
    expect(partialResult.list[0]).toBeUndefined();
    expect(partialResult.list[1]).toEqual(spotItem);
    expect(partialResult.list[2]).toBeUndefined();

    const firstNormalizedItem = {
      ...firstNativeItem,
      isNative: true,
      networkId: firstNativeToken.chainId,
    };
    const secondNormalizedItem = {
      ...secondNativeItem,
      isNative: true,
      networkId: secondNativeToken.chainId,
    };
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [firstNativeToken, secondNativeToken],
      }),
    ).resolves.toEqual({ list: [firstNormalizedItem, secondNormalizedItem] });
    await expect(
      fetchMarketTokenListBatchLight({
        tokenAddressList: [secondNativeToken, firstNativeToken],
      }),
    ).resolves.toEqual({ list: [secondNormalizedItem, firstNormalizedItem] });

    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost.mock.calls[1]?.[1]).toEqual({
      tokenAddressList: [firstNativeToken, secondNativeToken],
      currency: 'usd',
    });
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      '[marketLightApi] fetchMarketTokenListBatchLight: ambiguous anonymous native response rows',
      { requestCount: 2, responseCount: 1 },
    );
    consoleErrorSpy.mockRestore();
  });

  it('does not let an older response overwrite a newer batch cache entry', async () => {
    const token = {
      chainId: 'evm--concurrent-cache-test',
      contractAddress: '0xconcurrent-cache-test',
      isNative: false,
    };
    const olderItem = {
      address: token.contractAddress,
      networkId: token.chainId,
      isNative: false,
      symbol: 'OLDER',
    };
    const newerItem = {
      ...olderItem,
      symbol: 'NEWER',
    };
    let resolveOlderRequest:
      | ((value: { data: { data: { list: (typeof olderItem)[] } } }) => void)
      | undefined;
    const olderRequest = new Promise<{
      data: { data: { list: (typeof olderItem)[] } };
    }>((resolve) => {
      resolveOlderRequest = resolve;
    });
    mockPost
      .mockImplementationOnce(() => olderRequest)
      .mockResolvedValueOnce({ data: { data: { list: [newerItem] } } });

    const olderResultPromise = fetchMarketTokenListBatchLight({
      tokenAddressList: [token],
      skipCache: true,
    });
    const newerResultPromise = fetchMarketTokenListBatchLight({
      tokenAddressList: [token],
      skipCache: true,
    });

    await expect(newerResultPromise).resolves.toEqual({ list: [newerItem] });
    resolveOlderRequest?.({ data: { data: { list: [olderItem] } } });
    await expect(olderResultPromise).resolves.toEqual({ list: [newerItem] });
    await expect(
      fetchMarketTokenListBatchLight({ tokenAddressList: [token] }),
    ).resolves.toEqual({ list: [newerItem] });

    expect(mockPost).toHaveBeenCalledTimes(2);
  });

  it('does not reuse an offline basic-config failure on the next request', async () => {
    mockGet.mockRejectedValueOnce(new Error('offline'));
    await expect(fetchMarketBasicConfigLight()).rejects.toThrow('offline');
    expect(mockGet).toHaveBeenCalledTimes(1);

    const response = {
      code: 0,
      message: 'OK',
      data: {
        spotCategories: [
          { type: 'trending', name: 'Trending' },
          { type: 'stocks', name: 'Stocks' },
          { type: 'robinhood_meme', name: 'Robinhood' },
        ],
      },
    };
    mockGet.mockResolvedValueOnce({ data: response });
    await expect(fetchMarketBasicConfigLight()).resolves.toEqual(response);
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet).toHaveBeenLastCalledWith(
      '/utility/v2/market/basic-config',
      {
        params: {
          configVersion: 2,
          timeZone: expect.any(String),
        },
        headers: { 'x-onekey-request-locale': 'zh-cn' },
      },
    );
  });

  it('keeps the legacy market config available until timeZone is supported', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(100_000);
    const response = {
      code: 0,
      message: 'OK',
      data: {
        networkList: [{ networkId: 'evm--1' }],
        stockTradingHours: { US: { validUntil: 3600 } },
      },
    };
    try {
      mockSettingsLocale = 'pl';
      mockGet
        .mockRejectedValueOnce(
          new OneKeyServerApiError({ code: 422, httpStatusCode: 200 }),
        )
        .mockResolvedValueOnce({ data: response });
      const results = await Promise.all([
        fetchMarketBasicConfigLight(),
        fetchMarketBasicConfigLight(),
      ]);
      for (const result of results) {
        expect(result.data.networkList).toEqual(response.data.networkList);
        expect(result.data.stockTradingHours).toBeUndefined();
      }
      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(mockGet).toHaveBeenNthCalledWith(
        1,
        '/utility/v2/market/basic-config',
        {
          params: { configVersion: 2, timeZone: 'Asia/Shanghai' },
          headers: { 'x-onekey-request-locale': 'pl' },
        },
      );
      expect(mockGet).toHaveBeenNthCalledWith(
        2,
        '/utility/v2/market/basic-config',
        {
          params: { configVersion: 2 },
          headers: { 'x-onekey-request-locale': 'pl' },
        },
      );

      clock.mockReturnValue(160_000);
      mockGet.mockResolvedValueOnce({ data: response });
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(response);
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(response);
      expect(mockGet).toHaveBeenCalledTimes(3);
    } finally {
      clock.mockRestore();
      mockSettingsLocale = 'zh-CN';
    }
  });

  it('refreshes at validUntil and shares the refresh across consumers', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(100_000);
    const response = (validUntil: number) => ({
      code: 0,
      message: 'OK',
      data: { stockTradingHours: { US: { validUntil } } },
    });
    try {
      mockSettingsLocale = 'de';
      mockGet.mockResolvedValueOnce({ data: response(101) });
      await fetchMarketBasicConfigLight();
      await fetchMarketBasicConfigLight();
      expect(mockGet).toHaveBeenCalledTimes(1);
      clock.mockReturnValue(101_000);
      mockGet.mockResolvedValueOnce({ data: response(200) });
      await expect(
        Promise.all([
          fetchMarketBasicConfigLight(),
          fetchMarketBasicConfigLight(),
        ]),
      ).resolves.toEqual([response(200), response(200)]);
      expect(mockGet).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
      mockSettingsLocale = 'zh-CN';
    }
  });

  it('does not retain a configuration without US hours during recovery', async () => {
    const missing = { code: 0, data: {} };
    const recovered = {
      code: 0,
      data: {
        stockTradingHours: { US: { validUntil: Date.now() / 1000 + 3600 } },
      },
    };
    try {
      mockSettingsLocale = 'nl';
      mockGet.mockResolvedValueOnce({ data: missing });
      await expect(
        Promise.all([
          fetchMarketBasicConfigLight(),
          fetchMarketBasicConfigLight(),
        ]),
      ).resolves.toEqual([missing, missing]);
      expect(mockGet).toHaveBeenCalledTimes(1);
      mockGet.mockResolvedValueOnce({ data: recovered });
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(recovered);
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(recovered);
      expect(mockGet).toHaveBeenCalledTimes(2);
    } finally {
      mockSettingsLocale = 'zh-CN';
    }
  });

  it('does not reuse descriptions generated for another device time zone', async () => {
    const hours = { US: { validUntil: Date.now() / 1000 + 3600 } };
    const shanghai = {
      code: 0,
      data: { marker: 'Shanghai', stockTradingHours: hours },
    };
    const utc = { code: 0, data: { marker: 'UTC', stockTradingHours: hours } };
    try {
      mockSettingsLocale = 'it';
      mockGet
        .mockResolvedValueOnce({ data: shanghai })
        .mockResolvedValueOnce({ data: utc });
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(shanghai);
      mockTimeZone = 'Etc/UTC';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(utc);
      mockTimeZone = 'Asia/Shanghai';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(shanghai);
      expect(mockGet).toHaveBeenCalledTimes(2);
      expect(mockGet.mock.calls[1]?.[1]?.params).toEqual({
        configVersion: 2,
        timeZone: 'Etc/UTC',
      });
    } finally {
      mockSettingsLocale = 'zh-CN';
      mockTimeZone = 'Asia/Shanghai';
    }
  });

  it('keys the basic config on the settings locale while appLocale lags behind', async () => {
    const intl = jest.requireMock<{
      appLocale: { intl: { locale: string } };
    }>('@onekeyhq/shared/src/locale/appLocale').appLocale.intl;
    const configFor = (name: string) => ({
      code: 0,
      message: 'OK',
      data: { spotCategories: [{ type: 'trending', name }] },
    });
    mockGet
      .mockResolvedValueOnce({ data: configFor('Trending') })
      .mockResolvedValueOnce({ data: configFor('トレンド') });

    // The module-level cache outlives each test, so use locales no other
    // test fetches the config with.
    try {
      mockSettingsLocale = 'en';
      intl.locale = 'en';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(
        configFor('Trending'),
      );
      // Settings switch first; appLocale updates after the messages load.
      mockSettingsLocale = 'ja-JP';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(
        configFor('トレンド'),
      );
    } finally {
      mockSettingsLocale = 'zh-CN';
      intl.locale = 'zh-CN';
    }

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet.mock.calls[0]?.[1]?.headers).toEqual({
      'x-onekey-request-locale': 'en',
    });
    expect(mockGet.mock.calls[1]?.[1]?.headers).toEqual({
      'x-onekey-request-locale': 'ja-jp',
    });
  });

  it('resolves the system locale before keying the basic config', async () => {
    const response = {
      code: 0,
      message: 'OK',
      data: {
        spotCategories: [{ type: 'trending', name: 'Tendance' }],
        stockTradingHours: { US: { validUntil: Date.now() / 1000 + 3600 } },
      },
    };
    mockGet.mockResolvedValueOnce({ data: response });

    try {
      mockSettingsLocale = 'system';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(response);
      mockSettingsLocale = 'fr-FR';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(response);
    } finally {
      mockSettingsLocale = 'zh-CN';
    }

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet.mock.calls[0]?.[1]?.headers).toEqual({
      'x-onekey-request-locale': 'fr-fr',
    });
  });

  it('keeps other cached locales when one locale fails', async () => {
    const response = {
      code: 0,
      message: 'OK',
      data: {
        spotCategories: [{ type: 'trending', name: 'Tendencias' }],
        stockTradingHours: { US: { validUntil: Date.now() / 1000 + 3600 } },
      },
    };
    mockGet
      .mockResolvedValueOnce({ data: response })
      .mockRejectedValueOnce(new Error('offline'));

    // Locales no other test fetches the config with keep the cache cold.
    try {
      mockSettingsLocale = 'es';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(response);
      mockSettingsLocale = 'ko-KR';
      await expect(fetchMarketBasicConfigLight()).rejects.toThrow('offline');
      mockSettingsLocale = 'es';
      await expect(fetchMarketBasicConfigLight()).resolves.toEqual(response);
    } finally {
      mockSettingsLocale = 'zh-CN';
    }

    expect(mockGet).toHaveBeenCalledTimes(2);
  });
});
