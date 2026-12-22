import { useCallback, useContext, useMemo, useRef } from 'react';

import { I18nManager, Platform } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  ReduceMotion,
  cancelAnimation,
  useSharedValue,
  withDecay,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import {
  AndroidHaptics,
  Haptics,
  useTabSceneWindow,
} from '@onekeyhq/components';
import { HeaderScrollGestureContext } from '@onekeyhq/components/src/composite/HeaderScrollGestureContext';

import {
  TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING,
  TRADING_VIEW_NATIVE_CROSSHAIR_HAPTIC_MIN_INTERVAL,
  TRADING_VIEW_NATIVE_CROSSHAIR_IDLE_HIDE_DELAY,
  TRADING_VIEW_NATIVE_CROSSHAIR_LONG_PRESS_DURATION,
  TRADING_VIEW_NATIVE_CROSSHAIR_TAP_MAX_DISTANCE,
  TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
  TRADING_VIEW_NATIVE_SUB_INDICATOR_LEGEND_TAP_MAX_DISTANCE,
} from '../chartConstants';
import { getTradingViewNativeChartWidth } from '../utils/chartLayout';
import { reduceTradingViewNativeChartRuntime } from '../utils/chartRuntime';
import {
  getTradingViewNativePanOffsetBounds,
  getTradingViewNativePanStartOffsetAfterViewportPreservation,
  getTradingViewNativePointIndexAtX,
  getTradingViewNativeRelativePinchScale,
} from '../utils/chartViewport';
import { isTradingViewNativePriceAxisTouch } from '../utils/priceAxisScale';
import {
  getTradingViewNativeSubIndicatorLegendHitRegions,
  getTradingViewNativeSubIndicatorLegendPaneAtPoint,
} from '../utils/subIndicatorRender';
import { getTradingViewNativeSubIndicatorPaneStackLayout } from '../utils/subIndicatorRender/layout';
import {
  getTradingViewNativeTimeAxisZoomScaleAfterDrag,
  isTradingViewNativeTimeAxisTouch,
} from '../utils/timeAxisScale';

import { measureChartTextWidth } from './chartSkiaText';

import type { ITradingViewNativeChartRuntime } from './chartRuntime';
import type { ITradingViewNativeSkiaResources } from './chartSkiaRenderer';
import type { ITradingViewNativeSubIndicator } from '../utils/chartIndicators';
import type {
  GestureStateManager,
  GestureTouchEvent,
  GestureType,
} from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';

const PAN_DECELERATION = 0.9982;
const MIN_FLING_VELOCITY = 100;

function playCrosshairHaptic() {
  // The lightest tick each platform has: iOS's selection feedback and
  // Android's clock tick, which follows the system touch feedback strength.
  if (Platform.OS === 'android') {
    Haptics.android(AndroidHaptics.Clock_Tick);
    return;
  }
  Haptics.selection();
}

// Plays the crosshair tick, never more often than the minimum interval, so a
// fast drag over dense candles does not vibrate on every frame.
function useCrosshairHaptic() {
  const lastHapticTimeRef = useRef<number | undefined>(undefined);
  return useCallback(() => {
    const now = Date.now();
    if (
      lastHapticTimeRef.current !== undefined &&
      now - lastHapticTimeRef.current <
        TRADING_VIEW_NATIVE_CROSSHAIR_HAPTIC_MIN_INTERVAL
    ) {
      return;
    }
    lastHapticTimeRef.current = now;
    playCrosshairHaptic();
  }, []);
}

