import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import { NavigationContext, useRoute } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import {
  DelayedFreeze,
  Page,
  YStack,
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
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IMarketCategoryToSelectResult } from '@onekeyhq/shared/src/logger/scopes/market/scenes/navigation';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import type { IBootRecoveryFocusNavigation } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import { useWindowControlsLeadingOffset } from '@onekeyhq/shared/src/modules/WindowControlsInsets';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabMarketRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { LazyPageContainer } from '../../../components/LazyPageContainer';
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
  // Top Coins is available even when the API omits it from spotCategories.
  const shouldWaitForSpotCategoryReady = Boolean(
    selectedMarketTab === 'trending' &&
    spotCategoryToRestore &&
    spotCategoryToRestore !== 'trending' &&
    spotCategoryToRestore !== MARKET_TOP_COINS_CATEGORY_ID &&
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

function MarketHomeCollapsibleSearchHeader({
  bootRecoverySource,
  bootRecoveryEnabled,
  canReport,
  navigation,
}: {
  bootRecoverySource: string;
  bootRecoveryEnabled: boolean;
  canReport: boolean;
  navigation?: IBootRecoveryFocusNavigation;
}) {
  const handleBootRecoveryLayout = useIOSBootRecoveryMainUILayout({
    source: bootRecoverySource,
    enabled: bootRecoveryEnabled,
    canReport,
    navigation,
  });

  return (
    <YStack
      bg="$bgApp"
      height={MARKET_MOBILE_SEARCH_HEADER_HEIGHT}
      px="$5"
      width="100%"
      onLayout={handleBootRecoveryLayout}
    >
      <MarketHomeSearchInput />
    </YStack>
  );
}

function MarketHomeReadiness({
  source,
  canReport,
  navigation,
  children,
}: {
  source: string;
  canReport: boolean;
  navigation?: IBootRecoveryFocusNavigation;
  children: ReactNode;
}) {
  const handleBootRecoveryLayout = useIOSBootRecoveryMainUILayout({
    source,
    enabled: platformEnv.isNativeIOS,
    canReport,
    navigation,
  });

  return (
    <YStack flex={1} onLayout={handleBootRecoveryLayout}>
      {children}
    </YStack>
  );
}

function MarketHomeLayoutContent({
  isLayoutActive,
  searchHeader,
  bootRecoverySource,
  bootRecoveryNavigation,
  isMarketHomeVisible,
}: {
  isLayoutActive: boolean;
  searchHeader?: ReactNode;
  bootRecoverySource: string;
  bootRecoveryNavigation?: IBootRecoveryFocusNavigation;
  isMarketHomeVisible: boolean;
}) {
  const { isLoading: isBannerPending } = useMarketBannerState();
  markMarketPerf('market-home-base-layout-render');
  useMarketRenderCommitProbe('MarketHome.BaseLayout');
  const { md, layoutProps, shouldWaitForSpotCategoryReady } =
    useMarketHomeLayoutProps();
  const isFocused = useRouteIsFocused();
  useRefreshWatchListV2OnFocus(isFocused);
  const isLoading =
    shouldWaitForSpotCategoryReady || (platformEnv.isNative && isBannerPending);

  if (isLoading) {
    return (
      <LazyPageContainer eager={platformEnv.isWeb}>
        {md || platformEnv.isNative ? (
          <YStack flex={1}>
            {searchHeader}
            <MarketHomeLoadingFallback />
          </YStack>
        ) : null}
      </LazyPageContainer>
    );
  }

  const loadedContent =
    md || platformEnv.isNative ? (
      <MobileLayout
        {...layoutProps}
        isFocused={isFocused}
        searchHeader={searchHeader}
      />
    ) : (
      <DesktopLayout {...layoutProps} isLayoutActive={isLayoutActive} />
    );

  return (
    <LazyPageContainer eager={platformEnv.isWeb}>
      {platformEnv.isNativeIOS ? (
        <MarketHomeReadiness
          source={bootRecoverySource}
          canReport={isMarketHomeVisible}
          navigation={bootRecoveryNavigation}
        >
          {loadedContent}
        </MarketHomeReadiness>
      ) : (
        loadedContent
      )}
    </LazyPageContainer>
  );
}

function BaseMarketHomeLayout({
  freeze,
  searchHeader,
  bootRecoverySource,
  bootRecoveryNavigation,
  isMarketHomeVisible,
}: {
  freeze: boolean;
  searchHeader?: ReactNode;
  bootRecoverySource: string;
  bootRecoveryNavigation?: IBootRecoveryFocusNavigation;
  isMarketHomeVisible: boolean;
}) {
  const content = (
    <MarketHomeLayoutContent
      isLayoutActive={!freeze}
      searchHeader={searchHeader}
      bootRecoverySource={bootRecoverySource}
      bootRecoveryNavigation={bootRecoveryNavigation}
      isMarketHomeVisible={isMarketHomeVisible}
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

function BaseMarketHome({ isInTabLayout }: { isInTabLayout?: boolean }) {
  const navigation = useContext(NavigationContext) as
    | IBootRecoveryFocusNavigation
    | undefined;
  const isFocused = useRouteIsFocused();
  // In the tab layout this is also the list beside a detail, which is then
  // the focused route.
  const { name: routeName } = useRoute();
  useMarketHomeViewAnalytics(
    isFocused && (!isInTabLayout || routeName === ETabMarketRoutes.TabMarket),
  );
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
  let searchTop = top;
  if (platformEnv.isNativeAndroid) {
    searchTop = top + 5;
  }
  if (!top) {
    searchTop =
      getFoldableIPhoneHeaderTop(HEADER_SEARCH_BAR_HEIGHT) || searchTop;
  }

  const isMarketHomeVisible =
    isFocused && (!isInTabLayout || routeName === ETabMarketRoutes.TabMarket);
  // Report on behalf of the opted-out outer Page on phones, preserving
  // the native navigation handoff eligibility of BasicPage.
  const bootRecoverySource = isInTabLayout
    ? 'MarketHomeTabLayout'
    : 'BasicPage';
  const isMarketSearchActionable =
    Boolean(platformEnv.isNativeIOS) &&
    travelModeManager.getRuntimeEnvironmentSync().profile.kind !==
      'travel-mode';
  const handlePinnedSearchBootRecoveryLayout = useIOSBootRecoveryMainUILayout({
    source: bootRecoverySource,
    enabled: isSearchPinned && isMarketSearchActionable,
    canReport: isMarketHomeVisible,
    navigation,
  });
  const collapsibleSearchHeader = useMemo(
    () => (
      <MarketHomeCollapsibleSearchHeader
        bootRecoverySource={bootRecoverySource}
        bootRecoveryEnabled={isMarketSearchActionable}
        canReport={isMarketHomeVisible}
        navigation={navigation}
      />
    ),
    [
      bootRecoverySource,
      isMarketSearchActionable,
      isMarketHomeVisible,
      navigation,
    ],
  );

  const nativeSearchHeader = isSearchPinned ? (
    <YStack
      bg="$bgApp"
      pt={searchTop}
      pb="$2"
      px="$5"
      width="100%"
      onLayout={handlePinnedSearchBootRecoveryLayout}
    >
      <YStack pl={windowControlsOffset}>
        <MarketHomeSearchInput />
      </YStack>
    </YStack>
  ) : (
    // Only the gap above the search row stays fixed; the row itself
    // is the top of the collapsible header below.
    <YStack bg="$bgApp" height={searchTop} width="100%" />
  );
  const layout = (
    <BaseMarketHomeLayout
      freeze={!platformEnv.isNative && !isFocused && !isCoveredByModal}
      searchHeader={
        platformEnv.isNative && !isSearchPinned
          ? collapsibleSearchHeader
          : undefined
      }
      bootRecoverySource={bootRecoverySource}
      bootRecoveryNavigation={navigation}
      isMarketHomeVisible={isMarketHomeVisible}
    />
  );

  // Not a screen there, so it has no page or navigation header of its own.
  if (isInTabLayout) {
    return (
      <YStack flex={1} bg="$bgApp" testID={MarketTestIDs.marketPage}>
        {nativeSearchHeader}
        {layout}
      </YStack>
    );
  }
  return (
    <Page fullPage={platformEnv.isNative} reportIOSBootRecoveryReady={false}>
      {platformEnv.isNative ? (
        <>
          <Page.Header headerShown={false} />
          {nativeSearchHeader}
        </>
      ) : (
        <TabPageHeader
          sceneName={EAccountSelectorSceneName.home}
          tabRoute={ETabRoutes.Market}
        />
      )}
      <Page.Body testID={MarketTestIDs.marketPage}>{layout}</Page.Body>
    </Page>
  );
}

// On a tablet the Market tab's layout renders it below the tab's screens, so the
// same list stays when a detail opens beside it.
export function MarketHomeV2({ isInTabLayout }: { isInTabLayout?: boolean }) {
  markMarketPerf('market-home-render');
  useMarketRenderCommitProbe('MarketHomeV2');
  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('MarketHomeV2 render');
  }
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
        <BaseMarketHome isInTabLayout={isInTabLayout} />
      </MarketWatchListProviderMirrorV2>
    </AccountSelectorProviderMirror>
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
