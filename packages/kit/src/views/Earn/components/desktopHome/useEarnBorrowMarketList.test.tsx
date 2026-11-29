/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { useEarnBorrowMarketList } from './useEarnBorrowMarketList';

const mockFetch = jest.fn<Promise<IBorrowMarketItem[]>, []>();
const mockLegacyRetry = jest.fn<Promise<void>, []>();
const mockLegacy = jest.fn<
  {
    markets: IBorrowMarketItem[];
    isLoading: boolean;
    refetchMarkets: () => Promise<void>;
  },
  [{ isActive?: boolean }]
>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceStaking: { getBorrowMarketsStrict: () => mockFetch() } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
}));
jest.mock('../../../Borrow/hooks/useBorrowMarkets', () => ({
  useBorrowMarkets: (args: { isActive?: boolean }) => mockLegacy(args),
}));

const market: IBorrowMarketItem = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xabc',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
};
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

it('keeps extension errors distinct from an empty result and revalidates a known snapshot', async () => {
  const wasDesktop = platformEnv.isDesktop;
  const wasExtension = platformEnv.isExtension;
  platformEnv.isDesktop = false;
  platformEnv.isExtension = true;
  mockLegacy.mockReturnValue({
    markets: [],
    isLoading: false,
    refetchMarkets: mockLegacyRetry,
  });
  const refreshing = deferred<IBorrowMarketItem[]>();
  const pending = deferred<IBorrowMarketItem[]>();
  mockFetch
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([market])
    .mockReturnValueOnce(refreshing.promise)
    .mockRejectedValueOnce(new Error('offline again'))
    .mockReturnValueOnce(pending.promise);
  try {
    const view = renderHook(() => useEarnBorrowMarketList({ isActive: true }));
    await waitFor(() => expect(view.result.current.hasError).toBe(true));
    expect(view.result.current.isReady).toBe(false);
    expect(view.result.current.markets).toEqual([]);
    expect(mockLegacy).toHaveBeenLastCalledWith({ isActive: false });
    await act(async () => view.result.current.retry());
    expect(view.result.current.isReady).toBe(true);
    expect(view.result.current.generation).toBe(1);
    let refresh: Promise<void> | undefined;
    act(() => {
      refresh = view.result.current.retry();
    });
    expect(view.result.current.isReady).toBe(true);
    await act(async () => {
      refreshing.resolve([market]);
      await refresh;
    });
    expect(view.result.current.generation).toBe(2);
    await act(async () => view.result.current.retry());
    expect(view.result.current.hasError).toBe(true);
    expect(view.result.current.isReady).toBe(false);
    let retry: Promise<void> | undefined;
    act(() => {
      retry = view.result.current.retry();
    });
    expect(view.result.current.isReady).toBe(false);
    expect(view.result.current.markets).toEqual([market]);
    await act(async () => {
      pending.resolve([]);
      await retry;
    });
    expect(view.result.current.isReady).toBe(true);
    expect(view.result.current.markets).toEqual([]);
    expect(view.result.current.generation).toBe(3);
    view.unmount();
  } finally {
    platformEnv.isDesktop = wasDesktop;
    platformEnv.isExtension = wasExtension;
  }
});

it('retains the legacy native source and retry', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = true;
  mockFetch.mockClear();
  mockLegacyRetry.mockResolvedValue(undefined);
  mockLegacy.mockReturnValue({
    markets: [market],
    isLoading: false,
    refetchMarkets: mockLegacyRetry,
  });
  try {
    const view = renderHook(() => useEarnBorrowMarketList({ isActive: true }));
    expect(view.result.current.markets).toEqual([market]);
    expect(view.result.current.isReady).toBe(true);
    expect(view.result.current.generation).toBeUndefined();
    expect(mockLegacy).toHaveBeenLastCalledWith({ isActive: true });
    await act(async () => view.result.current.retry());
    expect(mockLegacyRetry).toHaveBeenCalledTimes(1);
    expect(mockFetch).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    platformEnv.isNative = wasNative;
  }
});
