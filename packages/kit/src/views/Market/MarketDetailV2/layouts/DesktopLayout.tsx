import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ComponentProps, RefObject } from 'react';

import { OVERLAY_WEB_Z_INDEX_BASE } from '@onekeyfe/react-native-native-overlay';

import { Spinner, Stack } from '@onekeyhq/components';
import {
  type ITradingViewNativeSource,
  TradingViewNative,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { getTradingViewNativeSourceKey } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/getTradingViewNativeSource';
import { getTradingViewNativeIntervalStorageNamespace } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage';
import { TradingViewNativeLayoutsProvider } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/layouts/TradingViewNativeLayoutsProvider';
import type { IMarketKLineDataFallback } from '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketKLineData';
import { fetchMarketStockKLineData } from '@onekeyhq/kit/src/components/TradingView/utils/fetchMarketStockKLineData';
import { useMarketDetailChartDisplayModePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  TRADING_VIEW_LOCALHOST_ORIGIN,
  TRADING_VIEW_URL,
  TRADING_VIEW_URL_TEST,
} from '@onekeyhq/shared/src/config/appConfig';
import { MARKET_TOP_COINS_CATEGORY_ID } from '@onekeyhq/shared/src/consts/marketConsts';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketStockDetailInitialSection } from '@onekeyhq/shared/src/routes';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';

import { MARKET_DETAIL_TABS_MIN_HEIGHT } from '../../marketDesktopLayoutConstants';
import { MarketTestIDs } from '../../testIDs';
import { useMarketDetailChartAnalytics } from '../../utils/marketDetailAnalytics';
import { LazyDesktopMarketTradingView } from '../components/MarketTradingView/LazyMarketTradingView';
import { MarketChartFullscreenHeader } from '../components/MarketTradingView/MarketChartFullscreenHeader';
import { useStockDetail } from '../hooks/StockDetailContext';
import { useMarketDetailDisplayData } from '../hooks/useMarketDetailDisplayData';
import { useMarketDetailPortfolioData } from '../hooks/useMarketDetailPortfolioData';
import { useMarketKlineLivePrice } from '../hooks/useMarketKlineLivePrice';
import { useMarketNativeChartPriceUpdate } from '../hooks/useMarketNativeChartPriceUpdate';
import { useStockPriceSource } from '../hooks/useStockPriceSource';
import {
  useMarketTradingViewParams,
  useTokenDetail,
} from '../hooks/useTokenDetail';
import { getMarketDetailTradingViewNativeSource } from '../utils/getMarketDetailTradingViewNativeSource';
import { resolveMarketNativeChartFallbackQuoteEnabled } from '../utils/marketNativeChartFallbackQuote';
import { getMarketStockChartPreviousClose } from '../utils/marketStockPreviousClose';
import {
  hasMarketContractAddress,
  isMarketTokenDecimalsReady,
  isMatchingMarketTokenIdentity,
} from '../utils/marketTokenIdentity';
import { buildMarketStockTokenMetadata } from '../utils/resolveIsStockToken';

import {
  STOCK_DETAIL_TABS_TEST_ID,
  StockDesktopLayout,
} from './StockDesktopLayout';
import { TokenDesktopLayout } from './TokenDesktopLayout';
import { TopCoinsDesktopLayout } from './TopCoinsDesktopLayout';

import type { DesktopInformationTabs } from '../components/InformationTabs/layout/DesktopInformationTabs';

const MARKET_DETAIL_LAYOUT = {
  chartHeight: 456,
  infoTabsHeight: MARKET_DETAIL_TABS_MIN_HEIGHT,
} as const;

const SCROLL_CONTAINER_STYLE = { overflowY: 'auto' } as const;
// The fullscreen chart stays in place (a remount would reload TradingView) and
// is lifted with `position: fixed`: above the page, just below the web overlay
// layers, so dialogs and toasts still cover it.
const CHART_FULLSCREEN_Z_INDEX = OVERLAY_WEB_Z_INDEX_BASE.modal - 1;
const IFRAME_WHEEL_EVENT_TYPE = 'wheelEvent' as const;

