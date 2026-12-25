import {
  cloneElement,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { useIntl } from 'react-intl';
import { Keyboard, View } from 'react-native';

import type { IDialogInstance } from '@onekeyhq/components';
import {
  Button,
  DelayedFreeze,
  EInPageDialogType,
  HeaderScrollGestureContext,
  IconButton,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  XStack,
  YStack,
  useInPageDialog,
  useIsOverlayPage,
  usePageWidth,
  useSafeAreaInsets,
  useTabSceneWindow,
} from '@onekeyhq/components';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { useCurrency } from '@onekeyhq/kit/src/components/Currency';
import { TradingViewChartLoadingMask } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartLoadingMask';
import {
  TradingViewNative,
  getTradingViewNativeSourceKey,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartConstants';
import { getTradingViewNativeIntervalStorageNamespace } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import type { ITradingViewNativeIntervalStorageNamespace } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import { TradingViewNativeTokenHeader } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/TradingViewNativeTokenHeader';
import { shouldReserveTradingViewNativeIndicatorQuickBar } from '@onekeyhq/kit/src/components/TradingView/TradingViewV2';
import type { ITradingViewNativeIndicatorQuickBarState } from '@onekeyhq/kit/src/components/TradingView/TradingViewV2';
import {
  TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT,
  TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls';
import type { IMarketKLineDataFallback } from '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketKLineData';
import { useMobileTabTouchScrollBridge } from '@onekeyhq/kit/src/hooks/useMobileTabTouchScrollBridge';
import { usePerpTabConfig } from '@onekeyhq/kit/src/hooks/usePerpTabConfig';
import { useMarketPerpsInfoStatusAtom } from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import {
  EJotaiContextStoreNames,
  useMarketDetailChartDisplayModePersistAtom,
  useMarketTradingViewSubIndicatorCountPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import type { IMarketTradingViewStorageNamespace } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { dismissKeyboardWithDelay } from '@onekeyhq/shared/src/keyboard';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EPerpPageEnterSource } from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { isTransientWindowRotationActive } from '@onekeyhq/shared/src/utils/transientWindowRotation';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { usePerpsNavigation } from '../../hooks/usePerpsNavigation';
import { useIsMarketDetailAboveTabBar } from '../../MarketTabLayout/MarketTwoColumnContext';
import { MarketWatchListProviderMirrorV2 } from '../../MarketWatchListProviderMirrorV2';
import { MarketTestIDs } from '../../testIDs';
import { useMarketDetailChartAnalytics } from '../../utils/marketDetailAnalytics';
import { InformationPanel } from '../components/InformationPanel/InformationPanel';
import { STOCK_MOBILE_PRICE_HEADER_HEIGHT } from '../components/InformationPanel/StockMobilePriceHeader';
import { MobileInformationTabs } from '../components/InformationTabs/layout/MobileInformationTabs';
import {
  MarketDetailFooterFrame,
  MarketDetailTabBarSpacer,
} from '../components/MarketDetailFooterFrame';
import { resolveMarketDetailHeaderIdentity } from '../components/MarketDetailHeader/marketDetailHeaderIdentity';
import { LazyMobileMarketTradingView } from '../components/MarketTradingView/LazyMarketTradingView';
import { useTokenSecurity } from '../components/TokenSecurityAlert/hooks';
import { useStockDetail } from '../hooks/StockDetailContext';
import { useMarketDetailDisplayData } from '../hooks/useMarketDetailDisplayData';
import { useMarketDetailPortfolioData } from '../hooks/useMarketDetailPortfolioData';
import { useMarketKlineLivePrice } from '../hooks/useMarketKlineLivePrice';
import { useMarketNativeChartLayout } from '../hooks/useMarketNativeChartLayout';
import { useMarketNativeChartPriceUpdate } from '../hooks/useMarketNativeChartPriceUpdate';
import { useStockPriceSource } from '../hooks/useStockPriceSource';
import { useMarketTradingViewParams } from '../hooks/useTokenDetail';
import { useTradingViewSubIndicatorCount } from '../hooks/useTradingViewSubIndicatorCount';
import { getMarketDetailTradingViewNativeSource } from '../utils/getMarketDetailTradingViewNativeSource';
import {
  resolveMarketDetailFooterMode,
  resolveMarketMobileDetailKind,
} from '../utils/marketMobileDetailKind';
import { resolveMarketNativeChartFallbackQuoteEnabled } from '../utils/marketNativeChartFallbackQuote';
import { getMarketStockChartPreviousClose } from '../utils/marketStockPreviousClose';
import {
  hasMarketContractAddress,
  isMarketTokenDecimalsReady,
  isMatchingMarketTokenIdentity,
} from '../utils/marketTokenIdentity';
import {
  getMarketTradingViewSubIndicatorCount,
  normalizeMarketTradingViewSubIndicatorCountPersist,
  setMarketTradingViewSubIndicatorCount,
} from '../utils/marketTradingViewSubIndicatorCount';
import { buildMarketStockTokenMetadata } from '../utils/resolveIsStockToken';

import {
  isTransientLandscapePageLayout,
  shouldShowMobileNativeChart,
  shouldShowMobileSimpleChart,
} from './mobileChartVisibility';
import {
  MOBILE_SIMPLE_CHART_HEIGHT,
  MobileChartModeControl,
  MobileSimpleChart,
} from './MobileSimpleChart';

import type { IMarketDetailResponsiveLayoutProps } from './MarketDetailResponsiveLayout.types';
import type { SwapPanel } from '../components/SwapPanel/SwapPanel';
import type { SwapPanelWrap } from '../components/SwapPanel/SwapPanelWrap';
import type { IStockChartSelectionRef } from '../hooks/StockDetailContext';
import type { IMarketDetailShownChart } from '../utils/marketDetailChartOpenTiming';

type ISwapPanelProps = ComponentProps<typeof SwapPanel>;
type ISwapPanelWrapProps = ComponentProps<typeof SwapPanelWrap>;
function ModuleLoadingFallback({ minHeight }: { minHeight?: number }) {
  return (
    <Stack
      minHeight={minHeight}
      flex={1}
      alignItems="center"
      justifyContent="center"
    >
      <Spinner size="large" />
    </Stack>
  );
}

// Draws nothing. The price header owns the security request and is not
// mounted while the page waits behind its first spinner, so this asks for the
// report meanwhile and the header starts from the result.
function TokenSecurityRequest(props: {
  tokenAddress: string;
  networkId: string;
}) {
  useTokenSecurity(props);
  return null;
}

// Large Button: 12pt vertical padding x2, 24pt line, 1pt border x2.
const SWAP_PANEL_BUTTON_HEIGHT = 50;
// Space between the chart (Simple or Pro) and the information tabs.
const MOBILE_CHART_BOTTOM_SPACING = 20;
const DEFAULT_MOBILE_PRICE_HEADER_HEIGHT = 104;
const MOBILE_CONVERTED_PRICE_ROW_HEIGHT = 16;

// Stands in for the chart's interval row until the chart can mount, so that
// row is not an empty band while the token identity resolves.
function ChartControlsSkeleton() {
  return (
    <XStack
      h={TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT}
      px="$5"
      gap="$4"
      ai="center"
    >
      {[28, 40, 32, 36].map((width) => (
        <Skeleton key={width} width={width} height={18} radius="round" />
      ))}
      <Stack flex={1} />
      <Skeleton width={20} height={20} borderRadius="$1" />
    </XStack>
  );
}

// Mirrors the native SwapPanel footer so the trade area holds its final
// height while the token detail (and the panel module) load.
function SwapPanelFooterSkeleton() {
  const intl = useIntl();
  return (
    <YStack testID="market-detail-swap-panel-skeleton">
      <MarketDetailFooterFrame isPlaceholder>
        <XStack pt="$3.5" pb="$1" gap="$1" alignItems="center">
          <SizableText size="$bodyMd" color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.dexmarket_details_myposition,
            })}
          </SizableText>
          <Skeleton.BodyMd w={40} />
        </XStack>
        <XStack pt="$2.5" gap="$2.5">
          <Stack flex={1}>
            <Skeleton h={SWAP_PANEL_BUTTON_HEIGHT} radius="round" />
          </Stack>
          <Stack flex={1}>
            <Skeleton h={SWAP_PANEL_BUTTON_HEIGHT} radius="round" />
          </Stack>
        </XStack>
      </MarketDetailFooterFrame>
    </YStack>
  );
}

