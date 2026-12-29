import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import { StyleSheet } from 'react-native';
import { CollapsiblePagerView } from 'react-native-pager-view';

import {
  IconButton,
  XStack,
  YStack,
  useScrollContentTabBarOffset,
  useTheme,
} from '@onekeyhq/components';
import { useTabBarHeight } from '@onekeyhq/components/src/layouts/Page/hooks';
import type { IAppPagerRef } from '@onekeyhq/kit/src/components/AppPager/types';
import { useAppPagerController } from '@onekeyhq/kit/src/components/AppPager/useAppPagerController';
import { useTradingTabStyle } from '@onekeyhq/kit/src/components/useTradingTabStyle';
import { useMarketWatchListV2Atom } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  MARKET_TAB_INSET,
  MarketMobileTabs,
} from '../../components/MarketMobileTabs';
import {
  MARKET_HIGHLIGHT_MOBILE_HEADER_HEIGHT,
  MarketHighlightStrip,
} from '../../MarketHighlights/MarketHighlightStrip';
import { useMarketHighlights } from '../../MarketHighlights/useMarketHighlights';
import {
  MarketBannerList,
  useMarketBannerState,
} from '../components/MarketBanner/MarketBannerList';
import { MarketFilterBarSmall } from '../components/MarketFilterBarSmall';
import {
  MobileMarketNativePerpsList,
  MobileMarketNativeStockList,
  MobileMarketNativeTokenList,
  MobileMarketNativeTopCoinsList,
  MobileMarketNativeWatchlist,
} from '../components/MarketNativeList/MobileMarketNativeLists';
import { useSyncedMarketPerpsCategory } from '../components/MarketPerpsList/hooks/useSyncedMarketPerpsCategory';
import { MarketPerpsCategorySelector } from '../components/MarketPerpsList/MarketPerpsCategorySelector';
import {
  marketWatchlistDataCacheRef,
  useIsWatchlistTokenCacheReady,
} from '../components/MarketTokenList/hooks/useMarketWatchlistTokenList';
import { MarketStockCategorySelector } from '../components/MarketTokenList/MarketStockCategorySelector';
import {
  DEFAULT_WATCHLIST_FILTER,
  type IWatchlistFilterType,
  MarketWatchlistCategorySelector,
} from '../components/MarketTokenList/MarketWatchlistCategorySelector';
import { useOpenMarketWatchlistEditDialog } from '../components/MarketTokenList/useOpenMarketWatchlistEditDialog';
import { useMarketHomeSelection } from '../hooks/useMarketHomeSelection';
import {
  isMarketStockCategoryById,
  shouldShowSpotNetworkSelector,
} from '../utils';

import { useMarketTabsLogic } from './hooks';
import { shouldHandleMarketPagerPageSelected } from './marketTabSelectionGuards';
import {
  MARKET_MOBILE_CATEGORY_ROW_HEIGHT,
  MARKET_MOBILE_COMPACT_SECONDARY_HEADER_HEIGHT,
  MARKET_MOBILE_SEARCH_HEADER_HEIGHT,
  getMarketMobileBannerHeaderHeight,
  getMarketMobileSecondaryHeaderHeight,
  resolveMarketBannerHeaderDecision,
  resolveMarketBannerHeaderHeight,
} from './mobileLayoutUtils';
import { useMarketSubCategorySelection } from './useMarketSubCategorySelection';

import type { IMarketPerpsDataCache } from '../components/MarketPerpsList/hooks/useMarketPerpsTokenList';
import type { IMarketTopCoinsDataCache } from '../components/MarketTopCoinsList/hooks/useMarketTopCoins';
import type {
  ILiquidityFilter,
  IMarketCategoryItem,
  IMarketFilterBarProps,
  IMarketHomeTabChangeHandler,
} from '../types';
import type { GestureResponderEvent } from 'react-native';
import type {
  CollapsiblePagerNativeSubHeaderConfig,
  CollapsiblePagerNativeTabBarConfig,
  CollapsiblePagerViewOnNativeSubHeaderPressEvent,
  CollapsiblePagerViewOnNativeTabPressEvent,
  CollapsiblePagerViewOnPageScrollStateChangedEvent,
  CollapsiblePagerViewOnPageSelectedEvent,
} from 'react-native-pager-view';

interface IMobileLayoutProps {
  filterBarProps: IMarketFilterBarProps;
  selectedNetworkId: string;
  liquidityFilter?: ILiquidityFilter;
  onTabChange: IMarketHomeTabChangeHandler;
  tabsRef?: RefObject<IAppPagerRef | null>;
  isFocused?: boolean;
  nestedPager?: boolean;
  // Search row rendered at the top of the collapsible header, so it scrolls
  // away with the banners. It must be MARKET_MOBILE_SEARCH_HEADER_HEIGHT tall.
  searchHeader?: ReactNode;
}

