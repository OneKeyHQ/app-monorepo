/** @jest-environment jsdom */
// cspell:ignore Financials

import { useEffect } from 'react';
import type { ReactNode, Ref } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IStockFinancials } from '@onekeyhq/shared/types/marketStockFinancials';
import type { IMarketAccountPortfolioDisplayItem } from '@onekeyhq/shared/types/marketV2';

import { LiquidityPoolsTab } from '../../TokenLiquidityPools/LiquidityPoolsTab';
import { Portfolio } from '../components/Portfolio';

import { MobileInformationTabs } from './MobileInformationTabs';

import type { IMarketDetailPagerProps } from './MarketDetailPager';
import type { useStockFinancials } from '../../StockFinancials/useStockFinancials';

const mockContainerProps = jest.fn();
const mockTabPress = jest.fn();
const mockRecordTabChange = jest.fn();
const mockTrackTabChange = jest.fn();
let mockHolders: number | undefined;
let mockPreferPosition = false;
const mockChartMount = jest.fn();
const mockChartUnmount = jest.fn();
const mockRegisterScrollContent = jest.fn();
let mockGtLg = false;
let mockStockId: string | undefined;
let mockFinancials: ReturnType<typeof useStockFinancials>;

jest.mock('./MarketDetailScroll', () => ({
  MarketDetailList: ({
    data,
    renderItem,
    ListEmptyComponent,
  }: {
    data: IMarketAccountPortfolioDisplayItem[];
    renderItem: (info: {
      item: IMarketAccountPortfolioDisplayItem;
    }) => ReactNode;
    ListEmptyComponent: ReactNode;
  }) => (
    <div>
      {data.length > 0
        ? data.map((item) => (
            <div key={`${item.networkId}:${item.tokenAddress}`}>
              {renderItem({ item })}
            </div>
          ))
        : ListEmptyComponent}
    </div>
  ),
}));

jest.mock('react-native-pager-view', () => ({
  useWebCollapsiblePagerPage: () => null,
}));
jest.mock('react-native-reanimated', () => ({}));
jest.mock('@onekeyhq/kit/src/components/useTradingTabStyle', () => ({
  useTradingTabStyle: (height: number) => ({ height }),
}));

