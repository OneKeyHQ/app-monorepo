import { useState } from 'react';

/**
 * Goes up each time the balance comes to cover an amount it was short of (a
 * top-up landed): what the server said of that amount is asked again. A
 * balance that falls under the amount changes nothing
 */
export function useBalanceCoveredRevision(isInsufficientBalance: boolean) {
  const [last, setLast] = useState({ isInsufficientBalance, revision: 0 });
  if (last.isInsufficientBalance !== isInsufficientBalance) {
    setLast({
      isInsufficientBalance,
      revision: isInsufficientBalance ? last.revision : last.revision + 1,
    });
  }
  return last.revision;
}
