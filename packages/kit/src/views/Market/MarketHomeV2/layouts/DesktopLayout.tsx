import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useIsFocused } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import type { IElement } from '@onekeyhq/components';
import { SizableText, Tooltip, XStack, YStack } from '@onekeyhq/components';
import type { ITabBarItemProps } from '@onekeyhq/components/src/composite/TabBar';
import { TabBar, TabBarItem } from '@onekeyhq/components/src/composite/TabBar';
import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type {
  IAppPagerPage,
  IAppPagerTabBarProps,
} from '@onekeyhq/kit/src/components/AppPager/types';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  MARKET_DESKTOP_CONTENT_FRAME_PROPS,
  MARKET_DESKTOP_TAB_BAR_CONTAINER_STYLE,
} from '../../marketDesktopLayoutConstants';
import {
  MARKET_HIGHLIGHT_DESKTOP_HEADER_HEIGHT,
  MarketHighlightStrip,
} from '../../MarketHighlights/MarketHighlightStrip';
import { useMarketHighlights } from '../../MarketHighlights/useMarketHighlights';
import { MarketTestIDs } from '../../testIDs';
import { markMarketPerf } from '../../utils/marketPerf';
import { useMarketRenderCommitProbe } from '../../utils/marketReactPerf';
import { CompactNetworkSelector } from '../components/CompactNetworkSelector';
import { MarketBannerList } from '../components/MarketBanner';
import { MarketBannerLayout } from '../components/MarketBanner/MarketBannerList';
import {
  MarketDesktopStockTableLoadingFallback,
  MarketDesktopTableLoadingFallback,
} from '../components/MarketTokenList/MarketListLoadingFallback';
import { MarketNormalTokenList } from '../components/MarketTokenList/MarketNormalTokenList';
import { MarketTopCoinsList } from '../components/MarketTopCoinsList/MarketTopCoinsList';
import { TimeRangeDropdown } from '../components/TimeRangeDropdown';
import {
  COMPACT_SPOT_HIDDEN_DESKTOP_COLUMNS,
  getMarketCategoryTooltipId,
  isMarketStockCategoryById,
  isTrendingStyleSpotCategory,
  shouldHideSpotExtendedStats,
  shouldShowSpotNetworkSelector,
} from '../utils';

import { DesktopStickyHeaderContext } from './DesktopStickyHeaderContext';
import { useMarketTabsLogic, useSyncedMarketTab } from './hooks';
import { useMarketSubCategorySelection } from './useMarketSubCategorySelection';

import type { IDesktopLayoutProps } from './DesktopLayout.types';
import type { IMarketCategoryItem } from '../types';

const EMPTY_MARKET_STOCK_CATEGORIES: IMarketCategoryItem[] = [];
const EMPTY_MARKET_TOP_COINS_CATEGORIES: IMarketCategoryItem[] = [];

const LazyMarketWatchlistTokenList = lazy(async () => {
  const { MarketWatchlistTokenList } =
    await import('../components/MarketTokenList/MarketWatchlistTokenList');
  return { default: MarketWatchlistTokenList };
});

const LazyMarketPerpsTokenList = lazy(async () => {
  const { MarketPerpsTokenList } =
    await import('../components/MarketPerpsList');
  return { default: MarketPerpsTokenList };
});

const LazyMarketStockList = lazy(async () => {
  const { MarketStockList } =
    await import('../components/MarketStockList/MarketStockList');
  return { default: MarketStockList };
});

const useIsFirstFocus = () => {
  const isFirstFocusRef = useRef(false);
  const [isFirstFocus, setIsFirstFocus] = useState(platformEnv.isWeb);
  const isFocused = useRouteIsFocused();
  useEffect(() => {
    if (platformEnv.isWeb) {
      return;
    }
    if (isFirstFocusRef.current) {
      return;
    }
    if (isFocused) {
      isFirstFocusRef.current = true;
      setIsFirstFocus(true);
    }
  }, [isFocused]);
  return isFirstFocus;
};

