import { useMemo } from 'react';

import { Animated } from 'react-native';
import {
  useKeyboardContext,
  useReanimatedKeyboardAnimation,
} from 'react-native-keyboard-controller';

export const useKeyboardAnimation = () => useReanimatedKeyboardAnimation();

// The sheet already pads the navigation bar. Scale that inset with the IME
// so the sheet keeps moving through the last part of the dismiss animation.
export const useKeyboardTranslation = (bottomInset: number) => {
  const { height, progress } = useKeyboardContext().animated;
  return useMemo(
    () =>
      Animated.add(
        height as ReturnType<typeof Animated.multiply>,
        Animated.multiply(progress, bottomInset),
      ),
    [height, progress, bottomInset],
  );
};
