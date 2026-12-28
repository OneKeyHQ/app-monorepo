import type { ContextType } from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useHeaderHeight } from '@react-navigation/elements';
import {
  useFocusEffect,
  useIsFocused,
  useRoute,
} from '@react-navigation/native';
import { useIntl } from 'react-intl';

import type { IPageScreenProps } from '@onekeyhq/components';
import {
  BACK_SWIPE_EDGE_WIDTH,
  Button,
  HeaderScrollGestureContext,
  Page,
  SizableText,
  Stack,
  rootNavigationRef,
  useBackSwipeEdgeWidth,
  useIsModalPage,
  useIsOverlayPage,
  useMedia,
  usePreventRemove,
  useSafeAreaInsets,
  useTabSceneWindow,
} from '@onekeyhq/components';
import {
  getRootRoutersLength,
  useRouteIsFocused,
} from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  createTokenDetailStore,
  tokenDetailPreviewAtom,
  useTokenDetailActions,
  useTokenDetailPreviewAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { jotaiContextStore } from '@onekeyhq/kit/src/states/jotai/utils/jotaiContextStore';
import {
  EJotaiContextStoreNames,
  useMarketDetailChartDisplayModePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes } from '@onekeyhq/shared/src/routes';
import type {
  ETabMarketRoutes,
  ITabMarketParamList,
} from '@onekeyhq/shared/src/routes';
import {
  createHideTabBarOwnerId,
  releaseHideTabBar,
  requestHideTabBar,
} from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';
import { parseTokenDetailPreviewParam } from '@onekeyhq/shared/src/utils/marketTokenPreviewRoute';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IMarketTokenDetailPreview } from '@onekeyhq/shared/types/marketV2';

import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import { TradingViewEmbedGlobalPreload } from '../../../provider/TradingViewEmbedGlobalPreload';
import { useHeaderHeightCacheKey } from '../../Earn/hooks/useHeaderHeightCacheKey';
import { useNativeStackHeaderHeightEstimate } from '../../Earn/hooks/useNativeStackHeaderHeightEstimate';
import { useSettledHeaderHeight } from '../../Earn/hooks/useSettledHeaderHeight';
import {
  useMarketDetailLeaveAnalytics,
  useMarketEnterAnalytics,
} from '../hooks';
import { useMarketTwoColumn } from '../MarketTabLayout/MarketTwoColumnContext';
import { MarketWatchListProviderMirrorV2 } from '../MarketWatchListProviderMirrorV2';
import { MarketTestIDs } from '../testIDs';
import {
  MarketDetailAnalyticsProvider,
  logMarketDetailChartModeSwitch,
  resolveMarketDetailAnalyticsAsset,
} from '../utils/marketDetailAnalytics';
import {
  finishMarketDetailTabBarTransition,
  getMarketDetailIOSNavigationOptions,
  isMarketTabDetailRoute,
  isSwapStockTripEnded,
  markSwapTokenLookupResolved,
} from '../utils/marketDetailNavigation';
import { resolveSwapMarketAsset } from '../utils/resolveSwapMarketAsset';

import { MarketDetailHeader } from './components/MarketDetailHeader';
import { MarketDetailInvalidParamsFallback } from './components/MarketDetailInvalidParamsFallback';
import {
  BtcMetadataProvider,
  StockDetailProvider,
  useAutoRefreshTokenDetail,
  useStockDetail,
} from './hooks';
import { MarketSimpleChartRangeChangeProvider } from './hooks/MarketSimpleChartRangeChangeContext';
import { StockShareTitleQuoteProvider } from './hooks/StockShareTitleQuoteContext';
import { useSyncMarketCurrentTokenLiveData } from './hooks/useAutoRefreshTokenDetail';
import { useLegacyMarketAsset } from './hooks/useLegacyMarketAsset';
import { useSwapStockBackTrip } from './hooks/useMarketDetailBackNavigation';
import { useMarketDetailChartMode } from './hooks/useMarketDetailChartMode';
import { useMarketDetailTabBarVisibility } from './hooks/useMarketDetailTabBarVisibility';
import { usePendingMarketAsset } from './hooks/usePendingMarketAsset';
import { useSyncMarketWidgetQuote } from './hooks/useSyncMarketWidgetQuote';
import { MarketDetailResponsiveLayout } from './layouts/MarketDetailResponsiveLayout';
import { useMarketDetailChartOpenVisit } from './utils/marketDetailChartOpenTiming';
import { shouldReplayFullscreenNavigationAction } from './utils/marketDetailFullscreenNavigation';
import { preloadMarketDetailV2BodyModules } from './utils/marketDetailPagePreload';
import {
  buildMarketStockDetailPreview,
  hasValidMarketDetailPreview,
} from './utils/marketDetailPreview';
import {
  getSafeMarketDetailRouteParams,
  hasValidMarketDetailTarget,
} from './utils/marketDetailRouteParams';
import { isMatchingMarketTokenIdentity } from './utils/marketTokenIdentity';

