import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { noop } from 'lodash';
import { useIntl } from 'react-intl';
import {
  type GestureResponderEvent,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import type { IDialogInstance, IScrollViewRef } from '@onekeyhq/components';
import {
  DelayedFreeze,
  Divider,
  EInPageDialogType,
  HeaderScrollGestureWrapper,
  ScrollView,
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
} from '@onekeyhq/components';
import { TabBar } from '@onekeyhq/components/src/composite/TabBar';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { TradingViewChartLoadingMask } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartLoadingMask';
import { TradingViewNative } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { TRADING_VIEW_NATIVE_SUB_INDICATOR_PANE_HEIGHT } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/chartConstants';
import { getTradingViewNativeIntervalStorageNamespace } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import type { ITradingViewNativeIntervalStorageNamespace } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import {
  getTradingViewNativeSubIndicatorInstances,
  normalizeTradingViewNativeIndicatorSettings,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/indicatorSettingsAdapter';
import { shouldReserveTradingViewNativeIndicatorQuickBar } from '@onekeyhq/kit/src/components/TradingView/TradingViewV2';
import type { ITradingViewNativeIndicatorQuickBarState } from '@onekeyhq/kit/src/components/TradingView/TradingViewV2';
import {
  TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT,
  TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls';
import type { IMarketKLineDataFallback } from '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketKLineData';
import { useMobileTabTouchScrollBridge } from '@onekeyhq/kit/src/hooks/useMobileTabTouchScrollBridge';
import {
  EJotaiContextStoreNames,
  useMarketTradingViewIndicatorSettingsPersistAtom,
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
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { MarketWatchListProviderMirrorV2 } from '../../MarketWatchListProviderMirrorV2';
import { MarketTestIDs } from '../../testIDs';
import { useMarketDetailChartAnalytics } from '../../utils/marketDetailAnalytics';
import { InformationPanel } from '../components/InformationPanel/InformationPanel';
import { usePortfolioData } from '../components/InformationTabs/components/Portfolio/hooks/usePortfolioData';
import { useNetworkAccount } from '../components/InformationTabs/hooks/useNetworkAccount';
import { MobileInformationTabs } from '../components/InformationTabs/layout/legacyMobileInformationTabs';
import { LazyMobileMarketTradingView } from '../components/MarketTradingView/LazyMarketTradingView';
import { PerpetualTradingBanner } from '../components/PerpetualTradingBanner/PerpetualTradingBanner';
import { useStockDetail } from '../hooks/StockDetailContext';
import { useMarketDetailDisplayData } from '../hooks/useMarketDetailDisplayData';
import { useMarketNativeChartPriceUpdate } from '../hooks/useMarketNativeChartPriceUpdate';
import { useMarketTradingViewParams } from '../hooks/useTokenDetail';
import { useTradingViewSubIndicatorCount } from '../hooks/useTradingViewSubIndicatorCount';
import { getMarketDetailTradingViewNativeSource } from '../utils/getMarketDetailTradingViewNativeSource';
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

import { shouldShowMobileNativeChart } from './mobileChartVisibility';

import type { SwapPanel } from '../components/SwapPanel/legacySwapPanel';
import type { SwapPanelWrap } from '../components/SwapPanel/SwapPanelWrap';

type ISwapPanelProps = ComponentProps<typeof SwapPanel>;
type ISwapPanelWrapProps = ComponentProps<typeof SwapPanelWrap>;
type ITokenActivityOverviewProps = {
  pl?: string;
  pr?: string;
  px?: string;
};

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

// Large Button: 12pt vertical padding x2, 24pt line, 1pt border x2.
const SWAP_PANEL_BUTTON_HEIGHT = 50;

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
  const { bottom } = useSafeAreaInsets();
  return (
    <YStack testID="market-detail-swap-panel-skeleton">
      <Divider />
      <XStack px="$5" pt="$2.5" gap="$2" alignItems="center">
        <SizableText size="$bodySmMedium">
          {intl.formatMessage({
            id: ETranslations.dexmarket_details_myposition,
          })}
        </SizableText>
        <Skeleton.BodySm w={40} />
      </XStack>
      <XStack px="$5" pb={bottom || '$4'} pt="$2.5" gap="$2.5">
        <Stack flex={1}>
          <Skeleton h={SWAP_PANEL_BUTTON_HEIGHT} radius="round" />
        </Stack>
        <Stack flex={1}>
          <Skeleton h={SWAP_PANEL_BUTTON_HEIGHT} radius="round" />
        </Stack>
      </XStack>
    </YStack>
  );
}

const swapPanelLoadingFallback = <ModuleLoadingFallback minHeight={96} />;
const swapPanelFooterLoadingFallback = platformEnv.isNative ? (
  <SwapPanelFooterSkeleton />
) : (
  swapPanelLoadingFallback
);
const overviewLoadingFallback = <ModuleLoadingFallback minHeight={240} />;

// The pages viewport is only known after layout. Remember it per window and
// page shape so later iOS detail pages size their chart on the first frame.
const measuredPageViewportHeights = new Map<string, number>();

function getPageViewportCacheKey({
  windowWidth,
  windowHeight,
  isModalPage,
  hasFooter,
}: {
  windowWidth: number;
  windowHeight: number;
  isModalPage: boolean;
  hasFooter: boolean;
}) {
  return [
    windowWidth,
    windowHeight,
    isModalPage ? 'modal' : 'page',
    hasFooter ? 'footer' : 'plain',
  ].join(':');
}

const LazySwapPanel = LazyLoad<ISwapPanelProps>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-swap-panel" */ '../components/SwapPanel/legacySwapPanel'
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

const LazyTokenActivityOverview = LazyLoad<ITokenActivityOverviewProps>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-token-activity-overview" */ '../components/TokenActivityOverview/TokenActivityOverview'
    ).then(({ TokenActivityOverview }) => ({
      default: TokenActivityOverview,
    })),
  undefined,
  overviewLoadingFallback,
);

const LazyTokenOverview = LazyLoad<Record<string, never>>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-token-overview" */ '../components/TokenOverview/TokenOverview'
    ).then(({ TokenOverview }) => ({
      default: TokenOverview,
    })),
  undefined,
  overviewLoadingFallback,
);

