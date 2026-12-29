import { useLayoutEffect, useRef } from 'react';

import { getVisibleSwapTabSwitchType } from '@onekeyhq/shared/src/utils/swapTypeUtils';
import { ESwapTabSwitchType } from '@onekeyhq/shared/types/swap/types';

// The expanded extension replaces its header along with each form. Keep the
// last committed order type on the Trade instance, independent of amount drafts.
export function useLastSwapOrderType(swapType?: ESwapTabSwitchType) {
  const orderTypeRef = useRef(ESwapTabSwitchType.SWAP);
  useLayoutEffect(() => {
    const type = getVisibleSwapTabSwitchType(swapType);
    if (type === ESwapTabSwitchType.SWAP || type === ESwapTabSwitchType.LIMIT) {
      orderTypeRef.current = type;
    }
  }, [swapType]);
  return swapType === undefined ? undefined : orderTypeRef;
}
