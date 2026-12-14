/**
 * @jest-environment jsdom
 */

import { createElement } from 'react';
import type { PropsWithChildren } from 'react';

import { renderHook } from '@testing-library/react';
import { I18nManager, Platform } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  ReduceMotion,
  withDecay,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { HeaderScrollGestureContext } from '@onekeyhq/components/src/composite/HeaderScrollGestureContext';
import { createTradingViewNativeChartSettings } from '@onekeyhq/shared/types/tradingViewNative';

import {
  TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_CROSSHAIR_HAPTIC_MIN_INTERVAL,
  TRADING_VIEW_NATIVE_CROSSHAIR_IDLE_HIDE_DELAY,
  TRADING_VIEW_NATIVE_CROSSHAIR_TAP_MAX_DISTANCE,
  TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
  TRADING_VIEW_NATIVE_SUB_INDICATOR_LEGEND_TAP_MAX_DISTANCE,
} from '../chartConstants';
import { getTradingViewNativeChartWidth } from '../utils/chartLayout';
import { reduceTradingViewNativeChartRuntime } from '../utils/chartRuntime';
import {
  getTradingViewNativeCandleX,
  getTradingViewNativeGestureStartOffsetAfterDataUpdate,
  getTradingViewNativePanStartOffsetAfterViewportPreservation,
} from '../utils/chartViewport';
import {
  getTradingViewNativeSubIndicatorLegendHitRegions,
  getTradingViewNativeSubIndicatorLegendPaneAtPoint,
} from '../utils/subIndicatorRender';
import { createTradingViewNativeSubIndicatorRenderSnapshots } from '../utils/subIndicatorRender/pipeline';

import {
  createTradingViewNativeChartRuntime,
  navigateTradingViewNativeChartRuntime,
} from './chartRuntime';
import { useTradingViewNativeChartGestures } from './useTradingViewNativeChartGestures';

import type { GestureType } from 'react-native-gesture-handler';

type IMockGestureHandler = (...args: unknown[]) => void;

interface IMockGestureBuilder {
  [key: string]: unknown;
  handlers: Record<string, IMockGestureHandler>;
  enabled: jest.Mock;
  maxDistance: jest.Mock;
  activeOffsetX: jest.Mock;
  failOffsetY: jest.Mock;
  requireExternalGestureToFail: jest.Mock;
}

const mockTapGestures: IMockGestureBuilder[] = [];
const mockPanGestures: IMockGestureBuilder[] = [];
const mockPinchGestures: IMockGestureBuilder[] = [];
const mockScheduleOnRN = jest.mocked(scheduleOnRN);
const mockGetSubIndicatorAtPoint = jest.mocked(
  getTradingViewNativeSubIndicatorLegendPaneAtPoint,
);
const mockGetSubIndicatorLegendHitRegions = jest.mocked(
  getTradingViewNativeSubIndicatorLegendHitRegions,
);
const mockHapticsSelection = jest.fn<void, []>();
const mockHapticsAndroid = jest.fn<void, [string]>();

// Every components path resolves to one module in Jest, so this factory also
// stands in for the Haptics the hook imports from the package root.
jest.mock(
  '@onekeyhq/components/src/composite/HeaderScrollGestureContext',
  () => ({
    AndroidHaptics: { Clock_Tick: 'clock-tick' },
    Haptics: {
      android: (type: string) => {
        mockHapticsAndroid(type);
      },
      selection: () => {
        mockHapticsSelection();
      },
    },
    HeaderScrollGestureContext: jest
      .requireActual<typeof import('react')>('react')
      .createContext<{
        gestures: GestureType[];
        excludeStartEdgeWidth: number;
      }>({
        gestures: [],
        excludeStartEdgeWidth: 0,
      }),
  }),
);

function mockCreateGestureBuilder(): IMockGestureBuilder {
  const handlers: Record<string, IMockGestureHandler> = {};
  const builder = { handlers } as IMockGestureBuilder;
  const methods = [
    'activateAfterLongPress',
    'activeOffsetX',
    'enabled',
    'failOffsetY',
    'maxDistance',
    'minDistance',
    'maxPointers',
    'requireExternalGestureToFail',
    'onBegin',
    'onEnd',
    'onFinalize',
    'onStart',
    'onTouchesDown',
    'onTouchesUp',
    'onUpdate',
  ];
  methods.forEach((method) => {
    builder[method] = jest.fn((argument: unknown) => {
      if (method.startsWith('on') && typeof argument === 'function') {
        handlers[method] = argument as IMockGestureHandler;
      }
      return builder;
    });
  });
  return builder;
}

jest.mock('react-native-gesture-handler', () => ({
  Gesture: {
    Exclusive: jest.fn((...gestures: unknown[]) => gestures[0]),
    Pan: jest.fn(() => {
      const gesture = mockCreateGestureBuilder();
      mockPanGestures.push(gesture);
      return gesture;
    }),
    Pinch: jest.fn(() => {
      const gesture = mockCreateGestureBuilder();
      mockPinchGestures.push(gesture);
      return gesture;
    }),
    Race: jest.fn((...gestures: unknown[]) => gestures[0]),
    Tap: jest.fn(() => {
      const gesture = mockCreateGestureBuilder();
      mockTapGestures.push(gesture);
      return gesture;
    }),
  },
}));

jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  I18nManager: { isRTL: false },
  useWindowDimensions: () => ({ width: 400, height: 874 }),
}));

jest.mock('react-native-reanimated', () => ({
  ReduceMotion: { Never: 'never' },
  cancelAnimation: jest.fn(),
  useSharedValue: <T>(value: T) => ({ value }),
  withDecay: jest.fn((config: unknown) => config),
  withDelay: jest.fn((_delay: number, animation: unknown) => animation),
  withTiming: jest.fn((value: unknown) => value),
}));

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: jest.fn((callback: IMockGestureHandler, ...args: unknown[]) =>
    callback(...args),
  ),
}));

jest.mock('../utils/subIndicatorRender', () => ({
  getTradingViewNativeSubIndicatorLegendHitRegions: jest.fn(() => []),
  getTradingViewNativeSubIndicatorLegendPaneAtPoint: jest.fn(
    ({ y }: { y: number }) =>
      y === 100 ? { indicator: 'RSI', instanceId: 'RSI#2' } : null,
  ),
  getTradingViewNativeVisibleSubIndicatorPaneCount: jest.fn(() => 1),
}));

