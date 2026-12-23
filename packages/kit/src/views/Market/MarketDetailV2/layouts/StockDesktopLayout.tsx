import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Icon,
  NumberSizeableText,
  ScrollView,
  SizableText,
  Skeleton,
  Spinner,
  Stack,
  Tooltip,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { Token } from '@onekeyhq/kit/src/components/Token';
import type { ITradingViewChartMode } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls';
import { TradingViewDesktopToolbarContext } from '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/TradingViewDesktopToolbarContext';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { formatMarketStockListingLines } from '@onekeyhq/kit/src/utils/marketStockListingLines';
import { MarketTokenPrice } from '@onekeyhq/kit/src/views/Market/components/MarketTokenPrice';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import {
  type IMarketDetailChartDisplayMode,
  type IMarketPriceSource,
  useMarketDetailChartDisplayModePersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EWatchlistFrom } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IMarketStockDetailInitialSection } from '@onekeyhq/shared/src/routes';
import type {
  IMarketAccountPortfolioDisplayItem,
  IMarketStockInfo,
} from '@onekeyhq/shared/types/marketV2';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { MarketStarV2 } from '../../components/MarketStarV2';
import { MarketTooltipLabel } from '../../components/MarketTooltipLabel';
import { StockMarketStatusBadge } from '../../components/PerpsBadges';
import {
  MARKET_DESKTOP_CONTENT_FRAME_PROPS,
  MARKET_DETAIL_TABS_MIN_HEIGHT,
  MARKET_DETAIL_TRADE_COLUMN_PROPS,
} from '../../marketDesktopLayoutConstants';
import { useMarketDetailChartAnalytics } from '../../utils/marketDetailAnalytics';
import { Portfolio } from '../components/InformationTabs/components/Portfolio';
import { MarketAboutDescription } from '../components/MarketAboutDescription';
import {
  STOCK_ANALYST_GAUGE_HEIGHT,
  STOCK_ANALYST_GAUGE_WIDTH,
  StockAnalystGauge,
  hasStockAnalystRatingsData,
  parseStockAnalystRatingCounts,
} from '../components/StockAnalystGauge';
import { StockFinancials } from '../components/StockFinancials/StockFinancials';
import { StockShareTitleDesktop } from '../components/StockShareTitle/StockShareTitle';
import {
  StockSimpleChart,
  StockSimpleChartTimeRangeSelect,
  hasStockSimpleChartSessions,
  useStockSimpleChartSelection,
} from '../components/StockSimpleChart';
import { ShareButton } from '../components/TokenDetailHeader/ShareButton';
import { MarketTokenSelector } from '../components/TokenSelector/MarketTokenSelector';
import { MarketDetailWatchlistSidebarToggle } from '../components/WatchlistSidebar/MarketDetailWatchlistSidebarContext';
import {
  useMarketPriceChangeLabelId,
  useMarketSimpleChartRangePriceChange,
} from '../hooks/MarketSimpleChartRangeChangeContext';
import { useStockDetail } from '../hooks/StockDetailContext';
import { useStockShareTitleQuote } from '../hooks/StockShareTitleQuoteContext';
import { useMarketDetailPositionTab } from '../hooks/useMarketDetailPositionTab';
import { useMarketDetailTabMinHeight } from '../hooks/useMarketDetailTabMinHeight';
import { useSelectedStockTokenTrading } from '../hooks/useSelectedStockTokenTrading';
import { useStockPriceSource } from '../hooks/useStockPriceSource';
import { useTokenDetail } from '../hooks/useTokenDetail';
import {
  STAT_FALLBACK_VALUE,
  formatCurrencyStatValue,
  formatMarketCapValue,
  formatPercentValue,
  formatPriceChangeDisplay,
  formatRatioValue,
} from '../utils/statValue';
import {
  buildStockInfoFromPublicDetail,
  formatDirectPercentValue,
  formatStockAnalystConsensus,
} from '../utils/stockPublicDataUtils';
import { getStockTokenVariantActionIdentity } from '../utils/stockTokenVariant';

import { MarketDesktopChartContainer } from './components/MarketDesktopChartContainer';
import { MarketDetailProChartControls } from './components/MarketDetailProChartControls';
import {
  MARKET_CHART_TOOLBAR_HEIGHT,
  MARKET_CHART_TOOLBAR_VERTICAL_INSET,
  MARKET_SIMPLE_CHART_RANGE_GAP,
  MARKET_SIMPLE_CHART_RANGE_LABEL_IDS,
  MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH,
  MARKET_SIMPLE_CHART_TIME_RANGE_MIN_WIDTH,
} from './components/marketSimpleChartConstants';
import { StockChartModeControl } from './components/StockChartModeControl';
import { StockEventsSection } from './components/StockEventsSection';
import { StockNewsSection } from './components/StockNewsSection';
import { MarketEmbeddedSwap } from './MarketEmbeddedSwap';
import {
  STOCK_DETAIL_COLUMN_GAP,
  STOCK_DETAIL_HORIZONTAL_GUTTER,
} from './stockDesktopLayoutConstants';

import type { IMarketDetailPortfolioData } from '../hooks/useMarketDetailPortfolioData';

type IStockDetailTab = 'overview' | 'position';

// The Overview / My position tab row: the anchor for entries that open the
// page below the chart.
export const STOCK_DETAIL_TABS_TEST_ID = 'stock-detail-tabs';

