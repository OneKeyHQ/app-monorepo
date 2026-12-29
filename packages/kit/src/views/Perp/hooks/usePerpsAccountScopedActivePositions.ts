import { useMemo } from 'react';

import { usePerpsActivePositionAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';

import {
  getPerpsAccountScopedListData,
  isPerpsAccountAddressMatched,
} from '../utils/accountScopedData';

import { usePerpsAccountScopedCacheAddress } from './usePerpsAccountScopedCacheAddress';

export function usePerpsAccountScopedPositionsState() {
  const accountScopedAddress = usePerpsAccountScopedCacheAddress();
  const [positionsState] = usePerpsActivePositionAtom();

  return useMemo(
    () => ({
      accountAddress: isPerpsAccountAddressMatched({
        activeAccountAddress: accountScopedAddress,
        dataAccountAddress: positionsState.accountAddress,
      })
        ? positionsState.accountAddress
        : undefined,
      activePositions: getPerpsAccountScopedListData({
        activeAccountAddress: accountScopedAddress,
        dataAccountAddress: positionsState.accountAddress,
        data: positionsState.activePositions,
      }),
    }),
    [
      accountScopedAddress,
      positionsState.accountAddress,
      positionsState.activePositions,
    ],
  );
}

export function usePerpsAccountScopedActivePositions() {
  return usePerpsAccountScopedPositionsState().activePositions;
}
