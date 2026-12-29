import BigNumber from 'bignumber.js';

import {
  getSwapRawInputAmount,
  isSwapReviewMultiplierCurrent,
} from '@onekeyhq/kit/src/views/Swap/utils/swapAmountUtils';
import { isStockQuoteInputAmountMatched } from '@onekeyhq/kit/src/views/Swap/utils/swapStockTradeControl';
import { selectBestQuote } from '@onekeyhq/shared/src/utils/swapQuoteSortUtils';
import {
  hasXmrMainnetPrimaryAddressShape,
  isXmrSwapNetwork,
} from '@onekeyhq/shared/src/utils/swapXmrUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';
import {
  EProtocolOfExchange,
  ESwapQuoteKind,
  ESwapTabSwitchType,
  type IFetchQuoteResult,
  type ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

type ISwapActionableQuote = Pick<IFetchQuoteResult, 'toAmount'>;
type ISwapQuoteProviderIdentity = Pick<
  IFetchQuoteResult['info'],
  'provider' | 'providerName'
>;
export type ISwapQuoteSelectionIntent = {
  type: 'manual-provider';
  info: ISwapQuoteProviderIdentity;
};

type ISwapQuoteProgressInput = {
  quoteLoading: boolean;
  quoteEventFetching: boolean;
  quoteCurrentSelect?: IFetchQuoteResult;
  previousQuote?: IFetchQuoteResult;
  quoteEventTotalCount?: ISwapQuoteEventTotalCount;
  quoteEventCompleted?: boolean;
  quoteEventError?: { message?: string } | undefined;
};

type ISwapQuoteProgressState = {
  quoteLoading: boolean;
  quoteEventFetching: boolean;
  hasActionableQuote: boolean;
  hasPreviousActionableQuote: boolean;
  isWaitingActionableQuote: boolean;
  isQuotePresentationLoading: boolean;
  phase: ESwapQuoteUiPhase;
  displayQuote?: IFetchQuoteResult;
  previousQuote?: IFetchQuoteResult;
};

export type ISwapQuoteEventTotalCount = {
  count: number;
  /** The limit rate sent with this event, before any later form edits. */
  userMarketPriceRate?: string;
  eventId?: string;
  totalQuoteCountReceived?: boolean;
  paused?: boolean;
  interrupted?: boolean;
};

type ISwapQuoteEventStateInput = {
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
  quoteEventCompleted: boolean;
};

type ISwapQuoteEventFetchingInput = ISwapQuoteEventStateInput & {
  currentEventReceivedCount: number;
};

type ISwapQuoteEventProgressTotalCountInput = {
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
  maxQuoteCount?: number;
};

type ISwapCurrentQuoteInput = {
  currentEventSortedQuotes: IFetchQuoteResult[];
  selectionIntent?: ISwapQuoteSelectionIntent;
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
  currentEventProviderKeys: string[];
  quoteEventCompleted?: boolean;
  deferNonActionableQuoteUntilEventSettled?: boolean;
};

type ISwapPreviousQuoteInput = {
  quotes: IFetchQuoteResult[];
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
  currentEventProviderKeys: string[];
  quoteLoading: boolean;
  quoteEventFetching: boolean;
};

export enum ESwapQuoteUiPhase {
  Idle = 'idle',
  Waiting = 'waiting',
  HasQuote = 'hasQuote',
  ZeroProvider = 'zeroProvider',
  Error = 'error',
  StaleRefreshing = 'staleRefreshing',
}

export enum ESwapQuoteRefreshAction {
  AutoRequest = 'autoRequest',
  RequireManualRefresh = 'requireManualRefresh',
}

export function resolveSwapQuoteRefreshAction({
  automaticRefreshCount,
  maxAutomaticRefreshCount,
}: {
  automaticRefreshCount: number;
  maxAutomaticRefreshCount: number;
}) {
  if (automaticRefreshCount >= maxAutomaticRefreshCount) {
    return {
      action: ESwapQuoteRefreshAction.RequireManualRefresh,
      nextAutomaticRefreshCount: automaticRefreshCount,
    };
  }

  return {
    action: ESwapQuoteRefreshAction.AutoRequest,
    nextAutomaticRefreshCount: automaticRefreshCount + 1,
  };
}

export function shouldPlaySwapQuoteRefreshAnimation({
  autoRefreshTimerActive,
  disabled,
  focused,
  loading,
  manualRefreshRequired,
  refreshActionRequired,
}: {
  autoRefreshTimerActive: boolean;
  disabled: boolean;
  focused: boolean;
  loading: boolean;
  manualRefreshRequired: boolean;
  refreshActionRequired: boolean;
}) {
  return (
    autoRefreshTimerActive &&
    focused &&
    !disabled &&
    !loading &&
    !manualRefreshRequired &&
    !refreshActionRequired
  );
}

export function buildSwapQuoteProviderKey(quote: {
  info: ISwapQuoteProviderIdentity;
}) {
  return `${quote.info.provider}-${quote.info.providerName}`;
}

/**
 * Keeps the current event's quotes visible while the mirrored provider-key
 * state catches up with the quote list state.
 *
 * Quote results and provider keys are published by separate atom updates. On
 * native route transitions the provider picker can render between those
 * updates, so filtering only by the provider keys briefly hides every quote.
 */
export function selectSwapCurrentEventQuotes({
  quotes,
  quoteEventTotalCount,
  currentEventProviderKeys,
}: {
  quotes: IFetchQuoteResult[];
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
  currentEventProviderKeys: string[];
}) {
  if (quoteEventTotalCount.count <= 0) {
    return quotes;
  }

  if (currentEventProviderKeys.length > 0) {
    const currentEventProviderKeySet = new Set(currentEventProviderKeys);
    return quotes.filter(
      (quote) =>
        currentEventProviderKeySet.has(buildSwapQuoteProviderKey(quote)) &&
        (!quoteEventTotalCount.eventId ||
          quote.eventId === quoteEventTotalCount.eventId),
    );
  }

  if (!quoteEventTotalCount.eventId) {
    return [];
  }

  return quotes.filter(
    (quote) => quote.eventId === quoteEventTotalCount.eventId,
  );
}

export function buildSwapManualProviderSelectionIntent(
  quote: { info: ISwapQuoteProviderIdentity } | undefined,
): ISwapQuoteSelectionIntent | undefined {
  if (!quote) {
    return undefined;
  }

  return {
    type: 'manual-provider',
    info: {
      provider: quote.info.provider,
      providerName: quote.info.providerName,
    },
  };
}

export function hasSwapCurrentEventProvider(
  quote: { info: ISwapQuoteProviderIdentity } | undefined,
  currentEventProviderKeys: string[],
) {
  if (!quote) {
    return false;
  }

  return currentEventProviderKeys.includes(buildSwapQuoteProviderKey(quote));
}

export function isSwapQuoteEventFetching({
  quoteEventTotalCount,
  currentEventReceivedCount,
  quoteEventCompleted,
}: ISwapQuoteEventFetchingInput) {
  if (quoteEventTotalCount.totalQuoteCountReceived === false) {
    return !quoteEventCompleted;
  }

  const hasReceivedTotal =
    quoteEventTotalCount.count > 0 || Boolean(quoteEventTotalCount.eventId);
  return (
    hasReceivedTotal &&
    !quoteEventCompleted &&
    (quoteEventTotalCount.count === 0 ||
      currentEventReceivedCount < quoteEventTotalCount.count)
  );
}

export function hasSwapQuoteEventTotalCount({
  quoteEventTotalCount,
  quoteEventCompleted,
}: ISwapQuoteEventStateInput) {
  return (
    quoteEventTotalCount.count > 0 ||
    Boolean(quoteEventTotalCount.eventId) ||
    quoteEventCompleted
  );
}

export function hasSwapZeroProviderQuoteEvent({
  quoteEventTotalCount,
}: {
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
}) {
  return (
    Boolean(quoteEventTotalCount.eventId) && quoteEventTotalCount.count === 0
  );
}

export function isSwapZeroProviderQuoteCompleted({
  quoteEventTotalCount,
  quoteEventCompleted,
}: ISwapQuoteEventStateInput) {
  return (
    quoteEventCompleted &&
    hasSwapZeroProviderQuoteEvent({ quoteEventTotalCount })
  );
}

export function isSwapNoProviderSupportsTrade({
  zeroProviderQuoteCompleted,
  quote,
  quoteResultPairNoMatch,
  quoteEventCompleted,
  quoteRequestMatchesCurrentInput,
}: {
  zeroProviderQuoteCompleted: boolean;
  quote?: Pick<IFetchQuoteResult, 'toAmount' | 'limit'>;
  quoteResultPairNoMatch: boolean;
  quoteEventCompleted: boolean;
  quoteRequestMatchesCurrentInput: boolean;
}) {
  // Provider errors can arrive before the rest of the quote event. Only the
  // matching request's terminal state can establish that no provider supports
  // the trade. Pair identity remains separate because provider-error quotes
  // do not carry amount fields. (OK-57545, OK-58528)
  return (
    quoteEventCompleted &&
    quoteRequestMatchesCurrentInput &&
    (zeroProviderQuoteCompleted ||
      Boolean(quote && !quote.toAmount && !quote.limit)) &&
    !quoteResultPairNoMatch
  );
}

export const SWAP_INCOGNITO_QUOTE_PROVIDER_COUNT_CAP = 2;

export function getSwapQuoteEventProgressTotalCount({
  quoteEventTotalCount,
  maxQuoteCount,
}: ISwapQuoteEventProgressTotalCountInput) {
  if (!maxQuoteCount || maxQuoteCount <= 0) {
    return quoteEventTotalCount;
  }

  return {
    ...quoteEventTotalCount,
    count: Math.min(quoteEventTotalCount.count, maxQuoteCount),
  };
}

export function isSwapQuoteActionable(
  quoteCurrentSelect?: ISwapActionableQuote,
) {
  return new BigNumber(quoteCurrentSelect?.toAmount ?? 0).gt(0);
}

export function resolveSwapQuoteForDisplay({
  quoteResult,
  displayQuote,
  phase,
}: {
  quoteResult?: IFetchQuoteResult;
  displayQuote?: IFetchQuoteResult;
  phase: ESwapQuoteUiPhase;
}) {
  if (
    phase === ESwapQuoteUiPhase.StaleRefreshing &&
    isSwapQuoteActionable(displayQuote)
  ) {
    return displayQuote;
  }

  return quoteResult ?? displayQuote;
}

export function isSwapQuoteInputAmountMatched({
  quote,
  swapType,
  fromAmount,
  toAmount,
}: {
  quote?: Pick<IFetchQuoteResult, 'kind' | 'fromAmount' | 'toAmount'>;
  swapType?: ESwapTabSwitchType;
  fromAmount: string;
  toAmount: string;
}) {
  if (!quote) {
    return false;
  }
  if (swapType === ESwapTabSwitchType.STOCK) {
    return isStockQuoteInputAmountMatched({ quote, fromAmount, toAmount });
  }
  if (quote.kind === ESwapQuoteKind.BUY) {
    return quote.toAmount === toAmount;
  }
  return quote.fromAmount === fromAmount;
}

// Match the same token identities as quote ingestion and the multipliers
// checked by onPreSwap before opening Review.
export function isSwapQuotePairMatched(
  quote: IFetchQuoteResult,
  fromToken?: ISwapToken,
  toToken?: ISwapToken,
) {
  return (
    equalTokenNoCaseSensitive({
      token1: quote.fromTokenInfo,
      token2: fromToken,
    }) &&
    equalTokenNoCaseSensitive({ token1: quote.toTokenInfo, token2: toToken }) &&
    isSwapReviewMultiplierCurrent(quote.fromTokenInfo, fromToken) &&
    isSwapReviewMultiplierCurrent(quote.toTokenInfo, toToken)
  );
}

// A request may still match the display value while its raw amounts are
// stale. Scope retained quotes to the same current inputs as the Review action.
export function getSwapQuoteInputScope({
  fromToken,
  toToken,
  fromAmount,
  toAmount,
  swapType,
}: {
  fromToken?: ISwapToken;
  toToken?: ISwapToken;
  fromAmount: string;
  toAmount: string;
  swapType: ESwapTabSwitchType;
}) {
  const rawFromAmount = fromToken
    ? getSwapRawInputAmount(fromAmount, fromToken, 'down')
    : undefined;
  const rawToAmount = toToken
    ? getSwapRawInputAmount(toAmount, toToken, 'up')
    : undefined;
  const matches = (quote: IFetchQuoteResult) =>
    Boolean(quote.kind === ESwapQuoteKind.BUY ? rawToAmount : rawFromAmount) &&
    (swapType === ESwapTabSwitchType.STOCK) ===
      (quote.protocol === EProtocolOfExchange.STOCK) &&
    (swapType === ESwapTabSwitchType.LIMIT) ===
      (quote.protocol === EProtocolOfExchange.LIMIT) &&
    isSwapQuotePairMatched(quote, fromToken, toToken) &&
    isSwapQuoteInputAmountMatched({
      quote,
      swapType,
      fromAmount: rawFromAmount ?? '',
      toAmount: rawToAmount ?? '',
    });
  return { rawFromAmount, matches };
}

export function hasSwapQuoteAllowanceMismatch(
  quote: IFetchQuoteResult | undefined,
  rawFromAmount: string | undefined,
) {
  return Boolean(
    quote?.protocol !== EProtocolOfExchange.LIMIT &&
    quote?.kind === ESwapQuoteKind.SELL &&
    quote.allowanceResult &&
    quote.allowanceResult.amount !== rawFromAmount,
  );
}

export function shouldOfferSwapQuoteRefresh({
  hasValidQuoteInput,
  isRefreshQuote,
  isQuoteEventInterrupted = false,
  quoteResultNoMatch,
  quoteResultNoMatchDebounced,
  quoteLoading,
  quoteEventFetching,
}: {
  hasValidQuoteInput: boolean;
  isRefreshQuote: boolean;
  isQuoteEventInterrupted?: boolean;
  quoteResultNoMatch: boolean;
  quoteResultNoMatchDebounced: boolean;
  quoteLoading: boolean;
  quoteEventFetching: boolean;
}) {
  if (!hasValidQuoteInput) {
    return false;
  }
  if (isRefreshQuote || isQuoteEventInterrupted) {
    return true;
  }

  return (
    !quoteLoading &&
    !quoteEventFetching &&
    quoteResultNoMatch &&
    quoteResultNoMatchDebounced
  );
}

export function isSwapQuoteInputAmountValid({
  quoteKind,
  fromTokenAmount,
  toTokenAmount,
  hasTokenPair,
  rawInputAmount,
}: {
  quoteKind: ESwapQuoteKind;
  fromTokenAmount: { value: string; isInput: boolean };
  toTokenAmount: { value: string; isInput: boolean };
  hasTokenPair: boolean;
  rawInputAmount?: string;
}) {
  const inputAmount =
    quoteKind === ESwapQuoteKind.BUY ? toTokenAmount : fromTokenAmount;
  const amount = new BigNumber(rawInputAmount ?? inputAmount.value);

  return Boolean(
    hasTokenPair && inputAmount.isInput && amount.isFinite() && amount.gt(0),
  );
}

export function isSwapQuoteManualRefreshRequired({
  shouldRefreshQuote,
  quoteRequestMatchesCurrentInput,
}: {
  shouldRefreshQuote: boolean;
  quoteRequestMatchesCurrentInput: boolean;
}) {
  return shouldRefreshQuote && quoteRequestMatchesCurrentInput;
}

export function shouldShowSwapQuoteActionLoading({
  hasActionableQuote,
  isWaitingActionableQuote,
  isQuoteEventSettlingForAction,
  isWaitingAutoSlippage,
  manualRefreshRequired,
}: {
  hasActionableQuote: boolean;
  isWaitingActionableQuote: boolean;
  isQuoteEventSettlingForAction: boolean;
  isWaitingAutoSlippage: boolean;
  manualRefreshRequired: boolean;
}) {
  if (manualRefreshRequired) {
    return false;
  }

  return (
    isWaitingActionableQuote ||
    (!hasActionableQuote && isQuoteEventSettlingForAction) ||
    isWaitingAutoSlippage
  );
}

export function isSameSwapQuoteAmountValue({
  currentAmount,
  requestAmount,
}: {
  currentAmount?: string;
  requestAmount?: string;
}) {
  if (requestAmount === undefined) {
    return true;
  }
  const normalizedCurrentAmount = currentAmount ?? '';
  if (!requestAmount && !normalizedCurrentAmount) {
    return true;
  }
  const requestAmountBN = new BigNumber(requestAmount);
  const currentAmountBN = new BigNumber(normalizedCurrentAmount);
  if (
    requestAmountBN.isFinite() &&
    !requestAmountBN.isNaN() &&
    currentAmountBN.isFinite() &&
    !currentAmountBN.isNaN()
  ) {
    return requestAmountBN.eq(currentAmountBN);
  }
  return requestAmount === normalizedCurrentAmount;
}

export function isSwapQuoteRequestForCurrentInput({
  currentAccountId,
  currentAddress,
  currentReceivingAddress,
  currentSwapType,
  fromAmount,
  fromToken,
  quoteKind,
  quoteRequest,
  toAmount,
  toToken,
}: {
  currentAccountId?: string;
  currentAddress?: string;
  currentReceivingAddress?: string;
  currentSwapType: ESwapTabSwitchType;
  fromAmount: string;
  fromToken?: ISwapToken;
  quoteKind: ESwapQuoteKind;
  quoteRequest?: {
    type?: ESwapTabSwitchType;
    fromToken?: ISwapToken;
    toToken?: ISwapToken;
    fromTokenAmount?: string;
    toTokenAmount?: string;
    kind?: ESwapQuoteKind;
    accountId?: string;
    address?: string;
    receivingAddress?: string;
  };
  toAmount: string;
  toToken?: ISwapToken;
}) {
  if (
    quoteRequest?.type !== currentSwapType ||
    (quoteRequest.kind ?? ESwapQuoteKind.SELL) !== quoteKind ||
    quoteRequest.accountId !== currentAccountId ||
    quoteRequest.address !== currentAddress ||
    quoteRequest.receivingAddress !== currentReceivingAddress ||
    !equalTokenNoCaseSensitive({
      token1: quoteRequest.fromToken,
      token2: fromToken,
    }) ||
    !equalTokenNoCaseSensitive({
      token1: quoteRequest.toToken,
      token2: toToken,
    }) ||
    quoteRequest.fromToken?.balanceMultiplier !==
      fromToken?.balanceMultiplier ||
    quoteRequest.toToken?.balanceMultiplier !== toToken?.balanceMultiplier
  ) {
    return false;
  }

  const requestAmount =
    quoteKind === ESwapQuoteKind.BUY
      ? quoteRequest.toTokenAmount
      : quoteRequest.fromTokenAmount;
  if (requestAmount === undefined) {
    return false;
  }
  return isSameSwapQuoteAmountValue({
    currentAmount: quoteKind === ESwapQuoteKind.BUY ? toAmount : fromAmount,
    requestAmount,
  });
}

export function isSwapOrBridgeQuoteType(swapType: ESwapTabSwitchType) {
  return (
    swapType === ESwapTabSwitchType.SWAP ||
    swapType === ESwapTabSwitchType.BRIDGE
  );
}

export function hasRequiredXmrQuoteAddresses({
  swapType,
  fromNetworkId,
  toNetworkId,
  fromAccountId,
  fromAddress,
  toAddress,
}: {
  swapType: ESwapTabSwitchType;
  fromNetworkId?: string;
  toNetworkId?: string;
  fromAccountId?: string;
  fromAddress?: string;
  toAddress?: string;
}) {
  const isXmrFrom = isXmrSwapNetwork(fromNetworkId);
  const isXmrTo = isXmrSwapNetwork(toNetworkId);
  return (
    (!isXmrFrom && !isXmrTo) ||
    (isSwapOrBridgeQuoteType(swapType) &&
      (!isXmrFrom ||
        Boolean(
          fromAccountId && hasXmrMainnetPrimaryAddressShape(fromAddress),
        )) &&
      (!isXmrTo || hasXmrMainnetPrimaryAddressShape(toAddress)))
  );
}

export function shouldShowSwapQuoteRequestLoading({
  swapType,
  hasCurrentActionableQuote,
  hasValidInput,
  isQuoteRequestStarting,
  quoteEventCompleted,
  quoteRequestMatchesInput,
}: {
  swapType: ESwapTabSwitchType;
  hasCurrentActionableQuote: boolean;
  hasValidInput: boolean;
  isQuoteRequestStarting: boolean;
  quoteEventCompleted: boolean;
  quoteRequestMatchesInput: boolean;
}) {
  if (!isSwapOrBridgeQuoteType(swapType) || !hasValidInput) {
    return false;
  }
  if (isQuoteRequestStarting) {
    return true;
  }
  if (!quoteRequestMatchesInput) {
    return true;
  }
  if (hasCurrentActionableQuote) {
    return false;
  }
  return !quoteEventCompleted;
}

export function shouldShowSwapQuoteLimitWarning({
  quoteEventCompleted,
  quoteEventFetching,
  quoteEventInterrupted,
}: {
  quoteEventCompleted: boolean;
  quoteEventFetching: boolean;
  quoteEventInterrupted?: boolean;
}) {
  return quoteEventCompleted && !quoteEventFetching && !quoteEventInterrupted;
}

export function isSwapQuoteFromCurrentEvent({
  quote,
  quoteEventTotalCount,
  quoteLoading,
  quoteEventFetching,
}: {
  quote?: IFetchQuoteResult;
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
  quoteLoading: boolean;
  quoteEventFetching: boolean;
}) {
  if (!quote) {
    return false;
  }
  if (quoteEventTotalCount.eventId) {
    return quote.eventId === quoteEventTotalCount.eventId;
  }
  return !quoteLoading && !quoteEventFetching;
}

/**
 * Proof that the selected quote belongs to the active quote round for the
 * current inputs. Pair equality alone cannot provide this, and neither can
 * event membership plus a lock match on their own: quoteAction's starting
 * interval clears the event id and writes the new lock BEFORE runQuoteEvent
 * flips the loading flags, so a retained previous quote would pass the
 * no-event-id fallback while the freshly written lock matches the current
 * input. That interval is identified by actionLock with no event id yet and
 * counts as unproven.
 */
export function isSwapQuoteProvenForCurrentRequest({
  quote,
  quoteEventTotalCount,
  quoteLoading,
  quoteEventFetching,
  quoteActionLocked,
  requestMatchesCurrentInput,
}: {
  quote?: IFetchQuoteResult;
  quoteEventTotalCount: ISwapQuoteEventTotalCount;
  quoteLoading: boolean;
  quoteEventFetching: boolean;
  quoteActionLocked: boolean;
  requestMatchesCurrentInput: boolean;
}) {
  if (quoteActionLocked && !quoteEventTotalCount.eventId) {
    return false;
  }
  return (
    isSwapQuoteFromCurrentEvent({
      quote,
      quoteEventTotalCount,
      quoteLoading,
      quoteEventFetching,
    }) && requestMatchesCurrentInput
  );
}

export function selectSwapPreviousActionableQuote({
  quotes,
  quoteEventTotalCount,
  currentEventProviderKeys,
  quoteLoading,
  quoteEventFetching,
}: ISwapPreviousQuoteInput) {
  const isQuoteRequesting = quoteLoading || quoteEventFetching;
  const previousQuotes = quotes.filter((quote) => {
    if (!isSwapQuoteActionable(quote)) {
      return false;
    }

    const isCurrentEventQuote = isSwapQuoteFromCurrentEvent({
      quote,
      quoteEventTotalCount,
      quoteLoading,
      quoteEventFetching,
    });
    if (!isCurrentEventQuote) {
      return true;
    }

    // Re-quote keeps compatible provider results by assigning the new event
    // id. Until that provider responds, the retained result remains display-only
    // and must not disappear when another provider returns first.
    return (
      (isQuoteRequesting || quoteEventTotalCount.paused) &&
      Boolean(quoteEventTotalCount.eventId) &&
      !hasSwapCurrentEventProvider(quote, currentEventProviderKeys)
    );
  });

  return selectBestQuote(previousQuotes);
}

export function selectSwapCurrentQuote({
  currentEventSortedQuotes,
  selectionIntent,
  quoteEventTotalCount,
  currentEventProviderKeys,
  quoteEventCompleted = false,
  deferNonActionableQuoteUntilEventSettled = false,
}: ISwapCurrentQuoteInput) {
  const actionableQuotes = currentEventSortedQuotes.filter(
    isSwapQuoteActionable,
  );
  const isWaitingForAuthoritativeTotalCount =
    quoteEventTotalCount.totalQuoteCountReceived === false;
  const isWaitingForMoreProviders =
    quoteEventTotalCount.count > currentEventProviderKeys.length;
  const shouldDeferNonActionableQuote =
    deferNonActionableQuoteUntilEventSettled &&
    !quoteEventCompleted &&
    (isWaitingForAuthoritativeTotalCount || isWaitingForMoreProviders) &&
    actionableQuotes.length === 0;

  if (selectionIntent?.type === 'manual-provider') {
    const manualQuote = currentEventSortedQuotes.find(
      (quote) =>
        buildSwapQuoteProviderKey(quote) ===
        buildSwapQuoteProviderKey(selectionIntent),
    );

    if (manualQuote) {
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      if (isSwapQuoteActionable(manualQuote)) {
        return manualQuote;
      }

      return (
        selectBestQuote(
          // eslint-disable-next-line @typescript-eslint/no-use-before-define
          actionableQuotes,
        ) ?? manualQuote
      );
    }

    if (
      quoteEventTotalCount.count > 0 &&
      !hasSwapCurrentEventProvider(selectionIntent, currentEventProviderKeys)
    ) {
      return undefined;
    }
  }

  if (shouldDeferNonActionableQuote) {
    return undefined;
  }

  return selectBestQuote(currentEventSortedQuotes);
}

export function getSwapQuoteProgressState({
  quoteLoading,
  quoteEventFetching,
  quoteCurrentSelect,
  previousQuote,
  quoteEventTotalCount = { count: 0 },
  quoteEventCompleted = false,
  quoteEventError,
}: ISwapQuoteProgressInput): ISwapQuoteProgressState {
  const isCurrentQuoteForActiveEvent = isSwapQuoteFromCurrentEvent({
    quote: quoteCurrentSelect,
    quoteEventTotalCount,
    quoteLoading,
    quoteEventFetching,
  });
  const currentQuote = isCurrentQuoteForActiveEvent
    ? quoteCurrentSelect
    : undefined;
  const fallbackPreviousQuote =
    !isCurrentQuoteForActiveEvent && isSwapQuoteActionable(quoteCurrentSelect)
      ? quoteCurrentSelect
      : undefined;
  const displayPreviousQuote = previousQuote ?? fallbackPreviousQuote;
  const hasActionableQuote = isSwapQuoteActionable(currentQuote);
  const hasPreviousActionableQuote =
    isSwapQuoteActionable(displayPreviousQuote);
  const isQuoteRequesting = quoteLoading || quoteEventFetching;
  const hasTerminalQuoteEvent = hasSwapQuoteEventTotalCount({
    quoteEventTotalCount,
    quoteEventCompleted,
  });
  const hasCurrentQuoteFailure =
    quoteEventCompleted &&
    hasTerminalQuoteEvent &&
    !hasActionableQuote &&
    !(quoteEventTotalCount.paused && hasPreviousActionableQuote);

  let phase = ESwapQuoteUiPhase.Idle;
  let displayQuote = currentQuote;
  if (quoteEventError?.message) {
    phase = ESwapQuoteUiPhase.Error;
    displayQuote = undefined;
  } else if (hasActionableQuote) {
    phase = ESwapQuoteUiPhase.HasQuote;
  } else if (
    isSwapZeroProviderQuoteCompleted({
      quoteEventTotalCount,
      quoteEventCompleted,
    }) ||
    hasCurrentQuoteFailure
  ) {
    phase = ESwapQuoteUiPhase.ZeroProvider;
    displayQuote = undefined;
  } else if (isQuoteRequesting && hasPreviousActionableQuote) {
    phase = ESwapQuoteUiPhase.StaleRefreshing;
    displayQuote = displayPreviousQuote;
  } else if (isQuoteRequesting) {
    phase = ESwapQuoteUiPhase.Waiting;
  } else if (hasPreviousActionableQuote) {
    phase = ESwapQuoteUiPhase.HasQuote;
    displayQuote = displayPreviousQuote;
  }

  return {
    quoteLoading,
    quoteEventFetching,
    hasActionableQuote,
    hasPreviousActionableQuote,
    isWaitingActionableQuote: isQuoteRequesting && !hasActionableQuote,
    isQuotePresentationLoading: phase === ESwapQuoteUiPhase.Waiting,
    phase,
    displayQuote,
    previousQuote: displayPreviousQuote,
  };
}
