/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type {
  IFetchLimitOrderRes,
  ISwapTxHistory,
} from '@onekeyhq/shared/types/swap/types';
import {
  EProtocolOfExchange,
  ESwapLimitOrderStatus,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';

import SwapMarketHistoryList from './SwapMarketHistoryList';

const DAY = 24 * 60 * 60 * 1000;
const NOON = new Date(2026, 11, 10, 12).getTime();

let mockTrades: ISwapTxHistory[] = [];
let mockLimitOrders: IFetchLimitOrderRes[] = [];
let mockShowLimitOrders = true;
let mockIsNativeIOS = false;
// The app hands the same intl and navigation objects to every render.
const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
const mockNavigation = {};
const mockTradeRowRender = jest.fn();
// Limit orders arrive through a subscribed atom, so a write re-renders the
// list from inside without its parent rendering.
const mockLimitOrderListeners = new Set<() => void>();
const mockSubscribeLimitOrders = (listener: () => void) => {
  mockLimitOrderListeners.add(listener);
  return () => {
    mockLimitOrderListeners.delete(listener);
  };
};
function writeLimitOrders(orders: IFetchLimitOrderRes[]) {
  act(() => {
    mockLimitOrders = orders;
    mockLimitOrderListeners.forEach((listener) => listener());
  });
}

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isNativeIOS() {
      return mockIsNativeIOS;
    },
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Stack = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  type ISection = { title: string; data: unknown[] };
  return {
    Empty: () => <div>empty</div>,
    Heading: Stack,
    Skeleton: Stack,
    Stack,
    XStack: Stack,
    YStack: Stack,
    useSafeAreaInsets: () => ({ bottom: 0 }),
    SectionList: ({
      sections,
      scrollEnabled = true,
      renderItem,
      renderSectionHeader,
      ListEmptyComponent,
    }: {
      sections: ISection[];
      scrollEnabled?: boolean;
      renderItem: (info: { item: unknown }) => ReactNode;
      renderSectionHeader: (info: { section: ISection }) => ReactNode;
      ListEmptyComponent: ReactNode;
    }) =>
      sections.length
        ? sections.map((section) => (
            <section key={section.title} data-scroll-enabled={scrollEnabled}>
              {renderSectionHeader({ section })}
              {section.data.map((item, index) => (
                <div key={index}>{renderItem({ item })}</div>
              ))}
            </section>
          ))
        : ListEmptyComponent,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => mockIntl,
}));
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({}));
jest.mock('@onekeyhq/kit/src/components/NotificationEnableAlert', () => ({
  NotificationEnableAlert: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => {
  const { useSyncExternalStore } =
    jest.requireActual<typeof import('react')>('react');
  return {
    useNotificationsAtom: () => [{}],
    useInAppNotificationAtom: () => [
      {
        swapLimitOrders: useSyncExternalStore(
          mockSubscribeLimitOrders,
          () => mockLimitOrders,
        ),
      },
    ],
  };
});
jest.mock('../../hooks/useSwapLocalDataVisibility', () => ({
  useSwapLimitOrdersLocalDataVisibility: () => ({
    shouldShowSwapLimitOrders: mockShowLimitOrders,
  }),
}));
jest.mock('../../hooks/useSwapMarketHistoryList', () => ({
  useSwapMarketHistoryList: () => ({ swapTxHistoryList: mockTrades }),
}));
jest.mock('./SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryTradeAgainHandler: () => undefined,
}));
jest.mock('./SwapHistoryClearButton', () => ({
  __esModule: true,
  default: ({
    scope,
    triggerVariant,
  }: {
    scope: string;
    triggerVariant: string;
  }) => <b>{`clear ${scope} ${triggerVariant}`}</b>,
}));
jest.mock('../../components/SwapTxHistoryListCell', () => ({
  __esModule: true,
  default: ({ item }: { item: ISwapTxHistory }) => {
    mockTradeRowRender(item.swapInfo.orderId);
    return <i>{item.swapInfo.orderId}</i>;
  },
  SwapLimitOrderHistoryListCell: ({
    item,
    onClickCell,
  }: {
    item: IFetchLimitOrderRes;
    onClickCell: () => void;
  }) => (
    <button type="button" onClick={onClickCell}>
      <i>{item.orderId}</i>
    </button>
  ),
}));

function trade(orderId: string, created: number, status: ESwapTxHistoryStatus) {
  return {
    protocol: EProtocolOfExchange.SWAP,
    status,
    date: { created, updated: created },
    baseInfo: { fromToken: {}, toToken: {} },
    swapInfo: { orderId },
    txInfo: {},
  } as ISwapTxHistory;
}

function limitOrder(
  orderId: string,
  createdAt: number,
  status: ESwapLimitOrderStatus,
) {
  return { orderId, createdAt, status } as IFetchLimitOrderRes;
}

