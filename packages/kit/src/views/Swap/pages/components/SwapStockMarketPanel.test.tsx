/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IStockSimpleChartRangeChange } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import type { useStockDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext';
import { StockDetailProvider } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext';
import type { IStockShareTitleQuote } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/stockShareTitleQuote';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  swrCacheUtils,
  swrKeys,
} from '@onekeyhq/shared/src/utils/swrCacheUtils';
import type {
  IMarketStockInfo,
  IMarketStockPublicDetail,
} from '@onekeyhq/shared/types/marketV2';

import {
  SwapStockMarketPanel,
  SwapStockMobileHeader,
  SwapStockVariantSelector,
} from './SwapStockMarketPanel';

const publicStockDetail: IMarketStockPublicDetail = {
  stockId: 'AAPL',
  symbol: 'AAPL',
  name: 'Apple',
  logoUrl: '',
  assetType: 'stock',
  currency: 'USD',
  categories: [],
  aliases: [],
  price: '340.97',
  priceUpdatedAt: '2026-10-12T20:00:00Z',
  marketStatus: { isOpen: false },
};

function createStockDetailState(): ReturnType<typeof useStockDetail> {
  return {
    priceSource: {
      priceMode: 'token',
      sharePriceAvailable: true,
      isPriceSourceReady: true,
      handlePriceModeChange: jest.fn(),
    },
    stockId: 'AAPL',
    stockDetail: publicStockDetail,
    isStockRoute: true,
    isStockDetailReady: false,
    isStockDetailLoading: true,
    isStockDetailError: false,
    isStockDetailStatusError: false,
    retryStockDetail: jest.fn<Promise<void>, []>().mockResolvedValue(undefined),
    tokenVariants: [],
    isTokenVariantsLoading: false,
    isTokenVariantPending: false,
    isTokenVariantsError: false,
    isTokenVariantsFresh: true,
    retryTokenVariants: jest
      .fn<Promise<void>, []>()
      .mockResolvedValue(undefined),
    setSelectedTokenId: jest.fn(),
  };
}

const openStockDetail: IMarketStockPublicDetail = {
  ...publicStockDetail,
  marketStatus: { isOpen: true },
};

let mockStockDetailState = createStockDetailState();
let mockStockSelectionPending = false;
let mockIdentityResolutionError = false;
let mockIdentityResolutionPending = false;
const mockRetryIdentityResolution = jest.fn();
let mockUseRealStockDetail = false;
let mockShareTitleQuote: IStockShareTitleQuote | undefined;
let mockPickedPriceMode: 'share' | 'token' | undefined;
let mockChartMode: 'simple' | 'pro' = 'simple';
let mockProSourceAvailable = false;
let mockGtLg = false;
let mockCurrentStockToken = {
  networkId: 'evm--1',
  contractAddress: '0xaapl',
  symbol: 'AAPLon',
};
const mockSimpleChart = jest.fn<
  null,
  [
    {
      priceMode?: 'share' | 'token';
      onPriceUpdate?: (price: number | undefined) => void;
      onRangeChange?: (
        change: IStockSimpleChartRangeChange | undefined,
      ) => void;
      retainPreviousRange?: boolean;
      shareTitleQuote?: IStockShareTitleQuote;
    },
  ]
>(() => null);
const mockProChart = jest.fn<
  null,
  [{ onPriceUpdate?: (data: { price: number }) => void }]
