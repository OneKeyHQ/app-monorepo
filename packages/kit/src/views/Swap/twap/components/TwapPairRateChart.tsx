import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  ButtonFrame,
  DialogContainer,
  Icon,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useMedia,
  useTabSceneWindow,
  useTheme,
} from '@onekeyhq/components';
import type {
  ILightweightChartPriceZone,
  ILightweightChartReferenceLine,
} from '@onekeyhq/kit/src/components/LightweightChart/types';
import { StockPriceLineChart } from '@onekeyhq/kit/src/components/StockPriceLineChart';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import { TOKEN_SIMPLE_CHART_RANGES } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import {
  MARKET_SIMPLE_CHART_RANGE_LABEL_IDS,
  MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/components/marketSimpleChartConstants';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { isSwapUsdStableSymbol } from '../../utils/swapStableSymbolUtils';
import { useTwapPairRateChart } from '../hooks/useTwapPairRateChart';
import { logTwapInteraction } from '../utils/twapAnalytics';
import {
  getTwapPairKey,
  resolveTwapMarketRate,
} from '../utils/twapDisplayUtils';

import type { ITwapPairRateRange } from '../hooks/useTwapPairRateChart';
import type { resolveTwapChartProtection } from '../utils/twapDisplayUtils';

// Both the magnitude and the spread matter: stable pairs can move by
// less than 0.0001 over the entire visible window.
function getPriceFormat(low: number, high: number) {
  if (!Number.isFinite(low) || low <= 0) {
    return { formatBase: 10_000, significantDigits: 8 };
  }
  const spread = high - low;
  const decimals = Math.max(4, Math.ceil(-Math.log10(low)) + 4);
  const magnitude = Math.floor(Math.log10(high));
  const tickDecimals =
    spread > 0
      ? Math.min(1 - Math.floor(Math.log10(spread)), 11 - magnitude)
      : 0;
  const significantDigits =
    spread > 0 ? Math.max(8, magnitude + tickDecimals + 1) : 8;
  return {
    formatBase: 10 ** Math.min(14, Math.max(decimals, tickDecimals)),
    significantDigits,
  };
}

function isExponentialRate(value: number) {
  return value > 0 && (value < 1e-7 || value >= 1e9);
}

function formatLocalizedRate(
  value: number,
  significantDigits: number,
  _locale: string,
) {
  return isExponentialRate(value)
    ? value.toExponential(significantDigits - 1)
    : formatLocalizedNumberString(
        new BigNumber(value).precision(significantDigits).toFixed(),
      );
}

// Geist Mono lacks the narrow non-breaking space used for French grouping.
function axisText(text: string) {
  return text.replaceAll('\u202f', '\u00a0');
}

// The canvas sizes each badge from its text. Keep the exponent or the
// first significant digit intact, and count the ellipsis as one digit slot.
function formatAxisLabels(market: string, bound: string, minimumWidth: number) {
  if (market.length === bound.length && market.length >= minimumWidth)
    return { market, bound };
  const decimal = formatLocalizedNumberString('0.1')[1];
  const dot = bound.indexOf(decimal);
  const minimum =
    dot < 0 || bound.includes('e')
      ? bound.length
      : Math.min(bound.length, Math.max(dot + 3, bound.search(/[1-9]/) + 2));
  let width = Math.max(market.length, minimum, minimumWidth);
  // A whole number needs two slots for the separator and the first zero.
  const whole = (text: string) =>
    !text.includes(decimal) && !text.includes('e');
  if (
    [market, bound].some((text) => whole(text) && text.length === width - 1)
  ) {
    width += whole(market) && whole(bound) ? 2 : 1;
  }
  const fit = (text: string) => {
    const gap = width - text.length;
    if (!gap) return text;
    if (gap < 0) return `${text.slice(0, width - 1)}…`;
    if (text.includes('e')) return text.replace('e', `${'0'.repeat(gap)}e`);
    return (whole(text) ? text + decimal : text).padEnd(width, '0');
  };
  return { market: fit(market), bound: fit(bound) };
}

// Align with the default 584px form, excluding the notice below the card.
// The tabs, rate header, range controls and spacing take 170px.
const DESKTOP_RATE_HEIGHT = 584 - 170;
const MOBILE_MODAL_RATE_HEIGHT = 280;
const TABLET_MODAL_RATE_HEIGHT = 400;
const TABLET_MODAL_WIDTH = 720;
const EDGE_LABEL_HEIGHT = 18;
const EDGE_LINE_GAP = 4;
// Align the off-scale number with the ticks, leaving the arrow in the gap.
const ARROW_WIDTH = 10;
const PRICE_TICK_INSET = platformEnv.isNative ? 4 : 10;
const ARROW_OVERHANG = ARROW_WIDTH - PRICE_TICK_INSET;

type ITwapRateChartProps = {
  visitId?: string;
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  tokenDetailsPending: boolean;
  initialProtectionPending?: boolean;
  protection: ReturnType<typeof resolveTwapChartProtection>;
  toIsBase: boolean;
  onReverse: () => void;
};

export function TwapPairRateChart({
  fromToken,
  toToken,
  tokenDetailsPending,
  initialProtectionPending,
  protection,
  toIsBase,
  onReverse,
  visitId,
  layout = 'inline',
  chartHeight = DESKTOP_RATE_HEIGHT,
}: ITwapRateChartProps & {
  chartHeight?: number;
  layout?: 'dialog' | 'inline';
}) {
  const intl = useIntl();
  const theme = useTheme();
  const [range, setRange] = useState<ITwapPairRateRange>('1W');
  const [plotWidth, setPlotWidth] = useState(0);
  const marketRate = resolveTwapMarketRate({ fromToken, toToken });
  const chart = useTwapPairRateChart({
    marketRate,
    fromToken,
    toToken,
    range,
  });
  // Wait for the initial scale only. Editing or retrying a quote must
  // never replace an already visible chart with a skeleton.
  const pairKey = getTwapPairKey(fromToken, toToken);
  const drawnPair = useRef<string | undefined>(undefined);
  const waitingForRate =
    !!chart.points &&
    drawnPair.current !== pairKey &&
    ((!marketRate && tokenDetailsPending) || initialProtectionPending);
  const rates = waitingForRate ? undefined : chart.points;
  const pending = chart.pending || waitingForRate;
  const { failed, retry } = chart;
  const base = toIsBase ? toToken : fromToken;
  const unit = toIsBase ? fromToken : toToken;
  const points = useMemo<IMarketTokenChart | undefined>(
    () => (toIsBase ? rates?.map(([time, rate]) => [time, 1 / rate]) : rates),
    [rates, toIsBase],
  );
  const first = points?.[0]?.[1];
  const last = points?.at(-1)?.[1];
  const hasData = !!points && points.length > 1 && !!first && !!last;
  useEffect(() => {
    if (hasData) drawnPair.current = pairKey;
  }, [hasData, pairKey]);
  const limit = hasData ? protection?.price : undefined;
  const { low, high, plotScale, plotPoints, format } = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const [, price] of points ?? []) {
      min = Math.min(min, price);
      max = Math.max(max, price);
    }
    // Keep tick steps above lightweight-charts' 1e-14 comparison epsilon.
    const scale =
      max > 0 && max < 1e-4
        ? 10 ** Math.min(308, -Math.floor(Math.log10(max)))
        : 1;
    return {
      low: min,
      high: max,
      plotScale: scale,
      plotPoints:
        scale === 1
          ? points
          : points?.map<[number, number]>(([time, price]) => [
              time,
              price * scale,
            ]),
      format: getPriceFormat(min * scale, max * scale),
    };
  }, [points]);
  const { formatBase, significantDigits } = format;
  // Quotes and ticks must use the same separators even with limited ICU support.
  const formatRate = useCallback(
    (value: number) =>
      formatLocalizedRate(value, significantDigits, intl.locale),
    [intl.locale, significantDigits],
  );
  const marketLabel = hasData ? formatRate(last) : '--';
  const plotLimit = limit === undefined ? undefined : limit * plotScale;
  const plotLast = plotPoints?.at(-1)?.[1];
  const priceText = protection?.priceText;
  const stablePair =
    isSwapUsdStableSymbol(fromToken?.symbol) &&
    isSwapUsdStableSymbol(toToken?.symbol);
  const labels = useMemo(() => {
    let bound = marketLabel;
    if (limit && limit !== last) {
      bound =
        priceText && !isExponentialRate(limit)
          ? formatLocalizedNumberString(priceText)
          : formatRate(limit);
    }
    return formatAxisLabels(
      axisText(marketLabel),
      axisText(bound),
      stablePair ? 6 : 0,
    );
  }, [formatRate, last, limit, marketLabel, priceText, stablePair]);
  const formatChartValue = useCallback(
    (value: number) => formatRate(value / plotScale),
    [formatRate, plotScale],
  );
  const formatAxisValue = useCallback(
    (value: number) => {
      if (value === plotLast) return labels.market;
      if (value === plotLimit) return labels.bound;
      return axisText(formatChartValue(value));
    },
    [labels, plotLast, plotLimit, formatChartValue],
  );
  // Keep at least a third of the vertical range for the market itself.
  const padding = (high - low) * 2;
  let edge: 'top' | 'bottom' | undefined;
  if (limit && limit < low - padding) edge = 'bottom';
  if (limit && limit > high + padding) edge = 'top';
  // Keep the split even when the protection label is pinned outside the plot.
  const priceZone = useMemo<ILightweightChartPriceZone | undefined>(
    () =>
      plotLimit
        ? {
            price: plotLimit,
            side: toIsBase ? 'above' : 'below',
            color: theme.gray9.val,
            axisLabelColor: theme.gray11.val,
          }
        : undefined,
    [plotLimit, theme.gray9.val, theme.gray11.val, toIsBase],
  );
  const protectionTitle = intl.formatMessage({
    id: ETranslations.swap_twap_price_protection__title,
  });
  const referenceLine = useMemo<
    ILightweightChartReferenceLine | undefined
  >(() => {
    if (!priceZone || edge) return undefined;
    const { price, side, color, axisLabelColor } = priceZone;
    return {
      price,
      color,
      axisLabelColor,
      axisLabelTextColor: theme.textInverse.val,
      lineStyle: 'dashed',
      axisLabelVisible: true,
      inlineLabel: {
        text: protectionTitle,
        color: theme.gray11.val,
        backgroundColor: theme.gray3.val,
      },
      includeInAutoscale: true,
      hoverZone: {
        side,
        label: intl.formatMessage({
          id:
            side === 'above'
              ? ETranslations.swap_twap_no_fills_above__title
              : ETranslations.swap_twap_no_fills_below__title,
        }),
        labelColor: theme.gray11.val,
      },
    };
  }, [
    edge,
    intl,
    priceZone,
    protectionTitle,
    theme.gray3.val,
    theme.gray11.val,
    theme.textInverse.val,
  ]);

  const compactRate = platformEnv.isNative || platformEnv.isWebMobile;
  const rateText =
    base && unit ? `1 ${base.symbol} = ${marketLabel} ${unit.symbol}` : '';
  return (
    <YStack gap="$3" testID="twap-desktop-rate">
      <XStack alignItems="center" gap="$2" flexWrap="wrap">
        {base && unit ? (
          <ButtonFrame
            focusable
            borderWidth={0}
            borderRadius="$1"
            bg="$transparent"
            p="$0"
            focusVisibleStyle={{
              outlineColor: '$focusRing',
              outlineWidth: 2,
              outlineStyle: 'solid',
            }}
            gap="$1"
            cursor="pointer"
            userSelect="none"
            accessibilityLabel={`${rateText}. ${intl.formatMessage({ id: ETranslations.global_switch })} ${unit.symbol}/${base.symbol}`}
            onPress={() => {
              logTwapInteraction(visitId, { action: 'chartReverse', layout });
              onReverse();
            }}
            flexShrink={1}
            minWidth={0}
            minHeight={compactRate ? undefined : 28}
            testID="twap-rate-direction"
          >
            <SizableText
              size={compactRate ? '$headingMd' : '$headingLg'}
              fontWeight="500"
              numberOfLines={1}
              flexShrink={1}
            >
              {rateText}
            </SizableText>
            <Icon name="RepeatOutline" size="$4" color="$iconSubdued" />
          </ButtonFrame>
        ) : null}
        {hasData ? (
          <PriceChangePercentage size="$bodyMdMedium">
            {new BigNumber(last).div(first).minus(1).times(100).toFixed(2)}
          </PriceChangePercentage>
        ) : null}
      </XStack>
      <YStack
        height={chartHeight}
        flexDirection={edge === 'top' ? 'column-reverse' : 'column'}
      >
        {hasData && plotPoints ? (
          <StockPriceLineChart
            testID="twap-rate-series"
            data={plotPoints}
            height={edge ? chartHeight - EDGE_LABEL_HEIGHT : chartHeight}
            valueFormatter={formatChartValue}
            axisValueFormatter={formatAxisValue}
            monospaceAxis
            compactPriceAxis={platformEnv.isNative}
            timeScaleRightOffsetPixels={platformEnv.isNative ? 4 : undefined}
            onPlotWidthChange={setPlotWidth}
            priceFormatBase={formatBase}
            trend={last >= first ? 'up' : 'down'}
            showCurrentPriceLabel
            hoverLabelLargePrice
            referenceLine={referenceLine}
            priceZone={priceZone}
          />
        ) : null}
        {edge && limit ? (
          <XStack
            testID="twap-rate-offscale"
            height={EDGE_LABEL_HEIGHT}
            alignItems="center"
            pointerEvents="none"
            opacity={plotWidth ? 1 : 0}
          >
            <Stack
              width={Math.max(0, plotWidth - EDGE_LINE_GAP - ARROW_OVERHANG)}
              mr={EDGE_LINE_GAP}
              justifyContent="center"
              pl="$1.5"
            >
              <Stack
                position="absolute"
                left={0}
                right={0}
                height={1}
                overflow="hidden"
              >
                <Stack
                  height={2}
                  borderWidth={1}
                  borderStyle="dashed"
                  borderColor="$gray9"
                />
              </Stack>
              <SizableText
                $platform-web={{ zIndex: 1 }}
                alignSelf="flex-start"
                size="$bodySmMedium"
                lineHeight={EDGE_LABEL_HEIGHT}
                color="$gray11"
                bg="$gray3"
                borderRadius={5}
                px="$1.5"
                maxWidth="100%"
                numberOfLines={1}
              >
                {protectionTitle}
              </SizableText>
            </Stack>
            <XStack alignItems="center" flex={1} minWidth={0} pr="$1">
              <SizableText
                width={ARROW_WIDTH}
                size="$bodyXsMedium"
                color="$textSubdued"
              >
                {edge === 'top' ? '↑' : '↓'}
              </SizableText>
              <SizableText
                size="$bodyXsMedium"
                fontFamily="$monoRegular"
                color="$textSubdued"
                numberOfLines={1}
                flexShrink={1}
              >
                {labels.bound}
              </SizableText>
            </XStack>
          </XStack>
        ) : null}
        {!hasData && pending ? (
          <Skeleton height={chartHeight} borderRadius="$2" />
        ) : null}
        {!hasData && !pending ? (
          <YStack flex={1} alignItems="center" justifyContent="center" gap="$2">
            <Icon name="ChartLine2Outline" size="$6" color="$iconSubdued" />
            {failed ? (
              <Button
                variant="secondary"
                size="small"
                testID="twap-rate-retry"
                onPress={() => {
                  logTwapInteraction(visitId, { action: 'chartRetry', layout });
                  void retry();
                }}
              >
                {intl.formatMessage({ id: ETranslations.global_retry })}
              </Button>
            ) : (
              <SizableText size="$bodyMd" color="$textSubdued">
                {intl.formatMessage({ id: ETranslations.global_no_data })}
              </SizableText>
            )}
          </YStack>
        ) : null}
      </YStack>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        flexGrow={0}
      >
        <XStack alignItems="center" gap="$0.5">
          {TOKEN_SIMPLE_CHART_RANGES.map((item) => (
            <Button
              key={item}
              testID={`twap-rate-range-${item}`}
              minWidth={MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH}
              height={32}
              m="$0"
              px="$2"
              borderWidth={0}
              size="small"
              {...(platformEnv.isNative
                ? { accessibilityState: { selected: range === item } }
                : { 'aria-pressed': range === item })}
              variant={range === item ? 'secondary' : 'tertiary'}
              borderRadius="$full"
              onPress={() => {
                if (item !== range)
                  logTwapInteraction(visitId, {
                    action: 'chartPeriod',
                    fromPeriod: range,
                    toPeriod: item,
                    layout,
                  });
                setRange(item);
              }}
            >
              {intl.formatMessage({
                id: MARKET_SIMPLE_CHART_RANGE_LABEL_IDS[item],
              })}
            </Button>
          ))}
        </XStack>
      </ScrollView>
    </YStack>
  );
}

export function TwapRateChartDialog({
  open,
  onClose,
  ...chartProps
}: ITwapRateChartProps & {
  open: boolean;
  onClose: () => Promise<void>;
}) {
  const intl = useIntl();
  const { gtSm } = useMedia();
  const { height } = useTabSceneWindow();
  const tablet = platformEnv.isNative && gtSm;
  // Leave room for the dialog header, quote and time ranges in short windows.
  let chartHeight = gtSm ? 320 : MOBILE_MODAL_RATE_HEIGHT;
  if (tablet) {
    chartHeight = Math.max(
      160,
      Math.min(TABLET_MODAL_RATE_HEIGHT, Math.floor(height * 0.9) - 216),
    );
  }
  return (
    <DialogContainer
      open={open}
      onClose={onClose}
      title={intl.formatMessage({
        id: ETranslations.swap_twap_price_protection__title,
      })}
      floatingPanelProps={tablet ? { width: TABLET_MODAL_WIDTH } : undefined}
      disableDrag
      showFooter={false}
      showCancelButton={false}
      showConfirmButton={false}
      renderContent={
        <TwapPairRateChart
          {...chartProps}
          layout="dialog"
          chartHeight={chartHeight}
        />
      }
    />
  );
}
