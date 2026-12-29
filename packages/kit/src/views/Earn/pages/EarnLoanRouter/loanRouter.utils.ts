import BigNumber from 'bignumber.js';

import type { ColorTokens } from '@onekeyhq/components';
import { getDirectoryLoanRouteKey } from '@onekeyhq/kit/src/utils/loanRouteKey';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { normalizeTokenContractAddress } from '@onekeyhq/shared/src/utils/tokenAddressUtils';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import {
  EBorrowProviderEnum,
  type IBorrowMarketItem,
  type IBorrowReservePair,
  type IBorrowReservePairToken,
} from '@onekeyhq/shared/types/staking';
import { wrappedTokens } from '@onekeyhq/shared/types/swap/SwapProvider.constants';

import {
  getBorrowMarketLabel,
  getMarketOfferLabels,
} from '../../../Borrow/borrowMarketDisplayName';
import { buildBorrowMarketKey } from '../../../Borrow/borrowMarketKey';
import { toPairMarket } from '../../../Borrow/borrowPairMarkets';
import {
  filterUnsupportedAaveNativeReserveAssets,
  shouldUseAaveNativeGateway,
} from '../../../Borrow/components/borrowNativeReserve.utils';
import { isBorrowAssetVisible } from '../../../Borrow/components/collateralControls.utils';
import {
  EARN_DESKTOP_LOAN_LTV,
  dropWrappedTwins,
  getLoanAssetType,
  getLoanNetApy,
  isSameLoanAsset,
  toLoanPositionNetApy,
  toLtvFraction,
} from '../../components/desktopHome/earnDesktopHome.utils';
import {
  EARN_ASSET_CLASS_ORDER,
  isInAssetPick,
  listAssetSelectNetworks,
  matchesAssetPickContract,
  scopeAssetSelectTokens,
} from '../EarnAssetSelect/earnAssetSelect.utils';

import { isAaveWrappedNativeCollateralRoute } from './loanWrappedFunding';

import type { ILoanLtvTone } from './loanLtvBar.types';
import type { IHealthFactorDetail } from '../../../Borrow/components/healthFactorValueColor';
import type {
  IEarnDesktopLoanAsset,
  IEarnDesktopLoanAssetType,
  IEarnDesktopMarketReserves,
} from '../../components/desktopHome/earnDesktopHome.utils';
import type {
  IEarnAssetPick,
  IEarnAssetSelectNetwork,
  IEarnAssetSelectToken,
  IEarnAssetSelectTokenNetwork,
} from '../EarnAssetSelect/earnAssetSelect.utils';

// The Loans router: a collateral and a loan, and every market that takes the
// pair, each worked out for the amounts typed. One market is one candidate,
// filling the whole loan alone (the Borrow Router PRD's rule); a market that
// can't is listed last with the reason

// A health factor's tier, where the server puts it on the Borrow page and in
// its quotes (read off them 10-28): 1.50 and up, 1.10 to 1.49, under 1.10.
// The Loans window, My portfolio and the Earn forms read every health factor
// the same way
export const getLoanHealthTone = (value?: number): ILoanLtvTone => {
  if (value === undefined || value >= 1.5) {
    return 'success';
  }
  return value >= 1.1 ? 'caution' : 'critical';
};

// A health factor's figure in its tier's color, the Borrow page's own
export const LOAN_HEALTH_TEXT_COLOR: Record<ILoanLtvTone, ColorTokens> = {
  success: '$textSuccess',
  caution: '$textCaution',
  critical: '$textCritical',
};

const toDecimal = (value?: string | number) => {
  const parsed = new BigNumber(value ?? 0);
  return parsed.isFinite() ? parsed : new BigNumber(0);
};

const toNumber = (value?: string | number) => toDecimal(value).toNumber();

const isSameSymbol = (a: string, b: string) =>
  a.toUpperCase() === b.toUpperCase();

// A market's native token has no reserve address (Aave's ETH): it is the
// one of that symbol
export const isSameReserve = (
  a: { reserveAddress?: string; symbol: string },
  b: { reserveAddress?: string; symbol: string },
  networkId: string,
) =>
  a.reserveAddress || b.reserveAddress
    ? normalizeTokenContractAddress({
        networkId,
        contractAddress: a.reserveAddress,
      }) ===
      normalizeTokenContractAddress({
        networkId,
        contractAddress: b.reserveAddress,
      })
    : isSameSymbol(a.symbol, b.symbol);

export type ILoanRouterToken = {
  symbol: string;
  name: string;
  logoURI: string;
  // Empty for the network's native token
  address: string;
  decimals: number;
  networkId: string;
  reserveAddress: string;
};

export type ILoanRoute = {
  // As the Loans list keys its pair rows, so a row opens on its market
  key: string;
  market: IBorrowMarketItem;
  marketLabel: string;
  // What tells the protocol's markets apart: Morpho's pair and its limit
  marketPair?: string;
  collateral: ILoanRouterToken & {
    // In %
    supplyApy: number;
    // A fraction
    liquidationLtv: number;
  };
  borrow: ILoanRouterToken & {
    // In %
    borrowApy: number;
    // Kamino counts a loan at its borrow factor against the limit
    borrowFactor: number;
  };
};

export type ILoanRouterNetwork = {
  id: string;
  name: string;
  logoURI: string;
};

export type ILoanRouterOption = {
  symbol: string;
  logoURI: string;
  type: IEarnDesktopLoanAssetType;
  // Where the token is offered, in the markets' order: a pick can move the
  // pair to another network
  networks: ILoanRouterNetwork[];
};

/**
 * A market the window can lend in. One of Morpho's pairs also keeps what its
 * network's entry says of it: its two tokens, enough for the selectors. It has
 * reserves once it is read on its own, which a route needs
 */
export type ILoanMarket = IEarnDesktopMarketReserves & {
  listing?: { entry: IBorrowMarketItem; pair: IBorrowReservePair };
};

/** Each of Morpho's pairs as a market; any other market as it is */
export function listLoanMarkets(
  markets: IEarnDesktopMarketReserves[],
): ILoanMarket[] {
  return markets.flatMap((item): ILoanMarket[] => {
    const { market, reserves, reservesUnavailable } = item;
    if (!reserves?.pairs) {
      return [item];
    }
    return [
      ...reserves.pairs.map((pair) => ({
        market: toPairMarket(market, pair),
        listing: { entry: market, pair },
      })),
      // The entry failed since: it says so once, not on every pair
      ...(reservesUnavailable ? [{ market, reservesUnavailable }] : []),
    ];
  });
}

// One option per symbol; a market on another network adds its network
function addOption({
  bySymbol,
  token,
  market,
  stableSymbols,
}: {
  bySymbol: Map<string, ILoanRouterOption>;
  token: { symbol: string; logoURI: string };
  market: IEarnDesktopMarketReserves['market'];
  stableSymbols: Set<string>;
}) {
  const key = token.symbol.toUpperCase();
  const network = {
    id: market.networkId,
    name: market.network.name,
    logoURI: market.network.logoURI,
  };
  const option = bySymbol.get(key);
  if (!option) {
    bySymbol.set(key, {
      symbol: token.symbol,
      logoURI: token.logoURI,
      type: getLoanAssetType(token.symbol, stableSymbols),
      networks: [network],
    });
    return;
  }
  if (!option.networks.some((item) => item.id === network.id)) {
    option.networks.push(network);
  }
}

