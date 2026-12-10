import type { ComponentProps, ReactNode } from 'react';

import Animated, { LayoutAnimationConfig } from 'react-native-reanimated';

import { Button, XStack, YStack } from '@onekeyhq/components';
import {
  MOTION_MICRO_ENTERING,
  MOTION_MICRO_EXITING,
} from '@onekeyhq/kit/src/views/FiatCrypto/components/Headless/motionTokens';

// The slot is as tall as a page's button block (Page.FooterActions:
// 20pt padding, a 50pt button, 20pt padding)
const SLOT_HEIGHT = 90;
// The keys reach 16pt into the slot's empty bottom padding: with their 4pt
// inset that leaves 8pt between the slot's 50pt row and the first key, the
// same 8pt that separates the keys
const KEYS_PULL_UP = -16;
// Compact quick amounts are 40pt, as tall as the system keyboard's
// percentage bar they replace on Swap, and the slot shrinks with them,
// keeping 20pt above the row and the 8pt to the first key; the page's button
// keeps its full block
const COMPACT_SHORTCUT_HEIGHT = 40;
const COMPACT_SLOT_HEIGHT = COMPACT_SHORTCUT_HEIGHT + 40;
// Touch room up to 48pt, short of the keys below
const COMPACT_SHORTCUT_HIT_SLOP = { top: 4, bottom: 4 } as const;

// How far the slot reaches above the keys
export const AMOUNT_KEYPAD_SLOT_ROOM = {
  default: SLOT_HEIGHT + KEYS_PULL_UP,
  compact: COMPACT_SLOT_HEIGHT + KEYS_PULL_UP,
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
// fade), and whichever the page opens with is simply there.
export function AmountKeypadPanel({
  shortcuts,
  action,
  showAction,
  children,
  compact,
  testID,
}: IAmountKeypadPanelProps) {
  return (
    <YStack testID={testID}>
      <YStack
        height={compact && !showAction ? COMPACT_SLOT_HEIGHT : SLOT_HEIGHT}
        justifyContent="center"
      >
        <LayoutAnimationConfig skipEntering>
          {showAction ? (
            <Animated.View
              key="action"
              entering={MOTION_MICRO_ENTERING}
              exiting={MOTION_MICRO_EXITING}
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
