import type { IDeFiAsset, IDeFiPosition, IProtocolSummary } from '../defi';
import type {
  IBorrowHealthFactorRiskDetail,
  IEarnActionIcon,
  IEarnInvestmentItemV2,
  IEarnProtocolCategory,
  IEarnProtocolType,
  IEarnText,
  IEarnTooltip,
} from '../staking';

/**
 * POST /earn/v1/portfolio/positions (OK-61377): the phone "My portfolio"
 * page's data model. It is the wallet DeFi Portfolio contract
 * (IFetchAccountDeFiPositionsResp['data']) limited to OneKey Earn, with an
 * `earn` block on every position:
 *   - a position is one holding the user acts on as a unit: one vault /
 *     market on one network, `groupId` is its identity, and the client never
 *     merges, splits or re-derives one;
 *   - one vault cuts into up to three positions, the way the wallet DeFi
 *     portfolio shows a protocol: the staked principal with its yield rows
 *     (`deposit` assets and `rewards`), one locked position per withdrawal
 *     in progress (`earn.unstaking`) and the principal out of its cooldown
 *     waiting to be collected (`claimable` assets, see
 *     IEarnPositionAssetCategory). The detail page shows what sits in the
 *     vault and its rewards, not principal on its way out;
 *   - the card's principal button is `earn.action`: Manage or Unstake into
 *     the detail page, or Claim on a claimable position, which carries its
 *     claim in `earn.claim`; a reward the user collects by hand carries its
 *     own claim on the reward asset (`rewards[].claim`), one per row the
 *     detail page lists, so the card claims rewards in place;
 *   - the whole investment detail the position was cut from travels along in
 *     `earn.investment`, so nothing the older investment-detail page had is
 *     lost; the page reads what it renders and ignores the rest.
 */

/** Wallet position categories the Earn page uses; lending is the one the card badges apart (Lending). */
export type IEarnPositionCategory = 'yield' | 'staked' | 'lending';

/**
 * `assets[].category` / `rewards[].category`: deposit is the staked
 * principal, claimable is principal out of its cooldown waiting to be
 * collected (only on claimable positions), unstaking is a withdrawal in
 * progress (only on locked positions), reward is yield.
 */
export type IEarnPositionAssetCategory =
  | 'deposit'
  | 'claimable'
  | 'unstaking'
  | 'reward';

/**
 * A principal row of a position: the wallet asset plus what the Earn card
 * adds to it (OK-61790, Unitas: a claim on the USDT vault pays USDu, which
 * the server converts back).
 */
export type IEarnPositionAsset = IDeFiAsset & {
  /**
   * A line hung under the row, where a withdrawal's days left sit: why Claim
   * is back, or what the row is waiting for.
   */
  note?: IEarnText;
  /**
   * Shown on the card and counted in no total: the amount has already left
   * the position (USDu the server is converting back to USDT).
   */
  excludedFromTotals?: true;
};

/**
 * A position's PnL as numbers: the card prints it as fiat with the
 * percentage of the cost basis ('1.69' for +1.69%), absent when the cost
 * basis is zero. Only positions with a cost basis (Pendle markets) carry it.
 */
export type IEarnPositionPnl = {
  /** accounting units (the market's accounting asset for Pendle) */
  amount: string;
  symbol?: string;
  /** request currency */
  fiatValue: string;
  percent?: string;
};

/**
 * The part of a deposit that came through OneKey, under a campaign paid only
 * on that part (Spark): OneKey net inflow capped at the balance, with the
 * label and explanation the server words.
 */
export type IEarnPositionEffectiveDeposit = {
  /** token units */
  amount: string;
  symbol: string;
  /** request currency */
  fiatValue?: string;
  label: IEarnText;
  tooltip?: IEarnTooltip;
  /**
   * The user's own APY on the whole balance, with its breakdown behind the
   * tooltip: the detail page's Effective APY cell, worded by the server.
   */
  apy?: { title: IEarnText; description?: IEarnText; tooltip?: IEarnTooltip };
};

/** The Earn detail page that Manage opens: this position's own page. */
export type IEarnPositionManageTarget = {
  networkId: string;
  provider: string;
  symbol: string;
  vault?: string;
};

type IEarnInvestmentAsset = IEarnInvestmentItemV2['assets'][number];

/** An airdrop-detail row as the server sends it: its text, an optional claim and the row facts. */
export type IEarnPositionAirdropRow = Pick<
  IEarnInvestmentAsset['assetsStatus'][number],
  'title' | 'tooltip' | 'badge' | 'key' | 'kind' | 'amount' | 'fiatValue'
> & {
  description?: IEarnText;
  button?: IEarnActionIcon;
  claimType?: 'normal' | 'airdrop';
};

/**
 * How a reward is acted on from the list: the row's own button (a claim, or
 * Lista's Check, the `listaCheck` signature that reveals the amount) and the
 * flow that runs it (`investment` is the detail row's, `airdrop` the airdrop
 * read's), with the row as the detail page lists it.
 */
export type IEarnPositionRewardClaim = {
  button: IEarnActionIcon;
  claimSource: 'investment' | 'airdrop';
  row: IEarnPositionAirdropRow;
};

/**
 * A reward row of a position: claimable by hand when it carries `claim`;
 * `pending` when the user cannot claim it by itself yet (accruing until the
 * next settlement at Morpho or Lista, settled with the principal at Bitway),
 * with the detail row's tooltip saying why.
 */