// A market's collateral and what it lends, as the Loans list reads them
function getMarketAssets(
  { market, reserves }: IEarnDesktopMarketReserves,
  directoryRouteKey?: string,
  keepDirectorySides: { collateral?: boolean; borrow?: boolean } = {
    collateral: true,
    borrow: true,
  },
) {
  if (!reserves) {
    return { collateral: [], borrow: [] };
  }
  const available = filterUnsupportedAaveNativeReserveAssets({
    assets: reserves.supply?.assets,
    networkId: market.networkId,
    providerName: market.provider,
  }).filter(
    (asset) => asset.canBeCollateral && toLtvFraction(asset.liquidationLtv) > 0,
  );
  const marketPrefix = `${buildBorrowMarketKey(market)}|`;
  const target = directoryRouteKey?.startsWith(marketPrefix)
    ? directoryRouteKey.slice(marketPrefix.length).split('|')
    : undefined;
  const collateral = dropWrappedTwins(
    available,
    keepDirectorySides.collateral ? target?.[0] : undefined,
    market.networkId,
  );
  const loans = filterUnsupportedAaveNativeReserveAssets({
    assets: reserves.borrow?.assets,
    networkId: market.networkId,
    providerName: market.provider,
  }).filter(isBorrowAssetVisible);
  const borrow = dropWrappedTwins(
    loans,
    keepDirectorySides.borrow ? target?.[1] : undefined,
    market.networkId,
  );
  return { collateral, borrow };
}

const toRouterToken = (
  token: {
    symbol: string;
    name: string;
    logoURI: string;
    address: string;
    decimals: number;
  },
  reserveAddress: string,
  networkId: string,
): ILoanRouterToken => ({
  symbol: token.symbol,
  name: token.name,
  logoURI: token.logoURI,
  address: token.address,
  decimals: token.decimals,
  networkId,
  reserveAddress,
});

type ISupplyAsset = ReturnType<typeof getMarketAssets>['collateral'][number];
type ILentAsset = ReturnType<typeof getMarketAssets>['borrow'][number];
// What the selectors show of a market's asset
type ISelectAsset = {
  token: { symbol: string; name?: string; logoURI: string; address: string };
  apyDetail?: { apy?: string };
};

const toListedToken = ({
  symbol,
  logoURI,
  reserveAddress,
}: IBorrowReservePairToken) => ({ symbol, logoURI, address: reserveAddress });

function getSelectAssets(
  market: ILoanMarket,
  directoryRouteKey?: string,
  keepDirectorySides?: Parameters<typeof getMarketAssets>[2],
): { collateral: ISelectAsset[]; borrow: ISelectAsset[] } {
  const pair = market.listing?.pair;
  if (!pair) {
    return getMarketAssets(market, directoryRouteKey, keepDirectorySides);
  }
  return {
    collateral:
      pair.canSupply && toLtvFraction(pair.liquidationLtv) > 0
        ? [{ token: toListedToken(pair.collateral) }]
        : [],
    borrow: pair.canBorrow
      ? [
          {
            token: toListedToken(pair.loan),
            apyDetail: { apy: pair.borrowApy },
          },
        ]
      : [],
  };
}

const toRoute = (
  market: IEarnDesktopMarketReserves['market'],
  supplied: ISupplyAsset,
  lent: ILentAsset,
): ILoanRoute => ({
  key: `${buildBorrowMarketKey(market)}|${
    supplied.reserveAddress || supplied.token.symbol
  }|${lent.reserveAddress || lent.token.symbol}`,
  market,
  ...getMarketOfferLabels(market),
  collateral: {
    ...toRouterToken(supplied.token, supplied.reserveAddress, market.networkId),
    supplyApy: toNumber(supplied.apyDetail?.apy),
    liquidationLtv: toLtvFraction(supplied.liquidationLtv),
  },
  borrow: {
    ...toRouterToken(lent.token, lent.reserveAddress, market.networkId),
    borrowApy: toNumber(lent.apyDetail?.apy),
    borrowFactor: toNumber(lent.borrowFactor) || 1,
  },
});

/**
 * A pick on one network, or on every network where none is given. The two
 * sides share it: a loan is one market's (11-05)
 */
export const scopeLoanPick = (
  pick: IEarnAssetPick,
  networkId?: string,
): IEarnAssetPick => {
  const scope = networkId ? { networkId } : {};
  return pick.kind === 'class'
    ? { kind: 'class', assetClass: pick.assetClass, ...scope }
    : {
        kind: 'token',
        symbol: pick.symbol,
        ...scope,
        ...(pick.contractAddress &&
        pick.networkId &&
        (!networkId || networkId === pick.networkId)
          ? { networkId: pick.networkId, contractAddress: pick.contractAddress }
          : undefined),
      };
};

/** A deliberate change of the shared network releases the old chain's contract. */
export function changeLoanPickNetwork(
  pick: IEarnAssetPick,
  networkId?: string,
): IEarnAssetPick {
  return pick.kind === 'token' &&
    pick.contractAddress &&
    pick.networkId !== networkId
    ? { kind: 'token', symbol: pick.symbol, networkId }
    : { ...pick, networkId };
}

const WRAPPED_SOL_MINT = 'So11111111111111111111111111111111111111112';
const isWrappedSolBorrow = (pick: IEarnAssetPick) =>
  pick.kind === 'token' &&
  pick.networkId === getNetworkIdsMap().sol &&
  pick.symbol === 'SOL' &&
  pick.contractAddress === WRAPPED_SOL_MINT;

/**
 * Every market and pair the two picks take in: a token on a side, or any
 * token of a kind there, on the picks' network or on every network. Never a
 * token against itself (ETH and WETH)
 */
export function buildLoanRoutesForPicks({
  markets,
  collateral,
  borrow,
  stableSymbols,
  directoryRouteKey,
  borrowReserveKey,
}: {
  markets: IEarnDesktopMarketReserves[];
  directoryRouteKey?: string;
  borrowReserveKey?: string;
  collateral: IEarnAssetPick;
  borrow: IEarnAssetPick;
  stableSymbols: Set<string>;
}): ILoanRoute[] {
  const routes: ILoanRoute[] = [];
  markets.forEach((entry) => {
    // The public directory lists WETH separately even where ETH is also
    // available. Keep each explicit token side when the user switches the
    // opposite side to an asset class.
    const explicitPair = collateral.kind === 'token' && borrow.kind === 'token';
    const assets = getMarketAssets(entry, directoryRouteKey, {
      collateral: collateral.kind === 'token',
      borrow: borrow.kind === 'token',
    });
    const { networkId } = entry.market;
    const supplied = assets.collateral.filter((asset) =>
      isInAssetPick({
        symbol: asset.token.symbol,
        contractAddress: asset.token.address,
        networkId,
        pick: collateral,
        stableSymbols,
      }),
    );
    const lent = assets.borrow.filter((asset) => {
      if (borrowReserveKey && isWrappedSolBorrow(borrow)) {
        return (
          asset.token.symbol === 'SOL' &&
          asset.token.networkId === networkId &&
          asset.token.decimals === 9 &&
          (asset.token.address === '' ||
            asset.token.address === WRAPPED_SOL_MINT) &&
          entry.market.provider.toLowerCase() === EBorrowProviderEnum.Kamino &&
          Boolean(asset.reserveAddress) &&
          borrow.networkId === networkId &&
          borrowReserveKey ===
            `${buildBorrowMarketKey(entry.market)}|${asset.reserveAddress}`
        );
      }
      return isInAssetPick({
        symbol: asset.token.symbol,
        contractAddress: asset.token.address,
        networkId,
        pick: borrow,
        stableSymbols,
      });
    });
    supplied.forEach((supply) => {
      lent.forEach((loan) => {
        if (
          isSameLoanAsset(supply.token.symbol, loan.token.symbol) ||
          (Boolean(loan.reserveAddress) &&
            loan.reserveAddress === supply.reserveAddress)
        ) {
          return;
        }
        const route = toRoute(entry.market, supply, loan);
        if (
          explicitPair &&
          directoryRouteKey &&
          getDirectoryLoanRouteKey(
            route.market,
            route.collateral,
            route.borrow,
          ) === directoryRouteKey
        ) {
          route.key = directoryRouteKey;
        }
        routes.push(route);
      });
    });
  });
  return routes;
}

