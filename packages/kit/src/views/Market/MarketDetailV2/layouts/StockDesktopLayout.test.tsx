/** @jest-environment jsdom */
// cspell:ignore Financials

import { useContext } from 'react';
import type { ReactNode } from 'react';

import { act, fireEvent, render, renderHook } from '@testing-library/react';

import { TradingViewDesktopToolbarContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopToolbarContext';
import { US_MARKET_23X5_CONFIG } from '@onekeyhq/shared/src/utils/tradingHoursUtils.testFixtures';
import type { IMarketAccountPortfolioDisplayItem } from '@onekeyhq/shared/types/marketV2';

import {
  StockChart,
  StockDesktopLayout,
  useStockDetailTab,
} from './StockDesktopLayout';

const mockSetChartDisplayMode = jest.fn();
let mockChartDisplayMode: 'simple' | 'pro' = 'simple';
const mockRecordTabChange = jest.fn();
let mockPreferPosition = false;
let mockPortfolioData: IMarketAccountPortfolioDisplayItem[] = [];
let mockIsPortfolioPending = false;
let mockIsPortfolioIncomplete = false;
let mockPriceMode: 'share' | 'token' = 'share';
let mockPriceSourceReady = true;
let mockSharePriceAvailable = false;
let mockStockEntry:
  | { enteredAt: number; quoteRequestedAt?: number; session?: string }
  | undefined;
let mockTradingHours: typeof US_MARKET_23X5_CONFIG | undefined;
const mockStockSimpleChart = jest.fn(
  (_props: { priceMode: 'share' | 'token'; range: string }) => (
    <div data-testid="stock-simple-chart" />
  ),
);

jest.mock('react-intl', () => ({
  ...jest.requireActual<typeof import('react-intl')>('react-intl'),
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const Stack = ({
    children,
    testID,
    width,
    minWidth,
  }: {
    children?: ReactNode;
    testID?: string;
    width?: number | string;
    minWidth?: number | string;
  }) => (
    <div data-testid={testID} data-width={width} data-min-width={minWidth}>
      {children}
    </div>
  );
  const Button = ({
    children,
    onPress,
    testID,
    variant,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
    variant?: string;
  }) => (
    <button
      data-testid={testID}
      data-variant={variant}
      onClick={onPress}
      type="button"
    >
      {children}
    </button>
  );

  return {
    Button,
    DashText: Stack,
    Empty: ({ testID }: { testID?: string }) => <div data-testid={testID} />,
    Tooltip: ({ renderTrigger }: { renderTrigger?: ReactNode }) => (
      <>{renderTrigger}</>
    ),
    Icon: Stack,
    NumberSizeableText: Stack,
    SizableText: Stack,
    Skeleton: Stack,
    Spinner: Stack,
    ScrollView: Stack,
    Stack,
    XStack: Stack,
    YStack: Stack,
    useMedia: () => ({ gtLg: true }),
  };
});

jest.mock('react-native-pager-view', () => ({
  useWebCollapsiblePagerPage: () => null,
}));
jest.mock('react-native-reanimated', () => ({}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
  useMarketDetailChartDisplayModePersistAtom: () => [
    { mode: mockChartDisplayMode },
    mockSetChartDisplayMode,
  ],
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock(
  '../components/InformationTabs/components/Portfolio/components/PnlCell',
  () => ({ PnlCell: () => null }),
);
jest.mock('@onekeyhq/kit/src/hooks/useFormatDate', () => ({
  __esModule: true,
  default: () => ({ formatDate: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/MarketTokenPrice', () => ({
  MarketTokenPrice: ({ price }: { price: string }) => <span>{price}</span>,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage',
  () => ({ PriceChangePercentage: () => null }),
);
jest.mock('@onekeyhq/shared/src/logger/scopes/dex', () => ({
  EWatchlistFrom: {},
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../components/MarketStarV2', () => ({
  MarketStarV2: () => null,
}));
jest.mock('../../components/PerpsBadges', () => ({
  StockMarketStatusBadge: () => null,
}));
jest.mock('../components/StockFinancials/StockFinancials', () => ({
  StockFinancials: () => null,
}));
jest.mock('../components/StockAnalystGauge', () => ({
  StockAnalystGauge: () => null,
  StockAnalystGaugeIcon: () => null,
  getStockAnalystGaugeReading: () => undefined,
  hasStockAnalystRatingsData: () => false,
  parseStockAnalystRatingCounts: () => ({ total: 0 }),
}));
jest.mock('./MarketEmbeddedSwap', () => ({
  MarketEmbeddedSwap: () => null,
}));
jest.mock('../components/TokenDetailHeader/ShareButton', () => ({
  ShareButton: () => null,
}));
jest.mock('../components/TokenSelector/MarketTokenSelector', () => ({
  MarketTokenSelector: () => null,
}));
jest.mock('../hooks/StockDetailContext', () => ({
  useStockDetail: () => ({
    stockId: mockStockEntry ? 'NVDA' : 'AAPL',
    stockEnteredAt: mockStockEntry?.enteredAt,
    stockQuoteFetchedAt: mockStockEntry?.quoteRequestedAt,
    tokenVariants: [],
    stockDetail: mockPriceSourceReady
      ? {
          price: '200',
          tags: ['US'],
          marketStatus: { session: mockStockEntry?.session },
        }
      : undefined,
    priceSource: {
      priceMode: mockPriceMode,
      sharePriceAvailable: mockSharePriceAvailable,
      isPriceSourceReady: mockPriceSourceReady,
    },
  }),
}));
jest.mock('../../hooks/useMarketBasicConfig', () => ({
  useMarketBasicConfig: () => ({
    basicConfig: { stockTradingHours: { US: mockTradingHours } },
  }),
}));
const getPortfolio = () => ({
  accountAddress: undefined,
  portfolioData: mockPortfolioData,
  hasPortfolioAccount: true,
  isRefreshing: false,
  isPortfolioPending: mockIsPortfolioPending,
  isPortfolioFailed: mockIsPortfolioIncomplete,
  resolvedVariantKeys: [],
  refreshStockPortfolio: jest
    .fn<Promise<void>, []>()
    .mockResolvedValue(undefined),
});
jest.mock('../hooks/useMarketDetailPositionTab', () => ({
  useMarketDetailPositionTab: () => ({
    preferPosition: mockPreferPosition,
    recordTabChange: mockRecordTabChange,
  }),
}));
jest.mock('../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({
    networkId: 'evm--1',
    tokenDetail: { price: '190' },
  }),
}));
jest.mock('./components/StockEventsSection', () => ({
  StockEventsSection: () => null,
}));
jest.mock('./components/StockNewsSection', () => ({
  StockNewsSection: () => null,
}));

jest.mock('../components/StockSimpleChart', () => {
  const {
    STOCK_SHARE_SIMPLE_CHART_RANGES,
    TOKEN_SIMPLE_CHART_RANGES,
    resolveStockSimpleChartRangeForPriceMode,
  } = jest.requireActual<
    typeof import('../components/StockSimpleChart/stockSimpleChartData')
  >('../components/StockSimpleChart/stockSimpleChartData');

  return {
    StockSimpleChart: (props: {
      priceMode: 'share' | 'token';
      range: string;
    }) => mockStockSimpleChart(props),
    STOCK_SHARE_SIMPLE_CHART_RANGES,
    TOKEN_SIMPLE_CHART_RANGES,
    resolveStockSimpleChartRangeForPriceMode,
    StockSimpleChartTimeRangeSelect: () => null,
    hasStockSimpleChartSessions: jest.requireActual<
      typeof import('../components/StockSimpleChart/stockSimpleChartData')
    >('../components/StockSimpleChart/stockSimpleChartData')
      .hasStockSimpleChartSessions,
    useStockSimpleChartSelection: jest.requireActual<
      typeof import('../components/StockSimpleChart/StockSimpleChartTimeRangeSelect')
    >('../components/StockSimpleChart/StockSimpleChartTimeRangeSelect')
      .useStockSimpleChartSelection,
  };
});

jest.mock('./components/MarketDesktopChartContainer', () => ({
  MarketDesktopChartContainer: ({
    children,
    footer,
  }: {
    children?: ReactNode;
    footer?: ReactNode;
  }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));

jest.mock('./components/MarketDetailProChartControls', () => ({
  MarketDetailProChartControls: ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>,
}));

function MockProChart() {
  const toolbar = useContext(TradingViewDesktopToolbarContext);
  return <div data-testid="stock-pro-chart">{toolbar}</div>;
}

describe('StockChart', () => {
  beforeEach(() => {
    mockSetChartDisplayMode.mockReset();
    mockStockSimpleChart.mockClear();
    mockChartDisplayMode = 'simple';
  });

  it('hands its mode switch and expand button to the Pro chart toolbar', () => {
    mockChartDisplayMode = 'pro';
    const props = {
      chartContainerTestID: 'stock-chart',
      priceMode: 'share',
      chartMode: 'native',
      onChartSwitch: jest.fn(),
      onEnterChartFullscreen: jest.fn(),
    } as const;
    const view = render(
      <StockChart
        {...props}
        marketTradingView={<MockProChart />}
        isChartFullscreen={false}
      />,
    );
    // Inside the chart's own row, so nothing floats over its trailing
    // controls.
    expect(
      view
        .getByTestId('stock-pro-chart')
        .querySelector('[data-testid="stock-chart-mode-control-pro"]'),
    ).not.toBeNull();
    expect(view.queryByTestId('stock-chart-fallback-toolbar')).toBeNull();

    // Without a Pro chart they keep a row of their own.
    view.rerender(
      <StockChart
        {...props}
        marketTradingView={null}
        isChartFullscreen={false}
      />,
    );
    expect(
      view
        .getByTestId('stock-chart-fallback-toolbar')
        .querySelector('[data-testid="stock-chart-mode-control-pro"]'),
    ).not.toBeNull();

    // Fullscreen restores the chart's own controls.
    view.rerender(
      <StockChart
        {...props}
        marketTradingView={<MockProChart />}
        isChartFullscreen
      />,
    );
    expect(view.queryByTestId('stock-chart-mode-control-pro')).toBeNull();
  });

  it('passes All through in token mode and sizes all six ranges', () => {
    const view = render(
      <StockChart
        chartContainerTestID="stock-chart"
        marketTradingView={<div />}
        priceMode="token"
        chartMode="native"
        onChartSwitch={jest.fn()}
        isChartFullscreen={false}
        onEnterChartFullscreen={jest.fn()}
      />,
    );

    // The selector row carries a minimum (not fixed) width so wider CJK
    // labels can grow the row instead of truncating.
    expect(
      view.getByTestId('stock-chart-range-selector').dataset.minWidth,
    ).toBe('226');

    fireEvent.click(view.getByTestId('stock-chart-range-All'));

    expect(mockStockSimpleChart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        priceMode: 'token',
        range: 'All',
        priceScaleFormat: 'full',
        onRangeFallback: expect.any(Function),
      }),
    );
  });

  it('offers 5Y instead of All for share prices and carries it across modes', () => {
    const renderChart = (priceMode: 'share' | 'token') => (
      <StockChart
        chartContainerTestID="stock-chart"
        marketTradingView={<div />}
        priceMode={priceMode}
        chartMode="native"
        onChartSwitch={jest.fn()}
        isChartFullscreen={false}
        onEnterChartFullscreen={jest.fn()}
      />
    );
    const view = render(renderChart('share'));

    // A share opens on the full trading day; picking a range leaves it.
    expect(mockStockSimpleChart.mock.calls.at(-1)?.[0]).toMatchObject({
      range: '1D',
      session: 'fullHours',
    });
    expect(view.queryByTestId('stock-chart-range-All')).toBeNull();
    expect(view.getByTestId('stock-chart-range-5Y').textContent).toBe(
      'market.5y',
    );
    // Five ranges (no 1H on the share price) plus the capsule's room.
    expect(view.queryByTestId('stock-chart-range-1H')).toBeNull();
    expect(
      view.getByTestId('stock-chart-range-selector').dataset.minWidth,
    ).toBe('318');

    fireEvent.click(view.getByTestId('stock-chart-range-5Y'));
    expect(mockStockSimpleChart).toHaveBeenLastCalledWith({
      priceMode: 'share',
      range: '5Y',
      priceScaleFormat: 'full',
    });

    view.rerender(renderChart('token'));
    expect(view.queryByTestId('stock-chart-range-5Y')).toBeNull();
    expect(mockStockSimpleChart).toHaveBeenLastCalledWith(
      expect.objectContaining({
        priceMode: 'token',
        range: 'All',
        priceScaleFormat: 'full',
        onRangeFallback: expect.any(Function),
      }),
    );

    view.rerender(renderChart('share'));
    expect(mockStockSimpleChart).toHaveBeenLastCalledWith({
      priceMode: 'share',
      range: '5Y',
      priceScaleFormat: 'full',
    });
  });
});

describe('useStockDetailTab', () => {
  beforeEach(() => {
    mockRecordTabChange.mockClear();
    mockPreferPosition = true;
  });

  it('opens on the remembered My position tab by default', () => {
    const { result } = renderHook(() => useStockDetailTab());
    expect(result.current.activeTab).toBe('position');
  });

  it('opens an explicit Overview entry on Overview and keeps the preference', () => {
    const { result, rerender } = renderHook(
      ({ section }: { section?: 'overview' }) => useStockDetailTab(section),
      { initialProps: { section: 'overview' as 'overview' | undefined } },
    );
    expect(result.current.activeTab).toBe('overview');
    // The request is cleared once shown; the tab stays put.
    rerender({ section: undefined });
    expect(result.current.activeTab).toBe('overview');
    expect(mockRecordTabChange).not.toHaveBeenCalled();
  });

  it('switches an open page to Overview when the request arrives later', () => {
    const { result, rerender } = renderHook(
      ({ section }: { section?: 'overview' }) => useStockDetailTab(section),
      { initialProps: { section: undefined as 'overview' | undefined } },
    );
    expect(result.current.activeTab).toBe('position');
    rerender({ section: 'overview' });
    expect(result.current.activeTab).toBe('overview');
    act(() => result.current.selectTab('position'));
    expect(result.current.activeTab).toBe('position');
    expect(mockRecordTabChange).toHaveBeenCalledWith(true);
  });
});

describe('StockDesktopLayout price source initialization', () => {
  const renderLayout = () => (
    <StockDesktopLayout
      portfolio={getPortfolio()}
      marketTradingView={<div />}
      swapToken={{
        networkId: 'evm--1',
        contractAddress: '0xaapl',
        symbol: 'AAPL',
        decimals: 18,
      }}
      swapInputDraftKey="stock-price-test"
      chartMode="native"
      showFavoriteButton={false}
      isChartFullscreen={false}
      chartFullscreenZIndex={1}
      onChartSwitch={jest.fn()}
      onEnterChartFullscreen={jest.fn()}
    />
  );

  afterEach(() => {
    mockPriceMode = 'share';
    mockPriceSourceReady = true;
    mockSharePriceAvailable = false;
    mockStockEntry = undefined;
    mockTradingHours = undefined;
    jest.restoreAllMocks();
  });

  it.each([
    ['open', 'share', true],
    ['closed', 'token', true],
    ['failed', 'token', false],
  ] as const)(
    'waits for the %s market default before mounting the price and chart',
    (_status, source, shareAvailable) => {
      mockPriceSourceReady = false;
      mockPriceMode = 'token';
      mockSharePriceAvailable = true;
      mockStockSimpleChart.mockClear();
      const view = render(renderLayout());
      expect(view.queryByTestId('stock-price-header')).toBeNull();
      expect(mockStockSimpleChart).not.toHaveBeenCalled();

      mockPriceSourceReady = true;
      mockPriceMode = source;
      mockSharePriceAvailable = shareAvailable;
      view.rerender(renderLayout());
      expect(view.getByTestId('stock-price-header')).toBeTruthy();
      expect(view.getByText(source === 'share' ? '200' : '190')).toBeTruthy();
      expect(mockStockSimpleChart).toHaveBeenLastCalledWith(
        expect.objectContaining({ priceMode: source }),
      );
      if (shareAvailable) {
        expect(
          view.getByTestId(`stock-price-mode-${source}`).dataset.variant,
        ).toBe('secondary');
      } else {
        expect(view.queryByTestId('stock-price-mode-share')).toBeNull();
      }
    },
  );

  it('keeps the overnight default from a page quote requested before the chart mounted', () => {
    const enteredAt = Date.parse('2026-12-07T08:59:55Z');
    const now = jest.spyOn(Date, 'now').mockReturnValue(enteredAt);
    mockStockEntry = { enteredAt };
    mockPriceSourceReady = false;
    mockStockSimpleChart.mockClear();
    const view = render(renderLayout());
    expect(mockStockSimpleChart).not.toHaveBeenCalled();

    mockStockEntry = {
      enteredAt,
      quoteRequestedAt: enteredAt + 1000,
      session: 'OVERNIGHT',
    };
    mockPriceSourceReady = true;
    now.mockReturnValue(enteredAt + 4000);
    view.rerender(renderLayout());
    expect(mockStockSimpleChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ priceMode: 'share', session: 'overnight' }),
    );

    now.mockReturnValue(enteredAt + 16_000);
    mockStockEntry = {
      enteredAt,
      quoteRequestedAt: Date.now(),
      session: 'PRE_MARKET',
    };
    view.rerender(renderLayout());
    expect(mockStockSimpleChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ session: 'overnight' }),
    );
    mockTradingHours = US_MARKET_23X5_CONFIG;
    view.rerender(renderLayout());
    expect(mockStockSimpleChart).toHaveBeenLastCalledWith(
      expect.objectContaining({ priceMode: 'share', session: 'overnight' }),
    );
  });
});

