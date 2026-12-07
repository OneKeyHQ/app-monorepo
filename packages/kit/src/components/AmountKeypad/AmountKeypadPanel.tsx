import type { ComponentProps, ReactNode } from 'react';

import { Button, XStack, YStack } from '@onekeyhq/components';

// The slot is as tall as a page's button block (Page.FooterActions:
// 20pt padding, a 50pt button, 20pt padding)
const SLOT_HEIGHT = 90;
// The keys reach 16pt into the slot's empty bottom padding: with their 4pt
// inset that leaves 8pt between the slot's 50pt row and the first key, the
// same 8pt that separates the keys
const KEYS_PULL_UP = -16;

type IAmountKeypadPanelProps = {
  // Quick amounts (AmountKeypadShortcut), shown while there's no amount
  shortcuts: ReactNode;
  // The page's own button block (Page.FooterActions), shown in their place
  action: ReactNode;
  // Usually: the amount is above zero
  showAction: boolean;
  // The AmountKeypad
  children: ReactNode;
  testID?: string;
};

// The zone under an amount: one slot above the keypad holds the quick
// amounts while the amount is empty and the primary action once there is
// one. The swap changes neither size nor position, so it never moves the
// keys or the amount.
export function AmountKeypadPanel({
  shortcuts,
  action,
  showAction,
  children,
  testID,
}: IAmountKeypadPanelProps) {
  return (
    <YStack testID={testID}>
      <YStack height={SLOT_HEIGHT} justifyContent="center">
        {showAction ? (
          action
        ) : (
          <XStack gap="$2" px="$5">
            {shortcuts}
          </XStack>
        )}
      </YStack>
      <YStack px="$5" mt={KEYS_PULL_UP}>
        {children}
      </YStack>
    </YStack>
  );
}

// One quick amount: as tall as the primary button and an equal share of
// the row
export function AmountKeypadShortcut({
  testID,
  ...props
}: Omit<ComponentProps<typeof Button>, 'size' | 'variant' | 'testID'> & {
  testID: string;
}) {
  return (
    <Button
      testID={testID}
      flex={1}
      size="large"
      variant="secondary"
      {...props}
    />
  );
}