function StockPageHeader({
  showFavoriteButton,
}: {
  showFavoriteButton: boolean;
}) {
  const { tokenDetail, networkId, isNative } = useTokenDetail();
  const { selectedTokenVariant, stockDetail, stockId, stockPreview } =
    useStockDetail();
  const stock = tokenDetail?.stock;
  const selectedTokenActionIdentity =
    getStockTokenVariantActionIdentity(selectedTokenVariant);
  const tokenDetailActionIdentity =
    networkId && tokenDetail?.address
      ? {
          networkId,
          address: tokenDetail.address,
          symbol: tokenDetail.symbol,
        }
      : undefined;
  const tokenActionIdentity =
    selectedTokenActionIdentity ?? tokenDetailActionIdentity;
  const ticker =
    stockDetail?.symbol ||
    stockPreview?.symbol ||
    stock?.underlyingAssetTicker ||
    stock?.title ||
    tokenDetail?.symbol ||
    stockId ||
    '';
  // Lead with the company name over the ticker, like the Stocks list rows.
  const titleLines = formatMarketStockListingLines({
    name:
      stockDetail?.name ||
      stockPreview?.name ||
      stock?.subtitle ||
      tokenDetail?.name,
    ticker,
  });

  return (
    <XStack
      testID="stock-token-detail-header"
      width="100%"
      height={72}
      px={STOCK_DETAIL_HORIZONTAL_GUTTER}
      py="$3"
      alignItems="center"
      justifyContent="space-between"
      gap="$5"
    >
      <XStack alignItems="center" gap="$3.5" minWidth={0} flexShrink={1}>
        <MarketDetailWatchlistSidebarToggle />
        <MarketTokenSelector
          defaultCategory="stocks"
          renderTrigger={
            // eslint-disable-next-line props-checker/validator -- MarketTokenSelector injects the popover press handler.
            <XStack
              testID="stock-header-token-selector"
              alignItems="center"
              gap="$3.5"
              minWidth={0}
              cursor="pointer"
              // Hovering paints a rounded-full pill that reaches 8px past the
              // content horizontally and 4px vertically. Each negative margin is
              // cancelled by matching padding, so the row itself never moves.
              ml={-8}
              mr={-8}
              my={-4}
              pl={8}
              pr={8}
              py={4}
              borderRadius="$full"
              borderCurve="continuous"
              hoverStyle={{ bg: '$bgHover' }}
              pressStyle={{ bg: '$bgActive' }}
            >
              <Token
                size="xl"
                tokenImageUri={
                  stockDetail?.logoUrl ||
                  stockPreview?.logoUrl ||
                  tokenDetail?.logoUrl ||
                  stock?.sourceLogoUri
                }
                symbol={ticker || undefined}
                fallbackIcon="CryptoCoinOutline"
              />
              <YStack minWidth={0} justifyContent="center">
                <SizableText size="$headingXl" numberOfLines={1}>
                  {titleLines.title}
                </SizableText>
                {titleLines.subtitle ? (
                  <SizableText
                    size="$bodyMdMedium"
                    color="$textSubdued"
                    numberOfLines={1}
                  >
                    {titleLines.subtitle}
                  </SizableText>
                ) : null}
              </YStack>
              {/* Figma 25277:10352: the chevron closes the whole pill and is
                  centered on it, not tucked beside the ticker. */}
              <Icon
                name="ChevronDownSmallOutline"
                size="$5"
                color="$iconSubdued"
              />
            </XStack>
          }
        />
      </XStack>

      {/* The stock route can share the listing before any token variant
          resolves, so the row also stands on a bare `stockId`.
          Favorites use the stock ID independently of the selected token. */}
      {tokenActionIdentity || stockId ? (
        <XStack alignItems="center" gap="$4">
          {showFavoriteButton && (stockId || tokenActionIdentity) ? (
            <MarketStarV2
              stockId={stockId}
              chainId={tokenActionIdentity?.networkId ?? ''}
              contractAddress={tokenActionIdentity?.address ?? ''}
              size="small"
              customIconSize="$5"
              from={EWatchlistFrom.Detail}
              tokenSymbol={stockDetail?.symbol ?? tokenActionIdentity?.symbol}
              isNative={isNative}
            />
          ) : null}
          <ShareButton
            networkId={tokenActionIdentity?.networkId ?? ''}
            address={tokenActionIdentity?.address ?? ''}
            isNative={isNative}
            // Share the stock listing itself, not the token variant that
            // happens to be selected on the page.
            stockId={stockId}
            useIconButton
            size="small"
          />
        </XStack>
      ) : null}
    </XStack>
  );
}

// The design shows the move with two decimals ("+$9.46") while the derived
// figure carries full precision, so clamp for display — but only above one
// cent, sub-cent moves keep the price formatter's adaptive precision.
function roundPriceChangeForDisplay(value: BigNumber) {
  return value.abs().gte(0.01) ? value.decimalPlaces(2) : value;
}

// Live headline price.
function StockLivePrice({
  price,
  priceMode,
  isSharePrice,
}: {
  price?: string;
  priceMode: IMarketPriceSource;
  isSharePrice: boolean;
}) {
  const { tokenDetail } = useTokenDetail();
  const { stockDetail, stockId } = useStockDetail();

  if (!price) {
    // MarketTokenPrice caches per key and only accepts a newer
    // `lastUpdated`, so feeding it a placeholder while the feed is still
    // loading stamps '--' with the current clock and the real price that
    // arrives afterwards (carrying an older quote timestamp) can never
    // replace it. Hold the placeholder outside the cache instead.
    return <SizableText size="$heading4xl">{STAT_FALLBACK_VALUE}</SizableText>;
  }

  return (
    <MarketTokenPrice
      size="$heading4xl"
      price={price}
      // MarketTokenPrice otherwise de-dupes by name+symbol and keeps whichever
      // price carries the newest timestamp. Both modes describe the same
      // instrument, so under one key the token price would win in share mode
      // too — the explicit cache key gives each mode its own entry.
      cacheKey={`stock-${stockId ?? 'unknown'}-${priceMode}`}
      tokenName={stockDetail?.name ?? tokenDetail?.name ?? ''}
      tokenSymbol={stockDetail?.symbol ?? tokenDetail?.symbol ?? stockId ?? ''}
      lastUpdated={
        isSharePrice
          ? stockDetail?.quoteUpdatedAt
          : tokenDetail?.lastUpdated?.toString()
      }
    />
  );
}

