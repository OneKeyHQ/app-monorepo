import {
  createContext,
  memo,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode, RefObject } from 'react';

import { IconButton, XStack, YStack } from '@onekeyhq/components';
import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type {
  IAppPagerPage,
  IAppPagerRef,
  IAppPagerTabBarProps,
} from '@onekeyhq/kit/src/components/AppPager/types';
import { useMarketWatchListV2Atom } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { MarketMobileTabs } from '../../components/MarketMobileTabs';
import { MarketHighlightStrip } from '../../MarketHighlights/MarketHighlightStrip';
import { useMarketHighlights } from '../../MarketHighlights/useMarketHighlights';
import { MarketBannerList } from '../components/MarketBanner';
import { MarketFilterBarSmall } from '../components/MarketFilterBarSmall';
import { useSyncedMarketPerpsCategory } from '../components/MarketPerpsList/hooks/useSyncedMarketPerpsCategory';
import { MarketPerpsCategorySelector } from '../components/MarketPerpsList/MarketPerpsCategorySelector';
import { MobileMarketPerpsFlatList } from '../components/MarketPerpsList/MobileMarketPerpsFlatList';
import { MobileMarketStockFlatList } from '../components/MarketStockList/MobileMarketStockFlatList';
import { useIsWatchlistTokenCacheReady } from '../components/MarketTokenList/hooks/useMarketWatchlistTokenList';
import { MarketStockCategorySelector } from '../components/MarketTokenList/MarketStockCategorySelector';
import {
  DEFAULT_WATCHLIST_FILTER,
  type IWatchlistFilterType,
  MarketWatchlistCategorySelector,
} from '../components/MarketTokenList/MarketWatchlistCategorySelector';
import { MobileMarketTokenFlatList } from '../components/MarketTokenList/MobileMarketTokenFlatList';
import { MobileMarketWatchlistFlatList } from '../components/MarketTokenList/MobileMarketWatchlistFlatList';
import { useOpenMarketWatchlistEditDialog } from '../components/MarketTokenList/useOpenMarketWatchlistEditDialog';
import { MobileMarketTopCoinsFlatList } from '../components/MarketTopCoinsList/MobileMarketTopCoinsFlatList';
import { useMarketHomeSelection } from '../hooks/useMarketHomeSelection';
import {
  isMarketStockCategoryById,
  shouldShowSpotNetworkSelector,
} from '../utils';

import { useMarketTabsLogic, useSyncedMarketTab } from './hooks';
import { getMarketWebSecondaryHeaderHeight } from './mobileLayoutUtils';
import { useMarketSubCategorySelection } from './useMarketSubCategorySelection';

import type {
  ILiquidityFilter,
  IMarketCategoryItem,
  IMarketFilterBarProps,
  IMarketHomeTabChangeHandler,
} from '../types';

interface IMobileLayoutProps {
  filterBarProps: IMarketFilterBarProps;
  selectedNetworkId: string;
  liquidityFilter?: ILiquidityFilter;
  onTabChange: IMarketHomeTabChangeHandler;
  tabsRef?: RefObject<IAppPagerRef | null>;
  isFocused?: boolean;
  nestedPager?: boolean;
  // Search row rendered at the top of the collapsible header, so it scrolls
  // away with the banners.
  searchHeader?: ReactNode;
}

// Context for dynamic tab bar values so renderTabBar stays stable.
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

interface IMarketHomeTabBarProps extends IAppPagerTabBarProps {
  watchlistTabName: string;
  perpsTabName: string;
}

