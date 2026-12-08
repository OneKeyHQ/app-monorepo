import { useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';

import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Stack } from '@onekeyhq/components';
import type { IStackProps } from '@onekeyhq/components';

// The ring on the control a guide card points at breathes in 1.8 s
const PULSE_MS = 1800;
const DEFAULT_RING_INSET = { x: -4, y: -4 };

/**
 * The ring on the control a guide card points at, breathing; still under
 * reduced motion
 */
export function EarnGuidePulse({
  children,
  isActive,
  borderRadius = '$3',
  ringInset = DEFAULT_RING_INSET,
  testID,
}: {
  children: ReactNode;
  isActive: boolean;
  borderRadius?: IStackProps['borderRadius'];
  /** The ring's offset from the control's box; negative is outside it */
  ringInset?: { x: number; y: number };
  testID?: string;
}) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (!isActive || reduceMotion) {
      cancelAnimation(opacity);
      opacity.value = 1;
      return undefined;
    }
    opacity.value = withRepeat(
      withTiming(0.25, { duration: PULSE_MS / 2 }),
      -1,
      true,
    );
    return () => cancelAnimation(opacity);
  }, [isActive, opacity, reduceMotion]);
  const ringStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  const ringBox = useMemo(
    () => ({
      position: 'absolute' as const,
      top: ringInset.y,
      bottom: ringInset.y,
      left: ringInset.x,
      right: ringInset.x,
    }),
    [ringInset.x, ringInset.y],
  );
  return (
    <Stack position="relative">
      {children}
      {isActive ? (
        <Animated.View pointerEvents="none" style={[ringBox, ringStyle]}>
          <Stack
            testID={testID}
            flex={1}
            borderRadius={borderRadius}
            borderWidth={2}
            borderColor="$borderActive"
          />
        </Animated.View>
      ) : null}
    </Stack>
  );
}
