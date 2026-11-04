import { Fragment } from 'react';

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
import type { ITxFeeChoice } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { SignatureConfirmRowNote } from '../SignatureConfirmPage/SignatureConfirmRow';

import { TX_FEE_ROW_PENDING_COPY } from './txFeeRowCopy';

function ChoiceValue({
  choice,
  nativeSymbol,
}: {
  choice: ITxFeeChoice;
  nativeSymbol: string;
}) {
  const [settings] = useSettingsPersistAtom();
  return (
    <XStack alignItems="center" gap="$1">
      <NumberSizeableText
        size="$bodyMd"
        formatter="balance"
        formatterOptions={{ tokenSymbol: nativeSymbol, keepLeadingZero: true }}
      >
        {choice.totalNative ?? '-'}
      </NumberSizeableText>
      <SizableText size="$bodyMd" color="$textSubdued">
        (
        <NumberSizeableText
          size="$bodyMd"
          color="$text"
          formatter="value"
          formatterOptions={{ currency: settings.currencyInfo.symbol }}
        >
          {choice.totalFiat ?? '-'}
        </NumberSizeableText>
        )
      </SizableText>
    </XStack>
  );
}

// The network fee's choices, pushed in place of the request (T3.2): a tap picks one and goes back, Custom opens its fields.
// Reviewing an unusually high fee, the reason leads (T3.10).
export function TxFeeChoices({
  isHighFeeReview,
  onClose,
}: {
  isHighFeeReview?: boolean;
  onClose: () => void;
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
          title={TX_FEE_ROW_PENDING_COPY.highFeeTitle}
          description={TX_FEE_ROW_PENDING_COPY.highFeeDescription}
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
              role={choice.isCustom ? 'button' : 'radio'}
              aria-checked={choice.isCustom ? undefined : choice.isSelected}
              alignItems="center"
              gap="$3"
              py="$3.5"
              cursor="pointer"
              pressStyle={{ opacity: 0.6 }}
              onPress={() => {
                if (choice.isCustom) {
                  onClose();
                  feeChoices.onCustom();
                  return;
                }
                feeChoices.onPick(choice.key);
                onClose();
              }}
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
                <ChoiceValue
                  choice={choice}
                  nativeSymbol={feeChoices.nativeSymbol}
                />
              )}
            </XStack>
          </Fragment>
        ))}
      </YStack>
    </YStack>
  );
}
