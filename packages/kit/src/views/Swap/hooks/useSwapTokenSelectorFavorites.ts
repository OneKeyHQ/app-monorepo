import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import memoizee from 'memoizee';
import { useIntl } from 'react-intl';

import { Image } from '@onekeyhq/components';
import type { IActionListItemProps } from '@onekeyhq/components';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  getMarketWatchlistKey,
  isLegacyNativeFavorite,
} from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';
import type { IMarketBasicConfigToken } from '@onekeyhq/shared/types/marketV2';
import type {
  ISwapNetwork,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useMarketWatchListV2Atom } from '../../../states/jotai/contexts/marketV2';
import { useWatchListV2Action } from '../../Market/components/watchListHooksV2';
import { resolveMarketStockId } from '../../Market/MarketDetailV2/utils/resolveIsStockToken';
import {
  buildSwapFavoriteAssetListing,
  buildSwapFavoriteListItems,
  buildSwapFavoriteStockListing,
  buildSwapFavoriteSuggestionItem,
  buildSwapFavoriteTokenListing,
  buildSwapFavoriteWatchlistItem,
  filterSwapFavoriteEntries,
  findSwapFavoriteRowFavorite,
  findSwapFavoriteToken,
  findSwapTokenFavorites,
  findSwapTokenListingFavorites,
  getSwapFavoriteRowImageUris,
  getSwapFavoriteSuggestions,
  getSwapTokenFavoriteKey,
  getSwapWatchlistFavorites,
  isSwapListingFavorite,
  resolveSwapFavoriteEntries,
  resolveSwapFavoriteWatchlistItem,
  withSwapSavedFromListings,
} from '../pages/modal/SwapTokenSelectModal.favorites';
import { stripSwapTokenAccountFields } from '../utils/swapBalanceOwnerUtils';
import { fetchSwapStockTokenIdentity } from '../utils/swapStockMarketData';

import { mergeSwapSearchTokenBalance } from './useSwapTokens.utils';

import type { ISwapFavoriteListing } from '../pages/modal/SwapTokenSelectModal.favorites';

const SWAP_FAVORITE_LOOKUP_CONCURRENCY = 6;
// More rows than the Favorites view shows before it is scrolled.
const SWAP_FAVORITE_PREFETCH_ROWS = 12;
const EMPTY_FAVORITES: IMarketWatchListItemV2[] = [];
const EMPTY_SUGGESTIONS: IMarketBasicConfigToken[] = [];
const EMPTY_TOKEN_DETAILS: ReadonlyMap<string, ISwapToken | null> = new Map();
const EMPTY_LISTINGS: ReadonlyMap<string, ISwapFavoriteListing | null> =
  new Map();
const EMPTY_GROUP_KEYS: ReadonlySet<string> = new Set();
const EMPTY_SAVED_FROM_TOKENS: ReadonlyMap<string, ISwapFavoriteListing> =
  new Map();

export type ISwapFavoriteWatchlist = {
  // Market's favorites that Swap can show, in watchlist order. Undefined
  // until the watchlist store has loaded.
  items: IMarketWatchListItemV2[] | undefined;
  // Saves a token, a native coin of a Top Coins asset as that asset. Answers
  // the saved favorite, or undefined when nothing was saved.
  addToken: (token: ISwapToken) => Promise<IMarketWatchListItemV2 | undefined>;
  // Removes the favorites saved for the token itself.
  removeToken: (token: ISwapToken) => Promise<boolean>;
  // Appends the favorites in the given order.
  add: (favorites: IMarketWatchListItemV2[]) => Promise<boolean>;
  remove: (favorite: IMarketWatchListItemV2) => Promise<boolean>;
};

/**
 * Reads and writes Market's watchlist for Swap tokens. It needs Market's
 * watchlist store, so only mount it under MarketWatchListProviderMirrorV2.
 */