function renderSettingsGesture(
  onSubIndicatorSettingsPress: jest.Mock,
): IMockGestureBuilder {
  const props = {
    chartRuntime: {
      value: {
        crosshair: { visible: false, x: 0 },
        points: [{}],
        size: { height: 320, width: 400 },
        subIndicatorPanes: [],
        viewport: { initialRightOffset: 0, offset: 0, zoomScale: 1 },
      },
    },
    decayOffset: { value: 0 },
    isClickInteractionEnabled: true,
    isCrosshairEnabled: true,
    onSubIndicatorSettingsPress,
    priceAxisResetGesture: {},
    priceAxisScaleGesture: {},
    priceAxisWidth: { value: 48 },
    resources: {
      value: {
        fonts: {
          legend: {
            measureText: () => ({ width: 0 }),
          },
        },
      },
    },
    timeAxisHeight: 20,
  } as unknown as Parameters<typeof useTradingViewNativeChartGestures>[0];

  renderHook(() => useTradingViewNativeChartGestures(props));
  const settingsGesture = mockTapGestures.find(
    (gesture) => gesture.enabled.mock.calls.length === 0,
  );
  expect(settingsGesture).toBeDefined();
  return settingsGesture as IMockGestureBuilder;
}

function renderChartGestures({
  headerScrollGestures = [],
  prioritizePageScroll = false,
  excludeStartEdgeWidth = 0,
  holdToInspect = false,
  isClickInteractionEnabled = true,
  isVibrationEnabled = false,
  onChartDragStart,
}: {
  headerScrollGestures?: GestureType[];
  prioritizePageScroll?: boolean;
  excludeStartEdgeWidth?: number;
  holdToInspect?: boolean;
  isClickInteractionEnabled?: boolean;
  isVibrationEnabled?: boolean;
  onChartDragStart?: () => void;
} = {}) {
  const chartRuntime = {
    value: {
      ...createTradingViewNativeChartRuntime({
        candleIntervalSeconds: 60,
        chartComponents: [],
        chartSettings: createTradingViewNativeChartSettings(),
        chartType: 'candlestick',
        currentPriceLabel: '100',
        hasVolume: false,
        indicatorSeries: [],
        points: Array.from({ length: 100 }, (_, index) => ({
          o: 100,
          h: 120,
          l: 80,
          c: 100,
          v: 1,
          t: 1_700_000_000 + index * 60,
        })),
        subIndicatorPanes: [],
      }),
      crosshair: { visible: true, x: 0, y: 0 },
      size: { height: 300, width: 320 },
      viewport: { offset: 0, zoomScale: 1 },
    },
  };
  const decayOffset = { value: 0 };
  const props = {
    chartRuntime,
    decayOffset,
    prioritizePageScroll,
    holdToInspect,
    isClickInteractionEnabled,
    isCrosshairEnabled: true,
    isVibrationEnabled,
    onChartDragStart,
    onSubIndicatorSettingsPress: jest.fn(),
    priceAxisResetGesture: {},
    priceAxisScaleGesture: {},
    priceAxisWidth: { value: 44 },
    resources: {
      value: {
        fonts: {
          legend: {
            measureText: () => ({ width: 0 }),
          },
        },
      },
    },
    timeAxisHeight: 20,
  } as unknown as Parameters<typeof useTradingViewNativeChartGestures>[0];

  const initialPanGestureCount = mockPanGestures.length;
  renderHook(() => useTradingViewNativeChartGestures(props), {
    wrapper: ({ children }: PropsWithChildren) =>
      createElement(
        HeaderScrollGestureContext.Provider,
        { value: { gestures: headerScrollGestures, excludeStartEdgeWidth } },
        children,
      ),
  });
  return {
    chartRuntime,
    decayOffset,
    crosshairGesture: mockPanGestures[initialPanGestureCount],
    tapCrosshairGesture: mockTapGestures.find(
      (gesture) => gesture.enabled.mock.calls.length > 0,
    ),
    contentPanGesture: mockPanGestures[initialPanGestureCount + 1],
    pinchGesture: mockPinchGestures[mockPinchGestures.length - 1],
    timeAxisScaleGesture: mockPanGestures[initialPanGestureCount + 2],
  };
}

// A drag moves the chart only while no crosshair is left on it.
function renderPanGestures(
  options?: Parameters<typeof renderChartGestures>[0],
) {
  const gestures = renderChartGestures(options);
  gestures.chartRuntime.value.crosshair.visible = false;
  return gestures;
}

