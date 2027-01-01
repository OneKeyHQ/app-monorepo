import { useEffect, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import Animated, { LayoutAnimationConfig } from 'react-native-reanimated';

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
// keeping 20pt above the row and the 8pt to the first key. A button that
// comes into a compact slot keeps those 8pt and takes 10pt of the room above
const COMPACT_SHORTCUT_HEIGHT = 40;
const COMPACT_SLOT_HEIGHT = COMPACT_SHORTCUT_HEIGHT + 40;
// Touch room up to 48pt, short of the keys below
const COMPACT_SHORTCUT_HIT_SLOP = { top: 4, bottom: 4 } as const;
// A quick amount brings the button into the slot right under the finger: it
// takes no touch for a double tap's length, so a second tap meant for the
// quick amount can't press it (Perps withdraw submits straight away). Screen
// readers can't reach it in that time either.
const ACTION_ARM_DELAY_MS = 300;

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
        height={compact ? COMPACT_SLOT_HEIGHT : SLOT_HEIGHT}
        justifyContent={compact && showAction ? 'flex-end' : 'center'}
        pb={compact && showAction ? '$5' : undefined}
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
        {children}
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