export function useSwapFavoriteWatchlist(): ISwapFavoriteWatchlist {
  const [{ data, isMounted }] = useMarketWatchListV2Atom();
  const { addIntoWatchListV2, removeFromWatchListV2 } = useWatchListV2Action();
  const items = useMemo(
    () => (isMounted ? getSwapWatchlistFavorites(data) : undefined),
    [data, isMounted],
  );
  const addToken = useCallback(
    async (token: ISwapToken) => {
      const item = await resolveSwapFavoriteWatchlistItem(token, (native) =>
        backgroundApiProxy.serviceMarket.resolveNativeMarketAssetId(native),
      );
      return (await addIntoWatchListV2([item])) ? item : undefined;
    },
    [addIntoWatchListV2],
  );
  const removeToken = useCallback(
    async (token: ISwapToken) => {
      // Remove by the saved identity, and every one of them: a native favorite
      // made in Market can carry another address alias than the Swap token.
      // One write at a time: each reads the saved list.
      let removed = false;
      for (const alias of findSwapTokenFavorites(
        items ?? EMPTY_FAVORITES,
        token,
      )) {
        removed =
          (await removeFromWatchListV2(alias.chainId, alias.contractAddress)) ||
          removed;
      }
      return removed;
    },
    [items, removeFromWatchListV2],
  );
  const add = useCallback(
    (favorites: IMarketWatchListItemV2[]) =>
      addIntoWatchListV2(favorites, { preserveOrder: true }),
    [addIntoWatchListV2],
  );
  const remove = useCallback(
    (favorite: IMarketWatchListItemV2) =>
      removeFromWatchListV2(
        favorite.chainId,
        favorite.contractAddress,
        isSwapListingFavorite(favorite)
          ? { assetId: favorite.assetId, stockId: favorite.stockId }
          : undefined,
      ),
    [removeFromWatchListV2],
  );
  return useMemo(
    () => ({ items, addToken, removeToken, add, remove }),
    [items, addToken, removeToken, add, remove],
  );
}

// Answers outlive one selector session, so reopening the selector does not
// ask again. A request that fails or finds nothing rejects, and is not kept.
// The hook's own session maps stay the source of the rows: an answer evicted
// here never turns a listed row back into a pending one.
const cacheSwapFavoriteRequests = <T>(
  request: (favorite: IMarketWatchListItemV2, currency: string) => Promise<T>,
) =>
  memoizee(request, {
    promise: true,
    max: 300,
    maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
    normalizer: ([favorite, currency]) =>
      `${currency}:${getMarketWatchlistKey(favorite)}`,
  });

// The token of a per-contract favorite, without account fields.
const fetchSwapFavoriteToken = cacheSwapFavoriteRequests(
  async (favorite, currency) => {
    const networkId = favorite.chainId;
    const contractAddress = isLegacyNativeFavorite(favorite)
      ? await backgroundApiProxy.serviceToken.getNativeTokenAddress({
          networkId,
        })
      : favorite.contractAddress;
    // No `direction`: it would abort the selected token's own detail request.
    const tokens = await backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
      networkId,
      contractAddress,
      currency,
    });
    const token = findSwapFavoriteToken(tokens ?? [], favorite);
    if (!token) {
      throw new OneKeyLocalError('Swap has no token for the favorite');
    }
    return stripSwapTokenAccountFields(token);
  },
);

// The tokens an asset or stock favorite is traded as. They do not depend on
// the display currency.
const SWAP_FAVORITE_LISTING_CURRENCY = 'usd';
const fetchSwapFavoriteListing = cacheSwapFavoriteRequests(
  async (favorite, currency): Promise<ISwapFavoriteListing> => {
    if (favorite.assetId) {
      return buildSwapFavoriteAssetListing(
        await backgroundApiProxy.serviceMarket.fetchMarketAssetDetail({
          assetId: favorite.assetId,
          currency,
          autoHandleError: false,
        }),
      );
    }
    const stockId = favorite.stockId ?? '';
    const [stock, variants] = await Promise.all([
      backgroundApiProxy.serviceMarketV2.fetchMarketStockDetail({ stockId }),
      backgroundApiProxy.serviceMarketV2.fetchMarketStockTokenVariants({
        stockId,
      }),
    ]);
    if (!stock) {
      throw new OneKeyLocalError('Market has no such stock');
    }
    return buildSwapFavoriteStockListing({ stock, variants: variants.items });
  },
);

const lookupSwapFavoriteListing = (favorite: IMarketWatchListItemV2) =>
  fetchSwapFavoriteListing(favorite, SWAP_FAVORITE_LISTING_CURRENCY);

