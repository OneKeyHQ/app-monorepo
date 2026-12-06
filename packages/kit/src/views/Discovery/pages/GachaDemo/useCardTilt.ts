import { useMemo } from 'react';

import { Gesture } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import type { NativeGesture } from 'react-native-gesture-handler';

export function useCardTilt(
  width: number,
  height: number,
  scrollGesture?: NativeGesture,
) {
  const tilt = useSharedValue({ x: 0, y: 0 });
  const origin = useSharedValue({ x: 0, y: 0 });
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
        tilt.value = withSpring(
          { x: 0, y: 0 },
          { mass: 0.6, damping: 19, stiffness: 190, overshootClamping: true },
        );
      });
    if (scrollGesture) drag.blocksExternalGesture(scrollGesture);
    return drag;
  }, [scrollGesture, tilt, origin, width, height]);
  return { tilt, pan };
}