export function useTradingViewNativeChartGestures({
  chartRuntime,
  decayOffset,
  isClickInteractionEnabled,
  holdToInspect = false,
  isCrosshairEnabled,
  isVibrationEnabled = false,
  onChartDragStart,
  onSubIndicatorSettingsPress,
  onInteractionChange,
  priceAxisResetGesture,
  priceAxisScaleGesture,
  priceAxisWidth,
  prioritizePageScroll = false,
  resources,
  timeAxisHeight,
}: {
  chartRuntime: SharedValue<ITradingViewNativeChartRuntime>;
  decayOffset: SharedValue<number>;
  isClickInteractionEnabled: boolean;
  holdToInspect?: boolean;
  isCrosshairEnabled: boolean;
  /** Vibrate when a touch shows the crosshair or moves it to another candle. */
  isVibrationEnabled?: boolean;
  /** Called when a pan, pinch or time-axis drag starts moving the chart. */
  onChartDragStart?: () => void;
  onInteractionChange?: (isInteracting: boolean) => void;
  onSubIndicatorSettingsPress: (
    indicator: ITradingViewNativeSubIndicator,
    instanceId?: string,
  ) => void;
  priceAxisResetGesture: GestureType;
  priceAxisScaleGesture: GestureType;
  priceAxisWidth: SharedValue<number>;
  prioritizePageScroll?: boolean;
  resources: SharedValue<ITradingViewNativeSkiaResources>;
  timeAxisHeight: number;
}) {
  const { gestures: headerScrollGestures, excludeStartEdgeWidth } = useContext(
    HeaderScrollGestureContext,
  );
  const { width: windowWidth } = useTabSceneWindow();
  const isRTL = I18nManager.isRTL;
  const shouldWaitForPageScroll =
    prioritizePageScroll && headerScrollGestures.length > 0;
  const hasMultipleCrosshairTouches = useSharedValue(false);
  const pressedSubIndicatorSettingsTarget = useSharedValue<{
    indicator: ITradingViewNativeSubIndicator;
    instanceId: string;
  } | null>(null);

  const panStartTranslationX = useSharedValue(0);
  const isLongPressCrosshairStarted = useSharedValue(false);
  const isCrosshairTouchLifted = useSharedValue(false);
  const isPanMovingCrosshair = useSharedValue(false);
  const crosshairIdleTimer = useSharedValue(0);
  const crosshairHapticPointIndex = useSharedValue<number | null>(null);
  const activeGestures = useSharedValue(0);
  const handleCrosshairHaptic = useCrosshairHaptic();
  // A crosshair that stays after the finger lifts takes the drags on the
  // chart, a tap dismisses it, and it hides by itself when left alone.
  const keepsCrosshairAfterRelease = isCrosshairEnabled && !holdToInspect;
  return useMemo(() => {
    const setInteraction = (bit: number, active: boolean) => {
      'worklet';
      const previous = activeGestures.value;
      const next = active ? previous | bit : previous & ~bit;
      activeGestures.value = next;
      if (onInteractionChange && Boolean(previous) !== Boolean(next))
        scheduleOnRN(onInteractionChange, Boolean(next));
    };
    const notifyChartDragStart = () => {
      'worklet';

      if (onChartDragStart) scheduleOnRN(onChartDragStart);
    };
    const isNavigationEdgeTouch = (absoluteX: number) => {
      'worklet';

      return (
        excludeStartEdgeWidth > 0 &&
        (isRTL
          ? windowWidth - absoluteX < excludeStartEdgeWidth
          : absoluteX < excludeStartEdgeWidth)
      );
    };
    const isPriceAxisTouch = (x: number, y: number) => {
      'worklet';

      const runtime = chartRuntime.value;
      return isTradingViewNativePriceAxisTouch({
        priceAxisHeight: runtime.size.height,
        priceAxisWidth: priceAxisWidth.value,
        width: runtime.size.width,
        x,
        y,
      });
    };

    const isTimeAxisTouch = (x: number, y: number) => {
      'worklet';

      const runtime = chartRuntime.value;
      return isTradingViewNativeTimeAxisTouch({
        height: getTradingViewNativeSubIndicatorPaneStackLayout({
          height: runtime.size.height,
          timeAxisAboveIndicators: true,
          paneCount: runtime.subIndicatorPanes.length,
          panes: runtime.subIndicatorPanes,
          timeAxisHeight,
        }).top,
        priceAxisWidth: priceAxisWidth.value,
        timeAxisHeight,
        width: runtime.size.width,
        x,
        y,
      });
    };

    const vibrateOnCrosshairCandleChange = (
      showsCrosshair: boolean,
      runtime: ITradingViewNativeChartRuntime,
      chartWidth: number,
    ) => {
      'worklet';

      if (!runtime.crosshair.visible) {
        return;
      }
      const pointIndex = getTradingViewNativePointIndexAtX({
        initialRightOffset: runtime.viewport.initialRightOffset,
        offset: runtime.viewport.offset,
        pointCount: runtime.points.length,
        priceAxisX: TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING + chartWidth,
        x: runtime.crosshair.x,
        zoomScale: runtime.viewport.zoomScale,
      });
      const previousPointIndex = crosshairHapticPointIndex.value;
      crosshairHapticPointIndex.value = pointIndex;
      // Past the newest candle the crosshair is on no candle: it ticks when
      // a touch shows it there, not while a drag moves it there.
      if (
        showsCrosshair ||
        (pointIndex !== null && pointIndex !== previousPointIndex)
      ) {
        scheduleOnRN(handleCrosshairHaptic);
      }
    };

    // `startsTouch` marks the update of a touch that may show the crosshair
    // (a long press or a tap). A drag that brings a hidden crosshair back,
    // e.g. from the price axis, is not a new touch.
    const updateCrosshair = (x: number, y: number, startsTouch: boolean) => {
      'worklet';

      if (hasMultipleCrosshairTouches.value) {
        return;
      }

      const runtime = chartRuntime.value;
      const chartWidth = getTradingViewNativeChartWidth(
        runtime.size.width,
        priceAxisWidth.value,
      );
      const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
        chartWidth,
        height: runtime.size.height,
        pointCount: runtime.points.length,
        timeAxisHeight: 0,
        type: 'crosshairMoved',
        x,
        y,
      });
      const nextRuntime = {
        ...runtime,
        ...nextRuntimeState,
      };
      chartRuntime.value = nextRuntime;
      if (isVibrationEnabled) {
        vibrateOnCrosshairCandleChange(
          startsTouch && !runtime.crosshair.visible,
          nextRuntime,
          chartWidth,
        );
      }
    };

    const hideCrosshair = () => {
      'worklet';

      cancelAnimation(crosshairIdleTimer);
      const runtime = chartRuntime.value;
      chartRuntime.value = {
        ...runtime,
        ...reduceTradingViewNativeChartRuntime(runtime, {
          type: 'crosshairHidden',
        }),
      };
    };

    const hideCrosshairWhenIdle = () => {
      'worklet';

      // Assigning the next animation ends the one still waiting.
      crosshairIdleTimer.value = 0;
      crosshairIdleTimer.value = withDelay(
        TRADING_VIEW_NATIVE_CROSSHAIR_IDLE_HIDE_DELAY,
        withTiming(1, { duration: 0 }, (finished) => {
          'worklet';

          if (finished) hideCrosshair();
        }),
        // The wait is a timer, not motion. Reduce Motion skips delays, which
        // would hide the crosshair as the finger lifts.
        ReduceMotion.Never,
      );
    };

    const onCrosshairTouchesDown = (
      event: GestureTouchEvent,
      stateManager: GestureStateManager,
    ) => {
      'worklet';

      if (event.numberOfTouches === 1) {
        hasMultipleCrosshairTouches.value = false;
        isCrosshairTouchLifted.value = false;
      } else if (event.numberOfTouches > 1) {
        // Keep crosshair callbacks blocked until a new touch sequence begins.
        hasMultipleCrosshairTouches.value = true;
        hideCrosshair();
        stateManager.fail();
        return;
      }

      const touch = event.changedTouches[0];
      if (
        touch &&
        (isNavigationEdgeTouch(touch.absoluteX) ||
          isPriceAxisTouch(touch.x, touch.y) ||
          isTimeAxisTouch(touch.x, touch.y))
      ) {
        stateManager.fail();
      }
    };

    const getSubIndicatorSettingsTarget = (x: number, y: number) => {
      'worklet';

      const runtime = chartRuntime.value;
      const chartWidth = getTradingViewNativeChartWidth(
        runtime.size.width,
        priceAxisWidth.value,
      );
      const priceAxisX =
        TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING + chartWidth;
      const crosshairPointIndex =
        runtime.crosshair.visible && isCrosshairEnabled
          ? getTradingViewNativePointIndexAtX({
              initialRightOffset: runtime.viewport.initialRightOffset,
              offset: runtime.viewport.offset,
              pointCount: runtime.points.length,
              priceAxisX,
              x: runtime.crosshair.x,
              zoomScale: runtime.viewport.zoomScale,
            })
          : null;
      const pointIndex = crosshairPointIndex ?? runtime.points.length - 1;
      const regions = getTradingViewNativeSubIndicatorLegendHitRegions({
        height: runtime.size.height,
        measureTextWidth: (text) =>
          measureChartTextWidth(text, 'legend', resources.value),
        panes: runtime.subIndicatorPanes,
        timeAxisAboveIndicators: true,
        pointIndex,
        priceAxisX,
        timeAxisHeight,
      });
      return getTradingViewNativeSubIndicatorLegendPaneAtPoint({
        regions,
        x,
        y,
      });
    };

    const crosshairGesture = Gesture.Pan()
      .enabled(isCrosshairEnabled)
      .activateAfterLongPress(TRADING_VIEW_NATIVE_CROSSHAIR_LONG_PRESS_DURATION)
      .maxPointers(1)
      .onTouchesDown(onCrosshairTouchesDown)
      .onTouchesUp(() => {
        'worklet';

        isCrosshairTouchLifted.value = true;
      })
      .onStart((event) => {
        'worklet';
        setInteraction(1, true);
        isLongPressCrosshairStarted.value = true;

        cancelAnimation(decayOffset);
        cancelAnimation(crosshairIdleTimer);
        updateCrosshair(event.x, event.y, true);
      })
      .onUpdate((event) => {
        'worklet';

        updateCrosshair(event.x, event.y, false);
      })
      .onFinalize((_event, success) => {
        'worklet';
        setInteraction(1, false);
        const didStart = isLongPressCrosshairStarted.value;
        isLongPressCrosshairStarted.value = false;

        if (success && !holdToInspect) {
          hideCrosshairWhenIdle();
          return;
        }
        // With click interaction a tap fails the long press first and the
        // tap gesture then shows or dismisses the crosshair, so a press that
        // never started must leave it alone. Without click interaction, a
        // tap still dismisses the crosshair.
        if (!didStart && isClickInteractionEnabled) {
          return;
        }
        // A drag fails the long press with the finger still down. A crosshair
        // left on the chart stays there for the pan to move.
        if (
          !didStart &&
          keepsCrosshairAfterRelease &&
          !isCrosshairTouchLifted.value
        ) {
          return;
        }
        hideCrosshair();
      });

    const tapCrosshairGesture = Gesture.Tap()
      .enabled(isCrosshairEnabled && isClickInteractionEnabled)
      // Pans wait for this tap to fail, so a drag must fail it quickly.
      .maxDistance(TRADING_VIEW_NATIVE_CROSSHAIR_TAP_MAX_DISTANCE)
      .onTouchesDown(onCrosshairTouchesDown)
      .onEnd((event, success) => {
        'worklet';

        if (!success) {
          return;
        }
        // A tap shows the crosshair and the next one dismisses it.
        if (chartRuntime.value.crosshair.visible) {
          hideCrosshair();
          return;
        }
        cancelAnimation(decayOffset);
        updateCrosshair(event.x, event.y, true);
        hideCrosshairWhenIdle();
      });

    const subIndicatorSettingsGesture = Gesture.Tap()
      .maxDistance(TRADING_VIEW_NATIVE_SUB_INDICATOR_LEGEND_TAP_MAX_DISTANCE)
      .onTouchesDown((event, stateManager) => {
        'worklet';

        const touch = event.changedTouches[0];
        pressedSubIndicatorSettingsTarget.value =
          touch && !isNavigationEdgeTouch(touch.absoluteX)
            ? getSubIndicatorSettingsTarget(touch.x, touch.y)
            : null;
        if (pressedSubIndicatorSettingsTarget.value === null) {
          stateManager.fail();
        }
      })
      .onEnd((_event, success) => {
        'worklet';

        const target = pressedSubIndicatorSettingsTarget.value;
        if (success && target) {
          scheduleOnRN(
            onSubIndicatorSettingsPress,
            target.indicator,
            target.instanceId,
          );
        }
      })
      .onFinalize(() => {
        'worklet';

        pressedSubIndicatorSettingsTarget.value = null;
      });

    // Leave vertical drags available to the enclosing page.
    const panGesture = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .maxPointers(1)
      .onTouchesDown((event, stateManager) => {
        'worklet';

        const touch = event.changedTouches[0];
        if (
          touch &&
          (isNavigationEdgeTouch(touch.absoluteX) ||
            isPriceAxisTouch(touch.x, touch.y) ||
            isTimeAxisTouch(touch.x, touch.y))
        ) {
          stateManager.fail();
        }
      })
      .onBegin(() => {
        'worklet';

        cancelAnimation(decayOffset);
      })
      .onStart((event) => {
        'worklet';
        setInteraction(2, true);
        // While the crosshair is on the chart a drag moves it: the chart
        // stays where it is until the crosshair is dismissed.
        isPanMovingCrosshair.value =
          keepsCrosshairAfterRelease && chartRuntime.value.crosshair.visible;
        if (isPanMovingCrosshair.value) {
          cancelAnimation(crosshairIdleTimer);
          updateCrosshair(event.x, event.y, false);
          return;
        }
        notifyChartDragStart();

        // Discard movement accumulated while the page decided the drag direction.
        panStartTranslationX.value = shouldWaitForPageScroll
          ? event.translationX
          : 0;
        const runtime = chartRuntime.value;
        const nextChartWidth = getTradingViewNativeChartWidth(
          runtime.size.width,
          priceAxisWidth.value,
        );
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          chartWidth: nextChartWidth,
          hideCrosshair: true,
          offset: runtime.viewport.offset,
          pointCount: runtime.points.length,
          type: 'panMoved',
        });
        const startOffset = nextRuntimeState.viewport.offset;
        decayOffset.value = startOffset;
        chartRuntime.value = {
          ...runtime,
          ...nextRuntimeState,
          panGesture: {
            startOffset,
            translationX: 0,
          },
        };
      })
      .onUpdate((event) => {
        'worklet';

        if (isPanMovingCrosshair.value) {
          updateCrosshair(event.x, event.y, false);
          return;
        }
        const runtime = chartRuntime.value;
        const translationX = event.translationX - panStartTranslationX.value;
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          chartWidth: getTradingViewNativeChartWidth(
            runtime.size.width,
            priceAxisWidth.value,
          ),
          hideCrosshair: true,
          offset:
            runtime.panGesture.startOffset +
            translationX * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
          pointCount: runtime.points.length,
          type: 'panMoved',
        });
        const nextOffset = nextRuntimeState.viewport.offset;
        decayOffset.value = nextOffset;
        chartRuntime.value = {
          ...runtime,
          ...nextRuntimeState,
          panGesture: {
            ...runtime.panGesture,
            startOffset:
              getTradingViewNativePanStartOffsetAfterViewportPreservation({
                currentTranslationX: translationX,
                dragRatio: TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
                preservedOffset: nextOffset,
              }),
            translationX,
          },
        };
      })
      .onEnd((event) => {
        'worklet';

        if (isPanMovingCrosshair.value) {
          return;
        }
        if (Math.abs(event.velocityX) >= MIN_FLING_VELOCITY) {
          const runtime = chartRuntime.value;
          const { minOffset, maxOffset } = getTradingViewNativePanOffsetBounds({
            ...runtime.viewport,
            chartWidth: getTradingViewNativeChartWidth(
              runtime.size.width,
              priceAxisWidth.value,
            ),
            pointCount: runtime.points.length,
          });
          decayOffset.value = withDecay({
            clamp: [minOffset, maxOffset],
            deceleration: PAN_DECELERATION,
            velocity: event.velocityX * TRADING_VIEW_NATIVE_PAN_DRAG_RATIO,
          });
        }
      })
      .onFinalize(() => {
        'worklet';
        setInteraction(2, false);
        if (isPanMovingCrosshair.value) {
          isPanMovingCrosshair.value = false;
          if (chartRuntime.value.crosshair.visible) hideCrosshairWhenIdle();
        }

        const runtime = chartRuntime.value;
        chartRuntime.value = {
          ...runtime,
          panGesture: {
            ...runtime.panGesture,
            translationX: 0,
          },
        };
      });

    if (shouldWaitForPageScroll) {
      // The page already selects the direction. An independent Y failure could
      // reject the same diagonal move that failed the page's X threshold.
      panGesture.requireExternalGestureToFail(...headerScrollGestures);
    } else {
      panGesture.failOffsetY([-12, 12]);
    }

    const timeAxisScaleGesture = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-12, 12])
      .maxPointers(1)
      .onTouchesDown((event, stateManager) => {
        'worklet';

        const touch = event.changedTouches[0];
        if (
          !touch ||
          isNavigationEdgeTouch(touch.absoluteX) ||
          !isTimeAxisTouch(touch.x, touch.y)
        ) {
          stateManager.fail();
        }
      })
      .onStart((event) => {
        'worklet';
        setInteraction(4, true);
        notifyChartDragStart();

        cancelAnimation(decayOffset);
        const runtime = chartRuntime.value;
        const chartWidth = getTradingViewNativeChartWidth(
          runtime.size.width,
          priceAxisWidth.value,
        );
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          chartWidth,
          hideCrosshair: true,
          offset: runtime.viewport.offset,
          pointCount: runtime.points.length,
          type: 'panMoved',
        });
        const startOffset = nextRuntimeState.viewport.offset;
        const startX = event.x - TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING;
        decayOffset.value = startOffset;
        chartRuntime.value = {
          ...runtime,
          ...nextRuntimeState,
          timeAxisScaleGesture: {
            chartWidth,
            currentX: startX,
            isActive: true,
            startOffset,
            startX,
            startZoomScale: nextRuntimeState.viewport.zoomScale,
          },
        };
      })
      .onUpdate((event) => {
        'worklet';

        const runtime = chartRuntime.value;
        const gesture = runtime.timeAxisScaleGesture;
        const chartWidth = getTradingViewNativeChartWidth(
          runtime.size.width,
          priceAxisWidth.value,
        );
        const currentX = event.x - TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING;
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          anchorX: chartWidth,
          baseViewport: {
            offset: gesture.startOffset,
            zoomScale: gesture.startZoomScale,
          },
          chartWidth,
          hideCrosshair: true,
          nextZoomScale: getTradingViewNativeTimeAxisZoomScaleAfterDrag({
            chartWidth: gesture.chartWidth,
            currentX,
            startX: gesture.startX,
            startZoomScale: gesture.startZoomScale,
          }),
          pointCount: runtime.points.length,
          type: 'zoomed',
        });
        decayOffset.value = nextRuntimeState.viewport.offset;
        chartRuntime.value = {
          ...runtime,
          ...nextRuntimeState,
          timeAxisScaleGesture: {
            ...gesture,
            currentX,
            startOffset: nextRuntimeState.viewport.offset,
            startX: currentX,
            startZoomScale: nextRuntimeState.viewport.zoomScale,
          },
        };
      })
      .onFinalize(() => {
        'worklet';
        setInteraction(4, false);

        const runtime = chartRuntime.value;
        chartRuntime.value = {
          ...runtime,
          timeAxisScaleGesture: {
            ...runtime.timeAxisScaleGesture,
            isActive: false,
          },
        };
      });

    const pinchGesture = Gesture.Pinch()
      .onStart((event) => {
        'worklet';
        setInteraction(8, true);
        notifyChartDragStart();

        cancelAnimation(decayOffset);
        const runtime = chartRuntime.value;
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          chartWidth: getTradingViewNativeChartWidth(
            runtime.size.width,
            priceAxisWidth.value,
          ),
          hideCrosshair: true,
          offset: runtime.viewport.offset,
          pointCount: runtime.points.length,
          type: 'panMoved',
        });
        const startOffset = nextRuntimeState.viewport.offset;
        decayOffset.value = startOffset;
        chartRuntime.value = {
          ...runtime,
          ...nextRuntimeState,
          pinchGesture: {
            anchorX:
              event.focalX - TRADING_VIEW_NATIVE_CHART_HORIZONTAL_PADDING,
            currentScale: event.scale,
            isActive: true,
            scaleBaseline: event.scale,
            startOffset,
            startZoomScale: runtime.viewport.zoomScale,
          },
        };
      })
      .onUpdate((event) => {
        'worklet';

        const runtime = chartRuntime.value;
        const relativeScale = getTradingViewNativeRelativePinchScale({
          baselineScale: runtime.pinchGesture.scaleBaseline,
          gestureScale: event.scale,
        });
        const nextRuntimeState = reduceTradingViewNativeChartRuntime(runtime, {
          anchorX: runtime.pinchGesture.anchorX,
          baseViewport: {
            offset: runtime.pinchGesture.startOffset,
            zoomScale: runtime.pinchGesture.startZoomScale,
          },
          chartWidth: getTradingViewNativeChartWidth(
            runtime.size.width,
            priceAxisWidth.value,
          ),
          hideCrosshair: true,
          nextZoomScale: runtime.pinchGesture.startZoomScale * relativeScale,
          pointCount: runtime.points.length,
          type: 'zoomed',
        });
        decayOffset.value = nextRuntimeState.viewport.offset;
        chartRuntime.value = {
          ...runtime,
          ...nextRuntimeState,
          pinchGesture: {
            ...runtime.pinchGesture,
            currentScale: event.scale,
            scaleBaseline: event.scale,
            startOffset: nextRuntimeState.viewport.offset,
            startZoomScale: nextRuntimeState.viewport.zoomScale,
          },
        };
      })
      .onFinalize(() => {
        'worklet';
        setInteraction(8, false);

        const runtime = chartRuntime.value;
        chartRuntime.value = {
          ...runtime,
          pinchGesture: {
            ...runtime.pinchGesture,
            currentScale: 1,
            isActive: false,
            scaleBaseline: 1,
          },
        };
      });

    return Gesture.Exclusive(
      subIndicatorSettingsGesture,
      crosshairGesture,
      priceAxisResetGesture,
      tapCrosshairGesture,
      Gesture.Race(
        priceAxisScaleGesture,
        timeAxisScaleGesture,
        panGesture,
        pinchGesture,
      ),
    );
  }, [
    activeGestures,
    isLongPressCrosshairStarted,
    isCrosshairTouchLifted,
    isPanMovingCrosshair,
    crosshairIdleTimer,
    keepsCrosshairAfterRelease,
    panStartTranslationX,
    chartRuntime,
    decayOffset,
    hasMultipleCrosshairTouches,
    headerScrollGestures,
    excludeStartEdgeWidth,
    isRTL,
    windowWidth,
    shouldWaitForPageScroll,
    isClickInteractionEnabled,
    holdToInspect,
    isCrosshairEnabled,
    isVibrationEnabled,
    crosshairHapticPointIndex,
    handleCrosshairHaptic,
    onChartDragStart,
    onSubIndicatorSettingsPress,
    onInteractionChange,
    pressedSubIndicatorSettingsTarget,
    priceAxisResetGesture,
    priceAxisScaleGesture,
    priceAxisWidth,
    resources,
    timeAxisHeight,
  ]);
}
