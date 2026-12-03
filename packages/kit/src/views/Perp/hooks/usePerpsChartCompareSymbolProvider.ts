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
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  formatSpotPairDisplayName,
  isSpotInstrument,
  parseDexCoin,
} from '@onekeyhq/shared/src/utils/perpsUtils';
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

const HYPERLIQUID_VENUE = 'Hyperliquid';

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

/**
 * The Perps symbols a chart can compare with its own: those the split view's
 * token picker lists, favorites first, then the most traded, and what a query
 * matches among perps and spot pairs.
 */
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
        tags: [
          ...(item.dexLabel ? [item.dexLabel] : []),
          item.mode === 'spot' ? spotLabel : perpLabel,
        ],
        venue: HYPERLIQUID_VENUE,
      };
    };
    const list = async (query: string, categoryId?: string) => {
      // Loaded again as the dialog opens, then kept for its queries.
      if (!query || !universeRef.current) {
        universeRef.current = await loadPerpChartTokenUniverse();
      }
      const state = listStateRef.current;
      return getPerpChartTokenItems({
        assetCtxsByDex: state.assetCtxsByDex,
        favoritesOrder: state.favoritesOrder,
        onlyMode: isPerpChartTokenMode(categoryId) ? categoryId : undefined,
        perpFavorites: state.perpFavorites,
        query,
        spotFavorites: state.spotFavorites,
        universe: universeRef.current,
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
      getDefaultSymbols: () => list(''),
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