const swapPanelLoadingFallback = <ModuleLoadingFallback minHeight={96} />;
const swapPanelFooterLoadingFallback = platformEnv.isNative ? (
  <SwapPanelFooterSkeleton />
) : (
  swapPanelLoadingFallback
);
// The pages viewport and header heights are only known after layout. Remember
// them per window and page shape so native detail pages paint immediately
// without hiding the pager or jumping after the first layout pass.
const measuredPageViewportHeights = new Map<string, number>();
const measuredHeaderHeights = new Map<string, number>();
const MAX_MEASURED_HEADER_HEIGHT_ENTRIES = 64;

function rememberMeasuredHeaderHeight(key: string, height: number) {
  measuredHeaderHeights.delete(key);
  measuredHeaderHeights.set(key, height);
  while (measuredHeaderHeights.size > MAX_MEASURED_HEADER_HEIGHT_ENTRIES) {
    const oldestKey = measuredHeaderHeights.keys().next().value;
    if (oldestKey === undefined) break;
    measuredHeaderHeights.delete(oldestKey);
  }
}

function getPageViewportCacheKey({
  windowWidth,
  windowHeight,
  safeAreaTop,
  safeAreaBottom,
  isModalPage,
  hasFooter,
  isAboveTabBar,
}: {
  windowWidth: number;
  windowHeight: number;
  safeAreaTop: number;
  safeAreaBottom: number;
  isModalPage: boolean;
  hasFooter: boolean;
  isAboveTabBar: boolean;
}) {
  return [
    windowWidth,
    windowHeight,
    safeAreaTop,
    safeAreaBottom,
    isModalPage ? 'modal' : 'page',
    hasFooter ? 'footer' : 'plain',
    isAboveTabBar ? 'tabBar' : 'noTabBar',
  ].join(':');
}

function getHeaderHeightCacheKey({
  pageViewportCacheKey,
  tokenKey,
  detailKind,
  hasConvertedPriceRow,
  isSimpleChart,
  chartSubIndicatorCount,
}: {
  pageViewportCacheKey: string;
  tokenKey: string;
  detailKind: string;
  hasConvertedPriceRow: boolean;
  isSimpleChart: boolean;
  chartSubIndicatorCount: number;
}) {
  return [
    pageViewportCacheKey,
    tokenKey,
    detailKind,
    hasConvertedPriceRow ? 'converted' : 'usd',
    isSimpleChart ? 'simple' : `pro:${chartSubIndicatorCount}`,
  ].join(':');
}

const LazySwapPanel = LazyLoad<ISwapPanelProps>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-swap-panel" */ '../components/SwapPanel/SwapPanel'
    ).then(({ SwapPanel }) => ({
      default: SwapPanel,
    })),
  undefined,
  swapPanelFooterLoadingFallback,
);

const LazySwapPanelWrap = LazyLoad<ISwapPanelWrapProps>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-swap-panel-wrap" */ '../components/SwapPanel/SwapPanelWrap'
    ).then(({ SwapPanelWrap }) => ({
      default: SwapPanelWrap,
    })),
  undefined,
  swapPanelLoadingFallback,
);

const MARKET_DETAIL_TRADING_VIEW_DEFAULT_SUB_INDICATOR_COUNT = 1;
const MARKET_DETAIL_MOBILE_TRADING_VIEW_MAX_SELECTABLE_SUB_INDICATOR_COUNT = 4;
const MARKET_DETAIL_MOBILE_TRADING_VIEW_BASE_HEIGHT_RATIO = 0.58;
const MARKET_DETAIL_INDICATOR_QUICK_BAR_VERTICAL_SCROLL_SCALE = 1.2;
const MARKET_DETAIL_INITIAL_SUB_INDICATOR_STABILIZATION_MS = 500;

function MobileIndicatorQuickBar({
  children,
  disabled,
}: {
  children: ReactNode;
  disabled: boolean;
}) {
  const handleTouchScroll = useMobileTabTouchScrollBridge();
  const handleIndicatorQuickBarTouchScroll = useCallback(
    (deltaY: number) => {
      handleTouchScroll(
        deltaY * MARKET_DETAIL_INDICATOR_QUICK_BAR_VERTICAL_SCROLL_SCALE,
      );
    },
    [handleTouchScroll],
  );

  if (isValidElement<{ onTouchScroll?: (deltaY: number) => void }>(children)) {
    return cloneElement(children, {
      onTouchScroll: disabled ? undefined : handleIndicatorQuickBarTouchScroll,
    });
  }

  return children;
}

