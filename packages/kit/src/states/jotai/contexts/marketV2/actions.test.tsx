/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  currencyPersistAtom,
  settingsPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { settingsAtomInitialValue } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import type {
  IMarketAssetDetailData,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';
import type { IMarketTokenDetailPreview } from '@onekeyhq/shared/types/marketV2';

import { useTokenDetailActions, useWatchListV2Actions } from './actions';
import {
  ProviderJotaiContextMarketV2,
  isNativeAtom,
  marketPerpsInfoStatusAtom,
  marketPerpsResolutionAtom,
  marketV2StorageReadyAtom,
  marketWatchListV2Atom,
  networkIdAtom,
  perpsInfoAtom,
  tokenAddressAtom,
  tokenDetailAtom,
  tokenDetailLoadingAtom,
  tokenDetailPreviewAtom,
  tokenDetailRequestIdAtom,
  tokenDetailWebsocketAtom,
  useTokenDetailAtom,
  useTokenDetailSymbolAtom,
} from './atoms';
import { useMarketAssetTokenDetailAction } from './marketAssetDetail';
import { marketTokenDetailSnapshotCache } from './marketSnapshotCaches';
import { MARKET_CHART_PRICE_STALE_MS } from './marketTokenDetailPrice';

const mockFetchMarketAssetDetail: jest.MockedFunction<
  (params: {
    assetId: string;
    variantId?: string;
    currency?: string;
  }) => Promise<IMarketAssetDetailData>
> = jest.fn();
const mockFetchMarketTokenDetailByTokenAddress: jest.MockedFunction<
  (tokenAddress: string, networkId: string) => Promise<unknown>
> = jest.fn();
const mockFetchTokenInfoOnly: jest.MockedFunction<
  (params: {
    networkId: string;
    tokenAddress: string;
  }) => Promise<{ info?: { decimals?: number } } | undefined>
> = jest.fn();
const mockGetMarketWatchListV2: jest.MockedFunction<
  () => Promise<{ data: IMarketWatchListItemV2[] }>
> = jest.fn();
const mockAddMarketWatchListV2: jest.MockedFunction<
  (params: unknown) => Promise<unknown>
> = jest.fn();
const mockRemoveMarketWatchListV2: jest.MockedFunction<
  (params: unknown) => Promise<unknown>
> = jest.fn();
const mockSyncToPerpsAtom: jest.MockedFunction<
  (params: unknown) => Promise<unknown>
> = jest.fn();
const mockRecordTaskCompleted: jest.MockedFunction<
  (taskType: unknown) => Promise<unknown>
> = jest.fn();
const mockResolveMarketPerpsInfoBySymbol: jest.MockedFunction<
  (params: { symbol: string }) => Promise<{ hlTicker: string } | undefined>
> = jest.fn();
const mockLogError = jest.fn();

beforeEach(() => {
  jest.spyOn(currencyPersistAtom, 'get').mockResolvedValue({
    currencyMap: {
      usd: {
        id: 'usd',
        name: 'US Dollar',
        unit: '$',
        value: '1',
        type: ['fiat'],
      },
      cny: {
        id: 'cny',
        name: 'Chinese Yuan',
        unit: '¥',
        value: '7.1',
        type: ['fiat'],
      },
    },
  });
  jest
    .spyOn(settingsPersistAtom, 'get')
    .mockResolvedValue(settingsAtomInitialValue);
});

afterEach(() => jest.restoreAllMocks());

function createDeferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
}

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      error: {
        log: (...args: unknown[]) => {
          mockLogError(...args);
        },
      },
    },
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      resolveMarketPerpsInfoBySymbol: (
        ...args: Parameters<typeof mockResolveMarketPerpsInfoBySymbol>
      ) => mockResolveMarketPerpsInfoBySymbol(...args),
    },
    serviceMarket: {
      fetchMarketAssetDetail: (
        ...args: Parameters<typeof mockFetchMarketAssetDetail>
      ) => mockFetchMarketAssetDetail(...args),
    },
    serviceMarketV2: {
      addMarketWatchListV2: (params: unknown) =>
        mockAddMarketWatchListV2(params),
      fetchMarketTokenDetailByTokenAddress: (
        ...args: Parameters<typeof mockFetchMarketTokenDetailByTokenAddress>
      ) => mockFetchMarketTokenDetailByTokenAddress(...args),
      getMarketWatchListV2: () => mockGetMarketWatchListV2(),
      removeMarketWatchListV2: (params: unknown) =>
        mockRemoveMarketWatchListV2(params),
      syncToPerpsAtom: (params: unknown) => mockSyncToPerpsAtom(params),
    },
    serviceRookieGuide: {
      recordTaskCompleted: (taskType: unknown) =>
        mockRecordTaskCompleted(taskType),
    },
    serviceToken: {
      fetchTokenInfoOnly: (
        ...args: Parameters<typeof mockFetchTokenInfoOnly>
      ) => mockFetchTokenInfoOnly(...args),
    },
  },
}));

const dogeAssetDetail: IMarketAssetDetailData = {
  about: '',
  asset: {
    assetId: 'doge',
    name: 'Dogecoin',
    symbol: 'DOGE',
    logoUrl: 'https://example.com/doge.png',
  },
  variants: [],
  selectedVariant: {
    variantId: 'doge-doge--0-1',
    networkId: 'doge--0',
    tokenAddress: '',
    networkName: 'Dogecoin',
    networkSymbol: 'DOGE',
    networkLogoUrl: 'https://example.com/doge-network.png',
    isNative: true,
    isDefault: true,
  },
  market: {
    price: '0.25',
    priceChange24h: '0.01',
    priceChange24hPercent: '4.2',
    marketCap: '36000000000',
    marketCapRank: 8,
    volume24h: '1200000000',
    circulatingSupply: '145000000000',
    fdv: '36000000000',
    totalSupply: '145000000000',
    maxSupply: '',
  },
  performance: {
    priceChange7dPercent: '5',
    price7dAgo: '0.23',
    priceChange30dPercent: '6',
    price30dAgo: '0.22',
    priceChange3mPercent: '7',
    price3mAgo: '0.21',
    priceChange1yPercent: '8',
    price1yAgo: '0.2',
    allTimeHighChangePercent: '-60',
    allTimeHighPrice: '0.73',
  },
};

function createWrapper() {
  const store = createStore();

  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextMarketV2 store={store}>
        {children}
      </ProviderJotaiContextMarketV2>
    );
  }

  return { store, Wrapper };
}

