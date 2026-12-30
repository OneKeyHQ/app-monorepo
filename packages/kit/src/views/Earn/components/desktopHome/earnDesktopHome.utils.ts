import BigNumber from 'bignumber.js';

import { USD_CURRENCY_ID } from '@onekeyhq/shared/src/consts/currencyConsts';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import type {
  IEarnAvailableAsset,
  IEarnAvailableAssetBadge,
} from '@onekeyhq/shared/types/earn';
import type {
  IEarnCatalogOffer,
  IEarnHolding,
} from '@onekeyhq/shared/types/earn/desktopCatalog';
import { normalizeToEarnProvider } from '@onekeyhq/shared/types/earn/earnProvider.constants';
import { EStakeProtocolGroupEnum } from '@onekeyhq/shared/types/staking';
import type {
  IBorrowHealthFactor,
  IBorrowMarketItem,
  IBorrowReserveItem,
  IEarnPortfolioInvestment,
  IStakeProtocolListItem,
} from '@onekeyhq/shared/types/staking';
import type { IAccountToken, ITokenFiat } from '@onekeyhq/shared/types/token';

import { getBorrowMarketLabel } from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { filterUnsupportedAaveNativeReserveAssets } from '../../../Borrow/components/borrowNativeReserve.utils';
import { isBorrowAssetVisible } from '../../../Borrow/components/collateralControls.utils';
import { buildPortfolioSlicesFromEntries } from '../../../Home/components/DeFiListBlock/DeFiPortfolioStats';
import { canEarnHoldingPayFor } from '../../protocols';
import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';
import {
  isEarnDepositOffer,
  parseAprPercentValue,
  parseFormattedLiquidityValue,
} from '../../utils/availableAssetsUtils';
import { resolveUniquePortfolioClaimSourceIdentity } from '../../utils/portfolioClaimUtils';
import { buildAprRangeText } from '../AprText.utils';

import type { IPortfolioSlice } from '../../../Home/components/DeFiListBlock/DeFiPortfolioStats';
import type { IUseEarnPortfolioReturn } from '../../hooks/useEarnPortfolio';
import type { IPortfolioClaimProtocolIdentity } from '../../utils/portfolioClaimUtils';

export type IEarnDesktopMarketReserves = {
  market: IBorrowMarketItem;
  reserves?: IBorrowReserveItem;
  /** The last read failed; any reserves on this entry are from a previous read. */
  reservesUnavailable?: true;
};

const toNumber = (value?: string | number) => {
  const parsed = new BigNumber(value ?? 0);
  return parsed.isFinite() ? parsed.toNumber() : 0;
};

// The reserves endpoint sends amounts such as "$4.18B" only as display text.
// Ranking by it is a demo stand-in until the server adds a number.
const COMPACT_SUFFIX: Record<string, number> = {
  K: 1e3,
  M: 1e6,
  B: 1e9,
  T: 1e12,
};
export function parseCompactFiatText(text?: string): number {
  const match = text?.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([KMBT])?/i);
  if (!match) {
    return 0;
  }
  const suffix = match[2]?.toUpperCase();
  return Number(match[1]) * (suffix ? COMPACT_SUFFIX[suffix] : 1);
}

// ---------- Wallet holdings ----------

export type IEarnDesktopWalletHolding = {
  /** The token's balance added up over networks, in display units */
  amount: string;
  /** Its value in USD, the basis the token cache keeps; shown converted */
  fiatValueUsd: string;
};

/** One network's tokens for one account, with their balances and values */
export type IEarnDesktopWalletTokenGroup = {
  tokens: IAccountToken[];
  map: Record<string, ITokenFiat>;
};

// What the wallet holds of each token across networks, keyed by lowercased
// symbol as the Earn rows are. Risk tokens never come in; DeFi-marked tokens
// are positions, not idle balance; a shared-balance twin is the same balance
// read twice
export function sumWalletHoldings(
  groups: IEarnDesktopWalletTokenGroup[],
): Map<string, IEarnDesktopWalletHolding> {
  const totals = new Map<
    string,
    { amount: BigNumber; fiatValueUsd: BigNumber }
  >();
  groups.forEach(({ tokens, map }) => {
    tokens.forEach((token) => {
      const fiat = map[token.$key];
      if (!fiat || token.defiMarked || fiat.sharedBalanceExcludedFromTotal) {
        return;
      }
      const amount = new BigNumber(
        tokenRebaseUtils.applyBalanceMultiplier({
          amount: fiat.balanceParsed,
          balanceMultiplier: fiat.balanceMultiplier ?? token.balanceMultiplier,
        }),
      );
      if (!amount.isFinite() || amount.lte(0)) {
        return;
      }
      const key = token.symbol.toLowerCase();
      const total = totals.get(key) ?? {
        amount: new BigNumber(0),
        fiatValueUsd: new BigNumber(0),
      };
      total.amount = total.amount.plus(amount);
      // The cache and the fetch both keep USD; a value in another basis is
      // left out rather than added to dollars
      const value = new BigNumber(fiat.fiatValue);
      if (
        value.isFinite() &&
        (fiat.currency ?? USD_CURRENCY_ID) === USD_CURRENCY_ID
      ) {
        total.fiatValueUsd = total.fiatValueUsd.plus(value);
      }
      totals.set(key, total);
    });
  });
  return new Map(
    Array.from(totals, ([key, total]) => [
      key,
      {
        amount: total.amount.toFixed(),
        fiatValueUsd: total.fiatValueUsd.toFixed(),
      },
    ]),
  );
}

// ---------- Earn table ----------

// What a token's rate cell reads (AprText), as one number to sort by: a range
// by its top, otherwise the rate shown
export function getAssetSortApr(
  asset: Pick<
    IEarnAvailableAsset,
    'aprWithoutFee' | 'aprInfo' | 'minAprInfo' | 'maxAprInfo' | 'rewardUnit'
  >,
): number {
  const range = buildAprRangeText({
    minAprInfo: asset.minAprInfo,
    maxAprInfo: asset.maxAprInfo,
    rewardUnit: asset.rewardUnit ?? 'APR',
  });
  return parseAprPercentValue(
    (range ? asset.maxAprInfo?.normal?.text : undefined) ??
      asset.aprInfo?.highlight?.text ??
      asset.aprInfo?.normal?.text ??
      asset.aprInfo?.deprecated?.text ??
      asset.aprWithoutFee,
  );
}

/**
 * The Earn table's Default order: the tokens with a deposit first, the
 * biggest first, then the catalog's own order. A wallet balance lifts no row
 * (the holdings have their own section) and TVL reorders none; the sort is
 * stable, so the rest keep the order the server gave
 */
export function sortEarnRowsByDefault<T extends { depositedFiatValue: number }>(
  rows: T[],
): T[] {
  return rows.toSorted((a, b) => b.depositedFiatValue - a.depositedFiatValue);
}

// ---------- Hero split bar ----------

export type IEarnDesktopShareToken = {
  symbol: string;
  logoURI?: string;
};

export type IEarnDesktopShare = {
  key: string;
  name: string;
  logoURI?: string;
  value: number;
  percent: number;
  /** What it holds, the most valuable first: the bar's hover card names them */
  tokens?: IEarnDesktopShareToken[];
  /** Borrowed there: the value is what is supplied less this */
  debtValue?: number;
  /** Networks spanned by this protocol share, used by the stacked bar tooltip */
  networkIds?: string[];
};

export type IEarnDesktopShares = {
  top: IEarnDesktopShare[];
  rest?: { count: number; percent: number; items: IEarnDesktopShare[] };
  total: number;
};

export type IEarnDesktopLendingSupply = {
  provider: string;
  name: string;
  logoURI?: string;
  networkId?: string;
  fiatValue: number;
  // What the market adds to net worth: the supply less what is borrowed
  // there, its part of the split under Net Worth, as My portfolio's bar
  // counts it
  netValue: number;
  /** The tokens supplied, the most valuable first */
  tokens?: IEarnDesktopShareToken[];
  debtValue?: number;
};

const DAYS_PER_YEAR = 365;

// A share that rounds to 0% still holds money
export const formatSharePercent = (percent: number) =>
  percent < 1 ? '<1%' : `${percent}%`;

// A share's whole percent of a total. Under 1% it is 0, which
// formatSharePercent writes "<1%", rather than a "1%" it never reaches; just
// under 100% it is 99, so no share claims the whole of a total others share
function toSharePercent(value: number, total: number) {
  const percent = (value / total) * 100;
  if (percent > 0 && percent < 1) {
    return 0;
  }
  if (percent > 99 && percent < 100) {
    return 99;
  }
  return Math.round(percent);
}

const positionKey = ({
  provider,
  networkId,
  symbol,
  vault,
}: {
  provider: string;
  networkId: string;
  symbol: string;
  vault?: string;
}) =>
  [provider, networkId, symbol, vault ?? '']
    .map((part) => part.toLowerCase())
    .join(':');

type IPortfolioAssetIdentity = {
  provider: string;
  networkId: string;
  symbol: string;
  vault?: string;
};

// The portfolio merges a provider's positions into one investment that keeps
// only its first token and network, so read each asset instead. Every asset
// carries its own request's total, and a request's assets count once.
function eachPortfolioPosition(
  investments: IEarnPortfolioInvestment[],
  visit: (position: IPortfolioAssetIdentity & { fiatValue: number }) => void,
) {
  const seen = new Set<string>();
  investments.forEach((investment) =>
    (investment.assets ?? []).forEach((asset) => {
      const protocol = asset.metadata?.protocol;
      const network = asset.metadata?.network;
      if (!protocol || !network) {
        return;
      }
      const position = {
        provider: protocol.providerDetail.code,
        networkId: network.networkId,
        symbol: asset.token.info.symbol,
        vault: protocol.vault,
      };
      const key = positionKey(position);
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      const fiatValue = toNumber(asset.metadata.fiatValue);
      if (fiatValue > 0) {
        visit({ ...position, fiatValue });
      }
    }),
  );
}

export type IEarnDesktopPortfolioDeposits = {
  /** By token symbol: the Earn table's "Deposited" */
  byToken: Map<string, number>;
  /** By provider, network, token and vault: the offer that holds it */
  byPosition: Map<string, number>;
  /** By provider, network and token, with the vaults it spans */
  byProtocolToken: Map<string, { fiatValue: number; vaults: Set<string> }>;
};

/** The portfolio's principal per token and per position. */
export function sumPortfolioDeposits(
  investments: IEarnPortfolioInvestment[],
): IEarnDesktopPortfolioDeposits {
  const byToken = new Map<string, number>();
  const byPosition = new Map<string, number>();
  const byProtocolToken = new Map<
    string,
    { fiatValue: number; vaults: Set<string> }
  >();
  eachPortfolioPosition(investments, (position) => {
    const tokenKey = position.symbol.toLowerCase();
    byToken.set(tokenKey, (byToken.get(tokenKey) ?? 0) + position.fiatValue);
    const key = positionKey(position);
    byPosition.set(key, (byPosition.get(key) ?? 0) + position.fiatValue);
    const protocolTokenKey = positionKey({ ...position, vault: undefined });
    const current = byProtocolToken.get(protocolTokenKey) ?? {
      fiatValue: 0,
      vaults: new Set<string>(),
    };
    current.fiatValue += position.fiatValue;
    current.vaults.add((position.vault ?? '').toLowerCase());
    byProtocolToken.set(protocolTokenKey, current);
  });
  return { byToken, byPosition, byProtocolToken };
}

