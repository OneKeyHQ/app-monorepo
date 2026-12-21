import BigNumber from 'bignumber.js';

import { classifyTpSlOrder } from '@onekeyhq/shared/src/utils/perpsTpSlUtils';
import {
  calculateProfitLoss,
  isSpotInstrument,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import type { IPerpsAssetPosition } from '@onekeyhq/shared/types/hyperliquid';
import type { IPerpsFrontendOrder } from '@onekeyhq/shared/types/hyperliquid/sdk';

export function isSimpleLimitOrder(order: IPerpsFrontendOrder) {
  return (
    order.orderType === 'Limit' &&
    !order.isTrigger &&
    !order.isPositionTpsl &&
    !isSpotInstrument(order.coin)
  );
}

export interface ISimpleOrderSummaryData {
  coin: string;
  side: 'B' | 'A';
  reduceOnly?: boolean;
  orderType: string;
  size: string;
  price?: string;
}

export function isSimplePositionSizedOrder(
  order: Pick<IPerpsFrontendOrder, 'isPositionTpsl' | 'origSz' | 'sz'>,
) {
  return Boolean(
    order.isPositionTpsl &&
    new BigNumber(order.origSz).isZero() &&
    new BigNumber(order.sz).isZero(),
  );
}

export function getSimpleTpslPnl(
  order: IPerpsFrontendOrder,
  position?: Pick<IPerpsAssetPosition['position'], 'entryPx' | 'szi' | 'coin'>,
) {
  const trigger = classifyTpSlOrder(order);
  if (
    !trigger ||
    !position ||
    order.coin !== position.coin ||
    !order.isPositionTpsl
  ) {
    return undefined;
  }
  const size = new BigNumber(position.szi);
  const entry = new BigNumber(position.entryPx);
  const exit = new BigNumber(
    trigger.isMarket ? order.triggerPx : order.limitPx,
  );
  const amount = isSimplePositionSizedOrder(order)
    ? size.abs()
    : BigNumber.minimum(size.abs(), order.sz);
  if (
    !size.isFinite() ||
    size.isZero() ||
    (size.gt(0) ? order.side !== 'A' : order.side !== 'B') ||
    ![entry, exit, amount].every((n) => n.isFinite() && n.gt(0))
  ) {
    return undefined;
  }
  return calculateProfitLoss({
    entryPrice: entry.toFixed(),
    exitPrice: exit.toFixed(),
    amount: amount.toFixed(),
    side: size.gt(0) ? 'long' : 'short',
  });
}

export function getSimpleOrderSummary(
  order: IPerpsFrontendOrder,
): ISimpleOrderSummaryData {
  const trigger = classifyTpSlOrder(order);
  const orderType = trigger
    ? `${trigger.kind === 'tp' ? 'Take Profit' : 'Stop'} ${trigger.isMarket ? 'Market' : 'Limit'}`
    : order.orderType;
  return {
    coin: order.coin,
    side: order.side,
    reduceOnly: order.reduceOnly,
    orderType,
    size: isSimplePositionSizedOrder(order) ? '--' : order.sz,
    price: order.isTrigger ? order.triggerPx : order.limitPx,
  };
}
