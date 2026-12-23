import { useEffect, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import Animated, {
  Easing,
  LayoutAnimationConfig,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import {
  Button,
  ButtonPressHapticProvider,
  ImpactFeedbackStyle,
  XStack,
  YStack,
} from '@onekeyhq/components';
import {
  MOTION_MICRO_ENTERING,
  MOTION_MICRO_EXITING,
} from '@onekeyhq/kit/src/utils/motionTokens';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

// The slot is as tall as a page's button block (Page.FooterActions:
// 20pt padding, a 50pt button, 20pt padding)
const SLOT_HEIGHT = 90;
// The keys reach 16pt into the slot's empty bottom padding: with their 4pt
// inset that leaves 8pt between the slot's 50pt row and the first key, the
// same 8pt that separates the keys
export const KEYS_PULL_UP = -16;
// Compact quick amounts are 40pt, as tall as the system keyboard's
// percentage bar they replace on Swap, and the slot shrinks with them,
// keeping 20pt above the row and the 8pt to the first key; the page's button
// keeps its full block
const COMPACT_SHORTCUT_HEIGHT = 40;
const COMPACT_SLOT_HEIGHT = COMPACT_SHORTCUT_HEIGHT + 40;
// Touch room up to 48pt, short of the keys below
const COMPACT_SHORTCUT_HIT_SLOP = { top: 4, bottom: 4 } as const;
// A quick amount brings the button into the slot right under the finger: it
// takes no touch for a double tap's length, so a second tap meant for the
// quick amount can't press it (Perps withdraw submits straight away). Screen
// readers can't reach it in that time either.
const ACTION_ARM_DELAY_MS = 300;
// Keys that come up only for the amount rise as the system keyboard does
// (Swap's keypad): a quick ease-out up, a little quicker down
const KEYS_RISE_MS = 250;
const KEYS_FALL_MS = 200;
const KEYS_EASE_CURVE = [0.32, 0.72, 0, 1] as const;
const KEYS_CLIP_STYLE = { overflow: 'hidden' } as const;
const KEYS_STYLE = {
  position: 'absolute',
  left: 0,
  right: 0,
  bottom: 0,
} as const;

// The keys of a panel that raises them only while the amount is being typed.
// Lowered, they leave the slot its full block, so the page's button sits as
// it does without a keypad; raised, they slide up from the window's edge,
// the zone growing with them, as the system keyboard comes up. Measured
// while lowered, so they always come up whole.
function RisingKeys({
  lowered,
  children,
}: {
  lowered: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(lowered ? 0 : 1);
  const keysHeight = useSharedValue(0);
  useEffect(() => {
    let duration = lowered ? KEYS_FALL_MS : KEYS_RISE_MS;
    if (reduceMotion) duration = 0;
    progress.value = withTiming(lowered ? 0 : 1, {
      duration,
      easing: Easing.bezier(...KEYS_EASE_CURVE),
    });
  }, [lowered, progress, reduceMotion]);
  // Lowered, the zone keeps the slot's bottom padding the keys reach into
  const zoneStyle = useAnimatedStyle(() => ({
    height: -KEYS_PULL_UP + (keysHeight.value + KEYS_PULL_UP) * progress.value,
  }));
  // Unmeasured, they'd show their last row in the slot's padding for a frame
  const keysStyle = useAnimatedStyle(() => ({
    opacity: keysHeight.value > 0 ? 1 : 0,
    transform: [{ translateY: (1 - progress.value) * keysHeight.value }],
  }));
  return (
    <Animated.View style={[KEYS_CLIP_STYLE, zoneStyle]}>
      <Animated.View
        pointerEvents={lowered ? 'none' : 'auto'}
        // Lowered, they're out of sight: screen readers skip them too
        accessibilityElementsHidden={lowered}
        importantForAccessibility={lowered ? 'no-hide-descendants' : 'auto'}
        // Android reports its layout only unflattened
        collapsable={platformEnv.isNativeAndroid ? false : undefined}
        onLayout={(event) => {
          keysHeight.value = event.nativeEvent.layout.height;
        }}
        style={[KEYS_STYLE, keysStyle]}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

// How far the slot reaches above the keys
export const AMOUNT_KEYPAD_SLOT_ROOM = {
  default: SLOT_HEIGHT + KEYS_PULL_UP,
  compact: COMPACT_SLOT_HEIGHT + KEYS_PULL_UP,
} as const;

// A keypad raised over a page (Perps, Swap, Bulk Send) is the page's own color:
// this line marks where it starts. One that belongs to its page covers nothing
// and goes without.
export const AMOUNT_KEYPAD_RAISED_EDGE = {
  borderTopWidth: 0.5,
  borderTopColor: '$borderSubdued',
} as const;

type IAmountKeypadPanelProps = {
  // Quick amounts (AmountKeypadShortcut), shown while there's no amount
  shortcuts: ReactNode;
  // The page's own button block (Page.FooterActions), shown in their place
  action: ReactNode;
  // Usually: the amount is above zero
  showAction: boolean;
  // The AmountKeypad
  children: ReactNode;
  // With compact quick amounts (AmountKeypadShortcut compact)
  compact?: boolean;
  // Given, the keys come up only while it's false (the amount is being
  // typed); without it they stay up
  keysLowered?: boolean;
  testID?: string;
};

// The zone under an amount: one slot above the keypad holds the quick
// amounts while the amount is empty and the primary action once there is
// one. The swap changes neither size nor position, so it never moves the
// keys or the amount; the two cross-fade in place (the buy page's slot
// fade), and whichever the page opens with is simply there. The slot's
// buttons answer a press with a light tap, as the keys tick.
export function AmountKeypadPanel({
  shortcuts,
  action,
  showAction,
  children,
  compact,
  keysLowered,
  testID,
}: IAmountKeypadPanelProps) {
  // The button the page opens with is ready at once
  const [actionArmed, setActionArmed] = useState(showAction);
  useEffect(() => {
    if (!showAction) {
      setActionArmed(false);
      return undefined;
    }
    const timer = setTimeout(() => setActionArmed(true), ACTION_ARM_DELAY_MS);
    return () => clearTimeout(timer);
  }, [showAction]);

  return (
    <YStack testID={testID}>
      <YStack
        height={compact && !showAction ? COMPACT_SLOT_HEIGHT : SLOT_HEIGHT}
        justifyContent="center"
      >
        <ButtonPressHapticProvider value={ImpactFeedbackStyle.Light}>
          <LayoutAnimationConfig skipEntering>
            {showAction ? (
              <Animated.View
                key="action"
                entering={MOTION_MICRO_ENTERING}
                exiting={MOTION_MICRO_EXITING}
                pointerEvents={actionArmed ? 'auto' : 'none'}
                aria-hidden={!actionArmed}
                // Kept unflattened, so the toggle can't reshape the Android
                // view tree mid-transition
                collapsable={platformEnv.isNativeAndroid ? false : undefined}
              >
                {action}
              </Animated.View>
            ) : (
              <Animated.View
                key="shortcuts"
                entering={MOTION_MICRO_ENTERING}
                exiting={MOTION_MICRO_EXITING}
              >
                <XStack gap="$2" px="$5">
                  {shortcuts}
                </XStack>
              </Animated.View>
            )}
          </LayoutAnimationConfig>
        </ButtonPressHapticProvider>
      </YStack>
      <YStack px="$5" mt={KEYS_PULL_UP}>
        {keysLowered === undefined ? (
          children
        ) : (
          <RisingKeys lowered={keysLowered}>{children}</RisingKeys>
        )}
      </YStack>
    </YStack>
  );
}

// One quick amount: as tall as the primary button and an equal share of
// the row; compact ones are 40pt
export function AmountKeypadShortcut({
  testID,
  compact,
  ...props
}: Omit<ComponentProps<typeof Button>, 'size' | 'variant' | 'testID'> & {
  testID: string;
  compact?: boolean;
}) {
  return (
    <Button
      testID={testID}
      flex={1}
      size={compact ? 'medium' : 'large'}
      variant="secondary"
      {...(compact && {
        h: COMPACT_SHORTCUT_HEIGHT,
        hitSlop: COMPACT_SHORTCUT_HIT_SLOP,
      })}
      {...props}
    />
  );
}
