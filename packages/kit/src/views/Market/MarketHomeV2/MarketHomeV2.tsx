import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import {
  DelayedFreeze,
  GlassButtonCapsule,
  Page,
  XStack,
  YStack,
  isLiquidGlassAvailable,
  useMedia,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { IAppPagerRef } from '@onekeyhq/kit/src/components/AppPager/types';
import {
  getRootRoutersLength,
  useRouteIsFocused,
} from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  EJotaiContextStoreNames,
  useMarketSelectedTabAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IMarketCategoryToSelectResult } from '@onekeyhq/shared/src/logger/scopes/market/scenes/navigation';
import { useWindowControlsLeadingOffset } from '@onekeyhq/shared/src/modules/WindowControlsInsets';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { LazyPageContainer } from '../../../components/LazyPageContainer';
import { TabletHomeContainer } from '../../../components/TabletHomeContainer';
import { TabPageHeader } from '../../../components/TabPageHeader';
import {
  HEADER_SEARCH_BAR_HEIGHT,
  getFoldableIPhoneHeaderTop,
} from '../../../components/TabPageHeader/headerLayout';
import { LegacyUniversalSearchInput } from '../../../components/TabPageHeader/LegacyUniversalSearchInput';
import { useWatchListV2Actions } from '../../../states/jotai/contexts/marketV2';
import { useMarketBasicConfig } from '../hooks';
import { resolveMarketHomeNetworkSelection } from '../hooks/marketNetworkUtils';
import {
  useMarketHomePageEnterAnalytics,
  useMarketHomeViewAnalytics,
} from '../hooks/useMarketEnterAnalytics';
import {
  MARKET_HIGHLIGHT_CAPSULE_HEIGHT,
  MarketHighlightStrip,
} from '../MarketHighlights/MarketHighlightStrip';
import { MarketWatchListProviderMirrorV2 } from '../MarketWatchListProviderMirrorV2';
import { MarketTestIDs } from '../testIDs';
import { preloadMarketHomeTokenListSeed } from '../utils/marketHomeTokenListSeed';
import { markMarketPerf } from '../utils/marketPerf';
import { useMarketRenderCommitProbe } from '../utils/marketReactPerf';

import {
  MarketBannerProvider,
  useMarketBannerState,
} from './components/MarketBanner/MarketBannerList';
import { MarketHomeLoadingFallback } from './components/MarketHomeLoadingFallback';
import { useNetworkAnalytics, useTabAnalytics } from './hooks';
import { useMarketHomeSelection } from './hooks/useMarketHomeSelection';
import { DesktopLayout } from './layouts/DesktopLayout';
import { shouldRestoreSpotCategoryFromAtom } from './layouts/marketTabSelectionGuards';
import { MobileLayout } from './layouts/MobileLayout';
import { MARKET_MOBILE_SEARCH_HEADER_HEIGHT } from './layouts/mobileLayoutUtils';
import {
  ensureMarketTopCoinsCategory,
  getMarketHomeFallbackSpotCategories,
  isMarketStockCategory,
} from './utils';

import type { ILiquidityFilter, IMarketCategoryItem } from './types';

markMarketPerf('market-home-module-eval');
preloadMarketHomeTokenListSeed();

function useRefreshWatchListV2OnFocus(isFocused: boolean) {
  const actions = useWatchListV2Actions();

  useEffect(() => {
    if (isFocused) {
      void actions.current.refreshWatchListV2();
    }
  }, [actions, isFocused]);
}

