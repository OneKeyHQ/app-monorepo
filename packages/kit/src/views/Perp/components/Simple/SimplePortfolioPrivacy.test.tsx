/** @jest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';

import type { ICarouselProps } from '@onekeyhq/components';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';
import type {
  IFill,
  ITwapSliceFill,
} from '@onekeyhq/shared/types/hyperliquid/sdk';

import { useTradeHistoryFilters } from '../../hooks/useTradeHistoryFilters';

import { PerpsMobileModeSelector } from './PerpsMobileMode';
import { SimpleMarketPortfolio } from './SimpleMarketPortfolio';
import { SimpleOrderSummary } from './SimpleOrderSummary';
import { SimplePortfolioTabs } from './SimplePortfolioTabs';
import {
  SimplePositionCard,
  SimplePositionSummary,
} from './SimplePositionCard';
import { SimpleTradeHistory } from './SimpleTradeHistory';
import { SimpleTwapEntry } from './SimpleTwapEntry';
import { TradingModeOptions } from './TradingModeOptions';

jest.mock('react-native', () => ({
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));

jest.mock('./TradingModeIllustration', () => ({
  TradingModeIllustration: () => null,
}));

let mockTradingMode: 'simple' | 'pro' = 'simple';
let mockCarouselPageChanged: ICarouselProps<'simple' | 'pro'>['onPageChanged'];
let mockCarouselScrollEnabled: boolean | undefined;
const mockCarouselScrollTo = jest.fn();
const mockModeSelectorOpen = jest.fn<void, [unknown]>();
const mockModeDialogShow = jest.fn(
  (options: { renderContent: React.ReactNode; onClose: () => void }) => ({
    close: async () => options.onClose(),
  }),
);
jest.mock('../../PerpsProviderMirror', () => ({
  PerpsProviderMirror: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

let mockHideValue = false;
let mockAccountAddress = 'account-a';
let mockSubmitting = false;
const mockSetSettings = jest.fn();
const mockSetFilter = jest.fn();
const mockSetViewState = jest.fn();
const mockCancelOrder = jest.fn();
const mockChaseOrder = jest.fn();
let mockCanMutateOrders = true;
let mockChasingOrderIds = new Set<number>();
const mockEditTpsl = jest.fn();
const mockAdjustMargin = jest.fn();
let mockTrades: IFill[] = [
  {
    coin: 'BTC',
    px: '50000',
    sz: '0.1',
    side: 'A',
    time: 1_790_730_000_000,
    startPosition: '0.1',
    dir: 'Close Long',
    closedPnl: '123.45',
    hash: '0x1234',
    oid: 1,
    tid: 1,
    crossed: false,
    fee: '0',
    feeToken: 'USDC',
    twapId: null,
  },
];
let mockTwapSliceFills: {
  accountAddress?: string;
  fills: ITwapSliceFill[];
} = { fills: [] };
let mockOrders: {
  oid: number;
  coin: string;
  side: 'B';
  orderType: string;
  tif?: 'Gtc' | 'Ioc' | 'Alo';
  sz: string;
  origSz: string;
  limitPx: string;
  triggerPx: string;
  isTrigger: boolean;
  isPositionTpsl?: boolean;
  triggerCondition?: string;
  timestamp: number;
}[] = [];
let mockTwapState: {
  accountAddress: string;
  twapOrders: { twapId: number; state: { coin: string } }[];
} = { accountAddress: 'account-a', twapOrders: [] };
const mockTradingModeSwitch = jest.fn<void, [unknown]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    ui: { button: { click: jest.fn() } },
    perp: {
      common: {
        perpTradingModeSwitch: (params: unknown) =>
          mockTradingModeSwitch(params),
        perpTradingModeSelectorOpen: (params: unknown) =>
          mockModeSelectorOpen(params),
      },
    },
  },
}));

jest.mock('@onekeyhq/kit/src/components/RollingNumberText', () => ({
  RollingNumberText: (
    props: import('@onekeyhq/components').ISizableTextProps,
  ) => {
    const { SizableText } = jest.requireMock(
      '@onekeyhq/components',
    ) as typeof import('@onekeyhq/components');
    return <SizableText {...props} />;
  },
}));

jest.mock('@onekeyhq/components', () => {
  const { useImperativeHandle, useState } =
    jest.requireActual<typeof import('react')>('react');
  function MockCarousel({
    ref,
    data = [],
    renderItem,
    defaultIndex = 0,
    onPageChanged,
    pagerProps,
  }: ICarouselProps<'simple' | 'pro'>) {
    const [index, setIndex] = useState(defaultIndex);
    mockCarouselPageChanged = (nextIndex) => {
      if (pagerProps?.scrollEnabled !== false) setIndex(nextIndex);
      onPageChanged?.(nextIndex);
    };
    mockCarouselScrollEnabled = pagerProps?.scrollEnabled ?? true;
    useImperativeHandle(ref, () => ({
      scrollTo: (target: { index: number }) => {
        mockCarouselScrollTo(target);
        setIndex(target.index);
        onPageChanged?.(target.index);
      },
      prev: jest.fn(),
      next: jest.fn(),
      getCurrentIndex: () => index,
      setScrollEnabled: jest.fn(),
    }));
    return <>{renderItem({ item: data[index], index })}</>;
  }
  const Box = ({
    children,
    testID,
    display,
    onPress,
    disabled,
    accessibilityState,
    accessibilityLabel,
    color,
  }: {
    children?: React.ReactNode;
    testID?: string;
    display?: 'flex' | 'none';
    onPress?: () => void;
    disabled?: boolean;
    accessibilityState?: { selected?: boolean; checked?: boolean };
    accessibilityLabel?: string;
    color?: string;
  }) =>
    onPress ? (
      <button
        type="button"
        data-testid={testID}
        style={{ display }}
        onClick={onPress}
        disabled={disabled}
        data-selected={accessibilityState?.selected}
        data-checked={accessibilityState?.checked}
        aria-label={accessibilityLabel}
      >
        {children}
      </button>
    ) : (
      <div data-testid={testID} style={{ display }} data-color={color}>
        {children}
      </div>
    );
  return {
    Dialog: {
      Header: Box,
      show: (options: {
        renderContent: React.ReactNode;
        onClose: () => void;
      }) => mockModeDialogShow(options),
    },
    Button: Box,
    ButtonFrame: Box,
    Carousel: MockCarousel,
    getSharedButtonStyles: () => ({ sharedFrameStyles: {}, color: '$text' }),
    SizableText: Box,
    NumberSizeableText: Box,
    XStack: Box,
    YStack: Box,
    Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
    IconButton: () => null,
  };
});

jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  LeverageBadge: ({ leverage }: { leverage: number }) => (
    <span>{leverage}x</span>
  ),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [{ accountAddress: mockAccountAddress }],
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
  usePerpsCustomSettingsAtom: () => [
    { mobileTradingMode: mockTradingMode },
    mockSetSettings,
  ],
}));

it('preserves the requested history market across account resets and allows changing filters', () => {
  const initialProps: { coin?: string } = { coin: 'xyz:TSLA' };
  const { result, rerender } = renderHook(
    ({ coin }: { coin?: string }) => useTradeHistoryFilters(coin),
    { initialProps },
  );
  expect(result.current.filters).toEqual({
    type: 'all',
    side: 'all',
    market: 'xyz:TSLA',
  });
  act(() => result.current.setFilters({ type: 'all', side: 'all' }));
  expect(result.current.filters.market).toBeUndefined();
  mockAccountAddress = 'account-b';
  rerender({ coin: 'xyz:TSLA' });
  expect(result.current.filters.market).toBe('xyz:TSLA');
  rerender({ coin: undefined });
  expect(result.current.filters.market).toBeUndefined();
  mockAccountAddress = 'account-a';
});
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('../../hooks/usePerpOrderInfoPanel', () => ({
  usePerpTradesHistory: () => ({ trades: mockTrades }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useHyperliquidActions: () => ({
    current: {
      setTradeRouteViewState: mockSetViewState,
      showSetPositionTpslUI: mockEditTpsl,
    },
  }),
  useTradingLoadingAtom: () => [mockSubmitting],
  usePerpsTwapSliceFillsAtom: () => [mockTwapSliceFills],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  useOrderFilterByCurrentTokenAtom: () => [true, mockSetFilter],
  usePerpsTwapHistoryAtom: () => [{ accountAddress: 'account-a', history: [] }],
  usePerpsActiveTwapOrdersAtom: () => [mockTwapState],
}));
jest.mock('../../hooks/usePerpsAccountScopedOpenOrdersByCoin', () => ({
  usePerpsAccountScopedOpenOrdersByCoin: () => mockOrders,
}));
jest.mock('../../hooks/usePerpsAccountScopedCacheAddress', () => ({
  usePerpsAccountScopedCacheAddress: () => 'account-a',
}));
jest.mock('../OrderInfoPanel/hooks/useOpenOrderActions', () => ({
  useOpenOrderActions: () => ({
    canMutateScopedOrders: mockCanMutateOrders,
    chasingOrderIds: mockChasingOrderIds,
    handleCancelOrder: mockCancelOrder,
    handleChaseOrderPress: mockChaseOrder,
  }),
}));
jest.mock('../../hooks/useShowPositionShare', () => ({
  useShowPositionShare: () => ({ showPositionShare: jest.fn() }),
}));
jest.mock('../OrderInfoPanel/AdjustPositionMarginModal', () => ({
  showAdjustPositionMarginDialog: (params: unknown) => {
    mockAdjustMargin(params);
  },
}));
jest.mock('../OrderInfoPanel/SetTpslModal', () => ({
  showSetTpslDialog: jest.fn(),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
    formatDate: () => '2026-10-20',
  }),
}));

it.each(['123.45', '-123.45'])(
  'masks home trade PnL %s in text and accessibility labels',
  (closedPnl) => {
    mockTrades[0].closedPnl = closedPnl;
    mockHideValue = false;
    const { getByTestId, rerender } = render(<SimpleTradeHistory />);
    const row = () => getByTestId('perps-simple-trade-BTC-1');
    const visibleText = row().textContent;
    const visibleLabel = row().getAttribute('aria-label');
    expect(visibleText).toContain('123.45');
    expect(visibleLabel).toContain('123.45');
    mockHideValue = true;
    rerender(<SimpleTradeHistory />);
    expect(row().textContent).not.toContain('123.45');
    expect(row().getAttribute('aria-label')).not.toContain('123.45');
    expect(row().textContent).toContain('****');
    expect(row().getAttribute('aria-label')).toContain('****');
    expect(
      row().querySelector('[data-color="$textSubdued"]')?.textContent,
    ).toBe('****');
    rerender(<SimpleTradeHistory coin="BTC" />);
    expect(row().textContent).toContain('123.45');
    expect(row().getAttribute('aria-label')).toContain('123.45');
    mockHideValue = false;
    rerender(<SimpleTradeHistory />);
    expect(row().textContent).toBe(visibleText);
    expect(row().getAttribute('aria-label')).toBe(visibleLabel);
  },
);

it('keeps ordinary fills in the Easy preview and filters the same TWAP slices as Trades', () => {
  const previousTrades = mockTrades;
  const [fill] = mockTrades;
  const matchedTwap = { ...fill, tid: 4, time: fill.time + 4 };
  mockTrades = [
    ...mockTrades,
    { ...fill, tid: 2, twapId: 0, time: fill.time + 5 },
    { ...fill, tid: 3, twapId: 12, time: fill.time + 3 },
    matchedTwap,
  ];
  mockTwapSliceFills = {
    accountAddress: mockAccountAddress.toUpperCase(),
    fills: [{ twapId: 13, fill: matchedTwap }],
  };
  try {
    const { getByTestId, queryByTestId, rerender } = render(
      <SimpleTradeHistory coin="BTC" />,
    );
    expect(getByTestId('perps-simple-trade-BTC-1')).toBeTruthy();
    expect(queryByTestId('perps-simple-trade-BTC-2')).toBeNull();
    expect(queryByTestId('perps-simple-trade-BTC-3')).toBeNull();
    expect(queryByTestId('perps-simple-trade-BTC-4')).toBeNull();

    mockTwapSliceFills = { ...mockTwapSliceFills, accountAddress: 'other' };
    rerender(<SimpleTradeHistory coin="BTC" />);
    expect(getByTestId('perps-simple-trade-BTC-4')).toBeTruthy();
    expect(queryByTestId('perps-simple-trade-BTC-2')).toBeNull();
  } finally {
    mockTrades = previousTrades;
    mockTwapSliceFills = { fills: [] };
  }
});

it('keeps TWAP accessible inside the orders tab when no basic orders exist', async () => {
  const { queryByTestId, getByTestId, rerender } = render(
    <SimplePortfolioTabs
      positionCount={0}
      orderCount={2}
      testIDPrefix="twap-only"
    >
      {(tab) => (tab === 'orders' ? <SimpleTwapEntry count={2} /> : null)}
    </SimplePortfolioTabs>,
  );
  expect(getByTestId('twap-only-orders-tab').textContent).toContain('2');
  expect(getByTestId('perps-simple-twap-entry').textContent).toContain('2');
  fireEvent.click(getByTestId('perps-simple-twap-entry'));
  await waitFor(() => expect(mockSetSettings).toHaveBeenCalledTimes(1));
  expect(mockSetFilter).toHaveBeenCalledWith(false);
  expect(mockSetViewState).toHaveBeenCalledWith({
    infoPanelTab: 'OpenOrders',
    openOrdersSubTab: 'twap',
  });
  expect(mockTradingModeSwitch).toHaveBeenCalledWith({
    fromMode: 'simple',
    toMode: 'pro',
    source: 'twapOrders',
  });
  const updateSettings = mockSetSettings.mock.calls[0][0] as (previous: {
    mobileTradingMode: string;
    otherSetting: boolean;
  }) => { mobileTradingMode: string; otherSetting: boolean };
  expect(
    updateSettings({ mobileTradingMode: 'simple', otherSetting: true }),
  ).toEqual({
    mobileTradingMode: 'pro',
    otherSetting: true,
  });
  rerender(<SimpleTwapEntry count={0} />);
  expect(queryByTestId('perps-simple-twap-entry')).toBeNull();
});

it('does not switch trading mode while an order is being submitted', () => {
  mockSetSettings.mockClear();
  mockSetViewState.mockClear();
  mockSetFilter.mockClear();
  mockSubmitting = true;
  const { getByTestId } = render(<SimpleTwapEntry count={1} />);
  fireEvent.click(getByTestId('perps-simple-twap-entry'));
  expect(mockSetSettings).not.toHaveBeenCalled();
  expect(mockSetViewState).not.toHaveBeenCalled();
  expect(mockSetFilter).not.toHaveBeenCalled();
  mockSubmitting = false;
});

it('offers Chase for eligible limit orders, hides spot, and summarizes scoped TWAP separately', () => {
  mockOrders = ['Limit', 'Stop Market', 'Take Profit Limit', 'Limit'].map(
    (orderType, index) => ({
      oid: index + 1,
      coin: index === 3 ? '@107' : 'BTC',
      side: 'B',
      orderType,
      tif: 'Gtc',
      sz: '1',
      origSz: '2',
      limitPx: '100',
      triggerPx: '90',
      isTrigger: index === 1 || index === 2,
      timestamp: 1_700_000_000_000,
    }),
  );
  mockTwapState = {
    accountAddress: 'account-a',
    twapOrders: [
      { twapId: 1, state: { coin: 'BTC' } },
      { twapId: 2, state: { coin: '@107' } },
    ],
  };
  const { getByTestId, queryByTestId, queryAllByTestId, rerender } = render(
    <SimpleMarketPortfolio coin="BTC" />,
  );
  expect(getByTestId('perps-simple-market-orders-tab').textContent).toContain(
    '4',
  );
  expect(queryAllByTestId('perps-simple-order-BTC')).toHaveLength(3);
  expect(queryByTestId('perps-simple-order-@107')).toBeNull();
  fireEvent.click(getByTestId('perps-simple-chase-order-1'));
  expect(mockChaseOrder).toHaveBeenCalledWith(mockOrders[0]);
  expect(queryByTestId('perps-simple-chase-order-2')).toBeNull();
  expect(queryByTestId('perps-simple-chase-order-3')).toBeNull();
  expect(queryByTestId('perps-simple-chase-order-4')).toBeNull();
  expect(getByTestId('perps-simple-twap-entry').textContent).toContain('1');
  fireEvent.click(getByTestId('perps-simple-close-order-1'));
  expect(mockCancelOrder).toHaveBeenCalledWith(mockOrders[0]);

  mockChaseOrder.mockClear();
  mockCancelOrder.mockClear();
  mockChasingOrderIds = new Set([1]);
  rerender(<SimpleMarketPortfolio coin="BTC" />);
  fireEvent.click(getByTestId('perps-simple-chase-order-1'));
  fireEvent.click(getByTestId('perps-simple-close-order-1'));
  expect(mockChaseOrder).not.toHaveBeenCalled();
  expect(mockCancelOrder).not.toHaveBeenCalled();

  mockChasingOrderIds = new Set();
  mockCanMutateOrders = false;
  rerender(<SimpleMarketPortfolio coin="BTC" />);
  fireEvent.click(getByTestId('perps-simple-chase-order-1'));
  fireEvent.click(getByTestId('perps-simple-close-order-1'));
  expect(mockChaseOrder).not.toHaveBeenCalled();
  expect(mockCancelOrder).not.toHaveBeenCalled();
  mockCanMutateOrders = true;

  mockOrders = [];
  rerender(<SimpleMarketPortfolio coin="BTC" />);
  expect(getByTestId('perps-simple-market-orders-tab').textContent).toContain(
    '1',
  );
  expect(getByTestId('perps-simple-twap-entry')).toBeTruthy();

  mockTwapState = { ...mockTwapState, accountAddress: 'account-b' };
  rerender(<SimpleMarketPortfolio coin="BTC" />);
  expect(queryByTestId('perps-simple-twap-entry')).toBeNull();
  mockTwapState = { accountAddress: 'account-a', twapOrders: [] };
});

it.each([undefined, 'orders'] as const)(
  'shows the market orders panel with initial tab %s and allows switching',
  (initialTab) => {
    mockOrders = [];
    mockTwapState = {
      accountAddress: 'account-a',
      twapOrders: [{ twapId: 1, state: { coin: 'BTC' } }],
    };
    const position = {
      position: {
        coin: 'BTC',
        szi: '1',
        unrealizedPnl: '0',
        returnOnEquity: '0',
        positionValue: '100',
        entryPx: '100',
        liquidationPx: '50',
        leverage: { type: 'cross', value: 2 },
      },
    } as IPerpsAssetPosition;
    const { getByTestId, rerender } = render(
      <SimpleMarketPortfolio
        coin="BTC"
        position={position}
        initialTab={initialTab}
      />,
    );
    const entry = getByTestId('perps-simple-twap-entry');
    const ordersPanel = entry.parentElement?.parentElement;
    expect(ordersPanel?.style.display).toBe(
      initialTab === 'orders' ? 'flex' : 'none',
    );
    fireEvent.click(getByTestId('perps-simple-market-orders-tab'));
    expect(ordersPanel?.style.display).toBe('flex');
    fireEvent.click(getByTestId('perps-simple-market-positions-tab'));
    expect(ordersPanel?.style.display).toBe('none');
    fireEvent.click(getByTestId('perps-simple-market-orders-tab'));
    mockTwapState = { accountAddress: 'account-a', twapOrders: [] };
    rerender(
      <SimpleMarketPortfolio
        coin="BTC"
        position={position}
        initialTab={initialTab}
      />,
    );
    expect(
      getByTestId('perps-simple-market-positions-tab').getAttribute(
        'data-selected',
      ),
    ).toBe('true');
  },
);

it('masks home summaries while keeping market details visible', () => {
  mockHideValue = false;
  const item = {
    position: {
      coin: 'BTC',
      szi: '12',
      unrealizedPnl: '123.45',
      returnOnEquity: '0.2345',
      positionValue: '987.65',
      entryPx: '54.32',
      liquidationPx: '43.21',
      leverage: { type: 'cross', value: 5 },
    },
  } as IPerpsAssetPosition;
  const content = () => (
    <>
      <div data-testid="home">
        <SimplePositionSummary item={item} onPress={jest.fn()} />
        <SimpleOrderSummary
          coin="ETH"
          side="B"
          orderType="Limit"
          size="789"
          price="456.78"
          hideValue={mockHideValue}
        />
      </div>
      <div data-testid="details">
        <SimplePositionCard item={item} accountAddress="account-a" />
        <SimpleOrderSummary
          coin="ETH"
          side="B"
          orderType="Limit"
          size="789"
          price="456.78"
          details={[{ label: 'Original size', value: '789 ETH' }]}
        />
      </div>
    </>
  );
  const { container, getByTestId, rerender } = render(content());
  const visibleText = container.textContent;
  const sensitiveValues = [
    '123.45',
    '23.45%',
    '987.65',
    '54.32',
    '43.21',
    '789',
    '456.78',
  ];
  for (const value of sensitiveValues) expect(visibleText).toContain(value);

  mockHideValue = true;
  rerender(content());
  for (const value of sensitiveValues) {
    expect(getByTestId('home').textContent).not.toContain(value);
    expect(getByTestId('details').textContent).toContain(value);
  }
  expect(getByTestId('home').textContent).toContain('****');
  expect(getByTestId('details').textContent).not.toContain('****');
  expect(container.textContent).toContain('BTC');
  expect(container.textContent).toContain('ETH');

  mockHideValue = false;
  rerender(content());
  expect(container.textContent).toBe(visibleText);
});

it('shows isolated margin, unavailable liquidation price and the existing TP/SL editor', () => {
  mockHideValue = false;
  mockOrders = [
    {
      oid: 1,
      coin: 'UNI',
      side: 'B',
      orderType: 'Stop Market',
      sz: '0',
      origSz: '0',
      isPositionTpsl: true,
      isTrigger: true,
      triggerCondition: 'Price below 6.5',
      limitPx: '6',
      triggerPx: '6.5',
      timestamp: 1_700_000_000_000,
    },
  ];
  const item = {
    position: {
      coin: 'UNI',
      szi: '8.8',
      unrealizedPnl: '1.34',
      returnOnEquity: '0.21',
      positionValue: '65.31',
      entryPx: '7.26945',
      liquidationPx: null,
      marginUsed: '12.34',
      leverage: { type: 'isolated', value: 10 },
    },
  } as IPerpsAssetPosition;
  const { container, getByTestId, queryByTestId, rerender } = render(
    <SimplePositionCard item={item} accountAddress="account-a" />,
  );
  expect(container.textContent).toContain('N/A');
  expect(getByTestId('perps-simple-position-margin').textContent).toContain(
    '$12.34',
  );
  expect(
    getByTestId('perps-simple-position-margin').querySelector(
      '[data-testid="icon-PencilOutline"]',
    ),
  ).toBeTruthy();
  fireEvent.click(getByTestId('perps-simple-position-margin'));
  expect(mockAdjustMargin).toHaveBeenCalledWith(
    expect.objectContaining({
      coin: item.position.coin,
      expectedAccountAddress: 'account-a',
      tradingUiMode: 'simple',
    }),
  );
  mockAdjustMargin.mockClear();
  rerender(<SimplePositionCard item={item} accountAddress="account-b" />);
  fireEvent.click(getByTestId('perps-simple-position-margin'));
  expect(mockAdjustMargin).not.toHaveBeenCalled();
  rerender(<SimplePositionCard item={item} accountAddress="account-a" />);
  fireEvent.click(getByTestId('perps-simple-position-tpsl'));
  expect(mockEditTpsl).toHaveBeenCalledWith(
    expect.objectContaining({
      position: item.position,
      isMobile: true,
      expectedAccountAddress: 'account-a',
    }),
  );
  mockHideValue = true;
  rerender(<SimplePositionCard item={item} accountAddress="account-a" />);
  expect(getByTestId('perps-simple-position-margin').textContent).toContain(
    '12.34',
  );
  expect(container.textContent).toContain('6.5');
  mockHideValue = false;
  rerender(
    <SimplePositionCard
      accountAddress="account-a"
      item={{
        ...item,
        position: {
          ...item.position,
          liquidationPx: '5',
          leverage: { type: 'cross', value: 10 },
        },
      }}
    />,
  );
  expect(queryByTestId('perps-simple-position-margin')).toBeNull();
  expect(container.textContent).not.toContain('N/A');
  expect(container.textContent).toContain('$5');
  mockOrders = [];
});

it.each([
  ['above', 'perp.order_stop_market', 'perp.tp_sl_above'],
  ['below', 'perp.order_tp_market', 'perp.tp_sl_below'],
])(
  'localizes the full %s condition for position-sized market triggers',
  (direction, orderTypeLabel, conditionLabel) => {
    mockOrders = [
      {
        oid: 1,
        coin: 'UNI',
        side: 'B',
        orderType: 'Trigger',
        sz: '0',
        origSz: '0',
        isPositionTpsl: true,
        isTrigger: true,
        triggerCondition: `Price ${direction} 7.5`,
        limitPx: '8',
        triggerPx: '7.5',
        timestamp: 1_700_000_000_000,
      },
    ];
    const { getByTestId } = render(<SimpleMarketPortfolio coin="UNI" />);
    const card = getByTestId('perps-simple-order-UNI');
    expect(card.textContent).toContain(orderTypeLabel);
    expect(card.textContent).toContain('perp.position_market');
    expect(card.textContent).toContain(`${conditionLabel} 7.5`);
    expect(card.textContent).not.toContain(`Price ${direction}`);
    expect(card.textContent).not.toContain('$8');
    expect(card.textContent).not.toContain('0 UNI');
    expect(card.textContent?.match(/--/g)).toHaveLength(4);
    expect(card.textContent).toContain('perp.open_orders_trigger_condition');
    expect(card.textContent).toContain('perp.open_orders_cancel');
    mockOrders = [];
  },
);

it.each(['simple', 'pro'] as const)(
  'tracks opening and confirming a change from %s',
  async (mode) => {
    mockTradingMode = mode;
    mockTradingModeSwitch.mockClear();
    mockModeSelectorOpen.mockClear();
    mockModeDialogShow.mockClear();
    mockSetSettings.mockClear();
    const { getByTestId } = render(<PerpsMobileModeSelector />);
    fireEvent.click(getByTestId('perps-mode-switch'));
    fireEvent.click(getByTestId('perps-mode-switch'));
    expect(mockModeSelectorOpen).toHaveBeenCalledTimes(1);
    expect(mockModeSelectorOpen).toHaveBeenCalledWith({ tradingUiMode: mode });
    const dialog = render(mockModeDialogShow.mock.calls[0][0].renderContent);
    expect(dialog.getByTestId(`perps-mode-preview-${mode}`)).toBeTruthy();
    expect(
      dialog
        .getByTestId(`perps-mode-dialog-${mode}`)
        .getAttribute('data-checked'),
    ).toBe('true');
    const nextMode = mode === 'simple' ? 'pro' : 'simple';
    fireEvent.click(dialog.getByTestId(`perps-mode-dialog-${nextMode}`));
    expect(dialog.queryByTestId(`perps-mode-preview-${mode}`)).toBeNull();
    expect(dialog.getByTestId(`perps-mode-preview-${nextMode}`)).toBeTruthy();
    expect(mockSetSettings).not.toHaveBeenCalled();
    expect(mockTradingModeSwitch).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(dialog.getByTestId('perps-mode-dialog-confirm')),
    );
    expect(mockTradingModeSwitch).toHaveBeenCalledTimes(1);
    expect(mockSetSettings).toHaveBeenCalledTimes(1);
    expect(mockTradingModeSwitch).toHaveBeenCalledWith({
      fromMode: mode,
      toMode: nextMode,
      source: 'modeSelector',
    });
    mockTradingMode = 'simple';
  },
);

it('keeps the latest preview and confirmation in sync across repeated switches', () => {
  const onSelect = jest.fn();
  const dialog = render(<TradingModeOptions onSelect={onSelect} />);
  for (const mode of ['pro', 'simple', 'pro', 'simple', 'pro'] as const) {
    fireEvent.click(dialog.getByTestId(`perps-mode-dialog-${mode}`));
    expect(dialog.getByTestId(`perps-mode-preview-${mode}`)).toBeTruthy();
    expect(
      dialog
        .getByTestId(`perps-mode-dialog-${mode}`)
        .getAttribute('data-checked'),
    ).toBe('true');
  }
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByTestId('perps-mode-dialog-confirm'));
  expect(onSelect).toHaveBeenCalledWith('pro');
});

it('syncs swiping with the selected mode and only applies it on confirmation', () => {
  const onSelect = jest.fn();
  const dialog = render(<TradingModeOptions onSelect={onSelect} />);
  for (const [index, mode] of [
    [1, 'pro'],
    [0, 'simple'],
    [1, 'pro'],
  ] as const) {
    const changePage = mockCarouselPageChanged;
    act(() => changePage?.(index));
    expect(
      dialog
        .getByTestId(`perps-mode-dialog-${mode}`)
        .getAttribute('data-checked'),
    ).toBe('true');
    expect(dialog.getByTestId(`perps-mode-preview-${mode}`)).toBeTruthy();
  }
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByTestId('perps-mode-dialog-confirm'));
  expect(onSelect).toHaveBeenCalledWith('pro');
});

it('moves the carousel when a mode is tapped', () => {
  mockCarouselScrollTo.mockClear();
  const dialog = render(<TradingModeOptions onSelect={jest.fn()} />);
  fireEvent.click(dialog.getByTestId('perps-mode-dialog-pro'));
  expect(mockCarouselScrollTo).toHaveBeenLastCalledWith({ index: 1 });
  fireEvent.click(dialog.getByTestId('perps-mode-dialog-simple'));
  expect(mockCarouselScrollTo).toHaveBeenLastCalledWith({ index: 0 });
});

it('prevents changing or confirming the preview while an order is submitting', () => {
  const onSelect = jest.fn();
  const dialog = render(<TradingModeOptions onSelect={onSelect} />);
  fireEvent.click(dialog.getByTestId('perps-mode-dialog-pro'));
  mockSubmitting = true;
  // Re-render the open dialog after submission starts elsewhere in the app.
  dialog.rerender(<TradingModeOptions onSelect={onSelect} />);
  expect(mockCarouselScrollEnabled).toBe(false);
  // A page event already in flight must not change the selection after disabling.
  act(() => mockCarouselPageChanged?.(0));
  expect(
    dialog.getByTestId('perps-mode-dialog-pro').getAttribute('data-checked'),
  ).toBe('true');
  for (const action of ['simple', 'pro', 'confirm']) {
    expect(
      dialog
        .getByTestId(`perps-mode-dialog-${action}`)
        .hasAttribute('disabled'),
    ).toBe(true);
    fireEvent.click(dialog.getByTestId(`perps-mode-dialog-${action}`));
  }
  expect(dialog.getByTestId('perps-mode-preview-pro')).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
  mockSubmitting = false;
});

it('does not track confirming the current trading mode as a switch', async () => {
  mockTradingModeSwitch.mockClear();
  mockModeDialogShow.mockClear();
  const { getByTestId } = render(<PerpsMobileModeSelector />);
  fireEvent.click(getByTestId('perps-mode-switch'));
  const dialog = render(mockModeDialogShow.mock.calls[0][0].renderContent);
  await act(async () =>
    fireEvent.click(dialog.getByTestId('perps-mode-dialog-confirm')),
  );
  expect(mockTradingModeSwitch).not.toHaveBeenCalled();
});
