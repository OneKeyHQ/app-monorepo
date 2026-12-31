import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
// cspell:words tokenholder
import type { ReactNode } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  NumberSizeableText,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  Tooltip,
  XStack,
  YStack,
  useMedia,
} from '@onekeyhq/components';
import {
  type ITradingViewNativeSource,
  TradingViewNative,
  getTradingViewNativeSourceKey,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import { useUSMarketTradingHours } from '@onekeyhq/kit/src/hooks/useUSMarketTradingHours';
import { BaseMarketTokenPrice } from '@onekeyhq/kit/src/views/Market/components/MarketTokenPrice';
import { MarketTooltipLabel } from '@onekeyhq/kit/src/views/Market/components/MarketTooltipLabel';
import { StockMarketStatusBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import type { IStockTokenTradingStatus } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import { StockShareTitleDesktop } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockShareTitle/StockShareTitle';
import type { IStockSimpleChartRange } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/StockSimpleChart';
import { StockSimpleChartContent } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/StockSimpleChart';
import {
  type IStockSimpleChartRangeChange,
  hasStockSimpleChartSessions,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import {
  StockSimpleChartTimeRangeSelect,
  useStockSimpleChartSelection,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/StockSimpleChartTimeRangeSelect';
import { StockTokenInfoPopover } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockTokenInfo/StockTokenInfoPopover';
import { StockTokenVariantSelector } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/TokenSelector/StockTokenVariantSelector';
import {
  getMarketPriceChangeLabelId,
  getMarketSimpleChartRangePriceChange,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/MarketSimpleChartRangeChangeContext';
import { useStockDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockDetailContext';
import { useResolvedStockShareTitleQuote } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/StockShareTitleQuoteContext';
import { useSelectedStockTokenTrading } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/hooks/useSelectedStockTokenTrading';
import { MarketDesktopChartContainer } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/components/MarketDesktopChartContainer';
import {
  MARKET_CHART_TOOLBAR_HEIGHT,
  MARKET_SIMPLE_CHART_RANGE_GAP,
  MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH,
  MARKET_SIMPLE_CHART_TIME_RANGE_MIN_WIDTH,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/components/marketSimpleChartConstants';
import { StockChartModeControl } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/components/StockChartModeControl';
import { getMarketStockChartPreviousClose } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketStockPreviousClose';
import { formatPriceChangeDisplay } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/statValue';
import { buildStockInfoFromPublicDetail } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/stockPublicDataUtils';
import type { IStockShareTitleQuote } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/stockShareTitleQuote';
import { useToMarketStockDetailPage } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketStockList/hooks/useToMarketStockDetailPage';
import { useMarketDetailChartDisplayModePersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { SwapTestIDs } from '../../testIDs';
import {
  SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE,
  SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE,
} from '../../utils/swapDesktopCardShadow';
import { getSwapKLineTradingViewNativeSource } from '../modal/swapKLineTradingViewNativeUtils';

import { SwapStockMarketDataGrid } from './SwapStockMarketData';
import { useSwapStockSelection } from './SwapStockMarketProvider';
import {
  SwapStockMyPosition,
  useSwapStockPortfolio,
} from './SwapStockPortfolio';
import { SwapStockTickerSelector } from './SwapStockTickerSelector';
import { SwapStockTokenDetails } from './SwapStockTokenDetails';
import { useSwapStockTradeContext } from './SwapStockTradeProvider';

const CHART_PANE_RANGE_ROW_STYLE = {
  alignItems: 'center',
  gap: 2,
} as const;

const STOCK_CHART_RANGE_LABELS: Record<IStockSimpleChartRange, ETranslations> =
  {
    '1H': ETranslations.market_1h,
    '1D': ETranslations.market_1d,
    '1W': ETranslations.market_1w,
    '1M': ETranslations.market_1m,
    '1Y': ETranslations.market_1y,
    '5Y': ETranslations.market_5y,
    All: ETranslations.global_all,
  };

function useSwapStockPrice(
  priceMode: 'share' | 'token',
  chartPrice?: string,
  rangeChange?: IStockSimpleChartRangeChange,
) {
  const { stockDetail, selectedTokenVariant } = useStockDetail();
  const { displayStockTokenDetail: tokenDetail } = useSwapStockTradeContext();
  const price =
    priceMode === 'share'
      ? stockDetail?.price
      : (chartPrice ?? tokenDetail?.price);
  const rangePriceChange = getMarketSimpleChartRangePriceChange(
    rangeChange,
    priceMode,
  );
  const percent =
    rangePriceChange?.priceChangePercent ??
    (priceMode === 'share'
      ? stockDetail?.priceChange24hPercent
      : tokenDetail?.priceChange24hPercent);
  const reportedChange =
    rangePriceChange?.priceChangeValue ??
    (priceMode === 'share' ? stockDetail?.priceChange24hValue : undefined);
  const change = useMemo(() => {
    const reported = new BigNumber(reportedChange ?? '');
    const quote = new BigNumber(price ?? '');
    const ratio = new BigNumber(percent ?? '').div(100).plus(1);
    const value = reported.isFinite()
      ? reported
      : quote.minus(quote.div(ratio));
    return value.isFinite()
      ? (value.abs().gte(0.01) ? value.decimalPlaces(2) : value).toFixed()
      : undefined;
  }, [percent, price, reportedChange]);
  // The stock header must wait for the public stock detail. Falling back to a
  // token's stock snapshot here can briefly turn a loading state into the
  // misleading "24/7" badge before the listing's market status arrives.
  const status = stockDetail
    ? buildStockInfoFromPublicDetail(stockDetail, {
        source: tokenDetail?.stock?.source ?? selectedTokenVariant?.issuer,
        isPaused:
          tokenDetail?.stock?.isPaused ??
          selectedTokenVariant?.tradingHours?.isPaused,
      })
    : undefined;
  return { price, percent, change, status };
}

// Same dashed hover explanation as the Market stock header: the share quote
// tracks the listed security, the token quote is on-chain.
function StockPriceTooltip({
  priceMode,
  children,
}: {
  priceMode: 'share' | 'token';
  children: ReactNode;
}) {
  const intl = useIntl();
  return (
    <MarketTooltipLabel
      testID="swap-stock-price-tooltip-trigger"
      hovering
      placement="bottom"
      alignSelf="baseline"
      tooltip={intl.formatMessage({
        id:
          priceMode === 'share'
            ? ETranslations.market_stock_price_underlying_tooltip
            : ETranslations.market_token_price_onchain_tooltip,
      })}
    >
      {children}
    </MarketTooltipLabel>
  );
}

// Matches the title it stands in for: the line heights hold its room, and the
// bars are as tall as the figures instead of filling the lines.
function StockTitleSkeleton({ isTwoPrice }: { isTwoPrice: boolean }) {
  return (
    <XStack
      testID="swap-stock-title-loading"
      // Like the title, takes the row's width without asking for any.
      width={0}
      minWidth="100%"
      gap={40}
    >
      {(isTwoPrice ? ['close', 'latest'] : ['price']).map((key) => (
        <YStack
          key={key}
          testID={`swap-stock-title-loading-${key}`}
          width={160}
          flexShrink={1}
          gap={isTwoPrice ? '$1.5' : '$2'}
        >
          <Stack height={isTwoPrice ? 36 : 40} justifyContent="center">
            <Skeleton width="100%" height={20} />
          </Stack>
          <Stack height={20} justifyContent="center">
            <Skeleton width="75%" height={12} />
          </Stack>
        </YStack>
      ))}
    </XStack>
  );
}

function StockPrice({
  chartPrice,
  isPriceSourceReady,
  mobile,
  priceMode,
  rangeChange,
}: {
  chartPrice?: string;
  isPriceSourceReady: boolean;
  mobile?: boolean;
  priceMode: 'share' | 'token';
  rangeChange?: IStockSimpleChartRangeChange;
}) {
  const { price, percent, change } = useSwapStockPrice(
    priceMode,
    chartPrice,
    rangeChange,
  );
  const { stockDetail } = useStockDetail();
  const selection = useSwapStockSelection();
  const intl = useIntl();
  const { color } = formatPriceChangeDisplay(percent);
  const size = mobile ? '$bodySm' : '$bodyLg';
  const changeSize = mobile ? '$bodySm' : '$bodyLgMedium';
  // A failed share quote falls back to the token price, so there is no error
  // state here; the market status and the chart offer the retry.
  const loading =
    Boolean(selection?.stockSelectionPending) ||
    !isPriceSourceReady ||
    (priceMode === 'share' && !stockDetail);
  let content;
  if (loading) {
    // The mobile column is 44px tall and its two lines fill it, so the blocks
    // would sit flush against each other: trim the quote block and leave a gap.
    content = mobile ? (
      <YStack alignItems="flex-end" gap="$1">
        <Skeleton width={112} height={24} />
        <Skeleton width={88} height={16} />
      </YStack>
    ) : (
      <>
        <Skeleton width={128} height={40} />
        <Skeleton width={116} height={24} />
      </>
    );
  } else {
    const quote = (
      <BaseMarketTokenPrice
        price={price ?? '--'}
        tokenName=""
        tokenSymbol=""
        currency="$"
        size={mobile ? '$headingXl' : '$heading4xl'}
      />
    );
    content = (
      <>
        {mobile ? (
          quote
        ) : (
          <StockPriceTooltip priceMode={priceMode}>{quote}</StockPriceTooltip>
        )}
        <XStack gap="$1.5" alignItems="baseline" flexShrink={0}>
          {change ? (
            <NumberSizeableText
              size={changeSize}
              color={color}
              formatter="price"
              formatterOptions={{ currency: '$', showPlusMinusSigns: true }}
            >
              {change}
            </NumberSizeableText>
          ) : null}
          <XStack alignItems="baseline">
            {change ? (
              <SizableText size={changeSize} color={color}>
                (
              </SizableText>
            ) : null}
            <PriceChangePercentage size={changeSize}>
              {percent ?? '--'}
            </PriceChangePercentage>
            {change ? (
              <SizableText size={changeSize} color={color}>
                )
              </SizableText>
            ) : null}
          </XStack>
          <SizableText
            testID="swap-stock-price-change-label"
            // Desktop matches the Market header: 10px from the change, past
            // the row's 6px gap.
            ml={mobile ? undefined : '$1'}
            size={size}
            color="$textSubdued"
          >
            {intl.formatMessage({
              id: getMarketPriceChangeLabelId(rangeChange, priceMode),
            })}
          </SizableText>
        </XStack>
      </>
    );
  }
  return (
    <Stack
      testID="swap-stock-price"
      height={mobile ? 44 : undefined}
      minHeight={mobile ? undefined : 40}
      flexDirection={mobile ? 'column' : 'row'}
      flexWrap={mobile ? 'nowrap' : 'wrap'}
      alignItems={mobile ? 'flex-end' : 'baseline'}
      gap={mobile ? '$0' : '$3.5'}
      rowGap={mobile ? '$0' : '$1.5'}
    >
      {content}
    </Stack>
  );
}

function SwapStockMarketStatus({
  isLoading,
  isError,
  onRetry,
  status,
  inlineSize,
  showLastUpdate,
  tokenTrading,
  loadingWidth = 220,
}: {
  isLoading: boolean;
  isError: boolean;
  onRetry: () => Promise<void>;
  status: ReturnType<typeof useSwapStockPrice>['status'];
  inlineSize?: 'sm';
  showLastUpdate?: boolean;
  tokenTrading?: IStockTokenTradingStatus;
  loadingWidth?: number;
}) {
  const intl = useIntl();
  if (isLoading) {
    if (isError) {
      return (
        <Button
          testID="swap-stock-status-retry"
          size="small"
          variant="tertiary"
          alignSelf="flex-start"
          onPress={() => void onRetry()}
        >
          {intl.formatMessage({ id: ETranslations.global_retry })}
        </Button>
      );
    }
    return <Skeleton width={loadingWidth} height={20} />;
  }
  return (
    <StockMarketStatusBadge
      stock={status}
      variant="inline"
      inlineSize={inlineSize}
      showLastUpdate={showLastUpdate}
      tokenTrading={tokenTrading}
    />
  );
}

// The status needs the stock identity first and its detail second. Every surface
// that shows it offers the retry for whichever step failed.
function useSwapStockStatusRetry() {
  const { isStockDetailStatusError, retryStockDetail } = useStockDetail();
  const selection = useSwapStockSelection();
  const isIdentityError = Boolean(selection?.identityResolutionError);
  const retryIdentityResolution = selection?.retryIdentityResolution;
  const retryStatus = useCallback(async () => {
    if (isIdentityError) {
      retryIdentityResolution?.();
      return;
    }
    await retryStockDetail();
  }, [isIdentityError, retryIdentityResolution, retryStockDetail]);
  return {
    isStatusError:
      (isStockDetailStatusError || isIdentityError) &&
      !selection?.stockSelectionPending,
    retryStatus,
  };
}

// Width the ticker asks for in a header that puts the market status beside it.
const SWAP_STOCK_HEADER_TICKER_BASIS = 300;
const SWAP_STOCK_HEADER_STATUS_LOADING_WIDTH = 96;

export function SwapStockMobileHeader({
  statusBesideTicker,
  tradeModalSettings,
}: {
  // Put the market status on the ticker's row when the header is wide enough
  // for both, for hosts whose header width changes while it is mounted.
  statusBesideTicker?: boolean;
  tradeModalSettings?: ReactNode;
}) {
  const { status } = useSwapStockPrice('share');
  // Mobile trade quotes the token only, so its status is always the token's.
  const tokenTrading = useSelectedStockTokenTrading(true);
  const { isStockDetailReady, stockDetail, stockId } = useStockDetail();
  const { isStatusError, retryStatus } = useSwapStockStatusRetry();
  const selection = useSwapStockSelection();
  const hasCurrentStockDetail = Boolean(
    stockDetail &&
    isStockDetailReady &&
    stockId &&
    stockDetail.stockId.toUpperCase() === stockId.toUpperCase(),
  );
  const isStatusLoading = Boolean(
    selection?.stockSelectionPending || !hasCurrentStockDetail,
  );
  const marketStatus = (
    <Stack
      minHeight={tradeModalSettings ? 16 : 20}
      flexShrink={1}
      testID={
        isStatusLoading && !isStatusError
          ? 'swap-stock-status-loading'
          : undefined
      }
    >
      <SwapStockMarketStatus
        isLoading={isStatusLoading}
        isError={isStatusError}
        onRetry={retryStatus}
        status={status}
        inlineSize={tradeModalSettings ? 'sm' : undefined}
        // Mobile trade quotes the token only, so the share price's
        // last-update note does not apply; show the token's countdown.
        showLastUpdate={false}
        tokenTrading={tokenTrading}
        // Beside the ticker the placeholder is about as wide as the status
        // it stands for, so it sits on the row the status will take and
        // nothing moves when the status arrives.
        loadingWidth={
          statusBesideTicker
            ? SWAP_STOCK_HEADER_STATUS_LOADING_WIDTH
            : undefined
        }
      />
    </Stack>
  );
  if (statusBesideTicker) {
    return (
      // The ticker's basis leaves no room for the status at the folded width,
      // so the status wraps under the ticker there and shares its row once
      // the header is wider. Wrapping is decided by the layout pass itself,
      // so the header is never a frame behind the screen it is drawn on.
      <XStack
        flexWrap="wrap"
        alignItems="center"
        columnGap="$3"
        rowGap="$2"
        pb="$4"
      >
        <Stack
          flexGrow={1}
          flexShrink={1}
          flexBasis={SWAP_STOCK_HEADER_TICKER_BASIS}
          alignItems="flex-start"
        >
          <SwapStockTickerSelector />
        </Stack>
        {marketStatus}
      </XStack>
    );
  }
  return (
    <YStack
      gap={tradeModalSettings ? '$3' : '$2'}
      pt={tradeModalSettings ? '$2' : undefined}
      pb="$5"
    >
      <XStack alignItems="center" justifyContent="space-between" gap="$3">
        <SwapStockTickerSelector readOnly={Boolean(tradeModalSettings)} />
        {tradeModalSettings}
      </XStack>
      {marketStatus}
    </YStack>
  );
}

export function SwapStockVariantSelector({
  hasMarketPanel,
}: {
  hasMarketPanel: boolean;
}) {
  const { gtLg } = useMedia();
  const showPrice = !hasMarketPanel;
  const selection = useSwapStockSelection();
  const { isTokenVariantPending } = useStockDetail();
  const variantLoading = Boolean(
    selection?.loadingScopes.tradeTarget || isTokenVariantPending,
  );
  // The same per-variant lookup the Market page feeds its selector, so the
  // balances in the list match the My position table below the chart.
  const portfolio = useSwapStockPortfolio();
  const intl = useIntl();
  const { currentStockToken, displayStockTokenDetail } =
    useSwapStockTradeContext();
  const priceLabel = (
    <BaseMarketTokenPrice
      price={displayStockTokenDetail?.price ?? currentStockToken?.price ?? '--'}
      tokenName={currentStockToken?.name ?? ''}
      tokenSymbol={currentStockToken?.symbol ?? ''}
      currency="$"
      size="$bodyLgMedium"
    />
  );
  let priceContent: ReactNode;
  if (showPrice) {
    if (variantLoading) {
      priceContent = <Skeleton width={88} height={24} />;
    } else if (gtLg) {
      priceContent = priceLabel;
    } else {
      priceContent = <StockTokenInfoPopover label={priceLabel} />;
    }
  }
  return (
    <YStack gap="$1">
      <XStack
        testID="swap-stock-trade-target"
        h={44}
        pl="$1"
        alignItems="center"
        justifyContent="space-between"
        gap="$2"
      >
        <Stack minHeight={28}>
          <StockTokenVariantSelector
            compact
            fallbackToken={currentStockToken}
            forceLoading={variantLoading}
            onOpenChange={(open) => {
              if (open) selection?.cancelSelection();
            }}
            // Remembers the picked issuer only once the switch commits.
            onSelect={selection?.pickVariant}
            portfolioData={portfolio?.portfolioData}
            resolvedVariantKeys={portfolio?.resolvedVariantKeys}
          />
        </Stack>
        {priceContent}
      </XStack>
      {selection?.selectionError ? (
        <XStack alignItems="center" gap="$2">
          <SizableText size="$bodySm" color="$textCritical">
            {intl.formatMessage({
              id: ETranslations.global_unknown_error_retry_message,
            })}
          </SizableText>
          <Button
            testID="swap-stock-selection-retry"
            size="small"
            variant="tertiary"
            onPress={() => void selection.retrySelection()}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </XStack>
      ) : null}
    </YStack>
  );
}

// Chart-pane props: the panel sits beside the mobile trade ticket, which has
// no frame of its own, so it drops the desktop card's border, padding and halo
// and lines up with the page edge. It fills its host's height.
const SWAP_STOCK_CHART_PANE_PANEL_PROPS = {
  minHeight: 0,
  borderWidth: 0,
  borderRadius: '$0',
  px: '$0',
  py: '$0',
} as const;

// Bounds the wait for the title's own requests, so a failed or stalled one
// cannot keep the prices already loaded behind the skeleton.
const SWAP_STOCK_REVEAL_TIMEOUT_MS = 3000;

// Only the newest trade is worth the wait. The daily closes load apart, and the
// title holds the room of what they add; without a confirmed close, the trade
// waits for them too.
function isTradePending(quote: IStockShareTitleQuote) {
  return quote.isLatestPending && quote.isCloseConfirmed;
}

export function SwapStockMarketPanel({
  chartPane,
}: {
  // Only the price and the chart, for hosts that show the ticker and the
  // market status themselves, with the trade ticket beside the panel and the
  // positions below it.
  chartPane?: boolean;
}) {
  const intl = useIntl();
  // Shared with the Market stock detail chart, so the choice follows the user
  // between the two surfaces.
  const [{ mode: chartMode }, setChartDisplayMode] =
    useMarketDetailChartDisplayModePersistAtom();
  const {
    stockDetail,
    stockId,
    stockQuoteFetchedAt,
    stockEnteredAt,
    stockChartSelectionRef,
    isStockDetailReady,
    selectedTokenVariant,
    isStockDetailError,
    retryStockDetail,
    // Same default as the Market detail page: the share price while the market
    // is open, the token price while it is closed.
    priceSource: {
      priceMode,
      handlePriceModeChange,
      sharePriceAvailable,
      isPriceSourceReady: isStockPriceSourceReady,
    },
  } = useStockDetail();
  const tokenTrading = useSelectedStockTokenTrading(priceMode === 'token');
  const { displayStockTokenDetail: tokenDetail, currentStockToken } =
    useSwapStockTradeContext();
  const tokenScopeKey = `${currentStockToken?.networkId ?? ''}|${currentStockToken?.contractAddress ?? ''}|${String(!!currentStockToken?.isNative)}`;
  const {
    range,
    session,
    hasExplicitSelection,
    capsuleSession,
    selectedRange,
    selectRange,
    selectAutoFallbackRange,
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
    tokenScopeKey,
  );
  const selection = useSwapStockSelection();
  // No stock id reads as token-only, so a stock still being identified would
  // show the token price first and then jump to the share price.
  const isPriceSourceReady =
    isStockPriceSourceReady && !selection?.identityResolutionPending;
  const marketData = useMemo(
    () =>
      tokenDetail && stockDetail
        ? {
            ...tokenDetail,
            stock: buildStockInfoFromPublicDetail(
              stockDetail,
              tokenDetail.stock,
            ),
          }
        : tokenDetail,
    [stockDetail, tokenDetail],
  );
  const { status } = useSwapStockPrice(priceMode);
  const hasCurrentStockDetail = Boolean(
    stockDetail &&
    isStockDetailReady &&
    stockId &&
    stockDetail.stockId.toUpperCase() === stockId.toUpperCase(),
  );
  const isStatusLoading = Boolean(
    selection?.stockSelectionPending || !hasCurrentStockDetail,
  );
  const { isStatusError, retryStatus } = useSwapStockStatusRetry();
  const resolvedShareTitleQuote = useResolvedStockShareTitleQuote({
    tokenStock: tokenDetail?.stock,
  });
  // The title names the market's session, so like the status it waits for the
  // listing's own current detail. The chart reads the same value to stay on
  // the title's figures.
  const shareTitleQuote =
    isPriceSourceReady && !isStatusLoading
      ? resolvedShareTitleQuote
      : undefined;
  const isChartPending =
    Boolean(selection?.stockSelectionPending) || !isPriceSourceReady;
  // The newest trade loads after the stock detail. Hold the first reveal until
  // it is in, so the title and the chart share one skeleton. A stock already on screen is
  // never covered again, e.g. when the closing bell starts a new request.
  const [revealedStockId, setRevealedStockId] = useState<string>();
  const isRevealPending =
    !isChartPending &&
    revealedStockId !== stockId &&
    resolvedShareTitleQuote !== undefined &&
    ((isStatusLoading && !isStatusError) ||
      isTradePending(resolvedShareTitleQuote));
  if (!isChartPending && !isRevealPending && revealedStockId !== stockId) {
    setRevealedStockId(stockId);
  }
  useEffect(() => {
    if (!isRevealPending) return undefined;
    const timer = setTimeout(
      () => setRevealedStockId(stockId),
      SWAP_STOCK_REVEAL_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  }, [isRevealPending, stockId]);
  // Before the quote is known, the market's session tells how many prices the
  // title is about to show.
  const { tradingHours: marketHours } = useUSMarketTradingHours();
  const marketSession = marketHours?.currentSessionKey;
  const isTwoPriceTitle = isRevealPending
    ? !resolvedShareTitleQuote.isRegular && !resolvedShareTitleQuote.isClosed
    : marketSession !== undefined && marketSession !== 'regular';
  const isTitlePending = (isChartPending || isRevealPending) && !isStatusError;
  const toMarket = useToMarketStockDetailPage();
  const rangeSelectorWidth =
    chartRanges.length * MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH +
    (chartRanges.length - 1) * MARKET_SIMPLE_CHART_RANGE_GAP +
    (showsSessions
      ? MARKET_SIMPLE_CHART_TIME_RANGE_MIN_WIDTH + MARKET_SIMPLE_CHART_RANGE_GAP
      : 0);
  // Pro follows the Market page: the share quote charts the listing itself,
  // the token quote charts the selected on-chain token.
  const proChartSource = useMemo<ITradingViewNativeSource | undefined>(() => {
    if (priceMode === 'share') {
      return stockId ? { kind: 'stock', stockId } : undefined;
    }
    return getSwapKLineTradingViewNativeSource({ token: currentStockToken });
  }, [currentStockToken, priceMode, stockId]);
  const isSimpleChart = chartMode === 'simple' || !proChartSource;
  // The two quotes offer different ranges, so wait until one is settled.
  const showChartRanges = isSimpleChart && isPriceSourceReady;
  // Each committed chart scope owns its price. An old chart callback cannot
  // replace the quote after a token, source, or chart-mode switch.
  const chartPriceScope = useMemo(
    () => ({
      stockId,
      networkId: currentStockToken?.networkId,
      tokenAddress: currentStockToken?.contractAddress,
      priceMode,
      isSimpleChart,
      selectionPending: selection?.stockSelectionPending,
    }),
    [
      stockId,
      currentStockToken?.networkId,
      currentStockToken?.contractAddress,
      priceMode,
      isSimpleChart,
      selection?.stockSelectionPending,
    ],
  );
  const activeChartPriceScopeRef = useRef<typeof chartPriceScope | null>(null);
  // The callback follows the requested range; the displayed value follows the
  // asset so it can remain visible with the retained chart during a switch.
  const rangeChangeScope = useMemo(
    () => ({ chartPriceScope, range, session }),
    [chartPriceScope, range, session],
  );
  const activeRangeChangeScopeRef = useRef<typeof rangeChangeScope | null>(
    null,
  );
  const [chartRangeChange, setChartRangeChange] = useState<{
    scope: typeof rangeChangeScope;
    change: IStockSimpleChartRangeChange;
  }>();
  useLayoutEffect(() => {
    activeRangeChangeScopeRef.current = rangeChangeScope;
    return () => {
      activeRangeChangeScopeRef.current = null;
    };
  }, [rangeChangeScope]);
  const handleChartRangeChange = useCallback(
    (change: IStockSimpleChartRangeChange | undefined) => {
      if (activeRangeChangeScopeRef.current !== rangeChangeScope) return;
      if (
        !rangeChangeScope.chartPriceScope.isSimpleChart ||
        rangeChangeScope.chartPriceScope.selectionPending ||
        !change ||
        change.priceMode !== priceMode
      ) {
        setChartRangeChange((current) =>
          current?.scope.chartPriceScope === chartPriceScope
            ? undefined
            : current,
        );
        return;
      }
      setChartRangeChange({ scope: rangeChangeScope, change });
    },
    [chartPriceScope, priceMode, rangeChangeScope],
  );
  const [chartPrice, setChartPrice] = useState<{
    scope: typeof chartPriceScope;
    price: string;
  }>();
  useLayoutEffect(() => {
    activeChartPriceScopeRef.current = chartPriceScope;
    return () => {
      activeChartPriceScopeRef.current = null;
    };
  }, [chartPriceScope]);
  const handleChartPriceUpdate = useCallback(
    (price: number | undefined) => {
      if (activeChartPriceScopeRef.current !== chartPriceScope) return;
      if (
        chartPriceScope.priceMode !== 'token' ||
        chartPriceScope.selectionPending ||
        price === undefined ||
        !Number.isFinite(price) ||
        price <= 0
      ) {
        setChartPrice((current) =>
          current?.scope === chartPriceScope ? undefined : current,
        );
        return;
      }
      setChartPrice({
        scope: chartPriceScope,
        price: new BigNumber(price).toFixed(),
      });
    },
    [chartPriceScope],
  );
  const handleProChartPriceUpdate = useCallback(
    ({ price }: { price: number }) => handleChartPriceUpdate(price),
    [handleChartPriceUpdate],
  );
  const previousClose = getMarketStockChartPreviousClose({
    priceSource: priceMode,
    stockDetail,
    selectedTokenVariant,
    tokenDetail,
    tokenDetailNetworkId: currentStockToken?.networkId,
  });
  const chartToolbar = (
    <XStack
      testID="swap-stock-chart-toolbar"
      height={MARKET_CHART_TOOLBAR_HEIGHT}
      py="$1"
      gap="$3"
      alignItems="center"
    >
      {chartPane ? (
        // The foldable two-pane layout leaves this pane narrower than the
        // capsule and every range together, so they scroll beside the mode
        // switch instead of pushing it out of the clipped pane.
        <ScrollView
          horizontal
          flex={1}
          minWidth={0}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={CHART_PANE_RANGE_ROW_STYLE}
        >
          {showChartRanges && showsSessions ? (
            <StockSimpleChartTimeRangeSelect
              testID="swap-stock-chart-time-range"
              height={32}
              capsuleSession={capsuleSession}
              session={session}
              tradingHours={tradingHours}
              onSessionChange={selectSession}
            />
          ) : null}
          {showChartRanges
            ? chartRanges.map((value) => (
                <Stack
                  key={value}
                  minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
                  height={32}
                  flexShrink={0}
                >
                  <Button
                    testID={`swap-stock-chart-range-${value}`}
                    minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
                    height={32}
                    m="$0"
                    px="$2"
                    borderWidth={0}
                    size="small"
                    variant={selectedRange === value ? 'secondary' : 'tertiary'}
                    borderRadius="$full"
                    onPress={() => selectRange(value)}
                  >
                    {intl.formatMessage({
                      id: STOCK_CHART_RANGE_LABELS[value],
                    })}
                  </Button>
                </Stack>
              ))
            : null}
        </ScrollView>
      ) : (
        <XStack
          flex={1}
          minWidth={isSimpleChart ? rangeSelectorWidth : 0}
          alignItems="center"
          gap="$0.5"
        >
          {showChartRanges && showsSessions ? (
            <StockSimpleChartTimeRangeSelect
              testID="swap-stock-chart-time-range"
              height={32}
              capsuleSession={capsuleSession}
              session={session}
              tradingHours={tradingHours}
              onSessionChange={selectSession}
            />
          ) : null}
          {showChartRanges
            ? chartRanges.map((value) => (
                <Stack
                  key={value}
                  minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
                  height={32}
                  flexShrink={0}
                >
                  <Button
                    testID={`swap-stock-chart-range-${value}`}
                    minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
                    height={32}
                    m="$0"
                    px="$2"
                    borderWidth={0}
                    size="small"
                    variant={selectedRange === value ? 'secondary' : 'tertiary'}
                    borderRadius="$full"
                    onPress={() => selectRange(value)}
                  >
                    {intl.formatMessage({
                      id: STOCK_CHART_RANGE_LABELS[value],
                    })}
                  </Button>
                </Stack>
              ))
            : null}
        </XStack>
      )}
      {/* Reflect what is drawn: with no Pro source the simple chart
          stands in, so the control must not claim Pro. */}
      <StockChartModeControl
        mode={isSimpleChart ? 'simple' : 'pro'}
        onChange={(mode) => setChartDisplayMode({ mode })}
      />
    </XStack>
  );

  const chartBody = (
    <YStack flex={1} minHeight={0} minWidth={0} position="relative">
      {isChartPending || isRevealPending ? (
        <Stack
          testID="swap-stock-chart-loading"
          position="absolute"
          top={0}
          right={0}
          bottom={0}
          left={0}
        >
          <Skeleton width="100%" height="100%" />
        </Stack>
      ) : null}
      {/* Mounted under the skeleton, so its request does not wait as well. */}
      <YStack
        testID="swap-stock-chart-content"
        flex={1}
        minHeight={0}
        minWidth={0}
        opacity={isRevealPending ? 0 : 1}
        pointerEvents={isRevealPending ? 'none' : 'auto'}
        // Kept unflattened, so the toggle can't reshape the Android view tree
        // mid-transition.
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
      >
        {!isChartPending && isSimpleChart ? (
          <StockSimpleChartContent
            retainOnRemount={!platformEnv.isExtension}
            retainPreviousRange
            priceMode={priceMode}
            priceScaleFormat="full"
            onPriceUpdate={handleChartPriceUpdate}
            onRangeChange={handleChartRangeChange}
            {...(priceMode === 'token'
              ? {
                  allowAutoFallback: !hasExplicitSelection,
                  onRangeFallback: selectAutoFallbackRange,
                }
              : undefined)}
            range={range}
            session={session}
            tradingHours={tradingHours}
            stockId={stockId}
            stockDetail={stockDetail}
            shareTitleQuote={shareTitleQuote}
            isRangeChangeFlush
            tokenDetail={tokenDetail}
            networkId={currentStockToken?.networkId ?? ''}
            tokenAddress={currentStockToken?.contractAddress ?? ''}
            isNative={!!currentStockToken?.isNative}
            requestError={Boolean(
              selection?.identityResolutionError ||
              (isStockDetailError && !stockId),
            )}
            onRequestRetry={() => {
              if (selection?.identityResolutionError) {
                selection.retryIdentityResolution();
              } else {
                void retryStockDetail();
              }
            }}
          />
        ) : null}
        {!isChartPending && !isSimpleChart ? (
          <Stack flex={1} minWidth={0} overflow="hidden">
            <TradingViewNative
              key={getTradingViewNativeSourceKey(proChartSource)}
              testID="swap-stock-pro-chart"
              source={proChartSource}
              onPriceUpdate={handleProChartPriceUpdate}
              enablePreviousClose
              previousClose={previousClose}
              forcedChartType="candlestick"
              enableNativeChartSettings
              nativeControlsLayoutMode="desktop"
              nativeControlsFlushHorizontalInset
            />
          </Stack>
        ) : null}
      </YStack>
    </YStack>
  );

  let titleContent: ReactNode;
  if (isTitlePending) {
    titleContent = <StockTitleSkeleton isTwoPrice={isTwoPriceTitle} />;
  } else if (shareTitleQuote) {
    titleContent = (
      // Names its own session, so the status below is not repeated.
      <StockShareTitleDesktop
        quote={shareTitleQuote}
        stock={status}
        renderMainPrice={(price) => (
          <StockPriceTooltip priceMode="share">{price}</StockPriceTooltip>
        )}
      />
    );
  } else {
    titleContent = (
      <>
        <StockPrice
          priceMode={priceMode}
          isPriceSourceReady={isPriceSourceReady}
          rangeChange={
            chartRangeChange?.scope.chartPriceScope === chartPriceScope
              ? chartRangeChange.change
              : undefined
          }
          chartPrice={
            chartPrice?.scope === chartPriceScope ? chartPrice.price : undefined
          }
        />
        {chartPane ? null : (
          <Stack
            minHeight={20}
            testID={
              isStatusLoading && !isStatusError
                ? 'swap-stock-status-loading'
                : undefined
            }
          >
            <SwapStockMarketStatus
              isLoading={isStatusLoading}
              isError={isStatusError}
              onRetry={retryStatus}
              status={status}
              showLastUpdate={priceMode === 'share'}
              tokenTrading={tokenTrading}
            />
          </Stack>
        )}
      </>
    );
  }

  return (
    <YStack
      testID={SwapTestIDs.stockMarketPanel}
      flex={1}
      minWidth={0}
      borderWidth={1}
      borderColor="$borderSubdued"
      borderRadius="$5"
      px="$5"
      py="$5"
      gap="$7"
      elevationAndroid={chartPane ? undefined : '$1'}
      $platform-web={chartPane ? undefined : SWAP_DESKTOP_CARD_SHADOW_WEB_STYLE}
      style={chartPane ? undefined : SWAP_DESKTOP_CARD_SHADOW_NATIVE_STYLE}
      {...(chartPane ? SWAP_STOCK_CHART_PANE_PANEL_PROPS : undefined)}
    >
      <YStack gap="$4" {...(chartPane ? { flex: 1, minHeight: 0 } : undefined)}>
        {chartPane ? null : <SwapStockTickerSelector />}
        <XStack
          mt={chartPane ? '$0' : '$4'}
          alignItems="flex-start"
          justifyContent="space-between"
          gap="$2"
          flexWrap="wrap"
        >
          <YStack
            flexGrow={1}
            flexShrink={1}
            flexBasis={0}
            // `min-content` is a web-only length.
            minWidth={platformEnv.isNative ? 0 : 'min-content'}
            gap="$2"
          >
            {titleContent}
          </YStack>
          {sharePriceAvailable ? (
            <XStack py="$1" gap="$0.5">
              {(['share', 'token'] as const).map((mode) => (
                <Tooltip
                  key={mode}
                  placement="top"
                  renderTrigger={
                    // eslint-disable-next-line props-checker/validator -- Tooltip injects the trigger handlers.
                    <Button
                      testID={`swap-stock-price-mode-${mode}`}
                      height={30}
                      m="$0"
                      px="$2.5"
                      borderWidth={0}
                      flexShrink={0}
                      textEllipsis
                      size="small"
                      variant={
                        isPriceSourceReady && priceMode === mode
                          ? 'secondary'
                          : 'tertiary'
                      }
                      borderRadius="$full"
                      onPress={() => handlePriceModeChange(mode)}
                    >
                      {intl.formatMessage({
                        id:
                          mode === 'share'
                            ? ETranslations.market_share_price
                            : ETranslations.market_token_price,
                      })}
                    </Button>
                  }
                  renderContent={
                    <SizableText size="$bodySm">
                      {intl.formatMessage({
                        id:
                          mode === 'share'
                            ? ETranslations.market_toggle_share_price_tooltip
                            : ETranslations.market_toggle_token_price_tooltip,
                      })}
                    </SizableText>
                  }
                />
              ))}
            </XStack>
          ) : null}
        </XStack>
        {chartPane ? (
          // The desktop container is a drag-resizable box sized from the
          // viewport; here the chart takes whatever height the host leaves.
          <>
            <YStack testID="swap-stock-chart" flex={1} minHeight={0}>
              {chartBody}
            </YStack>
            {chartToolbar}
          </>
        ) : (
          <MarketDesktopChartContainer
            testID="swap-stock-chart"
            isFullscreen={false}
            footer={chartToolbar}
          >
            {chartBody}
          </MarketDesktopChartContainer>
        )}
      </YStack>
      {chartPane ? null : (
        <>
          <SwapStockMyPosition />
          <SwapStockMarketDataGrid
            tokenDetail={
              selection?.stockSelectionPending ? undefined : marketData
            }
          />
          <SwapStockTokenDetails
            summary
            tokenDetail={tokenDetail}
            networkId={currentStockToken?.networkId}
            loading={Boolean(selection?.stockSelectionPending) || !tokenDetail}
            corporateActionToken={
              stockId && selectedTokenVariant?.contractAddress
                ? { ...selectedTokenVariant, stockId }
                : undefined
            }
            tokenholderProtections={
              selectedTokenVariant?.tokenholderProtections
            }
          />
          <XStack justifyContent="center">
            <Button
              testID="swap-stock-view-in-market"
              size="small"
              variant="tertiary"
              iconAfter="OpenOutline"
              disabled={!stockId || Boolean(selection?.stockSelectionPending)}
              onPress={() => {
                if (stockId)
                  void toMarket({
                    stockId,
                    symbol: stockDetail?.symbol ?? stockId,
                    name: stockDetail?.name ?? '',
                    logoUrl: stockDetail?.logoUrl ?? '',
                    networkId: currentStockToken?.networkId,
                    tokenAddress: currentStockToken?.contractAddress,
                    // This panel already shows the chart; landing on the same
                    // chart reads as if nothing happened (OK-64089).
                    initialSection: 'overview',
                    // Back on that detail returns here instead of the Market list.
                    from: EEnterWay.SwapStock,
                  });
              }}
            >
              {intl.formatMessage({
                id: ETranslations.button_view_full_stock_data_in_markets,
              })}
            </Button>
          </XStack>
        </>
      )}
    </YStack>
  );
}
