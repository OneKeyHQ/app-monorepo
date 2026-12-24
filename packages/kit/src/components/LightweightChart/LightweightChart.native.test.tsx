/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { NavigationContext } from '@react-navigation/core';
import { act, render, renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import { LightweightChart } from './LightweightChart.native';

import type { INativeChartScene } from './native/chartScene';
import type { ILightweightChartProps } from './types';
import type { createTradingViewNativeSkiaFontForText } from '../TradingView/TradingViewNative/native/chartSkiaRenderer';

const mockPictures: { readonly value: unknown }[] = [];
const mockReactions = new Set<() => void>();
type IMockGestureHandler = (event?: unknown, manager?: unknown) => void;
const mockGestureHandlers: Record<string, IMockGestureHandler> = {};
type IMockDraw = Pick<INativeChartScene, 'commands'>;
const mockDraws: IMockDraw[] = [];
const chartData: ILightweightChartProps['data'] = [
  [100, 1],
  [200, 2],
];
let mockTypeface: object | null = null;
const mockLoadData = jest.fn<Promise<object>, [string]>();
const mockLoadedFace = {};
const mockFont = {
  getTypeface: () => ({}),
  getGlyphIDs: () => [1],
  getGlyphWidths: () => [6.6],
  measureText: (text: string) => ({ width: text.length * 6 }),
};
const mockSelectFont = jest.fn<
  typeof mockFont,
  [Parameters<typeof createTradingViewNativeSkiaFontForText>[0]]
>(() => ({ ...mockFont }));
const mockResources = jest.fn(() => ({}));
const mockPan = jest.fn();
const mockCanvas = jest.fn();
const mockCancelAnimation = jest.fn();
const mockWithRepeat = jest.fn<number, unknown[]>(() => 0);
const mockWithTiming = jest.fn<number, unknown[]>(() => 0);
const mockSkiaFont = jest.fn((typeface: object | undefined) => {
  if (!typeface)
    throw new OneKeyLocalError('Value is undefined, expected an Object');
  return mockFont;
});

jest.mock('@onekeyhq/components', () => ({
  HeaderScrollGestureContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext({ excludeStartEdgeWidth: 0 }),
  Stack: ({
    children,
    onLayout,
  }: {
    children: ReactNode;
    onLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }) => {
    const React = jest.requireActual<typeof import('react')>('react');
    const onLayoutRef = React.useRef(onLayout);
    React.useEffect(() => {
      onLayoutRef.current({ nativeEvent: { layout: { width: 402 } } });
    }, []);
    return <div>{children}</div>;
  },
}));
jest.mock('react-native', () => ({
  Image: { resolveAssetSource: () => ({ uri: 'brand.ttf' }) },
  StyleSheet: {
    create: <T extends Record<string, unknown>>(styles: T) => styles,
    absoluteFill: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
  },
  View: ({
    children,
    style,
    testID,
  }: {
    children?: ReactNode;
    style?: Record<string, unknown> | Record<string, unknown>[];
    testID?: string;
  }) => {
    const mergedStyle = Array.isArray(style)
      ? Object.assign({}, ...style)
      : (style ?? {});
    return (
      <div
        data-testid={testID}
        data-direction={mergedStyle.direction as string | undefined}
      >
        {children}
      </div>
    );
  },
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  Gesture: {
    Pan: () => {
      mockPan();
      const gesture = {
        enabled: () => gesture,
        activateAfterLongPress: () => gesture,
        maxPointers: () => gesture,
        onTouchesDown: (fn: IMockGestureHandler) => {
          mockGestureHandlers.down = fn;
          return gesture;
        },
        onStart: (fn: IMockGestureHandler) => {
          mockGestureHandlers.start = fn;
          return gesture;
        },
        onUpdate: (fn: IMockGestureHandler) => {
          mockGestureHandlers.update = fn;
          return gesture;
        },
        onFinalize: (fn: IMockGestureHandler) => {
          mockGestureHandlers.end = fn;
          return gesture;
        },
      };
      return gesture;
    },
  },
}));
jest.mock('react-native-reanimated', () => {
  type IValue = { readonly value: unknown };
  let reads: Map<IValue, unknown> | undefined;
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: {
      View: ({
        children,
        testID,
      }: {
        children?: ReactNode;
        testID?: string;
      }) => <div data-testid={testID}>{children}</div>,
    },
    useAnimatedStyle: (get: () => unknown) => get(),
    useSharedValue: (initial: unknown) => {
      const ref = React.useRef(initial);
      return React.useMemo(() => {
        const node = {
          get value() {
            reads?.set(node, ref.current);
            return ref.current;
          },
          set value(next: unknown) {
            ref.current = next;
          },
        };
        return node;
      }, []);
    },
    // Track shared-value dependencies and suppress equal derived values, as the native mapper does.
    useDerivedValue: (
      get: () => unknown,
      dependencies: readonly unknown[] = [],
    ) =>
      React.useMemo(() => {
        let initialized = false;
        let cached: unknown;
        let inputs = new Map<IValue, unknown>();
        const node: IValue = {
          get value() {
            const parent = reads;
            reads = undefined;
            const changed =
              !initialized ||
              [...inputs].some(
                ([input, previous]) => !Object.is(input.value, previous),
              );
            if (changed) {
              reads = new Map<IValue, unknown>();
              cached = get();
              inputs = reads;
              initialized = true;
            }
            reads = parent;
            reads?.set(node, cached);
            return cached;
          },
        };
        return node;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- The mock forwards the caller's dependency list.
      }, dependencies),
    runOnJS: (fn: (...args: unknown[]) => void) => fn,
    useAnimatedReaction: (
      prepare: () => unknown,
      react: (value: unknown, previous: unknown) => void,
    ) => {
      const previous = React.useRef<unknown>(null);
      React.useEffect(() => {
        const run = () => {
          const next = prepare();
          react(next, previous.current);
          previous.current = next;
        };
        mockReactions.add(run);
        return () => {
          mockReactions.delete(run);
        };
      }, [prepare, react]);
    },
    cancelAnimation: (...args: unknown[]) => {
      mockCancelAnimation(...args);
    },
    withRepeat: (...args: unknown[]) => mockWithRepeat(...args),
    withTiming: (...args: unknown[]) => mockWithTiming(...args),
  };
});
jest.mock(
  '../TradingView/TradingViewNative/native/useSkiaDerivedValue',
  () => ({
    useSkiaDerivedValue: (
      get: () => unknown,
      inputs: unknown[],
      deps: unknown[],
    ) => {
      const { useDerivedValue: useTestDerivedValue } = jest.requireMock<
        typeof import('react-native-reanimated')
      >('react-native-reanimated');
      return useTestDerivedValue(get, [...inputs, ...deps]);
    },
  }),
);
jest.mock('@shopify/react-native-skia', () => ({
  Canvas: ({ children, testID }: { children: ReactNode; testID: string }) => {
    mockCanvas(testID);
    return <div data-testid={testID}>{children}</div>;
  },
  Picture: ({ picture }: { picture: { value: unknown } }) => {
    mockPictures.push(picture);
    void picture.value;
    return null;
  },
  Skia: {
    Font: (typeface: object) => mockSkiaFont(typeface),
    Data: { fromURI: (uri: string) => mockLoadData(uri) },
    Typeface: { MakeFreeTypeFaceFromData: () => mockLoadedFace },
  },
  createPicture: (draw: (canvas: object) => void) => {
    draw({});
    return {};
  },
}));
jest.mock('./native/useChartTypeface', () => ({
  useChartTypeface: () => mockTypeface,
}));
jest.mock('../TradingView/TradingViewNative/native/chartSkiaRenderer', () => ({
  createTradingViewNativeSkiaFontForText: (
    request: Parameters<typeof createTradingViewNativeSkiaFontForText>[0],
  ) => mockSelectFont(request),
  createTradingViewNativeSkiaResources: () => mockResources(),
  createTradingViewNativeSkiaCommandPicture: (draw: IMockDraw) => {
    mockDraws.push(draw);
    return {};
  },
}));
jest.mock('../TradingView/TradingViewNative/native/chartSkiaText', () => ({
  getTradingViewNativeSkiaDigitWidth: () => 6,
  getTradingViewNativeSkiaPriceAxisLabelWidth: (text: string) =>
    text.length * 6,
}));
jest.mock('./hooks/useChartConfig', () => ({
  useChartConfig: ({
    data,
    secondaryLineData,
    locale,
    seriesType,
    priceZone,
    priceFormatter,
    showLastValue,
    referenceLine,
    lineColor,
    secondaryLineColor,
  }: Pick<
    ILightweightChartProps,
    | 'data'
    | 'secondaryLineData'
    | 'locale'
    | 'seriesType'
    | 'priceZone'
    | 'priceFormatter'
    | 'showLastValue'
    | 'referenceLine'
    | 'lineColor'
    | 'secondaryLineColor'
  >) => ({
    locale,
    seriesType,
    priceZone,
    priceFormatter,
    showLastValue,
    referenceLine,
    secondaryLineColor,
    theme: {
      lineColor: lineColor ?? '#0a5',
      topColor: '#0a5333',
      bottomColor: 'transparent',
      textSubduedColor: '#666',
    },
    lineWidth: 2,
    showPriceScale: true,
    showTimeScale: true,
    priceScaleFormat: 'stock',
    data: data.map(([time, value]) => ({ time, value })),
    secondaryLineData: secondaryLineData?.map(([time, value]) => ({
      time,
      value,
    })),
  }),
}));

