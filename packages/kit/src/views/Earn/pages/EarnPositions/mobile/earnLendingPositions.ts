import BigNumber from 'bignumber.js';

import { getBorrowMarketAlerts } from '@onekeyhq/kit/src/utils/borrowMarketAlerts';
import {
  MORPHO_MARKET_PROVIDER,
  getBorrowMarketLabel,
  getMarketProtocol,
} from '@onekeyhq/kit/src/views/Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '@onekeyhq/kit/src/views/Borrow/borrowMarketKey';
import {
  getBorrowBalanceAmount,
  hasPositiveBorrowBalance,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowBalance.utils';
import {
  isAaveBorrowProvider,
  isUnsupportedAaveNativeReserve,
} from '@onekeyhq/kit/src/views/Borrow/components/borrowNativeReserve.utils';
import {
  readLoanHealth,
  summarizeLoanPositionYield,
  toLoanPositionNetApy,
} from '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHome.utils';
import type { IEarnDesktopAccountMarket } from '@onekeyhq/kit/src/views/Earn/components/desktopHome/useEarnDesktopHomeData';
import type { IStakePendingTx } from '@onekeyhq/kit/src/views/Earn/hooks/useStakingPendingTxs';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import {
  normalizeBorrowMarketAddress,
  parseBorrowTag,
} from '@onekeyhq/kit/src/views/Staking/utils/utils';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IDeFiAsset } from '@onekeyhq/shared/types/defi';
import type {
  IEarnPortfolioPosition,
  IEarnPortfolioPositionsResponse,
} from '@onekeyhq/shared/types/earn/portfolioPositions';
import type {
  IBorrowAlert,
  IBorrowBalance,
  IBorrowHealthFactor,
  IBorrowMarketItem,
  IBorrowReserveItem,
  IBorrowRewards,
  IBorrowToken,
  IEarnText,
} from '@onekeyhq/shared/types/staking';

/**
 * Where a position the client reads from a lending market itself comes
 * from: such a card carries the market's own controls and figures
 */
export const EARN_LENDING_MARKET_SOURCE = 'onekey-lending-markets';

export type IEarnLendingSuppliedReserve =
  IBorrowReserveItem['supplied']['assets'][number];
export type IEarnLendingBorrowedReserve =
  IBorrowReserveItem['borrowed']['assets'][number];

/**
 * What the market's own page showed over its tables, which the card shows
 * now that the page is retired on web (demo 11-10)
 */
export type IEarnLendingMarketSummary = {
  /** The position's Net APY in %, the Loans window's figure, as "3.06%" */
  netApyText?: string;
  /** Market warnings followed by any additional health-factor warnings */
  alerts: IBorrowAlert[];
  /** OneKey's bonus on the market, while it runs one */
  platformBonus?: IBorrowReserveItem['overview']['platformBonus'];
  /** Whether the account has transactions listed in the market */
  hasHistory: boolean;
};

/** The market a lending card was read from, and the account it was read for */
export type IEarnLendingMarketRef = {
  market: IBorrowMarketItem;
  /** The account's own account on the market's network */
  accountId: string;
  accountAddress?: string;
  indexedAccountId?: string;
  summary?: IEarnLendingMarketSummary;
};

export function lendingPendingAccountTargets(
  entries: IEarnDesktopAccountMarket[],
) {
  const targets: Record<
    string,
    { accountId: string; accountAddress: string } | null
  > = {};
  entries.forEach(({ market, accountId, accountAddress }) => {
    if (!accountId) return;
    const networkId = market.networkId;
    const previous = targets[networkId];
    if (!accountAddress || previous === null) {
      targets[networkId] = null;
    } else if (
      previous &&
      (previous.accountId !== accountId ||
        normalizeTaskAccountAddress(networkId, previous.accountAddress) !==
          normalizeTaskAccountAddress(networkId, accountAddress))
    ) {
      targets[networkId] = null;
    } else {
      targets[networkId] = { accountId, accountAddress };
    }
  });
  return targets;
}

