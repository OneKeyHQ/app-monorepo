import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapEventAPIStatus } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapEstimateFee';
import type {
  ITwapFormState,
  ITwapInteraction,
  ITwapOrderAction,
  ITwapSubmitStage,
  SwapTwapScene,
} from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapTwap';
import type { ISwapHistoryTradeAgainHandler } from '@onekeyhq/shared/src/routes/swap';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { ISwapReviewOpen } from '@onekeyhq/shared/types/swap/reviewAnalytics';
import {
  COW_SWAP_PROVIDER_NAME,
  SWAP_TWAP_PROVIDER,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import { ESwapAnalyticsCategory } from '@onekeyhq/shared/types/swap/types';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { safelyLogSwapEvent } from '../../utils/safelyLogSwapEvent';

type IEntry = Parameters<SwapTwapScene['enterSwapTwap']>[0];
type ISubmitResult = Parameters<SwapTwapScene['swapTwapSubmitResult']>[0];

export function logTwapOrderAction(
  params: ITwapOrderAction & { networkId?: string },
) {
  safelyLogSwapEvent(() =>
    defaultLogger.swap.swapTwap.swapTwapOrderAction(params),
  );
}

export function logTwapInteraction(
  visitId: string | undefined,
  params: ITwapInteraction,
) {
  if (!visitId) return;
  safelyLogSwapEvent(() =>
    defaultLogger.swap.swapTwap.swapTwapInteraction({ visitId, ...params }),
  );
}

// The history dialog can switch the underlying tab without changing route
// params. Keep the intent local to its opener and consume it on first focus.
export function createTwapEntry(): NonNullable<
  ISwapHistoryTradeAgainHandler['twapEntry']
> {
  let pending: 'tab' | 'tradeAgain' | undefined;
  let consumed = false;
  let lastRequestId: string | number | undefined;
  return {
    mark(source) {
      pending = source;
      if (source === undefined) consumed = false;
    },
    consume(requestId) {
      // The header also writes tab=twap. A retained route is not a new entry.
      const returning =
        consumed && (requestId === undefined || requestId === lastRequestId);
      const source = pending ?? (returning ? 'default' : undefined);
      pending = undefined;
      consumed = true;
      lastRequestId = requestId;
      return source;
    },
  };
}

// Owned above responsive panes. A fee refresh, rotation or modal return is
// still the same visit. The set is bounded by the form state enum.
export function createTwapVisit() {
  const visitId = generateUUID();
  const seen = new Set<ITwapFormState>();
  let entered = false;
  return {
    visitId,
    enter(
      source: IEntry['source'],
      layout: IEntry['layout'],
      isPrefilled: boolean,
    ) {
      if (entered) return;
      entered = true;
      safelyLogSwapEvent(() =>
        defaultLogger.swap.swapTwap.enterSwapTwap({
          visitId,
          source,
          layout,
          isPrefilled,
        }),
      );
    },
    form(state: ITwapFormState, networkId?: string) {
      if (!entered || seen.has(state)) return;
      seen.add(state);
      safelyLogSwapEvent(() =>
        defaultLogger.swap.swapTwap.swapTwapForm({ visitId, state, networkId }),
      );
    },
  };
}

export type ITwapVisit = ReturnType<typeof createTwapVisit>;

// Use the same field allowlist for the quote request and the final review.
export function getTwapTradeFields({
  fromToken,
  toToken,
  userAddress,
  receivingAddress,
}: {
  fromToken: ISwapToken;
  toToken: ISwapToken;
  userAddress: string;
  receivingAddress?: string;
}) {
  return {
    sourceChain: fromToken.networkId,
    receivedChain: toToken.networkId,
    sourceTokenSymbol: fromToken.symbol,
    receivedTokenSymbol: toToken.symbol,
    // CoW TWAP only uses EVM addresses.
    isAddReceiveAddress: Boolean(
      receivingAddress &&
      receivingAddress.toLowerCase() !== userAddress.toLowerCase(),
    ),
  };
}

type ISwapQuoteEvent = Parameters<
  typeof defaultLogger.swap.swapQuote.swapQuote
>[0];
export type ITwapQuoteMetrics = {
  trade: ReturnType<typeof getTwapTradeFields>;
  visitId: string;
  trigger: NonNullable<ISwapQuoteEvent['trigger']>;
  durationMs: number;
  walletType?: string;
  failed: boolean;
};

export function logTwapQuote(
  metrics: ITwapQuoteMetrics,
  quote: ISwapTwapQuoteResult | undefined,
  partTooSmall: boolean,
) {
  safelyLogSwapEvent(() => {
    let reason: ISwapQuoteEvent['reason'];
    if (partTooSmall) reason = 'partTooSmall';
    else if (metrics.failed) reason = 'requestFailed';
    else if (quote?.errorMessage) reason = 'providerError';
    else if (!quote?.toAmount || !quote.quoteResultCtx?.cowTwap)
      reason = 'noQuote';
    defaultLogger.swap.swapQuote.swapQuote({
      ...metrics.trade,
      visitId: metrics.visitId,
      trigger: metrics.trigger,
      durationMs: metrics.durationMs,
      reason,
      status: reason ? ESwapEventAPIStatus.FAIL : ESwapEventAPIStatus.SUCCESS,
      quoteType: ESwapAnalyticsCategory.TWAP,
      walletType: metrics.walletType ?? 'unknown',
      isSmartMode: false,
      providerQuoteResult: quote
        ? [
            {
              provider: SWAP_TWAP_PROVIDER,
              providerName: COW_SWAP_PROVIDER_NAME,
            },
          ]
        : [],
    });
  });
}

export function getProtectionRange(
  percent: number,
): ISwapReviewOpen['protectionRange'] {
  if (percent < 1) return 'below1';
  if (percent < 5) return '1to5';
  if (percent < 15) return '5to15';
  if (percent < 25) return '15to25';
  if (percent < 40) return '25to40';
  return '40plus';
}

// An attempt can stop without throwing (e.g. waiting for a wrap receipt).
// Only count a recorded submission after the UI receives persistence acknowledgement.
export function createTwapSubmissionTracker(reviewSessionId: string) {
  let attempt = 0;
  let recorded = false;
  return () => {
    attempt += 1;
    const currentAttempt = attempt;
    const startedAt = Date.now();
    let finished = false;
    return {
      stage: 'prepare' as ITwapSubmitStage,
      finish(status: ISubmitResult['status'], hasTxId?: boolean) {
        if (finished || recorded) return;
        finished = true;
        recorded = status === 'recorded';
        safelyLogSwapEvent(() =>
          defaultLogger.swap.swapTwap.swapTwapSubmitResult({
            reviewSessionId,
            attempt: currentAttempt,
            stage: this.stage,
            status,
            hasTxId,
            durationMs: Math.max(0, Date.now() - startedAt),
          }),
        );
      },
    };
  };
}