describe('useTradingViewNativeChartGestures', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    I18nManager.isRTL = false;
    mockPanGestures.length = 0;
    mockPinchGestures.length = 0;
    mockTapGestures.length = 0;
    mockGetSubIndicatorAtPoint.mockImplementation(({ y }: { y: number }) =>
      y === 100 ? { indicator: 'RSI', instanceId: 'RSI#2' } : null,
    );
  });

  it.each([
    { isRTL: false, absoluteX: 0 },
    { isRTL: false, absoluteX: 16 },
    { isRTL: false, absoluteX: 31 },
    { isRTL: true, absoluteX: 400 },
    { isRTL: true, absoluteX: 384 },
    { isRTL: true, absoluteX: 369 },
  ])(
    'leaves the logical start edge to navigation (%j)',
    ({ isRTL, absoluteX }) => {
      I18nManager.isRTL = isRTL;
      const gestures = renderChartGestures({ excludeStartEdgeWidth: 32 });
      for (const gesture of [
        gestures.contentPanGesture,
        gestures.crosshairGesture,
        gestures.tapCrosshairGesture,
      ]) {
        const fail = jest.fn();
        gesture?.handlers.onTouchesDown?.(
          { changedTouches: [{ absoluteX, x: 24, y: 120 }] },
          { fail },
        );
        expect(fail).toHaveBeenCalledTimes(1);
      }

      const failTimeAxis = jest.fn();
      gestures.timeAxisScaleGesture.handlers.onTouchesDown?.(
        { changedTouches: [{ absoluteX, x: 24, y: 290 }] },
        { fail: failTimeAxis },
      );
      expect(failTimeAxis).toHaveBeenCalledTimes(1);

      const settingsGesture = mockTapGestures.find(
        (gesture) => gesture.enabled.mock.calls.length === 0,
      );
      const failSettings = jest.fn();
      settingsGesture?.handlers.onTouchesDown?.(
        { changedTouches: [{ absoluteX, x: 24, y: 100 }] },
        { fail: failSettings },
      );
      expect(failSettings).toHaveBeenCalledTimes(1);
      expect(mockGetSubIndicatorLegendHitRegions).not.toHaveBeenCalled();
    },
  );

  it.each([
    { isRTL: false, excludeStartEdgeWidth: 0, absoluteX: 0 },
    { isRTL: true, excludeStartEdgeWidth: 0, absoluteX: 400 },
    { isRTL: true, excludeStartEdgeWidth: 32, absoluteX: 368 },
    { isRTL: true, excludeStartEdgeWidth: 32, absoluteX: 16 },
    { isRTL: false, excludeStartEdgeWidth: 32, absoluteX: 32 },
    { isRTL: false, excludeStartEdgeWidth: 32, absoluteX: 64 },
  ])(
    'keeps chart panning available outside the reserved screen edge (%j)',
    ({ isRTL, excludeStartEdgeWidth, absoluteX }) => {
      I18nManager.isRTL = isRTL;
      const { contentPanGesture } = renderChartGestures({
        excludeStartEdgeWidth,
      });
      const fail = jest.fn();
      contentPanGesture.handlers.onTouchesDown?.(
        { changedTouches: [{ absoluteX, x: 24, y: 120 }] },
        { fail },
      );
      expect(fail).not.toHaveBeenCalled();
    },
  );

  it('opens the indicator pressed at touch-down after an allowed drift', () => {
    const onSubIndicatorSettingsPress = jest.fn();
    const gesture = renderSettingsGesture(onSubIndicatorSettingsPress);
    const fail = jest.fn();

    gesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 24, y: 100 }] },
      { fail },
    );
    gesture.handlers.onEnd?.({ x: 24, y: 107 }, true);
    gesture.handlers.onFinalize?.();

    expect(fail).not.toHaveBeenCalled();
    expect(mockGetSubIndicatorLegendHitRegions).toHaveBeenCalledWith(
      expect.objectContaining({ timeAxisHeight: 20 }),
    );
    expect(mockGetSubIndicatorAtPoint).toHaveBeenCalledTimes(1);
    // The pane goes along: its indicator can be shown in several.
    expect(mockScheduleOnRN).toHaveBeenCalledWith(
      onSubIndicatorSettingsPress,
      'RSI',
      'RSI#2',
    );
    expect(onSubIndicatorSettingsPress).toHaveBeenCalledWith('RSI', 'RSI#2');
  });

  it('does not open settings after the tap recognizer rejects the gesture', () => {
    const onSubIndicatorSettingsPress = jest.fn();
    const gesture = renderSettingsGesture(onSubIndicatorSettingsPress);

    gesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 24, y: 100 }] },
      { fail: jest.fn() },
    );
    gesture.handlers.onEnd?.({ x: 24, y: 109 }, false);
    gesture.handlers.onFinalize?.();

    expect(gesture.maxDistance).toHaveBeenCalledWith(
      TRADING_VIEW_NATIVE_SUB_INDICATOR_LEGEND_TAP_MAX_DISTANCE,
    );
    expect(mockScheduleOnRN).not.toHaveBeenCalled();
    expect(onSubIndicatorSettingsPress).not.toHaveBeenCalled();
  });

  it('scales the time range only when a horizontal drag starts on the time axis', () => {
    const { chartRuntime, decayOffset } = renderChartGestures();
    const contentPanGesture = mockPanGestures[1];
    const timeAxisScaleGesture = mockPanGestures[2];
    const failContentPan = jest.fn();
    const failTimeAxisScale = jest.fn();

    contentPanGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 280 }] },
      { fail: failContentPan },
    );
    timeAxisScaleGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 280 }] },
      { fail: failTimeAxisScale },
    );
    timeAxisScaleGesture.handlers.onStart?.({ x: 100 });
    timeAxisScaleGesture.handlers.onUpdate?.({ x: 150 });

    expect(failContentPan).toHaveBeenCalledTimes(1);
    expect(failTimeAxisScale).not.toHaveBeenCalled();
    expect(chartRuntime.value.crosshair.visible).toBe(false);
    expect(chartRuntime.value.viewport.zoomScale).toBeLessThan(1);
    expect(decayOffset.value).toBe(chartRuntime.value.viewport.offset);
    expect(chartRuntime.value.timeAxisScaleGesture).toMatchObject({
      currentX: 150,
      isActive: true,
      startX: 150,
      startOffset: chartRuntime.value.viewport.offset,
      startZoomScale: chartRuntime.value.viewport.zoomScale,
    });

    timeAxisScaleGesture.handlers.onFinalize?.();
    expect(chartRuntime.value.timeAxisScaleGesture.isActive).toBe(false);
  });

  it('moves the time-scale gesture above the visible indicator', () => {
    const { chartRuntime, timeAxisScaleGesture } = renderChartGestures();
    chartRuntime.value.subIndicatorPanes =
      createTradingViewNativeSubIndicatorRenderSnapshots({
        configs: [{ id: 'kst', indicator: 'KST' }],
        points: chartRuntime.value.points,
      }).map(({ pane }) => ({ ...pane, preferredHeight: 60 }));
    const fail = jest.fn();
    const touch = (y: number) =>
      timeAxisScaleGesture.handlers.onTouchesDown?.(
        { changedTouches: [{ x: 100, y }] },
        { fail },
      );
    touch(230);
    expect(fail).not.toHaveBeenCalled();
    touch(290);
    expect(fail).toHaveBeenCalledTimes(1);
  });

  it('keeps crosshair gestures from claiming time-axis touches', () => {
    renderChartGestures();
    const crosshairGesture = mockPanGestures[0];
    const tapCrosshairGesture = mockTapGestures.find(
      (gesture) => gesture.enabled.mock.calls.length > 0,
    );
    const failCrosshair = jest.fn();
    const failTapCrosshair = jest.fn();
    const failMainChartCrosshair = jest.fn();
    const failMainChartTapCrosshair = jest.fn();

    expect(tapCrosshairGesture).toBeDefined();
    crosshairGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 280 }] },
      { fail: failCrosshair },
    );
    tapCrosshairGesture?.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 280 }] },
      { fail: failTapCrosshair },
    );
    crosshairGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 278 }] },
      { fail: failMainChartCrosshair },
    );
    tapCrosshairGesture?.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 278 }] },
      { fail: failMainChartTapCrosshair },
    );

    expect(failCrosshair).toHaveBeenCalledTimes(1);
    expect(failTapCrosshair).toHaveBeenCalledTimes(1);
    expect(failMainChartCrosshair).not.toHaveBeenCalled();
    expect(failMainChartTapCrosshair).not.toHaveBeenCalled();
  });

  it.each([100, 250])(
    'leaves Y-axis touches at %i to the scale gestures',
    (y) => {
      renderChartGestures();
      const gestures = [
        mockPanGestures[0],
        mockPanGestures[1],
        mockTapGestures.find(
          (gesture) => gesture.enabled.mock.calls.length > 0,
        ),
      ];
      for (const gesture of gestures) {
        expect(gesture).toBeDefined();
        const fail = jest.fn();
        gesture?.handlers.onTouchesDown?.(
          { changedTouches: [{ x: 310, y }] },
          { fail },
        );
        expect(fail).toHaveBeenCalledTimes(1);
        fail.mockClear();
        gesture?.handlers.onTouchesDown?.(
          { changedTouches: [{ x: 100, y }] },
          { fail },
        );
        expect(fail).not.toHaveBeenCalled();
      }
    },
  );

  it.each(['contentPan', 'timeAxisScale', 'pinch'] as const)(
    'reports a chart drag when %s starts',
    (kind) => {
      const onChartDragStart = jest.fn();
      const gestures = renderPanGestures({ onChartDragStart });
      if (kind === 'pinch') {
        gestures.pinchGesture.handlers.onStart?.({ focalX: 140, scale: 1 });
      } else {
        const gesture =
          kind === 'contentPan'
            ? gestures.contentPanGesture
            : gestures.timeAxisScaleGesture;
        gesture.handlers.onStart?.({ translationX: 0, x: 100 });
      }

      expect(onChartDragStart).toHaveBeenCalledTimes(1);
    },
  );

  it('does not report a chart drag for crosshair gestures', () => {
    const onChartDragStart = jest.fn();
    const { crosshairGesture, tapCrosshairGesture } = renderChartGestures({
      onChartDragStart,
    });

    crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });
    tapCrosshairGesture?.handlers.onEnd?.({ x: 100, y: 120 }, true);

    expect(onChartDragStart).not.toHaveBeenCalled();
  });

  it('keeps the crosshair visible after the long press ends', () => {
    const { chartRuntime } = renderChartGestures();
    const crosshairGesture = mockPanGestures[0];

    crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });
    crosshairGesture.handlers.onFinalize?.({}, true);

    expect(chartRuntime.value.crosshair).toMatchObject({
      visible: true,
      x: 100,
      y: 120,
    });
  });

  it('shows the crosshair after a single-finger tap', () => {
    const { chartRuntime, tapCrosshairGesture } = renderChartGestures();
    const fail = jest.fn();
    chartRuntime.value.crosshair.visible = false;

    expect(tapCrosshairGesture).toBeDefined();
    tapCrosshairGesture?.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 120 }], numberOfTouches: 1 },
      { fail },
    );
    tapCrosshairGesture?.handlers.onEnd?.({ x: 100, y: 120 }, true);

    expect(fail).not.toHaveBeenCalled();
    expect(chartRuntime.value.crosshair).toEqual({
      visible: true,
      x: 100,
      y: 120,
    });
  });

  it('keeps a tapped crosshair when the unstarted long press fails afterwards', () => {
    const { chartRuntime, crosshairGesture, tapCrosshairGesture } =
      renderChartGestures();
    chartRuntime.value.crosshair.visible = false;

    // Native recognizers report the tap before the long press fails.
    tapCrosshairGesture?.handlers.onEnd?.({ x: 100, y: 120 }, true);
    crosshairGesture.handlers.onFinalize?.({}, false);

    expect(chartRuntime.value.crosshair).toEqual({
      visible: true,
      x: 100,
      y: 120,
    });
  });

  it('dismisses a tapped crosshair with the next tap', () => {
    const { chartRuntime, tapCrosshairGesture } = renderChartGestures();
    chartRuntime.value.crosshair.visible = false;

    tapCrosshairGesture?.handlers.onEnd?.({ x: 100, y: 120 }, true);
    expect(chartRuntime.value.crosshair.visible).toBe(true);

    tapCrosshairGesture?.handlers.onEnd?.({ x: 160, y: 90 }, true);
    expect(chartRuntime.value.crosshair.visible).toBe(false);

    // A tap the recognizer rejected changes nothing.
    tapCrosshairGesture?.handlers.onEnd?.({ x: 160, y: 90 }, false);
    expect(chartRuntime.value.crosshair.visible).toBe(false);
  });

  it('moves a crosshair left on the chart with a drag instead of panning', () => {
    const onChartDragStart = jest.fn();
    const { chartRuntime, contentPanGesture, crosshairGesture } =
      renderChartGestures({
        isClickInteractionEnabled: false,
        onChartDragStart,
      });
    const startViewport = { ...chartRuntime.value.viewport };

    // The drag fails the long press, with the finger still down, before the
    // pan starts.
    crosshairGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 120 }], numberOfTouches: 1 },
      { fail: jest.fn() },
    );
    crosshairGesture.handlers.onFinalize?.({}, false);
    expect(chartRuntime.value.crosshair.visible).toBe(true);
    contentPanGesture.handlers.onStart?.({ translationX: 0, x: 100, y: 120 });
    expect(chartRuntime.value.crosshair).toMatchObject({
      visible: true,
      x: 100,
      y: 120,
    });
    contentPanGesture.handlers.onUpdate?.({ translationX: -40, x: 60, y: 150 });
    contentPanGesture.handlers.onEnd?.({ velocityX: -2000 });

    expect(chartRuntime.value.crosshair).toMatchObject({
      visible: true,
      x: 60,
      y: 150,
    });
    expect(chartRuntime.value.viewport).toEqual(startViewport);
    expect(onChartDragStart).not.toHaveBeenCalled();
    expect(withDecay).not.toHaveBeenCalled();

    // The next drag after it is dismissed moves the chart again.
    contentPanGesture.handlers.onFinalize?.();
    chartRuntime.value.crosshair.visible = false;
    contentPanGesture.handlers.onStart?.({ translationX: 0, x: 100, y: 120 });
    contentPanGesture.handlers.onUpdate?.({ translationX: -40, x: 60, y: 150 });

    expect(chartRuntime.value.crosshair.visible).toBe(false);
    expect(chartRuntime.value.viewport.offset).not.toBe(startViewport.offset);
    expect(onChartDragStart).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])(
    'honors the tap setting (%s) and pans after a hold ends',
    (isClickInteractionEnabled) => {
      const {
        chartRuntime,
        contentPanGesture,
        crosshairGesture,
        tapCrosshairGesture,
      } = renderChartGestures({
        holdToInspect: true,
        isClickInteractionEnabled,
      });
      expect(tapCrosshairGesture?.enabled).toHaveBeenCalledWith(
        isClickInteractionEnabled,
      );
      chartRuntime.value.crosshair.visible = false;
      if (isClickInteractionEnabled) {
        tapCrosshairGesture?.handlers.onEnd?.({ x: 100, y: 120 }, true);
        crosshairGesture.handlers.onFinalize?.({}, false);
        expect(chartRuntime.value.crosshair.visible).toBe(true);
      }
      crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });
      crosshairGesture.handlers.onFinalize?.({}, true);
      expect(chartRuntime.value.crosshair.visible).toBe(false);
      const startOffset = chartRuntime.value.viewport.offset;

      contentPanGesture.handlers.onStart?.({ translationX: 0, x: 100, y: 120 });
      contentPanGesture.handlers.onUpdate?.({
        translationX: -40,
        x: 60,
        y: 150,
      });

      expect(chartRuntime.value.crosshair.visible).toBe(false);
      expect(chartRuntime.value.viewport.offset).not.toBe(startOffset);
    },
  );

  it.each([
    [
      'a long press',
      (gestures: ReturnType<typeof renderChartGestures>) => {
        gestures.crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });
        gestures.crosshairGesture.handlers.onFinalize?.({}, true);
      },
    ],
    [
      'a tap',
      (gestures: ReturnType<typeof renderChartGestures>) => {
        gestures.chartRuntime.value.crosshair.visible = false;
        gestures.tapCrosshairGesture?.handlers.onEnd?.(
          { x: 100, y: 120 },
          true,
        );
      },
    ],
    [
      'a drag',
      (gestures: ReturnType<typeof renderChartGestures>) => {
        gestures.contentPanGesture.handlers.onStart?.({ x: 100, y: 120 });
        gestures.contentPanGesture.handlers.onFinalize?.();
      },
    ],
  ])('hides a crosshair left alone after %s', (_name, leaveCrosshair) => {
    const gestures = renderChartGestures();

    leaveCrosshair(gestures);

    expect(gestures.chartRuntime.value.crosshair.visible).toBe(true);
    // The wait is a timer, which Reduce Motion would otherwise skip.
    expect(withDelay).toHaveBeenLastCalledWith(
      TRADING_VIEW_NATIVE_CROSSHAIR_IDLE_HIDE_DELAY,
      expect.anything(),
      ReduceMotion.Never,
    );
    const onIdle = jest.mocked(withTiming).mock.calls.at(-1)?.[2];
    // A timer another touch replaced ends unfinished and hides nothing.
    onIdle?.(false);
    expect(gestures.chartRuntime.value.crosshair.visible).toBe(true);
    onIdle?.(true);
    expect(gestures.chartRuntime.value.crosshair.visible).toBe(false);
  });

  it('starts no idle timer for a crosshair that goes with the finger', () => {
    const { crosshairGesture } = renderChartGestures({ holdToInspect: true });

    crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });
    crosshairGesture.handlers.onFinalize?.({}, true);

    expect(withDelay).not.toHaveBeenCalled();
  });

  it('dismisses the crosshair on tap without click interaction', () => {
    const { chartRuntime, crosshairGesture } = renderChartGestures({
      isClickInteractionEnabled: false,
    });

    crosshairGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 120 }], numberOfTouches: 1 },
      { fail: jest.fn() },
    );
    crosshairGesture.handlers.onTouchesUp?.();
    crosshairGesture.handlers.onFinalize?.({}, false);

    expect(chartRuntime.value.crosshair.visible).toBe(false);
  });

  it('fails the crosshair tap on drag so the chart can pan', () => {
    const { tapCrosshairGesture } = renderChartGestures();

    expect(tapCrosshairGesture?.maxDistance).toHaveBeenCalledWith(
      TRADING_VIEW_NATIVE_CROSSHAIR_TAP_MAX_DISTANCE,
    );
  });

  it.each([true, false])(
    'blocks crosshair callbacks throughout a pinch (simultaneous touches: %s)',
    (simultaneousTouches) => {
      const {
        chartRuntime,
        crosshairGesture,
        pinchGesture,
        tapCrosshairGesture,
      } = renderChartGestures();
      const firstTouch = { x: 100, y: 120 };
      const secondTouch = { x: 140, y: 120 };

      expect(tapCrosshairGesture).toBeDefined();
      [crosshairGesture, tapCrosshairGesture].forEach((gesture) => {
        const fail = jest.fn();
        if (!simultaneousTouches) {
          gesture?.handlers.onTouchesDown?.(
            { changedTouches: [firstTouch], numberOfTouches: 1 },
            { fail },
          );
          expect(fail).not.toHaveBeenCalled();
        }
        gesture?.handlers.onTouchesDown?.(
          {
            changedTouches: simultaneousTouches
              ? [firstTouch, secondTouch]
              : [secondTouch],
            numberOfTouches: 2,
          },
          { fail },
        );
        expect(fail).toHaveBeenCalledTimes(1);
      });
      expect(chartRuntime.value.crosshair.visible).toBe(false);

      pinchGesture.handlers.onStart?.({ focalX: 120, scale: 1 });
      crosshairGesture.handlers.onStart?.(firstTouch);
      expect(chartRuntime.value.crosshair.visible).toBe(false);

      pinchGesture.handlers.onUpdate?.({ scale: 1.5 });
      expect(chartRuntime.value.viewport.zoomScale).toBe(1.5);
      expect(chartRuntime.value.crosshair.visible).toBe(false);

      pinchGesture.handlers.onFinalize?.();
      crosshairGesture.handlers.onUpdate?.({
        ...firstTouch,
        numberOfPointers: 1,
      });
      tapCrosshairGesture?.handlers.onEnd?.(firstTouch, true);
      expect(chartRuntime.value.crosshair.visible).toBe(false);

      const failNextTap = jest.fn();
      tapCrosshairGesture?.handlers.onTouchesDown?.(
        { changedTouches: [firstTouch], numberOfTouches: 1 },
        { fail: failNextTap },
      );
      tapCrosshairGesture?.handlers.onEnd?.(firstTouch, true);
      expect(failNextTap).not.toHaveBeenCalled();
      expect(chartRuntime.value.crosshair).toEqual({
        visible: true,
        ...firstTouch,
      });
    },
  );

  it('hides an active long-press crosshair when a second finger lands', () => {
    const { chartRuntime, crosshairGesture } = renderChartGestures();
    const fail = jest.fn();

    crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });
    expect(chartRuntime.value.crosshair.visible).toBe(true);

    crosshairGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 140, y: 120 }], numberOfTouches: 2 },
      { fail },
    );
    expect(fail).toHaveBeenCalledTimes(1);
    expect(chartRuntime.value.crosshair.visible).toBe(false);

    crosshairGesture.handlers.onUpdate?.({
      numberOfPointers: 1,
      x: 110,
      y: 120,
    });
    crosshairGesture.handlers.onFinalize?.({}, true);
    expect(chartRuntime.value.crosshair.visible).toBe(false);
  });

  it('hides the crosshair when the long press is interrupted', () => {
    const { chartRuntime } = renderChartGestures();
    const crosshairGesture = mockPanGestures[0];

    crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });
    crosshairGesture.handlers.onFinalize?.({}, false);

    expect(chartRuntime.value.crosshair.visible).toBe(false);
  });

  it('rejects time-scale dragging outside the time axis', () => {
    renderChartGestures();
    const timeAxisScaleGesture = mockPanGestures[2];
    const fail = jest.fn();

    timeAxisScaleGesture.handlers.onTouchesDown?.(
      { changedTouches: [{ x: 100, y: 200 }] },
      { fail },
    );

    expect(fail).toHaveBeenCalledTimes(1);
  });
});