export function isLendingPendingHistoryAvailable({
  networkId,
  targets,
  verified,
  failedNetworkIds,
}: {
  networkId: string;
  targets: ReturnType<typeof lendingPendingAccountTargets>;
  verified: boolean;
  failedNetworkIds: string[];
}) {
  return (
    Boolean(targets[networkId]) &&
    (verified ||
      (failedNetworkIds.length > 0 && !failedNetworkIds.includes(networkId)))
  );
}

/**
 * A lending row's reserve as its market reads it (demo 11-03): what the
 * row's Supply, Withdraw or Repay and its collateral switch act on, the market
 * page's own row
 */
export type IEarnLendingReserveRef =
  | {
      side: 'supplied';
      reserve: IEarnLendingSuppliedReserve;
      market: IEarnLendingMarketRef;
      /** Adding to the supply; none where its market lists no such action */
      supply?: { disabled: boolean };
    }
  | {
      side: 'borrowed';
      reserve: IEarnLendingBorrowedReserve;
      market: IEarnLendingMarketRef;
    };

/** A position's token, with its reserve where the row was read from a market */
export type IEarnLendingDeFiAsset = IDeFiAsset & {
  lending?: IEarnLendingReserveRef;
};

const toBigNumber = (value?: string) => {
  const parsed = new BigNumber(value ?? 0);
  return parsed.isFinite() ? parsed : new BigNumber(0);
};

function toDeFiAsset({
  token,
  balance,
  lending,
}: {
  token: IBorrowToken;
  balance: IBorrowBalance;
  lending?: IEarnLendingReserveRef;
}): IEarnLendingDeFiAsset {
  // The raw amount where the server sends it; the title is display text
  const amount = toBigNumber(getBorrowBalanceAmount(balance));
  const value = toBigNumber(balance.fiatValue);
  return {
    symbol: token.symbol,
    address: token.address,
    amount: amount.toFixed(),
    value: value.toNumber(),
    price: amount.gt(0) ? value.div(amount).toNumber() : 0,
    category: 'deposit',
    meta: {
      decimals: token.decimals,
      logoUrl: token.logoURI,
      isVerified: true,
    },
    ...(lending ? { lending } : {}),
  };
}

/**
 * A market's summary for its card: the Net APY worked out as the Loans
 * window and the market page do (the server's own where the position is
 * worth nothing), the warnings of the market and of its health factor, the
 * bonus, and whether History has anything to list
 */
export function buildLendingMarketSummary({
  reserves,
  healthFactor,
}: {
  reserves: IBorrowReserveItem;
  healthFactor?: IBorrowHealthFactor;
}): IEarnLendingMarketSummary {
  const netApy = toLoanPositionNetApy(summarizeLoanPositionYield(reserves));
  const serverNetApy = reserves.overview?.netApy?.text?.trim();
  const hasServerNetApy = Boolean(serverNetApy && /\d/.test(serverNetApy));
  let netApyText: string | undefined;
  if (netApy !== undefined) {
    netApyText = `${new BigNumber(netApy).toFixed(2)}%`;
  } else if (hasServerNetApy) {
    netApyText = serverNetApy;
  }
  return {
    netApyText,
    alerts: getBorrowMarketAlerts(reserves.alerts, healthFactor?.alerts),
    platformBonus: reserves.overview?.platformBonus,
    // Listed unless the server says there is nothing, as the market page read it
    hasHistory: !reserves.overview?.history?.disabled,
  };
}

const sumValues = (assets: IDeFiAsset[]) =>
  assets.reduce((sum, asset) => sum.plus(asset.value), new BigNumber(0));

const isSameProvider = (a: string, b: string) =>
  a.toLowerCase() === b.toLowerCase();

/**
 * One market's position as My portfolio and the supply page read it: the
 * market's name and logo, the account's rows, the health factor where a loan
 * rides on them
 */