type IDesktopInformationTabsProps = ComponentProps<
  typeof DesktopInformationTabs
>;

interface IIframeWheelEventMessage {
  type: typeof IFRAME_WHEEL_EVENT_TYPE;
  deltaY: number;
}

const ALLOWED_TRADING_VIEW_ORIGINS = new Set([
  new URL(TRADING_VIEW_URL).origin,
  new URL(TRADING_VIEW_URL_TEST).origin,
  ...(platformEnv.isDev ? [TRADING_VIEW_LOCALHOST_ORIGIN] : []),
]);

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

const infoTabsLoadingFallback = (
  <ModuleLoadingFallback minHeight={MARKET_DETAIL_LAYOUT.infoTabsHeight} />
);

const LazyDesktopInformationTabs = LazyLoad<IDesktopInformationTabsProps>(
  () =>
    import(
      /* webpackChunkName: "market-detail-v2-desktop-info-tabs" */ '../components/InformationTabs/layout/DesktopInformationTabs'
    ).then(({ DesktopInformationTabs }) => ({
      default: DesktopInformationTabs,
    })),
  undefined,
  infoTabsLoadingFallback,
);

// Listen for wheel events forwarded from TradingView iframe via postMessage.
// TradingView side needs: window.parent.postMessage({ type: 'wheelEvent', deltaY }, '*')
function useIframeWheelPassthrough({
  disabled,
  scrollRef,
}: {
  disabled: boolean;
  scrollRef: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    if (platformEnv.isNative || disabled) {
      return;
    }
    const handleMessage = (e: MessageEvent) => {
      if (!ALLOWED_TRADING_VIEW_ORIGINS.has(e.origin)) {
        return;
      }
      const data = e.data as IIframeWheelEventMessage | undefined;
      if (
        data?.type === IFRAME_WHEEL_EVENT_TYPE &&
        typeof data.deltaY === 'number'
      ) {
        scrollRef.current?.scrollBy({ top: data.deltaY });
      }
    };
    globalThis.addEventListener('message', handleMessage);
    return () => {
      globalThis.removeEventListener('message', handleMessage);
    };
  }, [disabled, scrollRef]);
}

export interface IDesktopLayoutProps {
  active?: boolean;
  isChartFullscreen: boolean;
  isTradingViewNative: boolean;
  onChartSwitch: () => void;
  onChartFullscreenChange: (isFullscreen: boolean) => void;
  isNative: boolean;
  networkId: string;
  tokenAddress: string;
  isTokenDetailRequestPending?: boolean;
  marketTokenId?: string;
  marketAssetDetail?: IMarketAssetDetailData;
  isMarketAssetDetailLoading?: boolean;
  marketTokenCategory?: string;
  disableTrade?: boolean;
  showFavoriteButton?: boolean;
  initialSection?: IMarketStockDetailInitialSection;
  onInitialSectionShown?: () => void;
}