function StockPriceHeader({
  priceMode,
  sharePriceAvailable,
  onPriceModeChange,
}: {
  priceMode: IMarketPriceSource;
  sharePriceAvailable: boolean;
  onPriceModeChange: (mode: IMarketPriceSource) => void;
}) {
  const intl = useIntl();
  const { tokenDetail } = useTokenDetail();
  const { stockDetail, selectedTokenVariant } = useStockDetail();
  const isSharePrice = priceMode === 'share';
  const price = isSharePrice ? stockDetail?.price : tokenDetail?.price;
  // The simple chart's selected range replaces the 24h move while it is drawn.
  const rangePriceChange = useMarketSimpleChartRangePriceChange(priceMode);
  const priceChangeLabelId = useMarketPriceChangeLabelId(priceMode);
  const priceChangePercent =
    rangePriceChange?.priceChangePercent ??
    (isSharePrice
      ? stockDetail?.priceChange24hPercent
      : tokenDetail?.priceChange24hPercent);
  let reportedPriceChangeValue: string | undefined;
  if (rangePriceChange) {
    reportedPriceChangeValue = rangePriceChange.priceChangeValue;
  } else if (isSharePrice) {
    reportedPriceChangeValue = stockDetail?.priceChange24hValue;
  }
  // Only the share feed reports the absolute move. Everywhere else it is
  // derived from the percentage and the price shown next to it, so the two
  // figures on the line can never disagree.
  const priceChangeValue = useMemo(() => {
    if (reportedPriceChangeValue) {
      const reported = new BigNumber(reportedPriceChangeValue);
      if (reported.isFinite()) {
        return roundPriceChangeForDisplay(reported);
      }
    }
    if (price === undefined || priceChangePercent === undefined) {
      return undefined;
    }
    const priceBN = new BigNumber(price);
    const percentBN = new BigNumber(priceChangePercent);
    if (!priceBN.isFinite() || !percentBN.isFinite()) {
      return undefined;
    }
    const ratio = percentBN.dividedBy(100).plus(1);
    if (ratio.isZero() || !ratio.isFinite()) {
      return undefined;
    }
    return roundPriceChangeForDisplay(priceBN.minus(priceBN.dividedBy(ratio)));
  }, [price, priceChangePercent, reportedPriceChangeValue]);
  const { color: priceChangeColor } =
    formatPriceChangeDisplay(priceChangePercent);
  const stockStatus = useMemo<IMarketStockInfo | undefined>(() => {
    if (!stockDetail) return tokenDetail?.stock;
    // Combine the listing's market status with the selected token's metadata.
    return buildStockInfoFromPublicDetail(stockDetail, {
      source: tokenDetail?.stock?.source ?? selectedTokenVariant?.issuer,
      isPaused:
        tokenDetail?.stock?.isPaused ??
        selectedTokenVariant?.tradingHours?.isPaused,
    });
  }, [stockDetail, tokenDetail?.stock, selectedTokenVariant]);
  // The token price follows the token selected in the trade panel, so its
  // status does too: switching to a 24/5 token outside its hours reads closed.
  const tokenTrading = useSelectedStockTokenTrading(!isSharePrice);

  const changeValueText = priceChangeValue?.toFixed();
  const shareTitleQuote = useStockShareTitleQuote();
  const titleQuote = isSharePrice ? shareTitleQuote : undefined;
  const renderPriceTooltip = (priceNode: ReactNode) => (
    <MarketTooltipLabel
      testID="stock-price-tooltip-trigger"
      hovering
      // Opening upward covers the price source toggle above the quote.
      placement="bottom"
      // The row baseline-aligns this figure with the change beside it.
      alignSelf="baseline"
      tooltip={intl.formatMessage({
        id: isSharePrice
          ? ETranslations.market_stock_price_underlying_tooltip
          : ETranslations.market_token_price_onchain_tooltip,
      })}
    >
      {priceNode}
    </MarketTooltipLabel>
  );

  return (
    <XStack
      testID="stock-price-header"
      minHeight={68}
      flexWrap="wrap-reverse"
      alignItems="flex-end"
      justifyContent="space-between"
      columnGap="$3"
      rowGap="$2"
    >
      {/* Sized from its narrowest layout, not its one-line width, so a long
          change line wraps under the price before the controls are pushed off
          the row. Reverse wrapping places the controls above the quote only
          once even the price and the change line on their own do not fit. */}
      <YStack
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        minWidth="min-content"
        gap="$2"
      >
        {titleQuote ? (
          <StockShareTitleDesktop
            quote={titleQuote}
            stock={stockStatus}
            renderMainPrice={renderPriceTooltip}
            tokenName={stockDetail?.name ?? ''}
            tokenSymbol={stockDetail?.symbol ?? ''}
          />
        ) : (
          <>
            <XStack
              alignItems="baseline"
              flexWrap="wrap"
              columnGap="$3.5"
              rowGap="$1.5"
            >
              {renderPriceTooltip(
                <StockLivePrice
                  price={price}
                  priceMode={priceMode}
                  isSharePrice={isSharePrice}
                />,
              )}
              <XStack alignItems="baseline" flexShrink={0} gap="$1.5">
                {changeValueText ? (
                  <NumberSizeableText
                    testID="stock-price-change-value"
                    size="$bodyLgMedium"
                    color={priceChangeColor}
                    formatter="price"
                    formatterOptions={{
                      currency: '$',
                      showPlusMinusSigns: true,
                    }}
                  >
                    {changeValueText}
                  </NumberSizeableText>
                ) : null}
                <XStack alignItems="baseline">
                  {changeValueText ? (
                    <SizableText size="$bodyLgMedium" color={priceChangeColor}>
                      (
                    </SizableText>
                  ) : null}
                  <PriceChangePercentage size="$bodyLgMedium">
                    {priceChangePercent ?? '--'}
                  </PriceChangePercentage>
                  {changeValueText ? (
                    <SizableText size="$bodyLgMedium" color={priceChangeColor}>
                      )
                    </SizableText>
                  ) : null}
                </XStack>
                <SizableText
                  testID="stock-price-change-label"
                  // Figma 25227:67442: 10px from the change, past the row's 6px gap.
                  ml="$1"
                  size="$bodyLg"
                  color="$textSubdued"
                >
                  {intl.formatMessage({ id: priceChangeLabelId })}
                </SizableText>
              </XStack>
            </XStack>
            {/* With the token price shown, the chip reports the selected token's
                own status. Token prices keep moving even while a 24/5 token is
                closed, so only the share price reports when it last moved. */}
            <StockMarketStatusBadge
              stock={stockStatus}
              variant="inline"
              showLastUpdate={isSharePrice}
              tokenTrading={tokenTrading}
            />
          </>
        )}
      </YStack>

      {/* Both options hug their label, per Figma 25476:89067: the widths this
          used to carry were read off the English boxes, which left the shorter
          CJK labels sitting in half-empty pills. #13271 restored them as
          minimums to stop long Spanish/Italian labels truncating; hugging
          answers that case too, since a button with no minimum and no shrink
          simply grows to its text, and the header above wraps the pair onto
          their own line when the row runs out of space. */}
      {sharePriceAvailable ? (
        <XStack
          height={38}
          py="$1"
          gap="$0.5"
          alignItems="center"
          flexShrink={0}
        >
          <Tooltip
            placement="top"
            renderTrigger={
              // eslint-disable-next-line props-checker/validator -- Tooltip injects the trigger handlers.
              <Button
                testID="stock-price-mode-share"
                height={30}
                m="$0"
                px="$2.5"
                borderWidth={0}
                flexShrink={0}
                textEllipsis
                size="small"
                variant={priceMode === 'share' ? 'secondary' : 'tertiary'}
                borderRadius="$full"
                onPress={() => onPriceModeChange('share')}
              >
                {intl.formatMessage({ id: ETranslations.market_share_price })}
              </Button>
            }
            renderContent={
              <SizableText size="$bodySm">
                {intl.formatMessage({
                  id: ETranslations.market_toggle_share_price_tooltip,
                })}
              </SizableText>
            }
          />
          <Tooltip
            placement="top"
            renderTrigger={
              // eslint-disable-next-line props-checker/validator -- Tooltip injects the trigger handlers.
              <Button
                testID="stock-price-mode-token"
                height={30}
                m="$0"
                px="$2.5"
                borderWidth={0}
                flexShrink={0}
                textEllipsis
                size="small"
                variant={priceMode === 'token' ? 'secondary' : 'tertiary'}
                borderRadius="$full"
                onPress={() => onPriceModeChange('token')}
              >
                {intl.formatMessage({ id: ETranslations.market_token_price })}
              </Button>
            }
            renderContent={
              <SizableText size="$bodySm">
                {intl.formatMessage({
                  id: ETranslations.market_toggle_token_price_tooltip,
                })}
              </SizableText>
            }
          />
        </XStack>
      ) : null}
    </XStack>
  );
}

