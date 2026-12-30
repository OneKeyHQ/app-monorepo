/** @jest-environment jsdom */
import type { PropsWithChildren, ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import {
  MARKET_DESKTOP_CONTENT_FRAME_PROPS,
  MARKET_DESKTOP_HEADER_INSET,
  MARKET_DESKTOP_TOOLBAR_BAND_HEIGHT,
  MARKET_DESKTOP_TOOLBAR_INSET,
  MARKET_LIST_HEADER_ROW_HEIGHT,
  MARKET_LIST_METRIC_COLUMN_PROPS,
  MARKET_LIST_NAME_COLUMN_WIDTH,
  MARKET_LIST_ROW_HEIGHT,
  MARKET_LIST_STAR_COLUMN_WIDTH,
} from '../../marketDesktopLayoutConstants';
import { MarketBannerProvider } from '../components/MarketBanner/MarketBannerList';

import { DesktopLayout } from './DesktopLayout';

import type { IDesktopLayoutProps } from './DesktopLayout.types';

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
jest.mock('../../MarketHighlights/useMarketHighlights', () => ({
  useMarketHighlights: () => ({ items: [], isLoading: false }),
}));
jest.mock('../../MarketHighlights/MarketHighlightStrip', () => ({
  MARKET_HIGHLIGHT_DESKTOP_HEADER_HEIGHT: 72,
  MarketHighlightStrip: () => null,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false, isWeb: true },
}));
jest.mock('@onekeyhq/components', () => {
  const { forwardRef } = jest.requireActual<typeof import('react')>('react');
  const MockBox = forwardRef<
    HTMLDivElement,
    PropsWithChildren<{
      testID?: string;
      width?: string | number;
      maxWidth?: string | number;
      height?: string | number;
      alignSelf?: string;
      mx?: string | number;
      px?: string | number;
      flexGrow?: number;
      flexBasis?: number;
    }>
  >(function MockBox(
    {
      children,
      testID,
      width,
      maxWidth,
      height,
      alignSelf,
      mx,
      px,
      flexGrow,
      flexBasis,
    },
    ref,
  ) {
    return (
      <div
        ref={ref}
        data-testid={testID}
        data-width={width !== undefined ? String(width) : undefined}
        data-max-width={maxWidth !== undefined ? String(maxWidth) : undefined}
        data-height={height !== undefined ? String(height) : undefined}
        data-align-self={alignSelf}
        data-mx={mx !== undefined ? String(mx) : undefined}
        data-px={px !== undefined ? String(px) : undefined}
        data-flex-grow={flexGrow !== undefined ? String(flexGrow) : undefined}
        data-flex-basis={
          flexBasis !== undefined ? String(flexBasis) : undefined
        }
      >
        {children}
      </div>
    );
  });
  return {
    s: (value: number) => value,
    Stack: MockBox,
    XStack: MockBox,
    YStack: MockBox,
    Skeleton: MockBox,
    SizableText: ({ children }: PropsWithChildren) => <span>{children}</span>,
    Tooltip: ({ renderTrigger }: { renderTrigger: ReactNode }) => renderTrigger,
    TabBar: () => <span>Stocks</span>,
    TabBarItem: () => null,
    useMedia: () => ({ md: false }),
  };
});
jest.mock('@onekeyhq/kit/src/components/AppPager', () => ({
  AppPager: ({
    renderHeader,
    renderTabBar,
    pages,
  }: {
    renderHeader: () => ReactNode;
    renderTabBar: (props: object) => ReactNode;
    pages: { key: string; children: ReactNode }[];
  }) => (
    <div>
      {renderHeader()}
      {renderTabBar({})}
      {pages.map((page) => (
        <div key={page.key}>{page.children}</div>
      ))}
    </div>
  ),
}));
jest.mock('./hooks', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return {
    useMarketTabsLogic: () => ({
      spotTabItems: [{ categoryId: 'stock', tabName: 'Stocks' }],
      selectedTabName: 'Stocks',
      getSpotCategoryIdByTabName: () => 'stock',
    }),
    useSyncedMarketTab: () => ({
      activeTabName: 'Stocks',
      setActiveTabName: jest.fn(),
      tabsRef: useRef(null),
    }),
  };
});
jest.mock('./useMarketSubCategorySelection', () => ({
  useMarketSubCategorySelection: () => ['all', jest.fn()],
}));
jest.mock('../../utils/marketPerf', () => ({ markMarketPerf: jest.fn() }));
jest.mock('../../utils/marketReactPerf', () => ({
  useMarketRenderCommitProbe: jest.fn(),
}));
jest.mock('../utils', () => ({
  COMPACT_SPOT_HIDDEN_DESKTOP_COLUMNS: [],
  getMarketCategoryTooltipId: () => undefined,
  isMarketStockCategoryById: () => true,
  isTrendingStyleSpotCategory: () => false,
  shouldHideSpotExtendedStats: () => false,
  shouldShowSpotNetworkSelector: () => false,
}));
jest.mock('../components/CompactNetworkSelector', () => ({
  CompactNetworkSelector: () => null,
}));
jest.mock('../components/TimeRangeDropdown', () => ({
  TimeRangeDropdown: () => null,
}));
jest.mock('../components/MarketTopCoinsList/MarketTopCoinsList', () => ({
  MarketTopCoinsList: () => null,
}));
jest.mock('../components/MarketTokenList/MarketNormalTokenList', () => ({
  MarketNormalTokenList: () => null,
}));
jest.mock('../components/MarketBanner/useMarketBannerList', () => ({
  useMarketBannerList: () => ({
    bannerList: [],
    isLoading: false,
    isFetched: true,
    scope: 'en:false',
  }),
}));
jest.mock('../components/MarketBanner/useToMarketBannerDetail', () => ({
  useToMarketBannerDetail: () => jest.fn(),
}));
jest.mock('../components/MarketBanner/MarketBannerItem', () => ({
  MarketBannerItem: () => null,
}));
jest.mock('../components/MarketBanner/MarketBannerItemSkeleton', () => ({
  MarketBannerItemSkeleton: () => null,
}));
jest.mock('../components/MarketBanner/MarketBannerDesktopScroller', () => ({
  MarketBannerDesktopScroller: () => null,
}));
jest.mock('../components/MarketStockList/MarketStockList', () => ({
  MarketStockList: () => {
    // Keep the lazy Stocks tab suspended so DesktopLayout renders its Suspense fallback.
    throw new Promise(() => {});
  },
}));