jest.mock('../../StockFinancials/useStockFinancials', () => ({
  useStockFinancials: () => mockFinancials,
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/components/ScrollableFilterBar', () => ({
  ScrollableFilterBar: ({
    children,
    selectedItemId,
  }: {
    children: ReactNode;
    selectedItemId: string;
  }) => (
    <div data-testid="information-tab-bar" data-selected={selectedItemId}>
      {children}
    </div>
  ),
  useScrollableFilterBar: () => ({ handleItemLayout: jest.fn() }),
}));
jest.mock('./MarketDetailPager', () => ({
  MarketDetailPager: (props: IMarketDetailPagerProps) => {
    mockContainerProps(props);
    const { AppPagerContext } = jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/AppPager/context')
    >('@onekeyhq/kit/src/components/AppPager/context');
    const tabNames = props.children.map((tab) => tab.props.name);
    const focusedName = props.initialTabName ?? tabNames[0];
    const { useMemo } = jest.requireActual<typeof import('react')>('react');
    const pagerContext = useMemo(
      () => ({ focusedName, scrollToTop: jest.fn() }),
      [focusedName],
    );
    const headerProps = {
      tabNames,
      focusedTab: { value: focusedName } as Parameters<
        IMarketDetailPagerProps['renderTabBar']
      >[0]['focusedTab'],
      onTabPress: mockTabPress,
    };
    return (
      <div data-testid="information-scroll-container">
        {props.renderHeader()}
        <AppPagerContext.Provider value={pagerContext}>
          {props.renderTabBar(headerProps)}
        </AppPagerContext.Provider>
        {props.children}
      </div>
    );
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    DelayedFreeze:
      jest.requireActual<typeof import('react-freeze')>('react-freeze').Freeze,
    XStack: ({
      children,
      testID,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      onPress?: () => void;
    }) =>
      testID?.startsWith('market-detail-information-tab-') ? (
        <button type="button" data-testid={testID} onClick={onPress}>
          {children}
        </button>
      ) : (
        <Box>{children}</Box>
      ),
    YStack: ({
      children,
      ref,
    }: {
      children?: ReactNode;
      ref?: Ref<HTMLDivElement>;
    }) => <div ref={ref}>{children}</div>,
    useScrollContentRegistration: () => mockRegisterScrollContent,
    getTokenValue: () => 2,
    Stack: Box,
    Skeleton: Box,
    Empty: () => <div>No data</div>,
    SizableText: Box,
    DashText: Box,
    NumberSizeableText: ({
      children,
      color,
    }: {
      children?: ReactNode;
      color?: string;
    }) => <span data-color={color}>{children}</span>,
    useMedia: () => ({ gtLg: mockGtLg }),
    Tab: ({ name, children }: { name?: string; children?: ReactNode }) => (
      <div data-testid={`information-tab-${name ?? ''}`}>{children}</div>
    ),
  };
});
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: { isBTCNetwork: () => false },
}));
jest.mock('../../../hooks/useMarketDetailPositionTab', () => ({
  useMarketDetailPositionTab: () => ({
    preferPosition: mockPreferPosition,
    recordTabChange: mockRecordTabChange,
  }),
}));
let mockNetworkId = 'evm--1';
let mockTokenAddress = '0xabc';
let mockIsNativeToken = true;
jest.mock('../../../hooks/useTokenDetail', () => ({
  useTokenDetail: () => ({
    networkId: mockNetworkId,
    tokenAddress: mockTokenAddress,
    isNative: mockIsNativeToken,
    tokenDetail: {
      holders: mockHolders,
      networkId: mockNetworkId,
      address: mockTokenAddress,
    },
    isLoading: false,
  }),
}));
jest.mock('../hooks/useBottomTabAnalytics', () => ({
  useBottomTabAnalytics: () => ({ handleTabChange: mockTrackTabChange }),
}));
jest.mock('../../TokenLiquidityPools/TokenLiquidityPools', () => ({
  TokenLiquidityPools: () => <div>Liquidity pools</div>,
}));
jest.mock('../../TokenLiquidityPools/LiquidityPoolsTab', () => {
  const actual = jest.requireActual<
    typeof import('../../TokenLiquidityPools/LiquidityPoolsTab')
  >('../../TokenLiquidityPools/LiquidityPoolsTab');
  return { LiquidityPoolsTab: jest.fn(actual.LiquidityPoolsTab) };
});
jest.mock('../components/Holders', () => ({ Holders: () => null }));
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: ({ tokenImageUri }: { tokenImageUri?: string }) => (
    <img alt="" src={tokenImageUri} />
  ),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useCurrencyPersistAtom: () => [{ currencyMap: {} }],
}));
jest.mock('../components/TransactionsHistory', () => ({
  TransactionsHistory: () => null,
}));
jest.mock('./StickyHeader', () => ({
  StickyHeader: () => <div data-testid="column-header" />,
}));
jest.mock('../../../hooks/StockDetailContext', () => ({
  useStockDetail: () => ({
    stockId: mockStockId,
    isTokenVariantsLoading: false,
  }),
}));
jest.mock('./MobileDetailOverviewPanels', () => ({
  MobileStockFinancialsPanel: () => null,
  MobileStockOverviewPanel: () => null,
  MobileTopCoinsOverviewPanel: () => null,
  MobileTrendingOverviewPanel: () => null,
}));

function Chart() {
  useEffect(() => {
    mockChartMount();
    return () => {
      mockChartUnmount();
    };
  }, []);
  return <input aria-label="chart viewport" defaultValue="latest" />;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNetworkId = 'evm--1';
  mockTokenAddress = '0xabc';
  mockIsNativeToken = true;
  mockHolders = undefined;
  mockPreferPosition = false;
  mockStockId = undefined;
  mockFinancials = {
    result: undefined,
    isLoading: true,
    retry: jest.fn(),
  };
});

