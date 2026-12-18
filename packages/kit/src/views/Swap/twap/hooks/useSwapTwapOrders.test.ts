/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import {
  ESwapTwapOrderStatus,
  ESwapTwapPartStatus,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';

import {
  getTwapDisplayProgress,
  resolveTwapEffectiveOrderState,
} from '../utils/twapDisplayUtils';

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

function confirmedState(item: ISwapTwapLocalOrder) {
  const state = resolveTwapEffectiveOrderState(item);
  const t0 = Math.floor(item.createdAt / 1000);
  return {
    ...state,
    active: true,
    t0,
    endTime: t0 + item.numberOfParts * item.timeBetweenParts,
    parts: state.parts.map((part, i) => ({
      ...part,
      status: ESwapTwapPartStatus.PENDING,
      validFrom: t0 + i * item.timeBetweenParts,
      validTo: t0 + (i + 1) * item.timeBetweenParts,
    })),
  };
}

const open = {
  ...order,
  lastState: confirmedState(order),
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

type IQuery = { userAddress: string; reportShared?: boolean };
type IRefreshResult =
  | ISwapTwapLocalOrder[]
  | { shared: true; orders?: ISwapTwapLocalOrder[] };
const mockGet = jest.fn<Promise<ISwapTwapLocalOrder[]>, [IQuery]>();
const mockRefresh = jest.fn<Promise<IRefreshResult>, [IQuery]>();
const mockBalances = jest.fn<
  Promise<
    { networkId: string; contractAddress: string; balanceParsed: string }[]
  >,
  []
>();
const mockAllowance = jest.fn<
  Promise<{ approveAmounted: string } | undefined>,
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
let mockAppVisible = true;
let mockCachedVisible = true;
let mockVisibilityListener: ((visible?: boolean) => void) | undefined;
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  isAppVisible: () => mockCachedVisible,
  getCurrentVisibilityState: () => mockAppVisible,
  onVisibilityStateChange: (
    listener: (visible: boolean) => void,
    options?: { ignoreUnknownDesktopState?: boolean },
  ) => {
    mockVisibilityListener = (visible) => {
      if (visible === undefined && options?.ignoreUnknownDesktopState) return;
      listener(Boolean(visible));
    };
    return () => {
      mockVisibilityListener = undefined;
    };
  },
}));

function setVisibility(visible?: boolean) {
  mockCachedVisible = Boolean(visible);
  if (visible !== undefined) mockAppVisible = visible;
  act(() => mockVisibilityListener?.(visible));
}

