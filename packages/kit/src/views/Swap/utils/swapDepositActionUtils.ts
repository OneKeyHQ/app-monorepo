import BigNumber from 'bignumber.js';

// '' or undefined means the balance has not loaded and a non-numeric string is
// not a number; only a finite zero counts. Shared by the Swap From row, the
// Stocks Pay row and the action-button verdict so "zero" means one thing.
export function isSwapBalanceLoadedZero(balance?: string): boolean {
  if (!balance) return false;
  const balanceBN = new BigNumber(balance);
  return balanceBN.isFinite() && balanceBN.isZero();
}

export interface IShouldOfferSwapDepositActionParams {
  // From-token balance display string; '' (or undefined) until it has loaded.
  // A same-token refresh keeps the last value, so an in-flight fetch never
  // flips the verdict. Swap callers pass it through resolveVerifiedSwapBalance
  // first so a fallback figure, or one belonging to another token or account,
  // reads as not loaded.
  balance: string | undefined;
  hasFromToken: boolean;
  hasToToken: boolean;
  hasFromAddress: boolean;
  // Pay amount in the same display units as `balance`. Leave it out (or pass
  // an unparsable value) when no amount is typed: only a zero balance counts.
  amount?: string;
  // The surface already reports a shortfall for the typed amount from a
  // figure `balance` does not carry (a fetch fallback, or one not yet stamped
  // for this account). That used to be the disabled "insufficient balance"
  // label, so it gets the top-up entry as well.
  hasReportedShortfall?: boolean;
  // Selling a stock token: the user is closing a position, so a shortfall is
  // reported as insufficient balance and never turned into a top-up prompt.
  isStockSell?: boolean;
  noProviderSupportsTrade: boolean;
  noConnectWallet?: boolean;
  isStockBalanceUnavailable?: boolean;
}

// A loaded balance that cannot pay the typed amount. An unloaded balance or a
// missing amount is not a shortfall.
export function isSwapBalanceLoadedShort({
  balance,
  amount,
}: {
  balance?: string;
  amount?: string;
}): boolean {
  if (!balance || !amount) return false;
  const balanceBN = new BigNumber(balance);
  const amountBN = new BigNumber(amount);
  return (
    balanceBN.isFinite() &&
    amountBN.isFinite() &&
    amountBN.gt(0) &&
    balanceBN.lt(amountBN)
  );
}

function isSwapBalanceVerdictBlocked({
  hasFromToken,
  hasToToken,
  hasFromAddress,
  noProviderSupportsTrade,
  noConnectWallet = false,
  isStockBalanceUnavailable = false,
}: IShouldOfferSwapDepositActionParams): boolean {
  return (
    !hasFromToken ||
    !hasToToken ||
    !hasFromAddress ||
    noConnectWallet ||
    noProviderSupportsTrade ||
    isStockBalanceUnavailable
  );
}

// The action button turns into the top-up entry ("Not enough {token}. Top
// up") when the pay token cannot fund the trade. A loaded zero balance
// qualifies before any amount is typed: nothing else on the page can help
// there, and the entry needs no quote (OK-63470). A partial balance qualifies
// once the typed amount exceeds it, instead of the old disabled "insufficient
// balance" label (OK-65255). Stock sells are excluded on both counts.
export function shouldOfferSwapDepositAction(
  params: IShouldOfferSwapDepositActionParams,
): boolean {
  if (isSwapBalanceVerdictBlocked(params) || params.isStockSell) return false;
  const { balance, amount, hasReportedShortfall } = params;
  return (
    Boolean(hasReportedShortfall) ||
    isSwapBalanceLoadedZero(balance) ||
    isSwapBalanceLoadedShort({ balance, amount })
  );
}

// Selling a stock token with a typed amount above the balance: the disabled
// "insufficient balance" label applies. Like the top-up entry it needs no
// quote, so callers show it without waiting for one. A zero balance with no
// amount typed still reads "Enter amount".
export function shouldReportSwapStockSellShortfall(
  params: IShouldOfferSwapDepositActionParams,
): boolean {
  if (isSwapBalanceVerdictBlocked(params) || !params.isStockSell) return false;
  const { balance, amount, hasReportedShortfall } = params;
  return (
    Boolean(hasReportedShortfall) ||
    isSwapBalanceLoadedShort({ balance, amount })
  );
}