function MobileMarketTradingView({
  tokenAddress,
  networkId,
  tokenSymbol,
  decimal,
  dataSource,
  storageNamespace,
  intervalStorageNamespace,
  pageWidth,
  onChartSwitch,
  onNativeIndicatorQuickBarChange,
  onNativeSubIndicatorCountChange,
  onIndicatorsDialogOpenChange,
  onInteractionOverlayOpenChange,
  kLineDataFallback,
  primaryKLineDataUnavailable,
}: {
  tokenAddress: string;
  networkId: string;
  tokenSymbol: string;
  decimal: number;
  dataSource: 'websocket' | 'polling';
  storageNamespace: IMarketTradingViewStorageNamespace;
  intervalStorageNamespace: ITradingViewNativeIntervalStorageNamespace;
  pageWidth?: number;
  onChartSwitch: () => void;
  onNativeIndicatorQuickBarChange: (
    state: ITradingViewNativeIndicatorQuickBarState,
  ) => void;
  onNativeSubIndicatorCountChange: (
    count: number | null,
    options?: { layoutRestored?: boolean },
  ) => void;
  onIndicatorsDialogOpenChange: (isOpen: boolean) => void;
  onInteractionOverlayOpenChange: (isOpen: boolean) => void;
  kLineDataFallback?: IMarketKLineDataFallback;
  primaryKLineDataUnavailable?: boolean;
}) {
  useEffect(() => {
    return () => {
      onIndicatorsDialogOpenChange(false);
      onInteractionOverlayOpenChange(false);
    };
  }, [onIndicatorsDialogOpenChange, onInteractionOverlayOpenChange]);

  return (
    <LazyMobileMarketTradingView
      tokenAddress={tokenAddress}
      networkId={networkId}
      tokenSymbol={tokenSymbol}
      decimal={decimal}
      dataSource={dataSource}
      storageNamespace={storageNamespace}
      intervalStorageNamespace={intervalStorageNamespace}
      pageWidth={pageWidth}
      nativeControlsLayoutMode="mobile"
      mobileToolbarExtra={<MobileChartModeControl />}
      onChartSwitch={onChartSwitch}
      onNativeIndicatorQuickBarChange={onNativeIndicatorQuickBarChange}
      onNativeSubIndicatorCountChange={onNativeSubIndicatorCountChange}
      maxSelectableSubIndicatorCount={
        MARKET_DETAIL_MOBILE_TRADING_VIEW_MAX_SELECTABLE_SUB_INDICATOR_COUNT
      }
      onIndicatorsDialogOpenChange={onIndicatorsDialogOpenChange}
      onInteractionOverlayOpenChange={onInteractionOverlayOpenChange}
      kLineDataFallback={kLineDataFallback}
      primaryKLineDataUnavailable={primaryKLineDataUnavailable}
    />
  );
}

export interface IMobileLayoutProps {
  active?: boolean;
  isLayoutPending?: boolean;
  pendingMarketAsset?: IMarketDetailResponsiveLayoutProps['pendingMarketAsset'];
  retryMarketAsset?: () => void;
  isInitialContentPending?: boolean;
  isTokenDetailRequestPending?: boolean;
  disablePerpsBanner?: boolean;
  disableTrade?: boolean;
  isChartFullscreen: boolean;
  isTradingViewNative: boolean;
  onChartFullscreenChange: (isFullscreen: boolean) => void;
  onChartShown?: (chart: IMarketDetailShownChart) => void;
  onChartSwitch: () => void;
  isNative?: boolean;
  networkId?: string;
  tokenAddress?: string;
  marketTokenId?: string;
  marketTokenCategory?: string;
  marketAssetDetail?: IMarketAssetDetailData;
  isMarketAssetDetailLoading?: boolean;
}

