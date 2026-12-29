import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Checkbox,
  SegmentControl,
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
import { useApyChartColors } from '@onekeyhq/kit/src/components/LightweightChart/hooks/useApyChartColors';
import { useDeviceTimeZone } from '@onekeyhq/kit/src/hooks/useDeviceTimeZone';
import useFormatDate from '@onekeyhq/kit/src/hooks/useFormatDate';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  isEarnDesktopDesignPlatform,
  useIsEarnDesktopDesign,
} from '../../../hooks/useEarnLayout';

import {
  DESKTOP_APY_RANGES,
  buildChartHistory,
  buildChartHistoryWithGaps,
  buildDesktopApyRange,
  didDesktopRangeMembershipChange,
  getDesktopApyRangesWithLine,
  getLatestTimestamp,
  pickDesktopApyRange,
} from './ApyChart.utils';

import type {
  IApyChartHistoryItem,
  IApyChartTimePeriod,
  IDesktopApyRange,
} from './ApyChart.utils';
import type { UTCTimestamp } from 'lightweight-charts';

interface IApyChartProps {
  apyHistory?: IApyChartHistoryItem[] | null;
  underlyingApyHistory?: IApyChartHistoryItem[] | null;
  showChartControls?: boolean;
  showUnderlyingApyToggle?: boolean;
  primaryApyLabel?: string;
  secondaryApyLabel?: string;
  /** The phone layout puts the range selector under the chart and
   * left-aligned, per the design. Wide layouts keep it above and right-aligned,
   * so Pendle's desktop page is unchanged. */
  controlsPlacement?: 'top' | 'bottom';
  /** Hex for the second line. Pendle's underlying APY keeps the default blue;
   * the campaign line is orange. Literal hex because the chart library takes
   * colors, not theme tokens — same as the two lines already here. */
  secondaryLineColor?: string;
  desktopRange?: IDesktopApyRange;
  onDesktopRangeChange?: (range: IDesktopApyRange) => void;
  /** The series is the server's cut of desktopRange (B16): drawn as sent */
  desktopRangeCutByServer?: boolean;
  /** The ranges the server sent fewer than two points for (B16) */
  desktopRangesWithoutLine?: readonly IDesktopApyRange[];
  isError?: boolean;
  onRetry?: () => void;
}

const APY_CHART_HEIGHT = 200;
const PHONE_LINE_COLORS = {
  line: '#008347D6',
  top: '#00834726',
  bottom: '#00834700',
} as const;

function ApyHoverRow({
  testID,
  label,
  apy,
  isDesktopPopover,
}: {
  testID: string;
  label: string;
  apy: number;
  isDesktopPopover: boolean;
}) {
  return (
    <XStack
      testID={testID}
      jc="space-between"
      ai="center"
      width="100%"
      gap={isDesktopPopover ? '$4' : undefined}
    >
      <SizableText
        size="$bodySmMedium"
        color="$textSubdued"
        numberOfLines={isDesktopPopover ? 1 : undefined}
        flexShrink={isDesktopPopover ? 1 : undefined}
        minWidth={isDesktopPopover ? 0 : undefined}
      >
        {label}
      </SizableText>
      <SizableText
        size="$bodySmMedium"
        color="$text"
        flexShrink={isDesktopPopover ? 0 : undefined}
      >
        {apy.toFixed(2)}%
      </SizableText>
    </XStack>
  );
}

