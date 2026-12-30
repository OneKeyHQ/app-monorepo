import { useLayoutEffect, useRef } from 'react';

import {
  usePerpsActivePositionAtom,
  usePerpsResumeSnapshotAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  useAppIsLockedAtom,
  usePerpsActiveAccountAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import {
  getPerpsAccountKey,
  isPerpsAccountAddressMatched,
} from '../utils/accountScopedData';

import { useIsPerpsAccountSelectionResolved } from './usePerpsAccountScopedCacheAddress';

export function usePerpsResumeSnapshot() {
  const [snapshot] = usePerpsResumeSnapshotAtom();
  const [live] = usePerpsActivePositionAtom();
  const [account] = usePerpsActiveAccountAtom();
  const [locked] = useAppIsLockedAtom();
  const resolved = useIsPerpsAccountSelectionResolved();
  const key = resolved && !locked ? getPerpsAccountKey(account) : undefined;
  const displayed = useRef<string | undefined>(undefined);
  const preview =
    snapshot &&
    !live.accountAddress &&
    key &&
    key === displayed.current &&
    isPerpsAccountAddressMatched({
      activeAccountAddress: account.accountAddress,
      dataAccountAddress: snapshot.accountAddress,
    })
      ? snapshot
      : undefined;

  // New screens, interrupted account selection and confirmed empty snapshots
  // must not resurrect a previous screen's rows.
  useLayoutEffect(() => {
    if (!preview) {
      displayed.current =
        key &&
        isPerpsAccountAddressMatched({
          activeAccountAddress: account.accountAddress,
          dataAccountAddress: live.accountAddress,
        })
          ? key
          : undefined;
    }
  }, [account.accountAddress, key, live.accountAddress, preview]);

  return preview;
}