const useMarketHomeLayoutProps = () => {
  markMarketPerf('market-home-layout-props-render');
  const intl = useIntl();
  const { md } = useMedia();

  // Load market basic config using the new hook
  const {
    formattedMinLiquidity,
    spotCategories: apiSpotCategories,
    stockCategories: apiStockCategories,
    assetCategories: apiAssetCategories,
    networkList,
    isLoading: isMarketBasicConfigLoading,
  } = useMarketBasicConfig();
  const [savedNetworkId, setSelectedNetworkId] = useMarketHomeSelection(
    'selectedNetworkId',
    getNetworkIdsMap().onekeyall,
  );
  const selectedNetworkId = resolveMarketHomeNetworkSelection({
    selectedNetworkId: savedNetworkId,
    networkList,
    isConfigLoading: isMarketBasicConfigLoading,
  });
  useEffect(() => {
    if (savedNetworkId !== selectedNetworkId) {
      setSelectedNetworkId(selectedNetworkId);
    }
  }, [savedNetworkId, selectedNetworkId, setSelectedNetworkId]);
  const [
    { tab: selectedMarketTab, selectedSpotCategory, spotCategoryToSelect },
    setMarketSelectedTab,
  ] = useMarketSelectedTabAtom();

  // Track market entry analytics
  useMarketHomePageEnterAnalytics();

  // Market analytics hooks
  const { handleTabChange } = useTabAnalytics();
  const { handleNetworkChange } = useNetworkAnalytics(selectedNetworkId);

  const [liquidityFilter, setLiquidityFilter] = useState<ILiquidityFilter>({
    min: '5K',
  });

  // Update liquidityFilter when config loads
  useEffect(() => {
    if (formattedMinLiquidity && liquidityFilter.min === '5K') {
      setLiquidityFilter({ min: formattedMinLiquidity });
    }
  }, [formattedMinLiquidity, liquidityFilter.min]);
  const [timeRange, setTimeRange] = useMarketHomeSelection('timeRange', '1h');

  const [selectedCategory, setSelectedCategory] = useState(
    selectedSpotCategory || 'trending',
  );
  // The category most recently applied by an explicit intent (user tap or
  // deep link). The bg-synced atom echoes writes back asynchronously, so this
  // ref is the freshest truth; the atom may lag behind it.
  const pendingSpotCategoryRef = useRef<string | undefined>(undefined);
  const applySelectedCategory = useCallback((categoryId: string) => {
    pendingSpotCategoryRef.current = categoryId;
    setSelectedCategory(categoryId);
  }, []);

  const categories: IMarketCategoryItem[] = useMemo(() => {
    if (apiSpotCategories.length > 0) {
      const mappedCategories = apiSpotCategories.map((c) => {
        const category = {
          id: c.type,
          name: c.name,
        };

        return {
          ...category,
          isStockCategory: isMarketStockCategory(category),
        };
      });

      return ensureMarketTopCoinsCategory(
        mappedCategories,
        intl.formatMessage({ id: ETranslations.market_top_coins }),
      );
    }

    // Fallback before API responds: keep Stocks / Robinhood tab identities so
    // their list components still mount under a weak or offline config fetch.
    return ensureMarketTopCoinsCategory(
      getMarketHomeFallbackSpotCategories((descriptor) =>
        intl.formatMessage(descriptor),
      ),
      intl.formatMessage({ id: ETranslations.market_top_coins }),
    );
  }, [apiSpotCategories, intl]);

  const stockCategories: IMarketCategoryItem[] = useMemo(
    () =>
      apiStockCategories.map((category) => ({
        id: category.category,
        name: category.name,
      })),
    [apiStockCategories],
  );

  const topCoinsCategories: IMarketCategoryItem[] = useMemo(
    () =>
      apiAssetCategories.map((category) => ({
        id: category.category,
        name: category.name,
      })),
    [apiAssetCategories],
  );

  const spotCategoryToRestore = spotCategoryToSelect ?? selectedSpotCategory;
  const shouldWaitForSpotCategoryReady = Boolean(
    selectedMarketTab === 'trending' &&
    spotCategoryToRestore &&
    spotCategoryToRestore !== 'trending' &&
    isMarketBasicConfigLoading !== false &&
    !apiSpotCategories.some((item) => item.type === spotCategoryToRestore),
  );

  useEffect(() => {
    if (!selectedSpotCategory || spotCategoryToSelect) {
      return;
    }

    // The atom echoes UI writes back after a bg round-trip; until it carries
    // the latest locally-applied category, restoring from it would revert the
    // user's selection and make the pager jump back (OK-57367).
    if (
      !shouldRestoreSpotCategoryFromAtom({
        pendingSpotCategoryId: pendingSpotCategoryRef.current,
        atomSpotCategoryId: selectedSpotCategory,
      })
    ) {
      return;
    }

    const hasSelectedCategory = categories.some(
      (item) => item.id === selectedSpotCategory,
    );
    if (hasSelectedCategory) {
      if (selectedCategory !== selectedSpotCategory) {
        applySelectedCategory(selectedSpotCategory);
      }
      return;
    }

    if (isMarketBasicConfigLoading === false) {
      const nextSelectedCategory = categories[0]?.id ?? 'trending';
      defaultLogger.market.navigation.marketHomeResetSpotCategory({
        categoryId: selectedSpotCategory,
        nextCategoryId: nextSelectedCategory,
        categoryCount: categories.length,
      });
      if (selectedCategory !== nextSelectedCategory) {
        applySelectedCategory(nextSelectedCategory);
      }
      setMarketSelectedTab((prev) => {
        if (prev.selectedSpotCategory !== selectedSpotCategory) {
          return prev;
        }
        return {
          ...prev,
          selectedSpotCategory: undefined,
        };
      });
    }
  }, [
    applySelectedCategory,
    categories,
    isMarketBasicConfigLoading,
    selectedCategory,
    selectedSpotCategory,
    setMarketSelectedTab,
    spotCategoryToSelect,
  ]);

  useEffect(() => {
    if (!spotCategoryToSelect) {
      return;
    }

    const logResult = (result: IMarketCategoryToSelectResult) => {
      defaultLogger.market.navigation.marketHomeApplySpotCategory({
        categoryId: spotCategoryToSelect,
        result,
        categoryCount: categories.length,
      });
    };
    const hasTargetCategory = categories.some(
      (item) => item.id === spotCategoryToSelect,
    );
    if (!hasTargetCategory) {
      if (isMarketBasicConfigLoading !== false) {
        logResult('waitingForConfig');
        return;
      }

      logResult('unknownCategory');
      setMarketSelectedTab((prev) => ({
        ...prev,
        selectedSpotCategory:
          prev.selectedSpotCategory === spotCategoryToSelect
            ? undefined
            : prev.selectedSpotCategory,
        spotCategoryToSelect: undefined,
      }));
      return;
    }

    logResult('applied');
    applySelectedCategory(spotCategoryToSelect);
    setMarketSelectedTab((prev) => ({
      ...prev,
      tab: 'trending',
      selectedSpotCategory: spotCategoryToSelect,
      spotCategoryToSelect: undefined,
    }));
  }, [
    applySelectedCategory,
    categories,
    isMarketBasicConfigLoading,
    setMarketSelectedTab,
    spotCategoryToSelect,
  ]);

  const handleNetworkIdChange = useCallback(
    (networkId: string) => {
      handleNetworkChange(networkId, setSelectedNetworkId);
    },
    [handleNetworkChange, setSelectedNetworkId],
  );

  const layoutProps = useMemo(
    () => ({
      filterBarProps: {
        selectedNetworkId,
        timeRange,
        liquidityFilter,
        onNetworkIdChange: handleNetworkIdChange,
        onTimeRangeChange: setTimeRange,
        onLiquidityFilterChange: setLiquidityFilter,
        selectedCategory,
        categories,
        stockCategories,
        topCoinsCategories,
        isCategoryConfigLoading: isMarketBasicConfigLoading,
        onCategoryChange: applySelectedCategory,
      },
      selectedNetworkId,
      liquidityFilter,
      onTabChange: handleTabChange,
    }),
    [
      selectedNetworkId,
      timeRange,
      setTimeRange,
      liquidityFilter,
      handleNetworkIdChange,
      handleTabChange,
      selectedCategory,
      categories,
      stockCategories,
      topCoinsCategories,
      isMarketBasicConfigLoading,
      applySelectedCategory,
    ],
  );

  return useMemo(
    () => ({
      md,
      layoutProps,
      shouldWaitForSpotCategoryReady,
    }),
    [md, layoutProps, shouldWaitForSpotCategoryReady],
  );
};

