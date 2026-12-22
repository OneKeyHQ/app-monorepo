import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import { SizableText, XStack, YStack } from '@onekeyhq/components';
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
  onEdit,
}: {
  orders?: IPositionTpslOrders;
  position: IPerpsAssetPosition['position'];
  onEdit: () => void;
}) {
  const intl = useIntl();
  return (
    <>
      {(['tp', 'sl'] as const).map((kind) => {
        const order = kind === 'tp' ? orders?.tpOrder : orders?.slOrder;
        const label = intl.formatMessage({
          id:
            kind === 'tp'
              ? ETranslations.perp_trade_tp_price
              : ETranslations.perp_trade_sl_price,
        });
        return (
          <XStack
            key={kind}
            testID={order ? undefined : `perps-simple-add-${kind}`}
            minHeight={32}
            alignItems="center"
            justifyContent="space-between"
            gap="$3"
            accessibilityRole="button"
            hoverStyle={{ opacity: 0.8 }}
            pressStyle={{ opacity: 0.6 }}
            onPress={onEdit}
          >
            <SizableText flexShrink={1} size="$bodyMd" color="$textSubdued">
              {label}
            </SizableText>
            {order ? (
              <YStack flex={1} minWidth={0} alignItems="flex-end" gap="$0.5">
                <SizableText size="$bodyMdMedium">
                  {simplePrice(order.triggerPx)}
                </SizableText>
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