function buildLendingPosition({
  market,
  groupId,
  symbol,
  assets,
  debts,
  health,
  earnings24hFiatValue,
}: {
  market: IBorrowMarketItem;
  groupId: string;
  symbol: string;
  assets: IDeFiAsset[];
  debts: IDeFiAsset[];
  health: ReturnType<typeof readLoanHealth> | undefined;
  earnings24hFiatValue: string;
}): IEarnPortfolioPosition {
  const name = getBorrowMarketLabel(market);
  const protocol = getMarketProtocol(market);
  const netValue = sumValues(assets).minus(sumValues(debts));
  return {
    networkId: market.networkId,
    owner: '',
    // As the home's split names the protocol
    protocol: protocol.code,
    protocolName: protocol.name,
    protocolLogo: market.logoURI,
    chain: market.networkId.split('--')[0] ?? '',
    category: 'lending',
    assets,
    debts,
    rewards: [],
    metrics: { healthFactor: health?.value ?? null },
    source: {
      provider: EARN_LENDING_MARKET_SOURCE,
      fetchedAt: '',
      ttl: 0,
      cached: false,
    },
    groupId,
    name,
    earn: {
      manage: {
        networkId: market.networkId,
        provider: market.provider,
        symbol,
        vault: market.marketAddress,
      },
      action: 'manage',
      symbol,
      vault: market.marketAddress,
      vaultName: name,
      providerLogoURI: market.logoURI,
      network: {
        networkId: market.networkId,
        name: market.network.name,
        logoURI: market.network.logoURI,
      },
      investment: {
        totalFiatValue: netValue.toFixed(),
        earnings24hFiatValue,
      },
      healthFactorDetail: health?.detail,
    },
  };
}

// What a balance earns, or a loan costs, in a day at its reserve's rate
function estimateInterest24h(balance?: IBorrowBalance, rate?: string) {
  const value = new BigNumber(balance?.fiatValue ?? '');
  const apy = new BigNumber(rate?.replace(/%$/, '') ?? '');
  if (!value.isFinite() || !value.gt(0) || !apy.isFinite()) return undefined;
  return value.times(apy).div(100).div(365);
}

function estimateSuppliedEarnings24h(supplied: IEarnLendingSuppliedReserve) {
  return estimateInterest24h(supplied.suppliedAmount, supplied.apyDetail?.apy);
}

// A loan the positions API reports itself comes with its own figures
const isLoanReported = (positions: IEarnPortfolioPosition[]) =>
  positions.some(
    (position) => position.category === 'lending' && position.debts.length > 0,
  );

/**
 * The reported positions that are this market's own: on its network and
 * provider, in this very market when the position names its vault (one
 * provider runs several markets on a network, as Aave's Core and Prime), and
 * the entry account's when both name an owner. A position without a vault
 * still matches on network and provider alone.
 */
function reportedInMarket(
  positions: IEarnPortfolioPosition[],
  market: IBorrowMarketItem,
  accountAddress?: string,
) {
  const { networkId } = market;
  const marketAddress = normalizeTaskAccountAddress(
    networkId,
    market.marketAddress,
  );
  const owner = normalizeTaskAccountAddress(networkId, accountAddress);
  return positions.filter((position) => {
    const { provider, vault } = position.earn.manage;
    return (
      position.networkId === networkId &&
      isSameProvider(provider || position.protocol, market.provider) &&
      (!vault ||
        normalizeTaskAccountAddress(networkId, vault) === marketAddress) &&
      (!owner ||
        !position.owner ||
        normalizeTaskAccountAddress(networkId, position.owner) === owner)
    );
  });
}

export function filterHomeLendingSupplies(
  positions: IEarnPortfolioPosition[],
  entries: IEarnDesktopAccountMarket[],
) {
  return entries.map((entry) => {
    const { market, accountAddress, reserves } = entry;
    if (!reserves?.supplied) return entry;
    const reported = reportedInMarket(positions, market, accountAddress);
    return {
      ...entry,
      reserves: {
        ...reserves,
        supplied: {
          ...reserves.supplied,
          assets: unreportedSupplies(reported, reserves),
        },
      },
    };
  });
}