describe('token detail refresh failures', () => {
  const detail = {
    address: '0xabc',
    networkId: 'evm--1',
    name: 'Test token',
    symbol: 'TEST',
    decimals: 18,
    logoUrl: '',
    price: '1',
  };
  const websocket = { txs: true, kline: true };
  const perpsInfo = { hlTicker: 'TEST' };

  beforeEach(() => {
    mockFetchMarketTokenDetailByTokenAddress.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  it.each(['error', 'empty-name'] as const)(
    'retains the settled footer through polling without detail after %s',
    async (outcome) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(() => useTokenDetailActions().current, {
        wrapper: Wrapper,
      });
      store.set(networkIdAtom(), detail.networkId);
      store.set(tokenAddressAtom(), detail.address);
      const emptyResponse = {
        data: { token: { ...detail, name: '' }, websocket },
      };
      if (outcome === 'error') {
        mockFetchMarketTokenDetailByTokenAddress.mockRejectedValueOnce(
          new Error('initial fetch failed'),
        );
        await act(async () => {
          await expect(
            result.current.fetchTokenDetail(detail.address, detail.networkId),
          ).rejects.toThrow('initial fetch failed');
        });
      } else {
        mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce(
          emptyResponse,
        );
        await act(async () => {
          await result.current.fetchTokenDetail(
            detail.address,
            detail.networkId,
          );
        });
      }
      const expectedStatus = outcome === 'error' ? 'error' : 'resolved';
      expect(store.get(tokenDetailAtom())).toBeUndefined();
      expect(store.get(marketPerpsInfoStatusAtom())).toBe(expectedStatus);
      for (let poll = 0; poll < 2; poll += 1) {
        const response = createDeferred<typeof emptyResponse>();
        mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
          response.promise,
        );
        let refresh: ReturnType<typeof result.current.fetchTokenDetail>;
        act(() => {
          refresh = result.current.fetchTokenDetail(
            detail.address,
            detail.networkId,
          );
        });
        expect(store.get(marketPerpsInfoStatusAtom())).toBe(expectedStatus);
        expect(store.get(tokenDetailAtom())).toBeUndefined();
        await act(async () => {
          if (outcome === 'error') {
            response.reject(new Error('poll failed'));
            await expect(refresh).rejects.toThrow('poll failed');
          } else {
            response.resolve(emptyResponse);
            await refresh;
          }
        });
        expect(store.get(marketPerpsInfoStatusAtom())).toBe(expectedStatus);
      }

      // A different token must still wait for its own support response.
      store.set(tokenAddressAtom(), '0xother');
      const nextResponse = createDeferred<typeof emptyResponse>();
      mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
        nextResponse.promise,
      );
      let nextRefresh: ReturnType<typeof result.current.fetchTokenDetail>;
      act(() => {
        nextRefresh = result.current.fetchTokenDetail(
          '0xother',
          detail.networkId,
        );
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe('pending');
      await act(async () => {
        nextResponse.resolve(emptyResponse);
        await nextRefresh;
      });
    },
  );

  it('retains the error footer during a token refresh without Perps support', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    store.set(networkIdAtom(), detail.networkId);
    store.set(tokenAddressAtom(), detail.address);
    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: { token: detail, websocket },
    });
    await act(async () => {
      await result.current.fetchTokenDetail(detail.address, detail.networkId);
    });
    mockFetchMarketTokenDetailByTokenAddress.mockRejectedValueOnce(
      new Error('refresh failed'),
    );
    await act(async () => {
      await expect(
        result.current.fetchTokenDetail(detail.address, detail.networkId),
      ).rejects.toThrow('refresh failed');
    });
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('error');
    const response = createDeferred<{
      data: { token: typeof detail; websocket: typeof websocket };
    }>();
    mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
      response.promise,
    );
    let refresh: ReturnType<typeof result.current.fetchTokenDetail>;
    act(() => {
      refresh = result.current.fetchTokenDetail(
        detail.address,
        detail.networkId,
      );
    });
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('error');
    expect(store.get(perpsInfoAtom())).toBeUndefined();
    await act(async () => {
      response.resolve({ data: { token: detail, websocket } });
      await refresh;
    });
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('resolved');
  });

  it.each(['changeActiveToken', 'fetchTokenDetail'] as const)(
    'preserves the list first-trade time through %s and polling',
    async (loadMethod) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(() => useTokenDetailActions().current, {
        wrapper: Wrapper,
      });
      const firstTradeTime = 1_700_000_000_000;
      const preview: IMarketTokenDetailPreview = {
        ...detail,
        price: 1,
        firstTradeTime,
        selectedAt: Date.now(),
      };
      mockFetchMarketTokenDetailByTokenAddress.mockResolvedValue({
        data: { token: detail, websocket, perpsInfo },
      });
      await act(async () => {
        if (loadMethod === 'changeActiveToken') {
          await result.current.changeActiveToken({
            tokenAddress: detail.address,
            networkId: detail.networkId,
            isNative: false,
            tokenDetailPreview: preview,
          });
        } else {
          result.current.setTokenAddress(detail.address);
          result.current.setNetworkId(detail.networkId);
          result.current.prepareTokenDetailPreview(preview);
          await result.current.fetchTokenDetail(
            detail.address,
            detail.networkId,
          );
        }
      });
      expect(store.get(tokenDetailPreviewAtom())).toBeUndefined();
      expect(store.get(tokenDetailAtom())?.firstTradeTime).toBe(firstTradeTime);
      await act(async () => {
        await result.current.fetchTokenDetail(detail.address, detail.networkId);
      });
      expect(store.get(tokenDetailAtom())?.firstTradeTime).toBe(firstTradeTime);

      // The response is authoritative when it supplies the timestamp.
      mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
        data: {
          token: { ...detail, firstTradeTime: '1700000001000' },
          websocket,
        },
      });
      await act(async () => {
        await result.current.fetchTokenDetail(detail.address, detail.networkId);
      });
      expect(store.get(tokenDetailAtom())?.firstTradeTime).toBe(
        '1700000001000',
      );

      const nextDetail = { ...detail, address: '0xdef' };
      mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
        data: { token: nextDetail, websocket },
      });
      await act(async () => {
        await result.current.changeActiveToken({
          tokenAddress: nextDetail.address,
          networkId: nextDetail.networkId,
          isNative: false,
        });
      });
      expect(store.get(tokenDetailAtom())?.firstTradeTime).toBeUndefined();
    },
  );
  it('does not rerender symbol consumers for live price or freshness updates', () => {
    const { store, Wrapper } = createWrapper();
    store.set(tokenDetailAtom(), detail);
    const renderSymbol = jest.fn();
    const { result } = renderHook(
      () => {
        const [symbol] = useTokenDetailSymbolAtom();
        renderSymbol(symbol);
        return symbol;
      },
      { wrapper: Wrapper },
    );
    renderSymbol.mockClear();

    act(() => {
      store.set(tokenDetailAtom(), {
        ...detail,
        price: '2',
        lastUpdated: Date.now(),
        chartPriceUpdatedAt: Date.now(),
      });
    });
    expect(renderSymbol).not.toHaveBeenCalled();
    expect(result.current).toBe('TEST');

    act(() => store.set(tokenDetailAtom(), { ...detail, symbol: 'NEXT' }));
    expect(result.current).toBe('NEXT');
    act(() => store.set(tokenDetailAtom(), undefined));
    expect(result.current).toBeUndefined();
  });

  it('keeps loaded content and chart configuration through failure and recovery', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    act(() => {
      result.current.setTokenAddress(detail.address);
      result.current.setNetworkId(detail.networkId);
    });
    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: { token: detail, websocket, perpsInfo },
    });
    await act(async () => {
      await result.current.fetchTokenDetail(detail.address, detail.networkId);
    });
    const loadedDetail = store.get(tokenDetailAtom());
    const refresh = createDeferred<unknown>();
    mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
      refresh.promise,
    );
    let request: Promise<unknown> | undefined;
    act(() => {
      request = result.current.fetchTokenDetail(
        detail.address,
        detail.networkId,
      );
    });
    expect(store.get(tokenDetailAtom())).toBe(loadedDetail);
    await act(async () => {
      refresh.reject(new Error('offline'));
      await expect(request).rejects.toThrow('offline');
    });
    expect(store.get(tokenDetailAtom())).toBe(loadedDetail);
    expect(store.get(tokenDetailWebsocketAtom())).toEqual(websocket);
    expect(store.get(perpsInfoAtom())).toEqual(perpsInfo);
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);

    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: {
        token: { ...detail, price: '2', volume24h: '20' },
        websocket,
        perpsInfo,
      },
    });
    await act(async () => {
      await result.current.fetchTokenDetail(detail.address, detail.networkId);
    });
    expect(store.get(tokenDetailAtom())).toMatchObject({
      price: '1',
      volume24h: '20',
    });
  });

  it('does not keep another token when the new token request fails', async () => {
    const { store, Wrapper } = createWrapper();
    store.set(tokenDetailAtom(), detail);
    store.set(tokenDetailWebsocketAtom(), websocket);
    store.set(perpsInfoAtom(), perpsInfo);
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    act(() => {
      result.current.setTokenAddress('0xdef');
      result.current.setNetworkId(detail.networkId);
    });
    mockFetchMarketTokenDetailByTokenAddress.mockRejectedValueOnce(
      new Error('offline'),
    );
    await act(async () => {
      await expect(
        result.current.fetchTokenDetail('0xdef', detail.networkId),
      ).rejects.toThrow('offline');
    });
    expect(store.get(tokenDetailAtom())).toBeUndefined();
    expect(store.get(tokenDetailWebsocketAtom())).toBeUndefined();
    expect(store.get(perpsInfoAtom())).toBeUndefined();
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
  });
});

describe('retained token navigation identity', () => {
  const target = {
    tokenAddress: '0xabc',
    networkId: 'evm--1',
    isNative: false,
  };
  const detail = {
    address: target.tokenAddress,
    networkId: target.networkId,
    name: 'Token',
    symbol: 'TOKEN',
    decimals: 18,
    logoUrl: '',
    price: '2',
  };
  const preview: IMarketTokenDetailPreview = {
    ...detail,
    price: 1,
    selectedAt: 1,
  };

  it.each([preview, undefined])(
    'preserves loaded state and pending requests on refocus',
    (routePreview) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(() => useTokenDetailActions().current, {
        wrapper: Wrapper,
      });
      act(() => {
        result.current.prepareTokenDetailPreview(routePreview, target);
        result.current.setTokenDetail(detail);
        result.current.setTokenDetailWebsocket({ txs: true, kline: true });
        result.current.setPerpsInfo({ hlTicker: 'TOKEN' });
        result.current.setTokenDetailLoading(true);
      });
      const requestId = store.get(tokenDetailRequestIdAtom());
      act(() => result.current.prepareTokenDetailPreview(routePreview, target));
      expect(store.get(tokenDetailAtom())).toEqual(detail);
      expect(store.get(tokenDetailRequestIdAtom())).toBe(requestId);
      expect(store.get(tokenDetailLoadingAtom())).toBe(true);
      expect(store.get(tokenDetailWebsocketAtom())).toEqual({
        txs: true,
        kline: true,
      });
      expect(store.get(perpsInfoAtom())).toEqual({ hlTicker: 'TOKEN' });
      expect(store.get(tokenAddressAtom())).toBe(target.tokenAddress);
      expect(store.get(networkIdAtom())).toBe(target.networkId);
    },
  );

  it('reclaims the shared store from another route even without a preview', () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    const other = { tokenAddress: '', networkId: 'sol--101', isNative: true };
    act(() => {
      result.current.prepareTokenDetailPreview(preview, target);
      result.current.setTokenDetail(detail);
      result.current.prepareTokenDetailPreview(undefined, other);
    });
    expect(store.get(tokenDetailAtom())).toBeUndefined();
    expect(store.get(networkIdAtom())).toBe(other.networkId);
    expect(store.get(isNativeAtom())).toBe(true);
    act(() => result.current.prepareTokenDetailPreview(undefined, target));
    expect(store.get(tokenAddressAtom())).toBe(target.tokenAddress);
    expect(store.get(networkIdAtom())).toBe(target.networkId);
    expect(store.get(isNativeAtom())).toBe(false);
    expect(store.get(tokenDetailPreviewAtom())).toBeUndefined();
  });

  it('keeps the default destructive initialization for non-retained callers', () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    act(() => {
      result.current.prepareTokenDetailPreview(preview);
      result.current.setTokenDetail(detail);
    });
    const requestId = store.get(tokenDetailRequestIdAtom());
    act(() => result.current.prepareTokenDetailPreview(preview));
    expect(store.get(tokenDetailAtom())).toBeUndefined();
    expect(store.get(tokenDetailRequestIdAtom())).toBe(requestId + 1);
    act(() => result.current.prepareTokenDetailPreview(undefined));
    expect(store.get(networkIdAtom())).toBe('');
  });
});

