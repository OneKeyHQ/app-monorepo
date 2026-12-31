import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import { useIntl } from 'react-intl';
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
import { fs, s } from '@onekeyhq/components/src/utils/scale';
import type { IAppPagerRef } from '@onekeyhq/kit/src/components/AppPager/types';
import { useAppPagerController } from '@onekeyhq/kit/src/components/AppPager/useAppPagerController';
import { MOBILE_TRADING_TAB_BAR_PROPS } from '@onekeyhq/kit/src/components/MobileTradingTabBar';
import { useTradingTabStyle } from '@onekeyhq/kit/src/components/useTradingTabStyle';
import { useMarketWatchListV2Atom } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { MARKET_TAB_INSET } from '../../components/MarketMobileTabs';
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
  MarketWatchlistCategorySelector,
  useWatchlistFilterCategories,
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

const EMPTY_MARKET_STOCK_CATEGORIES: IMarketCategoryItem[] = [];
const EMPTY_MARKET_TOP_COINS_CATEGORIES: IMarketCategoryItem[] = [];
const MARKET_TAB_ITEM_PRESS_DRAG_GUARD_MS = platformEnv.isNativeIOS ? 700 : 350;
const MARKET_TAB_ITEM_PRESS_IDLE_GUARD_MS = platformEnv.isNativeIOS ? 180 : 120;
const MARKET_TAB_BAR_HEIGHT = 44;

const STYLES = StyleSheet.create({
  pager: { flex: 1 },
});

const WATCHLIST_EDIT_SIZE = 44;
const LEGACY_CATEGORY_PADDING = { px: '$5', pt: '$3', pb: '$3' };
const CATEGORY_STYLE = {
  height: MARKET_MOBILE_CATEGORY_ROW_HEIGHT,
  contentPaddingHorizontal: s(20),
  itemSpacing: s(8),
  fontSize: fs(14),
};

