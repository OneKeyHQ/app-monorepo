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

import { isSwapQuoteAvailable } from './swapErrorUtils';

export function getSwapQuoteSavings({
  quote,
  settledForCurrentInput,
  shouldRefreshQuote,
  event,
  providerKeys,
  toAmountIsInput,
  ...input
}: Parameters<typeof getSwapQuoteInputScope>[0] & {
  quote?: IFetchQuoteResult;
  settledForCurrentInput: boolean;
  shouldRefreshQuote: boolean;
  event: ISwapQuoteEventTotalCount;
  providerKeys: string[];
  toAmountIsInput?: boolean;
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

  // A limit order's derived amount can round back to the prior request
  // even when the user has started editing the opposite side.
  const scope = getSwapQuoteInputScope(input);
  if (
    (input.swapType === ESwapTabSwitchType.LIMIT &&
      (quote.kind === ESwapQuoteKind.BUY) !== Boolean(toAmountIsInput)) ||
    !scope.matches(quote) ||
    !isSwapQuoteAvailable(quote, scope.rawFromAmount) ||
    hasSwapQuoteAllowanceMismatch(quote, scope.rawFromAmount)
  ) {
    return undefined;
  }

  const { costSavings, percentageFee } = quote.fee;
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
