import { useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { INativeFavoriteState } from '@onekeyhq/kit/src/components/NativePerpsMarketList/useNativeFavoriteMenu';
import {
  useMarketWatchListV2Atom,
  useWatchListV2Actions,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';

type ISimpleMarketFavorites = INativeFavoriteState & {
  coins: Set<string>;
  moveToTop: (perpsCoin: string) => Promise<void>;
};

export function useSimpleMarketFavorites() {
  const intl = useIntl();
  const actions = useWatchListV2Actions();
  const [{ data, isMounted }] = useMarketWatchListV2Atom();
  useEffect(() => {
    const refresh = () => actions.current.refreshWatchListV2();
    appEventBus.on(EAppEventBusNames.MarketWatchListV2Changed, refresh);
    appEventBus.on(EAppEventBusNames.RefreshMarketWatchList, refresh);
    void backgroundApiProxy.serviceMarketV2.reconcilePerpsFavorites();
    return () => {
      appEventBus.off(EAppEventBusNames.MarketWatchListV2Changed, refresh);
      appEventBus.off(EAppEventBusNames.RefreshMarketWatchList, refresh);
    };
  }, [actions]);
  const coins = useMemo(
    () =>
      new Set(data.flatMap(({ perpsCoin }) => (perpsCoin ? [perpsCoin] : []))),
    [data],
  );
  return useMemo<ISimpleMarketFavorites>(
    () => ({
      coins,
      moveToTop: (perpsCoin) =>
        actions.current.moveToTopV2({
          chainId: '',
          contractAddress: '',
          perpsCoin,
        }),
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