/**
 * What the portfolio holds at one offer. The protocol list and the portfolio
 * don't always both carry the vault: an offer without one takes every vault
 * of its provider, network and token, and a position without one matches an
 * offer that has one. Two different vaults never match.
 */
export function findPositionDeposit(
  deposits: IEarnDesktopPortfolioDeposits,
  identity: IPortfolioAssetIdentity,
) {
  if (identity.vault) {
    const exact = deposits.byPosition.get(positionKey(identity));
    if (exact !== undefined) {
      return exact;
    }
  }
  const protocolToken = deposits.byProtocolToken.get(
    positionKey({ ...identity, vault: undefined }),
  );
  if (!protocolToken) {
    return undefined;
  }
  return !identity.vault ||
    (protocolToken.vaults.size === 1 && protocolToken.vaults.has(''))
    ? protocolToken.fiatValue
    : undefined;
}

/** A first-read subtotal is display-only until the current account's sources settle. */
export function isHomeSubtotalUpdating({
  canDisplay,
  hasPricedPrincipal,
  principalRead,
  isPortfolioSettled,
  hasPositionSnapshot,
  hasReadError,
}: {
  canDisplay: boolean;
  hasPricedPrincipal: boolean;
  principalRead: IUseEarnPortfolioReturn['principalRead'];
  isPortfolioSettled: boolean;
  hasPositionSnapshot: boolean;
  hasReadError: boolean;
}) {
  return (
    canDisplay &&
    hasPricedPrincipal &&
    ((principalRead === 'pending' && !isPortfolioSettled) ||
      (principalRead === 'complete' && !hasPositionSnapshot && !hasReadError))
  );
}

/** Every deposit, lending supply included, less what the loans owe. */
export function computeNetWorth({
  depositsFiatValue,
  lendingTotal,
  borrowedTotal,
}: {
  depositsFiatValue?: string;
  lendingTotal: number;
  borrowedTotal: BigNumber;
}) {
  return new BigNumber(toNumber(depositsFiatValue))
    .plus(lendingTotal)
    .minus(borrowedTotal)
    .toFixed();
}

/** What every loan owes, in fiat; net worth subtracts it. */
export function sumBorrowedFiat(entries: IEarnDesktopMarketReserves[]) {
  return entries.reduce(
    (sum, { reserves }) =>
      (reserves?.borrowed?.assets ?? []).reduce(
        (marketSum, asset) =>
          marketSum.plus(toNumber(asset.borrowedAmount.fiatValue)),
        sum,
      ),
    new BigNumber(0),
  );
}

/** An asset in a lending position: what backs its loans, or one of them */
export type IEarnDesktopLoanAsset = {
  symbol: string;
  logoURI?: string;
};

type IBorrowSuppliedAsset = NonNullable<
  IBorrowReserveItem['supplied']
>['assets'][number];

/**
 * Supplied and backing the market's loans. The collateral switch decides
 * where the market reports it: an asset switched on counts even where it
 * can't be switched on again (Aave's LTV-0 assets still count toward the
 * health factor at their liquidation LTV, as the server's figure does).
 * Where the market doesn't say (Kamino), whether it can back a loan at all
 */
export const countsAsLoanCollateral = (asset: IBorrowSuppliedAsset) =>
  asset.usageAsCollateral ?? asset.canBeCollateral !== false;

/**
 * A market position at face value: what backs its loans and what is
 * borrowed, with their assets. The Loans window and the cards of the
 * account's loans read a position alike
 */
export function summarizeLoanPosition(reserves?: IBorrowReserveItem) {
  let collateralValue = 0;
  const collateralAssets: IEarnDesktopLoanAsset[] = [];
  (reserves?.supplied?.assets ?? []).forEach((asset) => {
    const value = toNumber(asset.suppliedAmount?.fiatValue);
    if (!countsAsLoanCollateral(asset)) {
      return;
    }
    collateralValue += value;
    if (value > 0) {
      collateralAssets.push({
        symbol: asset.token.symbol,
        logoURI: asset.token.logoURI,
      });
    }
  });
  const borrowed = reserves?.borrowed?.assets ?? [];
  const debtValue = borrowed.reduce(
    (sum, asset) => sum + toNumber(asset.borrowedAmount?.fiatValue),
    0,
  );
  const debtAssets: IEarnDesktopLoanAsset[] = borrowed
    .filter((asset) => toNumber(asset.borrowedAmount?.fiatValue) > 0)
    .map((asset) => ({
      symbol: asset.token.symbol,
      logoURI: asset.token.logoURI,
    }));
  return { collateralValue, collateralAssets, debtValue, debtAssets };
}

/**
 * A market position's yield: every supply's interest less every loan's in a
 * year, and what is supplied less what is borrowed. Its Net APY is the one
 * over the other, the figure the market's page and the Loans window both
 * show (demo 10-29)
 */
export function summarizeLoanPositionYield(reserves?: IBorrowReserveItem) {
  let netValue = 0;
  let annualNet = 0;
  (reserves?.supplied?.assets ?? []).forEach((asset) => {
    const value = toNumber(asset.suppliedAmount?.fiatValue);
    netValue += value;
    annualNet += (value * toNumber(asset.apyDetail?.apy)) / 100;
  });
  (reserves?.borrowed?.assets ?? []).forEach((asset) => {
    const value = toNumber(asset.borrowedAmount?.fiatValue);
    netValue -= value;
    annualNet -= (value * toNumber(asset.apyDetail?.apy)) / 100;
  });
  return { netValue, annualNet };
}

/** A Net APY in %, where the position is worth more than it owes */
export const toLoanPositionNetApy = ({
  netValue,
  annualNet,
}: {
  netValue: number;
  annualNet: number;
}) => (netValue > 0 ? (annualNet / netValue) * 100 : undefined);

/**
 * A loan position's Net APY as its card on My portfolio and its row in Your
 * loans write it: worked out as the Loans window and the market page do, or
 * the server's own where the position is worth nothing. None for a dash
 */
export function formatLoanPositionNetApy(
  reserves?: IBorrowReserveItem,
): string | undefined {
  const netApy = toLoanPositionNetApy(summarizeLoanPositionYield(reserves));
  if (netApy !== undefined) {
    return `${new BigNumber(netApy).toFixed(2)}%`;
  }
  const serverNetApy = reserves?.overview?.netApy?.text?.trim();
  return serverNetApy && /\d/.test(serverNetApy) ? serverNetApy : undefined;
}

/**
 * A market position's health factor as the server reads it, the Borrow
 * page's: its risk detail (color and status), its figure, and the figure as
 * a number to order by
 */
export function readLoanHealth(healthFactor?: IBorrowHealthFactor) {
  const detail = healthFactor?.healthFactor?.button?.data?.healthFactorDetail;
  const text = detail?.value || healthFactor?.healthFactor?.text?.text;
  const value = text ? Number(text) : NaN;
  return {
    detail,
    text,
    value: Number.isFinite(value) ? value : undefined,
  };
}

// A loan is healthy from this health factor up, and at risk under it
export const HEALTHY_LOAN_FROM = 1.5;

/**
 * The riskiest first: the lowest health factor. A loan without a figure stands
 * after those at risk and before the healthy ones: Your loans shows the first
 * three only, and a health nobody could read shouldn't be out of sight
 */
export function sortLoansByRisk<
  T extends { healthFactor?: IBorrowHealthFactor },
>(loans: T[]): T[] {
  // Just under the healthy line, so a loan at exactly that figure comes after
  const unreadRank = HEALTHY_LOAN_FROM - Number.EPSILON;
  const rank = (loan: T) =>
    readLoanHealth(loan.healthFactor).value ?? unreadRank;
  return loans.toSorted((a, b) => rank(a) - rank(b));
}

// The account's supply in the lending markets, which the Earn portfolio does
// not report. A token the portfolio already holds for that provider on that
// network (Kamino USDC has a staking config) is left out, so nothing counts
// twice; the market's other reserves still count, as its loans do.
export function deriveLendingSupply({
  entries,
  investments,
}: {
  entries: IEarnDesktopMarketReserves[];
  investments: IEarnPortfolioInvestment[];
}) {
  const reported = new Set<string>();
  eachPortfolioPosition(investments, (position) =>
    reported.add(positionKey({ ...position, vault: undefined })),
  );
  const supplied = new Map<string, number>();
  const lendingSupplies: IEarnDesktopLendingSupply[] = [];
  // What the lending positions net in a day: the counted supply's interest
  // less every loan's, for the 24h earnings, which the portfolio reports
  // without them. Earnings count the interest paid on debt (the user, 11-30)
  let interest24h = 0;
  entries.forEach(({ market, reserves }) => {
    const marketKey = buildBorrowMarketKey(market);
    let marketTotal = 0;
    const marketTokens: (IEarnDesktopShareToken & { value: number })[] = [];
    reserves?.supplied?.assets?.forEach((asset) => {
      if (
        reported.has(
          positionKey({
            provider: market.provider,
            networkId: market.networkId,
            symbol: asset.token.symbol,
          }),
        )
      ) {
        return;
      }
      const fiatValue = toNumber(asset.suppliedAmount.fiatValue);
      marketTotal += fiatValue;
      marketTokens.push({
        symbol: asset.token.symbol,
        logoURI: asset.token.logoURI,
        value: fiatValue,
      });
      interest24h +=
        (fiatValue * parseAprPercentValue(asset.apyDetail?.apy)) /
        100 /
        DAYS_PER_YEAR;
      supplied.set(
        `${marketKey}:${asset.reserveAddress.toLowerCase()}`,
        fiatValue,
      );
    });
    reserves?.borrowed?.assets?.forEach((asset) => {
      interest24h -=
        (toNumber(asset.borrowedAmount?.fiatValue) *
          parseAprPercentValue(asset.apyDetail?.apy)) /
        100 /
        DAYS_PER_YEAR;
    });
    if (marketTotal > 0) {
      const marketDebt = (reserves?.borrowed?.assets ?? []).reduce(
        (sum, asset) => sum + toNumber(asset.borrowedAmount?.fiatValue),
        0,
      );
      lendingSupplies.push({
        provider: market.provider,
        name:
          market.provider.charAt(0).toUpperCase() + market.provider.slice(1),
        logoURI: market.logoURI,
        networkId: market.networkId,
        fiatValue: marketTotal,
        netValue: Math.max(0, marketTotal - marketDebt),
        tokens: marketTokens
          .toSorted((a, b) => b.value - a.value)
          .map(({ symbol, logoURI }) => ({ symbol, logoURI })),
        debtValue: marketDebt,
      });
    }
  });
  const lendingTotal = lendingSupplies.reduce(
    (sum, item) => sum + item.fiatValue,
    0,
  );
  return { supplied, lendingSupplies, lendingTotal, interest24h };
}

