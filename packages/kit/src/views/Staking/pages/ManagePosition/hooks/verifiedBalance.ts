import BigNumber from 'bignumber.js';

export function isVerifiedEarnBalance(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  const balance = new BigNumber(value);
  return balance.isFinite() && !balance.isNegative();
}