const flush = () =>
  act(() => {
    for (const run of mockReactions) run();
  });
beforeEach(() => {
  jest.clearAllMocks();
  mockDraws.length = 0;
  mockPictures.length = 0;
  mockTypeface = null;
});

it('paints late data into the same native canvas and applies subsequent resizing', () => {
  const { getByTestId, rerender } = render(
    <LightweightChart data={[]} height={280} />,
  );
  const canvas = getByTestId('lightweight-chart-skia');
  expect(mockDraws.at(-1)?.commands).toHaveLength(0);
  mockTypeface = {};
  rerender(<LightweightChart data={[]} height={280} />);
  expect(mockSkiaFont).toHaveBeenCalledWith(mockTypeface);
  rerender(<LightweightChart data={chartData} height={280} />);
  const original = mockDraws
    .at(-2)
    ?.commands.find((c) => c.kind === 'polyline');
  expect(original?.points).toHaveLength(2);
  rerender(<LightweightChart data={chartData} height={456} />);
  const resized = mockDraws.at(-1)?.commands.find((c) => c.kind === 'polyline');
  expect(resized?.points?.[0].y).not.toBe(original?.points?.[0].y);
  expect(getByTestId('lightweight-chart-skia')).toBe(canvas);
});

it('reports scrub selection and releases it on gesture completion and unmount', () => {
  const onHover = jest.fn();
  const onScrubChange = jest.fn();
  const { unmount } = render(
    <LightweightChart
      data={chartData}
      height={280}
      onHover={onHover}
      onScrubChange={onScrubChange}
    />,
  );
  act(() => mockGestureHandlers.start({ x: 2, y: 80 }));
  flush();
  expect(onHover).toHaveBeenLastCalledWith(
    expect.objectContaining({ time: 100, price: 1 }),
  );
  act(() => mockGestureHandlers.update({ x: 300, y: 100 }));
  flush();
  expect(onHover).toHaveBeenLastCalledWith(
    expect.objectContaining({ time: 200, price: 2 }),
  );
  act(() => mockGestureHandlers.end());
  flush();
  expect(onHover).toHaveBeenLastCalledWith({});
  act(() => mockGestureHandlers.start({ x: 2, y: 80 }));
  flush();
  unmount();
  expect(onScrubChange.mock.calls).toEqual([[true], [false], [true], [false]]);
  expect(onHover).toHaveBeenLastCalledWith({});
});

