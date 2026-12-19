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
import { createTimeoutPromise } from '@onekeyhq/shared/src/utils/promiseUtils';
import { equalTokenNoCaseSensitive } from '@onekeyhq/shared/src/utils/tokenUtils';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { useSwapTokenRiskCheck } from '../../Swap/hooks/useSwapTokenRiskCheck';
import {
  buildSwapStockTopUpRoute,
  buildSwapTwapTopUpRequest,
} from '../../Swap/utils/swapStockFundingEntryUtils';

/**
 * Stocks and TWAP offer a swap into the pay token from the deposit page.
 * The swap finds its own source once open, so the page just asks ahead.
 *
 * Once that swap is broadcast it closes itself, and this page follows as soon
 * as it is back in front, which returns the user to the buy they came from.
 */
export function useReceiveStockTopUpSwap(
  request: IReceiveStockTopUpParams | undefined,
  onError: () => void,
) {
  const navigation = useAppNavigation();
  const isFocused = useRouteIsFocused();
  const checkRiskToken = useSwapTokenRiskCheck();
  const [isSwapBroadcast, setIsSwapBroadcast] = useState(false);
  const closedRef = useRef(false);
  const attemptRef = useRef<{ confirming: boolean } | undefined>(undefined);

  useLayoutEffect(
    () => () => {
      attemptRef.current = undefined;
    },
    [request],
  );

  useLayoutEffect(() => {
    // Blur is expected only while the reminder is open. On confirmation
    // we resume checking before closing it, so the return to focus is safe.
    const attempt = attemptRef.current;
    if (attempt && (isFocused ? attempt.confirming : !attempt.confirming)) {
      attemptRef.current = undefined;
    }
  }, [isFocused]);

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

  const onPress = useCallback(() => {
    if (!request) return;
    const openSwap = (topUp: IReceiveStockTopUpParams) => {
      navigation.pushModal(
        ...buildSwapStockTopUpRoute({
          request: topUp,
          onSwapBroadcast: () => setIsSwapBroadcast(true),
        }),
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

    const fail = () => {
      if (attemptRef.current !== attempt) return;
      attemptRef.current = undefined;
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
      const check = request.twapArrivalCheck;
      const resolved = {
        ...request,
        payToken: token,
        fromAmount: check ? undefined : request.fromAmount,
      };
      const continueToSwap = async () => {
        const target = request.stockFunding.twapTarget;
        if (
          check &&
          target &&
          target.networkId === token.networkId &&
          request.buyToken
        ) {
          const snapshot = await createTimeoutPromise({
            asyncFunc: () =>
              backgroundApiProxy.serviceSwap
                .getTwapTopUpDeficit({
                  orderId: check.orderId,
                  arrivalKeys: check.arrivalKeys,
                  minBlock: check.minBlock,
                  receiverAddress: target.address,
                  payToken: token,
                })
                .catch(() => undefined),
            timeout: 3000,
            timeoutResult: undefined,
          });
          if (attemptRef.current !== attempt) return;
          if (snapshot) {
            check.onVerified(snapshot.blockNumber);
            resolved.fromAmount = buildSwapTwapTopUpRequest({
              account: request.stockFunding,
              payToken: token,
              buyToken: request.buyToken,
              deficit: snapshot.deficit,
              payTokenUsdPrice: check.usdPrice,
            })?.fromAmount;
          }
        }
        attemptRef.current = undefined;
        openSwap(resolved);
      };
      if (!needsConfirmation) {
        await continueToSwap();
        return;
      }
      attempt.confirming = true;
      navigation.pushModal(EModalRoutes.SwapModal, {
        screen: EModalSwapRoutes.TokenRiskReminder,
        params: {
          storeName: EJotaiContextStoreNames.swapStockFunding,
          token,
          onConfirm: (close) => {
            if (attemptRef.current !== attempt || !attempt.confirming) return;
            attempt.confirming = false;
            close();
            void continueToSwap().catch(fail);
          },
        },
      });
    };
    void checkDestination().catch(fail);
  }, [checkRiskToken, isFocused, navigation, onError, request]);

  return { onPress };
}
