import BigNumber from 'bignumber.js';

import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { IServerNetwork } from '@onekeyhq/shared/types';
import type {
  IEarnLoanPairs,
  IEarnLoanPairsParams,
} from '@onekeyhq/shared/types/earn/loanPairs';

import {
  getBorrowMarketLabel,
  getMarketOfferLabels,
} from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { filterUnsupportedAaveNativeReserveAssets } from '../../../Borrow/components/borrowNativeReserve.utils';
import { isBorrowAssetVisible } from '../../../Borrow/components/collateralControls.utils';
import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';
import {
  LEAD_LOAN_NETWORK_ID,
  LEAD_LOAN_SUPPLY_TOKEN_ID,
  isLeadLoanMarket,
  isLeadLoanPair,
} from '../../utils/loanLeadMarket';

import {
  EARN_DESKTOP_LOAN_LTV,
  dropWrappedTwins,
  getLoanAssetType,
  getLoanNetApy,
  isSameLoanAsset,
  toLtvFraction,
} from './earnDesktopHome.utils';

import type {
  IEarnDesktopLoanPair,
  IEarnDesktopLoanPairToken,
  IEarnDesktopMarketReserves,
  IEarnDesktopWalletNetworkGroup,
} from './earnDesktopHome.utils';

// The data has the liquidation LTV, not the Max LTV a market lends to, which
// sits a few points under it. A loan that keeps the health factor at 1.1
// stands for one the market takes
const MIN_HEALTH_FACTOR = 1.1;

const toNumber = (value?: string | number) => {
  const parsed = new BigNumber(value ?? 0);
  return parsed.isFinite() ? parsed.toNumber() : 0;
};

// A native token's reserve is '' on both sides; an EVM address in any case
const isSameReserve = (networkId: string, a: string, b: string) =>
  normalizeTaskAccountAddress(networkId, a) ===
  normalizeTaskAccountAddress(networkId, b);

/**
 * Every collateral of a market against every asset it lends, other than
 * itself, where the market takes the assumed loan: one row per collateral,
 * asset to borrow and market. Forms of one asset (WBTC and cbBTC) keep a row
 * each, even at the same rates, so every way to borrow shows and opens as
 * itself. A market that lists its loan pairs (B15) has only those whose Max
 * LTV takes the assumed loan, at the Net APY it sends
 */
export function buildLoanPairs({
  markets,
  stableSymbols,
}: {
  markets: IEarnDesktopMarketReserves[];
  stableSymbols: Set<string>;
}): IEarnDesktopLoanPair[] {
  const pairs: IEarnDesktopLoanPair[] = [];
  markets.forEach(({ market, reserves }) => {
    if (!reserves) {
      return;
    }
    const marketKey = buildBorrowMarketKey(market);
    const marketLabel = getBorrowMarketLabel(market);
    const collateral = dropWrappedTwins(
      filterUnsupportedAaveNativeReserveAssets({
        assets: reserves.supply?.assets,
        networkId: market.networkId,
        providerName: market.provider,
      }).filter(
        (asset) =>
          asset.canBeCollateral && toLtvFraction(asset.liquidationLtv) > 0,
      ),
    );
    const borrow = dropWrappedTwins(
      filterUnsupportedAaveNativeReserveAssets({
        assets: reserves.borrow?.assets,
        networkId: market.networkId,
        providerName: market.provider,
      }).filter(isBorrowAssetVisible),
    );
    borrow.forEach((lent) => {
      // Kamino counts a loan at its borrow factor against the limit
      const borrowFactor = toNumber(lent.borrowFactor) || 1;
      const borrowApy = toNumber(lent.apyDetail.apy);
      const borrowToken: IEarnDesktopLoanPairToken = {
        symbol: lent.token.symbol,
        logoURI: lent.token.logoURI,
        reserveAddress: lent.reserveAddress,
        type: getLoanAssetType(lent.token.symbol, stableSymbols),
        apy: borrowApy,
      };
      collateral.forEach((supplied) => {
        if (
          isSameLoanAsset(lent.token.symbol, supplied.token.symbol) ||
          (Boolean(lent.reserveAddress) &&
            lent.reserveAddress === supplied.reserveAddress)
        ) {
          return;
        }
        const serverPair = market.loanPairs?.find(
          (pair) =>
            isSameReserve(
              market.networkId,
              pair.collateralReserveAddress,
              supplied.reserveAddress,
            ) &&
            isSameReserve(
              market.networkId,
              pair.borrowReserveAddress,
              lent.reserveAddress,
            ),
        );
        if (market.loanPairs) {
          // The server lists the pairs it lends to, with the Max LTV the
          // client cannot see
          if (
            !serverPair ||
            !(Number(serverPair.maxLtv) >= EARN_DESKTOP_LOAN_LTV)
          ) {
            return;
          }
        } else if (
          EARN_DESKTOP_LOAN_LTV * borrowFactor * MIN_HEALTH_FACTOR >
          toLtvFraction(supplied.liquidationLtv)
        ) {
          return;
        }
        const supplyApy = toNumber(supplied.apyDetail.apy);
        const token: IEarnDesktopLoanPairToken = {
          symbol: supplied.token.symbol,
          logoURI: supplied.token.logoURI,
          reserveAddress: supplied.reserveAddress,
          type: getLoanAssetType(supplied.token.symbol, stableSymbols),
          apy: supplyApy,
        };
        pairs.push({
          key: `${marketKey}|${token.reserveAddress || token.symbol}|${
            borrowToken.reserveAddress || borrowToken.symbol
          }`,
          market,
          marketLabel,
          collateral: token,
          borrow: borrowToken,
          netApy: serverPair
            ? Number(serverPair.netApy)
            : getLoanNetApy({ supplyApy, borrowApy }),
        });
      });
    });
  });
  return pairs;
}

