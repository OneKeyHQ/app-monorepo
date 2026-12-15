import BigNumber from 'bignumber.js';

// A loan's repayment or collateral withdrawal that went out, for its done
// view
export type IBorrowDoneInfo = {
  action: 'repay' | 'withdraw';
  amount: string;
  symbol?: string;
  logoURI?: string;
};

// A loan's Repay or Withdraw collateral ends on its done view instead of
// closing the modal (12-06 GLOBAL-15) once an amount went out. Anything else
// (an Earn withdrawal, no amount) goes on as before
export function getBorrowDoneInfo(info?: {
  amount?: string;
  symbol?: string;
  logoURI?: string;
  borrowAction?: IBorrowDoneInfo['action'];
}): IBorrowDoneInfo | undefined {
  if (
    !info?.borrowAction ||
    !info.amount ||
    !new BigNumber(info.amount).gt(0)
  ) {
    return undefined;
  }
  return {
    action: info.borrowAction,
    amount: info.amount,
    symbol: info.symbol,
    logoURI: info.logoURI,
  };
}