// What an investment holds, the most valuable first
function listInvestmentTokens(
  investment: IEarnPortfolioInvestment,
): IEarnDesktopShareToken[] {
  return investment.assets
    .map((asset) => ({
      symbol: asset.token.info.symbol,
      logoURI: asset.token.info.logoURI,
      value: toNumber(asset.metadata?.fiatValue),
    }))
    .toSorted((a, b) => b.value - a.value)
    .map(({ symbol, logoURI }) => ({ symbol, logoURI }));
}

export function buildProtocolShares({
  investments,
  lendingSupplies = [],
  topCount = 3,
}: {
  investments: IEarnPortfolioInvestment[];
  lendingSupplies?: IEarnDesktopLendingSupply[];
  topCount?: number;
}): IEarnDesktopShares {
  return buildValueShares({
    items: [
      ...investments.map((investment) => {
        const detail = investment.protocol.providerDetail;
        const networkIds = Array.from(
          new Set(
            (investment.assets ?? [])
              .map((asset) => asset.metadata?.network?.networkId)
              .filter((id): id is string => Boolean(id)),
          ),
        );
        return {
          key: detail.code.toLowerCase(),
          name: detail.name,
          logoURI: detail.logoURI,
          value: toNumber(investment.totalFiatValue),
          tokens: listInvestmentTokens(investment),
          networkIds: networkIds.length ? networkIds : undefined,
        };
      }),
      ...lendingSupplies.map((supply) => ({
        key: supply.provider.toLowerCase(),
        name: supply.name,
        logoURI: supply.logoURI,
        value: supply.netValue,
        tokens: supply.tokens,
        debtValue: supply.debtValue || undefined,
        networkIds: supply.networkId ? [supply.networkId] : undefined,
      })),
    ],
    topCount,
  });
}

export function buildEarnHeroPortfolioSlices(
  shares: IEarnDesktopShares,
): IPortfolioSlice[] {
  const allShares = [...shares.top, ...(shares.rest?.items ?? [])];
  if (allShares.length === 0) {
    return [];
  }
  return buildPortfolioSlicesFromEntries(
    allShares.map((share) => ({
      key: share.key,
      label: share.name,
      netWorth: share.value,
      networkIds: share.networkIds,
    })),
  ).slices;
}

function mergeShareNetworkIds(first?: string[], second?: string[]) {
  if (!first?.length || !second?.length) {
    return first?.length ? first : second;
  }
  return Array.from(new Set([...first, ...second]));
}

// One list of the tokens two items hold, each symbol once, in their order
function mergeShareTokens(
  first?: IEarnDesktopShareToken[],
  second?: IEarnDesktopShareToken[],
) {
  if (!first?.length || !second?.length) {
    return first?.length ? first : second;
  }
  const seen = new Set(first.map((token) => token.symbol.toUpperCase()));
  return [
    ...first,
    ...second.filter((token) => !seen.has(token.symbol.toUpperCase())),
  ];
}

// The same bar over any list: items with one key add up, the first one's
// name and logo kept
export function buildValueShares({
  items,
  topCount = 3,
}: {
  items: Omit<IEarnDesktopShare, 'percent'>[];
  topCount?: number;
}): IEarnDesktopShares {
  const byKey = new Map<string, Omit<IEarnDesktopShare, 'percent'>>();
  items.forEach((item) => {
    if (item.value <= 0) {
      return;
    }
    const current = byKey.get(item.key);
    if (!current) {
      byKey.set(item.key, item);
      return;
    }
    const debtValue = (current.debtValue ?? 0) + (item.debtValue ?? 0);
    byKey.set(item.key, {
      ...current,
      value: current.value + item.value,
      tokens: mergeShareTokens(current.tokens, item.tokens),
      networkIds: mergeShareNetworkIds(current.networkIds, item.networkIds),
      debtValue: debtValue || undefined,
    });
  });
  return rankShares(byKey.values(), topCount);
}

// The bar's legend: the biggest shares by name and the rest together, the
// percents adding up to 100
function rankShares(
  items: Iterable<Omit<IEarnDesktopShare, 'percent'>>,
  topCount: number,
): IEarnDesktopShares {
  const sorted = [...items].toSorted((a, b) => b.value - a.value);
  const total = sorted.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) {
    return { top: [], total: 0 };
  }
  const top = sorted.slice(0, topCount).map((item) => ({
    ...item,
    percent: toSharePercent(item.value, total),
  }));
  const restItems = sorted.slice(topCount);
  if (!restItems.length) {
    return { top, total };
  }
  const restValue = restItems.reduce((sum, item) => sum + item.value, 0);
  // Under 1% the rest reads "<1%" as a share does; from 1% what the top
  // leaves, so the legend adds up to 100
  const restPercent =
    toSharePercent(restValue, total) === 0
      ? 0
      : Math.max(1, 100 - top.reduce((sum, item) => sum + item.percent, 0));
  return {
    top,
    rest: {
      count: restItems.length,
      percent: restPercent,
      items: restItems.map((item) => ({
        ...item,
        percent: toSharePercent(item.value, total),
      })),
    },
    total,
  };
}

// ---------- Tiles ----------

type IPortfolioAsset = IEarnPortfolioInvestment['assets'][number];
type IPortfolioRewardRow = IPortfolioAsset['rewardAssets'][number];
type IPortfolioStatusRow = IPortfolioAsset['assetsStatus'][number];
type IPortfolioAirdropAsset = IEarnPortfolioInvestment['airdropAssets'][number];
type IPortfolioAirdropRow = IPortfolioAirdropAsset['airdropAssets'][number];
type IPortfolioRow =
  | IPortfolioRewardRow
  | IPortfolioStatusRow
  | IPortfolioAirdropRow;

/** What a row's button claims, in the shape the positions table's claim button takes */
export type IEarnDesktopRowAction =
  | {
      source: 'asset';
      asset: IPortfolioAsset;
      reward:
        | (IPortfolioRewardRow & {
            button: NonNullable<IPortfolioRewardRow['button']>;
          })
        | (IPortfolioStatusRow & {
            button: NonNullable<IPortfolioStatusRow['button']>;
          });
      rewardSymbol?: string;
    }
  | {
      source: 'airdrop';
      asset: IPortfolioAirdropAsset;
      reward: IPortfolioAirdropRow;
      rewardSymbol: string;
      claimSourceIdentity: IPortfolioClaimProtocolIdentity | null;
    };

export type IEarnDesktopTileRow = {
  key: string;
  kind?: IPortfolioRow['kind'];
  amount?: string;
  symbol: string;
  logoURI?: string;
  networkId: string;
  fiatValue: number;
  unlockAt?: number;
  /** server text, shown when the row carries no amount */
  title: IPortfolioRow['title'];
  description?: IPortfolioRow['description'];
  /** a reward that cannot be claimed yet */
  isPending: boolean;
  action?: IEarnDesktopRowAction;
};

export type IEarnDesktopTileRows = {
  rows: IEarnDesktopTileRow[];
  totalFiatValue: number;
};

const hasEnabledButton = (button?: { disabled?: boolean } | object) =>
  Boolean(button) && !(button && 'disabled' in button && button.disabled);

// The token a claim button pays out, when its data names one
const getButtonTokenInfo = (button?: object) => {
  if (!button || !('data' in button) || !button.data) {
    return undefined;
  }
  const { data } = button as {
    data: { token?: { info?: { symbol?: string; logoURI?: string } } };
  };
  return data.token?.info;
};

const REWARD_KINDS = new Set<IPortfolioRow['kind']>([
  'reward',
  'pendingReward',
]);
const WITHDRAWAL_KINDS = new Set<IPortfolioRow['kind']>([
  'claimablePrincipal',
  'unstaking',
]);

/** Airdrop aggregates include rewards. Only classified principal changes net worth. */
export function getAirdropPrincipal(investments: IEarnPortfolioInvestment[]) {
  let value = new BigNumber(0);
  let hasPrincipal = false;
  let hasMissingPrice = false;
  const byInvestment = new Map<IEarnPortfolioInvestment, BigNumber>();
  investments.forEach((investment) => {
    investment.airdropAssets?.forEach((asset) => {
      asset.airdropAssets?.forEach((row) => {
        const amount = new BigNumber(row.amount ?? '');
        if (
          !WITHDRAWAL_KINDS.has(row.kind) ||
          !amount.isFinite() ||
          !amount.gt(0)
        )
          return;
        hasPrincipal = true;
        const fiat = new BigNumber(row.fiatValue ?? '');
        if (!fiat.isFinite() || !fiat.gt(0)) {
          hasMissingPrice = true;
          return;
        }
        value = value.plus(fiat);
        byInvestment.set(
          investment,
          fiat.plus(byInvestment.get(investment) ?? 0),
        );
      });
    });
  });
  return { value, hasPrincipal, hasMissingPrice, byInvestment };
}