interface ITabBarDynamicContext {
  filterBarProps: IMobileLayoutProps['filterBarProps'];
  watchlistFilter: IWatchlistFilterType;
  onSelectWatchlistFilter: (filter: IWatchlistFilterType) => void;
  isWatchlistEmpty: boolean;
  isTokenCacheReady: boolean;
  onEditWatchlist: () => void;
  getSpotCategoryIdByTabName: (tabName: string) => string | undefined;
  stockDataCategoryMap: Record<string, boolean>;
  stockCategories: IMarketCategoryItem[];
  selectedStockCategoryId: string;
  onSelectStockCategory: (categoryId: string) => void;
  topCoinsCategories: IMarketCategoryItem[];
  selectedTopCoinsCategoryId: string;
  onSelectTopCoinsCategory: (categoryId: string) => void;
  perpsCategories: { tabId: string; name: string }[];
  selectedCategoryId: string;
  onSelectCategory: (categoryId: string) => void;
  activeTabName: string;
}

const TabBarDynamicContext = createContext<ITabBarDynamicContext | null>(null);
const EMPTY_MARKET_STOCK_CATEGORIES: IMarketCategoryItem[] = [];
const EMPTY_MARKET_TOP_COINS_CATEGORIES: IMarketCategoryItem[] = [];
const MARKET_TAB_ITEM_PRESS_DRAG_GUARD_MS = platformEnv.isNativeIOS ? 700 : 350;
const MARKET_TAB_ITEM_PRESS_IDLE_GUARD_MS = platformEnv.isNativeIOS ? 180 : 120;
const MARKET_TAB_BAR_HEIGHT = 44;

const STYLES = StyleSheet.create({
  pager: { flex: 1 },
});

function getMarketHomeSpotSubHeader(ctx: ITabBarDynamicContext) {
  const categoryId = ctx.getSpotCategoryIdByTabName(ctx.activeTabName);
  const isStockCategory = isMarketStockCategoryById(
    ctx.filterBarProps.categories,
    categoryId,
  );
  const hasStockData =
    isStockCategory ||
    Boolean(categoryId && ctx.stockDataCategoryMap[categoryId]);
  const isTopCoins = categoryId === MARKET_TOP_COINS_CATEGORY_ID;
  const showStockCategorySelector =
    isStockCategory && ctx.stockCategories.length > 0;
  const showTopCoinsCategorySelector =
    isTopCoins && ctx.topCoinsCategories.length > 0;

  return {
    showCategorySelector:
      showStockCategorySelector || showTopCoinsCategorySelector,
    showSpotFilterBar: Boolean(categoryId && !isTopCoins && !hasStockData),
    showSpotNetworkSelector: shouldShowSpotNetworkSelector(categoryId),
    showSpotSubHeader: Boolean(categoryId),
    showStockCategorySelector,
    showTopCoinsCategorySelector,
  };
}

function getMarketHomeTabBarLayout(
  ctx: ITabBarDynamicContext,
  watchlistTabName: string,
  perpsTabName: string,
) {
  const spotSubHeader = getMarketHomeSpotSubHeader(ctx);
  const showWatchlistSubHeader = ctx.activeTabName === watchlistTabName;
  const showCompactSpotSubHeader =
    spotSubHeader.showSpotSubHeader &&
    !spotSubHeader.showSpotFilterBar &&
    !spotSubHeader.showCategorySelector;
  let secondaryHeaderHeight = getMarketMobileSecondaryHeaderHeight();
  if (showWatchlistSubHeader && ctx.isWatchlistEmpty) {
    secondaryHeaderHeight = 0;
  } else if (showCompactSpotSubHeader) {
    secondaryHeaderHeight = MARKET_MOBILE_COMPACT_SECONDARY_HEADER_HEIGHT;
  }

  return {
    ...spotSubHeader,
    secondaryHeaderHeight,
    showPerpsSubHeader: ctx.activeTabName === perpsTabName,
    showWatchlistSubHeader,
  };
}

interface IMarketHomeTabBarProps {
  layout: ReturnType<typeof getMarketHomeTabBarLayout>;
  tabNames: string[];
  onTabPress: (name: string) => void;
  useNativeTabBar: boolean;
  useNativeCategorySubHeader: boolean;
}

