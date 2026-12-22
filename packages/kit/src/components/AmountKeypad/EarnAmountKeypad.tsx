import type { ComponentProps } from 'react';

import { useIntl } from 'react-intl';
import { View } from 'react-native';

import type { IAmountEditor } from '@onekeyhq/components/src/forms/AutoSizeInput/useAmountEditor';
import {
  AmountKeypad,
  AmountKeypadPanel,
  AmountKeypadShortcut,
} from '@onekeyhq/kit/src/components/AmountKeypad';
import { ETranslations } from '@onekeyhq/shared/src/locale';

const EARN_KEYPAD_STAGES = [25, 50, 100] as const;

/**
 * The in-app keypad of an Earn or Borrow form: the amount's percentages over
 * the keys, and a key that puts it away, as on the system keyboard's row. The
 * form's steps and button stay in its footer, which the keypad comes up over
 * (EarnFormFooter, OK-70031)
 */
export function EarnAmountKeypad({
  testIDPrefix,
  editor,
  value,
  balance,
  tokenSymbol,
  disabled,
  onSelectStage,
  ...keypadProps
}: Pick<
  ComponentProps<typeof AmountKeypad>,
  'maxDecimals' | 'onChange' | 'onReject'
> & {
  testIDPrefix: string;
  // The amount's, whose blur puts the keypad away
  editor?: Pick<IAmountEditor, 'applyKey' | 'decimalSelected' | 'blur'>;
  value: string;
  // What the percentages are a share of
  balance: string;
  tokenSymbol?: string;
  disabled?: boolean;
  onSelectStage: (stage: number) => void;
}) {
  const intl = useIntl();
  return (
    <View
      // The button is hidden from VoiceOver while the keypad is over it: its
      // "go back" gesture puts the keypad away, as Android's Back does
      onAccessibilityEscape={editor?.blur}
      collapsable={false}
    >
      <AmountKeypadPanel
        compact
        showAction={false}
        action={null}
        shortcuts={
          <>
            {EARN_KEYPAD_STAGES.map((stage) => (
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
            {editor ? (
              <AmountKeypadShortcut
                compact
                icon="KeyboardDownOutline"
                // No label after it to keep away from
                iconProps={{ mr: '$0' }}
                testID={`${testIDPrefix}-keypad-dismiss`}
                aria-label={intl.formatMessage({
                  id: ETranslations.global_done,
                })}
                onPress={editor.blur}
              />
            ) : null}
          </>
        }
      >
        <AmountKeypad
          {...keypadProps}
          editor={editor}
          testID={`${testIDPrefix}-keypad`}
          value={value}
          disabled={disabled}
          accessibilityAnnouncement={`${value || '0'} ${tokenSymbol ?? ''}`}
        />
      </AmountKeypadPanel>
    </View>
  );
}