// The server files rows by meaning (`kind`), not by list: a principal ready to
// claim can sit under rewardAssets, a pending reward under assetsStatus, and an
// airdrop carries both. Rows without a kind come from older servers.
export function collectTileRows(investments: IEarnPortfolioInvestment[]): {
  rewards: IEarnDesktopTileRows;
  withdrawals: IEarnDesktopTileRows;
} {
  const rewards: IEarnDesktopTileRow[] = [];
  const withdrawals: IEarnDesktopTileRow[] = [];

  const place = ({
    row,
    key,
    symbol,
    logoURI,
    networkId,
    action,
    isLegacyReward,
  }: {
    row: IPortfolioRow;
    key: string;
    symbol: string;
    logoURI?: string;
    networkId: string;
    action?: IEarnDesktopRowAction;
    isLegacyReward: boolean;
  }) => {
    const isReward =
      REWARD_KINDS.has(row.kind) || (!row.kind && isLegacyReward);
    const isWithdrawal = WITHDRAWAL_KINDS.has(row.kind);
    if (!isReward && !isWithdrawal) {
      return;
    }
    const button = action?.reward.button;
    const isPending =
      isReward && (row.kind === 'pendingReward' || !hasEnabledButton(button));
    // A pending reward of nothing is not worth a row
    if (isPending && row.amount !== undefined && toNumber(row.amount) === 0) {
      return;
    }
    const item: IEarnDesktopTileRow = {
      key,
      kind: row.kind,
      amount: row.amount,
      symbol,
      logoURI,
      networkId,
      fiatValue: toNumber(row.fiatValue),
      unlockAt: 'unlockAt' in row ? (row.unlockAt ?? undefined) : undefined,
      title: row.title,
      description: row.description,
      isPending,
      action: hasEnabledButton(button) || isWithdrawal ? action : undefined,
    };
    (isReward ? rewards : withdrawals).push(item);
  };

  // Keys name the position, not its place: investments re-sort by value on
  // every fetch, and a key that moved would hand a row's claim state to another
  const identityOf = (asset: {
    token: { info: { symbol: string } };
    metadata: {
      protocol: { providerDetail: { code: string }; vault?: string };
      network: { networkId: string };
    };
  }) =>
    positionKey({
      provider: asset.metadata.protocol.providerDetail.code,
      networkId: asset.metadata.network.networkId,
      symbol: asset.token.info.symbol,
      vault: asset.metadata.protocol.vault,
    });
  investments.forEach((investment) => {
    (investment.assets ?? []).forEach((asset) => {
      const networkId = asset.metadata.network.networkId;
      const keyPrefix = identityOf(asset);
      // The server omits empty row lists, whatever the type says
      (asset.rewardAssets ?? []).forEach((row, rowIndex) => {
        const { button } = row;
        const token = getButtonTokenInfo(button);
        place({
          row,
          key: `reward-${keyPrefix}-${rowIndex}`,
          symbol: token?.symbol || asset.token.info.symbol,
          logoURI: token?.logoURI || asset.token.info.logoURI,
          networkId,
          action: button
            ? {
                source: 'asset',
                asset,
                reward: { ...row, button },
                rewardSymbol: token?.symbol,
              }
            : undefined,
          isLegacyReward: Boolean(button),
        });
      });
      (asset.assetsStatus ?? []).forEach((row, rowIndex) => {
        const { button } = row;
        place({
          row,
          key: `status-${keyPrefix}-${rowIndex}`,
          symbol: asset.token.info.symbol,
          logoURI: asset.token.info.logoURI,
          networkId,
          action: button
            ? {
                source: 'asset',
                asset,
                reward: { ...row, button },
                rewardSymbol: getButtonTokenInfo(button)?.symbol,
              }
            : undefined,
          isLegacyReward: false,
        });
      });
    });

    const claimSourceCandidates = (investment.assets ?? []).map((asset) => ({
      networkId: asset.metadata.network.networkId,
      providerName: asset.metadata.protocol.providerDetail.code,
      symbol: asset.token.info.symbol,
      vault: asset.metadata.protocol.vault,
    }));
    (investment.airdropAssets ?? []).forEach((asset) => {
      const items = asset.airdropAssets ?? [];
      const claimSourceIdentity = resolveUniquePortfolioClaimSourceIdentity({
        networkId: asset.metadata.network.networkId,
        providerName: asset.metadata.protocol.providerDetail.code,
        candidates: claimSourceCandidates,
      });
      // An unclassified row next to a classified one with the same key (Lista's
      // "Check" beside its accruing amount) only repeats it
      const classifiedKeys = new Set(
        items.filter((row) => row.kind && row.key).map((row) => row.key),
      );
      items.forEach((row, rowIndex) => {
        if (!row.kind && row.key && classifiedKeys.has(row.key)) {
          return;
        }
        place({
          row,
          key: `airdrop-${identityOf(asset)}-${rowIndex}`,
          symbol: asset.token.info.symbol,
          logoURI: asset.token.info.logoURI,
          networkId: asset.metadata.network.networkId,
          action: {
            source: 'airdrop',
            asset,
            reward: row,
            rewardSymbol: asset.token.info.symbol,
            claimSourceIdentity,
          },
          isLegacyReward: Boolean(row.button),
        });
      });
    });
  });

  const total = (rows: IEarnDesktopTileRow[]) =>
    rows.reduce((sum, row) => sum + row.fiatValue, 0);
  return {
    // Claimable first, then by value
    rewards: {
      rows: rewards.toSorted((a, b) => {
        if (a.isPending !== b.isPending) {
          return a.isPending ? 1 : -1;
        }
        return b.fiatValue - a.fiatValue;
      }),
      totalFiatValue: total(rewards),
    },
    // Ready to claim first, by value; then the soonest unlock
    withdrawals: {
      rows: withdrawals.toSorted((a, b) => {
        const readyA = a.kind === 'claimablePrincipal';
        const readyB = b.kind === 'claimablePrincipal';
        if (readyA !== readyB) {
          return readyA ? -1 : 1;
        }
        if (!readyA && a.unlockAt !== b.unlockAt) {
          return (
            (a.unlockAt ?? Number.MAX_SAFE_INTEGER) -
            (b.unlockAt ?? Number.MAX_SAFE_INTEGER)
          );
        }
        return b.fiatValue - a.fiatValue;
      }),
      totalFiatValue: total(withdrawals),
    },
  };
}

export type IEarnDesktopOfferKind =
  | 'trending'
  | 'fixedIncome'
  | 'borrow'
  | 'pools';

// Each empty tile shows its own offer; the wallet tile's Pools offer waits for
// Pools, so it takes the first offer no other tile is showing.
export function pickTileOffers({
  rewardsEmpty,
  withdrawalsEmpty,
  loansEmpty,
  walletEmpty,
  poolsAvailable,
}: {
  rewardsEmpty: boolean;
  withdrawalsEmpty: boolean;
  loansEmpty: boolean;
  walletEmpty: boolean;
  poolsAvailable: boolean;
}) {
  const rewards: IEarnDesktopOfferKind | undefined = rewardsEmpty
    ? 'trending'
    : undefined;
  const withdrawals: IEarnDesktopOfferKind | undefined = withdrawalsEmpty
    ? 'fixedIncome'
    : undefined;
  const loans: IEarnDesktopOfferKind | undefined = loansEmpty
    ? 'borrow'
    : undefined;
  let wallet: IEarnDesktopOfferKind | undefined;
  if (walletEmpty) {
    if (poolsAvailable) {
      wallet = 'pools';
    } else {
      const used = new Set([rewards, withdrawals, loans]);
      wallet = (['trending', 'fixedIncome', 'borrow'] as const).find(
        (kind) => !used.has(kind),
      );
    }
  }
  return { rewards, withdrawals, loans, wallet };
}

// ---------- Borrow markets ----------

export type IEarnDesktopBorrowRow = {
  reserveAddress: string;
  symbol: string;
  logoURI: string;
  apy: string;
  totalBorrowed: number;
};

export type IEarnDesktopMarketCard = {
  key: string;
  market: IBorrowMarketItem;
  label: string;
  topBorrow: IEarnDesktopBorrowRow[];
  moreCount: number;
  collateral: { symbol: string; logoURI: string }[];
};

export function buildMarketCard(
  { market, reserves }: IEarnDesktopMarketReserves,
  topCount = 3,
): IEarnDesktopMarketCard {
  const borrowAssets = filterUnsupportedAaveNativeReserveAssets({
    assets: reserves?.borrow?.assets,
    networkId: market.networkId,
    providerName: market.provider,
  }).filter(isBorrowAssetVisible);
  const ranked = borrowAssets
    .map((asset) => ({
      reserveAddress: asset.reserveAddress,
      symbol: asset.token.symbol,
      logoURI: asset.token.logoURI,
      apy: asset.apyDetail.apy,
      totalBorrowed: parseCompactFiatText(asset.totalBorrowed?.text),
    }))
    .toSorted((a, b) => b.totalBorrowed - a.totalBorrowed);

  const seen = new Set<string>();
  const collateral = filterUnsupportedAaveNativeReserveAssets({
    assets: reserves?.supply?.assets,
    networkId: market.networkId,
    providerName: market.provider,
  })
    .filter(
      (asset) => asset.canBeCollateral && toNumber(asset.liquidationLtv) > 0,
    )
    .map((asset) => ({
      symbol: asset.token.symbol,
      logoURI: asset.token.logoURI,
    }))
    .filter((token) => {
      const key = token.symbol.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });

  return {
    key: buildBorrowMarketKey(market),
    market,
    label: getBorrowMarketLabel(market),
    topBorrow: ranked.slice(0, topCount),
    moreCount: Math.max(0, ranked.length - topCount),
    collateral,
  };
}

export type IEarnDesktopLoanOffer = {
  reserveAddress: string;
  symbol: string;
  logoURI: string;
  /** The supply rate */
  apy: string;
  market: IBorrowMarketItem;
  marketLabel: string;
};

// The empty Loans card: the most borrowed assets across markets, since
// borrowing is what pays the lenders, each at the market that pays the most
// to supply it
export function buildLoanOffers(
  markets: IEarnDesktopMarketReserves[],
  count = 3,
): IEarnDesktopLoanOffer[] {
  const bySymbol = new Map<
    string,
    { total: number; best?: IEarnDesktopLoanOffer }
  >();
  markets.forEach((entry) => {
    const card = buildMarketCard(entry, Number.MAX_SAFE_INTEGER);
    const supplyBySymbol = new Map(
      filterUnsupportedAaveNativeReserveAssets({
        assets: entry.reserves?.supply?.assets,
        networkId: entry.market.networkId,
        providerName: entry.market.provider,
      }).map((asset) => [asset.token.symbol.toLowerCase(), asset]),
    );
    card.topBorrow.forEach((row) => {
      const key = row.symbol.toLowerCase();
      const current = bySymbol.get(key) ?? { total: 0 };
      current.total += row.totalBorrowed;
      const supply = supplyBySymbol.get(key);
      const apy = supply?.apyDetail?.apy;
      if (supply && apy && toNumber(apy) > toNumber(current.best?.apy)) {
        current.best = {
          reserveAddress: supply.reserveAddress,
          symbol: supply.token.symbol,
          logoURI: supply.token.logoURI,
          apy,
          market: entry.market,
          marketLabel: card.label,
        };
      }
      bySymbol.set(key, current);
    });
  });
  return [...bySymbol.values()]
    .toSorted((a, b) => b.total - a.total)
    .flatMap((item) => (item.best ? [item.best] : []))
    .slice(0, count);
}

// ---------- Loans as collateral to borrow pairs ----------
// Production expects the backend to group tokens and list the pairs; this
// demo builds them from the Borrow data, as the Earn rows above.

export type IEarnDesktopLoanAssetType =
  | 'btc'
  | 'eth'
  | 'sol'
  | 'stable'
  | 'other';

// Stable tokens the server's list may not name
const STABLE_SYMBOLS = new Set(['DAI', 'GHO', 'EURC', 'FRAX', 'LUSD']);

// The demo groups tokens by symbol, every variant in its group: wrapped,
// bridged and staked. Stable tokens come from the server's list, as the Earn
// tab's Stable Tokens filter; any USD token counts too
export function getLoanAssetType(
  symbol: string,
  stableSymbols: Set<string>,
): IEarnDesktopLoanAssetType {
  const upper = symbol.toUpperCase();
  if (
    stableSymbols.has(upper) ||
    STABLE_SYMBOLS.has(upper) ||
    upper.includes('USD')
  ) {
    return 'stable';
  }
  if (upper.includes('BTC')) {
    return 'btc';
  }
  if (upper.includes('ETH')) {
    return 'eth';
  }
  if (upper.endsWith('SOL')) {
    return 'sol';
  }
  return 'other';
}

