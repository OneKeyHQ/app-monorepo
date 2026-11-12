import { useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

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

const TABULAR_NUMS: ['tabular-nums'] = ['tabular-nums'];

// A fee as the new page writes it on one line, as the confirm page's fee row does: what it costs in money first, the
// coin after it in brackets. With no price, the coin alone.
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
  // A fee worth nothing in money while it costs some coin has no price behind it: the coin alone, never "$0.00".
  const hasPrice =
    fiat !== undefined &&
    !(new BigNumber(fiat).isZero() && new BigNumber(native ?? 0).gt(0));
  const nativeText = (
    <NumberSizeableText
      size="$bodyMd"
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
        size="$bodyMd"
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

// A choice's cost: in money first, in the coin under it.
function TxFeeChoiceAmounts({
  native,
  nativeSymbol,
  fiat,
}: {
  native?: string;
  nativeSymbol: string;
  fiat?: string;
}) {
  const [settings] = useSettingsPersistAtom();
  return (
    <YStack alignItems="flex-end">
      <NumberSizeableText
        size="$bodyLg"
        formatter="value"
        formatterOptions={{ currency: settings.currencyInfo.symbol }}
        fontVariant={TABULAR_NUMS}
      >
        {fiat ?? '-'}
      </NumberSizeableText>
      <NumberSizeableText
        size="$bodySm"
        color="$textSubdued"
        formatter="balance"
        formatterOptions={{ tokenSymbol: nativeSymbol, keepLeadingZero: true }}
        fontVariant={TABULAR_NUMS}
      >
        {native ?? '-'}
      </NumberSizeableText>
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
            <XStack
              key={choice.key}
              {...getSignatureConfirmPressProps(pick)}
              onPress={pick}
              // A pressed card darkens like a list cell rather than fading, so its words and ring stay readable.
              pressStyle={{ bg: '$bgActive' }}
              // Custom is one of the choices too: checked while a custom fee is in use, even though it opens its fields.
              role="radio"
              aria-checked={choice.isSelected}
              tabIndex={0}
              userSelect="none"
              alignItems="center"
              gap="$3"
              minHeight={64}
              px="$4"
              py="$3"
              borderRadius="$4"
              borderCurve="continuous"
              bg="$bgSubdued"
              // The ring is always there, clear until picked, so picking never moves what is inside.
              borderWidth="$0.5"
              borderColor={choice.isSelected ? '$borderActive' : '$transparent'}
            >
              {/* The ring alone says which is picked (the cards already read as one choice among them), and the words
                keep one weight. Custom's › sits by its name, so every card's cost keeps one right edge. */}
              <XStack flex={1} minWidth={0} alignItems="center" gap="$0.5">
                <SizableText flexShrink={1} numberOfLines={1} size="$bodyLg">
                  {choice.label}
                </SizableText>
                {choice.isCustom ? (
                  <Icon
                    name="ChevronRightSmallOutline"
                    size="$5"
                    color="$iconSubdued"
                  />
                ) : null}
              </XStack>
              {!choice.isCustom || choice.totalFiat !== undefined ? (
                <TxFeeChoiceAmounts
                  native={choice.totalNative}
                  nativeSymbol={feeChoices.nativeSymbol}
                  fiat={choice.totalFiat}
                />
              ) : null}
            </XStack>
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