function MarketHomeTabBar({
  watchlistTabName,
  perpsTabName,
  ...tabBarProps
}: IMarketHomeTabBarProps) {
  const ctx = useContext(TabBarDynamicContext)!;
  const { activeTabName } = ctx;
  const currentFocusedTabName = activeTabName || tabBarProps.tabNames[0] || '';
  const showWatchlistSubHeader = currentFocusedTabName === watchlistTabName;
  const currentSpotCategoryId = ctx.getSpotCategoryIdByTabName(
    currentFocusedTabName,
  );
  const showSpotSubHeader = Boolean(currentSpotCategoryId);
  const currentSpotCategoryHasStockData = Boolean(
    currentSpotCategoryId &&
    (isMarketStockCategoryById(
      ctx.filterBarProps.categories,
      currentSpotCategoryId,
    ) ||
      ctx.stockDataCategoryMap[currentSpotCategoryId]),
  );
  const showSpotFilterBar = Boolean(
    currentSpotCategoryId &&
    currentSpotCategoryId !== MARKET_TOP_COINS_CATEGORY_ID &&
    !currentSpotCategoryHasStockData,
  );
  const showSpotNetworkSelector = shouldShowSpotNetworkSelector(
    currentSpotCategoryId,
  );
  const showStockCategorySelector = Boolean(
    currentSpotCategoryId &&
    isMarketStockCategoryById(
      ctx.filterBarProps.categories,
      currentSpotCategoryId,
    ) &&
    ctx.stockCategories.length > 0,
  );
  const showTopCoinsCategorySelector = Boolean(
    currentSpotCategoryId === MARKET_TOP_COINS_CATEGORY_ID &&
    ctx.topCoinsCategories.length > 0,
  );
  const secondaryHeaderHeight = getMarketWebSecondaryHeaderHeight({
    isWatchlistEmpty: ctx.isWatchlistEmpty,
    showWatchlistSubHeader,
    showSpotSubHeader,
    hasSpotSecondaryControls:
      showSpotFilterBar ||
      showStockCategorySelector ||
      showTopCoinsCategorySelector,
  });

  // Watchlist sub-header: conditional rendering (hidden when empty).
  // Spot & Perps sub-headers: display toggling keeps both mounted across
  // tab switches — avoids remount flicker and loading re-trigger for the
  // network selector and perps category selector.

  return (
    <YStack bg="$bgApp" position={'sticky' as any} top={0} zIndex={10}>
      <MarketMobileTabs
        height={44}
        tabNames={tabBarProps.tabNames}
        indexDecimal={tabBarProps.indexDecimal}
        selectedTab={currentFocusedTabName}
        onTabPress={tabBarProps.onTabPress}
        testIDPrefix="market-tab"
      />
      <YStack height={secondaryHeaderHeight} position="relative">
        <YStack
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          display={
            currentFocusedTabName === watchlistTabName && !ctx.isWatchlistEmpty
              ? 'flex'
              : 'none'
          }
          position={
            currentFocusedTabName === watchlistTabName && !ctx.isWatchlistEmpty
              ? 'relative'
              : 'absolute'
          }
          height="100%"
          justifyContent="flex-end"
          top={0}
          left={0}
          right={0}
          pointerEvents={
            currentFocusedTabName === watchlistTabName ? 'auto' : 'none'
          }
        >
          <XStack alignItems="center" pr="$3">
            <XStack flex={1}>
              <MarketWatchlistCategorySelector
                selectedFilter={ctx.watchlistFilter}
                onSelectFilter={ctx.onSelectWatchlistFilter}
                containerStyle={{
                  px: '$5',
                  pt: '$3',
                  pb: '$3',
                }}
              />
            </XStack>
            {ctx.isTokenCacheReady ? (
              <IconButton
                testID="market-is-spot-or-perps-icon-btn"
                icon="PencilOutline"
                size="small"
                variant="tertiary"
                onPress={ctx.onEditWatchlist}
              />
            ) : null}
          </XStack>
        </YStack>
        <YStack
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          display={showSpotSubHeader ? 'flex' : 'none'}
          position={showSpotSubHeader ? 'relative' : 'absolute'}
          height="100%"
          justifyContent="flex-end"
          top={0}
          left={0}
          right={0}
          opacity={showSpotSubHeader ? 1 : 0}
          pointerEvents={showSpotSubHeader ? 'auto' : 'none'}
        >
          {showSpotFilterBar ? (
            <MarketFilterBarSmall
              selectedNetworkId={ctx.filterBarProps.selectedNetworkId}
              timeRange={ctx.filterBarProps.timeRange}
              showNetworkSelector={showSpotNetworkSelector}
              onNetworkIdChange={ctx.filterBarProps.onNetworkIdChange}
              onTimeRangeChange={ctx.filterBarProps.onTimeRangeChange}
            />
          ) : null}
          {showStockCategorySelector ? (
            <MarketStockCategorySelector
              categories={ctx.stockCategories}
              selectedCategoryId={ctx.selectedStockCategoryId}
              onSelectCategory={ctx.onSelectStockCategory}
              containerStyle={{
                px: '$5',
                pt: '$3',
                pb: '$3',
              }}
            />
          ) : null}
          {showTopCoinsCategorySelector ? (
            <MarketStockCategorySelector
              categories={ctx.topCoinsCategories}
              selectedCategoryId={ctx.selectedTopCoinsCategoryId}
              onSelectCategory={ctx.onSelectTopCoinsCategory}
              containerStyle={{
                px: '$5',
                pt: '$3',
                pb: '$3',
              }}
            />
          ) : null}
        </YStack>
        <YStack
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          display={currentFocusedTabName === perpsTabName ? 'flex' : 'none'}
          position={
            currentFocusedTabName === perpsTabName ? 'relative' : 'absolute'
          }
          height="100%"
          justifyContent="flex-end"
          top={0}
          left={0}
          right={0}
          opacity={currentFocusedTabName === perpsTabName ? 1 : 0}
          pointerEvents={
            currentFocusedTabName === perpsTabName ? 'auto' : 'none'
          }
        >
          <MarketPerpsCategorySelector
            categories={ctx.perpsCategories}
            selectedCategoryId={ctx.selectedCategoryId}
            onSelectCategory={ctx.onSelectCategory}
            containerStyle={{
              px: '$5',
              pt: '$3',
              pb: '$3',
            }}
          />
        </YStack>
      </YStack>
    </YStack>
  );
}