it('keeps native tab identities and sticky slots when the holder count arrives', () => {
  mockIsNativeToken = false;
  mockPreferPosition = true;
  const renderTabs = () => (
    <MobileInformationTabs
      initialHeaderHeight={400}
      renderHeader={() => <Chart />}
      portfolioData={[]}
    />
  );
  const { rerender } = render(renderTabs());
  const latest = () =>
    mockContainerProps.mock.lastCall?.[0] as IMarketDetailPagerProps;
  const before = latest();
  expect(screen.queryByTestId('information-tab-bar')).toBeNull();
  expect(screen.getByTestId('column-header')).toBeTruthy();
  expect(before.initialTabName).toBe('dexmarket.details_myposition');
  expect(before.initialStickyHeaderHeight).toBe(89);
  expect(before.nativeTabBar?.style?.height).toBe(45);
  const keys = before.nativeTabBar?.items.map(({ key }) => key);
  expect(keys).toEqual([
    'overview',
    'transactions',
    'portfolio',
    'liquidityPools',
    'holders',
  ]);
  expect(keys?.map((key) => before.getStickyHeaderHeight?.(key))).toEqual([
    45, 89, 89, 45, 89,
  ]);
  const container = screen.getByTestId('information-scroll-container');
  container.scrollTop = 400;
  mockHolders = 123;
  rerender(renderTabs());
  expect(latest().nativeTabBar?.items.at(-1)).toEqual({
    key: 'holders',
    title: 'dexmarket.holders (123)',
    accessibilityLabel: 'dexmarket.holders (123)',
    testID: 'market-detail-information-tab-4',
  });
  expect(latest().nativeTabBar?.items.map(({ key }) => key)).toEqual(keys);
  expect(screen.getByTestId('information-scroll-container')).toBe(container);
  expect(container.scrollTop).toBe(400);
  expect(mockChartMount).toHaveBeenCalledTimes(1);
  expect(mockRecordTabChange).not.toHaveBeenCalled();
  expect(mockTrackTabChange).not.toHaveBeenCalled();
  const event = {
    index: 4,
    tabName: 'dexmarket.holders',
    prevIndex: 2,
    prevTabName: 'dexmarket.details_myposition',
  };
  latest().onTabChange(event);
  expect(mockRecordTabChange).toHaveBeenCalledWith(false);
  expect(mockTrackTabChange).toHaveBeenCalledWith(event);
});

it('keeps the native pager when optional tabs change for the same token', () => {
  mockIsNativeToken = false;
  const renderTabs = (showTrendingOverview: boolean) => (
    <MobileInformationTabs
      initialHeaderHeight={400}
      renderHeader={() => <Chart />}
      portfolioData={[]}
      showTrendingOverview={showTrendingOverview}
    />
  );
  const { rerender } = render(renderTabs(true));
  const container = screen.getByTestId('information-scroll-container');
  rerender(renderTabs(false));
  const pager = mockContainerProps.mock
    .lastCall?.[0] as IMarketDetailPagerProps;
  expect(pager.nativeTabBar?.items[0]?.key).toBe('transactions');
  expect(pager.initialStickyHeaderHeight).toBe(89);
  expect(screen.getByTestId('information-scroll-container')).toBe(container);
  expect(mockChartMount).toHaveBeenCalledTimes(1);
});

it('scopes liquidity to the layout token while the store still holds the previous asset', () => {
  const renderTabs = (networkId: string, tokenAddress: string) => (
    <MobileInformationTabs
      renderHeader={() => null}
      portfolioData={[]}
      scrollEnabled={false}
      tokenIdentity={{ networkId, tokenAddress, isNative: false }}
    />
  );
  const latest = () => jest.mocked(LiquidityPoolsTab).mock.lastCall?.[0];
  const { rerender } = render(renderTabs('evm--1', '0xdef'));
  expect(latest()).toEqual({
    networkId: 'evm--1',
    tokenAddress: '0xdef',
    isTokenPending: false,
    scrollEnabled: false,
  });
  rerender(renderTabs('evm--56', ''));
  expect(latest()).toMatchObject({ networkId: 'evm--56', tokenAddress: '' });
  rerender(renderTabs('evm--1', ''));
  expect(latest()?.tokenAddress).toBe(mockTokenAddress);
});