function unreportedSupplies(
  positions: IEarnPortfolioPosition[],
  reserves?: IBorrowReserveItem,
) {
  const reportedSymbols = new Set(
    positions.flatMap((position) =>
      position.assets.map((asset) => asset.symbol.toUpperCase()),
    ),
  );
  return (reserves?.supplied?.assets ?? []).filter(
    (asset) =>
      (hasPositiveBorrowBalance(asset.suppliedAmount) ||
        toBigNumber(asset.suppliedAmount?.fiatValue).gt(0)) &&
      !reportedSymbols.has(asset.token.symbol.toUpperCase()),
  );
}

/**
 * What the positions on the page are estimated to earn in a day: each
 * position's own figure (a detail's daily return is repeated on every
 * position cut from that vault, and counts once), what the lending markets'
 * supply earns, less what their loans cost, as earnings count interest paid
 * (the user, 11-30). A vault the server could not read fails that vault
 * alone (its last row stays, read-only); it does not blank the estimate of
 * the rest (QA 046). Undefined when a position states no figure or a market
 * could not be read.
 */
export function getPortfolioEarnings24h(
  response: IEarnPortfolioPositionsResponse,
  entries: IEarnDesktopAccountMarket[],
  readOnlyPositions?: ReadonlySet<IEarnPortfolioPosition>,
): string | undefined {
  const rows = Object.values(response.positions).flat();
  const positions = readOnlyPositions?.size
    ? rows.filter((position) => !readOnlyPositions.has(position))
    : rows;
  const byInvestment = new Map<string, BigNumber>();
  let total = new BigNumber(0);
  // Airdrop withdrawals are separate principal-only reads. A normal
  // investment can also have airdrop rewards appended to it.
  const normalPositions = positions.filter(
    (position) =>
      !position.earn.airdropRows?.some(
        (row) => row.kind === 'claimablePrincipal' || row.kind === 'unstaking',
      ),
  );
  for (const position of normalPositions) {
    const { manage, investment } = position.earn;
    const key = JSON.stringify([
      normalizeTaskAccountAddress(manage.networkId, position.owner),
      manage.networkId,
      manage.provider,
      manage.symbol,
      normalizeTaskAccountAddress(manage.networkId, manage.vault) ?? '',
    ]);
    const earnings = new BigNumber(investment.earnings24hFiatValue ?? '');
    const known = byInvestment.get(key);
    if (!earnings.isFinite() || (known && !known.eq(earnings)))
      return undefined;
    if (!known) {
      byInvestment.set(key, earnings);
      total = total.plus(earnings);
    }
  }
  for (const {
    market,
    accountAddress,
    reserves,
    accountDataUnavailable,
    accountIdentityUnverified,
  } of entries) {
    if (accountDataUnavailable || accountIdentityUnverified) return undefined;
    const own = reportedInMarket(positions, market, accountAddress);
    // A supply worth nothing, or at no stated rate, earns nothing: it does
    // not leave the whole estimate unknown
    for (const asset of unreportedSupplies(own, reserves)) {
      total = total.plus(estimateSuppliedEarnings24h(asset) ?? 0);
    }
    if (!isLoanReported(own)) {
      for (const loan of reserves?.borrowed?.assets ?? []) {
        total = total.minus(
          estimateInterest24h(loan.borrowedAmount, loan.apyDetail?.apy) ?? 0,
        );
      }
    }
  }
  return total.toFixed();
}

/**
 * Adding to a supplied row, as the row's own market lists it for the account:
 * found by the reserve's address in that one answer, never by symbol, so a
 * token of the same name on another network or in another market lends it
 * nothing. None where the answer doesn't settle it: the reserve isn't listed,
 * is listed twice, or its button doesn't say whether it is off. While the
 * answer is an earlier read's it keeps its place, turned off
 */