describe('stock navigation identity', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([
    ['evm--1', '0xAbCd', '0xabcd', 'resolved'],
    ['sol--101', 'AbCd', 'abcd', 'pending'],
    ['evm--1', '0xAbCd', '0xother', 'pending'],
  ])(
    'matches retained Perps metadata using the address rules for %s (%s -> %s)',
    (networkId, tokenAddress, responseAddress, expectedStatus) => {
      const { store } = createWrapper();
      store.set(networkIdAtom(), networkId);
      store.set(tokenAddressAtom(), tokenAddress);
      store.set(tokenDetailRequestIdAtom(), 2);
      store.set(marketPerpsResolutionAtom(), {
        networkId,
        tokenAddress,
        requestId: 1,
        status: 'resolved',
      });
      store.set(tokenDetailAtom(), {
        networkId,
        address: responseAddress,
        name: 'Token',
        symbol: 'TOKEN',
        decimals: 18,
        logoUrl: '',
        price: '1',
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe(expectedStatus);
    },
  );

  it.each([true, false])(
    'resolves the stock button group together with hasPerps=%s and preserves it during polling',
    async (hasPerps) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(() => useTokenDetailActions().current, {
        wrapper: Wrapper,
      });
      const target = { networkId: 'sol--101', tokenAddress: 'AAPLx' };
      const response = createDeferred<unknown>();
      mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
        response.promise,
      );
      act(() => result.current.prepareStockTokenDetail(target));
      let request: Promise<unknown> | undefined;
      act(() => {
        request = result.current.fetchTokenDetail(
          target.tokenAddress,
          target.networkId,
        );
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe('pending');
      expect(store.get(perpsInfoAtom())).toBeUndefined();

      await act(async () => {
        response.resolve({
          data: {
            token: {
              address: target.tokenAddress,
              name: 'Apple xStock',
              symbol: 'AAPLx',
              decimals: 8,
              logoUrl: '',
              price: '318',
            },
            perpsInfo: hasPerps ? { hlTicker: 'xyz:AAPL' } : undefined,
          },
        });
        await request;
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe('resolved');
      expect(store.get(tokenDetailAtom())?.symbol).toBe('AAPLx');
      expect(store.get(perpsInfoAtom())).toEqual(
        hasPerps ? { hlTicker: 'xyz:AAPL' } : undefined,
      );

      const refresh = createDeferred<unknown>();
      mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
        refresh.promise,
      );
      act(() => {
        request = result.current.fetchTokenDetail(
          target.tokenAddress,
          target.networkId,
        );
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe('resolved');
      await act(async () => {
        refresh.resolve({ data: {} });
        await request;
      });
    },
  );

  it('preserves loaded state when re-entering the same stock variant', () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    const target = { networkId: 'sol--101', tokenAddress: 'AAPLx' };
    const tokenDetail = {
      address: target.tokenAddress,
      networkId: target.networkId,
      name: 'Apple xStock',
      symbol: 'AAPLx',
      decimals: 8,
      logoUrl: '',
      price: '318',
    };

    act(() => {
      result.current.prepareStockTokenDetail(target);
      result.current.setTokenDetail(tokenDetail);
      result.current.setTokenDetailLoading(true);
    });
    const requestId = store.get(tokenDetailRequestIdAtom());

    act(() => result.current.prepareStockTokenDetail(target));

    expect(store.get(tokenDetailAtom())).toEqual(tokenDetail);
    expect(store.get(tokenAddressAtom())).toBe(target.tokenAddress);
    expect(store.get(networkIdAtom())).toBe(target.networkId);
    expect(store.get(tokenDetailRequestIdAtom())).toBe(requestId);
    expect(store.get(tokenDetailLoadingAtom())).toBe(true);
  });

  it('switches to a different stock variant atomically', () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    const previous = { networkId: 'sol--101', tokenAddress: 'AAPLx' };
    const next = { networkId: 'evm--56', tokenAddress: 'AAPLon' };

    act(() => {
      result.current.prepareStockTokenDetail(previous);
      result.current.setTokenDetail({
        address: previous.tokenAddress,
        networkId: previous.networkId,
        name: 'Apple xStock',
        symbol: 'AAPLx',
        decimals: 8,
        logoUrl: '',
        price: '318',
      });
      result.current.setTokenDetailLoading(true);
    });
    const requestId = store.get(tokenDetailRequestIdAtom());

    act(() => result.current.prepareStockTokenDetail(next));

    expect(store.get(tokenDetailAtom())).toBeUndefined();
    expect(store.get(tokenAddressAtom())).toBe(next.tokenAddress);
    expect(store.get(networkIdAtom())).toBe(next.networkId);
    expect(store.get(tokenDetailRequestIdAtom())).toBe(requestId + 1);
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
  });
});

describe('detail price initialization', () => {
  const detail = {
    address: '0xabc',
    networkId: 'evm--1',
    name: 'Test token',
    symbol: 'TEST',
    decimals: 18,
    logoUrl: '',
    price: '0.9',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockFetchTokenInfoOnly.mockResolvedValue({ info: { decimals: 18 } });
    mockResolveMarketPerpsInfoBySymbol.mockResolvedValue(undefined);
  });

  it.each(['token', 'asset'] as const)(
    'initializes the %s price once while refreshing metadata and retaining chart updates',
    async (owner) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(
        () => ({
          actions: useTokenDetailActions().current,
          fetchAsset: useMarketAssetTokenDetailAction(),
        }),
        { wrapper: Wrapper },
      );
      store.set(networkIdAtom(), detail.networkId);
      store.set(tokenAddressAtom(), detail.address);
      store.set(tokenDetailAtom(), detail);

      const fetchDetail = async (price: string, volume24h: string) => {
        if (owner === 'asset') {
          mockFetchMarketAssetDetail.mockResolvedValueOnce({
            ...dogeAssetDetail,
            selectedVariant: {
              ...dogeAssetDetail.selectedVariant,
              networkId: detail.networkId,
              tokenAddress: detail.address,
              isNative: false,
            },
            market: { ...dogeAssetDetail.market, price, volume24h },
          });
          await result.current.fetchAsset({
            assetId: 'doge',
            networkId: detail.networkId,
            tokenAddress: detail.address,
          });
        } else {
          mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
            data: { token: { ...detail, price, volume24h } },
          });
          await result.current.actions.fetchTokenDetail(
            detail.address,
            detail.networkId,
          );
        }
      };

      // A cached quote must not consume the fresh initialization request.
      await act(async () => fetchDetail('1', '10'));
      expect(store.get(tokenDetailAtom())).toMatchObject({
        price: '1',
        volume24h: '10',
        detailPriceInitializedAt: expect.any(Number),
      });
      await act(async () => fetchDetail('2', '20'));
      expect(store.get(tokenDetailAtom())).toMatchObject({
        price: '1',
        volume24h: '20',
      });

      act(() => {
        result.current.actions.applyChartPriceUpdate({
          chartMode: 'pro',
          networkId: detail.networkId,
          tokenAddress: detail.address,
          price: '4',
          lastUpdated: Date.now(),
        });
      });
      await act(async () => fetchDetail('3', '30'));
      expect(store.get(tokenDetailAtom())).toMatchObject({
        price: '4',
        volume24h: '30',
      });

      act(() => result.current.actions.setTokenDetail(undefined));
      await act(async () => fetchDetail('5', '50'));
      expect(store.get(tokenDetailAtom())).toMatchObject({
        price: '5',
        volume24h: '50',
        detailPriceInitializedAt: expect.any(Number),
      });
    },
  );

  it.each(['0', '-1', 'invalid'])(
    'does not let an invalid initial price %s block recovery',
    async (price) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(() => useTokenDetailActions().current, {
        wrapper: Wrapper,
      });
      mockFetchMarketTokenDetailByTokenAddress
        .mockResolvedValueOnce({ data: { token: { ...detail, price } } })
        .mockResolvedValueOnce({ data: { token: { ...detail, price: '1' } } });
      await act(async () => {
        await result.current.fetchTokenDetail(detail.address, detail.networkId);
      });
      expect(
        store.get(tokenDetailAtom())?.detailPriceInitializedAt,
      ).toBeUndefined();
      await act(async () => {
        await result.current.fetchTokenDetail(detail.address, detail.networkId);
      });
      expect(store.get(tokenDetailAtom())).toMatchObject({
        price: '1',
        detailPriceInitializedAt: expect.any(Number),
      });
    },
  );

  it('keeps converted prices aligned with chart ticks and refreshed detail rates', async () => {
    const { store, Wrapper } = createWrapper();
    store.set(tokenDetailAtom(), {
      ...detail,
      price: '1',
      priceConverted: '7',
    });
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    const tick = (price: string) =>
      result.current.applyChartPriceUpdate({
        chartMode: 'pro',
        tokenAddress: detail.address,
        networkId: detail.networkId,
        price,
        lastUpdated: Date.now(),
      });
    act(() => tick('2'));
    expect(store.get(tokenDetailAtom())).toMatchObject({
      price: '2',
      priceConverted: '14',
      priceConversionRate: '7',
    });

    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: { token: { ...detail, price: '1.5', priceConverted: '10.65' } },
    });
    await act(async () => {
      await result.current.fetchTokenDetail(detail.address, detail.networkId);
    });
    expect(store.get(tokenDetailAtom())).toMatchObject({
      price: '2',
      priceConverted: '14.2',
      priceConversionRate: '7.1',
    });
    act(() => tick('3'));
    expect(store.get(tokenDetailAtom())?.priceConverted).toBe('21.3');
  });
});