it('registers Liquidity content directly with the Web pager', () => {
  mockIsNativeToken = false;
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = false;
  try {
    render(
      <MobileInformationTabs renderHeader={() => null} portfolioData={[]} />,
    );

    const liquidity = screen.getByText('Liquidity pools');
    expect(mockContainerProps.mock.lastCall?.[0].nativeTabBar).toBeUndefined();
    expect(mockRegisterScrollContent).toHaveBeenCalledWith(
      liquidity.parentElement,
    );
  } finally {
    platformEnv.isNative = wasNative;
  }
});

describe('stock financials availability', () => {
  const emptyData: IStockFinancials = {
    stockId: 'VUG',
    period: 'annual',
    currency: 'USD',
    partial: false,
    unavailableSources: [],
    updatedAt: '2026-11-12',
    performance: [],
    debtLevelAndCoverage: [],
    earnings: { items: [] },
  };

  let financialResult: NonNullable<
    ReturnType<typeof useStockFinancials>['result']
  >;

  function renderTabs() {
    return (
      <MobileInformationTabs
        detailKind="stock"
        renderHeader={() => null}
        portfolioData={[]}
      />
    );
  }

  beforeEach(() => {
    mockStockId = 'VUG';
    financialResult = {
      stockId: 'VUG',
      annual: { data: emptyData, failed: false },
      quarter: { data: { ...emptyData, period: 'quarter' }, failed: false },
    };
    mockFinancials = {
      result: financialResult,
      isLoading: false,
      retry: jest.fn(),
    };
  });

  it('keeps the current web stock tab in view and forwards only new tab presses', () => {
    mockFinancials = { ...mockFinancials, result: undefined, isLoading: true };
    const native = jest.replaceProperty(platformEnv, 'isNative', false);
    try {
      render(renderTabs());
    } finally {
      native.restore();
    }
    expect(screen.getByTestId('information-tab-bar').dataset.selected).toBe(
      'global.overview',
    );
    fireEvent.click(screen.getByTestId('market-detail-information-tab-0'));
    expect(mockTabPress).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('market-detail-information-tab-1'));
    expect(mockTabPress).toHaveBeenCalledWith('market.stock_financials__title');
    fireEvent.click(screen.getByTestId('market-detail-information-tab-2'));
    expect(mockTabPress).toHaveBeenLastCalledWith(
      'dexmarket.details_myposition',
    );
  });

  it('removes the Financials tab after complete empty responses', () => {
    render(renderTabs());
    expect(
      screen.queryByTestId('information-tab-market.stock_financials__title'),
    ).toBeNull();
    expect(screen.getByTestId('information-tab-global.overview')).toBeTruthy();
  });

  it.each(['annual', 'quarter'] as const)(
    'keeps the Financials tab for partial or failed %s responses',
    (period) => {
      const result = financialResult;
      result[period] = {
        data: { ...emptyData, period, partial: true },
        failed: false,
      };
      const { rerender } = render(renderTabs());
      expect(
        screen.getByTestId('information-tab-market.stock_financials__title'),
      ).toBeTruthy();
      result[period] = { data: null, failed: true };
      rerender(renderTabs());
      expect(
        screen.getByTestId('information-tab-market.stock_financials__title'),
      ).toBeTruthy();
      result[period] = { data: null, failed: false };
      rerender(renderTabs());
      expect(
        screen.queryByTestId('information-tab-market.stock_financials__title'),
      ).toBeNull();
    },
  );

  it.each(['annual', 'quarter'] as const)(
    'keeps the Financials tab when %s has chartable zero values',
    (period) => {
      const result = financialResult;
      result[period].data = {
        ...emptyData,
        period,
        performance: [
          {
            date: '2026-09-30',
            fiscalYear: '2026',
            fiscalPeriod: period === 'annual' ? 'FY' : 'Q3',
            revenue: 0,
            netIncome: null,
            netMarginPercent: null,
          },
        ],
      };
      render(renderTabs());
      expect(
        screen.getByTestId('information-tab-market.stock_financials__title'),
      ).toBeTruthy();
    },
  );

  it('keeps the Financials tab while the result is loading', () => {
    mockFinancials.isLoading = true;
    render(renderTabs());
    expect(
      screen.getByTestId('information-tab-market.stock_financials__title'),
    ).toBeTruthy();
  });

  it.each(['annual', 'quarter'] as const)(
    'keeps the Financials tab when only %s has an upcoming earnings date',
    (period) => {
      financialResult[period].data = {
        ...emptyData,
        period,
        earnings: { items: [], nextEarningsDate: '2099-01-01' },
      };
      render(renderTabs());
      expect(
        screen.getByTestId('information-tab-market.stock_financials__title'),
      ).toBeTruthy();
    },
  );

  it('preserves the chart viewport and scroll position when empty data removes Financials', () => {
    const renderStockTabs = () => (
      <MobileInformationTabs
        detailKind="stock"
        renderHeader={() => <Chart />}
        portfolioData={[]}
      />
    );
    mockFinancials = { ...mockFinancials, result: undefined, isLoading: true };
    const { rerender } = render(renderStockTabs());
    const chart = screen.getByRole('textbox', { name: 'chart viewport' });
    fireEvent.change(chart, { target: { value: 'historical candles' } });
    const container = screen.getByTestId('information-scroll-container');
    container.scrollTop = 400;
    mockFinancials = {
      ...mockFinancials,
      result: financialResult,
      isLoading: false,
    };
    rerender(renderStockTabs());
    expect(
      screen.queryByTestId('information-tab-market.stock_financials__title'),
    ).toBeNull();
    expect(screen.getByRole('textbox', { name: 'chart viewport' })).toBe(chart);
    expect((chart as HTMLInputElement).value).toBe('historical candles');
    expect(screen.getByTestId('information-scroll-container')).toBe(container);
    expect(container.scrollTop).toBe(400);
    expect(mockChartMount).toHaveBeenCalledTimes(1);
    expect(mockChartUnmount).not.toHaveBeenCalled();
  });
});