function MarketHomeSearchInput() {
  return (
    <LegacyUniversalSearchInput
      size="medium"
      initialTab="market"
      tabRoute={ETabRoutes.Market}
      containerProps={{
        width: '100%',
        $gtLg: undefined,
      }}
    />
  );
}

// The top of the mobile layout's collapsible header, so the search row scrolls
// away together with the banners. Hoisted to keep the memoized layout's props
// stable.
const collapsibleSearchHeader = (
  <YStack
    bg="$bgApp"
    height={MARKET_MOBILE_SEARCH_HEADER_HEIGHT}
    px="$5"
    width="100%"
  >
    <MarketHomeSearchInput />
  </YStack>
);

// The icon button is 36; the glass capsule adds its 4 inset on each side.
const MARKET_HOME_SEARCH_BUTTON_BOX = MARKET_HIGHLIGHT_CAPSULE_HEIGHT - 8;

// Search as a round button that ends the highlight row: in Liquid Glass on
// iOS 26, on a plain pill elsewhere.
function MarketHomeSearchButton() {
  const search = (
    <XStack
      w={MARKET_HOME_SEARCH_BUTTON_BOX}
      h={MARKET_HOME_SEARCH_BUTTON_BOX}
      alignItems="center"
      justifyContent="center"
    >
      <LegacyUniversalSearchInput
        size="small"
        initialTab="market"
        tabRoute={ETabRoutes.Market}
      />
    </XStack>
  );
  if (isLiquidGlassAvailable()) {
    return <GlassButtonCapsule circular>{search}</GlassButtonCapsule>;
  }
  return (
    <XStack
      w={MARKET_HIGHLIGHT_CAPSULE_HEIGHT}
      h={MARKET_HIGHLIGHT_CAPSULE_HEIGHT}
      alignItems="center"
      justifyContent="center"
      bg="$bgStrong"
      borderRadius="$full"
    >
      {search}
    </XStack>
  );
}

