import { useCallback, useMemo, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Icon,
  SegmentControl,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { LightweightChart } from '@onekeyhq/kit/src/components/LightweightChart';
import { useDeviceTimeZone } from '@onekeyhq/kit/src/hooks/useDeviceTimeZone';
import {
  useSwapTwapPriceProtectionPercentAtom,
  useSwapTwapRateInvertedAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { PriceChangePercentage } from '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  TWAP_PAIR_RATE_RANGES,
  useTwapPairRateChart,
} from '../hooks/useTwapPairRateChart';
import { formatTwapNumber, isTwapRateToBase } from '../utils/twapDisplayUtils';

import type { ITwapPairRateRange } from '../hooks/useTwapPairRateChart';
import type { LayoutChangeEvent } from 'react-native';

const TWAP_PAIR_RATE_RANGE_LABEL_IDS: Record<
  ITwapPairRateRange,
  ETranslations
> = {
  '1D': ETranslations.market_1d,
  '1W': ETranslations.market_1w,
  '1M': ETranslations.market_1m,
};

function formatPairRate(value: number) {
  const rate = new BigNumber(value);
  if (!rate.isFinite() || rate.lte(0)) {
    return '--';
  }
  // Four significant digits keep a rate like 0.0000000031 readable, where a
  // fixed number of decimals would round it to 0.
  return formatTwapNumber(
    rate.gte(1) ? rate.decimalPlaces(4) : rate.precision(4),
    18,
  );
}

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

export function TwapPairRateChart({
  fromToken,
  toToken,
}: {
  fromToken: ISwapToken;
  toToken: ISwapToken;
}) {
  const intl = useIntl();
  const theme = useTheme();
  const timeZone = useDeviceTimeZone();
  const [range, setRange] = useState<ITwapPairRateRange>('1W');
  const [chartHeight, setChartHeight] = useState(0);
  const [rateInverted, setRateInverted] = useSwapTwapRateInvertedAtom();
  const [priceProtectionPercent] = useSwapTwapPriceProtectionPercentAtom();
  const { points: fromToPoints, isLoading } = useTwapPairRateChart({
    fromToken,
    toToken,
    range,
  });

  // Same direction as the rate line under the TWAP form, flipped together.
  const toIsBase = isTwapRateToBase({
    fromToken,
    toToken,
    inverted: rateInverted,
  });
  const baseToken = toIsBase ? toToken : fromToken;
  const quoteToken = toIsBase ? fromToken : toToken;
  const points = useMemo<IMarketTokenChart | undefined>(
    () =>
      toIsBase ? fromToPoints?.map(([t, rate]) => [t, 1 / rate]) : fromToPoints,
    [fromToPoints, toIsBase],
  );

  const firstRate = points?.[0]?.[1];
  const lastRate = points?.at(-1)?.[1];
  const changePercent =
    firstRate && lastRate
      ? new BigNumber(lastRate).div(firstRate).minus(1).times(100).toFixed(2)
      : undefined;

  // Estimated from the latest market rate: a part fills only at or better
  // than this, the rate the form's protection percent allows.
  const referenceLine = useMemo(() => {
    if (!lastRate || !priceProtectionPercent) {
      return undefined;
    }
    const keep = 1 - priceProtectionPercent / 100;
    if (keep <= 0) {
      return undefined;
    }
    return {
      price: toIsBase ? lastRate / keep : lastRate * keep,
      color: theme.orange9.val,
      lineStyle: 'dashed' as const,
      axisLabelVisible: true,
      title: intl.formatMessage({
        id: ETranslations.swap_twap_price_protection__title,
      }),
      includeInAutoscale: true,
    };
  }, [intl, lastRate, priceProtectionPercent, theme.orange9.val, toIsBase]);

  const rangeOptions = useMemo(
    () =>
      TWAP_PAIR_RATE_RANGES.map((value) => ({
        label: intl.formatMessage({
          id: TWAP_PAIR_RATE_RANGE_LABEL_IDS[value],
        }),
        value,
      })),
    [intl],
  );
  const handleRangeChange = useCallback((value: string | number) => {
    setRange(value as ITwapPairRateRange);
  }, []);
  const handleChartLayout = useCallback((event: LayoutChangeEvent) => {
    setChartHeight(Math.floor(event.nativeEvent.layout.height));
  }, []);

  const hasLine = Boolean(points && points.length > 1);
  let chartContent = null;
  if (hasLine && points && chartHeight > 0) {
    chartContent = (
      <LightweightChart
        data={points}
        height={chartHeight}
        lineColor={theme.blue9.val}
        topColor={theme.blue5.val}
        bottomColor={theme.bgApp.val}
        lineWidth={2}
        showPriceScale
        priceScalePosition="right"
        showLastValue
        showTimeScale
        timeZone={timeZone}
        priceFormatter={formatPairRate}
        priceFormatBase={getPriceFormatBase(points)}
        referenceLine={referenceLine}
      />
    );
  } else if (!hasLine && !isLoading) {
    chartContent = (
      <YStack flex={1} ai="center" jc="center">
        <SizableText size="$bodyMd" color="$textSubdued">
          {intl.formatMessage({ id: ETranslations.global_no_data })}
        </SizableText>
      </YStack>
    );
  } else if (!hasLine) {
    chartContent = <Skeleton flex={1} borderRadius="$2" />;
  }

  return (
    <YStack flex={1} gap="$3">
      <XStack ai="center" jc="space-between" gap="$3" flexWrap="wrap">
        <YStack gap="$0.5" flexShrink={1} minWidth={0}>
          <XStack
            ai="center"
            gap="$1"
            cursor="pointer"
            userSelect="none"
            alignSelf="flex-start"
            onPress={() => setRateInverted((prev) => !prev)}
          >
            <SizableText size="$headingMd" numberOfLines={1}>
              {lastRate
                ? `1 ${baseToken.symbol} = ${formatPairRate(lastRate)} ${quoteToken.symbol}`
                : `1 ${baseToken.symbol} = -- ${quoteToken.symbol}`}
            </SizableText>
            <Icon name="RepeatOutline" size="$4" color="$iconSubdued" />
          </XStack>
          {changePercent ? (
            <PriceChangePercentage size="$bodySmMedium">
              {changePercent}
            </PriceChangePercentage>
          ) : (
            <SizableText size="$bodySmMedium" color="$textSubdued">
              --
            </SizableText>
          )}
        </YStack>
        <SegmentControl
          value={range}
          options={rangeOptions}
          onChange={handleRangeChange}
        />
      </XStack>
      <Stack
        flex={1}
        minHeight={240}
        overflow="hidden"
        onLayout={handleChartLayout}
      >
        {chartContent}
      </Stack>
    </YStack>
  );
}