describe('cached token detail seed', () => {
  const target = { networkId: 'evm--56', tokenAddress: '0xaaplon' };
  const swrKey = 'marketTokenDetail:v1:evm--56:0xaaplon:usd:en-us';
  const token = {
    address: target.tokenAddress,
    networkId: target.networkId,
    name: 'Apple (Ondo)',
    symbol: 'AAPLon',
    decimals: 18,
    logoUrl: '',
    price: '336',
  };
  const websocket = { txs: true, kline: true };
  const perpsInfo = { hlTicker: 'AAPL' };

  beforeEach(() => {
    jest.clearAllMocks();
    marketTokenDetailSnapshotCache.clear();
  });

  afterEach(() => jest.restoreAllMocks());

  // PR 13609 review: the scope carries currency and locale, so the same token
  // in another language is a different key. Guarding on token identity alone
  // made the seed bail and leave the previous language's fields on screen.
  it('seeds the other-locale copy for a token already on screen', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    const zhSwrKey = `${swrKey}:zh-cn`;
    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: { token, websocket, perpsInfo },
    });

    act(() => result.current.prepareStockTokenDetail(target));
    await act(async () => {
      await result.current.fetchTokenDetail(
        target.tokenAddress,
        target.networkId,
        { swrKey },
      );
    });
    expect(store.get(tokenDetailAtom())).toMatchObject({ symbol: 'AAPLon' });

    // What a previous visit in the other language left behind.
    marketTokenDetailSnapshotCache.set(zhSwrKey, {
      token: { ...token, symbol: '苹果on' },
      websocket,
      perpsInfo,
    });

    act(() =>
      result.current.seedTokenDetailFromCache({
        tokenAddress: target.tokenAddress,
        networkId: target.networkId,
        swrKey: zhSwrKey,
      }),
    );

    expect(store.get(tokenDetailAtom())).toMatchObject({ symbol: '苹果on' });
  });

  it('writes a successful detail and seeds it back for the same token', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: { token, websocket, perpsInfo },
    });

    act(() => result.current.prepareStockTokenDetail(target));
    await act(async () => {
      await result.current.fetchTokenDetail(
        target.tokenAddress,
        target.networkId,
        { swrKey },
      );
    });

    // Leave for another stock and come back: the detail starts empty again.
    act(() => {
      result.current.prepareStockTokenDetail({
        networkId: 'sol--101',
        tokenAddress: 'AAPLx',
      });
      result.current.prepareStockTokenDetail(target);
    });
    expect(store.get(tokenDetailAtom())).toBeUndefined();

    act(() =>
      result.current.seedTokenDetailFromCache({
        tokenAddress: target.tokenAddress,
        networkId: target.networkId,
        swrKey,
      }),
    );

    expect(store.get(tokenDetailAtom())).toMatchObject({
      address: target.tokenAddress,
      symbol: 'AAPLon',
    });
    expect(store.get(tokenDetailWebsocketAtom())).toEqual(websocket);
    expect(store.get(perpsInfoAtom())).toEqual(perpsInfo);
  });

  it('does not seed a token the store no longer points at', () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    marketTokenDetailSnapshotCache.set(swrKey, { token, websocket, perpsInfo });

    act(() => {
      result.current.prepareStockTokenDetail({
        networkId: 'sol--101',
        tokenAddress: 'AAPLx',
      });
      result.current.seedTokenDetailFromCache({
        tokenAddress: target.tokenAddress,
        networkId: target.networkId,
        swrKey,
      });
    });

    expect(store.get(tokenDetailAtom())).toBeUndefined();
  });

  it('does not seed a detail older than a day', () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });
    marketTokenDetailSnapshotCache.set(swrKey, { token, websocket, perpsInfo });
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 25 * 60 * 60 * 1000);

    act(() => {
      result.current.prepareStockTokenDetail(target);
      result.current.seedTokenDetailFromCache({
        tokenAddress: target.tokenAddress,
        networkId: target.networkId,
        swrKey,
      });
    });

    expect(store.get(tokenDetailAtom())).toBeUndefined();
  });
});

