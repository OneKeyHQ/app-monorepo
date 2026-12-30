import { useEffect, useMemo } from 'react';

import { noop } from 'lodash';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useActiveTradeInstrumentAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid';
import { usePerpsTokenSelectorUniverseAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpTokenFavoritesPersistAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotPairDisplayNameMapAtom,
  useSpotTokenFavoritesPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { isPerpsUniverseCacheComplete } from '@onekeyhq/shared/src/utils/perpsDexUtils';
import {
  formatSpotPairDisplayName,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import type {
  IPerpsUniverse,
  ISpotUniverse,
} from '@onekeyhq/shared/types/hyperliquid';

import { usePromiseResult } from '../../../hooks/usePromiseResult';
import {
  dedupeTokenSelectorFavoriteCoins,
  sortTokenSelectorFavoritesBySequence,
} from '../utils/tokenSelectorFavorites';

export type IFavoriteItem = {
  mode: 'perp' | 'spot';
  coinName: string;
  displayName: string;
  imageTokenName: string;
  assetId: number;
  dexIndex: number;
};

// Load the full catalog even when the selector has never been opened.
// Tagged with mode because usePromiseResult keeps the old result until
// the new promise resolves, which can briefly mix spot/perp structures.
async function loadFavoritesUniverse(
  mode: 'spot' | 'perp',
  favorites: string[],
): Promise<
  { favorites: string[] } & (
    | { mode: 'spot'; data: ISpotUniverse[] }
    | { mode: 'perp'; data: IPerpsUniverse[][] }
  )
> {
  if (!favorites.length) return { mode, data: [], favorites };
  const service = backgroundApiProxy.serviceHyperliquid;
  if (mode === 'spot') {
    const { universes } = await service.getSpotMeta();
    return { mode, data: universes ?? [], favorites };
  }
  const { universesByDex } = await service.getTradingUniverse();
  return { mode, data: universesByDex ?? [], favorites };
}

async function readFavoritesCache(mode: 'spot' | 'perp', favorites: string[]) {
  try {
    return await loadFavoritesUniverse(mode, favorites);
  } catch {
    // A transient storage failure must not strand the first favorite.
    await timerUtils.wait(250);
    return loadFavoritesUniverse(mode, favorites);
  }
}

async function refreshFavoritesUniverse(
  cached: Awaited<ReturnType<typeof loadFavoritesUniverse>>,
) {
  const service = backgroundApiProxy.serviceHyperliquid;
  if (cached.mode === 'spot') {
    if (
      cached.favorites.every((coin) =>
        cached.data.some((asset) => asset.name === coin),
      )
    )
      return cached;
    await service.refreshSpotMeta();
  } else {
    if (
      isPerpsUniverseCacheComplete(cached.data) &&
      cached.favorites.every((coin) =>
        cached.data.some((items) =>
          items?.some((asset) => asset.name === coin),
        ),
      )
    )
      return cached;
    await service.refreshTradingMeta();
  }
  return readFavoritesCache(cached.mode, cached.favorites);
}

export function usePerpsFavorites(options?: {
  mode?: 'current' | 'perp' | 'spot';
}): {
  favoriteItems: IFavoriteItem[];
  isReady: boolean;
} {
  const [activeTradeInstrument] = useActiveTradeInstrumentAtom();
  const [selectorUniverse] = usePerpsTokenSelectorUniverseAtom();
  const [spotPairs] = useSpotPairDisplayNameMapAtom();
  const [perpFavorites] = usePerpTokenFavoritesPersistAtom();
  const [spotFavorites] = useSpotTokenFavoritesPersistAtom();
  const [favoritesOrder] = usePerpsFavoritesOrderPersistAtom();
  const favoritesMode =
    options?.mode === 'current'
      ? activeTradeInstrument.mode
      : (options?.mode ?? 'perp');
  const favorites =
    favoritesMode === 'spot'
      ? spotFavorites.favorites
      : perpFavorites.favorites;
  const uniqueFavorites = useMemo(
    () => dedupeTokenSelectorFavoriteCoins(favorites),
    [favorites],
  );

  const hasFavorites = uniqueFavorites.length > 0;
  // A background catalog refresh can resolve a missing spot pair after an
  // offline load. Ignore map replacements that add no relevant listings.
  const listedSpotFavorites =
    favoritesMode === 'spot'
      ? uniqueFavorites.filter((coin) => spotPairs[coin]).join(',')
      : '';

  const { result: cached, run: reloadCache } = usePromiseResult(
    () => {
      noop(listedSpotFavorites);
      return readFavoritesCache(favoritesMode, uniqueFavorites);
    },
    [favoritesMode, uniqueFavorites, listedSpotFavorites],
    {
      checkIsFocused: false,
      keepResultIfError: true,
      revalidateOnReconnect: hasFavorites,
    },
  );

  // Render known favorites immediately. A delayed refresh belongs only to
  // the cache read that started it, even across mode or membership changes.
  const { result: refreshed } = usePromiseResult(
    async () => {
      if (!cached || !cached.favorites.length) return undefined;
      const universe = await refreshFavoritesUniverse(cached).catch(
        async () => {
          // Retry an empty cold start once. An existing catalog can wait for
          // a later listing update or network recovery.
          if (
            cached.data.some((items) => !Array.isArray(items) || items.length)
          )
            return cached;
          await timerUtils.wait(250);
          return refreshFavoritesUniverse(cached).catch(() => cached);
        },
      );
      return { source: cached, universe };
    },
    [cached],
    { checkIsFocused: false, keepResultIfError: true },
  );
  const taggedUniverse =
    refreshed && refreshed.source === cached ? refreshed.universe : cached;

  // Removing the last favorite needs no metadata. Adding the first still
  // needs a populated lookup before consumers can reconcile the drag order.
  const cacheReady =
    taggedUniverse?.mode === favoritesMode &&
    (!hasFavorites || taggedUniverse.favorites.length > 0);
  const unorderedFavoriteItems = useMemo(() => {
    if (!uniqueFavorites.length || !cacheReady) {
      return [];
    }

    const items: IFavoriteItem[] = [];

    if (taggedUniverse.mode === 'spot') {
      const spotUniverses = taggedUniverse.data;
      if (!spotUniverses.length) {
        return [];
      }
      uniqueFavorites.forEach((favCoin) => {
        const asset = spotUniverses.find((item) => item.name === favCoin);
        if (asset) {
          items.push({
            mode: 'spot',
            coinName: asset.name,
            // universe.displayName is base-only ("HYPE"), which hides the
            // quote currency — favorites need the full pair to disambiguate.
            displayName: formatSpotPairDisplayName(
              asset.baseName,
              asset.quoteName,
            ),
            imageTokenName: asset.baseName,
            assetId: asset.assetId,
            dexIndex: -1,
          });
        }
      });
      return items;
    }

    // The selector updates the full, unfiltered catalog when new listings arrive.
    const dexCount = Math.max(
      selectorUniverse.length,
      taggedUniverse.data.length,
    );
    uniqueFavorites.forEach((favCoin) => {
      for (let dexIndex = 0; dexIndex < dexCount; dexIndex += 1) {
        const asset =
          selectorUniverse[dexIndex]?.find((item) => item.name === favCoin) ??
          taggedUniverse.data[dexIndex]?.find((item) => item.name === favCoin);
        if (asset) {
          const parsed = parseDexCoin(asset.name);
          items.push({
            mode: 'perp',
            coinName: asset.name,
            displayName: parsed.displayName,
            imageTokenName: parsed.displayName,
            assetId: asset.assetId,
            dexIndex,
          });
          break;
        }
      }
    });

    return items;
  }, [uniqueFavorites, taggedUniverse, cacheReady, selectorUniverse]);

  useEffect(() => {
    if (
      favoritesMode !== 'perp' ||
      unorderedFavoriteItems.length === uniqueFavorites.length
    )
      return;
    const onListing = () => {
      void reloadCache();
    };
    appEventBus.on(EAppEventBusNames.PerpsTradingUniverseUpdated, onListing);
    return () => {
      appEventBus.off(EAppEventBusNames.PerpsTradingUniverseUpdated, onListing);
    };
  }, [
    favoritesMode,
    reloadCache,
    uniqueFavorites.length,
    unorderedFavoriteItems.length,
  ]);

  // Every consumer follows the drag order set in the favorites bar.
  const favoriteItems = useMemo(
    () =>
      sortTokenSelectorFavoritesBySequence(
        unorderedFavoriteItems,
        favoritesOrder.sequence,
      ),
    [unorderedFavoriteItems, favoritesOrder.sequence],
  );

  // A missing listing is still loading. Avoid showing the empty-state
  // prompt before the first refresh settles.
  const isReady =
    cacheReady &&
    (!hasFavorites ||
      favoriteItems.length > 0 ||
      (refreshed?.source === cached && cached?.favorites === uniqueFavorites));
  return { favoriteItems, isReady };
}
