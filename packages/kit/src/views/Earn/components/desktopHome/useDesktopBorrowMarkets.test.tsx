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
const mockGetCurrentVisibility = jest.fn(() => mockVisible);
const mockSubscribeVisibility = jest.fn(
  (listener: (visible: boolean) => void) => {
    mockVisibilityListeners.add(listener);
    return () => {
      mockVisibilityListeners.delete(listener);
    };
  },
);
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: (...args: unknown[]) =>
    mockGetCurrentVisibility(...(args as [])),
  onVisibilityStateChange: (
    listener: (visible: boolean) => void,
    ...rest: unknown[]
  ) => mockSubscribeVisibility(listener, ...(rest as [])),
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
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = false;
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
    expect(mockGetCurrentVisibility).toHaveBeenCalledWith({
      ignoreDesktopFocus: true,
    });
    expect(mockSubscribeVisibility).toHaveBeenCalledWith(expect.any(Function), {
      ignoreDesktopFocus: true,
    });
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
    expect(b.result.current.generation).toBe(1);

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
    expect(b.result.current.generation).toBe(2);
    b.rerender({ active: false });
    a.unmount();
    b.unmount();
    expect(mockVisibilityListeners.size).toBe(0);
  } finally {
    platformEnv.isNative = wasNative;
    jest.useRealTimers();
  }
});

it('does not activate or manually fetch on native platforms', async () => {
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = true;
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
    platformEnv.isNative = wasNative;
  }
});
