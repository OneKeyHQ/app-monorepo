import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { EModalRoutes, EModalSwapRoutes } from '@onekeyhq/shared/src/routes';
import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { useSwapTokenRiskCheck } from '../../Swap/hooks/useSwapTokenRiskCheck';
import { buildSwapStockTopUpRoute } from '../../Swap/utils/swapStockFundingEntryUtils';

// Delay pushing the funding modal until the risk reminder dismissal settles on native stacks.
const RISK_CONFIRM_NAVIGATE_DELAY_MS = 100;

/**
 * Stocks and TWAP offer a swap into the pay token from the deposit page.
 * The swap finds its own source once open, so the page just asks ahead.
 *
 * Once that swap is broadcast it closes itself, and this page follows as soon
 * as it is back in front, which returns the user to the buy they came from. An
 * opener that runs its own swap (Earn) reports it with `onSwapBroadcast`.
 */
export function useReceiveStockTopUpSwap(
  request: IReceiveStockTopUpParams | undefined,
  onError: () => void,
) {
  const navigation = useAppNavigation();
  const isFocused = useRouteIsFocused();
  const checkRiskToken = useSwapTokenRiskCheck();
  const [isSwapBroadcast, setIsSwapBroadcast] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const closedRef = useRef(false);
  const attemptRef = useRef<{ confirming: boolean } | undefined>(undefined);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const clearAttempt = useCallback(() => {
    attemptRef.current = undefined;
    if (openTimerRef.current !== undefined) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = undefined;
    }
    setIsLoading(false);
  }, []);

  useLayoutEffect(() => clearAttempt, [clearAttempt, request]);

  useLayoutEffect(() => {
    // Blur is expected only while the reminder is open. On confirmation
    // we clear `confirming` before closing it, so returning to focus is safe.
    const attempt = attemptRef.current;
    if (attempt && (isFocused ? attempt.confirming : !attempt.confirming)) {
      clearAttempt();
    }
  }, [clearAttempt, isFocused]);

  useEffect(() => {
    if (!request) return;
    void backgroundApiProxy.serviceSwap
      .getStockTopUpSourceToken({
        stockFunding: request.stockFunding,
        toToken: request.payToken,
        neededUsd: request.fromAmount,
        buyToken: request.buyToken,
      })
      .catch(() => undefined);
  }, [request]);

  useEffect(() => {
    if (!isSwapBroadcast || !isFocused || closedRef.current) return;
    closedRef.current = true;
    navigation.popStack();
  }, [isFocused, isSwapBroadcast, navigation]);

  const onSwapBroadcast = useCallback(() => setIsSwapBroadcast(true), []);

  const onPress = useCallback(() => {
    if (!request) return;
    const openSwap = (topUp: IReceiveStockTopUpParams) => {
      navigation.pushModal(
        ...buildSwapStockTopUpRoute({ request: topUp, onSwapBroadcast }),
      );
    };
    // Only TWAP supplies a buy token. Stock top-ups already use the selected pay token.
    if (!request.buyToken) {
      openSwap(request);
      return;
    }
    if (!isFocused || attemptRef.current) return;
    const attempt = { confirming: false };
    attemptRef.current = attempt;
    setIsLoading(true);

    const fail = () => {
      if (attemptRef.current !== attempt) return;
      clearAttempt();
      onError();
    };

    // A TWAP order identifies the destination but cannot supply its risk data.
    const checkDestination = async () => {
      const { payToken } = request;
      const details =
        await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
          networkId: payToken.networkId,
          contractAddress: payToken.contractAddress,
        });
      if (attemptRef.current !== attempt) return;
      const token = details?.find(
        (candidate) =>
          !candidate.isNative &&
          candidate.contractAddress &&
          candidate.decimals === payToken.decimals &&
          equalTokenNoCaseSensitive({ token1: candidate, token2: payToken }),
      );
      if (!token) {
        fail();
        return;
      }
      const needsConfirmation = await checkRiskToken(token);
      if (attemptRef.current !== attempt) return;
      const resolved = { ...request, payToken: token };
      if (!needsConfirmation) {
        clearAttempt();
        openSwap(resolved);
        return;
      }
      attempt.confirming = true;
      setIsLoading(false);
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.TokenRiskReminder,
        params: {
          storeName: EJotaiContextStoreNames.swapStockFunding,
          token,
          onConfirm: (close) => {
            if (attemptRef.current !== attempt || !attempt.confirming) return;
            attempt.confirming = false;
            close();
            openTimerRef.current = setTimeout(() => {
              if (attemptRef.current !== attempt) return;
              clearAttempt();
              openSwap(resolved);
            }, RISK_CONFIRM_NAVIGATE_DELAY_MS);
          },
        },
      });
    };
    void checkDestination().catch(fail);
  }, [
    checkRiskToken,
    clearAttempt,
    isFocused,
    navigation,
    onError,
    onSwapBroadcast,
    request,
  ]);

  return { onPress, isLoading, onSwapBroadcast };
}
