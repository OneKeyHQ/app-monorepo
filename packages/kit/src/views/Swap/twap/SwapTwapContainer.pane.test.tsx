/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { appEventBus } from '@onekeyhq/shared/src/eventBus/appEventBus';
import { EAppEventBusNames } from '@onekeyhq/shared/src/eventBus/appEventBusNames';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ESwapTwapFormError } from '@onekeyhq/shared/src/utils/swapTwapUtils';
import type {
  ISwapTwapLocalOrder,
  ISwapTwapQuoteResult,
} from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapTabSwitchType,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { TwapPairRateChart } from './components/TwapPairRateChart';
import SwapTwapContainer from './SwapTwapContainer';
import { createTwapEntry, createTwapVisit } from './utils/twapAnalytics';
import { getTwapTokenKey } from './utils/twapTokenKey';

let mockTwapEntry: ReturnType<typeof createTwapEntry>;
const mockToken = (symbol: string) =>
  ({
    symbol,
    price: '1',
    decimals: 2,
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
let mockPayer = 'payer';
let mockSelectedId: string | undefined = 'payer';
let mockSelectedDerivation: string | undefined;
let mockReview: Parameters<
  typeof import('./dialogs/TwapReviewDialog').showTwapReviewDialog
>[0];
const mockRefreshOrders = jest.fn<
  void,
  [{ createdOrder: ISwapTwapLocalOrder }]
>();
const mockConsumeInput = jest.fn<boolean, []>();
const captureReviewInput = () => ({
  isCurrent: () => true,
  consumeInput: mockConsumeInput,
});
let mockAmount = '';
let mockProtectionQuotePending = false;
let mockDisplayQuote: ISwapTwapQuoteResult | undefined;
let mockFromToken = mockToken('USDC');
let mockSettledDetails: { from?: string; to?: string } = {};
let mockPressPosition: ((token: ISwapToken) => void) | undefined;
const mockListMounts = jest.fn();
const mockScrollTo = jest.fn();
const mockDismissKeyboard = jest.fn<void, []>();
const mockDismissEdit = jest.fn(() => true);
let mockBack: (() => boolean) | undefined;
let mockDrag: (() => void) | undefined;
let mockQuote: ISwapTwapQuoteResult | undefined;
let mockTablet = false;

jest.mock('@onekeyhq/components', () => {
  const { forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import('react')>('react');
  const Stack = ({
    children,
    testID,
    onPress,
    accessibilityLabel,
    accessibilityState,
    'aria-pressed': pressed,
  }: {
    accessibilityLabel?: string;
    accessibilityState?: { selected?: boolean };
    'aria-pressed'?: boolean;
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
  }) =>
    onPress ? (
      <button
        type="button"
        data-testid={testID}
        onClick={onPress}
        aria-label={accessibilityLabel}
        aria-pressed={pressed ?? accessibilityState?.selected}
      >
        {children}
      </button>
    ) : (
      <div data-testid={testID}>{children}</div>
    );
  return {
    Button: Stack,
    ButtonFrame: Stack,
    Icon: () => null,
    DialogContainer: ({
      open,
      title,
      renderContent,
      onClose,
      disableDrag,
      floatingPanelProps,
      showFooter,
    }: {
      open: boolean;
      title: string;
      renderContent: ReactNode;
      onClose: () => void;
      disableDrag: boolean;
      floatingPanelProps?: { width: number };
      showFooter: boolean;
    }) =>
      open ? (
        <div
          role="dialog"
          data-disable-drag={disableDrag}
          data-width={floatingPanelProps?.width}
          data-footer={showFooter}
        >
          <button type="button" onClick={onClose}>
            {title}
          </button>
          {renderContent}
        </div>
      ) : null,
    useTheme: () => ({
      gray3: { val: '#f0f0f0' },
      gray9: { val: '#888' },
      gray11: { val: '#666' },
      textInverse: { val: '#fff' },
    }),
    EPageType: { modal: 'modal' },
    useBackHandler: (handler: () => boolean, enabled: boolean) => {
      mockBack = enabled ? handler : undefined;
    },
    Keyboard: {
      AwareScrollView: forwardRef(
        (
          {
            children,
            onScrollBeginDrag,
          }: { children?: ReactNode; onScrollBeginDrag?: () => void },
          ref,
        ) => {
          mockDrag = onScrollBeginDrag;
          useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
          return <div>{children}</div>;
        },
      ),
    },
    Stack,
    ScrollView: Stack,
    SizableText: Stack,
    Skeleton: () => <div data-testid="chart-skeleton" />,
    XStack: Stack,
    YStack: Stack,
    useMedia: () => ({ gtLg: mockDesktop, gtSm: mockTablet }),
    useTabSceneWindow: () =>
      mockTablet ? { width: 820, height: 1180 } : { width: 402, height: 874 },
    useScrollContentTabBarOffset: () => 0,
  };
});
jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({
    locale: appLocale.intl.locale,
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
let mockResetProtectionDraft: () => void;
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapActions: () => ({ current: {} }),
  useSwapNetworksAtom: () => [[]],
  useSwapTypeSwitchAtom: () => [ESwapTabSwitchType.TWAP],
  useSwapTwapSettledTokenKeysAtom: () => [mockSettledDetails],
  useSwapFromTokenAmountAtom: () => [{}, jest.fn()],
  useSwapToTokenAmountAtom: () => [{}, jest.fn()],
  useSwapTwapProtectionDraftAtom: () => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const draft = useState(undefined);
    mockResetProtectionDraft = () => draft[1](undefined);
    return draft;
  },
  useSwapTwapRateInvertedAtom: () => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    return useState(false);
  },
}));
jest.mock('../components/SwapThirdPartyNotice', () => ({
  SwapThirdPartyNotice: () => <div data-testid="third-party-notice" />,
}));
jest.mock('../hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({
    address: 'sender',
    deriveType: 'default',
    accountInfo: {
      account: {
        id: mockPayer,
        indexedAccountId: mockSelectedDerivation ? 'index' : undefined,
      },
    },
  }),
}));
jest.mock('../pages/components/SwapAmountKeypadContext', () => ({
  useSwapAmountKeypadPane: () => ({
    keypadStore: {
      lower: mockDismissEdit,
      handleScrollBeginDrag: mockDismissEdit,
    },
  }),
}));
jest.mock(
  '../pages/components/SwapHeaderRightActionContainer',
  () => () => null,
);
jest.mock('../pages/components/SwapHistoryTradeAgainContext', () => ({
  useSwapHistoryScrollToTop: () => undefined,
  useSwapHistoryTradeAgainHandler: () => ({ twapEntry: mockTwapEntry }),
}));
jest.mock('../hooks/useSwapPro', () => ({
  useSwapProSupportNetworksTokenList: () => ({
    positionTokenList: [mockFromToken],
  }),
}));
jest.mock('../pages/components/LimitOrderList', () => () => null);
jest.mock('../pages/components/SwapMarketHistoryList', () => () => null);
jest.mock(
  '../pages/components/SwapProPositionsList',
  () =>
    ({ onTokenPress }: { onTokenPress: (token: ISwapToken) => void }) => {
      mockPressPosition = onTokenPress;
      return null;
    },
);
jest.mock('@onekeyhq/kit/src/components/MobileTradingTabBar', () => ({
  useMobileTradingTabs: (initial: string) => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [activeTab, setActiveTab] = useState(initial);
    return { activeTab, setActiveTab, pagerProps: {} };
  },
}));
jest.mock('@onekeyhq/kit/src/components/TradingTabs', () => {
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  function MockTabs({
    tabs,
    activeTab,
    onTabChange,
    children,
  }: import('@onekeyhq/kit/src/components/MobileTradingTabBar').ITradingTabsProps<string>) {
    useEffect(() => {
      mockListMounts();
    }, []);
    return (
      <div data-testid="lists">
        {tabs.map((tab) => (
          <div key={tab}>
            <button
              type="button"
              aria-pressed={activeTab === tab}
              onClick={() => onTabChange(tab)}
            >
              {tab}
            </button>
            {children(tab, activeTab === tab)}
          </div>
        ))}
      </div>
    );
  }
  return { TradingTabs: MockTabs };
});
jest.mock('../pages/components/SwapQuoteInput', () => () => null);
jest.mock('../pages/components/SwapTipsContainer', () => () => null);
jest.mock('./components/TwapFormControls', () => ({
  TwapActionSection: ({
    formError,
    onReviewPress,
  }: {
    formError: ESwapTwapFormError;
    onReviewPress: () => void;
  }) => (
    <button type="button" data-testid="form-error" onClick={onReviewPress}>
      {formError}
    </button>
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
const mockDefaultPoints = [
  [100, 0.9],
  [200, 1.1],
];
let mockPoints = mockDefaultPoints;
jest.mock('@onekeyhq/kit/src/components/StockPriceLineChart', () => ({
  StockPriceLineChart: ({
    height,
    data,
    referenceLine,
    priceFormatBase,
    valueFormatter,
    axisValueFormatter = valueFormatter,
  }: {
    height: number;
    data: [number, number][];
    priceFormatBase: number;
    valueFormatter: (value: number) => string;
    axisValueFormatter?: (value: number) => string;
    referenceLine?: { price: number; inlineLabel?: { text: string } };
  }) => (
    <div
      data-testid="desktop rate"
      data-base={priceFormatBase}
      data-spread={Math.abs(data[1][1] - data[0][1])}
      data-ticks={data.map(([, value]) => axisValueFormatter(value)).join('|')}
      data-hover={data.map(([, value]) => valueFormatter(value)).join('|')}
      data-height={height}
      data-label={referenceLine?.inlineLabel?.text}
      data-bound={referenceLine && axisValueFormatter(referenceLine.price)}
    >
      {referenceLine?.price}
    </div>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage',
  () => ({
    PriceChangePercentage: () => null,
  }),
);
jest.mock('./hooks/useTwapPairRateChart', () => ({
  useTwapPairRateChart: () => ({ points: mockPoints }),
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
jest.mock('./dialogs/TwapReviewDialog', () => ({
  showTwapReviewDialog: (review: typeof mockReview) => {
    mockReview = review;
  },
}));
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
    selectedId: mockSelectedId,
    selectedEvmDeriveType: mockSelectedDerivation,
    loading: false,
    getOrderFunding: jest.fn(),
    refreshOrders: mockRefreshOrders,
    openOrders: mockOrders.filter((order) => mockOpenOrders.includes(order)),
    historyOrders: mockOrders.filter((order) =>
      mockHistoryOrders.includes(order),
    ),
  }),
}));
jest.mock('./hooks/useSwapTwapQuote', () => ({
  useSwapTwapQuote: () => ({
    fromAmount: mockAmount,
    refreshExpiredQuote: () => false,
    quote: mockQuote,
    referenceQuote: mockQuote,
    displayQuote: mockDisplayQuote ?? mockQuote,
    protectionQuotePending: mockProtectionQuotePending,
    priceProtectionPercent: 5,
    formError: ESwapTwapFormError.NONE,
    fromToken: mockFromToken,
    toToken: mockToken('ETH'),
  }),
}));

const protectionQuote = (limit: string) =>
  ({
    toAmount: '6',
    quoteResultCtx: {
      cowTwap: {
        partSellAmount: '100',
        minPartLimit: limit,
        numberOfParts: 6,
      },
    },
  }) as ISwapTwapQuoteResult;
const LANDSCAPE = { isHidden: false, isEven: true, topInset: 64 };
const UPRIGHT = { isHidden: true, isEven: true, topInset: 0 };
const selectToken = jest.fn();
let visit: ReturnType<typeof createTwapVisit>;

function container(
  pane: typeof LANDSCAPE | undefined,
  amount = '',
  showThirdPartyNotice = false,
  quote?: ISwapTwapQuoteResult,
  entry?: {
    visible?: boolean;
    routeSwapType?: ESwapTabSwitchType;
    entryRequestId?: string | number;
    tradeAgain?: boolean;
  },
) {
  mockAmount = amount;
  mockQuote = quote;
  const Container = SwapTwapContainer as unknown as (
    props: Record<string, unknown>,
  ) => ReactNode;
  // Rerender the memoized form when the mocked quote hook changes.
  return (
    <Container
      {...entry}
      captureReviewInput={captureReviewInput}
      payer={mockPayer}
      selectedId={mockSelectedId}
      orders={mockOrders}
      visit={visit}
      visible={entry?.visible ?? true}
      pane={pane}
      amount={amount}
      protectionQuotePending={mockProtectionQuotePending}
      displayQuote={mockDisplayQuote}
      fromToken={mockFromToken}
      settledDetails={mockSettledDetails}
      quote={quote}
      showThirdPartyNotice={showThirdPartyNotice}
      onTokenPress={selectToken}
    />
  );
}

const shown = () =>
  ['desktop rate', 'orders beside', 'lists'].filter((id) =>
    screen.queryByTestId(id),
  );

beforeEach(() => {
  visit = createTwapVisit();
  mockTwapEntry = createTwapEntry();
  mockFromToken = mockToken('USDC');
  mockSettledDetails = {};
  mockProtectionQuotePending = false;
  mockDisplayQuote = undefined;
});

it('ends Android edits on scroll and handles Back only on the visible TWAP page', () => {
  const android = platformEnv.isNativeAndroid;
  platformEnv.isNativeAndroid = true;
  try {
    const view = render(container(undefined));
    mockDrag?.();
    expect(mockDismissEdit).toHaveBeenCalledTimes(1);
    expect(mockBack?.()).toBe(true);
    view.rerender(
      container(undefined, '', false, undefined, { visible: false }),
    );
    expect(mockBack).toBeUndefined();
  } finally {
    platformEnv.isNativeAndroid = android;
  }
});

describe('the TWAP orders on a tablet', () => {
  beforeEach(() => {
    mockDesktop = false;
    mockTablet = false;
    jest.clearAllMocks();
    mockOrders = [];
    mockPayer = 'payer';
    mockSelectedId = 'payer';
    mockSelectedDerivation = undefined;
    mockConsumeInput.mockReset().mockReturnValue(true);
    mockPoints = mockDefaultPoints;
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

  it('shows only the pair rate chart with a Rate protection heading beside the form in landscape and keeps orders below', () => {
    mockOrders = [...mockOpenOrders, ...mockHistoryOrders];
    const view = render(container(LANDSCAPE));
    expect(shown()).toEqual(['desktop rate', 'lists']);
    const rateTitle = screen.getByTestId('swap-twap-ipad-rate-title');
    expect(rateTitle.textContent).toBe(
      ETranslations.swap_twap_price_protection__title,
    );
    expect(screen.queryByTestId('swap-order-tab-open')).toBeNull();
    expect(screen.queryByTestId('swap-order-tab-history')).toBeNull();
    const originalRate = screen.getByTestId('desktop rate');
    expect(rateTitle.compareDocumentPosition(originalRate)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(screen.queryByTestId('twap-rate-protection')).toBeNull();
    expect(originalRate.getAttribute('data-label')).toBe(
      ETranslations.swap_twap_price_protection__title,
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

  it.each([
    [1.000_002e-8, 1.000_003e-8],
    [10_000_000_010, 10_000_002_010],
  ])('distinguishes scientific tick labels near %s', (start, end) => {
    mockPoints = [
      [100, start],
      [200, end],
    ];
    render(container(LANDSCAPE));
    const ticks = screen
      .getByTestId('desktop rate')
      .getAttribute('data-ticks')
      ?.split('|');
    expect(new Set(ticks).size).toBe(2);
  });

  it.each([
    ['tab', 'tab'],
    ['route', 'route'],
    ['history', 'tradeAgain'],
  ])(
    'consumes a %s entry once even when route params persist',
    (kind, expected) => {
      const enter = jest.spyOn(defaultLogger.swap.swapTwap, 'enterSwapTwap');
      const entry = {
        routeSwapType: ESwapTabSwitchType.TWAP,
        tradeAgain: kind === 'history',
      };
      if (kind === 'tab') mockTwapEntry.mark('tab');
      const show = (entryRequestId?: string) => {
        visit = createTwapVisit();
        render(
          container(UPRIGHT, '', false, undefined, {
            ...entry,
            entryRequestId,
          }),
        ).unmount();
      };
      show();
      show();
      show('new-navigation');
      show('new-navigation');
      expect(enter.mock.calls.map(([event]) => event.source)).toEqual([
        expected,
        'default',
        entry.tradeAgain ? 'tradeAgain' : 'route',
        'default',
      ]);
      enter.mockRestore();
    },
  );

  it('attributes a history prefill once without leaking it to the next visit', () => {
    const enter = jest.spyOn(defaultLogger.swap.swapTwap, 'enterSwapTwap');
    mockTwapEntry.mark('tradeAgain');
    const view = render(container(LANDSCAPE, '2'));
    mockTwapEntry.mark('tradeAgain');
    view.unmount();
    const sameVisit = render(container(UPRIGHT, '3'));
    sameVisit.unmount();
    visit = createTwapVisit();
    render(container(UPRIGHT, '3'));
    expect(enter.mock.calls.map(([event]) => event.source)).toEqual([
      'tradeAgain',
      'default',
    ]);
    expect(enter.mock.calls[0][0].isPrefilled).toBe(true);
    enter.mockRestore();
  });

  it('keeps one visible visit through a rotation and a modal return', () => {
    const enter = jest.spyOn(defaultLogger.swap.swapTwap, 'enterSwapTwap');
    const view = render(container(LANDSCAPE));
    view.rerender(container(UPRIGHT));
    view.unmount();
    render(container(LANDSCAPE));
    expect(enter).toHaveBeenCalledTimes(1);
    expect(enter).toHaveBeenCalledWith({
      visitId: visit.visitId,
      layout: 'tablet',
      source: 'default',
      isPrefilled: false,
    });
    enter.mockRestore();
  });

  it('announces the rate, direction switch and current time range', () => {
    const event = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapInteraction',
    );
    render(container(LANDSCAPE));
    const direction = screen.getByTestId('twap-rate-direction');
    expect(direction.getAttribute('aria-label')).toContain(
      direction.textContent,
    );
    expect(direction.getAttribute('aria-label')).toContain(
      'global.switch USDC/ETH',
    );
    fireEvent.click(direction);
    expect(direction.getAttribute('aria-label')).toContain(
      'global.switch ETH/USDC',
    );
    const week = screen.getByTestId('twap-rate-range-1W');
    const month = screen.getByTestId('twap-rate-range-1M');
    expect(week.getAttribute('aria-pressed')).toBe('true');
    expect(month.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(month);
    expect(week.getAttribute('aria-pressed')).toBe('false');
    expect(month.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(month);
    expect(event.mock.calls.map(([item]) => item)).toEqual([
      { visitId: visit.visitId, layout: 'inline', action: 'chartReverse' },
      {
        visitId: visit.visitId,
        layout: 'inline',
        action: 'chartPeriod',
        fromPeriod: '1W',
        toPeriod: '1M',
      },
    ]);
    event.mockRestore();
  });

  it('keeps tiny rates readable while giving the axis multiple ticks', () => {
    mockPoints = [
      [100, 1e16],
      [200, 1 / 1.2e-16],
    ];
    render(container(LANDSCAPE));
    const chart = screen.getByTestId('desktop rate');
    expect(
      Number(chart.dataset.spread) * Number(chart.dataset.base),
    ).toBeGreaterThan(5);
    expect(chart.dataset.ticks).toBe('1.0000000e-16|1.2000000e-16');
  });

  it('distinguishes stable pair prices closer than eight significant digits', () => {
    mockPoints = [
      [100, 1 / 1.000_000_02],
      [200, 1 / 1.000_000_03],
    ];
    render(container(LANDSCAPE));
    const chart = screen.getByTestId('desktop rate');
    expect(chart.dataset.ticks).toBe('1.00000002|1.00000003');
    expect(
      Number(chart.dataset.spread) * Number(chart.dataset.base),
    ).toBeGreaterThan(5);
  });

  it('allows multiple ticks even when a stable pair moves by less than 0.0001', () => {
    mockPoints = [
      [100, 1.000_021],
      [200, 1.000_069],
    ];
    render(container(LANDSCAPE));
    const base = Number(
      screen.getByTestId('desktop rate').getAttribute('data-base'),
    );
    expect(1 / base).toBeLessThan(0.000_01);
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

  const selected = () =>
    within(screen.getByTestId('lists')).getByRole('button', { pressed: true })
      .textContent;
  const createdOrder = {
    ...mockOpenOrders[0],
    userAddress: 'sender',
    accountId: 'payer',
    isBroadcasted: true,
  };

  function openReview() {
    fireEvent.click(screen.getByTestId('form-error'));
    return mockReview;
  }

  it.each([
    ['phone', undefined, 'Positions'],
    ['phone', undefined, 'SwapOrderHistory'],
    ['phone', undefined, 'SwapProOpenOrders'],
    ['portrait tablet', UPRIGHT, 'SwapOrderHistory'],
    ['landscape tablet', LANDSCAPE, 'Positions'],
  ] as const)('opens orders once on a %s (%p) from %s', (_, pane, initial) => {
    const view = render(container(pane));
    fireEvent.click(screen.getByText(initial));
    view.rerender(container(pane, '1', false, protectionQuote('1')));
    const { onOrderCreated } = openReview();
    act(() => onOrderCreated(createdOrder));
    view.rerender(container(pane));
    expect(selected()).toBe('SwapProOpenOrders');
    fireEvent.click(screen.getByText('Positions'));
    mockOrders = [mockOpenOrders[0]];
    view.rerender(container(pane));
    expect(screen.getByTestId('open').textContent).toBe('open ETH');
    act(() => onOrderCreated(createdOrder));
    expect(selected()).toBe('Positions');
    expect(mockRefreshOrders).toHaveBeenCalledTimes(1);
    expect(mockRefreshOrders).toHaveBeenCalledWith({ createdOrder });
  });

  it.each([
    ['phone', false, undefined],
    ['phone', true, undefined],
    ['upright', false, UPRIGHT],
    ['landscape', true, LANDSCAPE],
  ] as const)(
    'keeps the same review across a lock or signing overlay (%s, success while covered: %s)',
    (_, whileCovered, pane) => {
      const review = (visible: boolean) =>
        container(pane, '1', false, protectionQuote('1'), { visible });
      const view = render(container(pane));
      fireEvent.click(screen.getByText('SwapOrderHistory'));
      view.rerender(review(true));
      const { onOrderCreated } = openReview();
      view.rerender(review(false));
      if (!whileCovered) view.rerender(review(true));
      act(() => onOrderCreated(createdOrder));
      view.rerender(container(pane));
      expect(selected()).toBe('SwapProOpenOrders');
      fireEvent.click(screen.getByText('Positions'));
      act(() => onOrderCreated(createdOrder));
      expect(selected()).toBe('Positions');
      expect(mockRefreshOrders).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the last selection on cancel and ignores unrelated Limit events', () => {
    const view = render(container(undefined));
    fireEvent.click(screen.getByText('SwapOrderHistory'));
    view.rerender(container(undefined, '1', false, protectionQuote('1')));
    const { onClose } = openReview();
    act(() => onClose?.());
    view.rerender(container(undefined));
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapLimitOrderBuildSuccess, undefined);
    });
    expect(selected()).toBe('SwapOrderHistory');
    expect(mockConsumeInput).not.toHaveBeenCalled();
    expect(mockRefreshOrders).not.toHaveBeenCalled();
  });

  it.each([
    ['other', undefined, 'SwapOrderHistory'],
    [undefined, undefined, 'SwapOrderHistory'],
    ['index', 'ledgerLive', 'SwapOrderHistory'],
    ['index', 'default', 'SwapProOpenOrders'],
  ] as const)(
    'checks selection %s and derivation %s against the payer at review time',
    (id, derivation, expected) => {
      mockSelectedId = id;
      mockSelectedDerivation = derivation;
      render(container(UPRIGHT, '1', false, protectionQuote('1')));
      fireEvent.click(screen.getByText('SwapOrderHistory'));
      const { onOrderCreated } = openReview();
      act(() => onOrderCreated(createdOrder));
      expect(selected()).toBe(expected);
      expect(mockRefreshOrders).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    'payer',
    'pending account',
    'visit',
    'draft',
    'closing',
    'closed',
    'new review',
  ])('ignores a late selection after a change to the %s', (change) => {
    const review = () => container(UPRIGHT, '1', false, protectionQuote('1'));
    const view = render(review());
    const { onOrderCreated, onDismissStart, onClose } = openReview();
    if (change === 'payer') {
      mockPayer = 'other';
      view.rerender(review());
      mockPayer = 'payer';
    }
    if (change === 'pending account') mockSelectedId = undefined;
    if (change === 'closing') act(() => onDismissStart?.());
    if (change === 'visit') {
      view.rerender(
        container(UPRIGHT, '1', false, protectionQuote('1'), {
          visible: false,
        }),
      );
      visit = createTwapVisit();
    }
    if (change === 'draft') mockConsumeInput.mockReturnValueOnce(false);
    if (change === 'closed') act(() => onClose?.());
    if (change === 'new review') openReview();
    view.rerender(review());
    fireEvent.click(screen.getByText('SwapOrderHistory'));
    act(() => onOrderCreated(createdOrder));
    expect(selected()).toBe('SwapOrderHistory');
  });

  it.each([
    { isBroadcasted: false },
    { accountId: 'other' },
    { userAddress: 'another' },
  ])('does not select a draft or another payer’s order (%p)', (overrides) => {
    render(container(UPRIGHT, '1', false, protectionQuote('1')));
    const { onOrderCreated } = openReview();
    act(() => onOrderCreated({ ...createdOrder, ...overrides }));
    expect(selected()).toBe('Positions');
  });

  it('does not mount a closed chart on phones and hides lists while typing', () => {
    const view = render(container(undefined));
    expect(shown()).toEqual(['lists']);
    view.rerender(container(undefined, '1'));
    expect(shown()).toEqual([]);
  });

  it('switches the open tablet dialog to a single side chart on rotation', () => {
    mockTablet = true;
    const view = render(container(UPRIGHT));
    fireEvent.click(screen.getByTestId('open-rate-chart'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    view.rerender(container(LANDSCAPE));
    expect(screen.getAllByTestId('desktop rate')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    view.rerender(container(UPRIGHT));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByTestId('open-rate-chart'));
    expect(screen.getAllByTestId('desktop rate')).toHaveLength(1);
  });

  it('shows the rate chart modal trigger on phones and upright iPads only, dismisses keyboard, and hides it when the side chart is visible', () => {
    // Phone portrait: trigger shown and opens modal after dismissing keyboard
    const view = render(container(undefined));
    const phoneBtn = screen.getByTestId('open-rate-chart');
    fireEvent.click(phoneBtn);
    expect(mockDismissKeyboard).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('data-disable-drag')).toBe('true');
    expect(dialog.getAttribute('data-width')).toBeNull();
    expect(dialog.getAttribute('data-footer')).toBe('false');
    const chart = screen.getByTestId('desktop rate');
    expect(chart.getAttribute('data-height')).toBe('280');
    expect(Number(chart.textContent)).toBeCloseTo(1 / 0.95);
    fireEvent.click(screen.getByTestId('twap-rate-direction'));
    expect(Number(chart.textContent)).toBeCloseTo(0.95);
    fireEvent.click(
      screen.getByText(ETranslations.swap_twap_price_protection__title),
    );
    expect(screen.queryByRole('dialog')).toBeNull();

    mockTablet = true;
    view.rerender(container(UPRIGHT));
    fireEvent.click(screen.getByTestId('open-rate-chart'));
    expect(screen.getByRole('dialog').getAttribute('data-width')).toBe('720');
    expect(screen.getByTestId('desktop rate').getAttribute('data-height')).toBe(
      '400',
    );
    fireEvent.click(
      screen.getByText(ETranslations.swap_twap_price_protection__title),
    );

    // Landscape iPad: side chart visible -> trigger hidden
    view.rerender(container(LANDSCAPE));
    expect(screen.queryByTestId('open-rate-chart')).toBeNull();
  });

  it('releases the dialog history when the initial protection request fails', () => {
    mockProtectionQuotePending = true;
    const view = render(container(undefined, '6'));
    fireEvent.click(screen.getByTestId('open-rate-chart'));
    expect(screen.getByTestId('chart-skeleton')).toBeTruthy();
    mockProtectionQuotePending = false;
    view.rerender(container(undefined, '6'));
    const chart = screen.getByTestId('desktop rate');
    expect(chart.textContent).toBe('');
    mockProtectionQuotePending = true;
    view.rerender(container(undefined, '6'));
    expect(screen.getByTestId('desktop rate')).toBe(chart);
  });

  it('draws the first dialog quote with its protection and keeps history during refresh', () => {
    mockProtectionQuotePending = true;
    const view = render(container(undefined, '6'));
    fireEvent.click(screen.getByTestId('open-rate-chart'));
    expect(screen.queryByTestId('desktop rate')).toBeNull();
    mockProtectionQuotePending = false;
    view.rerender(container(undefined, '6', false, protectionQuote('95')));
    const chart = screen.getByTestId('desktop rate');
    expect(chart.getAttribute('data-label')).toBe(
      ETranslations.swap_twap_price_protection__title,
    );
    expect(Number(chart.textContent)).toBeCloseTo(1 / 0.95);
    mockProtectionQuotePending = true;
    mockDisplayQuote = protectionQuote('95');
    view.rerender(container(undefined, '6'));
    expect(screen.getByTestId('desktop rate')).toBe(chart);
    expect(chart.hasAttribute('data-label')).toBe(false);
    mockProtectionQuotePending = false;
    mockDisplayQuote = undefined;
    view.rerender(container(undefined, '6', false, protectionQuote('96')));
    expect(Number(chart.textContent)).toBeCloseTo(1 / 0.96);
    fireEvent.click(screen.getByTestId('twap-rate-direction'));
    expect(Number(chart.textContent)).toBeCloseTo(0.96);
    view.rerender(container(undefined, '6', false, protectionQuote('97')));
    expect(Number(chart.textContent)).toBeCloseTo(0.97);
    view.rerender(container(undefined, '6'));
    expect(screen.getByTestId('desktop rate')).toBe(chart);
    expect(chart.textContent).toBe('');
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
  const priceChart = (priceText: string, estimated = false) => (
    <TwapPairRateChart
      tokenDetailsPending={false}
      toIsBase={false}
      onReverse={jest.fn()}
      protection={{ price: Number(priceText), priceText, estimated }}
    />
  );

  afterEach(() => {
    jest.restoreAllMocks();
    mockDesktop = false;
    mockTablet = false;
    mockPoints = mockDefaultPoints;
  });

  it.each(['desktop', 'landscape tablet'])(
    'waits for the restored amount before drawing the inline chart on %s',
    (device) => {
      mockDesktop = device === 'desktop';
      mockTablet = !mockDesktop;
      jest.replaceProperty(platformEnv, 'isNative', mockTablet);
      const pane = mockDesktop ? undefined : LANDSCAPE;
      mockPoints = [
        [100, 0.995],
        [200, 1],
      ];
      mockProtectionQuotePending = true;
      const view = render(container(pane, '6'));
      expect(screen.getByTestId('chart-skeleton')).toBeTruthy();
      mockProtectionQuotePending = false;
      view.rerender(container(pane, '6', false, protectionQuote('95')));
      const chart = screen.getByTestId('desktop rate');
      expect(chart.dataset.height).toBe('396');
      expect(screen.getByTestId('twap-rate-offscale')).toBeTruthy();
      mockProtectionQuotePending = true;
      view.rerender(container(pane, '7'));
      expect(screen.getByTestId('desktop rate')).toBe(chart);
    },
  );

  it('shows the first chart with its rate and protection together when history arrives first', () => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    mockDesktop = true;
    mockFromToken = { ...mockToken('WETH'), price: '' };
    const view = render(container(undefined));
    expect(screen.getByTestId('chart-skeleton')).toBeTruthy();
    expect(screen.queryByTestId('desktop rate')).toBeNull();
    expect(screen.getByTestId('twap-rate-direction').textContent).toContain(
      '--',
    );

    mockFromToken = mockToken('WETH');
    view.rerender(container(undefined));
    expect(screen.queryByTestId('chart-skeleton')).toBeNull();
    expect(Number(screen.getByTestId('desktop rate').textContent)).toBeCloseTo(
      0.95,
    );
  });

  it('normalizes EVM casing without folding case-sensitive token addresses', () => {
    const token = mockToken('WETH');
    const lower = mockToken('weth');
    expect(getTwapTokenKey(token)).toBe(getTwapTokenKey(lower));
    expect(getTwapTokenKey({ ...token, networkId: 'sol--101' })).not.toBe(
      getTwapTokenKey({ ...lower, networkId: 'sol--101' }),
    );
  });

  it('falls back to history only after both current token details settle without a rate', () => {
    jest.replaceProperty(platformEnv, 'isNative', false);
    mockDesktop = true;
    mockFromToken = { ...mockToken('WETH'), price: '' };
    mockSettledDetails = {
      from: getTwapTokenKey(mockToken('usdc')),
      to: getTwapTokenKey(mockToken('eth')),
    };
    const view = render(container(undefined));
    expect(screen.queryByTestId('desktop rate')).toBeNull();

    mockSettledDetails = {
      ...mockSettledDetails,
      from: getTwapTokenKey(mockToken('weth')),
    };
    view.rerender(container(undefined));
    expect(screen.getByTestId('desktop rate').textContent).toBe('');
    expect(screen.queryByTestId('chart-skeleton')).toBeNull();
  });

  it.each([true, false])(
    'matches the market label width without moving the protection line (native=%s)',
    (native) => {
      jest.replaceProperty(platformEnv, 'isNative', native);
      mockPoints = [
        [100, 46_000],
        [200, 47_195.229],
      ];
      const view = render(priceChart('46632.952386'));
      const plot = screen.getByTestId('desktop rate');
      expect(plot.dataset.ticks).toBe('46,000|47,195.229');
      expect(plot.dataset.bound).toBe('46,632.95…');
      expect(plot.textContent).toBe('46632.952386');
      view.rerender(priceChart('46632.9523861234567890123456789', true));
      expect(plot.dataset.bound).toBe('46,632.95…');
      view.rerender(priceChart('46632.95'));
      expect(plot.dataset.bound).toBe('46,632.950');
      view.rerender(priceChart('46632'));
      expect(plot.dataset.bound).toBe('46,632.000');
      view.rerender(priceChart('47195.22900000000000001'));
      expect(plot.dataset.ticks).toBe('46,000|47,195.229');
      view.rerender(priceChart('40000.952386'));
      expect(screen.getByTestId('twap-rate-offscale').textContent).toContain(
        '↓40,000.95…',
      );
    },
  );

  it.each([
    ['0.999', '0.9990'],
    ['0.998', '0.9980'],
    ['0.995', '0.9950'],
    ['0.95', '0.9500'],
    ['0.999987654', '0.999…'],
  ])(
    'uses at least six characters for both stablecoin badges at %s',
    (priceText, expected) => {
      mockPoints = [
        [100, 0.9992],
        [200, 1],
      ];
      render(
        <TwapPairRateChart
          fromToken={mockToken('USDC')}
          toToken={mockToken('USDT')}
          tokenDetailsPending={false}
          toIsBase={false}
          onReverse={jest.fn()}
          protection={{ price: Number(priceText), priceText, estimated: false }}
        />,
      );
      const plot = screen.getByTestId('desktop rate');
      expect(plot.dataset.ticks).toBe('0.9992|1.0000');
      expect(
        plot.dataset.bound ??
          screen.getByTestId('twap-rate-offscale').textContent,
      ).toContain(expected);
    },
  );

  it('keeps a historical point readable when its price equals the protection price', () => {
    mockPoints = [
      [100, 46_632.952_386],
      [200, 47_195.229],
    ];
    render(priceChart('46632.952386'));
    const plot = screen.getByTestId('desktop rate');
    expect(plot.dataset.bound).toBe('46,632.95…');
    expect(plot.dataset.hover).toBe('46,632.952|47,195.229');
  });

  it.each([
    ['de', '47.000,00', '46.632,9…'],
    ['fr-FR', '47\u00a0000,00', '46\u00a0632,9…'],
    ['bn', '47,000.00', '46,632.9…'],
  ])(
    'uses the same supported glyphs for both %s axis labels',
    (locale, market, bound) => {
      const previous = appLocale.intl;
      try {
        appLocale.setLocale(locale, previous.messages);
        mockPoints = [
          [100, 46_000],
          [200, 47_000],
        ];
        render(priceChart('46632.952386'));
        const plot = screen.getByTestId('desktop rate');
        expect(plot.dataset.ticks?.split('|').at(-1)).toBe(market);
        expect(plot.dataset.bound).toBe(bound);
      } finally {
        appLocale.setLocale(previous.locale, previous.messages);
      }
    },
  );

  it('recomputes stablecoin axis separators when the locale changes at a whole-number rate', () => {
    const previous = appLocale.intl;
    try {
      mockPoints = [
        [100, 0.9992],
        [200, 1],
      ];
      const chart = () => (
        <TwapPairRateChart
          fromToken={mockToken('USDC')}
          toToken={mockToken('USDT')}
          tokenDetailsPending={false}
          toIsBase={false}
          onReverse={jest.fn()}
          protection={{ price: 0.998, priceText: '0.998', estimated: false }}
        />
      );
      const view = render(chart());
      const plot = screen.getByTestId('desktop rate');
      expect(plot.dataset.ticks).toBe('0.9992|1.0000');
      expect(plot.dataset.bound).toBe('0.9980');

      appLocale.setLocale('de', previous.messages);
      view.rerender(chart());
      expect(plot.dataset.ticks).toBe('0,9992|1,0000');
      expect(plot.dataset.bound).toBe('0,9980');
    } finally {
      appLocale.setLocale(previous.locale, previous.messages);
    }
  });

  it('preserves significant digits of small prices and never truncates the exponent', () => {
    mockPoints = [
      [100, 0.000_02],
      [200, 0.000_021_15],
    ];
    const view = render(priceChart('0.0000209988776655'));
    const plot = screen.getByTestId('desktop rate');
    expect(plot.dataset.bound).toBe('0.0000209…');
    view.rerender(priceChart('0.0000201'));
    expect(plot.dataset.bound).toBe('0.00002010');
    mockPoints = [
      [100, 1e-16],
      [200, 1.2e-16],
    ];
    view.rerender(priceChart('0.000000000000000115'));
    expect(plot.dataset.bound).toBe('1.1500000e-16');
  });

  it.each([
    [1, '0.987654', '1.00', '0.9…'],
    [10, '9', '10.0', '9.00'],
  ] as const)(
    'keeps whole-number badges legible at %s',
    (market, bound, current, expected) => {
      mockPoints = [
        [100, market * 0.9],
        [200, market],
      ];
      render(priceChart(bound));
      const plot = screen.getByTestId('desktop rate');
      expect(plot.dataset.bound).toBe(expected);
      expect(plot.dataset.ticks?.split('|').at(-1)).toBe(current);
    },
  );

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

  it('restores the form and chart when history clears an invalid draft for the same pair', () => {
    render(container(LANDSCAPE));
    const chart = screen.getByTestId('desktop rate');
    const previous = chart.textContent;
    expect(previous).not.toBe('');
    fireEvent.click(screen.getByText('Invalid rate'));
    expect(chart.textContent).toBe('');
    act(() => mockResetProtectionDraft());
    expect(chart.textContent).toBe(previous);
    expect(screen.getByTestId('form-error').textContent).toBe(
      ESwapTwapFormError.NONE,
    );
  });

  it('keeps the selected panel through amount changes and opens orders on success', () => {
    const event = jest.spyOn(
      defaultLogger.swap.swapTwap,
      'swapTwapOrderAction',
    );
    jest.replaceProperty(platformEnv, 'isNative', false);
    mockDesktop = true;
    mockOrders = [...mockOpenOrders];
    const view = render(container(undefined));
    const original = screen.getByTestId('desktop rate');
    const rateButton = screen.getByTestId('swap-order-tab-rate');
    expect(rateButton.getAttribute('aria-pressed')).toBe('true');
    view.rerender(container(undefined, '1'));
    expect(screen.getByTestId('desktop rate')).toBe(original);
    expect(original.textContent).toBe('');
    expect(screen.queryByTestId('schedule beside')).toBeNull();
    fireEvent.click(screen.getByText(ETranslations.Limit_order_history));
    view.rerender(container(undefined));
    expect(screen.getByText('history')).toBeTruthy();
    expect(rateButton.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('desktop rate')).toBeNull();
    fireEvent.click(
      screen.getByText(ETranslations.swap_twap_price_protection__title),
    );
    expect(screen.getByTestId('desktop rate')).toBeTruthy();
    act(() => {
      appEventBus.emit(EAppEventBusNames.SwapLimitOrderBuildSuccess, undefined);
    });
    expect(screen.getByText('open')).toBeTruthy();
    expect(event).toHaveBeenCalledTimes(1);
    expect(event).toHaveBeenCalledWith({
      action: 'switchTab',
      source: 'desktop',
      tab: 'history',
    });
    event.mockRestore();
  });
});
