import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';
import { useIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useIsMounted } from '@onekeyhq/kit/src/hooks/useIsMounted';
import { useRouteIsFocused } from '@onekeyhq/kit/src/hooks/useRouteIsFocused';
import {
  useSwapFromTokenAmountAtom,
  useSwapSelectFromTokenAtom,
  useSwapSelectToTokenAtom,
  useSwapSelectedFromTokenBalanceAtom,
  useSwapSelectedTokenBalanceMetaAtom,
  useSwapToTokenAmountAtom,
  useSwapTwapIntervalSecondsAtom,
  useSwapTwapNumberOfPartsAtom,
  useSwapTwapPriceProtectionConfirmedAtom,
  useSwapTwapPriceProtectionEditedAtom,
  useSwapTwapPriceProtectionPercentAtom,
  useSwapTwapProtectionRateAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import {
  ESwapTwapFormError,
  applySwapTwapTerms,
  clampSwapTwapProtectionPercent,
  getSwapTwapProtectionTier,
  getSwapTwapTotalDurationSeconds,
  isSwapTwapProtectionPercentInRange,
  isTwapPartTooSmallMessage,
  validateSwapTwapForm,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import {
  SWAP_TWAP_MAX_PARTS,
  SWAP_TWAP_MIN_INTERVAL_SECONDS,
  SWAP_TWAP_MIN_PARTS,
} from '@onekeyhq/shared/types/swap/twapTypes';
import type { ISwapTwapQuoteResult } from '@onekeyhq/shared/types/swap/twapTypes';
import {
  ESwapDirectionType,
  ESwapTabSwitchType,
} from '@onekeyhq/shared/types/swap/types';

import { useSwapAddressInfo } from '../../hooks/useSwapAccount';
import { isSwapMaxAmountCurrent } from '../../utils/swapAmountUtils';
import {
  buildSwapBalanceAccountIdentity,
  resolveVerifiedSwapBalance,
} from '../../utils/swapBalanceOwnerUtils';
import {
  type ITwapQuoteMetrics,
  getTwapTradeFields,
  logTwapInteraction,
  logTwapQuote,
} from '../utils/twapAnalytics';
import {
  getTwapMinSellPerPart,
  getTwapPairKey,
  resolveTwapRateTarget,
} from '../utils/twapDisplayUtils';

import type { ITwapProtectionRate } from '../utils/twapDisplayUtils';

const TWAP_QUOTE_DEBOUNCE_MS = 300;
const TWAP_QUOTE_POLL_MS = 15_000;
const TWAP_QUOTE_MAX_AGE_MS = 120_000;
// Zero address fallback allows previewing quotes before wallet connection.
const PREVIEW_FALLBACK_EVM_ADDRESS =
  '0x000000000000000000000000000000000000dEaD';

// "To" as the form shows it: rounded down to at most 6 places (8 under
// 0.0001), never past the token's own decimals.
function formatTwapToAmountForInput(amount: string, decimals: number) {
  const rawBn = new BigNumber(amount);
  if (!rawBn.isFinite()) {
    return '';
  }
  const maxDisplayDecimals = Math.min(
    decimals,
    rawBn.gt(0) && rawBn.lt(0.0001) ? 8 : 6,
  );
  return rawBn
    .decimalPlaces(maxDisplayDecimals, BigNumber.ROUND_DOWN)
    .toFixed();
}

interface ITwapQuoteAnswer {
  // Undefined when the request failed or found no TWAP quote.
  quote?: ISwapTwapQuoteResult;
  pairKey: string;
  contextKey: string;
  termsKey: string;
  intervalSeconds: number;
  fromAmount: string;
  priceProtectionPercent: number;
  receivedAt: number;
  metrics?: ITwapQuoteMetrics;
}

function isExpired(receivedAt?: number) {
  return (
    receivedAt !== undefined && Date.now() - receivedAt > TWAP_QUOTE_MAX_AGE_MS
  );
}

export function useSwapTwapQuote({
  paused = false,
  visitId,
}: { paused?: boolean; visitId?: string } = {}) {
  const isFocused = useRouteIsFocused();
  const intl = useIntl();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [fromTokenAmount, setFromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setToTokenAmount] = useSwapToTokenAmountAtom();
  const [fromTokenBalance] = useSwapSelectedFromTokenBalanceAtom();
  const [tokenBalanceMeta] = useSwapSelectedTokenBalanceMetaAtom();

  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const toAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);

  const isTwapActive = swapTypeSwitch === ESwapTabSwitchType.TWAP;
  // Max belongs to the account that filled it. A restored pair may resolve
  // its account after the draft has already reached the form.
  const maxSnapshot = fromTokenAmount.maxAmountSnapshot;
  const canUseInput =
    !maxSnapshot ||
    (fromAddressInfo.isAddressInfoReady &&
      isSwapMaxAmountCurrent({
        snapshot: maxSnapshot,
        displayAmount: fromTokenAmount.value,
        token: fromToken,
        accountId: fromAddressInfo.accountInfo?.account?.id,
        accountAddress: fromAddressInfo.address,
      }));
  const fromAmount = canUseInput ? fromTokenAmount.value : '';
  useEffect(() => {
    if (!isTwapActive || canUseInput || !fromAddressInfo.isAddressInfoReady) {
      return;
    }
    setFromTokenAmount((current) =>
      current === fromTokenAmount ? { value: '', isInput: true } : current,
    );
  }, [
    canUseInput,
    fromAddressInfo.isAddressInfoReady,
    fromTokenAmount,
    isTwapActive,
    setFromTokenAmount,
  ]);

  const [intervalSeconds, setIntervalSeconds] =
    useSwapTwapIntervalSecondsAtom();
  const [numberOfParts, setNumberOfParts] = useSwapTwapNumberOfPartsAtom();
  const [storedProtectionPercent, setPriceProtectionPercent] =
    useSwapTwapPriceProtectionPercentAtom();
  const [priceProtectionEdited, setPriceProtectionEdited] =
    useSwapTwapPriceProtectionEditedAtom();
  const [storedRate, setProtectionRate] = useSwapTwapProtectionRateAtom();
  const [storedConfirmation, setConfirmation] =
    useSwapTwapPriceProtectionConfirmedAtom();

  const [quoteState, setQuoteState] = useState<ITwapQuoteAnswer | undefined>(
    undefined,
  );
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [fetchError, setFetchError] = useState<{
    contextKey: string;
    message: string;
  }>();
  // True while the next poll is counting down, so the refresh icon runs with it.
  const [autoRefreshActive, setAutoRefreshActive] = useState(false);
  const [termsRetryCount, setTermsRetryCount] = useState(0);

  const totalDurationSeconds = useMemo(
    () =>
      getSwapTwapTotalDurationSeconds({
        numberOfParts,
        intervalSeconds,
      }),
    [intervalSeconds, numberOfParts],
  );

  const protectionTier = useMemo(
    () => getSwapTwapProtectionTier(totalDurationSeconds),
    [totalDurationSeconds],
  );

  const pairKey = getTwapPairKey(fromToken, toToken);
  const protectionRate =
    storedRate?.pairKey === pairKey ? storedRate : undefined;
  const pairChanged = !!storedRate && !protectionRate;
  useEffect(() => {
    if (pairChanged) {
      setProtectionRate(undefined);
      setPriceProtectionEdited(false);
      setConfirmation(undefined);
    }
  }, [
    pairChanged,
    setProtectionRate,
    setPriceProtectionEdited,
    setConfirmation,
  ]);
  // A change here moves the price, so only the server can answer it.
  const contextKey = [
    pairKey,
    fromAmount,
    numberOfParts,
    fromAddressInfo.address?.toLowerCase() ?? '',
    fromAddressInfo.accountInfo?.account?.id ?? '',
  ].join('|');
  const referenceQuote =
    quoteState?.contextKey === contextKey ? quoteState.quote : undefined;
  // A provider message belongs to its quote. Keeping a second copy would
  // briefly show the previous minimum while the new input is debounced.
  const quoteError =
    referenceQuote?.errorMessage ??
    (fetchError?.contextKey === contextKey ? fetchError.message : undefined);
  const hasPerPartMinimum = Boolean(
    getTwapMinSellPerPart(intl, referenceQuote),
  );
  // Refresh the percentage from the user's price, never the other way around.
  const rateTerms = useMemo(() => {
    if (!protectionRate || !fromToken || !toToken) return undefined;
    return resolveTwapRateTarget({
      fromToken,
      toToken,
      fromAmount,
      quote: referenceQuote,
      rate: protectionRate.rate,
      toIsBase: protectionRate.toIsBase,
    });
  }, [fromToken, toToken, fromAmount, protectionRate, referenceQuote]);
  const priceProtectionPercent =
    rateTerms?.priceProtectionPercent ??
    (priceProtectionEdited && !pairChanged
      ? storedProtectionPercent
      : protectionTier.defaultPercent);
  // These do not move the price and are applied to the quote at hand.
  const termsKey = [
    intervalSeconds,
    // A refresh can change the derived percent, but it is not a new user
    // request. Key retries by the fixed target to avoid a feedback loop.
    protectionRate
      ? [protectionRate.toIsBase, protectionRate.rate].join(':')
      : priceProtectionPercent,
    toAddressInfo.address?.toLowerCase() ?? '',
  ].join('|');
  // A poll may lower the displayed risk and then raise it again. Only an
  // explicit check can establish a ceiling, never a quote refresh.
  const orderKey = [contextKey, termsKey].join('|');
  const priceProtectionConfirmed =
    storedConfirmation?.orderKey === orderKey &&
    (!protectionRate || !referenceQuote?.toAmount || !!rateTerms) &&
    priceProtectionPercent <= storedConfirmation.maxPercent;
  const setPriceProtectionConfirmed = useCallback(
    (confirmed: boolean) => {
      const changedAtMs = Date.now();
      setConfirmation(
        confirmed
          ? {
              orderKey,
              maxPercent: priceProtectionPercent,
              confirmedAtMs: changedAtMs,
            }
          : undefined,
      );
      logTwapInteraction(visitId, {
        action: confirmed ? 'protectionConfirm' : 'protectionUncheck',
        checked: confirmed,
        changedAtMs,
        protectionRange: priceProtectionPercent,
      });
    },
    [orderKey, priceProtectionPercent, setConfirmation, visitId],
  );
  // `quote` answers the form as it stands, so review never runs on numbers from
  // an earlier amount or schedule. `displayQuote` also covers the moment a
  // change is being re-quoted: the last answer for the same pair stays on
  // screen instead of blanking out and coming back.
  const quote = useMemo(() => {
    if (!quoteState || !referenceQuote) return undefined;
    if (
      hasPerPartMinimum ||
      isTwapPartTooSmallMessage(referenceQuote.errorMessage)
    ) {
      return referenceQuote;
    }
    if (protectionRate) {
      // A rounded percentage alone cannot represent the selected rate.
      if (!rateTerms?.minPartLimit) return undefined;
    } else if (quoteState.termsKey === termsKey) {
      return referenceQuote;
    }
    return applySwapTwapTerms({
      quote: referenceQuote,
      quotedPercent: quoteState.priceProtectionPercent,
      intervalSeconds,
      priceProtectionPercent,
      minPartLimit: rateTerms?.minPartLimit,
    });
  }, [
    hasPerPartMinimum,
    referenceQuote,
    intervalSeconds,
    priceProtectionPercent,
    quoteState,
    termsKey,
    protectionRate,
    rateTerms,
  ]);
  const displayQuote = useMemo(
    () =>
      quoteState?.quote && quoteState.pairKey === pairKey
        ? {
            ...quoteState.quote,
            // The rate is read from the quote's own amounts. Without its
            // amount the card would divide the old result by the new input.
            fromAmount: quoteState.quote.fromAmount ?? quoteState.fromAmount,
          }
        : undefined,
    [pairKey, quoteState],
  );
  // TWAP quotes take seconds, so while a new amount is being re-quoted "to"
  // follows the form at the last quoted rate rather than pairing the new
  // amount with the old result.
  const displayToAmount = useMemo(() => {
    const quotedTo = displayQuote?.toAmount;
    if (!quotedTo || quote) {
      return quotedTo;
    }
    // Multiply before dividing: the ratio of a tiny amount to the quoted one
    // can round to 0.
    const estimate = new BigNumber(quotedTo)
      .multipliedBy(fromAmount)
      .dividedBy(quoteState?.fromAmount ?? '');
    return estimate.isFinite() && estimate.gte(0)
      ? estimate.toFixed()
      : undefined;
  }, [displayQuote?.toAmount, fromAmount, quote, quoteState?.fromAmount]);

  useEffect(() => {
    if (priceProtectionPercent !== storedProtectionPercent) {
      setPriceProtectionPercent(priceProtectionPercent);
    }
    if (storedConfirmation && !priceProtectionConfirmed) {
      setConfirmation(undefined);
    }
  }, [
    priceProtectionPercent,
    storedProtectionPercent,
    setPriceProtectionPercent,
    storedConfirmation,
    priceProtectionConfirmed,
    setConfirmation,
  ]);

  const handlePriceProtectionChange = useCallback(
    (nextPercent: number, edited = true, target?: ITwapProtectionRate) => {
      setProtectionRate(target ? { ...target, pairKey } : undefined);
      setPriceProtectionEdited(edited);
      setConfirmation(undefined);
      setPriceProtectionPercent(clampSwapTwapProtectionPercent(nextPercent));
    },
    [
      pairKey,
      setProtectionRate,
      setConfirmation,
      setPriceProtectionEdited,
      setPriceProtectionPercent,
    ],
  );

  const verifiedBalance = useMemo(
    () =>
      resolveVerifiedSwapBalance({
        balance: fromTokenBalance,
        balanceMeta: tokenBalanceMeta.from,
        token: fromToken,
        accountAddress: fromAddressInfo.address,
        accountIdentity: buildSwapBalanceAccountIdentity(
          fromAddressInfo.activeAccount,
        ),
        isAddressInfoReady: fromAddressInfo.isAddressInfoReady,
        isSourceAccountUnresolved:
          fromAddressInfo.isImportedSourceAccountUnresolved,
      }),
    [
      fromAddressInfo.activeAccount,
      fromAddressInfo.address,
      fromAddressInfo.isAddressInfoReady,
      fromAddressInfo.isImportedSourceAccountUnresolved,
      fromToken,
      fromTokenBalance,
      tokenBalanceMeta.from,
    ],
  );

  const baseFormError = useMemo(
    () =>
      validateSwapTwapForm({
        fromAmount,
        balance: fromAddressInfo.address ? verifiedBalance : undefined,
        numberOfParts,
        intervalSeconds,
        priceProtectionPercent,
        priceProtectionConfirmed,
      }),
    [
      fromAddressInfo.address,
      fromAmount,
      intervalSeconds,
      numberOfParts,
      priceProtectionConfirmed,
      priceProtectionPercent,
      verifiedBalance,
    ],
  );

  const isServerPartTooSmall =
    hasPerPartMinimum || isTwapPartTooSmallMessage(quoteError);

  const formError = useMemo(() => {
    if (
      baseFormError === ESwapTwapFormError.INSUFFICIENT_BALANCE ||
      baseFormError === ESwapTwapFormError.ENTER_AMOUNT
    ) {
      return baseFormError;
    }
    if (isServerPartTooSmall) {
      return ESwapTwapFormError.PART_TOO_SMALL;
    }
    return baseFormError;
  }, [baseFormError, isServerPartTooSmall]);

  const canFetchQuote = useMemo(() => {
    const amount = new BigNumber(fromAmount);
    if (
      !isTwapActive ||
      !fromToken ||
      !toToken ||
      fromToken.networkId !== toToken.networkId ||
      !amount.isFinite() ||
      amount.lte(0) ||
      !Number.isInteger(numberOfParts) ||
      numberOfParts < SWAP_TWAP_MIN_PARTS ||
      numberOfParts > SWAP_TWAP_MAX_PARTS ||
      !Number.isInteger(intervalSeconds) ||
      intervalSeconds < SWAP_TWAP_MIN_INTERVAL_SECONDS ||
      !isSwapTwapProtectionPercentInRange(priceProtectionPercent)
    ) {
      return false;
    }
    return true;
  }, [
    fromToken,
    fromAmount,
    intervalSeconds,
    isTwapActive,
    numberOfParts,
    priceProtectionPercent,
    toToken,
  ]);

  const requestIdRef = useRef<string | undefined>(undefined);
  const cancelPendingQuote = useCallback(() => {
    const requestId = requestIdRef.current;
    if (requestId) {
      requestIdRef.current = undefined;
      void backgroundApiProxy.serviceSwap.cancelFetchTwapQuote(requestId);
    }
  }, []);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // Replaces a request Review is waiting for. Unlike the poll timer, it outlives
  // the start of that request.
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  // When the request for the current form was scheduled or sent, 0 without one.
  const requestDueAtRef = useRef(0);
  const prevContextKeyRef = useRef(contextKey);
  const usableQuoteReceivedAtRef = useRef<number | undefined>(undefined);
  usableQuoteReceivedAtRef.current = quote ? quoteState?.receivedAt : undefined;

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = undefined;
    }
    setAutoRefreshActive(false);
  }, []);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = undefined;
    }
  }, []);

  // Read when a request is sent. As dependencies of the request, the terms and
  // the token objects a balance refresh replaces would cancel it and start over.
  const latestForm = {
    visitId,
    walletType: fromAddressInfo.activeAccount?.wallet?.type,
    accountId: fromAddressInfo.accountInfo?.account?.id,
    canFetchQuote,
    contextKey,
    fromAddress: fromAddressInfo.address,
    fromAmount,
    fromToken,
    intervalSeconds,
    numberOfParts,
    pairKey,
    priceProtectionPercent,
    termsKey,
    toAddress: toAddressInfo.address,
    toToken,
  };
  const latestFormRef = useRef(latestForm);
  latestFormRef.current = latestForm;

  const runFetchQuote = useCallback(
    async ({
      silent = false,
      trigger = 'input',
    }: { silent?: boolean; trigger?: ITwapQuoteMetrics['trigger'] } = {}) => {
      clearPollTimer();
      const form = latestFormRef.current;
      if (!form.canFetchQuote || !form.fromToken || !form.toToken) {
        return;
      }
      cancelPendingQuote();
      const requestId = generateUUID();
      requestIdRef.current = requestId;
      const startedAt = Date.now();
      requestDueAtRef.current = startedAt;
      if (!silent) {
        setQuoteLoading(true);
      }
      setFetchError(undefined);

      const userAddress = form.fromAddress || PREVIEW_FALLBACK_EVM_ADDRESS;
      const params = {
        fromToken: form.fromToken,
        toToken: form.toToken,
        fromTokenAmount: form.fromAmount,
        userAddress,
        receivingAddress: form.toAddress || userAddress,
        accountId: form.accountId,
        numberOfParts: form.numberOfParts,
        timeBetweenParts: form.intervalSeconds,
        priceProtectionPercent: form.priceProtectionPercent,
      };
      const buildAnswer = (
        answer?: ISwapTwapQuoteResult,
        failed = false,
      ): ITwapQuoteAnswer => {
        const receivedAt = Date.now();
        const metrics =
          !silent && form.visitId
            ? {
                trade: getTwapTradeFields(params),
                visitId: form.visitId,
                trigger,
                durationMs: Math.max(0, receivedAt - startedAt),
                walletType: form.walletType,
                failed,
              }
            : undefined;
        return { ...form, quote: answer, receivedAt, metrics };
      };

      try {
        const res = await backgroundApiProxy.serviceSwap.fetchTwapQuote(
          params,
          requestId,
        );
        if (requestId !== requestIdRef.current) {
          return;
        }
        setQuoteState(buildAnswer(res));
        if (res?.toAmount) {
          setToTokenAmount({
            value: formatTwapToAmountForInput(
              res.toAmount,
              form.toToken.decimals,
            ),
            isInput: false,
          });
        } else if (!silent) {
          setToTokenAmount({
            value: '',
            isInput: false,
          });
        }
      } catch (error) {
        if (requestId !== requestIdRef.current) {
          return;
        }
        const message =
          error instanceof Error ? error.message : String(error ?? '');
        setFetchError({ contextKey: form.contextKey, message });
        if (!silent) {
          setQuoteState(buildAnswer(undefined, true));
          setToTokenAmount({
            value: '',
            isInput: false,
          });
        }
      } finally {
        if (requestId === requestIdRef.current) {
          requestIdRef.current = undefined;
          requestDueAtRef.current = 0;
          setQuoteLoading(false);
          clearRetryTimer();
          pollTimerRef.current = setTimeout(() => {
            void runFetchQuote({ silent: true });
          }, TWAP_QUOTE_POLL_MS);
          setAutoRefreshActive(true);
        }
      }
    },
    [cancelPendingQuote, clearPollTimer, clearRetryTimer, setToTokenAmount],
  );

  // A quote only answers the form it was fetched for. Once the form moves on it
  // stays for display, even if the form later returns to it.
  const keepQuoteForDisplayOnly = useCallback(() => {
    setQuoteState((prev) =>
      prev?.contextKey ? { ...prev, contextKey: '' } : prev,
    );
  }, []);

  // An error, or a minimum the app cannot recompute, only answers the terms it
  // was asked for. New terms then need a new request.
  const isAnswerForOtherTerms =
    (!protectionRate ||
      !!rateTerms?.minPartLimit ||
      !referenceQuote?.toAmount ||
      !!referenceQuote.errorMessage) &&
    !quote &&
    quoteState?.contextKey === contextKey &&
    quoteState.termsKey !== termsKey;
  useEffect(() => {
    if (isAnswerForOtherTerms) {
      setTermsRetryCount((count) => count + 1);
    }
  }, [isAnswerForOtherTerms, termsKey]);

  // Only the form knows whether a late answer can be reused with new terms.
  // Consume its metrics once, including when the form discards that answer.
  const handledMetrics = useRef<ITwapQuoteMetrics | undefined>(undefined);
  useEffect(() => {
    const metrics = quoteState?.metrics;
    if (!metrics || metrics === handledMetrics.current) return;
    handledMetrics.current = metrics;
    if (
      isAnswerForOtherTerms ||
      quoteState.contextKey !== contextKey ||
      metrics.visitId !== visitId
    ) {
      return;
    }
    logTwapQuote(metrics, referenceQuote, isServerPartTooSmall);
  }, [
    contextKey,
    isAnswerForOtherTerms,
    isServerPartTooSmall,
    quoteState,
    referenceQuote,
    visitId,
  ]);

  useEffect(() => {
    if (!isTwapActive) {
      cancelPendingQuote();
      clearPollTimer();
      setQuoteLoading(false);
      return;
    }

    const contextChanged = prevContextKeyRef.current !== contextKey;
    prevContextKeyRef.current = contextKey;

    if (!canFetchQuote) {
      cancelPendingQuote();
      clearPollTimer();
      setQuoteState(undefined);
      setFetchError(undefined);
      setQuoteLoading(false);
      setToTokenAmount({
        value: '',
        isInput: false,
      });
      return;
    }

    if (contextChanged) {
      cancelPendingQuote();
      setQuoteLoading(false);
      setFetchError(undefined);
      keepQuoteForDisplayOnly();
    }

    if (paused || !isFocused) {
      clearPollTimer();
      return;
    }

    requestDueAtRef.current = Date.now();
    // Review can invalidate the quote while this refresh is still debouncing.
    const scheduledQuoteAt = usableQuoteReceivedAtRef.current;
    const debounceTimer = setTimeout(() => {
      // The form can come back with a quote that still answers it, for one after
      // another recipient was chosen. That quote is refreshed like by the poll.
      const receivedAt = usableQuoteReceivedAtRef.current;
      const expired = isExpired(receivedAt ?? scheduledQuoteAt);
      void runFetchQuote({
        silent: receivedAt !== undefined && !expired,
        trigger: expired ? 'expired' : 'input',
      });
    }, TWAP_QUOTE_DEBOUNCE_MS);

    return () => {
      cancelPendingQuote();
      requestDueAtRef.current = 0;
      clearTimeout(debounceTimer);
      clearPollTimer();
      clearRetryTimer();
    };
  }, [
    canFetchQuote,
    cancelPendingQuote,
    clearPollTimer,
    clearRetryTimer,
    contextKey,
    isFocused,
    isTwapActive,
    keepQuoteForDisplayOnly,
    paused,
    runFetchQuote,
    setToTokenAmount,
    termsRetryCount,
  ]);

  useEffect(() => {
    if (!isTwapActive) {
      return;
    }
    if (!canFetchQuote || !displayToAmount || !toToken) {
      if (!quoteLoading) {
        setToTokenAmount((prev) =>
          prev.value === '' && !prev.isInput
            ? prev
            : { value: '', isInput: false },
        );
      }
      return;
    }
    const formattedTo = formatTwapToAmountForInput(
      displayToAmount,
      toToken.decimals,
    );
    setToTokenAmount((prev) =>
      prev.value === formattedTo && !prev.isInput
        ? prev
        : { value: formattedTo, isInput: false },
    );
  }, [
    canFetchQuote,
    displayToAmount,
    isTwapActive,
    quoteLoading,
    setToTokenAmount,
    toToken,
  ]);

  // The refresh animation can finish after review opens or the form unmounts.
  const isMounted = useIsMounted();
  const quotingPausedRef = useRef(false);
  quotingPausedRef.current = paused || !isFocused;
  const refreshQuote = useCallback(() => {
    if (!isMounted.current || quotingPausedRef.current) return;
    void runFetchQuote({ trigger: 'manual' });
  }, [isMounted, runFetchQuote]);

  // Background refreshes replace the quote about every 20 seconds, so an old
  // one means they kept failing or the app was suspended. Returns true when the
  // quote has to be replaced: it is no longer offered for review, and a new one
  // is asked for unless a recent request is already bringing it.
  const quoteReceivedAt = quoteState?.receivedAt;
  const quoteExpired = Boolean(quote && isExpired(quoteReceivedAt));
  const refreshExpiredQuote = useCallback(() => {
    if (!isExpired(quoteReceivedAt)) {
      return false;
    }
    keepQuoteForDisplayOnly();
    let pendingMs = Date.now() - requestDueAtRef.current;
    if (pendingMs < TWAP_QUOTE_POLL_MS) {
      setQuoteLoading(true);
    } else {
      pendingMs = 0;
      void runFetchQuote({ trigger: 'expired' });
    }
    // Review is disabled meanwhile, so a request that hangs is replaced before it
    // times out. Only once: a slow connection has to get an answer at all.
    clearRetryTimer();
    retryTimerRef.current = setTimeout(() => {
      void runFetchQuote({ trigger: 'expired' });
    }, TWAP_QUOTE_POLL_MS - pendingMs);
    return true;
  }, [
    clearRetryTimer,
    keepQuoteForDisplayOnly,
    quoteReceivedAt,
    runFetchQuote,
  ]);

  // Silent polls keep the last review quote. Its fee must disappear even
  // when the failed request or the previous quote has an empty error string.
  // Local changes can rewrite the interval in the effective quote. Check
  // the original response against the interval requested from the provider.
  const schedule = referenceQuote?.quoteResultCtx?.cowTwap;
  let quoteFeeStatus: 'ready' | 'refreshing' | undefined;
  if (
    quote &&
    schedule?.numberOfParts === numberOfParts &&
    schedule.timeBetweenParts === quoteState?.intervalSeconds &&
    !quoteExpired &&
    canFetchQuote &&
    isFocused &&
    !paused &&
    fetchError?.contextKey !== contextKey
  ) {
    quoteFeeStatus =
      autoRefreshActive && !quoteLoading ? 'ready' : 'refreshing';
  }

  let protectionMode: 'rate' | 'percent' | 'default' = 'default';
  if (protectionRate) protectionMode = 'rate';
  else if (priceProtectionEdited && !pairChanged) protectionMode = 'percent';

  return {
    fromToken,
    toToken,
    fromAmount,
    intervalSeconds,
    setIntervalSeconds,
    numberOfParts,
    setNumberOfParts,
    protectionTier,
    protectionMode,
    protectionRate,
    referenceQuote,
    protectionQuotePending:
      canFetchQuote &&
      isFocused &&
      !paused &&
      !referenceQuote &&
      (quoteLoading || quoteState?.contextKey !== contextKey),
    priceProtectionPercent,
    handlePriceProtectionChange,
    priceProtectionConfirmed,
    priceProtectionConfirmedAtMs: priceProtectionConfirmed
      ? storedConfirmation.confirmedAtMs
      : undefined,
    setPriceProtectionConfirmed,
    quote,
    quoteExpired,
    quoteFeeStatus,
    displayQuote,
    quoteLoading,
    quoteError,
    formError,
    autoRefreshActive,
    refreshQuote,
    refreshExpiredQuote,
  };
}