export type IEarnPositionRewardAsset = IDeFiAsset & {
  claim?: IEarnPositionRewardClaim;
  status?: 'pending';
  tooltip?: IEarnTooltip;
  /**
   * Read from the EarnRewards ledger (Spark, Native), sent on request
   * (`withLedgerRewards`): the rewards portfolio lists the same rows, so the
   * Rewards totals and lists leave these out and only the holding shows them.
   */
  source?: 'ledger';
  /** pending ledger rows: when the reward is expected to become claimable (ms), when known */
  availableAt?: number;
};

/** The investment detail this position was cut from, kept whole. */
export type IEarnPositionInvestment = {
  totalFiatValue: string;
  totalFiatValueUsd?: string;
  earnings24hFiatValue: string;
  rewardsFiatValue?: string;
  netPnl?: IEarnText;
  netPnlFiatValue?: IEarnText;
  deposit?: IEarnInvestmentAsset['deposit'];
  earnings24h?: IEarnInvestmentAsset['earnings24h'];
  totalReward?: IEarnInvestmentAsset['totalReward'];
  assetsStatus?: IEarnInvestmentAsset['assetsStatus'];
  rewardAssets?: IEarnInvestmentAsset['rewardAssets'];
  buttons?: IEarnInvestmentAsset['buttons'];
};

export type IEarnPositionExtension = {
  /** ms; fixed-term positions (Pendle markets) */
  maturityAt?: number;
  matured?: boolean;
  /**
   * Where Manage and a tapped row go: this position's own detail page. Also
   * the identity every flow keys on (provider, symbol, vault): a position
   * filed under the protocol holding its funds (`protocol`; the USDe cooling
   * down at Ethena) still claims through the provider that reads it (Pendle).
   */
  manage: IEarnPositionManageTarget;
  /**
   * The card's button. `manage` opens the detail page, the way the detail
   * page's own button does; `unstake` is reserved for a provider whose only
   * move left is leaving (none sends it today); `claim` collects the
   * position's principal on the card, through `claim`; `cancel` calls a
   * withdrawal in progress back, through `cancel`.
   */
  action?: 'manage' | 'unstake' | 'claim' | 'cancel';
  /** locked positions: one per withdrawal in progress, dated when the provider knows */
  unstaking?: { unlockAt?: number };
  /** locked positions whose withdrawal can still be called back (Native): the row's own button */
  cancel?: IEarnActionIcon;
  /** claimable positions: the row's own claim button */
  claim?: IEarnActionIcon;
  /**
   * The deposit row's Redeem (Sell early on a Pendle PT before maturity),
   * off the way the detail page's withdraw action is: when the protocol has
   * withdrawals switched off or nothing is withdrawable. Absent on a
   * server that predates it, which keeps the button on. `byOrder` marks a
   * provider that withdraws an order rather than an amount (Stakefish
   * SOL/ETH, Everstake SOL, Babylon): its Redeem opens the order picker.
   */
  redeem?: { disabled: boolean; byOrder?: true };
  /**
   * The flow that runs `claim`: `investment` is the detail row's claim, the
   * one the wide layout runs on its rows; `airdrop` is the airdrop read's
   * (the USDe cooling down at Ethena, reached through Pendle).
   */
  claimSource?: 'investment' | 'airdrop';
  /** the protocol symbol, the one the detail page and claim flows key on */
  symbol: string;
  vault?: string;
  vaultName?: string;
  protocolCategory?: IEarnProtocolCategory;
  protocolType?: IEarnProtocolType;
  providerLogoURI?: string;
  network: { networkId: string; name: string; logoURI: string };
  /**
   * Principal still activating (staking providers), already inside the
   * deposit asset: the card shows it apart from what earns, with no Withdraw
   * until it does.
   */
  pendingActivation?: {
    /** token units */
    amount: string;
    /** request currency */
    fiatValue: string;
    /** ms; when the stake starts earning, where the provider knows */
    activatesAt?: number;
    /** token units: the principal that earns now, where the server counts it */
    activeAmount?: string;
    /** request currency, with activeAmount */
    activeFiatValue?: string;
  };
  /** active positions with a cost basis: the PnL the card prints under its value */
  pnl?: IEarnPositionPnl;
  /** active positions under a campaign paid on OneKey deposits only (Spark) */
  effectiveDeposit?: IEarnPositionEffectiveDeposit;
  investment: IEarnPositionInvestment;
  /** the on-chain airdrop rows the server folded into `rewards` or cut this position from, kept whole */
  airdropRows?: IEarnPositionAirdropRow[];
  /** fiat of those rows, as the airdrop detail sums it */
  airdropFiatValue?: string;
  /**
   * A lending position the client reads from its market (demo 10-29): the
   * market's health factor as the Borrow page shows it, figure, color and
   * status
   */
  healthFactorDetail?: IBorrowHealthFactorRiskDetail['data']['healthFactorDetail'];
};

export type IEarnPortfolioPosition = Omit<
  IDeFiPosition,
  'category' | 'rewards' | 'assets'
> & {
  category: IEarnPositionCategory;
  assets: IEarnPositionAsset[];
  rewards: IEarnPositionRewardAsset[];
  earn: IEarnPositionExtension;
};

export type IEarnPortfolioPositionsError = {
  vault: string;
  symbol: string;
  errorCode: string;
};

export type IEarnPortfolioPositionsResponse = {
  /** <networkId, positions>, the same keying as the wallet response */
  positions: Record<string, IEarnPortfolioPosition[]>;
  /** one entry per protocol per network: display name, logo and totals */
  protocolSummaries: IProtocolSummary[];
  /** vaults whose read failed; the rest of the response stands */
  errors: IEarnPortfolioPositionsError[];
};