import type { IMarketWidgetQuoteTarget } from './hooks/marketWidgetQuote';
import type { NavigationAction } from '@react-navigation/routers';

function normalizeRouteBooleanParam(
  value: boolean | string | undefined,
  defaultValue: boolean,
) {
  if (typeof value === 'string') {
    return value === 'true';
  }
  return value ?? defaultValue;
}

// Lists and the token selector leave a preview here for the page they open.
function getOpenerStore() {
  return jotaiContextStore.getStore({
    storeName: EJotaiContextStoreNames.marketWatchListV2,
  });
}

function getOpenerPreview(tokenAddress?: string, networkId?: string) {
  const preview = getOpenerStore()?.get(tokenDetailPreviewAtom());
  return preview?.address === tokenAddress && preview?.networkId === networkId
    ? preview
    : undefined;
}

function LegacyTokenPreviewInitializer({
  active,
  preview,
  stockTarget,
  retainedTokenTarget,
}: {
  active: boolean;
  preview?: IMarketTokenDetailPreview;
  retainedTokenTarget?: {
    tokenAddress: string;
    networkId: string;
    isNative: boolean;
    legacyDetail?: { tokenAddress: string; swrKey: string };
  };
  stockTarget?: {
    tokenAddress: string;
    networkId: string;
    isNative?: boolean;
  };
}) {
  const tokenDetailActions = useTokenDetailActions();

  useLayoutEffect(() => {
    if (!active) {
      return;
    }
    if (stockTarget) {
      // Stock navigation may intentionally retain an existing detail/request
      // for the same variant. The action clears only when the identity changes.
      tokenDetailActions.current.prepareStockTokenDetail(stockTarget);
    } else if (retainedTokenTarget || preview) {
      const openerPreview = platformEnv.isNative
        ? getOpenerPreview(
            retainedTokenTarget?.tokenAddress,
            retainedTokenTarget?.networkId,
          )
        : undefined;
      tokenDetailActions.current.prepareTokenDetailPreview(
        preview ?? openerPreview,
        retainedTokenTarget,
      );
      if (openerPreview) {
        // Taken once, so a later visit never starts from these old figures.
        getOpenerStore()?.set(tokenDetailPreviewAtom(), undefined);
      }
    } else if (!platformEnv.isNative) {
      tokenDetailActions.current.clearTokenDetail();
    }
  }, [active, preview, stockTarget, retainedTokenTarget, tokenDetailActions]);

  return null;
}

function MarketCurrentTokenLiveDataSync({
  isPageInFront,
  ...target
}: IMarketWidgetQuoteTarget & { isPageInFront: boolean }) {
  // One slot for all pages: only the page in front of the others writes it.
  useSyncMarketCurrentTokenLiveData(!platformEnv.isNative || isPageInFront);
  useSyncMarketWidgetQuote(target);
  return null;
}

