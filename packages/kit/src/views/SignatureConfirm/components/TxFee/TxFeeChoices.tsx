import { Fragment, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import {
  Icon,
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useFeeChoicesAtom } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  SignatureConfirmRowNote,
  getSignatureConfirmPressProps,
} from '../SignatureConfirmPage/SignatureConfirmRow';

// A fee as the new page writes it: the amount, then what it is worth in parentheses.
export function TxFeeAmount({
  native,
  nativeSymbol,
  fiat,
}: {
  native?: string;
  nativeSymbol?: string;
  fiat?: string;
}) {
  const [settings] = useSettingsPersistAtom();
  return (
    <XStack alignItems="center" gap="$1">
      <NumberSizeableText
        size="$bodyMd"
        formatter="balance"
        formatterOptions={{ tokenSymbol: nativeSymbol, keepLeadingZero: true }}
      >
        {native ?? '-'}
      </NumberSizeableText>
      <SizableText size="$bodyMd" color="$textSubdued">
        (
        <NumberSizeableText
          size="$bodyMd"
          color="$text"
          formatter="value"
          formatterOptions={{ currency: settings.currencyInfo.symbol }}
        >
          {fiat ?? '-'}
        </NumberSizeableText>
        )
      </SizableText>
    </XStack>
  );
}

// The network fee's choices, pushed in place of the request (T3.2): a tap picks one and goes back, Custom pushes its
// fields over them (T3.3). Reviewing an unusually high fee, the reason leads (T3.10).
export function TxFeeChoices({
  isHighFeeReview,
  onClose,
  onOpenCustom,
}: {
  isHighFeeReview?: boolean;
  onClose: () => void;
  onOpenCustom: () => void;
}) {
  const intl = useIntl();
  const [feeChoices] = useFeeChoicesAtom();
  if (!feeChoices) {
    return null;
  }
  return (
    <YStack>
      {isHighFeeReview ? (
        <SignatureConfirmRowNote
          icon="GasSolid"
          iconColor="$iconCaution"
          title={intl.formatMessage({
            id: ETranslations.tx_confirm_fee_unusually_high__title,
          })}
          description={intl.formatMessage({
            id: ETranslations.tx_confirm_fee_unusually_high__desc,
          })}
        />
      ) : null}
      <YStack
        role="radiogroup"
        aria-label={intl.formatMessage({
          id: ETranslations.swap_history_detail_network_fee,
        })}
        mt={isHighFeeReview ? '$0' : '$-2'}
        mb="$-2"
      >
        {feeChoices.choices.map((choice, index) => (
          <Fragment key={choice.key}>
            {index > 0 ? (
              <YStack
                height={StyleSheet.hairlineWidth}
                ml="$8"
                bg="$borderSubdued"
              />
            ) : null}
            <XStack
              {...getSignatureConfirmPressProps(() => {
                if (choice.isCustom) {
                  onOpenCustom();
                  return;
                }
                feeChoices.onPick(choice.key);
                onClose();
              })}
              // Custom is one of the choices too: checked while a custom fee is in use, even though it opens its fields.
              role="radio"
              aria-checked={choice.isSelected}
              tabIndex={0}
              alignItems="center"
              gap="$3"
              py="$3.5"
              mx="$-2"
              px="$2"
              borderRadius="$2"
              borderCurve="continuous"
            >
              <YStack width="$5">
                {choice.isSelected ? (
                  <Icon name="CheckLargeOutline" size="$5" color="$icon" />
                ) : null}
              </YStack>
              <SizableText
                flex={1}
                minWidth={0}
                size={choice.isSelected ? '$bodyLgMedium' : '$bodyLg'}
              >
                {choice.label}
              </SizableText>
              {choice.isCustom ? (
                <Icon
                  name="ChevronRightSmallOutline"
                  size="$5"
                  color="$iconSubdued"
                  mr="$-1.5"
                />
              ) : (
                <TxFeeAmount
                  native={choice.totalNative}
                  nativeSymbol={feeChoices.nativeSymbol}
                  fiat={choice.totalFiat}
                />
              )}
            </XStack>
          </Fragment>
        ))}
      </YStack>
    </YStack>
  );
}

// The custom fields, pushed over the choices. They open on the fee as it was, as today's editor does: an estimate that
// lands while they are open doesn't move them.
export function TxFeeCustom({ onSaved }: { onSaved: () => void }) {
  const [feeChoices] = useFeeChoicesAtom();
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const [fields] = useState(() =>
    feeChoices?.renderCustom(() => onSavedRef.current()),
  );
  return fields ?? null;
}
