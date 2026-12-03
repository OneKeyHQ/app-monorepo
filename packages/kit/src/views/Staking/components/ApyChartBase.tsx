import { memo, useCallback, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Divider,
  SizableText,
  Skeleton,
  Stack,
  XStack,
  YStack,
} from '@onekeyhq/components';
import {
  ANIMATE_ONLY_OPACITY,
  ANIMATE_ONLY_OPACITY_TRANSFORM,
} from '@onekeyhq/components/src/utils/animationConstants';
import {
  APY_PRICE_SCALE_MARGINS,
  LightweightChart,
} from '@onekeyhq/kit/src/components/LightweightChart';
import { useDeviceTimeZone } from '@onekeyhq/kit/src/hooks/useDeviceTimeZone';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IApyHistoryItem } from '@onekeyhq/shared/types/staking';

import type { UTCTimestamp } from 'lightweight-charts';

interface IApyChartBaseProps {
  data: IApyHistoryItem[] | undefined;
  isLoading?: boolean;
  title?: string;
  lineColor?: string;
  topColor?: string;
  bottomColor?: string;
  lineWidth?: number;
  showHorzGridLines?: boolean;
  showPriceScale?: boolean;
  showDivider?: boolean;
  tooltipLabel?: string;
}

const ApyChartBaseComponent = ({
  data,
  isLoading,
  title,
  lineColor,
  topColor,
  bottomColor,
  lineWidth,
  showHorzGridLines,
  showPriceScale,
  showDivider = true,
  tooltipLabel = 'APY',
}: IApyChartBaseProps) => {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const timeZone = useDeviceTimeZone();
  const chartHeight = 200;
  const POPUP_WIDTH = 160;
  const [hoverData, setHoverData] = useState<{
    time: number;
    apy: number;
    x: number;
    y: number;
  } | null>(null);

  const [containerWidth, setContainerWidth] = useState<number>(0);

  const handleHover = useCallback(
    ({
      time,
      price,
      x,
      y,
    }: {
      time?: number;
      price?: number;
      x?: number;
      y?: number;
    }) => {
      if (
        time &&
        (price || (platformEnv.isDesktop && price === 0)) &&
        x !== undefined &&
        y !== undefined
      ) {
        setHoverData({
          time,
          apy: price,
          x,
          y,
        });
      } else {
        setHoverData(null);
      }
    },
    [],
  );

  const popoverPosition = useMemo(() => {
    if (!hoverData || !containerWidth) return null;

    const OFFSET = 10;
    const EDGE_PADDING = 16;
    const isLeftHalf = hoverData.x < containerWidth / 2;

    const translateXValue = isLeftHalf ? 0 : -POPUP_WIDTH;
    const desiredLeft = isLeftHalf
      ? hoverData.x + OFFSET
      : hoverData.x - OFFSET;
    const minLeft = EDGE_PADDING;
    const maxLeft = Math.max(
      minLeft,
      containerWidth - POPUP_WIDTH - EDGE_PADDING,
    );
    const actualLeft = desiredLeft + translateXValue;
    const clampedActualLeft = Math.min(Math.max(actualLeft, minLeft), maxLeft);

    return {
      left: clampedActualLeft - translateXValue,
      translateXValue,
      top: Math.max(10, hoverData.y - 70),
    };
  }, [hoverData, containerWidth, POPUP_WIDTH]);

  const formatPopoverDate = useCallback(
    (timestamp: number) => {
      const date = new Date(timestamp * 1000);
      return formatDate(date, { hideSeconds: true });
    },
    [formatDate],
  );

  const chartData = useMemo(() => {
    if (!data || data.length === 0) {
      return null;
    }

    const formattedData = data
      .map((item) => ({
        time: Math.floor(item.timestamp / 1000) as UTCTimestamp,
        value: Number(item.apy),
      }))
      .toSorted((a, b) => a.time - b.time);

    const marketChartData = formattedData.map(
      (item) => [item.time, item.value] as [UTCTimestamp, number],
    );

    return { marketChartData };
  }, [data]);

  return (
    <YStack gap="$2">
      {title ? <SizableText size="$bodyMdMedium">{title}</SizableText> : null}

      {isLoading ? (
        <Stack
          height={chartHeight}
          position="relative"
          overflow="hidden"
          transition="quick"
          animateOnly={ANIMATE_ONLY_OPACITY}
          enterStyle={{ opacity: 0 }}
        >
          <Skeleton w="100%" h="100%" borderRadius="$2" />
          <Stack
            position="absolute"
            bottom={0}
            left={0}
            right={0}
            height="60%"
            opacity={0.3}
          >
            <Skeleton w="100%" h="100%" borderRadius="$2" />
          </Stack>
        </Stack>
      ) : null}

      {chartData && !isLoading ? (
        <YStack
          position="relative"
          transition="quick"
          animateOnly={ANIMATE_ONLY_OPACITY_TRANSFORM}
          enterStyle={{ opacity: 0, scale: 0.98 }}
          exitStyle={{ opacity: 0, scale: 0.98 }}
          onLayout={(e) => {
            const width = e.nativeEvent.layout.width;
            if (width !== containerWidth) {
              setContainerWidth(width);
            }
          }}
        >
          {hoverData && popoverPosition ? (
            <YStack
              position="absolute"
              top={popoverPosition.top}
              left={popoverPosition.left}
              transform={[{ translateX: popoverPosition.translateXValue }]}
              bg="$bg"
              borderRadius="$2"
              borderWidth={1}
              borderColor="$borderSubdued"
              px="$3"
              py="$2"
              shadowColor="$shadowDefault"
              shadowOffset={{ width: 0, height: 2 }}
              shadowOpacity={0.1}
              shadowRadius={8}
              zIndex={9999}
              pointerEvents="none"
              width={POPUP_WIDTH}
              overflow="hidden"
            >
              <YStack gap="$1.5" width="100%">
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={1}
                  whiteSpace="nowrap"
                >
                  {formatPopoverDate(hoverData.time)}
                </SizableText>
                <XStack jc="space-between" ai="center" width="100%" gap="$2">
                  <SizableText
                    size="$bodySm"
                    color="$textSubdued"
                    numberOfLines={1}
                    flexShrink={1}
                    whiteSpace="nowrap"
                  >
                    {tooltipLabel}
                  </SizableText>
                  <SizableText
                    size="$bodySmMedium"
                    color="$text"
                    whiteSpace="nowrap"
                  >
                    {hoverData.apy.toFixed(2)}%
                  </SizableText>
                </XStack>
              </YStack>
            </YStack>
          ) : null}
          <LightweightChart
            data={chartData.marketChartData}
            height={chartHeight}
            lineColor={lineColor}
            topColor={topColor}
            bottomColor={bottomColor}
            lineWidth={lineWidth}
            showHorzGridLines={showHorzGridLines}
            showPriceScale={showPriceScale}
            priceScaleEntireTextOnly={showPriceScale}
            priceScaleMargins={
              showPriceScale ? APY_PRICE_SCALE_MARGINS : undefined
            }
            onHover={handleHover}
            // The wrapper only localizes the time axis when both are given;
            // otherwise lightweight-charts labels it in the system language,
            // not the app language (OK-63219).
            timeZone={timeZone}
            locale={intl.locale}
          />
          {showDivider ? <Divider mt="$8" /> : null}
        </YStack>
      ) : null}
    </YStack>
  );
};

export const ApyChartBase = memo(ApyChartBaseComponent);
