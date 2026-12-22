import type { ComponentProps } from 'react';

import {
  AmountKeypad,
  AmountKeypadPanel,
  AmountKeypadShortcut,
} from '@onekeyhq/kit/src/components/AmountKeypad';

const EARN_KEYPAD_STAGES = [25, 50, 100] as const;

/**
 * The in-app keypad of an Earn or Borrow form: the amount's percentages over
 * the keys, and nothing else. The form's steps and button stay in its footer,
 * which the keypad comes up over (EarnFormFooter, OK-70031)
 */
export function EarnAmountKeypad({
  testIDPrefix,
  value,
  balance,
  tokenSymbol,
  disabled,
  onSelectStage,
  ...keypadProps
}: Pick<
  ComponentProps<typeof AmountKeypad>,
  'editor' | 'maxDecimals' | 'onChange' | 'onReject'
> & {
  testIDPrefix: string;
  value: string;
  // What the percentages are a share of
  balance: string;
  tokenSymbol?: string;
  disabled?: boolean;
  onSelectStage: (stage: number) => void;
}) {
  return (
    <AmountKeypadPanel
      compact
      showAction={false}
      action={null}
      shortcuts={EARN_KEYPAD_STAGES.map((stage) => (
        <AmountKeypadShortcut
          key={stage}
          compact
          testID={`${testIDPrefix}-shortcut-${stage}`}
          disabled={disabled || !(Number(balance) > 0)}
          onPress={() => onSelectStage(stage)}
        >
          {`${stage}%`}
        </AmountKeypadShortcut>
      ))}
    >
      <AmountKeypad
        {...keypadProps}
        testID={`${testIDPrefix}-keypad`}
        value={value}
        disabled={disabled}
        accessibilityAnnouncement={`${value || '0'} ${tokenSymbol ?? ''}`}
      />
    </AmountKeypadPanel>
  );
}