/** The pairs whose own collateral the wallet holds on the market's network */
export function pickWalletLoanPairs(
  pairs: IEarnDesktopLoanPair[],
  walletTokenKeys: Set<string>,
): IEarnDesktopLoanPair[] {
  return pairs.filter((pair) =>
    walletTokenKeys.has(
      `${pair.market.networkId}|${pair.collateral.symbol.toUpperCase()}`,
    ),
  );
}

/** A search finds a pair by what its row shows: either token or the market */
export function loanPairMatchesSearch(
  pair: IEarnDesktopLoanPair,
  searchText: string,
): boolean {
  const keyword = searchText.trim().toLowerCase();
  return (
    !keyword ||
    [pair.collateral.symbol, pair.borrow.symbol, pair.marketLabel].some(
      (text) => text.toLowerCase().includes(keyword),
    )
  );
}

/** The public directory accepts token addresses, not market reserve addresses. */
export function collectLoanSupplyTokenIds(
  groups: IEarnDesktopWalletNetworkGroup[],
): string[] {
  const ids = new Set<string>();
  for (const { networkId, tokens, map } of groups) {
    tokens.forEach((token) => {
      const balance = map[token.$key];
      if (
        !balance ||
        token.defiMarked ||
        balance.sharedBalanceExcludedFromTotal
      )
        return;
      const amount = new BigNumber(balance.balanceParsed);
      if (!amount.isFinite() || !amount.gt(0)) return;
      const address = token.isNative
        ? ''
        : earnUtils.normalizeBorrowAddress({
            networkId,
            address: token.address,
          });
      ids.add(`${networkId}:${address}`);
    });
  }
  return [...ids].toSorted();
}

export function getDirectoryLoanRouteKey(
  market: Pick<
    IEarnLoanPairs['items'][number],
    'provider' | 'networkId' | 'marketAddress'
  >,
  supply: { reserveAddress: string; symbol: string },
  borrow: { reserveAddress: string; symbol: string },
) {
  const reserveKey = ({ reserveAddress, symbol }: typeof supply) =>
    earnUtils.normalizeBorrowAddress({
      networkId: market.networkId,
      address: reserveAddress,
    }) || symbol;
  return [
    buildBorrowMarketKey(market),
    reserveKey(supply),
    reserveKey(borrow),
  ].join('|');
}

export function toDirectoryLoanPair(
  item: IEarnLoanPairs['items'][number],
  networks: Pick<IServerNetwork, 'id' | 'name' | 'logoURI'>[],
): IEarnDesktopLoanPair {
  const { networkId, supply, borrow } = item;
  const network = networks.find(({ id }) => id === networkId);
  const market = {
    provider: item.provider,
    networkId,
    marketAddress: item.marketAddress,
    name: item.marketName || item.provider,
    logoURI: item.marketLogoURI,
    network: {
      networkId,
      name: network?.name ?? networkId,
      logoURI: network?.logoURI ?? '',
    },
  };
  return {
    key: item.pairId,
    routeKey: getDirectoryLoanRouteKey(market, supply, borrow),
    market,
    marketLabel: getMarketOfferLabels(market).marketLabel,
    collateral: { ...supply, apy: Number(item.supplyApy) },
    borrow: { ...borrow, apy: Number(item.borrowApy) },
    netApy: Number(item.netApy50Ltv),
  };
}

/**
 * The rows with the leading market standing for its pair: the pair's other
 * markets come apart, to follow once every other row is out. Where the lead
 * isn't among what the list was asked for (another network, a wallet without
 * its collateral, a search for a market by name), they are rows as any other.
 * Until every page is in, the question tells whether it will be
 */
export function foldLeadPairRows({
  rows,
  query,
  isComplete,
}: {
  rows: IEarnDesktopLoanPair[];
  query: Pick<
    IEarnLoanPairsParams,
    'networkIds' | 'supplyTokenIds' | 'keyword'
  >;
  isComplete: boolean;
}): { rows: IEarnDesktopLoanPair[]; folded: IEarnDesktopLoanPair[] } {
  const { networkIds, supplyTokenIds, keyword = '' } = query;
  const pairRows = rows.filter(({ collateral, borrow }) =>
    isLeadLoanPair(collateral.symbol, borrow.symbol),
  );
  const hasLead = isComplete
    ? pairRows.some(({ market }) => isLeadLoanMarket(market))
    : (!networkIds || networkIds.includes(LEAD_LOAN_NETWORK_ID)) &&
      (!supplyTokenIds || supplyTokenIds.includes(LEAD_LOAN_SUPPLY_TOKEN_ID));
  const folded = hasLead
    ? pairRows.filter(
        ({ market }) =>
          !isLeadLoanMarket(market) &&
          (isComplete ||
            !keyword ||
            !market.name.toLowerCase().includes(keyword.toLowerCase())),
      )
    : [];
  return {
    rows: folded.length ? rows.filter((row) => !folded.includes(row)) : rows,
    folded,
  };
}