export function MobileLayout({
  active,
  isLayoutPending,
  pendingMarketAsset,
  retryMarketAsset,
  isInitialContentPending,
  isTokenDetailRequestPending,
  disablePerpsBanner = false,
  disableTrade,
  isChartFullscreen,
  isTradingViewNative: preferredIsTradingViewNative,
  onChartFullscreenChange,
  onChartShown,
  onChartSwitch,
  isNative: routeIsNative = false,
  networkId: routeNetworkId = '',
  tokenAddress: routeTokenAddress = '',
  marketTokenId,
  marketTokenCategory,
  marketAssetDetail,
  isMarketAssetDetailLoading,
}: IMobileLayoutProps) {
  const {
    tokenAddress: storeTokenAddress,
    networkId: storeNetworkId,
    tokenDetail,
    tokenDetailPreview,
    isNative: storeIsNative,
    websocketConfig,
    perpsInfo,
    isStockToken,
  } = useMarketDetailDisplayData();
  const {
    isStockRoute,
    selectedTokenVariant,
    stockDetail,
    stockPreview,
    stockId,
  } = useStockDetail();
  const { priceMode, isPriceSourceReady: isStockPriceSourceReady } =
    useStockPriceSource();
  const isPriceSourceReady = !pendingMarketAsset && isStockPriceSourceReady;
  const detailKind = resolveMarketMobileDetailKind({
    isStockToken: !pendingMarketAsset && Boolean(isStockToken || isStockRoute),
    marketTokenCategory,
  });
  const { perpDisabled } = usePerpTabConfig();
  const [marketPerpsInfoStatus] = useMarketPerpsInfoStatusAtom();
  const isPerpsInfoPending =
    !perpDisabled &&
    !perpsInfo?.hlTicker &&
    marketPerpsInfoStatus === 'pending';
  const footerMode = resolveMarketDetailFooterMode(
    !perpDisabled && Boolean(perpsInfo?.hlTicker),
    isPerpsInfoPending,
    disablePerpsBanner,
  );
  const { navigateToPerps } = usePerpsNavigation(
    EPerpPageEnterSource.MarketBanner,
  );
  const handleOpenPerps = useCallback(() => {
    const ticker = perpsInfo?.hlTicker;
    if (!ticker) {
      return;
    }
    navigateToPerps(ticker);
  }, [navigateToPerps, perpsInfo?.hlTicker]);
  const [{ mode: chartDisplayMode }] =
    useMarketDetailChartDisplayModePersistAtom();
  const onNativeChartIntervalSelect =
    useMarketDetailChartAnalytics()?.onNativeChartIntervalSelect;
  const isSimpleChart = shouldShowMobileSimpleChart({
    mode: chartDisplayMode,
    isChartFullscreen,
  });
  const tokenChartSelectionRef =
    useRef<IStockChartSelectionRef['current']>(undefined);
  const networkId = pendingMarketAsset
    ? ''
    : selectedTokenVariant?.networkId || storeNetworkId || routeNetworkId;
  const tokenAddress = pendingMarketAsset
    ? ''
    : selectedTokenVariant?.contractAddress ||
      (storeNetworkId ? storeTokenAddress : routeTokenAddress);
  const isNative =
    networkId === routeNetworkId && tokenAddress === routeTokenAddress
      ? routeIsNative
      : storeIsNative;
  const informationTabsTokenIdentity = useMemo(
    () => ({ networkId, tokenAddress, isNative }),
    [isNative, networkId, tokenAddress],
  );
  const tokenSymbol = tokenDetail?.symbol;
  const isStockDetailChart = isStockRoute && Boolean(stockId);
  const stockPreviousClose = isStockDetailChart
    ? getMarketStockChartPreviousClose({
        priceSource: priceMode,
        stockDetail,
        selectedTokenVariant,
        tokenDetail,
        tokenDetailNetworkId: storeNetworkId,
      })
    : undefined;
  const handleNativeChartPriceUpdate = useMarketNativeChartPriceUpdate({
    networkId,
    tokenAddress,
    enabled:
      active !== false &&
      isPriceSourceReady &&
      !isSimpleChart &&
      priceMode === 'token',
  });
  // Not set while the page sets none: the chart then reports once it does.
  const handleChartShown = useMemo(
    () =>
      onChartShown &&
      ((chart: { isKeptData: boolean; shownAt: number }) =>
        onChartShown({ ...chart, chart: isSimpleChart ? 'line' : 'candles' })),
    [isSimpleChart, onChartShown],
  );
  const marketTradingViewParams = useMarketTradingViewParams({
    tokenAddress,
    networkId,
    tokenDetail,
    tokenDetailPreview,
    isNative,
    websocketConfig,
  });
  const isTradingViewNative = shouldShowMobileNativeChart({
    isNativeChartPreferred: preferredIsTradingViewNative,
    hasTradingViewParams: Boolean(marketTradingViewParams),
    isSharePrice: priceMode === 'share',
  });
  // Only the native chart has a fullscreen mode here. Leave it when
  // TradingView takes over, e.g. once its chart params arrive.
  useEffect(() => {
    if (isChartFullscreen && !isTradingViewNative) {
      onChartFullscreenChange(false);
    }
  }, [isChartFullscreen, isTradingViewNative, onChartFullscreenChange]);
  let marketTradingViewKey = 'v2';
  if (!isTradingViewNative && marketTradingViewParams) {
    marketTradingViewKey = [
      'v2',
      marketTokenId ?? '',
      marketTradingViewParams.networkId,
      marketTradingViewParams.tokenAddress,
      marketTradingViewParams.tokenSymbol,
    ].join(':');
  }
  const [
    marketTradingViewSubIndicatorCountPersist,
    setMarketTradingViewSubIndicatorCountPersist,
  ] = useMarketTradingViewSubIndicatorCountPersistAtom();
  const hasAttemptedMarketTradingViewPersistNormalizationRef = useRef(false);
  useEffect(() => {
    if (hasAttemptedMarketTradingViewPersistNormalizationRef.current) {
      return;
    }
    if (
      normalizeMarketTradingViewSubIndicatorCountPersist(
        marketTradingViewSubIndicatorCountPersist,
      ) === marketTradingViewSubIndicatorCountPersist
    ) {
      return;
    }
    hasAttemptedMarketTradingViewPersistNormalizationRef.current = true;
    setMarketTradingViewSubIndicatorCountPersist((prev) =>
      normalizeMarketTradingViewSubIndicatorCountPersist(prev),
    );
  }, [
    marketTradingViewSubIndicatorCountPersist,
    setMarketTradingViewSubIndicatorCountPersist,
  ]);
  const marketTradingViewStorageNamespace: IMarketTradingViewStorageNamespace =
    'market';
  const persistedWebViewSubIndicatorCount = platformEnv.isNative
    ? getMarketTradingViewSubIndicatorCount({
        persistState: marketTradingViewSubIndicatorCountPersist,
        storageNamespace: marketTradingViewStorageNamespace,
      })
    : undefined;
  const { subIndicatorCount: nativeSubIndicatorCount, plotProps } =
    useMarketNativeChartLayout(isChartFullscreen);
  let initialSubIndicatorCount =
    MARKET_DETAIL_TRADING_VIEW_DEFAULT_SUB_INDICATOR_COUNT;
  if (isTradingViewNative) {
    initialSubIndicatorCount = nativeSubIndicatorCount;
  } else if (
    typeof persistedWebViewSubIndicatorCount === 'number' &&
    Number.isFinite(persistedWebViewSubIndicatorCount)
  ) {
    initialSubIndicatorCount = persistedWebViewSubIndicatorCount;
  }
  const intl = useIntl();
  const isBTCMainnet = networkUtils.isBTCMainnet(networkId);
  const nativeHyperliquidCoin =
    isBTCMainnet && isNative ? (perpsInfo?.hlTicker ?? '') : '';
  const tradingViewNativeSource = useMemo(
    () =>
      getMarketDetailTradingViewNativeSource({
        hyperliquidCoin: nativeHyperliquidCoin,
        isNative,
        marketDataSource: marketTradingViewParams?.dataSource,
        networkId,
        symbol: tokenSymbol ?? '',
        tokenAddress,
        stockId,
        priceMode,
      }),
    [
      stockId,
      priceMode,
      marketTradingViewParams?.dataSource,
      nativeHyperliquidCoin,
      isNative,
      networkId,
      tokenAddress,
      tokenSymbol,
    ],
  );
  const {
    symbol: chartHeaderSymbol,
    logoUrl: chartHeaderLogoUrl,
    logoUrls: chartHeaderLogoUrls,
  } = resolveMarketDetailHeaderIdentity({
    isStockToken: tradingViewNativeSource.kind === 'stock',
    stockSymbol: stockDetail?.symbol || stockPreview?.symbol || stockId,
    stockLogoUrl: stockDetail?.logoUrl || stockPreview?.logoUrl,
    tokenSymbol: tokenSymbol || tokenDetail?.name,
    tokenLogoUrl: tokenDetail?.logoUrl,
    tokenLogoUrls: tokenDetail?.logoUrls,
    tokenVariant: selectedTokenVariant,
  });
  // Polling can return the same logos in a new array without changing identity.
  const stableChartHeaderLogoUrlsRef = useRef(chartHeaderLogoUrls);
  if (
    stableChartHeaderLogoUrlsRef.current?.length !==
      chartHeaderLogoUrls?.length ||
    chartHeaderLogoUrls?.some(
      (url, index) => url !== stableChartHeaderLogoUrlsRef.current?.[index],
    )
  ) {
    stableChartHeaderLogoUrlsRef.current = chartHeaderLogoUrls;
  }
  const stableChartHeaderLogoUrls = stableChartHeaderLogoUrlsRef.current;
  if (isTradingViewNative) {
    marketTradingViewKey = `native:${marketTokenId ?? ''}:${getTradingViewNativeSourceKey(tradingViewNativeSource)}`;
  }
  useMarketKlineLivePrice({
    enabled: resolveMarketNativeChartFallbackQuoteEnabled({
      active,
      isTradingViewNative,
      isNativeChartMounted: isPriceSourceReady && !isSimpleChart,
      source: tradingViewNativeSource,
      isNative,
      networkId,
      tokenAddress,
    }),
    chartMode: 'pro',
    networkId,
    tokenAddress,
  });
  const useStockVariants =
    platformEnv.isNative && isStockRoute && Boolean(stockId);
  const {
    accountAddress,
    portfolioData,
    hasPortfolioAccount,
    isRefreshing,
    isPortfolioPending,
    isPortfolioFailed,
    refreshStockPortfolio,
  } = useMarketDetailPortfolioData({
    tokenAddress,
    networkId,
    tokenDetail,
    isStock: Boolean(isStockToken || isStockRoute),
    useStockVariants,
  });
  const accountMarksContext = useMemo(
    () => ({ accountAddress, networkId, tokenAddress }),
    [accountAddress, networkId, tokenAddress],
  );
  const isModalPage = useIsOverlayPage();
  const inPageDialog = useInPageDialog(
    isModalPage ? EInPageDialogType.inModalPage : EInPageDialogType.inTabPages,
  );
  const dialogRef = useRef<IDialogInstance>(null);

  const { height: windowHeight, width: windowWidth } = useTabSceneWindow();
  const { excludeStartEdgeWidth } = useContext(HeaderScrollGestureContext);
  const [containerWidth, setContainerWidth] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);
  const currencyInfo = useCurrency();
  const { top, bottom } = useSafeAreaInsets();
  const pageViewportCacheKey = getPageViewportCacheKey({
    windowWidth,
    windowHeight,
    safeAreaTop: top,
    safeAreaBottom: bottom,
    isModalPage,
    hasFooter: !disableTrade,
    isAboveTabBar: useIsMarketDetailAboveTabBar(),
  });
  const [measuredViewport, setMeasuredViewport] = useState<{
    key: string;
    height: number;
  }>(() => ({
    key: pageViewportCacheKey,
    height: platformEnv.isNative
      ? (measuredPageViewportHeights.get(pageViewportCacheKey) ?? 0)
      : 0,
  }));
  // Only the fullscreen chart leaves portrait on regular iPhones. Foldable
  // iPhones rotate the whole app, so landscape is a real page layout there.
  const preservesPortraitLayout =
    platformEnv.isNativeIOS &&
    !platformEnv.isNativeIOSPad &&
    !isFoldableIPhone();
  const preserveInlineViewport =
    preservesPortraitLayout &&
    (isChartFullscreen || windowWidth > windowHeight);
  const cachedPageViewportHeight = platformEnv.isNative
    ? (measuredPageViewportHeights.get(pageViewportCacheKey) ?? 0)
    : 0;
  let pageViewportHeight = cachedPageViewportHeight;
  if (preserveInlineViewport && measuredViewport.height > 0) {
    pageViewportHeight = measuredViewport.height;
  } else if (measuredViewport.key === pageViewportCacheKey) {
    pageViewportHeight = measuredViewport.height;
  }

  // Skip top inset for iOS modal pages, as modal has its own safe area handling
  const isIOSModalPage = platformEnv.isNativeIOS && isModalPage;

  const height = useMemo(() => {
    if (platformEnv.isNative) {
      const topInset = isIOSModalPage ? 0 : top;
      return windowHeight - topInset - bottom - 158;
    }
    return 'calc(100vh - 96px - 74px)';
  }, [bottom, top, isIOSModalPage, windowHeight]);

  const width = usePageWidth();
  const effectivePageWidth = useMemo(() => {
    if (containerWidth > 0) {
      return containerWidth;
    }
    if (typeof width === 'number' && width > 0) {
      return width;
    }
    return windowWidth;
  }, [containerWidth, width, windowWidth]);
  // Header and footer heights vary by device. Use the actual viewport after
  // the first layout, keeping Android tab geometry stable while typing.
  const usesMeasuredPageViewport = platformEnv.isNative;
  const preservesAndroidTabHeight = platformEnv.isNativeAndroid && !isModalPage;
  const layoutHeight =
    usesMeasuredPageViewport && pageViewportHeight > 0
      ? pageViewportHeight
      : height;
  const layoutPageWidth = effectivePageWidth;

  const [
    isTradingViewIndicatorsDialogOpen,
    setIsTradingViewIndicatorsDialogOpen,
  ] = useState(false);
  const [
    isTradingViewInteractionOverlayOpen,
    setIsTradingViewInteractionOverlayOpen,
  ] = useState(false);
  const [nativeIndicatorQuickBarState, setNativeIndicatorQuickBarState] =
    useState<ITradingViewNativeIndicatorQuickBarState>({
      status: 'loading',
      quickBar: null,
    });
  const { quickBar: nativeIndicatorQuickBar } = nativeIndicatorQuickBarState;
  const persistWebViewSubIndicatorCount = useCallback(
    (count: number) => {
      if (!platformEnv.isNative || isTradingViewNative) {
        return;
      }
      setMarketTradingViewSubIndicatorCountPersist((prev) =>
        setMarketTradingViewSubIndicatorCount({
          count,
          persistState: prev,
          storageNamespace: marketTradingViewStorageNamespace,
        }),
      );
    },
    [
      marketTradingViewStorageNamespace,
      setMarketTradingViewSubIndicatorCountPersist,
      isTradingViewNative,
    ],
  );
  const [tradingViewSubIndicatorCount, handleNativeSubIndicatorCountChange] =
    useTradingViewSubIndicatorCount({
      chartKey: `${marketTradingViewKey}:${marketTradingViewStorageNamespace}`,
      initialCount: initialSubIndicatorCount,
      stabilizeInitialCount: Boolean(
        platformEnv.isNative && !isTradingViewNative,
      ),
      stabilizationDelayMs:
        MARKET_DETAIL_INITIAL_SUB_INDICATOR_STABILIZATION_MS,
      onCountSettled: persistWebViewSubIndicatorCount,
    });
  const chartSubIndicatorCount = isTradingViewNative
    ? nativeSubIndicatorCount
    : tradingViewSubIndicatorCount;
  const isTradingViewScrollLocked =
    isTradingViewIndicatorsDialogOpen || isTradingViewInteractionOverlayOpen;

  const handleContainerLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number; width: number } } }) => {
      if (
        preserveInlineViewport ||
        isTransientLandscapePageLayout({
          // Android only turns landscape under the page for the fullscreen
          // chart, unless the window is landscape on its own.
          keepsPortraitLayout:
            preservesPortraitLayout || isTransientWindowRotationActive(),
          layoutWidth: event.nativeEvent.layout.width,
          windowHeight,
          windowWidth,
        })
      ) {
        return;
      }
      const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
      if (nextWidth > 0) {
        setContainerWidth((previousWidth) =>
          previousWidth === nextWidth ? previousWidth : nextWidth,
        );
      }
      if (preservesPortraitLayout && nextHeight > 0) {
        setContainerHeight((previousHeight) =>
          previousHeight === nextHeight ? previousHeight : nextHeight,
        );
      }
    },
    [
      preserveInlineViewport,
      preservesPortraitLayout,
      windowHeight,
      windowWidth,
    ],
  );

  const handlePageViewportLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number; width: number } } }) => {
      // The fullscreen canvas measures its window independently. Keep the
      // hidden page's portrait layout ready for the return transition.
      if (
        !usesMeasuredPageViewport ||
        (preservesAndroidTabHeight && Keyboard.isVisible()) ||
        preserveInlineViewport ||
        // A queued landscape layout can arrive after Dimensions is portrait.
        isTransientLandscapePageLayout({
          keepsPortraitLayout:
            preservesPortraitLayout || isTransientWindowRotationActive(),
          layoutWidth: event.nativeEvent.layout.width,
          windowHeight,
          windowWidth,
        })
      ) {
        return;
      }
      const { height: nextHeight } = event.nativeEvent.layout;
      if (nextHeight > 0) {
        if (platformEnv.isNative) {
          measuredPageViewportHeights.set(pageViewportCacheKey, nextHeight);
        }
        setMeasuredViewport((previous) =>
          previous.key === pageViewportCacheKey &&
          previous.height === nextHeight
            ? previous
            : { key: pageViewportCacheKey, height: nextHeight },
        );
      }
    },
    [
      pageViewportCacheKey,
      preserveInlineViewport,
      preservesAndroidTabHeight,
      preservesPortraitLayout,
      usesMeasuredPageViewport,
      windowHeight,
      windowWidth,
    ],
  );

  useEffect(() => {
    setIsTradingViewIndicatorsDialogOpen(false);
    setIsTradingViewInteractionOverlayOpen(false);
    if (isTradingViewNative && !platformEnv.isNative) {
      setNativeIndicatorQuickBarState({
        status: 'loading',
        quickBar: null,
      });
    }
  }, [isTradingViewNative, networkId, tokenAddress, tokenSymbol]);

  const handleIndicatorsDialogOpenChange = useCallback((isOpen: boolean) => {
    setIsTradingViewIndicatorsDialogOpen(isOpen);
  }, []);
  const handleInteractionOverlayOpenChange = useCallback((isOpen: boolean) => {
    setIsTradingViewInteractionOverlayOpen(isOpen);
  }, []);
  const handleNativeIndicatorQuickBarChange = useCallback(
    (state: ITradingViewNativeIndicatorQuickBarState) => {
      setNativeIndicatorQuickBarState(state);
    },
    [],
  );
  const tradingViewHeight = useMemo(() => {
    if (platformEnv.isNative) {
      const baseChartHeight = Math.round(
        Number(layoutHeight) *
          MARKET_DETAIL_MOBILE_TRADING_VIEW_BASE_HEIGHT_RATIO,
      );
      const fixedMainChartHeight =
        baseChartHeight +
        TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT +
        TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT -
        TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT;
      return (
        fixedMainChartHeight +
        chartSubIndicatorCount * TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT
      );
    }
    return 'calc(100vh - 96px - 74px - 250px)';
  }, [chartSubIndicatorCount, layoutHeight]);

  const shouldReserveNativeIndicatorQuickBar =
    platformEnv.isNative &&
    shouldReserveTradingViewNativeIndicatorQuickBar(
      nativeIndicatorQuickBarState,
    );

  const tradingViewChartHeight = useMemo(() => {
    if (
      typeof tradingViewHeight === 'number' &&
      shouldReserveNativeIndicatorQuickBar
    ) {
      return Math.max(
        0,
        tradingViewHeight - TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT,
      );
    }

    return tradingViewHeight;
  }, [shouldReserveNativeIndicatorQuickBar, tradingViewHeight]);

  const nativeIndicatorQuickBarContent = useMemo(() => {
    if (!shouldReserveNativeIndicatorQuickBar) {
      return nativeIndicatorQuickBar;
    }

    return (
      <Stack
        h={TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT}
        bg="$bgApp"
        overflow="hidden"
      >
        {nativeIndicatorQuickBar ? (
          <MobileIndicatorQuickBar disabled={isTradingViewScrollLocked}>
            {nativeIndicatorQuickBar}
          </MobileIndicatorQuickBar>
        ) : null}
      </Stack>
    );
  }, [
    isTradingViewScrollLocked,
    nativeIndicatorQuickBar,
    shouldReserveNativeIndicatorQuickBar,
  ]);

  const hasConvertedPriceRow = Boolean(
    platformEnv.isNative && detailKind !== 'stock' && currencyInfo.id !== 'usd',
  );
  const headerTokenKey =
    detailKind === 'stock'
      ? `stock:${stockId ?? ''}`
      : `${networkId}:${tokenAddress}:${isNative ? 'native' : 'token'}`;
  const headerHeightCacheKey = getHeaderHeightCacheKey({
    pageViewportCacheKey,
    tokenKey: headerTokenKey,
    detailKind,
    hasConvertedPriceRow,
    isSimpleChart,
    chartSubIndicatorCount,
  });

  const handleInformationHeaderLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number; width: number } } }) => {
      if (
        !platformEnv.isNative ||
        Boolean(pendingMarketAsset) ||
        isChartFullscreen ||
        (preservesAndroidTabHeight && Keyboard.isVisible()) ||
        preserveInlineViewport ||
        isTransientLandscapePageLayout({
          keepsPortraitLayout:
            preservesPortraitLayout || isTransientWindowRotationActive(),
          layoutWidth: event.nativeEvent.layout.width,
          windowHeight,
          windowWidth,
        })
      ) {
        return;
      }
      const nextHeight = Math.ceil(event.nativeEvent.layout.height);
      if (nextHeight > 0) {
        rememberMeasuredHeaderHeight(headerHeightCacheKey, nextHeight);
      }
    },
    [
      headerHeightCacheKey,
      isChartFullscreen,
      pendingMarketAsset,
      preserveInlineViewport,
      preservesAndroidTabHeight,
      preservesPortraitLayout,
      windowHeight,
      windowWidth,
    ],
  );

  const initialHeaderHeight = useMemo(() => {
    if (!platformEnv.isNative) {
      return undefined;
    }
    const cachedHeaderHeight = measuredHeaderHeights.get(headerHeightCacheKey);
    if (cachedHeaderHeight !== undefined) {
      return cachedHeaderHeight;
    }
    const priceHeaderHeight =
      detailKind === 'stock'
        ? STOCK_MOBILE_PRICE_HEADER_HEIGHT
        : DEFAULT_MOBILE_PRICE_HEADER_HEIGHT +
          (hasConvertedPriceRow ? MOBILE_CONVERTED_PRICE_ROW_HEIGHT : 0);
    if (isSimpleChart) {
      return (
        priceHeaderHeight +
        MOBILE_SIMPLE_CHART_HEIGHT +
        MOBILE_CHART_BOTTOM_SPACING +
        TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT
      );
    }
    if (typeof tradingViewHeight === 'number' && tradingViewHeight > 0) {
      return (
        priceHeaderHeight + tradingViewHeight + MOBILE_CHART_BOTTOM_SPACING
      );
    }
    return undefined;
  }, [
    detailKind,
    hasConvertedPriceRow,
    headerHeightCacheKey,
    isSimpleChart,
    tradingViewHeight,
  ]);

  const informationHeader = useMemo(() => {
    return (
      <YStack
        bg="$bgApp"
        pointerEvents="box-none"
        onLayout={handleInformationHeaderLayout}
      >
        <YStack>
          <DelayedFreeze freeze={isChartFullscreen && !platformEnv.isNativeIOS}>
            <InformationPanel
              mobileDetailKind={detailKind}
              pendingMarketAsset={pendingMarketAsset}
              isTokenDetailRequestPending={isTokenDetailRequestPending}
            />
          </DelayedFreeze>
        </YStack>
        <Stack
          position="relative"
          pb={isChartFullscreen ? 0 : MOBILE_CHART_BOTTOM_SPACING}
        >
          {!isPriceSourceReady ? (
            <YStack
              h={
                isSimpleChart
                  ? MOBILE_SIMPLE_CHART_HEIGHT +
                    TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT
                  : tradingViewHeight
              }
            >
              <ChartControlsSkeleton />
              <Stack flex={1} position="relative">
                {retryMarketAsset ? (
                  <Stack
                    flex={1}
                    alignItems="center"
                    justifyContent="center"
                    gap="$2"
                  >
                    <SizableText color="$textSubdued">
                      {intl.formatMessage({
                        id: ETranslations.global_unknown_error_retry_message,
                      })}
                    </SizableText>
                    <Button
                      testID="market-asset-detail-retry"
                      size="small"
                      variant="tertiary"
                      onPress={retryMarketAsset}
                    >
                      {intl.formatMessage({ id: ETranslations.global_retry })}
                    </Button>
                  </Stack>
                ) : (
                  <TradingViewChartLoadingMask />
                )}
              </Stack>
            </YStack>
          ) : null}
          {isPriceSourceReady && isSimpleChart ? (
            <MobileSimpleChart
              chartSelectionRef={tokenChartSelectionRef}
              marketAssetId={marketTokenId}
              onChartShown={handleChartShown}
              tokenScopeKey={`${networkId}|${tokenAddress}|${String(isNative)}`}
            />
          ) : null}
          {!isPriceSourceReady || isSimpleChart ? null : (
            <Stack h={tradingViewChartHeight} overflow="hidden">
              {(() => {
                if (isTradingViewNative) {
                  return networkId ||
                    tradingViewNativeSource.kind === 'stock' ? (
                    <TradingViewNative
                      key={marketTradingViewKey}
                      testID={MarketTestIDs.detailChart}
                      {...plotProps}
                      source={tradingViewNativeSource}
                      useFullscreenOverlay={platformEnv.isWeb || undefined}
                      accountMarksContext={
                        tradingViewNativeSource.kind === 'stock'
                          ? undefined
                          : accountMarksContext
                      }
                      onPriceUpdate={handleNativeChartPriceUpdate}
                      onChartShown={handleChartShown}
                      enablePreviousClose={isStockDetailChart}
                      previousClose={stockPreviousClose}
                      enableNativeChartSettings
                      prioritizePageScroll
                      nativeChartSettingsInToolbar={
                        platformEnv.isNative || platformEnv.isWeb
                      }
                      showNativeIndicatorQuickBar={platformEnv.isNative}
                      onNativeIndicatorQuickBarChange={
                        platformEnv.isNative
                          ? handleNativeIndicatorQuickBarChange
                          : undefined
                      }
                      maxSelectableSubIndicatorCount={
                        MARKET_DETAIL_MOBILE_TRADING_VIEW_MAX_SELECTABLE_SUB_INDICATOR_COUNT
                      }
                      nativeControlsLayoutMode="mobile"
                      mobileToolbarExtra={
                        <>
                          {!isChartFullscreen ? (
                            <MobileChartModeControl />
                          ) : null}
                          {platformEnv.isWeb ? (
                            <IconButton
                              testID="market-mobile-chart-fullscreen-toggle"
                              size="small"
                              variant="tertiary"
                              icon={
                                isChartFullscreen
                                  ? 'TradingViewExitFullscreenCustom'
                                  : 'TradingViewFullscreenCustom'
                              }
                              title={intl.formatMessage({
                                id: isChartFullscreen
                                  ? ETranslations.global_collapse
                                  : ETranslations.global_expand,
                              })}
                              onPress={() =>
                                onChartFullscreenChange?.(!isChartFullscreen)
                              }
                            />
                          ) : null}
                        </>
                      }
                      isNativeChartFullscreen={isChartFullscreen}
                      nativeChartFullscreenHeader={
                        platformEnv.isNative && chartHeaderSymbol ? (
                          <TradingViewNativeTokenHeader
                            name={chartHeaderSymbol}
                            tokenImageUri={chartHeaderLogoUrl}
                            tokenImageUris={stableChartHeaderLogoUrls}
                          />
                        ) : undefined
                      }
                      isChartSwitchDisabled={
                        priceMode === 'share' || !marketTradingViewParams
                      }
                      onChartSwitch={onChartSwitch}
                      onIntervalSelect={onNativeChartIntervalSelect}
                      onNativeChartFullscreenChange={onChartFullscreenChange}
                    />
                  ) : (
                    // Same controls row + masked canvas the chart mounts with.
                    <YStack h="100%">
                      <ChartControlsSkeleton />
                      <Stack flex={1} position="relative">
                        <TradingViewChartLoadingMask />
                      </Stack>
                    </YStack>
                  );
                }

                if (!marketTradingViewParams) {
                  return null;
                }

                if (platformEnv.isNativeAndroid || platformEnv.isNativeIOS) {
                  return (
                    <MobileMarketTradingView
                      key={marketTradingViewKey}
                      tokenAddress={marketTradingViewParams.tokenAddress}
                      networkId={marketTradingViewParams.networkId}
                      tokenSymbol={marketTradingViewParams.tokenSymbol}
                      decimal={marketTradingViewParams.decimal}
                      dataSource={marketTradingViewParams.dataSource}
                      storageNamespace={marketTradingViewStorageNamespace}
                      intervalStorageNamespace={getTradingViewNativeIntervalStorageNamespace(
                        tradingViewNativeSource,
                      )}
                      pageWidth={layoutPageWidth}
                      onChartSwitch={onChartSwitch}
                      onNativeIndicatorQuickBarChange={
                        handleNativeIndicatorQuickBarChange
                      }
                      onNativeSubIndicatorCountChange={
                        handleNativeSubIndicatorCountChange
                      }
                      onIndicatorsDialogOpenChange={
                        handleIndicatorsDialogOpenChange
                      }
                      onInteractionOverlayOpenChange={
                        handleInteractionOverlayOpenChange
                      }
                    />
                  );
                }
                return (
                  <LazyMobileMarketTradingView
                    intervalStorageNamespace={getTradingViewNativeIntervalStorageNamespace(
                      tradingViewNativeSource,
                    )}
                    tokenAddress={marketTradingViewParams.tokenAddress}
                    networkId={marketTradingViewParams.networkId}
                    tokenSymbol={marketTradingViewParams.tokenSymbol}
                    decimal={marketTradingViewParams.decimal}
                    dataSource={marketTradingViewParams.dataSource}
                    pageWidth={layoutPageWidth}
                    mobileToolbarExtra={<MobileChartModeControl />}
                    onChartSwitch={onChartSwitch}
                  />
                );
              })()}
            </Stack>
          )}
          {/* Reserve the async quick bar until its availability is known. */}
          {!isPriceSourceReady || isSimpleChart
            ? null
            : nativeIndicatorQuickBarContent}
          {platformEnv.isNativeIOS &&
          isPriceSourceReady &&
          !isTradingViewNative &&
          !isChartFullscreen &&
          !isSimpleChart ? (
            <View
              style={{
                position: 'absolute',
                start: 0,
                top: 50,
                bottom: 0,
                width: excludeStartEdgeWidth,
                zIndex: 9999,
              }}
            />
          ) : null}
        </Stack>
      </YStack>
    );
  }, [
    excludeStartEdgeWidth,
    accountMarksContext,
    chartHeaderLogoUrl,
    chartHeaderSymbol,
    detailKind,
    handleIndicatorsDialogOpenChange,
    handleInformationHeaderLayout,
    handleInteractionOverlayOpenChange,
    handleNativeChartPriceUpdate,
    handleNativeIndicatorQuickBarChange,
    handleNativeSubIndicatorCountChange,
    intl,
    isTokenDetailRequestPending,
    isChartFullscreen,
    isNative,
    handleChartShown,
    isPriceSourceReady,
    isSimpleChart,
    isStockDetailChart,
    isTradingViewNative,
    layoutPageWidth,
    marketTokenId,
    pendingMarketAsset,
    retryMarketAsset,
    marketTradingViewKey,
    marketTradingViewParams,
    marketTradingViewStorageNamespace,
    nativeIndicatorQuickBarContent,
    plotProps,
    networkId,
    onChartFullscreenChange,
    onChartSwitch,
    onNativeChartIntervalSelect,
    stockPreviousClose,
    stableChartHeaderLogoUrls,
    priceMode,
    tokenAddress,
    tradingViewNativeSource,
    tradingViewChartHeight,
    tradingViewHeight,
  ]);

  const renderInformationHeader = useCallback(
    () => informationHeader,
    [informationHeader],
  );

  const hasSwapContract = hasMarketContractAddress(tokenDetail?.address);
  const toSwapPanelToken = useMemo(() => {
    return {
      networkId,
      contractAddress: hasSwapContract ? tokenDetail?.address || '' : '',
      symbol: tokenDetail?.symbol || '',
      decimals: tokenDetail?.decimals ?? 0,
      logoURI: tokenDetail?.logoUrl,
      price: tokenDetail?.price,
      isNative: Boolean(tokenDetail?.isNative) || isNative || !hasSwapContract,
      isStock: Boolean(isStockToken || isStockRoute),
      stock: buildMarketStockTokenMetadata(tokenDetail?.stock, stockId),
    };
  }, [
    networkId,
    hasSwapContract,
    tokenDetail?.address,
    tokenDetail?.decimals,
    tokenDetail?.logoUrl,
    tokenDetail?.price,
    tokenDetail?.symbol,
    tokenDetail?.isNative,
    isNative,
    isStockToken,
    isStockRoute,
    stockId,
    tokenDetail?.stock,
  ]);
  const isSwapTokenReady = Boolean(
    tokenDetail &&
    isMatchingMarketTokenIdentity(tokenDetail, {
      tokenAddress,
      networkId,
      isNative,
    }),
  );
  const isSwapExecutionReady = isMarketTokenDecimalsReady(tokenDetail);

  const showSwapDialog = (swapToken?: ISwapToken) => {
    if (!isSwapTokenReady || !isSwapExecutionReady) {
      return;
    }
    if (swapToken) {
      dialogRef.current = inPageDialog.show({
        onClose: () => {
          appEventBus.emit(
            EAppEventBusNames.SwapPanelDismissKeyboard,
            undefined,
          );
          void dismissKeyboardWithDelay(100);
        },
        title: intl.formatMessage({ id: ETranslations.global_swap }),
        showFooter: false,
        showExitButton: true,
        renderContent: (
          <View>
            <AccountSelectorProviderMirror
              config={{
                sceneName: EAccountSelectorSceneName.home,
                sceneUrl: '',
              }}
              enabledNum={[0]}
            >
              <MarketWatchListProviderMirrorV2
                storeName={EJotaiContextStoreNames.marketWatchListV2}
              >
                <LazySwapPanelWrap
                  isStock={swapToken.isStock}
                  onCloseDialog={() => dialogRef.current?.close()}
                />
              </MarketWatchListProviderMirrorV2>
            </AccountSelectorProviderMirror>
          </View>
        ),
      });
    }
  };

  // Resolve the complete button group before revealing it. Chart rendering
  // remains independent, and unknown support never creates a phantom entry.
  let swapPanelFooter: ReactNode = <MarketDetailTabBarSpacer />;
  if (!disableTrade) {
    swapPanelFooter =
      footerMode && !pendingMarketAsset ? (
        <LazySwapPanel
          swapToken={toSwapPanelToken}
          portfolioData={portfolioData}
          onShowSwapDialog={showSwapDialog}
          isPortfolioPending={isPortfolioPending}
          isPortfolioIncomplete={useStockVariants && isPortfolioFailed}
          onRefreshPortfolio={refreshStockPortfolio}
          executionReady={isSwapTokenReady && isSwapExecutionReady}
          footerMode={footerMode}
          mobileLayout
          detailKind={detailKind}
          onPerps={handleOpenPerps}
          perpsDisabled={perpDisabled || !perpsInfo?.hlTicker}
        />
      ) : (
        <SwapPanelFooterSkeleton />
      );
  }

  // Stock headers have a stable skeleton and do not depend on token-variant metadata.
  if (
    platformEnv.isNative &&
    detailKind !== 'stock' &&
    !pendingMarketAsset &&
    (isLayoutPending || isInitialContentPending)
  ) {
    return (
      <Stack
        flex={1}
        bg="$bgApp"
        alignItems="center"
        justifyContent="center"
        testID="market-detail-initial-loading"
      >
        <Spinner size="large" />
        {isLayoutPending || routeIsNative ? null : (
          <TokenSecurityRequest
            tokenAddress={routeTokenAddress}
            networkId={routeNetworkId}
          />
        )}
      </Stack>
    );
  }

  // Keep the iPhone chart owner's layout intact while its canvas is in the
  // fullscreen host. display:none collapses it and causes extra layout work.
  return (
    <YStack flex={1} overflow="hidden" onLayout={handleContainerLayout}>
      <YStack
        flex={preservesPortraitLayout && containerHeight > 0 ? undefined : 1}
        height={
          preservesPortraitLayout && containerHeight > 0
            ? containerHeight
            : undefined
        }
        width={preservesPortraitLayout ? layoutPageWidth : undefined}
        display={
          isChartFullscreen && !platformEnv.isNativeIOS ? 'none' : undefined
        }
        pointerEvents={isChartFullscreen ? 'none' : 'auto'}
        accessibilityElementsHidden={isChartFullscreen}
        overflow="hidden"
        bg="$bgApp"
      >
        <YStack flex={1} overflow="hidden" onLayout={handlePageViewportLayout}>
          {/* Let the viewport shrink around the keyboard without resizing its tabs. */}
          <YStack
            flex={preservesAndroidTabHeight ? undefined : 1}
            height={preservesAndroidTabHeight ? layoutHeight : undefined}
          >
            <MobileInformationTabs
              initialHeaderHeight={initialHeaderHeight}
              freezeContent={isChartFullscreen && !platformEnv.isNativeIOS}
              renderHeader={renderInformationHeader}
              pendingHeader={informationHeader}
              scrollEnabled={!isChartFullscreen && !isTradingViewScrollLocked}
              portfolioData={portfolioData}
              accountAddress={accountAddress}
              hasPortfolioAccount={hasPortfolioAccount}
              isRefreshing={isRefreshing}
              isPortfolioPending={isPortfolioPending}
              isPortfolioFailed={isPortfolioFailed}
              tokenLogoUrl={tokenDetail?.logoUrl}
              detailKind={detailKind}
              marketAssetDetail={marketAssetDetail}
              tokenIdentity={informationTabsTokenIdentity}
              isMarketAssetDetailLoading={
                Boolean(pendingMarketAsset) || isMarketAssetDetailLoading
              }
            />
          </YStack>
        </YStack>
        <DelayedFreeze freeze={isChartFullscreen && !platformEnv.isNativeIOS}>
          {swapPanelFooter}
        </DelayedFreeze>
      </YStack>
    </YStack>
  );
}
