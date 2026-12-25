import { useMemo } from 'react';

import {
  usePerpsActivePositionAtom,
  usePerpsResumePositionsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';

import {
  isPerpsAccountAddressMatched,
  isPerpsAccountScopedDataReady,
} from '../utils/accountScopedData';

import {
  usePerpsAccountScopedCacheAddress,
  usePerpsAccountSelectionState,
} from './usePerpsAccountScopedCacheAddress';

// For position lists and counts only. A retained row never supplies the
// account address required to open a trading action.
export function usePerpsDisplayPositions() {
  const cachedAddress = usePerpsAccountScopedCacheAddress();
  const { isAccountSelectionPending, isAccountSelectionResolved } =
    usePerpsAccountSelectionState();
  // A completed, unsupported wallet lookup must not wait for a position
  // frame at the cached address. None will be requested for this wallet.
  const unavailable = !isAccountSelectionPending && !isAccountSelectionResolved;
  const accountScopedAddress = unavailable ? null : cachedAddress;
  const [live] = usePerpsActivePositionAtom();
  const [resume] = usePerpsResumePositionsAtom();
  const liveAccountAddress = isPerpsAccountAddressMatched({
    activeAccountAddress: accountScopedAddress,
    dataAccountAddress: live.accountAddress,
  })
    ? live.accountAddress
    : undefined;
  const retained =
    !live.accountAddress &&
    resume &&
    isPerpsAccountAddressMatched({
      activeAccountAddress: accountScopedAddress,
      dataAccountAddress: resume.owner,
    })
      ? resume.positions
      : undefined;
  const activePositions = useMemo(
    () => (liveAccountAddress ? live.activePositions : (retained ?? [])),
    [liveAccountAddress, live.activePositions, retained],
  );
  // Wait for account selection on a cold start to avoid flashing an empty list.
  const positionsReady =
    unavailable ||
    Boolean(retained) ||
    ((Boolean(accountScopedAddress) || !isAccountSelectionPending) &&
      isPerpsAccountScopedDataReady({
        activeAccountAddress: accountScopedAddress,
        dataAccountAddress: live.accountAddress,
      }));
  return {
    accountScopedAddress,
    isAccountSelectionPending,
    isAccountSelectionResolved,
    liveAccountAddress,
    activePositions,
    positionsReady,
  };
}
