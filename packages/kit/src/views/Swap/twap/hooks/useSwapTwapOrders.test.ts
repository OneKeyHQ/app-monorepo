/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { ESwapTwapOrderStatus } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import { resolveTwapEffectiveOrderState } from '../utils/twapDisplayUtils';

import { useSwapTwapOrders } from './useSwapTwapOrders';

const order: ISwapTwapLocalOrder = {
  id: 'order-1',
  networkId: 'evm--1',
  userAddress: '0xAbc',
  twapSalt: 'salt',
  twapStaticInput: 'input',
  createTxId: '0xcreate',
  // Live: a part past its window is no longer warned about.
  createdAt: Date.now(),
  fromToken: {
    networkId: 'evm--1',
    contractAddress: '0x01',
    symbol: 'USDT',
    decimals: 6,
  },
  toToken: {
    networkId: 'evm--1',
    contractAddress: '0x02',
    symbol: 'USDC',
    decimals: 6,
  },
  fromTokenAmount: '12',
  numberOfParts: 2,
  timeBetweenParts: 3600,
};
const open = {
  ...order,
  lastState: { ...resolveTwapEffectiveOrderState(order), active: true },
};
const cancelling = { ...open, cancelTxId: '0xcancel' };
const cancelled = {
  ...cancelling,
  lastState: {
    ...open.lastState,
    active: false,
    status: ESwapTwapOrderStatus.CANCELLED,
  },
};

type IQuery = { userAddress: string };
const mockGet = jest.fn<Promise<ISwapTwapLocalOrder[]>, [IQuery]>();
const mockRefresh = jest.fn<Promise<ISwapTwapLocalOrder[]>, [IQuery]>();
const mockBalances = jest.fn<
  Promise<
    { networkId: string; contractAddress: string; balanceParsed: string }[]
  >,
  []
>();
let mockAddress: string | undefined;
let mockFocused: boolean;
const { atom, createStore, useAtom } =
  jest.requireActual<typeof import('jotai')>('jotai');
let mockStore: ReturnType<typeof createStore>;
const mockOrders = atom<ISwapTwapLocalOrder[]>([]);

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapTwapOrdersAtom: () => useAtom(mockOrders, { store: mockStore }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockFocused,
}));
let mockOnActiveFromBackground: (() => void) | undefined;
let mockOnActiveFromBlur: (() => void) | undefined;
let mockAppVisible = true;
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  isAppVisible: () => mockAppVisible,
}));
jest.mock('@onekeyhq/kit/src/hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: (
    onHandler?: () => void,
    handlers?: { onActiveFromBlur?: () => void },
  ) => {
    mockOnActiveFromBackground = onHandler;
    mockOnActiveFromBlur = handlers?.onActiveFromBlur;
  },
}));
jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({ address: mockAddress }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSwap: {
    getTwapOrders: (params: IQuery) => mockGet(params),
    refreshTwapOrders: (params: IQuery) => mockRefresh(params),
    fetchSwapTokenDetails: () => mockBalances(),
    fetchApproveAllowanceForDisplay: async () => undefined,
  },
}));