it.each(['address', 'network'] as const)(
  'resets scrolling when the token %s changes with the same tabs',
  (identity) => {
    const renderTabs = () => (
      <MobileInformationTabs
        renderHeader={() => <Chart />}
        portfolioData={[]}
      />
    );
    const { rerender } = render(renderTabs());
    const container = screen.getByTestId('information-scroll-container');
    container.scrollTop = 400;

    // Refreshing the current token must preserve its scroll position.
    rerender(renderTabs());
    expect(screen.getByTestId('information-scroll-container')).toBe(container);
    expect(container.scrollTop).toBe(400);

    if (identity === 'address') {
      mockTokenAddress = '0xdef';
    } else {
      mockNetworkId = 'evm--8453';
    }
    rerender(renderTabs());
    const nextContainer = screen.getByTestId('information-scroll-container');
    expect(nextContainer).not.toBe(container);
    expect(nextContainer.scrollTop).toBe(0);
  },
);

describe('MobileInformationTabs chart fullscreen', () => {
  it('keeps the chart controller mounted while the hidden information content is frozen', async () => {
    const renderTabs = (isChartFullscreen: boolean) => (
      <MobileInformationTabs
        freezeContent={isChartFullscreen}
        scrollEnabled={!isChartFullscreen}
        renderHeader={() => <Chart />}
        portfolioData={[]}
      />
    );
    const { rerender } = render(renderTabs(false));
    const chart = screen.getByRole('textbox', { name: 'chart viewport' });
    fireEvent.change(chart, { target: { value: 'historical candles' } });
    expect(screen.getByTestId('column-header')).toBeTruthy();

    await act(async () => rerender(renderTabs(true)));
    expect(mockContainerProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ scrollEnabled: false }),
    );
    expect(screen.getByTestId('column-header')).toBeTruthy();

    await act(async () => rerender(renderTabs(false)));
    expect(mockContainerProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ scrollEnabled: true }),
    );
    expect(screen.getByTestId('column-header')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'chart viewport' })).toBe(chart);
    expect((chart as HTMLInputElement).value).toBe('historical candles');
    expect(mockChartMount).toHaveBeenCalledTimes(1);
    expect(mockChartUnmount).not.toHaveBeenCalled();
    expect(
      screen.getByTestId('information-tab-dexmarket.details_myposition'),
    ).toBeTruthy();
  });
});