/** The markets that lend a borrow pick against a collateral pick */
export function listPickMarkets({
  markets,
  collateral,
  borrow,
  stableSymbols,
  directoryRouteKey,
}: {
  markets: ILoanMarket[];
  collateral: IEarnAssetPick;
  borrow: IEarnAssetPick;
  stableSymbols: Set<string>;
  directoryRouteKey?: string;
}): ILoanMarket[] {
  return markets.filter((entry) => {
    const { networkId } = entry.market;
    const isIn = (pick: IEarnAssetPick) => (asset: ISelectAsset) =>
      isInAssetPick({
        symbol: asset.token.symbol,
        contractAddress: asset.token.address,
        networkId,
        pick,
        stableSymbols,
      });
    const assets = getSelectAssets(entry, directoryRouteKey);
    const lent = assets.borrow.filter(isIn(borrow));
    return assets.collateral
      .filter(isIn(collateral))
      .some((supply) =>
        lent.some(
          (loan) => !isSameLoanAsset(supply.token.symbol, loan.token.symbol),
        ),
      );
  });
}

// A token the selector lists once, gathering each network it is offered on:
// the network's entry, for its own figures
function gatherSelectToken({
  bySymbol,
  asset,
  market,
  stableSymbols,
  borrowRate,
}: {
  bySymbol: Map<string, IEarnAssetSelectToken>;
  asset: ISelectAsset;
  market: IEarnDesktopMarketReserves['market'];
  stableSymbols: Set<string>;
  borrowRate?: number;
}): IEarnAssetSelectTokenNetwork {
  const key = asset.token.symbol.toUpperCase();
  let draft = bySymbol.get(key);
  if (!draft) {
    draft = {
      symbol: asset.token.symbol,
      name: asset.token.name || asset.token.symbol,
      logoURI: asset.token.logoURI,
      type: getLoanAssetType(asset.token.symbol, stableSymbols),
      networks: [],
      addresses: [],
    };
    bySymbol.set(key, draft);
  }
  let network = draft.networks.find((item) => item.id === market.networkId);
  if (!network) {
    network = {
      id: market.networkId,
      name: market.network.name,
      logoURI: market.network.logoURI,
    };
    draft.networks.push(network);
  }
  const address = asset.token.address;
  const normalizedAddress = normalizeTokenContractAddress({
    networkId: market.networkId,
    contractAddress: address,
  });
  if (address) {
    let contract = draft.addresses.find(
      (item) =>
        item.networkId === market.networkId &&
        normalizeTokenContractAddress({
          networkId: item.networkId,
          contractAddress: item.address,
        }) === normalizedAddress,
    );
    if (!contract) {
      contract = { networkId: market.networkId, address };
      draft.addresses.push(contract);
    }
    if (
      borrowRate &&
      (contract.rate === undefined || borrowRate < contract.rate)
    )
      contract.rate = borrowRate;
  }
  return network;
}

/**
 * The Loans window's two lists for the selector, each token once with its
 * figures on each network it is offered on (11-05): every collateral a
 * market lends something else against, with what the wallet holds of it
 * there and in all; and what the markets lend against the collateral picked
 * (on any network: the selector's network column narrows it), at its lowest
 * rate there and of all
 */
export function buildLoanSelectTokens({
  markets,
  directoryRouteKey,
  side,
  collateral,
  stableSymbols,
  holdings,
}: {
  directoryRouteKey?: string;
  markets: ILoanMarket[];
  side: 'supply' | 'borrow';
  // The borrow side lists what is lent against it
  collateral?: IEarnAssetPick;
  stableSymbols: Set<string>;
  // What the wallet holds, by symbol (in upper case) and network
  holdings?: Map<string, Map<string, { amount: string; fiatValueUsd: string }>>;
}): IEarnAssetSelectToken[] {
  const bySymbol = new Map<string, IEarnAssetSelectToken>();
  markets.forEach((entry) => {
    const assets = getSelectAssets(entry, directoryRouteKey, {
      collateral: collateral?.kind !== 'class',
      borrow: true,
    });
    if (side === 'supply') {
      assets.collateral.forEach((asset) => {
        const lendsAgainst = assets.borrow.some(
          (lent) => !isSameLoanAsset(lent.token.symbol, asset.token.symbol),
        );
        if (lendsAgainst) {
          gatherSelectToken({
            bySymbol,
            asset,
            market: entry.market,
            stableSymbols,
          });
        }
      });
      return;
    }
    const takes = collateral
      ? assets.collateral.filter((asset) =>
          isInAssetPick({
            symbol: asset.token.symbol,
            networkId: entry.market.networkId,
            contractAddress: asset.token.address,
            pick: collateral,
            stableSymbols,
          }),
        )
      : assets.collateral;
    if (!takes.length) {
      return;
    }
    assets.borrow.forEach((asset) => {
      if (
        takes.every((supply) =>
          isSameLoanAsset(supply.token.symbol, asset.token.symbol),
        )
      ) {
        return;
      }
      const apy = toNumber(asset.apyDetail?.apy);
      const network = gatherSelectToken({
        bySymbol,
        asset,
        market: entry.market,
        stableSymbols,
        borrowRate: apy > 0 ? apy : undefined,
      });
      if (apy > 0 && (network.rate === undefined || apy < network.rate)) {
        network.rate = apy;
      }
    });
  });
  return [...bySymbol.values()].map((token) => {
    if (side === 'borrow') {
      const rates = token.networks.flatMap((network) =>
        network.rate === undefined ? [] : [network.rate],
      );
      return rates.length ? { ...token, rate: Math.min(...rates) } : token;
    }
    const byNetwork = holdings?.get(token.symbol.toUpperCase());
    if (!byNetwork) {
      return token;
    }
    const networks = token.networks.map((network) => {
      const held = byNetwork.get(network.id);
      const heldAmount = new BigNumber(held?.amount ?? 0);
      if (!heldAmount.isFinite() || heldAmount.lte(0)) {
        return network;
      }
      const heldFiat = new BigNumber(held?.fiatValueUsd ?? 0);
      return {
        ...network,
        balance: heldAmount.toFixed(),
        fiatValue:
          heldFiat.isFinite() && heldFiat.gt(0)
            ? heldFiat.toNumber()
            : undefined,
      };
    });
    // The total counts every network the wallet holds it on, a market there
    // or not, as the home's rows count it: Pay with bridges it from any of
    // them to the market's network (11-05)
    let amount = new BigNumber(0);
    let fiat = new BigNumber(0);
    byNetwork.forEach((held) => {
      const heldAmount = new BigNumber(held.amount);
      if (!heldAmount.isFinite() || heldAmount.lte(0)) {
        return;
      }
      amount = amount.plus(heldAmount);
      const heldFiat = new BigNumber(held.fiatValueUsd);
      if (heldFiat.isFinite() && heldFiat.gt(0)) {
        fiat = fiat.plus(heldFiat);
      }
    });
    return {
      ...token,
      networks,
      balance: amount.gt(0) ? amount.toFixed() : undefined,
      fiatValue: fiat.gt(0) ? fiat.toNumber() : undefined,
    };
  });
}

/**
 * A side's network column: the networks its tokens are on, in one order for
 * both sides (the supply side's: where the wallet holds the most of its
 * collateral first, then by name), so the column reads the same in either
 */
export function listLoanSelectNetworks({
  order,
  tokens,
}: {
  order: IEarnAssetSelectNetwork[];
  tokens: IEarnAssetSelectToken[];
}): IEarnAssetSelectNetwork[] {
  const own = listAssetSelectNetworks(tokens);
  const ownIds = new Set(own.map((network) => network.id));
  const orderIds = new Set(order.map((network) => network.id));
  return [
    ...order.filter((network) => ownIds.has(network.id)),
    ...own.filter((network) => !orderIds.has(network.id)),
  ];
}

