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
import { getSwapQuoteLimitError, isSwapQuoteAvailable } from './swapErrorUtils';

export function isPositiveDecimal(value: unknown): value is string {
  // BigNumber also accepts non-decimal literals such as 0x10.
  if (
    typeof value !== 'string' ||
    !/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)
  ) {
    return false;
  }
  const amount = new BigNumber(value);
  return amount.isFinite() && amount.gt(0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Swap and TWAP share the /swap/v1/quote fee contract, but have different
// ways of deciding whether a response still belongs to the current input.
export function getQuoteFeeDisplay({
  fee,
  oneKeyFeeExtraInfo,
}: {
  fee?: unknown;
  oneKeyFeeExtraInfo?: unknown;
}) {
  if (!isRecord(fee)) return undefined;
  const { costSavings, percentageFee } = fee;
  if (
    typeof percentageFee !== 'number' ||
    !Number.isFinite(percentageFee) ||
    percentageFee < 0
  ) {
    return undefined;
  }

  const zeroOneKeyFee =
    percentageFee === 0 &&
    (oneKeyFeeExtraInfo === undefined ||
      (isRecord(oneKeyFeeExtraInfo) &&
        [
          oneKeyFeeExtraInfo.oneKeyFeeAmount,
          oneKeyFeeExtraInfo.oneKeyFeeUsd,
        ].every(
          (value) =>
            value === undefined ||
            (typeof value === 'string' && new BigNumber(value).isZero()),
        )));
  const savings = isPositiveDecimal(costSavings)
    ? {
        costSavings,
        messageId: zeroOneKeyFee
          ? ETranslations.swap_fee_save_zero_onekey__msg
          : ETranslations.swap_fee_save,
      }
    : undefined;
  return { zeroOneKeyFee, savings };
}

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
    !hasSwapCurrentEventProvider(quote, providerKeys)
  ) {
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

  const { rawFromAmount: orderPayAmount, matches } =
    getSwapQuoteInputScope(input);
  const isBuyLimit =
    input.swapType === ESwapTabSwitchType.LIMIT &&
    quote.kind === ESwapQuoteKind.BUY;
  const payAmount = isBuyLimit ? quote.fromAmount : orderPayAmount;
  if (
    !matches(quote) ||
    (isBuyLimit && !isPositiveDecimal(payAmount)) ||
    !isSwapQuoteAvailable(quote, payAmount) ||
    hasSwapQuoteAllowanceMismatch(quote, orderPayAmount)
  ) {
    return undefined;
  }

  if (
    isBuyLimit &&
    quote.limit &&
    orderPayAmount &&
    orderPayAmount !== payAmount &&
    getSwapQuoteLimitError({
      limit: quote.limit,
      fromTokenAmount: orderPayAmount,
    })
  ) {
    return undefined;
  }

  return getQuoteFeeDisplay(quote)?.savings;
}
