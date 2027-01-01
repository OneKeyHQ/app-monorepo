/** @jest-environment jsdom */
// cspell:ignore tickmarks

import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { createChart } from 'lightweight-charts';

import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import { LightweightChart } from './LightweightChart';
import { getChartColorWithAlpha } from './utils/chartColor';
import { createHistogramSeriesPaneView } from './utils/histogramSeries';

import type {
  ILightweightChartPriceZone,
  ILightweightChartReferenceLine,
} from './types';
import type { IHistogramData } from './utils/histogramSeries';
import type {
  BarPrice,
  IPrimitivePaneRenderer,
  ISeriesPrimitive,
  PaneRendererCustomData,
  PriceFormatCustom,
  SeriesAttachedParameter,
  Time,
} from 'lightweight-charts';
jest.mock('@onekeyhq/components', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const MockStack = React.forwardRef<
    HTMLDivElement,
    { children?: ReactNode; testID?: string }
  >(({ children, testID }, ref) => (
    <div ref={ref} data-testid={testID}>
      {children}
    </div>
  ));
  MockStack.displayName = 'MockStack';

  return {
    Stack: MockStack,
  };
});

jest.mock('@onekeyhq/shared/src/utils/lazySdkLoader', () => ({
  createLazySdkLoader: (loader: () => Promise<unknown>) => () => loader(),
}));

jest.mock('./hooks/useChartConfig', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const theme = {
    bgColor: 'transparent',
    textSubduedColor: '#666666',
    lineColor: '#00aa00',
    topColor: 'transparent',
    bottomColor: 'transparent',
  };
  const baselineOptions = {};

  return {
    useChartConfig: ({
      data,
      secondaryLineData,
      seriesType,
      lineType,
      priceScalePosition,
      priceScaleMargins,
      priceScaleLabelAlign,
      showHorzGridLines,
      horzLineColor,
      horzLineStyle,
      histogramOptions,
      referenceLine,
      priceZone,
      priceFormatter,
      showLastValue,
      showLastValuePriceLine,
      lastValueLabelColor,
    }: {
      data: IMarketTokenChart;
      secondaryLineData?: IMarketTokenChart;
      seriesType?: 'area' | 'baseline' | 'dotted-area' | 'histogram';
      lineType?: 'simple' | 'steps' | 'curved';
      priceScalePosition?: 'left' | 'right';
      priceScaleMargins?: { top: number; bottom: number };
      priceScaleLabelAlign?: 'left' | 'right';
      showHorzGridLines?: boolean;
      horzLineColor?: string;
      horzLineStyle?: number;
      histogramOptions?: {
        positiveColor: string;
        negativeColor: string;
        base?: number;
        barWidthRatio?: number;
        maxBarWidth?: number;
      };
      referenceLine?: ILightweightChartReferenceLine;
      priceZone?: ILightweightChartPriceZone;
      priceFormatter?: (price: number) => string;
      showLastValue?: boolean;
      showLastValuePriceLine?: boolean;
      lastValueLabelColor?: string;
    }) => {
      // Mirrors the real hook: each source array is mapped on its own, so
      // replacing only the overlay leaves the primary data referentially stable.
      const chartData = React.useMemo(
        () =>
          data.map(([time, value]) => ({
            time,
            value,
            ...(seriesType === 'histogram'
              ? {
                  color:
                    value >= (histogramOptions?.base ?? 0)
                      ? histogramOptions?.positiveColor
                      : histogramOptions?.negativeColor,
                }
              : {}),
          })),
        [data, histogramOptions, seriesType],
      );
      const chartSecondaryLineData = React.useMemo(
        () => secondaryLineData?.map(([time, value]) => ({ time, value })),
        [secondaryLineData],
      );
      return React.useMemo(
        () => ({
          theme,
          data: chartData,
          secondaryLineData: chartSecondaryLineData,
          lineWidth: 2,
          showPriceScale: true,
          showHorzGridLines: !!showHorzGridLines,
          horzLineColor,
          horzLineStyle,
          seriesType: seriesType ?? 'area',
          lineType,
          priceScalePosition: priceScalePosition ?? 'right',
          priceScaleMargins,
          priceScaleLabelAlign,
          baselineOptions,
          histogramOptions,
          referenceLine,
          priceZone,
          priceFormatter,
          showLastValue,
          showLastValuePriceLine,
          lastValueLabelColor,
          showTimeScale: true,
        }),
        [
          chartData,
          chartSecondaryLineData,
          histogramOptions,
          horzLineColor,
          horzLineStyle,
          lastValueLabelColor,
          lineType,
          priceScalePosition,
          priceScaleMargins,
          priceScaleLabelAlign,
          referenceLine,
          priceZone,
          priceFormatter,
          seriesType,
          showHorzGridLines,
          showLastValue,
          showLastValuePriceLine,
        ],
      );
    },
  };
});

jest.mock('./LightweightChartPulseDot', () => ({
  LightweightChartPulseDot: ({ x, y }: { x: number; y: number }) => (
    <div data-testid="chart-pulse-dot" data-x={x} data-y={y} />
  ),
}));

jest.mock(
  'lightweight-charts',
  () => ({
    AreaSeries: 'AreaSeries',
    BaselineSeries: 'BaselineSeries',
    LineSeries: 'LineSeries',
    LineStyle: {
      Solid: 0,
      Dotted: 1,
      Dashed: 2,
      LargeDashed: 3,
      SparseDotted: 4,
    },
    LineType: { Simple: 0, WithSteps: 1 },
    TrackingModeExitMode: { OnTouchEnd: 0 },
    createChart: jest.fn(),
  }),
  { virtual: true },
);