it('leaves axis touches available to native page gestures', () => {
  render(
    <LightweightChart data={chartData} height={280} onHover={jest.fn()} />,
  );
  const manager = { fail: jest.fn() };
  mockGestureHandlers.down({ changedTouches: [{ x: 401, y: 100 }] }, manager);
  expect(manager.fail).toHaveBeenCalledTimes(1);
});

it('reuses the static picture inside the plot and restores the full line outside it', () => {
  render(
    <LightweightChart
      data={chartData}
      secondaryLineData={chartData}
      height={280}
      nativeScrubOptions={{
        labels: {},
        largePrice: false,
        backgroundColor: '#fff',
        borderColor: '#ddd',
        textColor: '#000',
        timeColor: '#888',
      }}
    />,
  );
  const base = mockPictures.at(-2)!;
  const overlay = mockPictures.at(-1)!;
  const full = base.value;
  act(() => mockGestureHandlers.start({ x: 20, y: 80 }));
  const cut = base.value;
  expect(cut).not.toBe(full);
  const hasSolidLine = () =>
    mockDraws
      .at(-1)
      ?.commands.some(
        (command) =>
          command.kind === 'polyline' && command.customPaintId === 'secondary',
      );
  expect(hasSolidLine()).toBe(false);
  let crosshair = overlay.value;
  for (const x of [30, 50, 100]) {
    act(() => mockGestureHandlers.update({ x, y: 80 }));
    expect(base.value).toBe(cut);
    const next = overlay.value;
    expect(next).not.toBe(crosshair);
    crosshair = next;
  }
  act(() => mockGestureHandlers.update({ x: 401, y: 80 }));
  const outside = base.value;
  expect(outside).not.toBe(cut);
  expect(hasSolidLine()).toBe(true);
  for (const point of [
    { x: 402, y: 80 },
    { x: 20, y: 270 },
    { x: -1, y: 80 },
  ]) {
    act(() => mockGestureHandlers.update(point));
    expect(base.value).toBe(outside);
    void overlay.value;
    expect(mockDraws.at(-1)?.commands).toHaveLength(0);
  }
  act(() => mockGestureHandlers.update({ x: 20, y: 80 }));
  expect(base.value).not.toBe(outside);
  expect(hasSolidLine()).toBe(false);
  act(() => mockGestureHandlers.end());
  expect(base.value).not.toBe(cut);
  expect(hasSolidLine()).toBe(true);
});