// Hoisted like the search row above.
const collapsibleSearchButton = <MarketHomeSearchButton />;

function MarketHomeLayoutContent({
  isLayoutActive,
  searchHeader,
  searchButton,
}: {
  isLayoutActive: boolean;
  searchHeader?: ReactNode;
  searchButton?: ReactNode;
}) {
  const { isLoading: isBannerPending } = useMarketBannerState();
  markMarketPerf('market-home-base-layout-render');
  useMarketRenderCommitProbe('MarketHome.BaseLayout');
  const { md, layoutProps, shouldWaitForSpotCategoryReady } =
    useMarketHomeLayoutProps();
  const isFocused = useRouteIsFocused();
  useRefreshWatchListV2OnFocus(isFocused);

  if (
    shouldWaitForSpotCategoryReady ||
    (platformEnv.isNative && isBannerPending)
  ) {
    return (
      <LazyPageContainer eager={platformEnv.isWeb}>
        {md || platformEnv.isNative ? (
          <YStack flex={1}>
            {searchButton ? (
              // The highlights load with the layout; until then the row keeps
              // its place with the capsule's loading state.
              <MarketHighlightStrip
                highlight={undefined}
                highlights={undefined}
                compact
                capsule
                trailingAction={searchButton}
              />
            ) : (
              searchHeader
            )}
            <MarketHomeLoadingFallback />
          </YStack>
        ) : null}
      </LazyPageContainer>
    );
  }

  return (
    <LazyPageContainer eager={platformEnv.isWeb}>
      {md || platformEnv.isNative ? (
        <MobileLayout
          {...layoutProps}
          isFocused={isFocused}
          searchHeader={searchHeader}
          searchButton={searchButton}
        />
      ) : (
        <DesktopLayout {...layoutProps} isLayoutActive={isLayoutActive} />
      )}
    </LazyPageContainer>
  );
}

function BaseMarketHomeLayout({
  freeze,
  searchHeader,
  searchButton,
}: {
  freeze: boolean;
  searchHeader?: ReactNode;
  searchButton?: ReactNode;
}) {
  const content = (
    <MarketHomeLayoutContent
      isLayoutActive={!freeze}
      searchHeader={searchHeader}
      searchButton={searchButton}
    />
  );
  if (!platformEnv.isDesktop) {
    return (
      <DelayedFreeze freeze={freeze}>
        <MarketBannerProvider>{content}</MarketBannerProvider>
      </DelayedFreeze>
    );
  }
  // Keep only the small header data owner active during tab preloading.
  return (
    <MarketBannerProvider>
      <DelayedFreeze freeze={freeze}>{content}</DelayedFreeze>
    </MarketBannerProvider>
  );
}