const FALLBACK_TOOLBAR_CONTENT_STYLE = {
  flexGrow: 1,
  py: '$1',
  alignItems: 'center',
  justifyContent: 'flex-end',
} as const;

export function StockChart({
  active,
  chartContainerTestID,
  fullscreenStyle,
  fullscreenZIndex,
  marketTradingView,
  priceMode,
  chartMode,
  isChartSwitchDisabled,
  onChartSwitch,
  isChartFullscreen,
  onEnterChartFullscreen,
}: {
  active?: boolean;
  chartContainerTestID: string;
  fullscreenStyle?: CSSProperties;
  fullscreenZIndex?: number;
  marketTradingView: ReactNode;
  priceMode: IMarketPriceSource;
  chartMode: ITradingViewChartMode;
  isChartSwitchDisabled?: boolean;
  onChartSwitch: () => void;
  isChartFullscreen: boolean;
  onEnterChartFullscreen: () => void;
}) {
  const intl = useIntl();
  const [{ mode }, setChartDisplayMode] =
    useMarketDetailChartDisplayModePersistAtom();
  const {
    stockDetail,
    stockId,
    stockQuoteFetchedAt,
    stockEnteredAt,
    stockChartSelectionRef,
  } = useStockDetail();
  const chartAnalytics = useMarketDetailChartAnalytics();
  const {
    range,
    session,
    capsuleSession,
    selectedRange,
    selectRange,
    selectSession,
    showsSessions,
    chartRanges,
    tradingHours,
  } = useStockSimpleChartSelection(
    priceMode,
    stockDetail?.marketStatus?.session,
    hasStockSimpleChartSessions(stockDetail),
    stockId,
    stockQuoteFetchedAt,
    stockEnteredAt,
    stockChartSelectionRef,
  );
  const isSimpleMode = mode === 'simple';
  const proToolbar = useMemo(
    () =>
      isChartFullscreen ? null : (
        <MarketDetailProChartControls
          inline
          testID="stock-chart-mode-control-pro"
          top={MARKET_CHART_TOOLBAR_VERTICAL_INSET}
          fullscreenTestID="stock-chart-fullscreen-toggle"
          chartMode={chartMode}
          isChartSwitchDisabled={isChartSwitchDisabled}
          onChartSwitch={onChartSwitch}
          onEnterChartFullscreen={onEnterChartFullscreen}
        />
      ),
    [
      chartMode,
      isChartFullscreen,
      isChartSwitchDisabled,
      onChartSwitch,
      onEnterChartFullscreen,
    ],
  );
  const rangeSelectorWidth =
    chartRanges.length * MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH +
    (chartRanges.length - 1) * MARKET_SIMPLE_CHART_RANGE_GAP +
    (showsSessions
      ? MARKET_SIMPLE_CHART_TIME_RANGE_MIN_WIDTH + MARKET_SIMPLE_CHART_RANGE_GAP
      : 0);
  const handleModeChange = (nextMode: IMarketDetailChartDisplayMode) => {
    setChartDisplayMode({ mode: nextMode });
    chartAnalytics?.onChartDisplayModeSwitch(mode, nextMode);
  };

  // The toolbar goes to the container's footer, under the resize handle: the
  // handle's line has to sit on the chart's own clipping edge to read as the
  // cut it makes while dragging, so nothing of ours may live below it inside
  // the resizable box.
  const toolbar = isChartFullscreen ? undefined : (
    <XStack
      testID="stock-chart-toolbar"
      width="100%"
      height={MARKET_CHART_TOOLBAR_HEIGHT}
      py="$1"
      gap="$3"
      alignItems="center"
    >
      <XStack
        testID="stock-chart-range-selector"
        flex={1}
        minWidth={isSimpleMode ? rangeSelectorWidth : 0}
        alignItems="center"
        gap="$0.5"
      >
        {isSimpleMode && showsSessions ? (
          <StockSimpleChartTimeRangeSelect
            testID="stock-chart-time-range"
            height={32}
            capsuleSession={capsuleSession}
            session={session}
            tradingHours={tradingHours}
            onSessionChange={selectSession}
          />
        ) : null}
        {isSimpleMode
          ? chartRanges.map((item) => {
              return (
                <Stack
                  key={item}
                  minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
                  height={32}
                  flexShrink={0}
                >
                  <Button
                    testID={`stock-chart-range-${item}`}
                    minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
                    height={32}
                    m="$0"
                    px="$2"
                    borderWidth={0}
                    size="small"
                    variant={selectedRange === item ? 'secondary' : 'tertiary'}
                    borderRadius="$full"
                    onPress={() => {
                      selectRange(item);
                      chartAnalytics?.onSimpleChartRangeSelect(range, item);
                    }}
                  >
                    {intl.formatMessage({
                      id: MARKET_SIMPLE_CHART_RANGE_LABEL_IDS[item],
                    })}
                  </Button>
                </Stack>
              );
            })
          : null}
      </XStack>
      <Stack testID="stock-chart-mode-control">
        <StockChartModeControl mode={mode} onChange={handleModeChange} />
      </Stack>
    </XStack>
  );

  return (
    // Figma 26459:25760 / 26459:25981: the chart owns the resizable block and
    // the toolbar sits under it. Pro keeps only the mode switch there —
    // TradingView carries its own interval row, so an app-side range selector
    // would be a second, disagreeing control.
    <MarketDesktopChartContainer
      testID={chartContainerTestID}
      isFullscreen={isChartFullscreen}
      fullscreenZIndex={fullscreenZIndex}
      fullscreenStyle={fullscreenStyle}
      footer={toolbar}
    >
      {/* Desktop keeps the draggable title bar clear of the fullscreen chart. */}
      {isChartFullscreen && platformEnv.isDesktop ? (
        <Stack height={48} bg="$bgApp" flexShrink={0} />
      ) : null}
      <YStack width="100%" flex={1} minHeight={0} position="relative">
        {isSimpleMode ? (
          <StockSimpleChart
            active={active}
            range={range}
            session={session}
            tradingHours={tradingHours}
            priceMode={priceMode}
            priceScaleFormat="full"
          />
        ) : (
          <>
            {/* Nothing hosts these controls when the Pro chart is missing, so
                they take a row of their own rather than vanishing with it. */}
            {marketTradingView === null || marketTradingView === undefined ? (
              <ScrollView
                testID="stock-chart-fallback-toolbar"
                horizontal
                showsHorizontalScrollIndicator={false}
                width="100%"
                height={MARKET_CHART_TOOLBAR_HEIGHT}
                flexGrow={0}
                flexShrink={0}
                contentContainerStyle={FALLBACK_TOOLBAR_CONTENT_STYLE}
              >
                {proToolbar}
              </ScrollView>
            ) : null}
            {/* Rides inside the chart's own desktop toolbar, as on token
                pages, so it never covers the row's trailing controls, e.g.
                the chart layouts menu. */}
            <TradingViewDesktopToolbarContext.Provider value={proToolbar}>
              <Stack flex={1} minWidth={0} overflow="hidden">
                {marketTradingView}
              </Stack>
            </TradingViewDesktopToolbarContext.Provider>
          </>
        )}
      </YStack>
    </MarketDesktopChartContainer>
  );
}