it('keeps the fallback on failure, shares the pending font and reuses it immediately on remount', async () => {
  const { useChartTypeface } = jest.requireActual<
    typeof import('./native/useChartTypeface')
  >('./native/useChartTypeface');
  mockLoadData.mockRejectedValueOnce(new OneKeyLocalError('Unavailable font'));
  const failed = renderHook(useChartTypeface);
  await act(async () => Promise.resolve());
  expect(failed.result.current).toBeNull();
  failed.unmount();

  let resolveFont: (value: object) => void = () => undefined;
  mockLoadData.mockImplementationOnce(
    () =>
      new Promise<object>((resolve) => {
        resolveFont = resolve;
      }),
  );
  const first = renderHook(useChartTypeface);
  const second = renderHook(useChartTypeface);
  expect(first.result.current).toBeNull();
  expect(second.result.current).toBeNull();
  first.unmount();
  await act(async () => resolveFont({}));
  expect(second.result.current).toBe(mockLoadedFace);

  const remounted = renderHook(useChartTypeface);
  expect(remounted.result.current).toBe(mockLoadedFace);
  expect(mockLoadData).toHaveBeenCalledTimes(2);
});

it.each([true, false])(
  'sizes both badges for the wider label including the ellipsis (mono loaded=%s)',
  (loaded) => {
    mockTypeface = loaded ? {} : null;
    if (!loaded) {
      mockSelectFont.mockImplementationOnce(() => ({
        ...mockFont,
        measureText: (text: string) => ({
          x: 0,
          width: text.length * 6 + (text.includes('…') ? 7 : 0),
        }),
      }));
    }
    render(
      <LightweightChart
        data={[
          [100, 99],
          [200, 100],
        ]}
        height={280}
        compactPriceAxis
        monospaceAxis
        showLastValue
        referenceLine={{ price: 99.5, color: '#666', axisLabelVisible: true }}
        priceFormatter={(value) =>
          value === 99.5 ? '99.52…' : value.toFixed(2)
        }
      />,
    );
    const badges = mockDraws.flatMap(({ commands }) =>
      commands.flatMap((c) =>
        c.kind === 'rect' &&
        ['referenceLabel', 'lastLabel'].includes(c.customPaintId ?? '')
          ? [c.width]
          : [],
      ),
    );
    expect(badges).toEqual(loaded ? [48, 48] : [51, 51]);
  },
);