it('mounts top coin tabs from the layout identity before the store catches up', () => {
  mockNetworkId = '';
  mockTokenAddress = '';
  const tokenIdentity = {
    networkId: 'btc--0',
    tokenAddress: '',
    isNative: true,
  };
  const renderTabs = () => (
    <MobileInformationTabs
      detailKind="topCoin"
      renderHeader={() => <Chart />}
      pendingHeader={<Chart />}
      portfolioData={[]}
      tokenIdentity={tokenIdentity}
    />
  );
  const { rerender } = render(renderTabs());
  expect(screen.getByTestId('information-scroll-container')).toBeTruthy();

  // The store receives the same identity one commit later.
  mockNetworkId = 'btc--0';
  rerender(renderTabs());
  expect(mockChartMount).toHaveBeenCalledTimes(1);
  expect(mockChartUnmount).not.toHaveBeenCalled();
});

it('mounts stock content before the token network resolves and keeps the same chart', () => {
  mockStockId = 'AAPL';
  mockNetworkId = '';
  const renderTabs = () => (
    <MobileInformationTabs
      detailKind="stock"
      renderHeader={() => <Chart />}
      portfolioData={[]}
    />
  );
  const { rerender } = render(renderTabs());
  const chart = screen.getByRole('textbox', { name: 'chart viewport' });
  mockNetworkId = 'evm--1';
  rerender(renderTabs());
  expect(screen.getByRole('textbox', { name: 'chart viewport' })).toBe(chart);

  const container = screen.getByTestId('information-scroll-container');
  container.scrollTop = 400;
  mockStockId = 'TSLA';
  rerender(renderTabs());
  const nextContainer = screen.getByTestId('information-scroll-container');
  expect(nextContainer).not.toBe(container);
  expect(nextContainer.scrollTop).toBe(0);
});