export function StockOverviewGrid({
  columns = 3,
}: {
  columns?: 2 | 3;
} = {}) {
  const intl = useIntl();
  const { tokenDetail } = useTokenDetail();
  const {
    stockDetail,
    isStockDetailLoading,
    isStockDetailError,
    retryStockDetail,
  } = useStockDetail();
  const stock = tokenDetail?.stock;
  const marketCap = stockDetail?.marketCap ?? stock?.marketCap;

  const items = useMemo(
    () => [
      {
        label: intl.formatMessage({ id: ETranslations.dexmarket_market_cap }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_market_cap_tooltip,
        }),
        value: formatCurrencyStatValue(marketCap),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.dexmarket_stock_dividend_yield,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.dexmarket_stock_dividend_yield_desc,
        }),
        value: formatPercentValue(
          stockDetail?.dividendYieldTtm ??
            stock?.tradingActivity?.dividendYield,
        ),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.dexmarket_stock_pe_ttm,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.dexmarket_stock_pe_ttm_desc,
        }),
        value: formatRatioValue(
          stockDetail?.peRatio ?? stock?.tradingActivity?.peRatio,
        ),
      },
      {
        label: intl.formatMessage({ id: ETranslations.market_stock_eps }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_eps_tooltip,
        }),
        value: formatCurrencyStatValue(stockDetail?.epsTtm),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.market_stock_volume__title,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_volume_tooltip,
        }),
        value: formatCurrencyStatValue(
          stockDetail?.volume24h ?? stock?.assetAnalysis?.volume24h,
        ),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.dexmarket_stock_turnover_rate,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_turnover_rate_tooltip,
        }),
        value: formatDirectPercentValue(
          stockDetail?.turnoverRate24h ?? stock?.assetAnalysis?.turnoverRate,
        ),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.dexmarket_stock_52_week_high,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_52_week_high_tooltip,
        }),
        value: formatCurrencyStatValue(
          stockDetail?.weekHigh52 ?? stock?.assetAnalysis?.weekHigh52,
        ),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.dexmarket_stock_52_week_low,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_52_week_low_tooltip,
        }),
        value: formatCurrencyStatValue(
          stockDetail?.weekLow52 ?? stock?.assetAnalysis?.weekLow52,
        ),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.market_stock_net_income_fy,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_net_income_fy_tooltip,
        }),
        value: formatCurrencyStatValue(stockDetail?.netIncomeFy),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.market_stock_revenue_fy,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_revenue_fy_tooltip,
        }),
        value: formatCurrencyStatValue(stockDetail?.revenueFy),
      },
      {
        label: intl.formatMessage({
          id: ETranslations.market_stock_shares_float,
        }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_shares_float_tooltip,
        }),
        value: formatMarketCapValue(stockDetail?.sharesFloat),
      },
      {
        label: intl.formatMessage({ id: ETranslations.market_stock_beta_1y }),
        tooltip: intl.formatMessage({
          id: ETranslations.market_stock_beta_tooltip,
        }),
        value: formatRatioValue(stockDetail?.beta1y),
      },
    ],
    [intl, marketCap, stock, stockDetail],
  );
  const statWidth = columns === 2 ? '50%' : '33.33%';
  const valueSize = columns === 2 ? '$headingMd' : '$headingXl';
  const valueHeight = columns === 2 ? 24 : 28;
  const statHeight = columns === 2 ? 50 : 54;
  const gridHeight = columns === 2 ? undefined : 288;

  if (isStockDetailError) {
    return (
      <YStack height={288} alignItems="center" justifyContent="center" gap="$2">
        <SizableText color="$textSubdued">
          {intl.formatMessage({
            id: ETranslations.global_unknown_error_retry_message,
          })}
        </SizableText>
        <Button
          testID="stock-detail-retry"
          size="small"
          variant="tertiary"
          onPress={() => void retryStockDetail()}
        >
          {intl.formatMessage({ id: ETranslations.global_retry })}
        </Button>
      </YStack>
    );
  }

  // Only the very first load shows skeletons; a refetch keeps the values that
  // are already on screen instead of blanking the whole grid.
  if (isStockDetailLoading && !stockDetail) {
    return (
      <XStack
        testID="stock-detail-stats-skeleton"
        height={gridHeight}
        flexWrap="wrap"
        rowGap="$6"
      >
        {items.map((item) => (
          <YStack
            key={item.label}
            width={statWidth}
            height={statHeight}
            pr="$2.5"
            gap="$1.5"
          >
            <Skeleton width={88} height={16} />
            <Skeleton width={120} height={valueHeight - 4} />
          </YStack>
        ))}
      </XStack>
    );
  }

  return (
    <XStack height={gridHeight} flexWrap="wrap" rowGap="$6">
      {items.map((item) => (
        <YStack
          key={item.label}
          width={statWidth}
          height={statHeight}
          pr="$2.5"
          gap="$1.5"
        >
          <MarketTooltipLabel tooltip={item.tooltip}>
            {item.label}
          </MarketTooltipLabel>
          <SizableText size={valueSize}>{item.value}</SizableText>
        </YStack>
      ))}
    </XStack>
  );
}

function StockPosition({
  portfolioData,
  isRefreshing,
  hasAccount,
  isPortfolioPending,
  isPortfolioIncomplete,
}: {
  portfolioData: IMarketAccountPortfolioDisplayItem[];
  isRefreshing: boolean;
  hasAccount: boolean;
  isPortfolioPending?: boolean;
  isPortfolioIncomplete?: boolean;
}) {
  return (
    <Portfolio
      standalone
      isStock
      hasAccount={hasAccount}
      isPending={isPortfolioPending}
      isFailed={isPortfolioIncomplete}
      portfolioData={portfolioData}
      isRefreshing={isRefreshing}
      isMarketDetail
    />
  );
}

const STOCK_ANALYST_BAR_ROW_HEIGHT = 32;
// The track has to stay readable as a bar, so the distribution column claims a
// floor wide enough for label + track + percentage. Below that the row wraps
// and the column sits under the dial instead of being squeezed beside it.
const STOCK_ANALYST_BAR_MIN_WIDTH = 96;
const STOCK_ANALYST_DISTRIBUTION_MIN_WIDTH = 240;
const STOCK_ANALYST_COMPACT_BAR_ROW_HEIGHT = 28;
const STOCK_ANALYST_COMPACT_SUMMARY_SIZE = 56;

