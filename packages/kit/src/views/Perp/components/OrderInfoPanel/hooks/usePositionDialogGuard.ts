import { useCallback, useLayoutEffect, useRef } from 'react';

import BigNumber from 'bignumber.js';

import { usePerpsPositionSessionGuard } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import { usePerpsActiveAccountAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { usePerpsAccountScopedPositionsState } from '../../../hooks/usePerpsAccountScopedActivePositions';
import { usePerpsAccountSelectionState } from '../../../hooks/usePerpsAccountScopedCacheAddress';
import { isPerpsAccountAddressMatched } from '../../../utils/accountScopedData';

export function usePositionDialogGuard(
  coin: string,
  expectedAccountAddress: string,
  {
    isClosing,
    expectedSize,
  }: { isClosing?: () => boolean; expectedSize?: string },
) {
  const isCurrentSession = usePerpsPositionSessionGuard();
  const [account] = usePerpsActiveAccountAtom();
  const { isAccountSelectionMatched, isAccountSelectionResolved } =
    usePerpsAccountSelectionState();
  const { accountAddress, activePositions } =
    usePerpsAccountScopedPositionsState();
  const current = activePositions.find(
    (item) => item.position.coin === coin,
  )?.position;
  const size = new BigNumber(current?.szi ?? '');
  const valid =
    isCurrentSession() &&
    isAccountSelectionMatched &&
    isPerpsAccountAddressMatched({
      activeAccountAddress: expectedAccountAddress,
      dataAccountAddress: account.accountAddress,
    }) &&
    isPerpsAccountAddressMatched({
      activeAccountAddress: expectedAccountAddress,
      dataAccountAddress: accountAddress,
    }) &&
    size.isFinite() &&
    !size.isZero() &&
    // Close percentages are based on the signed size at dialog open.
    (expectedSize === undefined || size.eq(expectedSize));
  const ready = valid && isAccountSelectionResolved;
  // Price, trading enablement and order metadata can resolve after a refresh
  // starts or the sheet unmounts. Check the latest committed selection again.
  const readyRef = useRef(false);
  useLayoutEffect(() => {
    readyRef.current = ready;
    return () => {
      readyRef.current = false;
    };
  }, [ready]);
  const canSubmit = useCallback(
    () => !isClosing?.() && readyRef.current && isCurrentSession(),
    [isClosing, isCurrentSession],
  );
  return { position: valid ? current : undefined, ready, canSubmit };
}
