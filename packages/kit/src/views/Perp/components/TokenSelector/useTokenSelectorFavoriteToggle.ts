import { useCallback } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  usePerpTokenFavoritesPersistAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotTokenFavoritesPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { shouldProxyAtomUpdateFromUiToBg } from '@onekeyhq/kit-bg/src/states/jotai/utils/wrapAtomPro';
import {
  reconcileTokenSelectorFavoritesOrder,
  updateTokenSelectorFavoriteCoins,
} from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';

export function useTokenSelectorFavoriteToggle() {
  const [perpFavs, setPerpFavs] = usePerpTokenFavoritesPersistAtom();
  const [spotFavs, setSpotFavs] = useSpotTokenFavoritesPersistAtom();
  const [, setFavoritesOrder] = usePerpsFavoritesOrderPersistAtom();

  const toggleFavorite = useCallback(
    ({ coin, isSpot }: { coin: string; isSpot?: boolean }) => {
      const mode = isSpot ? 'spot' : 'perp';
      // Let the owner serialize taps while its updated favorites are in transit.
      if (shouldProxyAtomUpdateFromUiToBg()) {
        void backgroundApiProxy.serviceHyperliquid.updateTokenSelectorFavorite({
          mode,
          coin,
          action: 'toggle',
        });
        return;
      }
      const isFavorite = isSpot
        ? spotFavs.favorites.includes(coin)
        : perpFavs.favorites.includes(coin);
      const action = isFavorite ? 'remove' : 'add';
      const updateFavorites = (favorites: string[]) =>
        updateTokenSelectorFavoriteCoins({
          favorites,
          coin,
          action,
        }).favorites;

      if (isSpot) {
        setSpotFavs((prev) => ({
          ...prev,
          favorites: updateFavorites(prev.favorites),
        }));
      } else {
        setPerpFavs((prev) => ({
          ...prev,
          favorites: updateFavorites(prev.favorites),
        }));
      }

      const nextPerpFavorites = isSpot
        ? perpFavs.favorites
        : updateFavorites(perpFavs.favorites);
      const nextSpotFavorites = isSpot
        ? updateFavorites(spotFavs.favorites)
        : spotFavs.favorites;
      setFavoritesOrder((prev) => ({
        sequence: reconcileTokenSelectorFavoritesOrder({
          sequence: prev.sequence,
          perpFavorites: nextPerpFavorites,
          spotFavorites: nextSpotFavorites,
        }),
      }));

      void backgroundApiProxy.serviceHyperliquid.updateTokenSelectorFavorite({
        mode,
        coin,
        action,
      });
    },
    [
      perpFavs.favorites,
      setFavoritesOrder,
      setPerpFavs,
      setSpotFavs,
      spotFavs.favorites,
    ],
  );

  return {
    perpFavorites: perpFavs.favorites,
    spotFavorites: spotFavs.favorites,
    toggleFavorite,
  };
}
