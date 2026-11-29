/** @jest-environment jsdom */
import { StrictMode } from 'react';
import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { useDesktopBorrowMarkets } from './useDesktopBorrowMarkets';

let mockFocused = true;
let mockVisible = true;
const mockVisibilityListeners = new Set<(visible: boolean) => void>();
const mockFetch = jest.fn<Promise<IBorrowMarketItem[]>, []>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceStaking: { getBorrowMarketsStrict: () => mockFetch() } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => mockVisible,
  onVisibilityStateChange: (listener: (visible: boolean) => void) => {
    mockVisibilityListeners.add(listener);
    return () => {
      mockVisibilityListeners.delete(listener);
    };
  },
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
const wrapper = ({ children }: { children: ReactNode }) => (
  <StrictMode>{children}</StrictMode>
);

it('shares a request, respects focus and visibility, and allows explicit retry while inactive', async () => {
  jest.useFakeTimers();
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const first = deferred<IBorrowMarketItem[]>();
    mockFetch.mockReturnValueOnce(first.promise).mockResolvedValue([market]);
    const a = renderHook(
      ({ active }) =>
        useDesktopBorrowMarkets({ enabled: true, isActive: active }),
      { initialProps: { active: true }, wrapper },
    );
    const b = renderHook(
      ({ active }) =>
        useDesktopBorrowMarkets({ enabled: true, isActive: active }),
      { initialProps: { active: true }, wrapper },
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(a.result.current.status).toBe('loading');
    await act(async () => {
      first.resolve([market]);
      await first.promise;
    });
    expect(a.result.current.status).toBe('ready');
    expect(b.result.current.generation).toBe(1);
    a.rerender({ active: false });
    b.rerender({ active: false });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(180_000);
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    mockFocused = false;
    b.rerender({ active: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    mockFocused = true;
    b.rerender({ active: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(b.result.current.generation).toBe(2);

    act(() => {
      mockVisible = false;
      mockVisibilityListeners.forEach((listener) => listener(false));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(180_000);
    });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await act(async () => {
      expect(await b.result.current.retry()).toBe(true);
    });
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(b.result.current.generation).toBe(3);
    b.rerender({ active: false });
    a.unmount();
    b.unmount();
    expect(mockVisibilityListeners.size).toBe(0);
  } finally {
    platformEnv.isDesktop = wasDesktop;
    jest.useRealTimers();
  }
});

it('does not activate or manually fetch on non-desktop platforms', async () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = false;
  mockFetch.mockClear();
  try {
    const view = renderHook(() =>
      useDesktopBorrowMarkets({ enabled: true, isActive: true }),
    );
    expect(view.result.current.status).toBe('idle');
    expect(await view.result.current.retry()).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
    view.unmount();
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});