export type IEarnDesktopLoanPairToken = {
  symbol: string;
  logoURI: string;
  reserveAddress: string;
  /** Only local pairs need a per-token category. The directory returns facets. */
  type?: IEarnDesktopLoanAssetType;
  /** Supply APY for the collateral, borrow APY for the loan, in % */
  apy: number;
};

export type IEarnDesktopLoanPair = {
  key: string;
  /** Public pair ids identify rows, while the router matches live reserves. */
  routeKey?: string;
  market: IBorrowMarketItem;
  marketLabel: string;
  collateral: IEarnDesktopLoanPairToken;
  borrow: IEarnDesktopLoanPairToken;
  /** At the assumed loan, in %; see getLoanNetApy */
  netApy: number;
};

/**
 * The loan every pair's Net APY assumes: half of what the collateral is worth.
 * One loan size for every row, so the rows compare the same loan
 */
export const EARN_DESKTOP_LOAN_LTV = 0.5;

/**
 * What the collateral earns less what the loan costs, a year, over what the
 * position is worth after the loan: (S - B x LTV) / (1 - LTV), as Aave's app
 * works out a position's Net APY. The Borrow page's Net APY comes from the
 * server, whose formula the client doesn't see
 */
export function getLoanNetApy({
  supplyApy,
  borrowApy,
  ltv = EARN_DESKTOP_LOAN_LTV,
}: {
  supplyApy: number;
  borrowApy: number;
  ltv?: number;
}) {
  return (supplyApy - borrowApy * ltv) / (1 - ltv);
}

/** A token's breadcrumb on its pages: its row on the home opens */
export type IEarnDesktopOpenRequest = { symbol: string; at: number };

// Aave writes the liquidation LTV as a percent, Kamino as a fraction
export const toLtvFraction = (value?: string) => {
  const ltv = toNumber(value);
  return ltv > 1 ? ltv / 100 : ltv;
};

// A network's own coin and its wrapped form (and BTC and WBTC): one asset at
// one price, so one amount. Other "W" tokens are not on this list on purpose:
// wstETH, weETH and the like are shares worth more than the token they wrap
const ONE_TO_ONE_WRAPPED = new Map([
  ['WETH', 'ETH'],
  ['WBTC', 'BTC'],
  ['WSOL', 'SOL'],
  ['WBNB', 'BNB'],
  ['WAVAX', 'AVAX'],
  ['WMATIC', 'MATIC'],
  ['WPOL', 'POL'],
  ['WXDAI', 'XDAI'],
  ['WMNT', 'MNT'],
  ['WS', 'S'],
  ['WFTM', 'FTM'],
  ['WMETIS', 'METIS'],
]);

const toLoanAssetSymbol = (symbol: string) => {
  const upper = symbol.toUpperCase();
  return ONE_TO_ONE_WRAPPED.get(upper) ?? upper;
};

// ETH and WETH, BTC and WBTC: one asset, so never a pair
export const isSameLoanAsset = (a: string, b: string) =>
  toLoanAssetSymbol(a) === toLoanAssetSymbol(b);

// Aave lists ETH beside WETH, one reserve twice; the wallet holds ETH, so it
// stands for both
export const dropWrappedTwins = <
  T extends { token: { symbol: string }; reserveAddress?: string },
>(
  assets: T[],
  selectedReserve?: string,
  networkId?: string,
) => {
  const symbols = new Set(
    assets.map((asset) => asset.token.symbol.toUpperCase()),
  );
  return assets.filter((asset) => {
    if (
      networkId &&
      selectedReserve &&
      asset.reserveAddress &&
      normalizeTaskAccountAddress(networkId, asset.reserveAddress) ===
        selectedReserve
    )
      return true;
    const unwrapped = ONE_TO_ONE_WRAPPED.get(asset.token.symbol.toUpperCase());
    return !(unwrapped && symbols.has(unwrapped));
  });
};

/** Each token the wallet holds, as `networkId|SYMBOL` */
export function collectWalletTokenKeys(
  groups: IEarnDesktopWalletNetworkGroup[],
): Set<string> {
  const keys = new Set<string>();
  groups.forEach(({ networkId, tokens, map }) => {
    tokens.forEach((token) => {
      const fiat = map[token.$key];
      if (!fiat || token.defiMarked || fiat.sharedBalanceExcludedFromTotal) {
        return;
      }
      if (new BigNumber(fiat.balanceParsed).gt(0)) {
        keys.add(`${networkId}|${token.symbol.toUpperCase()}`);
      }
    });
  });
  return keys;
}

export type IEarnDesktopLoanSort = 'net' | 'supply' | 'borrow';

/** Each rate's better end first: the most earned, the cheapest loan */
export const LOAN_SORT_BEST_FIRST: Record<
  IEarnDesktopLoanSort,
  'asc' | 'desc'
> = {
  net: 'desc',
  supply: 'desc',
  borrow: 'asc',
};

// Ties keep the better Net APY first, then the pair's name
export function sortLoanPairs(
  pairs: IEarnDesktopLoanPair[],
  sort: IEarnDesktopLoanSort,
  direction: 'asc' | 'desc' = LOAN_SORT_BEST_FIRST[sort],
): IEarnDesktopLoanPair[] {
  const value = (pair: IEarnDesktopLoanPair) => {
    if (sort === 'supply') {
      return pair.collateral.apy;
    }
    if (sort === 'borrow') {
      return pair.borrow.apy;
    }
    return pair.netApy;
  };
  const sign = direction === 'asc' ? 1 : -1;
  return pairs.toSorted(
    (a, b) =>
      sign * (value(a) - value(b)) ||
      b.netApy - a.netApy ||
      (a.key < b.key ? -1 : 1),
  );
}

/**
 * The phone home's Loans section: the pairs the Loans list starts on (any
 * collateral, a stable token to borrow, the best net APY first), the first
 * few
 */
export function pickLoanPreviewPairs(
  pairs: IEarnDesktopLoanPair[],
  count: number,
): IEarnDesktopLoanPair[] {
  return sortLoanPairs(
    pairs.filter((pair) => pair.borrow.type === 'stable'),
    'net',
  ).slice(0, count);
}

// ---------- Lending supply as Earn offers ----------
// Production expects the backend to add Aave and Kamino supply to the Earn
// lists; this demo builds the rows from the Borrow data instead.

export type IEarnDesktopLendingOffer = {
  key: string;
  market: IBorrowMarketItem;
  marketLabel: string;
  /** Short table label. Keep marketLabel intact for transaction records. */
  displayLabel?: string;
  /** Under the label, the pair a Morpho market is for ("WETH / USDC 86%") */
  marketPair?: string;
  reserveAddress: string;
  symbol: string;
  logoURI: string;
  // The token's own name and contract, for the routers' selector
  tokenName?: string;
  tokenAddress?: string;
  apy: string;
  tvlText?: string;
  depositedFiatValue?: number;
};

export function collectLendingOffers({
  markets,
  supplied,
}: {
  markets: IEarnDesktopMarketReserves[];
  /** account-scoped supplied amounts, keyed by market key + reserve address */
  supplied?: Map<string, number>;
}): Map<string, IEarnDesktopLendingOffer[]> {
  const bySymbol = new Map<string, IEarnDesktopLendingOffer[]>();
  markets.forEach(({ market, reserves }) => {
    const marketKey = buildBorrowMarketKey(market);
    filterUnsupportedAaveNativeReserveAssets({
      assets: reserves?.supply?.assets,
      networkId: market.networkId,
      providerName: market.provider,
    }).forEach((asset) => {
      const symbolKey = asset.token.symbol.toLowerCase();
      const list = bySymbol.get(symbolKey) ?? [];
      list.push({
        key: `${marketKey}:${asset.reserveAddress}`,
        market,
        marketLabel: getBorrowMarketLabel(market),
        reserveAddress: asset.reserveAddress,
        symbol: asset.token.symbol,
        logoURI: asset.token.logoURI,
        tokenName: asset.token.name,
        tokenAddress: asset.token.address,
        apy: asset.apyDetail.apy,
        tvlText: asset.reserveSize?.text,
        depositedFiatValue: supplied?.get(
          `${marketKey}:${asset.reserveAddress.toLowerCase()}`,
        ),
      });
      bySymbol.set(symbolKey, list);
    });
  });
  return bySymbol;
}

// ---------- Earns on your holding ----------

// The protocols page's rule: the server category, else Pendle means fixed rate
export const isFixedRateProtocol = (item: IStakeProtocolListItem) => {
  const category = item.provider.category?.trim();
  if (category === 'fixedRate' || category === 'simpleEarn') {
    return category === 'fixedRate';
  }
  return earnUtils.isPendleProvider({ providerName: item.provider.name });
};

/** One account's tokens on one network */
export type IEarnDesktopWalletNetworkGroup = IEarnDesktopWalletTokenGroup & {
  accountId: string;
  networkId: string;
  payerLabel?: string;
};

export type IEarnDesktopHoldOffer = {
  catalogOffer?: IEarnCatalogOffer;
  catalogCurrency?: string;
  catalogAsset?: Pick<IEarnHolding, 'assetId' | 'category'>;
} & (
  | {
      kind: 'protocol';
      key: string;
      apr: number;
      isFixedRate: boolean;
      item: IStakeProtocolListItem;
    }
  | {
      kind: 'lending';
      key: string;
      apr: number;
      isFixedRate: false;
      offer: IEarnDesktopLendingOffer;
    }
);

export type IEarnDesktopHoldRow = {
  recommendation?: { item: IEarnHolding; currency: string };
  key: string;
  /** Last-known offers remain displayable when this symbol could not refresh. */
  offersUnavailable?: boolean;
  /** The token as the wallet lists it where it holds the most of it */
  token: IAccountToken;
  /** The balance added up over networks, in display units */
  amount: string;
  /** Its value in USD, the basis the token cache keeps; shown converted */
  fiatValueUsd: string;
  /** The networks the wallet holds it on, the most valuable first */
  networkIds: string[];
  asset: IEarnAvailableAsset;
  /**
   * What the token can earn on any network the wallet uses, the best rate
   * first: Earn bridges it from where it sits
   */
  offers: IEarnDesktopHoldOffer[];
};

// A protocol offer's key in the Earn window and the token rows: the provider
// as the protocol list writes it (a share link's lower case would not match)
// and the vault, empty for a provider without one
export function buildEarnStakeOfferKey({
  networkId,
  providerName,
  vault,
}: {
  networkId: string;
  providerName: string;
  vault?: string;
}): string {
  return `${networkId}-${providerName}-${vault ?? ''}`;
}

