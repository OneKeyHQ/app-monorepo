/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import SwapTwapContainer from './SwapTwapContainer';

const mockToken = (symbol: string) =>
  ({
    symbol,
    networkId: 'evm--1',
    contractAddress: `0x${symbol}`,
  }) as ISwapToken;
const mockOrder = (id: string, from: string, to: string) =>
  ({
    id,
    fromToken: mockToken(from),
    toToken: mockToken(to),
  }) as ISwapTwapLocalOrder;
const mockOpenOrders = [
  mockOrder('open ETH', 'USDC', 'ETH'),
  mockOrder('open BTC', 'USDT', 'BTC'),
];
const mockHistoryOrders = [
  mockOrder('done BTC', 'BTC', 'USDT'),
  mockOrder('done ETH', 'ETH', 'USDC'),
];
const mockOrderTime = 1_700_000_000_000;
let mockOrders: ISwapTwapLocalOrder[] = [];
let mockOnlyCurrentTokens = false;
let mockAmount = '';
let mockPressPosition: ((token: ISwapToken) => void) | undefined;
const mockListMounts = jest.fn();
const mockScrollTo = jest.fn();

jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  const Stack = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );
  return {
    EPageType: { modal: 'modal' },
    Keyboard: {
      AwareScrollView: forwardRef(
        ({ children }: { children?: ReactNode }, ref) => {
          useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
          return <div>{children}</div>;
        },
      ),
    },
    ScrollView: Stack,
    SizableText: Stack,
    XStack: Stack,
    YStack: Stack,
    useMedia: () => ({ gtLg: false }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('react-intl', () => ({ useIntl: () => ({}) }));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapActions: () => ({ current: {} }),
  useSwapFromTokenAmountAtom: () => [{}, jest.fn()],
  useSwapToTokenAmountAtom: () => [{}, jest.fn()],
  useSwapProEnableCurrentSymbolAtom: () => [mockOnlyCurrentTokens],
}));
jest.mock('../components/SwapPreQuoteIntro', () => ({}));
jest.mock('../components/SwapThirdPartyNotice', () => ({}));
jest.mock('../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({}),
}));
jest.mock('../pages/components/SwapAmountKeypadContext', () => ({
  useSwapAmountKeypadPane: () => ({}),
}));
jest.mock('../pages/components/SwapHeaderRightActionContainer', () => ({}));
jest.mock('../pages/components/SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryScrollToTop: () => undefined,
}));
jest.mock('../pages/components/SwapProTabListContainer', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  function MockLists({
    onTokenPress,
    customOpenOrdersContent,
    customOrderHistoryContent,
  }: {
    onTokenPress: (token: ISwapToken) => void;
    customOpenOrdersContent: ReactNode;
    customOrderHistoryContent: ReactNode;
  }) {
    mockPressPosition = onTokenPress;
    useEffect(() => {
      mockListMounts();
    }, []);
    return (
      <div data-testid="lists">
        {customOpenOrdersContent}
        {customOrderHistoryContent}
      </div>
    );
  }
  return { __esModule: true, default: MockLists };
});
jest.mock('../pages/components/SwapQuoteInput', () => () => null);
jest.mock('../pages/components/SwapTipsContainer', () => () => null);
jest.mock('./components/TwapFormControls', () => ({
  TwapPriceProtectionCard: () => null,
  TwapProviderAndActionSection: () => null,
  TwapScheduleControls: () => null,
}));
jest.mock('./components/TwapOrderListPanel', () => ({
  TwapDesktopOrderPanel: ({
    openOrders,
    historyOrders,
    nowMs,
  }: {
    openOrders: ISwapTwapLocalOrder[];
    historyOrders: ISwapTwapLocalOrder[];
    nowMs: number;
  }) => (
    <div data-testid="orders beside" data-now-ms={nowMs}>
      {[...openOrders, ...historyOrders].map(({ id }) => id).join()}
    </div>
  ),
  TwapOrderList: ({
    type,
    orders,
    nowMs,
  }: {
    type: string;
    orders: ISwapTwapLocalOrder[];
    nowMs: number;
  }) => (
    <span data-testid={type} data-now-ms={nowMs}>
      {orders.length ? orders.map(({ id }) => id).join() : type}
    </span>
  ),
}));
jest.mock('./components/TwapSchedulePreview', () => ({
  TwapSchedulePreviewCard: () => <div data-testid="schedule beside" />,
}));
jest.mock('./dialogs/TwapReviewDialog', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/background/instance/backgroundApiProxy',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({}));
jest.mock('./hooks/useSwapTwapOrders', () => ({
  ...jest.requireActual<typeof import('./hooks/useSwapTwapOrders')>(
    './hooks/useSwapTwapOrders',
  ),
  useSwapTwapOrders: () => ({
    hasOrders: mockOrders.length > 0,
    nowMs: mockOrderTime,
    loading: false,
    getOrderFunding: jest.fn(),
    openOrders: mockOrders.filter((order) => mockOpenOrders.includes(order)),
    historyOrders: mockOrders.filter((order) =>
      mockHistoryOrders.includes(order),
    ),
  }),
}));
jest.mock('./hooks/useSwapTwapQuote', () => ({
  useSwapTwapQuote: () => ({
    fromAmount: mockAmount,
    fromToken: mockToken('USDC'),
    toToken: mockToken('ETH'),
  }),
}));

const LANDSCAPE = { isHidden: false, isEven: true, topInset: 64 };
const UPRIGHT = { isHidden: true, isEven: true, topInset: 0 };
const selectToken = jest.fn();

function container(pane: typeof LANDSCAPE | undefined, amount = '') {
  mockAmount = amount;
  const Container = SwapTwapContainer as unknown as (
    props: Record<string, unknown>,
  ) => ReactNode;
  // A new amount reaches the memoized container as a new prop here.
  return <Container pane={pane} amount={amount} onTokenPress={selectToken} />;
}

const shown = () =>
  ['orders beside', 'schedule beside', 'lists'].filter((id) =>
    screen.queryByTestId(id),
  );

describe('the TWAP orders on a tablet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOrders = [];
    mockOnlyCurrentTokens = false;
  });

  it.each([
    ['in landscape', LANDSCAPE],
    ['upright', UPRIGHT],
    ['on a phone', undefined],
  ])(
    'follow the "current tokens" switch above the lists below the form, %s',
    (_held, pane) => {
      mockOrders = [...mockOpenOrders, ...mockHistoryOrders];
      const view = render(container(pane));
      expect(screen.getByTestId('open').textContent).toBe('open ETH,open BTC');
      mockOnlyCurrentTokens = true;
      view.unmount();
      render(container(pane));
      expect(screen.getByTestId('open').textContent).toBe('open ETH');
      expect(screen.getByTestId('history').textContent).toBe('done ETH');
    },
  );

  it('are all listed beside the form, where there is no such switch', () => {
    mockOrders = [...mockOpenOrders, ...mockHistoryOrders];
    mockOnlyCurrentTokens = true;
    render(container(LANDSCAPE));
    expect(screen.getByTestId('orders beside').textContent).toBe(
      'open ETH,open BTC,done BTC,done ETH',
    );
  });

  it('uses the same order clock beside and below the form without funding warnings', () => {
    mockOrders = mockOpenOrders;
    render(container(LANDSCAPE));
    for (const id of ['orders beside', 'open']) {
      expect(screen.getByTestId(id).getAttribute('data-now-ms')).toBe(
        String(mockOrderTime),
      );
    }
  });

  it('are listed below the form too, with or without an amount', () => {
    const view = render(container(LANDSCAPE));
    expect(shown()).toEqual(['orders beside', 'lists']);
    expect(screen.getByTestId('lists').textContent).toBe('openhistory');
    view.rerender(container(LANDSCAPE, '1'));
    expect(shown()).toEqual(['schedule beside', 'lists']);
    view.rerender(container(UPRIGHT, '1'));
    expect(shown()).toEqual(['lists']);
    view.rerender(container(UPRIGHT));
    expect(shown()).toEqual(['lists']);
    expect(mockListMounts).toHaveBeenCalledTimes(1);
  });

  it('leave the list hidden on phones while an amount is typed', () => {
    const view = render(container(undefined));
    expect(shown()).toEqual(['lists']);
    view.rerender(container(undefined, '1'));
    expect(shown()).toEqual([]);
  });

  it('return to the form when a position below it is picked', () => {
    render(container(LANDSCAPE));
    const token = { symbol: 'ETH' } as ISwapToken;
    act(() => mockPressPosition?.(token));
    expect(selectToken).toHaveBeenCalledWith(token);
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });
});