// The provider sends a free-form string (see `formatStockAnalystConsensus`),
// so match it the same way the label does.
function getStockAnalystConsensusTone(consensus?: string) {
  const normalized = consensus?.trim().toLowerCase();
  if (normalized === 'buy' || normalized === 'strong buy') {
    return { bg: '$bgSuccessSubdued', icon: '$iconSuccess' } as const;
  }
  if (normalized === 'sell' || normalized === 'strong sell') {
    return { bg: '$bgCriticalSubdued', icon: '$iconCritical' } as const;
  }
  return { bg: '$bgSubdued', icon: '$iconSubdued' } as const;
}

export function StockAnalystRatings({
  gaugeWidth = STOCK_ANALYST_GAUGE_WIDTH,
  variant = 'gauge',
}: {
  gaugeWidth?: number;
  /** `compact` replaces the dial with the mobile consensus tile. */
  variant?: 'gauge' | 'compact';
} = {}) {
  const isCompact = variant === 'compact';
  const resolvedGaugeWidth = Math.min(gaugeWidth, STOCK_ANALYST_GAUGE_WIDTH);
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const { stockDetail, isStockDetailLoading } = useStockDetail();
  const ratings = stockDetail?.analystRatings;
  const isLoading = isStockDetailLoading && !stockDetail;
  // Parsed here rather than inside the gauge: the dial needs the counts for the
  // needle and the footer reports the same total.
  const ratingCounts = useMemo(
    () => parseStockAnalystRatingCounts(stockDetail?.underlyingMeta),
    [stockDetail?.underlyingMeta],
  );
  const lastUpdatedText = ratings?.updatedAt
    ? formatDate(ratings.updatedAt, { hideTimeForever: true })
    : STAT_FALLBACK_VALUE;
  const lastUpdatedLabel = intl.formatMessage({
    id: ETranslations.market_last_updated,
  });
  const hasRatings = hasStockAnalystRatingsData({
    ratings,
    counts: ratingCounts,
  });
  const footerText =
    ratingCounts.total > 0
      ? intl.formatMessage(
          { id: ETranslations.market_analyst_footer },
          {
            total: ratingCounts.total,
            label: lastUpdatedLabel,
            time: lastUpdatedText,
          },
        )
      : `${lastUpdatedLabel}: ${lastUpdatedText}`;

  if (!isLoading && !hasRatings) {
    return null;
  }

  const barRowHeight = isCompact
    ? STOCK_ANALYST_COMPACT_BAR_ROW_HEIGHT
    : STOCK_ANALYST_BAR_ROW_HEIGHT;
  const distributionRows = [
    {
      key: 'buy',
      label: intl.formatMessage({ id: ETranslations.global_buy }),
      value: ratings?.buy,
      barColor: '$bgSuccessStrong',
    },
    {
      key: 'hold',
      label: intl.formatMessage({
        id: ETranslations.market_stock_rating_hold,
      }),
      value: ratings?.hold,
      barColor: '$neutral8',
    },
    {
      key: 'sell',
      label: intl.formatMessage({ id: ETranslations.global_sell }),
      value: ratings?.sell,
      barColor: '$bgCriticalStrong',
    },
  ].map((item) => {
    const barWidth = Math.min(100, Math.max(0, Number(item.value) || 0));
    return (
      <XStack key={item.key} height={barRowHeight} alignItems="center" gap="$3">
        <SizableText size="$bodyMdMedium" minWidth={32} flexShrink={0}>
          {item.label}
        </SizableText>
        <Stack
          flex={1}
          // The compact row cannot wrap beside its tile, so its track gives
          // way first on narrow phones and long translated labels.
          minWidth={isCompact ? 0 : STOCK_ANALYST_BAR_MIN_WIDTH}
          height={4}
          borderRadius="$full"
          bg="$neutral5"
          overflow="hidden"
        >
          <Stack
            testID={`stock-analyst-${item.key}-bar`}
            width={`${barWidth}%`}
            height="100%"
            borderRadius="$full"
            bg={item.barColor}
          />
        </Stack>
        <SizableText
          testID={`stock-analyst-${item.key}`}
          size="$bodyMdMedium"
          minWidth={48}
          textAlign="right"
          color="$textSubdued"
          flexShrink={0}
          numberOfLines={1}
        >
          {formatDirectPercentValue(item.value)}
        </SizableText>
      </XStack>
    );
  });

  let content: ReactNode;
  if (isCompact) {
    const consensusTone = getStockAnalystConsensusTone(ratings?.consensus);
    content = isLoading ? (
      <XStack
        testID="stock-detail-analyst-ratings-skeleton"
        alignItems="center"
        gap="$5"
        py="$2"
      >
        <Skeleton
          width={STOCK_ANALYST_COMPACT_SUMMARY_SIZE}
          height={STOCK_ANALYST_COMPACT_SUMMARY_SIZE}
          borderRadius="$2"
        />
        {/* Three 24px bars with 6px gaps match the 84px of loaded rows. */}
        <YStack flex={1} gap="$1.5">
          <Skeleton width="100%" height={24} />
          <Skeleton width="100%" height={24} />
          <Skeleton width="100%" height={24} />
        </YStack>
      </XStack>
    ) : (
      <XStack alignItems="center" gap="$5" py="$2" pr="$2">
        <YStack
          testID="stock-analyst-consensus-summary"
          // Square for short verdicts like "Buy"; widens for "Strong buy" and
          // longer translations instead of truncating them.
          minWidth={STOCK_ANALYST_COMPACT_SUMMARY_SIZE}
          height={STOCK_ANALYST_COMPACT_SUMMARY_SIZE}
          px="$2"
          flexShrink={0}
          borderRadius="$2"
          bg={consensusTone.bg}
          alignItems="center"
          justifyContent="center"
        >
          <Icon name="SpeedOutline" size="$5" color={consensusTone.icon} />
          <SizableText
            testID="stock-analyst-consensus"
            size="$headingSm"
            textAlign="center"
            numberOfLines={1}
          >
            {formatStockAnalystConsensus({ intl, analystRatings: ratings })}
          </SizableText>
        </YStack>
        <YStack flex={1} justifyContent="center">
          {distributionRows}
        </YStack>
      </XStack>
    );
  } else {
    content = isLoading ? (
      <XStack
        testID="stock-detail-analyst-ratings-skeleton"
        flexWrap="wrap"
        gap="$8"
        alignItems="center"
        // Only bites once the row wraps: until then the distribution column
        // grows into the leftover space and there is nothing to centre.
        justifyContent="center"
        py="$2"
      >
        <Skeleton
          width={resolvedGaugeWidth}
          height={
            STOCK_ANALYST_GAUGE_HEIGHT *
            (resolvedGaugeWidth / STOCK_ANALYST_GAUGE_WIDTH)
          }
        />
        {/* Three 24px bars with 12px gaps add up to the 96px the loaded
        bars occupy, so the section does not jump when data lands. */}
        <YStack
          flex={1}
          minWidth={STOCK_ANALYST_DISTRIBUTION_MIN_WIDTH}
          gap="$3"
        >
          <Skeleton width="100%" height={24} />
          <Skeleton width="100%" height={24} />
          <Skeleton width="100%" height={24} />
        </YStack>
      </XStack>
    ) : (
      <XStack
        flexWrap="wrap"
        gap="$8"
        alignItems="center"
        justifyContent="center"
        py="$2"
        pr="$2"
      >
        <StockAnalystGauge
          ratings={ratings}
          ratingCounts={ratingCounts}
          width={resolvedGaugeWidth}
        />
        <YStack
          flex={1}
          minWidth={STOCK_ANALYST_DISTRIBUTION_MIN_WIDTH}
          justifyContent="center"
        >
          {distributionRows}
        </YStack>
      </XStack>
    );
  }

  return (
    <YStack
      testID="stock-detail-analyst-ratings"
      minHeight={216}
      px={STOCK_DETAIL_HORIZONTAL_GUTTER}
      py="$8"
      gap="$4"
    >
      <SizableText size="$headingXl">
        {intl.formatMessage({ id: ETranslations.market_stock_analyst_ratings })}
      </SizableText>
      {content}
      <SizableText size="$bodySm" color="$textDisabled">
        {footerText}
      </SizableText>
    </YStack>
  );
}

