import { useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Button,
  Dialog,
  Icon,
  ScrollView,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useMedia,
  useTheme,
} from '@onekeyhq/components';
import type {
  ILightweightChartPriceZone,
  ILightweightChartReferenceLine,
} from '@onekeyhq/kit/src/components/LightweightChart/types';
import { StockPriceLineChart } from '@onekeyhq/kit/src/components/StockPriceLineChart';
import { useSwapTwapRateInvertedAtom } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import { TOKEN_SIMPLE_CHART_RANGES } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import {
  MARKET_SIMPLE_CHART_RANGE_LABEL_IDS,
  MARKET_SIMPLE_CHART_RANGE_MIN_WIDTH,
} from '@onekeyhq/kit/src/views/Market/MarketDetailV2/layouts/components/marketSimpleChartConstants';
import type { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { SwapProviderMirror } from '../../pages/SwapProviderMirror';
import { useTwapDesktopRates } from '../hooks/useTwapPairRateChart';
import {
  getTwapProtectionRateText,
  isTwapRateToBase,
  resolveTwapChartProtection,
  resolveTwapMarketRate,
} from '../utils/twapDisplayUtils';

import type { ITwapDesktopRange } from '../hooks/useTwapPairRateChart';
import type { ITwapProtectionRate } from '../utils/twapDisplayUtils';

// The axis needs enough decimals for the smallest value it shows, or a rate
// below 0.01 gets a single 0 tick.
function getPriceFormatBase(points: IMarketTokenChart) {
  const smallest = Math.min(...points.map(([, value]) => value));
  if (!Number.isFinite(smallest) || smallest <= 0 || smallest >= 1) {
    return 10_000;
  }
  const decimals = Math.min(14, Math.ceil(-Math.log10(smallest)) + 4);
  return 10 ** decimals;
}

// Align with the default 584px form, excluding the notice below the card.
// The tabs, rate header, range controls and spacing take 194px.
const DESKTOP_RATE_HEIGHT = 584 - 194;
const MOBILE_MODAL_RATE_HEIGHT = 280;
const TABLET_MODAL_RATE_HEIGHT = 320;
const EDGE_LABEL_HEIGHT = 18;
const EDGE_LINE_GAP = 4;
// The chart's 11px price ticks start 10px inside the right axis.
const PRICE_TICK_INSET = 10;

function DashedRule({ width, mr }: { width: number; mr?: number }) {
  return (
    <Stack width={width} mr={mr} height={1} overflow="hidden">
      <Stack
        width="100%"
        height={2}
        borderWidth={1}
        borderStyle="dashed"
        borderColor="$gray9"
      />
    </Stack>
  );
}

export function TwapDesktopRateChart({
  fromToken,
  toToken,
  protection,
  toIsBase,
  onReverse,
  chartHeight = DESKTOP_RATE_HEIGHT,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  protection: ReturnType<typeof resolveTwapChartProtection>;
  toIsBase: boolean;
  onReverse: () => void;
  chartHeight?: number;
}) {
  const intl = useIntl();
  const theme = useTheme();
  const formatRate = useMemo(() => {
    const formatter = new Intl.NumberFormat(intl.locale, {
      maximumSignificantDigits: 8,
    });
    return (value: number) =>
      value > 0 && (value < 1e-7 || value >= 1e9)
        ? value.toExponential(5)
        : formatter.format(value);
  }, [intl.locale]);
  const [range, setRange] = useState<ITwapDesktopRange>('1W');
  const [plotWidth, setPlotWidth] = useState(0);
  const [edgeLabelWidth, setEdgeLabelWidth] = useState(0);
  const {
    points: rates,
    pending,
    failed,
    retry,
  } = useTwapDesktopRates({
    marketRate: resolveTwapMarketRate({ fromToken, toToken }),
    fromToken,
    toToken,
    range,
  });
  const base = toIsBase ? toToken : fromToken;
  const unit = toIsBase ? fromToken : toToken;
  const points = useMemo<IMarketTokenChart | undefined>(
    () => (toIsBase ? rates?.map(([time, rate]) => [time, 1 / rate]) : rates),
    [rates, toIsBase],
  );
  const first = points?.[0]?.[1];
  const last = points?.at(-1)?.[1];
  const hasData = !!points && points.length > 1 && !!first && !!last;
  const limit = hasData ? protection?.price : undefined;
  const boundText = protection?.priceText
    ? formatLocalizedNumberString(protection.priceText)
    : undefined;
  const formatChartValue = useCallback(
    (value: number) =>
      boundText && value === limit ? boundText : formatRate(value),
    [boundText, limit, formatRate],
  );
  const edge = useMemo(() => {
    if (!points || !limit) return undefined;
    const prices = points.map(([, price]) => price);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    // Keep at least a third of the vertical range for the market itself.
    const padding = (high - low) * 2;
    if (limit < low - padding) return 'bottom';
    if (limit > high + padding) return 'top';
    return undefined;
  }, [limit, points]);
  // Keep the split even when the protection label is pinned outside the plot.
  const priceZone = useMemo<ILightweightChartPriceZone | undefined>(
    () =>
      limit
        ? {
            price: limit,
            side: toIsBase ? 'above' : 'below',
            color: theme.gray9.val,
            axisLabelColor: theme.gray11.val,
          }
        : undefined,
    [limit, theme.gray9.val, theme.gray11.val, toIsBase],
  );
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
  }, [edge, intl, priceZone, theme.gray11.val, theme.textInverse.val]);

  return (
    <YStack gap="$3" testID="twap-desktop-rate">
      <YStack gap="$1">
        <XStack alignItems="center" gap="$2" flexWrap="wrap">
          {base && unit ? (
            <XStack
              alignItems="center"
              gap="$1"
              cursor="pointer"
              userSelect="none"
              onPress={onReverse}
              flexShrink={1}
              minWidth={0}
              testID="twap-rate-direction"
            >
              <SizableText size="$headingXl" numberOfLines={1} flexShrink={1}>
                {`1 ${base.symbol} = ${hasData ? formatRate(last) : '--'} ${unit.symbol}`}
              </SizableText>
              <Icon name="RepeatOutline" size="$4" color="$iconSubdued" />
            </XStack>
          ) : null}
          {hasData ? (
            <PriceChangePercentage size="$bodyMdMedium">
              {new BigNumber(last).div(first).minus(1).times(100).toFixed(2)}
            </PriceChangePercentage>
          ) : null}
        </XStack>
        <XStack alignItems="center" gap="$1.5" minHeight={20} flexWrap="wrap">
          {limit ? (
            <>
              <DashedRule width={16} />
              <SizableText
                color="$textSubdued"
                size="$bodySm"
                testID="twap-rate-protection"
              >
                {intl.formatMessage({
                  id: ETranslations.swap_twap_price_protection__title,
                })}
              </SizableText>
            </>
          ) : null}
        </XStack>
      </YStack>
      <YStack
        height={chartHeight}
        flexDirection={edge === 'top' ? 'column-reverse' : 'column'}
      >
        {hasData ? (
          <StockPriceLineChart
            testID="twap-rate-series"
            data={points}
            height={edge ? chartHeight - EDGE_LABEL_HEIGHT : chartHeight}
            valueFormatter={formatChartValue}
            onPlotWidthChange={edge ? setPlotWidth : undefined}
            priceScaleMinimumWidth={edge ? edgeLabelWidth : undefined}
            priceFormatBase={getPriceFormatBase(points)}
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
            <DashedRule
              width={Math.max(0, plotWidth - EDGE_LINE_GAP)}
              mr={EDGE_LINE_GAP}
            />
            <XStack
              alignItems="center"
              flexShrink={0}
              pr="$1"
              onLayout={({ nativeEvent }) =>
                setEdgeLabelWidth(Math.ceil(nativeEvent.layout.width))
              }
            >
              <SizableText
                width={PRICE_TICK_INSET}
                size="$bodyXsMedium"
                color="$textSubdued"
              >
                {edge === 'top' ? '↑' : '↓'}
              </SizableText>
              <SizableText size="$bodyXsMedium" color="$textSubdued">
                {formatChartValue(limit)}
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
                onPress={() => void retry()}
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
              variant={range === item ? 'secondary' : 'tertiary'}
              borderRadius="$full"
              onPress={() => setRange(item)}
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

export interface ITwapRateChartDialogSnapshot {
  storeName: EJotaiContextStoreNames;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  fromAmount: string;
  quote?: ISwapTwapQuoteResult;
  protectionRate?: ITwapProtectionRate;
  priceProtectionPercent: number;
  invalidProtection: boolean;
}

export function TwapRateChartDialogContent({
  snapshot,
}: {
  snapshot: ITwapRateChartDialogSnapshot;
}) {
  const { gtSm } = useMedia();
  const [inverted, setInverted] = useSwapTwapRateInvertedAtom();
  const {
    fromToken,
    toToken,
    fromAmount,
    quote,
    protectionRate,
    priceProtectionPercent,
    invalidProtection,
  } = snapshot;
  const toIsBase = isTwapRateToBase({ fromToken, toToken, inverted });
  const protection = useMemo(() => {
    if (invalidProtection) return undefined;
    const bound = resolveTwapChartProtection({
      fromToken,
      toToken,
      fromAmount,
      quote,
      toIsBase,
      priceProtectionPercent,
    });
    const fixedRate =
      protectionRate && getTwapProtectionRateText(protectionRate, toIsBase);
    if (bound?.estimated && fixedRate) {
      return {
        estimated: true,
        price: Number(fixedRate),
        priceText: fixedRate,
      };
    }
    return bound;
  }, [
    fromAmount,
    fromToken,
    invalidProtection,
    priceProtectionPercent,
    protectionRate,
    quote,
    toIsBase,
    toToken,
  ]);
  const handleReverse = useCallback(() => {
    setInverted((prev) => !prev);
  }, [setInverted]);

  return (
    <TwapDesktopRateChart
      fromToken={fromToken}
      toToken={toToken}
      protection={protection}
      toIsBase={toIsBase}
      onReverse={handleReverse}
      chartHeight={gtSm ? TABLET_MODAL_RATE_HEIGHT : MOBILE_MODAL_RATE_HEIGHT}
    />
  );
}

export function showTwapRateChartDialog({
  title,
  snapshot,
}: {
  title: string;
  snapshot: ITwapRateChartDialogSnapshot;
}) {
  return Dialog.show({
    title,
    disableDrag: true,
    showFooter: false,
    showCancelButton: false,
    showConfirmButton: false,
    renderContent: (
      <SwapProviderMirror storeName={snapshot.storeName}>
        <TwapRateChartDialogContent snapshot={snapshot} />
      </SwapProviderMirror>
    ),
  });
}