function BaseMarketHome() {
  const isFocused = useRouteIsFocused();
  useMarketHomeViewAnalytics(isFocused);
  const rootRoutersLength = getRootRoutersLength();
  const focusedRootRoutersLengthRef = useRef(rootRoutersLength);
  const ownsModalBackgroundRef = useRef(isFocused);
  if (isFocused) {
    ownsModalBackgroundRef.current = true;
    focusedRootRoutersLengthRef.current = rootRoutersLength;
  } else if (rootRoutersLength <= focusedRootRoutersLengthRef.current) {
    ownsModalBackgroundRef.current = false;
  }
  // Root modals blur Market while its content remains visible underneath.
  const isCoveredByModal =
    ownsModalBackgroundRef.current &&
    rootRoutersLength > focusedRootRoutersLengthRef.current;
  const { top } = useSafeAreaInsets();
  // The search row sits beside the iPadOS window controls.
  // The row already keeps 20pt ($5 / $pagePadding) from the window edge.
  const windowControlsOffset = useWindowControlsLeadingOffset(20);
  // Beside the window controls the search row stays pinned: once it scrolled
  // away, the sticky tab bar would slide under the controls.
  const isSearchPinned = windowControlsOffset > 0;
  // Search rides in the collapsible header on native. On the other platforms
  // only their small-screen layout uses it, and only where the page header
  // has no search entry of its own: the web dapp header has one.
  const collapsesSearch = platformEnv.isNative
    ? !isSearchPinned
    : !platformEnv.isWebDappMode;
  let searchTop = top;
  if (platformEnv.isNativeAndroid) {
    searchTop = top + 5;
  }
  if (!top) {
    searchTop =
      getFoldableIPhoneHeaderTop(HEADER_SEARCH_BAR_HEIGHT) || searchTop;
  }

  return (
    <Page fullPage={platformEnv.isNative}>
      {platformEnv.isNative ? (
        <>
          <Page.Header headerShown={false} />
          {isSearchPinned ? (
            <YStack bg="$bgApp" pt={searchTop} pb="$2" px="$5" width="100%">
              <YStack pl={windowControlsOffset}>
                <MarketHomeSearchInput />
              </YStack>
            </YStack>
          ) : (
            // Only the gap above the search row stays fixed; the row itself
            // is the top of the collapsible header below.
            <YStack bg="$bgApp" height={searchTop} width="100%" />
          )}
        </>
      ) : (
        <TabPageHeader
          sceneName={EAccountSelectorSceneName.home}
          tabRoute={ETabRoutes.Market}
        />
      )}
      <Page.Body testID={MarketTestIDs.marketPage}>
        <BaseMarketHomeLayout
          freeze={!platformEnv.isNative && !isFocused && !isCoveredByModal}
          searchHeader={collapsesSearch ? collapsibleSearchHeader : undefined}
          searchButton={collapsesSearch ? collapsibleSearchButton : undefined}
        />
      </Page.Body>
    </Page>
  );
}

export function MarketHomeV2() {
  markMarketPerf('market-home-render');
  useMarketRenderCommitProbe('MarketHomeV2');
  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('MarketHomeV2 render');
  }
  return (
    <TabletHomeContainer>
      <AccountSelectorProviderMirror
        config={{
          sceneName: EAccountSelectorSceneName.home,
          sceneUrl: '',
        }}
        enabledNum={[0]}
        waitForStorageReady={!platformEnv.isWeb}
      >
        <MarketWatchListProviderMirrorV2
          storeName={EJotaiContextStoreNames.marketWatchListV2}
        >
          <BaseMarketHome />
        </MarketWatchListProviderMirrorV2>
      </AccountSelectorProviderMirror>
    </TabletHomeContainer>
  );
}

function BaseMarketHomeWithProvider({
  isFocused = true,
  tabsRef,
  nestedPager = false,
}: {
  isFocused?: boolean;
  tabsRef?: React.RefObject<IAppPagerRef | null>;
  nestedPager?: boolean;
}) {
  const { layoutProps, shouldWaitForSpotCategoryReady } =
    useMarketHomeLayoutProps();
  useRefreshWatchListV2OnFocus(isFocused);
  const { isLoading: isBannerPending } = useMarketBannerState();
  if (
    shouldWaitForSpotCategoryReady ||
    (platformEnv.isNative && isBannerPending)
  ) {
    return platformEnv.isNative ? (
      <YStack flex={1}>
        <MarketHomeLoadingFallback />
      </YStack>
    ) : null;
  }
  // In nested outer pagers (Discovery: Market/Earn/Browser), keep Market mounted
  // and let Freeze control inactive-page performance. Unmounting here causes
  // visible flashes when the outer pager finishes settling.
  if (!isFocused && !nestedPager) {
    return null;
  }
  return (
    <MobileLayout
      {...layoutProps}
      isFocused={isFocused}
      tabsRef={tabsRef}
      nestedPager={nestedPager}
    />
  );
}

export function MarketHomeWithProvider({
  isFocused = true,
  tabsRef,
  nestedPager = false,
}: {
  isFocused?: boolean;
  tabsRef?: React.RefObject<IAppPagerRef | null>;
  nestedPager?: boolean;
}) {
  return (
    <AccountSelectorProviderMirror
      config={{
        sceneName: EAccountSelectorSceneName.home,
        sceneUrl: '',
      }}
      enabledNum={[0]}
      waitForStorageReady={!platformEnv.isWeb}
    >
      <MarketWatchListProviderMirrorV2
        storeName={EJotaiContextStoreNames.marketWatchListV2}
      >
        <MarketBannerProvider>
          <BaseMarketHomeWithProvider
            isFocused={isFocused}
            tabsRef={tabsRef}
            nestedPager={nestedPager}
          />
        </MarketBannerProvider>
      </MarketWatchListProviderMirrorV2>
    </AccountSelectorProviderMirror>
  );
}