function MarketDetail({
  isChartFullscreen,
  isTradingViewNative,
  onChartSwitch,
  onChartFullscreenChange,
  route,
  navigation,
}: IPageScreenProps<
  ITabMarketParamList,
  | ETabMarketRoutes.MarketDetailV2
  | ETabMarketRoutes.MarketStockDetail
  | ETabMarketRoutes.MarketNativeDetail
> & {
  isChartFullscreen: boolean;
  isTradingViewNative: boolean;
  onChartSwitch: () => void;
  onChartFullscreenChange: (isFullscreen: boolean) => void;
}) {
  const intl = useIntl();
  const params = route.params as
    | ITabMarketParamList[ETabMarketRoutes.MarketDetailV2]
    | ITabMarketParamList[ETabMarketRoutes.MarketStockDetail]
    | ITabMarketParamList[ETabMarketRoutes.MarketNativeDetail];

  const {
    isStockRoute,
    selectedTokenVariant,
    isTokenVariantPending,
    stockPreview,
  } = useStockDetail();
  const [currentTokenDetailPreview] = useTokenDetailPreviewAtom();
  const isRouteFocused = useIsFocused();
  // Unlike raw focus, false behind the lock screen, which keeps this mounted.
  const isVisitFocused = useRouteIsFocused();
  // The navigation route's own params (a legacy link renders other params);
  // entry analytics compares these.
  const navigationRouteParams = useRoute().params;
  const navigationRouteParamsRef = useRef(navigationRouteParams);
  navigationRouteParamsRef.current = navigationRouteParams;
  const media = useMedia();
  const { width: windowWidth, height: windowHeight } = useTabSceneWindow();
  const { top: safeAreaTop } = useSafeAreaInsets();
  const isDesktopLayout = media.gtLg && !platformEnv.isNative;
  const rootRoutersLength = getRootRoutersLength();
  const ownsEmbeddedSwapRef = useRef(isRouteFocused);
  const focusedRootRoutersLengthRef = useRef(rootRoutersLength);
  if (isRouteFocused) {
    ownsEmbeddedSwapRef.current = true;
    focusedRootRoutersLengthRef.current = rootRoutersLength;
  } else if (rootRoutersLength <= focusedRootRoutersLengthRef.current) {
    ownsEmbeddedSwapRef.current = false;
  }
  const shouldKeepEmbeddedSwapMounted =
    !isRouteFocused &&
    rootRoutersLength > focusedRootRoutersLengthRef.current &&
    ownsEmbeddedSwapRef.current;
  const usesRetainedMarketDetailRoutes = Boolean(
    platformEnv.isDesktop || platformEnv.isWeb,
  );
  const shouldOwnSharedMarketDetailState =
    !usesRetainedMarketDetailRoutes ||
    isRouteFocused ||
    shouldKeepEmbeddedSwapMounted;
  const routeNetwork = ('network' in params ? params.network : '') ?? '';
  const routeNetworkId =
    networkUtils.getNetworkIdFromShortCode({ shortCode: routeNetwork }) ||
    routeNetwork;
  const routeTokenAddress =
    ('tokenAddress' in params ? params.tokenAddress : '') ?? '';
  const routeIsNative = normalizeRouteBooleanParam(
    'isNative' in params ? params.isNative : false,
    false,
  );
  const swapTokenSymbol =
    'swapTokenSymbol' in params ? params.swapTokenSymbol : undefined;
  const lookupScope = useMemo(
    () => ({
      networkId: routeNetworkId,
      tokenAddress: routeTokenAddress,
      isNative: routeIsNative,
      symbol: swapTokenSymbol,
      isRouteFocused,
    }),
    [
      routeNetworkId,
      routeTokenAddress,
      routeIsNative,
      swapTokenSymbol,
      isRouteFocused,
    ],
  );
  const currentLookup = useRef(lookupScope);
  currentLookup.current = lookupScope;
  const [lookupError, setLookupError] = useState<typeof lookupScope>();
  const [lookupAttempt, setLookupAttempt] = useState(0);
  useEffect(() => {
    if (lookupScope.symbol === undefined || !lookupScope.isRouteFocused) return;
    const controller = new AbortController();
    void resolveSwapMarketAsset(
      { ...lookupScope, symbol: lookupScope.symbol },
      controller.signal,
    ).then(
      (identity) => {
        if (
          !controller.signal.aborted &&
          currentLookup.current === lookupScope
        ) {
          // The rewrite completes this entry; analytics must not split it.
          markSwapTokenLookupResolved(navigationRouteParamsRef.current);
          navigation.setParams({ ...identity, swapTokenSymbol: undefined });
        }
      },
      () => {
        if (!controller.signal.aborted && currentLookup.current === lookupScope)
          setLookupError(lookupScope);
      },
    );
    return () => controller.abort();
  }, [lookupScope, lookupAttempt, navigation]);
  const isResolvingSwapAsset = swapTokenSymbol !== undefined;
  const networkId = selectedTokenVariant?.networkId ?? routeNetworkId;
  const isNativeBoolean = routeIsNative;
  const disableTrade = params.disableTrade;
  const handleChartShown = useMarketDetailChartOpenVisit({
    isFocused: isVisitFocused,
    networkId: routeNetworkId,
    tokenAddress: routeTokenAddress,
  });
  const routeMarketTokenId =
    'marketTokenId' in params ? params.marketTokenId : undefined;
  const routeMarketVariantId =
    'marketVariantId' in params ? params.marketVariantId : undefined;
  const routeMarketTokenCategory =
    'marketTokenCategory' in params ? params.marketTokenCategory : undefined;
  const skipMarketDataFetch = normalizeRouteBooleanParam(
    'skipMarketDataFetch' in params ? params.skipMarketDataFetch : undefined,
    false,
  );
  const routeTokenDetailPreview =
    'legacyTokenPreview' in params ? params.legacyTokenPreview : undefined;
  const tokenDetailPreview = useMemo(
    () => parseTokenDetailPreviewParam(routeTokenDetailPreview),
    [routeTokenDetailPreview],
  );
  const routePreviewSymbol = [
    tokenDetailPreview,
    currentTokenDetailPreview,
  ].find(
    (preview) =>
      preview &&
      isMatchingMarketTokenIdentity(preview, {
        tokenAddress: routeTokenAddress,
        networkId: routeNetworkId,
        isNative: routeIsNative,
      }),
  )?.symbol;
  // Resolve the page without rewriting the persisted favorite or its route identity.
  const { assetParams: legacyAssetParams } = useLegacyMarketAsset({
    active:
      shouldOwnSharedMarketDetailState &&
      !isResolvingSwapAsset &&
      !skipMarketDataFetch,
    networkId: routeNetworkId,
    tokenAddress: routeTokenAddress,
    isNative: routeIsNative,
    marketTokenId: routeMarketTokenId,
    marketTokenCategory: routeMarketTokenCategory,
    preserveTokenQuote:
      'preserveTokenQuote' in params && params.preserveTokenQuote === true,
    isStockRoute,
    symbol: routePreviewSymbol,
  });
  const tokenAddress =
    selectedTokenVariant?.contractAddress ??
    legacyAssetParams?.tokenAddress ??
    routeTokenAddress;
  const marketTokenId = legacyAssetParams?.marketTokenId ?? routeMarketTokenId;
  const marketVariantId =
    legacyAssetParams?.marketVariantId ?? routeMarketVariantId;
  const marketTokenCategory =
    legacyAssetParams?.marketTokenCategory ?? routeMarketTokenCategory;
  const pendingMarketAsset =
    'pendingMarketAsset' in params ? params.pendingMarketAsset : undefined;
  const lastAssetPreview = useRef({
    marketTokenId,
    preview: pendingMarketAsset,
  });
  if (
    pendingMarketAsset ||
    lastAssetPreview.current.marketTokenId !== marketTokenId
  ) {
    lastAssetPreview.current = { marketTokenId, preview: pendingMarketAsset };
  }
  const setMarketAssetParams = useCallback(
    (nextParams: Parameters<typeof navigation.setParams>[0]) => {
      navigation.setParams(nextParams);
    },
    [navigation],
  );
  const { isResolving: isMarketAssetResolving, retry: retryMarketAsset } =
    usePendingMarketAsset({
      params: {
        pendingMarketAsset,
        marketTokenId,
        network: routeNetworkId,
        tokenAddress: routeTokenAddress,
        isNative: routeIsNative,
      },
      setParams: setMarketAssetParams,
    });
  const showFavoriteButton = normalizeRouteBooleanParam(
    params.showFavoriteButton,
    true,
  );
  const initialSection =
    'initialSection' in params ? params.initialSection : undefined;
  // One-shot: once shown, going back or switching stocks keeps the user's
  // own scroll position instead of jumping again.
  const handleInitialSectionShown = useCallback(() => {
    navigation.setParams({ initialSection: undefined });
  }, [navigation]);
  // Back from Swap's "view full data" returns to Swap.
  useSwapStockBackTrip({
    navigation,
    params,
    routeKey: route.key,
    isFromSwapStock: 'from' in params && params.from === EEnterWay.SwapStock,
    isChartFullscreen,
  });
  // Stock navigation carries a separate stock preview instead of the token
  // preview atom. It already provides enough content for the native shell to
  // render while the stock variant and token detail requests settle.
  const hasValidInitialContentPreview = hasValidMarketDetailPreview({
    isStockRoute,
    stockPreview,
    previews: [tokenDetailPreview, currentTokenDetailPreview],
    tokenAddress,
    networkId,
  });
  const [{ mode: chartDisplayMode }] =
    useMarketDetailChartDisplayModePersistAtom();
  // Track market entry analytics, paired with one leave per entry.
  useMarketEnterAnalytics({
    detailVisit: {
      isFocused: isVisitFocused,
      assetParams: route.params,
      chartMode: isTradingViewNative ? 'native' : 'tradingView',
      chartDisplayMode,
      fallbackSymbol: routePreviewSymbol,
    },
  });

  // Refresh metadata, initialize the quote, and recover it when chart updates stop.
  // Use actualNetworkId (converted from shortcode if needed) for API calls
  const {
    marketAssetDetail,
    isMarketAssetDetailLoading,
    isInitialTokenDetailPending,
    legacyDetailSwrKey,
  } = useAutoRefreshTokenDetail({
    active: shouldOwnSharedMarketDetailState && !isMarketAssetResolving,
    resumeOnEffectReconnect: usesRetainedMarketDetailRoutes,
    tokenAddress,
    networkId,
    isNative: isNativeBoolean,
    skipMarketDataFetch: skipMarketDataFetch || isResolvingSwapAsset,
    marketTokenId,
    marketVariantId,
    marketTokenCategory,
    legacyTokenAddress:
      legacyAssetParams?.network === networkId &&
      legacyAssetParams.isNative === isNativeBoolean &&
      !selectedTokenVariant
        ? routeTokenAddress
        : undefined,
  });
  const tokenDetailTarget = useMemo(
    () =>
      isMarketAssetResolving
        ? { tokenAddress: '', networkId: '', isNative: false }
        : {
            tokenAddress,
            networkId,
            isNative: isNativeBoolean,
            ...(legacyDetailSwrKey
              ? {
                  legacyDetail: {
                    tokenAddress: routeTokenAddress,
                    swrKey: legacyDetailSwrKey,
                  },
                }
              : {}),
          },
    [
      isMarketAssetResolving,
      isNativeBoolean,
      legacyDetailSwrKey,
      networkId,
      routeTokenAddress,
      tokenAddress,
    ],
  );
  // Desktop/Web detail screens stay mounted in the navigation stack. Only the
  // focused screen may own the shared Swap state and page footer. Keep that
  // owner mounted while a child modal is open so quote listeners remain
  // attached to the same Swap instance.
  const shouldDisableTrade =
    disableTrade ||
    (isDesktopLayout && !isRouteFocused && !shouldKeepEmbeddedSwapMounted);
  const marketAssetLoadingPreview =
    pendingMarketAsset ??
    (!hasValidInitialContentPreview && isInitialTokenDetailPending
      ? lastAssetPreview.current.preview
      : undefined);
  // iOS 26+ root-tab headers are translucent (Liquid Glass) so the page
  // body extends under the bar — without an explicit top inset the
  // chart / 图表 / 概述 tabs sit clipped behind the navbar position.
  // The modal entry (EModalMarketRoutes.MarketDetailV2) renders against
  // an opaque non-root header where react-native-screens already lays
  // content out below the bar; adding headerHeight there would push the
  // body down twice and leave a blank band at the top.
  const isModalPage = useIsModalPage();
  const isOverlayPage = useIsOverlayPage();
  const headerHeight = useHeaderHeight();
  const usesTranslucentHeader = platformEnv.isNativeIOS26Plus && !isModalPage;
  const inPageHeaderEligible =
    platformEnv.isNativeIOS26Plus &&
    !platformEnv.isNativeIOSPad &&
    !isFoldableIPhone() &&
    !isOverlayPage;
  const inPageHeaderRef = useRef(false);
  if (
    inPageHeaderEligible &&
    isRouteFocused &&
    media.md &&
    windowWidth <= windowHeight &&
    safeAreaTop > 0
  ) {
    inPageHeaderRef.current = true;
  }
  const usesInPageHeader = inPageHeaderEligible && inPageHeaderRef.current;
  // useHeaderHeight() starts from react-navigation's pre-iOS 26 estimate and
  // reports the Liquid Glass bar ~15pt taller a beat later, which dropped the
  // whole body mid-push. Reuse the height this device already settled on.
  const estimatedHeaderHeight = useNativeStackHeaderHeightEstimate();
  const headerHeightCacheKey = useHeaderHeightCacheKey();
  const inlineHeaderHeightRef = useRef(headerHeight);
  const preserveInlineHeader =
    platformEnv.isNativeIOS &&
    !platformEnv.isNativeIOSPad &&
    (isChartFullscreen || !isRouteFocused);
  if (!preserveInlineHeader) {
    inlineHeaderHeightRef.current = headerHeight;
  }
  // Keep the portrait header until the detail regains focus. The fullscreen
  // flag clears before UIKit has finished restoring the portrait geometry.
  const { paddingTop: settledHeaderHeight, isSettled: isHeaderHeightSettled } =
    useSettledHeaderHeight(inlineHeaderHeightRef.current, {
      enabled: usesTranslucentHeader && !usesInPageHeader,
      estimatedHeaderHeight,
      cacheKey: headerHeightCacheKey,
    });
  const bodyPaddingTop =
    usesTranslucentHeader && !usesInPageHeader ? settledHeaderHeight : 0;
  // Hidden only while the session's first header measurement settles.
  const isBodyVisible = usesInPageHeader || isHeaderHeightSettled;

  useEffect(() => {
    const preload = () =>
      preloadMarketDetailV2BodyModules({
        layout: isDesktopLayout ? 'desktop' : 'mobile',
        includeHeavyModules: true,
        isStockRoute,
      });
    if (!platformEnv.isNative) {
      preload();
      return undefined;
    }
    // On native these modules load through the shared native module queue.
    // Wait until the push transition settles so they do not compete with the first frame.
    const timer = setTimeout(preload, 300);
    return () => clearTimeout(timer);
  }, [isDesktopLayout, isStockRoute]);

  return (
    <BtcMetadataProvider>
      {isMarketAssetResolving ? null : (
        <MarketCurrentTokenLiveDataSync
          active={shouldOwnSharedMarketDetailState}
          isPageInFront={isRouteFocused || shouldKeepEmbeddedSwapMounted}
          marketWidgetToken={
            'marketWidgetToken' in params ? params.marketWidgetToken : undefined
          }
          assetId={
            marketTokenCategory === MARKET_TOP_COINS_CATEGORY_ID
              ? marketTokenId
              : undefined
          }
          networkId={networkId}
          tokenAddress={tokenAddress}
          isNative={isNativeBoolean}
        />
      )}
      <LegacyTokenPreviewInitializer
        active={shouldOwnSharedMarketDetailState}
        preview={isMarketAssetResolving ? undefined : tokenDetailPreview}
        stockTarget={isStockRoute ? tokenDetailTarget : undefined}
        retainedTokenTarget={tokenDetailTarget}
      />
      <Page>
        {isChartFullscreen && !platformEnv.isNative ? (
          <Page.Header headerShown={false} />
        ) : (
          <MarketDetailHeader
            showFavoriteButton={showFavoriteButton}
            marketTokenCategory={marketTokenCategory}
            pendingMarketAsset={marketAssetLoadingPreview}
            routeTokenPreview={tokenDetailPreview}
          />
        )}

        <Page.Body
          pt={isChartFullscreen && !platformEnv.isNative ? 0 : bodyPaddingTop}
          opacity={isBodyVisible ? 1 : 0}
          testID={MarketTestIDs.detailPage}
        >
          {isResolvingSwapAsset && lookupError === lookupScope ? (
            <Stack
              flex={1}
              alignItems="center"
              justifyContent="center"
              gap="$3"
            >
              <SizableText>
                {intl.formatMessage({
                  id: ETranslations.global_an_error_occurred,
                })}
              </SizableText>
              <Button
                testID="market-asset-lookup-retry"
                onPress={() => {
                  setLookupError(undefined);
                  setLookupAttempt((attempt) => attempt + 1);
                }}
              >
                {intl.formatMessage({ id: ETranslations.global_retry })}
              </Button>
            </Stack>
          ) : (
            <MarketDetailResponsiveLayout
              active={
                shouldOwnSharedMarketDetailState && !isMarketAssetResolving
              }
              isLayoutPending={isResolvingSwapAsset}
              pendingMarketAsset={marketAssetLoadingPreview}
              retryMarketAsset={retryMarketAsset}
              disablePerpsBanner={skipMarketDataFetch}
              isInitialContentPending={
                !hasValidInitialContentPreview &&
                (isTokenVariantPending || isInitialTokenDetailPending)
              }
              isDesktopLayout={isDesktopLayout}
              isChartFullscreen={isChartFullscreen}
              isTradingViewNative={isTradingViewNative}
              onChartSwitch={onChartSwitch}
              onChartFullscreenChange={onChartFullscreenChange}
              // A chart that drew while hidden reports once it can be seen.
              onChartShown={isBodyVisible ? handleChartShown : undefined}
              isNative={isNativeBoolean}
              networkId={networkId}
              tokenAddress={tokenAddress}
              isTokenDetailRequestPending={isInitialTokenDetailPending}
              marketTokenId={marketTokenId}
              marketAssetDetail={marketAssetDetail}
              isMarketAssetDetailLoading={isMarketAssetDetailLoading}
              marketTokenCategory={marketTokenCategory}
              showFavoriteButton={showFavoriteButton}
              disableTrade={shouldDisableTrade}
              initialSection={initialSection}
              onInitialSectionShown={handleInitialSectionShown}
            />
          )}
        </Page.Body>
      </Page>
    </BtcMetadataProvider>
  );
}