describe('LightweightChart', () => {
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  const originalCancelAnimationFrame = globalThis.cancelAnimationFrame;
  const originalResizeObserver = globalThis.ResizeObserver;

  let animationFrameCallbacks: Map<number, FrameRequestCallback>;
  let nextAnimationFrameId: number;
  let resizeObserverCallback: ResizeObserverCallback | undefined;
  let resizeObserverTarget: Element | undefined;

  beforeEach(() => {
    animationFrameCallbacks = new Map();
    nextAnimationFrameId = 1;
    resizeObserverCallback = undefined;
    resizeObserverTarget = undefined;
    globalThis.requestAnimationFrame = jest.fn((callback) => {
      const id = nextAnimationFrameId;
      nextAnimationFrameId += 1;
      animationFrameCallbacks.set(id, callback);
      return id;
    });
    globalThis.cancelAnimationFrame = jest.fn((id) => {
      if (id !== null && id !== undefined) {
        animationFrameCallbacks.delete(id);
      }
    });
    globalThis.ResizeObserver = class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        resizeObserverCallback = callback;
      }

      observe(target: Element) {
        resizeObserverTarget = target;
      }

      unobserve() {}

      disconnect() {}
    };
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    globalThis.cancelAnimationFrame = originalCancelAnimationFrame;
    globalThis.ResizeObserver = originalResizeObserver;
    jest.resetAllMocks();
  });

  function flushAnimationFrames() {
    const pendingCallbacks = [...animationFrameCallbacks.entries()];
    animationFrameCallbacks.clear();
    pendingCallbacks.forEach(([id, callback]) => callback(id));
  }

  it('reports a single scrub from the chart surface until release, cancellation or unmount', () => {
    const onScrubChange = jest.fn();
    const view = render(
      <LightweightChart
        data={[
          [1, 10],
          [2, 20],
        ]}
        height={240}
        onScrubChange={onScrubChange}
      />,
    );
    const surface = view.container.firstElementChild!.firstElementChild!;
    const pointer = (type: string, pointerId = 1) =>
      Object.assign(new MouseEvent(type, { bubbles: true, button: 0 }), {
        isPrimary: pointerId === 1,
        pointerId,
      });
    fireEvent(surface, pointer('pointerdown'));
    fireEvent(document.body, pointer('pointerup', 2));
    fireEvent(surface, pointer('pointerdown'));
    expect(onScrubChange.mock.calls).toEqual([[true]]);
    fireEvent(document.body, pointer('pointerup'));
    fireEvent(surface, pointer('pointerdown'));
    fireEvent(document.body, pointer('pointercancel'));
    fireEvent(surface, pointer('pointerdown'));
    fireEvent(surface, pointer('pointerleave'));
    fireEvent(surface, pointer('pointerdown'));
    view.unmount();
    expect(onScrubChange.mock.calls).toEqual([
      [true],
      [false],
      [true],
      [false],
      [true],
      [false],
      [true],
      [false],
    ]);
  });

  it('normalizes alpha hex colors for the chart runtime', () => {
    expect(getChartColorWithAlpha('#008f4acf', 0.82)).toBe(
      'rgba(0, 143, 74, 0.6656)',
    );
    expect(getChartColorWithAlpha('#db0007b7', 0.82)).toBe(
      'rgba(219, 0, 7, 0.5885)',
    );
    expect(getChartColorWithAlpha('#0f08', 0.5)).toBe(
      'rgba(0, 255, 0, 0.2667)',
    );
    expect(getChartColorWithAlpha('#0000001f', 1)).toBe(
      'rgba(0, 0, 0, 0.1216)',
    );
    expect(getChartColorWithAlpha('#ffffff22', 1)).toBe(
      'rgba(255, 255, 255, 0.1333)',
    );
  });

  it('right-aligns signed axis labels and preserves their coordinates after refresh and resize', async () => {
    const priceFormat: PriceFormatCustom = {
      type: 'custom',
      minMove: 0.0001,
      formatter: (value) => `${value.toFixed(4)}%`,
    };
    const series = {
      setData: jest.fn(),
      priceToCoordinate: (value: number) => 100 - value * 1000,
      attachPrimitive: jest.fn<void, [ISeriesPrimitive]>(),
      options: () => ({ priceFormat }),
      applyOptions: jest.fn(
        (options: { priceFormat?: Partial<PriceFormatCustom> }) =>
          Object.assign(priceFormat, options.priceFormat),
      ),
    };
    const axisOptions = jest.fn();
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn(),
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: () => timeScale,
      priceScale: () => ({ applyOptions: axisOptions }),
      options: () => ({ layout: { fontSize: 11, fontFamily: 'sans-serif' } }),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);
    const { rerender } = render(
      <LightweightChart
        data={[
          [1, -0.05],
          [2, 0.05],
        ]}
        height={214}
        priceScaleLabelAlign="right"
        preserveChartInstanceOnDataChange
      />,
    );
    await waitFor(() =>
      expect(series.attachPrimitive).toHaveBeenCalledTimes(1),
    );
    expect(axisOptions).toHaveBeenCalledWith({ textColor: 'transparent' });
    const primitive = series.attachPrimitive.mock.calls[0][0];
    primitive.attached?.({
      series,
      chart,
      requestUpdate: jest.fn(),
    } as unknown as SeriesAttachedParameter);
    const context = {
      save: jest.fn(),
      restore: jest.fn(),
      fillText: jest.fn(),
      font: '',
      fillStyle: '',
      textAlign: '',
      textBaseline: '',
    };
    let axisWidth = 60;
    const target = {
      useMediaCoordinateSpace: (
        draw: (scope: {
          context: typeof context;
          mediaSize: { width: number; height: number };
        }) => void,
      ) => draw({ context, mediaSize: { width: axisWidth, height: 214 } }),
    } as unknown as Parameters<IPrimitivePaneRenderer['draw']>[0];
    const renderer = primitive.priceAxisPaneViews?.()[0].renderer();
    expect(
      priceFormat.tickmarksFormatter?.(
        [-0.05, 0, 0.05].map((value) => value as BarPrice),
      ),
    ).toEqual(['-0.0500%', '0.0000%', '0.0500%']);
    renderer?.draw(target);
    expect(context.textAlign).toBe('right');
    expect(context.fillText.mock.calls).toEqual([
      ['-0.0500%', 58, 150],
      ['0.0000%', 58, 100],
      ['0.0500%', 58, 50],
    ]);
    rerender(
      <LightweightChart
        data={[
          [1, -0.02],
          [2, 0.02],
        ]}
        height={214}
        priceScaleLabelAlign="right"
        preserveChartInstanceOnDataChange
      />,
    );
    await waitFor(() =>
      expect(series.setData).toHaveBeenLastCalledWith([
        { time: 1, value: -0.02 },
        { time: 2, value: 0.02 },
      ]),
    );
    context.fillText.mockClear();
    axisWidth = 80;
    priceFormat.tickmarksFormatter?.(
      [-0.02, 0.02].map((value) => value as BarPrice),
    );
    renderer?.draw(target);
    expect(context.fillText.mock.calls).toEqual([
      ['-0.0200%', 78, 120],
      ['0.0200%', 78, 80],
    ]);
  });

  it('uses the native step mode for baseline series', async () => {
    const createPriceLine = jest.fn();
    const series = {
      createPriceLine,
      setData: jest.fn(),
      priceToCoordinate: jest.fn(),
    };
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn(),
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    render(
      <LightweightChart
        data={[
          [1, 10],
          [2, 20],
        ]}
        height={240}
        seriesType="baseline"
        lineType="steps"
        priceScalePosition="left"
        showHorzGridLines
        horzLineColor="#123456"
        horzLineStyle={1}
        referenceLine={{
          price: 0,
          color: '#555555',
          lineWidth: 1,
          lineStyle: 'dashed',
          axisLabelVisible: false,
        }}
      />,
    );

    await waitFor(() => expect(chart.addSeries).toHaveBeenCalledTimes(1));
    expect(chart.addSeries).toHaveBeenCalledWith(
      'BaselineSeries',
      expect.objectContaining({ lineType: 1, priceScaleId: 'left' }),
    );
    expect(createPriceLine).toHaveBeenCalledWith({
      price: 0,
      color: '#555555',
      lineWidth: 1,
      lineStyle: 2,
      lineVisible: true,
      axisLabelVisible: false,
      title: '',
      axisLabelColor: '',
      axisLabelTextColor: '',
    });
    expect(createChart).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({
        grid: {
          vertLines: { visible: false },
          horzLines: {
            visible: true,
            color: '#123456',
            style: 1,
          },
        },
      }),
    );
  });

  it('keeps the last-value label without its price line and tags the reference line', async () => {
    const createPriceLine = jest.fn();
    const series = {
      applyOptions: jest.fn(),
      createPriceLine,
      setData: jest.fn(),
      priceToCoordinate: jest.fn(),
    };
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn(),
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    render(
      <LightweightChart
        data={[
          [1, 10],
          [2, 20],
        ]}
        height={240}
        seriesType="dotted-area"
        showLastValue
        showLastValuePriceLine={false}
        lastValueLabelColor="#00ff00"
        referenceLine={{
          price: 5,
          color: '#555555',
          lineStyle: 'dashed',
          axisLabelVisible: true,
          title: 'Prev close',
          axisLabelColor: '#777777',
          includeInAutoscale: true,
        }}
      />,
    );

    await waitFor(() => expect(chart.addCustomSeries).toHaveBeenCalledTimes(1));
    expect(chart.addCustomSeries).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lastValueVisible: true,
        priceLineVisible: false,
        priceLineColor: '#00ff00',
      }),
    );
    expect(createPriceLine).toHaveBeenCalledWith({
      price: 5,
      color: '#555555',
      lineWidth: 1,
      lineStyle: 2,
      lineVisible: true,
      axisLabelVisible: true,
      title: 'Prev close',
      axisLabelColor: '#777777',
      axisLabelTextColor: '',
    });

    const autoscaleOptions = series.applyOptions.mock.calls
      .map(([options]) => options as { autoscaleInfoProvider?: unknown })
      .find((options) => options.autoscaleInfoProvider);
    const autoscaleInfoProvider = autoscaleOptions?.autoscaleInfoProvider as
      | ((
          base: () => {
            priceRange: { minValue: number; maxValue: number };
          } | null,
        ) => { priceRange: { minValue: number; maxValue: number } } | null)
      | undefined;
    expect(autoscaleInfoProvider).toEqual(expect.any(Function));
    expect(
      autoscaleInfoProvider?.(() => ({
        priceRange: { minValue: 10, maxValue: 20 },
      })),
    ).toEqual({ priceRange: { minValue: 5, maxValue: 20 } });
    expect(
      autoscaleInfoProvider?.(() => ({
        priceRange: { minValue: 1, maxValue: 3 },
      })),
    ).toEqual({ priceRange: { minValue: 1, maxValue: 5 } });
    expect(autoscaleInfoProvider?.(() => null)).toBeNull();
  });

  it('uses the same price zone on the dimmed area and the solid hover curve', async () => {
    const series = {
      applyOptions: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate: jest.fn(),
    };
    const chart = {
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: () => ({
        fitContent: jest.fn(),
        subscribeVisibleTimeRangeChange: jest.fn(),
        timeToCoordinate: jest.fn(),
      }),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);
    const data: IMarketTokenChart = [
      [1, 10],
      [2, 20],
    ];
    const priceZone = { price: 15, side: 'below', color: '#888888' } as const;
    render(
      <LightweightChart
        data={data}
        height={240}
        seriesType="dotted-area"
        lineType="curved"
        secondaryLineData={data}
        priceZone={priceZone}
      />,
    );
    await waitFor(() => expect(chart.addCustomSeries).toHaveBeenCalledTimes(2));
    for (const n of [1, 2]) {
      expect(chart.addCustomSeries).toHaveBeenNthCalledWith(
        n,
        expect.anything(),
        expect.objectContaining({ priceZone }),
      );
    }
  });

  it('updates and removes protection without replacing the chart or resetting the range', async () => {
    const priceLine = { applyOptions: jest.fn() };
    const series = {
      setData: jest.fn(),
      applyOptions: jest.fn(),
      attachPrimitive: jest.fn(),
      detachPrimitive: jest.fn(),
      createPriceLine: jest.fn(() => priceLine),
      removePriceLine: jest.fn(),
    };
    const overlay = { setData: jest.fn(), applyOptions: jest.fn() };
    const scale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
    };
    const chart = {
      addCustomSeries: jest
        .fn()
        .mockReturnValueOnce(series)
        .mockReturnValueOnce(overlay),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: () => scale,
      options: () => ({ layout: { fontSize: 11, fontFamily: 'sans-serif' } }),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);
    const data: IMarketTokenChart = [
      [1, 10],
      [2, 20],
    ];
    const plot = (price?: number) => (
      <LightweightChart
        data={data}
        monospaceAxis
        height={240}
        seriesType="dotted-area"
        lineType="curved"
        secondaryLineData={data}
        lastValueLabelColor={
          price !== undefined && price > 20 ? '#888' : '#080'
        }
        priceFormatter={(value) => (value === price ? 'limit' : String(value))}
        referenceLine={
          price === undefined
            ? undefined
            : {
                price,
                color: '#888',
                includeInAutoscale: true,
                hoverZone: {
                  side: 'below',
                  label: 'No fills',
                  labelColor: '#555',
                },
              }
        }
        priceZone={
          price === undefined
            ? undefined
            : { price, color: '#888', side: 'below' }
        }
      />
    );
    const { rerender } = render(plot(12));
    await waitFor(() =>
      expect(series.createPriceLine).toHaveBeenCalledTimes(1),
    );
    expect(
      jest.mocked(createChart).mock.calls[0][1]?.layout?.fontFamily,
    ).toContain('monospace');
    const options = chart.addCustomSeries.mock.calls[0][1] as {
      priceFormat: { formatter: (n: number) => string };
    };
    rerender(plot(21));
    expect(priceLine.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ price: 21 }),
    );
    expect(series.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ priceLineColor: '#888' }),
    );
    expect(options.priceFormat.formatter(21)).toBe('limit');
    expect(options.priceFormat.formatter(12)).toBe('12');
    for (const target of [series, overlay]) {
      expect(target.applyOptions).toHaveBeenCalledWith(
        expect.objectContaining({
          priceZone: expect.objectContaining({ price: 21 }),
        }),
      );
    }
    rerender(plot());
    expect(series.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ priceLineColor: '#080' }),
    );
    expect(series.removePriceLine).toHaveBeenCalledWith(priceLine);
    expect(series.detachPrimitive).toHaveBeenCalledTimes(2);
    expect(overlay.applyOptions).toHaveBeenCalledWith(
      expect.objectContaining({ priceZoneEnabled: false }),
    );
    rerender(plot(14));
    await act(async () => {
      await Promise.resolve();
    });
    expect(series.createPriceLine).toHaveBeenCalledTimes(2);
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.remove).not.toHaveBeenCalled();
    expect(scale.fitContent).toHaveBeenCalledTimes(1);
  });

  it('moves the price scale margins without replacing the chart', async () => {
    const series = {
      setData: jest.fn(),
      applyOptions: jest.fn(),
      attachPrimitive: jest.fn(),
    };
    const applyScaleOptions = jest.fn();
    const chart = {
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      priceScale: () => ({ applyOptions: applyScaleOptions }),
      timeScale: () => ({
        fitContent: jest.fn(),
        subscribeVisibleTimeRangeChange: jest.fn(),
      }),
      options: () => ({ layout: { fontSize: 11, fontFamily: 'sans-serif' } }),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);
    const data: IMarketTokenChart = [
      [1, 10],
      [2, 20],
    ];
    const plot = (margin: number) => (
      <LightweightChart
        data={data}
        height={240}
        seriesType="dotted-area"
        priceScaleMargins={{ top: margin, bottom: margin }}
      />
    );
    const { rerender } = render(plot(0.1));
    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));
    rerender(plot(0.3));
    await act(async () => {
      await Promise.resolve();
    });
    expect(applyScaleOptions).toHaveBeenCalledWith({
      scaleMargins: { top: 0.3, bottom: 0.3 },
    });
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.remove).not.toHaveBeenCalled();
  });

  it('renders signed histogram points with the configured colors', async () => {
    const series = {
      applyOptions: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate: jest.fn(),
    };
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn(),
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    render(
      <LightweightChart
        data={[
          [1, 2],
          [2, -3],
        ]}
        height={240}
        seriesType="histogram"
        histogramOptions={{
          positiveColor: '#00aa00',
          negativeColor: '#ee0000',
          base: 0,
          barWidthRatio: 0.5,
          maxBarWidth: 24,
        }}
      />,
    );

    await waitFor(() => expect(chart.addCustomSeries).toHaveBeenCalledTimes(1));
    expect(chart.addSeries).not.toHaveBeenCalled();
    expect(chart.addCustomSeries).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultOptions: expect.any(Function),
        priceValueBuilder: expect.any(Function),
      }),
      expect.objectContaining({
        base: 0,
        barWidthRatio: 0.5,
        maxBarWidth: 24,
        color: '#00aa00',
        lastValueVisible: false,
        priceLineVisible: false,
      }),
    );
    expect(series.applyOptions).toHaveBeenCalledWith({
      priceScaleId: 'right',
    });
    expect(series.setData).toHaveBeenCalledWith([
      { time: 1, value: 2, color: '#00aa00' },
      { time: 2, value: -3, color: '#ee0000' },
    ]);
  });

  it('applies the last-value label options to histogram series', async () => {
    const series = {
      applyOptions: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate: jest.fn(),
    };
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn(),
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    render(
      <LightweightChart
        data={[
          [1, 2],
          [2, -3],
        ]}
        height={240}
        seriesType="histogram"
        showLastValue
        showLastValuePriceLine={false}
        lastValueLabelColor="#123456"
      />,
    );

    await waitFor(() => expect(chart.addCustomSeries).toHaveBeenCalledTimes(1));
    expect(chart.addCustomSeries).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        lastValueVisible: true,
        priceLineVisible: false,
        priceLineColor: '#123456',
      }),
    );
  });

  it('draws narrow histogram columns and leaves exact-zero buckets empty', () => {
    const paneView = createHistogramSeriesPaneView();
    const fillStyles: string[] = [];
    const context = {
      fillStyle: '',
      fillRect: jest.fn(),
      beginPath: jest.fn(),
      roundRect: jest.fn(),
      fill: jest.fn(),
    };
    context.fillRect.mockImplementation(() => {
      fillStyles.push(context.fillStyle);
    });
    const fillRect = context.fillRect;
    const rendererData: PaneRendererCustomData<Time, IHistogramData> = {
      bars: [
        {
          x: 10,
          time: 0,
          originalData: { time: 1 as Time, value: 0 },
          barColor: '#00aa00',
        },
        {
          x: 30,
          time: 1,
          originalData: { time: 2 as Time, value: 2 },
          barColor: '#00aa00',
        },
        {
          x: 50,
          time: 2,
          originalData: { time: 3 as Time, value: -3 },
          barColor: '#ee0000',
        },
      ],
      barSpacing: 20,
      visibleRange: { from: 0, to: 3 },
      conflationFactor: 1,
    };
    paneView.update(rendererData, {
      ...paneView.defaultOptions(),
      base: 0,
      barWidthRatio: 0.5,
      maxBarWidth: 24,
    });

    const renderer = paneView.renderer();
    type IDrawTarget = Parameters<typeof renderer.draw>[0];
    type IPriceConverter = Parameters<typeof renderer.draw>[1];
    const target = {
      useBitmapCoordinateSpace: (
        draw: (scope: {
          context: { fillStyle: string; fillRect: typeof fillRect };
          horizontalPixelRatio: number;
          verticalPixelRatio: number;
        }) => void,
      ) =>
        draw({
          context,
          horizontalPixelRatio: 1,
          verticalPixelRatio: 1,
        }),
    } as unknown as IDrawTarget;
    const priceConverter = ((value: number) =>
      100 - value * 10) as IPriceConverter;

    renderer.draw(target, priceConverter, false);

    expect(fillRect).toHaveBeenCalledTimes(2);
    expect(fillRect).toHaveBeenNthCalledWith(1, 25, 80, 10, 20);
    expect(fillRect).toHaveBeenNthCalledWith(2, 45, 100, 10, 30);
    expect(fillStyles).toEqual(['#00aa00', '#ee0000']);

    paneView.update(rendererData, {
      ...paneView.defaultOptions(),
      barWidthRatio: 0.5,
      borderRadius: 2,
    });
    renderer.draw(target, priceConverter, false);
    expect(context.roundRect).toHaveBeenNthCalledWith(
      1,
      25,
      80,
      10,
      20,
      [2, 2, 0, 0],
    );
    expect(context.roundRect).toHaveBeenNthCalledWith(
      2,
      45,
      100,
      10,
      30,
      [0, 0, 2, 2],
    );
    expect(context.fill).toHaveBeenCalledTimes(2);
    expect(fillRect).toHaveBeenCalledTimes(2);

    Object.defineProperty(context, 'roundRect', { value: undefined });
    renderer.draw(target, priceConverter, false);
    expect(fillRect).toHaveBeenCalledTimes(4);
    expect(fillRect).toHaveBeenNthCalledWith(3, 25, 80, 10, 20);
    expect(fillRect).toHaveBeenNthCalledWith(4, 45, 100, 10, 30);
  });

  it('refits the full range after resizing without recreating the chart instance', async () => {
    const onPlotWidthChange = jest.fn();
    const series = {
      setData: jest.fn(),
      priceToCoordinate: jest.fn(),
    };
    const timeScale = {
      width: () => 518,
      subscribeSizeChange: jest.fn<
        void,
        [(width: number, height: number) => void]
      >(),
      unsubscribeSizeChange: jest.fn(),
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn(),
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    const data = [
      [1, 10],
      [2, 20],
    ] as IMarketTokenChart;
    const { rerender, unmount } = render(
      <LightweightChart
        data={data}
        height={240}
        onPlotWidthChange={onPlotWidthChange}
      />,
    );

    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));
    expect(onPlotWidthChange).toHaveBeenLastCalledWith(518);
    const [onSizeChange] = timeScale.subscribeSizeChange.mock.calls[0];
    onSizeChange(476, 28);
    expect(onPlotWidthChange).toHaveBeenLastCalledWith(476);
    rerender(
      <LightweightChart
        data={data}
        height={360}
        onPlotWidthChange={onPlotWidthChange}
      />,
    );
    expect(resizeObserverCallback).toBeDefined();
    expect(resizeObserverTarget).toBeDefined();
    timeScale.fitContent.mockClear();

    act(() => {
      resizeObserverCallback?.(
        [
          {
            contentRect: { height: 360, width: 600 },
            target: resizeObserverTarget,
          } as ResizeObserverEntry,
        ],
        {} as ResizeObserver,
      );
    });

    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.remove).not.toHaveBeenCalled();
    expect(chart.applyOptions).toHaveBeenCalledWith({
      height: 360,
      width: 600,
    });
    expect(timeScale.fitContent).toHaveBeenCalledTimes(1);
    act(() => {
      resizeObserverCallback?.(
        [
          {
            contentRect: { height: 360, width: 900 },
            target: resizeObserverTarget,
          } as ResizeObserverEntry,
        ],
        {} as ResizeObserver,
      );
    });
    expect(timeScale.fitContent).toHaveBeenCalledTimes(2);
    expect(createChart).toHaveBeenCalledTimes(1);
    expect(chart.remove).not.toHaveBeenCalled();
    unmount();
    expect(timeScale.unsubscribeSizeChange).toHaveBeenCalledWith(onSizeChange);
  });

  it.each([
    [
      'the scale margins move',
      { priceScaleMargins: { top: 0.3, bottom: 0.3 } },
    ],
    [
      'the reference line refits the scale',
      {
        referenceLine: { price: 9, color: '#999999', includeInAutoscale: true },
      },
    ],
  ])('keeps the pulse dot on the line when only %s', async (_, change) => {
    let lineY = 50;
    const series = {
      applyOptions: jest.fn(),
      attachPrimitive: jest.fn(),
      createPriceLine: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate: jest.fn(() => lineY),
    };
    const chart = {
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      priceScale: () => ({ applyOptions: jest.fn() }),
      timeScale: () => ({
        fitContent: jest.fn(),
        subscribeVisibleTimeRangeChange: jest.fn(),
        timeToCoordinate: () => 100,
      }),
      options: () => ({ layout: { fontSize: 11, fontFamily: 'sans-serif' } }),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);
    const props = {
      data: [
        [1, 10],
        [2, 20],
      ] as IMarketTokenChart,
      height: 240,
      preserveChartInstanceOnDataChange: true,
      priceScaleMargins: { top: 0.1, bottom: 0.1 },
      pulseLastPoint: true,
      seriesType: 'dotted-area' as const,
    };
    const dotY = () =>
      screen.getByTestId('chart-pulse-dot').getAttribute('data-y');
    const { rerender } = render(<LightweightChart {...props} />);
    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));
    act(() => flushAnimationFrames());
    expect(dotY()).toBe('50');

    lineY = 80;
    rerender(<LightweightChart {...props} {...change} />);
    act(() => flushAnimationFrames());
    expect(dotY()).toBe('80');
    expect(createChart).toHaveBeenCalledTimes(1);
  });

  it('keeps the pulse dot hidden until updated data finishes layout', async () => {
    let visibleTimeRangeListener: (() => void) | undefined;
    const timeToCoordinate = jest.fn(() => 100);
    const priceToCoordinate = jest.fn(() => 50);
    const series = {
      attachPrimitive: jest.fn(),
      detachPrimitive: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate,
    };
    const timeScale = {
      fitContent: jest.fn(() => visibleTimeRangeListener?.()),
      subscribeVisibleTimeRangeChange: jest.fn((listener: () => void) => {
        visibleTimeRangeListener = listener;
      }),
      timeToCoordinate,
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    const initialData = [
      [1, 10],
      [2, 20],
    ] as IMarketTokenChart;
    const updatedData = [
      [1, 10],
      [2, 20],
      [3, 30],
    ] as IMarketTokenChart;
    const { rerender } = render(
      <LightweightChart
        data={initialData}
        height={240}
        preserveChartInstanceOnDataChange
        pulseLastPoint
      />,
    );

    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));
    expect(timeToCoordinate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('chart-pulse-dot')).toBeNull();

    act(() => {
      flushAnimationFrames();
    });
    expect(timeToCoordinate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('chart-pulse-dot').getAttribute('data-x')).toBe(
      '100',
    );

    rerender(
      <LightweightChart
        data={updatedData}
        height={240}
        preserveChartInstanceOnDataChange
        pulseLastPoint
      />,
    );

    expect(series.setData).toHaveBeenCalledTimes(2);
    expect(timeToCoordinate).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('chart-pulse-dot')).toBeNull();

    act(() => {
      flushAnimationFrames();
    });
    expect(timeToCoordinate).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('chart-pulse-dot').getAttribute('data-y')).toBe(
      '50',
    );
  });

  it('returns a reopened pulse to the tail instead of a stale hover point', async () => {
    let crosshairListener: ((param: unknown) => void) | undefined;
    const series = {
      attachPrimitive: jest.fn(),
      detachPrimitive: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate: jest.fn((price: number) => price),
    };
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn((time: number) => time * 10),
    };
    const chart = {
      addSeries: jest.fn(() => series),
      addCustomSeries: jest.fn(() => series),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn((listener: (param: unknown) => void) => {
        crosshairListener ??= listener;
      }),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);
    const data = [
      [1, 10],
      [2, 20],
    ] as IMarketTokenChart;
    const { rerender } = render(
      <LightweightChart data={data} height={240} pulseLastPoint />,
    );
    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));
    act(() => {
      flushAnimationFrames();
    });
    const pulseX = () =>
      screen.getByTestId('chart-pulse-dot').getAttribute('data-x');
    expect(pulseX()).toBe('20');

    act(() => {
      crosshairListener?.({
        time: 1,
        point: { x: 10, y: 10 },
        seriesData: new Map([[series, { value: 10 }]]),
      });
    });
    expect(pulseX()).toBe('10');

    // The market closes and reopens while the pointer stays still.
    rerender(<LightweightChart data={data} height={240} />);
    expect(screen.queryByTestId('chart-pulse-dot')).toBeNull();
    rerender(<LightweightChart data={data} height={240} pulseLastPoint />);
    expect(pulseX()).toBe('20');
  });

  async function renderCrosshairChart(
    secondaryLineData: [number, number | null][],
    {
      pulseLastPoint = true,
      secondaryLineBlankSlots = true,
      clearHoverWhenPrimaryMissing = false,
      referenceLine,
    }: {
      pulseLastPoint?: boolean;
      secondaryLineBlankSlots?: boolean;
      clearHoverWhenPrimaryMissing?: boolean;
      referenceLine?: ILightweightChartReferenceLine;
    } = {},
  ) {
    const crosshairListeners: ((param: unknown) => void)[] = [];
    // Each series is its own mock, so an event keyed by the overlay finds
    // nothing under the primary series.
    const createSeries = () => ({
      attachPrimitive: jest.fn<void, [ISeriesPrimitive]>(),
      detachPrimitive: jest.fn(),
      createPriceLine: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate: jest.fn((price: number) => price),
    });
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn((time: number) => time * 10),
    };
    const chart = {
      addSeries: jest.fn(createSeries),
      addCustomSeries: jest.fn(createSeries),
      options: () => ({ layout: { fontSize: 11, fontFamily: 'sans-serif' } }),
      applyOptions: jest.fn<
        void,
        [
          {
            crosshair?: { vertLine?: { visible?: boolean } };
          },
        ]
      >(),
      remove: jest.fn(),
      clearCrosshairPosition: jest.fn(),
      subscribeCrosshairMove: jest.fn((listener: (param: unknown) => void) => {
        crosshairListeners.push(listener);
      }),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);
    const onHover = jest.fn();
    render(
      <LightweightChart
        data={
          [
            [1, 10],
            [2, 20],
          ] as IMarketTokenChart
        }
        secondaryLineData={secondaryLineData}
        secondaryLineBlankSlots={secondaryLineBlankSlots}
        clearHoverWhenPrimaryMissing={clearHoverWhenPrimaryMissing}
        referenceLine={referenceLine}
        height={240}
        pulseLastPoint={pulseLastPoint}
        onHover={onHover}
      />,
    );
    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));
    const [series, overlaySeries] = chart.addSeries.mock.results.map(
      (result) => result.value as ReturnType<typeof createSeries>,
    );
    act(() => {
      flushAnimationFrames();
    });
    const move = (param: unknown) =>
      act(() => {
        crosshairListeners.forEach((listener) => listener(param));
      });
    // The built-in guide's visibility as last applied, undefined if never set.
    const defaultGuideVisible = () =>
      chart.applyOptions.mock.calls
        .map(([options]) => options.crosshair?.vertLine?.visible)
        .filter((visible) => visible !== undefined)
        .at(-1);
    const pulseGuideDraws = () => {
      const primitive = series.attachPrimitive.mock.calls[0]?.[0];
      const useMediaCoordinateSpace = jest.fn();
      primitive
        ?.paneViews?.()[0]
        ?.renderer()
        ?.draw({
          useMediaCoordinateSpace,
        } as unknown as Parameters<IPrimitivePaneRenderer['draw']>[0]);
      return useMediaCoordinateSpace.mock.calls.length > 0;
    };
    return {
      chart,
      series,
      overlaySeries,
      onHover,
      move,
      defaultGuideVisible,
      pulseGuideDraws,
    };
  }

  function createLabelCanvas(primitive: ISeriesPrimitive, width: number) {
    const context = {
      save: jest.fn(),
      restore: jest.fn(),
      beginPath: jest.fn(),
      roundRect: jest.fn(),
      fill: jest.fn(),
      fillRect: jest.fn(),
      measureText: (text: string) => ({ width: text.length * 6 }),
      fillText: jest.fn(),
    };
    const scope = { context, mediaSize: { width, height: 240 } };
    const view = primitive.paneViews?.()[0];
    const draw = () => {
      context.fillText.mockClear();
      view?.renderer()?.draw({
        useMediaCoordinateSpace: (renderPane: (args: typeof scope) => void) =>
          renderPane(scope),
      } as unknown as Parameters<IPrimitivePaneRenderer['draw']>[0]);
    };
    return { context, draw, mediaSize: scope.mediaSize };
  }

  it.each([20, 80])(
    'does not move disjoint labels when the series ends early at y=%i',
    async (line) => {
      const { chart, series, move } = await renderCrosshairChart([], {
        pulseLastPoint: false,
        referenceLine: {
          price: 15,
          color: '#888',
          inlineLabel: {
            text: 'Rate protection',
            color: '#666',
            backgroundColor: '#eee',
          },
          hoverZone: { side: 'above', label: 'No fills', labelColor: '#666' },
        },
      });
      series.priceToCoordinate.mockReturnValue(line);
      chart
        .timeScale()
        .timeToCoordinate.mockImplementation((time) => (time - 1) * 100);
      const { context, draw } = createLabelCanvas(
        series.attachPrimitive.mock.calls[0][0],
        320,
      );
      move({
        time: 1,
        point: { x: 45, y: 10 },
        seriesData: new Map([[series, { value: 10 }]]),
      });
      draw();
      expect(context.fillText).toHaveBeenCalledWith(
        'Rate protection',
        109,
        line,
      );
      expect(context.fillText).toHaveBeenCalledWith('No fills', 94, line - 17);
    },
  );

  it('keeps the inline label visible and clear of the tooltip on both sides of the line', async () => {
    const { chart, series, move, onHover } = await renderCrosshairChart([], {
      pulseLastPoint: false,
      referenceLine: {
        price: 15,
        color: '#888',
        inlineLabel: {
          text: 'Rate protection',
          color: '#666',
          backgroundColor: '#eee',
        },
        hoverZone: { side: 'below', label: 'No fills', labelColor: '#666' },
      },
    });
    series.priceToCoordinate.mockImplementation((price) => 250 - price * 10);
    chart
      .timeScale()
      .timeToCoordinate.mockImplementation((time) => (time - 1) * 310);
    const primitive = series.attachPrimitive.mock.calls[0][0];
    const {
      context,
      draw: paint,
      mediaSize,
    } = createLabelCanvas(primitive, 320);
    const draw = (lineY = 100) => {
      paint();
      expect(context.fillText).toHaveBeenCalledWith(
        'Rate protection',
        expect.any(Number),
        lineY,
      );
    };
    draw();
    for (const y of [99, 100, 101]) {
      move({
        time: 1,
        point: { x: 45, y },
        seriesData: new Map([[series, { value: 10 }]]),
      });
      draw();
      expect(context.fillText).toHaveBeenCalledTimes(y > 100 ? 2 : 1);
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({
          zoneLabels: [
            { top: 91, bottom: 109, left: 6, right: 108 },
            ...(y > 100
              ? [{ top: 106, bottom: 117, left: 256, right: 304 }]
              : []),
          ],
        }),
      );
    }
    // A resize can leave both labels in the same column.
    mediaSize.width = 148;
    series.priceToCoordinate.mockImplementation((price) => 270 - price * 10);
    primitive.updateAllViews?.();
    move({
      time: 1,
      point: { x: 45, y: 140 },
      seriesData: new Map([[series, { value: 10 }]]),
    });
    draw(120);
    expect(context.fillText).toHaveBeenCalledWith('No fills', 142, 135);
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({
        x: 45,
        y: 140,
        zoneLabels: [
          { top: 111, bottom: 129, left: 6, right: 108 },
          { top: 135, bottom: 146, left: 94, right: 142 },
        ],
      }),
    );
    onHover.mockClear();
    draw(120);
    expect(onHover).not.toHaveBeenCalled();
    move({ seriesData: new Map() });
    primitive.updateAllViews?.();
    draw(120);
    expect(onHover).toHaveBeenCalledTimes(1);
    expect(context.fillText).toHaveBeenCalledTimes(1);
  });

  it.each(['above', 'below'] as const)(
    'leaves room for a two-line %s warning on a narrow chart',
    async (side) => {
      const { chart, series, move, onHover } = await renderCrosshairChart([], {
        pulseLastPoint: false,
        referenceLine: {
          price: 15,
          color: '#888',
          inlineLabel: {
            text: 'Protection du taux',
            color: '#666',
            backgroundColor: '#eee',
          },
          hoverZone: {
            side,
            label:
              side === 'above'
                ? 'Pas d’exécution au-dessus de ce taux'
                : 'Pas d’exécution en dessous de ce taux',
            labelColor: '#666',
          },
        },
      });
      const above = side === 'above';
      const line = above ? 38 : 202;
      series.priceToCoordinate.mockImplementation((price) =>
        price === 15 ? line : 120,
      );
      chart
        .timeScale()
        .timeToCoordinate.mockImplementation((time) => (time - 1) * 180);
      const primitive = series.attachPrimitive.mock.calls[0][0];
      const { context, draw } = createLabelCanvas(primitive, 190);
      move({
        time: 1,
        point: { x: 45, y: above ? 20 : 220 },
        seriesData: new Map([[series, { value: 10 }]]),
      });
      draw();
      expect(context.fillText).toHaveBeenCalledTimes(3);
      expect(context.fillText).toHaveBeenCalledWith(
        'Protection du taux',
        expect.any(Number),
        above ? 50 : 190,
      );
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({
          zoneLabels: [
            expect.objectContaining(
              above ? { top: 41, bottom: 59 } : { top: 181, bottom: 199 },
            ),
            expect.objectContaining(
              above ? { top: 7, bottom: 32 } : { top: 208, bottom: 233 },
            ),
          ],
        }),
      );

      // The curve can block the full caption but leave space for two short rows.
      series.priceToCoordinate.mockImplementation((price) => {
        if (price === 15) return line;
        const y = price === 10 ? 140 : 12;
        return above ? y : 240 - y;
      });
      primitive.updateAllViews?.();
      draw();
      expect(context.fillText).toHaveBeenCalledTimes(4);
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({
          zoneLabels: [
            expect.objectContaining(
              above ? { top: 41, bottom: 73 } : { top: 167, bottom: 199 },
            ),
            expect.objectContaining(
              above ? { top: 7, bottom: 32 } : { top: 208, bottom: 233 },
            ),
          ],
        }),
      );

      // Without a free spot on the far side, keep the caption on the line.
      series.priceToCoordinate.mockImplementation((price) =>
        price === 15 ? line : line + (above ? 18 : -18),
      );
      primitive.updateAllViews?.();
      draw();
      expect(context.fillText).toHaveBeenCalledTimes(1);
      expect(context.fillText).toHaveBeenCalledWith(
        'Protection du taux',
        expect.any(Number),
        line,
      );
    },
  );

  it.each(['above', 'below'] as const)(
    'ends the %s highlight at the last point and insets the text by 6px',
    async (side) => {
      const { chart, series, move, onHover } = await renderCrosshairChart([], {
        pulseLastPoint: false,
        referenceLine: {
          price: 15,
          color: '#f60',
          axisLabelVisible: true,
          hoverZone: {
            side,
            label: 'No fills',
            labelColor: '#a40',
          },
        },
      });
      series.priceToCoordinate.mockImplementation((price) => 250 - price * 10);
      const scale = chart.timeScale();
      scale.timeToCoordinate.mockImplementation((time) => time * 154.25);
      const primitive = series.attachPrimitive.mock.calls[0][0];
      const plot = () => {
        const context = {
          save: jest.fn(),
          restore: jest.fn(),
          fillRect: jest.fn<void, [number, number, number, number]>(),
          fillText: jest.fn<void, [string, number, number, number?]>(),
          textAlign: 'start',
          measureText: (text: string) => ({ width: text.length * 6 }),
        };
        const scope = { context, mediaSize: { width: 320, height: 240 } };
        primitive
          .paneViews?.()[0]
          .renderer()
          ?.draw({
            useMediaCoordinateSpace: (draw: (args: typeof scope) => void) =>
              draw(scope),
          } as unknown as Parameters<IPrimitivePaneRenderer['draw']>[0]);
        return context;
      };
      const expectHidden = () => {
        const pane = plot();
        expect(pane.fillRect).not.toHaveBeenCalled();
        expect(pane.fillText).not.toHaveBeenCalled();
      };
      expectHidden();
      const above = side === 'above';
      const hover = (y: number) =>
        move({ point: { x: 50, y }, seriesData: new Map() });
      // No historical price at this x. Only the pointer height should matter.
      hover(above ? 99 : 101);
      const pane = plot();
      expect(pane.fillRect.mock.calls).toEqual([
        [0, above ? 0 : 100, 308.5, above ? 100 : 140],
      ]);
      expect(pane.textAlign).toBe('right');
      const [label, x, y] = pane.fillText.mock.calls[0];
      expect(label).toBe('No fills');
      expect(x).toBe(308.5 - 6);
      expect(above ? y < 100 : y > 100).toBe(true);
      expect(primitive.priceAxisPaneViews?.() ?? []).toHaveLength(0);
      move({
        time: 1,
        point: { x: 150, y: above ? 99 : 101 },
        seriesData: new Map([[series, { value: 10 }]]),
      });
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({
          zoneLabels: [{ left: 254.5, right: 302.5, top: y, bottom: y + 11 }],
        }),
      );

      // The time scale can move while the pointer stays in the zone.
      scale.timeToCoordinate.mockReturnValue(280);
      const resized = plot();
      expect(resized.fillRect.mock.calls[0][2]).toBe(280);
      expect(resized.fillText.mock.calls[0][1]).toBe(280 - 6);
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({
          zoneLabels: [{ left: 226, right: 274, top: y, bottom: y + 11 }],
        }),
      );
      const moveToEdge = () =>
        move({
          time: 1,
          point: { x: 150, y: above ? 2 : 238 },
          seriesData: new Map([[series, { value: 10 }]]),
        });
      series.priceToCoordinate.mockReturnValue(above ? 10 : 230);
      moveToEdge();
      const clipped = plot();
      expect(clipped.fillRect).toHaveBeenCalled();
      expect(clipped.fillText).not.toHaveBeenCalled();
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({ zoneLabels: undefined }),
      );
      series.priceToCoordinate.mockImplementation((price) => 250 - price * 10);
      scale.timeToCoordinate.mockReturnValue(0);
      moveToEdge();
      expectHidden();
      expect(onHover).toHaveBeenLastCalledWith(
        expect.objectContaining({ zoneLabels: undefined }),
      );
      scale.timeToCoordinate.mockReturnValue(280);
      hover(100);
      expectHidden();
      hover(above ? 101 : 99);
      expectHidden();
      hover(above ? 99 : 101);
      expect(plot().fillRect).toHaveBeenCalled();
      move({ seriesData: new Map() });
      expectHidden();
    },
  );

  it('hides the crosshair guide over the blank time slots past the last price', async () => {
    const {
      chart,
      series,
      onHover,
      move,
      defaultGuideVisible,
      pulseGuideDraws,
    } = await renderCrosshairChart([
      [1, 10],
      [2, 20],
      [3, null],
      [4, null],
    ]);

    // The cursor sits on a blank slot ahead of the last price.
    move({ time: 4, point: { x: 40, y: 5 }, seriesData: new Map() });

    expect(defaultGuideVisible()).toBe(false);
    expect(pulseGuideDraws()).toBe(false);
    // The position is kept: a touch long-press reads it back as its origin.
    expect(chart.clearCrosshairPosition).not.toHaveBeenCalled();
    expect(onHover).toHaveBeenLastCalledWith({
      time: undefined,
      price: undefined,
      secondaryPrice: undefined,
      x: undefined,
      y: undefined,
    });
    // The pulse stays on the tail.
    expect(screen.getByTestId('chart-pulse-dot').getAttribute('data-x')).toBe(
      '20',
    );

    // Back over the priced series the guide returns and follows the cursor.
    move({
      time: 1,
      point: { x: 10, y: 5 },
      seriesData: new Map([[series, { value: 10 }]]),
    });
    expect(defaultGuideVisible()).toBe(false);
    expect(pulseGuideDraws()).toBe(true);
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({ time: 1, price: 10, x: 10 }),
    );
    expect(screen.getByTestId('chart-pulse-dot').getAttribute('data-x')).toBe(
      '10',
    );
  });

  it('keeps the crosshair guide on overlay values past the last price', async () => {
    const { series, overlaySeries, move, defaultGuideVisible } =
      await renderCrosshairChart([
        [1, 5],
        [2, 6],
        [3, 7],
      ]);
    expect(overlaySeries).toBeDefined();
    expect(overlaySeries).not.toBe(series);

    move({
      time: 3,
      point: { x: 30, y: 5 },
      seriesData: new Map([[overlaySeries, { value: 7 }]]),
    });

    expect(defaultGuideVisible()).toBe(true);
  });

  it('clears a previous hover when the primary value is missing and restores it on return', async () => {
    const { chart, series, overlaySeries, onHover, move, defaultGuideVisible } =
      await renderCrosshairChart(
        [
          [1, 5],
          [2, 6],
          [3, 7],
        ],
        { pulseLastPoint: false, clearHoverWhenPrimaryMissing: true },
      );
    move({
      time: 1,
      point: { x: 10, y: 5 },
      seriesData: new Map([
        [series, { value: 0 }],
        [overlaySeries, { value: 5 }],
      ]),
    });
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({ time: 1, price: 0, secondaryPrice: 5 }),
    );
    const guideBefore = defaultGuideVisible();
    move({
      time: 3,
      point: { x: 30, y: 5 },
      seriesData: new Map([[overlaySeries, { value: 7 }]]),
    });
    expect(onHover).toHaveBeenLastCalledWith({
      time: undefined,
      price: undefined,
      secondaryPrice: undefined,
      x: undefined,
      y: undefined,
    });
    expect(defaultGuideVisible()).toBe(guideBefore);
    expect(chart.clearCrosshairPosition).not.toHaveBeenCalled();
    move({
      time: 2,
      point: { x: 20, y: 5 },
      seriesData: new Map([[series, { value: 20 }]]),
    });
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({ time: 2, price: 20 }),
    );
  });

  it('leaves the guide and hover as they were on charts without blank slots', async () => {
    // The Earn APY chart: its overlay can end in gaps past the base line.
    const { chart, onHover, move, defaultGuideVisible } =
      await renderCrosshairChart(
        [
          [1, 5],
          [2, 6],
          [3, null],
        ],
        { pulseLastPoint: false, secondaryLineBlankSlots: false },
      );

    move({ time: 3, point: { x: 30, y: 5 }, seriesData: new Map() });

    expect(defaultGuideVisible()).toBeUndefined();
    expect(chart.clearCrosshairPosition).not.toHaveBeenCalled();
    expect(onHover).toHaveBeenLastCalledWith({
      time: undefined,
      price: undefined,
      secondaryPrice: undefined,
      x: undefined,
      y: undefined,
    });
  });

  it('replaces the overlay data without re-fitting the chart', async () => {
    let visibleTimeRangeListener: (() => void) | undefined;
    const timeToCoordinate = jest.fn(() => 100);
    const priceToCoordinate = jest.fn(() => 50);
    const primarySeries = {
      attachPrimitive: jest.fn(),
      detachPrimitive: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate,
    };
    const secondarySeries = {
      setData: jest.fn(),
      priceToCoordinate,
    };
    const timeScale = {
      fitContent: jest.fn(() => visibleTimeRangeListener?.()),
      subscribeVisibleTimeRangeChange: jest.fn((listener: () => void) => {
        visibleTimeRangeListener = listener;
      }),
      timeToCoordinate,
    };
    const addSeries = jest
      .fn()
      .mockReturnValueOnce(primarySeries)
      .mockReturnValue(secondarySeries);
    const chart = {
      addSeries,
      addCustomSeries: jest.fn(() => primarySeries),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn(),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    const data = [
      [1, 10],
      [2, 20],
      [3, 30],
    ] as IMarketTokenChart;
    const fullOverlay = data;
    // What a chart scrubbing its crosshair hands back: the same range, cut at
    // the hovered point.
    const cutOverlay = [
      [1, 10],
      [2, 20],
    ] as IMarketTokenChart;

    const { rerender } = render(
      <LightweightChart
        data={data}
        height={240}
        secondaryLineData={fullOverlay}
        preserveChartInstanceOnDataChange
        pulseLastPoint
      />,
    );

    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));
    act(() => {
      flushAnimationFrames();
    });
    expect(screen.getByTestId('chart-pulse-dot')).not.toBeNull();
    const fitContentCallsBeforeScrub = timeScale.fitContent.mock.calls.length;
    const primarySetDataCallsBeforeScrub =
      primarySeries.setData.mock.calls.length;

    rerender(
      <LightweightChart
        data={data}
        height={240}
        secondaryLineData={cutOverlay}
        preserveChartInstanceOnDataChange
        pulseLastPoint
      />,
    );

    expect(createChart).toHaveBeenCalledTimes(1);
    expect(secondarySeries.setData).toHaveBeenLastCalledWith([
      { time: 1, value: 10 },
      { time: 2, value: 20 },
    ]);
    // The main series and the time scale are left alone, so the pulse dot keeps
    // its anchor instead of blinking on every crosshair step.
    expect(primarySeries.setData).toHaveBeenCalledTimes(
      primarySetDataCallsBeforeScrub,
    );
    expect(timeScale.fitContent).toHaveBeenCalledTimes(
      fitContentCallsBeforeScrub,
    );
    expect(screen.getByTestId('chart-pulse-dot')).not.toBeNull();
  });

  it('does not re-emit a stale hover quote after an in-place data refresh repaints zone labels', async () => {
    const crosshairListeners: ((param: unknown) => void)[] = [];
    const primarySeries = {
      attachPrimitive: jest.fn<void, [ISeriesPrimitive]>(),
      detachPrimitive: jest.fn(),
      createPriceLine: jest.fn(),
      applyOptions: jest.fn(),
      setData: jest.fn(),
      priceToCoordinate: jest.fn((price: number) => 250 - price * 10),
    };
    const timeScale = {
      fitContent: jest.fn(),
      subscribeVisibleTimeRangeChange: jest.fn(),
      timeToCoordinate: jest.fn((time: number) => time * 150),
    };
    const chart = {
      addSeries: jest.fn(() => primarySeries),
      addCustomSeries: jest.fn(() => primarySeries),
      options: () => ({ layout: { fontSize: 11, fontFamily: 'sans-serif' } }),
      applyOptions: jest.fn(),
      remove: jest.fn(),
      subscribeCrosshairMove: jest.fn((listener: (param: unknown) => void) => {
        crosshairListeners.push(listener);
      }),
      timeScale: jest.fn(() => timeScale),
    };
    jest
      .mocked(createChart)
      .mockReturnValue(chart as unknown as ReturnType<typeof createChart>);

    const onHover = jest.fn();
    const referenceLine: ILightweightChartReferenceLine = {
      price: 15,
      color: '#f60',
      axisLabelVisible: true,
      hoverZone: {
        side: 'above',
        label: 'No fills',
        labelColor: '#a40',
      },
    };
    const initialData = [
      [1, 10],
      [2, 20],
    ] as IMarketTokenChart;

    const { rerender } = render(
      <LightweightChart
        data={initialData}
        height={240}
        preserveChartInstanceOnDataChange
        referenceLine={referenceLine}
        onHover={onHover}
      />,
    );
    await waitFor(() => expect(createChart).toHaveBeenCalledTimes(1));

    const primitive = primarySeries.attachPrimitive.mock.calls[0][0];
    const paint = () => {
      const context = {
        save: jest.fn(),
        restore: jest.fn(),
        fillRect: jest.fn(),
        fillText: jest.fn(),
        textAlign: 'start',
        measureText: (text: string) => ({ width: text.length * 6 }),
      };
      const scope = { context, mediaSize: { width: 320, height: 240 } };
      primitive
        .paneViews?.()[0]
        .renderer()
        ?.draw({
          useMediaCoordinateSpace: (draw: (args: typeof scope) => void) =>
            draw(scope),
        } as unknown as Parameters<IPrimitivePaneRenderer['draw']>[0]);
    };

    act(() => {
      crosshairListeners.forEach((listener) =>
        listener({
          time: 1,
          point: { x: 150, y: 90 },
          seriesData: new Map([[primarySeries, { value: 10 }]]),
        }),
      );
    });
    paint();
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({ time: 1, price: 10 }),
    );
    const hoverCallsBeforeRefresh = onHover.mock.calls.length;

    // Refresh data in place (new range) and shift label bounds on the next paint.
    const refreshedData = [
      [10, 12],
      [20, 22],
    ] as IMarketTokenChart;
    rerender(
      <LightweightChart
        data={refreshedData}
        height={240}
        preserveChartInstanceOnDataChange
        referenceLine={referenceLine}
        onHover={onHover}
      />,
    );
    expect(createChart).toHaveBeenCalledTimes(1);

    timeScale.timeToCoordinate.mockReturnValue(260);
    act(() => {
      paint();
    });

    // Must not re-emit the stale time=1 quote after the in-place data refresh.
    expect(onHover).toHaveBeenCalledTimes(hoverCallsBeforeRefresh);

    // A fresh crosshair move on the new dataset still updates and tracks label bounds.
    act(() => {
      crosshairListeners.forEach((listener) =>
        listener({
          time: 10,
          point: { x: 120, y: 90 },
          seriesData: new Map([[primarySeries, { value: 12 }]]),
        }),
      );
    });
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({ time: 10, price: 12 }),
    );
    timeScale.timeToCoordinate.mockReturnValue(240);
    act(() => {
      paint();
    });
    expect(onHover).toHaveBeenLastCalledWith(
      expect.objectContaining({
        time: 10,
        price: 12,
        zoneLabels: [expect.objectContaining({ right: 234 })],
      }),
    );
  });
});