/** Every market that takes the collateral and lends the loan */
export function buildLoanRoutes({
  markets,
  collateralSymbol,
  borrowSymbol,
}: {
  markets: IEarnDesktopMarketReserves[];
  collateralSymbol: string;
  borrowSymbol: string;
}): ILoanRoute[] {
  if (isSameLoanAsset(collateralSymbol, borrowSymbol)) {
    return [];
  }
  const routes: ILoanRoute[] = [];
  markets.forEach((entry) => {
    const { market } = entry;
    const { collateral, borrow } = getMarketAssets(entry);
    const supplied = collateral.find((asset) =>
      isSameSymbol(asset.token.symbol, collateralSymbol),
    );
    const lent = borrow.find((asset) =>
      isSameSymbol(asset.token.symbol, borrowSymbol),
    );
    if (!supplied || !lent) {
      return;
    }
    routes.push({
      key: `${buildBorrowMarketKey(market)}|${
        supplied.reserveAddress || supplied.token.symbol
      }|${lent.reserveAddress || lent.token.symbol}`,
      market,
      marketLabel: getBorrowMarketLabel(market),
      collateral: {
        ...toRouterToken(
          supplied.token,
          supplied.reserveAddress,
          market.networkId,
        ),
        supplyApy: toNumber(supplied.apyDetail?.apy),
        liquidationLtv: toLtvFraction(supplied.liquidationLtv),
      },
      borrow: {
        ...toRouterToken(lent.token, lent.reserveAddress, market.networkId),
        borrowApy: toNumber(lent.apyDetail?.apy),
        borrowFactor: toNumber(lent.borrowFactor) || 1,
      },
    });
  });
  return routes;
}

// The order the Earn tab, the Loans filters and the pickers share
const ASSET_TYPE_ORDER = EARN_ASSET_CLASS_ORDER;

// Held first, then by kind as the Loans filters order them, then by name
const sortOptions = (
  options: ILoanRouterOption[],
  isHeld: (symbol: string) => boolean,
) =>
  options.toSorted(
    (a, b) =>
      Number(isHeld(b.symbol)) - Number(isHeld(a.symbol)) ||
      ASSET_TYPE_ORDER.indexOf(a.type) - ASSET_TYPE_ORDER.indexOf(b.type) ||
      a.symbol.localeCompare(b.symbol),
  );

/** What any market takes as collateral, once per symbol */
export function getLoanCollateralOptions({
  markets,
  stableSymbols,
  isHeld,
}: {
  markets: IEarnDesktopMarketReserves[];
  stableSymbols: Set<string>;
  isHeld: (symbol: string) => boolean;
}): ILoanRouterOption[] {
  const bySymbol = new Map<string, ILoanRouterOption>();
  markets.forEach((entry) => {
    const { collateral, borrow } = getMarketAssets(entry);
    collateral.forEach((asset) => {
      // Only a collateral the market lends something else against
      const lendsAgainst = borrow.some(
        (lent) => !isSameLoanAsset(lent.token.symbol, asset.token.symbol),
      );
      if (!lendsAgainst) {
        return;
      }
      addOption({
        bySymbol,
        token: asset.token,
        market: entry.market,
        stableSymbols,
      });
    });
  });
  return sortOptions([...bySymbol.values()], isHeld);
}

/** What a market lends against the collateral, once per symbol */
export function getLoanBorrowOptions({
  markets,
  collateralSymbol,
  stableSymbols,
}: {
  markets: IEarnDesktopMarketReserves[];
  collateralSymbol: string;
  stableSymbols: Set<string>;
}): ILoanRouterOption[] {
  const bySymbol = new Map<string, ILoanRouterOption>();
  markets.forEach((entry) => {
    const { collateral, borrow } = getMarketAssets(entry);
    if (
      !collateral.some((asset) =>
        isSameSymbol(asset.token.symbol, collateralSymbol),
      )
    ) {
      return;
    }
    borrow.forEach((asset) => {
      if (isSameLoanAsset(asset.token.symbol, collateralSymbol)) {
        return;
      }
      addOption({
        bySymbol,
        token: asset.token,
        market: entry.market,
        stableSymbols,
      });
    });
  });
  return sortOptions([...bySymbol.values()], () => false);
}

/**
 * The loan once the collateral is picked again: the one picked while the
 * markets still lend it (a kind of token while they lend any of it), else a
 * stable token first: given the picks' network, the cheapest lent there
 * (11-05); on every network, the one the most networks lend
 */
export function pickLoanBorrowPick({
  markets,
  directoryRouteKey,
  borrowReserveKey,
  collateral,
  current,
  stableSymbols,
  networkId,
}: {
  directoryRouteKey?: string;
  borrowReserveKey?: string;
  markets: ILoanMarket[];
  collateral: IEarnAssetPick;
  current: IEarnAssetPick;
  stableSymbols: Set<string>;
  networkId?: string;
}): IEarnAssetPick | undefined {
  // Native reserves do not appear in the selector's contract list.
  if (
    borrowReserveKey &&
    isWrappedSolBorrow(current) &&
    current.networkId === networkId &&
    buildLoanRoutesForPicks({
      markets,
      directoryRouteKey,
      borrowReserveKey,
      collateral,
      borrow: current,
      stableSymbols,
    }).length
  )
    return current;
  const lent = scopeAssetSelectTokens(
    buildLoanSelectTokens({
      markets,
      directoryRouteKey,
      side: 'borrow',
      collateral,
      stableSymbols,
    }),
    networkId,
  );
  const keeps =
    current.kind === 'token'
      ? lent.some(
          (token) =>
            isSameSymbol(token.symbol, current.symbol) &&
            (!current.contractAddress ||
              token.addresses.some((item) =>
                matchesAssetPickContract(current, item.networkId, item.address),
              )),
        )
      : lent.some((token) => token.type === current.assetClass);
  if (keeps) {
    return current;
  }
  // Scoped to one network, a token's rate is that network's; one with no
  // rate there goes last
  const rateOf = (token: IEarnAssetSelectToken) =>
    token.rate ?? Number.POSITIVE_INFINITY;
  // A different contract with the same ticker must be chosen explicitly.
  const alternatives =
    current.kind === 'token' && current.contractAddress
      ? lent.filter((token) => !isSameSymbol(current.symbol, token.symbol))
      : lent;
  const [first] = alternatives.toSorted(
    (a, b) =>
      Number(b.type === 'stable') - Number(a.type === 'stable') ||
      (networkId ? Math.sign(rateOf(a) - rateOf(b)) || 0 : 0) ||
      b.networks.length - a.networks.length ||
      a.symbol.localeCompare(b.symbol),
  );
  return first ? { kind: 'token', symbol: first.symbol } : undefined;
}

/** The loan to pick for a collateral: the one the most markets lend, stable first */
export function pickLoanBorrowSymbol({
  options,
  current,
}: {
  options: ILoanRouterOption[];
  current?: string;
}) {
  if (current && options.some((item) => isSameSymbol(item.symbol, current))) {
    return current;
  }
  return options[0]?.symbol;
}

// ---------- One market for the amounts ----------

// An asset in the account's position: what backs its loans, or one of them
export type ILoanPositionAsset = IEarnDesktopLoanAsset;

export type ILoanRouteFacts = {
  // No account on the market's network: nothing can be sent there
  hasAccount: boolean;
  // The exact missing address an indexed wallet can create for this market.
  createAddress?: {
    walletId: string;
    indexedAccountId: string;
    networkId: string;
    deriveType: IAccountDeriveTypes;
  };
  // The account the market's transactions go out from
  networkAccountId?: string;
  // The network address whose position was used to calculate these facts.
  accountAddress?: string;
  // In the currency the server answers in
  collateralPrice?: number;
  borrowPrice?: number;
  // The collateral's, as a fraction
  maxLtv?: number;
  liquidationLtv?: number;
  // What the market has left to lend of the loan's token, in the currency
  liquidity?: number;
  // The collateral the wallet holds on the network
  walletBalance?: string;
  wrappedWalletBalance?: { address: string; amount: string };
  // The account's position in the market: what counts as collateral, each
  // at its liquidation LTV, and the debt, each at its borrow factor
  weightedCollateral: number;
  debt: number;
  // The same at face value
  collateralValue: number;
  debtValue: number;
  // This collateral's part: what is supplied already, and its weight
  collateralSupplied: number;
  collateralWeighted: number;
  // Supplied already with its collateral switch off: Aave turns the switch
  // on only for a first supply, so more of it backs no loan either
  collateralOff?: boolean;
  // What the account can borrow of the loan's token now, in the currency
  borrowableNow: number;
  // Absent on legacy responses. A missing field on a newer response is
  // unknown, not proof that the account has no deficit or the buffer is zero.
  borrowPower?: {
    netFiat?: string;
    bufferRatio?: string;
    borrowFactor?: number;
    availableTokens?: string;
    maxLtv?: number | null;
  };
  // What counts as collateral there, and what is borrowed
  collateralAssets: ILoanPositionAsset[];
  debtAssets: ILoanPositionAsset[];
  // The whole position's yield: every supply's interest less every loan's
  // in a year, over what is supplied less what is borrowed
  positionNetValue: number;
  positionAnnualNet: number;
  // The market lends the token to this account (Aave's E-Mode narrows it)
  canBorrowHere: boolean;
  eModeLabel?: string;
  // With a loan there, the server's reading of the position: the Borrow
  // page's figure, color and status
  healthFactorDetail?: IHealthFactorDetail;
};