// What Earn offers for one token on one network, the best rate first: the
// protocol list's offers there (redeem-only and zero-rate ones left out) and
// the lending markets' supply the list doesn't already offer
export function collectNetworkOffers({
  networkId,
  protocols,
  lendingOffers,
}: {
  networkId: string;
  protocols: IStakeProtocolListItem[];
  lendingOffers: IEarnDesktopLendingOffer[];
}): IEarnDesktopHoldOffer[] {
  const protocolOffers = protocols
    .filter(
      (item) =>
        item.network.networkId === networkId && isEarnDepositOffer(item),
    )
    .map((item) => ({
      kind: 'protocol' as const,
      key: buildEarnStakeOfferKey({
        networkId,
        providerName: item.provider.name,
        vault: item.provider.vault,
      }),
      apr: parseAprPercentValue(item.provider.aprWithoutFee),
      isFixedRate: isFixedRateProtocol(item),
      item,
    }));
  // A market the protocol list already offers must not count twice; an
  // entry left out above doesn't hide it
  const listed = new Set(
    protocolOffers.map((offer) =>
      (
        normalizeToEarnProvider(offer.item.provider.name) ??
        offer.item.provider.name
      ).toLowerCase(),
    ),
  );
  const lendingRows = lendingOffers
    .filter(
      (offer) =>
        offer.market.networkId === networkId &&
        !listed.has(offer.market.provider.toLowerCase()),
    )
    .map((offer) => ({
      kind: 'lending' as const,
      key: offer.key,
      apr: parseAprPercentValue(offer.apy),
      isFixedRate: false as const,
      offer,
    }))
    .filter((offer) => offer.apr > 0);
  return [...protocolOffers, ...lendingRows].toSorted((a, b) => b.apr - a.apr);
}

const getHoldOfferNetworkId = (offer: IEarnDesktopHoldOffer) =>
  offer.kind === 'protocol'
    ? offer.item.network.networkId
    : offer.offer.market.networkId;
const getHoldOfferProvider = (offer: IEarnDesktopHoldOffer) =>
  offer.kind === 'protocol'
    ? offer.item.provider.name
    : offer.offer.market.provider;

// What Earn offers for one token on every network, the best rate first: each
// network's offers as collectNetworkOffers counts them there. With networks
// given, the offers on those alone
export function collectTokenOffers({
  protocols,
  lendingOffers,
  networkIds,
}: {
  protocols: IStakeProtocolListItem[];
  lendingOffers: IEarnDesktopLendingOffer[];
  networkIds?: Set<string>;
}): IEarnDesktopHoldOffer[] {
  const offerNetworkIds = new Set([
    ...protocols.map((item) => item.network.networkId),
    ...lendingOffers.map((offer) => offer.market.networkId),
  ]);
  return Array.from(offerNetworkIds)
    .filter((networkId) => !networkIds || networkIds.has(networkId))
    .flatMap((networkId) =>
      collectNetworkOffers({ networkId, protocols, lendingOffers }),
    )
    .toSorted((a, b) => b.apr - a.apr);
}

type IHeldToken = {
  token: IAccountToken;
  amount: BigNumber;
  fiatValueUsd: BigNumber;
  /** What it is worth on each network it sits on */
  byNetwork: Map<string, BigNumber>;
  /** What it is worth on the network the token above is listed on */
  tokenValueUsd: BigNumber;
};

/**
 * What a token must be worth on one network, in USD, to come into Earns on
 * your holding (user, 11-10). Smaller balances on several networks don't add
 * up to an entry: a deposit starts from one network
 */
export const EARN_HOLD_MIN_NETWORK_VALUE_USD = 10;

// Each token the wallet holds, one row over every network it sits on (since
// 11-05), with what Earn offers for it on any network the wallet can take it
// to: Earn bridges it there. The most valuable first. A token Earn offers
// nowhere is left out, and so is one worth less than the minimum on every
// network it sits on; one that comes in still counts its balance everywhere
export function buildHoldRows({
  groups,
  assets,
  protocolsBySymbol,
  failedProtocolSymbols,
  lendingOffers,
  retainedLendingOffers,
  accountNetworkIds,
}: {
  groups: IEarnDesktopWalletNetworkGroup[];
  assets: IEarnAvailableAsset[];
  /** The protocol lists, keyed by lowercased symbol */
  protocolsBySymbol: Map<string, IStakeProtocolListItem[]>;
  failedProtocolSymbols?: string[];
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
  retainedLendingOffers?: Map<string, IEarnDesktopLendingOffer[]>;
  /**
   * The networks the wallet has an account on, as All Networks lists them:
   * an offer elsewhere is one it can't deposit in. Unset, every network
   */
  accountNetworkIds?: string[];
}): IEarnDesktopHoldRow[] {
  const failed = new Set(
    failedProtocolSymbols?.map((symbol) => symbol.toLowerCase()),
  );
  const assetBySymbol = new Map<string, IEarnAvailableAsset>();
  assets.forEach((asset) => {
    const key = asset.symbol.toLowerCase();
    if (!assetBySymbol.has(key)) {
      assetBySymbol.set(key, asset);
    }
  });
  const held = new Map<string, IHeldToken>();
  groups.forEach(({ networkId, tokens, map }) => {
    tokens.forEach((token) => {
      const fiat = map[token.$key];
      // Risk tokens never come in; DeFi-marked tokens are positions, not
      // idle balance; a shared-balance twin is the same balance read twice
      if (!fiat || token.defiMarked || fiat.sharedBalanceExcludedFromTotal) {
        return;
      }
      const symbolKey = token.symbol.toLowerCase();
      if (!assetBySymbol.has(symbolKey)) {
        return;
      }
      const amount = new BigNumber(
        tokenRebaseUtils.applyBalanceMultiplier({
          amount: fiat.balanceParsed,
          balanceMultiplier: fiat.balanceMultiplier ?? token.balanceMultiplier,
        }),
      );
      if (!amount.isFinite() || amount.lte(0)) {
        return;
      }
      // A value in another basis than USD counts as none rather than being
      // added to dollars
      const fiatValue = new BigNumber(fiat.fiatValue);
      const value =
        fiatValue.isFinite() &&
        (fiat.currency ?? USD_CURRENCY_ID) === USD_CURRENCY_ID
          ? fiatValue
          : new BigNumber(0);
      const kept = held.get(symbolKey);
      if (!kept) {
        held.set(symbolKey, {
          token,
          amount,
          fiatValueUsd: value,
          byNetwork: new Map([[networkId, value]]),
          tokenValueUsd: value,
        });
        return;
      }
      kept.amount = kept.amount.plus(amount);
      kept.fiatValueUsd = kept.fiatValueUsd.plus(value);
      kept.byNetwork.set(
        networkId,
        (kept.byNetwork.get(networkId) ?? new BigNumber(0)).plus(value),
      );
      if (value.gt(kept.tokenValueUsd)) {
        kept.token = token;
        kept.tokenValueUsd = value;
      }
    });
  });
  const usable = accountNetworkIds ? new Set(accountNetworkIds) : undefined;
  const rows: IEarnDesktopHoldRow[] = [];
  held.forEach((item, symbolKey) => {
    const hasEnoughOnOneNetwork = Array.from(item.byNetwork.values()).some(
      (value) => value.gte(EARN_HOLD_MIN_NETWORK_VALUE_USD),
    );
    if (!hasEnoughOnOneNetwork) {
      return;
    }
    const asset = assetBySymbol.get(symbolKey);
    const symbolLending = lendingOffers.get(symbolKey) ?? [];
    const protocols = protocolsBySymbol.get(symbolKey) ?? [];
    const protocolFailed = failed.has(symbolKey);
    // A current lending rate can still open its own offer when staking fails.
    let offers = collectTokenOffers({
      protocols: protocolFailed ? [] : protocols,
      lendingOffers: symbolLending,
      networkIds: usable,
    });
    const offersUnavailable = !offers.length;
    if (
      offersUnavailable &&
      (protocolFailed || retainedLendingOffers?.has(symbolKey))
    ) {
      // A row with only previous rates can still show the wallet balance.
      offers = collectTokenOffers({
        protocols: protocolFailed ? protocols : [],
        lendingOffers: retainedLendingOffers?.get(symbolKey) ?? [],
        networkIds: usable,
      });
    }
    if (!asset || !offers.length) {
      return;
    }
    const networkIds = Array.from(item.byNetwork)
      .toSorted((a, b) => b[1].comparedTo(a[1]) ?? 0)
      .map(([networkId]) => networkId);
    // Two offers paying the same: the one on a network the wallet holds the
    // token on needs no bridge, so it leads
    const heldRank = (offer: IEarnDesktopHoldOffer) => {
      const rank = networkIds.indexOf(getHoldOfferNetworkId(offer));
      return rank === -1 ? networkIds.length : rank;
    };
    // What the token pays for from where it is held leads, the rest after it;
    // a token that pays for none of its offers has no row (OK-68935)
    const payable = new Set(
      offers.filter((offer) =>
        canEarnHoldingPayFor(
          {
            networkId: getHoldOfferNetworkId(offer),
            provider: getHoldOfferProvider(offer),
          },
          networkIds,
        ),
      ),
    );
    if (!payable.size) {
      return;
    }
    rows.push({
      key: symbolKey,
      ...(offersUnavailable && { offersUnavailable }),
      token: item.token,
      amount: item.amount.toFixed(),
      fiatValueUsd: item.fiatValueUsd.toFixed(),
      networkIds,
      asset,
      offers: offers.toSorted(
        (a, b) =>
          Number(payable.has(b)) - Number(payable.has(a)) ||
          b.apr - a.apr ||
          heldRank(a) - heldRank(b),
      ),
    });
  });
  return rows.toSorted(
    (a, b) => Number(b.fiatValueUsd) - Number(a.fiatValueUsd),
  );
}

export function getHoldRowImageUri(row: IEarnDesktopHoldRow) {
  // An aggregate holding can change its largest network as balances arrive.
  const walletLogo = row.token.logoURI;
  const catalogLogo = row.asset.logoURI;
  return catalogLogo || walletLogo;
}

/**
 * Where a held token's Earn opens: on the offer whose rate the row shows,
 * its network and protocol, with the token's offers on every network listed
 */
export function getHoldRowTarget(row: IEarnDesktopHoldRow): {
  networkId: string;
  provider: string;
  offerKey?: string;
} {
  const best = row.recommendation
    ? row.offers.find(
        (offer) => offer.key === row.recommendation?.item.preferredOfferId,
      )
    : row.offers[0];
  if (!best) {
    return { networkId: row.networkIds[0] ?? '', provider: '' };
  }
  return {
    networkId: getHoldOfferNetworkId(best),
    provider: getHoldOfferProvider(best),
    offerKey: best.key,
  };
}

// ---------- Offer cards ----------

export type IEarnHomeOfferSlot = 'skeleton' | 'holdings' | 'offers' | 'none';

/**
 * What stands under the home's hero: the wallet's tokens that can earn
 * (D100), or for an account with no positions the offer cards (D120). An
 * account with positions and no holding to earn on gets neither
 */
export function pickHomeOfferSlot({
  isLoading,
  holdRowCount,
  hasPositions,
}: {
  isLoading: boolean;
  holdRowCount: number;
  hasPositions: boolean;
}): IEarnHomeOfferSlot {
  if (isLoading) {
    return 'skeleton';
  }
  if (holdRowCount > 0) {
    return 'holdings';
  }
  return hasPositions ? 'none' : 'offers';
}

