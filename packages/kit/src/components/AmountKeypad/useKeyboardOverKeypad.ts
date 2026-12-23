import { useEffect } from 'react';

import { Dimensions, Keyboard } from 'react-native';
import {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  useKeyboardHandler,
  usePageFooterSafeAreaBottom,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { AMOUNT_KEYPAD_BOTTOM_ROOM } from './AmountKeypad';
import { getAmountKeypadRowHeight } from './AmountKeypadKey.types';
import { KEYS_PULL_UP } from './AmountKeypadPanel';
import { AMOUNT_KEYPAD_ROWS } from './amountKeypadRules';

import type { IAmountKeypadSize } from './AmountKeypadKey.types';

// For a page whose keypad stays up beside a field that needs the system
// keyboard (Send's message). That keyboard comes over the keys, which fade
// out under it, rather than pushing them up: the footer (liftStyle) rises
// only by what it reaches above them, so the slot ends up right on it, as a
// page's button does. Pair with Page.Footer's disableKeyboardAnimation.
export function useKeyboardOverKeypad(size: IAmountKeypadSize) {
  const safeAreaBottom = usePageFooterSafeAreaBottom();
  // How far the keys keep the slot off the bottom inset
  const keysHeight =
    AMOUNT_KEYPAD_ROWS.length * getAmountKeypadRowHeight(size) +
    AMOUNT_KEYPAD_BOTTOM_ROOM +
    KEYS_PULL_UP;
  // The keyboard's height once it's up, and how far up it is on every frame:
  // on iOS useReanimatedKeyboardAnimation jumps to where it ends up
  const fullHeight = useSharedValue(0);
  const progress = useSharedValue(0);
  const followKeyboard = (event: { progress: number }) => {
    'worklet';

    progress.value = event.progress;
  };
  useKeyboardHandler(
    {
      onStart: (event) => {
        'worklet';

        // On its way out it keeps the height it had. One that shows with none
        // floats (Android), and covers nothing down here.
        if (event.progress <= 0) return;
        // One that's up can change height at once (emoji, or iOS showing the
        // amount's number pad on its way out): the footer doesn't jump with it
        fullHeight.value =
          progress.value > 0
            ? withTiming(event.height, { duration: 250 })
            : event.height;
      },
      onMove: followKeyboard,
      onInteractive: followKeyboard,
      onEnd: followKeyboard,
    },
    [],
  );
  // A hardware keyboard that takes over from the one on screen: iOS can say
  // that one shows, full height but below the screen, and never that it hides
  useEffect(() => {
    if (!platformEnv.isNativeIOS) return undefined;
    const subscription = Keyboard.addListener(
      'keyboardDidShow',
      ({ endCoordinates }) => {
        if (endCoordinates.screenY >= Dimensions.get('screen').height) {
          fullHeight.value = 0;
        }
      },
    );
    return () => subscription.remove();
  }, [fullHeight]);
  const liftStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateY:
          Math.min(keysHeight + safeAreaBottom - fullHeight.value, 0) *
          progress.value,
      },
    ],
  }));
  // Shorter than the keys, iPadOS's bar for a hardware keyboard leaves them as
  // they are. Android's is only a strip, and a whole keyboard there can be
  // shorter than the keys, as its height is a setting.
  const minHeight = platformEnv.isNativeAndroid ? keysHeight / 2 : keysHeight;
  // Fully faded, they take no touches and screen readers skip them
  const keysStyle = useAnimatedStyle(() => ({
    opacity:
      fullHeight.value > minHeight
        ? interpolate(progress.value, [0.4, 0.7], [1, 0], Extrapolation.CLAMP)
        : 1,
  }));
  return { liftStyle, keysStyle };
}