export type ILoanRouteBlock =
  | { kind: 'account' }
  | { kind: 'borrowable'; eModeLabel?: string }
  // The loan would lean on a collateral whose switch is off
  | { kind: 'collateralOff' }
  | { kind: 'dataUnavailable' }
  | { kind: 'liquidity'; liquidity: number }
  // ltv: what the position's LTV there would be, so the reason says why
  | { kind: 'maxLtv'; maxLtv: number; ltv?: number };

export type ILoanRouteMetrics = {
  // Market cards compare the plan's own rate. The form shows the whole
  // position after the plan. Neither has a rate without positive net value.
  netApy?: number;
  // The position's Net APY now, where the market has one
  netApyBefore?: number;
  // The plan's annual income less borrowing costs, in the account currency.
  annualNet?: number;
  // Over the market's whole position: before and after
  healthFactorBefore?: number;
  healthFactor?: number;
  // The collateral's price at which the health factor reaches 1
  liquidationPrice?: number;
  // The loan over the collateral's value, a fraction. With a position in
  // the market already, the whole position's: before and after
  ltvBefore?: number;
  ltv?: number;
  // The most the loan may be over the collateral's value, a fraction: what
  // the block below checks, so the two always agree
  maxLtv?: number;
  // The most the market lends of the token after this supply, in its units
  maxBorrow?: number;
  availableAmount?: string;
  // Total additional supply needed to fill a deficit, in display currency.
  supplyThreshold?: string;
  block?: ILoanRouteBlock;
};

function getLoanCapacity({
  facts,
  supply,
  maxLtv,
  borrowFactor,
  borrowPrice,
}: {
  facts: ILoanRouteFacts;
  supply: BigNumber;
  maxLtv?: number;
  borrowFactor: number;
  borrowPrice: number;
}) {
  const power = facts.borrowPower;
  const current =
    power?.availableTokens === undefined
      ? new BigNumber(facts.borrowableNow)
      : new BigNumber(power.availableTokens).times(borrowPrice);
  const backing = facts.collateralOff ? new BigNumber(0) : supply;
  if (backing.gt(0) && (maxLtv === undefined || power?.maxLtv === null))
    return undefined;
  const added = backing.times(maxLtv ?? 0);
  const net = new BigNumber(power?.netFiat ?? '');
  const deficit = net.lt(0);
  // Current per-asset capacity is already weighted and buffered. Only the
  // incremental credit, after making up any deficit, needs those adjustments.
  const incremental = deficit ? added.plus(net) : added;
  const base = deficit ? new BigNumber(0) : current;
  const missingTerms =
    power &&
    added.gt(0) &&
    (!net.isFinite() ||
      power.borrowFactor === undefined ||
      (incremental.gt(0) && power.bufferRatio === undefined));
  if (missingTerms) return undefined;
  const multiplier = incremental.gt(0)
    ? new BigNumber(1).minus(power?.bufferRatio ?? 0)
    : new BigNumber(1);
  const credit = base.plus(incremental.times(multiplier).div(borrowFactor));
  // No deposit can unlock a loan while the market has nothing to lend.
  const supplyThreshold =
    deficit &&
    credit.lte(0) &&
    facts.liquidity !== 0 &&
    !facts.collateralOff &&
    maxLtv &&
    maxLtv > 0
      ? net.negated().div(maxLtv).toFixed(2, BigNumber.ROUND_CEIL)
      : undefined;
  // Liquidity caps the loan, not the risk limit of the position.
  const limit = BigNumber.maximum(
    0,
    facts.liquidity === undefined
      ? credit
      : BigNumber.minimum(credit, facts.liquidity),
  );
  return { credit, limit, supplyThreshold };
}

