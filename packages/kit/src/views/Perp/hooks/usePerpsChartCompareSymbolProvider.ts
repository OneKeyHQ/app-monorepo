import { useLayoutEffect, useMemo, useRef } from 'react';

import { useIntl } from 'react-intl';

import { getTradingViewNativeSourceKey } from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type {
  ITradingViewNativeCompareSymbolCandidate,
  ITradingViewNativeCompareSymbolProvider,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative/compare/types';
import { usePerpsAllAssetCtxsAtom } from '@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms';
import {
  usePerpTokenFavoritesPersistAtom,
  usePerpsFavoritesOrderPersistAtom,
  useSpotTokenFavoritesPersistAtom,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  formatSpotPairDisplayName,
  isSpotInstrument,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import {
  MAX_DECIMALS_PERP,
  MAX_DECIMALS_SPOT,
} from '@onekeyhq/shared/types/hyperliquid/perp.constants';
import type { ITradingViewNativeSource } from '@onekeyhq/shared/types/tradingViewNative';

import {
  getPerpChartTokenItems,
  loadPerpChartTokenUniverse,
} from '../components/TokenSelector/PerpChartTokenSelector';

import type {
  IPerpChartTokenItem,
  IPerpChartTokenUniverse,
} from '../components/TokenSelector/PerpChartTokenSelector';

// The spot volumes the dialog's lists follow. Nothing streams them while no
// spot market is in view, so older ones are fetched again as it opens.
const SPOT_VOLUME_MAX_AGE_MS = timerUtils.getTimeDurationMs({ minute: 1 });

function getHyperliquidSource(coin: string): ITradingViewNativeSource {
  return { kind: 'hyperliquid', coin, environment: 'mainnet' };
}

// As the Perps chart gives its own instrument's prices.
function getPriceDecimalPlaces({ mode, szDecimals }: IPerpChartTokenItem) {
  if (szDecimals === undefined) {
    return undefined;
  }
  return Math.max(
    0,
    (mode === 'spot' ? MAX_DECIMALS_SPOT : MAX_DECIMALS_PERP) - szDecimals,
  );
}

function isPerpChartTokenMode(
  categoryId: string | undefined,
): categoryId is IPerpChartTokenItem['mode'] {
  return categoryId === 'perp' || categoryId === 'spot';
}

/** The full chart catalog, with favorites and high-volume perps first for Popular. */
export function usePerpsChartCompareSymbolProvider(
  enabled: boolean,
): ITradingViewNativeCompareSymbolProvider | undefined {
  const intl = useIntl();
  const [perpFavorites] = usePerpTokenFavoritesPersistAtom();
  const [spotFavorites] = useSpotTokenFavoritesPersistAtom();
  const [favoritesOrder] = usePerpsFavoritesOrderPersistAtom();
  const [{ assetCtxsByDex }] = usePerpsAllAssetCtxsAtom();
  const listStateRef = useRef({
    assetCtxsByDex,
    favoritesOrder: favoritesOrder.sequence,
    perpFavorites: perpFavorites.favorites,
    spotFavorites: spotFavorites.favorites,
  });
  useLayoutEffect(() => {
    listStateRef.current = {
      assetCtxsByDex,
      favoritesOrder: favoritesOrder.sequence,
      perpFavorites: perpFavorites.favorites,
      spotFavorites: spotFavorites.favorites,
    };
  }, [
    assetCtxsByDex,
    favoritesOrder.sequence,
    perpFavorites.favorites,
    spotFavorites.favorites,
  ]);
  const universeRef = useRef<IPerpChartTokenUniverse | undefined>(undefined);
  const universeLoadRef = useRef<Promise<IPerpChartTokenUniverse> | undefined>(
    undefined,
  );

  return useMemo(() => {
    if (!enabled) {
      return undefined;
    }
    const perpLabel = intl.formatMessage({ id: ETranslations.perp_label_perp });
    const spotLabel = intl.formatMessage({ id: ETranslations.dexmarket_spot });
    const toCandidate = (
      item: IPerpChartTokenItem,
    ): ITradingViewNativeCompareSymbolCandidate => {
      const source = getHyperliquidSource(item.coin);
      return {
        categoryId: item.mode,
        key: getTradingViewNativeSourceKey(source),
        logoUris: item.tokenImageUris,
        priceDecimalPlaces: getPriceDecimalPlaces(item),
        source,
        symbol: item.label,
        marketLabel: item.mode === 'spot' ? spotLabel : perpLabel,
        dexLabel: item.dexLabel,
      };
    };
    const list = async (query: string, categoryId?: string) => {
      // Loaded again as the dialog opens, then kept for its queries. They wait
      // for that load, which may still be fetching the volumes, so the
      // results and the default list come from one snapshot.
      if (!query || !universeLoadRef.current) {
        const load = loadPerpChartTokenUniverse({
          spotVolumeMaxAgeMs: SPOT_VOLUME_MAX_AGE_MS,
        });
        universeLoadRef.current = load;
        // A failed load is not kept, so the next query loads again. Logged
        // here, once per load, as the dialog only lists nothing for it.
        void load.catch((error: unknown) => {
          if (universeLoadRef.current === load) {
            universeLoadRef.current = undefined;
          }
          const { className, code, name } = toPlainErrorObject(error);
          defaultLogger.app.error.log(
            `Compare catalog failed to load: ${JSON.stringify({
              className,
              code,
              name,
            })}`,
          );
        });
      }
      const universe = await universeLoadRef.current;
      universeRef.current = universe;
      const state = listStateRef.current;
      return getPerpChartTokenItems({
        assetCtxsByDex: state.assetCtxsByDex,
        favoritesOrder: state.favoritesOrder,
        fullCatalog: true,
        onlyMode: isPerpChartTokenMode(categoryId) ? categoryId : undefined,
        perpFavorites: state.perpFavorites,
        query,
        spotFavorites: state.spotFavorites,
        universe,
      }).map(toCandidate);
    };
    return {
      categories: [
        { id: 'perp', label: perpLabel },
        { id: 'spot', label: spotLabel },
      ],
      defaultListTitle: intl.formatMessage({
        id: ETranslations.global_popular,
      }),
      getDefaultSymbols: (categoryId) => list('', categoryId),
      getLegendLabels: (source) => {
        if (source.kind !== 'hyperliquid') {
          return [];
        }
        if (isSpotInstrument(source.coin)) {
          return [spotLabel];
        }
        const { dexLabel } = parseDexCoin(source.coin);
        return dexLabel ? [perpLabel, dexLabel.toLowerCase()] : [perpLabel];
      },
      getSymbolLabel: (source) => {
        if (source.kind !== 'hyperliquid') {
          return undefined;
        }
        if (isSpotInstrument(source.coin)) {
          const pair = universeRef.current?.spot.find(
            ({ name }) => name === source.coin,
          );
          return pair
            ? formatSpotPairDisplayName(pair.baseName, pair.quoteName)
            : undefined;
        }
        // As the chart's header names a perp.
        return `${parseDexCoin(source.coin).displayName}USDC`;
      },
      searchSymbols: (query, categoryId) => list(query, categoryId),
    };
  }, [enabled, intl]);
}