function MobileLayoutComponent({
  filterBarProps,
  selectedNetworkId,
  onTabChange,
  tabsRef,
  isFocused = true,
  nestedPager = false,
  searchHeader,
}: IMobileLayoutProps) {
  const intl = useIntl();
  const openMarketWatchlistEditDialog = useOpenMarketWatchlistEditDialog();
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
  const nativeTabBar = useMemo<CollapsiblePagerNativeTabBarConfig>(
    () => ({
      items: tabNames.map((name, index) => ({
        key: name,
        title: name,
        accessibilityLabel: name,
        testID: `market-native-tab-${index}`,
      })),
      style: tabStyle,
    }),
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

  const getSecondaryHeader = useCallback(
    (tabName: string) => {
      if (tabName === watchlistTabName) {
        return isWatchlistEmpty ? undefined : 'watchlist';
      }
      if (tabName === perpsTabName) return 'perps';
      const categoryId = getSpotCategoryIdByTabName(tabName);
      if (categoryId === MARKET_TOP_COINS_CATEGORY_ID) {
        return topCoinsCategories.length ? 'top-coins' : undefined;
      }
      if (isMarketStockCategoryById(filterBarProps.categories, categoryId)) {
        return stockCategories.length ? 'stock' : undefined;
      }
      return categoryId && !stockDataCategoryMap[categoryId]
        ? 'filter'
        : undefined;
    },
    [
      filterBarProps.categories,
      getSpotCategoryIdByTabName,
      isWatchlistEmpty,
      perpsTabName,
      stockCategories.length,
      stockDataCategoryMap,
      topCoinsCategories.length,
      watchlistTabName,
    ],
  );
  const secondaryHeader = getSecondaryHeader(headerTabName);
  // An OTA update can run on a binary without the trailing slot or RTL fix.
  // Keep the previous platform renderers until the mounted pager opts in.
  const [supportsNativeCategories, setSupportsNativeCategories] =
    useState<boolean>();
  const watchlistCategories = useWatchlistFilterCategories();
  const showWatchlistEdit = useIsWatchlistTokenCacheReady(
    secondaryHeader === 'watchlist',
  );
  const activeSubCategory = useMemo(() => {
    switch (secondaryHeader) {
      case 'watchlist':
        return {
          type: secondaryHeader,
          categories: watchlistCategories,
          selectedCategoryId: watchlistFilter,
        } as const;
      case 'stock':
        return {
          type: secondaryHeader,
          categories: stockCategories,
          selectedCategoryId: selectedStockCategoryId,
          onSelectCategory: setSelectedStockCategoryId,
        } as const;
      case 'top-coins':
        return {
          type: secondaryHeader,
          categories: topCoinsCategories,
          selectedCategoryId: selectedTopCoinsCategoryId,
          onSelectCategory: setSelectedTopCoinsCategoryId,
        } as const;
      case 'perps':
        return {
          type: secondaryHeader,
          categories: perpsCategories.map(({ tabId, name }) => ({
            id: tabId,
            name,
          })),
          selectedCategoryId,
          onSelectCategory: handleSelectCategory,
        } as const;
      default:
        return undefined;
    }
  }, [
    handleSelectCategory,
    perpsCategories,
    secondaryHeader,
    selectedCategoryId,
    selectedStockCategoryId,
    selectedTopCoinsCategoryId,
    setSelectedStockCategoryId,
    setSelectedTopCoinsCategoryId,
    stockCategories,
    topCoinsCategories,
    watchlistCategories,
    watchlistFilter,
  ]);
  const nativeSubHeader = useMemo<
    CollapsiblePagerNativeSubHeaderConfig | undefined
  >(() => {
    if (!activeSubCategory?.categories.length) return undefined;
    const {
      type,
      categories,
      selectedCategoryId: selectedId,
    } = activeSubCategory;
    const legacyNativeRow =
      platformEnv.isNativeIOS && (type === 'stock' || type === 'top-coins');
    if (!supportsNativeCategories && !legacyNativeRow) return undefined;
    // Different pages share IDs such as "all". Scope native events to the
    // visible row so a late press cannot change the destination's selection.
    return {
      items: categories.map(({ id, name }, index) => ({
        key: `${type}:${id}`,
        title: name,
        accessibilityLabel: name,
        testID: `market-native-${type}-category-${index}`,
      })),
      selectedKey: `${type}:${selectedId}`,
      columns: { leading: '', middle: '', trailing: '' },
      style: {
        ...CATEGORY_STYLE,
        tabsHeight: MARKET_MOBILE_CATEGORY_ROW_HEIGHT,
        trailingReservedWidth: showWatchlistEdit ? WATCHLIST_EDIT_SIZE : 0,
        selectedBackgroundColor: theme.bgActive.val,
      },
    };
  }, [
    activeSubCategory,
    showWatchlistEdit,
    supportsNativeCategories,
    theme.bgActive.val,
  ]);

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
      const { key, position } = event.nativeEvent;
      const item = nativeSubHeader?.items[position];
      if (
        !activeSubCategory ||
        !Number.isInteger(position) ||
        !item ||
        item.key !== key
      ) {
        return;
      }
      if (activeSubCategory.type === 'watchlist') {
        setWatchlistFilter(activeSubCategory.categories[position].id);
      } else {
        activeSubCategory.onSelectCategory(
          activeSubCategory.categories[position].id,
        );
      }
    },
    [activeSubCategory, nativeSubHeader, setWatchlistFilter],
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

  const secondaryHeaderHeight = secondaryHeader
    ? getMarketMobileSecondaryHeaderHeight()
    : MARKET_MOBILE_COMPACT_SECONDARY_HEADER_HEIGHT;
  const stickyHeaderHeight = platformEnv.isNativeIOS
    ? MARKET_TAB_BAR_HEIGHT + secondaryHeaderHeight
    : measuredStickyHeaderHeight;
  const stickyHeaderHeights = useMemo(
    () =>
      platformEnv.isNativeIOS
        ? tabNames.map(
            (tabName) =>
              MARKET_TAB_BAR_HEIGHT +
              (getSecondaryHeader(tabName)
                ? getMarketMobileSecondaryHeaderHeight()
                : MARKET_MOBILE_COMPACT_SECONDARY_HEADER_HEIGHT),
          )
        : undefined,
    [getSecondaryHeader, tabNames],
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
        onCollapsibleStateChanged={
          supportsNativeCategories === undefined
            ? ({ nativeEvent }) =>
                setSupportsNativeCategories(
                  nativeEvent.supportsNativeSubHeaderReservation === true,
                )
            : undefined
        }
        onNativeTabPress={handleNativeTabPress}
        onNativeSubHeaderPress={handleNativeSubHeaderPress}
        onTouchStart={platformEnv.isNativeAndroid ? cancelPagerSync : undefined}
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
            <YStack
              {...MOBILE_TRADING_TAB_BAR_PROPS}
              height={MARKET_TAB_BAR_HEIGHT}
              flexShrink={0}
            />
            {secondaryHeaderHeight > 0 ? (
              <YStack
                height={secondaryHeaderHeight}
                overflow={platformEnv.isNativeAndroid ? 'hidden' : undefined}
                pointerEvents="box-none"
                justifyContent="flex-end"
              >
                {secondaryHeader === 'watchlist' &&
                (!nativeSubHeader || showWatchlistEdit) ? (
                  <XStack
                    pointerEvents="box-none"
                    alignItems="center"
                    justifyContent="flex-end"
                    height={MARKET_MOBILE_CATEGORY_ROW_HEIGHT}
                  >
                    {!nativeSubHeader ? (
                      <XStack flex={1}>
                        <MarketWatchlistCategorySelector
                          selectedFilter={watchlistFilter}
                          onSelectFilter={setWatchlistFilter}
                          containerStyle={LEGACY_CATEGORY_PADDING}
                        />
                      </XStack>
                    ) : null}
                    {showWatchlistEdit ? (
                      <IconButton
                        testID="market-render-watchlist-sub-header-content-icon-btn"
                        icon="PencilOutline"
                        size="small"
                        variant="tertiary"
                        width={WATCHLIST_EDIT_SIZE}
                        height={WATCHLIST_EDIT_SIZE}
                        m={0}
                        hitSlop={0}
                        accessibilityLabel={intl.formatMessage({
                          id: ETranslations.global_edit,
                        })}
                        onPress={openMarketWatchlistEditDialog}
                      />
                    ) : null}
                  </XStack>
                ) : null}
                {!nativeSubHeader &&
                (activeSubCategory?.type === 'stock' ||
                  activeSubCategory?.type === 'top-coins') ? (
                  <MarketStockCategorySelector
                    key={activeSubCategory.type}
                    categories={activeSubCategory.categories}
                    selectedCategoryId={activeSubCategory.selectedCategoryId}
                    onSelectCategory={activeSubCategory.onSelectCategory}
                    containerStyle={LEGACY_CATEGORY_PADDING}
                  />
                ) : null}
                {!nativeSubHeader && secondaryHeader === 'perps' ? (
                  <MarketPerpsCategorySelector
                    categories={perpsCategories}
                    selectedCategoryId={selectedCategoryId}
                    onSelectCategory={handleSelectCategory}
                    containerStyle={LEGACY_CATEGORY_PADDING}
                  />
                ) : null}
                {secondaryHeader === 'filter' ? (
                  <MarketFilterBarSmall
                    selectedNetworkId={filterBarProps.selectedNetworkId}
                    timeRange={filterBarProps.timeRange}
                    showNetworkSelector={shouldShowSpotNetworkSelector(
                      getSpotCategoryIdByTabName(headerTabName),
                    )}
                    onNetworkIdChange={filterBarProps.onNetworkIdChange}
                    onTimeRangeChange={filterBarProps.onTimeRangeChange}
                  />
                ) : null}
              </YStack>
            ) : null}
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
  );
}

export const MobileLayout = memo(MobileLayoutComponent);