describe('marketV2 asset token detail actions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, 'now').mockReturnValue(1_788_332_400_000);
    mockFetchMarketAssetDetail.mockResolvedValue(dogeAssetDetail);
    mockResolveMarketPerpsInfoBySymbol.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    { currency: 'usd', preservesQuote: true },
    { currency: 'cny', preservesQuote: false },
  ])(
    'preserves only the matching legacy quote during an asset request failure ($currency)',
    async ({ currency, preservesQuote }) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(
        () => ({
          actions: useTokenDetailActions().current,
          fetchAsset: useMarketAssetTokenDetailAction(),
        }),
        { wrapper: Wrapper },
      );
      const { actions, fetchAsset } = result.current;
      const networkId = 'doge--0';
      const legacyAddress = 'native';
      const legacyQuote = {
        address: legacyAddress,
        networkId,
        isNative: true,
        name: 'Dogecoin',
        symbol: 'DOGE',
        decimals: 8,
        logoUrl: '',
        price: '0.15',
        priceChange24hPercent: '2',
      };
      mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
        data: { token: legacyQuote },
      });
      act(() => {
        actions.prepareTokenDetailPreview(undefined, {
          tokenAddress: legacyAddress,
          networkId,
          isNative: true,
        });
      });
      await act(async () => {
        await actions.fetchTokenDetail(legacyAddress, networkId, {
          swrKey: 'marketTokenDetail:v1:doge--0:native:usd:en-us',
        });
      });
      expect(store.get(tokenDetailAtom())).toMatchObject(legacyQuote);

      const asset = {
        assetId: 'doge',
        variantId: 'doge-doge--0-1',
        tokenAddress: '',
        networkId,
      };
      act(() => {
        actions.prepareTokenDetailPreview(undefined, {
          tokenAddress: asset.tokenAddress,
          networkId,
          isNative: true,
          legacyDetail: {
            tokenAddress: legacyAddress,
            swrKey: `marketTokenDetail:v1:doge--0:native:${currency}:en-us`,
          },
        });
      });
      mockFetchMarketAssetDetail.mockRejectedValueOnce(new Error('offline'));
      await act(async () => {
        await expect(fetchAsset(asset)).rejects.toThrow('offline');
      });
      if (preservesQuote) {
        expect(store.get(tokenDetailAtom())).toMatchObject({
          ...legacyQuote,
          address: '',
        });
      } else {
        expect(store.get(tokenDetailAtom())).toBeUndefined();
      }
      expect(store.get(tokenDetailLoadingAtom())).toBe(false);

      await act(async () => {
        await fetchAsset(asset);
      });
      expect(store.get(tokenDetailAtom())).toMatchObject({
        address: '',
        price: '0.25',
        priceChange24hPercent: '4.2',
      });
    },
  );

  it.each(['usd', 'cny'])(
    'loads DOGE through the asset detail API with %s conversion without calling token detail',
    async (currencyId) => {
      jest.mocked(settingsPersistAtom.get).mockResolvedValueOnce({
        ...settingsAtomInitialValue,
        currencyInfo: {
          id: currencyId,
          symbol: currencyId === 'usd' ? '$' : '¥',
        },
      });
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(
        () => {
          const actions = useTokenDetailActions().current;
          const fetchAssetTokenDetail = useMarketAssetTokenDetailAction();
          return { ...actions, fetchAssetTokenDetail };
        },
        {
          wrapper: Wrapper,
        },
      );

      act(() => {
        result.current.prepareTokenDetailPreview({
          address: '',
          networkId: 'doge--0',
          isNative: true,
          name: 'Dogecoin',
          symbol: 'DOGE',
          decimals: 8,
          selectedAt: 1_788_332_399_000,
        });
      });

      await act(async () => {
        await result.current.fetchAssetTokenDetail({
          assetId: 'doge',
          variantId: 'doge-doge--0-1',
          tokenAddress: '',
          networkId: 'doge--0',
        });
      });

      expect(mockFetchMarketAssetDetail.mock.calls).toEqual([
        [
          {
            assetId: 'doge',
            variantId: 'doge-doge--0-1',
            currency: 'usd',
          },
        ],
      ]);
      expect(mockFetchMarketTokenDetailByTokenAddress).not.toHaveBeenCalled();
      expect(mockFetchTokenInfoOnly).not.toHaveBeenCalled();
      expect(store.get(tokenDetailPreviewAtom())).toBeUndefined();
      expect(store.get(tokenDetailAtom())).toMatchObject({
        address: '',
        networkId: 'doge--0',
        isNative: true,
        name: 'Dogecoin',
        symbol: 'DOGE',
        decimals: 8,
        price: '0.25',
        priceConverted: currencyId === 'cny' ? '1.775' : undefined,
        lastUpdated: 1_788_332_400_000,
      });
    },
  );

  it.each(['detail', 'decimals'] as const)(
    'preserves realtime prices while an asset %s request is delayed',
    async (delayedRequest) => {
      const receivedAt = Date.now();
      const { store, Wrapper } = createWrapper();
      const assetDetail = {
        ...dogeAssetDetail,
        selectedVariant: {
          ...dogeAssetDetail.selectedVariant,
          networkId: 'evm--1',
          tokenAddress: '0xabc',
          isNative: false,
        },
      };
      const detailResponse = createDeferred<IMarketAssetDetailData>();
      const decimalsResponse = createDeferred<{ info: { decimals: number } }>();
      mockFetchMarketAssetDetail.mockReturnValueOnce(
        delayedRequest === 'detail'
          ? detailResponse.promise
          : Promise.resolve(assetDetail),
      );
      mockFetchTokenInfoOnly.mockReturnValueOnce(
        delayedRequest === 'decimals'
          ? decimalsResponse.promise
          : Promise.resolve({ info: { decimals: 18 } }),
      );
      store.set(tokenAddressAtom(), '0xabc');
      store.set(networkIdAtom(), 'evm--1');
      store.set(tokenDetailAtom(), {
        address: '0xabc',
        networkId: 'evm--1',
        name: 'Dogecoin',
        symbol: 'DOGE',
        decimals: 2,
        decimalsResolved: false,
        logoUrl: '',
        price: '0.2',
        chartPriceUpdatedAt: receivedAt - MARKET_CHART_PRICE_STALE_MS,
      });
      const { result } = renderHook(
        () => ({
          actions: useTokenDetailActions().current,
          fetchAssetTokenDetail: useMarketAssetTokenDetailAction(),
        }),
        { wrapper: Wrapper },
      );
      let request: Promise<IMarketAssetDetailData> | undefined;
      await act(async () => {
        request = result.current.fetchAssetTokenDetail({
          assetId: 'doge',
          tokenAddress: '0xabc',
          networkId: 'evm--1',
        });
        await Promise.resolve();
      });
      if (delayedRequest === 'decimals') {
        expect(mockFetchTokenInfoOnly).toHaveBeenCalledTimes(1);
        expect(mockResolveMarketPerpsInfoBySymbol).toHaveBeenCalledWith({
          symbol: 'DOGE',
        });
      }
      act(() => {
        result.current.actions.applyChartPriceUpdate({
          chartMode: 'pro',
          tokenAddress: '0xabc',
          networkId: 'evm--1',
          price: '0.3',
          lastUpdated: receivedAt,
        });
      });
      jest.spyOn(Date, 'now').mockReturnValue(receivedAt + 60_000);
      await act(async () => {
        detailResponse.resolve(assetDetail);
        decimalsResponse.resolve({ info: { decimals: 18 } });
        await request;
      });

      expect(store.get(tokenDetailAtom())).toMatchObject({
        price: '0.3',
        lastUpdated: receivedAt,
        chartPriceUpdatedAt: receivedAt,
        decimals: 18,
        decimalsResolved: true,
        volume24h: dogeAssetDetail.market.volume24h,
      });
    },
  );

  it('resolves perps info for the asset detail path', async () => {
    mockResolveMarketPerpsInfoBySymbol.mockResolvedValue({ hlTicker: 'DOGE' });
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(
      () => {
        const actions = useTokenDetailActions().current;
        const fetchAssetTokenDetail = useMarketAssetTokenDetailAction();
        return { ...actions, fetchAssetTokenDetail };
      },
      {
        wrapper: Wrapper,
      },
    );

    act(() => {
      result.current.prepareTokenDetailPreview({
        address: '',
        networkId: 'doge--0',
        isNative: true,
        name: 'Dogecoin',
        symbol: 'DOGE',
        decimals: 8,
        selectedAt: 1_788_332_399_000,
      });
    });

    await act(async () => {
      await result.current.fetchAssetTokenDetail({
        assetId: 'doge',
        variantId: 'doge-doge--0-1',
        tokenAddress: '',
        networkId: 'doge--0',
      });
    });
    // The resolver is intentionally not awaited by the fetch, so let its
    // microtasks settle before asserting.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mockResolveMarketPerpsInfoBySymbol).toHaveBeenCalledWith({
      symbol: 'DOGE',
    });
    expect(store.get(perpsInfoAtom())).toEqual({ hlTicker: 'DOGE' });
  });

  it('keeps existing perps info when the asset symbol has no perps market', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(
      () => {
        const actions = useTokenDetailActions().current;
        const fetchAssetTokenDetail = useMarketAssetTokenDetailAction();
        return { ...actions, fetchAssetTokenDetail };
      },
      {
        wrapper: Wrapper,
      },
    );

    act(() => {
      result.current.prepareTokenDetailPreview({
        address: '',
        networkId: 'doge--0',
        isNative: true,
        name: 'Dogecoin',
        symbol: 'DOGE',
        decimals: 8,
        selectedAt: 1_788_332_399_000,
      });
    });

    act(() => {
      store.set(perpsInfoAtom(), { hlTicker: 'DOGE' });
    });

    await act(async () => {
      await result.current.fetchAssetTokenDetail({
        assetId: 'doge',
        variantId: 'doge-doge--0-1',
        tokenAddress: '',
        networkId: 'doge--0',
      });
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(store.get(perpsInfoAtom())).toEqual({ hlTicker: 'DOGE' });
  });

  it.each(['supported', 'unsupported', 'error'] as const)(
    'keeps Perps support pending independently of detail loading until %s is known',
    async (outcome) => {
      const response = createDeferred<{ hlTicker: string } | undefined>();
      mockResolveMarketPerpsInfoBySymbol.mockReturnValueOnce(response.promise);
      const { store, Wrapper } = createWrapper();
      store.set(networkIdAtom(), 'doge--0');
      const { result } = renderHook(() => useMarketAssetTokenDetailAction(), {
        wrapper: Wrapper,
      });

      await act(async () => {
        await result.current({
          assetId: 'doge',
          tokenAddress: '',
          networkId: 'doge--0',
        });
      });

      expect(store.get(tokenDetailLoadingAtom())).toBe(false);
      expect(store.get(tokenDetailAtom())?.symbol).toBe('DOGE');
      expect(store.get(marketPerpsInfoStatusAtom())).toBe('pending');
      expect(store.get(perpsInfoAtom())).toBeUndefined();

      await act(async () => {
        if (outcome === 'error') {
          response.reject(new Error('Perps metadata unavailable'));
        } else {
          response.resolve(
            outcome === 'supported' ? { hlTicker: 'DOGE' } : undefined,
          );
        }
      });

      expect(store.get(marketPerpsInfoStatusAtom())).toBe(
        outcome === 'error' ? 'error' : 'resolved',
      );
      expect(store.get(perpsInfoAtom())).toEqual(
        outcome === 'supported' ? { hlTicker: 'DOGE' } : undefined,
      );
    },
  );

  it.each(['supported', 'unsupported', 'error'] as const)(
    'keeps a live Perps lookup pending after an asset poll fails: %s',
    async (outcome) => {
      const response = createDeferred<{ hlTicker: string } | undefined>();
      mockResolveMarketPerpsInfoBySymbol.mockReturnValueOnce(response.promise);
      const { store, Wrapper } = createWrapper();
      store.set(networkIdAtom(), 'doge--0');
      const { result } = renderHook(() => useMarketAssetTokenDetailAction(), {
        wrapper: Wrapper,
      });
      const payload = {
        assetId: 'doge',
        tokenAddress: '',
        networkId: 'doge--0',
      };
      await act(async () => {
        await result.current(payload);
      });
      mockFetchMarketAssetDetail.mockRejectedValueOnce(
        new Error('poll failed'),
      );
      await act(async () => {
        await expect(result.current(payload)).rejects.toThrow('poll failed');
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe('pending');
      expect(store.get(tokenDetailLoadingAtom())).toBe(false);
      expect(mockResolveMarketPerpsInfoBySymbol).toHaveBeenCalledTimes(1);
      await act(async () => {
        if (outcome === 'error') response.reject(new Error('lookup failed'));
        else
          response.resolve(
            outcome === 'supported' ? { hlTicker: 'DOGE' } : undefined,
          );
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe(
        outcome === 'error' ? 'error' : 'resolved',
      );
      expect(store.get(perpsInfoAtom())).toEqual(
        outcome === 'supported' ? { hlTicker: 'DOGE' } : undefined,
      );
    },
  );

  it('retains the error footer while retrying an asset Perps lookup', async () => {
    mockResolveMarketPerpsInfoBySymbol.mockRejectedValueOnce(
      new Error('lookup failed'),
    );
    const { store, Wrapper } = createWrapper();
    store.set(networkIdAtom(), 'doge--0');
    const { result } = renderHook(() => useMarketAssetTokenDetailAction(), {
      wrapper: Wrapper,
    });
    const payload = { assetId: 'doge', tokenAddress: '', networkId: 'doge--0' };
    await act(async () => {
      await result.current(payload);
    });
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('error');
    const response = createDeferred<{ hlTicker: string } | undefined>();
    mockResolveMarketPerpsInfoBySymbol.mockReturnValueOnce(response.promise);
    await act(async () => {
      await result.current(payload);
    });
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('error');
    expect(store.get(perpsInfoAtom())).toBeUndefined();
    await act(async () => {
      response.resolve(undefined);
    });
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('resolved');
  });

  it('ignores a Perps response after the active token changes', async () => {
    const response = createDeferred<{ hlTicker: string } | undefined>();
    mockResolveMarketPerpsInfoBySymbol.mockReturnValueOnce(response.promise);
    const { store, Wrapper } = createWrapper();
    store.set(networkIdAtom(), 'doge--0');
    const { result } = renderHook(
      () => ({
        actions: useTokenDetailActions().current,
        fetchAssetTokenDetail: useMarketAssetTokenDetailAction(),
      }),
      { wrapper: Wrapper },
    );
    await act(async () => {
      await result.current.fetchAssetTokenDetail({
        assetId: 'doge',
        tokenAddress: '',
        networkId: 'doge--0',
      });
    });
    act(() => {
      result.current.actions.prepareTokenDetailPreview({
        address: '',
        networkId: 'evm--1',
        isNative: true,
        name: 'Ethereum',
        symbol: 'ETH',
        decimals: 18,
        selectedAt: Date.now(),
      });
    });
    await act(async () => {
      response.resolve({ hlTicker: 'DOGE' });
    });

    expect(store.get(perpsInfoAtom())).toBeUndefined();
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('pending');
  });

  it.each(['supported', 'unsupported', 'error'] as const)(
    'settles a slow Perps lookup after repeated asset polling: %s',
    async (outcome) => {
      const response = createDeferred<{ hlTicker: string } | undefined>();
      mockResolveMarketPerpsInfoBySymbol.mockReturnValueOnce(response.promise);
      const { store, Wrapper } = createWrapper();
      store.set(networkIdAtom(), 'doge--0');
      const { result } = renderHook(() => useMarketAssetTokenDetailAction(), {
        wrapper: Wrapper,
      });
      for (let poll = 0; poll < 3; poll += 1) {
        await act(async () => {
          await result.current({
            assetId: 'doge',
            tokenAddress: '',
            networkId: 'doge--0',
          });
        });
      }
      expect(mockResolveMarketPerpsInfoBySymbol).toHaveBeenCalledTimes(1);
      expect(store.get(marketPerpsInfoStatusAtom())).toBe('pending');
      await act(async () => {
        if (outcome === 'error') {
          response.reject(new Error('Perps metadata unavailable'));
        } else {
          response.resolve(
            outcome === 'supported' ? { hlTicker: 'DOGE' } : undefined,
          );
        }
      });
      expect(store.get(marketPerpsInfoStatusAtom())).toBe(
        outcome === 'error' ? 'error' : 'resolved',
      );
      expect(store.get(perpsInfoAtom())).toEqual(
        outcome === 'supported' ? { hlTicker: 'DOGE' } : undefined,
      );
    },
  );

  it('uses local network decimals for a preview-less native asset', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(
      () => {
        const actions = useTokenDetailActions().current;
        const fetchAssetTokenDetail = useMarketAssetTokenDetailAction();
        return { ...actions, fetchAssetTokenDetail };
      },
      {
        wrapper: Wrapper,
      },
    );
    mockFetchTokenInfoOnly.mockResolvedValue(undefined);

    act(() => {
      result.current.setTokenAddress('');
      result.current.setNetworkId('doge--0');
    });

    await act(async () => {
      await result.current.fetchAssetTokenDetail({
        assetId: 'doge',
        variantId: 'doge-doge--0-1',
        tokenAddress: '',
        networkId: 'doge--0',
      });
      await result.current.fetchAssetTokenDetail({
        assetId: 'doge',
        variantId: 'doge-doge--0-1',
        tokenAddress: '',
        networkId: 'doge--0',
      });
    });

    expect(mockFetchTokenInfoOnly).not.toHaveBeenCalled();
    expect(store.get(tokenDetailAtom())).toMatchObject({
      address: '',
      decimals: 8,
      networkId: 'doge--0',
      decimalsResolved: true,
      price: '0.25',
    });
    expect(store.get(tokenDetailPreviewAtom())).toBeUndefined();
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
  });

  it.each([
    { source: 'preview', networkId: 'btc--0', decimals: 8 },
    { source: 'cached detail', networkId: 'btc--0', decimals: 8 },
    { source: 'preview', networkId: 'evm--1', decimals: 18 },
    { source: 'preview', networkId: 'sol--101', decimals: 9 },
  ])(
    'uses native decimals for $networkId despite zero decimals in $source',
    async ({ source, networkId, decimals }) => {
      const { store, Wrapper } = createWrapper();
      const { result } = renderHook(useMarketAssetTokenDetailAction, {
        wrapper: Wrapper,
      });
      const token = {
        address: '',
        networkId,
        isNative: true,
        name: 'Native asset',
        symbol: 'NATIVE',
        logoUrl: '',
        decimals: 0,
      };
      store.set(networkIdAtom(), networkId);
      store.set(tokenAddressAtom(), '');
      if (source === 'preview') {
        store.set(tokenDetailPreviewAtom(), { ...token, selectedAt: 1 });
      } else {
        store.set(tokenDetailAtom(), { ...token, decimalsResolved: true });
      }
      mockFetchMarketAssetDetail.mockResolvedValue({
        ...dogeAssetDetail,
        selectedVariant: { ...dogeAssetDetail.selectedVariant, networkId },
      });

      await act(async () => {
        await result.current({ assetId: 'doge', networkId, tokenAddress: '' });
      });

      expect(store.get(tokenDetailAtom())).toMatchObject({
        networkId,
        decimals,
        decimalsResolved: true,
      });
      expect(mockFetchTokenInfoOnly).not.toHaveBeenCalled();
    },
  );

  it('preserves confirmed zero decimals for a non-native token', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(useMarketAssetTokenDetailAction, {
      wrapper: Wrapper,
    });
    const networkId = 'evm--1';
    const tokenAddress = '0x0000000000000000000000000000000000000001';
    store.set(networkIdAtom(), networkId);
    store.set(tokenAddressAtom(), tokenAddress);
    store.set(tokenDetailAtom(), {
      address: tokenAddress,
      networkId,
      name: 'Indivisible token',
      symbol: 'TOKEN',
      logoUrl: '',
      decimals: 0,
      decimalsResolved: true,
    });
    mockFetchMarketAssetDetail.mockResolvedValue({
      ...dogeAssetDetail,
      selectedVariant: {
        ...dogeAssetDetail.selectedVariant,
        networkId,
        tokenAddress,
        isNative: false,
      },
    });

    await act(async () => {
      await result.current({ assetId: 'doge', networkId, tokenAddress });
    });

    expect(store.get(tokenDetailAtom())).toMatchObject({
      networkId,
      decimals: 0,
      decimalsResolved: true,
    });
    expect(mockFetchTokenInfoOnly).not.toHaveBeenCalled();
  });

  it('preserves the matching preview when the initial Asset API request fails', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(
      () => {
        const actions = useTokenDetailActions().current;
        const fetchAssetTokenDetail = useMarketAssetTokenDetailAction();
        return { ...actions, fetchAssetTokenDetail };
      },
      {
        wrapper: Wrapper,
      },
    );
    mockFetchMarketAssetDetail.mockRejectedValue(
      new Error('Asset API unavailable'),
    );

    act(() => {
      result.current.prepareTokenDetailPreview({
        address: '',
        networkId: 'doge--0',
        isNative: true,
        name: 'Dogecoin',
        symbol: 'DOGE',
        decimals: 8,
        selectedAt: 1_788_332_399_000,
      });
    });

    await act(async () => {
      await expect(
        result.current.fetchAssetTokenDetail({
          assetId: 'doge',
          variantId: 'doge-doge--0-1',
          tokenAddress: '',
          networkId: 'doge--0',
        }),
      ).rejects.toThrow('Asset API unavailable');
    });

    expect(store.get(tokenDetailPreviewAtom())).toMatchObject({
      networkId: 'doge--0',
      symbol: 'DOGE',
    });
    expect(store.get(tokenDetailAtom())).toBeUndefined();
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('error');
  });

  it('settles Perps loading when the asset response has the wrong variant', async () => {
    const { store, Wrapper } = createWrapper();
    store.set(networkIdAtom(), 'doge--0');
    mockFetchMarketAssetDetail.mockResolvedValueOnce({
      ...dogeAssetDetail,
      selectedVariant: {
        ...dogeAssetDetail.selectedVariant,
        variantId: 'wrong-variant',
      },
    });
    const { result } = renderHook(() => useMarketAssetTokenDetailAction(), {
      wrapper: Wrapper,
    });
    await act(async () => {
      await expect(
        result.current({
          assetId: 'doge',
          variantId: 'doge-doge--0-1',
          tokenAddress: '',
          networkId: 'doge--0',
        }),
      ).rejects.toThrow('Market asset detail variant does not match');
    });
    expect(store.get(marketPerpsInfoStatusAtom())).toBe('error');
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
    expect(mockResolveMarketPerpsInfoBySymbol).not.toHaveBeenCalled();
  });

  it('preserves the last successful asset detail when polling fails', async () => {
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(
      () => {
        const actions = useTokenDetailActions().current;
        const fetchAssetTokenDetail = useMarketAssetTokenDetailAction();
        return { ...actions, fetchAssetTokenDetail };
      },
      { wrapper: Wrapper },
    );

    act(() => {
      result.current.setTokenAddress('');
      result.current.setNetworkId('doge--0');
    });
    await act(async () => {
      await result.current.fetchAssetTokenDetail({
        assetId: 'doge',
        variantId: 'doge-doge--0-1',
        tokenAddress: '',
        networkId: 'doge--0',
      });
    });
    const loadedDetail = store.get(tokenDetailAtom());
    mockFetchMarketAssetDetail.mockRejectedValueOnce(new Error('poll failed'));

    await act(async () => {
      await expect(
        result.current.fetchAssetTokenDetail({
          assetId: 'doge',
          variantId: 'doge-doge--0-1',
          tokenAddress: '',
          networkId: 'doge--0',
        }),
      ).rejects.toThrow('poll failed');
    });

    expect(store.get(tokenDetailAtom())).toBe(loadedDetail);
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
  });

  it('drops an Asset response after the same token identity changes owner', async () => {
    const assetDetailDeferred = createDeferred<IMarketAssetDetailData>();
    mockFetchMarketAssetDetail.mockReturnValueOnce(assetDetailDeferred.promise);
    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: {
        token: {
          address: '',
          decimals: 8,
          logoUrl: '',
          name: 'Dogecoin token detail',
          price: '0.4',
          symbol: 'DOGE',
        },
      },
    });
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(
      () => {
        const actions = useTokenDetailActions().current;
        const fetchAssetTokenDetail = useMarketAssetTokenDetailAction();
        return { ...actions, fetchAssetTokenDetail };
      },
      { wrapper: Wrapper },
    );

    act(() => {
      result.current.setTokenAddress('');
      result.current.setNetworkId('doge--0');
    });
    let assetRequest: Promise<IMarketAssetDetailData> | undefined;
    await act(async () => {
      assetRequest = result.current.fetchAssetTokenDetail({
        assetId: 'doge',
        variantId: 'doge-doge--0-1',
        tokenAddress: '',
        networkId: 'doge--0',
      });
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.fetchTokenDetail('', 'doge--0');
    });
    await act(async () => {
      assetDetailDeferred.resolve(dogeAssetDetail);
      await expect(assetRequest).rejects.toThrow(
        'Stale market asset detail request',
      );
    });

    expect(store.get(tokenDetailAtom())).toMatchObject({
      name: 'Dogecoin token detail',
      price: '0.4',
    });
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
  });

  it('drops a token response after the current request is canceled', async () => {
    const tokenDetailDeferred = createDeferred<unknown>();
    mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
      tokenDetailDeferred.promise,
    );
    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });

    act(() => {
      result.current.setTokenAddress('0xabc');
      result.current.setNetworkId('evm--1');
    });
    let tokenRequest: Promise<unknown> | undefined;
    await act(async () => {
      tokenRequest = result.current.fetchTokenDetail('0xabc', 'evm--1');
      await Promise.resolve();
    });

    act(() => {
      result.current.setTokenDetailLoading(false);
    });
    await act(async () => {
      tokenDetailDeferred.resolve({
        data: {
          token: {
            address: '0xabc',
            decimals: 18,
            logoUrl: '',
            name: 'Canceled token',
            price: '1',
            symbol: 'CANCEL',
          },
        },
      });
      await tokenRequest;
    });

    expect(store.get(tokenDetailAtom())).toBeUndefined();
    expect(store.get(tokenDetailLoadingAtom())).toBe(false);
  });

  it('does not reuse a fresh chart price from another network', async () => {
    const { store, Wrapper } = createWrapper();
    mockFetchMarketTokenDetailByTokenAddress.mockResolvedValueOnce({
      data: {
        token: {
          address: '',
          decimals: 8,
          name: 'Dogecoin',
          price: '0.3',
          symbol: 'DOGE',
        },
      },
    });
    const { result } = renderHook(() => useTokenDetailActions().current, {
      wrapper: Wrapper,
    });

    act(() => {
      result.current.setTokenDetail({
        address: '',
        chartPriceUpdatedAt: 1_788_332_400_000,
        decimals: 8,
        logoUrl: '',
        name: 'Bitcoin',
        networkId: 'btc--0',
        price: '70_000',
        symbol: 'BTC',
      });
      result.current.setTokenAddress('');
      result.current.setNetworkId('doge--0');
    });
    await act(async () => {
      await result.current.fetchTokenDetail('', 'doge--0');
    });

    expect(store.get(tokenDetailAtom())).toMatchObject({
      networkId: 'doge--0',
      price: '0.3',
      symbol: 'DOGE',
    });
  });
});

