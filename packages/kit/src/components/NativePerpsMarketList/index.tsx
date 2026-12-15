import { useCallback, useMemo, useRef } from 'react';
import type { ReactElement } from 'react';

import { useIntl } from 'react-intl';

import { Stack } from '@onekeyhq/components';
import { MarketTestIDs } from '@onekeyhq/kit/src/views/Market/testIDs';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { buildPerpsMarketRow } from './marketNativeListRows';
import {
  type ISharedListProps,
  NativeMarketBadgeInfo,
  NativeMarketList,
  useMarketNativeListPresentation,
  useNativeMarketBadgeInfo,
} from './NativeMarketList';
import {
  type IFavoriteMenuTarget,
  type INativeFavoriteState,
  isFavoriteMenuEnabled,
  useNativeFavoriteMenu,
  withContextMenu,
} from './useNativeFavoriteMenu';
import { useSelectedMarketRow } from './useSelectedMarketRow';

import type {
  IPerpsMarketRowItem,
  IResponsiveMarketRow,
} from './marketNativeListRows';
import type {
  ActionAnchorInvalidatedEvent,
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

function perpsToFavoriteMenuTarget(
  item: IPerpsMarketRowItem,
): IFavoriteMenuTarget {
  return {
    chainId: '',
    contractAddress: '',
    perpsCoin: item.name,
    symbol: item.displayName,
  };
}

export function NativePerpsMarketList({
  favorites,
  tokens,
  isLoading,
  isError,
  retry,
  onOpen,
  onMoveFavoriteToTop,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
  refreshing,
  onRefresh,
  listEmpty,
  testID,
  backgroundColor,
  pendingQuoteText,
  selectedCoin,
}: ISharedListProps & {
  favorites: INativeFavoriteState;
  tokens: IPerpsMarketRowItem[];
  isLoading?: boolean;
  isError?: boolean;
  retry?: () => void;
  onOpen: (coin: string) => void;
  onMoveFavoriteToTop?: (coin: string) => Promise<void>;
  refreshing?: boolean;
  onRefresh?: () => void;
  listEmpty?: ReactElement;
  testID?: string;
  backgroundColor?: string;
  pendingQuoteText?: string;
  selectedCoin?: string;
}) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation();
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useNativeFavoriteMenu(listRef, favorites);
  const { getContextMenu } = favoriteMenu;
  const buildRow = useMemo(() => {
    const cache = new WeakMap<IPerpsMarketRowItem, IResponsiveMarketRow>();
    return (item: IPerpsMarketRowItem) => {
      let row = cache.get(item);
      if (!row) {
        row = buildPerpsMarketRow({
          item,
          presentation,
          favoriteMenu: isFavoriteMenuOn,
          responsive: true,
          pendingQuoteText,
        });
        cache.set(item, row);
      }
      return row;
    };
  }, [isFavoriteMenuOn, pendingQuoteText, presentation]);
  const rows = useMemo(
    () =>
      tokens.map((item, index) =>
        withContextMenu(
          buildRow(item),
          getContextMenu(
            perpsToFavoriteMenuTarget(item),
            Boolean(onMoveFavoriteToTop) && index > 0,
          ),
        ),
      ),
    [buildRow, getContextMenu, onMoveFavoriteToTop, tokens],
  );
  const listRows = useSelectedMarketRow(rows, selectedCoin);
  const itemsByKey = useMemo(
    () =>
      new Map<string, IPerpsMarketRowItem>(
        tokens.map((item) => [item.name, item]),
      ),
    [tokens],
  );
  const firstCoin = tokens[0]?.name;
  const badgeInfo = useNativeMarketBadgeInfo(listRef);
  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey === 'retry') {
        retry?.();
        return;
      }
      const item = event.rowKey ? itemsByKey.get(event.rowKey) : undefined;
      if (!item) return;
      if (
        favoriteMenu.handleAction(
          event,
          perpsToFavoriteMenuTarget(item),
          onMoveFavoriteToTop
            ? {
                isFirstItem: item.name === firstCoin,
                moveToTop: () => onMoveFavoriteToTop(item.name),
              }
            : undefined,
        )
      ) {
        return;
      }
      if (event.actionKey === 'perps-dex-info') {
        badgeInfo.openPerpsDex(item.dexLabel, event.anchor);
      } else if (
        event.actionKey === 'open-detail' &&
        !shouldSuppressItemPress?.()
      ) {
        onOpen(item.name);
      }
    },
    [
      badgeInfo,
      favoriteMenu,
      firstCoin,
      onMoveFavoriteToTop,
      itemsByKey,
      onOpen,
      retry,
      shouldSuppressItemPress,
    ],
  );
  const onPerpsListAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      favoriteMenu.onActionAnchorInvalidated(event);
      badgeInfo.onActionAnchorInvalidated(event);
    },
    [badgeInfo, favoriteMenu],
  );
  return (
    <Stack ref={badgeInfo.containerRef} flex={1}>
      <NativeMarketList
        listRef={listRef}
        onColumnModeChange={onColumnModeChange}
        rows={listRows}
        loading={Boolean(isLoading) && tokens.length === 0}
        errorMessage={
          isError
            ? intl.formatMessage({ id: ETranslations.global_an_error_occurred })
            : undefined
        }
        contentPaddingBottom={listContainerProps.paddingBottom}
        emptyContentHeight={listContainerProps.emptyContentHeight}
        testID={testID ?? MarketTestIDs.perpsList}
        backgroundColor={backgroundColor}
        refreshing={refreshing}
        onRefresh={onRefresh}
        listEmpty={listEmpty}
        showEnd={listEmpty ? false : undefined}
        onRowAction={handleRowAction}
        onActionAnchorInvalidated={onPerpsListAnchorInvalidated}
      />
      <NativeMarketBadgeInfo info={badgeInfo.info} onClose={badgeInfo.close} />
    </Stack>
  );
}