export function StockAbout({
  columns = 4,
}: {
  columns?: 2 | 4;
} = {}) {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const { tokenDetail } = useTokenDetail();
  const { stockDetail, stockId } = useStockDetail();
  const stock = tokenDetail?.stock;
  const ticker =
    stockDetail?.symbol ||
    stock?.underlyingAssetTicker ||
    stock?.title ||
    tokenDetail?.symbol ||
    stockId;
  const about = stockDetail?.about ?? stock?.about;
  const employeeCount = Number(about?.employees);
  const formattedEmployees = Number.isFinite(employeeCount)
    ? intl.formatNumber(employeeCount)
    : STAT_FALLBACK_VALUE;
  const description =
    about?.description ??
    stockDetail?.introduction ??
    intl.formatMessage({ id: ETranslations.market_stock_about_unavailable });

  return (
    <YStack
      testID="stock-detail-about"
      px={STOCK_DETAIL_HORIZONTAL_GUTTER}
      pb="$3"
    >
      <YStack py="$8" gap="$6">
        <SizableText size="$headingXl">
          {intl.formatMessage(
            { id: ETranslations.market_about_title },
            { ticker },
          )}
        </SizableText>
        <XStack
          height={columns === 2 ? undefined : 46}
          flexWrap={columns === 2 ? 'wrap' : undefined}
          rowGap={columns === 2 ? '$6' : undefined}
        >
          <YStack
            width={columns === 2 ? '50%' : undefined}
            flex={columns === 2 ? undefined : 1}
            pr="$2.5"
            gap="$1.5"
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.market_stock_about_ceo,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {about?.ceo || STAT_FALLBACK_VALUE}
            </SizableText>
          </YStack>
          <YStack
            width={columns === 2 ? '50%' : undefined}
            flex={columns === 2 ? undefined : 1}
            pr="$2.5"
            gap="$1.5"
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.market_stock_about_employees,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">{formattedEmployees}</SizableText>
          </YStack>
          <YStack
            width={columns === 2 ? '50%' : undefined}
            flex={columns === 2 ? undefined : 1}
            pr="$2.5"
            gap="$1.5"
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({ id: ETranslations.exchange__title })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {about?.exchange || STAT_FALLBACK_VALUE}
            </SizableText>
          </YStack>
          <YStack
            width={columns === 2 ? '50%' : undefined}
            flex={columns === 2 ? undefined : 1}
            pr="$2.5"
            gap="$1.5"
          >
            <SizableText size="$bodyMd" color="$textSubdued">
              {intl.formatMessage({
                id: ETranslations.market_stock_about_ipo_date,
              })}
            </SizableText>
            <SizableText size="$bodyMdMedium">
              {about?.ipoDate
                ? formatDate(about.ipoDate, { hideTimeForever: true })
                : STAT_FALLBACK_VALUE}
            </SizableText>
          </YStack>
        </XStack>
        <MarketAboutDescription
          description={description}
          testID="stock-about-description"
          toggleTestID="stock-about-description-toggle"
          collapsedLines={columns === 2 ? 4 : undefined}
        />
      </YStack>
    </YStack>
  );
}

export function useStockDetailTab(
  initialSection?: IMarketStockDetailInitialSection,
) {
  const { preferPosition, recordTabChange } = useMarketDetailPositionTab();
  // Opens on My position when that was the last tab picked on any detail
  // page; switching stocks in place keeps the tab on screen. An explicit
  // Overview entry (Swap's "view full data") wins over that preference
  // without changing it.
  const [activeTab, setActiveTab] = useState<IStockDetailTab>(() =>
    initialSection !== 'overview' && preferPosition ? 'position' : 'overview',
  );
  useEffect(() => {
    if (initialSection === 'overview') setActiveTab('overview');
  }, [initialSection]);
  const selectTab = useCallback(
    (tab: IStockDetailTab) => {
      setActiveTab(tab);
      recordTabChange(tab === 'position');
    },
    [recordTabChange],
  );
  return { activeTab, selectTab };
}

