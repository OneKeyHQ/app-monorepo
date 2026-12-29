import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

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
  EInPageDialogType,
  HeaderScrollGestureWrapper,
  ScrollView,
  Skeleton,
  Spinner,
  Stack,
  XStack,
  YStack,
  useInPageDialog,
  useIsOverlayPage,
  usePageWidth,
} from '@onekeyhq/components';
import { TabBar } from '@onekeyhq/components/src/composite/TabBar';
import { AccountSelectorProviderMirror } from '@onekeyhq/kit/src/components/AccountSelector';
import { TradingViewChartLoadingMask } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartLoadingMask';
import { TradingViewNative } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { getTradingViewNativeIntervalStorageNamespace } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import {
  TRADING_VIEW_NATIVE_CHART_CONTROLS_HEIGHT,
  TRADING_VIEW_NATIVE_INDICATOR_QUICK_BAR_HEIGHT,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewV2/components/TradingViewV2ChartControls';
import {
  EJotaiContextStoreNames,
  useMarketTradingViewSubIndicatorCountPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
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
import { MobileInformationTabs } from '../components/InformationTabs/layout/MobileInformationTabs';
import { LazyMobileMarketTradingView } from '../components/MarketTradingView/LazyMarketTradingView';
import { PerpetualTradingBanner } from '../components/PerpetualTradingBanner/PerpetualTradingBanner';
import { useStockDetail } from '../hooks/StockDetailContext';
import { useMarketDetailDisplayData } from '../hooks/useMarketDetailDisplayData';
import { useMarketDetailPortfolioData } from '../hooks/useMarketDetailPortfolioData';
import { useMarketNativeChartLayout } from '../hooks/useMarketNativeChartLayout';
import { useMarketNativeChartPriceUpdate } from '../hooks/useMarketNativeChartPriceUpdate';
import { useMarketTradingViewParams } from '../hooks/useTokenDetail';
import { getMarketDetailTradingViewNativeSource } from '../utils/getMarketDetailTradingViewNativeSource';
import { getMarketStockChartPreviousClose } from '../utils/marketStockPreviousClose';
import {
  hasMarketContractAddress,
  isMarketTokenDecimalsReady,
  isMatchingMarketTokenIdentity,
} from '../utils/marketTokenIdentity';
import { normalizeMarketTradingViewSubIndicatorCountPersist } from '../utils/marketTradingViewSubIndicatorCount';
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

const swapPanelLoadingFallback = <ModuleLoadingFallback minHeight={96} />;
const overviewLoadingFallback = <ModuleLoadingFallback minHeight={240} />;

const LazySwapPanel = LazyLoad<ISwapPanelProps>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-swap-panel" */ '../components/SwapPanel/legacySwapPanel'
    ).then(({ SwapPanel }) => ({
      default: SwapPanel,
    })),
  undefined,
  swapPanelLoadingFallback,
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

const MARKET_DETAIL_MOBILE_TRADING_VIEW_MAX_SELECTABLE_SUB_INDICATOR_COUNT = 4;

export interface IMobileLayoutProps {
  isTokenDetailRequestPending?: boolean;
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
  isTokenDetailRequestPending,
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
  const { plotProps } = useMarketNativeChartLayout(isChartFullscreen);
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
  const {
    accountAddress,
    portfolioData,
    isPortfolioPending,
    isPortfolioFailed,
  } = useMarketDetailPortfolioData({
    tokenAddress,
    networkId,
    tokenDetail,
    isStock: Boolean(isStockToken || isStockRoute),
  });
  const accountMarksContext = useMemo(
    () => ({ accountAddress, networkId, tokenAddress }),
    [accountAddress, networkId, tokenAddress],
  );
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

  const { width: windowWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(0);
  const [pageViewportHeight, setPageViewportHeight] = useState(0);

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
  // The extension's read-only chart modal does not have a trade footer.
  const usesMeasuredPageViewport = platformEnv.isExtension && disableTrade;
  const layoutHeight =
    usesMeasuredPageViewport && pageViewportHeight > 0
      ? pageViewportHeight
      : 'calc(100vh - 96px - 74px)';
  const layoutPageWidth = effectivePageWidth;

  const scrollViewRef = useRef<IScrollViewRef>(null);
  const focusedTab = useSharedValue(tabNames[0]);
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
        setPageViewportHeight((previousHeight) =>
          previousHeight === nextHeight ? previousHeight : nextHeight,
        );
      }
    },
    [usesMeasuredPageViewport],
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

  const informationHeader = useMemo(() => {
    const chartAreaHorizontalSwipeHandler = isTradingViewNative
      ? undefined
      : handleHeaderHorizontalSwipe;
    const chartAreaPanFailOffsetX: [number, number] = isTradingViewNative
      ? [-12, 12]
      : [-40, 40];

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
              <PerpetualTradingBanner px="$5" disabled={disablePerpsBanner} />
              <InformationPanel
                isTokenDetailRequestPending={isTokenDetailRequestPending}
              />
            </DelayedFreeze>
          </YStack>
        </HeaderScrollGestureWrapper>
        <Stack position="relative">
          <HeaderScrollGestureWrapper
            disabled={isChartFullscreen}
            panActiveOffsetY={[-4, 4]}
            panFailOffsetX={chartAreaPanFailOffsetX}
            excludeRightEdgeRatio={0.1}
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
            <Stack h="calc(100vh - 96px - 74px - 250px)" overflow="hidden">
              {(() => {
                if (isTradingViewNative) {
                  return networkId ? (
                    <TradingViewNative
                      key={marketTradingViewKey}
                      testID={MarketTestIDs.detailChart}
                      {...plotProps}
                      source={tradingViewNativeSource}
                      accountMarksContext={accountMarksContext}
                      onPriceUpdate={handleNativeChartPriceUpdate}
                      enablePreviousClose={isStockDetailChart}
                      previousClose={stockPreviousClose}
                      enableNativeChartSettings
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
        </Stack>
      </YStack>
    );
  }, [
    accountMarksContext,
    disablePerpsBanner,
    handleHeaderHorizontalSwipe,
    handleNativeChartPriceUpdate,
    isChartFullscreen,
    isStockDetailChart,
    isTokenDetailRequestPending,
    isTradingViewNative,
    layoutPageWidth,
    marketTradingViewKey,
    marketTradingViewParams,
    plotProps,
    networkId,
    onChartFullscreenChange,
    onChartSwitch,
    onNativeChartIntervalSelect,
    stockPreviousClose,
    tradingViewNativeSource,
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
              showTrendingOverview={false}
              freezeContent={isChartFullscreen}
              renderHeader={renderInformationHeader}
              pendingHeader={informationHeader}
              scrollEnabled={!isChartFullscreen}
              portfolioData={portfolioData}
              accountAddress={accountAddress}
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
      isChartFullscreen,
      layoutHeight,
      renderInformationHeader,
      informationHeader,
      portfolioData,
      accountAddress,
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
