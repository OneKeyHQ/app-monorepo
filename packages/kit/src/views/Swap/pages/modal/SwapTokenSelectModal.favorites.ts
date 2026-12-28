import BigNumber from 'bignumber.js';

import { getIssuerLabel } from '@onekeyhq/kit/src/utils/stockIssuerLabel';
import {
  findLegacyMarketWatchlistItem,
  getMarketWatchlistKey,
  isLegacyNativeFavorite,
} from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import { createTimeoutPromise } from '@onekeyhq/shared/src/utils/promiseUtils';
import type {
  IMarketAssetDetailData,
  IMarketAssetVariant,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';
import type {
  IMarketBasicConfigToken,
  IMarketStockPublicItem,
  IMarketStockTokenVariant,
} from '@onekeyhq/shared/types/marketV2';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { toRecommendWatchlistItem } from '../../../Market/utils/mapRecommendTokensToWatchlistItems';
import { mergeSwapSearchTokenBalance } from '../../hooks/useSwapTokens.utils';

import type { ISwapTokenListGroup } from './SwapTokenSelectModal.nativeList';

type ISwapTokenIdentity = Pick<
  ISwapToken,
  'networkId' | 'contractAddress' | 'isNative'
>;

// Favorites without wallet holdings need one token detail request each.
export const SWAP_FAVORITE_TOKEN_LOOKUP_LIMIT = 100;
// Tokens offered as a first batch of favorites while the user has none.
export const SWAP_FAVORITE_SUGGESTION_LIMIT = 4;

/**
 * The favorites of Market's watchlist that Swap can show, in watchlist order:
 * per-contract items, and assets and stocks, which Swap lists by their tokens.
 * Perps have no Swap token.
 */
export function getSwapWatchlistFavorites(
  watchList: IMarketWatchListItemV2[],
): IMarketWatchListItemV2[] {
  return watchList.filter(
    (item) =>
      !item.perpsCoin && Boolean(item.assetId || item.stockId || item.chainId),
  );
}

/** An asset or stock favorite: Market keeps it without a contract. */
export function isSwapListingFavorite(favorite: IMarketWatchListItemV2) {
  return Boolean(favorite.assetId || favorite.stockId);
}

/** One token of an asset or stock, as the per-contract favorite it would be. */
export type ISwapFavoriteListingToken = {
  favorite: IMarketWatchListItemV2;
  // Who issues a stock's token.
  issuer?: string;
};

/** What an asset or stock favorite stands for in Swap. */
export type ISwapFavoriteListing = {
  symbol: string;
  name: string;
  logoURI?: string;
  // In the listing's own order.
  tokens: ISwapFavoriteListingToken[];
};

export function buildSwapFavoriteAssetListing({
  asset,
  selectedVariant,
  variants,
}: Pick<IMarketAssetDetailData, 'asset' | 'variants'> &
  Partial<
    Pick<IMarketAssetDetailData, 'selectedVariant'>
  >): ISwapFavoriteListing {
  const tokens = variants.map((variant) => toAssetListingToken(variant));
  // Market matches a coin against the selected variant as well, which the
  // variants may leave out: Swap saves such a coin by asset too.
  if (selectedVariant) {
    const selected = toAssetListingToken(selectedVariant);
    const selectedKey = getMarketWatchlistKey(selected.favorite);
    if (
      !tokens.some(
        ({ favorite }) => getMarketWatchlistKey(favorite) === selectedKey,
      )
    ) {
      tokens.unshift(selected);
    }
  }
  return {
    symbol: asset.symbol,
    name: asset.name,
    logoURI: asset.logoUrl || undefined,
    tokens,
  };
}

function toAssetListingToken(
  variant: IMarketAssetVariant,
): ISwapFavoriteListingToken {
  return {
    favorite: {
      chainId: variant.networkId,
      contractAddress: variant.tokenAddress,
      isNative: variant.isNative,
    },
  };
}

export function buildSwapFavoriteStockListing({
  stock,
  variants,
}: {
  stock: Pick<IMarketStockPublicItem, 'symbol' | 'name' | 'logoUrl'>;
  variants: Pick<
    IMarketStockTokenVariant,
    'networkId' | 'contractAddress' | 'issuer'
  >[];
}): ISwapFavoriteListing {
  return {
    symbol: stock.symbol,
    name: stock.name,
    logoURI: stock.logoUrl || undefined,
    tokens: variants.map((variant) => ({
      favorite: {
        chainId: variant.networkId,
        contractAddress: variant.contractAddress,
        isNative: false,
      },
      issuer: variant.issuer,
    })),
  };
}

type ISwapFavoriteSuggestion = Pick<
  IMarketBasicConfigToken,
  'chainId' | 'contractAddress' | 'isNative' | 'assetId' | 'stockId'
>;

/**
 * The favorite Swap saves for a recommended token. A mainstream coin is saved
 * by asset, as Market's own recommendations save it, so Market stars it too.
 * Any other token is saved per contract, with an empty address for a
 * network's own coin.
 */
export function buildSwapFavoriteSuggestionItem(
  token: ISwapFavoriteSuggestion,
): IMarketWatchListItemV2 {
  if (token.assetId?.trim()) {
    return toRecommendWatchlistItem(token);
  }
  return {
    chainId: token.chainId,
    contractAddress: token.contractAddress,
    isNative: token.isNative || !token.contractAddress,
  };
}

/**
 * What to offer a user without favorites: the head of Market's recommended
 * tokens. Stocks and tokens of networks Swap does not offer are left out.
 */
export function getSwapFavoriteSuggestions<T extends ISwapFavoriteSuggestion>({
  recommendedTokens,
  networks,
  limit = SWAP_FAVORITE_SUGGESTION_LIMIT,
}: {
  recommendedTokens: T[];
  networks: ISwapNetwork[];
  limit?: number;
}): T[] {
  const networkIds = new Set(
    networks
      .filter((network) => !network.isAllNetworks)
      .map((network) => network.networkId),
  );
  const suggestions = new Map<string, T>();
  recommendedTokens.forEach((token) => {
    if (token.stockId || !networkIds.has(token.chainId)) {
      return;
    }
    const key = getMarketWatchlistKey(buildSwapFavoriteSuggestionItem(token));
    if (!suggestions.has(key)) {
      suggestions.set(key, token);
    }
  });
  return [...suggestions.values()].slice(0, limit);
}

/** A listing of the one token an asset favorite was saved from. */
export function buildSwapFavoriteTokenListing(
  token: ISwapTokenIdentity & Pick<ISwapToken, 'symbol' | 'name' | 'logoURI'>,
): ISwapFavoriteListing {
  return {
    symbol: token.symbol,
    name: token.name ?? token.symbol,
    logoURI: token.logoURI,
    tokens: [{ favorite: buildSwapFavoriteWatchlistItem(token) }],
  };
}

/**
 * Market's listings, with the listing of the token each asset favorite was
 * saved from in this session (`savedFromTokens`, by watchlist key). Rows use
 * it only where Market's listing could not be loaded, so a row never stands
 * in for a listing still on its way; matching a token to its favorites also
 * uses it while Market's listing is unknown.
 */
export function withSwapSavedFromListings({
  listings,
  savedFromTokens,
}: {
  listings: ReadonlyMap<string, ISwapFavoriteListing | null>;
  savedFromTokens: ReadonlyMap<string, ISwapFavoriteListing>;
}): {
  rowListings: ReadonlyMap<string, ISwapFavoriteListing | null>;
  knownListings: ReadonlyMap<string, ISwapFavoriteListing | null>;
} {
  if (!savedFromTokens.size) {
    return { rowListings: listings, knownListings: listings };
  }
  return {
    rowListings: new Map(
      [...listings].map(([key, listing]) => [
        key,
        listing ?? savedFromTokens.get(key) ?? null,
      ]),
    ),
    knownListings: new Map([
      ...savedFromTokens,
      ...[...listings].filter(([, listing]) => listing),
    ]),
  };
}

/** The item Market's own star writes for this token. */
export function buildSwapFavoriteWatchlistItem(token: ISwapTokenIdentity) {
  return {
    chainId: token.networkId,
    contractAddress: token.contractAddress,
    isNative: Boolean(token.isNative),
  };
}

/**
 * The favorite a token is saved as. Market saves a native coin of a Top Coins
 * asset as that asset, so Swap does too, or Market would list the coin twice.
 */
const SWAP_FAVORITE_ASSET_LOOKUP_TIMEOUT_MS = 2000;

export async function resolveSwapFavoriteWatchlistItem(
  token: ISwapTokenIdentity & Pick<ISwapToken, 'symbol'>,
  resolveNativeAssetId: (native: {
    networkId: string;
    symbol: string;
  }) => Promise<string | undefined>,
): Promise<IMarketWatchListItemV2> {
  // Market's lookup throws on a failure and can stall: the favorite then
  // falls back to the token rather than wait.
  const assetId = token.isNative
    ? await createTimeoutPromise<string | undefined>({
        timeout: SWAP_FAVORITE_ASSET_LOOKUP_TIMEOUT_MS,
        timeoutResult: undefined,
        asyncFunc: () =>
          resolveNativeAssetId({
            networkId: token.networkId,
            symbol: token.symbol,
          }).catch(() => undefined),
      })
    : undefined;
  return assetId
    ? { chainId: '', contractAddress: '', assetId }
    : buildSwapFavoriteWatchlistItem(token);
}

/** The saved favorite for a token, matched the way Market matches it. */
export function findSwapTokenFavorite(
  favorites: IMarketWatchListItemV2[],
  token: ISwapTokenIdentity,
) {
  return findLegacyMarketWatchlistItem(favorites, {
    networkId: token.networkId,
    tokenAddress: token.contractAddress,
    isNative: Boolean(token.isNative),
  });
}

/**
 * Every saved favorite for a token: Market can hold a network's own coin
 * under two address aliases.
 */
export function findSwapTokenFavorites(
  favorites: IMarketWatchListItemV2[],
  token: ISwapTokenIdentity,
) {
  const found: IMarketWatchListItemV2[] = [];
  let rest = favorites;
  let saved = findSwapTokenFavorite(rest, token);
  while (saved) {
    const alias = saved;
    found.push(alias);
    rest = rest.filter((item) => item !== alias);
    saved = findSwapTokenFavorite(rest, token);
  }
  return found;
}

export function getSwapTokenFavoriteKey(token: ISwapTokenIdentity) {
  return getMarketWatchlistKey(buildSwapFavoriteWatchlistItem(token));
}

/** The Swap token a favorite stands for, picked from tokens on any network. */
export function findSwapFavoriteToken(
  tokens: ISwapToken[],
  favorite: IMarketWatchListItemV2,
) {
  const networkTokens = tokens.filter(
    (token) => token.networkId === favorite.chainId,
  );
  const key = getMarketWatchlistKey(favorite);
  // Market may have saved a native token under an address alias.
  return (
    networkTokens.find((token) => getSwapTokenFavoriteKey(token) === key) ??
    (isLegacyNativeFavorite(favorite)
      ? networkTokens.find((token) => token.isNative)
      : undefined)
  );
}

export type ISwapFavoriteGroupMember = {
  token: ISwapToken;
  issuer?: string;
  networkName?: string;
};

/**
 * A row of the Favorites view, with the watchlist item that puts it there.
 * A favorite with one Swap token is that token; an asset or stock traded as
 * several tokens is a group of them.
 */
export type ISwapFavoriteEntry =
  | {
      kind: 'token';
      favorite: IMarketWatchListItemV2;
      // Later favorites that stand for the same token and share this row.
      aliases: IMarketWatchListItemV2[];
      token: ISwapToken;
    }
  | {
      kind: 'group';
      favorite: IMarketWatchListItemV2;
      symbol: string;
      name: string;
      logoURI?: string;
      // Held tokens first, by value; the rest in the listing's own order.
      members: ISwapFavoriteGroupMember[];
    };

function getHeldValue(token: ISwapToken) {
  const value = new BigNumber(token.fiatValue ?? 0);
  return value.isFinite() ? value : new BigNumber(0);
}

/**
 * Builds the Favorites rows in watchlist order.
 *
 * `listings` holds what each asset or stock favorite stands for, and
 * `tokenDetails` looked-up token metadata, both by watchlist key; `null`
 * marks one Swap could not resolve. A favorite that still needs a request is
 * reported in `pendingListings` or `pendingLookups` and left out, so a row is
 * never built from guessed metadata. Balances only come from `walletTokens`.
 *
 * Rows after the first pending request are held back: the list only grows at
 * its end while requests finish, so no row on screen moves.
 *
 * `prefetchListings` and `prefetchLookups` are the pending requests of the
 * first `prefetchRows` favorites: what is worth asking before the view is
 * opened, however few of those favorites Swap can list.
 *
 * `otherNetworks` is how many of the favorites have no token on an offered
 * network. A favorite that is missing for any other reason, or not known yet,
 * is not one of them.
 */
export function resolveSwapFavoriteEntries({
  favorites,
  networks,
  walletTokens,
  listings,
  tokenDetails,
  lookupLimit = SWAP_FAVORITE_TOKEN_LOOKUP_LIMIT,
  prefetchRows = Infinity,
}: {
  favorites: IMarketWatchListItemV2[];
  networks: ISwapNetwork[];
  walletTokens?: ISwapToken[];
  listings: ReadonlyMap<string, ISwapFavoriteListing | null>;
  tokenDetails: ReadonlyMap<string, ISwapToken | null>;
  lookupLimit?: number;
  prefetchRows?: number;
}): {
  entries: ISwapFavoriteEntry[];
  pendingListings: IMarketWatchListItemV2[];
  pendingLookups: IMarketWatchListItemV2[];
  prefetchListings: IMarketWatchListItemV2[];
  prefetchLookups: IMarketWatchListItemV2[];
  otherNetworks: 'none' | 'some' | 'all';
} {
  const networkMap = new Map(
    networks
      .filter((network) => !network.isAllNetworks)
      .map((network) => [network.networkId, network]),
  );
  const entries: ISwapFavoriteEntry[] = [];
  const pendingListings: IMarketWatchListItemV2[] = [];
  const pendingLookups: IMarketWatchListItemV2[] = [];
  const tokenRows = new Map<
    string,
    Extract<ISwapFavoriteEntry, { kind: 'token' }>
  >();
  let otherNetworkCount = 0;
  // Every request a favorite needs counts, answered or not. A listing costs
  // one request until it is known and one more per token after that.
  let remainingLookups = lookupLimit;
  // How many pending requests the first `prefetchRows` favorites made.
  const prefetchEnd = { listings: Infinity, lookups: Infinity };

  const resolveMember = ({
    favorite,
    issuer,
  }: ISwapFavoriteListingToken): ISwapFavoriteGroupMember | undefined => {
    const network = networkMap.get(favorite.chainId);
    if (!network) {
      return undefined;
    }
    const walletToken = findSwapFavoriteToken(walletTokens ?? [], favorite);
    const detail = tokenDetails.get(getMarketWatchlistKey(favorite));
    let token: ISwapToken | undefined;
    if (walletToken) {
      token = detail
        ? mergeSwapSearchTokenBalance(detail, walletToken)
        : walletToken;
    } else {
      remainingLookups -= 1;
      if (detail === undefined && remainingLookups >= 0) {
        pendingLookups.push(favorite);
      }
      token = detail ?? undefined;
    }
    if (!token) {
      return undefined;
    }
    return {
      token:
        network.logoURI && token.networkLogoURI !== network.logoURI
          ? { ...token, networkLogoURI: network.logoURI }
          : token,
      issuer,
      networkName: network.name,
    };
  };

  const swapFavorites = getSwapWatchlistFavorites(favorites);
  swapFavorites.forEach((favorite, favoriteIndex) => {
    if (favoriteIndex === prefetchRows) {
      prefetchEnd.listings = pendingListings.length;
      prefetchEnd.lookups = pendingLookups.length;
    }
    let listing: ISwapFavoriteListing | undefined;
    if (isSwapListingFavorite(favorite)) {
      const known = listings.get(getMarketWatchlistKey(favorite));
      remainingLookups -= 1;
      if (known === undefined && remainingLookups >= 0) {
        pendingListings.push(favorite);
      }
      if (!known) {
        return;
      }
      listing = known;
    }
    const listingTokens = listing?.tokens ?? [{ favorite }];
    if (
      listingTokens.length &&
      !listingTokens.some((token) => networkMap.has(token.favorite.chainId))
    ) {
      otherNetworkCount += 1;
      return;
    }
    const memberKeys = new Set<string>();
    const members: ISwapFavoriteGroupMember[] = [];
    listingTokens.forEach((listingToken) => {
      const member = resolveMember(listingToken);
      const key = member && getSwapTokenFavoriteKey(member.token);
      if (member && key && !memberKeys.has(key)) {
        memberKeys.add(key);
        members.push(member);
      }
    });
    if (pendingListings.length || pendingLookups.length) {
      return;
    }
    if (listing && members.length > 1) {
      entries.push({
        kind: 'group',
        favorite,
        symbol: listing.symbol,
        name: listing.name,
        logoURI: listing.logoURI,
        members: members
          .map((member, index) => ({ member, index }))
          .toSorted(
            (a, b) =>
              getHeldValue(b.member.token).comparedTo(
                getHeldValue(a.member.token),
              ) || a.index - b.index,
          )
          .map(({ member }) => member),
      });
      return;
    }
    const token = members[0]?.token;
    // One token is one row, whichever favorites stand for it: two saved
    // aliases of a native token, or a token and the asset it belongs to.
    const tokenKey = token && getSwapTokenFavoriteKey(token);
    if (!token || !tokenKey) {
      return;
    }
    const row = tokenRows.get(tokenKey);
    if (row) {
      row.aliases.push(favorite);
      return;
    }
    const entry = { kind: 'token' as const, favorite, aliases: [], token };
    tokenRows.set(tokenKey, entry);
    entries.push(entry);
  });
  let otherNetworks: 'none' | 'some' | 'all' = 'none';
  if (otherNetworkCount) {
    otherNetworks = otherNetworkCount === swapFavorites.length ? 'all' : 'some';
  }
  return {
    entries,
    pendingListings,
    pendingLookups,
    prefetchListings: pendingListings.slice(0, prefetchEnd.listings),
    prefetchLookups: pendingLookups.slice(0, prefetchEnd.lookups),
    otherNetworks,
  };
}

/**
 * The favorite of the Favorites row a token was pressed in: the group it was
 * listed under, else its own row. The same token can be in several rows.
 */
export function findSwapFavoriteRowFavorite(
  entries: ISwapFavoriteEntry[],
  token: ISwapTokenIdentity,
  groupKey?: string,
) {
  const tokenKey = getSwapTokenFavoriteKey(token);
  return entries.find((entry) =>
    groupKey
      ? entry.kind === 'group' &&
        getMarketWatchlistKey(entry.favorite) === groupKey &&
        entry.members.some(
          (member) => getSwapTokenFavoriteKey(member.token) === tokenKey,
        )
      : entry.kind === 'token' &&
        getSwapTokenFavoriteKey(entry.token) === tokenKey,
  )?.favorite;
}

/**
 * The asset and stock favorites a token stands for on its own: it is the one
 * row they give in Favorites, or the only token they are traded as. A
 * favorite traded as several tokens is a group, which no one token stands
 * for, except that a native coin stands for its Top Coins asset.
 */
export function findSwapTokenListingFavorites({
  token,
  favorites,
  listings,
  entries,
}: {
  token: ISwapTokenIdentity;
  favorites: IMarketWatchListItemV2[];
  listings: ReadonlyMap<string, ISwapFavoriteListing | null>;
  entries: ISwapFavoriteEntry[];
}): IMarketWatchListItemV2[] {
  const tokenKey = getSwapTokenFavoriteKey(token);
  const rowFavoriteKeys = new Set(
    entries.flatMap((entry) =>
      entry.kind === 'token' &&
      getSwapTokenFavoriteKey(entry.token) === tokenKey
        ? [entry.favorite, ...entry.aliases].map((item) =>
            getMarketWatchlistKey(item),
          )
        : [],
    ),
  );
  return favorites.filter((favorite) => {
    if (!isSwapListingFavorite(favorite)) {
      return false;
    }
    const key = getMarketWatchlistKey(favorite);
    if (rowFavoriteKeys.has(key)) {
      return true;
    }
    const tokens = listings.get(key)?.tokens ?? [];
    // Swap saves a native coin of a Top Coins asset as the asset, from any
    // of its networks.
    const anyNetwork = Boolean(token.isNative && favorite.assetId);
    return (
      (anyNetwork || tokens.length === 1) &&
      Boolean(
        findSwapTokenFavorite(
          tokens.map(({ favorite: listed }) => listed),
          token,
        ),
      )
    );
  });
}

function matchesSwapFavoriteKeyword(
  values: (string | undefined)[],
  keyword: string,
) {
  return values.some((value) => value?.toLowerCase().includes(keyword));
}

/** A group stays whole when its own name matches, else keeps its matches. */
export function filterSwapFavoriteEntries(
  entries: ISwapFavoriteEntry[],
  keyword?: string,
): ISwapFavoriteEntry[] {
  const normalizedKeyword = keyword?.trim().toLowerCase();
  if (!normalizedKeyword) {
    return entries;
  }
  const matchesToken = (token: ISwapToken) =>
    matchesSwapFavoriteKeyword(
      [token.symbol, token.name, token.contractAddress],
      normalizedKeyword,
    );
  return entries.flatMap((entry): ISwapFavoriteEntry[] => {
    if (entry.kind === 'token') {
      return matchesToken(entry.token) ? [entry] : [];
    }
    if (
      matchesSwapFavoriteKeyword([entry.symbol, entry.name], normalizedKeyword)
    ) {
      return [entry];
    }
    const members = entry.members.filter((member) =>
      matchesToken(member.token),
    );
    return members.length ? [{ ...entry, members }] : [];
  });
}

/** The Favorites rows as the token list draws them. */
export function buildSwapFavoriteListItems({
  entries,
  expandedGroupKeys,
  expandAll = false,
}: {
  entries: ISwapFavoriteEntry[];
  expandedGroupKeys: ReadonlySet<string>;
  expandAll?: boolean;
}): (ISwapToken | ISwapTokenListGroup)[] {
  return entries.map((entry) => {
    if (entry.kind === 'token') {
      return entry.token;
    }
    const key = getMarketWatchlistKey(entry.favorite);
    return {
      kind: 'group',
      key,
      symbol: entry.symbol,
      name: entry.name,
      logoURI: entry.logoURI,
      expanded: expandAll || expandedGroupKeys.has(key),
      // Tokens of one listing share its name; issuer and network tell them
      // apart.
      members: entry.members.map(({ token, issuer, networkName }) => ({
        token,
        subtitle:
          [issuer ? getIssuerLabel(issuer) : undefined, networkName]
            .filter(Boolean)
            .join(' · ') || undefined,
      })),
    };
  });
}

/**
 * The icons the first `rowCount` Favorites rows show while their groups are
 * closed: a token's logo and network badge, a group's logo.
 */
export function getSwapFavoriteRowImageUris(
  entries: ISwapFavoriteEntry[],
  rowCount: number,
): string[] {
  const uris = entries
    .slice(0, rowCount)
    .flatMap((entry) =>
      entry.kind === 'token'
        ? [entry.token.logoURI, entry.token.networkLogoURI]
        : [entry.logoURI],
    )
    .filter((uri): uri is string => Boolean(uri));
  return [...new Set(uris)];
}
