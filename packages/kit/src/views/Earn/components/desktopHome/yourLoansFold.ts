/**
 * Your loans fold the healthy loans only when there are many (the user,
 * 12-21): up to six loans each keep a row; from seven, the first five rows
 * show, loans at risk and failed reads first, and the rest, all healthy, sit
 * under one line that opens in place (D157, D158, P506, P507). A loan at
 * risk, one without a figure and a failed read never fold, and a fold holds
 * two loans at least: one alone would save no room
 */
export const YOUR_LOANS_FOLD_FROM = 7;
export const YOUR_LOANS_SHOWN_WHEN_FOLDED = 5;
const YOUR_LOANS_FOLD_LEAST = 2;

export function splitYourLoans<T>({
  loans,
  failedCount,
  isHealthy,
}: {
  /** Riskiest first */
  loans: T[];
  failedCount: number;
  isHealthy: (loan: T) => boolean;
}): { leading: T[]; healthy: T[]; folded: T[] } {
  const leading = loans.filter((loan) => !isHealthy(loan));
  const healthy = loans.filter(isHealthy);
  const room = Math.max(
    0,
    YOUR_LOANS_SHOWN_WHEN_FOLDED - leading.length - failedCount,
  );
  const folds =
    loans.length + failedCount >= YOUR_LOANS_FOLD_FROM &&
    healthy.length - room >= YOUR_LOANS_FOLD_LEAST;
  if (!folds) {
    return { leading, healthy, folded: [] };
  }
  return {
    leading,
    healthy: healthy.slice(0, room),
    folded: healthy.slice(room),
  };
}

/**
 * The rows holding the place of loans still loading: no more than the fold
 * will show, so the section doesn't shrink when they land
 */
export function capYourLoansPending({
  pendingCount,
  loadedCount,
  shownCount,
}: {
  pendingCount: number;
  /** The loans and failed reads already in */
  loadedCount: number;
  /** Of those, the ones that show as rows */
  shownCount: number;
}) {
  if (loadedCount + pendingCount < YOUR_LOANS_FOLD_FROM) {
    return pendingCount;
  }
  return Math.max(
    0,
    Math.min(pendingCount, YOUR_LOANS_SHOWN_WHEN_FOLDED - shownCount),
  );
}
