import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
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
  useSwapTwapRateInvertedAtom,
  useSwapTypeSwitchAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import {
  ESwapTwapFormError,
  getSwapTwapProtectionTier,
  getSwapTwapTotalDurationSeconds,
  validateSwapTwapForm,
} from '@onekeyhq/shared/src/utils/swapTwapUtils';
import { checkWrappedTokenPair } from '@onekeyhq/shared/src/utils/tokenUtils';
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
import {
  buildSwapBalanceAccountIdentity,
  resolveVerifiedSwapBalance,
} from '../../utils/swapBalanceOwnerUtils';

const TWAP_QUOTE_DEBOUNCE_MS = 300;
const TWAP_QUOTE_POLL_MS = 15_000;
// Zero address fallback allows previewing quotes before wallet connection.
const PREVIEW_FALLBACK_EVM_ADDRESS =
  '0x000000000000000000000000000000000000dEaD';

export function useSwapTwapQuote({
  paused = false,
}: { paused?: boolean } = {}) {
  const isFocused = useRouteIsFocused();
  const [swapTypeSwitch] = useSwapTypeSwitchAtom();
  const [fromToken] = useSwapSelectFromTokenAtom();
  const [toToken] = useSwapSelectToTokenAtom();
  const [fromTokenAmount] = useSwapFromTokenAmountAtom();
  const [, setToTokenAmount] = useSwapToTokenAmountAtom();
  const [fromTokenBalance] = useSwapSelectedFromTokenBalanceAtom();
  const [tokenBalanceMeta] = useSwapSelectedTokenBalanceMetaAtom();

  const fromAddressInfo = useSwapAddressInfo(ESwapDirectionType.FROM);
  const toAddressInfo = useSwapAddressInfo(ESwapDirectionType.TO);

  const [intervalSeconds, setIntervalSeconds] =
    useSwapTwapIntervalSecondsAtom();
  const [numberOfParts, setNumberOfParts] = useSwapTwapNumberOfPartsAtom();
  const [priceProtectionPercent, setPriceProtectionPercent] =
    useSwapTwapPriceProtectionPercentAtom();
  const [priceProtectionEdited, setPriceProtectionEdited] =
    useSwapTwapPriceProtectionEditedAtom();
  const [priceProtectionConfirmed, setPriceProtectionConfirmed] =
    useSwapTwapPriceProtectionConfirmedAtom();
  const [rateInverted, setRateInverted] = useSwapTwapRateInvertedAtom();

  const [quote, setQuote] = useState<ISwapTwapQuoteResult | undefined>(
    undefined,
  );
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | undefined>(undefined);

  const isTwapActive = swapTypeSwitch === ESwapTabSwitchType.TWAP;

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

  useEffect(() => {
    if (
      !priceProtectionEdited &&
      priceProtectionPercent !== protectionTier.defaultPercent
    ) {
      setPriceProtectionPercent(protectionTier.defaultPercent);
      setPriceProtectionConfirmed(false);
    }
  }, [
    priceProtectionEdited,
    priceProtectionPercent,
    protectionTier.defaultPercent,
    setPriceProtectionConfirmed,
    setPriceProtectionPercent,
  ]);

  const handlePriceProtectionChange = useCallback(
    (nextPercent: number) => {
      const clamped = Math.max(
        0.1,
        Math.min(50, Number(nextPercent.toFixed(2))),
      );
      setPriceProtectionEdited(true);
      setPriceProtectionConfirmed(false);
      setPriceProtectionPercent(clamped);
    },
    [
      setPriceProtectionConfirmed,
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
        fromAmount: fromTokenAmount.value,
        balance: fromAddressInfo.address ? verifiedBalance : undefined,
        numberOfParts,
        intervalSeconds,
        priceProtectionPercent,
        priceProtectionConfirmed,
      }),
    [
      fromAddressInfo.address,
      fromTokenAmount.value,
      intervalSeconds,
      numberOfParts,
      priceProtectionConfirmed,
      priceProtectionPercent,
      verifiedBalance,
    ],
  );

  const isServerPartTooSmall = useMemo(() => {
    const message = (quote?.errorMessage ?? quoteError ?? '').toLowerCase();
    return (
      message.includes('part_amount_too_small') ||
      message.includes('part amount too small') ||
      message.includes('sellamountdoesnotcoverfee') ||
      message.includes('sell amount does not cover fee') ||
      message.includes('provider_min_amount_required') ||
      message.includes('min amount requires') ||
      message.includes('minimum sell size') ||
      message.includes('each part must be at least') ||
      message.includes('最低金额要求') ||
      message.includes('最小卖出金额') ||
      message.includes('每份至少')
    );
  }, [quote?.errorMessage, quoteError]);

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
    const amount = new BigNumber(fromTokenAmount.value);
    if (
      !isTwapActive ||
      !fromToken ||
      !toToken ||
      fromToken.networkId !== toToken.networkId ||
      checkWrappedTokenPair({ fromToken, toToken }) ||
      !amount.isFinite() ||
      amount.lte(0) ||
      !Number.isInteger(numberOfParts) ||
      numberOfParts < SWAP_TWAP_MIN_PARTS ||
      numberOfParts > SWAP_TWAP_MAX_PARTS ||
      !Number.isInteger(intervalSeconds) ||
      intervalSeconds < SWAP_TWAP_MIN_INTERVAL_SECONDS ||
      !Number.isFinite(priceProtectionPercent) ||
      priceProtectionPercent <= 0
    ) {
      return false;
    }
    return true;
  }, [
    fromToken,
    fromTokenAmount.value,
    intervalSeconds,
    isTwapActive,
    numberOfParts,
    priceProtectionPercent,
    toToken,
  ]);

  const requestIdRef = useRef(0);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const contextKey = [
    fromToken?.networkId ?? '',
    fromToken?.contractAddress?.toLowerCase() ?? '',
    Boolean(fromToken?.isNative),
    toToken?.networkId ?? '',
    toToken?.contractAddress?.toLowerCase() ?? '',
    Boolean(toToken?.isNative),
    fromTokenAmount.value,
    numberOfParts,
    intervalSeconds,
    priceProtectionPercent,
    fromAddressInfo.address?.toLowerCase() ?? '',
    toAddressInfo.address?.toLowerCase() ?? '',
  ].join('|');
  const prevContextKeyRef = useRef(contextKey);

  const clearPollTimer = useCallback(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = undefined;
    }
  }, []);

  const runFetchQuote = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      clearPollTimer();
      if (!canFetchQuote || !fromToken || !toToken) {
        return;
      }
      requestIdRef.current += 1;
      const requestId = requestIdRef.current;
      if (!silent) {
        setQuoteLoading(true);
      }
      setQuoteError(undefined);

      const userAddress =
        fromAddressInfo.address || PREVIEW_FALLBACK_EVM_ADDRESS;
      const receivingAddress = toAddressInfo.address || userAddress;

      try {
        const res = await backgroundApiProxy.serviceSwap.fetchTwapQuote({
          fromToken,
          toToken,
          fromTokenAmount: fromTokenAmount.value,
          userAddress,
          receivingAddress,
          accountId: fromAddressInfo.accountInfo?.account?.id,
          numberOfParts,
          timeBetweenParts: intervalSeconds,
          priceProtectionPercent,
        });
        if (requestId !== requestIdRef.current) {
          return;
        }
        setQuote(res);
        if (res?.toAmount) {
          const rawBn = new BigNumber(res.toAmount);
          const maxDisplayDecimals = Math.min(
            toToken.decimals,
            rawBn.gt(0) && rawBn.lt(0.0001) ? 8 : 6,
          );
          const formattedTo = rawBn.isFinite()
            ? rawBn
                .decimalPlaces(maxDisplayDecimals, BigNumber.ROUND_DOWN)
                .toFixed()
            : '';
          setToTokenAmount({
            value: formattedTo,
            isInput: false,
          });
        } else if (!silent) {
          setToTokenAmount({
            value: '',
            isInput: false,
          });
        }
        if (res?.errorMessage) {
          setQuoteError(res.errorMessage);
        }
      } catch (error) {
        if (requestId !== requestIdRef.current) {
          return;
        }
        const message =
          error instanceof Error ? error.message : String(error ?? '');
        setQuoteError(message);
        if (!silent) {
          setQuote(undefined);
          setToTokenAmount({
            value: '',
            isInput: false,
          });
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setQuoteLoading(false);
          if (isFocused && !paused) {
            pollTimerRef.current = setTimeout(() => {
              void runFetchQuote({ silent: true });
            }, TWAP_QUOTE_POLL_MS);
          }
        }
      }
    },
    [
      canFetchQuote,
      clearPollTimer,
      fromAddressInfo.accountInfo?.account?.id,
      fromAddressInfo.address,
      fromToken,
      fromTokenAmount.value,
      intervalSeconds,
      isFocused,
      numberOfParts,
      paused,
      priceProtectionPercent,
      setToTokenAmount,
      toAddressInfo.address,
      toToken,
    ],
  );

  useEffect(() => {
    if (!isTwapActive) {
      requestIdRef.current += 1;
      clearPollTimer();
      setQuoteLoading(false);
      return;
    }

    const contextChanged = prevContextKeyRef.current !== contextKey;
    prevContextKeyRef.current = contextKey;

    if (!canFetchQuote) {
      requestIdRef.current += 1;
      clearPollTimer();
      setQuote(undefined);
      setQuoteError(undefined);
      setQuoteLoading(false);
      setToTokenAmount({
        value: '',
        isInput: false,
      });
      return;
    }

    if (contextChanged) {
      requestIdRef.current += 1;
      setQuoteLoading(false);
      setQuote(undefined);
      setQuoteError(undefined);
    }

    if (paused || !isFocused) {
      clearPollTimer();
      return;
    }

    const debounceTimer = setTimeout(() => {
      void runFetchQuote({ silent: false });
    }, TWAP_QUOTE_DEBOUNCE_MS);

    return () => {
      requestIdRef.current += 1;
      clearTimeout(debounceTimer);
      clearPollTimer();
    };
  }, [
    canFetchQuote,
    clearPollTimer,
    contextKey,
    isFocused,
    isTwapActive,
    paused,
    runFetchQuote,
    setToTokenAmount,
  ]);

  useEffect(() => {
    if (!isTwapActive) {
      return;
    }
    if (!canFetchQuote || !quote?.toAmount || !toToken) {
      if (!quoteLoading) {
        setToTokenAmount((prev) =>
          prev.value === '' && !prev.isInput
            ? prev
            : { value: '', isInput: false },
        );
      }
      return;
    }
    const rawBn = new BigNumber(quote.toAmount);
    const maxDisplayDecimals = Math.min(
      toToken.decimals,
      rawBn.gt(0) && rawBn.lt(0.0001) ? 8 : 6,
    );
    const formattedTo = rawBn.isFinite()
      ? rawBn.decimalPlaces(maxDisplayDecimals, BigNumber.ROUND_DOWN).toFixed()
      : '';
    setToTokenAmount((prev) =>
      prev.value === formattedTo && !prev.isInput
        ? prev
        : { value: formattedTo, isInput: false },
    );
  }, [
    canFetchQuote,
    isTwapActive,
    quote?.toAmount,
    quoteLoading,
    setToTokenAmount,
    toToken,
  ]);

  const refreshQuote = useCallback(() => {
    void runFetchQuote({ silent: false });
  }, [runFetchQuote]);

  return {
    fromToken,
    toToken,
    fromAmount: fromTokenAmount.value,
    verifiedBalance,
    intervalSeconds,
    setIntervalSeconds,
    numberOfParts,
    setNumberOfParts,
    totalDurationSeconds,
    protectionTier,
    priceProtectionPercent,
    handlePriceProtectionChange,
    priceProtectionConfirmed,
    setPriceProtectionConfirmed,
    rateInverted,
    setRateInverted,
    quote,
    quoteLoading,
    quoteError,
    formError,
    refreshQuote,
  };
}