function MarketHomeTabBar({
  layout,
  tabNames,
  onTabPress,
  useNativeTabBar,
  useNativeCategorySubHeader,
}: IMarketHomeTabBarProps) {
  const ctx = useContext(TabBarDynamicContext)!;
  const {
    secondaryHeaderHeight,
    showPerpsSubHeader,
    showSpotFilterBar,
    showSpotNetworkSelector,
    showSpotSubHeader,
    showStockCategorySelector,
    showTopCoinsCategorySelector,
    showWatchlistSubHeader,
  } = layout;

  const renderWatchlistSubHeaderContent = useCallback(
    () => (
      <>
        <XStack alignItems="center" pr="$3">
          <XStack flex={1}>
            <MarketWatchlistCategorySelector
              selectedFilter={ctx.watchlistFilter}
              onSelectFilter={ctx.onSelectWatchlistFilter}
              containerStyle={{ px: '$5', pt: '$3', pb: '$3' }}
            />
          </XStack>
          {ctx.isTokenCacheReady ? (
            <IconButton
              testID="market-render-watchlist-sub-header-content-icon-btn"
              icon="PencilOutline"
              size="small"
              variant="tertiary"
              onPress={ctx.onEditWatchlist}
            />
          ) : null}
        </XStack>
      </>
    ),
    [
      ctx.isTokenCacheReady,
      ctx.onEditWatchlist,
      ctx.onSelectWatchlistFilter,
      ctx.watchlistFilter,
    ],
  );

  const renderSpotSubHeaderContent = useCallback(
    () => (
      <>
        {showSpotFilterBar ? (
          <MarketFilterBarSmall
            selectedNetworkId={ctx.filterBarProps.selectedNetworkId}
            timeRange={ctx.filterBarProps.timeRange}
            showNetworkSelector={showSpotNetworkSelector}
            onNetworkIdChange={ctx.filterBarProps.onNetworkIdChange}
            onTimeRangeChange={ctx.filterBarProps.onTimeRangeChange}
          />
        ) : null}
        {showStockCategorySelector && !useNativeCategorySubHeader ? (
          <MarketStockCategorySelector
            categories={ctx.stockCategories}
            selectedCategoryId={ctx.selectedStockCategoryId}
            onSelectCategory={ctx.onSelectStockCategory}
            containerStyle={{ px: '$5', pt: '$3', pb: '$3' }}
          />
        ) : null}
        {showTopCoinsCategorySelector && !useNativeCategorySubHeader ? (
          <MarketStockCategorySelector
            categories={ctx.topCoinsCategories}
            selectedCategoryId={ctx.selectedTopCoinsCategoryId}
            onSelectCategory={ctx.onSelectTopCoinsCategory}
            containerStyle={{ px: '$5', pt: '$3', pb: '$3' }}
          />
        ) : null}
      </>
    ),
    [
      ctx.filterBarProps,
      ctx.onSelectStockCategory,
      ctx.onSelectTopCoinsCategory,
      ctx.selectedStockCategoryId,
      ctx.selectedTopCoinsCategoryId,
      ctx.stockCategories,
      ctx.topCoinsCategories,
      showSpotFilterBar,
      showSpotNetworkSelector,
      showStockCategorySelector,
      showTopCoinsCategorySelector,
      useNativeCategorySubHeader,
    ],
  );

  const renderPerpsSubHeaderContent = useCallback(
    () => (
      <>
        <MarketPerpsCategorySelector
          categories={ctx.perpsCategories}
          selectedCategoryId={ctx.selectedCategoryId}
          onSelectCategory={ctx.onSelectCategory}
          containerStyle={{ px: '$5', pt: '$3', pb: '$3' }}
        />
      </>
    ),
    [ctx.onSelectCategory, ctx.perpsCategories, ctx.selectedCategoryId],
  );

  return (
    <YStack pointerEvents="box-none" bg="$bgApp">
      <MarketMobileTabs
        height={MARKET_TAB_BAR_HEIGHT}
        tabNames={tabNames}
        selectedTab={ctx.activeTabName}
        onTabPress={onTabPress}
        testIDPrefix="market-native-tab"
        nativeOverlay={useNativeTabBar}
      />
      {secondaryHeaderHeight > 0 ? (
        <YStack
          height={secondaryHeaderHeight}
          overflow={platformEnv.isNativeAndroid ? 'hidden' : undefined}
          pointerEvents="box-none"
          position="relative"
        >
          {showWatchlistSubHeader ? (
            <YStack height="100%" bg="$bgApp" justifyContent="flex-end">
              {renderWatchlistSubHeaderContent()}
            </YStack>
          ) : null}
          {showSpotSubHeader ? (
            <YStack height="100%" bg="$bgApp" justifyContent="flex-end">
              {renderSpotSubHeaderContent()}
            </YStack>
          ) : null}
          {showPerpsSubHeader ? (
            <YStack height="100%" bg="$bgApp" justifyContent="flex-end">
              {renderPerpsSubHeaderContent()}
            </YStack>
          ) : null}
        </YStack>
      ) : null}
    </YStack>
  );
}

