import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode, RefObject } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import {
  Notice,
  NumberSizeableText,
  Popover,
  SizableText,
  XStack,
  YStack,
} from '@onekeyhq/components';
import type { TamaguiElement } from '@onekeyhq/components/src/shared/tamagui';
import {
  useFeeChoicesAtom,
  useFeeCustomSaveAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import type { ITxFeeChoices } from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';

import { SignatureConfirmTestIDs } from '../../testIDs';
import {
  useConfirmValueSize,
  useIsConfirmWide,
} from '../ConfirmSheet/ConfirmModalSize';
import {
  SignatureConfirmMenu,
  SignatureConfirmMenuSave,
  signatureConfirmMenuPress,
  useSignatureConfirmMenuPanelProps,
} from '../SignatureConfirmPage/SignatureConfirmMenu';
import { SignatureConfirmChoice } from '../SignatureConfirmPage/SignatureConfirmRow';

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

// Two speeds can cost the same once the money is rounded ("< $0.01" each, on a cheap chain), and then the money can't
// tell them apart: the coin, which still differs, leads on every choice and the money follows it.
function useIsFeeCoinFirst(feeChoices: ITxFeeChoices | undefined) {
  const [settings] = useSettingsPersistAtom();
  const speedFiatTexts = (feeChoices?.choices ?? [])
    .filter((choice) => !choice.isCustom && choice.totalFiat !== undefined)
    .map((choice) =>
      numberFormat(choice.totalFiat ?? '', {
        formatter: 'value',
        formatterOptions: { currency: settings.currencyInfo.symbol },
      }),
    );
  return new Set(speedFiatTexts).size < speedFiatTexts.length;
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
  const isCoinFirst = useIsFeeCoinFirst(feeChoices);
  if (!feeChoices) {
    return null;
  }
  return (
    <YStack>
      {isHighFeeReview ? (
        <Notice
          type="warning"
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

// A choice's cost in the desktop menu, on one line as the fee row writes it: the money, the coin after it in brackets;
// the other way round when the money can't tell the choices apart. With no price, the coin alone.
function TxFeeMenuAmount({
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
  const hasPrice =
    fiat !== undefined &&
    !(new BigNumber(fiat).isZero() && new BigNumber(native ?? 0).gt(0));
  const coin = (isLead: boolean) => (
    <NumberSizeableText
      size="$bodyMd"
      color={isLead ? '$text' : '$textSubdued'}
      formatter="balance"
      formatterOptions={{ tokenSymbol: nativeSymbol, keepLeadingZero: true }}
      fontVariant={TABULAR_NUMS}
    >
      {native ?? '-'}
    </NumberSizeableText>
  );
  const money = (isLead: boolean) => (
    <NumberSizeableText
      size="$bodyMd"
      color={isLead ? '$text' : '$textSubdued'}
      formatter="value"
      formatterOptions={{ currency: settings.currencyInfo.symbol }}
      fontVariant={TABULAR_NUMS}
    >
      {fiat}
    </NumberSizeableText>
  );
  if (!hasPrice) {
    return coin(true);
  }
  return (
    <XStack alignItems="center" gap="$1">
      {isCoinFirst ? coin(true) : money(true)}
      <SizableText size="$bodyMd" color="$textSubdued">
        ({isCoinFirst ? money(false) : coin(false)})
      </SizableText>
    </XStack>
  );
}

// Custom's page in the desktop menu: its fields with a Save of their own (the page's footer carries it when they are
// pushed in place).
function TxFeeMenuCustom({ onSaved }: { onSaved: () => void }) {
  const [customSave] = useFeeCustomSaveAtom();
  return (
    <YStack>
      <TxFeeCustom onSaved={onSaved} />
      <SignatureConfirmMenuSave
        testID={SignatureConfirmTestIDs.TxFeeCustomSave}
        isDisabled={!customSave || customSave.isDisabled}
        onSave={() => customSave?.onSave()}
      />
    </YStack>
  );
}

// The network fee's choices as the desktop menu: a speed is picked at once; Custom goes forward to its fields.
function TxFeeMenuChoices({ onClose }: { onClose: () => void }) {
  const intl = useIntl();
  const [feeChoices] = useFeeChoicesAtom();
  const isCoinFirst = useIsFeeCoinFirst(feeChoices);
  const [isCustomOpen, setIsCustomOpen] = useState(false);
  if (!feeChoices) {
    return null;
  }
  return (
    <SignatureConfirmMenu
      label={intl.formatMessage({
        id: ETranslations.swap_history_detail_network_fee,
      })}
      items={feeChoices.choices.map((choice) => ({
        key: choice.key,
        label: choice.label,
        isSelected: choice.isSelected,
        isCustom: choice.isCustom,
        value:
          !choice.isCustom || choice.totalFiat !== undefined ? (
            <TxFeeMenuAmount
              native={choice.totalNative}
              nativeSymbol={feeChoices.nativeSymbol}
              fiat={choice.totalFiat}
              isCoinFirst={isCoinFirst}
            />
          ) : null,
        onPick: () => {
          if (choice.isCustom) {
            setIsCustomOpen(true);
            return;
          }
          feeChoices.onPick(choice.key);
          onClose();
        },
      }))}
      page={
        isCustomOpen
          ? {
              title:
                feeChoices.choices.find((choice) => choice.isCustom)?.label ??
                '',
              content: <TxFeeMenuCustom onSaved={onClose} />,
              onBack: () => setIsCustomOpen(false),
            }
          : undefined
      }
    />
  );
}

// The network fee's row in the desktop modal: its choices drop down under its value, as a desktop select's do. A mouse
// button going down on the row opens them, so press, drag and release picks in one move; Enter, Space or ↓ with the row
// focused opens them too. Everywhere else the row pushes the choices in place.
export function TxFeeMenu({
  onOpenPage,
  renderContent,
  children,
}: {
  onOpenPage: () => void;
  // What drops down, where the page has its own (a speed-up's fee): the fee's choices otherwise.
  renderContent?: (close: () => void) => ReactElement;
  children: (
    onPress: () => void,
    valueRef: RefObject<TamaguiElement | null>,
  ) => ReactNode;
}) {
  const intl = useIntl();
  const isWide = useIsConfirmWide();
  const panelProps = useSignatureConfirmMenuPanelProps();
  const [isOpen, setIsOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement>();
  const rowRef = useRef<TamaguiElement | null>(null);
  const valueRef = useRef<TamaguiElement | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const open = useCallback(() => {
    setAnchor((valueRef.current as HTMLElement | null) ?? undefined);
    setIsOpen(true);
  }, []);
  const close = useCallback(() => setIsOpen(false), []);
  useEffect(() => {
    const row = rowRef.current as HTMLElement | null;
    if (!isWide || !row) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.pointerType !== 'mouse' ||
        event.button !== 0 ||
        isOpenRef.current
      ) {
        return;
      }
      signatureConfirmMenuPress.current = {
        x: event.clientX,
        y: event.clientY,
      };
      // Cleared once the release has been seen by the menu and the row.
      globalThis.addEventListener(
        'pointerup',
        () =>
          setTimeout(() => {
            signatureConfirmMenuPress.current = undefined;
          }, 0),
        { once: true },
      );
      open();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown' && !isOpenRef.current) {
        event.preventDefault();
        open();
      }
    };
    row.addEventListener('pointerdown', onPointerDown);
    row.addEventListener('keydown', onKeyDown);
    return () => {
      row.removeEventListener('pointerdown', onPointerDown);
      row.removeEventListener('keydown', onKeyDown);
    };
  }, [isWide, open]);
  const handleRowPress = useCallback(() => {
    // The press that opened it comes back as a click: it neither picks nor closes.
    if (signatureConfirmMenuPress.current) {
      return;
    }
    if (isOpenRef.current) {
      close();
    } else {
      open();
    }
  }, [close, open]);
  if (!isWide) {
    return children(onOpenPage, valueRef);
  }
  return (
    <>
      <YStack ref={rowRef}>{children(handleRowPress, valueRef)}</YStack>
      <Popover
        title={intl.formatMessage({
          id: ETranslations.swap_history_detail_network_fee,
        })}
        showHeader={false}
        open={isOpen}
        onOpenChange={(next) => (next ? open() : close())}
        renderTrigger={null}
        webAnchorElement={anchor}
        placement="bottom-start"
        floatingPanelProps={panelProps}
        renderContent={
          renderContent ? (
            renderContent(close)
          ) : (
            <TxFeeMenuChoices onClose={close} />
          )
        }
      />
    </>
  );
}
