/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import type {
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapStockIncomingFunds } from './SwapStockIncomingFunds';

let mockPendingList: ISwapTxHistory[] = [];
let mockIsFocused = true;
let mockAppVisible = true;
const mockVisibilityListeners = new Set<(visible: boolean) => void>();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  filterSwapHistoryPendingList: (list: (ISwapTxHistory | null)[]) =>
    list.filter(Boolean),
  useInAppNotificationAtom: () => [{ swapHistoryPendingList: mockPendingList }],
}));
jest.mock('@onekeyhq/components', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockIsFocused,
}));
jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => mockAppVisible,
  onVisibilityStateChange: (listener: (visible: boolean) => void) => {
    mockVisibilityListeners.add(listener);
    return () => mockVisibilityListeners.delete(listener);
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));

const receiver = '0xreceiver';
const usdt: ISwapToken = {
  networkId: 'evm--56',
  contractAddress: '0xusdt',
  decimals: 18,
  symbol: 'USDT',
};

function createOrder(
  orderId: string,
  status: ESwapTxHistoryStatus,
  toToken = usdt,
  toAmount = '2',
): ISwapTxHistory {
  return {
    protocol: EProtocolOfExchange.SWAP,
    status,
    currency: '$',
    accountInfo: {
      sender: { networkId: 'evm--1' },
      receiver: { networkId: toToken.networkId },
    },
    baseInfo: {
      fromToken: usdt,
      toToken,
      fromAmount: '1',
      toAmount,
    },
    txInfo: { txId: orderId, sender: receiver, receiver },
    swapInfo: { orderId },
    date: { created: 1, updated: 1 },
  } as unknown as ISwapTxHistory;
}

const { PENDING, SUCCESS } = ESwapTxHistoryStatus;

function renderIncomingFunds() {
  return renderHook(() =>
    useSwapStockIncomingFunds({ token: usdt, receiverAddress: receiver }),
  );
}

describe('useSwapStockIncomingFunds', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockIsFocused = true;
    mockAppVisible = true;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('hides an arrival after 3s even while unrelated orders keep updating', () => {
    const otherToken = { ...usdt, contractAddress: '0xother', symbol: 'X' };
    mockPendingList = [createOrder('mine', ESwapTxHistoryStatus.PENDING)];
    const { result, rerender } = renderIncomingFunds();
    expect(result.current.funds?.phase).toBe('pending');

    mockPendingList = [createOrder('mine', ESwapTxHistoryStatus.SUCCESS)];
    rerender();
    expect(result.current.funds?.phase).toBe('arrived');

    // Another order's polling replaces the list every second.
    for (let i = 0; i < 4; i += 1) {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      mockPendingList = [
        createOrder('mine', ESwapTxHistoryStatus.SUCCESS),
        createOrder(`other-${i}`, ESwapTxHistoryStatus.PENDING, otherToken),
      ];
      rerender();
    }
    expect(result.current.funds).toBeUndefined();
  });

  it('matches orders to the balance account address it is given', () => {
    mockPendingList = [createOrder('mine', PENDING)];
    const { result } = renderIncomingFunds();
    expect(result.current.funds?.phase).toBe('pending');
  });

  it('starts the arrival window once the screen is in front', () => {
    mockPendingList = [createOrder('mine', PENDING)];
    const { result, rerender } = renderIncomingFunds();
    mockIsFocused = false;
    mockPendingList = [createOrder('mine', SUCCESS)];
    rerender();
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(result.current.funds?.phase).toBe('arrived');

    mockIsFocused = true;
    rerender();
    act(() => {
      jest.advanceTimersByTime(2999);
    });
    expect(result.current.funds?.phase).toBe('arrived');
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.funds).toBeUndefined();
  });

  it('does not add an earlier arrival to a later one', () => {
    mockPendingList = [
      createOrder('a', PENDING, usdt, '10'),
      createOrder('b', PENDING, usdt, '20'),
    ];
    const { result, rerender } = renderIncomingFunds();
    expect(result.current.funds?.totalAmount).toBe('30');

    mockPendingList = [
      createOrder('a', SUCCESS, usdt, '10'),
      createOrder('b', PENDING, usdt, '20'),
    ];
    rerender();
    expect(result.current.funds).toMatchObject({
      phase: 'pending',
      totalAmount: '20',
    });
    act(() => {
      jest.advanceTimersByTime(60_000);
    });

    mockPendingList = [
      createOrder('a', SUCCESS, usdt, '10'),
      createOrder('b', SUCCESS, usdt, '20'),
    ];
    rerender();
    expect(result.current.funds).toMatchObject({
      phase: 'arrived',
      totalAmount: '20',
    });
  });

  it('keeps the other failures when one is opened', () => {
    const { FAILED } = ESwapTxHistoryStatus;
    mockPendingList = [
      createOrder('a', PENDING, usdt, '10'),
      createOrder('b', PENDING, usdt, '20'),
    ];
    const { result, rerender } = renderIncomingFunds();
    mockPendingList = [
      createOrder('a', FAILED, usdt, '10'),
      createOrder('b', FAILED, usdt, '20'),
    ];
    rerender();
    expect(result.current.funds).toMatchObject({
      phase: 'failed',
      totalAmount: '30',
    });
    const opened = result.current.funds?.orders[0]?.swapInfo.orderId;

    act(() => {
      result.current.onOpen();
    });

    expect(result.current.funds?.phase).toBe('failed');
    expect(
      result.current.funds?.orders.map((order) => order.swapInfo.orderId),
    ).toEqual([opened === 'a' ? 'b' : 'a']);

    act(() => {
      result.current.onOpen();
    });
    expect(result.current.funds).toBeUndefined();
  });

  it('gives each arrival its own 3s', () => {
    mockPendingList = [
      createOrder('a', PENDING, usdt, '10'),
      createOrder('b', PENDING, usdt, '20'),
    ];
    const { result, rerender } = renderIncomingFunds();
    mockPendingList = [
      createOrder('a', SUCCESS, usdt, '10'),
      createOrder('b', PENDING, usdt, '20'),
    ];
    rerender();
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    mockPendingList = [
      createOrder('a', SUCCESS, usdt, '10'),
      createOrder('b', SUCCESS, usdt, '20'),
    ];
    rerender();
    expect(result.current.funds).toMatchObject({
      phase: 'arrived',
      totalAmount: '30',
    });

    act(() => {
      jest.advanceTimersByTime(1100);
    });
    expect(result.current.funds).toMatchObject({
      phase: 'arrived',
      totalAmount: '20',
    });
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(result.current.funds).toBeUndefined();
  });

  it('holds an arrival while the app is in the background', () => {
    mockPendingList = [createOrder('mine', PENDING)];
    const { result, rerender } = renderIncomingFunds();
    act(() => {
      mockAppVisible = false;
      mockVisibilityListeners.forEach((listener) => listener(false));
    });
    mockPendingList = [createOrder('mine', SUCCESS)];
    rerender();
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(result.current.funds?.phase).toBe('arrived');

    act(() => {
      mockAppVisible = true;
      mockVisibilityListeners.forEach((listener) => listener(true));
    });
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current.funds).toBeUndefined();
  });
});