export function getLoanRouteMetrics({
  route,
  facts,
  collateralAmount,
  borrowAmount,
  ltvStage,
  comparesPair = false,
}: {
  route: ILoanRoute;
  facts?: ILoanRouteFacts;
  collateralAmount: string;
  borrowAmount: string;
  // The chosen LTV, a fraction; none once the loan is typed by hand
  ltvStage?: number;
  // Compare the new supply and loan alone. Risk and capacity always use
  // the full position, including the account's existing collateral and debt.
  comparesPair?: boolean;
}): ILoanRouteMetrics {
  const supplyTokens = toDecimal(collateralAmount);
  const loanTokens = toDecimal(borrowAmount);
  const collateral = supplyTokens.toNumber();
  const loan = loanTokens.toNumber();
  const wantsLoan = loan > 0 || (collateral > 0 && (ltvStage ?? 0) > 0);
  const { supplyApy } = route.collateral;
  const liquidationLtv = facts?.liquidationLtv;
  const { borrowApy } = route.borrow;
  const borrowFactor =
    facts?.borrowPower?.borrowFactor ?? route.borrow.borrowFactor;
  const maxLtv =
    facts?.maxLtv === 0 ? 0 : (facts?.borrowPower?.maxLtv ?? facts?.maxLtv);
  const collateralPrice = facts?.collateralPrice;
  const borrowPrice = facts?.borrowPrice;
  const hasPrices = (collateralPrice ?? 0) > 0 && (borrowPrice ?? 0) > 0;
  const collateralValue = hasPrices ? collateral * (collateralPrice ?? 0) : 0;
  const loanValue = hasPrices ? loan * (borrowPrice ?? 0) : 0;
  // What the new supply adds to what backs loans: nothing while the
  // collateral's switch is off. It still earns its supply rate
  const backingValue = facts?.collateralOff ? 0 : collateralValue;

  const metrics: ILoanRouteMetrics = {};
  const buffer = facts?.borrowPower ? facts.borrowPower.bufferRatio : '0';
  const pairMaxLtv =
    maxLtv !== undefined && buffer !== undefined
      ? new BigNumber(maxLtv)
          .times(new BigNumber(1).minus(buffer))
          .div(borrowFactor)
          .toNumber()
      : undefined;
  let exceedsCredit = false;
  // A position in the market: its Net APY now, and after the plan joins it
  const hasPositionYield =
    Boolean(facts) &&
    ((facts?.positionNetValue ?? 0) !== 0 ||
      (facts?.positionAnnualNet ?? 0) !== 0);
  if (hasPositionYield && facts) {
    metrics.netApyBefore = toLoanPositionNetApy({
      netValue: facts.positionNetValue,
      annualNet: facts.positionAnnualNet,
    });
  }
  if (collateralValue > 0 || loanValue > 0) {
    let netValue: number;
    let annualNet: number;
    if (comparesPair) {
      // Subtract before rounding: the plan's net input and income can both
      // be tiny differences between nearly equal amounts.
      const supplied = supplyTokens.times(collateralPrice ?? 0);
      const borrowed = loanTokens.times(borrowPrice ?? 0);
      netValue = supplied.minus(borrowed).toNumber();
      annualNet = supplied
        .times(supplyApy)
        .minus(borrowed.times(borrowApy))
        .shiftedBy(-2)
        .toNumber();
    } else {
      netValue = collateralValue - loanValue;
      annualNet = (collateralValue * supplyApy - loanValue * borrowApy) / 100;
    }
    metrics.annualNet = annualNet;
    metrics.netApy =
      !comparesPair && hasPositionYield && facts
        ? toLoanPositionNetApy({
            netValue: facts.positionNetValue + netValue,
            annualNet: facts.positionAnnualNet + annualNet,
          })
        : toLoanPositionNetApy({ netValue, annualNet });
    if (backingValue > 0) {
      metrics.ltv = loanValue / backingValue;
    }
  } else if (hasPositionYield && !comparesPair) {
    // Nothing typed: the position as it is
    metrics.netApy = metrics.netApyBefore;
  } else if (!comparesPair || (collateral === 0 && loan === 0)) {
    // A typed plan without prices has no comparable rate.
    const ltv = ltvStage ?? EARN_DESKTOP_LOAN_LTV;
    metrics.netApy = getLoanNetApy({ supplyApy, borrowApy, ltv });
    metrics.ltv = ltv;
  }

  if (facts && hasPrices) {
    if (facts.debt > 0) {
      metrics.healthFactorBefore = facts.weightedCollateral / facts.debt;
    }
    const weighted =
      facts.weightedCollateral + backingValue * (liquidationLtv ?? 0);
    const debt = facts.debt + loanValue * borrowFactor;
    if (debt > 0 && (backingValue === 0 || liquidationLtv !== undefined)) {
      metrics.healthFactor = weighted / debt;
      const units = facts.collateralSupplied + collateral;
      const otherWeighted = facts.weightedCollateral - facts.collateralWeighted;
      if (
        !facts.collateralOff &&
        units > 0 &&
        liquidationLtv !== undefined &&
        liquidationLtv > 0
      ) {
        const price = (debt - otherWeighted) / (units * liquidationLtv);
        metrics.liquidationPrice = price > 0 ? price : undefined;
      }
    }
    const capacity = borrowPrice
      ? getLoanCapacity({
          facts,
          supply: supplyTokens.times(collateralPrice ?? 0),
          maxLtv,
          borrowFactor,
          borrowPrice,
        })
      : undefined;
    if (capacity && borrowPrice) {
      const maximum = capacity.limit.div(borrowPrice);
      metrics.maxBorrow = maximum.toNumber();
      metrics.availableAmount = maximum
        .decimalPlaces(Math.min(route.borrow.decimals, 8), BigNumber.ROUND_DOWN)
        .toFixed();
      metrics.supplyThreshold = capacity.supplyThreshold;
      exceedsCredit = loanTokens.times(borrowPrice).gt(capacity.credit);
    }
    // The market pools the account's collateral and debt: the new loan's
    // LTV is the whole position's. Its limit is what the account can borrow
    // now plus what the new collateral adds
    if (facts.collateralValue > 0 || facts.debtValue > 0) {
      const value = facts.collateralValue + backingValue;
      if (facts.collateralValue > 0) {
        metrics.ltvBefore = facts.debtValue / facts.collateralValue;
      }
      metrics.ltv =
        value > 0 ? (facts.debtValue + loanValue) / value : undefined;
      if (capacity && value > 0) {
        metrics.maxLtv = BigNumber.maximum(
          0,
          capacity.credit.plus(facts.debtValue),
        )
          .div(value)
          .toNumber();
      }
    } else if (capacity) {
      metrics.maxLtv = pairMaxLtv;
    }
  }

  if (facts && !facts.hasAccount) {
    metrics.block = { kind: 'account' };
  } else if (facts && !facts.canBorrowHere) {
    metrics.block = { kind: 'borrowable', eModeLabel: facts.eModeLabel };
  } else if (
    loan > 0 &&
    facts?.collateralOff &&
    // A supply typed to back the loan wouldn't; a loan the rest of the
    // position covers doesn't need it
    (collateral > 0 || exceedsCredit)
  ) {
    metrics.block = { kind: 'collateralOff' };
  } else if (
    wantsLoan &&
    (!facts ||
      !hasPrices ||
      metrics.maxBorrow === undefined ||
      // A new supply backs the loan only at its known LTVs
      (collateral > 0 &&
        (facts.maxLtv === undefined || liquidationLtv === undefined)))
  ) {
    // No loan goes in unchecked: one against the position alone is held to
    // what the account can borrow now, which needs the prices too
    metrics.block = { kind: 'dataUnavailable' };
  } else if (
    wantsLoan &&
    facts?.liquidity !== undefined &&
    (facts.liquidity === 0 ||
      loanTokens.times(borrowPrice ?? 0).gt(facts.liquidity)) &&
    !metrics.supplyThreshold
  ) {
    metrics.block = { kind: 'liquidity', liquidity: facts.liquidity };
  } else if (facts && loan > 0 && metrics.maxBorrow !== undefined) {
    if (exceedsCredit) {
      const limit = metrics.maxLtv ?? pairMaxLtv;
      // Over the limit with no Max LTV to name: the figures are missing
      metrics.block =
        limit === undefined
          ? { kind: 'dataUnavailable' }
          : { kind: 'maxLtv', maxLtv: limit, ltv: metrics.ltv };
    }
  } else if (
    facts &&
    pairMaxLtv !== undefined &&
    collateral <= 0 &&
    facts.collateralValue <= 0 &&
    facts.debtValue <= 0 &&
    (ltvStage ?? 0) > pairMaxLtv
  ) {
    // Before amounts are typed only a fresh pair is held to its limit: a
    // position's spare room may take more
    metrics.block = { kind: 'maxLtv', maxLtv: pairMaxLtv, ltv: ltvStage };
  }
  return metrics;
}

/**
 * A market's card. Until a loan is typed (or the bar moved) the markets
 * compare the pair at a reference loan, half the collateral's value as the
 * Loans list compares pairs: the collateral typed with that loan, or with
 * nothing typed the pair's own Net APY at that LTV. Once there is a loan,
 * the plan as typed
 */
export function getLoanCardMetrics({
  route,
  facts,
  collateralAmount,
  borrowAmount,
  ltvStage,
  isReference,
}: {
  route: ILoanRoute;
  facts?: ILoanRouteFacts;
  collateralAmount: string;
  borrowAmount: string;
  ltvStage?: number;
  isReference: boolean;
}): ILoanRouteMetrics {
  if (!isReference) {
    return getLoanRouteMetrics({
      route,
      facts,
      collateralAmount,
      borrowAmount,
      ltvStage,
      comparesPair:
        toNumber(collateralAmount) > 0 || toNumber(borrowAmount) > 0,
    });
  }
  return getLoanRouteMetrics({
    route,
    facts,
    collateralAmount,
    borrowAmount: getLoanForLtv({
      collateralAmount,
      ltv: EARN_DESKTOP_LOAN_LTV,
      collateralPrice: facts?.collateralPrice,
      borrowPrice: facts?.borrowPrice,
      decimals: route.borrow.decimals,
    }),
    ltvStage: EARN_DESKTOP_LOAN_LTV,
    comparesPair: true,
  });
}

/**
 * Whether a market's reason stops the plan as typed. A supply alone goes in
 * wherever the account can use the network: why the market can't lend then
 * only informs
 */
export function isLoanPlanStopped(
  block: ILoanRouteBlock | undefined,
  isSupplyAlone: boolean,
) {
  if (!block) {
    return false;
  }
  return !isSupplyAlone || block.kind === 'account';
}

/**
 * Available markets first, then gains before losses. Within each group
 * compare the cards' unrounded rates, then yearly amounts separately.
 */
export function rankLoanRoutes<
  T extends { route: ILoanRoute; metrics: ILoanRouteMetrics },
>(items: T[]): T[] {
  const score = (item: T) =>
    item.metrics.netApy ?? item.metrics.annualNet ?? Number.NEGATIVE_INFINITY;
  return items.toSorted(
    (a, b) =>
      Number(Boolean(a.metrics.block)) - Number(Boolean(b.metrics.block)) ||
      Math.sign(score(b)) - Math.sign(score(a)) ||
      Number(a.metrics.netApy === undefined) -
        Number(b.metrics.netApy === undefined) ||
      score(b) - score(a) ||
      a.route.marketLabel.localeCompare(b.route.marketLabel),
  );
}

// The LTV bar moves in whole percents, ten at a time with Shift; what is
// borrowed already and Max LTV are stops of their own
export const LOAN_LTV_STEP = 0.01;
export const LOAN_LTV_STEP_LARGE = 0.1;

