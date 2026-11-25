import { useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  NumberSizeableText,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import { useFeeChoicesAtom } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { useConfirmValueSize } from '../ConfirmSheet/ConfirmModalSize';
import {
  SignatureConfirmChoice,
  SignatureConfirmRowNote,
} from '../SignatureConfirmPage/SignatureConfirmRow';

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

// A fee as the new page writes it on one line, as the confirm page's fee row does: what it costs in money first, the
// coin after it in brackets. With no price, the coin alone.
export function TxFeeAmount({
  native,
  nativeSymbol,
  fiat,
  isRowValue,
}: {
  native?: string;
  nativeSymbol?: string;
  fiat?: string;
  // The value of one of the confirm page's rows.
  isRowValue?: boolean;
}) {
  const [settings] = useSettingsPersistAtom();
  const rowValueSize = useConfirmValueSize();
  const amountSize = isRowValue ? rowValueSize : '$bodyMd';
  // A fee worth nothing in money while it costs some coin has no price behind it: the coin alone, never "$0.00".
  const hasPrice =
    fiat !== undefined &&
    !(new BigNumber(fiat).isZero() && new BigNumber(native ?? 0).gt(0));
  const nativeText = (
    <NumberSizeableText
      size={hasPrice ? '$bodyMd' : amountSize}
      color={hasPrice ? '$textSubdued' : '$text'}
      formatter="balance"
      formatterOptions={{ tokenSymbol: nativeSymbol, keepLeadingZero: true }}
      fontVariant={TABULAR_NUMS}
    >
      {native ?? '-'}
    </NumberSizeableText>
  );
  if (!hasPrice) {
    return nativeText;
  }
  return (
    <XStack alignItems="center" gap="$1">
      <NumberSizeableText
        size={amountSize}
        formatter="value"
        formatterOptions={{ currency: settings.currencyInfo.symbol }}
        fontVariant={TABULAR_NUMS}
      >
        {fiat}
      </NumberSizeableText>
      <SizableText size="$bodyMd" color="$textSubdued">
        ({nativeText})
      </SizableText>
    </XStack>
  );
}

// A choice's cost: in money first, in the coin under it, or the other way round when the money can't tell the choices
// apart.
function TxFeeChoiceAmounts({
  native,
  nativeSymbol,
  fiat,
  isCoinFirst,
}: {
  native?: string;
  nativeSymbol: string;
  fiat?: string;
  isCoinFirst?: boolean;
}) {
  const [settings] = useSettingsPersistAtom();
  const fiatText = (
    <NumberSizeableText
      size={isCoinFirst ? '$bodySm' : '$bodyLg'}
      {...(isCoinFirst ? { color: '$textSubdued' as const } : null)}
      formatter="value"
      formatterOptions={{ currency: settings.currencyInfo.symbol }}
      fontVariant={TABULAR_NUMS}
    >
      {fiat ?? '-'}
    </NumberSizeableText>
  );
  const nativeText = (
    <NumberSizeableText
      size={isCoinFirst ? '$bodyLg' : '$bodySm'}
      {...(isCoinFirst ? null : { color: '$textSubdued' as const })}
      formatter="balance"
      formatterOptions={{ tokenSymbol: nativeSymbol, keepLeadingZero: true }}
      fontVariant={TABULAR_NUMS}
    >
      {native ?? '-'}
    </NumberSizeableText>
  );
  return (
    <YStack alignItems="flex-end">
      {isCoinFirst ? nativeText : fiatText}
      {isCoinFirst ? fiatText : nativeText}
    </YStack>
  );
}

// The network fee's choices, pushed in place of the request (T3.2): each speed a card, what it costs in money first and
// in the coin under it, the picked one ringed. A tap picks one and goes back; Custom pushes its fields over them (T3.3).
// Reviewing an unusually high fee, the reason leads (T3.10).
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
  const [settings] = useSettingsPersistAtom();
  if (!feeChoices) {
    return null;
  }
  // Two speeds can cost the same once the money is rounded ("< $0.01" each, on a cheap chain), and then the money can't
  // tell them apart: the coin, which still differs, leads on every card and the money follows it.
  const speedFiatTexts = feeChoices.choices
    .filter((choice) => !choice.isCustom && choice.totalFiat !== undefined)
    .map((choice) =>
      numberFormat(choice.totalFiat ?? '', {
        formatter: 'value',
        formatterOptions: { currency: settings.currencyInfo.symbol },
      }),
    );
  const isCoinFirst = new Set(speedFiatTexts).size < speedFiatTexts.length;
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
        gap="$2"
        mt={isHighFeeReview ? '$0' : '$1'}
      >
        {feeChoices.choices.map((choice) => {
          const pick = () => {
            if (choice.isCustom) {
              onOpenCustom();
              return;
            }
            feeChoices.onPick(choice.key);
            onClose();
          };
          return (
            <SignatureConfirmChoice
              key={choice.key}
              label={choice.label}
              isSelected={choice.isSelected}
              isCustom={choice.isCustom}
              onPress={pick}
              value={
                !choice.isCustom || choice.totalFiat !== undefined ? (
                  <TxFeeChoiceAmounts
                    native={choice.totalNative}
                    nativeSymbol={feeChoices.nativeSymbol}
                    fiat={choice.totalFiat}
                    isCoinFirst={isCoinFirst}
                  />
                ) : null
              }
            />
          );
        })}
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
  const [fields, setFields] = useState(() =>
    feeChoices?.renderCustom(() => onSavedRef.current()),
  );
  // Kept ready behind the choices, they can be asked for before there is a fee to open on: they open on the first one.
  if (!fields && feeChoices) {
    setFields(feeChoices.renderCustom(() => onSavedRef.current()));
  }
  return fields ?? null;
}