function supplyActionOf({
  entry,
  reserve,
  isCurrent,
}: {
  entry: IEarnDesktopAccountMarket;
  reserve: IEarnLendingSuppliedReserve;
  isCurrent: boolean;
}): { disabled: boolean } | undefined {
  const { networkId, provider } = entry.market;
  const { reserveAddress, token } = reserve;
  // A network's own coin has no address: the row's network tells it apart
  if (
    !isAaveBorrowProvider({ providerName: provider }) ||
    token.networkId !== networkId
  ) {
    return undefined;
  }
  const keyOf = (address: string) =>
    earnUtils.normalizeBorrowAddress({ networkId, address });
  const listed = (entry.reserves?.supply?.assets ?? []).filter(
    (asset) =>
      asset.token.networkId === networkId &&
      keyOf(asset.reserveAddress) === keyOf(reserveAddress),
  );
  const isOff =
    listed.length === 1 ? listed[0].supplyButton?.disabled : undefined;
  if (typeof isOff !== 'boolean') {
    return undefined;
  }
  const isEarlierRead =
    !isCurrent ||
    Boolean(entry.accountDataUnavailable || entry.accountIdentityUnverified);
  return {
    disabled:
      isOff ||
      isEarlierRead ||
      isUnsupportedAaveNativeReserve({
        networkId,
        providerName: provider,
        reserveAddress,
      }),
  };
}

/**
 * The account's positions in the lending markets that the positions API
 * leaves out, one per market, as the DeFi home's Net Worth counts them: what
 * the account supplies there that no position reports, and what it borrows,
 * with the market's health factor as the Borrow page reads it. Merged into
 * the response, they total, group and filter as the API's own (demo 10-29).
 * Each row carries its reserve and the account it was read for, so the card
 * withdraws, repays and switches collateral as the market page does (demo
 * 11-03)
 */
export function withLendingMarketPositions({
  response,
  entries,
  indexedAccountId,
  supply,
  getRewards,
}: {
  getRewards?: (
    market: IEarnLendingMarketRef,
  ) => { rewards: IBorrowRewards } | undefined;
  response: IEarnPortfolioPositionsResponse;
  entries: IEarnDesktopAccountMarket[];
  /** The account the markets were read for, for the windows the rows open */
  indexedAccountId?: string;
  /**
   * Offers Supply on the supplied rows, off until the entries are the current
   * read's. Left out, the rows only withdraw
   */
  supply?: { isCurrent: boolean };
}): IEarnPortfolioPositionsResponse {
  const reported = Object.values(response.positions).flat();
  const added: IEarnPortfolioPosition[] = [];
  const represented = new Set<IBorrowRewards>();
  const rewardOnly = new Map<IBorrowRewards, IEarnLendingMarketRef>();
  entries.forEach((entry) => {
    const { market, accountId, accountAddress, reserves, healthFactor } = entry;
    if (!reserves) {
      return;
    }
    const marketRef: IEarnLendingMarketRef | undefined = accountId
      ? {
          market,
          accountId,
          accountAddress,
          indexedAccountId,
          summary: buildLendingMarketSummary({ reserves, healthFactor }),
        }
      : undefined;
    const own = reportedInMarket(reported, market, accountAddress);
    const assets = unreportedSupplies(own, reserves).map((asset) =>
      toDeFiAsset({
        token: asset.token,
        balance: asset.suppliedAmount,
        lending: marketRef
          ? {
              side: 'supplied',
              reserve: asset,
              market: marketRef,
              supply:
                supply &&
                supplyActionOf({
                  entry,
                  reserve: asset,
                  isCurrent: supply.isCurrent,
                }),
            }
          : undefined,
      }),
    );
    const debts = isLoanReported(own)
      ? []
      : (reserves.borrowed?.assets ?? [])
          .filter(
            (asset) =>
              hasPositiveBorrowBalance(asset.borrowedAmount) ||
              toBigNumber(asset.borrowedAmount?.fiatValue).gt(0),
          )
          .map((asset) =>
            toDeFiAsset({
              token: asset.token,
              balance: asset.borrowedAmount,
              lending: marketRef
                ? { side: 'borrowed', reserve: asset, market: marketRef }
                : undefined,
            }),
          );
    const rewards = marketRef && getRewards?.(marketRef)?.rewards;
    if (!assets.length && !debts.length) {
      if (
        marketRef &&
        rewards &&
        !entry.accountDataUnavailable &&
        !entry.accountIdentityUnverified &&
        !rewardOnly.has(rewards) &&
        lendingRewardsOf(rewards, true)
      ) {
        rewardOnly.set(rewards, marketRef);
      }
      return;
    }
    if (rewards) represented.add(rewards);
    const health = debts.length ? readLoanHealth(healthFactor) : undefined;
    added.push(
      buildLendingPosition({
        market,
        groupId: buildBorrowMarketKey(market),
        symbol: assets[0]?.symbol ?? debts[0]?.symbol ?? '',
        assets,
        debts,
        health,
        earnings24hFiatValue: '0',
      }),
    );
  });
  // Rewards can outlive a closed loan. No synthetic balance or debt is needed.
  rewardOnly.forEach((marketRef, rewards) => {
    if (represented.has(rewards)) return;
    const { market } = marketRef;
    const position = buildLendingPosition({
      market,
      groupId: buildBorrowMarketKey(market),
      symbol: '',
      assets: [],
      debts: [],
      health: undefined,
      earnings24hFiatValue: '0',
    });
    added.push(Object.assign(position, { rewardMarket: marketRef }));
  });
  if (!added.length) {
    return response;
  }
  const positions = { ...response.positions };
  added.forEach((position) => {
    positions[position.networkId] = [
      ...(positions[position.networkId] ?? []),
      position,
    ];
  });
  return { ...response, positions };
}