function MobileLayoutComponent({
  filterBarProps,
  selectedNetworkId,
  onTabChange,
  tabsRef,
  isFocused = true,
  nestedPager: _nestedPager = false,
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
  } = useMarketTabsLogic(onTabChange, {
    spotCategories: filterBarProps.categories,
    selectedSpotCategory: filterBarProps.selectedCategory,
    onSpotCategoryChange: filterBarProps.onCategoryChange,
  });

  // Watchlist state — used to hide category selector when empty
  const [watchlistState] = useMarketWatchListV2Atom();
  // The list also shows its empty state when favorites resolve to no rows,
  // so it reports that state here for the sub-header.
  const [watchlistShowsEmptyState, setWatchlistShowsEmptyState] =
    useState(false);
  const isWatchlistEmpty =
    !watchlistState.data ||
    watchlistState.data.length === 0 ||
    watchlistShowsEmptyState;

  // Watchlist category filter state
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
      setStockDataCategoryMap((prev) => {
        if (prev[categoryId] === isStockData) {
          return prev;
        }
        return {
          ...prev,
          [categoryId]: isStockData,
        };
      });
    },
    [],
  );

  const { perpsCategories, selectedCategoryId, handleSelectCategory } =
    useSyncedMarketPerpsCategory();

  const {
    activeTabName,
    setActiveTabName,
    tabsRef: currentTabsRef,
  } = useSyncedMarketTab(selectedTabName, tabsRef, isFocused);

  const setActiveTabNameRef = useRef(setActiveTabName);
  setActiveTabNameRef.current = setActiveTabName;
  const handleTabChangeRef = useRef(handleTabChange);
  handleTabChangeRef.current = handleTabChange;

  const { items: highlights, isLoading: isHighlightsLoading } =
    useMarketHighlights();
  const highlight = highlights?.[0];
  const hasHighlightSlot =
    Boolean(highlight) || (!highlights && isHighlightsLoading !== false);
  const containerProps = useMemo(
    () => ({
      renderHeader: () => (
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
      ),
    }),
    [hasHighlightSlot, highlight, highlights, searchHeader],
  );

  // Stable renderTabBar — reads dynamic values from context, not props.
  const renderTabBar = useCallback(
    (tabBarProps: IAppPagerTabBarProps) => {
      const handleTabPress = (name: string) => {
        setActiveTabNameRef.current(name);
        handleTabChangeRef.current(name);
        tabBarProps.onTabPress?.(name);
      };

      return (
        <MarketHomeTabBar
          {...tabBarProps}
          onTabPress={handleTabPress}
          watchlistTabName={watchlistTabName}
          perpsTabName={perpsTabName}
        />
      );
    },
    [watchlistTabName, perpsTabName],
  );

  const onTabChangeHandler = useCallback(
    ({ tabName }: { tabName: string }) => {
      if (currentTabsRef.current?.getFocusedTab() !== tabName) {
        return;
      }
      setActiveTabName(tabName);
      handleTabChangeRef.current(tabName);
    },
    [currentTabsRef, setActiveTabName],
  );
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
      activeTabName,
    }),
    [
      filterBarProps,
      watchlistFilter,
      setWatchlistFilter,
      isWatchlistEmpty,
      isTokenCacheReady,
      openMarketWatchlistEditDialog,
      getSpotCategoryIdByTabName,
      stockDataCategoryMap,
      stockCategories,
      selectedStockCategoryId,
      setSelectedStockCategoryId,
      topCoinsCategories,
      selectedTopCoinsCategoryId,
      setSelectedTopCoinsCategoryId,
      perpsCategories,
      selectedCategoryId,
      handleSelectCategory,
      activeTabName,
    ],
  );

  const currentActiveTabName = activeTabName || selectedTabName;
  const pages: IAppPagerPage[] = [
    ...(showWatchlistTab
      ? [
          {
            key: 'watchlist',
            name: watchlistTabName,
            children: (
              <MobileMarketWatchlistFlatList
                selectedFilter={watchlistFilter}
                isTabActive={currentActiveTabName === watchlistTabName}
                enableWebSocket={
                  isFocused && currentActiveTabName === watchlistTabName
                }
                onEmptyStateChange={setWatchlistShowsEmptyState}
              />
            ),
          },
        ]
      : []),
    ...spotTabItems.map((item) => {
      const isStockCategory = isMarketStockCategoryById(
        filterBarProps.categories,
        item.categoryId,
      );
      const isCurrentTabActive = currentActiveTabName === item.tabName;
      let tabContent;
      if (item.categoryId === MARKET_TOP_COINS_CATEGORY_ID) {
        tabContent = (
          <MobileMarketTopCoinsFlatList
            selectedCategoryId={selectedTopCoinsCategoryId}
            isTabActive={isCurrentTabActive}
          />
        );
      } else if (isStockCategory) {
        tabContent = (
          <MobileMarketStockFlatList
            selectedCategoryId={selectedStockCategoryId}
            isTabActive={isCurrentTabActive}
          />
        );
      } else {
        tabContent = (
          <MobileMarketTokenFlatList
            networkId={selectedNetworkId}
            selectedCategory={item.categoryId}
            timeRange={filterBarProps.timeRange}
            isTabActive={isCurrentTabActive}
            enableWebSocket={isFocused && isCurrentTabActive}
            onStockDataChange={handleStockDataChange}
          />
        );
      }
      return {
        key: item.categoryId,
        name: item.tabName,
        children: tabContent,
      };
    }),
    ...(showPerpsTab
      ? [
          {
            key: 'perps',
            name: perpsTabName,
            children: (
              <MobileMarketPerpsFlatList
                selectedCategoryId={selectedCategoryId}
                isTabActive={currentActiveTabName === perpsTabName}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <TabBarDynamicContext.Provider value={dynamicCtx}>
      <AppPager
        ref={currentTabsRef}
        renderTabBar={renderTabBar}
        initialTabName={selectedTabName}
        isRouteFocused={isFocused}
        onTabChange={onTabChangeHandler}
        {...containerProps}
        pages={pages}
      />
    </TabBarDynamicContext.Provider>
  );
}

export const MobileLayout = memo(MobileLayoutComponent);
