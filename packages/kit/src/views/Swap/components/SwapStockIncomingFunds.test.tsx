/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type {
  ISwapToken,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import {
  SwapStockIncomingFunds,
  useSwapStockIncomingFunds,
} from './SwapStockIncomingFunds';

const mockPushModal = jest.fn();
let mockPendingList: ISwapTxHistory[] = [];
let mockIsFocused = true;
let mockWindowFocused = true;
const mockAppStateListeners = new Set<(state: unknown) => void>();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  filterSwapHistoryPendingList: (list: (ISwapTxHistory | null)[]) =>
    list.filter(Boolean),
  useInAppNotificationAtom: () => [{ swapHistoryPendingList: mockPendingList }],
}));
jest.mock('@onekeyhq/components', () => ({
  XStack: ({
    children,
    onPress,
  }: PropsWithChildren<{ onPress?: () => void }>) =>
    onPress ? (
      <button type="button" onClick={onPress}>
        {children}
      </button>
    ) : (
      <span>{children}</span>
    ),
  SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
  NumberSizeableText: ({ children }: PropsWithChildren) => (
    <span>{children}</span>
  ),
  Icon: () => null,
  Spinner: () => null,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockIsFocused,
}));
// The real visibility signal runs as the desktop build, fed by a fake
// Electron window below.
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<{ default: object }>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isDesktop: true,
    isNative: false,
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: mockPushModal }),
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

// Electron sends the app state undefined when the window enters or leaves
// fullscreen, while the window keeps focus.
function sendAppState(state: 'active' | 'background' | undefined) {
  if (state) mockWindowFocused = state === 'active';
  act(() => {
    mockAppStateListeners.forEach((listener) => listener(state));
  });
}

function renderIncomingFunds() {
  return renderHook(() =>
    useSwapStockIncomingFunds({ token: usdt, receiverAddress: receiver }),
  );
}

it('opens the latest swap from the incoming row while keeping the stock pill compact', () => {
  const orders = [
    createOrder('latest', PENDING),
    createOrder('older', PENDING),
  ];
  const onOpen = jest.fn();
  const props = {
    token: usdt,
    funds: {
      phase: 'pending' as const,
      orders,
      totalAmount: '4',
      arrivedKeys: [],
    },
    onOpen,
  };
  const { rerender } = render(<SwapStockIncomingFunds {...props} />);
  expect(screen.getByRole('button').textContent).not.toContain(
    ETranslations.perp_account_action_transfer_in,
  );

  rerender(<SwapStockIncomingFunds {...props} layout="row" />);
  const row = screen.getByRole('button');
  expect(row.textContent).toContain(
    ETranslations.perp_account_action_transfer_in,
  );
  expect(row.textContent).toContain('4');
  expect(row.textContent).toContain(ETranslations.swap_history_status_pending);
  fireEvent.click(row);
  expect(mockPushModal).toHaveBeenCalledWith(EModalRoutes.SwapModal, {
    screen: EModalSwapRoutes.SwapHistoryDetail,
    params: { txHistoryOrderId: 'latest', txHistoryList: orders },
  });
  expect(onOpen).toHaveBeenCalledTimes(1);
});

describe('useSwapStockIncomingFunds', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockIsFocused = true;
    mockWindowFocused = true;
    mockAppStateListeners.clear();
    Object.assign(globalThis, {
      desktopApi: {
        isFocused: () => mockWindowFocused,
        onAppState: (listener: (state: unknown) => void) => {
          mockAppStateListeners.add(listener);
          return () => {
            mockAppStateListeners.delete(listener);
          };
        },
      },
    });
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
    sendAppState('background');
    mockPendingList = [createOrder('mine', SUCCESS)];
    rerender();
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(result.current.funds?.phase).toBe('arrived');

    sendAppState('active');
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current.funds).toBeUndefined();
  });

  it('keeps the arrival window running across a desktop fullscreen toggle', () => {
    mockPendingList = [createOrder('mine', PENDING)];
    const { result, rerender } = renderIncomingFunds();
    mockPendingList = [createOrder('mine', SUCCESS)];
    rerender();
    sendAppState(undefined);
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current.funds).toBeUndefined();
  });
});