type ILoanLtvBounds = { lower: number; upper: number };

const clampLtv = (value: number, { lower, upper }: ILoanLtvBounds) =>
  Math.max(lower, Math.min(upper, value));

/** Where a press or a drag on the bar lands: the nearest whole percent */
export function snapLoanLtv(value: number, bounds: ILoanLtvBounds) {
  return clampLtv(Math.round(value / LOAN_LTV_STEP) * LOAN_LTV_STEP, bounds);
}

/**
 * A key's move: to the next step up or down, so 51.90% goes to 52% or 51%,
 * not to 52.90%
 */
export function stepLoanLtv(
  value: number,
  {
    step,
    direction,
    ...bounds
  }: ILoanLtvBounds & { step: number; direction: 1 | -1 },
) {
  const next =
    direction > 0
      ? (Math.floor(value / step + 1e-6) + 1) * step
      : (Math.ceil(value / step - 1e-6) - 1) * step;
  return clampLtv(next, bounds);
}

/**
 * Past the cap the bar draws (Max LTV): the bar dims there and the LTV's
 * figure turns red, by the same rule
 */
/** Whether an amount takes no more decimals than its token: the run turns any other down */
export function fitsLoanDecimals(amount: string, decimals: number) {
  const value = new BigNumber(amount);
  return !value.isFinite() || (value.decimalPlaces() ?? 0) <= decimals;
}

/** An amount cut to a token's decimals, rounded down; as it was where it fits */
export function cutLoanAmount(amount: string, decimals: number) {
  return fitsLoanDecimals(amount, decimals)
    ? amount
    : new BigNumber(amount)
        .decimalPlaces(decimals, BigNumber.ROUND_DOWN)
        .toFixed();
}

export function isLoanLtvOverCap(value?: number, cap?: number) {
  return value !== undefined && cap !== undefined && value > cap + 1e-9;
}

// Half the last place an LTV shows (two)
const LOAN_LTV_TOLERANCE = 5e-5;

/**
 * The fewest places a loan the bar sets can round down to while the LTV it
 * gives still reads as the one set: 3.7016 USDT on $7 of collateral, 4,999.5
 * on $10,000, whole tokens past that. Never more than the token's own (8 at
 * most)
 */
export function getLoanPlaces({
  collateralValue,
  borrowPrice,
  decimals,
}: {
  // All the collateral the loan is measured against, in the currency
  collateralValue: number;
  borrowPrice: number;
  decimals: number;
}) {
  const most = Math.min(decimals, 8);
  const unit = (LOAN_LTV_TOLERANCE * collateralValue) / borrowPrice;
  if (!Number.isFinite(unit) || unit <= 0) {
    return most;
  }
  return Math.max(0, Math.min(most, -Math.floor(Math.log10(unit))));
}

const roundLoan = (amount: BigNumber, places: number) => {
  const rounded = amount.decimalPlaces(places, BigNumber.ROUND_DOWN);
  return rounded.gt(0) ? rounded.toFixed() : '';
};

/**
 * The loan that brings the market's whole position to an LTV: what all its
 * collateral after the supply allows at that LTV, less the debt already
 * there, in the loan's units, as round as the LTV allows. None at or below
 * the debt already there
 */
export function getLoanForPositionLtv({
  ltv,
  collateralValue,
  debtValue,
  newCollateralValue,
  borrowPrice,
  decimals,
  availableAmount,
}: {
  ltv: number;
  // The position's, in the currency
  collateralValue: number;
  debtValue: number;
  newCollateralValue: number;
  borrowPrice?: number;
  decimals: number;
  availableAmount?: string;
}) {
  const allCollateral = collateralValue + newCollateralValue;
  const loanValue = ltv * allCollateral - debtValue;
  if (!borrowPrice || !Number.isFinite(loanValue) || loanValue <= 0) {
    return '';
  }
  const amount = new BigNumber(loanValue).div(borrowPrice);
  if (availableAmount !== undefined && amount.gte(availableAmount)) {
    return availableAmount === '0' ? '' : availableAmount;
  }
  return roundLoan(
    amount,
    getLoanPlaces({ collateralValue: allCollateral, borrowPrice, decimals }),
  );
}

// The prices a dragged LTV bar writes its loan in: the market whose bar is
// on screen (the one held, else the one picked). Another market's stand in
// only while none is picked, so no bar takes a loan in another market's
// prices (LOANS-26)
export function pickLoanBarPrices<TRoute extends { key: string }, TFacts>({
  routes,
  byRoute,
  heldKey,
  pickedKey,
  fallback,
}: {
  routes: TRoute[];
  byRoute: ReadonlyMap<string, TFacts>;
  heldKey?: string;
  pickedKey?: string;
  fallback?: { route: TRoute; facts: TFacts };
}): { route: TRoute; facts: TFacts } | undefined {
  const key = heldKey ?? pickedKey;
  const route = key ? routes.find((item) => item.key === key) : undefined;
  if (!route) return fallback;
  const facts = byRoute.get(route.key);
  return facts ? { route, facts } : undefined;
}

// The LTV bar, as fractions of the collateral after the supply
export type ILoanLtvBar = {
  // The debt already in the market: the bar starts there
  used: number;
  // With this loan
  value: number;
  // The most the position may borrow to
  cap?: number;
  // Where the market starts selling collateral
  liquidation?: number;
  // Nothing backs a loan yet: a fresh pair's plan at the LTV chosen
  isPreview: boolean;
};

export function getLoanLtvBar({
  route,
  facts,
  maxLtv,
  newCollateralValue,
  loanValue,
  previewLtv,
}: {
  route: ILoanRoute;
  facts?: ILoanRouteFacts;
  maxLtv?: number;
  newCollateralValue: number;
  loanValue: number;
  previewLtv: number;
}): ILoanLtvBar {
  const liquidationLtv = facts
    ? facts.liquidationLtv
    : route.collateral.liquidationLtv;
  const borrowFactor =
    facts?.borrowPower?.borrowFactor ?? route.borrow.borrowFactor;
  // A supply backs nothing while the collateral's switch is off, as in
  // getLoanRouteMetrics
  const backingValue = facts?.collateralOff ? 0 : newCollateralValue;
  const collateral = (facts?.collateralValue ?? 0) + backingValue;
  if (collateral <= 0) {
    return {
      used: 0,
      value: previewLtv,
      cap: maxLtv,
      liquidation:
        liquidationLtv !== undefined && liquidationLtv > 0
          ? liquidationLtv / borrowFactor
          : undefined,
      isPreview: true,
    };
  }
  const debt = facts?.debtValue ?? 0;
  const debtAfter = debt + loanValue;
  // The health factor reaches 1 where the weighted collateral meets the
  // debt at its borrow factors: at face value, this LTV
  const weighted =
    (facts?.weightedCollateral ?? 0) + backingValue * (liquidationLtv ?? 0);
  const adjustedDebt = (facts?.debt ?? 0) + loanValue * borrowFactor;
  const liquidation =
    adjustedDebt > 0
      ? (weighted / collateral) * (debtAfter / adjustedDebt)
      : weighted / collateral / borrowFactor;
  return {
    used: debt / collateral,
    value: debtAfter / collateral,
    cap: maxLtv,
    liquidation:
      liquidation > 0 && (backingValue === 0 || liquidationLtv !== undefined)
        ? liquidation
        : undefined,
    isPreview: false,
  };
}

/**
 * The loan for a share of the collateral's value, in the loan's units, as
 * round as the LTV allows
 */
export function getLoanForLtv({
  collateralAmount,
  ltv,
  collateralPrice,
  borrowPrice,
  decimals,
}: {
  collateralAmount: string;
  ltv: number;
  collateralPrice?: number;
  borrowPrice?: number;
  decimals: number;
}) {
  const collateral = new BigNumber(collateralAmount);
  if (
    !collateral.isFinite() ||
    collateral.lte(0) ||
    !collateralPrice ||
    !borrowPrice
  ) {
    return '';
  }
  const collateralValue = collateral.times(collateralPrice);
  return roundLoan(
    collateralValue.times(ltv).div(borrowPrice),
    getLoanPlaces({
      collateralValue: collateralValue.toNumber(),
      borrowPrice,
      decimals,
    }),
  );
}