function StockOverview({
  portfolioData,
  isRefreshing,
  hasAccount,
  isPortfolioPending,
  isPortfolioIncomplete,
  initialSection,
}: {
  portfolioData: IMarketAccountPortfolioDisplayItem[];
  isRefreshing: boolean;
  hasAccount: boolean;
  isPortfolioPending?: boolean;
  isPortfolioIncomplete?: boolean;
  initialSection?: IMarketStockDetailInitialSection;
}) {
  const intl = useIntl();
  const { activeTab, selectTab } = useStockDetailTab(initialSection);
  const { stockId } = useStockDetail();
  const { ref, minHeight, preserveScrollPosition } =
    useMarketDetailTabMinHeight(stockId);
  const handleTabChange = (tab: IStockDetailTab) => {
    preserveScrollPosition();
    selectTab(tab);
  };

  return (
    <YStack ref={ref} minHeight={minHeight}>
      <XStack
        testID={STOCK_DETAIL_TABS_TEST_ID}
        height={44}
        px={STOCK_DETAIL_HORIZONTAL_GUTTER}
        gap="$6"
        alignItems="center"
      >
        <Button
          testID="stock-detail-tab-overview"
          size="medium"
          variant="tertiary"
          color={activeTab === 'overview' ? '$text' : '$textSubdued'}
          bg="$transparent"
          hoverStyle={{ bg: '$transparent' }}
          pressStyle={{ bg: '$transparent' }}
          borderRadius={0}
          borderBottomWidth={activeTab === 'overview' ? 2 : 0}
          borderBottomColor="$borderActive"
          height={44}
          m="$0"
          px="$0"
          onPress={() => handleTabChange('overview')}
        >
          {intl.formatMessage({ id: ETranslations.global_overview })}
        </Button>
        <Button
          testID="stock-detail-tab-position"
          size="medium"
          variant="tertiary"
          color={activeTab === 'position' ? '$text' : '$textSubdued'}
          bg="$transparent"
          hoverStyle={{ bg: '$transparent' }}
          pressStyle={{ bg: '$transparent' }}
          borderRadius={0}
          borderBottomWidth={activeTab === 'position' ? 2 : 0}
          borderBottomColor="$borderActive"
          height={44}
          m="$0"
          px="$0"
          onPress={() => handleTabChange('position')}
        >
          {intl.formatMessage({
            id: ETranslations.dexmarket_details_myposition,
          })}
        </Button>
      </XStack>
      {activeTab === 'overview' ? (
        <>
          <YStack minHeight={344} px={STOCK_DETAIL_HORIZONTAL_GUTTER} pt="$2">
            <YStack minHeight={336} py="$6">
              <StockOverviewGrid />
            </YStack>
          </YStack>
          <StockEventsSection />
          <StockAnalystRatings />
          {stockId ? <StockFinancials stockId={stockId} /> : null}
          <StockNewsSection />
          <StockAbout />
        </>
      ) : (
        // Portfolio brings its own horizontal padding, so it gets no outer
        // gutter that would double-indent the table.
        <YStack minHeight={MARKET_DETAIL_TABS_MIN_HEIGHT}>
          <StockPosition
            portfolioData={portfolioData}
            isRefreshing={isRefreshing}
            hasAccount={hasAccount}
            isPortfolioPending={isPortfolioPending}
            isPortfolioIncomplete={isPortfolioIncomplete}
          />
        </YStack>
      )}
    </YStack>
  );
}

export function StockDesktopLayout({
  active,
  marketTradingView,
  swapToken,
  swapInputDraftKey,
  chartMode,
  isChartSwitchDisabled,
  disableTrade,
  isTradeLoading,
  showFavoriteButton,
  isChartFullscreen,
  chartFullscreenZIndex,
  onChartSwitch,
  onEnterChartFullscreen,
  initialSection,
  portfolio,
}: {
  active?: boolean;
  marketTradingView: ReactNode;
  swapToken: ISwapToken;
  swapInputDraftKey: string;
  chartMode: ITradingViewChartMode;
  isChartSwitchDisabled?: boolean;
  disableTrade?: boolean;
  isTradeLoading?: boolean;
  showFavoriteButton: boolean;
  isChartFullscreen: boolean;
  chartFullscreenZIndex: number;
  onChartSwitch: () => void;
  // Pro renders the source and expand controls itself, because the widget's
  // control row hands its trailing slots to this page's stable overlay.
  onEnterChartFullscreen: () => void;
  initialSection?: IMarketStockDetailInitialSection;
  portfolio: IMarketDetailPortfolioData;
}) {
  const { selectedTokenVariant, stockDetail } = useStockDetail();
  const {
    portfolioData: stockPortfolioData,
    resolvedVariantKeys,
    isRefreshing: isStockPortfolioRefreshing,
    hasPortfolioAccount: hasStockPortfolioAccount,
    isPortfolioPending: isStockPortfolioPending,
    isPortfolioFailed: isStockPortfolioIncomplete,
  } = portfolio;
  const {
    priceMode,
    handlePriceModeChange,
    sharePriceAvailable,
    isPriceSourceReady,
  } = useStockPriceSource();

  return (
    <Stack
      testID="stock-token-detail-desktop"
      {...MARKET_DESKTOP_CONTENT_FRAME_PROPS}
      py="$5"
    >
      <StockPageHeader showFavoriteButton={showFavoriteButton} />
      <XStack
        testID="stock-token-detail-columns"
        width="100%"
        alignItems="flex-start"
        gap={STOCK_DETAIL_COLUMN_GAP}
      >
        <YStack testID="stock-token-detail-main" flex={1} minWidth={0}>
          <YStack
            testID="stock-token-detail-chart"
            width="100%"
            minHeight={600}
            px={STOCK_DETAIL_HORIZONTAL_GUTTER}
            pt="$5"
            pb="$8"
            gap="$4"
          >
            {isPriceSourceReady ? (
              <>
                <StockPriceHeader
                  priceMode={priceMode}
                  sharePriceAvailable={sharePriceAvailable}
                  onPriceModeChange={handlePriceModeChange}
                />
                <StockChart
                  active={active}
                  chartContainerTestID="stock-token-detail-tradingview"
                  fullscreenZIndex={chartFullscreenZIndex}
                  fullscreenStyle={{
                    position: 'fixed',
                    left: 0,
                    top: 0,
                    right: 0,
                    bottom: platformEnv.isWeb ? 40 : 0,
                  }}
                  marketTradingView={marketTradingView}
                  priceMode={priceMode}
                  chartMode={chartMode}
                  isChartSwitchDisabled={isChartSwitchDisabled}
                  onChartSwitch={onChartSwitch}
                  isChartFullscreen={isChartFullscreen}
                  onEnterChartFullscreen={onEnterChartFullscreen}
                />
              </>
            ) : (
              <Stack flex={1} alignItems="center" justifyContent="center">
                <Spinner size="large" />
              </Stack>
            )}
          </YStack>
          {/* The tab owns the whole lower region: Overview carries the stat
              grid and the editorial sections, My position replaces all of
              them. */}
          <StockOverview
            portfolioData={stockPortfolioData}
            isRefreshing={isStockPortfolioRefreshing}
            hasAccount={hasStockPortfolioAccount}
            isPortfolioPending={isStockPortfolioPending}
            isPortfolioIncomplete={isStockPortfolioIncomplete}
            initialSection={initialSection}
          />
        </YStack>

        <Stack
          testID="stock-token-detail-trade"
          {...MARKET_DETAIL_TRADE_COLUMN_PROPS}
          mt="$6"
        >
          <MarketEmbeddedSwap
            swapToken={swapToken}
            inputDraftKey={swapInputDraftKey}
            disabled={disableTrade}
            isTradeLoading={isTradeLoading}
            embeddedStockTrade
            stockTradeToken={swapToken}
            stockTradePortfolioData={stockPortfolioData}
            stockTradeResolvedVariantKeys={resolvedVariantKeys}
            stockTradeConfig={{
              tokenToAssetRatio: selectedTokenVariant?.tokenToAssetRatio,
              underlyingSymbol: stockDetail?.symbol,
            }}
          />
        </Stack>
      </XStack>
    </Stack>
  );
}