/** A listed token on one network, with what Earn offers for it there */
export type IEarnDesktopOfferRow = {
  key: string;
  asset: IEarnAvailableAsset;
  networkId: string;
  /** The best rate first */
  offers: IEarnDesktopHoldOffer[];
  /** USD in the protocol list's offers there */
  tvl: number;
};

// TVL the way the Protocols page totals it
const getProtocolTvl = (item: IStakeProtocolListItem) =>
  parseFormattedLiquidityValue(
    item.provider.totalFiatValue || item.provider.tvl || item.tvl?.text,
  );

// The offer cards' rows: a listed token once per network it earns on, with
// the offers of the card's kind there. Withdraw-only protocols take no
// deposits, so they count for neither the rate nor the TVL. The TVL is the
// protocol list's alone: a lending market's reserve holds collateral too, and
// ETH and WETH share one
export function buildOfferRows({
  assets,
  protocolsBySymbol,
  lendingOffers,
  isFixedRate,
}: {
  assets: IEarnAvailableAsset[];
  /** Every protocol row, keyed by lowercased symbol */
  protocolsBySymbol: Map<string, IStakeProtocolListItem[]>;
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
  /** Fixed Income's rows keep the fixed-rate offers, the others the rest */
  isFixedRate: boolean;
}): IEarnDesktopOfferRow[] {
  const rows = new Map<string, IEarnDesktopOfferRow>();
  assets.forEach((asset) => {
    const symbolKey = asset.symbol.toLowerCase();
    const protocols = (protocolsBySymbol.get(symbolKey) ?? []).filter(
      (item) => item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly,
    );
    asset.protocols.forEach(({ networkId }) => {
      const key = `${symbolKey}|${networkId}`;
      if (rows.has(key)) {
        return;
      }
      const offers = collectNetworkOffers({
        networkId,
        protocols,
        lendingOffers: isFixedRate ? [] : (lendingOffers.get(symbolKey) ?? []),
      }).filter((offer) => offer.isFixedRate === isFixedRate);
      if (!offers.length) {
        return;
      }
      rows.set(key, {
        key,
        asset,
        networkId,
        offers,
        tvl: offers.reduce(
          (sum, offer) =>
            offer.kind === 'protocol' ? sum + getProtocolTvl(offer.item) : sum,
          0,
        ),
      });
    });
  });
  return Array.from(rows.values());
}

// ---------- Earn table: an open token ----------

/** One offer in an open token's list */
export type IEarnDesktopTokenOffer = { catalogOffer?: IEarnCatalogOffer } & (
  | {
      kind: 'protocol';
      key: string;
      apr: number;
      tvl: number;
      item: IStakeProtocolListItem;
    }
  | {
      kind: 'lending';
      key: string;
      apr: number;
      tvl: number;
      offer: IEarnDesktopLendingOffer;
    }
);

// What an open token lists: the ways in the Earn window offers for it (the
// protocols of its kind that take deposits and pay a rate, and the lending
// markets the protocol list doesn't already carry), so every row has the
// window behind its button. An option that takes nothing in, or pays nothing,
// is listed only where the account holds something in it: the token's
// deposited total still adds up, and its row opens the page it is taken out
// on. With networks picked in the filter, the offers on those alone
export function buildTokenOffers({
  protocols,
  protocolsUnavailable = false,
  lendingOffers,
  isFixedRate,
  networkIds,
  isHeld,
}: {
  protocols: IStakeProtocolListItem[];
  protocolsUnavailable?: boolean;
  lendingOffers: IEarnDesktopLendingOffer[];
  isFixedRate: boolean;
  /** The networks picked in the filter; none keeps every network */
  networkIds?: string[];
  /** The account holds something in the protocol's option */
  isHeld?: (item: IStakeProtocolListItem) => boolean;
}): IEarnDesktopTokenOffer[] {
  const isShown = (networkId: string) =>
    !networkIds?.length || networkIds.includes(networkId);
  const protocolRows = protocols
    .filter(
      (item) =>
        isFixedRateProtocol(item) === isFixedRate &&
        isShown(item.network.networkId) &&
        (isEarnDepositOffer(item) || Boolean(isHeld?.(item))),
    )
    .map((item) => ({
      kind: 'protocol' as const,
      key: buildEarnStakeOfferKey({
        networkId: item.network.networkId,
        providerName: item.provider.name,
        vault: item.provider.vault,
      }),
      apr: parseAprPercentValue(item.provider.aprWithoutFee),
      tvl: getProtocolTvl(item),
      item,
    }));
  // Only an option available in the Earn window can replace a lending row.
  const listed = new Set(
    protocols
      .filter(
        (item) =>
          !protocolsUnavailable &&
          item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly &&
          item.aprInfo?.button?.type !== 'redeem' &&
          parseAprPercentValue(item.provider.aprWithoutFee) > 0,
      )
      .map(
        (item) =>
          `${(normalizeToEarnProvider(item.provider.name) ?? item.provider.name).toLowerCase()}:${item.network.networkId}`,
      ),
  );
  const lendingRows = isFixedRate
    ? []
    : lendingOffers
        .filter(
          (offer) =>
            isShown(offer.market.networkId) &&
            !listed.has(
              `${offer.market.provider.toLowerCase()}:${offer.market.networkId}`,
            ),
        )
        .map((offer) => ({
          kind: 'lending' as const,
          key: offer.key,
          apr: parseAprPercentValue(offer.apy),
          tvl: parseFormattedLiquidityValue(offer.tvlText),
          offer,
        }))
        // As the window counts a market: one that pays nothing is no way in
        .filter(
          (row) => row.apr > 0 || (row.offer.depositedFiatValue ?? 0) > 0,
        );
  return [...protocolRows, ...lendingRows];
}

/**
 * A token row's rate, where a lending market it lists pays outside what the
 * server states for the token's own protocols (DAI read 0.00% over an Aave
 * row paying 2.31%): the row's figure covers every offer under it. Within
 * what the server states, its own wording and color stay
 */
export function widenAssetAprWithLending<
  T extends Pick<
    IEarnAvailableAsset,
    'aprWithoutFee' | 'aprInfo' | 'minAprInfo' | 'maxAprInfo' | 'rewardUnit'
  >,
>(asset: T, lendingOffers: IEarnDesktopLendingOffer[]): T {
  const lendingRates = lendingOffers
    .map((offer) => parseAprPercentValue(offer.apy))
    .filter((rate) => rate > 0);
  if (!lendingRates.length) return asset;
  const serverMax = getAssetSortApr(asset);
  const statedMin = parseAprPercentValue(asset.minAprInfo?.normal?.text);
  const hasRange = Boolean(
    asset.minAprInfo?.normal?.text && asset.maxAprInfo?.normal?.text,
  );
  const lendingMax = Math.max(...lendingRates);
  const lendingMin = Math.min(...lendingRates);
  const isOverMax = lendingMax > serverMax;
  const isUnderMin = hasRange && statedMin > 0 && lendingMin < statedMin;
  if (!isOverMax && !isUnderMin) return asset;
  // A protocol that pays nothing is no end of the range
  const ownRates = [hasRange ? statedMin : serverMax, serverMax].filter(
    (rate) => rate > 0,
  );
  const min = Math.min(...ownRates, lendingMin);
  const max = Math.max(...ownRates, lendingMax);
  const text = (rate: number) => `${new BigNumber(rate).toFixed(2)}%`;
  return {
    ...asset,
    aprWithoutFee: text(max),
    minAprInfo: undefined,
    maxAprInfo: undefined,
    aprInfo: {
      normal: { text: min === max ? text(max) : `${text(min)} - ${text(max)}` },
    },
  };
}

/** A token's row while networks are picked in the filter */
type IEarnRateColor = NonNullable<
  NonNullable<IEarnAvailableAsset['aprInfo']>['normal']
>['color'];

export type IEarnDesktopNetworkView = {
  /** The networks of its offers among the picked ones */
  networkIds: string[];
  /** Its lowest and highest rate there; none when nothing there pays */
  aprRange?: { min: number; max: number };
  /** The color an offer there gives its own rate (a bonus's green) */
  aprColor?: IEarnRateColor;
  /** Its badges an offer there carries, and those no offer carries */
  badges?: IEarnAvailableAssetBadge[];
};

// A token's row with networks picked: the networks and rates of its offers
// on those alone, counted as the offer cards count them (withdraw-only,
// redeem-only and zero-rate offers left out). Without such an offer there,
// the picked networks the token is listed on still show, so the row says
// why it's in the list
export function buildNetworkView({
  protocols,
  lendingOffers,
  isFixedRate,
  rowNetworkIds,
  pickedNetworkIds,
  badges,
}: {
  protocols: IStakeProtocolListItem[];
  lendingOffers: IEarnDesktopLendingOffer[];
  isFixedRate: boolean;
  /** Every network the row is listed on */
  rowNetworkIds: string[];
  pickedNetworkIds: string[];
  /** The token's own badges */
  badges?: IEarnAvailableAssetBadge[];
}): IEarnDesktopNetworkView {
  const open = protocols.filter(
    (item) => item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly,
  );
  const offers = pickedNetworkIds.flatMap((networkId) =>
    collectNetworkOffers({
      networkId,
      protocols: open,
      lendingOffers: isFixedRate ? [] : lendingOffers,
    }).filter((offer) => offer.isFixedRate === isFixedRate),
  );
  const offerNetworkIds = new Set(
    offers.map((offer) =>
      offer.kind === 'protocol'
        ? offer.item.network.networkId
        : offer.offer.market.networkId,
    ),
  );
  // A badge an offer carries (Spark's Bonus) is that offer's: it stays only
  // with an offer here carrying it. One no offer carries is the token's own
  const badgeIdentity = (badge: IEarnAvailableAssetBadge) =>
    badge.tagKey ? `key:${badge.tagKey}` : `label:${badge.tag}`;
  const offerTags = new Set(
    protocols.flatMap((item) => item.provider.badges?.map(badgeIdentity) ?? []),
  );
  const tagsHere = new Set(
    offers.flatMap((offer) =>
      offer.kind === 'protocol'
        ? (offer.item.provider.badges?.map(badgeIdentity) ?? [])
        : [],
    ),
  );
  const shownBadges = badges?.filter(
    (badge) =>
      !offerTags.has(badgeIdentity(badge)) ||
      tagsHere.has(badgeIdentity(badge)),
  );
  // In the row's own order, then any network only the offers name
  const ordered = Array.from(
    new Set([...rowNetworkIds, ...offerNetworkIds]),
  ).filter((networkId) => offerNetworkIds.has(networkId));
  if (!offers.length) {
    return {
      networkIds: rowNetworkIds.filter((networkId) =>
        pickedNetworkIds.includes(networkId),
      ),
      ...(shownBadges ? { badges: shownBadges } : undefined),
    };
  }
  const rates = offers.map((offer) => offer.apr);
  // The token's own rate color comes from any of its offers (Spark's bonus
  // green); here it comes from the offers here only, as their rows show it
  const aprColor = offers
    .map((offer) =>
      offer.kind === 'protocol' ? offer.item.aprInfo?.normal?.color : undefined,
    )
    .find(Boolean);
  return {
    networkIds: ordered,
    aprRange: { min: Math.min(...rates), max: Math.max(...rates) },
    ...(aprColor ? { aprColor } : undefined),
    ...(shownBadges ? { badges: shownBadges } : undefined),
  };
}