describe('crosshair vibration', () => {
  let now = 1_000_000;
  const getCandleCenter = (
    runtime: ReturnType<typeof renderChartGestures>['chartRuntime']['value'],
    index: number,
  ) =>
    getTradingViewNativeCandleX({
      ...runtime.viewport,
      index,
      pointCount: runtime.points.length,
      priceAxisX:
        TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING +
        getTradingViewNativeChartWidth(runtime.size.width, 44),
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPanGestures.length = 0;
    mockPinchGestures.length = 0;
    mockTapGestures.length = 0;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    jest.mocked(Date.now).mockRestore();
  });

  it('ticks when a tap shows the crosshair and each time a drag moves it to another candle', () => {
    const gestures = renderChartGestures({ isVibrationEnabled: true });
    const runtime = gestures.chartRuntime.value;
    runtime.crosshair.visible = false;
    const first = getCandleCenter(runtime, 98);
    const second = getCandleCenter(runtime, 97);

    gestures.tapCrosshairGesture?.handlers.onEnd?.({ x: first, y: 120 }, true);
    expect(mockHapticsSelection).toHaveBeenCalledTimes(1);

    // A drag within the candle under the crosshair stays still.
    now += 100;
    gestures.contentPanGesture.handlers.onStart?.({
      translationX: 0,
      x: first + 1,
      y: 120,
    });
    gestures.contentPanGesture.handlers.onUpdate?.({
      translationX: 1,
      x: first + 1,
      y: 150,
    });
    expect(mockHapticsSelection).toHaveBeenCalledTimes(1);

    gestures.contentPanGesture.handlers.onUpdate?.({
      translationX: second - first,
      x: second,
      y: 150,
    });
    expect(mockHapticsSelection).toHaveBeenCalledTimes(2);
    gestures.contentPanGesture.handlers.onFinalize?.();

    // Dismissing it does not tick.
    now += 100;
    gestures.tapCrosshairGesture?.handlers.onEnd?.({ x: second, y: 150 }, true);
    expect(gestures.chartRuntime.value.crosshair.visible).toBe(false);
    expect(mockHapticsSelection).toHaveBeenCalledTimes(2);
    expect(mockHapticsAndroid).not.toHaveBeenCalled();
  });

  it('ticks no more often than the minimum interval', () => {
    const gestures = renderChartGestures({
      holdToInspect: true,
      isVibrationEnabled: true,
    });
    const runtime = gestures.chartRuntime.value;
    runtime.crosshair.visible = false;

    gestures.crosshairGesture.handlers.onStart?.({
      x: getCandleCenter(runtime, 90),
      y: 120,
    });
    expect(mockHapticsSelection).toHaveBeenCalledTimes(1);

    now += TRADING_VIEW_NATIVE_CROSSHAIR_HAPTIC_MIN_INTERVAL - 1;
    gestures.crosshairGesture.handlers.onUpdate?.({
      x: getCandleCenter(runtime, 91),
      y: 120,
    });
    expect(mockHapticsSelection).toHaveBeenCalledTimes(1);

    now += 1;
    gestures.crosshairGesture.handlers.onUpdate?.({
      x: getCandleCenter(runtime, 92),
      y: 120,
    });
    expect(mockHapticsSelection).toHaveBeenCalledTimes(2);
  });

  it('ticks not when a drag brings the crosshair back past the newest candle', () => {
    const gestures = renderChartGestures({
      holdToInspect: true,
      isVibrationEnabled: true,
    });
    const runtime = gestures.chartRuntime.value;
    runtime.crosshair.visible = false;
    // Leaves blank space between the newest candle and the price axis.
    runtime.viewport = { ...runtime.viewport, offset: -60 };
    const priceAxisX =
      TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING +
      getTradingViewNativeChartWidth(runtime.size.width, 44);
    expect(
      priceAxisX - getCandleCenter(runtime, runtime.points.length - 1),
    ).toBeGreaterThan(20);

    gestures.crosshairGesture.handlers.onStart?.({
      x: getCandleCenter(runtime, 98),
      y: 120,
    });
    expect(mockHapticsSelection).toHaveBeenCalledTimes(1);

    // Over the price axis the crosshair hides; back on the plot past the
    // newest candle it is on no candle, and the drag goes on without a tick.
    now += 100;
    gestures.crosshairGesture.handlers.onUpdate?.({
      x: priceAxisX + 10,
      y: 120,
    });
    expect(gestures.chartRuntime.value.crosshair.visible).toBe(false);
    now += 100;
    gestures.crosshairGesture.handlers.onUpdate?.({
      x: priceAxisX - 5,
      y: 120,
    });
    expect(gestures.chartRuntime.value.crosshair.visible).toBe(true);
    expect(mockHapticsSelection).toHaveBeenCalledTimes(1);

    // Onto another candle it ticks again.
    now += 100;
    gestures.crosshairGesture.handlers.onUpdate?.({
      x: getCandleCenter(runtime, 97),
      y: 120,
    });
    expect(mockHapticsSelection).toHaveBeenCalledTimes(2);
  });

  it('plays the Android clock tick on Android', () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
    try {
      const gestures = renderChartGestures({ isVibrationEnabled: true });
      gestures.chartRuntime.value.crosshair.visible = false;

      gestures.crosshairGesture.handlers.onStart?.({ x: 100, y: 120 });

      expect(mockHapticsAndroid).toHaveBeenCalledWith('clock-tick');
      expect(mockHapticsSelection).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', {
        configurable: true,
        value: originalOS,
      });
    }
  });

  it('stays still with vibration off', () => {
    const gestures = renderChartGestures();
    const runtime = gestures.chartRuntime.value;
    runtime.crosshair.visible = false;

    gestures.tapCrosshairGesture?.handlers.onEnd?.(
      { x: getCandleCenter(runtime, 98), y: 120 },
      true,
    );
    now += 100;
    gestures.contentPanGesture.handlers.onStart?.({
      translationX: 0,
      x: getCandleCenter(runtime, 96),
      y: 120,
    });

    expect(gestures.chartRuntime.value.crosshair.visible).toBe(true);
    expect(mockHapticsSelection).not.toHaveBeenCalled();
    expect(mockHapticsAndroid).not.toHaveBeenCalled();
  });
});