>(() => null);
const initialPlatformEnv = {
  isDesktop: platformEnv.isDesktop,
  isWeb: platformEnv.isWeb,
  isExtension: platformEnv.isExtension,
  isNative: platformEnv.isNative,
  isNativeIOS: platformEnv.isNativeIOS,
  isNativeAndroid: platformEnv.isNativeAndroid,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketStockDetail: jest.fn(),
      fetchMarketStockTokenVariants: jest.fn(),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useLocaleVariant', () => ({
  useLocaleVariant: () => 'en-US',
}));
// The real provider below asks where the account can pay; these cases have
// no account, so nothing is funded and no default waits.
jest.mock(
  '@onekeyhq/kit/src/views/Swap/hooks/useSwapStockFundedNetworks',
  () => {
    const account = { accountKey: '' };
    return {
      useSwapStockFundingAccount: () => account,
      useSwapStockFundedNetworks: () => ({
        fundedNetworkIds: new Set<string>(),
        isSettled: true,
      }),
    };
  },
);
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/components', () => {
  const deferredModule = jest.requireActual<
    typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise');
  const Frame = ({
    children,
    testID,
    color,
  }: {
    children?: ReactNode;
    testID?: string;
    color?: string;
  }) => (
    <div data-testid={testID} data-color={color}>
      {children}
    </div>
  );
  return {
    Select: () => null,
    Button: ({
      children,
      testID,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) => (
      <button data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ),
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => undefined,
    useMedia: () => ({ gtLg: mockGtLg }),
    useDeferredPromise: deferredModule.useDeferredPromise,
    useNetInfo: () => ({ isRawInternetReachable: true }),
    NumberSizeableText: Frame,
    ScrollView: Frame,
    SizableText: Frame,
    Stack: Frame,
    XStack: Frame,
    YStack: Frame,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => (
      <>{renderTrigger}</>
    ),
    Skeleton: ({
      width,
      height,
    }: {
      width?: number | string;
      height?: number | string;
    }) => (
      <div
        data-testid={
          width === 220 && height === 20 ? 'stock-status-loading' : 'skeleton'
        }
      />
    ),
  };
});
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  TradingViewNative: (props: {
    onPriceUpdate?: (data: { price: number }) => void;
  }) => mockProChart(props),
  getTradingViewNativeSourceKey: () => '',
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/MarketTokenPrice', () => ({
  BaseMarketTokenPrice: ({ price }: { price: string }) => <span>{price}</span>,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/components/MarketTooltipLabel',
  () => ({
    MarketTooltipLabel: ({ children }: { children?: ReactNode }) => children,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Market/components/PerpsBadges', () => ({
  StockSessionLabel: ({ session }: { session: string }) => (
    <span>{session}</span>
  ),
  StockMarketStatusBadge: ({
    stock,
    showLastUpdate = true,
    tokenTrading,
  }: {
    stock?: IMarketStockInfo;
    showLastUpdate?: boolean;
    tokenTrading?: {
      tradingHours?: { days?: string };
      isTradable: boolean;
      isStale: boolean;
    };
  }) => (
    <div
      data-testid="stock-status"
      data-title={stock?.title}
      data-is-open={String(stock?.isOpen)}
      data-updated-at={stock?.priceUpdatedAt}
      data-show-last-update={String(showLastUpdate)}
      data-token-days={tokenTrading?.tradingHours?.days ?? 'none'}
      data-token-tradable={String(tokenTrading?.isTradable)}
      data-token-stale={String(tokenTrading?.isStale)}
    />
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage',
  () => ({
    PriceChangePercentage: ({ children }: { children: ReactNode }) => (
      <span>{children}</span>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/StockSimpleChart',
  () => ({
    StockSimpleChartContent: (props: {
      priceMode?: 'share' | 'token';
      onPriceUpdate?: (price: number | undefined) => void;
      onRangeChange?: (
        change: IStockSimpleChartRangeChange | undefined,
      ) => void;
      retainPreviousRange?: boolean;
    }) => mockSimpleChart(props),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/components/MarketDesktopChartContainer',
  () => ({
    MarketDesktopChartContainer: ({
      children,
      footer,
      testID,
    }: {
      children: ReactNode;
      footer?: ReactNode;
      testID: string;
    }) => (
      <div>
        <div data-testid={testID}>{children}</div>
        {footer}
      </div>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockTokenInfo/StockTokenInfoPopover',
  () => ({
    StockTokenInfoPopover: ({ label }: { label: ReactNode }) => (
      <div data-testid="stock-token-info">{label}</div>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/StockTokenVariantSelector',
  () => ({ StockTokenVariantSelector: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext',
  () => {
    const actual = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext')
    >('@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext');
    const { useStockPriceSourceState } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/stockPriceSourceState')
    >(
      '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/stockPriceSourceState',
    );
    return {
      ...actual,
      useStockDetail: () => {
        const real = actual.useStockDetail();
        const priceSource = useStockPriceSourceState({
          stockId: mockStockDetailState.stockId,
          stockDetail: mockStockDetailState.stockDetail,
          isStockDetailError: mockStockDetailState.isStockDetailError,
          isMarketStatusFresh: mockStockDetailState.isStockDetailReady,
        });
        return mockUseRealStockDetail
          ? real
          : {
              ...mockStockDetailState,
              priceSource: {
                ...priceSource,
                handlePriceModeChange: (mode: 'share' | 'token') => {
                  mockPickedPriceMode = mode;
                  priceSource.handlePriceModeChange(mode);
                },
              },
            };
      },
    };
  },
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockShareTitleQuoteContext',
  () => ({
    // The mocked `useStockDetail` keeps a separate choice per call, so this
    // reads the one the panel's own toggle made.
    useResolvedStockShareTitleQuote: () =>
      mockPickedPriceMode === 'token' ? undefined : mockShareTitleQuote,
  }),
);
jest.mock('@onekeyhq/kit/src/views/Market/hooks/useMarketBasicConfig', () => ({
  useMarketBasicConfig: () => ({}),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/components/StockChartModeControl',
  () => ({ StockChartModeControl: () => null }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/hooks/useToMarketStockDetailPage',
  () => ({ useToMarketStockDetailPage: () => jest.fn() }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useMarketDetailChartDisplayModePersistAtom: () => [
    { mode: mockChartMode },
    jest.fn(),
  ],
  useSwapStockIssuerPreferencePersistAtom: () => [{}, jest.fn()],
}));
jest.mock('../modal/swapKLineTradingViewNativeUtils', () => ({
  getSwapKLineTradingViewNativeSource: () =>
    mockProSourceAvailable ? { kind: 'token' } : undefined,
}));
jest.mock('./SwapStockMarketData', () => ({
  SwapStockMarketDataGrid: () => null,
}));
jest.mock('./SwapStockMarketProvider', () => ({
  useSwapStockSelection: () => ({
    stockSelectionPending: mockStockSelectionPending,
    identityResolutionError: mockIdentityResolutionError,
    identityResolutionPending: mockIdentityResolutionPending,
    retryIdentityResolution: mockRetryIdentityResolution,
    loadingScopes: { tradeTarget: mockStockSelectionPending },
  }),
}));
jest.mock('./SwapStockPortfolio', () => ({
  SwapStockMyPosition: () => null,
  useSwapStockPortfolio: () => undefined,
}));
jest.mock('./SwapStockTickerSelector', () => ({
  SwapStockTickerSelector: () => null,
}));
jest.mock('./SwapStockTokenDetails', () => ({
  SwapStockTokenDetails: () => null,
}));
jest.mock('./SwapStockTradeProvider', () => ({
  useSwapStockTradeContext: () => ({
    currentStockToken: mockCurrentStockToken,
    displayStockTokenDetail: {
      coingeckoId: 'aapl-ondo',
      price: '343.17',
      stock: { source: 'ondo', isOpen: true },
    },
  }),
}));

describe('Swap Stock trade target price', () => {
  beforeEach(() => {
    mockStockDetailState = createStockDetailState();
    mockStockSelectionPending = false;
    mockGtLg = false;
  });

  afterEach(() => {
    Object.assign(platformEnv, initialPlatformEnv);
    mockGtLg = false;
  });

  it.each(['ios', 'android', 'web', 'extension'] as const)(
    'shows the selected token price on small-screen %s and keeps the loading placeholder',
    (platform) => {
      platformEnv.isNative = platform === 'ios' || platform === 'android';
      platformEnv.isNativeIOS = platform === 'ios';
      platformEnv.isNativeAndroid = platform === 'android';
      platformEnv.isWeb = platform === 'web';
      platformEnv.isExtension = platform === 'extension';
      const { rerender } = render(
        <SwapStockVariantSelector hasMarketPanel={false} />,
      );

      expect(screen.getByTestId('stock-token-info').textContent).toBe('343.17');
      mockStockDetailState.isTokenVariantPending = true;
      rerender(<SwapStockVariantSelector hasMarketPanel={false} />);
      expect(screen.queryByTestId('stock-token-info')).toBeNull();
      expect(screen.getByTestId('skeleton')).toBeTruthy();

      mockStockDetailState.isTokenVariantPending = false;
      rerender(<SwapStockVariantSelector hasMarketPanel={false} />);
      expect(screen.getByTestId('stock-token-info').textContent).toBe('343.17');
    },
  );

  it.each(['desktop', 'web', 'extension'] as const)(
    'hides the selected token price when the market panel is present on %s',
    (platform) => {
      platformEnv.isNative = false;
      platformEnv.isDesktop = platform === 'desktop';
      platformEnv.isWeb = platform === 'web';
      platformEnv.isExtension = platform === 'extension';
      mockGtLg = true;
      mockStockDetailState.isTokenVariantPending = true;
      const { rerender } = render(<SwapStockVariantSelector hasMarketPanel />);

      expect(screen.queryByTestId('stock-token-info')).toBeNull();
      expect(screen.queryByTestId('skeleton')).toBeNull();
      mockStockDetailState.isTokenVariantPending = false;
      rerender(<SwapStockVariantSelector hasMarketPanel />);
      expect(screen.queryByTestId('stock-token-info')).toBeNull();
      expect(screen.queryByText('343.17')).toBeNull();
    },
  );

  it.each(['desktop', 'web', 'extension'] as const)(
    'shows the price without a details entry when no market panel exists on large-screen %s',
    (platform) => {
      platformEnv.isNative = false;
      platformEnv.isDesktop = platform === 'desktop';
      platformEnv.isWeb = platform === 'web';
      platformEnv.isExtension = platform === 'extension';
      mockGtLg = true;
      const { rerender } = render(
        <SwapStockVariantSelector hasMarketPanel={false} />,
      );

      expect(screen.getByText('343.17')).toBeTruthy();
      expect(screen.queryByTestId('stock-token-info')).toBeNull();
      mockStockDetailState.isTokenVariantPending = true;
      rerender(<SwapStockVariantSelector hasMarketPanel={false} />);
      expect(screen.getByTestId('skeleton')).toBeTruthy();
    },
  );

  it.each(['ios', 'android'] as const)(
    'retains the selected token price without a details entry on large native %s screens',
    (platform) => {
      platformEnv.isNative = true;
      platformEnv.isNativeIOS = platform === 'ios';
      platformEnv.isNativeAndroid = platform === 'android';
      mockGtLg = true;
      const { rerender } = render(
        <SwapStockVariantSelector hasMarketPanel={false} />,
      );

      expect(screen.getByText('343.17')).toBeTruthy();
      expect(screen.queryByTestId('stock-token-info')).toBeNull();
      mockStockDetailState.isTokenVariantPending = true;
      rerender(<SwapStockVariantSelector hasMarketPanel={false} />);
      expect(screen.getByTestId('skeleton')).toBeTruthy();
      expect(screen.queryByTestId('stock-token-info')).toBeNull();
      mockStockDetailState.isTokenVariantPending = false;
      mockGtLg = false;
      rerender(<SwapStockVariantSelector hasMarketPanel={false} />);
      expect(screen.getByTestId('stock-token-info').textContent).toBe('343.17');
    },
  );

  it('updates the price when the market panel appears or disappears', () => {
    platformEnv.isNative = false;
    platformEnv.isExtension = true;
    const { rerender } = render(
      <SwapStockVariantSelector hasMarketPanel={false} />,
    );

    expect(screen.getByTestId('stock-token-info').textContent).toBe('343.17');
    mockGtLg = true;
    rerender(<SwapStockVariantSelector hasMarketPanel />);
    expect(screen.queryByTestId('stock-token-info')).toBeNull();
    expect(screen.queryByText('343.17')).toBeNull();
    mockGtLg = false;
    rerender(<SwapStockVariantSelector hasMarketPanel={false} />);
    expect(screen.getByTestId('stock-token-info').textContent).toBe('343.17');
  });
});

describe('Swap Stock chart and headline price ownership', () => {
  beforeEach(() => {
    mockStockDetailState = createStockDetailState();
    mockStockDetailState.stockDetail = openStockDetail;
    mockStockDetailState.isStockDetailReady = true;
    mockStockSelectionPending = false;
    mockChartMode = 'simple';
    mockProSourceAvailable = false;
    mockCurrentStockToken = {
      networkId: 'evm--1',
      contractAddress: '0xaapl',
      symbol: 'AAPLon',
    };
    mockSimpleChart.mockClear();
    mockProChart.mockClear();
  });

  afterEach(() => {
    mockChartMode = 'simple';
    mockProSourceAvailable = false;
    mockIdentityResolutionError = false;
    mockIdentityResolutionPending = false;
  });

  it.each([
    [false, 'token', '343.17'],
    [true, 'share', '340.97'],
  ] as const)(
    'opens on the Market default when isOpen=%s and keeps a manual choice',
    (isOpen, defaultMode, price) => {
      mockStockDetailState.stockDetail = {
        ...publicStockDetail,
        marketStatus: { isOpen },
      };
      const { rerender } = render(<SwapStockMarketPanel />);
      const drawnMode = () => mockSimpleChart.mock.calls.at(-1)?.[0].priceMode;
      expect(drawnMode()).toBe(defaultMode);
      expect(screen.getByTestId('swap-stock-price').textContent).toContain(
        price,
      );

      const manualMode = isOpen ? 'token' : 'share';
      fireEvent.click(
        screen.getByTestId(`swap-stock-price-mode-${manualMode}`),
      );
      mockStockDetailState.stockDetail = {
        ...mockStockDetailState.stockDetail,
      };
      rerender(<SwapStockMarketPanel />);
      expect(drawnMode()).toBe(manualMode);
    },
  );

  it('draws neither quote until the market status picks one', () => {
    mockStockDetailState.stockDetail = undefined;
    mockStockDetailState.isStockDetailReady = false;
    const { rerender } = render(<SwapStockMarketPanel />);
    expect(mockSimpleChart).not.toHaveBeenCalled();
    expect(screen.queryByText('343.17')).toBeNull();
    expect(screen.queryByTestId('swap-stock-chart-range-1D')).toBeNull();

    mockStockDetailState.stockDetail = publicStockDetail;
    mockStockDetailState.isStockDetailReady = true;
    rerender(<SwapStockMarketPanel />);
    expect(mockSimpleChart.mock.calls.at(-1)?.[0].priceMode).toBe('token');
  });

  it.each([
    ['simple', false],
    ['simple', true],
    ['pro', false],
    ['pro', true],
  ] as const)(
    'draws neither quote in %s mode while the stock identity resolves (failed: %s)',
    (chartMode, failed) => {
      mockChartMode = chartMode;
      mockProSourceAvailable = true;
      mockStockDetailState.stockId = undefined;
      mockStockDetailState.stockDetail = undefined;
      mockStockDetailState.isStockDetailReady = false;
      mockIdentityResolutionPending = true;
      const { rerender } = render(<SwapStockMarketPanel />);
      expect(mockSimpleChart).not.toHaveBeenCalled();
      expect(mockProChart).not.toHaveBeenCalled();
      expect(screen.queryByText('343.17')).toBeNull();
      expect(screen.queryByTestId('swap-stock-chart-range-1D')).toBeNull();

      mockIdentityResolutionPending = false;
      if (failed) {
        mockIdentityResolutionError = true;
      } else {
        mockStockDetailState.stockId = 'AAPL';
        mockStockDetailState.stockDetail = openStockDetail;
        mockStockDetailState.isStockDetailReady = true;
      }
      rerender(<SwapStockMarketPanel />);
      expect(screen.getByTestId('swap-stock-price').textContent).toContain(
        failed ? '343.17' : '340.97',
      );
      expect(
        chartMode === 'simple' ? mockSimpleChart : mockProChart,
      ).toHaveBeenCalled();
    },
  );

  it('shows only the token price when the share quote failed', () => {
    mockStockDetailState.stockDetail = undefined;
    mockStockDetailState.isStockDetailReady = false;
    mockStockDetailState.isStockDetailError = true;
    render(<SwapStockMarketPanel />);
    expect(mockSimpleChart.mock.calls.at(-1)?.[0].priceMode).toBe('token');
    expect(screen.queryByTestId('swap-stock-price-mode-share')).toBeNull();
  });

  it('draws the token chart from the on-chain feed Market uses', () => {
    mockStockDetailState.isStockDetailError = true;
    render(<SwapStockMarketPanel />);
    const props = mockSimpleChart.mock.calls.at(-1)?.[0];
    expect(props?.priceMode).toBe('token');
    expect(props).not.toHaveProperty('coinGeckoId');
  });

  it('keeps the toolbar outside the resizable chart in Simple and Pro modes', () => {
    mockProSourceAvailable = true;
    const { rerender } = render(<SwapStockMarketPanel />);
    const chart = screen.getByTestId('swap-stock-chart');
    expect(chart.contains(screen.getByTestId('swap-stock-chart-toolbar'))).toBe(
      false,
    );
    expect(mockSimpleChart).toHaveBeenCalled();

    mockChartMode = 'pro';
    rerender(<SwapStockMarketPanel />);
    expect(screen.getByTestId('swap-stock-chart')).toBe(chart);
    expect(chart.contains(screen.getByTestId('swap-stock-chart-toolbar'))).toBe(
      false,
    );
    expect(mockProChart).toHaveBeenCalled();
  });

  it('keeps the drawn range while loading and rejects stale range, asset and mode updates', () => {
    mockProSourceAvailable = true;
    const { rerender } = render(<SwapStockMarketPanel />);
    fireEvent.click(screen.getByTestId('swap-stock-chart-range-1M'));
    expect(mockSimpleChart.mock.calls.at(-1)?.[0].retainPreviousRange).toBe(
      true,
    );
    const hourUpdate = mockSimpleChart.mock.calls.at(-1)?.[0].onRangeChange;
    act(() =>
      hourUpdate?.({
        priceMode: 'share',
        range: '1M',
        baseline: 100,
        latest: 90,
      }),
    );
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('-10');
    expect(
      screen.getByTestId('swap-stock-price-change-label').textContent,
    ).toBe(ETranslations.market_range_change_past_month);

    fireEvent.click(screen.getByTestId('swap-stock-chart-range-1D'));
    act(() =>
      hourUpdate?.({
        priceMode: 'share',
        range: '1M',
        baseline: 100,
        latest: 10,
      }),
    );
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('-10');
    expect(screen.getByTestId('swap-stock-price').textContent).not.toContain(
      '-90',
    );
    const dayUpdate = mockSimpleChart.mock.calls.at(-1)?.[0].onRangeChange;
    act(() =>
      dayUpdate?.({
        priceMode: 'share',
        range: '1M',
        baseline: 100,
        latest: 95,
      }),
    );
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('-5');
    expect(
      screen.getByTestId('swap-stock-price-change-label').textContent,
    ).toBe(ETranslations.market_range_change_past_month);
    act(() =>
      dayUpdate?.({
        priceMode: 'share',
        range: '1D',
        session: 'fullHours',
        baseline: 100,
        latest: 110,
      }),
    );
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('10');
    // A session is measured from the previous close, so it reads as today.
    expect(
      screen.getByTestId('swap-stock-price-change-label').textContent,
    ).toBe(ETranslations.date_today);
    act(() =>
      dayUpdate?.({
        priceMode: 'share',
        range: '1D',
        baseline: 100,
        latest: 110,
      }),
    );
    // The rolling 1D is measured from its own first point.
    expect(
      screen.getByTestId('swap-stock-price-change-label').textContent,
    ).toBe(ETranslations.market_range_change_past_24h);

    mockCurrentStockToken = {
      ...mockCurrentStockToken,
      contractAddress: '0xnew',
    };
    rerender(<SwapStockMarketPanel />);
    act(() =>
      dayUpdate?.({
        priceMode: 'share',
        range: '1D',
        baseline: 100,
        latest: 90,
      }),
    );
    expect(screen.getByTestId('swap-stock-price').textContent).not.toContain(
      '-10',
    );
    fireEvent.click(screen.getByTestId('swap-stock-price-mode-token'));
    const tokenUpdate = mockSimpleChart.mock.calls.at(-1)?.[0].onRangeChange;
    act(() =>
      tokenUpdate?.({
        priceMode: 'token',
        range: '1D',
        baseline: 100,
        latest: 80,
      }),
    );
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('-20');
    act(() => tokenUpdate?.(undefined));
    expect(screen.getByTestId('swap-stock-price').textContent).not.toContain(
      '-20',
    );
    act(() =>
      tokenUpdate?.({
        priceMode: 'token',
        range: '1D',
        baseline: 100,
        latest: 80,
      }),
    );
    mockChartMode = 'pro';
    rerender(<SwapStockMarketPanel />);
    act(() =>
      tokenUpdate?.({
        priceMode: 'token',
        range: '1D',
        baseline: 100,
        latest: 80,
      }),
    );
    expect(screen.getByTestId('swap-stock-price').textContent).not.toContain(
      '-20',
    );
  });

  describe('with the US share title', () => {
    beforeEach(() => {
      mockPickedPriceMode = undefined;
      mockShareTitleQuote = {
        main: {
          price: '340.97',
          time: 1_791_835_200,
          priceChangeValue: '3.24',
          priceChangePercent: '0.96',
        },
        latest: {
          price: '343.04',
          session: 'overnight',
          time: 1_791_860_000,
          isCurrent: true,
        },
        currentSession: 'overnight',
        isRegular: false,
        isClosed: false,
        isHalted: false,
        isCloseConfirmed: true,
        isMainPending: false,
        isLatestPending: false,
      };
    });
    afterEach(() => {
      mockShareTitleQuote = undefined;
    });
    const chartQuote = () =>
      mockSimpleChart.mock.calls.at(-1)?.[0].shareTitleQuote;

    it.each([false, true])(
      'gives the title and the chart one quote (chart pane: %s)',
      (chartPane) => {
        render(<SwapStockMarketPanel chartPane={chartPane} />);
        expect(screen.getByText('340.97')).toBeTruthy();
        expect(screen.getByText('343.04')).toBeTruthy();
        expect(screen.queryByTestId('swap-stock-price')).toBeNull();
        // The title's own session label, not a second status row.
        expect(screen.getAllByTestId('stock-status')).toHaveLength(1);
        expect(chartQuote()).toBe(mockShareTitleQuote);
      },
    );

    it('keeps the token price as it was across switches', () => {
      render(<SwapStockMarketPanel />);
      fireEvent.click(screen.getByTestId('swap-stock-price-mode-token'));
      expect(screen.getByTestId('swap-stock-price').textContent).toContain(
        '343.17',
      );
      expect(screen.queryByText('343.04')).toBeNull();
      expect(chartQuote()).toBeUndefined();
      fireEvent.click(screen.getByTestId('swap-stock-price-mode-share'));
      expect(screen.getByText('343.04')).toBeTruthy();
      expect(chartQuote()).toBe(mockShareTitleQuote);
    });

    it('waits for the current stock detail in the title and the chart', () => {
      mockStockDetailState.isStockDetailReady = false;
      render(<SwapStockMarketPanel />);
      expect(screen.queryByText('343.04')).toBeNull();
      expect(chartQuote()).toBeUndefined();
    });

    describe('while the newest trade loads', () => {
      let settled: IStockShareTitleQuote | undefined;
      beforeEach(() => {
        settled = mockShareTitleQuote;
        mockShareTitleQuote = settled && {
          ...settled,
          latest: undefined,
          isLatestPending: true,
        };
      });
      const chartSkeleton = () =>
        screen.queryByTestId('swap-stock-chart-loading');

      it('keeps one skeleton from the stock switch until the trade lands', () => {
        const pendingDetail = mockStockDetailState.stockDetail;
        mockStockDetailState.stockDetail = undefined;
        const { rerender } = render(<SwapStockMarketPanel />);
        const skeleton = chartSkeleton();
        expect(skeleton).toBeTruthy();

        mockStockDetailState.stockDetail = pendingDetail;
        mockSimpleChart.mockClear();
        rerender(<SwapStockMarketPanel />);
        // The same element, so its pulse does not restart.
        expect(chartSkeleton()).toBe(skeleton);
        expect(screen.queryByText('340.97')).toBeNull();
        // The chart already loads underneath.
        expect(mockSimpleChart).toHaveBeenCalled();

        mockShareTitleQuote = settled;
        rerender(<SwapStockMarketPanel />);
        expect(chartSkeleton()).toBeNull();
        expect(screen.getByText('340.97')).toBeTruthy();
        expect(screen.getByText('343.04')).toBeTruthy();
      });

      it('does not wait for the daily closes in pre-market', () => {
        mockShareTitleQuote = settled && {
          ...settled,
          main: { price: '340.97' },
          isMainPending: true,
        };
        const { rerender } = render(<SwapStockMarketPanel />);
        expect(chartSkeleton()).toBeNull();
        expect(screen.getByText('340.97')).toBeTruthy();
        expect(screen.getByText('343.04')).toBeTruthy();
        // The title holds the room of the close's move and time instead.
        expect(
          screen.getByTestId('stock-share-main-price-change-pending'),
        ).toBeTruthy();
        expect(
          screen.getByTestId('stock-share-closed-at-pending'),
        ).toBeTruthy();
        mockShareTitleQuote = settled;
        rerender(<SwapStockMarketPanel />);
        expect(
          screen.queryByTestId('stock-share-main-price-change-pending'),
        ).toBeNull();
        expect(screen.getByTestId('stock-share-closed-at')).toBeTruthy();
      });

      it('does not wait for a trade that needs the daily closes', () => {
        mockShareTitleQuote = mockShareTitleQuote && {
          ...mockShareTitleQuote,
          main: { ...mockShareTitleQuote.main, time: undefined },
          isCloseConfirmed: false,
          isMainPending: true,
        };
        const { rerender } = render(<SwapStockMarketPanel />);
        expect(chartSkeleton()).toBeNull();
        // The title covers the price itself until it is known to be the close.
        expect(
          screen.getByTestId('stock-share-closed-at-pending'),
        ).toBeTruthy();
        expect(
          screen.queryByTestId('stock-share-main-price-change'),
        ).toBeNull();
        mockShareTitleQuote = settled;
        rerender(<SwapStockMarketPanel />);
        expect(
          screen.getByTestId('stock-share-main-price-change'),
        ).toBeTruthy();
      });

      it('does not flash the single price while the detail is refreshed', () => {
        mockShareTitleQuote = settled;
        mockStockDetailState.isStockDetailReady = false;
        const { rerender } = render(<SwapStockMarketPanel />);
        expect(screen.queryByTestId('swap-stock-price')).toBeNull();
        expect(chartSkeleton()).toBeTruthy();
        mockStockDetailState.isStockDetailReady = true;
        rerender(<SwapStockMarketPanel />);
        expect(chartSkeleton()).toBeNull();
        expect(screen.getByText('343.04')).toBeTruthy();
      });

      it('stops waiting for a request that never settles', () => {
        jest.useFakeTimers();
        try {
          render(<SwapStockMarketPanel />);
          expect(chartSkeleton()).toBeTruthy();
          act(() => {
            jest.advanceTimersByTime(3000);
          });
          expect(chartSkeleton()).toBeNull();
          expect(screen.getAllByText('340.97').length).toBeGreaterThan(0);
        } finally {
          jest.useRealTimers();
        }
      });

      it('shows the close when the trade cannot be loaded', () => {
        const { rerender } = render(<SwapStockMarketPanel />);
        expect(chartSkeleton()).toBeTruthy();
        mockShareTitleQuote = settled && { ...settled, latest: undefined };
        rerender(<SwapStockMarketPanel />);
        expect(chartSkeleton()).toBeNull();
        expect(screen.getByText('340.97')).toBeTruthy();
      });

      it('does not cover a stock already on screen', () => {
        const pending = mockShareTitleQuote;
        mockShareTitleQuote = settled;
        const { rerender } = render(<SwapStockMarketPanel />);
        mockShareTitleQuote = pending;
        rerender(<SwapStockMarketPanel />);
        expect(chartSkeleton()).toBeNull();
        // The title sizes its own trade skeleton with a hidden copy.
        expect(screen.getAllByText('340.97').length).toBeGreaterThan(0);
      });

      it('shows the token price at once', () => {
        render(<SwapStockMarketPanel />);
        fireEvent.click(screen.getByTestId('swap-stock-price-mode-token'));
        expect(chartSkeleton()).toBeNull();
        expect(screen.getByTestId('swap-stock-price').textContent).toContain(
          '343.17',
        );
      });
    });

    it('hides the title while another stock is being selected', () => {
      mockStockSelectionPending = true;
      render(<SwapStockMarketPanel />);
      expect(screen.queryByText('343.04')).toBeNull();
    });
  });

  it('uses the neutral Market color for a flat range move', () => {
    render(<SwapStockMarketPanel />);
    const update = mockSimpleChart.mock.calls.at(-1)?.[0].onRangeChange;
    act(() =>
      update?.({ priceMode: 'share', range: '1D', baseline: 100, latest: 100 }),
    );
    const price = screen.getByTestId('swap-stock-price');
    expect(price.querySelector('[data-color="$text"]')?.textContent).toBe('0');
  });

  it('keeps the displayed range across rapid switches while ignoring earlier callbacks', () => {
    render(<SwapStockMarketPanel />);
    const initial = mockSimpleChart.mock.calls.at(-1)?.[0].onRangeChange;
    act(() =>
      initial?.({
        priceMode: 'share',
        range: '1D',
        baseline: 100,
        latest: 110,
      }),
    );
    fireEvent.click(screen.getByTestId('swap-stock-chart-range-1M'));
    const hour = mockSimpleChart.mock.calls.at(-1)?.[0].onRangeChange;
    fireEvent.click(screen.getByTestId('swap-stock-chart-range-1W'));
    fireEvent.click(screen.getByTestId('swap-stock-chart-range-1D'));
    const current = mockSimpleChart.mock.calls.at(-1)?.[0].onRangeChange;
    act(() => {
      initial?.({ priceMode: 'share', range: '1D', baseline: 100, latest: 1 });
      hour?.({ priceMode: 'share', range: '1M', baseline: 100, latest: 2 });
    });
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('10');
    expect(screen.getByTestId('swap-stock-price').textContent).not.toContain(
      '-99',
    );
    act(() => current?.(undefined));
    expect(screen.getByTestId('swap-stock-price').textContent).not.toContain(
      '10',
    );
  });

  it('uses the visible chart close and rejects callbacks from a previous token or mode', () => {
    const { rerender } = render(<SwapStockMarketPanel />);
    fireEvent.click(screen.getByTestId('swap-stock-price-mode-token'));
    const oldSimpleUpdate =
      mockSimpleChart.mock.calls.at(-1)?.[0].onPriceUpdate;
    act(() => oldSimpleUpdate?.(343.4));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain(
      '343.4',
    );

    mockCurrentStockToken = {
      ...mockCurrentStockToken,
      contractAddress: '0xnew',
    };
    rerender(<SwapStockMarketPanel />);
    expect(screen.getByTestId('swap-stock-price').textContent).toContain(
      '343.17',
    );
    act(() => oldSimpleUpdate?.(999));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain(
      '343.17',
    );
    const nextSimpleUpdate =
      mockSimpleChart.mock.calls.at(-1)?.[0].onPriceUpdate;
    act(() => nextSimpleUpdate?.(350));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('350');

    mockCurrentStockToken = {
      ...mockCurrentStockToken,
      contractAddress: '0xaapl',
    };
    rerender(<SwapStockMarketPanel />);
    act(() => oldSimpleUpdate?.(999));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain(
      '343.17',
    );

    fireEvent.click(screen.getByTestId('swap-stock-price-mode-share'));
    act(() => nextSimpleUpdate?.(999));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain(
      '340.97',
    );
    fireEvent.click(screen.getByTestId('swap-stock-price-mode-token'));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain(
      '343.17',
    );
  });

  it('uses the Pro close after switching modes and falls back when Simple has no chart', () => {
    mockProSourceAvailable = true;
    const { rerender } = render(<SwapStockMarketPanel />);
    fireEvent.click(screen.getByTestId('swap-stock-price-mode-token'));
    const simpleUpdate = mockSimpleChart.mock.calls.at(-1)?.[0].onPriceUpdate;
    act(() => simpleUpdate?.(343.4));
    act(() => simpleUpdate?.(undefined));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain(
      '343.17',
    );

    mockChartMode = 'pro';
    rerender(<SwapStockMarketPanel />);
    const proUpdate = mockProChart.mock.calls.at(-1)?.[0].onPriceUpdate;
    act(() => proUpdate?.({ price: 345 }));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('345');
    act(() => simpleUpdate?.(999));
    expect(screen.getByTestId('swap-stock-price').textContent).toContain('345');
  });
});

describe.each(['mobile', 'desktop', 'web', 'extension'] as const)(
  'Swap Stock %s market status',
  (surface) => {
    const renderSurface = () =>
      render(
        surface === 'mobile' ? (
          <SwapStockMobileHeader />
        ) : (
          <SwapStockMarketPanel />
        ),
      );

    beforeEach(() => {
      mockStockDetailState = createStockDetailState();
      mockStockDetailState.stockDetail = openStockDetail;
      mockStockSelectionPending = false;
      platformEnv.isDesktop = surface === 'desktop';
      platformEnv.isWeb = surface === 'web';
    });

    afterEach(() => {
      mockIdentityResolutionError = false;
      mockRetryIdentityResolution.mockClear();
      Object.assign(platformEnv, initialPlatformEnv);
    });

    it('retries the identity lookup when the stock could not be resolved', () => {
      mockStockDetailState.stockId = undefined;
      mockStockDetailState.stockDetail = undefined;
      mockIdentityResolutionError = true;
      renderSurface();

      expect(screen.queryByTestId('swap-stock-status-loading')).toBeNull();
      fireEvent.click(screen.getByTestId('swap-stock-status-retry'));
      expect(mockRetryIdentityResolution).toHaveBeenCalledTimes(1);
      expect(mockStockDetailState.retryStockDetail).not.toHaveBeenCalled();
    });

    it('waits for authoritative status on every surface', () => {
      renderSurface();

      expect(screen.getByTestId('stock-status-loading')).toBeTruthy();
      expect(screen.queryByTestId('stock-status')).toBeNull();
    });

    it('matches cached public stock identity without case sensitivity', () => {
      mockStockDetailState.stockId = 'aapl';
      mockStockDetailState.isStockDetailReady = true;
      renderSurface();

      expect(screen.queryByTestId('stock-status-loading')).toBeNull();
      expect(screen.getByTestId('stock-status')).toBeTruthy();
    });

    it('notes the share price update only where the share price shows', () => {
      mockStockDetailState.isStockDetailReady = true;
      renderSurface();

      // Mobile trade quotes the token only; desktop opens on the share price
      // while the market is open.
      expect(
        screen
          .getByTestId('stock-status')
          .getAttribute('data-show-last-update'),
      ).toBe(surface === 'mobile' ? 'false' : 'true');
    });

    it("follows the traded token's status only where the token price shows", () => {
      mockStockDetailState.isStockDetailReady = true;
      mockStockDetailState.selectedTokenVariant = {
        tradingHours: { days: '7 × 24', isMarketOpen: true },
        isPaused: false,
        tradingEnabled: true,
        status: 'active',
      } as NonNullable<
        ReturnType<typeof useStockDetail>['selectedTokenVariant']
      >;
      renderSurface();
      const tokenDays = () =>
        screen.getByTestId('stock-status').getAttribute('data-token-days');

      // Mobile trade quotes the token only; desktop opens on the share price
      // while the market is open.
      expect(tokenDays()).toBe(surface === 'mobile' ? '7 × 24' : 'none');
      if (surface !== 'mobile') {
        fireEvent.click(screen.getByTestId('swap-stock-price-mode-token'));
        expect(tokenDays()).toBe('7 × 24');
        expect(
          screen
            .getByTestId('stock-status')
            .getAttribute('data-token-tradable'),
        ).toBe('true');
        expect(
          screen.getByTestId('stock-status').getAttribute('data-token-stale'),
        ).toBe('false');
        fireEvent.click(screen.getByTestId('swap-stock-price-mode-share'));
        expect(tokenDays()).toBe('none');
      }
    });

    it('shows the settled public status on every surface', () => {
      mockStockDetailState.isStockDetailReady = true;
      renderSurface();

      expect(screen.queryByTestId('stock-status-loading')).toBeNull();
      expect(screen.getByTestId('stock-status')).toBeTruthy();
    });

    it('keeps the initial loading state without a public stock detail', () => {
      mockStockDetailState.stockDetail = undefined;
      renderSurface();

      expect(
        screen.getByTestId(
          surface === 'mobile'
            ? 'stock-status-loading'
            : 'swap-stock-title-loading',
        ),
      ).toBeTruthy();
      expect(screen.queryByTestId('stock-status')).toBeNull();
    });

    it('does not display a cached detail belonging to another stock', () => {
      mockStockDetailState.stockId = 'MSFT';
      renderSurface();

      expect(screen.getByTestId('stock-status-loading')).toBeTruthy();
      expect(screen.queryByTestId('stock-status')).toBeNull();
    });

    it('keeps the status loading while a new stock selection is pending', () => {
      mockStockSelectionPending = true;
      renderSurface();

      expect(
        screen.getByTestId(
          surface === 'mobile'
            ? 'stock-status-loading'
            : 'swap-stock-title-loading',
        ),
      ).toBeTruthy();
      expect(screen.queryByTestId('stock-status')).toBeNull();
    });

    it('offers retry instead of an endless skeleton after status fails', () => {
      mockStockDetailState.isStockDetailStatusError = true;
      renderSurface();

      expect(screen.queryByTestId('stock-status-loading')).toBeNull();
      expect(screen.queryByTestId('stock-status')).toBeNull();
      fireEvent.click(screen.getByTestId('swap-stock-status-retry'));
      expect(mockStockDetailState.retryStockDetail).toHaveBeenCalledTimes(1);
    });
  },
);

describe('Swap Stock status with the real provider', () => {
  const service = jest.mocked(backgroundApiProxy.serviceMarketV2);
  const stockKey = swrKeys.marketStockDetail({
    stockId: 'AAPL',
    locale: 'en-us',
  });
  const App = ({ stockTab }: { stockTab: boolean }) =>
    stockTab ? (
      <StockDetailProvider stockId="AAPL">
        <SwapStockMobileHeader />
      </StockDetailProvider>
    ) : null;

  beforeEach(() => {
    jest.clearAllMocks();
    swrCacheUtils.clearAll();
    mockUseRealStockDetail = true;
    mockStockSelectionPending = false;
    service.fetchMarketStockTokenVariants.mockResolvedValue({
      stockId: 'AAPL',
      items: [],
    });
  });

  afterEach(() => {
    mockUseRealStockDetail = false;
    swrCacheUtils.clearAll();
    swrCacheUtils.flushNow();
  });

  it('does not flash a skeleton when returning to a freshly loaded stock', async () => {
    service.fetchMarketStockDetail.mockResolvedValueOnce(publicStockDetail);
    const app = render(<App stockTab />);
    await waitFor(() =>
      expect(screen.getByTestId('stock-status')).toBeTruthy(),
    );
    app.rerender(<App stockTab={false} />);
    service.fetchMarketStockDetail.mockReturnValueOnce(
      new Promise(() => undefined),
    );
    app.rerender(<App stockTab />);

    expect(screen.queryByTestId('stock-status-loading')).toBeNull();
    expect(screen.getByTestId('stock-status')).toBeTruthy();
    await waitFor(() =>
      expect(service.fetchMarketStockDetail.mock.calls).toHaveLength(2),
    );
    expect(screen.queryByTestId('stock-status-loading')).toBeNull();
  });

  it('does not show a cold cached status when the first request fails', async () => {
    swrCacheUtils.set(stockKey, {
      stockId: 'AAPL',
      data: publicStockDetail,
      fetchedAt: Date.now(),
      fetchedInSession: 'previous-ui-session',
    });
    service.fetchMarketStockDetail.mockRejectedValue(new Error('offline'));
    render(<App stockTab />);

    expect(screen.getByTestId('stock-status-loading')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByTestId('swap-stock-status-retry')).toBeTruthy(),
    );
    expect(screen.queryByTestId('stock-status')).toBeNull();
    service.fetchMarketStockDetail.mockResolvedValue({
      ...publicStockDetail,
      marketStatus: { isOpen: true },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId('swap-stock-status-retry'));
    });
    await waitFor(() =>
      expect(
        screen.getByTestId('stock-status').getAttribute('data-is-open'),
      ).toBe('true'),
    );
  });
});