export function DesktopLayout({
  isLayoutActive,
  filterBarProps,
  selectedNetworkId,
  onTabChange,
}: IDesktopLayoutProps) {
  markMarketPerf('market-home-desktop-layout-render', { selectedNetworkId });
  useMarketRenderCommitProbe('MarketHome.DesktopLayout', {
    selectedNetworkId,
  });
  const intl = useIntl();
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

  const isFocused = useIsFirstFocus();
  const isRouteFocused = useIsFocused();
  const bannerHeaderRef = useRef<IElement | null>(null);
  const stickyHeaderRef = useRef<IElement | null>(null);

  const { items: highlights, isLoading: isHighlightsLoading } =
    useMarketHighlights();
  const highlight = highlights?.[0];
  const hasHighlightSlot =
    Boolean(highlight) || (!highlights && isHighlightsLoading !== false);
  const renderBannerContent = useCallback(
    () => (
      <YStack {...MARKET_DESKTOP_CONTENT_FRAME_PROPS}>
        {hasHighlightSlot ? (
          <YStack
            testID="market-highlights-slot"
            h={MARKET_HIGHLIGHT_DESKTOP_HEADER_HEIGHT}
            flexShrink={0}
          >
            <MarketHighlightStrip
              highlight={highlight}
              highlights={highlights}
              compact={false}
            />
          </YStack>
        ) : null}
        <MarketBannerList compactTopSpacing={hasHighlightSlot} />
      </YStack>
    ),
    [hasHighlightSlot, highlight, highlights],
  );
  const containerProps = useMemo(
    () => ({
      renderHeader: () => (
        <YStack ref={bannerHeaderRef} bg="$bgApp" pointerEvents="box-none">
          {renderBannerContent()}
        </YStack>
      ),
    }),
    [renderBannerContent],
  );

  // Portal target for sticky column headers.
  // List components use createPortal to render their headers into this element.
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const portalRefCallback = useCallback((el: HTMLDivElement | null) => {
    setPortalTarget(el);
  }, []);

  const { activeTabName, setActiveTabName, tabsRef } =
    useSyncedMarketTab(selectedTabName);
  const [stockDataCategoryMap, setStockDataCategoryMap] = useState<
    Record<string, boolean>
  >({});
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

  // Mount each sub-tab's heavy list only after the tab has been activated
  // once. The initial activeTabName comes in synchronously from
  // useSyncedMarketTab so the user's landing tab still mounts in the first
  // commit; the other two stay as empty placeholders until first press.
  const everActiveTabsRef = useRef<Set<string>>(new Set([activeTabName]));
  const [, bumpEverActive] = useState(0);
  const ensureTabActivated = useCallback((tabName: string) => {
    if (!everActiveTabsRef.current.has(tabName)) {
      everActiveTabsRef.current.add(tabName);
      bumpEverActive((version) => version + 1);
    }
  }, []);
  useEffect(() => {
    ensureTabActivated(activeTabName);
  }, [activeTabName, ensureTabActivated]);
  const hasActivated = (name: string) => everActiveTabsRef.current.has(name);

  // Ref so renderTabBar can update activeTabName immediately on press
  // without recreating the pager callback.
  const setActiveTabNameRef = useRef(setActiveTabName);
  setActiveTabNameRef.current = setActiveTabName;
  const handleTabChangeRef = useRef(handleTabChange);
  handleTabChangeRef.current = handleTabChange;

  // Use refs for filterBarProps and activeTabName to keep renderTabBar stable
  const filterBarPropsRef = useRef(filterBarProps);
  filterBarPropsRef.current = filterBarProps;

  const activeTabNameRef = useRef(activeTabName);
  activeTabNameRef.current = activeTabName;

  const stockDataCategoryMapRef = useRef(stockDataCategoryMap);
  stockDataCategoryMapRef.current = stockDataCategoryMap;

  // Keyed by tab name because that is all TabBar hands back to `renderItem`.
  const tabTooltips = useMemo(() => {
    const tooltips: Record<string, string> = {};
    for (const item of spotTabItems) {
      const category = filterBarProps.categories?.find(
        (each) => each.id === item.categoryId,
      );
      const tooltipId = category
        ? getMarketCategoryTooltipId(category)
        : undefined;
      if (tooltipId) {
        tooltips[item.tabName] = intl.formatMessage({ id: tooltipId });
      }
    }
    return tooltips;
  }, [filterBarProps.categories, intl, spotTabItems]);
  const tabTooltipsRef = useRef(tabTooltips);
  tabTooltipsRef.current = tabTooltips;

  // Read through a ref so the callback stays stable: TabBar takes it as a
  // prop, and a new identity each render would remount every tab item.
  const renderTabBarItem = useCallback((itemProps: ITabBarItemProps) => {
    const tooltip = tabTooltipsRef.current[itemProps.name];
    const tabItem = <TabBarItem {...itemProps} />;
    if (!tooltip) {
      return tabItem;
    }
    return (
      <Tooltip
        placement="top"
        // Interactive mode for its hover-intent delay, not for interactive content.
        hovering
        renderTrigger={tabItem}
        renderContent={<SizableText size="$bodySm">{tooltip}</SizableText>}
      />
    );
  }, []);

  const renderTabBar = useCallback(
    (tabBarProps: IAppPagerTabBarProps) => {
      const handleTabPress = (name: string) => {
        // Update immediately on press so the portal clears before the
        // tab-switch animation completes (onTabChange fires after animation).
        ensureTabActivated(name);
        setActiveTabNameRef.current(name);
        handleTabChangeRef.current(name);
        // Switch instantly on click; the slide reads as a glitch on desktop.
        // Swipe gestures still animate through the pager itself.
        tabBarProps.onTabPress?.(name, false);
      };
      const currentFilterBarProps = filterBarPropsRef.current;
      const currentActiveTabName = activeTabNameRef.current;
      const currentSpotCategoryId =
        getSpotCategoryIdByTabName(currentActiveTabName);
      const currentSpotCategoryHasStockData = Boolean(
        currentSpotCategoryId &&
        (isMarketStockCategoryById(
          currentFilterBarProps.categories,
          currentSpotCategoryId,
        ) ||
          stockDataCategoryMapRef.current[currentSpotCategoryId]),
      );
      const showSpotControls = Boolean(
        currentSpotCategoryId &&
        currentSpotCategoryId !== MARKET_TOP_COINS_CATEGORY_ID &&
        !currentSpotCategoryHasStockData,
      );
      const showNetworkSelector = shouldShowSpotNetworkSelector(
        currentSpotCategoryId,
      );
      // Wrap TabBar + portal target in a single sticky container.
      // Override TabBar's own sticky with position: relative so
      // the outer wrapper controls stickiness for both.
      return (
        <YStack
          ref={stickyHeaderRef}
          bg="$bgApp"
          position={'sticky' as any}
          top={0}
          zIndex={10}
        >
          <XStack
            {...MARKET_DESKTOP_CONTENT_FRAME_PROPS}
            alignItems="center"
            // Controls follow the last tab instead of pinning to the right, set
            // apart by the design's 32px gap between the tabs and their controls
            // (tabs themselves sit 20px apart).
            gap="$8"
            testID={MarketTestIDs.marketTabs}
          >
            <XStack flexShrink={1} minWidth={0}>
              <TabBar
                {...tabBarProps}
                onTabPress={handleTabPress}
                divider={false}
                // The design marks the active tab by weight alone — no
                // underline — so the label steps up to `$headingMd` while the
                // inactive ones stay on the bar's `$bodyLgMedium`.
                hideActiveIndicator
                focusedTextSize="$headingMd"
                renderItem={renderTabBarItem}
                containerStyle={MARKET_DESKTOP_TAB_BAR_CONTAINER_STYLE}
              />
            </XStack>
            {/* Keep controls mounted so network data remains ready across tabs. */}
            <XStack
              display={showSpotControls ? 'flex' : 'none'}
              gap="$3"
              alignItems="center"
              flexShrink={0}
            >
              <TimeRangeDropdown
                value={currentFilterBarProps.timeRange}
                onChange={currentFilterBarProps.onTimeRangeChange}
              />
              <XStack display={showNetworkSelector ? 'flex' : 'none'}>
                <CompactNetworkSelector
                  selectedNetworkId={currentFilterBarProps.selectedNetworkId}
                  onNetworkIdChange={currentFilterBarProps.onNetworkIdChange}
                />
              </XStack>
            </XStack>
          </XStack>
          {/* No padding of its own: each list portals a toolbar band that
              already carries the design's spacing above the header. */}
          <div
            ref={portalRefCallback}
            data-testid="market-sticky-header-portal"
          />
        </YStack>
      );
    },
    [
      ensureTabActivated,
      getSpotCategoryIdByTabName,
      portalRefCallback,
      renderTabBarItem,
    ],
  );

  const onTabChangeHandler = useCallback(
    ({ tabName }: { tabName: string }) => {
      // The web container emits this callback after the press. A newer press
      // or an unmount must not let an old callback overwrite the saved tab.
      if (tabsRef.current?.getFocusedTab() !== tabName) {
        return;
      }
      ensureTabActivated(tabName);
      setActiveTabName(tabName);
      handleTabChangeRef.current(tabName);
    },
    [ensureTabActivated, setActiveTabName, tabsRef],
  );

  const listContainerProps = useMemo(() => {
    if (platformEnv.isWebDappMode) {
      return { paddingBottom: 100 };
    }
    if (platformEnv.isDesktop) {
      return { paddingBottom: 50 };
    }
    return { paddingBottom: 0 };
  }, []);

  const getHiddenSpotDesktopColumns = useCallback(
    (categoryId: string) =>
      shouldHideSpotExtendedStats(categoryId)
        ? COMPACT_SPOT_HIDDEN_DESKTOP_COLUMNS
        : undefined,
    [],
  );

  const stickyHeaderCtx = useMemo(
    () => ({ portalTarget, activeTabName }),
    [portalTarget, activeTabName],
  );

  if (!isFocused) {
    markMarketPerf('market-home-desktop-layout-focus-gated');
    return null;
  }

  const pages: IAppPagerPage[] = [
    ...(showWatchlistTab
      ? [
          {
            key: 'watchlist',
            name: watchlistTabName,
            children: (
              <YStack {...MARKET_DESKTOP_CONTENT_FRAME_PROPS} px="$3" flex={1}>
                {hasActivated(watchlistTabName) ? (
                  <Suspense fallback={<MarketDesktopTableLoadingFallback />}>
                    <LazyMarketWatchlistTokenList
                      tabIntegrated
                      tabName={watchlistTabName}
                      listContainerProps={listContainerProps}
                      enableWebSocket={
                        isRouteFocused && activeTabName === watchlistTabName
                      }
                      centerDesktopPortalContent
                    />
                  </Suspense>
                ) : null}
              </YStack>
            ),
          },
        ]
      : []),
    ...spotTabItems.map((item) => {
      const isStockCategory = isMarketStockCategoryById(
        filterBarProps.categories,
        item.categoryId,
      );
      let tabContent = null;
      if (hasActivated(item.tabName)) {
        if (isStockCategory) {
          tabContent = (
            <Suspense
              fallback={
                <MarketDesktopStockTableLoadingFallback
                  showToolbarChips={stockCategories.length > 0}
                />
              }
            >
              <LazyMarketStockList
                categories={stockCategories}
                selectedCategoryId={selectedStockCategoryId}
                onSelectCategory={setSelectedStockCategoryId}
                tabIntegrated
                tabName={item.tabName}
                listContainerProps={listContainerProps}
              />
            </Suspense>
          );
        } else if (item.categoryId === MARKET_TOP_COINS_CATEGORY_ID) {
          tabContent = (
            <MarketTopCoinsList
              categories={topCoinsCategories}
              selectedCategoryId={selectedTopCoinsCategoryId}
              onSelectCategory={setSelectedTopCoinsCategoryId}
              tabIntegrated
              tabName={item.tabName}
              listContainerProps={listContainerProps}
            />
          );
        } else {
          const usesTrendingStyle = isTrendingStyleSpotCategory(
            item.categoryId,
          );
          tabContent = (
            <MarketNormalTokenList
              networkId={selectedNetworkId}
              selectedCategory={item.categoryId}
              timeRange={filterBarProps.timeRange}
              tabIntegrated
              tabName={item.tabName}
              listContainerProps={listContainerProps}
              hiddenDesktopColumns={getHiddenSpotDesktopColumns(
                item.categoryId,
              )}
              onStockDataChange={handleStockDataChange}
              enableWebSocket={isRouteFocused && activeTabName === item.tabName}
              centerDesktopPortalContent
              desktopColumnVariant={usesTrendingStyle ? 'trending' : 'default'}
              useApiDefaultSort={usesTrendingStyle}
            />
          );
        }
      }
      return {
        key: item.categoryId,
        name: item.tabName,
        children: (
          <YStack
            // The stock list owns its own centered frame (it has to keep the
            // horizontal scroller full-bleed), so it opts out of this one.
            {...(isStockCategory
              ? { width: '100%' as const }
              : MARKET_DESKTOP_CONTENT_FRAME_PROPS)}
            px={isStockCategory ? '$0' : '$3'}
            flex={1}
          >
            {tabContent}
          </YStack>
        ),
      };
    }),
    ...(showPerpsTab
      ? [
          {
            key: 'perps',
            name: perpsTabName,
            children: (
              <YStack {...MARKET_DESKTOP_CONTENT_FRAME_PROPS} px="$3" flex={1}>
                {hasActivated(perpsTabName) ? (
                  <Suspense fallback={null}>
                    <LazyMarketPerpsTokenList
                      tabIntegrated
                      tabName={perpsTabName}
                      listContainerProps={listContainerProps}
                    />
                  </Suspense>
                ) : null}
              </YStack>
            ),
          },
        ]
      : []),
  ];

  return (
    <DesktopStickyHeaderContext.Provider value={stickyHeaderCtx}>
      <MarketBannerLayout
        headerRef={bannerHeaderRef}
        stickyHeaderRef={stickyHeaderRef}
        active={isLayoutActive}
      >
        <AppPager
          ref={tabsRef}
          renderTabBar={renderTabBar}
          initialTabName={selectedTabName}
          isRouteFocused={isLayoutActive}
          onTabChange={onTabChangeHandler}
          {...containerProps}
          pages={pages}
        />
      </MarketBannerLayout>
    </DesktopStickyHeaderContext.Provider>
  );
}