// ---------- The phone home's Earn tab ----------

/** The phone home's Earn tab categories: every token, a kind, Fixed Income */
export type IEarnHomeListCategory =
  | 'all'
  | IEarnDesktopLoanAssetType
  | 'fixedIncome';

/** The sort sheet's rows (P473): Default, then by rate either way */
export type IEarnHomeListSort = 'default' | 'aprDesc' | 'aprAsc';

/** A token row of the phone home's Earn tab */
export type IEarnHomeListRow = {
  key: string;
  asset: IEarnAvailableAsset;
  isFixedRate: boolean;
  /** Every network the token is offered on, which the network filter matches */
  networkIds: string[];
  /** What the account holds in the token, in Earn and supplied to a market */
  depositedFiatValue: number;
  tvl: number;
};

/**
 * What the account has deposited in each token, by lowercased symbol: its
 * portfolio principal plus what it supplies to a lending market, as the wide
 * Earn table counts it
 */
export function sumEarnHomeDeposits({
  deposits,
  lendingOffers,
}: {
  deposits: IEarnDesktopPortfolioDeposits;
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
}): Map<string, number> {
  const bySymbol = new Map(deposits.byToken);
  lendingOffers.forEach((offers) =>
    offers.forEach((offer) => {
      if (offer.depositedFiatValue) {
        const key = offer.symbol.toLowerCase();
        bySymbol.set(key, (bySymbol.get(key) ?? 0) + offer.depositedFiatValue);
      }
    }),
  );
  return bySymbol;
}

/**
 * The Earn tab's rows in the catalog's order: the flexible tokens, then the
 * fixed-rate ones, each on every network a protocol or a lending market
 * offers it
 */
export function buildEarnHomeListRows({
  trendingAssets,
  fixedRateAssets,
  depositedBySymbol,
  lendingOffers,
  symbolTvl,
}: {
  trendingAssets: IEarnAvailableAsset[];
  fixedRateAssets: IEarnAvailableAsset[];
  /** By lowercased symbol (sumEarnHomeDeposits) */
  depositedBySymbol: Map<string, number>;
  lendingOffers: Map<string, IEarnDesktopLendingOffer[]>;
  /** The protocol list's TVL, by lowercased symbol */
  symbolTvl: Map<string, number>;
}): IEarnHomeListRow[] {
  const build = (
    asset: IEarnAvailableAsset,
    isFixedRate: boolean,
  ): IEarnHomeListRow => {
    const symbolKey = asset.symbol.toLowerCase();
    const lendingNetworkIds = isFixedRate
      ? []
      : (lendingOffers.get(symbolKey) ?? []).map(
          (offer) => offer.market.networkId,
        );
    return {
      key: `${isFixedRate ? 'fixed' : 'earn'}:${asset.symbol}`,
      asset,
      isFixedRate,
      networkIds: Array.from(
        new Set([
          ...asset.protocols.map((item) => item.networkId),
          ...lendingNetworkIds,
        ]),
      ),
      depositedFiatValue: depositedBySymbol.get(symbolKey) ?? 0,
      tvl: symbolTvl.get(symbolKey) ?? 0,
    };
  };
  return [
    ...trendingAssets.map((asset) => build(asset, false)),
    ...fixedRateAssets.map((asset) => build(asset, true)),
  ];
}

/**
 * The categories the rows have tokens of, in the given order (the pickers'
 * EARN_ASSET_CLASS_ORDER), after All; Fixed Income last where it has rows
 */
export function getEarnHomeListCategories({
  rows,
  classOf,
  order,
}: {
  rows: IEarnHomeListRow[];
  classOf: (symbol: string) => IEarnDesktopLoanAssetType;
  order: readonly IEarnDesktopLoanAssetType[];
}): IEarnHomeListCategory[] {
  const present = new Set(
    rows
      .filter((row) => !row.isFixedRate)
      .map((row) => classOf(row.asset.symbol)),
  );
  return [
    'all',
    ...order.filter((type) => present.has(type)),
    ...(rows.some((row) => row.isFixedRate) ? (['fixedIncome'] as const) : []),
  ];
}

/** Whether a row belongs to a category: Fixed Income keeps the fixed-rate rows */
export function isEarnHomeListRowInCategory({
  row,
  category,
  classOf,
}: {
  row: IEarnHomeListRow;
  category: IEarnHomeListCategory;
  classOf: (symbol: string) => IEarnDesktopLoanAssetType;
}): boolean {
  if (category === 'all') {
    return true;
  }
  if (category === 'fixedIncome') {
    return row.isFixedRate;
  }
  return !row.isFixedRate && classOf(row.asset.symbol) === category;
}

/** How many rows each network has, for the network filter's counts */
export function countEarnHomeListNetworks(
  rows: IEarnHomeListRow[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  rows.forEach((row) =>
    row.networkIds.forEach((networkId) => {
      counts[networkId] = (counts[networkId] ?? 0) + 1;
    }),
  );
  return counts;
}

/**
 * The rows the network filter (P472) and the search (P474) keep: a row on a
 * picked network, whose symbol or name holds the words typed
 */
export function filterEarnHomeListRows<T extends IEarnHomeListRow>(
  rows: T[],
  {
    networkIds,
    keyword,
  }: {
    /** The networks picked; none keeps every network */
    networkIds?: string[];
    keyword?: string;
  },
): T[] {
  const picked = new Set(networkIds ?? []);
  const words = keyword?.trim().toLowerCase() ?? '';
  return rows.filter(
    (row) =>
      (!picked.size ||
        row.networkIds.some((networkId) => picked.has(networkId))) &&
      (!words ||
        earnUtils.matchesSymbolKeyword(row.asset, words) ||
        Boolean(row.asset.name?.toLowerCase().includes(words))),
  );
}

/**
 * The sort sheet's order (P473, HOME-18). Default: the rows with a position
 * first, the biggest first, then the catalog's own order. By rate: the rate
 * the row shows, highest or lowest first, the larger TVL first between
 * equal rates
 */
export function sortEarnHomeListRows<T extends IEarnHomeListRow>(
  rows: T[],
  sort: IEarnHomeListSort,
  getApr: (row: T) => number = (row) => getAssetSortApr(row.asset),
): T[] {
  if (sort === 'default') {
    return sortEarnRowsByDefault(rows);
  }
  const sign = sort === 'aprDesc' ? -1 : 1;
  return rows.toSorted(
    (a, b) => sign * (getApr(a) - getApr(b)) || b.tvl - a.tvl,
  );
}

/**
 * Where a row of the phone home's Earn tab opens the Earn panel (P476): on
 * its best offer of the row's kind (Fixed Income's buy offers for a fixed
 * row), on the picked network when one is. Without the offers read yet there
 * is no offer, and the panel picks the best rate itself
 */
export function getEarnHomeListRowTarget({
  row,
  protocols,
  lendingOffers,
  pickedNetworkIds,
}: {
  row: Pick<IEarnHomeListRow, 'isFixedRate' | 'networkIds'>;
  /** The protocol list's offers for the token */
  protocols: IStakeProtocolListItem[];
  lendingOffers: IEarnDesktopLendingOffer[];
  pickedNetworkIds?: string[];
}): { networkId: string; offerKey?: string } {
  const picked = pickedNetworkIds?.length
    ? new Set(pickedNetworkIds)
    : undefined;
  const [best] = collectTokenOffers({
    protocols: protocols.filter(
      (item) => item.provider.group !== EStakeProtocolGroupEnum.WithdrawOnly,
    ),
    lendingOffers: row.isFixedRate ? [] : lendingOffers,
    networkIds: picked,
  }).filter((offer) => offer.isFixedRate === row.isFixedRate);
  if (best) {
    return { networkId: getHoldOfferNetworkId(best), offerKey: best.key };
  }
  return {
    networkId:
      row.networkIds.find((networkId) => !picked || picked.has(networkId)) ??
      row.networkIds[0] ??
      '',
  };
}

/**
 * Trending tokens for an account with nothing to earn on (P467), on the phone
 * and the wide home alike: of the rows (buildOfferRows, each listed token once
 * per network it earns on), the most deposited first
 */
export function pickEarnHomeTrendingRows({
  rows,
  count,
  findPinnedKey,
}: {
  rows: IEarnDesktopOfferRow[];
  count: number;
  /**
   * Finds the row the list must show, the guide's USDC (D120, P456): when
   * the most deposited leave it out, it takes the last place
   */
  findPinnedKey?: (rows: IEarnDesktopOfferRow[]) => string | undefined;
}): IEarnDesktopOfferRow[] {
  const byTvl = rows.toSorted((a, b) => b.tvl - a.tvl);
  const top = byTvl.slice(0, count);
  if (!findPinnedKey || !count || findPinnedKey(top)) return top;
  const pinnedKey = findPinnedKey(byTvl);
  const pinned = pinnedKey
    ? byTvl.find((row) => row.key === pinnedKey)
    : undefined;
  return pinned ? [...top.slice(0, count - 1), pinned] : top;
}

/** What the Earn tab shows where its rows go (P477, P192, P475) */
export type IEarnHomeListState =
  | 'loading'
  | 'failed'
  | 'noMatch'
  | 'empty'
  | 'rows';

/**
 * The Earn tab's rows or the state in their place: rows whenever any are
 * kept; a failed read (the catalog, or the stable list a kind needs) once
 * nothing is; the skeleton while the catalog or that list is coming; a
 * search's miss; an empty filter. A catalog that answered with no token at
 * all is a failed read too: the phone app reads a failed list as an empty one
 */
export function getEarnHomeListState({
  catalogState,
  isClassifying,
  hasClassificationError,
  catalogRowCount,
  rowCount,
  keyword,
}: {
  catalogState: 'loading' | 'unavailable' | 'ready';
  /** A kind's rows wait on the stable list */
  isClassifying: boolean;
  hasClassificationError: boolean;
  /** Every row the catalog gave, before the filters */
  catalogRowCount: number;
  /** The rows the category, the network and the search keep */
  rowCount: number;
  keyword: string;
}): IEarnHomeListState {
  if (rowCount > 0) {
    return 'rows';
  }
  if (catalogState === 'unavailable' || hasClassificationError) {
    return 'failed';
  }
  if (catalogState === 'loading' || isClassifying) {
    return 'loading';
  }
  if (!catalogRowCount) {
    return 'failed';
  }
  return keyword.trim() ? 'noMatch' : 'empty';
}