/** The account's supplied row of one reserve in the market, if it has one */
export function findSuppliedReserve({
  entry,
  reserveAddress,
}: {
  entry: IEarnDesktopAccountMarket;
  reserveAddress: string;
}) {
  // A network's own coin is the empty address (Aave's ETH)
  return entry.reserves?.supplied?.assets?.find(
    (asset) =>
      asset.reserveAddress.toLowerCase() === reserveAddress.toLowerCase(),
  );
}

/**
 * The account's supply of one reserve, as that reserve's supply page shows it
 * (demo 10-29): its row alone, the borrowing staying with Loans. The market's
 * health factor comes with it where a loan rides on the supply, that is where
 * the market has a loan and counts this supply as collateral (Kamino doesn't
 * say, and counts every deposit). Its day's earnings are its value at the
 * reserve's supply rate. Undefined while there is nothing supplied
 */
export function lendingSupplyPositionOf({
  entry,
  reserveAddress,
}: {
  entry: IEarnDesktopAccountMarket;
  reserveAddress: string;
}): IEarnPortfolioPosition | undefined {
  const { market, reserves, healthFactor } = entry;
  const supplied = findSuppliedReserve({ entry, reserveAddress });
  if (!supplied) {
    return undefined;
  }
  const asset = toDeFiAsset({
    token: supplied.token,
    balance: supplied.suppliedAmount,
  });
  // Dust worth less than a cent is still the account's: the amount decides
  if (!new BigNumber(asset.amount).gt(0)) {
    return undefined;
  }
  const hasLoan = (reserves?.borrowed?.assets ?? []).some((loan) =>
    hasPositiveBorrowBalance(loan.borrowedAmount),
  );
  const backsLoan = hasLoan && supplied.usageAsCollateral !== false;
  return buildLendingPosition({
    market,
    groupId: `${buildBorrowMarketKey(market)}:${supplied.reserveAddress}`,
    symbol: supplied.token.symbol,
    assets: [asset],
    debts: [],
    health: backsLoan ? readLoanHealth(healthFactor) : undefined,
    earnings24hFiatValue:
      estimateSuppliedEarnings24h(supplied)?.toFixed() ?? '0',
  });
}

/**
 * The account's Borrow transactions still out in one market, which its
 * card counts beside its name. Scoped tags identify a market; older tags
 * retain their provider-level behavior.
 */
