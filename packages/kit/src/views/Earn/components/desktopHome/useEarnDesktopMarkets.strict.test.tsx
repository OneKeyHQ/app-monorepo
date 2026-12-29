/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { useEarnDesktopMarkets } from './useEarnDesktopHomeData';

const mockFetch = jest.fn<Promise<IBorrowMarketItem[]>, []>();
const mockReserves = jest.fn<Promise<unknown>, [unknown]>();
let mockLegacyMarkets: IBorrowMarketItem[] = [];

jest.mock('@onekeyhq/components', () => {
  const deferredModule = jest.requireActual<
    typeof import('../../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useDeferredPromise: deferredModule.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowMarketsStrict: () => mockFetch(),
      getBorrowReserves: (args: unknown) => mockReserves(args),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
}));
jest.mock('../../../Borrow/hooks/useBorrowMarkets', () => ({
  useBorrowMarkets: () => ({
    markets: mockLegacyMarkets,
    isLoading: false,
    refetchMarkets: async () => undefined,
  }),
}));
jest.mock('../../../Borrow/hooks/useBorrowReserves', () => ({
  isBorrowReservesPayloadUsable: (value: unknown) => Boolean(value),
}));

const market: IBorrowMarketItem = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xmarket',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
};

it('exposes a web list failure and retries the real market source', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = false;
  mockFetch
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([market])
    .mockResolvedValueOnce([market]);
  mockReserves.mockResolvedValue({
    supply: { assets: [] },
    borrowed: { assets: [] },
  });
  try {
    const view = renderHook(() =>
      useEarnDesktopMarkets({ isActive: true, useStrictDesktop: true }),
    );
    await waitFor(() =>
      expect(view.result.current).toMatchObject({ hasListError: true }),
    );
    expect(view.result.current.isListReady).toBe(false);
    expect(view.result.current.isLoaded).toBe(false);
    await act(async () => view.result.current.retryList());
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.marketList).toEqual([market]);
    expect(view.result.current).toMatchObject({
      hasListError: false,
      listGeneration: 1,
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockReserves).toHaveBeenCalledTimes(1);
    await act(async () => view.result.current.retryList());
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.listGeneration).toBe(2);
    expect(mockReserves).toHaveBeenCalledTimes(2);

    const otherMarket = { ...market, marketAddress: '0xother' };
    mockFetch.mockResolvedValueOnce([market, otherMarket]);
    mockReserves.mockRejectedValueOnce(new Error('offline'));
    await act(async () => view.result.current.retryList());
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.markets).toEqual([
      expect.objectContaining({
        market,
        reservesUnavailable: true,
        reserves: expect.anything(),
      }),
      expect.objectContaining({
        market: otherMarket,
        reserves: expect.anything(),
      }),
    ]);
    expect(view.result.current.offerMarkets).toEqual([
      { market },
      { market: otherMarket, reserves: expect.anything() },
    ]);
    expect(view.result.current.hasFailedReserves).toBe(true);
    expect(
      view.result.current.retainedOfferMarkets.map((entry) => entry.market),
    ).toEqual([market]);
    expect(view.result.current.isPublicMarketCurrent(market)).toBe(false);
    expect(view.result.current.isPublicMarketCurrent(otherMarket)).toBe(true);
    mockReserves.mockClear();
    mockReserves.mockResolvedValueOnce(undefined);
    await act(async () => {
      const read = view.result.current.retryFailedReserves;
      await Promise.all([read(), read()]);
    });
    expect(mockReserves).toHaveBeenCalledTimes(1);
    expect(mockReserves).toHaveBeenCalledWith(
      expect.objectContaining({ marketAddress: market.marketAddress }),
    );
    expect(view.result.current.markets[0]?.reservesUnavailable).toBe(true);
    await act(async () => view.result.current.retryFailedReserves());
    await waitFor(() =>
      expect(
        view.result.current.markets[0]?.reservesUnavailable,
      ).toBeUndefined(),
    );
    expect(
      view.result.current.offerMarkets.every((entry) =>
        Boolean(entry.reserves),
      ),
    ).toBe(true);
    expect(view.result.current.isPublicMarketCurrent(market)).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(4);
    expect(mockReserves).toHaveBeenCalledTimes(2);
    expect(view.result.current.hasFailedReserves).toBe(false);

    // A natural poll runs the same refresh with a new list generation.
    const next = Promise.withResolvers<unknown>();
    mockFetch.mockResolvedValueOnce([otherMarket, market]);
    mockReserves.mockImplementationOnce(() => next.promise);
    await act(async () => view.result.current.retryList());
    expect(view.result.current.isLoaded).toBe(false);
    expect(view.result.current.hasDisplaySnapshot).toBe(true);
    expect(
      view.result.current.retainedOfferMarkets.map((entry) => entry.market),
    ).toEqual([market, otherMarket]);
    expect(view.result.current.offerMarkets).toEqual([]);
    expect(view.result.current.isPublicMarketCurrent(market)).toBe(false);
    await act(async () =>
      next.resolve({ supply: { assets: [] }, borrowed: { assets: [] } }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.retainedOfferMarkets).toEqual([]);
    expect(view.result.current.isPublicMarketCurrent(market)).toBe(true);

    const removed = Promise.withResolvers<unknown>();
    mockFetch.mockResolvedValueOnce([otherMarket]);
    mockReserves.mockImplementationOnce(() => removed.promise);
    await act(async () => view.result.current.retryList());
    expect(view.result.current.hasDisplaySnapshot).toBe(false);
    expect(view.result.current.retainedOfferMarkets).toEqual([]);
    await act(async () =>
      removed.resolve({ supply: { assets: [] }, borrowed: { assets: [] } }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.isPublicMarketCurrent(market)).toBe(false);
    view.unmount();
  } finally {
    platformEnv.isNative = wasNative;
  }
});

it('keeps a failed native reserve read off the retry path', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = true;
  mockLegacyMarkets = [market];
  mockReserves.mockReset().mockRejectedValueOnce(new Error('offline'));
  try {
    const view = renderHook(() =>
      useEarnDesktopMarkets({ isActive: true, useStrictDesktop: true }),
    );
    await waitFor(() => expect(view.result.current.isLoaded).toBe(true));
    expect(view.result.current.marketList).toEqual([market]);
    expect(view.result.current.markets).toEqual([{ market }]);
    expect(view.result.current.offerMarkets).toEqual([{ market }]);
    expect(view.result.current.hasFailedReserves).toBe(false);
    expect(view.result.current.hasDisplaySnapshot).toBe(false);
    view.unmount();
  } finally {
    platformEnv.isNative = wasNative;
    mockLegacyMarkets = [];
  }
});
