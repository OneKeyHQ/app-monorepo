import { useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { INativeFavoriteState } from '@onekeyhq/kit/src/components/NativePerpsMarketList/useNativeFavoriteMenu';
import { usePerpTokenFavoritesPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';

export function useSimpleMarketFavorites(): INativeFavoriteState {
  const intl = useIntl();
  const [{ favorites }] = usePerpTokenFavoritesPersistAtom();
  return useMemo<INativeFavoriteState>(() => {
    const coins = new Set(favorites);
    return {
      isMounted: true,
      isFavorite: ({ perpsCoin }) => Boolean(perpsCoin && coins.has(perpsCoin)),
      toggleFavorite: async ({ perpsCoin }, isInWatchlist) => {
        if (!perpsCoin) return;
        try {
          await backgroundApiProxy.serviceHyperliquid.updateTokenSelectorFavorite(
            {
              mode: 'perp',
              coin: perpsCoin,
              action: isInWatchlist ? 'remove' : 'add',
            },
          );
          Toast.success({
            title: intl.formatMessage({
              id: isInWatchlist
                ? ETranslations.market_remove_from_watchlist
                : ETranslations.market_add_to_watchlist,
            }),
          });
        } catch {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            }),
          });
        }
      },
    };
  }, [favorites, intl]);
}