const ApyChartComponent = ({
  apyHistory,
  underlyingApyHistory,
  showChartControls,
  showUnderlyingApyToggle,
  primaryApyLabel,
  secondaryApyLabel,
  secondaryLineColor = '#0177E5',
  controlsPlacement = 'top',
  desktopRange: requestedDesktopRange,
  onDesktopRangeChange,
  desktopRangeCutByServer,
  desktopRangesWithoutLine,
  isError,
  onRetry,
}: IApyChartProps) => {
  const intl = useIntl();
  const { formatDate } = useFormatDate();
  const timeZone = useDeviceTimeZone();

  const resolvedPrimaryLabel =
    primaryApyLabel || intl.formatMessage({ id: ETranslations.global_apy });
  const resolvedSecondaryLabel =
    secondaryApyLabel || intl.formatMessage({ id: ETranslations.global_apy });

  const [timePeriod, setTimePeriod] = useState<IApyChartTimePeriod>(
    showChartControls ? '1h' : 'max',
  );
  const [rangeNow, setRangeNow] = useState(() => Date.now());
  // A range with fewer than two points has no line to draw, so it is not
  // offered (B16), and a page left on one shows the nearest range with a line
  const serverRangesWithoutLineKey = desktopRangesWithoutLine?.join(',') ?? '';
  const rangesWithoutLine = useMemo<IDesktopApyRange[]>(() => {
    if (!requestedDesktopRange) return [];
    const withLine =
      desktopRangeCutByServer || !apyHistory
        ? DESKTOP_APY_RANGES
        : getDesktopApyRangesWithLine({ primary: apyHistory, now: rangeNow });
    const serverRangesWithoutLine = serverRangesWithoutLineKey.split(',');
    return DESKTOP_APY_RANGES.filter(
      (range) =>
        !withLine.includes(range) || serverRangesWithoutLine.includes(range),
    );
  }, [
    apyHistory,
    desktopRangeCutByServer,
    rangeNow,
    requestedDesktopRange,
    serverRangesWithoutLineKey,
  ]);
  const desktopRange =
    requestedDesktopRange &&
    pickDesktopApyRange(requestedDesktopRange, rangesWithoutLine);
  const updateDesktopRangeTime = useCallback(() => {
    if (!desktopRange) return;
    const nextNow = Date.now();
    // Every range: its own points decide whether it is offered
    setRangeNow((previousNow) =>
      DESKTOP_APY_RANGES.some((range) =>
        didDesktopRangeMembershipChange({
          histories: [apyHistory, underlyingApyHistory],
          range,
          previousNow,
          nextNow,
        }),
      )
        ? nextNow
        : previousNow,
    );
  }, [apyHistory, desktopRange, underlyingApyHistory]);
  useInterval(updateDesktopRangeTime, desktopRange ? 60_000 : null);
  useEffect(() => {
    if (desktopRange) setRangeNow(Date.now());
  }, [apyHistory, desktopRange, underlyingApyHistory]);
  useEffect(() => {
    if (
      !desktopRange ||
      typeof globalThis.addEventListener !== 'function' ||
      typeof document === 'undefined'
    )
      return undefined;
    globalThis.addEventListener('focus', updateDesktopRangeTime);
    document.addEventListener('visibilitychange', updateDesktopRangeTime);
    return () => {
      globalThis.removeEventListener('focus', updateDesktopRangeTime);
      document.removeEventListener('visibilitychange', updateDesktopRangeTime);
    };
  }, [desktopRange, updateDesktopRangeTime]);
  const [showUnderlyingApy, setShowUnderlyingApy] = useState(false);

  // Hover state for popover
  const [hoverData, setHoverData] = useState<{
    time: number;
    apy: number;
    secondaryApy?: number;
    x: number;
    y: number;
  } | null>(null);

  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [desktopPopoverSize, setDesktopPopoverSize] = useState({
    width: 144,
    height: 0,
  });

  useEffect(() => {
    if (!showUnderlyingApyToggle) {
      setShowUnderlyingApy(false);
    }
  }, [showUnderlyingApyToggle]);

  const handleHover = useCallback(
    ({
      time,
      price,
      secondaryPrice,
      x,
      y,
    }: {
      time?: number;
      price?: number;
      secondaryPrice?: number;
      x?: number;
      y?: number;
    }) => {
      if (
        time &&
        (price || price === 0) &&
        x !== undefined &&
        y !== undefined
      ) {
        setHoverData({
          time,
          apy: price,
          secondaryApy: secondaryPrice,
          x,
          y,
        });
      } else {
        setHoverData(null);
      }
    },
    [],
  );

  // The desktop design's pointer hover card sizes to its rows, stays inside
  // the chart and clears off the line; native keeps its fixed card
  const isDesktopPopover = isEarnDesktopDesignPlatform();
  const isEarnDesktopDesign = useIsEarnDesktopDesign();
  const { supply } = useApyChartColors();
  const lineColors = isEarnDesktopDesign ? supply : PHONE_LINE_COLORS;

  // Calculate popover position - switch side at midpoint
  const popoverPosition = useMemo(() => {
    if (!hoverData || !containerWidth) return null;

    const popoverWidth = isDesktopPopover ? desktopPopoverSize.width : 144;
    const OFFSET = 10;
    const EDGE_PADDING = 16;
    const isLeftHalf = hoverData.x < containerWidth / 2;

    const translateXValue = isLeftHalf ? 0 : -popoverWidth;
    const desiredLeft = isLeftHalf
      ? hoverData.x + OFFSET
      : hoverData.x - OFFSET;
    const minLeft = EDGE_PADDING;
    const maxLeft = Math.max(
      minLeft,
      containerWidth - popoverWidth - EDGE_PADDING,
    );
    const actualLeft = desiredLeft + translateXValue;
    const clampedActualLeft = Math.min(Math.max(actualLeft, minLeft), maxLeft);

    return {
      left: clampedActualLeft - translateXValue,
      translateXValue,
      top: isDesktopPopover
        ? Math.min(
            Math.max(10, hoverData.y - 70),
            Math.max(10, APY_CHART_HEIGHT - desktopPopoverSize.height - 10),
          )
        : Math.max(10, hoverData.y - 70),
    };
  }, [hoverData, containerWidth, desktopPopoverSize, isDesktopPopover]);

  const formatPopoverDate = useCallback(
    (timestamp: number) => {
      const date = new Date(timestamp * 1000);
      return formatDate(date, { hideSeconds: true });
    },
    [formatDate],
  );

  const filteredApyHistory = useMemo<ReturnType<typeof buildChartHistory>>(
    () => (desktopRange ? [] : buildChartHistory(apyHistory, timePeriod)),
    [apyHistory, desktopRange, timePeriod],
  );

  // The second line is cut from the primary line's newest point so both lines
  // cover the same days; see buildChartHistory.
  const primaryLatestTimestamp = useMemo(
    () => (desktopRange ? undefined : getLatestTimestamp(apyHistory)),
    [apyHistory, desktopRange],
  );

  // Gaps are kept so a campaign that stopped and resumed breaks the line
  // instead of being joined straight across the weeks without it (OK-64549).
  const filteredUnderlyingApyHistory = useMemo<
    ReturnType<typeof buildChartHistoryWithGaps>
  >(
    () =>
      desktopRange
        ? []
        : buildChartHistoryWithGaps(
            underlyingApyHistory,
            timePeriod,
            primaryLatestTimestamp,
          ),
    [desktopRange, underlyingApyHistory, timePeriod, primaryLatestTimestamp],
  );

  const desktopRangeData = useMemo(
    () =>
      desktopRange
        ? buildDesktopApyRange({
            primary: apyHistory,
            secondary: underlyingApyHistory,
            range: desktopRange,
            now: rangeNow,
            cutByServer: desktopRangeCutByServer,
          })
        : undefined,
    [
      apyHistory,
      desktopRange,
      desktopRangeCutByServer,
      rangeNow,
      underlyingApyHistory,
    ],
  );
  useEffect(() => {
    if (desktopRange) setHoverData(null);
  }, [desktopRange, desktopRangeData]);

  const chartData = useMemo(() => {
    const primary = desktopRangeData?.primary ?? filteredApyHistory;
    const secondary =
      desktopRangeData?.secondary ?? filteredUnderlyingApyHistory;
    if (!primary.length) {
      return null;
    }

    const marketChartData: [UTCTimestamp, number][] = primary.map((item) => [
      Math.floor(item.timestamp / 1000) as UTCTimestamp,
      item.apy,
    ]);

    const secondaryLineData: [UTCTimestamp, number | null][] = secondary.map(
      (item) => [Math.floor(item.timestamp / 1000) as UTCTimestamp, item.apy],
    );

    return {
      marketChartData,
      secondaryLineData,
    };
  }, [desktopRangeData, filteredApyHistory, filteredUnderlyingApyHistory]);

  // Pendle puts the second line behind a checkbox; every other provider draws
  // it whenever the server sent one, so the campaign / reward line needs no
  // extra interaction. A window holding only gaps has nothing to draw.
  const hasSecondaryData = Boolean(
    chartData?.secondaryLineData.some(([, apy]) => apy !== null),
  );
  const isSecondaryVisible = showUnderlyingApyToggle
    ? showUnderlyingApy && hasSecondaryData
    : hasSecondaryData;
  const singleDesktopPoint =
    desktopRange && chartData?.marketChartData.length === 1
      ? chartData.marketChartData[0]
      : undefined;
  const singleSecondaryValue = singleDesktopPoint
    ? desktopRangeData?.secondary.find(
        ({ timestamp }) => timestamp === desktopRangeData.primary[0]?.timestamp,
      )?.apy
    : undefined;

  const isLoading = apyHistory === undefined;

  const timePeriodOptions = useMemo(
    () => [
      {
        label: intl.formatMessage({ id: ETranslations.market_1h }),
        value: '1h' as IApyChartTimePeriod,
      },
      {
        label: intl.formatMessage({ id: ETranslations.market_1d }),
        value: '1d' as IApyChartTimePeriod,
      },
      {
        label: intl.formatMessage({ id: ETranslations.market_1w }),
        value: '1w' as IApyChartTimePeriod,
      },
      {
        label: intl.formatMessage({ id: ETranslations.dexmarket_max }),
        value: 'max' as IApyChartTimePeriod,
      },
    ],
    [intl],
  );

  const desktopRangeOptions = useMemo(
    () =>
      [
        {
          label: intl.formatMessage({ id: ETranslations.market_1w }),
          value: '1w' as const,
        },
        {
          label: intl.formatMessage({ id: ETranslations.market_1m }),
          value: '1m' as const,
        },
        {
          label: intl.formatMessage({ id: ETranslations.market_3m }),
          value: '3m' as const,
        },
        {
          label: intl.formatMessage({ id: ETranslations.market_1y }),
          value: '1y' as const,
        },
      ].filter(({ value }) => !rangesWithoutLine.includes(value)),
    [intl, rangesWithoutLine],
  );

  const isControlsAtBottom = controlsPlacement === 'bottom';
  const controls =
    showChartControls || (desktopRange && desktopRangeOptions.length > 0) ? (
      <YStack gap="$2">
        <XStack ai="center" gap="$3" minHeight={44}>
          {isControlsAtBottom ? null : <XStack flex={1} />}

          <SegmentControl
            // Bottom placement spans the chart width with evenly sized segments,
            // the way the design spaces them; the wide layout keeps the compact
            // content-sized control it ships today.
            fullWidth={isControlsAtBottom}
            value={desktopRange ?? timePeriod}
            options={desktopRange ? desktopRangeOptions : timePeriodOptions}
            exposePressedState={Boolean(desktopRange)}
            onChange={(nextValue) => {
              if (desktopRange) {
                if (
                  nextValue === '1w' ||
                  nextValue === '1m' ||
                  nextValue === '3m' ||
                  nextValue === '1y'
                ) {
                  setHoverData(null);
                  setRangeNow(Date.now());
                  onDesktopRangeChange?.(nextValue);
                }
              } else {
                setTimePeriod(nextValue as IApyChartTimePeriod);
              }
            }}
            slotBackgroundColor={isEarnDesktopDesign ? '$bgStrong' : '$bg'}
            activeBackgroundColor="$bgActive"
            activeTextColor="$text"
            segmentControlItemStyleProps={
              desktopRange ? { px: '$4' } : undefined
            }
          />
        </XStack>

        {showUnderlyingApyToggle ? (
          <Checkbox
            testID="earn-checkbox"
            value={showUnderlyingApy}
            onChange={(value) => setShowUnderlyingApy(Boolean(value))}
            label={intl.formatMessage({
              id: ETranslations.defi_show_underlying_apy,
            })}
            containerProps={{
              ai: 'center',
            }}
            labelContainerProps={{
              py: '$0',
              my: '$0',
              justifyContent: 'center',
            }}
            labelProps={{
              variant: '$bodyMd',
            }}
          />
        ) : null}
      </YStack>
    ) : null;

  if (isError) {
    // The range stays at hand: another range may read where this one failed
    return (
      <YStack gap="$2">
        {isControlsAtBottom ? null : controls}
        <YStack height={APY_CHART_HEIGHT} ai="center" jc="center" gap="$3">
          <SizableText color="$textSubdued">
            {intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            })}
          </SizableText>
          <Button
            testID="earn-apy-history-retry"
            size="small"
            variant="secondary"
            onPress={onRetry}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        </YStack>
        {isControlsAtBottom ? controls : null}
      </YStack>
    );
  }

  return (
    <YStack gap="$2">
      {isControlsAtBottom ? null : controls}

      {isLoading && !chartData ? (
        <Stack
          height={APY_CHART_HEIGHT}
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

      {desktopRange && !isLoading && !chartData ? (
        <YStack height={APY_CHART_HEIGHT} ai="center" jc="center">
          <SizableText color="$textSubdued">
            {intl.formatMessage({ id: ETranslations.global_no_data })}
          </SizableText>
        </YStack>
      ) : null}

      {singleDesktopPoint && !isLoading ? (
        <YStack height={APY_CHART_HEIGHT} ai="center" jc="center" gap="$2">
          <SizableText color="$textSubdued">
            {formatPopoverDate(singleDesktopPoint[0])}
          </SizableText>
          <SizableText>
            {resolvedPrimaryLabel}: {singleDesktopPoint[1].toFixed(2)}%
          </SizableText>
          {isSecondaryVisible &&
          singleSecondaryValue !== null &&
          singleSecondaryValue !== undefined ? (
            <SizableText>
              {resolvedSecondaryLabel}: {singleSecondaryValue.toFixed(2)}%
            </SizableText>
          ) : null}
        </YStack>
      ) : null}

      {chartData && !isLoading && !singleDesktopPoint ? (
        <YStack
          testID="earn-apy-chart-container"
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
              testID="earn-apy-hover-card"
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
              width={isDesktopPopover ? 'auto' : 144}
              maxWidth={
                isDesktopPopover ? Math.max(0, containerWidth - 32) : undefined
              }
              onLayout={
                isDesktopPopover
                  ? (event) => {
                      const { width, height } = event.nativeEvent.layout;
                      if (
                        !Number.isFinite(width) ||
                        !Number.isFinite(height) ||
                        width <= 0 ||
                        height <= 0
                      )
                        return;
                      setDesktopPopoverSize((previous) =>
                        previous.width === width && previous.height === height
                          ? previous
                          : { width, height },
                      );
                    }
                  : undefined
              }
              overflow="hidden"
            >
              <YStack gap="$2" width="100%">
                <SizableText
                  size="$bodySm"
                  color="$textSubdued"
                  numberOfLines={1}
                >
                  {formatPopoverDate(hoverData.time)}
                </SizableText>
                <ApyHoverRow
                  testID="earn-apy-hover-primary-row"
                  label={resolvedPrimaryLabel}
                  apy={hoverData.apy}
                  isDesktopPopover={isDesktopPopover}
                />
                {isSecondaryVisible && hoverData.secondaryApy !== undefined ? (
                  <ApyHoverRow
                    testID="earn-apy-hover-secondary-row"
                    label={resolvedSecondaryLabel}
                    apy={hoverData.secondaryApy}
                    isDesktopPopover={isDesktopPopover}
                  />
                ) : null}
              </YStack>
            </YStack>
          ) : null}

          <LightweightChart
            data={chartData.marketChartData}
            secondaryLineData={
              isSecondaryVisible ? chartData.secondaryLineData : undefined
            }
            secondaryLineColor={secondaryLineColor}
            secondaryLineWidth={2}
            clearHoverWhenPrimaryMissing={isDesktopPopover}
            height={APY_CHART_HEIGHT}
            onHover={handleHover}
            lineColor={lineColors.line}
            topColor={lineColors.top}
            bottomColor={lineColors.bottom}
            lineWidth={2}
            showPriceScale
            priceScaleEntireTextOnly
            priceScaleMargins={APY_PRICE_SCALE_MARGINS}
            showHorzGridLines
            // The wrapper only localizes the time axis when both are given;
            // otherwise lightweight-charts labels it in the system language,
            // not the app language (OK-63219).
            timeZone={timeZone}
            locale={intl.locale}
          />
        </YStack>
      ) : null}

      {isControlsAtBottom ? controls : null}
    </YStack>
  );
};

export const ApyChart = memo(ApyChartComponent);
