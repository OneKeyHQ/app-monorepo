import BigNumber from 'bignumber.js';

import {
  getSwapQuoteInputScope,
  hasSwapCurrentEventProvider,
  isSwapQuoteActionable,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import type { ISwapQuoteEventTotalCount } from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IFetchQuoteResult } from '@onekeyhq/shared/types/swap/types';

export function getSwapQuoteSavings({
  quote,
  settledForCurrentInput,
  shouldRefreshQuote,
  event,
  providerKeys,
  ...input
}: Parameters<typeof getSwapQuoteInputScope>[0] & {
  quote?: IFetchQuoteResult;
  settledForCurrentInput: boolean;
  shouldRefreshQuote: boolean;
  event: ISwapQuoteEventTotalCount;
  providerKeys: string[];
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
    !quote.fee?.costSavings ||
    quote.errorMessage ||
    !isSwapQuoteActionable(quote) ||
    !hasSwapCurrentEventProvider(quote, providerKeys) ||
    !getSwapQuoteInputScope(input).matches(quote)
  ) {
    return undefined;
  }

  const { costSavings, percentageFee } = quote.fee;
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
