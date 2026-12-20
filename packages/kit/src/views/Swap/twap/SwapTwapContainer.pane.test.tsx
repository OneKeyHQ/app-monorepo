/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapTwapFormError } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type { ISwapTwapLocalOrder } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import SwapTwapContainer from './SwapTwapContainer';

const mockToken = (symbol: string) =>
  ({
    symbol,
    price: '1',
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
let mockOrders: ISwapTwapLocalOrder[] = [];
let mockDesktop = false;
let mockAmount = '';
let mockPressPosition: ((token: ISwapToken) => void) | undefined;
const mockListMounts = jest.fn();
const mockScrollTo = jest.fn();
const mockDismissKeyboard = jest.fn<void, []>();
const mockShowTwapRateChartDialog = jest.fn<void, [unknown]>();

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
    Stack: ({
      children,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    ScrollView: Stack,
    SizableText: Stack,
    XStack: Stack,
    YStack: Stack,
    useMedia: () => ({ gtLg: mockDesktop }),
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
  },
}));
jest.mock('@onekeyhq/shared/src/keyboard', () => ({
  dismissKeyboard: () => mockDismissKeyboard(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapActions: () => ({ current: {} }),
  useSwapFromTokenAmountAtom: () => [{}, jest.fn()],
  useSwapToTokenAmountAtom: () => [{}, jest.fn()],
  useSwapTwapRateInvertedAtom: () => [false, jest.fn()],
}));
jest.mock('../components/SwapPreQuoteIntro', () => ({}));
jest.mock('../components/SwapThirdPartyNotice', () => ({
  SwapThirdPartyNotice: () => <div data-testid="third-party-notice" />,
}));
jest.mock('../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({}),
}));
jest.mock('../pages/components/SwapAmountKeypadContext', () => ({
  useSwapAmountKeypadPane: () => ({}),
}));
jest.mock(
  '../pages/components/SwapHeaderRightActionContainer',
  () => () => null,
);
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
  TwapActionSection: ({ formError }: { formError: ESwapTwapFormError }) => (
    <span data-testid="form-error">{formError}</span>
  ),
  TwapPriceProtectionCard: ({
    input,
    onOpenRateChart,
  }: {
    input: { change: (field: 'rate', value: string) => void };
    onOpenRateChart?: () => void;
  }) => (
    <div>
      <button type="button" onClick={() => input.change('rate', '0')}>
        Invalid rate
      </button>
      {onOpenRateChart ? (
        <button
          type="button"
          data-testid="open-rate-chart"
          onClick={onOpenRateChart}
        >
          Open rate chart
        </button>
      ) : null}
    </div>
  ),
  TwapRateProviderRow: () => null,
  TwapScheduleControls: () => null,
}));
jest.mock('./components/TwapPairRateChart', () => ({
  TwapDesktopRateChart: ({
    protection,
  }: {
    protection?: { price: number };
  }) => <div data-testid="desktop rate">{protection?.price}</div>,
  showTwapRateChartDialog: (args: unknown) => mockShowTwapRateChartDialog(args),
}));
jest.mock('./components/TwapOrderListPanel', () => {
  const { SwapOrderTabsPanel } = jest.requireActual<
    typeof import('../components/SwapOrderTabsPanel')
  >('../components/SwapOrderTabsPanel');
  return {
    TwapDesktopOrderPanel: ({
      openOrders,
      historyOrders,
      rateTab,
    }: Record<'openOrders' | 'historyOrders', ISwapTwapLocalOrder[]> & {
      rateTab?: import('../components/SwapOrderTabsPanel').ISwapRateTab;
    }) =>
      rateTab ? (
        <SwapOrderTabsPanel rateTab={rateTab}>
          {(tab) => <span>{tab}</span>}
        </SwapOrderTabsPanel>
      ) : (
        <div data-testid="orders beside">
          {[...openOrders, ...historyOrders].map(({ id }) => id).join()}
        </div>
      ),
    TwapOrderList: ({
      type,
      orders,
    }: {
      type: string;
      orders: ISwapTwapLocalOrder[];
    }) => (
      <span data-testid={type}>
        {orders.length ? orders.map(({ id }) => id).join() : type}
      </span>
    ),
  };
});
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
    priceProtectionPercent: 5,
    formError: ESwapTwapFormError.NONE,
    fromToken: mockToken('USDC'),
    toToken: mockToken('ETH'),
  }),
}));

const LANDSCAPE = { isHidden: false, isEven: true, topInset: 64 };
const UPRIGHT = { isHidden: true, isEven: true, topInset: 0 };
const selectToken = jest.fn();

function container(
  pane: typeof LANDSCAPE | undefined,
  amount = '',
  showThirdPartyNotice = false,
) {
  mockAmount = amount;
  const Container = SwapTwapContainer as unknown as (
    props: Record<string, unknown>,
  ) => ReactNode;
  // A new amount reaches the memoized container as a new prop here.
  return (
    <Container
      pane={pane}
      amount={amount}
      showThirdPartyNotice={showThirdPartyNotice}
      onTokenPress={selectToken}
    />
  );
}

const shown = () =>
  ['desktop rate', 'orders beside', 'lists'].filter((id) =>
    screen.queryByTestId(id),
  );

