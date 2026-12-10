import { useCallback, useEffect, useRef, useState } from 'react';

import type { IReceiveStockTopUpParams } from '@onekeyhq/shared/src/routes/receive';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { usePromiseResult } from '../../../hooks/usePromiseResult';
import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { buildSwapStockTopUpRoute } from '../../Swap/utils/swapStockFundingEntryUtils';

/**
 * The swap a stock buy's deposit page offers next to buying and receiving:
 * into the pay token, from the stable coin the account holds most of on
 * another network. `source` stays undefined until one is found, and the
 * option is only worth showing then.
 *
 * Once that swap is broadcast it closes itself, and this page follows as soon
 * as it is back in front, which returns the user to the buy they came from.
 */
export function useReceiveStockTopUpSwap(request?: IReceiveStockTopUpParams) {
  const navigation = useAppNavigation();
  const isFocused = useRouteIsFocused();
  const [isSwapBroadcast, setIsSwapBroadcast] = useState(false);
  const closedRef = useRef(false);

  const { result: source } = usePromiseResult(async () => {
    if (!request) return undefined;
    try {
      return await backgroundApiProxy.serviceSwap.getStockFundingFromToken({
        stockFunding: request.stockFunding,
        toToken: request.payToken,
        largestFirst: true,
      });
    } catch {
      return undefined;
    }
  }, [request]);

  useEffect(() => {
    if (!isSwapBroadcast || !isFocused || closedRef.current) return;
    closedRef.current = true;
    navigation.popStack();
  }, [isFocused, isSwapBroadcast, navigation]);

  const onPress = useCallback(() => {
    if (!request || !source) return;
    navigation.pushModal(
      ...buildSwapStockTopUpRoute({
        request,
        fromToken: source,
        onSwapBroadcast: () => setIsSwapBroadcast(true),
      }),
    );
  }, [navigation, request, source]);

  return { source, onPress };
}