describe('StockDesktopLayout positions', () => {
  const renderLayout = () =>
    render(
      <StockDesktopLayout
        portfolio={getPortfolio()}
        marketTradingView={<div />}
        swapToken={{
          networkId: 'evm--1',
          contractAddress: '0xaapl',
          symbol: 'AAPL',
          decimals: 18,
        }}
        swapInputDraftKey="stock-portfolio-test"
        chartMode="native"
        showFavoriteButton={false}
        isChartFullscreen={false}
        chartFullscreenZIndex={1}
        onChartSwitch={jest.fn()}
        onEnterChartFullscreen={jest.fn()}
      />,
    );

  afterEach(() => {
    mockIsPortfolioPending = false;
    mockIsPortfolioIncomplete = false;
  });

  it.each([
    ['settled with no holdings', false, false, true],
    ['still loading', true, false, false],
    ['failed with nothing cached', false, true, false],
  ] as const)(
    'shows No positions: %s',
    (_case, isPending, isIncomplete, showsNoPositions) => {
      mockPreferPosition = true;
      mockPortfolioData = [];
      mockIsPortfolioPending = isPending;
      mockIsPortfolioIncomplete = isIncomplete;
      const view = renderLayout();
      expect(Boolean(view.queryByTestId('market-detail-portfolio-empty'))).toBe(
        showsNoPositions,
      );
    },
  );

  it.each([
    ['', true],
    ['NaN', true],
    ['0.009', false],
    ['0.01', true],
  ] as const)(
    'handles a positive holding valued at %s',
    (totalPrice, visible) => {
      mockPreferPosition = true;
      mockPortfolioData = [
        {
          networkId: 'evm--1',
          tokenAddress: '0xaapl',
          accountAddress: '0xaccount',
          symbol: 'AAPL-HOLDING',
          amount: '2',
          tokenPrice: '1',
          totalPrice,
        },
      ];
      const view = render(
        <StockDesktopLayout
          portfolio={getPortfolio()}
          marketTradingView={<div />}
          swapToken={{
            networkId: 'evm--1',
            contractAddress: '0xaapl',
            symbol: 'AAPL',
            decimals: 18,
          }}
          swapInputDraftKey="stock-portfolio-test"
          chartMode="native"
          showFavoriteButton={false}
          isChartFullscreen={false}
          chartFullscreenZIndex={1}
          onChartSwitch={jest.fn()}
          onEnterChartFullscreen={jest.fn()}
        />,
      );
      expect(Boolean(view.queryByText('AAPL-HOLDING'))).toBe(visible);
      if (visible && (!totalPrice || totalPrice === 'NaN')) {
        expect(view.getByText('--')).toBeTruthy();
        expect(view.queryByText('NaN')).toBeNull();
      }
    },
  );
});