describe('the TWAP orders on a tablet', () => {
  beforeEach(() => {
    mockDesktop = false;
    jest.clearAllMocks();
    mockOrders = [];
  });

  it.each([
    ['in landscape', LANDSCAPE],
    ['upright', UPRIGHT],
    ['on a phone', undefined],
  ])(
    'are all listed below the form whatever tokens are picked, %s',
    (_held, pane) => {
      mockOrders = [...mockOpenOrders, ...mockHistoryOrders];
      render(container(pane));
      expect(screen.getByTestId('open').textContent).toBe('open ETH,open BTC');
      expect(screen.getByTestId('history').textContent).toBe(
        'done BTC,done ETH',
      );
    },
  );

  it('shows only the pair rate chart with a Rate heading beside the form in landscape and keeps orders below', () => {
    mockOrders = [...mockOpenOrders, ...mockHistoryOrders];
    const view = render(container(LANDSCAPE));
    expect(shown()).toEqual(['desktop rate', 'lists']);
    const rateTitle = screen.getByTestId('swap-twap-ipad-rate-title');
    expect(rateTitle.textContent).toBe(ETranslations.swap_history_detail_rate);
    expect(screen.queryByTestId('swap-order-tab-open')).toBeNull();
    expect(screen.queryByTestId('swap-order-tab-history')).toBeNull();
    const originalRate = screen.getByTestId('desktop rate');
    expect(rateTitle.compareDocumentPosition(originalRate)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(Number(originalRate.textContent)).toBeCloseTo(1 / 0.95);
    expect(screen.getByTestId('open').textContent).toBe('open ETH,open BTC');
    expect(screen.getByTestId('history').textContent).toBe('done BTC,done ETH');
    view.rerender(container(LANDSCAPE, '1'));
    expect(shown()).toEqual(['desktop rate', 'lists']);
    expect(screen.getByTestId('desktop rate')).toBe(originalRate);
    view.rerender(container(UPRIGHT, '1'));
    expect(shown()).toEqual(['lists']);
    expect(screen.queryByTestId('swap-twap-ipad-rate-title')).toBeNull();
    view.rerender(container(UPRIGHT));
    expect(shown()).toEqual(['lists']);
    expect(mockListMounts).toHaveBeenCalledTimes(1);
  });

  it('places the third-party notice directly below the action button and above the lists on phones', () => {
    render(container(undefined, '', true));
    const action = screen.getByTestId('form-error');
    const notice = screen.getByTestId('third-party-notice');
    const lists = screen.getByTestId('lists');
    expect(action.compareDocumentPosition(notice)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(notice.compareDocumentPosition(lists)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('never shows the pair rate chart on phones and hides lists while an amount is typed', () => {
    const view = render(container(undefined));
    expect(shown()).toEqual(['lists']);
    view.rerender(container(undefined, '1'));
    expect(shown()).toEqual([]);
  });

  it('shows the rate chart modal trigger on phones and upright iPads only, dismisses keyboard, and hides it when the side chart is visible', () => {
    // Phone portrait: trigger shown and opens modal after dismissing keyboard
    const view = render(container(undefined));
    const phoneBtn = screen.getByTestId('open-rate-chart');
    fireEvent.click(phoneBtn);
    expect(mockDismissKeyboard).toHaveBeenCalledTimes(1);
    expect(mockShowTwapRateChartDialog).toHaveBeenCalledTimes(1);
    expect(mockShowTwapRateChartDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: ETranslations.swap_history_detail_rate,
        snapshot: expect.objectContaining({
          priceProtectionPercent: 5,
          invalidProtection: false,
        }),
      }),
    );

    // Upright iPad: side pane hidden -> trigger shown
    view.rerender(container(UPRIGHT));
    expect(screen.getByTestId('open-rate-chart')).toBeTruthy();

    // Landscape iPad: side chart visible -> trigger hidden
    view.rerender(container(LANDSCAPE));
    expect(screen.queryByTestId('open-rate-chart')).toBeNull();
  });

  it('return to the form when a position below it is picked', () => {
    render(container(LANDSCAPE));
    const token = { symbol: 'ETH' } as ISwapToken;
    act(() => mockPressPosition?.(token));
    expect(selectToken).toHaveBeenCalledWith(token);
    expect(mockScrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
  });
});

describe('TWAP wide desktop', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    mockDesktop = false;
  });

  it('blocks review and hides the line for an invalid protection input', () => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    mockDesktop = true;
    render(container(undefined));
    expect(screen.queryByTestId('open-rate-chart')).toBeNull();
    expect(Number(screen.getByTestId('desktop rate').textContent)).toBeCloseTo(
      1 / 0.95,
    );
    fireEvent.click(screen.getByText('Invalid rate'));
    expect(screen.getByTestId('desktop rate').textContent).toBe('');
    expect(screen.getByTestId('form-error').textContent).toBe(
      ESwapTwapFormError.PROTECTION_INVALID,
    );
  });

  it('keeps the selected panel through amount changes and opens orders on success', () => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    mockDesktop = true;
    mockOrders = [...mockOpenOrders];
    const view = render(container(undefined));
    const original = screen.getByTestId('desktop rate');
    view.rerender(container(undefined, '1'));
    expect(screen.getByTestId('desktop rate')).toBe(original);
    expect(original.textContent).toBe('');
    expect(screen.queryByTestId('schedule beside')).toBeNull();
    fireEvent.click(screen.getByText(ETranslations.Limit_order_history));
    view.rerender(container(undefined));
    expect(screen.getByText('history')).toBeTruthy();
    expect(screen.queryByTestId('desktop rate')).toBeNull();
    fireEvent.click(screen.getByText(ETranslations.swap_history_detail_rate));
    expect(screen.getByTestId('desktop rate')).toBeTruthy();
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapLimitOrderBuildSuccess, undefined);
    });
    expect(screen.getByText('open')).toBeTruthy();
  });
});