it('renders a centered 6-column desktop skeleton while the Stocks tab is loading', async () => {
  const props: IDesktopLayoutProps = {
    isLayoutActive: true,
    selectedNetworkId: 'all',
    onTabChange: jest.fn(),
    filterBarProps: {
      selectedNetworkId: 'all',
      onNetworkIdChange: jest.fn(),
      selectedCategory: 'stock',
      categories: [{ id: 'stock', name: 'Stocks' }],
      stockCategories: [{ id: 'all', name: 'All' }],
      onCategoryChange: jest.fn(),
      timeRange: '1h',
      onTimeRangeChange: jest.fn(),
    },
  };

  render(
    <MarketBannerProvider>
      <DesktopLayout {...props} />
    </MarketBannerProvider>,
  );

  const fallback = await screen.findByTestId('market-stock-loading-fallback');
  expect(fallback.getAttribute('data-width')).toBe(
    MARKET_DESKTOP_CONTENT_FRAME_PROPS.width,
  );
  expect(fallback.getAttribute('data-max-width')).toBe(
    String(MARKET_DESKTOP_CONTENT_FRAME_PROPS.maxWidth),
  );
  expect(fallback.getAttribute('data-align-self')).toBe(
    MARKET_DESKTOP_CONTENT_FRAME_PROPS.alignSelf,
  );
  expect(fallback.getAttribute('data-mx')).toBe(
    MARKET_DESKTOP_CONTENT_FRAME_PROPS.mx,
  );

  const [toolbarBand, tableSection] = Array.from(fallback.children);
  expect(toolbarBand?.getAttribute('data-height')).toBe(
    String(MARKET_DESKTOP_TOOLBAR_BAND_HEIGHT),
  );
  expect(toolbarBand?.getAttribute('data-px')).toBe(
    MARKET_DESKTOP_TOOLBAR_INSET,
  );
  expect(toolbarBand?.children.length).toBeGreaterThan(0);
  expect(tableSection?.getAttribute('data-px')).toBe(
    MARKET_DESKTOP_HEADER_INSET,
  );

  const rows = Array.from(tableSection?.children ?? []);
  expect(rows).toHaveLength(9);
  const [headerRow, firstBodyRow] = rows;
  expect(headerRow?.getAttribute('data-height')).toBe(
    String(MARKET_LIST_HEADER_ROW_HEIGHT),
  );
  expect(firstBodyRow?.getAttribute('data-height')).toBe(
    String(MARKET_LIST_ROW_HEIGHT),
  );

  const bodyCells = Array.from(firstBodyRow?.children ?? []);
  // Star + Name fixed columns + 5 flex metric columns (Price, Change, Market cap, Volume, Day range).
  expect(bodyCells).toHaveLength(7);
  expect(bodyCells[0]?.getAttribute('data-width')).toBe(
    String(MARKET_LIST_STAR_COLUMN_WIDTH),
  );
  expect(bodyCells[1]?.getAttribute('data-width')).toBe(
    String(MARKET_LIST_NAME_COLUMN_WIDTH),
  );
  for (const metricCell of bodyCells.slice(2)) {
    expect(metricCell.getAttribute('data-flex-grow')).toBe(
      String(MARKET_LIST_METRIC_COLUMN_PROPS.flexGrow),
    );
    expect(metricCell.getAttribute('data-flex-basis')).toBe(
      String(MARKET_LIST_METRIC_COLUMN_PROPS.flexBasis),
    );
  }
});

it('omits toolbar chip skeletons while keeping the toolbar band when stock categories are empty', async () => {
  const props: IDesktopLayoutProps = {
    isLayoutActive: true,
    selectedNetworkId: 'all',
    onTabChange: jest.fn(),
    filterBarProps: {
      selectedNetworkId: 'all',
      onNetworkIdChange: jest.fn(),
      selectedCategory: 'stock',
      categories: [{ id: 'stock', name: 'Stocks' }],
      stockCategories: [],
      onCategoryChange: jest.fn(),
      timeRange: '1h',
      onTimeRangeChange: jest.fn(),
    },
  };

  render(
    <MarketBannerProvider>
      <DesktopLayout {...props} />
    </MarketBannerProvider>,
  );

  const fallback = await screen.findByTestId('market-stock-loading-fallback');
  const [toolbarBand] = Array.from(fallback.children);
  expect(toolbarBand?.getAttribute('data-height')).toBe(
    String(MARKET_DESKTOP_TOOLBAR_BAND_HEIGHT),
  );
  expect(toolbarBand?.children).toHaveLength(0);
});
