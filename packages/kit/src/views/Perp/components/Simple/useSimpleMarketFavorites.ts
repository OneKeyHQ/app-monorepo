import { useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { INativeFavoriteState } from '@onekeyhq/kit/src/components/NativePerpsMarketList/useNativeFavoriteMenu';
import {
  useMarketWatchListV2Atom,
  useRefreshWatchListV2OnEvents,
  useWatchListV2Actions,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { perpsFavoritesOrderPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { dedupeTokenSelectorFavoritesOrder } from '@onekeyhq/shared/src/utils/perpsTokenSelectorFavorites';

type ISimpleMarketFavorites = INativeFavoriteState & {
  coins: Set<string>;
  moveToTop: (perpsCoin: string) => Promise<void>;
};

export function useSimpleMarketFavorites() {
  const intl = useIntl();
  const actions = useWatchListV2Actions();
  const [{ data, isMounted }] = useMarketWatchListV2Atom();
  useRefreshWatchListV2OnEvents(actions);
  useEffect(() => {
    void backgroundApiProxy.serviceMarketV2.reconcilePerpsFavorites();
  }, []);
  const coins = useMemo(
    () =>
      new Set(data.flatMap(({ perpsCoin }) => (perpsCoin ? [perpsCoin] : []))),
    [data],
  );
  return useMemo<ISimpleMarketFavorites>(
    () => ({
      coins,
      moveToTop: async (perpsCoin) => {
        if (!isMounted || !coins.has(perpsCoin)) return;
        await actions.current.moveToTopV2({
          chainId: '',
          contractAddress: '',
          perpsCoin,
        });
        await perpsFavoritesOrderPersistAtom.set((prev) => ({
          sequence: dedupeTokenSelectorFavoritesOrder([
            { mode: 'perp', coinName: perpsCoin },
            ...prev.sequence,
          ]),
        }));
      },
      isMounted,
      isFavorite: ({ perpsCoin }) => Boolean(perpsCoin && coins.has(perpsCoin)),
      toggleFavorite: async ({ perpsCoin }, isInWatchlist) => {
        if (!perpsCoin) return;
        try {
          if (isInWatchlist) {
            await actions.current.removePerpsFromWatchListV2(perpsCoin);
          } else {
            await actions.current.addPerpsIntoWatchListV2(perpsCoin);
          }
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
    }),
    [actions, coins, intl, isMounted],
  );
}