describe('token pages mounted below each other', () => {
  it.each(['token', 'asset'] as const)(
    'keeps the %s detail one page waits for while another asks for its own',
    async (kind) => {
      const { store } = createWrapper();
      const openPage = (tokenAddress: string, networkId: string) => {
        const detailStore = createStore();
        const { result } = renderHook(
          () => ({
            actions: useTokenDetailActions().current,
            fetchAsset: useMarketAssetTokenDetailAction(),
            isListed: useWatchListV2Actions().current.isInWatchListV2,
            shown: useTokenDetailAtom()[0]?.name,
          }),
          {
            wrapper: ({ children }) => (
              <ProviderJotaiContextMarketV2
                store={store}
                detailStore={detailStore}
              >
                {children}
              </ProviderJotaiContextMarketV2>
            ),
          },
        );
        act(() =>
          result.current.actions.prepareTokenDetailPreview(undefined, {
            tokenAddress,
            networkId,
            isNative: !tokenAddress,
          }),
        );
        return result;
      };
      const covered = openPage('0xa', 'evm--1');
      const front = openPage('', 'doge--0');
      const answer = createDeferred<unknown>();
      const unanswered = new Promise<never>(() => undefined);

      await act(async () => {
        let request: Promise<unknown>;
        if (kind === 'token') {
          mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
            answer.promise,
          );
          request = front.current.actions.fetchTokenDetail('', 'doge--0');
        } else {
          mockFetchMarketAssetDetail.mockReturnValueOnce(
            answer.promise as Promise<IMarketAssetDetailData>,
          );
          request = front.current.fetchAsset({
            assetId: 'doge',
            tokenAddress: '',
            networkId: 'doge--0',
          });
        }
        mockFetchMarketTokenDetailByTokenAddress.mockReturnValueOnce(
          unanswered,
        );
        void covered.current.actions.fetchTokenDetail('0xa', 'evm--1');
        answer.resolve(
          kind === 'token'
            ? { data: { token: { address: '', name: 'Dogecoin', price: '1' } } }
            : dogeAssetDetail,
        );
        await request;
      });
      expect(front.current.shown).toBe('Dogecoin');
      expect(covered.current.shown).toBeUndefined();

      // The watchlist stays one for all of them.
      store.set(marketWatchListV2Atom(), {
        data: [{ chainId: 'evm--1', contractAddress: '0xa' }],
      });
      expect(front.current.isListed('evm--1', '0xa')).toBe(true);
    },
  );
});

