import { useEffect, useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { Dialog, SizableText, XStack, YStack } from '@onekeyhq/components';
import type { IDialogShowProps } from '@onekeyhq/components';
import { useActiveAccount } from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import {
  usePerpsActiveAccountAtom,
  useSpotPairDisplayMapAtom,
  useSpotPairDisplayNameMapAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import { classifyTpSlOrder } from '@onekeyhq/shared/src/utils/perpsTpSlUtils';
import {
  formatPriceToSignificantDigits,
  formatSpotPriceToValid,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { useIsPerpsAccountSelectionResolved } from '../../hooks/usePerpsAccountScopedCacheAddress';
import { PerpsAccountSelectorProviderMirror } from '../../PerpsAccountSelectorProviderMirror';
import { isPerpsAccountAddressMatched } from '../../utils/accountScopedData';

import {
  getOpenOrderTypeLabel,
  getOrderAssetDisplayName,
  getOrderSizeDisplayName,
  getTwapSideInfo,
} from './utils';

import type { IntlShape } from 'react-intl';

// The chart page that asks for a change can open this dialog right under a
// press the user meant for the chart, so confirming waits this long.
export const ORDER_CHANGE_CONFIRM_DELAY_MS = 1000;

interface IOrderChangeConfirmContentProps {
  order: IPerpsFrontendOrder;
  accountAddress: string;
  szDecimals: number;
  isSpot: boolean;
  // Spot prices are in the pair's quote token; perp prices are in USD.
  quoteName?: string;
  // The price the order moves to; omitted when the order is cancelled.
  newPrice?: string;
}

function OrderChangeConfirmRow({
  label,
  value,
  newValue,
  valueColor,
}: {
  label: string;
  value: string;
  newValue?: string;
  valueColor?: string;
}) {
  return (
    <XStack justifyContent="space-between" alignItems="center" gap="$3">
      <SizableText size="$bodyMd" color="$textSubdued">
        {label}
      </SizableText>
      <XStack alignItems="center" gap="$1" flexShrink={1}>
        <SizableText size="$bodyMdMedium" color={valueColor} textAlign="right">
          {value}
        </SizableText>
        {newValue ? (
          <>
            <SizableText size="$bodyMd" color="$textSubdued">
              →
            </SizableText>
            <SizableText size="$bodyMdMedium" textAlign="right">
              {newValue}
            </SizableText>
          </>
        ) : null}
      </XStack>
    </XStack>
  );
}

function useAccountDisplayText(accountAddress: string) {
  const [perpsAccount] = usePerpsActiveAccountAtom();
  const isSelectionResolved = useIsPerpsAccountSelectionResolved();
  const { activeAccount } = useActiveAccount({ num: 0 });
  const address = accountUtils.shortenAddress({
    address: accountAddress,
    leadingLength: 6,
    trailingLength: 4,
  });
  // The selector's name only belongs to the address while it still selects
  // the Perps account.
  const accountName =
    isSelectionResolved &&
    isPerpsAccountAddressMatched({
      activeAccountAddress: perpsAccount.accountAddress,
      dataAccountAddress: accountAddress,
    })
      ? activeAccount.accountName
      : '';
  return accountName ? `${accountName} (${address})` : address;
}

function OrderChangeConfirmFooter({
  isCancel,
  onConfirm,
}: {
  isCancel: boolean;
  onConfirm: NonNullable<IDialogShowProps['onConfirm']>;
}) {
  const intl = useIntl();
  const [canConfirm, setCanConfirm] = useState(false);
  useEffect(() => {
    const timer = setTimeout(
      () => setCanConfirm(true),
      ORDER_CHANGE_CONFIRM_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, []);
  // A disabled button takes neither pointer nor keyboard presses.
  const confirmButtonProps = useMemo(
    () => ({ disabled: !canConfirm }),
    [canConfirm],
  );
  return (
    <Dialog.Footer
      onConfirm={onConfirm}
      confirmButtonProps={confirmButtonProps}
      // "Cancel" next to a "Cancel Order" title reads like the action itself.
      onCancelText={
        isCancel
          ? intl.formatMessage({ id: ETranslations.global_back })
          : undefined
      }
    />
  );
}

function OrderChangeConfirmContent({
  order,
  accountAddress,
  szDecimals,
  isSpot,
  quoteName,
  newPrice,
  onConfirm,
}: IOrderChangeConfirmContentProps & {
  onConfirm: NonNullable<IDialogShowProps['onConfirm']>;
}) {
  const intl = useIntl();
  const [spotDisplayMap] = useSpotPairDisplayMapAtom();
  const [spotPairDisplayNameMap] = useSpotPairDisplayNameMapAtom();
  const accountText = useAccountDisplayText(accountAddress);
  const side = getTwapSideInfo(order, intl);
  const formatPrice = (price: string) => {
    const value = formatLocalizedNumberString(
      isSpot
        ? formatSpotPriceToValid(price, szDecimals)
        : formatPriceToSignificantDigits(price, szDecimals),
    );
    return isSpot ? `${value} ${quoteName ?? ''}`.trim() : `$${value}`;
  };
  const formattedNewPrice = newPrice ? formatPrice(newPrice) : undefined;
  const assetName = getOrderAssetDisplayName(
    order.coin,
    spotDisplayMap,
    spotPairDisplayNameMap,
  );
  // The same ticker can trade on more than one DEX, so an order on a named
  // DEX shows it.
  const dexLabel = isSpot ? undefined : parseDexCoin(order.coin).dexLabel;
  // Zero sizes on position TP/SL orders follow the entire position.
  const isPositionSized =
    order.isPositionTpsl &&
    Number(order.origSz) === 0 &&
    Number(order.sz) === 0;
  const isMarketTrigger =
    classifyTpSlOrder(order)?.isMarket ?? order.orderType.includes('Market');

  return (
    <YStack gap="$3" p="$1">
      <OrderChangeConfirmRow
        label={intl.formatMessage({ id: ETranslations.global_account })}
        value={accountText}
      />
      <OrderChangeConfirmRow
        label={intl.formatMessage({
          id: ETranslations.perp_token_selector_asset,
        })}
        value={dexLabel ? `${assetName} (${dexLabel})` : assetName}
      />
      <OrderChangeConfirmRow
        label={intl.formatMessage({ id: ETranslations.perp_direction__title })}
        value={side.text}
        valueColor={side.color}
      />
      <OrderChangeConfirmRow
        label={intl.formatMessage({ id: ETranslations.perp_open_orders_type })}
        value={getOpenOrderTypeLabel(order.orderType, intl)}
      />
      <OrderChangeConfirmRow
        label={intl.formatMessage({ id: ETranslations.perp_open_orders_size })}
        value={
          isPositionSized
            ? '--'
            : `${formatLocalizedNumberString(
                order.sz,
              )} ${getOrderSizeDisplayName(order.coin, spotDisplayMap)}`
        }
      />
      {order.isTrigger ? (
        <>
          <OrderChangeConfirmRow
            label={intl.formatMessage({
              id: ETranslations.dexmarket_pro_trigger_price,
            })}
            value={formatPrice(order.triggerPx)}
            newValue={formattedNewPrice}
          />
          {isMarketTrigger ? null : (
            <OrderChangeConfirmRow
              label={intl.formatMessage({
                id: ETranslations.perps_pro_execution_price,
              })}
              value={formatPrice(order.limitPx)}
              newValue={formattedNewPrice}
            />
          )}
        </>
      ) : (
        <OrderChangeConfirmRow
          label={intl.formatMessage({ id: ETranslations.perp_orderbook_price })}
          value={formatPrice(order.limitPx)}
          newValue={formattedNewPrice}
        />
      )}
      <OrderChangeConfirmFooter
        isCancel={newPrice === undefined}
        onConfirm={onConfirm}
      />
    </YStack>
  );
}

/**
 * Asks the user to approve one change to an open order: a new price when
 * `newPrice` is set, otherwise its cancellation. Everything shown comes from
 * the caller's own order data.
 */
export function showOrderChangeConfirmDialog({
  intl,
  onConfirm,
  onCancel,
  ...contentProps
}: IOrderChangeConfirmContentProps & {
  intl: IntlShape;
  // Runs once, on the confirm press; the dialog stays open until it settles.
  // `isOpen` turns false as soon as the dialog starts closing.
  onConfirm: (isOpen: () => boolean) => Promise<void>;
  // Runs when the dialog closes without the confirm press.
  onCancel: () => void;
}) {
  let isConfirmed = false;
  let isClosing = false;
  const handleConfirm: NonNullable<IDialogShowProps['onConfirm']> = async ({
    isExist,
  }) => {
    if (isConfirmed) return;
    isConfirmed = true;
    await onConfirm(() => !isClosing && isExist());
  };
  return Dialog.show({
    title: intl.formatMessage({
      id:
        contentProps.newPrice === undefined
          ? ETranslations.perp_cancel_order__title
          : ETranslations.perp_modify_order__title,
    }),
    renderContent: (
      <PerpsAccountSelectorProviderMirror>
        <OrderChangeConfirmContent
          {...contentProps}
          onConfirm={handleConfirm}
        />
      </PerpsAccountSelectorProviderMirror>
    ),
    onCloseStart: () => {
      isClosing = true;
    },
    onClose: () => {
      if (!isConfirmed) onCancel();
    },
  });
}
