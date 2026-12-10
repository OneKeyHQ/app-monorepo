import { useCallback, useEffect, useMemo, useRef } from 'react';

import { colord } from 'colord';
import { StyleSheet, TextInput, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  ReduceMotion,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import {
  Haptics,
  ImpactFeedbackStyle,
  LinearGradient,
  useTheme,
} from '@onekeyhq/components';

import {
  DOTTED_ACTIVE_SCALE,
  DOTTED_BUBBLE_EDGE_INSET,
  DOTTED_BUBBLE_HEIGHT,
  DOTTED_BUBBLE_PATH,
  DOTTED_BUBBLE_WIDTH,
} from './dottedSliderConstants';
import { DottedSliderTrack } from './DottedSliderTrack.native';
import { resolveDottedSliderColor } from './dottedSliderUtils';

import type { IDottedSliderProps } from './DottedSlider';
import type { AccessibilityActionEvent, LayoutChangeEvent } from 'react-native';

const AnimatedTextInput = Animated.createAnimatedComponent(TextInput);

const THUMB_SIZE = 28;
const TRACK_HEIGHT = 28;
const TRACK_INSET = TRACK_HEIGHT / 2;
const CONTAINER_HEIGHT = 44;
const TRACK_TOP = (CONTAINER_HEIGHT - TRACK_HEIGHT) / 2;
const HAPTIC_INTERVAL_MS = 50;
const BUBBLE_HOLD_MS = 500;
const GRADIENT_START = { x: 0, y: 0.5 };
const GRADIENT_END = { x: 1, y: 0.5 };
const styles = StyleSheet.create({
  container: { height: CONTAINER_HEIGHT, width: '100%' },
  disabled: { opacity: 0.5 },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: TRACK_TOP,
    height: TRACK_HEIGHT,
    borderRadius: 999,
    overflow: 'hidden',
  },
  fill: {
    width: '100%',
    height: TRACK_HEIGHT,
    borderTopLeftRadius: TRACK_HEIGHT / 2,
    borderBottomLeftRadius: TRACK_HEIGHT / 2,
    overflow: 'hidden',
  },
  thumb: {
    position: 'absolute',
    top: (CONTAINER_HEIGHT - THUMB_SIZE) / 2,
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    padding: 3,
  },
  thumbFace: {
    flex: 1,
    borderRadius: (THUMB_SIZE - 6) / 2,
  },
  bubble: {
    position: 'absolute',
    bottom: CONTAINER_HEIGHT - TRACK_TOP,
    width: DOTTED_BUBBLE_WIDTH,
    height: DOTTED_BUBBLE_HEIGHT,
    paddingTop: 2,
    alignItems: 'center',
  },
  bubbleText: {
    fontSize: 10,
    fontWeight: '600',
    height: 16,
    width: '100%',
    padding: 0,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
});
const accessibilityActions = [{ name: 'increment' }, { name: 'decrement' }];

export function DottedSlider({
  'aria-label': accessibilityLabel,
  value,
  onChange,
  min = 0,
  max = 100,
  segments,
  disabled = false,
  activeColor,
  showBubble = true,
  snapTapToSegment = false,
  onSlideStart,
  onSlideComplete,
  onSlideCancel,
}: IDottedSliderProps) {
  const theme = useTheme();
  const color = useMemo(
    () =>
      resolveDottedSliderColor(
        activeColor ?? theme.bgPrimary.val,
        theme.neutral3.val,
        theme.bgApp.val,
      ),
    [activeColor, theme.bgPrimary.val, theme.neutral3.val, theme.bgApp.val],
  );
  const range = max - min;
  const position = useSharedValue(Math.max(min, Math.min(max, value)));
  const width = useSharedValue(0);
  const dragging = useSharedValue(false);
  const bubbleOpacity = useSharedValue(0);
  const lastEmitted = useSharedValue(value);
  const panActivated = useSharedValue(false);
  const startingPosition = useSharedValue(value);
  const startingValue = useSharedValue(value);
  const dragProgress = useDerivedValue<number>(() =>
    withTiming(dragging.value ? 1 : 0, {
      duration: 180,
      easing: Easing.out(Easing.cubic),
    }),
  );
  const initialBubbleText = useRef(`${Math.round(value)}%`).current;
  const lastHapticTimeRef = useRef(0);
  const callbacksRef = useRef({
    onChange,
    onSlideStart,
    onSlideComplete,
    onSlideCancel,
  });
  useEffect(() => {
    callbacksRef.current = {
      onChange,
      onSlideStart,
      onSlideComplete,
      onSlideCancel,
    };
  }, [onChange, onSlideStart, onSlideComplete, onSlideCancel]);
  const emit = useCallback((next: number) => {
    const now = Date.now();
    if (now - lastHapticTimeRef.current >= HAPTIC_INTERVAL_MS) {
      lastHapticTimeRef.current = now;
      Haptics.impact(ImpactFeedbackStyle.Medium);
    }
    callbacksRef.current.onChange(next);
  }, []);
  const start = useCallback(() => callbacksRef.current.onSlideStart?.(), []);
  const complete = useCallback(
    () => callbacksRef.current.onSlideComplete?.(),
    [],
  );
  const restore = useCallback((next: number, changed: boolean) => {
    if (callbacksRef.current.onSlideCancel)
      callbacksRef.current.onSlideCancel();
    else if (changed) callbacksRef.current.onChange(next);
  }, []);
  useEffect(() => {
    if (!dragging.value) {
      position.value = Math.max(min, Math.min(max, value));
      lastEmitted.value = value;
    }
  }, [value, min, max, dragging, position, lastEmitted]);
  const onLayout = useCallback(
    (event: LayoutChangeEvent) => {
      width.value = event.nativeEvent.layout.width;
    },
    [width],
  );
  const gesture = useMemo(() => {
    const commit = () => {
      'worklet';
      const next = Math.max(min, Math.min(max, Math.round(position.value)));
      if (!panActivated.value || next !== lastEmitted.value) {
        lastEmitted.value = next;
        runOnJS(emit)(next);
      }
    };
    const update = (x: number, snap: boolean, shouldCommit = true) => {
      'worklet';
      // The gesture surface stays fixed while its contents grow around the center.
      const localX =
        (x - width.value / 2) /
          (1 + dragProgress.value * (DOTTED_ACTIVE_SCALE - 1)) +
        width.value / 2;
      const travel = Math.max(1, width.value - TRACK_INSET * 2);
      let fraction = Math.max(0, Math.min(1, (localX - TRACK_INSET) / travel));
      if (snap && segments > 0) {
        const nearest = Math.round(fraction * segments) / segments;
        // Keep a generous 24pt mark target, with free space between close marks.
        const hitRadius = Math.min(12, (travel / segments) * 0.2);
        if (Math.abs(fraction - nearest) * travel <= hitRadius)
          fraction = nearest;
      }
      const nextPosition = Math.max(min, Math.min(max, min + fraction * range));
      // Keep motion continuous on the UI thread; only quantize business values.
      position.value = nextPosition;
      if (shouldCommit) commit();
    };
    const finish = (success: boolean) => {
      'worklet';
      if (!success) {
        position.value = startingPosition.value;
        const changed = lastEmitted.value !== startingValue.value;
        lastEmitted.value = startingValue.value;
        runOnJS(restore)(startingValue.value, changed);
      }
      bubbleOpacity.value = success
        ? withDelay(
            BUBBLE_HOLD_MS,
            withTiming(0, { duration: 150 }),
            ReduceMotion.Never,
          )
        : 0;
      dragging.value = false;
      runOnJS(complete)();
    };
    const pan = Gesture.Pan()
      .enabled(!disabled)
      .minDistance(4)
      .onBegin((event) => {
        bubbleOpacity.value = 1;
        startingPosition.value = position.value;
        startingValue.value = lastEmitted.value;
        dragging.value = true;
        panActivated.value = false;
        runOnJS(start)();
        // Preview immediately, but only recognized taps or drags change the form.
        update(event.x, snapTapToSegment, false);
      })
      .onStart((event) => {
        if (!dragging.value) {
          bubbleOpacity.value = 1;
          dragging.value = true;
          runOnJS(start)();
        }
        panActivated.value = true;
        update(event.x, false);
      })
      .onUpdate((event) => {
        update(event.x, false);
      })
      .onEnd((event, success) => {
        if (success) update(event.x, false);
      })
      .onFinalize((_event, success) => {
        if (panActivated.value) finish(success);
      });
    const tap = Gesture.Tap()
      .enabled(!disabled)
      .onEnd((_event, success) => {
        // Keep the press preview stable while the track grows under the finger.
        if (success) commit();
      })
      .onFinalize((_event, success) => {
        if (!panActivated.value) finish(success);
      });
    return Gesture.Race(pan, tap);
  }, [
    bubbleOpacity,
    disabled,
    dragProgress,
    dragging,
    emit,
    lastEmitted,
    panActivated,
    max,
    min,
    position,
    range,
    restore,
    segments,
    snapTapToSegment,
    start,
    startingPosition,
    startingValue,
    complete,
    width,
  ]);
  const fillStyle = useAnimatedStyle(() => {
    const fraction = range > 0 ? (position.value - min) / range : 0;
    let fillWidth =
      TRACK_INSET + fraction * Math.max(0, width.value - TRACK_INSET * 2);
    if (Math.round(position.value) <= min) fillWidth = 0;
    // End beneath the thumb center so only the thumb draws the rounded cap.
    return { width: fillWidth };
  });
  const bubbleTextProps = useAnimatedProps(() => {
    const text = `${Math.round(position.value)}%`;
    return { text, defaultValue: text };
  });
  const thumbStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX:
          TRACK_INSET -
          THUMB_SIZE / 2 +
          (range > 0
            ? ((position.value - min) / range) *
              Math.max(0, width.value - TRACK_INSET * 2)
            : 0),
      },
    ],
  }));
  const visualStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + dragProgress.value * (DOTTED_ACTIVE_SCALE - 1) }],
  }));
  const animatedVisualStyle = useMemo(
    () => [StyleSheet.absoluteFill, visualStyle],
    [visualStyle],
  );
  const bubbleStyle = useAnimatedStyle(() => ({
    opacity: disabled ? 0 : bubbleOpacity.value,
    transform: [
      {
        translateX: Math.max(
          DOTTED_BUBBLE_EDGE_INSET,
          Math.min(
            width.value - DOTTED_BUBBLE_WIDTH - DOTTED_BUBBLE_EDGE_INSET,
            TRACK_INSET +
              (range > 0 ? (position.value - min) / range : 0) *
                Math.max(0, width.value - TRACK_INSET * 2) -
              DOTTED_BUBBLE_WIDTH,
          ),
        ),
      },
    ],
  }));
  const onAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (disabled) return;
      const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
      const next = Math.max(
        min,
        Math.min(
          max,
          value + direction * (segments > 0 ? range / segments : 1),
        ),
      );
      position.value = next;
      emit(next);
    },
    [disabled, emit, max, min, position, range, segments, value],
  );
  const containerStyle = useMemo(
    () => [styles.container, disabled ? styles.disabled : undefined],
    [disabled],
  );
  const trackStyle = useMemo(
    () => [styles.track, { backgroundColor: theme.neutral2.val }],
    [theme.neutral2.val],
  );
  const filledStyle = useMemo(
    () => [styles.fill, { backgroundColor: color }, fillStyle],
    [color, fillStyle],
  );
  const fillColors = useMemo(
    () => [
      resolveDottedSliderColor(
        colord(color).alpha(0.75).toRgbString(),
        theme.neutral3.val,
        theme.bgApp.val,
      ),
      color,
    ],
    [color, theme.neutral3.val, theme.bgApp.val],
  );
  const handleStyle = useMemo(
    () => [styles.thumb, { backgroundColor: color }, thumbStyle],
    [color, thumbStyle],
  );
  const thumbFaceStyle = useMemo(
    () => [styles.thumbFace, { backgroundColor: theme.bg.val }],
    [theme.bg.val],
  );
  const tooltipStyle = useMemo(
    () => [styles.bubble, bubbleStyle],
    [bubbleStyle],
  );
  const bubbleTextStyle = useMemo(
    () => [styles.bubbleText, { color: theme.text.val }],
    [theme.text.val],
  );
  const activeTextColor = colord(color).isLight() ? '#000000' : '#FFFFFF';
  const accessibilityValue = useMemo(
    () => ({ min, max, now: value, text: `${Math.round(value)}%` }),
    [min, max, value],
  );
  const accessibilityState = useMemo(() => ({ disabled }), [disabled]);
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={containerStyle}
        onLayout={onLayout}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={accessibilityValue}
        accessibilityState={accessibilityState}
        accessibilityActions={accessibilityActions}
        onAccessibilityAction={onAccessibilityAction}
      >
        <Animated.View pointerEvents="none" style={animatedVisualStyle}>
          <View pointerEvents="none" style={trackStyle}>
            <Animated.View style={filledStyle}>
              <LinearGradient
                flex={1}
                mr={THUMB_SIZE / 2}
                colors={fillColors}
                start={GRADIENT_START}
                end={GRADIENT_END}
              />
            </Animated.View>
            <DottedSliderTrack
              color={theme.textSubdued.val}
              segments={segments}
              thumbInset={TRACK_INSET}
              height={TRACK_HEIGHT}
              min={min}
              max={max}
              position={position}
              dragProgress={dragProgress}
              activeTextColor={activeTextColor}
            />
          </View>
          <Animated.View pointerEvents="none" style={handleStyle}>
            <View style={thumbFaceStyle} />
          </Animated.View>
          {showBubble ? (
            <Animated.View pointerEvents="none" style={tooltipStyle}>
              <Svg
                width={DOTTED_BUBBLE_WIDTH}
                height={DOTTED_BUBBLE_HEIGHT}
                style={StyleSheet.absoluteFill}
              >
                <Path d={DOTTED_BUBBLE_PATH} fill={theme.neutral3.val} />
              </Svg>
              <AnimatedTextInput
                style={bubbleTextStyle}
                animatedProps={bubbleTextProps}
                defaultValue={initialBubbleText}
                editable={false}
                accessible={false}
                caretHidden
                underlineColorAndroid="transparent"
              />
            </Animated.View>
          ) : null}
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}