export function lendingPendingTxsOf({
  pendingTxs,
  market,
}: {
  pendingTxs: readonly IStakePendingTx[];
  market: IEarnLendingMarketRef;
}): IStakePendingTx[] {
  const provider = market.market.provider.toLowerCase();
  return pendingTxs.filter((tx) => {
    if (
      tx.decodedTx.networkId !== market.market.networkId ||
      tx.decodedTx.accountId !== market.accountId
    ) {
      return false;
    }
    const tags = (tx.stakingInfo.tags ?? [])
      .map(parseBorrowTag)
      .filter((tag) => tag !== null);
    if (!tags.length) return true;
    const matching = tags.filter(
      (tag) => tag.provider.toLowerCase() === provider,
    );
    if (!matching.length) return false;
    const scopedEntries = matching
      .map((tag) => {
        if (tag.claimScope) {
          return { scope: tag.claimScope, isClaim: true };
        }
        if (tag.setCollateralScope) {
          return { scope: tag.setCollateralScope, isClaim: false };
        }
        return undefined;
      })
      .filter((entry) => entry !== undefined);
    if (!scopedEntries.length) return true;
    const marketAddress = normalizeBorrowMarketAddress({
      networkId: market.market.networkId,
      marketAddress: market.market.marketAddress,
    });
    return scopedEntries.some(
      ({ scope, isClaim }) =>
        scope.networkId === market.market.networkId &&
        ((isClaim && provider === MORPHO_MARKET_PROVIDER) ||
          normalizeBorrowMarketAddress(scope) === marketAddress),
    );
  });
}

/** One reward of a lending market, as the market's rewards window lists it */
export type IEarnLendingRewardRow = {
  /** Its own among the card's rows */
  key: string;
  /** The server's claim: rewards that go out together share one */
  claimId: string;
  symbol: string;
  logoURI: string;
  amount: IEarnText;
  value?: IEarnText;
  /** Claimed on the protocol's own site, which the window links to */
  isElsewhere: boolean;
  /** Earned but not claimable yet (no link button and no proof yet) */
  isAccruing?: boolean;
};

/** A lending card's Rewards section: a line per reward, as its other panels */
export type IEarnLendingRewards = {
  /** The section's name, the server's ("Rewards") */
  title?: string;
  /** The button's word, the server's ("Claim") */
  buttonText?: string;
  viewOnly?: boolean;
  rows: IEarnLendingRewardRow[];
};

/**
 * What the account can claim in a lending market, a line per reward as the
 * market's rewards window lists them. Nothing while the server has the
 * claim off or lists no reward
 */
export function lendingRewardsOf(
  borrowRewards: IBorrowRewards | null | undefined,
  showExternal = false,
): IEarnLendingRewards | undefined {
  if (
    !borrowRewards?.button ||
    (borrowRewards.button.disabled && !showExternal)
  ) {
    return undefined;
  }
  const detail = borrowRewards.button.data?.rewardsDetail;
  const rows: IEarnLendingRewardRow[] = [];
  (borrowRewards.button.disabled ? [] : (detail?.claimable ?? [])).forEach(
    (group) =>
      group.items.forEach((item) => {
        rows.push({
          key: `claim:${rows.length}:${item.id}`,
          claimId: item.id,
          symbol: item.token.symbol,
          logoURI: item.token.logoURI,
          amount: item.title,
          value: item.description,
          isElsewhere: false,
        });
      }),
  );
  (detail?.unclaimable ?? []).forEach((group) =>
    group.items.forEach((item) => {
      const hasExternalLink = Boolean(item.button?.data?.link);
      rows.push({
        key: `${hasExternalLink ? 'elsewhere' : 'accruing'}:${rows.length}:${item.id}`,
        claimId: item.id,
        symbol: item.token.symbol,
        logoURI: item.token.logoURI,
        amount: item.title,
        value: item.description,
        isElsewhere: hasExternalLink,
        ...(hasExternalLink ? {} : { isAccruing: true }),
      });
    }),
  );
  if (!rows.length) {
    return undefined;
  }
  return {
    title: borrowRewards.title?.text || undefined,
    buttonText: borrowRewards.button.text?.text || undefined,
    ...(showExternal &&
      rows.some((row) => row.isElsewhere) &&
      rows.every((row) => row.isElsewhere || Boolean(row.isAccruing)) && {
        viewOnly: true,
      }),
    rows,
  };
}