// Answers one batch of pending favorites at a time; saving it yields the next.
// A lookup that rejects answers null, so the queue always moves on.
function useSwapFavoriteLookups<T>({
  active,
  pending,
  lookup,
  save,
}: {
  active: boolean;
  pending: IMarketWatchListItemV2[];
  lookup: (favorite: IMarketWatchListItemV2) => Promise<T>;
  save: (answers: (readonly [string, T | null])[]) => void;
}) {
  const batch = useMemo(
    () => pending.slice(0, SWAP_FAVORITE_LOOKUP_CONCURRENCY),
    [pending],
  );
  const batchKey = batch.map(getMarketWatchlistKey).join(',');
  useEffect(() => {
    if (!active || !batch.length) {
      return;
    }
    void Promise.all(
      batch.map(
        async (favorite) =>
          [
            getMarketWatchlistKey(favorite),
            await lookup(favorite).catch(() => null),
          ] as const,
      ),
    ).then(save);
    // The batch key stands for the batch content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, batchKey, lookup, save]);
}

/**
 * Favorites of the token selector. `items` are the rows of its Favorites view
 * in watchlist order, with the balances of the account the selector is using:
 * a favorite with one Swap token on an offered network is that token, and an
 * asset or stock traded as several tokens is a group the user expands.
 * A user without favorites is offered Market's recommended tokens as a first
 * batch (`suggestions`); one whose favorites cannot be chosen here is not.
 * `toggleTokenFavorite` is what a token row's star does, `getMenuItem` the
 * same action as an entry of the row's menu, and `removeGroup` takes a group
 * out of the favorites.
 */
export function useSwapTokenSelectorFavorites({
  watchlist,
  active,
  networks,
  networksReady,
  walletTokens,
  currency,
  searchKeyword,
}: {
  // Undefined where the selector offers no favorites.
  watchlist: ISwapFavoriteWatchlist | undefined;
  // The Favorites view is shown.
  active: boolean;
  networks: ISwapNetwork[];
  // False until the Swap networks are loaded: every favorite would look like
  // one of another network.
  networksReady: boolean;
  walletTokens: ISwapToken[] | undefined;
  currency: string;
  searchKeyword: string;
}) {
  const intl = useIntl();
  const favorites = watchlist?.items;
  const addTokenFavorite = watchlist?.addToken;
  const removeTokenFavorites = watchlist?.removeToken;
  const removeFavorite = watchlist?.remove;
  const addFavorites = watchlist?.add;
  // Looked-up token metadata for this selector session, by display currency
  // because prices follow it.
  const [lookups, setLookups] = useState<
    Record<string, ReadonlyMap<string, ISwapToken | null> | undefined>
  >({});
  const tokenDetails = lookups[currency] ?? EMPTY_TOKEN_DETAILS;
  const saveTokenDetails = useCallback(
    (entries: (readonly [string, ISwapToken | null])[]) => {
      setLookups((previous) => ({
        ...previous,
        [currency]: new Map([...(previous[currency] ?? []), ...entries]),
      }));
    },
    [currency],
  );

  // What each asset or stock favorite is traded as, for this selector session.
  const [listings, setListings] = useState(EMPTY_LISTINGS);
  const saveListings = useCallback(
    (answers: (readonly [string, ISwapFavoriteListing | null])[]) => {
      setListings((previous) => new Map([...previous, ...answers]));
    },
    [],
  );
  // The token each asset favorite was saved from in this session. Until
  // Market's listing of the asset is known, the favorite stands for that
  // token, and its row is that token where the listing could not be loaded.
  const [savedFromTokens, setSavedFromTokens] = useState(
    EMPTY_SAVED_FROM_TOKENS,
  );
  const { rowListings, knownListings } = useMemo(
    () => withSwapSavedFromListings({ listings, savedFromTokens }),
    [listings, savedFromTokens],
  );

  const {
    entries,
    pendingListings,
    pendingLookups,
    prefetchListings,
    prefetchLookups,
    otherNetworks,
  } = useMemo(
    () =>
      resolveSwapFavoriteEntries({
        favorites: favorites ?? EMPTY_FAVORITES,
        networks,
        walletTokens,
        listings: rowListings,
        tokenDetails,
        prefetchRows: SWAP_FAVORITE_PREFETCH_ROWS,
      }),
    [favorites, networks, rowListings, tokenDetails, walletTokens],
  );
  const hasPendingRequests =
    pendingListings.length > 0 || pendingLookups.length > 0;

  // Every row is known, and so is what is missing.
  const settled =
    active && favorites !== undefined && networksReady && !hasPendingRequests;
  // Why the view has no row to show. Undefined while there is one, or while
  // that is not known yet.
  let emptyReason: 'noneSaved' | 'noneAvailable' | undefined;
  if (settled && !entries.length) {
    emptyReason = favorites.length ? 'noneAvailable' : 'noneSaved';
  }
  const noneSaved = emptyReason === 'noneSaved';
  // Undefined until Market's recommended tokens are known; empty when they
  // could not be loaded.
  const [recommendedTokens, setRecommendedTokens] =
    useState<IMarketBasicConfigToken[]>();
  const needsRecommendedTokens = noneSaved && !recommendedTokens;
  useEffect(() => {
    if (!needsRecommendedTokens) {
      return;
    }
    let cancelled = false;
    void backgroundApiProxy.serviceMarketV2
      .fetchMarketBasicConfig()
      .then((response) => response?.data?.recommendTokens ?? [])
      .catch(() => [])
      .then((recommended) => {
        if (!cancelled) {
          setRecommendedTokens(recommended);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [needsRecommendedTokens]);
  const suggestions = useMemo(
    () =>
      noneSaved && recommendedTokens
        ? getSwapFavoriteSuggestions({ recommendedTokens, networks })
        : EMPTY_SUGGESTIONS,
    [networks, noneSaved, recommendedTokens],
  );

  const addSuggestions = useCallback(
    async (selected: IMarketBasicConfigToken[]) =>
      Boolean(
        await addFavorites?.(selected.map(buildSwapFavoriteSuggestionItem)),
      ),
    [addFavorites],
  );

  // Before the Favorites view is opened its first rows are made ready, so it
  // opens on them and not on a loading list. Only what those rows need is
  // asked, and balances have to be known first: a held token needs no request.
  const prefetching = !active && walletTokens !== undefined;
  // A token row anywhere in the selector tells whether an asset favorite
  // already stands for it, so assets are asked about as soon as the selector
  // has favorites.
  const listingRequests = useMemo(
    () =>
      active
        ? pendingListings
        : pendingListings.filter(
            (favorite) =>
              favorite.assetId ||
              (prefetching && prefetchListings.includes(favorite)),
          ),
    [active, pendingListings, prefetchListings, prefetching],
  );
  useSwapFavoriteLookups({
    active: true,
    pending: listingRequests,
    lookup: lookupSwapFavoriteListing,
    save: saveListings,
  });
  const lookupToken = useCallback(
    (favorite: IMarketWatchListItemV2) =>
      fetchSwapFavoriteToken(favorite, currency),
    [currency],
  );
  useSwapFavoriteLookups({
    active: active || prefetching,
    pending: active ? pendingLookups : prefetchLookups,
    lookup: lookupToken,
    save: saveTokenDetails,
  });
  // The first rows are mostly tokens of other networks, whose icons nothing
  // else in the selector has loaded. Load them with the rows' data, or the
  // view opens on blank icons that fill in only when they download.
  const prefetchImageUris = useMemo(
    () => getSwapFavoriteRowImageUris(entries, SWAP_FAVORITE_PREFETCH_ROWS),
    [entries],
  );
  const preloadedImageUris = useRef(new Set<string>());
  useEffect(() => {
    if (!prefetching) {
      return;
    }
    const uris = prefetchImageUris.filter(
      (uri) => !preloadedImageUris.current.has(uri),
    );
    if (!uris.length) {
      return;
    }
    uris.forEach((uri) => preloadedImageUris.current.add(uri));
    // The token list draws the original images, not resized renditions.
    void Image.preloadImages(uris.map((uri) => ({ uri, optimize: false })));
  }, [prefetchImageUris, prefetching]);

  // The favorites that stand for a token: its own, the asset or stock
  // favorites it is the one token of, and the Top Coins asset of a native coin.
  const findTokenFavorites = useCallback(
    (token: ISwapToken) =>
      favorites
        ? [
            ...findSwapTokenFavorites(favorites, token),
            ...findSwapTokenListingFavorites({
              token,
              favorites,
              listings: knownListings,
              entries,
            }),
          ]
        : [],
    [entries, favorites, knownListings],
  );
  const toggleTokenFavorite = useCallback(
    async (token: ISwapToken) => {
      if (!addTokenFavorite || !removeTokenFavorites || !favorites) {
        return;
      }
      const saved = findTokenFavorites(token);
      if (!saved.length) {
        // The row being favorited is already a complete token: keep it so
        // its Favorites row needs no lookup.
        const detail = stripSwapTokenAccountFields(token);
        saveTokenDetails([[getSwapTokenFavoriteKey(token), detail]]);
        const added = await addTokenFavorite(token);
        if (added && isSwapListingFavorite(added)) {
          setSavedFromTokens((previous) =>
            new Map(previous).set(
              getMarketWatchlistKey(added),
              buildSwapFavoriteTokenListing(detail),
            ),
          );
        }
        return;
      }
      // One press takes the token out of Favorites, whichever favorites
      // stand for it. One write at a time: each reads the saved list.
      if (saved.some((favorite) => !isSwapListingFavorite(favorite))) {
        await removeTokenFavorites(token);
      }
      for (const favorite of saved.filter(isSwapListingFavorite)) {
        await removeFavorite?.(favorite);
      }
    },
    [
      addTokenFavorite,
      favorites,
      findTokenFavorites,
      removeFavorite,
      removeTokenFavorites,
      saveTokenDetails,
    ],
  );
  const getMenuItem = useCallback(
    (token: ISwapToken): IActionListItemProps | undefined => {
      if (!addTokenFavorite) {
        return undefined;
      }
      const isFavorite = findTokenFavorites(token).length > 0;
      return {
        icon: isFavorite ? 'StarSolid' : 'StarOutline',
        label: intl.formatMessage({
          id: isFavorite
            ? ETranslations.market_remove_from_favorites
            : ETranslations.market_add_to_favorites,
        }),
        disabled: !favorites,
        onPress: () => toggleTokenFavorite(token),
      };
    },
    [
      addTokenFavorite,
      favorites,
      findTokenFavorites,
      intl,
      toggleTokenFavorite,
    ],
  );

  // The token a Favorites row is chosen as. Its row can be built from cached
  // metadata, so the risk check gets the current one, and a stock's token must
  // be confirmed as that stock's. Rejects when either cannot be confirmed.
  // `groupKey` is the group the token was pressed under, if any.
  const resolveSelection = useCallback(
    async (token: ISwapToken, groupKey?: string) => {
      const rowFavorite = findSwapFavoriteRowFavorite(entries, token, groupKey);
      if (groupKey && !rowFavorite) {
        throw new OneKeyLocalError('The group no longer lists the token');
      }
      const stockId = rowFavorite?.stockId;
      const [tokens] = await Promise.all([
        // No `direction`: it would abort the selected token's own detail request.
        backgroundApiProxy.serviceSwap.fetchSwapTokenDetails({
          networkId: token.networkId,
          contractAddress: token.contractAddress,
          currency,
          throwOnError: true,
        }),
        stockId
          ? fetchSwapStockTokenIdentity(token).then((stock) => {
              if (
                resolveMarketStockId(stock) !==
                resolveMarketStockId({ stockId })
              ) {
                throw new OneKeyLocalError(
                  'The token is not of the saved stock',
                );
              }
            })
          : undefined,
      ]);
      const current = findSwapFavoriteToken(
        tokens ?? [],
        buildSwapFavoriteWatchlistItem(token),
      );
      if (!current) {
        throw new OneKeyLocalError('Swap has no token for the favorite');
      }
      return mergeSwapSearchTokenBalance(current, token);
    },
    [currency, entries],
  );

  const removeGroup = useCallback(
    (groupKey: string) => {
      const favorite = entries.find(
        (entry) =>
          entry.kind === 'group' &&
          getMarketWatchlistKey(entry.favorite) === groupKey,
      )?.favorite;
      if (favorite) {
        void removeFavorite?.(favorite);
      }
    },
    [entries, removeFavorite],
  );

  const [expandedGroupKeys, setExpandedGroupKeys] = useState(EMPTY_GROUP_KEYS);
  // Counts the groups the user opened or closed: each is one list animation.
  const [groupToggleCount, setGroupToggleCount] = useState(0);
  const searching = Boolean(searchKeyword.trim());
  const toggleGroup = useCallback(
    (groupKey: string) => {
      // A search shows every group open, so there is nothing to toggle.
      if (searching) {
        return;
      }
      setGroupToggleCount((count) => count + 1);
      setExpandedGroupKeys((previous) => {
        const next = new Set(previous);
        if (!next.delete(groupKey)) {
          next.add(groupKey);
        }
        return next;
      });
    },
    [searching],
  );

  const items = useMemo(
    () =>
      buildSwapFavoriteListItems({
        entries: filterSwapFavoriteEntries(entries, searchKeyword),
        expandedGroupKeys,
        // A search shows the tokens it matched.
        expandAll: searching,
      }),
    [entries, expandedGroupKeys, searchKeyword, searching],
  );

  return {
    items,
    // Undefined while a search hides every row of a list that has some.
    emptyReason,
    // How many favorites the view leaves out because of their network, once
    // every row is known.
    otherNetworks: settled ? otherNetworks : 'none',
    loading:
      favorites === undefined ||
      !networksReady ||
      hasPendingRequests ||
      needsRecommendedTokens,
    // Offered with the empty state; empty once the user has a favorite.
    suggestions,
    addSuggestions,
    toggleTokenFavorite,
    resolveSelection,
    getMenuItem,
    removeGroup,
    toggleGroup,
    // Names the latest group the user opened or closed, for the list to
    // animate that change and no other.
    groupTransitionId: groupToggleCount
      ? `favorite-group:${groupToggleCount}`
      : undefined,
  };
}