describe('marketV2 watchlist optimistic actions', () => {
  const spotItem: IMarketWatchListItemV2 = {
    chainId: 'evm--1',
    contractAddress: '0xabc',
    sortIndex: 100,
  };
  const perpsItem: IMarketWatchListItemV2 = {
    chainId: '',
    contractAddress: '',
    perpsCoin: 'BTC',
    sortIndex: 200,
  };

  function setupWatchList(initialData: IMarketWatchListItemV2[]) {
    const { store, Wrapper } = createWrapper();
    store.set(marketV2StorageReadyAtom(), true);
    store.set(marketWatchListV2Atom(), { data: initialData });
    mockGetMarketWatchListV2.mockResolvedValue({ data: initialData });
    const hook = renderHook(() => useWatchListV2Actions().current, {
      wrapper: Wrapper,
    });
    return { ...hook, store };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetMarketWatchListV2.mockResolvedValue({ data: [] });
    mockAddMarketWatchListV2.mockResolvedValue(undefined);
    mockRemoveMarketWatchListV2.mockResolvedValue(undefined);
    mockSyncToPerpsAtom.mockResolvedValue(undefined);
    mockRecordTaskCompleted.mockResolvedValue(undefined);
  });

  test('optimistically adds an asset without overwriting an identically named stock', async () => {
    const stock = {
      stockId: 'BTC',
      chainId: '',
      contractAddress: '',
      sortIndex: 1,
    };
    const asset = {
      assetId: 'BTC',
      chainId: '',
      contractAddress: '',
      sortIndex: 2,
    };
    const { result, store } = setupWatchList([stock]);
    const pending = createDeferred<unknown>();
    mockAddMarketWatchListV2.mockReturnValueOnce(pending.promise);
    mockGetMarketWatchListV2.mockResolvedValue({ data: [stock, asset] });
    let action: Promise<unknown> | undefined;
    act(() => {
      action = result.current.addIntoWatchListV2(asset);
    });
    expect(store.get(marketWatchListV2Atom()).data).toEqual([stock, asset]);
    await act(async () => {
      pending.resolve(undefined);
      await action;
    });
    expect(store.get(marketWatchListV2Atom()).data).toEqual([stock, asset]);
  });

  test('removes only the selected listing and restores it on write failure', async () => {
    const stock = { stockId: 'BTC', chainId: '', contractAddress: '' };
    const asset = { assetId: 'BTC', chainId: '', contractAddress: '' };
    const { result, store } = setupWatchList([asset, stock]);
    const pending = createDeferred<unknown>();
    mockRemoveMarketWatchListV2.mockReturnValueOnce(pending.promise);
    let action: Promise<unknown> | undefined;
    act(() => {
      action = result.current.removeFromWatchListV2('', '', { stockId: 'BTC' });
    });
    expect(store.get(marketWatchListV2Atom()).data).toEqual([asset]);
    await act(async () => {
      pending.reject(new Error('offline'));
      await expect(action).rejects.toThrow('offline');
    });
    expect(store.get(marketWatchListV2Atom()).data).toEqual([asset, stock]);
  });

  test('removes same-named asset and stock independently while writes are queued', async () => {
    const asset = { assetId: 'BTC', chainId: '', contractAddress: '' };
    const stock = { stockId: 'BTC', chainId: '', contractAddress: '' };
    const { result, store } = setupWatchList([asset, stock]);
    const pending = createDeferred<unknown>();
    mockRemoveMarketWatchListV2.mockReturnValueOnce(pending.promise);
    mockGetMarketWatchListV2.mockResolvedValue({ data: [] });
    let removeAsset: Promise<unknown> | undefined;
    let removeStock: Promise<unknown> | undefined;
    act(() => {
      removeAsset = result.current.removeFromWatchListV2('', '', {
        assetId: 'BTC',
      });
      removeStock = result.current.removeFromWatchListV2('', '', {
        stockId: 'BTC',
      });
    });
    expect(store.get(marketWatchListV2Atom()).data).toEqual([]);
    await act(async () => {
      pending.resolve(undefined);
      await Promise.all([removeAsset, removeStock]);
    });
    expect(mockRemoveMarketWatchListV2).toHaveBeenCalledTimes(2);
    expect(mockRemoveMarketWatchListV2).toHaveBeenNthCalledWith(1, {
      items: [asset],
      callerName: 'jotaiContextActions_removeFromWatchListV2',
    });
    expect(mockRemoveMarketWatchListV2).toHaveBeenNthCalledWith(2, {
      items: [stock],
      callerName: 'jotaiContextActions_removeFromWatchListV2',
    });
  });

  test('restores the previous list when adding a spot token fails', async () => {
    const initialData = [spotItem];
    const { result, store } = setupWatchList(initialData);
    mockAddMarketWatchListV2.mockRejectedValueOnce(new Error('add failed'));

    await act(async () => {
      await expect(
        result.current.addIntoWatchListV2({
          chainId: 'evm--1',
          contractAddress: '0xdef',
        }),
      ).rejects.toThrow('add failed');
    });

    expect(store.get(marketWatchListV2Atom()).data).toEqual(initialData);
  });

  test('restores the previous list when removing a spot token fails', async () => {
    const initialData = [spotItem];
    const { result, store } = setupWatchList(initialData);
    mockRemoveMarketWatchListV2.mockRejectedValueOnce(
      new Error('remove failed'),
    );

    await act(async () => {
      await expect(
        result.current.removeFromWatchListV2(
          spotItem.chainId,
          spotItem.contractAddress,
        ),
      ).rejects.toThrow('remove failed');
    });

    expect(store.get(marketWatchListV2Atom()).data).toEqual(initialData);
  });

  test('restores the previous list when adding a Perps token fails', async () => {
    const initialData = [spotItem];
    const { result, store } = setupWatchList(initialData);
    mockAddMarketWatchListV2.mockRejectedValueOnce(
      new Error('add Perps failed'),
    );

    await act(async () => {
      await expect(
        result.current.addPerpsIntoWatchListV2('BTC'),
      ).rejects.toThrow('add Perps failed');
    });

    expect(store.get(marketWatchListV2Atom()).data).toEqual(initialData);
  });

  test('restores the previous list when removing a Perps token fails', async () => {
    const initialData = [spotItem, perpsItem];
    const { result, store } = setupWatchList(initialData);
    mockRemoveMarketWatchListV2.mockRejectedValueOnce(
      new Error('remove Perps failed'),
    );

    await act(async () => {
      await expect(
        result.current.removePerpsFromWatchListV2('BTC'),
      ).rejects.toThrow('remove Perps failed');
    });

    expect(store.get(marketWatchListV2Atom()).data).toEqual(initialData);
  });

  test('keeps a newer successful addition when an older addition fails', async () => {
    const olderRequest = createDeferred<unknown>();
    const newerRequest = createDeferred<unknown>();
    const newerItem: IMarketWatchListItemV2 = {
      chainId: 'evm--1',
      contractAddress: '0x123',
      sortIndex: 300,
    };
    const { result, store } = setupWatchList([spotItem]);
    mockAddMarketWatchListV2
      .mockReturnValueOnce(olderRequest.promise)
      .mockReturnValueOnce(newerRequest.promise);
    mockGetMarketWatchListV2.mockResolvedValue({
      data: [spotItem, newerItem],
    });

    let olderAction: Promise<void> | undefined;
    let newerAction: Promise<void> | undefined;
    act(() => {
      olderAction = result.current.addIntoWatchListV2({
        chainId: 'evm--1',
        contractAddress: '0xdef',
      });
      newerAction = result.current.addIntoWatchListV2(newerItem);
    });

    await act(async () => {
      newerRequest.resolve(undefined);
      olderRequest.reject(new Error('older add failed'));
      await expect(olderAction).rejects.toThrow('older add failed');
      await newerAction;
    });

    expect(store.get(marketWatchListV2Atom()).data).toEqual([
      spotItem,
      newerItem,
    ]);
  });

  test('ignores an older watchlist refresh response', async () => {
    const olderRefresh = createDeferred<{ data: IMarketWatchListItemV2[] }>();
    const newerRefresh = createDeferred<{ data: IMarketWatchListItemV2[] }>();
    const newerItem: IMarketWatchListItemV2 = {
      chainId: 'evm--1',
      contractAddress: '0x123',
      sortIndex: 300,
    };
    const { result, store } = setupWatchList([spotItem]);
    mockGetMarketWatchListV2
      .mockReturnValueOnce(olderRefresh.promise)
      .mockReturnValueOnce(newerRefresh.promise);

    let olderAction: Promise<void> | undefined;
    let newerAction: Promise<void> | undefined;
    act(() => {
      olderAction = result.current.refreshWatchListV2();
      newerAction = result.current.refreshWatchListV2();
    });

    await act(async () => {
      newerRefresh.resolve({ data: [spotItem, newerItem] });
      await newerAction;
    });
    await act(async () => {
      olderRefresh.resolve({ data: [spotItem] });
      await olderAction;
    });

    expect(store.get(marketWatchListV2Atom()).data).toEqual([
      spotItem,
      newerItem,
    ]);
  });

  test('keeps an optimistic addition when an older refresh completes', async () => {
    const olderRefresh = createDeferred<{ data: IMarketWatchListItemV2[] }>();
    const pendingWrite = createDeferred<unknown>();
    const newerItem: IMarketWatchListItemV2 = {
      chainId: 'evm--1',
      contractAddress: '0x123',
      sortIndex: 300,
    };
    const { result, store } = setupWatchList([spotItem]);
    mockGetMarketWatchListV2
      .mockReturnValueOnce(olderRefresh.promise)
      .mockResolvedValueOnce({ data: [spotItem, newerItem] });
    mockAddMarketWatchListV2.mockReturnValueOnce(pendingWrite.promise);

    let refreshAction: Promise<void> | undefined;
    let addAction: Promise<void> | undefined;
    act(() => {
      refreshAction = result.current.refreshWatchListV2();
      addAction = result.current.addIntoWatchListV2(newerItem);
    });

    expect(store.get(marketWatchListV2Atom()).data).toEqual([
      spotItem,
      newerItem,
    ]);

    await act(async () => {
      olderRefresh.resolve({ data: [spotItem] });
      await refreshAction;
    });
    expect(store.get(marketWatchListV2Atom()).data).toEqual([
      spotItem,
      newerItem,
    ]);

    await act(async () => {
      pendingWrite.resolve(undefined);
      await addAction;
    });
  });
});
