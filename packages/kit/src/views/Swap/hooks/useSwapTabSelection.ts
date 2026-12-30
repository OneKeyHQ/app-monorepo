import { useLayoutEffect, useRef } from 'react';

import type { ISwapTokenPair } from '@onekeyhq/kit/src/states/jotai/contexts/swap';
import { getVisibleSwapTabSwitchType } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

export type ISwapTabSelection = {
  orderType: ESwapTabSwitchType.SWAP | ESwapTabSwitchType.LIMIT;
  limitPair?: ISwapTokenPair;
};

// The expanded extension replaces the header with each form. Keep the last
// committed selection on this Trade instance, independent of amount drafts.
export function useSwapTabSelection(
  swapType?: ESwapTabSwitchType,
  fromToken?: ISwapToken,
  toToken?: ISwapToken,
) {
  const selection = useRef<ISwapTabSelection>({
    orderType: ESwapTabSwitchType.SWAP,
  });
  useLayoutEffect(() => {
    const type = getVisibleSwapTabSwitchType(swapType);
    if (type === undefined || type === ESwapTabSwitchType.SWAP) {
      selection.current = { orderType: ESwapTabSwitchType.SWAP };
    } else if (type === ESwapTabSwitchType.LIMIT) {
      selection.current = {
        orderType: type,
        limitPair:
          fromToken?.networkId && fromToken.networkId === toToken?.networkId
            ? { fromToken, toToken }
            : undefined,
      };
    }
  }, [swapType, fromToken, toToken]);
  return swapType === undefined ? undefined : selection;
}