const LazyStockTokenOverview = LazyLoad<Record<string, never>>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-stock-token-overview" */ '../components/TokenOverview/StockTokenOverview'
    ).then(({ StockTokenOverview }) => ({
      default: StockTokenOverview,
    })),
  undefined,
  overviewLoadingFallback,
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
  isLayoutPending?: boolean;
  isInitialContentPending?: boolean;
  disablePerpsBanner?: boolean;
  disableTrade?: boolean;
  isChartFullscreen: boolean;
  isTradingViewNative: boolean;
  onChartFullscreenChange: (isFullscreen: boolean) => void;
  onChartSwitch: () => void;
  isNative?: boolean;
  networkId?: string;
  tokenAddress?: string;
  marketTokenId?: string;
  marketTokenCategory?: string;
}

export function MobileLayout({
  isLayoutPending,
  isInitialContentPending,
  disablePerpsBanner,
  disableTrade,
  isChartFullscreen,
  isTradingViewNative: preferredIsTradingViewNative,
  onChartFullscreenChange,
  onChartSwitch,
  isNative: routeIsNative = false,
  networkId: routeNetworkId = '',
  tokenAddress: routeTokenAddress = '',
  marketTokenId,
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
  const { isStockRoute, selectedTokenVariant, stockDetail, stockId } =
    useStockDetail();
  const networkId =
    selectedTokenVariant?.networkId || storeNetworkId || routeNetworkId;
  const tokenAddress =
    selectedTokenVariant?.contractAddress ||
    (storeNetworkId ? storeTokenAddress : routeTokenAddress);
  const isNative =
    networkId === routeNetworkId && tokenAddress === routeTokenAddress
      ? routeIsNative
      : storeIsNative;
  const tokenSymbol = tokenDetail?.symbol;
  // Stock detail charts offer Prev close; the mobile chart always plots the
  // token price.
  const isStockDetailChart = isStockRoute && Boolean(stockId);
  const stockPreviousClose = isStockDetailChart
    ? getMarketStockChartPreviousClose({
        priceSource: 'token',
        stockDetail,
        selectedTokenVariant,
        tokenDetail,
        tokenDetailNetworkId: storeNetworkId,
      })
    : undefined;
  const handleNativeChartPriceUpdate = useMarketNativeChartPriceUpdate({
    networkId,
    tokenAddress,
  });
  const marketTradingViewParams = useMarketTradingViewParams({
    tokenAddress,
    networkId,
    tokenDetail,
    tokenDetailPreview,
    isNative,
    websocketConfig,
  });
  const onNativeChartIntervalSelect =
    useMarketDetailChartAnalytics()?.onNativeChartIntervalSelect;
  const isTradingViewNative = shouldShowMobileNativeChart({
    isNativeChartPreferred: preferredIsTradingViewNative,
    hasTradingViewParams: Boolean(marketTradingViewParams),
    // This chart always plots the token price.
    isSharePrice: false,
  });
  let marketTradingViewKey = 'v2';
  if (isTradingViewNative) {
    marketTradingViewKey = [
      'native',
      marketTokenId ?? '',
      networkId,
      tokenAddress,
    ].join(':');
  } else if (marketTradingViewParams) {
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
  const [nativeIndicatorSettings] =
    useMarketTradingViewIndicatorSettingsPersistAtom();
  // Size the container from the same settings the native chart renders. Its
  // count callback runs after paint, which would resize the chart a frame late.
  const nativeSubIndicatorCount = useMemo(
    () =>
      getTradingViewNativeSubIndicatorInstances(
        normalizeTradingViewNativeIndicatorSettings(nativeIndicatorSettings),
      ).length,
    [nativeIndicatorSettings],
  );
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
      }),
    [
      marketTradingViewParams?.dataSource,
      nativeHyperliquidCoin,
      isNative,
      networkId,
      tokenAddress,
      tokenSymbol,
    ],
  );
  const { networkAccount, accountAddress, xpub } = useNetworkAccount(networkId);
  const accountMarksContext = useMemo(
    () => ({ accountAddress, networkId, tokenAddress }),
    [accountAddress, networkId, tokenAddress],
  );

  const { portfolioData, isPortfolioPending, isPortfolioFailed } =
    usePortfolioData({
      tokenAddress,
      networkId,
      accountAddress,
      accountId: networkAccount?.id,
      tokenDetail,
      xpub,
      isStock: Boolean(isStockToken || isStockRoute),
    });
  const tabNames = useMemo(
    () => [
      intl.formatMessage({ id: ETranslations.market_chart }),
      intl.formatMessage({ id: ETranslations.global_overview }),
    ],
    [intl],
  );
  const isModalPage = useIsOverlayPage();
  const inPageDialog = useInPageDialog(
    isModalPage ? EInPageDialogType.inModalPage : EInPageDialogType.inTabPages,
  );
  const dialogRef = useRef<IDialogInstance>(null);

  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(0);
  const pageViewportCacheKey = getPageViewportCacheKey({
    windowWidth,
    windowHeight,
    isModalPage,
    hasFooter: !disableTrade,
  });
  const [pageViewportHeight, setPageViewportHeight] = useState(() =>
    platformEnv.isNativeIOS
      ? (measuredPageViewportHeights.get(pageViewportCacheKey) ?? 0)
      : 0,
  );
  const { top, bottom } = useSafeAreaInsets();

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
  // iOS sizes pages from the measured viewport: its header and footer heights
  // vary by OS version, so the estimate above only covers the first layout
  // pass. Android keeps the estimate on tab pages because adjustResize shrinks
  // the measured viewport while a keyboard is up; its overlays already hide
  // the main tab bar, so they use the actual page viewport.
  const usesMeasuredPageViewport =
    platformEnv.isNativeIOS ||
    (platformEnv.isNativeAndroid && isModalPage) ||
    // The extension's read-only chart modal does not have a trade footer.
    (platformEnv.isExtension && disableTrade);
  const layoutHeight =
    usesMeasuredPageViewport && pageViewportHeight > 0
      ? pageViewportHeight
      : height;
  const layoutPageWidth = effectivePageWidth;

  const scrollViewRef = useRef<IScrollViewRef>(null);
  const focusedTab = useSharedValue(tabNames[0]);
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
  const secondTabTouchStartRef = useRef<{
    pageX: number;
    pageY: number;
  } | null>(null);

  const handleTabChange = useCallback(
    (tabName: string) => {
      focusedTab.value = tabName;
      scrollViewRef.current?.scrollTo({
        x: layoutPageWidth * tabNames.indexOf(tabName),
        animated: true,
      });
    },
    [focusedTab, layoutPageWidth, tabNames],
  );

  const handleContainerLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number; width: number } } }) => {
      const { width: nextWidth } = event.nativeEvent.layout;
      if (nextWidth > 0) {
        setContainerWidth((previousWidth) =>
          previousWidth === nextWidth ? previousWidth : nextWidth,
        );
      }
    },
    [],
  );

  const handlePageViewportLayout = useCallback(
    (event: { nativeEvent: { layout: { height: number } } }) => {
      if (!usesMeasuredPageViewport) {
        return;
      }
      const { height: nextHeight } = event.nativeEvent.layout;
      if (nextHeight > 0) {
        if (platformEnv.isNativeIOS) {
          measuredPageViewportHeights.set(pageViewportCacheKey, nextHeight);
        }
        setPageViewportHeight((previousHeight) =>
          previousHeight === nextHeight ? previousHeight : nextHeight,
        );
      }
    },
    [pageViewportCacheKey, usesMeasuredPageViewport],
  );

  useEffect(() => {
    const activeTabIndex = tabNames.indexOf(focusedTab.value);
    if (
      activeTabIndex < 0 ||
      typeof layoutPageWidth !== 'number' ||
      layoutPageWidth <= 0
    ) {
      return;
    }

    // Keep horizontal pages aligned after fold/unfold or split-width changes.
    const alignTimer = setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        x: layoutPageWidth * activeTabIndex,
        animated: false,
      });
    }, 0);

    return () => clearTimeout(alignTimer);
  }, [focusedTab, layoutPageWidth, tabNames]);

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
  const handleHeaderHorizontalSwipe = useCallback(
    (direction: 'left' | 'right') => {
      const currentIndex = tabNames.indexOf(focusedTab.value);
      if (currentIndex < 0) {
        return;
      }
      const offset = direction === 'left' ? 1 : -1;
      const nextIndex = Math.min(
        tabNames.length - 1,
        Math.max(0, currentIndex + offset),
      );
      if (nextIndex === currentIndex) {
        return;
      }
      handleTabChange(tabNames[nextIndex]);
    },
    [focusedTab, handleTabChange, tabNames],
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

  const handleSecondTabTouchStart = useCallback(
    (event: GestureResponderEvent) => {
      const { pageX, pageY } = event.nativeEvent;
      secondTabTouchStartRef.current = { pageX, pageY };
    },
    [],
  );

  const handleSecondTabTouchEnd = useCallback(
    (event: GestureResponderEvent) => {
      const start = secondTabTouchStartRef.current;
      secondTabTouchStartRef.current = null;
      if (!start) {
        return;
      }

      const { pageX, pageY } = event.nativeEvent;
      const deltaX = pageX - start.pageX;
      const deltaY = pageY - start.pageY;

      if (Math.abs(deltaX) < 36 || Math.abs(deltaX) <= Math.abs(deltaY)) {
        return;
      }

      handleHeaderHorizontalSwipe(deltaX < 0 ? 'left' : 'right');
    },
    [handleHeaderHorizontalSwipe],
  );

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

  const informationHeader = useMemo(() => {
    const chartAreaHorizontalSwipeHandler =
      isTradingViewNative || platformEnv.isNativeAndroid
        ? undefined
        : handleHeaderHorizontalSwipe;
    const chartAreaPanFailOffsetX: [number, number] =
      isTradingViewNative || platformEnv.isNativeAndroid
        ? [-12, 12]
        : [-40, 40];
    const chartAreaExcludeRightEdgeRatio = platformEnv.isNativeAndroid
      ? 0.16
      : 0.1;

    return (
      <YStack bg="$bgApp" pointerEvents="box-none">
        <HeaderScrollGestureWrapper
          disabled={isChartFullscreen}
          panActiveOffsetY={[-4, 4]}
          scrollScale={1}
          onHorizontalSwipe={handleHeaderHorizontalSwipe}
          horizontalSwipeThreshold={36}
        >
          <YStack>
            <DelayedFreeze freeze={isChartFullscreen}>
              <PerpetualTradingBanner
                px="$5"
                stableLayout={platformEnv.isNative}
                disabled={disablePerpsBanner}
              />
              <InformationPanel />
            </DelayedFreeze>
          </YStack>
        </HeaderScrollGestureWrapper>
        <Stack position="relative">
          <HeaderScrollGestureWrapper
            disabled={isChartFullscreen || isTradingViewScrollLocked}
            panActiveOffsetY={[-4, 4]}
            panFailOffsetX={chartAreaPanFailOffsetX}
            excludeRightEdgeRatio={chartAreaExcludeRightEdgeRatio}
            excludeBottomEdgeHeight={
              isTradingViewNative
                ? 0
                : TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT
            }
            scrollScale={1.2}
            verticalPanMaxPointers={isTradingViewNative ? 1 : undefined}
            onHorizontalSwipe={chartAreaHorizontalSwipeHandler}
            horizontalSwipeThreshold={24}
            horizontalSwipeVelocityThreshold={900}
            simultaneousWithNativeGesture
            cancelChildTouches={false}
          >
            <Stack h={tradingViewChartHeight} overflow="hidden">
              {(() => {
                if (isTradingViewNative) {
                  return networkId ? (
                    <TradingViewNative
                      key={marketTradingViewKey}
                      testID={MarketTestIDs.detailChart}
                      source={tradingViewNativeSource}
                      accountMarksContext={accountMarksContext}
                      onPriceUpdate={handleNativeChartPriceUpdate}
                      enablePreviousClose={isStockDetailChart}
                      previousClose={stockPreviousClose}
                      enableNativeChartSettings
                      nativeChartSettingsInToolbar={platformEnv.isNative}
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
                      isNativeChartFullscreen={isChartFullscreen}
                      isChartSwitchDisabled={!marketTradingViewParams}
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
                    onChartSwitch={onChartSwitch}
                  />
                );
              })()}
            </Stack>
          </HeaderScrollGestureWrapper>
          {/* Reserve the async quick bar until its availability is known. */}
          {nativeIndicatorQuickBarContent}
          {platformEnv.isNativeIOS && !isChartFullscreen ? (
            <View
              style={{
                position: 'absolute',
                left: 0,
                top: 50,
                bottom: 0,
                width: 20,
                zIndex: 9999,
              }}
            />
          ) : null}
        </Stack>
      </YStack>
    );
  }, [
    accountMarksContext,
    disablePerpsBanner,
    handleHeaderHorizontalSwipe,
    handleIndicatorsDialogOpenChange,
    handleInteractionOverlayOpenChange,
    handleNativeChartPriceUpdate,
    handleNativeIndicatorQuickBarChange,
    handleNativeSubIndicatorCountChange,
    isChartFullscreen,
    isStockDetailChart,
    isTradingViewScrollLocked,
    isTradingViewNative,
    layoutPageWidth,
    marketTradingViewKey,
    marketTradingViewParams,
    marketTradingViewStorageNamespace,
    nativeIndicatorQuickBarContent,
    networkId,
    onChartFullscreenChange,
    onChartSwitch,
    onNativeChartIntervalSelect,
    stockPreviousClose,
    tradingViewNativeSource,
    tradingViewChartHeight,
  ]);

  const renderInformationHeader = useCallback(
    () => informationHeader,
    [informationHeader],
  );

  const renderItem = useCallback(
    ({ index }: { index: number }) => {
      if (index === 0) {
        return (
          <YStack flex={1} height={layoutHeight}>
            <MobileInformationTabs
              containerWidth={layoutPageWidth}
              freezeContent={isChartFullscreen}
              onScrollEnd={noop}
              renderHeader={renderInformationHeader}
              pendingHeader={informationHeader}
              scrollEnabled={!isChartFullscreen && !isTradingViewScrollLocked}
              portfolioData={portfolioData}
              isPortfolioPending={isPortfolioPending}
              isPortfolioFailed={isPortfolioFailed}
              tokenLogoUrl={tokenDetail?.logoUrl}
            />
          </YStack>
        );
      }
      return (
        <YStack flex={1} height={layoutHeight}>
          <DelayedFreeze freeze={isChartFullscreen}>
            <ScrollView
              onTouchStart={handleSecondTabTouchStart}
              onTouchEnd={handleSecondTabTouchEnd}
            >
              {isStockToken ? (
                <LazyStockTokenOverview />
              ) : (
                <>
                  <LazyTokenOverview />
                  {isBTCMainnet ? null : <LazyTokenActivityOverview />}
                </>
              )}
              <Stack h={100} w="100%" />
            </ScrollView>
          </DelayedFreeze>
        </YStack>
      );
    },
    [
      layoutPageWidth,
      isChartFullscreen,
      layoutHeight,
      renderInformationHeader,
      informationHeader,
      isTradingViewScrollLocked,
      portfolioData,
      isPortfolioPending,
      isPortfolioFailed,
      tokenDetail?.logoUrl,
      handleSecondTabTouchStart,
      handleSecondTabTouchEnd,
      isStockToken,
      isBTCMainnet,
    ],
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

  // The footer keeps its place from the first frame: the buttons never move,
  // they only go from disabled to enabled once the detail confirms both that
  // this is the token on screen and that Swap has the decimals it needs.
  const swapPanelFooter: ReactNode = disableTrade ? null : (
    <LazySwapPanel
      swapToken={toSwapPanelToken}
      portfolioData={portfolioData}
      onShowSwapDialog={showSwapDialog}
      executionReady={isSwapTokenReady && isSwapExecutionReady}
    />
  );

  // Reveal quotes and the chart only after the first detail request has
  // also determined whether the perps banner exists. Polling keeps them mounted.
  if (platformEnv.isNative && (isLayoutPending || isInitialContentPending)) {
    return (
      <Stack
        flex={1}
        bg="$bgApp"
        alignItems="center"
        justifyContent="center"
        testID="market-detail-initial-loading"
      >
        <Spinner size="large" />
      </Stack>
    );
  }

  return (
    <YStack
      flex={1}
      display={isChartFullscreen ? 'none' : undefined}
      overflow="hidden"
      bg="$bgApp"
      onLayout={handleContainerLayout}
    >
      <TabBar
        divider={false}
        onTabPress={handleTabChange}
        tabNames={tabNames}
        focusedTab={focusedTab}
      />
      <ScrollView
        horizontal
        ref={scrollViewRef}
        flex={1}
        scrollEnabled={false}
        onLayout={handlePageViewportLayout}
      >
        {tabNames.map((_, index) => (
          <YStack
            key={index}
            h={layoutHeight}
            overflow="hidden"
            w={layoutPageWidth}
          >
            {renderItem({ index })}
          </YStack>
        ))}
      </ScrollView>
      <DelayedFreeze freeze={isChartFullscreen}>
        {swapPanelFooter}
      </DelayedFreeze>
    </YStack>
  );
}
