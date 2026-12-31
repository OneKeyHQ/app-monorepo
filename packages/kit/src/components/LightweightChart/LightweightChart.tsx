// cspell:ignore tickmarks
import { useEffect, useRef, useState } from 'react';
import type { Ref } from 'react';

import { isEqual } from 'lodash';

import { Stack } from '@onekeyhq/components';
import type { IElement } from '@onekeyhq/components';
import { createLazySdkLoader } from '@onekeyhq/shared/src/utils/lazySdkLoader';

import { useChartConfig } from './hooks/useChartConfig';
import { LightweightChartPulseDot } from './LightweightChartPulseDot';
import {
  createAreaSeriesOptions,
  createChartOptions,
  createLastValueSeriesOptions,
  createReferenceLineAutoscaleInfoProvider,
} from './utils/chartOptions';
import { PULSE_CROSSHAIR_GAP_RADIUS } from './utils/constants';
import {
  createDottedAreaSeriesOptions,
  createDottedAreaSeriesPaneView,
} from './utils/dottedAreaSeries';
import {
  createHistogramSeriesOptions,
  createHistogramSeriesPaneView,
} from './utils/histogramSeries';
import { createPulseCrosshairPrimitive } from './utils/pulseCrosshair';
import { createReferenceLineHoverZone } from './utils/referenceLineHoverZone';
import { createRightAlignedPriceAxis } from './utils/rightAlignedPriceAxis';

import type { ILightweightChartProps } from './types';
import type {
  IDottedAreaData,
  IDottedAreaSeriesOptions,
} from './utils/dottedAreaSeries';
import type {
  IHistogramData,
  IHistogramSeriesOptions,
} from './utils/histogramSeries';
import type {
  AutoscaleInfoProvider,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  SeriesPartialOptions,
  Time,
  WhitespaceData,
} from 'lightweight-charts';

const defaultAutoscale: AutoscaleInfoProvider = (base) => base();

const getChartLib = createLazySdkLoader(() => import('lightweight-charts'));

type IDottedAreaSeriesApi = ISeriesApi<
  'Custom',
  Time,
  IDottedAreaData | WhitespaceData<Time>,
  IDottedAreaSeriesOptions,
  SeriesPartialOptions<IDottedAreaSeriesOptions>
>;

type IHistogramSeriesApi = ISeriesApi<
  'Custom',
  Time,
  IHistogramData | WhitespaceData<Time>,
  IHistogramSeriesOptions,
  SeriesPartialOptions<IHistogramSeriesOptions>
>;

type IPrimarySeriesApi =
  | ISeriesApi<'Area'>
  | ISeriesApi<'Baseline'>
  | IHistogramSeriesApi
  | IDottedAreaSeriesApi;

// Layered on top of whatever formatter each series type was created with, so
// every type picks up the tick formatter and the price base the same way.
function applyPriceFormatOverrides(
  series: IPrimarySeriesApi,
  {
    priceFormatBase,
    priceTickFormatter,
    priceScaleLabelAlign,
  }: Pick<
    ILightweightChartProps,
    'priceFormatBase' | 'priceTickFormatter' | 'priceScaleLabelAlign'
  >,
) {
  if (priceFormatBase === undefined && !priceTickFormatter) return;
  const currentPriceFormat = series.options().priceFormat;
  if (currentPriceFormat.type !== 'custom') return;
  series.applyOptions({
    priceFormat: {
      ...currentPriceFormat,
      base: priceFormatBase,
      tickmarksFormatter:
        priceScaleLabelAlign === 'right'
          ? currentPriceFormat.tickmarksFormatter
          : priceTickFormatter,
    },
  });
}

function getSeriesValue(seriesData: unknown): number | undefined {
  if (seriesData && typeof seriesData === 'object' && 'value' in seriesData) {
    const value = seriesData.value;
    return typeof value === 'number' ? value : Number(value);
  }
  return undefined;
}

// How far the overlay line reaches past the last point of the series, or
// undefined when it stays within it.
function getOverlayTimeDomainEnd(config: {
  data: { time: unknown }[];
  secondaryLineData?: { time: unknown }[];
}): number | undefined {
  const overlayEnd = Number(config.secondaryLineData?.at(-1)?.time);
  const seriesEnd = Number(config.data.at(-1)?.time);
  return Number.isFinite(overlayEnd) &&
    (!Number.isFinite(seriesEnd) || overlayEnd > seriesEnd)
    ? overlayEnd
    : undefined;
}