describe('zoom continuity at viewport boundaries', () => {
  describe.each(['pinch', 'timeAxis'] as const)(
    '%s navigation continuity',
    (kind) => {
      it.each([
        'zoomIn',
        'zoomOut',
        'scrollLeft',
        'scrollRight',
        'reset',
      ] as const)(
        'continues the active gesture after %s without undoing navigation',
        (action) => {
          const {
            chartRuntime,
            decayOffset,
            pinchGesture,
            timeAxisScaleGesture,
          } = renderPanGestures();
          const chartWidth = 276;
          const gesture =
            kind === 'pinch' ? pinchGesture : timeAxisScaleGesture;
          chartRuntime.value.viewport.offset = 120;
          gesture.handlers.onStart?.(
            kind === 'pinch' ? { focalX: 140, scale: 1 } : { x: 100 },
          );
          const stationaryEvent = kind === 'pinch' ? { scale: 1.5 } : { x: 80 };
          gesture.handlers.onUpdate?.(stationaryEvent);
          chartRuntime.value = navigateTradingViewNativeChartRuntime(
            chartRuntime.value,
            action,
            44,
          );
          const viewport = { ...chartRuntime.value.viewport };

          gesture.handlers.onUpdate?.(stationaryEvent);
          expect(chartRuntime.value.viewport.offset).toBeCloseTo(
            viewport.offset,
          );
          expect(chartRuntime.value.viewport.zoomScale).toBeCloseTo(
            viewport.zoomScale,
          );

          const zoomRatio = kind === 'pinch' ? 1.2 : Math.exp(20 / chartWidth);
          gesture.handlers.onUpdate?.(
            kind === 'pinch' ? { scale: 1.8 } : { x: 70 },
          );
          expect(chartRuntime.value.viewport.zoomScale).toBeCloseTo(
            viewport.zoomScale * zoomRatio,
          );
          expect(chartRuntime.value.viewport.offset).not.toBe(viewport.offset);
          expect(decayOffset.value).toBe(chartRuntime.value.viewport.offset);
        },
      );
    },
  );

  it.each(['pinch', 'timeAxis'] as const)(
    'preserves an appended candle anchor during an active %s gesture',
    (kind) => {
      const { chartRuntime, pinchGesture, timeAxisScaleGesture } =
        renderPanGestures();
      const chartWidth = 276;
      chartRuntime.value.viewport.offset = -150;
      const currentX = 100 - (Math.log(2) * chartWidth) / 2;
      const gesture = kind === 'pinch' ? pinchGesture : timeAxisScaleGesture;
      gesture.handlers.onStart?.(
        kind === 'pinch' ? { focalX: chartWidth, scale: 1 } : { x: 100 },
      );
      gesture.handlers.onUpdate?.(
        kind === 'pinch' ? { scale: 2 } : { x: currentX },
      );
      expect(chartRuntime.value.viewport.zoomScale).toBeCloseTo(2);
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(-264);

      const runtime = chartRuntime.value;
      const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
        appendedPointCount: 1,
        chartWidth,
        pointCount: runtime.points.length + 1,
        type: 'dataUpdated',
      });
      const offsetDelta =
        nextRuntimeState.viewport.offset - runtime.viewport.offset;
      // Apply the same active-gesture adjustment used by the native data update.
      const rebase = (startOffset: number, startZoomScale: number) =>
        getTradingViewNativeGestureStartOffsetAfterDataUpdate({
          currentZoomScale: runtime.viewport.zoomScale,
          offsetDelta,
          startOffset,
          startZoomScale,
        });
      chartRuntime.value = {
        ...runtime,
        ...nextRuntimeState,
        points: [
          ...runtime.points,
          { ...runtime.points[99], t: runtime.points[99].t + 60 },
        ],
        pinchGesture: {
          ...runtime.pinchGesture,
          startOffset: rebase(
            runtime.pinchGesture.startOffset,
            runtime.pinchGesture.startZoomScale,
          ),
        },
        timeAxisScaleGesture: {
          ...runtime.timeAxisScaleGesture,
          startOffset: rebase(
            runtime.timeAxisScaleGesture.startOffset,
            runtime.timeAxisScaleGesture.startZoomScale,
          ),
        },
      };
      const preservedViewport = chartRuntime.value.viewport;
      expect(preservedViewport.offset).toBeCloseTo(-252);
      gesture.handlers.onUpdate?.(
        kind === 'pinch' ? { scale: 2 } : { x: currentX },
      );
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        preservedViewport.offset,
      );

      const nextZoomScale =
        kind === 'pinch' ? 2.01 : 2 * Math.exp(2 / chartWidth);
      const expected = reduceTradingViewNativeChartRuntime(chartRuntime.value, {
        anchorX: chartWidth,
        baseViewport: preservedViewport,
        chartWidth,
        nextZoomScale,
        pointCount: chartRuntime.value.points.length,
        type: 'zoomed',
      });
      gesture.handlers.onUpdate?.(
        kind === 'pinch' ? { scale: 2.01 } : { x: currentX - 1 },
      );
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        expected.viewport.offset,
      );
      expect(chartRuntime.value.viewport.zoomScale).toBeCloseTo(nextZoomScale);
    },
  );
});

