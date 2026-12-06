import { useEffect, useMemo } from 'react';

import { Gesture } from 'react-native-gesture-handler';
import {
  Easing,
  cancelAnimation,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { NativeGesture } from 'react-native-gesture-handler';

function rockCard() {
  'worklet';
  const easing = Easing.inOut(Easing.sin);
  return withSequence(
    withTiming({ x: 0.27, y: 0.1 }, { duration: 1350, easing }),
    withRepeat(
      withTiming({ x: -0.27, y: -0.1 }, { duration: 2700, easing }),
      -1,
      true,
    ),
  );
}

export function useCardTilt(
  width: number,
  height: number,
  scrollGesture?: NativeGesture,
  rockAtRest = false,
) {
  const tilt = useSharedValue({ x: 0, y: 0 });
  const origin = useSharedValue({ x: 0, y: 0 });
  useEffect(() => {
    if (!rockAtRest) return;
    tilt.value = rockCard();
    return () => cancelAnimation(tilt);
  }, [rockAtRest, tilt]);

  const pan = useMemo(() => {
    const drag = Gesture.Pan()
      .minDistance(3)
      .maxPointers(1)

      .onStart(() => {
        cancelAnimation(tilt);
        origin.value = tilt.value;
      })
      .onUpdate((event) => {
        tilt.value = {
          x: Math.max(
            -1,
            Math.min(1, origin.value.x + (2.6 * event.translationX) / width),
          ),
          y: Math.max(
            -1,
            Math.min(1, origin.value.y + (2.6 * event.translationY) / height),
          ),
        };
      })
      .onFinalize(() => {
        const center = withSpring(
          { x: 0, y: 0 },
          { mass: 0.6, damping: 19, stiffness: 190, overshootClamping: true },
        );
        tilt.value = rockAtRest ? withSequence(center, rockCard()) : center;
      });
    if (scrollGesture) drag.blocksExternalGesture(scrollGesture);
    return drag;
  }, [scrollGesture, tilt, origin, width, height, rockAtRest]);
  return { tilt, pan };
}