function MobileLayoutComponent({
  filterBarProps,
  selectedNetworkId,
  onTabChange,
  tabsRef,
  isFocused = true,
  nestedPager = false,
  searchHeader,
}: IMobileLayoutProps) {
  const openMarketWatchlistEditDialog = useOpenMarketWatchlistEditDialog();
  const isTokenCacheReady = useIsWatchlistTokenCacheReady();
  const {
    watchlistTabName,
    showWatchlistTab,
    spotTabItems,
    perpsTabName,
    showPerpsTab,
    handleTabChange,
    getSpotCategoryIdByTabName,
    selectedTabName,
    isTabSelectionInFlight,
  } = useMarketTabsLogic(onTabChange, {
    spotCategories: filterBarProps.categories,
    selectedSpotCategory: filterBarProps.selectedCategory,
    onSpotCategoryChange: filterBarProps.onCategoryChange,
  });
  const tabNames = useMemo(
    () => [
      ...(showWatchlistTab ? [watchlistTabName] : []),
      ...spotTabItems.map((item) => item.tabName),
      ...(showPerpsTab ? [perpsTabName] : []),
    ],
    [
      perpsTabName,
      showPerpsTab,
      showWatchlistTab,
      spotTabItems,
      watchlistTabName,
    ],
  );
  const pagerRef = useRef<CollapsiblePagerView>(null);
  // Keep successful data when the pager unmounts a distant page.
  const topCoinsDataCacheRef = useRef<IMarketTopCoinsDataCache | undefined>(
    undefined,
  );
  const perpsDataCacheRef = useRef<IMarketPerpsDataCache | undefined>(
    undefined,
  );
  const internalTabsRef = useRef<IAppPagerRef | null>(null);
  const resolvedTabsRef = tabsRef ?? internalTabsRef;
  const selectedTabNameRef = useRef(selectedTabName);
  selectedTabNameRef.current = selectedTabName;
  const pages = useMemo(
    () => [
      ...(showWatchlistTab
        ? [{ key: 'watchlist', name: watchlistTabName }]
        : []),
      ...spotTabItems.map((item) => ({
        key: item.categoryId,
        name: item.tabName,
      })),
      ...(showPerpsTab ? [{ key: 'perps', name: perpsTabName }] : []),
    ],
    [
      showWatchlistTab,
      watchlistTabName,
      spotTabItems,
      showPerpsTab,
      perpsTabName,
    ],
  );
  const handleSelectionChange = useCallback(
    ({ tabName }: { tabName: string }) => handleTabChange(tabName),
    [handleTabChange],
  );
  const controller = useAppPagerController({
    pages,
    initialTabName: selectedTabName,
    removedPageFallback: {
      tabName: selectedTabName,
      notifySelectionChange: false,
    },
    pagerRef,
    commitOnCommand: true,
    onSelectionChange: handleSelectionChange,
  });
  const {
    initialIndex,
    selectedIndexRef: activeIndexRef,
    focusedName: activeTabName,
    selectIndex: updateActivePage,
    jumpToTab,
    getFocusedTab,
    getCurrentIndex,
    syncCurrentPage,
    setIndex: setPagerIndex,
  } = controller;
  // The command target can change before iOS displays the destination page.
  const [visibleTabName, setVisibleTabName] = useState(tabNames[initialIndex]);
  const headerTabName =
    platformEnv.isNativeIOS && tabNames.includes(visibleTabName)
      ? visibleTabName
      : activeTabName || tabNames[0] || '';
  const theme = useTheme();
  const tabStyle = useTradingTabStyle(MARKET_TAB_BAR_HEIGHT, MARKET_TAB_INSET);
  const nativeTabBar = useMemo<CollapsiblePagerNativeTabBarConfig | undefined>(
    () =>
      platformEnv.isNative
        ? {
            items: tabNames.map((name, index) => ({
              key: name,
              title: name,
              accessibilityLabel: name,
              testID: `market-native-tab-${index}`,
            })),
            style: tabStyle,
          }
        : undefined,
    [tabNames, tabStyle],
  );
  const {
    bannerList,
    isFetched: isBannerFetched,
    scope: bannerScope,
  } = useMarketBannerState();
  const { items: highlights, isLoading: isHighlightsLoading } =
    useMarketHighlights();
  const highlight = highlights?.[0];
  const hasHighlightSlot =
    Boolean(highlight) || (!highlights && isHighlightsLoading !== false);
  const bannerDecisionRef = useRef({
    scope: bannerScope,
    isDecided: false,
    hasBanners: false,
  });
  const bannerHeaderHeightRef = useRef({
    scope: bannerScope,
    height: getMarketMobileBannerHeaderHeight(bannerList),
  });
  bannerHeaderHeightRef.current = resolveMarketBannerHeaderHeight({
    current: bannerHeaderHeightRef.current,
    scope: bannerScope,
    isFetched: isBannerFetched,
    bannerList,
  });
  bannerDecisionRef.current = resolveMarketBannerHeaderDecision({
    current: bannerDecisionRef.current,
    scope: bannerScope,
    isFetched: isBannerFetched,
    bannerCount: bannerList.length,
  });
  const headerHeight = Math.max(
    1,
    (searchHeader ? MARKET_MOBILE_SEARCH_HEADER_HEIGHT : 0) +
      (bannerDecisionRef.current.hasBanners
        ? bannerHeaderHeightRef.current.height
        : 0) +
      (hasHighlightSlot ? MARKET_HIGHLIGHT_MOBILE_HEADER_HEIGHT : 0),
  );
  const [measuredStickyHeaderHeight, setMeasuredStickyHeaderHeight] = useState(
    MARKET_TAB_BAR_HEIGHT + getMarketMobileSecondaryHeaderHeight(),
  );

  const tabBarHeight = useTabBarHeight();
  const [watchlistState] = useMarketWatchListV2Atom();
  // The list also shows its empty state when favorites resolve to no rows,
  // so it reports that state here for the sub-header.
  const [watchlistShowsEmptyState, setWatchlistShowsEmptyState] =
    useState(false);
  const isWatchlistEmpty =
    !watchlistState.data ||
    watchlistState.data.length === 0 ||
    watchlistShowsEmptyState;
  const [watchlistFilter, setWatchlistFilter] = useMarketHomeSelection(
    'watchlistFilter',
    DEFAULT_WATCHLIST_FILTER,
  );
  const stockCategories =
    filterBarProps.stockCategories ?? EMPTY_MARKET_STOCK_CATEGORIES;
  const [selectedStockCategoryId, setSelectedStockCategoryId] =
    useMarketSubCategorySelection(
      stockCategories,
      'selectedStockCategory',
      filterBarProps.isCategoryConfigLoading,
    );
  const topCoinsCategories =
    filterBarProps.topCoinsCategories ?? EMPTY_MARKET_TOP_COINS_CATEGORIES;
  const [selectedTopCoinsCategoryId, setSelectedTopCoinsCategoryId] =
    useMarketSubCategorySelection(
      topCoinsCategories,
      'selectedTopCoinsCategory',
      filterBarProps.isCategoryConfigLoading,
    );
  const activeSpotCategoryId = getSpotCategoryIdByTabName(headerTabName);
  // The Stocks and Top coins tabs share one chip row; this is whichever one
  // the active page owns.
  const activeSubCategory = useMemo(() => {
    if (
      isMarketStockCategoryById(filterBarProps.categories, activeSpotCategoryId)
    ) {
      return {
        categories: stockCategories,
        selectedCategoryId: selectedStockCategoryId,
        onSelectCategory: setSelectedStockCategoryId,
        testIDPrefix: 'market-native-stock-category',
      };
    }
    if (activeSpotCategoryId === MARKET_TOP_COINS_CATEGORY_ID) {
      return {
        categories: topCoinsCategories,
        selectedCategoryId: selectedTopCoinsCategoryId,
        onSelectCategory: setSelectedTopCoinsCategoryId,
        testIDPrefix: 'market-native-top-coins-category',
      };
    }
    return undefined;
  }, [
    activeSpotCategoryId,
    filterBarProps.categories,
    selectedStockCategoryId,
    selectedTopCoinsCategoryId,
    setSelectedStockCategoryId,
    setSelectedTopCoinsCategoryId,
    stockCategories,
    topCoinsCategories,
  ]);
  // Android renders these chips with the shared JS selector so they match
  // the Favorites and Perps chips; the pager hands horizontal drags to any
  // horizontal scroller in the sticky header, JS or native.
  const nativeSubHeader = useMemo<
    CollapsiblePagerNativeSubHeaderConfig | undefined
  >(
    () =>
      platformEnv.isNative &&
      !platformEnv.isNativeAndroid &&
      activeSubCategory &&
      activeSubCategory.categories.length > 0
        ? {
            items: activeSubCategory.categories.map((category, index) => ({
              key: category.id,
              title: category.name,
              accessibilityLabel: category.name,
              testID: `${activeSubCategory.testIDPrefix}-${index}`,
            })),
            selectedKey: activeSubCategory.selectedCategoryId,
            // Mobile lists have no column header; empty titles leave only
            // the chip row.
            columns: { leading: '', middle: '', trailing: '' },
            style: {
              height: getMarketMobileSecondaryHeaderHeight(),
              tabsHeight: MARKET_MOBILE_CATEGORY_ROW_HEIGHT,
              contentPaddingHorizontal: 20,
              itemSpacing: 8,
              fontSize: 14,
              columnFontSize: 12,
              trailingColumnWidth: 80,
              columnGap: 8,
              selectedBackgroundColor: theme.bgActive.val,
            },
          }
        : undefined,
    [activeSubCategory, theme.bgActive.val],
  );

  const [stockDataCategoryMap, setStockDataCategoryMap] = useState<
    Record<string, boolean>
  >({});
  const handleStockDataChange = useCallback(
    (categoryId: string, isStockData: boolean) => {
      setStockDataCategoryMap((previous) => {
        if (previous[categoryId] === isStockData) return previous;
        return { ...previous, [categoryId]: isStockData };
      });
    },
    [],
  );
  const { perpsCategories, selectedCategoryId, handleSelectCategory } =
    useSyncedMarketPerpsCategory();

  const lastPagerDraggingAtRef = useRef(0);
  const lastPagerUserDragEndedAtRef = useRef(0);
  const pagerUserDragRef = useRef<'dragging' | 'settling' | null>(null);
  const pagerSyncFrameRef = useRef<number | null>(null);
  const cancelPagerSync = useCallback(() => {
    if (pagerSyncFrameRef.current !== null) {
      cancelAnimationFrame(pagerSyncFrameRef.current);
      pagerSyncFrameRef.current = null;
    }
  }, []);
  useEffect(() => cancelPagerSync, [cancelPagerSync]);

  // A tap can interrupt ViewPager2's snap before its first frame, leaving
  // it between pages in "dragging". Native swipes cancel the RN touch, but
  // the interrupting tap ends normally. Let native settling win the frame.
  const handlePagerTouchEnd = useCallback(
    (event: GestureResponderEvent) => {
      if (
        pagerUserDragRef.current !== 'dragging' ||
        event.nativeEvent.touches.length > 0
      ) {
        return;
      }
      cancelPagerSync();
      const page = activeIndexRef.current;
      const frame = requestAnimationFrame(() => {
        if (pagerSyncFrameRef.current !== frame) return;
        pagerSyncFrameRef.current = null;
        // Only the resulting native idle event releases the press guard.
        if (activeIndexRef.current === page) syncCurrentPage();
      });
      pagerSyncFrameRef.current = frame;
    },
    [activeIndexRef, cancelPagerSync, syncCurrentPage],
  );

  useImperativeHandle(
    resolvedTabsRef,
    () => ({
      jumpToTab: (tabName: string) =>
        jumpToTab(tabName, platformEnv.isNativeIOS ? undefined : true),
      setIndex: (index: number) =>
        setPagerIndex(index, platformEnv.isNativeIOS ? undefined : true),
      getFocusedTab: getFocusedTab,
      getCurrentIndex: getCurrentIndex,
      syncCurrentPage: () => {
        const selectedIndex = tabNames.indexOf(selectedTabNameRef.current);
        const targetIndex =
          !isTabSelectionInFlight() && selectedIndex >= 0
            ? selectedIndex
            : activeIndexRef.current;
        syncCurrentPage(targetIndex);
      },
    }),
    [
      jumpToTab,
      getFocusedTab,
      getCurrentIndex,
      syncCurrentPage,
      isTabSelectionInFlight,
      setPagerIndex,
      tabNames,
      activeIndexRef,
    ],
  );

  useEffect(() => {
    if (!isFocused || isTabSelectionInFlight()) return;
    const targetIndex = tabNames.indexOf(selectedTabName);
    const logResult = (result: 'jumped' | 'tabNotFound') => {
      defaultLogger.market.navigation.marketHomePagerSync({
        selectedTabName,
        activeTabName: getFocusedTab(),
        result,
        tabCount: tabNames.length,
      });
    };
    if (targetIndex < 0) {
      logResult('tabNotFound');
      return;
    }
    if (targetIndex !== activeIndexRef.current) {
      logResult('jumped');
      setPagerIndex(targetIndex, false);
    } else if (getFocusedTab() !== selectedTabName) {
      updateActivePage(targetIndex, false);
    }
  }, [
    getFocusedTab,
    activeIndexRef,
    isFocused,
    isTabSelectionInFlight,
    selectedTabName,
    setPagerIndex,
    tabNames,
    updateActivePage,
  ]);

  const handleTabPress = useCallback(
    (tabName: string) => {
      const index = tabNames.indexOf(tabName);
      if (index >= 0 && index !== activeIndexRef.current) {
        handleTabChange(tabName);
        // An animated setPage scrolls through every page in between, flashing
        // unmounted (blank) pages and neighboring lists. Jump straight to the
        // tapped page instead; swipes still animate between adjacent pages.
        setPagerIndex(index, false);
      }
    },
    [handleTabChange, setPagerIndex, tabNames, activeIndexRef],
  );

  const handleNativeTabPress = useCallback(
    (event: CollapsiblePagerViewOnNativeTabPressEvent) => {
      const { key } = event.nativeEvent;
      if (tabNames.includes(key)) handleTabPress(key);
    },
    [handleTabPress, tabNames],
  );

  const handleNativeSubHeaderPress = useCallback(
    (event: CollapsiblePagerViewOnNativeSubHeaderPressEvent) => {
      if (!activeSubCategory) return;
      const { key, position } = event.nativeEvent;
      const category = activeSubCategory.categories[position];
      if (category && category.id === key) {
        activeSubCategory.onSelectCategory(category.id);
      }
    },
    [activeSubCategory],
  );

  const handlePageSelected = useCallback(
    (event: CollapsiblePagerViewOnPageSelectedEvent) => {
      const index = Math.max(0, Math.trunc(event.nativeEvent.position));
      const tabName = tabNames[index];
      if (!tabName) return;
      if (platformEnv.isNativeIOS) setVisibleTabName(tabName);
      if (
        shouldHandleMarketPagerPageSelected(pagerUserDragRef.current !== null)
      ) {
        updateActivePage(index);
      }
    },
    [tabNames, updateActivePage],
  );

  const handlePagerScrollStateChanged = useCallback(
    (event: CollapsiblePagerViewOnPageScrollStateChangedEvent) => {
      const { pageScrollState } = event.nativeEvent;
      cancelPagerSync();
      if (pageScrollState === 'dragging') {
        pagerUserDragRef.current = 'dragging';
        lastPagerDraggingAtRef.current = Date.now();
      } else if (pagerUserDragRef.current !== null) {
        if (pageScrollState === 'idle') {
          pagerUserDragRef.current = null;
          lastPagerUserDragEndedAtRef.current = Date.now();
        } else {
          pagerUserDragRef.current = 'settling';
        }
      }
    },
    [cancelPagerSync],
  );

  const shouldSuppressItemPress = useCallback(() => {
    const now = Date.now();
    const dragElapsed = now - lastPagerDraggingAtRef.current;
    const idleElapsed = now - lastPagerUserDragEndedAtRef.current;
    return (
      pagerUserDragRef.current !== null ||
      (lastPagerDraggingAtRef.current > 0 &&
        dragElapsed < MARKET_TAB_ITEM_PRESS_DRAG_GUARD_MS) ||
      (lastPagerUserDragEndedAtRef.current > 0 &&
        idleElapsed < MARKET_TAB_ITEM_PRESS_IDLE_GUARD_MS)
    );
  }, []);

  const [pagerHeight, setPagerHeight] = useState(0);
  const scrollContentTabBarOffset = useScrollContentTabBarOffset();
  const contentPaddingBottom = platformEnv.isNativeIOS
    ? (scrollContentTabBarOffset ?? 0)
    : tabBarHeight + 40;

  const dynamicCtx = useMemo<ITabBarDynamicContext>(
    () => ({
      filterBarProps,
      watchlistFilter,
      onSelectWatchlistFilter: setWatchlistFilter,
      isWatchlistEmpty,
      isTokenCacheReady,
      onEditWatchlist: openMarketWatchlistEditDialog,
      getSpotCategoryIdByTabName,
      stockDataCategoryMap,
      stockCategories,
      selectedStockCategoryId,
      onSelectStockCategory: setSelectedStockCategoryId,
      topCoinsCategories,
      selectedTopCoinsCategoryId,
      onSelectTopCoinsCategory: setSelectedTopCoinsCategoryId,
      perpsCategories,
      selectedCategoryId,
      onSelectCategory: handleSelectCategory,
      activeTabName: headerTabName,
    }),
    [
      headerTabName,
      filterBarProps,
      getSpotCategoryIdByTabName,
      handleSelectCategory,
      isTokenCacheReady,
      isWatchlistEmpty,
      openMarketWatchlistEditDialog,
      perpsCategories,
      selectedCategoryId,
      selectedStockCategoryId,
      selectedTopCoinsCategoryId,
      setSelectedStockCategoryId,
      setSelectedTopCoinsCategoryId,
      setWatchlistFilter,
      stockCategories,
      stockDataCategoryMap,
      topCoinsCategories,
      watchlistFilter,
    ],
  );

  const tabBarLayout = getMarketHomeTabBarLayout(
    dynamicCtx,
    watchlistTabName,
    perpsTabName,
  );
  const stickyHeaderHeight = platformEnv.isNativeIOS
    ? MARKET_TAB_BAR_HEIGHT + tabBarLayout.secondaryHeaderHeight
    : measuredStickyHeaderHeight;
  const stickyHeaderHeights = useMemo(
    () =>
      platformEnv.isNativeIOS
        ? tabNames.map((tabName) => {
            const layout = getMarketHomeTabBarLayout(
              { ...dynamicCtx, activeTabName: tabName },
              watchlistTabName,
              perpsTabName,
            );
            return MARKET_TAB_BAR_HEIGHT + layout.secondaryHeaderHeight;
          })
        : undefined,
    [dynamicCtx, perpsTabName, tabNames, watchlistTabName],
  );

  const getListContainerProps = useMemo(() => {
    const availableHeight = pagerHeight - contentPaddingBottom;
    const createListContainerProps = (pageStickyHeaderHeight: number) => ({
      // The native pager already offsets the empty scroller below its headers.
      emptyContentPaddingTop: 16,
      paddingBottom: contentPaddingBottom,
      emptyContentHeight: Math.max(0, availableHeight - pageStickyHeaderHeight),
      // The Android pager extends each page by the banner height and adds both
      // header heights as scroll insets. One extra point lets short content
      // start a nested drag without leaving a blank scroll range.
      emptyScrollContentMinHeight: platformEnv.isNativeAndroid
        ? Math.max(0, pagerHeight - pageStickyHeaderHeight + 1)
        : undefined,
    });
    const defaultProps = createListContainerProps(stickyHeaderHeight);
    const propsByTab = new Map(
      stickyHeaderHeights?.map((height, index) => [
        tabNames[index],
        createListContainerProps(height),
      ]),
    );
    return (tabName: string) => propsByTab.get(tabName) ?? defaultProps;
  }, [
    contentPaddingBottom,
    pagerHeight,
    stickyHeaderHeight,
    stickyHeaderHeights,
    tabNames,
  ]);
  const handleStickyHeaderLayout = useCallback((height: number) => {
    setMeasuredStickyHeaderHeight((previous) =>
      previous === height ? previous : height,
    );
  }, []);

  return (
    <TabBarDynamicContext.Provider value={dynamicCtx}>
      <YStack flex={1}>
        <CollapsiblePagerView
          ref={pagerRef}
          style={STYLES.pager}
          onLayout={(event) => {
            const height = event.nativeEvent.layout.height;
            if (height > 0) setPagerHeight(height);
          }}
          initialPage={initialIndex}
          headerHeight={headerHeight}
          stickyHeaderHeight={stickyHeaderHeight}
          stickyHeaderHeights={stickyHeaderHeights}
          pageRetentionDistance={1}
          offscreenPageLimit={1}
          scrollEnabled
          nestedScrollEnabled={nestedPager}
          nativeSmoothHeaderScrollEnabled={platformEnv.isNative}
          testID="market-native-collapsible-pager"
          nativeTabBar={nativeTabBar}
          nativeTabPressAnimationEnabled={false}
          nativeSubHeader={nativeSubHeader}
          onNativeTabPress={handleNativeTabPress}
          onNativeSubHeaderPress={handleNativeSubHeaderPress}
          onTouchStart={
            platformEnv.isNativeAndroid ? cancelPagerSync : undefined
          }
          onTouchEnd={
            platformEnv.isNativeAndroid ? handlePagerTouchEnd : undefined
          }
          onPageSelected={handlePageSelected}
          onPageScrollStateChanged={handlePagerScrollStateChanged}
          header={
            <YStack bg="$bgApp" pointerEvents="box-none" minHeight={1}>
              {searchHeader}
              {hasHighlightSlot ? (
                <MarketHighlightStrip
                  highlight={highlight}
                  highlights={highlights}
                  compact
                />
              ) : null}
              <MarketBannerList />
            </YStack>
          }
          stickyHeader={
            <YStack
              bg="$bgApp"
              pointerEvents="box-none"
              onLayout={
                platformEnv.isNativeIOS
                  ? undefined
                  : (event) =>
                      handleStickyHeaderLayout(
                        Math.round(event.nativeEvent.layout.height),
                      )
              }
            >
              <MarketHomeTabBar
                layout={tabBarLayout}
                tabNames={tabNames}
                onTabPress={handleTabPress}
                useNativeTabBar={Boolean(nativeTabBar)}
                useNativeCategorySubHeader={Boolean(nativeSubHeader)}
              />
            </YStack>
          }
        >
          {showWatchlistTab ? (
            <YStack key="watchlist" flex={1} bg="$bgApp">
              <MobileMarketNativeWatchlist
                dataCacheRef={marketWatchlistDataCacheRef}
                selectedFilter={watchlistFilter}
                isTabActive={
                  (activeTabName || tabNames[0] || '') === watchlistTabName
                }
                isRouteFocused={isFocused}
                onEmptyStateChange={setWatchlistShowsEmptyState}
                listContainerProps={getListContainerProps(watchlistTabName)}
                shouldSuppressItemPress={shouldSuppressItemPress}
              />
            </YStack>
          ) : null}
          {spotTabItems.map((item) => {
            const isStockCategory = isMarketStockCategoryById(
              filterBarProps.categories,
              item.categoryId,
            );
            const listContainerProps = getListContainerProps(item.tabName);
            const isCurrentTabActive =
              (activeTabName || tabNames[0] || '') === item.tabName;
            let content;
            if (item.categoryId === MARKET_TOP_COINS_CATEGORY_ID) {
              content = (
                <MobileMarketNativeTopCoinsList
                  dataCacheRef={topCoinsDataCacheRef}
                  selectedCategoryId={selectedTopCoinsCategoryId}
                  isTabActive={isCurrentTabActive}
                  listContainerProps={listContainerProps}
                  shouldSuppressItemPress={shouldSuppressItemPress}
                />
              );
            } else if (isStockCategory) {
              content = (
                <MobileMarketNativeStockList
                  selectedCategoryId={selectedStockCategoryId}
                  isTabActive={isCurrentTabActive}
                  listContainerProps={listContainerProps}
                  shouldSuppressItemPress={shouldSuppressItemPress}
                />
              );
            } else {
              content = (
                <MobileMarketNativeTokenList
                  networkId={selectedNetworkId}
                  selectedCategory={item.categoryId}
                  timeRange={filterBarProps.timeRange}
                  isTabActive={isCurrentTabActive}
                  isRouteFocused={isFocused}
                  listContainerProps={listContainerProps}
                  onStockDataChange={handleStockDataChange}
                  shouldSuppressItemPress={shouldSuppressItemPress}
                />
              );
            }
            return (
              <YStack key={item.categoryId} flex={1} bg="$bgApp">
                {content}
              </YStack>
            );
          })}
          {showPerpsTab ? (
            <YStack key="perps" flex={1} bg="$bgApp">
              <MobileMarketNativePerpsList
                dataCacheRef={perpsDataCacheRef}
                selectedCategoryId={selectedCategoryId}
                isTabActive={
                  (activeTabName || tabNames[0] || '') === perpsTabName
                }
                listContainerProps={getListContainerProps(perpsTabName)}
                shouldSuppressItemPress={shouldSuppressItemPress}
              />
            </YStack>
          ) : null}
        </CollapsiblePagerView>
      </YStack>
    </TabBarDynamicContext.Provider>
  );
}

export const MobileLayout = memo(MobileLayoutComponent);
