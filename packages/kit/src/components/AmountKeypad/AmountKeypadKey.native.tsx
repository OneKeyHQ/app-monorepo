import { memo, useCallback, useMemo } from 'react';

import { Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { Icon, SizableText, Stack, useTheme } from '@onekeyhq/components';

import {
  AMOUNT_KEYPAD_CLEAR_DELAY_MS,
  getAmountKeypadDigitSize,
  getAmountKeypadRowHeight,
} from './AmountKeypadKey.types';

import type { IAmountKeypadKeyProps } from './AmountKeypadKey.types';

// A press that travels further than this is a drag, not a key
const RELEASE_MAX_DISTANCE = 10;
// A digit held before lifting still types (only backspace has a long press)
const RELEASE_MAX_HOLD_MS = 10_000;

const styles = StyleSheet.create({
  key: { flex: 1, padding: 4 },
  // Fully rounded: the radius clamps to half the surface height
  surface: { ...StyleSheet.absoluteFill, borderRadius: 9999 },
  dot: { width: 6, height: 6, borderRadius: 3 },
});

export const AmountKeypadKey = memo(function AmountKeypadKey({
  value,
  label,
  clearLabel,
  separator,
  size,
  activation,
  disabled,
  dimmed,
  onPress,
  onClear,
}: IAmountKeypadKeyProps) {
  const theme = useTheme();
  const pressed = useSharedValue(0);
  const press = useCallback(() => onPress(value), [onPress, value]);
  const gesture = useMemo(() => {
    // The highlight stays on the UI thread, independent of the page's next
    // render; it fades out on an ease-out curve.
    const key =
      activation === 'release'
        ? Gesture.Tap()
            .enabled(!disabled)
            .maxDistance(RELEASE_MAX_DISTANCE)
            // Held this long, backspace clears instead of deleting
            .maxDuration(
              value === 'backspace'
                ? AMOUNT_KEYPAD_CLEAR_DELAY_MS
                : RELEASE_MAX_HOLD_MS,
            )
            .onBegin(() => {
              pressed.value = 1;
            })
            .onEnd((_event, success) => {
              if (success) runOnJS(press)();
            })
            .onFinalize(() => {
              pressed.value = withTiming(0, {
                duration: 120,
                easing: Easing.out(Easing.quad),
              });
            })
        : Gesture.LongPress()
            .enabled(!disabled)
            .minDuration(0)
            .shouldCancelWhenOutside(true)
            .onStart(() => {
              pressed.value = 1;
              runOnJS(press)();
            })
            .onFinalize(() => {
              pressed.value = withTiming(0, {
                duration: 120,
                easing: Easing.out(Easing.quad),
              });
            });
    if (value !== 'backspace') return key;
    const clear = Gesture.LongPress()
      .enabled(!disabled)
      .minDuration(AMOUNT_KEYPAD_CLEAR_DELAY_MS)
      .shouldCancelWhenOutside(true)
      .onStart(() => runOnJS(onClear)());
    return Gesture.Simultaneous(key, clear);
  }, [activation, disabled, onClear, press, pressed, value]);
  const feedbackStyle = useAnimatedStyle(() => ({ opacity: pressed.value }));
  const actions = useMemo(() => {
    // TalkBack activates a key through 'activate'. iOS lists every action as
    // a custom one VoiceOver offers by name, while its double tap arrives
    // through onAccessibilityTap, so there only backspace's "clear" is listed
    const activate =
      Platform.OS === 'android' ? [{ name: 'activate' as const }] : [];
    return value === 'backspace'
      ? [...activate, { name: 'clear', label: clearLabel }]
      : activate;
  }, [clearLabel, value]);

  let face;
  if (value === 'backspace') {
    // A bare chevron about as tall as the digits' caps
    face = <Icon name="ChevronLeftOutline" size="$6" color="$text" />;
  } else if (value === '.' && separator === '.') {
    face = <View style={[styles.dot, { backgroundColor: theme.text.val }]} />;
  } else {
    face = (
      <SizableText size={getAmountKeypadDigitSize(size)} fontWeight="500">
        {value === '.' ? separator : value}
      </SizableText>
    );
  }

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        testID={`amount-keypad-key-${value === '.' ? 'decimal' : value}`}
        style={[styles.key, { height: getAmountKeypadRowHeight(size) }]}
        accessible
        // A keyboard key, so VoiceOver's touch typing works on it
        accessibilityRole="keyboardkey"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        // Fabric's default VoiceOver activation uses this callback, while
        // TalkBack activation is delivered through the action below.
        onAccessibilityTap={disabled ? undefined : press}
        accessibilityActions={actions}
        onAccessibilityAction={
          disabled
            ? undefined
            : (event) => {
                if (event.nativeEvent.actionName === 'activate') press();
                if (event.nativeEvent.actionName === 'clear') onClear();
              }
        }
      >
        <Stack
          flex={1}
          alignItems="center"
          justifyContent="center"
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Animated.View
            style={[
              styles.surface,
              { backgroundColor: theme.bgStrong.val },
              feedbackStyle,
            ]}
          />
          <Stack
            // Only these two keys dim independently. Keep their faces mounted
            // across both states, even when the keypad itself stays enabled.
            collapsable={
              Platform.OS === 'android' &&
              (value === '.' || value === 'backspace')
                ? false
                : undefined
            }
            opacity={dimmed ? 0.3 : 1}
          >
            {face}
          </Stack>
        </Stack>
      </Animated.View>
    </GestureDetector>
  );
});