describe('TWAP order list reconciliation', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockStore = createStore();
    mockAddress = order.userAddress;
    mockFocused = true;
    mockGet.mockResolvedValue([]);
    mockRefresh.mockResolvedValue([]);
    mockBalances.mockResolvedValue([]);
  });

  it('shares list funding only for an open order in the same wallet, network, token and spender', async () => {
    mockBalances.mockResolvedValue([{ ...open.fromToken, balanceParsed: '0' }]);
    mockRefresh.mockResolvedValue([open]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.warningsByOrderId[open.id]?.kind).toBe('balance'),
    );
    const { getOrderFunding } = result.current;
    expect(getOrderFunding(open)?.balance).toBe('0');
    expect(getOrderFunding({ ...open, userAddress: '0xdef' })).toBeUndefined();
    expect(getOrderFunding({ ...open, networkId: 'evm--10' })).toBeUndefined();
    expect(
      getOrderFunding({ ...open, fromToken: open.toToken }),
    ).toBeUndefined();
    expect(
      getOrderFunding({ ...open, allowanceTarget: '0x03' }),
    ).toBeUndefined();
    expect(getOrderFunding(cancelling)).toBeUndefined();
    expect(
      getOrderFunding({ ...open, lastState: cancelled.lastState }),
    ).toBeUndefined();
  });

  it('keeps hidden orders in the same-wallet allowance passed to details', async () => {
    const hidden = {
      ...open,
      id: 'hidden',
      lastState: {
        ...open.lastState,
        status: ESwapTwapOrderStatus.OPEN,
        active: false,
        endTime: 1,
        filledParts: 0,
        parts: [],
      },
    };
    const other = { ...hidden, id: 'other', userAddress: '0xdef' };
    mockRefresh.mockResolvedValue([open, hidden, other]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.getOrderFunding(open)).toBeDefined(),
    );
    expect(result.current.openOrders).toEqual([open]);
    expect(result.current.getOrderFunding(open)?.retainedAllowance).toBe('12');
  });

  it('never renders the previous open row on remount, even before local storage responds', async () => {
    mockGet.mockResolvedValueOnce([open]);
    mockRefresh.mockResolvedValueOnce([open]);
    const first = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(first.result.current.openOrders).toEqual([open]),
    );
    first.unmount();

    const local = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockReturnValueOnce(local.promise);
    mockRefresh.mockResolvedValueOnce([cancelled]);
    const seen: string[] = [];
    const { result } = renderHook(() => {
      const list = useSwapTwapOrders();
      seen.push(...list.openOrders.map((item) => item.id));
      return list;
    });
    expect(result.current.loading).toBe(true);
    await act(async () => local.resolve([cancelled]));
    expect(result.current.historyOrders).toEqual([cancelled]);
    expect(seen).toEqual([]);
  });

  it('does not publish a cached pending cancellation while waiting for the indexed status', async () => {
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValue([cancelling]);
    mockRefresh.mockReturnValue(refresh.promise);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(result.current.loading).toBe(true);
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.historyOrders).toEqual([]);
    await act(async () => refresh.resolve([cancelled]));
    expect(result.current.loading).toBe(false);
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.historyOrders).toEqual([cancelled]);
  });

  it('never flashes a remotely canceled order without a local cancel ID and keeps its open sibling', async () => {
    const sibling = {
      ...open,
      id: 'order-2',
      lastState: { ...open.lastState, singleOrderHash: 'order-2' },
    };
    const ended = { ...open, lastState: cancelled.lastState };
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockStore.set(mockOrders, [open, sibling]);
    mockGet.mockResolvedValue([open, sibling]);
    mockRefresh.mockReturnValueOnce(refresh.promise);

    const seen: string[] = [];
    const { result } = renderHook(() => {
      const list = useSwapTwapOrders();
      seen.push(...list.openOrders.map((item) => item.id));
      return list;
    });
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(result.current.loading).toBe(true);
    expect(seen).toEqual([]);

    await act(async () => refresh.resolve([ended, sibling]));
    expect(seen).not.toContain(ended.id);
    expect(result.current.loading).toBe(false);
    expect(result.current.openOrders).toEqual([sibling]);
    expect(result.current.historyOrders).toEqual([ended]);
  });

  it('keeps a settled empty open tab stable when only history is cached', async () => {
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockStore.set(mockOrders, [cancelled]);
    mockGet.mockResolvedValue([cancelled]);
    mockRefresh.mockReturnValue(refresh.promise);
    const { result } = renderHook(() => useSwapTwapOrders());
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(result.current.loading).toBe(false);
    expect(result.current.historyOrders).toEqual([cancelled]);
    await act(async () => refresh.resolve([cancelled]));
    expect(result.current.openOrders).toEqual([]);
  });

  it('does not let a failed local read block reconciliation', async () => {
    mockGet.mockRejectedValue(new Error('local read failed'));
    mockRefresh.mockResolvedValue([cancelled]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.historyOrders).toEqual([cancelled]),
    );
    expect(result.current.openOrders).toEqual([]);
  });

  it('keeps both rows visible through details and immediately reconciles on return', async () => {
    const sibling = { ...open, id: 'order-2' };
    const rows = [open, sibling];
    mockGet.mockResolvedValue(rows);
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockRefresh
      .mockResolvedValueOnce(rows)
      .mockReturnValueOnce(refresh.promise);
    const frames: { loading: boolean; count: number }[] = [];
    const { result, rerender } = renderHook(() => {
      const list = useSwapTwapOrders();
      frames.push({ loading: list.loading, count: list.openOrders.length });
      return list;
    });
    await waitFor(() => expect(result.current.openOrders).toEqual(rows));
    frames.length = 0;
    mockFocused = false;
    rerender();
    expect(result.current.openOrders).toEqual(rows);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    mockFocused = true;
    await act(async () => rerender());
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(result.current.openOrders).toEqual(rows);
    expect(frames.every(({ loading, count }) => !loading && count === 2)).toBe(
      true,
    );
    await act(async () => refresh.resolve([cancelled, sibling]));
    expect(result.current.openOrders).toEqual([sibling]);
    expect(result.current.historyOrders).toEqual([cancelled]);
  });

  it('pauses polling in details, updates progress on return and stops after completion', async () => {
    jest.useFakeTimers();
    try {
      const partial = {
        ...open,
        lastState: { ...open.lastState, filledParts: 1 },
      };
      const filled = {
        ...open,
        lastState: {
          ...open.lastState,
          active: false,
          filledParts: 2,
          status: ESwapTwapOrderStatus.FILLED,
        },
      };
      mockRefresh
        .mockResolvedValueOnce([open])
        .mockResolvedValueOnce([partial])
        .mockResolvedValueOnce([filled]);
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await waitFor(() => expect(result.current.openOrders).toEqual([open]));
      mockFocused = false;
      rerender();
      await act(async () => jest.advanceTimersByTimeAsync(30_000));
      expect(mockRefresh).toHaveBeenCalledTimes(1);
      expect(result.current.openOrders).toEqual([open]);
      mockFocused = true;
      await act(async () => rerender());
      expect(result.current.openOrders).toEqual([partial]);
      await act(async () => jest.advanceTimersByTimeAsync(15_000));
      expect(result.current.openOrders).toEqual([]);
      expect(result.current.historyOrders).toEqual([filled]);
      await act(async () => jest.advanceTimersByTimeAsync(15_000));
      expect(mockRefresh).toHaveBeenCalledTimes(3);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the last status on a failed return and rejects an older response', async () => {
    const slow = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockRefresh
      .mockResolvedValueOnce([open])
      .mockReturnValueOnce(slow.promise)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([cancelled]);
    const { result, rerender } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(result.current.openOrders).toEqual([open]));
    const revisit = async () => {
      mockFocused = false;
      rerender();
      mockFocused = true;
      await act(async () => rerender());
    };
    await revisit();
    await revisit();
    expect(result.current.loading).toBe(false);
    expect(result.current.openOrders).toEqual([open]);
    await revisit();
    expect(result.current.historyOrders).toEqual([cancelled]);
    await act(async () => slow.resolve([open]));
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.historyOrders).toEqual([cancelled]);
  });

  it('resumes interrupted initialization and falls back to local orders offline', async () => {
    const first = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValue([open]);
    mockRefresh
      .mockReturnValueOnce(first.promise)
      .mockRejectedValueOnce(new Error('offline'));
    const { result, rerender } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    mockFocused = false;
    rerender();
    expect(result.current.openOrders).toEqual([]);
    mockFocused = true;
    await act(async () => rerender());
    expect(result.current.loading).toBe(false);
    expect(result.current.openOrders).toEqual([open]);
    await act(async () => first.resolve([cancelled]));
    expect(result.current.openOrders).toEqual([open]);
  });

  it('keeps known history visible and reconciles a pending cancel without assuming success', async () => {
    const ended = { ...cancelled, id: 'order-2' };
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValue([cancelling, ended]);
    mockRefresh.mockReturnValueOnce(refresh.promise);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(result.current.historyOrders).toEqual([ended]));
    expect(result.current.openOrders).toEqual([]);
    await act(async () => refresh.resolve([cancelling, ended]));
    expect(result.current.openOrders).toEqual([cancelling]);

    // A failed receipt clears the cancellation marker. Polling must not
    // replace the last valid row with an older local snapshot in between.
    const retry = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValue([cancelled, ended]);
    mockRefresh.mockReturnValueOnce(retry.promise);
    await act(async () => {
      void result.current.refreshOrders();
    });
    expect(result.current.openOrders).toEqual([cancelling]);
    expect(result.current.loading).toBe(false);
    await act(async () => retry.resolve([open, ended]));
    expect(result.current.openOrders).toEqual([open]);
    expect(result.current.historyOrders).toEqual([ended]);
  });

  it('falls back offline and polls the wallet until cancellation is indexed', async () => {
    jest.useFakeTimers();
    try {
      mockGet.mockResolvedValue([cancelling]);
      mockRefresh
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce([cancelled]);
      const { result } = renderHook(() => useSwapTwapOrders());
      await waitFor(() =>
        expect(result.current.openOrders).toEqual([cancelling]),
      );
      expect(result.current.loading).toBe(false);
      await act(async () => jest.advanceTimersByTimeAsync(15_000));
      expect(result.current.openOrders).toEqual([]);
      expect(result.current.historyOrders).toEqual([cancelled]);
      await act(async () => jest.advanceTimersByTimeAsync(15_000));
      expect(mockRefresh).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('isolates the first render after a wallet switch and ignores a late response', async () => {
    mockStore.set(mockOrders, [cancelled]);
    const old = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValueOnce([cancelled]);
    mockRefresh.mockReturnValueOnce(old.promise);
    const { result, rerender } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(result.current.historyOrders).toEqual([cancelled]);
    const other = { ...open, userAddress: '0xDEF', id: 'other' };
    mockRefresh.mockResolvedValueOnce([other]);
    mockAddress = '0xdef';
    rerender();
    expect(result.current.hasOrders).toBe(false);
    expect(result.current.historyOrders).toEqual([]);
    await waitFor(() => expect(result.current.openOrders).toEqual([other]));
    await act(async () => old.resolve([open]));
    expect(result.current.openOrders).toEqual([other]);
    mockAddress = undefined;
    rerender();
    expect(result.current.hasOrders).toBe(false);
    expect(result.current.openOrders).toEqual([]);
  });

  it('cannot overwrite the next list after unmount', async () => {
    const old = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockRefresh
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce([cancelled]);
    const first = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    first.unmount();
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.historyOrders).toEqual([cancelled]),
    );
    await act(async () => old.resolve([open]));
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.historyOrders).toEqual([cancelled]);
  });

  it('shows a newly broadcast order immediately without replaying stale siblings', async () => {
    mockRefresh.mockResolvedValueOnce([cancelled]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.historyOrders).toEqual([cancelled]),
    );
    const createdOrder = { ...order, id: 'new', isBroadcasted: true };
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValueOnce([createdOrder, open]);
    mockRefresh.mockReturnValueOnce(refresh.promise);
    await act(async () => {
      void result.current.refreshOrders({ createdOrder });
    });
    expect(result.current.openOrders).toEqual([createdOrder]);
    expect(result.current.historyOrders).toEqual([cancelled]);
    await act(async () => refresh.resolve([createdOrder, cancelled]));
    expect(result.current.openOrders).toEqual([createdOrder]);
  });

  it('does not unlock stale rows when a broadcast overtakes the initial refresh', async () => {
    mockStore.set(mockOrders, [open]);
    mockGet.mockResolvedValue([cancelled]);
    const initial = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    const latest = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockRefresh
      .mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(latest.promise);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.historyOrders).toEqual([cancelled]),
    );
    const createdOrder = { ...order, id: 'new', isBroadcasted: true };
    await act(async () => {
      void result.current.refreshOrders({ createdOrder });
      initial.resolve([open]);
    });
    expect(result.current.openOrders.map((item) => item.id)).toEqual(['new']);
    expect(result.current.historyOrders).toEqual([cancelled]);
    await act(async () => latest.resolve([createdOrder, cancelled]));
    expect(result.current.openOrders).toEqual([createdOrder]);
  });
});

