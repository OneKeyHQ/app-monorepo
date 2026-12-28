import { useEffect } from 'react';
import type { ReactNode } from 'react';

import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { YStack } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// The keypad rises as the system keyboard does (Swap's keypad): a quick
// ease-out up, a little quicker down
const RISE_MS = 250;
const FALL_MS = 200;
const EASE_CURVE = [0.32, 0.72, 0, 1] as const;

const styles = StyleSheet.create({
  zone: { justifyContent: 'flex-end' },
  clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  keypad: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});

// A page's bottom block (its steps and its button) with an in-app keypad that
// comes up over it only while the amount is being typed, as the system
// keyboard covers what is under it. The block stays where it is; the zone
// grows past it just for the rest of the keypad, so the page above ends at the
// keypad's top. Measured while lowered, the keypad always comes up whole.
export function AmountKeypadCover({
  raised,
  keypad,
  children,
}: {
  raised: boolean;
  // The AmountKeypadPanel
  keypad: ReactNode;
  // The page's own block
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(raised ? 1 : 0);
  const keypadHeight = useSharedValue(0);
  useEffect(() => {
    let duration = raised ? RISE_MS : FALL_MS;
    if (reduceMotion) duration = 0;
    progress.value = withTiming(raised ? 1 : 0, {
      duration,
      easing: Easing.bezier(...EASE_CURVE),
    });
  }, [progress, raised, reduceMotion]);
  const zoneStyle = useAnimatedStyle(() => ({
    minHeight: progress.value * keypadHeight.value,
  }));
  // It takes no press until the keypad is all the way down: one meant for a
  // key still sliding away must not land on the button behind it
  const contentStyle = useAnimatedStyle(() => ({
    pointerEvents: progress.value > 0 ? 'none' : 'auto',
  }));
  // Lowered or not measured yet, it isn't drawn
  const keypadStyle = useAnimatedStyle(() => ({
    opacity: progress.value > 0 && keypadHeight.value > 0 ? 1 : 0,
    transform: [{ translateY: (1 - progress.value) * keypadHeight.value }],
  }));

  return (
    <Animated.View style={[styles.zone, zoneStyle]}>
      <Animated.View
        // Under the keypad it's out of sight: screen readers skip it too, or
        // what they press there would land on a key
        accessibilityElementsHidden={raised}
        importantForAccessibility={raised ? 'no-hide-descendants' : 'auto'}
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        style={contentStyle}
      >
        {children}
      </Animated.View>
      <View
        pointerEvents="box-none"
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        style={styles.clip}
      >
        <Animated.View
          pointerEvents={raised ? 'auto' : 'none'}
          accessibilityElementsHidden={!raised}
          importantForAccessibility={raised ? 'auto' : 'no-hide-descendants'}
          // Android reports its layout only unflattened
          collapsable={platformEnv.isNativeAndroid ? false : undefined}
          onLayout={(event) => {
            keypadHeight.value = event.nativeEvent.layout.height;
          }}
          style={[styles.keypad, keypadStyle]}
        >
          <YStack bg="$bgApp">{keypad}</YStack>
        </Animated.View>
      </View>
    </Animated.View>
  );
}