describe('stock positions', () => {
  const positions: IMarketAccountPortfolioDisplayItem[] = [
    {
      networkId: 'evm--1',
      accountAddress: 'account-ethereum',
      tokenAddress: '0xNVDAon',
      tokenLogoUrl: 'https://example.com/nvda-on.png',
      symbol: 'NVDAon',
      amount: '1',
      tokenPrice: '100',
      totalPrice: '100',
      pnl: {
        isPnlSupported: true,
        unrealizedPnlUsd: '-5',
        unrealizedPnlPercent: '-4.76',
        totalPnlUsd: '10',
        totalPnlPercent: '10',
      },
    },
    {
      networkId: 'sol--101',
      accountAddress: 'account-solana',
      tokenAddress: 'NVDAB',
      tokenLogoUrl: 'https://example.com/nvda-b.png',
      symbol: 'NVDAB',
      amount: '2',
      tokenPrice: '100',
      totalPrice: '200',
    },
  ];

  beforeEach(() => {
    mockNetworkId = 'sol--101';
    mockStockId = 'NVDA';
    mockGtLg = false;
    platformEnv.isNative = true;
  });

  afterEach(() => {
    mockStockId = undefined;
    mockGtLg = false;
    platformEnv.isNative = true;
  });

  it('shows every stock variant with its identity and value even without a selected-network account', () => {
    const { container } = render(
      <MobileInformationTabs
        detailKind="stock"
        renderHeader={() => null}
        portfolioData={positions}
        hasPortfolioAccount
      />,
    );

    expect(screen.getByText('NVDAon')).toBeTruthy();
    expect(screen.getByText('NVDAB')).toBeTruthy();
    expect(screen.getByText('100')).toBeTruthy();
    expect(screen.getByText('200')).toBeTruthy();
    expect(screen.getByText('-4.76').getAttribute('data-color')).toBe(
      '$textCritical',
    );
    expect(screen.queryByText('No data')).toBeNull();
    expect(
      Array.from(container.querySelectorAll('img'), (img) => img.src),
    ).toEqual([positions[1].tokenLogoUrl, positions[0].tokenLogoUrl]);
  });

  it('sorts Market positions by value and preserves the supplied Swap order', () => {
    const { rerender } = render(
      <Portfolio
        standalone
        isStock
        isMarketDetail
        hasAccount
        portfolioData={positions}
      />,
    );
    expect(
      screen
        .getByText('NVDAB')
        .compareDocumentPosition(screen.getByText('NVDAon')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    rerender(
      <Portfolio standalone isStock hasAccount portfolioData={positions} />,
    );
    expect(
      screen
        .getByText('NVDAon')
        .compareDocumentPosition(screen.getByText('NVDAB')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps a stock position with unavailable value after valued positions', () => {
    const unknownValue = {
      ...positions[0],
      tokenAddress: 'unknown-value',
      symbol: 'UNKNOWN',
      totalPrice: '',
    };
    render(
      <Portfolio
        standalone
        isStock
        isMarketDetail
        hasAccount
        portfolioData={[positions[0], unknownValue, positions[1]]}
      />,
    );
    const higher = screen.getByText('NVDAB');
    const lower = screen.getByText('NVDAon');
    const unknown = screen.getByText('UNKNOWN');
    expect(
      higher.compareDocumentPosition(lower) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      lower.compareDocumentPosition(unknown) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('keeps the desktop stock table columns', () => {
    platformEnv.isNative = false;
    mockGtLg = true;
    render(
      <Portfolio standalone isStock hasAccount portfolioData={positions} />,
    );

    expect(screen.getByText('NVDAon')).toBeTruthy();
    expect(screen.getByText('NVDAB')).toBeTruthy();
    expect(screen.getByText('marketdex.unrealized_pnl')).toBeTruthy();
    expect(screen.getByText('marketdex.total_pnl')).toBeTruthy();
  });

  it('hides stock dust and retains the holding at the USD visibility threshold', () => {
    render(
      <Portfolio
        standalone
        isStock
        hasAccount
        portfolioData={[
          positions[0],
          {
            ...positions[1],
            tokenAddress: 'dust',
            symbol: 'DUST',
            amount: '0.00005',
            totalPrice: '0.005',
          },
          {
            ...positions[1],
            tokenAddress: 'boundary',
            symbol: 'BOUNDARY',
            amount: '0.0001',
            totalPrice: '0.01',
          },
        ]}
      />,
    );
    expect(screen.getByText('NVDAon')).toBeTruthy();
    expect(screen.getByText('BOUNDARY')).toBeTruthy();
    expect(screen.queryByText('DUST')).toBeNull();
  });

  it('uses Name and Value/PNL columns for stocks on wide native screens too', () => {
    mockGtLg = true;
    render(
      <Portfolio standalone isStock hasAccount portfolioData={positions} />,
    );

    expect(screen.getByText('NVDAon')).toBeTruthy();
    expect(screen.getByText('NVDAB')).toBeTruthy();
    expect(screen.getByText('dexmarket.token_name')).toBeTruthy();
    expect(
      screen.getByText(
        'dexmarket.details_history_value / perp.position_pnl_mobile',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('marketdex.total_pnl')).toBeNull();
  });
});
