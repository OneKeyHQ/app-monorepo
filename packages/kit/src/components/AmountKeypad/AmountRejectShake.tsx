import type { PropsWithChildren } from 'react';
import { useEffect, useRef } from 'react';

import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

// Shakes its children each time `trigger` changes, the cue that the amount
// refused a key or a paste. With Reduce Motion on it dips the opacity
// instead of moving.
export function AmountRejectShake({
  trigger,
  children,
}: PropsWithChildren<{ trigger: number }>) {
  const reduceMotion = useReducedMotion();
  const offsetX = useSharedValue(0);
  const opacity = useSharedValue(1);
  const lastTrigger = useRef(trigger);
  useEffect(() => {
    if (trigger === lastTrigger.current) return;
    lastTrigger.current = trigger;
    if (reduceMotion) {
      opacity.value = withSequence(
        withTiming(0.4, { duration: 80, reduceMotion: ReduceMotion.Never }),
        withTiming(1, { duration: 180, reduceMotion: ReduceMotion.Never }),
      );
      return;
    }
    offsetX.value = withSequence(
      withTiming(-6, { duration: 45 }),
      withTiming(6, { duration: 45 }),
      withTiming(-3, { duration: 45 }),
      withTiming(0, { duration: 45 }),
    );
  }, [offsetX, opacity, reduceMotion, trigger]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateX: offsetX.value }],
  }));
  return <Animated.View style={style}>{children}</Animated.View>;
}