jest.mock('../../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({ address: mockAddress }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSwap: {
    getTwapOrders: (params: IQuery) => mockGet(params),
    refreshTwapOrders: (params: IQuery) => mockRefresh(params),
    fetchSwapTokenDetails: () => mockBalances(),
    fetchApproveAllowanceForDisplay: () => mockAllowance(),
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
    mockAllowance.mockResolvedValue(undefined);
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

describe('TWAP order list visibility and timing', () => {
  beforeEach(() => {
    mockAppVisible = true;
    mockCachedVisible = true;
    jest.resetAllMocks();
    mockStore = createStore();
    mockAddress = order.userAddress;
    mockFocused = true;
    mockGet.mockResolvedValue([]);
    mockRefresh.mockResolvedValue([]);
    mockBalances.mockResolvedValue([]);
    mockAllowance.mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('refreshes once on route or window focus and unsubscribes on unmount', async () => {
    const { rerender, unmount } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    mockFocused = false;
    rerender();
    setVisibility(false);
    setVisibility(true);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    mockFocused = true;
    rerender();
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(2));

    setVisibility(false);
    setVisibility(true);
    setVisibility(true);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(3));
    unmount();
    expect(mockVisibilityListener).toBeUndefined();
  });

  it('reloads immediately when switching into the visible TWAP history tab', async () => {
    const { rerender, result } = renderHook(
      (watchForNewOrders) => useSwapTwapOrders({ watchForNewOrders }),
      { initialProps: false },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    mockRefresh.mockResolvedValue([open]);
    rerender(true);
    await waitFor(() => expect(result.current.openOrders).toEqual([open]));
    rerender(true);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(mockGet).toHaveBeenCalledTimes(1);
    rerender(false);
    setVisibility(false);
    rerender(true);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    setVisibility(true);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(3));
  });

  it('does not double load when changing wallet and entering TWAP together', async () => {
    const { rerender, result } = renderHook(
      (watchForNewOrders) => useSwapTwapOrders({ watchForNewOrders }),
      { initialProps: false },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    mockAddress = '0xdef';
    rerender(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(mockRefresh).toHaveBeenLastCalledWith({
      userAddress: '0xdef',
      reportShared: true,
    });
  });

  it('keeps idle polling through a desktop fullscreen reset without a focus event', async () => {
    jest.useFakeTimers();
    renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    setVisibility(undefined);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  it('stops looking for new orders while the app is hidden, but not polling open ones', async () => {
    jest.useFakeTimers();
    const { rerender } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    setVisibility(false);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3 * 60_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await act(async () => setVisibility(true));
    expect(mockRefresh).toHaveBeenCalledTimes(2);

    // An open order keeps its 15-second poll while hidden.
    mockRefresh.mockResolvedValue([open]);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    const calls = mockRefresh.mock.calls.length;
    setVisibility(false);
    rerender();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockRefresh.mock.calls.length).toBe(calls + 2);
  });

  async function startUnwatched() {
    const first = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockRefresh.mockReturnValueOnce(first.promise);
    const hook = renderHook((options) => useSwapTwapOrders(options), {
      initialProps: { enabled: true, watchForNewOrders: false },
    });
    await act(async () => {});
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    const watch = (watchForNewOrders: boolean, enabled = true) =>
      hook.rerender({ enabled, watchForNewOrders });
    return { first, watch, result: hook.result, unmount: hook.unmount };
  }

  it('coalesces entries during the first request and finds a new order without a poll', async () => {
    jest.useFakeTimers();
    const { first, watch, result } = await startUnwatched();
    mockRefresh.mockResolvedValue([open]);
    watch(true);
    watch(false);
    watch(true);
    setVisibility(false);
    setVisibility(true);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve([]));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(result.current.openOrders).toEqual([open]);
    await act(async () => jest.advanceTimersByTimeAsync(15_000));
    expect(mockRefresh).toHaveBeenCalledTimes(3);
  });

  it('rechecks on window focus without waiting for the first funding request', async () => {
    mockAppVisible = false;
    const first = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    const funding = Promise.withResolvers<[]>();
    mockRefresh
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue([cancelled]);
    mockBalances.mockReturnValueOnce(funding.promise);
    const { result } = renderHook(() => useSwapTwapOrders());
    await act(async () => {});
    setVisibility(true);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve([open]));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(result.current.historyOrders).toEqual([cancelled]);
    await act(async () => funding.resolve([]));
    expect(result.current.openOrders).toEqual([]);
  });

  function delayFunding(balance = '0') {
    const pending = Promise.withResolvers<void>();
    mockBalances.mockImplementationOnce(async () => {
      await pending.promise;
      return [{ ...open.fromToken, balanceParsed: balance }];
    });
    mockAllowance.mockImplementationOnce(async () => {
      await pending.promise;
      return { approveAmounted: '0' };
    });
    return pending.resolve;
  }

  it.each(['balance', 'allowance'])(
    'keeps a late %s warning when the queued recheck fails',
    async (kind) => {
      const { first, watch, result } = await startUnwatched();
      const finishFunding = delayFunding(kind === 'balance' ? '0' : '12');
      const recheck = Promise.withResolvers<ISwapTwapLocalOrder[]>();
      mockRefresh.mockReturnValueOnce(recheck.promise);
      watch(true);
      await act(async () => first.resolve([open]));
      expect(mockRefresh).toHaveBeenCalledTimes(2);
      await act(async () => recheck.reject(new Error('offline')));
      expect(result.current.openOrders).toEqual([open]);
      expect(result.current.warningsByOrderId[open.id]).toBeUndefined();

      await act(async () => finishFunding());
      expect(result.current.warningsByOrderId[open.id]).toMatchObject({
        kind,
        partNumber: 1,
        deadline: open.lastState.parts[0].validTo,
      });
      expect(mockBalances).toHaveBeenCalledTimes(1);
      expect(mockAllowance).toHaveBeenCalledTimes(1);
      expect(mockRefresh).toHaveBeenCalledTimes(2);
    },
  );

  it('rejects late funding after a successful recheck of the same order', async () => {
    const { first, watch, result } = await startUnwatched();
    const finishFunding = delayFunding();
    mockRefresh.mockResolvedValueOnce([open]);
    mockBalances.mockResolvedValueOnce([
      { ...open.fromToken, balanceParsed: '12' },
    ]);
    mockAllowance.mockResolvedValueOnce({ approveAmounted: '12' });
    watch(true);
    await act(async () => first.resolve([open]));
    expect(mockBalances).toHaveBeenCalledTimes(2);
    await act(async () => finishFunding());
    expect(result.current.getOrderFunding(open)).toMatchObject({
      balance: '12',
      allowance: '12',
    });
    expect(result.current.warningsByOrderId[open.id]).toBeUndefined();
  });

  it('discards late funding when a broadcast replaces the visible snapshot offline', async () => {
    const { first, result } = await startUnwatched();
    const finishFunding = delayFunding();
    await act(async () => first.resolve([open]));
    const createdOrder = { ...order, id: 'new', isBroadcasted: true };
    mockRefresh.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await result.current.refreshOrders({ createdOrder });
      finishFunding();
    });
    expect(result.current.openOrders).toEqual([createdOrder, open]);
    expect(result.current.getOrderFunding(createdOrder)).toBeUndefined();
    expect(result.current.warningsByOrderId[open.id]).toBeUndefined();
  });

  it.each(['changing wallets', 'disabling the list'])(
    'discards late funding after %s and returning to the same cached order',
    async (reason) => {
      const { first, watch, result } = await startUnwatched();
      const finishFunding = delayFunding();
      await act(async () => first.resolve([open]));
      if (reason === 'changing wallets') mockAddress = '0xdef';
      await act(async () => watch(false, reason !== 'disabling the list'));
      mockAddress = open.userAddress;
      mockGet.mockResolvedValueOnce([open]);
      mockRefresh.mockRejectedValueOnce(new Error('offline'));
      await act(async () => watch(true));
      await act(async () => finishFunding());
      expect(result.current.openOrders).toEqual([open]);
      expect(result.current.getOrderFunding(open)).toBeUndefined();
      expect(result.current.warningsByOrderId[open.id]).toBeUndefined();
    },
  );

  it('preserves the first offline fallback across tab and visibility changes', async () => {
    mockGet.mockResolvedValue([open]);
    const { first, watch, result } = await startUnwatched();
    const retry = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockRefresh.mockReturnValueOnce(retry.promise);
    watch(true);
    setVisibility(false);
    setVisibility(true);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await act(async () => first.reject(new Error('offline')));
    expect(result.current.loading).toBe(false);
    expect(result.current.openOrders).toEqual([open]);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    await act(async () => retry.reject(new Error('still offline')));
    expect(result.current.openOrders).toEqual([open]);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  // Model background single flight, not the identity of the bridge promises.
  function shareWalletRequests() {
    const first = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    const fetch = jest
      .fn<Promise<ISwapTwapLocalOrder[]>, []>()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue([open]);
    let pending: Promise<ISwapTwapLocalOrder[]> | undefined;
    mockRefresh.mockImplementation(async ({ reportShared }) => {
      if (reportShared && pending) {
        return { shared: true, orders: await pending.catch(() => undefined) };
      }
      pending ??= fetch().finally(() => {
        pending = undefined;
      });
      return [...(await pending)];
    });
    return { first, fetch };
  }

  it.each(['empty', 'failed'])(
    'revalidates on return after a shared %s request',
    async (outcome) => {
      const { first, fetch } = shareWalletRequests();
      const { result, rerender } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      mockFocused = false;
      rerender();
      mockFocused = true;
      await act(async () => rerender());
      expect(fetch).toHaveBeenCalledTimes(1);
      await act(async () => {
        if (outcome === 'empty') first.resolve([]);
        else first.reject(new Error('offline'));
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(result.current.openOrders).toEqual([open]);
    },
  );

  it.each(['tab', 'window', 'route'])(
    'rechecks the in-flight minute poll once on %s return',
    async (via) => {
      jest.useFakeTimers();
      const { result, rerender } = renderHook(
        (watchForNewOrders) => useSwapTwapOrders({ watchForNewOrders }),
        { initialProps: true },
      );
      await act(async () => {});
      expect(result.current.loading).toBe(false);
      const { first, fetch } = shareWalletRequests();
      await act(async () => jest.advanceTimersByTimeAsync(60_000));
      expect(fetch).toHaveBeenCalledTimes(1);
      if (via === 'tab') {
        rerender(false);
        rerender(true);
      } else if (via === 'window') {
        setVisibility(false);
        setVisibility(true);
      } else {
        mockFocused = false;
        rerender(true);
        mockFocused = true;
        rerender(true);
      }
      expect(fetch).toHaveBeenCalledTimes(1);
      await act(async () => {
        if (via === 'window') first.reject(new Error('offline'));
        else first.resolve([]);
      });
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(result.current.openOrders).toEqual([open]);
    },
  );

  it.each(['empty', 'failed', 'hidden', 'unmounted'])(
    'only a still visible list rechecks a request owned by details (%s)',
    async (outcome) => {
      const { result, unmount } = renderHook(() => useSwapTwapOrders());
      await act(async () => {});
      setVisibility(false);
      const { first, fetch } = shareWalletRequests();
      const detail = mockRefresh({ userAddress: order.userAddress }).catch(
        () => undefined,
      );
      setVisibility(true);
      expect(fetch).toHaveBeenCalledTimes(1);
      if (outcome === 'hidden') setVisibility(false);
      if (outcome === 'unmounted') unmount();
      await act(async () => {
        if (outcome === 'failed') first.reject(new Error('offline'));
        else first.resolve([]);
        await detail;
      });
      if (outcome === 'hidden' || outcome === 'unmounted') {
        expect(fetch).toHaveBeenCalledTimes(1);
      } else {
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(result.current.openOrders).toEqual([open]);
      }
    },
  );

  it('keeps an entry across the open-order poll and stops after one failed replay', async () => {
    jest.useFakeTimers();
    mockRefresh.mockResolvedValueOnce([open]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await act(async () => {});
    const { first, fetch } = shareWalletRequests();
    setVisibility(false);
    const detail = mockRefresh({ userAddress: order.userAddress });
    fetch.mockRejectedValueOnce(new Error('offline'));
    setVisibility(true);
    await act(async () => jest.advanceTimersByTimeAsync(15_000));
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(async () => {
      first.resolve([cancelled]);
      await detail;
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.current.historyOrders).toEqual([cancelled]);
    expect(result.current.openOrders).toEqual([]);
  });

  it('does not repeat a fresh request if the old one ended during the return cache read', async () => {
    const { first, watch, result } = await startUnwatched();
    mockFocused = false;
    watch(false);
    const local = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockReturnValueOnce(local.promise);
    mockRefresh.mockResolvedValue([open]);
    mockFocused = true;
    watch(true);
    await act(async () => first.resolve([]));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await act(async () => local.resolve([]));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(result.current.openOrders).toEqual([open]);
  });

  it('does not replay a watch change before the remote request starts', async () => {
    const local = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockReturnValueOnce(local.promise);
    const { rerender } = renderHook(
      (watchForNewOrders) => useSwapTwapOrders({ watchForNewOrders }),
      { initialProps: false },
    );
    rerender(true);
    expect(mockRefresh).not.toHaveBeenCalled();
    await act(async () => local.resolve([]));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it.each(['tab', 'hidden', 'blurred', 'disabled', 'unmounted'])(
    'drops a pending watch refresh when %s',
    async (reason) => {
      const { first, watch, unmount } = await startUnwatched();
      watch(true);
      if (reason === 'tab') watch(false);
      if (reason === 'hidden') setVisibility(false);
      if (reason === 'blurred') {
        mockFocused = false;
        watch(true);
      }
      if (reason === 'disabled') watch(true, false);
      if (reason === 'unmounted') unmount();
      await act(async () => first.resolve([]));
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    },
  );

  it('does not carry a pending refresh across a wallet change and refocus', async () => {
    const { first, watch, result } = await startUnwatched();
    watch(true);
    mockFocused = false;
    watch(false);
    const other = { ...open, userAddress: '0xdef', id: 'other' };
    mockRefresh.mockResolvedValue([other]);
    mockAddress = other.userAddress;
    mockFocused = true;
    await act(async () => watch(true));
    await act(async () => first.resolve([open]));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(mockRefresh).toHaveBeenLastCalledWith({
      userAddress: other.userAddress,
      reportShared: true,
    });
    expect(result.current.openOrders).toEqual([other]);
  });

  it('does not replay a pending watch refresh after a broadcast takes over', async () => {
    const { first, watch, result } = await startUnwatched();
    watch(true);
    const createdOrder = { ...order, id: 'new', isBroadcasted: true };
    mockRefresh.mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await result.current.refreshOrders({ createdOrder });
      first.resolve([open]);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(result.current.openOrders).toEqual([createdOrder]);
  });

  it('advances deadlines while the window is blurred and polling fails', async () => {
    jest.useFakeTimers();
    const lastState = confirmedState({ ...order, timeBetweenParts: 30 });
    const start = lastState.t0;
    jest.setSystemTime((start - 20) * 1000);
    mockBalances.mockResolvedValue([{ ...open.fromToken, balanceParsed: '0' }]);
    mockRefresh
      .mockResolvedValueOnce([{ ...open, lastState }])
      .mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useSwapTwapOrders());
    const warning = () => result.current.warningsByOrderId[open.id];
    await act(async () => {});
    expect(warning()?.deadline).toBe(start);
    setVisibility(false);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(warning()).toMatchObject({ partNumber: 1, deadline: start + 30 });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(warning()).toMatchObject({ partNumber: 2, deadline: start + 60 });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(31_000);
    });
    expect(warning()).toBeUndefined();
    expect(mockRefresh).toHaveBeenCalledTimes(6);
    setVisibility(true);
    await act(async () => {});
    expect(result.current.nowMs).toBe(Date.now());
    expect(warning()).toBeUndefined();
  });

  it.each([ESwapTwapPartStatus.OPEN, ESwapTwapPartStatus.PENDING])(
    'times the valid successor of a cached %s part with no end',
    async (status) => {
      jest.useFakeTimers();
      const state = confirmedState({ ...order, timeBetweenParts: 30 });
      const [first, second] = state.parts;
      const parts = [{ ...first, status, validTo: 0 }, second];
      const lastState = { ...state, parts };
      jest.setSystemTime(second.validFrom * 1000 - 1);
      mockBalances.mockResolvedValue([
        { ...open.fromToken, balanceParsed: '0' },
      ]);
      mockRefresh
        .mockResolvedValueOnce([{ ...open, lastState }])
        .mockRejectedValue(new Error('offline'));
      const { result } = renderHook(() => useSwapTwapOrders());
      const warning = () => result.current.warningsByOrderId[open.id];
      const progress = () =>
        getTwapDisplayProgress(lastState, result.current.nowMs);
      await act(async () => {});
      expect(warning()).toMatchObject({
        partNumber: 2,
        deadline: second.validFrom,
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1);
      });
      expect(progress()).toMatchObject({
        currentPartIndex: 2,
        nextPartTime: second.validFrom,
      });
      expect(warning()).toMatchObject({
        kind: 'balance',
        partNumber: 2,
        deadline: second.validTo,
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(30_000);
      });
      expect(warning()).toBeUndefined();
      expect(progress()).toMatchObject({
        currentPartIndex: 2,
        nextPartTime: undefined,
        remainingParts: 2,
        skippedParts: 0,
      });
    },
  );

  it('advances a card without funding data only at its next window', async () => {
    jest.useFakeTimers();
    const short = { ...order, timeBetweenParts: 30 };
    const state = confirmedState(short);
    jest.setSystemTime(state.t0 * 1000);
    mockRefresh
      .mockResolvedValueOnce([{ ...short, lastState: state }])
      .mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useSwapTwapOrders());
    await act(async () => {});
    const progress = () => getTwapDisplayProgress(state, result.current.nowMs);
    expect(progress().currentPartIndex).toBe(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(29_999);
    });
    expect(result.current.nowMs).toBe(state.t0 * 1000);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(progress()).toMatchObject({
      currentPartIndex: 2,
      nextPartTime: state.t0 + 30,
      skippedParts: 0,
      remainingParts: 2,
    });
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
    setVisibility(false);
    setVisibility(true);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5 * 60_000);
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('does not refetch while disabled', async () => {
    renderHook(() => useSwapTwapOrders({ enabled: false }));
    setVisibility(false);
    setVisibility(true);
    await act(async () => {});
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