const sections = () =>
  [...document.querySelectorAll('section')].map((section) =>
    [...section.querySelectorAll('i')].map((row) => row.textContent),
  );

describe('SwapMarketHistoryList', () => {
  beforeEach(() => {
    mockIsNativeIOS = false;
    mockShowLimitOrders = true;
    mockTrades = [
      trade('pending', NOON - 2 * DAY, ESwapTxHistoryStatus.PENDING),
      trade('late', NOON + 2000, ESwapTxHistoryStatus.SUCCESS),
      trade('early', NOON - 2000, ESwapTxHistoryStatus.SUCCESS),
    ];
    mockLimitOrders = [
      limitOrder('filled', NOON, ESwapLimitOrderStatus.FULFILLED),
      limitOrder('open', NOON, ESwapLimitOrderStatus.OPEN),
      limitOrder('expired', NOON - DAY, ESwapLimitOrderStatus.EXPIRED),
    ];
    mockTradeRowRender.mockClear();
  });

  it('leaves vertical drags to the iOS trade page only for embedded history', () => {
    mockIsNativeIOS = true;
    const view = render(<SwapMarketHistoryList isEmbeddedTab />);
    const scrollEnabled = () =>
      screen.getByText('late').closest('section')?.dataset.scrollEnabled;
    expect(scrollEnabled()).toBe('false');
    view.rerender(<SwapMarketHistoryList />);
    expect(scrollEnabled()).toBe('true');
    mockIsNativeIOS = false;
    view.rerender(<SwapMarketHistoryList isEmbeddedTab />);
    expect(scrollEnabled()).toBe('true');
  });

  it('puts finished limit orders among the trades of their day', () => {
    const onLimitOrderPress = jest.fn();
    render(<SwapMarketHistoryList onLimitOrderPress={onLimitOrderPress} />);
    expect(sections()).toEqual([
      ['pending'],
      ['late', 'filled', 'early'],
      ['expired'],
    ]);
    fireEvent.click(screen.getByText('filled'));
    expect(onLimitOrderPress).toHaveBeenCalledWith(mockLimitOrders[0]);
  });

  it('lists trades alone unless the caller opens limit orders', () => {
    render(<SwapMarketHistoryList />);
    expect(sections()).toEqual([['pending'], ['late', 'early']]);
  });

  it("leaves out another account's limit orders", () => {
    mockShowLimitOrders = false;
    render(<SwapMarketHistoryList onLimitOrderPress={jest.fn()} />);
    expect(sections()).toEqual([['pending'], ['late', 'early']]);
  });

  // Clearing removes trades only: limit orders come from the provider.
  it('offers to clear only while there are trades', () => {
    const list = (
      <SwapMarketHistoryList onLimitOrderPress={jest.fn()} clearScope="swap" />
    );
    const view = render(list);
    expect(screen.queryAllByText('clear swap icon')).toHaveLength(1);
    view.unmount();
    mockTrades = [];
    render(list);
    expect(sections()).toEqual([['filled'], ['expired']]);
    expect(screen.queryByText('clear swap icon')).toBeNull();
  });

  // A full history is 300 trades laid out inside the page, so drawing them
  // again on unrelated updates made every tap on iPad wait.
  it('does not draw the trades again when its parent renders', () => {
    const onLimitOrderPress = jest.fn();
    const view = render(
      <SwapMarketHistoryList
        onLimitOrderPress={onLimitOrderPress}
        clearScope="swap"
      />,
    );
    mockTradeRowRender.mockClear();
    view.rerender(
      <SwapMarketHistoryList
        onLimitOrderPress={onLimitOrderPress}
        clearScope="swap"
      />,
    );
    expect(mockTradeRowRender).not.toHaveBeenCalled();
  });

  it('does not draw the trades again for an equal copy of the limit orders', () => {
    render(<SwapMarketHistoryList onLimitOrderPress={jest.fn()} />);
    mockTradeRowRender.mockClear();
    writeLimitOrders(mockLimitOrders.map((order) => ({ ...order })));
    expect(mockTradeRowRender).not.toHaveBeenCalled();
  });

  it('shows a limit order once it finishes and opens the latest copy', () => {
    const onLimitOrderPress = jest.fn();
    render(<SwapMarketHistoryList onLimitOrderPress={onLimitOrderPress} />);
    const finished = mockLimitOrders.map((order) =>
      order.orderId === 'open'
        ? { ...order, status: ESwapLimitOrderStatus.FULFILLED }
        : order,
    );
    writeLimitOrders(finished);
    expect(sections()).toEqual([
      ['pending'],
      ['late', 'filled', 'open', 'early'],
      ['expired'],
    ]);
    fireEvent.click(screen.getByText('open'));
    expect(onLimitOrderPress).toHaveBeenCalledWith(finished[1]);
  });
});