it('reserves fallback axis width for off-scale priceZone bounds before monospace loads', () => {
  mockTypeface = null;
  mockSelectFont.mockImplementationOnce(() => ({
    ...mockFont,
    measureText: (text: string) => ({
      x: 0,
      width: text.length * 6 + (text.includes('…') ? 7 : 0),
    }),
  }));
  render(
    <LightweightChart
      data={[
        [100, 99],
        [200, 100],
      ]}
      height={280}
      compactPriceAxis
      monospaceAxis
      showLastValue
      priceZone={{ price: 80.5, side: 'below', color: '#666' }}
      priceFormatter={(value) => (value === 80.5 ? '80.52…' : value.toFixed(2))}
    />,
  );
  const lastBadge = mockDraws
    .flatMap(({ commands }) => commands)
    .find((c) => c.kind === 'rect' && c.customPaintId === 'lastLabel');
  expect((lastBadge as { width: number } | undefined)?.width).toBe(51);
});

it('loads the monospace axis independently and resets typeface while switching faces', async () => {
  const { useChartTypeface } = jest.requireActual<
    typeof import('./native/useChartTypeface')
  >('./native/useChartTypeface');
  let resolveMono: (value: object) => void = () => undefined;
  mockLoadData.mockImplementationOnce(
    () =>
      new Promise<object>((resolve) => {
        resolveMono = resolve;
      }),
  );
  const chart = renderHook(
    ({ mono }: { mono: boolean }) => useChartTypeface(mono),
    { initialProps: { mono: false } },
  );
  expect(chart.result.current).toBe(mockLoadedFace);
  chart.rerender({ mono: true });
  expect(chart.result.current).toBeNull();
  await act(async () => resolveMono({}));
  expect(chart.result.current).toBe(mockLoadedFace);
  chart.unmount();
  const next = renderHook(() => useChartTypeface(true));
  expect(next.result.current).toBe(mockLoadedFace);
  expect(mockLoadData).toHaveBeenCalledTimes(1);
});

it('reuses fonts, resources and gestures across quote updates with the same glyphs', () => {
  const options: NonNullable<ILightweightChartProps['nativeScrubOptions']> = {
    labels: { 100: { time: '10:00', price: '$12.12' } },
    backgroundColor: '#fff',
    borderColor: '#ddd',
    textColor: '#000',
    timeColor: '#888',
    largePrice: false,
  };
  const { rerender } = render(
    <LightweightChart
      data={chartData}
      height={280}
      locale="en"
      nativeScrubOptions={options}
    />,
  );
  const update = (next: typeof options, locale = 'en') =>
    rerender(
      <LightweightChart
        data={[
          [100, 2],
          [200, 1],
        ]}
        height={280}
        locale={locale}
        nativeScrubOptions={next}
      />,
    );
  const fontCalls = mockSelectFont.mock.calls.length;
  const resourceCalls = mockResources.mock.calls.length;
  const panCalls = mockPan.mock.calls.length;
  expect(resourceCalls).toBeGreaterThan(0);
  act(() => mockGestureHandlers.start({ x: 2, y: 80 }));
  for (const price of ['$21.21', '$12.12']) {
    update({ ...options, labels: { 100: { time: '00:10', price } } });
    expect(mockSelectFont).toHaveBeenCalledTimes(fontCalls);
    expect(mockResources).toHaveBeenCalledTimes(resourceCalls);
    expect(mockPan).toHaveBeenCalledTimes(panCalls);
    expect(mockDraws.at(-1)?.commands).toContainEqual(
      expect.objectContaining({ kind: 'text', text: price }),
    );
  }
  const newGlyph = {
    ...options,
    labels: { 100: { time: '10:00', price: '€12.12' } },
  };
  update(newGlyph);
  expect(mockSelectFont).toHaveBeenCalledTimes(fontCalls + 1);
  expect(mockSelectFont).toHaveBeenLastCalledWith(
    expect.objectContaining({ requiredText: '.012:€' }),
  );
  expect(mockResources).toHaveBeenCalledTimes(resourceCalls + 1);
  const large = { ...newGlyph, largePrice: true };
  update(large);
  expect(mockSelectFont).toHaveBeenCalledTimes(fontCalls + 2);
  expect(mockSelectFont).toHaveBeenLastCalledWith(
    expect.objectContaining({ fontSize: 16 }),
  );
  update(large, 'zh-CN');
  expect(mockSelectFont).toHaveBeenCalledWith(
    expect.objectContaining({
      fontSize: 16,
      locale: 'zh-CN',
      requiredText: '.012:€',
    }),
  );
  expect(mockResources).toHaveBeenCalledTimes(resourceCalls + 3);
});