type IMarketDetailV2Props = IPageScreenProps<
  ITabMarketParamList,
  | ETabMarketRoutes.MarketDetailV2
  | ETabMarketRoutes.MarketStockDetail
  | ETabMarketRoutes.MarketNativeDetail
> & { tabBarVisibilityManagedByRoute?: boolean };

function MarketDetailV2Content({
  routeParams,
  ...props
}: IMarketDetailV2Props & {
  routeParams: IMarketDetailV2Props['route']['params'];
}) {
  const { navigation } = props;
  const routeName = props.route.name;
  const routeKey = props.route.key;
  const routeFrom = routeParams.from;
  const isReturningToSwap = useCallback(
    () => routeFrom === EEnterWay.SwapStock && !isSwapStockTripEnded(routeKey),
    [routeFrom, routeKey],
  );
  useMarketDetailLeaveAnalytics(navigation, {
    isMarketTabDetail: isMarketTabDetailRoute(
      routeName,
      navigation.getState().routeNames,
    ),
    isReturningToSwap,
  });
  useEffect(() => {
    if (!platformEnv.isNative) return;
    defaultLogger.market.navigation.homeTokenNavigation({
      stage: 'detailMounted',
      routeName,
    });
  }, [routeName]);
  useFocusEffect(
    useCallback(() => {
      if (!platformEnv.isNative) return;
      defaultLogger.market.navigation.homeTokenNavigation({
        stage: 'detailFocused',
        routeName,
      });
    }, [routeName]),
  );
  const backSwipeEdgeWidth = useBackSwipeEdgeWidth();
  const stockId = 'stockId' in routeParams ? routeParams.stockId : undefined;
  const stockPreview = buildMarketStockDetailPreview({
    stockId,
    symbol:
      'stockPreviewSymbol' in routeParams
        ? routeParams.stockPreviewSymbol
        : undefined,
    name:
      'stockPreviewName' in routeParams
        ? routeParams.stockPreviewName
        : undefined,
    quote:
      'stockPreviewQuote' in routeParams
        ? routeParams.stockPreviewQuote
        : undefined,
    logoUrl:
      'stockPreviewLogoUrl' in routeParams
        ? routeParams.stockPreviewLogoUrl
        : undefined,
  });
  const initialTokenAddress =
    'tokenAddress' in routeParams ? routeParams.tokenAddress : undefined;
  const initialNetwork =
    'network' in routeParams ? routeParams.network : undefined;
  const initialNetworkId = initialNetwork
    ? networkUtils.getNetworkIdFromShortCode({ shortCode: initialNetwork }) ||
      initialNetwork
    : undefined;
  // Native keeps every token page of a stack mounted and refreshing. Each has
  // its own detail and request, so none can drop or replace another's.
  const [detailStore] = useState(() =>
    platformEnv.isNative
      ? createTokenDetailStore(
          getOpenerPreview(initialTokenAddress, initialNetworkId),
        )
      : undefined,
  );
  const media = useMedia();
  const { setChartFullscreen: setTwoColumnChartFullscreen } =
    useMarketTwoColumn();
  const [isChartFullscreen, setIsChartFullscreen] = useState(false);
  const { isTradingViewNative, toggleChartMode } = useMarketDetailChartMode();
  const { detailKind } = resolveMarketDetailAnalyticsAsset(routeParams);
  const isDesktopChartLayout = media.gtLg && !platformEnv.isNative;
  // Mobile layouts can show the native chart while TradingView is preferred,
  // e.g. for a stock's share price, so they leave fullscreen themselves when
  // TradingView takes over instead of following the preference here.
  const supportsChartFullscreen = Boolean(
    isDesktopChartLayout || platformEnv.isNative || platformEnv.isWeb,
  );
  const effectiveIsChartFullscreen =
    supportsChartFullscreen && isChartFullscreen;
  const headerScrollGestureContext = useMemo<
    ContextType<typeof HeaderScrollGestureContext>
  >(
    () => ({
      gestures: [],
      excludeStartEdgeWidth: effectiveIsChartFullscreen
        ? 0
        : backSwipeEdgeWidth,
    }),
    [backSwipeEdgeWidth, effectiveIsChartFullscreen],
  );
  const handleChartFullscreenChange = useCallback(
    (isFullscreen: boolean) => {
      setIsChartFullscreen(isFullscreen);
      // The list beside the detail steps aside too.
      setTwoColumnChartFullscreen(isFullscreen);
    },
    [setTwoColumnChartFullscreen],
  );
  const handleChartSwitch = useCallback(() => {
    if (!isDesktopChartLayout) {
      handleChartFullscreenChange(false);
    }
    toggleChartMode();
    logMarketDetailChartModeSwitch({
      fromMode: isTradingViewNative ? 'native' : 'tradingView',
      detailKind,
    });
  }, [
    detailKind,
    handleChartFullscreenChange,
    isDesktopChartLayout,
    isTradingViewNative,
    toggleChartMode,
  ]);
  const handleFullscreenRemove = useCallback(
    ({ data }: { data: { action: NavigationAction } }) => {
      handleChartFullscreenChange(false);
      if (shouldReplayFullscreenNavigationAction(data.action)) {
        navigation.dispatch(data.action);
      }
    },
    [handleChartFullscreenChange, navigation],
  );

  usePreventRemove(effectiveIsChartFullscreen, handleFullscreenRemove);

  useEffect(() => {
    if (!supportsChartFullscreen && isChartFullscreen) {
      handleChartFullscreenChange(false);
    }
  }, [handleChartFullscreenChange, isChartFullscreen, supportsChartFullscreen]);

  useLayoutEffect(() => {
    const iosOptions = getMarketDetailIOSNavigationOptions({
      isNativeIOS: Boolean(platformEnv.isNativeIOS),
      isNativeIOS26Plus: Boolean(platformEnv.isNativeIOS26Plus),
      isNativeIOSPad: Boolean(platformEnv.isNativeIOSPad),
      backSwipeEdgeWidth: BACK_SWIPE_EDGE_WIDTH,
    });
    if (!iosOptions) {
      return;
    }
    navigation.setOptions(iosOptions);
  }, [navigation]);

  useLayoutEffect(() => {
    if (!platformEnv.isNativeIOS || !effectiveIsChartFullscreen) return;
    // Keep the underlying detail intact while its native fullscreen page opens.
    const ownerId = createHideTabBarOwnerId('market-chart-fullscreen');
    requestHideTabBar(ownerId);
    return () => releaseHideTabBar(ownerId);
  }, [effectiveIsChartFullscreen]);

  useFocusEffect(
    useCallback(() => {
      return () => {
        const routes = rootNavigationRef.current?.getState().routes;
        if (
          platformEnv.isNativeIOS &&
          routes?.some(
            (route) => route.name === ERootRoutes.TradingViewNativeFullscreen,
          )
        ) {
          return;
        }
        handleChartFullscreenChange(false);
      };
    }, [handleChartFullscreenChange]),
  );

  useMarketDetailTabBarVisibility(
    !props.tabBarVisibilityManagedByRoute &&
      (effectiveIsChartFullscreen ||
        platformEnv.isNative ||
        (!platformEnv.isExtension && media.md)),
    finishMarketDetailTabBarTransition,
  );

  return (
    <HeaderScrollGestureContext.Provider value={headerScrollGestureContext}>
      <TradingViewEmbedGlobalPreload />
      <AccountSelectorProviderMirror
        config={{
          sceneName: EAccountSelectorSceneName.home,
          sceneUrl: '',
        }}
        enabledNum={[0]}
      >
        <MarketWatchListProviderMirrorV2
          storeName={EJotaiContextStoreNames.marketWatchListV2}
          detailStore={detailStore}
        >
          <StockDetailProvider
            stockId={stockId}
            initialStockPreview={stockPreview}
            initialNetworkId={initialNetworkId}
            initialTokenAddress={initialTokenAddress}
          >
            <StockShareTitleQuoteProvider>
              <MarketSimpleChartRangeChangeProvider>
                <MarketDetailAnalyticsProvider detailKind={detailKind}>
                  <MarketDetail
                    {...props}
                    isChartFullscreen={effectiveIsChartFullscreen}
                    isTradingViewNative={isTradingViewNative}
                    onChartSwitch={handleChartSwitch}
                    onChartFullscreenChange={handleChartFullscreenChange}
                  />
                </MarketDetailAnalyticsProvider>
              </MarketSimpleChartRangeChangeProvider>
            </StockShareTitleQuoteProvider>
          </StockDetailProvider>
        </MarketWatchListProviderMirrorV2>
      </AccountSelectorProviderMirror>
    </HeaderScrollGestureContext.Provider>
  );
}

function MarketDetailV2(props: IMarketDetailV2Props) {
  const safeParams = getSafeMarketDetailRouteParams(props.route?.params);
  if (!hasValidMarketDetailTarget(safeParams)) {
    return <MarketDetailInvalidParamsFallback navigation={props.navigation} />;
  }
  return <MarketDetailV2Content {...props} routeParams={safeParams} />;
}

export { MarketDetailV2 };
