/** @jest-environment jsdom */
import { useState } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { useSwapTwapOrders } from './useSwapTwapOrders';

const mockGetTwapOrders = jest.fn(async () => [] as ISwapTwapLocalOrder[]);
const mockRefreshTwapOrders = jest.fn(async () => [] as ISwapTwapLocalOrder[]);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getTwapOrders: () => mockGetTwapOrders(),
      refreshTwapOrders: () => mockRefreshTwapOrders(),
    },
  },
}));

let mockIsFocused = true;
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));

let mockOnActiveFromBackground: (() => void) | undefined;
let mockOnActiveFromBlur: (() => void) | undefined;
jest.mock('@onekeyhq/kit/src/hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: (
    onHandler?: () => void,
    handlers?: { onActiveFromBlur?: () => void },
  ) => {
    mockOnActiveFromBackground = onHandler;
    mockOnActiveFromBlur = handlers?.onActiveFromBlur;
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTwapOrdersAtom: () => useState<ISwapTwapLocalOrder[]>([]),
  useSwapTwapOrdersLoadingAtom: () => useState(false),
}));

jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({
    address: '0x99f2c780ffcf94f6fb5b8c38c6cfae7e12b0d0b0',
    accountInfo: { account: { id: 'account-1' } },
  }),
}));

describe('useSwapTwapOrders', () => {
  beforeEach(() => {
    mockIsFocused = true;
    mockGetTwapOrders.mockClear();
    mockRefreshTwapOrders.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('refetches with no open orders when the page or the app becomes active again', async () => {
    const { rerender } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(1));

    mockIsFocused = false;
    rerender();
    mockIsFocused = true;
    rerender();
    await waitFor(() => expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(2));

    act(() => mockOnActiveFromBackground?.());
    await waitFor(() => expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(3));

    act(() => mockOnActiveFromBlur?.());
    await waitFor(() => expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(4));
  });

  it('refetches once a minute while no order is open', async () => {
    jest.useFakeTimers();
    renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(1));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(58_000);
    });
    expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(2);
  });

  it('loads once and then stays put when not watching for new orders', async () => {
    jest.useFakeTimers();
    const { rerender } = renderHook(() =>
      useSwapTwapOrders({ watchForNewOrders: false }),
    );
    await waitFor(() => expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(1));
    expect(mockOnActiveFromBackground).toBeUndefined();
    expect(mockOnActiveFromBlur).toBeUndefined();

    mockIsFocused = false;
    rerender();
    mockIsFocused = true;
    rerender();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(mockRefreshTwapOrders).toHaveBeenCalledTimes(1);
  });

  it('does not refetch while disabled', async () => {
    renderHook(() => useSwapTwapOrders({ enabled: false }));
    expect(mockOnActiveFromBackground).toBeUndefined();
    expect(mockOnActiveFromBlur).toBeUndefined();
    await act(async () => {});
    expect(mockRefreshTwapOrders).not.toHaveBeenCalled();
  });
});