it('reports the current plot width when a protection label moves off scale', () => {
  const reportWidth = jest.fn();
  const chart = (offScale: boolean) => (
    <LightweightChart
      data={chartData}
      seriesType="dotted-area"
      height={offScale ? 372 : 390}
      priceZone={{ price: offScale ? 0.1 : 1, side: 'below', color: '#888' }}
      onPlotWidthChange={offScale ? reportWidth : undefined}
    />
  );
  const view = render(chart(false));
  view.rerender(chart(true));
  expect(reportWidth).toHaveBeenCalledWith(expect.any(Number));
  expect(reportWidth.mock.calls[0][0]).toBeGreaterThan(0);
  view.rerender(chart(true));
  expect(reportWidth).toHaveBeenCalledTimes(1);
  view.rerender(chart(false));
  view.rerender(chart(true));
  expect(reportWidth).toHaveBeenCalledTimes(2);
});

it('reports a line drawn without a handler to the first one it gets', () => {
  const frames: (() => void)[] = [];
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) =>
    frames.push(() => callback(0));
  try {
    const chart = (onChartDrawn?: (drawnAt: number) => void) => (
      <LightweightChart
        data={chartData}
        height={280}
        onChartDrawn={onChartDrawn}
      />
    );
    const { rerender } = render(chart());
    flush();
    expect(frames).toHaveLength(0);
    const onChartDrawn = jest.fn();
    rerender(chart(onChartDrawn));
    flush();
    frames.forEach((run) => run());
    expect(onChartDrawn).toHaveBeenCalledTimes(1);
    // A handler that replaces it is not told again.
    rerender(chart(jest.fn()));
    flush();
    expect(frames).toHaveLength(1);
  } finally {
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
  }
});

it('reports the frame after its first line is drawn, once', () => {
  const frames: (() => void)[] = [];
  const originalRequestAnimationFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) =>
    frames.push(() => callback(0));
  jest.spyOn(Date, 'now').mockReturnValue(1234);
  try {
    const onChartDrawn = jest.fn();
    const chart = (data: typeof chartData) => (
      <LightweightChart data={data} height={280} onChartDrawn={onChartDrawn} />
    );
    const { rerender } = render(chart([]));
    flush();
    expect(frames).toHaveLength(0);
    rerender(chart(chartData));
    flush();
    expect(onChartDrawn).not.toHaveBeenCalled();
    frames.forEach((run) => run());
    expect(onChartDrawn.mock.calls).toEqual([[1234]]);
    rerender(chart([...chartData]));
    flush();
    expect(frames).toHaveLength(1);
  } finally {
    globalThis.requestAnimationFrame = originalRequestAnimationFrame;
    jest.restoreAllMocks();
  }
});