describe('TWAP order list refetching with no open orders', () => {
  beforeEach(() => {
    mockAppVisible = true;
    jest.resetAllMocks();
    mockStore = createStore();
    mockAddress = order.userAddress;
    mockFocused = true;
    mockGet.mockResolvedValue([]);
    mockRefresh.mockResolvedValue([]);
    mockBalances.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('refetches when the page or the app becomes active again', async () => {
    const { rerender } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    mockFocused = false;
    rerender();
    mockFocused = true;
    rerender();
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(2));

    act(() => mockOnActiveFromBackground?.());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(3));

    act(() => mockOnActiveFromBlur?.());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(4));
  });

  it('stops looking for new orders while the app is hidden, but not polling open ones', async () => {
    jest.useFakeTimers();
    const { rerender } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    mockAppVisible = false;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3 * 60_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    mockAppVisible = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);

    // An open order keeps its 15-second poll while hidden.
    mockRefresh.mockResolvedValue([open]);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    const calls = mockRefresh.mock.calls.length;
    mockAppVisible = false;
    rerender();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockRefresh.mock.calls.length).toBe(calls + 2);
  });

  it('lets the first load fall back offline when the app comes back meanwhile', async () => {
    const first = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValue([open]);
    // The background shares one request per wallet.
    mockRefresh.mockReturnValue(first.promise);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    act(() => mockOnActiveFromBlur?.());
    await act(async () => first.reject(new Error('offline')));
    expect(result.current.loading).toBe(false);
    expect(result.current.openOrders).toEqual([open]);
  });

  it('refetches once a minute while no order is open', async () => {
    jest.useFakeTimers();
    renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(58_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(2000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  it('only reloads on page focus when not watching for new orders', async () => {
    jest.useFakeTimers();
    renderHook(() => useSwapTwapOrders({ watchForNewOrders: false }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(mockOnActiveFromBackground).toBeUndefined();
    expect(mockOnActiveFromBlur).toBeUndefined();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('does not refetch while disabled', async () => {
    renderHook(() => useSwapTwapOrders({ enabled: false }));
    expect(mockOnActiveFromBackground).toBeUndefined();
    expect(mockOnActiveFromBlur).toBeUndefined();
    await act(async () => {});
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