describe('horizontal chart panning', () => {
  beforeEach(() => {
    mockPanGestures.length = 0;
    mockTapGestures.length = 0;
  });
  it.each(['zoomIn', 'zoomOut', 'scrollLeft', 'scrollRight', 'reset'] as const)(
    'continues dragging from the viewport after %s without jumping',
    (action) => {
      const { chartRuntime, contentPanGesture, decayOffset } =
        renderPanGestures();
      contentPanGesture.handlers.onStart?.({ translationX: 0 });
      contentPanGesture.handlers.onUpdate?.({ translationX: 30 });
      chartRuntime.value = navigateTradingViewNativeChartRuntime(
        chartRuntime.value,
        action,
        44,
      );
      const { offset, zoomScale } = chartRuntime.value.viewport;

      // A stationary finger must not undo navigation, and further movement
      // must still pan from the new viewport.
      contentPanGesture.handlers.onUpdate?.({ translationX: 30 });
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(offset);
      contentPanGesture.handlers.onUpdate?.({ translationX: 50 });
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        offset + 20 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      );
      expect(chartRuntime.value.viewport.zoomScale).toBe(zoomScale);
      expect(decayOffset.value).toBe(chartRuntime.value.viewport.offset);

      const nextStartOffset = chartRuntime.value.viewport.offset;
      contentPanGesture.handlers.onStart?.({ translationX: 0 });
      contentPanGesture.handlers.onUpdate?.({ translationX: -10 });
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        nextStartOffset - 10 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      );
    },
  );

  it('keeps other embedded charts independent of parent scroll thresholds', () => {
    const headerScrollGesture = Gesture.Pan();
    const { contentPanGesture } = renderPanGestures({
      headerScrollGestures: [headerScrollGesture],
    });

    expect(
      contentPanGesture.requireExternalGestureToFail,
    ).not.toHaveBeenCalled();
  });

  it('waits for page direction selection without jumping on activation', () => {
    const headerScrollGesture = Gesture.Pan();
    const { chartRuntime, contentPanGesture } = renderPanGestures({
      headerScrollGestures: [headerScrollGesture],
      prioritizePageScroll: true,
    });

    expect(contentPanGesture.requireExternalGestureToFail).toHaveBeenCalledWith(
      headerScrollGesture,
    );
    const startOffset = chartRuntime.value.viewport.offset;
    contentPanGesture.handlers.onStart?.({ translationX: -12 });
    contentPanGesture.handlers.onUpdate?.({
      translationX: -12,
      translationY: 0,
    });
    expect(chartRuntime.value.viewport.offset).toBe(startOffset);

    contentPanGesture.handlers.onUpdate?.({
      translationX: -32,
      translationY: 0,
    });
    expect(chartRuntime.value.viewport.offset).toBeCloseTo(
      startOffset - 20 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
    );
  });

  it('does not wait for a page when no enclosing scroll gesture exists', () => {
    const { contentPanGesture } = renderPanGestures({
      prioritizePageScroll: true,
    });

    expect(
      contentPanGesture.requireExternalGestureToFail,
    ).not.toHaveBeenCalled();
  });

  it.each([-1, 1])(
    'continues a diagonal first move after the page rejects its horizontal direction (%i)',
    (direction) => {
      const headerScrollGesture = Gesture.Pan();
      const { chartRuntime, contentPanGesture } = renderPanGestures({
        headerScrollGestures: [headerScrollGesture],
        prioritizePageScroll: true,
      });

      // Native recognizers check failure before activation. A first move of
      // (30, 13) must not also fail the chart after the page rejects X > 12.
      expect(contentPanGesture.failOffsetY).not.toHaveBeenCalled();
      expect(contentPanGesture.activeOffsetX).toHaveBeenCalledWith([-4, 4]);
      expect(
        contentPanGesture.requireExternalGestureToFail,
      ).toHaveBeenCalledWith(headerScrollGesture);
      contentPanGesture.handlers.onStart?.({ translationX: direction * 30 });
      contentPanGesture.handlers.onUpdate?.({
        translationX: direction * 50,
        translationY: 13,
      });

      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        direction * 20 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      );
      expect(chartRuntime.value.pinnedPriceRange).toBeNull();
    },
  );

  it.each([-24, 0, 24])(
    'keeps panning continuous after history preserves the viewport (activation at %i px)',
    (activationTranslationX) => {
      const { chartRuntime, contentPanGesture } = renderPanGestures({
        headerScrollGestures: [Gesture.Pan()],
        prioritizePageScroll: activationTranslationX !== 0,
      });
      const direction = Math.sign(activationTranslationX) || 1;
      const translationX = activationTranslationX + direction * 40;
      contentPanGesture.handlers.onStart?.({
        translationX: activationTranslationX,
      });
      contentPanGesture.handlers.onUpdate?.({ translationX, translationY: 0 });

      // Apply the viewport rebase used when history preserves the visible anchor.
      const runtime = chartRuntime.value;
      const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
        chartWidth: getTradingViewNativeChartWidth(runtime.size.width, 44),
        pointCount: runtime.points.length,
        pointRange: { firstIndex: 40, fitRange: false, lastIndex: 40 },
        type: 'viewportRequested',
      });
      const preservedOffset = nextRuntimeState.viewport.offset;
      chartRuntime.value = {
        ...runtime,
        ...nextRuntimeState,
        panGesture: {
          ...runtime.panGesture,
          startOffset:
            getTradingViewNativePanStartOffsetAfterViewportPreservation({
              currentTranslationX: runtime.panGesture.translationX,
              dragRatio: TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
              preservedOffset,
            }),
        },
      };

      contentPanGesture.handlers.onUpdate?.({ translationX, translationY: 0 });
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(preservedOffset);

      contentPanGesture.handlers.onUpdate?.({
        translationX: translationX + direction * 10,
        translationY: 0,
      });
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        preservedOffset + direction * 10 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      );
    },
  );

  it('yields vertical drags before activating horizontal panning', () => {
    const { contentPanGesture } = renderPanGestures();

    expect(contentPanGesture.activeOffsetX).toHaveBeenCalledWith([-4, 4]);
    expect(contentPanGesture.failOffsetY).toHaveBeenCalledWith([-12, 12]);
  });

  it.each([-1, 1])(
    'stops a horizontal drag before the final candle leaves the chart (direction %i)',
    (direction) => {
      const { chartRuntime, contentPanGesture } = renderPanGestures();
      contentPanGesture.handlers.onStart?.();
      contentPanGesture.handlers.onUpdate?.({
        translationX: direction * 100_000,
        translationY: 0,
      });
      const runtime = chartRuntime.value;
      const chartWidth = getTradingViewNativeChartWidth(runtime.size.width, 44);
      const center = getTradingViewNativeCandleX({
        ...runtime.viewport,
        index: direction < 0 ? runtime.points.length - 1 : 0,
        pointCount: runtime.points.length,
        priceAxisX: chartWidth,
      });
      expect(center).toBeGreaterThan(0);
      expect(center).toBeLessThan(chartWidth);
      const boundaryOffset = runtime.viewport.offset;
      contentPanGesture.handlers.onUpdate?.({
        translationX: direction * 200_000,
        translationY: 0,
      });
      expect(chartRuntime.value.viewport.offset).toBe(boundaryOffset);
      contentPanGesture.handlers.onUpdate?.({
        translationX: direction * (200_000 - 20),
        translationY: 0,
      });
      const reversedOffset =
        boundaryOffset - direction * 20 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO;
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(reversedOffset);
      contentPanGesture.handlers.onFinalize?.();
      contentPanGesture.handlers.onStart?.();
      contentPanGesture.handlers.onUpdate?.({
        translationX: -direction * 20,
        translationY: 0,
      });
      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        reversedOffset - direction * 20 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      );
    },
  );

  it.each([-1000, 1000])(
    'bounds horizontal inertia to the same visible-candle limits (velocity %i)',
    (velocityX) => {
      const { contentPanGesture } = renderPanGestures();
      contentPanGesture.handlers.onStart?.();
      contentPanGesture.handlers.onUpdate?.({
        translationX: -50,
        translationY: 0,
      });
      contentPanGesture.handlers.onEnd?.({ velocityX });
      expect(withDecay).toHaveBeenLastCalledWith({
        clamp: [-270, 595],
        deceleration: 0.9982,
        velocity: velocityX * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      });
    },
  );

  it.each([-80, 80])(
    'does not move or pin the price range for vertical movement (%i px)',
    (translationY) => {
      const { chartRuntime, contentPanGesture } = renderPanGestures();
      const startOffset = chartRuntime.value.viewport.offset;
      contentPanGesture.handlers.onStart?.();
      contentPanGesture.handlers.onUpdate?.({ translationX: 0, translationY });

      expect(chartRuntime.value.pinnedPriceRange).toBeNull();
      expect(chartRuntime.value.viewport.offset).toBe(startOffset);
    },
  );

  it.each([-60, 60])(
    'keeps automatic price scaling during horizontal drags with vertical drift (%i px)',
    (translationY) => {
      const { chartRuntime, contentPanGesture } = renderPanGestures();
      contentPanGesture.handlers.onStart?.();
      contentPanGesture.handlers.onUpdate?.({
        translationX: -100,
        translationY,
      });

      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        -100 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      );
      expect(chartRuntime.value.pinnedPriceRange).toBeNull();
    },
  );

  it.each([-60, 60])(
    'preserves the range set by price-axis scaling during a drag (%i px vertical drift)',
    (translationY) => {
      const { chartRuntime, contentPanGesture } = renderPanGestures();
      const priceRange = { minPrice: 75, maxPrice: 125 };
      chartRuntime.value.pinnedPriceRange = priceRange;
      chartRuntime.value.priceRangeScale = 1.5;
      contentPanGesture.handlers.onStart?.();
      contentPanGesture.handlers.onUpdate?.({
        translationX: -100,
        translationY,
      });

      expect(chartRuntime.value.viewport.offset).toBeCloseTo(
        -100 * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
      );
      expect(chartRuntime.value.pinnedPriceRange).toBe(priceRange);
      expect(chartRuntime.value.priceRangeScale).toBe(1.5);
    },
  );
});
