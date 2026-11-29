/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { useEarnDesktopMarkets } from './useEarnDesktopHomeData';

const mockFetch = jest.fn<Promise<IBorrowMarketItem[]>, []>();
const mockReserves = jest.fn<Promise<unknown>, [unknown]>();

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
    markets: [],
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

it('exposes a desktop list failure and retries the real market source', async () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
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
    view.unmount();
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});
