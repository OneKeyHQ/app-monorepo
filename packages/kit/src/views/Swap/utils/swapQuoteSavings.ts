import BigNumber from 'bignumber.js';

import {
  getSwapQuoteInputScope,
  hasSwapCurrentEventProvider,
  hasSwapQuoteAllowanceMismatch,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import type { ISwapQuoteEventTotalCount } from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  ESwapQuoteKind,
  ESwapTabSwitchType,
  type IFetchQuoteResult,
} from '@onekeyhq/shared/types/swap/types';

import {
  type ISwapLimitPriceInput,
  getScaledSwapLimitPrice,
  getSwapLimitPriceKey,
  hasScaledSwapLimitPair,
} from './swapAmountUtils';
import { isSwapQuoteAvailable } from './swapErrorUtils';

export function getSwapQuoteSavings({
  quote,
  settledForCurrentInput,
  shouldRefreshQuote,
  event,
  providerKeys,
  toAmountIsInput,
  limitPrice,
  scaledLimitPriceKey,
  ...input
}: Parameters<typeof getSwapQuoteInputScope>[0] & {
  quote?: IFetchQuoteResult;
  settledForCurrentInput: boolean;
  shouldRefreshQuote: boolean;
  event: ISwapQuoteEventTotalCount;
  providerKeys: string[];
  toAmountIsInput?: boolean;
  limitPrice?: ISwapLimitPriceInput;
  scaledLimitPriceKey?: string;
}) {
  // A refresh can retain the previous quote with the new event ID until
  // its provider responds. The selection alone is not proof of freshness.
  if (
    !settledForCurrentInput ||
    shouldRefreshQuote ||
    event.paused ||
    event.interrupted ||
    !event.eventId ||
    quote?.eventId !== event.eventId ||
    typeof quote.fee?.costSavings !== 'string' ||
    !hasSwapCurrentEventProvider(quote, providerKeys)
  ) {
    return undefined;
  }

  const { costSavings, percentageFee } = quote.fee;
  if (!Number.isFinite(percentageFee) || percentageFee < 0) {
    return undefined;
  }

  if (input.swapType === ESwapTabSwitchType.LIMIT) {
    // The active amount can still match after switching sides or editing
    // just the price, before a replacement request has started.
    if ((quote.kind === ESwapQuoteKind.BUY) !== Boolean(toAmountIsInput)) {
      return undefined;
    }
    // Approval can proceed without a price, but an estimate still needs
    // the price that was sent. Wrapped pairs have no price field.
    if (!quote.isWrapped) {
      const rate = new BigNumber(limitPrice?.rate ?? '');
      if (
        !rate.isFinite() ||
        !rate.gt(0) ||
        (!scaledLimitPriceKey && !rate.eq(event.userMarketPriceRate ?? ''))
      ) {
        return undefined;
      }
    }
    const price = getScaledSwapLimitPrice(
      limitPrice ?? {},
      input.fromToken,
      input.toToken,
    );
    if (
      (!price && hasScaledSwapLimitPair(input.fromToken, input.toToken)) ||
      scaledLimitPriceKey !== getSwapLimitPriceKey(price)
    ) {
      return undefined;
    }
  }

  const scope = getSwapQuoteInputScope(input);
  if (
    !scope.matches(quote) ||
    !isSwapQuoteAvailable(quote, scope.rawFromAmount) ||
    hasSwapQuoteAllowanceMismatch(quote, scope.rawFromAmount)
  ) {
    return undefined;
  }

  // BigNumber also accepts non-decimal literals such as 0x10.
  if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(costSavings)) {
    return undefined;
  }
  const amount = new BigNumber(costSavings);
  if (!amount.isFinite() || !amount.gt(0)) {
    return undefined;
  }

  // Only an explicit numeric zero on the quote establishes the OneKey rate.
  // Do not claim a waiver if a separate OneKey amount contradicts it.
  const zeroOneKeyFee =
    percentageFee === 0 &&
    [
      quote.oneKeyFeeExtraInfo?.oneKeyFeeAmount,
      quote.oneKeyFeeExtraInfo?.oneKeyFeeUsd,
    ].every((value) => value === undefined || new BigNumber(value).isZero());
  return {
    costSavings,
    messageId: zeroOneKeyFee
      ? ETranslations.swap_fee_save_zero_onekey__msg
      : ETranslations.swap_fee_save,
  };
}
