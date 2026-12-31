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

type IQuery = { userAddress: string };
const mockGet = jest.fn<Promise<ISwapTwapLocalOrder[]>, [IQuery]>();
const mockRefresh = jest.fn<Promise<ISwapTwapLocalOrder[]>, [IQuery]>();
const mockBalances = jest.fn<
  Promise<
    {
      networkId: string;
      contractAddress: string;
      balanceParsed: string;
      price?: string;
    }[]
  >,
  []
>();
let mockAddress: string | undefined;
let mockFocused: boolean;
const { atom, createStore, useAtom } =
  jest.requireActual<typeof import('jotai')>('jotai');
let mockStore: ReturnType<typeof createStore>;
const mockOrders = atom<ISwapTwapLocalOrder[]>([]);
let mockSelectionReady: boolean;
let mockSelectedAccountId: string | undefined;

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useAccountSelectorStorageInitDoneAtom: () => [mockSelectionReady],
  useActiveAccount: () => ({
    activeAccount: { ready: true, account: { id: 'account' } },
  }),
  useIsAccountSelectorActiveAccountInitDone: () => mockSelectionReady,
  useSelectedAccount: () => ({
    selectedAccount: { othersWalletAccountId: mockSelectedAccountId },
  }),
}));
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
  useSwapAddressInfo: () => ({
    address: mockAddress,
    accountInfo: { account: { id: 'account' } },
  }),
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
    mockSelectionReady = true;
    mockSelectedAccountId = 'account';
    mockAddress = order.userAddress;
    mockFocused = true;
    mockGet.mockResolvedValue([]);
    mockRefresh.mockResolvedValue([]);
    mockBalances.mockResolvedValue([]);
  });

  it('waits for the current selector to initialize before using a persisted account', async () => {
    mockSelectionReady = false;
    mockStore.set(mockOrders, [open]);
    const { result, rerender } = renderHook(() => useSwapTwapOrders());
    await act(async () => {});
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.loading).toBe(true);
    mockSelectionReady = true;
    rerender();
    await act(async () => {});
    expect(mockRefresh).toHaveBeenCalledWith({
      userAddress: order.userAddress,
    });
  });

  it('hides a retained active account after the selection is cleared', async () => {
    mockSelectedAccountId = undefined;
    mockStore.set(mockOrders, [open]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await act(async () => {});
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it('shares list funding only for an open order in the same wallet, network, token and spender', async () => {
    mockBalances.mockResolvedValue([
      { ...open.fromToken, balanceParsed: '0', price: '1.01' },
    ]);
    mockRefresh.mockResolvedValue([open]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.warningsByOrderId[open.id]?.kind).toBe('balance'),
    );
    const { getOrderFunding } = result.current;
    expect(getOrderFunding(open)).toMatchObject({
      balance: '0',
      balanceDecimals: 6,
      price: '1.01',
    });
    expect(
      getOrderFunding({
        ...open,
        fromToken: { ...open.fromToken, decimals: 3 },
      }),
    ).toBeUndefined();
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

  it('retries an unconfirmed empty snapshot and shows a successful empty result', async () => {
    const remote = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockRejectedValue(new Error('local read failed'));
    mockRefresh
      .mockRejectedValueOnce(new Error('offline'))
      .mockReturnValueOnce(remote.promise);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() => expect(result.current.onRetry).toBeDefined());
    await act(async () => {
      result.current.onRetry?.();
    });
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(true);
    expect(result.current.onRetry).toBeUndefined();
    await act(async () => remote.resolve([]));
    expect(result.current.onRetry).toBeUndefined();
    expect(result.current.loading).toBe(false);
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

  it('moves a confirmed cancellation into history but still polls for the actual fills', async () => {
    jest.useFakeTimers();
    try {
      const acknowledged = { ...open, manualCancel: true };
      mockRefresh
        .mockResolvedValueOnce([acknowledged])
        .mockResolvedValueOnce([cancelled]);
      const { result } = renderHook(() =>
        useSwapTwapOrders({ watchForNewOrders: false }),
      );
      await waitFor(() =>
        expect(result.current.historyOrders).toEqual([acknowledged]),
      );
      expect(result.current.openOrders).toEqual([]);
      expect(mockBalances).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTimeAsync(15_000));
      expect(result.current.historyOrders).toEqual([cancelled]);
      await act(async () => jest.advanceTimersByTimeAsync(15_000));
      expect(mockRefresh).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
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
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.historyOrders).toEqual([]);
    await waitFor(() => expect(result.current.openOrders).toEqual([other]));
    await act(async () => old.resolve([open]));
    expect(result.current.openOrders).toEqual([other]);
    mockAddress = undefined;
    rerender();
    expect(result.current.historyOrders).toEqual([]);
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

  it('waits for CoW indexing before publishing a newly broadcast order without replaying stale siblings (OK-70580)', async () => {
    mockRefresh.mockResolvedValueOnce([cancelled]);
    const { result } = renderHook(() => useSwapTwapOrders());
    await waitFor(() =>
      expect(result.current.historyOrders).toEqual([cancelled]),
    );
    const createdOrder = { ...order, id: 'new', isBroadcasted: true };
    const indexedOrder = { ...createdOrder, lastState: open.lastState };
    const refresh = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValueOnce([createdOrder, open]);
    mockRefresh.mockReturnValueOnce(refresh.promise);
    await act(async () => {
      void result.current.refreshOrders({ createdOrder });
    });
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.historyOrders).toEqual([cancelled]);
    await act(async () => refresh.resolve([indexedOrder, cancelled]));
    expect(result.current.openOrders).toEqual([indexedOrder]);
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
    const indexedOrder = { ...createdOrder, lastState: open.lastState };
    await act(async () => {
      void result.current.refreshOrders({ createdOrder });
      initial.resolve([open]);
    });
    expect(result.current.openOrders).toEqual([]);
    expect(result.current.historyOrders).toEqual([cancelled]);
    await act(async () => latest.resolve([indexedOrder, cancelled]));
    expect(result.current.openOrders).toEqual([indexedOrder]);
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
    expect(mockRefresh).toHaveBeenLastCalledWith({ userAddress: '0xdef' });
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

  it('preserves the first offline fallback across tab and visibility changes', async () => {
    const first = Promise.withResolvers<ISwapTwapLocalOrder[]>();
    mockGet.mockResolvedValue([open]);
    // The background shares one request per wallet.
    mockRefresh.mockReturnValue(first.promise);
    const { result, rerender } = renderHook(
      (watchForNewOrders) => useSwapTwapOrders({ watchForNewOrders }),
      { initialProps: false },
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    rerender(true);
    setVisibility(false);
    setVisibility(true);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await act(async () => first.reject(new Error('offline')));
    expect(result.current.loading).toBe(false);
    expect(result.current.openOrders).toEqual([open]);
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
