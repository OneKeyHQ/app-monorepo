import BigNumber from 'bignumber.js';

import type { IBorrowBalance } from '@onekeyhq/shared/types/staking';

export function hasPositiveDebtBalance(debtBalance?: string) {
  const debtBalanceBN = new BigNumber(debtBalance || '0');
  return !debtBalanceBN.isNaN() && debtBalanceBN.gt(0);
}

export function getBorrowBalanceAmount(balance?: Partial<IBorrowBalance>) {
  return balance?.number ?? balance?.amount ?? balance?.title?.text ?? '0';
}

// The raw business amount for calculations: number first, amount (which can
// be rounded for display) as the fallback. Never the title text and never a
// default: undefined means the amount is unknown or invalid
export function getBorrowBalanceRawAmount(
  balance?: Partial<IBorrowBalance>,
): string | undefined {
  const raw = balance?.number ?? balance?.amount;
  if (raw === undefined) return undefined;
  const value = new BigNumber(raw);
  return value.isFinite() && !value.isNegative() ? value.toFixed() : undefined;
}

export function hasPositiveBorrowBalance(balance?: Partial<IBorrowBalance>) {
  const balanceBN = new BigNumber(getBorrowBalanceAmount(balance));
  return !balanceBN.isNaN() && balanceBN.gt(0);
}