export function DesktopLayout({
  active,
  isChartFullscreen,
  isTradingViewNative: preferredIsTradingViewNative,
  onChartSwitch,
  onChartFullscreenChange,
  isNative: routeIsNative,
  networkId: routeNetworkId,
  tokenAddress: routeTokenAddress,
  isTokenDetailRequestPending,
  marketTokenId,
  marketAssetDetail,
  isMarketAssetDetailLoading,
  marketTokenCategory,
  disableTrade,
  showFavoriteButton = true,
  initialSection,
  onInitialSectionShown,
}: IDesktopLayoutProps) {
  const {
    tokenAddress: storeTokenAddress,
    networkId: storeNetworkId,
    tokenDetail,
    tokenDetailPreview,
    isNative: storeIsNative,
    websocketConfig,
    perpsInfo,
    isStockToken,
    isLoading: isTokenDetailLoading,
  } = useTokenDetail();
  const { tokenDetail: displayTokenDetail } = useMarketDetailDisplayData();
  const {
    isStockRoute,
    isTokenVariantPending,
    isTokenVariantsError,
    selectedTokenVariant,
    stockDetail,
    stockId,
    isStockDetailReady,
  } = useStockDetail();
  const shouldUseStockDesktopLayout = isStockRoute && Boolean(stockId);
  const shouldUseTopCoinsDesktopLayout =
    !shouldUseStockDesktopLayout &&
    marketTokenCategory === MARKET_TOP_COINS_CATEGORY_ID;
  const { priceMode: displayedStockPriceSource } = useStockPriceSource();
  const isStockSharePrice =
    shouldUseStockDesktopLayout && displayedStockPriceSource === 'share';
  // Stock detail charts offer Prev close in both price modes.
  const stockPreviousClose = shouldUseStockDesktopLayout
    ? getMarketStockChartPreviousClose({
        priceSource: isStockSharePrice ? 'share' : 'token',
        stockDetail,
        selectedTokenVariant,
        tokenDetail,
        tokenDetailNetworkId: storeNetworkId,
      })
    : undefined;
  const stockNetworkId = selectedTokenVariant?.networkId || routeNetworkId;
  const stockTokenAddress =
    selectedTokenVariant?.contractAddress || routeTokenAddress;
  const stockDisplayMatchesVariant =
    !shouldUseStockDesktopLayout ||
    (displayTokenDetail?.networkId === stockNetworkId &&
      displayTokenDetail?.address &&
      stockTokenAddress &&
      displayTokenDetail.address.toLowerCase() ===
        stockTokenAddress.toLowerCase());
  const tokenDetailNetworkId = storeNetworkId || routeNetworkId;
  const tokenDetailAddress = storeNetworkId
    ? storeTokenAddress
    : routeTokenAddress;
  const networkId = shouldUseStockDesktopLayout
    ? stockNetworkId
    : tokenDetailNetworkId;
  const tokenAddress = shouldUseStockDesktopLayout
    ? stockTokenAddress
    : tokenDetailAddress;
  const tokenDetailIsNative =
    tokenDetailNetworkId === routeNetworkId &&
    tokenDetailAddress === routeTokenAddress
      ? routeIsNative
      : storeIsNative;
  const isNative = shouldUseStockDesktopLayout ? false : tokenDetailIsNative;
  const handleNativeChartPriceUpdate = useMarketNativeChartPriceUpdate({
    networkId,
    tokenAddress,
    enabled: active !== false && !isStockSharePrice,
  });

  const portfolio = useMarketDetailPortfolioData({
    tokenAddress,
    networkId,
    tokenDetail: displayTokenDetail,
    isStock: Boolean(isStockToken || isStockRoute),
    useStockVariants: shouldUseStockDesktopLayout,
  });
  const {
    accountAddress,
    portfolioData,
    isRefreshing,
    isPortfolioPending,
    isPortfolioFailed,
  } = portfolio;
  const accountMarksContext = useMemo(
    () => ({ accountAddress, networkId, tokenAddress }),
    [accountAddress, networkId, tokenAddress],
  );

  const isBTCNetwork = networkUtils.isBTCNetwork(networkId);
  const isBTCMainnet = networkUtils.isBTCMainnet(networkId);
  const nativeHyperliquidCoin =
    isBTCMainnet && isNative ? (perpsInfo?.hlTicker ?? '') : '';
  const stockSwapDecimals = stockDisplayMatchesVariant
    ? (displayTokenDetail?.decimals ?? 0)
    : 0;

  const genericHasSwapContract = hasMarketContractAddress(
    displayTokenDetail?.address,
  );
  const genericSwapContractAddress = genericHasSwapContract
    ? displayTokenDetail?.address || ''
    : '';
  const swapToken = useMemo(
    () => ({
      networkId: selectedTokenVariant?.networkId || networkId,
      contractAddress: shouldUseStockDesktopLayout
        ? stockTokenAddress
        : genericSwapContractAddress,
      symbol: shouldUseStockDesktopLayout
        ? selectedTokenVariant?.symbol ||
          (stockDisplayMatchesVariant ? displayTokenDetail?.symbol : '') ||
          ''
        : displayTokenDetail?.symbol || selectedTokenVariant?.symbol || '',
      decimals: shouldUseStockDesktopLayout
        ? stockSwapDecimals
        : (displayTokenDetail?.decimals ?? 0),
      logoURI: shouldUseStockDesktopLayout
        ? selectedTokenVariant?.logoUrl ||
          (stockDisplayMatchesVariant ? displayTokenDetail?.logoUrl : undefined)
        : displayTokenDetail?.logoUrl || selectedTokenVariant?.logoUrl,
      price: shouldUseStockDesktopLayout
        ? selectedTokenVariant?.price ||
          (stockDisplayMatchesVariant ? displayTokenDetail?.price : undefined)
        : displayTokenDetail?.price || selectedTokenVariant?.price,
      isNative: shouldUseStockDesktopLayout
        ? isNative
        : Boolean(displayTokenDetail?.isNative) ||
          isNative ||
          !genericHasSwapContract,
      isStock: shouldUseStockDesktopLayout,
      stock: buildMarketStockTokenMetadata(
        stockDisplayMatchesVariant ? displayTokenDetail?.stock : undefined,
        shouldUseStockDesktopLayout ? stockId : undefined,
      ),
    }),
    [
      networkId,
      selectedTokenVariant,
      stockTokenAddress,
      genericHasSwapContract,
      genericSwapContractAddress,
      displayTokenDetail?.symbol,
      displayTokenDetail?.decimals,
      displayTokenDetail?.logoUrl,
      displayTokenDetail?.price,
      displayTokenDetail?.isNative,
      isNative,
      shouldUseStockDesktopLayout,
      stockDisplayMatchesVariant,
      stockSwapDecimals,
      stockId,
      displayTokenDetail?.stock,
    ],
  );
  // Keep the embedded Swap mounted while switching token variants of the
  // same stock. Swap's existing state machine can then refresh its quote and
  // show the input skeleton in place. The stock id still scopes the draft so
  // navigating to another listing starts a fresh trade.
  const swapInputDraftKey = shouldUseStockDesktopLayout
    ? `stock:${stockId ?? marketTokenId ?? ''}`
    : `${routeNetworkId}:${routeIsNative ? 'native' : routeTokenAddress}:${
        marketTokenId ?? ''
      }:${selectedTokenVariant?.networkId || networkId}:${
        selectedTokenVariant?.contractAddress ||
        displayTokenDetail?.address ||
        ''
      }`;
  const isSwapTokenIdentityReady = shouldUseStockDesktopLayout
    ? stockDisplayMatchesVariant
    : Boolean(
        displayTokenDetail &&
        isMatchingMarketTokenIdentity(displayTokenDetail, {
          tokenAddress,
          networkId,
          isNative,
        }),
      );
  // Generic tokens show the trade panel once identity matches. Stock still
  // uses decimal readiness so the embedded Swap can show its own skeleton.
  const isSwapTokenReady = shouldUseStockDesktopLayout
    ? Boolean(isSwapTokenIdentityReady) &&
      isMarketTokenDecimalsReady(displayTokenDetail)
    : Boolean(isSwapTokenIdentityReady);
  const isTerminalStockTradeUnavailable =
    shouldUseStockDesktopLayout &&
    !selectedTokenVariant &&
    (isTokenVariantsError || !isTokenVariantPending);
  const isTradeReadinessPending =
    !isTerminalStockTradeUnavailable &&
    (isTokenVariantPending ||
      (Boolean(selectedTokenVariant) &&
        (isTokenDetailRequestPending || isTokenDetailLoading)));
  const isTradeLoading =
    shouldUseStockDesktopLayout && !isSwapTokenReady && isTradeReadinessPending;
  // Stock's embedded Swap owns transient token/config loading and renders its
  // own skeletons. Only terminal route/ownership state should remove the
  // trade panel; generic token layouts still wait for a resolved token before
  // mounting Swap.
  const shouldDisableTrade =
    disableTrade ||
    (!shouldUseStockDesktopLayout && !isSwapTokenReady) ||
    isTerminalStockTradeUnavailable;

  const scrollContainerRef = useRef<HTMLElement>(null);
  const [tokenScrollHost, setTokenScrollHost] = useState<HTMLElement | null>(
    null,
  );
  const attachTokenScrollHost = useCallback((node: unknown) => {
    const element = node as HTMLElement | null;
    scrollContainerRef.current = element;
    setTokenScrollHost(element);
  }, []);
  // The stock an Overview entry has already placed: its variant resolving
  // afterwards changes networkId / tokenAddress, which must not scroll the
  // page back to the chart. A different stock resets as before.
  const sectionShownStockIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (stockId && sectionShownStockIdRef.current === stockId) return;
    sectionShownStockIdRef.current = undefined;
    scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [networkId, stockId, tokenAddress]);
  // Entries from a page that already shows this chart (Swap's "view full
  // data") open on Overview instead, or the jump looks like it did nothing.
  // Waits for the stock detail so the header above has its final height.
  useEffect(() => {
    if (
      initialSection !== 'overview' ||
      !shouldUseStockDesktopLayout ||
      !isStockDetailReady
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const container = scrollContainerRef.current;
      const anchor = container?.querySelector(
        `[data-testid="${STOCK_DETAIL_TABS_TEST_ID}"]`,
      );
      if (!container || !anchor) return;
      container.scrollTo({
        top:
          anchor.getBoundingClientRect().top -
          container.getBoundingClientRect().top +
          container.scrollTop,
      });
      sectionShownStockIdRef.current = stockId;
      onInitialSectionShown?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [
    initialSection,
    isStockDetailReady,
    onInitialSectionShown,
    shouldUseStockDesktopLayout,
    stockId,
  ]);
  const handleChartFullscreenChange = useCallback(
    (isFullscreen: boolean) => {
      onChartFullscreenChange(isFullscreen);
    },
    [onChartFullscreenChange],
  );
  const handleTradingViewTouchScroll = useCallback(
    (deltaY: number) => {
      if (!isChartFullscreen) {
        scrollContainerRef.current?.scrollBy({ top: deltaY });
      }
    },
    [isChartFullscreen],
  );
  const marketTradingViewParams = useMarketTradingViewParams({
    tokenAddress,
    networkId,
    tokenDetail,
    tokenDetailPreview,
    isNative,
    websocketConfig,
  });
  const effectiveMarketTradingViewParams = marketTradingViewParams;
  // TradingView draws a stock's share price on its own, but a token chart
  // needs its params, so the native chart stands in until they load.
  const isTradingViewNative =
    preferredIsTradingViewNative ||
    (!effectiveMarketTradingViewParams && !isStockSharePrice);
  useIframeWheelPassthrough({
    disabled: isChartFullscreen || isTradingViewNative,
    scrollRef: scrollContainerRef,
  });
  const [{ mode: chartDisplayMode }] =
    useMarketDetailChartDisplayModePersistAtom();
  const onNativeChartIntervalSelect =
    useMarketDetailChartAnalytics()?.onNativeChartIntervalSelect;
  const tradingViewNativeSource = useMemo<ITradingViewNativeSource>(() => {
    if (isStockSharePrice && stockId) {
      return { kind: 'stock', stockId };
    }
    return getMarketDetailTradingViewNativeSource({
      hyperliquidCoin: nativeHyperliquidCoin,
      isNative,
      marketDataSource: marketTradingViewParams?.dataSource,
      networkId,
      symbol: tokenDetail?.symbol ?? displayTokenDetail?.symbol ?? '',
      tokenAddress,
    });
  }, [
    isStockSharePrice,
    marketTradingViewParams?.dataSource,
    nativeHyperliquidCoin,
    isNative,
    networkId,
    stockId,
    tokenAddress,
    tokenDetail?.symbol,
    displayTokenDetail?.symbol,
  ]);
  // Top Coins included, the native chart quotes the selected token feed. The
  // stock layout keeps its Simple chart mounted in fullscreen, so fullscreen
  // only implies the Pro chart on the other layouts.
  useMarketKlineLivePrice({
    enabled: resolveMarketNativeChartFallbackQuoteEnabled({
      active,
      isTradingViewNative,
      isNativeChartMounted:
        chartDisplayMode === 'pro' ||
        (isChartFullscreen && !shouldUseStockDesktopLayout),
      source: tradingViewNativeSource,
      isNative,
      networkId,
      tokenAddress,
    }),
    networkId,
    tokenAddress,
  });
  const stockKLineDataFallback = useMemo<IMarketKLineDataFallback | undefined>(
    () =>
      stockId
        ? ({ interval, timeFrom, timeTo }) =>
            fetchMarketStockKLineData({
              interval,
              stockId,
              timeFrom,
              timeTo,
            })
        : undefined,
    [stockId],
  );
  // Redesigned desktop detail pages lay their Simple/Pro switch over the
  // trailing edge of the Pro widget's control row. Drop the row's own trailing
  // controls there to make room for the stable outer switch.
  // The outer overlay renders the chart-source and expand controls alongside
  // Simple/Pro, so the complete trailing group stays pinned to one place.
  // In fullscreen the widget restores its own expand toggle so it remains the
  // way back out.
  const hideChartTrailingControls = !isChartFullscreen;
  const stockAwareChartSwitch = hideChartTrailingControls
    ? undefined
    : onChartSwitch;
  const stockAwareFullscreenChange = hideChartTrailingControls
    ? undefined
    : handleChartFullscreenChange;
  // Handed to the stock layout's own expand button, which stands in for the
  // control row's hidden one. Routed through the same handler the row's toggle
  // reaches, so both buttons enter fullscreen by exactly one path. Exiting is
  // untouched: fullscreen restores the row, and its toggle is the way out.
  const handleEnterChartFullscreen = useCallback(
    () => handleChartFullscreenChange(true),
    [handleChartFullscreenChange],
  );
  let marketTradingViewKey = 'token';
  if (isStockSharePrice) {
    marketTradingViewKey = `stock-share:${stockId ?? ''}`;
  }
  const proKLineDataFallback = isStockSharePrice
    ? stockKLineDataFallback
    : undefined;
  const marketTradingView = useMemo(() => {
    if (isTradingViewNative) {
      // Market sources without an address include the symbol in their identity. Wait
      // for metadata instead of mounting an empty-symbol chart and replacing it.
      if (
        tradingViewNativeSource.kind === 'market' &&
        (!tradingViewNativeSource.networkId ||
          (!tradingViewNativeSource.tokenAddress.trim() &&
            !tradingViewNativeSource.symbol.trim()))
      ) {
        return (
          <ModuleLoadingFallback minHeight={MARKET_DETAIL_LAYOUT.chartHeight} />
        );
      }
      return networkId || tradingViewNativeSource.kind === 'stock' ? (
        // Chart layouts keep the chart's settings, intervals and drawings;
        // the token stays the page's.
        <TradingViewNativeLayoutsProvider
          namespace="market"
          source={tradingViewNativeSource}
        >
          <TradingViewNative
            key={getTradingViewNativeSourceKey(tradingViewNativeSource)}
            testID={MarketTestIDs.detailChart}
            source={tradingViewNativeSource}
            accountMarksContext={
              isStockSharePrice ? undefined : accountMarksContext
            }
            enablePreviousClose={shouldUseStockDesktopLayout}
            previousClose={stockPreviousClose}
            onPriceUpdate={handleNativeChartPriceUpdate}
            enableNativeChartSettings
            enableDrawings
            nativeControlsLayoutMode="desktop"
            isNativeChartFullscreen={isChartFullscreen}
            nativeChartFullscreenHeader={<MarketChartFullscreenHeader />}
            isChartSwitchDisabled={!effectiveMarketTradingViewParams}
            // The stock layout embeds the widget flush in its own chart block, so
            // the control row's inset would push the first interval clear of the
            // plot's leading edge instead of sitting over it.
            nativeControlsFlushHorizontalInset={hideChartTrailingControls}
            onChartSwitch={stockAwareChartSwitch}
            onIntervalSelect={onNativeChartIntervalSelect}
            onNativeChartFullscreenChange={stockAwareFullscreenChange}
          />
        </TradingViewNativeLayoutsProvider>
      ) : null;
    }

    if (!effectiveMarketTradingViewParams && !isStockSharePrice) {
      return null;
    }

    return (
      <LazyDesktopMarketTradingView
        key={marketTradingViewKey}
        intervalStorageNamespace={getTradingViewNativeIntervalStorageNamespace(
          tradingViewNativeSource,
        )}
        tokenAddress={
          isStockSharePrice
            ? ''
            : (effectiveMarketTradingViewParams?.tokenAddress ?? '')
        }
        networkId={
          isStockSharePrice
            ? ''
            : (effectiveMarketTradingViewParams?.networkId ?? '')
        }
        tokenSymbol={
          isStockSharePrice
            ? stockId
            : effectiveMarketTradingViewParams?.tokenSymbol
        }
        loadingIdentity={
          isStockSharePrice
            ? `stock-share:${stockId}`
            : `${effectiveMarketTradingViewParams?.networkId ?? ''}:${effectiveMarketTradingViewParams?.tokenAddress ?? ''}:${effectiveMarketTradingViewParams?.isNative ? 'native' : 'token'}`
        }
        isNative={
          isStockSharePrice ? false : effectiveMarketTradingViewParams?.isNative
        }
        decimal={
          isStockSharePrice ? undefined : marketTradingViewParams?.decimal
        }
        dataSource={
          isStockSharePrice
            ? 'polling'
            : (effectiveMarketTradingViewParams?.dataSource ?? 'polling')
        }
        onTouchScroll={handleTradingViewTouchScroll}
        nativeChartTypeControlMode="select"
        nativeIndicatorControlMode="popover"
        nativeIntervalControlMode="popover"
        nativePriceMarketCapControlMode="select"
        nativeControlsLayoutMode="desktop"
        isNativeChartFullscreen={isChartFullscreen}
        showNativeIndicatorQuickBar={false}
        forceCandlestickChart={shouldUseStockDesktopLayout}
        kLineDataFallback={proKLineDataFallback}
        primaryKLineDataUnavailable={isStockSharePrice}
        disableChartPriceUpdate={isStockSharePrice}
        onChartSwitch={stockAwareChartSwitch}
        onNativeChartFullscreenChange={stockAwareFullscreenChange}
      />
    );
  }, [
    accountMarksContext,
    handleNativeChartPriceUpdate,
    handleTradingViewTouchScroll,
    hideChartTrailingControls,
    isChartFullscreen,
    isTradingViewNative,
    isStockSharePrice,
    marketTradingViewKey,
    shouldUseStockDesktopLayout,
    effectiveMarketTradingViewParams,
    marketTradingViewParams?.decimal,
    networkId,
    onNativeChartIntervalSelect,
    stockAwareChartSwitch,
    stockAwareFullscreenChange,
    stockId,
    stockPreviousClose,
    proKLineDataFallback,
    tradingViewNativeSource,
  ]);

  if (shouldUseStockDesktopLayout) {
    return (
      <Stack
        ref={scrollContainerRef as any}
        flex={1}
        style={SCROLL_CONTAINER_STYLE}
      >
        <StockDesktopLayout
          portfolio={portfolio}
          active={active}
          marketTradingView={marketTradingView}
          swapToken={swapToken}
          swapInputDraftKey={swapInputDraftKey}
          chartMode={isTradingViewNative ? 'native' : 'tradingView'}
          isChartSwitchDisabled={Boolean(
            !effectiveMarketTradingViewParams && !isStockSharePrice,
          )}
          disableTrade={shouldDisableTrade}
          isTradeLoading={isTradeLoading}
          showFavoriteButton={showFavoriteButton}
          isChartFullscreen={isChartFullscreen}
          chartFullscreenZIndex={CHART_FULLSCREEN_Z_INDEX}
          onChartSwitch={onChartSwitch}
          onEnterChartFullscreen={handleEnterChartFullscreen}
          initialSection={initialSection}
        />
      </Stack>
    );
  }

  if (shouldUseTopCoinsDesktopLayout) {
    return (
      <Stack
        ref={scrollContainerRef as any}
        flex={1}
        style={SCROLL_CONTAINER_STYLE}
      >
        <TopCoinsDesktopLayout
          active={active}
          marketTradingView={marketTradingView}
          swapToken={swapToken}
          swapInputDraftKey={swapInputDraftKey}
          portfolioData={portfolioData}
          accountAddress={accountAddress}
          isPortfolioPending={isPortfolioPending}
          isPortfolioFailed={isPortfolioFailed}
          tokenLogoUrl={displayTokenDetail?.logoUrl}
          marketTokenId={marketTokenId}
          assetDetail={marketAssetDetail}
          isAssetDetailLoading={isMarketAssetDetailLoading}
          disableTrade={shouldDisableTrade}
          showFavoriteButton={showFavoriteButton}
          isChartFullscreen={isChartFullscreen}
          chartFullscreenZIndex={CHART_FULLSCREEN_Z_INDEX}
          chartMode={isTradingViewNative ? 'native' : 'tradingView'}
          isChartSwitchDisabled={!effectiveMarketTradingViewParams}
          onChartSwitch={onChartSwitch}
          onEnterChartFullscreen={handleEnterChartFullscreen}
        />
      </Stack>
    );
  }

  return (
    <Stack ref={attachTokenScrollHost} flex={1} style={SCROLL_CONTAINER_STYLE}>
      <TokenDesktopLayout
        accountAddress={accountAddress}
        active={active}
        marketTradingView={marketTradingView}
        swapToken={swapToken}
        swapInputDraftKey={swapInputDraftKey}
        portfolioData={portfolioData}
        isRefreshing={isRefreshing}
        isPortfolioPending={isPortfolioPending}
        isPortfolioFailed={isPortfolioFailed}
        isBTCNetwork={isBTCNetwork}
        isBTCMainnet={isBTCMainnet}
        tokenLogoUrl={tokenDetail?.logoUrl}
        showFavoriteButton={showFavoriteButton}
        isChartFullscreen={isChartFullscreen}
        chartFullscreenZIndex={CHART_FULLSCREEN_Z_INDEX}
        chartMode={isTradingViewNative ? 'native' : 'tradingView'}
        isChartSwitchDisabled={!effectiveMarketTradingViewParams}
        disableTrade={shouldDisableTrade}
        onChartSwitch={onChartSwitch}
        onEnterChartFullscreen={handleEnterChartFullscreen}
        informationTabsScrollHost={tokenScrollHost}
        InformationTabsComponent={LazyDesktopInformationTabs}
      />
    </Stack>
  );
}
