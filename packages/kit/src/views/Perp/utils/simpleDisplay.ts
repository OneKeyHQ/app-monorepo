import BigNumber from 'bignumber.js';

import { formatLocalizedNumberString } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IPerpsAssetCtx } from '@onekeyhq/shared/types/hyperliquid';

// Missing fields can still arrive. Explicit non-prices (e.g. a zero previous
// close on a newly listed market) are unavailable even after the quote loads.
function getQuoteAmount(raw: string | undefined, allowZero = false) {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0 || (!allowZero && amount === 0))
    return null;
  return raw;
}

export function getSimpleMarketQuote(ctx: IPerpsAssetCtx | null) {
  const markPrice = getQuoteAmount(ctx?.markPx);
  const previous = getQuoteAmount(ctx?.prevDayPx);
  const volume24h = getQuoteAmount(ctx?.dayNtlVlm, true);
  let change24hPercent: number | null | undefined;
  if (markPrice === null || previous === null) {
    change24hPercent = null;
  } else if (markPrice && previous) {
    const change = new BigNumber(markPrice)
      .minus(previous)
      .div(previous)
      .times(100)
      .toNumber();
    change24hPercent = Number.isFinite(change) ? change : null;
  }
  return { markPrice, volume24h, change24hPercent };
}

export function simpleUsd(value: BigNumber.Value | null | undefined) {
  const number = new BigNumber(value ?? '');
  return number.isFinite()
    ? `${number.lt(0) ? '-' : ''}$${formatLocalizedNumberString(number.abs().toFixed(2))}`
    : '--';
}

export function simplePrice(value: BigNumber.Value | null | undefined) {
  const number = new BigNumber(value ?? '');
  return number.isFinite()
    ? `$${formatLocalizedNumberString(number.precision(6).toFixed())}`
    : '--';
}
