import { useCallback, useEffect, useRef, useState } from 'react';

import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { buildSwapStockTopUpRoute } from '../../Swap/utils/swapStockFundingEntryUtils';

/**
 * The swap a stock buy's deposit page offers next to buying and receiving:
 * into the pay token, from what the account already holds. The option is
 * always there; the swap finds its own source once open, so the page only
 * asks ahead to have that answer ready.
 *
 * Once that swap is broadcast it closes itself, and this page follows as soon
 * as it is back in front, which returns the user to the buy they came from.
 */
export function useReceiveStockTopUpSwap(request?: IReceiveStockTopUpParams) {
  const navigation = useAppNavigation();
  const isFocused = useRouteIsFocused();
  const [isSwapBroadcast, setIsSwapBroadcast] = useState(false);
  const closedRef = useRef(false);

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
    navigation.pushModal(
      ...buildSwapStockTopUpRoute({
        request,
        onSwapBroadcast: () => setIsSwapBroadcast(true),
      }),
    );
  }, [navigation, request]);

  return { onPress };
}