export function LightweightChart({
  data,
  height,
  lineColor,
  topColor,
  bottomColor,
  textSubduedColor,
  secondaryLineData,
  secondaryLineColor,
  secondaryLineWidth,
  secondaryLineEndTime,
  secondaryLineBlankSlots,
  clearHoverWhenPrimaryMissing,
  lineWidth,
  showPriceScale,
  showHorzGridLines,
  horzLineColor,
  horzLineStyle,
  priceScalePosition,
  priceScaleMargins,
  priceScaleEntireTextOnly,
  priceScaleMinimumWidth,
  monospaceAxis,
  onPlotWidthChange,
  priceScaleLabelAlign,
  crosshairVertLineColor,
  crosshairVertLineStyle,
  patternColor,
  gradientAreaRanges,
  dottedAreaGradientTopColor,
  pulseLastPointColor,
  priceFormatter,
  priceTickFormatter,
  priceFormatBase,
  fontSize,
  seriesType,
  lineType,
  baselineOptions,
  histogramOptions,
  referenceLine,
  priceZone,
  showLastValue,
  showLastValuePriceLine,
  lastValueLabelColor,
  showLastPointMarker,
  showTimeScale,
  useTimeScaleTickMarkWithoutUnit,
  timeScaleRightOffsetPixels,
  timeZone,
  locale,
  pulseLastPoint,
  preserveChartInstanceOnDataChange,
  clearHoverOnTouchEnd,
  onScrubChange,
  onHover,
}: ILightweightChartProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container || !onScrubChange) return;
    const { ownerDocument } = container;

    let pointerId: number | null = null;
    const start = (event: PointerEvent) => {
      if (pointerId !== null || !event.isPrimary || event.button !== 0) return;
      pointerId = event.pointerId;
      onScrubChange(true);
    };
    const release = () => {
      if (pointerId === null) return;
      pointerId = null;
      onScrubChange(false);
    };
    const end = (event: PointerEvent) => {
      if (event.pointerId === pointerId) release();
    };

    container.addEventListener('pointerdown', start, true);
    container.addEventListener('pointerleave', end);
    ownerDocument.addEventListener('pointerup', end, true);
    ownerDocument.addEventListener('pointercancel', end, true);
    ownerDocument.defaultView?.addEventListener('blur', release);
    return () => {
      container.removeEventListener('pointerdown', start, true);
      container.removeEventListener('pointerleave', end);
      ownerDocument.removeEventListener('pointerup', end, true);
      ownerDocument.removeEventListener('pointercancel', end, true);
      ownerDocument.defaultView?.removeEventListener('blur', release);
      release();
    };
  }, [onScrubChange]);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<IPrimarySeriesApi | null>(null);
  const secondarySeriesRef = useRef<
    ISeriesApi<'Line'> | IDottedAreaSeriesApi | null
  >(null);
  // Set only for a curved overlay, which can be cut without replacing its data.
  const curvedOverlaySeriesRef = useRef<IDottedAreaSeriesApi | null>(null);
  const secondaryLineEndTimeRef = useRef(secondaryLineEndTime);
  secondaryLineEndTimeRef.current = secondaryLineEndTime;
  const secondaryLineBlankSlotsRef = useRef(secondaryLineBlankSlots);
  secondaryLineBlankSlotsRef.current = secondaryLineBlankSlots;
  const clearHoverWhenPrimaryMissingRef = useRef(clearHoverWhenPrimaryMissing);
  clearHoverWhenPrimaryMissingRef.current = clearHoverWhenPrimaryMissing;
  const secondaryPointSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const heightRef = useRef(height);
  heightRef.current = height;
  // Pixel position of the last data point (relative to the chart container's
  // top-left), kept in sync so the pulse-dot overlay tracks the chart tail.
  const [lastPointPosition, setLastPointPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  // Point under the crosshair. While it is set, the pulse dot leaves the tail
  // and rides the line there instead.
  const [hoverPointPosition, setHoverPointPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const pulseLastPointRef = useRef(pulseLastPoint);
  pulseLastPointRef.current = pulseLastPoint;
  const syncPulseCrosshairRef = useRef<(() => void) | undefined>(undefined);
  // The crosshair stops feeding the position while the pulse is off (a closed
  // market), so drop it; a reopened pulse starts at the tail, not a stale point.
  useEffect(() => {
    if (!pulseLastPoint) setHoverPointPosition(null);
    syncPulseCrosshairRef.current?.();
  }, [pulseLastPoint]);

  const chartConfig = useChartConfig({
    data,
    lineColor,
    topColor,
    bottomColor,
    textSubduedColor,
    secondaryLineData,
    secondaryLineColor,
    secondaryLineWidth,
    lineWidth,
    showPriceScale,
    showHorzGridLines,
    horzLineColor,
    horzLineStyle,
    priceScalePosition,
    priceScaleMargins,
    priceScaleEntireTextOnly,
    crosshairVertLineColor,
    crosshairVertLineStyle,
    patternColor,
    gradientAreaRanges,
    dottedAreaGradientTopColor,
    pulseLastPointColor,
    priceFormatter,
    priceTickFormatter,
    priceScaleLabelAlign,
    priceFormatBase,
    fontSize,
    seriesType,
    lineType,
    baselineOptions,
    histogramOptions,
    referenceLine,
    priceZone,
    showLastValue,
    showLastValuePriceLine,
    lastValueLabelColor,
    showLastPointMarker,
    showTimeScale,
    useTimeScaleTickMarkWithoutUnit,
    timeScaleRightOffsetPixels,
    timeZone,
    locale,
  });
  const syncReferenceLineRef = useRef<(() => void) | undefined>(undefined);
  const lastHoverRef = useRef<
    Parameters<NonNullable<typeof onHover>>[0] | undefined
  >(undefined);
  const chartConfigRef = useRef(chartConfig);
  chartConfigRef.current = chartConfig;
  const lastPointPositionUpdaterRef = useRef<(() => void) | undefined>(
    undefined,
  );
  const lastPointPositionGenerationRef = useRef(0);
  const overlayTimeDomainEndRef = useRef<number | undefined>(undefined);
  const canPublishLastPointPositionRef = useRef(false);
  const hasSecondaryLineData =
    Array.isArray(chartConfig.secondaryLineData) &&
    chartConfig.secondaryLineData.length > 0;
  // The dotted series can reformat a moving protection price without
  // recreating the chart. Other series retain their own default formatters.
  const formatterCreateDependency =
    chartConfig.seriesType === 'dotted-area'
      ? undefined
      : chartConfig.priceFormatter;
  const scaleWidthRef = useRef(priceScaleMinimumWidth);
  scaleWidthRef.current = priceScaleMinimumWidth;
  const chartDataCreateDependency = preserveChartInstanceOnDataChange
    ? undefined
    : chartConfig.data;
  const secondaryLineDataCreateDependency = preserveChartInstanceOnDataChange
    ? undefined
    : chartConfig.secondaryLineData;

  useEffect(() => {
    if (!chartContainerRef.current) return undefined;

    let cancelled = false;
    let resizeObserver: ResizeObserver | undefined;
    let chart: IChartApi | undefined;
    const reportPlotWidth = (width: number) => onPlotWidthChange?.(width);
    let lastPointPositionUpdater: (() => void) | undefined;
    let lastPointRafId: number | undefined;
    let resizeRafId: number | undefined;
    const lastPointPositionGeneration =
      lastPointPositionGenerationRef.current + 1;
    lastPointPositionGenerationRef.current = lastPointPositionGeneration;
    canPublishLastPointPositionRef.current = false;

    // Capture container for cleanup
    const container = chartContainerRef.current;
    setLastPointPosition(null);

    void getChartLib().then(
      ({
        AreaSeries,
        BaselineSeries,
        LineSeries,
        LineStyle,
        LineType,
        TrackingModeExitMode,
        createChart,
      }) => {
        if (cancelled) return;

        const currentChartConfig = chartConfigRef.current;
        const baseOptions = createChartOptions(
          currentChartConfig.theme,
          currentChartConfig.showPriceScale,
          currentChartConfig.fontSize,
          currentChartConfig.priceScaleMargins,
          currentChartConfig.showTimeScale,
          currentChartConfig.priceScaleEntireTextOnly,
          currentChartConfig.useTimeScaleTickMarkWithoutUnit,
          scaleWidthRef.current,
          currentChartConfig.priceScalePosition,
          currentChartConfig.timeZone,
          currentChartConfig.locale,
          {
            color: currentChartConfig.crosshairVertLineColor,
            style: currentChartConfig.crosshairVertLineStyle,
          },
          currentChartConfig.timeScaleRightOffsetPixels,
          monospaceAxis,
        );
        const gridOptions = {
          vertLines: { visible: false },
          horzLines: currentChartConfig.showHorzGridLines
            ? {
                visible: true,
                color: currentChartConfig.horzLineColor ?? '#E5E5EA',
                style: currentChartConfig.horzLineStyle ?? 2,
              }
            : { visible: false },
        };

        chart = createChart(container, {
          ...baseOptions,
          ...(clearHoverOnTouchEnd && {
            trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
          }),
          grid: gridOptions,
          width: container.clientWidth,
          height: container.clientHeight || heightRef.current,
        });

        const isBaseline = currentChartConfig.seriesType === 'baseline';
        const isDottedArea = currentChartConfig.seriesType === 'dotted-area';
        const isHistogram = currentChartConfig.seriesType === 'histogram';
        const lastValueSeriesOptions = createLastValueSeriesOptions({
          showLastValue,
          showLastValuePriceLine: currentChartConfig.showLastValuePriceLine,
          lastValueLabelColor: currentChartConfig.lastValueLabelColor,
        });
        const initialZone = currentChartConfig.priceZone;
        let series: IPrimarySeriesApi;
        if (isDottedArea) {
          series = chart.addCustomSeries(
            createDottedAreaSeriesPaneView(),
            createDottedAreaSeriesOptions({
              theme: currentChartConfig.theme,
              priceZone: initialZone && { ...initialZone },
              lineWidth: currentChartConfig.lineWidth,
              showLastValue,
              showLastValuePriceLine: currentChartConfig.showLastValuePriceLine,
              lastValueLabelColor: currentChartConfig.lastValueLabelColor,
              showLastPointMarker: currentChartConfig.showLastPointMarker,
              patternColor: currentChartConfig.patternColor,
              gradientRanges: currentChartConfig.gradientAreaRanges,
              dottedGradientTopColor:
                currentChartConfig.dottedAreaGradientTopColor,
              priceFormatter: (price) =>
                chartConfigRef.current.priceFormatter?.(price) ??
                `${price.toFixed(2)}%`,
              curved: currentChartConfig.lineType === 'curved',
            }),
          );
          series.applyOptions({
            priceScaleId: currentChartConfig.priceScalePosition,
          });
        } else if (isBaseline) {
          series = chart.addSeries(BaselineSeries, {
            ...currentChartConfig.baselineOptions,
            priceScaleId: currentChartConfig.priceScalePosition,
            lineType:
              currentChartConfig.lineType === 'steps'
                ? LineType.WithSteps
                : LineType.Simple,
            lineWidth: Math.min(
              4,
              Math.max(1, Math.round(currentChartConfig.lineWidth)),
            ) as 1 | 2 | 3 | 4,
            ...lastValueSeriesOptions,
            crosshairMarkerRadius: 5,
            priceFormat: {
              type: 'custom',
              formatter:
                currentChartConfig.priceFormatter ??
                ((price: number) => `$${price.toFixed(2)}`),
            },
          });
        } else if (isHistogram) {
          series = chart.addCustomSeries(createHistogramSeriesPaneView(), {
            ...createHistogramSeriesOptions({
              theme: currentChartConfig.theme,
              histogramOptions: currentChartConfig.histogramOptions,
              showLastValue,
              priceFormatter: currentChartConfig.priceFormatter,
            }),
            ...lastValueSeriesOptions,
          });
          series.applyOptions({
            priceScaleId: currentChartConfig.priceScalePosition,
          });
        } else {
          series = chart.addSeries(AreaSeries, {
            priceScaleId: currentChartConfig.priceScalePosition,
            ...createAreaSeriesOptions(
              currentChartConfig.theme,
              currentChartConfig.lineWidth,
              currentChartConfig.priceFormatter,
            ),
            ...lastValueSeriesOptions,
          });
        }
        applyPriceFormatOverrides(series, currentChartConfig);
        if (currentChartConfig.priceScaleLabelAlign === 'right') {
          const priceFormat = series.options().priceFormat;
          if (priceFormat.type === 'custom') {
            const layout = chart.options().layout;
            const axis = createRightAlignedPriceAxis({
              formatValue: priceFormat.formatter,
              formatTicks: currentChartConfig.priceTickFormatter,
              font: `${layout.fontSize}px ${layout.fontFamily}`,
              color: currentChartConfig.theme.textSubduedColor,
            });
            series.attachPrimitive(axis.primitive);
            series.applyOptions({
              priceFormat: {
                ...priceFormat,
                tickmarksFormatter: axis.tickmarksFormatter,
              },
            });
            chart
              .priceScale(currentChartConfig.priceScalePosition ?? 'right')
              .applyOptions({ textColor: 'transparent' });
          }
        }
        series.setData(currentChartConfig.data);

        const activeChart = chart;
        const timeScale = chart.timeScale();
        let pointerY: number | undefined;
        let hoverZone:
          | ReturnType<typeof createReferenceLineHoverZone>
          | undefined;
        lastHoverRef.current = undefined;
        // A stationary crosshair can emit before a data or size change is painted.
        const syncHoverLabel = () => {
          const currentHover = lastHoverRef.current;
          if (cancelled || !currentHover) return;
          const zoneLabels = hoverZone?.getZoneLabels();
          if (isEqual(currentHover.zoneLabels, zoneLabels)) return;
          const nextHover = { ...currentHover, zoneLabels };
          lastHoverRef.current = nextHover;
          onHover?.(nextHover);
        };
        let priceLine: IPriceLine | undefined;
        const syncReferenceLine = () => {
          const { referenceLine: line, priceZone: zone } =
            chartConfigRef.current;
          if (hoverZone) {
            series.detachPrimitive(hoverZone.primitive);
            hoverZone = undefined;
          }
          if (priceLine || line?.includeInAutoscale) {
            series.applyOptions({
              autoscaleInfoProvider: line?.includeInAutoscale
                ? createReferenceLineAutoscaleInfoProvider(line.price)
                : defaultAutoscale,
            });
          }
          if (!line?.hoverZone && !line?.inlineLabel) syncHoverLabel();
          if (!line) {
            if (priceLine) series.removePriceLine(priceLine);
            priceLine = undefined;
            return;
          }
          if (line.hoverZone || line.inlineLabel) {
            hoverZone = createReferenceLineHoverZone({
              zone: line.hoverZone && {
                ...line.hoverZone,
                side: zone?.side ?? line.hoverZone.side,
              },
              inlineLabel: line.inlineLabel,
              getPoints: () =>
                chartConfigRef.current.data.flatMap(({ time, value }) => {
                  const x = timeScale.timeToCoordinate(time);
                  const y = series.priceToCoordinate(value);
                  return x === null || y === null ? [] : [{ x, y }];
                }),
              color: line.color,
              layout: activeChart.options().layout,
              getPointerY: () => pointerY,
              onLayout: syncHoverLabel,
              getLineY: () => series.priceToCoordinate(line.price),
              getTailX: () => {
                const tail = chartConfigRef.current.data.at(-1);
                return tail ? timeScale.timeToCoordinate(tail.time) : null;
              },
            });
            series.attachPrimitive(hoverZone.primitive);
          }
          const referenceLineStyle = {
            solid: LineStyle.Solid,
            dotted: LineStyle.Dotted,
            dashed: LineStyle.Dashed,
            'large-dashed': LineStyle.LargeDashed,
            'sparse-dotted': LineStyle.SparseDotted,
          }[line.lineStyle ?? 'solid'];
          const options = {
            price: line.price,
            color: line.color,
            lineWidth: line.lineWidth ?? (1 as const),
            lineStyle: referenceLineStyle,
            lineVisible: true,
            axisLabelVisible: line.axisLabelVisible ?? false,
            title: line.title ?? '',
            axisLabelColor: line.axisLabelColor ?? '',
            axisLabelTextColor: line.axisLabelTextColor ?? '',
          };
          if (priceLine) priceLine.applyOptions(options);
          else priceLine = series.createPriceLine(options);
        };
        syncReferenceLineRef.current = syncReferenceLine;
        syncReferenceLine();

        if (
          Array.isArray(currentChartConfig.secondaryLineData) &&
          currentChartConfig.secondaryLineData.length > 0
        ) {
          const normalizedSecondaryLineWidth = Math.min(
            4,
            Math.max(1, Math.round(currentChartConfig.secondaryLineWidth ?? 2)),
          ) as 1 | 2 | 3 | 4;
          const overlayLineColor =
            currentChartConfig.secondaryLineColor ?? '#0177E5';
          // A curved primary needs the overlay drawn by the same curve, or the
          // two lines part between points; the built-in LineSeries curve is a
          // different spline.
          const curvedOverlaySeries =
            isDottedArea && currentChartConfig.lineType === 'curved'
              ? chart.addCustomSeries(createDottedAreaSeriesPaneView(), {
                  priceScaleId: currentChartConfig.priceScalePosition,
                  color: overlayLineColor,
                  lineColor: overlayLineColor,
                  priceZone: initialZone && { ...initialZone },
                  lineWidth: normalizedSecondaryLineWidth,
                  showPattern: false,
                  curved: true,
                  drawUntilTime:
                    secondaryLineEndTimeRef.current ?? Number.POSITIVE_INFINITY,
                  showLastPointMarker: false,
                  priceLineVisible: false,
                  lastValueVisible: false,
                })
              : null;
          curvedOverlaySeriesRef.current = curvedOverlaySeries;
          const secondarySeries =
            curvedOverlaySeries ??
            chart.addSeries(LineSeries, {
              priceScaleId: currentChartConfig.priceScalePosition,
              color: overlayLineColor,
              lineWidth: normalizedSecondaryLineWidth,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            });
          secondarySeries.setData(currentChartConfig.secondaryLineData);
          secondarySeriesRef.current = secondarySeries;

          // Points cut off by gaps on both sides draw no segment; a dot-only
          // series in the same color keeps them visible.
          if (currentChartConfig.secondaryPointData?.length) {
            const secondaryPointSeries = chart.addSeries(LineSeries, {
              priceScaleId: currentChartConfig.priceScalePosition,
              color: currentChartConfig.secondaryLineColor ?? '#0177E5',
              lineVisible: false,
              pointMarkersVisible: true,
              pointMarkersRadius: normalizedSecondaryLineWidth + 1,
              priceLineVisible: false,
              lastValueVisible: false,
              crosshairMarkerVisible: false,
            });
            secondaryPointSeries.setData(currentChartConfig.secondaryPointData);
            secondaryPointSeriesRef.current = secondaryPointSeries;
          }
        }

        chartRef.current = chart;
        seriesRef.current = series;

        // Track the last data point's pixel position so the pulse-dot overlay
        // stays glued to the chart tail across layout/range/resize changes.
        const updateLastPointPosition = () => {
          // Guard against the teardown window: a range-change event firing during
          // chart.remove() must not setState on the unmounting component.
          if (cancelled || !canPublishLastPointPositionRef.current) return;
          const currentChart = chartRef.current;
          const currentSeries = seriesRef.current;
          if (!currentChart || !currentSeries) return;
          const currentData = chartConfigRef.current.data;
          const lastBar = currentData[currentData.length - 1];
          if (!lastBar) {
            setLastPointPosition(null);
            return;
          }
          const xCoord = currentChart
            .timeScale()
            .timeToCoordinate(lastBar.time);
          const yCoord = currentSeries.priceToCoordinate(lastBar.value);
          if (xCoord === null || yCoord === null) {
            setLastPointPosition(null);
            return;
          }
          setLastPointPosition({ x: xCoord, y: yCoord });
        };
        lastPointPositionUpdater = updateLastPointPosition;
        lastPointPositionUpdaterRef.current = updateLastPointPosition;
        // Subscribe before fitContent so the resulting range change recomputes
        // the position once the layout (and price scale) has settled.
        timeScale.subscribeVisibleTimeRangeChange(updateLastPointPosition);
        if (onPlotWidthChange) {
          // Tick labels can resize the plot without resizing its container.
          timeScale.subscribeSizeChange(reportPlotWidth);
          reportPlotWidth(timeScale.width());
        }
        timeScale.fitContent();

        // Price autoscaling and axis label measurement settle on the next chart
        // frame. Keep the overlay hidden until then so it never paints with the
        // temporary full-width/unscaled coordinates.
        lastPointRafId = requestAnimationFrame(() => {
          if (
            cancelled ||
            lastPointPositionGenerationRef.current !==
              lastPointPositionGeneration
          ) {
            return;
          }
          canPublishLastPointPositionRef.current = true;
          updateLastPointPosition();
        });

        let crosshairPoint:
          | { x: number; time: Time; price: number }
          | undefined;
        const pulseCrosshair = createPulseCrosshairPrimitive(() => {
          if (!crosshairPoint || !pulseLastPointRef.current) return undefined;
          const pointX = chart
            ?.timeScale()
            .timeToCoordinate(crosshairPoint.time);
          const pointY = series.priceToCoordinate(crosshairPoint.price);
          if (pointX === null || pointX === undefined || pointY === null)
            return undefined;
          return {
            x: crosshairPoint.x,
            pointX,
            pointY,
            color: chartConfigRef.current.crosshairVertLineColor,
            style: chartConfigRef.current.crosshairVertLineStyle,
          };
        }, PULSE_CROSSHAIR_GAP_RADIUS);
        let pulseCrosshairAttached = false;
        let isDefaultGuideVisible = true;
        let tailGuideVisible: boolean | undefined;
        const syncDefaultGuide = () => {
          const visible = tailGuideVisible ?? !pulseCrosshairAttached;
          if (visible === isDefaultGuideVisible) return;
          isDefaultGuideVisible = visible;
          chart?.applyOptions({ crosshair: { vertLine: { visible } } });
        };
        const syncPulseCrosshair = () => {
          const enabled = !!pulseLastPointRef.current;
          if (enabled === pulseCrosshairAttached) return;
          crosshairPoint = undefined;
          if (enabled) series.attachPrimitive(pulseCrosshair);
          else series.detachPrimitive(pulseCrosshair);
          pulseCrosshairAttached = enabled;
          syncDefaultGuide();
        };
        syncPulseCrosshairRef.current = syncPulseCrosshair;
        syncPulseCrosshair();

        chart.subscribeCrosshairMove((param) => {
          if (cancelled) return;
          pointerY = param.point?.y;
          const lastBar = chartConfigRef.current.data.at(-1);
          const isOverTail =
            !!secondaryLineBlankSlotsRef.current &&
            param.time !== undefined &&
            !!param.point &&
            !!lastBar &&
            Number(param.time) > Number(lastBar.time);
          // Hide the guide over blank slots without clearing the touch tracking
          // origin. An overlay value can still have a guide beyond the main line.
          tailGuideVisible = isOverTail
            ? [...param.seriesData.values()].some(
                (item) => getSeriesValue(item) !== undefined,
              )
            : undefined;
          syncDefaultGuide();
          if (!pulseLastPointRef.current) return;
          const price = param.time
            ? getSeriesValue(param.seriesData.get(series))
            : undefined;
          const xCoord =
            param.time && price !== undefined
              ? chart?.timeScale().timeToCoordinate(param.time)
              : null;
          const yCoord =
            price !== undefined ? series.priceToCoordinate(price) : null;
          crosshairPoint =
            param.point && param.time !== undefined && price !== undefined
              ? { x: param.point.x, time: param.time, price }
              : undefined;
          setHoverPointPosition((current) => {
            if (
              xCoord === null ||
              xCoord === undefined ||
              yCoord === null ||
              !param.point
            ) {
              return null;
            }
            return current?.x === xCoord && current.y === yCoord
              ? current
              : { x: xCoord, y: yCoord };
          });
        });

        // Subscribe to crosshair move events
        if (onHover) {
          chart.subscribeCrosshairMove((param) => {
            if (
              param.time &&
              param.seriesData &&
              param.seriesData.size > 0 &&
              param.point
            ) {
              const price = getSeriesValue(param.seriesData.get(series));
              if (price !== undefined) {
                const rawSecondary = secondarySeriesRef.current
                  ? getSeriesValue(
                      param.seriesData.get(secondarySeriesRef.current),
                    )
                  : undefined;
                let secondaryPrice: number | undefined;
                if (rawSecondary !== undefined) {
                  secondaryPrice =
                    typeof rawSecondary === 'number'
                      ? rawSecondary
                      : Number(rawSecondary);
                }
                const nextHover = {
                  time:
                    typeof param.time === 'number'
                      ? param.time
                      : Number(param.time),
                  price: typeof price === 'number' ? price : Number(price),
                  secondaryPrice,
                  zoneLabels: hoverZone?.getZoneLabels(),
                  x: param.point.x,
                  y: param.point.y,
                };
                lastHoverRef.current = nextHover;
                onHover(nextHover);
              } else if (clearHoverWhenPrimaryMissingRef.current) {
                lastHoverRef.current = undefined;
                onHover({
                  time: undefined,
                  price: undefined,
                  secondaryPrice: undefined,
                  x: undefined,
                  y: undefined,
                });
              }
            } else {
              lastHoverRef.current = undefined;
              onHover({
                time: undefined,
                price: undefined,
                secondaryPrice: undefined,
                x: undefined,
                y: undefined,
              });
            }
          });
        }

        // Handle resize
        resizeObserver = new ResizeObserver((entries) => {
          if (entries.length === 0 || entries[0].target !== container) return;
          const { height: newHeight, width: newWidth } = entries[0].contentRect;
          chart?.applyOptions({ height: newHeight, width: newWidth });
          // Scrolling/scaling are disabled; keep the full series fitted after
          // resize rather than carrying the old right offset into the new width.
          chart?.timeScale().fitContent();
          // Layout and the full-range fit settle on the next chart frame.
          // Refresh the pulse overlay after that frame, using the new coordinates.
          if (resizeRafId !== undefined) {
            cancelAnimationFrame(resizeRafId);
          }
          resizeRafId = requestAnimationFrame(() => {
            if (cancelled) return;
            lastPointPositionUpdater?.();
          });
        });

        resizeObserver.observe(container);
      },
    );

    return () => {
      cancelled = true;
      setHoverPointPosition(null);
      lastPointPositionGenerationRef.current += 1;
      canPublishLastPointPositionRef.current = false;
      // Cleanup in correct order
      if (lastPointRafId !== undefined) {
        cancelAnimationFrame(lastPointRafId);
      }
      if (resizeRafId !== undefined) {
        cancelAnimationFrame(resizeRafId);
      }
      resizeObserver?.disconnect();
      if (onPlotWidthChange) {
        chart?.timeScale().unsubscribeSizeChange(reportPlotWidth);
      }
      chart?.remove();

      // CRITICAL: Clear all refs to release memory
      chartRef.current = null;
      seriesRef.current = null;
      syncPulseCrosshairRef.current = undefined;
      syncReferenceLineRef.current = undefined;
      lastHoverRef.current = undefined;
      secondarySeriesRef.current = null;
      curvedOverlaySeriesRef.current = null;
      secondaryPointSeriesRef.current = null;
      lastPointPositionUpdaterRef.current = undefined;
    };
  }, [
    chartConfig.baselineOptions,
    chartConfig.crosshairVertLineColor,
    chartConfig.crosshairVertLineStyle,
    chartConfig.fontSize,
    chartConfig.horzLineColor,
    chartConfig.horzLineStyle,
    chartConfig.histogramOptions,
    chartConfig.lineWidth,
    chartConfig.lineType,
    chartConfig.patternColor,
    formatterCreateDependency,
    monospaceAxis,
    chartConfig.priceTickFormatter,
    chartConfig.priceScalePosition,
    chartConfig.priceScaleLabelAlign,
    chartConfig.priceScaleEntireTextOnly,
    chartConfig.secondaryLineColor,
    chartConfig.secondaryLineWidth,
    chartConfig.seriesType,
    chartConfig.showHorzGridLines,
    chartConfig.showLastPointMarker,
    chartConfig.showLastValuePriceLine,
    chartConfig.showPriceScale,
    chartConfig.showTimeScale,
    chartConfig.theme.bgColor,
    chartConfig.theme.bottomColor,
    chartConfig.theme.lineColor,
    chartConfig.theme.textSubduedColor,
    chartConfig.theme.topColor,
    chartConfig.timeScaleRightOffsetPixels,
    chartConfig.timeZone,
    chartConfig.useTimeScaleTickMarkWithoutUnit,
    chartConfig.locale,
    chartDataCreateDependency,
    clearHoverOnTouchEnd,
    hasSecondaryLineData,
    onHover,
    onPlotWidthChange,
    preserveChartInstanceOnDataChange,
    secondaryLineDataCreateDependency,
    showLastValue,
  ]);

  // Crossing a protection boundary changes only the last-value label.
  useEffect(() => {
    seriesRef.current?.applyOptions({
      priceLineColor: chartConfig.lastValueLabelColor ?? '',
    });
  }, [chartConfig.lastValueLabelColor]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    if (chartConfig.seriesType === 'dotted-area') {
      const zoneOptions = {
        priceZone: priceZone && { ...priceZone },
        priceZoneEnabled: !!priceZone,
      };
      (series as IDottedAreaSeriesApi).applyOptions(zoneOptions);
      curvedOverlaySeriesRef.current?.applyOptions(zoneOptions);
    }
    syncReferenceLineRef.current?.();
  }, [
    chartConfig.referenceLine,
    chartConfig.priceFormatter,
    chartConfig.seriesType,
    priceZone,
  ]);

  useEffect(() => {
    chartRef.current
      ?.priceScale(chartConfig.priceScalePosition ?? 'right')
      .applyOptions({ minimumWidth: priceScaleMinimumWidth ?? 0 });
  }, [chartConfig.priceScalePosition, priceScaleMinimumWidth]);

  // The margins can follow live prices, so they never rebuild the chart.
  useEffect(() => {
    if (!chartConfig.priceScaleMargins) return;
    chartRef.current
      ?.priceScale(chartConfig.priceScalePosition ?? 'right')
      .applyOptions({ scaleMargins: chartConfig.priceScaleMargins });
  }, [chartConfig.priceScaleMargins, chartConfig.priceScalePosition]);

  // Both move the line under unchanged data, and the pulse dot is an overlay
  // that has to follow it. The scale settles on the next chart frame; while new
  // data is still laying out, the updater leaves the dot to that refresh.
  useEffect(() => {
    if (!chartRef.current) return undefined;
    const rafId = requestAnimationFrame(() =>
      lastPointPositionUpdaterRef.current?.(),
    );
    return () => cancelAnimationFrame(rafId);
  }, [chartConfig.priceScaleMargins, chartConfig.referenceLine]);

  // The fill ranges follow the data, so they are applied in place rather than
  // rebuilding the chart (see preserveChartInstanceOnDataChange).
  useEffect(() => {
    if (chartConfig.seriesType !== 'dotted-area') return;
    (seriesRef.current as IDottedAreaSeriesApi | null)?.applyOptions({
      showGradient: chartConfig.gradientAreaRanges !== undefined,
      gradientRanges: chartConfig.gradientAreaRanges ?? [],
      dottedGradientTopColor:
        chartConfig.dottedAreaGradientTopColor ?? chartConfig.theme.bottomColor,
    });
  }, [
    chartConfig.dottedAreaGradientTopColor,
    chartConfig.gradientAreaRanges,
    chartConfig.seriesType,
    chartConfig.theme.bottomColor,
  ]);

  useEffect(() => {
    if (!preserveChartInstanceOnDataChange) {
      return undefined;
    }

    const currentChart = chartRef.current;
    const currentSeries = seriesRef.current;
    if (!currentChart || !currentSeries) {
      return undefined;
    }

    const lastPointPositionGeneration =
      lastPointPositionGenerationRef.current + 1;
    lastPointPositionGenerationRef.current = lastPointPositionGeneration;
    canPublishLastPointPositionRef.current = false;
    lastHoverRef.current = undefined;
    setLastPointPosition(null);

    // A new range can sit at a different magnitude, so the tick step follows.
    applyPriceFormatOverrides(currentSeries, chartConfigRef.current);
    currentSeries.setData(chartConfig.data);
    // The overlay's times are part of the time scale, so it takes its new data
    // before the fit; fitting first would measure against the previous
    // overlay and leave the scale on a range the chart no longer has.
    const nextConfig = chartConfigRef.current;
    secondarySeriesRef.current?.setData(nextConfig.secondaryLineData ?? []);
    secondaryPointSeriesRef.current?.setData(
      nextConfig.secondaryPointData ?? [],
    );
    overlayTimeDomainEndRef.current = getOverlayTimeDomainEnd(nextConfig);
    currentChart.timeScale().fitContent();

    const lastPointRafId = requestAnimationFrame(() => {
      if (
        lastPointPositionGenerationRef.current !== lastPointPositionGeneration
      ) {
        return;
      }
      canPublishLastPointPositionRef.current = true;
      lastPointPositionUpdaterRef.current?.();
    });

    return () => {
      cancelAnimationFrame(lastPointRafId);
      if (
        lastPointPositionGenerationRef.current === lastPointPositionGeneration
      ) {
        lastPointPositionGenerationRef.current += 1;
        canPublishLastPointPositionRef.current = false;
      }
    };
  }, [chartConfig.data, preserveChartInstanceOnDataChange]);

  // A curved overlay is cut by an option instead of new data, so the curve
  // stays fitted to the whole series and the cut line keeps its exact shape.
  useEffect(() => {
    curvedOverlaySeriesRef.current?.applyOptions({
      drawUntilTime: secondaryLineEndTime ?? Number.POSITIVE_INFINITY,
    });
  }, [secondaryLineEndTime]);

  // The overlay series is re-cut on every crosshair step by charts that dim the
  // part of the line past the cursor, so it gets its own update path: replacing
  // its data must not re-fit the time scale or drop the pulse-dot anchor, or
  // scrubbing would make the chart strobe.
  useEffect(() => {
    if (!preserveChartInstanceOnDataChange) {
      return;
    }
    secondarySeriesRef.current?.setData(chartConfig.secondaryLineData ?? []);
    secondaryPointSeriesRef.current?.setData(
      chartConfig.secondaryPointData ?? [],
    );
    // An overlay that runs past the series (blank slots carrying the time axis
    // to the end of a window) changes the time scale by itself, for example
    // when a session ends and its slots go. Re-cutting the overlay inside the
    // series, as hover dimming does, never does, so it stays off this path.
    const domainEnd = getOverlayTimeDomainEnd({
      data: chartConfig.data,
      secondaryLineData: chartConfig.secondaryLineData,
    });
    if (domainEnd !== overlayTimeDomainEndRef.current) {
      overlayTimeDomainEndRef.current = domainEnd;
      chartRef.current?.timeScale().fitContent();
    }
  }, [
    chartConfig.data,
    chartConfig.secondaryLineData,
    chartConfig.secondaryPointData,
    preserveChartInstanceOnDataChange,
  ]);

  const pulsePosition = hoverPointPosition ?? lastPointPosition;

  return (
    <Stack position="relative" width="100%" height={height}>
      <Stack
        ref={chartContainerRef as unknown as Ref<IElement>}
        position="absolute"
        inset={0}
      />
      {pulseLastPoint && pulsePosition ? (
        <LightweightChartPulseDot
          x={pulsePosition.x}
          y={pulsePosition.y}
          color={chartConfig.pulseLastPointColor ?? chartConfig.theme.lineColor}
        />
      ) : null}
    </Stack>
  );
}
