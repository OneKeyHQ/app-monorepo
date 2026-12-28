import { memo, useCallback, useMemo, useRef } from 'react';
import type { ReactElement, RefObject } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';
import { StyleSheet } from 'react-native';

import { useTheme } from '@onekeyhq/components';
import { useTradingTabPress } from '@onekeyhq/kit/src/components/useTradingTabPress';
import { useNativeListSnapshot } from '@onekeyhq/kit/src/hooks/useNativeListSnapshot';
import { useNativeListTheme } from '@onekeyhq/kit/src/hooks/useNativeListTheme';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { toCtxIndex } from '@onekeyhq/shared/src/utils/perpsDexUtils';

import { useTokenSelectorListQuotes } from '../../hooks/usePerpTokenSelector';
import { getTokenSelectorListItemKey } from '../../utils/tokenSelectorFavorites';

import {
  PERP_TOKEN_SELECTOR_FAVORITE_ACTION,
  buildPerpTokenSelectorNativeSnapshot,
  createPerpTokenSelectorRowCache,
} from './perpTokenSelectorNativeRows';
import { useTokenSelectorFavoriteToggle } from './useTokenSelectorFavoriteToggle';

import type { ITokenSelectorListItem } from './PerpTokenSelector';
import type {
  IPerpTokenSelectorNativePresentation,
  IPerpTokenSelectorNativeRowInput,
  IPerpTokenSelectorQuoteSource,
} from './perpTokenSelectorNativeRows';
import type {
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

const styles = StyleSheet.create({ fill: { flex: 1 } });

function toRowInput(
  item: ITokenSelectorListItem,
  key: string,
): IPerpTokenSelectorNativeRowInput {
  if (item.spotUniverse) {
    return { kind: 'spot', key, spotUniverse: item.spotUniverse };
  }
  return {
    kind: 'perp',
    key,
    coin: item.tokenName ?? '',
    maxLeverage: item.tokenMaxLeverage ?? 0,
    subtitle: item.tokenSubtitle,
  };
}

// Rows are drawn natively: a quote push sends value patches for the rows whose
// price, change or volume moved instead of re-rendering React rows.
function PerpNativeTokenSelectorListView({
  items,
  visible,
  listRef,
  onSelect,
  listEmpty,
  contentPaddingBottom,
}: {
  items: ITokenSelectorListItem[];
  visible: boolean;
  listRef: RefObject<NativeListRef | null>;
  onSelect: (coin: string) => void;
  listEmpty?: ReactElement | null;
  contentPaddingBottom: number;
}) {
  const intl = useIntl();
  const theme = useTheme();
  const nativeTheme = useNativeListTheme();
  const { assetCtxsByDex, spotPriceMap } = useTokenSelectorListQuotes(
    items,
    visible,
  );
  const { perpFavorites, spotFavorites, toggleFavorite } =
    useTokenSelectorFavoriteToggle();

  const presentation = useMemo<IPerpTokenSelectorNativePresentation>(
    () => ({
      theme: nativeTheme,
      favoriteActiveColor: theme.iconActive.val,
      favoriteInactiveColor: theme.iconSubdued.val,
      labels: {
        spot: intl.formatMessage({ id: ETranslations.dexmarket_spot }),
        favorite: intl.formatMessage({
          id: ETranslations.market_add_to_watchlist,
        }),
        unfavorite: intl.formatMessage({
          id: ETranslations.market_remove_from_watchlist,
        }),
      },
    }),
    [intl, nativeTheme, theme.iconActive.val, theme.iconSubdued.val],
  );

  // Survives renders so an unchanged contract keeps its row object; a new
  // presentation starts a fresh cache.
  const getRow = useMemo(
    () => createPerpTokenSelectorRowCache(presentation),
    [presentation],
  );

  const { rows, itemsByKey } = useMemo(() => {
    const perpFavoriteSet = new Set(perpFavorites);
    const spotFavoriteSet = new Set(spotFavorites);
    const nextItemsByKey = new Map<string, ITokenSelectorListItem>();
    const nextRows = items.map((item) => {
      const key = getTokenSelectorListItemKey(item);
      nextItemsByKey.set(key, item);
      let source: IPerpTokenSelectorQuoteSource;
      let isFavorite: boolean;
      if (item.spotUniverse) {
        source = spotPriceMap[item.spotUniverse.name];
        isFavorite = spotFavoriteSet.has(item.spotUniverse.name);
      } else {
        source =
          typeof item.assetId === 'number'
            ? assetCtxsByDex?.[item.dexIndex]?.[
                toCtxIndex(item.assetId, item.dexIndex)
              ]
            : undefined;
        isFavorite = perpFavoriteSet.has(item.tokenName ?? '');
      }
      return getRow(toRowInput(item, key), source, isFavorite);
    });
    return { rows: nextRows, itemsByKey: nextItemsByKey };
  }, [
    assetCtxsByDex,
    getRow,
    items,
    perpFavorites,
    spotFavorites,
    spotPriceMap,
  ]);

  const structuralKey = rows.map((row) => row.key).join('|');
  const generationRef = useRef({ key: structuralKey, generation: 1 });
  if (generationRef.current.key !== structuralKey) {
    generationRef.current = {
      key: structuralKey,
      generation: generationRef.current.generation + 1,
    };
  }
  const generation = generationRef.current.generation;

  const snapshot = useMemo(
    () =>
      buildPerpTokenSelectorNativeSnapshot({
        rows,
        generation,
        theme: nativeTheme,
        contentPaddingBottom,
      }),
    [contentPaddingBottom, generation, nativeTheme, rows],
  );
  const nativeSnapshot = useNativeListSnapshot({ snapshot, listRef });

  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      const item = event.rowKey ? itemsByKey.get(event.rowKey) : undefined;
      if (!item) return;
      const coin = item.spotUniverse?.name ?? item.tokenName;
      if (!coin) return;
      if (event.actionKey === PERP_TOKEN_SELECTOR_FAVORITE_ACTION) {
        toggleFavorite({ coin, isSpot: Boolean(item.spotUniverse) });
      } else if (event.actionKey === 'press') {
        onSelect(coin);
      }
    },
    [itemsByKey, onSelect, toggleFavorite],
  );

  const onRowAction = useTradingTabPress(handleRowAction);
  return (
    <NativeList
      ref={listRef}
      style={styles.fill}
      snapshot={nativeSnapshot}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      listEmpty={listEmpty ?? undefined}
      onRowAction={onRowAction}
      testID="perp-native-token-selector-list"
    />
  );
}

export const PerpNativeTokenSelectorList = memo(
  PerpNativeTokenSelectorListView,
);