// ---------- Pay with ----------

/**
 * What comes before a market's supply: nothing where Pay with pays with the
 * collateral there (or its wrapped twin, which the market takes too), a swap
 * where it pays with another token on the market's network, a bridge from any
 * other network, a swap on the way where it is another token (11-05)
 */
export type ILoanPayPath = 'direct' | 'swap' | 'bridge';

type ILoanPayCandidate = {
  networkId: string;
  token: { symbol: string };
  amount: string;
  // '0' where the value isn't known in USD
  fiatValueUsd: string;
};

/**
 * Where Pay with starts for a market's collateral: the wallet's largest
 * holding of it on the market's network (its wrapped twin counts), else its
 * largest holding there, which a swap turns into it. With nothing held
 * there, the same order on every network: a bridge, which the window can't
 * run yet (LOANS-01). Holdings of equal value keep the list's order
 */
export function pickLoanPayToken<T extends ILoanPayCandidate>(
  tokens: T[],
  collateralSymbol: string,
  marketNetworkId?: string,
): T | undefined {
  const byValue = (a: T, b: T) =>
    new BigNumber(b.fiatValueUsd).comparedTo(a.fiatValueUsd) ?? 0;
  // One asset's amounts compare where no value is known
  const byAmount = (a: T, b: T) =>
    new BigNumber(b.amount).comparedTo(a.amount) ?? 0;
  const pickAmong = (candidates: T[]) => {
    const same = collateralSymbol
      ? candidates
          .filter((item) =>
            isSameLoanAsset(item.token.symbol, collateralSymbol),
          )
          .toSorted((a, b) => byValue(a, b) || byAmount(a, b))
      : [];
    return same[0] ?? candidates.toSorted(byValue)[0];
  };
  const onMarketNetwork = marketNetworkId
    ? pickAmong(tokens.filter((item) => item.networkId === marketNetworkId))
    : undefined;
  return onMarketNetwork ?? pickAmong(tokens);
}

// ---------- What a press runs ----------

export type ILoanStep = 'swap' | 'bridge' | 'approve' | 'supply' | 'borrow';

/**
 * The steps one press runs, in the button's order: the swap or the bridge
 * where Pay with pays with something other than the collateral there, the
 * approval once the run finds the collateral needs one, the supply where
 * collateral is typed, the loan where one is. With nothing typed yet, the
 * window's own: a supply, then a loan
 */
export function getLoanSteps({
  hasCollateral,
  hasLoan,
  conversion,
  hasApproval,
  emptyFormBorrowLimit,
}: {
  hasCollateral: boolean;
  hasLoan: boolean;
  // Only the idle button previews borrowing against existing collateral.
  emptyFormBorrowLimit?: string;
  // What brings the collateral first: a swap, or a bridge from another
  // network; none where the wallet pays with the collateral itself
  conversion?: Exclude<ILoanPayPath, 'direct'>;
  hasApproval: boolean;
}): ILoanStep[] {
  if (!hasCollateral && !hasLoan) {
    if (toDecimal(emptyFormBorrowLimit).gt(0)) return ['borrow'];
    return conversion ? [conversion, 'supply', 'borrow'] : ['supply', 'borrow'];
  }
  const steps: ILoanStep[] = [];
  if (hasCollateral) {
    // The allowance is read once the swap or the bridge has brought the
    // collateral
    if (conversion) {
      steps.push(conversion);
    } else if (hasApproval) {
      steps.push('approve');
    }
    steps.push('supply');
  }
  if (hasLoan) {
    steps.push('borrow');
  }
  return steps;
}

// What came of a sent transaction: final either way, or still pending once
// the wait for it ran out
export type ILoanTxOutcome = 'landed' | 'failed' | 'pending';

export function toLoanTxOutcome(
  status: EOnChainHistoryTxStatus | undefined,
): ILoanTxOutcome {
  if (status === EOnChainHistoryTxStatus.Success) {
    return 'landed';
  }
  return status === EOnChainHistoryTxStatus.Failed ? 'failed' : 'pending';
}

// A press's supply: turned down at the wallet's confirm, or sent and then
// as its transaction came out
export type ILoanSupplyOutcome = 'rejected' | ILoanTxOutcome;

export type ILoanRunAfterSupply =
  | 'idle'
  | 'failed'
  | 'pending'
  | 'done'
  | 'borrowReady'
  | 'borrow';

/**
 * Where a press goes once its supply is settled. A rejected or failed supply
 * put nothing in: the form is back with its amounts, a failure says so. A
 * supply alone is done once it went out; a plan's loan follows a landed
 * supply and is left to the form while the supply is still pending
 */
export function getLoanRunAfterSupply({
  outcome,
  hasLoan,
}: {
  outcome: ILoanSupplyOutcome;
  hasLoan: boolean;
}): ILoanRunAfterSupply {
  if (outcome === 'rejected') {
    return 'idle';
  }
  if (outcome === 'failed') {
    return 'failed';
  }
  if (outcome === 'pending') {
    return 'pending';
  }
  if (!hasLoan) {
    return 'done';
  }
  return 'borrow';
}

/** A server figure such as "79,594.7677" or "73.00%" as a number */
export function parseLoanFigure(text?: string) {
  if (!text) return undefined;
  const value = text.trim().replaceAll(',', '').replace(/%$/, '');
  const compressed = /^0\.0<subscripts>(\d{1,3})<\/subscripts>([1-9]\d*)$/.exec(
    value,
  );
  if (compressed) {
    const [, leadingZeros, digits] = compressed;
    return Number(`0.${'0'.repeat(Number(leadingZeros))}${digits}`);
  }
  if (!/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Whether the observed position includes a confirmed supply. */
export function hasLoanSupplySettled({
  before,
  amount,
  current,
}: {
  before?: string;
  amount?: string;
  current?: string;
}): boolean {
  const previous = new BigNumber(before ?? '');
  const supplied = new BigNumber(amount ?? '');
  return (
    previous.isFinite() &&
    previous.gte(0) &&
    supplied.isFinite() &&
    supplied.gt(0) &&
    current !== undefined &&
    new BigNumber(current).isFinite() &&
    new BigNumber(current).gte(previous.plus(supplied.times('0.999')))
  );
}

type ILoanOperationOwner = {
  route: ILoanRoute;
  networkAccountId: string;
  accountAddress: string;
};

type ILoanOperationStep = 'approval' | 'supply' | 'delegation' | 'borrow';

// Always claim the shared native scope for new Aave supplies. Older builds
// could use the ERC20 scope, including in a borrow's source receipt. Read
// that exact scope from either entrance and settle it in place.
export function loanOperationKeys(
  { route, networkAccountId, accountAddress }: ILoanOperationOwner,
  step: ILoanOperationStep,
): [string] | [string, string] {
  const { market, collateral } = route;
  const { networkId } = market;
  const key = (reserve: string) =>
    JSON.stringify([
      'loan-operation',
      step,
      networkAccountId,
      networkId,
      normalizeTaskAccountAddress(networkId, accountAddress),
      market.provider.toLowerCase(),
      normalizeTaskAccountAddress(networkId, market.marketAddress),
      normalizeTaskAccountAddress(networkId, reserve),
    ]);
  if (step === 'borrow' || step === 'delegation')
    return [key(route.borrow.reserveAddress)];
  if (isAaveWrappedNativeCollateralRoute(route))
    return [key(''), key(collateral.reserveAddress)];
  if (
    !collateral.address &&
    shouldUseAaveNativeGateway({
      networkId,
      providerName: market.provider,
      reserveAddress: collateral.reserveAddress,
    })
  ) {
    const wrapped = wrappedTokens.find((item) => item.networkId === networkId);
    if (wrapped) return [key(''), key(wrapped.address)];
  }
  return [key(collateral.reserveAddress)];
}

export function loanOperationKey(
  owner: ILoanOperationOwner,
  step: ILoanOperationStep,
) {
  return loanOperationKeys(owner, step)[0];
}
