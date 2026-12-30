import { useLayoutEffect, useRef } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { Icon, SizableText, XStack, YStack } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import { classifyTpSlOrder } from '@onekeyhq/shared/src/utils/perpsTpSlUtils';
import { parseDexCoin } from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

import { simplePrice, simpleUsd } from '../../utils/simpleDisplay';
import {
  getSimpleTpslPnl,
  isSimplePositionSizedOrder,
} from '../../utils/simpleOrderSummary';

import { simplePerpsEditableRowStyle } from './simpleStyles';

import type { IPositionTpslOrders } from '../OrderInfoPanel/utils/positionTpslSnapshot';

export function SimpleTpslPnl({
  order,
  position,
}: {
  order: IPerpsFrontendOrder;
  position: IPerpsAssetPosition['position'];
}) {
  const value = getSimpleTpslPnl(order, position);
  const intl = useIntl();
  const pnl = new BigNumber(value ?? '');
  const positive = pnl.gt(0);
  const negative = pnl.lt(0);
  let label = ETranslations.perp_position_pnl_mobile;
  let color: '$textSuccess' | '$textCritical' | '$textSubdued' = '$textSubdued';
  if (positive) {
    label = ETranslations.perp_tp_sl_profit;
    color = '$textSuccess';
  } else if (negative) {
    label = ETranslations.perp_tp_sl_loss;
    color = '$textCritical';
  }
  return (
    <XStack
      gap="$1.5"
      alignItems="baseline"
      justifyContent="flex-end"
      flexWrap="wrap"
    >
      <SizableText size="$bodySm" color="$textSubdued">
        {intl.formatMessage({ id: label })}
      </SizableText>
      <SizableText size="$bodySmMedium" color={color}>
        {`${positive ? '+' : ''}${simpleUsd(value)}`}
      </SizableText>
    </XStack>
  );
}

export function SimplePositionTpsl({
  orders,
  position,
  disabled,
  onEdit,
}: {
  orders?: IPositionTpslOrders;
  position: IPerpsAssetPosition['position'];
  disabled?: boolean;
  onEdit: () => void;
}) {
  const intl = useIntl();
  // The position tab is keyed by account and coin. Keep its last TP/SL
  // values while the position is read-only, even if orders refresh first.
  const lastOrders = useRef<IPositionTpslOrders | undefined>(undefined);
  useLayoutEffect(() => {
    if (!disabled) lastOrders.current = orders;
  }, [disabled, orders]);
  const displayedOrders = disabled ? lastOrders.current : orders;
  return (
    <>
      {(['tp', 'sl'] as const).map((kind) => {
        const order =
          kind === 'tp' ? displayedOrders?.tpOrder : displayedOrders?.slOrder;
        const label = intl.formatMessage({
          id:
            kind === 'tp'
              ? ETranslations.perp_trade_tp_price
              : ETranslations.perp_trade_sl_price,
        });
        return (
          <XStack
            key={kind}
            testID={`perps-simple-${order ? 'edit' : 'add'}-${kind}`}
            minHeight={32}
            alignItems="center"
            justifyContent="space-between"
            gap="$3"
            accessibilityRole="button"
            {...simplePerpsEditableRowStyle}
            disabled={disabled}
            accessibilityState={{ disabled }}
            onPress={onEdit}
          >
            <SizableText flexShrink={1} size="$bodyMd" color="$textSubdued">
              {label}
            </SizableText>
            {order ? (
              <YStack flex={1} minWidth={0} alignItems="flex-end" gap="$0.5">
                <XStack alignItems="center" gap="$2" maxWidth="100%">
                  <SizableText
                    size="$bodyMdMedium"
                    flexShrink={1}
                    textAlign="right"
                  >
                    {simplePrice(order.triggerPx)}
                  </SizableText>
                  <Icon name="PencilOutline" size="$4" color="$iconSubdued" />
                </XStack>
                {classifyTpSlOrder(order)?.isMarket === false ? (
                  <SizableText size="$bodySm" color="$textSubdued">
                    {`${intl.formatMessage({ id: ETranslations.perp_trade_limit_pirce })} ${simplePrice(order.limitPx)}`}
                  </SizableText>
                ) : null}
                {!isSimplePositionSizedOrder(order) ? (
                  <SizableText size="$bodySm" color="$textSubdued">
                    {`${formatLocalizedNumberString(order.sz)} ${parseDexCoin(order.coin).displayName}`}
                  </SizableText>
                ) : null}
                <SimpleTpslPnl order={order} position={position} />
              </YStack>
            ) : (
              <SizableText size="$bodyMdMedium" color="$text">
                {`+ ${intl.formatMessage({ id: ETranslations.global_add })}`}
              </SizableText>
            )}
          </XStack>
        );
      })}
    </>
  );
}