it('splits dotted-area lines by priceZone, draws hoverZone on scrub, widens tooltip for long prices, and reports plot width', () => {
  const onPlotWidthChange = jest.fn();
  const options: NonNullable<ILightweightChartProps['nativeScrubOptions']> = {
    labels: {
      100: { time: '10:00', price: '0.00071242792' },
      200: { time: '11:00', price: '0.00064209796' },
    },
    backgroundColor: '#fff',
    borderColor: '#ddd',
    textColor: '#000',
    timeColor: '#888',
    largePrice: true,
  };
  render(
    <LightweightChart
      data={[
        [100, 1],
        [200, 2],
      ]}
      secondaryLineData={[
        [100, 1],
        [200, 2],
      ]}
      seriesType="dotted-area"
      showPriceScale
      height={280}
      lineColor="rgba(0, 180, 0, 0.35)"
      secondaryLineColor="#00b400"
      priceZone={{ price: 1.5, side: 'below', color: '#888888' }}
      referenceLine={{
        price: 1.5,
        color: '#888888',
        lineStyle: 'dashed',
        axisLabelVisible: true,
        includeInAutoscale: true,
        inlineLabel: {
          text: '汇率保护',
          color: '#666',
          backgroundColor: '#eee',
        },
        hoverZone: {
          side: 'below',
          label: '低于此汇率不成交',
          labelColor: '#666666',
        },
      }}
      nativeScrubOptions={options}
      onPlotWidthChange={onPlotWidthChange}
    />,
  );
  expect(onPlotWidthChange).toHaveBeenCalledWith(expect.any(Number));
  expect(onPlotWidthChange.mock.calls[0][0]).toBeGreaterThan(0);
  expect(mockSelectFont).toHaveBeenCalledWith(
    expect.objectContaining({
      requiredText: expect.stringContaining('低于此汇率不成交'),
    }),
  );
  const [base, overlay] = mockPictures.slice(-2);
  const baseCommands = mockDraws.at(-2)?.commands ?? [];
  expect(baseCommands).toContainEqual(
    expect.objectContaining({ kind: 'polyline', customPaintId: 'primaryZone' }),
  );
  expect(baseCommands).toContainEqual(
    expect.objectContaining({
      kind: 'polyline',
      customPaintId: 'secondaryZone',
    }),
  );
  expect(baseCommands).toContainEqual(
    expect.objectContaining({
      kind: 'text',
      text: '汇率保护',
      font: 'tradingLineLabel',
    }),
  );
  // Scrub inside the lower no-fill zone (y near bottom of 280px plot).
  act(() => mockGestureHandlers.start({ x: 80, y: 210 }));
  void base.value;
  const duringScrubBase = mockDraws.at(-1)?.commands ?? [];
  expect(
    duringScrubBase.some((c) => c.kind === 'text' && c.text === '汇率保护'),
  ).toBe(false);
  expect(
    duringScrubBase.some(
      (c) =>
        c.kind === 'polyline' &&
        (c.customPaintId === 'secondary' ||
          c.customPaintId === 'secondaryZone'),
    ),
  ).toBe(false);
  void overlay.value;
  const scrubCommands = mockDraws.at(-1)?.commands ?? [];
  expect(scrubCommands).toContainEqual(
    expect.objectContaining({ kind: 'rect', customPaintId: 'hoverZoneFill' }),
  );
  expect(scrubCommands).toContainEqual(
    expect.objectContaining({
      kind: 'text',
      customPaintId: 'hoverZoneLabel',
      text: '低于此汇率不成交',
    }),
  );
  const tooltipRect = scrubCommands.find(
    (c) => c.kind === 'roundRect' && c.customPaintId === 'tooltip',
  );
  expect(tooltipRect).toBeTruthy();
  expect((tooltipRect as { width: number }).width).toBeGreaterThanOrEqual(120);
});

function createMockNavigation() {
  const listeners: Record<string, Set<() => void>> = {
    focus: new Set(),
    blur: new Set(),
  };
  let focused = true;
  const navigation = {
    isFocused: () => focused,
    addListener: (event: 'focus' | 'blur', callback: () => void) => {
      listeners[event].add(callback);
      return () => listeners[event].delete(callback);
    },
  };
  return {
    navigation: navigation as never,
    setFocused: (next: boolean) => {
      focused = next;
      const event = next ? 'focus' : 'blur';
      listeners[event].forEach((callback) => callback());
    },
  };
}

it('renders pulseLastPoint without a second Skia Canvas and pauses animation on route blur', () => {
  const { navigation, setFocused } = createMockNavigation();
  const { getByTestId } = render(
    <NavigationContext.Provider value={navigation}>
      <LightweightChart data={chartData} height={280} pulseLastPoint />
    </NavigationContext.Provider>,
  );

  const pulseClip = getByTestId('lightweight-chart-pulse');
  expect(pulseClip).toBeTruthy();
  expect(pulseClip.getAttribute('data-direction')).toBe('ltr');
  expect(pulseClip.parentElement?.getAttribute('data-direction')).toBe('ltr');
  expect(mockCanvas).toHaveBeenCalledWith('lightweight-chart-skia');
  expect(mockCanvas).not.toHaveBeenCalledWith('lightweight-chart-pulse');
  expect(mockWithRepeat).toHaveBeenCalledTimes(1);

  act(() => {
    setFocused(false);
  });
  expect(mockCancelAnimation).toHaveBeenCalled();

  act(() => {
    setFocused(true);
  });
  expect(mockWithRepeat).toHaveBeenCalledTimes(2);
});
