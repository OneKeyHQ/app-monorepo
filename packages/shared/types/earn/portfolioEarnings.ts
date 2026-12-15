/**
 * POST /earn/v1/portfolio/earnings (BACKEND-REQUIREMENTS §3): "Total earned",
 * what an account and each of its positions earned since the first deposit,
 * over three rolling windows (7d, 30d, 365d) and all time, each window split
 * into yield, rewards and loan interest. Every amount is a signed decimal
 * string; fiat is in the request currency (X-Onekey-Request-Currency).
 */

export type IEarnEarningsPeriod = '7d' | '30d' | '365d' | 'all';

export type IEarnEarningsCategory = 'yield' | 'staked' | 'lending' | 'borrow';

/** The identity a position is joined on (§3.4 item 1) */
export type IEarnPositionKey = {
  networkId: string;
  /** portfolio/positions: position.owner; EVM: lowercase */
  accountAddress: string;
  /** earn.manage.provider */
  provider: string;
  /** earn.manage.symbol; lending: the reserve's token */
  symbol: string;
  /** earn.manage.vault; Aave/Kamino: the market address; a Morpho market: its market id */
  vault?: string;
  /** Aave/Kamino only */
  reserveAddress?: string;
  /** required for 'lending' and 'borrow' */
  category?: IEarnEarningsCategory;
};

export type IEarnEarningsRequest = {
  /** one entry per Earn network with an address; at most one per networkId, at most 32 */
  accounts: Array<{
    networkId: string;
    accountAddress: string;
    publicKey?: string;
  }>;
  /** My portfolio's network filter; omitted: every network */
  networkIds?: string[];
  /** vault and reserve pages: only these positions, at most 20; omitted: all */
  positions?: IEarnPositionKey[];
  /** default ['account', 'positions']; the v2 'daily' breakdown is left out until a screen needs it */
  include?: Array<'account' | 'positions'>;
  /** also return closed positions (reconciliation only); default false */
  includeClosed?: boolean;
  /** sent once after the user's own order settles: bypasses the 60 s cache (rate-limited) */
  refresh?: boolean;
};

export type IEarnFiat = {
  /** request currency */
  fiatValue: string;
  fiatValueUsd: string;
};

export type IEarnAccountPeriod = {
  /** = yield + rewards + loanInterest */
  total: IEarnFiat;
  yield: IEarnFiat;
  rewards: IEarnFiat;
  /** <= 0 */
  loanInterest: IEarnFiat;
};

export type IEarnTokenFigure = IEarnFiat & {
  /** position token units */
  amount: string;
};

export type IEarnRewardToken = {
  symbol: string;
  address: string;
  amount: string;
  /** null: no price yet (§3.5) */
  fiatValue: string | null;
  fiatValueUsd: string | null;
};

export type IEarnPositionPeriod = {
  /** = yield + rewards + loanInterest */
  total: IEarnTokenFigure;
  yield: IEarnTokenFigure;
  /** amount: priced rewards converted into the position token at the rate of the day each was recognized */
  rewards: IEarnTokenFigure & { byToken: IEarnRewardToken[] };
  /** non-zero only for category 'borrow' */
  loanInterest: IEarnTokenFigure;
};

export type IEarnSource = 'yield' | 'rewards' | 'loanInterest';

export type IEarnPositionEarningsStatus =
  | 'active'
  | 'pendingActivation'
  | 'syncing'
  | 'closed';

export type IEarnPositionEarnings = Omit<IEarnPositionKey, 'category'> & {
  /** 'borrow' is new to portfolio/positions' categories */
  category: IEarnEarningsCategory;
  /** the portfolio/positions groupIds this figure covers; none for lending/borrow until B13 */
  groupIds?: string[];
  /** the underlying asset (§3.4 item 1) */
  token: { symbol: string; address: string; decimals: number };
  status: IEarnPositionEarningsStatus;
  /** the components that are non-zero in 'all' */
  sources: IEarnSource[];
  periods: Record<IEarnEarningsPeriod, IEarnPositionPeriod>;
};

export type IEarnCoverageStatus =
  | 'ok'
  | 'stale'
  | 'partial'
  | 'unavailable'
  | 'unsupported'
  | 'excluded';

export type IEarnCoverage = {
  networkId: string;
  provider: string;
  status: IEarnCoverageStatus;
  /** when this entry's live part was read ('stale': the last good read) */
  asOf: number;
  /** absent when unknown */
  positionCount?: number;
  /** 'partial': history starts here */
  since?: number;
  /** 'excluded' / 'partial' */
  reason?: 'fixedRate' | 'missingHistory' | 'unpriced';
  /** 'unavailable', e.g. 'UPSTREAM_TIMEOUT', 'BACKFILLING' */
  errorCode?: string;
  /** 'BACKFILLING' */
  retryAfterMs?: number;
};

/** One vault whose read failed, as portfolio/positions reports it */
export type IEarnEarningsError = {
  networkId: string;
  provider: string;
  vault: string;
  symbol: string;
  errorCode: string;
};

export type IEarnAccountEarnings = {
  periods: Record<IEarnEarningsPeriod, IEarnAccountPeriod>;
  /** union of the positions' sources */
  sources: IEarnSource[];
  /** signed; how fast all.total grows now (§3.4 item 11) */
  ratePerDay: IEarnFiat;
  /** §3.4 item 12 */
  complete: boolean;
  /** set when some history starts after the first deposit */
  since?: number;
};

export type IEarnEarningsResponse = {
  /** bumped on any change in what is counted */
  methodVersion: number;
  /** end of every window: the oldest asOf among the counted coverage entries */
  asOf: number;
  /** echo of X-Onekey-Request-Currency */
  currency: string;
  /** how fiatValue was converted from USD (§3.5); absent: one this build does not know */
  fxMethod?: 'daily' | 'asOf';
  account?: IEarnAccountEarnings;
  positions?: IEarnPositionEarnings[];
  coverage: IEarnCoverage[];
  errors: IEarnEarningsError[];
};
