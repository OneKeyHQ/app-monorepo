import { useEffect, useState } from 'react';

import { isEarnWayNeedShort } from './earnWays.utils';

import type { IEarnWayNeed, IEarnWayPurpose } from './earnWays.types';

/**
 * The need a form's ways serve: a short balance before a short fee. A
 * balance the ways just topped up stays the need until the fee is short, so
 * the run that brought it ends on it, with the coin shown as added
 */
export function useEarnWaysNeed({
  balanceNeed,
  feeNeed,
  isFeeShort,
}: {
  balanceNeed: IEarnWayNeed | undefined;
  feeNeed: IEarnWayNeed | undefined;
  isFeeShort: boolean;
}) {
  const isBalanceShort = Boolean(
    balanceNeed && isEarnWayNeedShort(balanceNeed),
  );
  let shortPurpose: IEarnWayPurpose | undefined;
  if (isBalanceShort) shortPurpose = 'balance';
  else if (isFeeShort) shortPurpose = 'fee';
  const [lastPurpose, setLastPurpose] = useState<IEarnWayPurpose>('fee');
  useEffect(() => {
    if (shortPurpose) setLastPurpose(shortPurpose);
  }, [shortPurpose]);
  const purpose = shortPurpose ?? lastPurpose;
  return {
    purpose,
    need: purpose === 'balance' ? balanceNeed : feeNeed,
  };
}
