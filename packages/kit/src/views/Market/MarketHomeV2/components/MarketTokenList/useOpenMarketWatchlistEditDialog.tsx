import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import {
  type BadgeModel,
  type IdentityRow,
  NativeList,
  type NativeListSnapshot,
  type ReorderEvent,
  type RowActionEvent,
} from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';

import type { IDialogInstance } from '@onekeyhq/components';
import { Dialog, Toast, YStack, useTheme } from '@onekeyhq/components';
import {
  useMarketWatchListV2Atom,
  useWatchListV2Actions,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { useHomeNativeListTheme } from '@onekeyhq/kit/src/views/Home/hooks/useHomeNativeListTheme';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { numberFormat } from '@onekeyhq/shared/src/utils/numberUtils';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

import {
  firstNativeImageUri,
  marketImage,
} from '../MarketNativeList/marketNativeListRows';

import {
  getWatchlistTokenCache,
  subscribeWatchlistTokenCache,
} from './hooks/useMarketWatchlistTokenList';

import type { IMarketToken } from './MarketTokenData';

const CELL_HEIGHT = 56;
const EDIT_DIALOG_HEIGHT = 480;
const TOKEN_LOGO_SIZE = 32;
const NETWORK_LOGO_SIZE = 16;

type IWatchlistSortParams = {
  dragItem: IMarketToken;
  prevItem: IMarketToken | undefined;
  nextItem: IMarketToken | undefined;
};

function getWatchlistTokenKey(item: IMarketToken) {
  if (item.assetId) return `asset:${item.assetId}`;
  if (item.stockId) return `stock:${item.stockId}`;
  return item.perpsCoin
    ? `perps:${item.perpsCoin}`
    : `${item.networkId}:${(item.address || '').toLowerCase()}:${item.isNative ? 1 : 0}`;
}

function tokenToWatchListItem(token: IMarketToken): IMarketWatchListItemV2 {
  return {
    chainId: token.networkId,
    contractAddress: token.address,
    sortIndex: token.sortIndex,
    isNative: token.isNative,
    perpsCoin: token.perpsCoin,
    assetId: token.assetId,
    stockId: token.stockId,
  };
}

function formatWatchlistSubtitle(item: IMarketToken): string | undefined {
  const label = item.stock?.subtitle || item.perpsSubtitle;
  const turnover = Number(item.turnover);
  const volume =
    Number.isFinite(turnover) && turnover !== 0
      ? numberFormat(String(item.turnover), {
          formatter: 'marketCap',
          formatterOptions: { currency: '$' },
        })
      : undefined;
  return [label, volume].filter(Boolean).join(' ') || undefined;
}

function buildWatchlistEditRow({
  item,
  removeAccessibilityLabel,
  verifiedTintColor,
  fallbackTintColor,
  fallbackBackground,
  badgeColor,
}: {
  item: IMarketToken;
  removeAccessibilityLabel: string;
  verifiedTintColor: string;
  fallbackTintColor: string;
  fallbackBackground: string;
  badgeColor: string;
}): IdentityRow {
  const key = getWatchlistTokenKey(item);
  const web = !platformEnv.isNative;
  const logoUri = web
    ? item.tokenImageUri || item.tokenImageUris?.[0]
    : firstNativeImageUri(item);
  const fallbackUris = item.tokenImageUris?.filter(
    (uri) => uri && uri !== logoUri,
  );
  const badges: BadgeModel[] = item.maxLeverage
    ? [
        {
          key: `${key}:leverage`,
          text: `${item.maxLeverage}x`,
          tone: 'info',
        },
      ]
    : [];

  return {
    type: 'identity',
    key,
    height: CELL_HEIGHT,
    pressDisabled: true,
    draggable: true,
    leading: {
      kind: 'token',
      image: marketImage(logoUri, TOKEN_LOGO_SIZE, web, fallbackUris),
      networkImage: marketImage(item.networkLogoUri, NETWORK_LOGO_SIZE, web),
      fallbackIcon: {
        name:
          item.stock?.source === 'index' || item.symbol.trim().startsWith('^')
            ? 'ChartColumnarOutline'
            : 'CryptoCoinOutline',
        tintColor: fallbackTintColor,
        backgroundColor: fallbackBackground,
        size: 20,
      },
      shape: 'circle',
    },
    title: item.symbol,
    titleLines: 1,
    titleIcon: item.communityRecognized
      ? {
          name: 'BadgeVerifiedSolid',
          tintColor: verifiedTintColor,
        }
      : undefined,
    badges: badges.length > 0 ? badges : undefined,
    subtitle: formatWatchlistSubtitle(item),
    subtitleLines: 1,
    trailing: [
      {
        kind: 'icon',
        name: 'DeleteOutline',
        buttonStyle: 'tertiary',
        actionKey: 'remove',
        accessibilityLabel: removeAccessibilityLabel,
      },
      { kind: 'drag' },
    ],
    style: {
      horizontalPadding: 0,
      verticalPadding: 0,
      leadingGap: 14,
      titleBadgeGap: 4,
      trailingDirection: 'horizontal',
      lineGap: 0,
      image: { width: TOKEN_LOGO_SIZE, height: TOKEN_LOGO_SIZE },
      title: { fontSize: 16, lineHeight: 24, fontWeight: 'medium' },
      subtitle: { token: '$bodySm' },
      badge: {
        fontSize: 10,
        lineHeight: 16,
        fontWeight: 'regular',
        color: badgeColor,
      },
      ...(web ? { trailingGap: 24 } : {}),
    },
  };
}

function MarketWatchlistEditDialogContent({
  onRemove,
  onSort,
}: {
  onRemove: (item: IMarketToken) => Promise<void>;
  onSort: (params: IWatchlistSortParams) => void;
}) {
  const intl = useIntl();
  const cachedDataSource = useSyncExternalStore(
    subscribeWatchlistTokenCache,
    getWatchlistTokenCache,
  );
  const [orderedItems, setOrderedItems] = useState<IMarketToken[]>(
    () => cachedDataSource,
  );

  useEffect(() => {
    setOrderedItems(cachedDataSource);
  }, [cachedDataSource]);

  const baseTheme = useHomeNativeListTheme();
  const { bg, bgStrong, iconSubdued, textInfo } = useTheme();
  const listTheme = useMemo(
    () => ({
      ...baseTheme,
      background: bg.val,
      rowBackground: bg.val,
    }),
    [baseTheme, bg.val],
  );

  const itemsByKeyRef = useRef<Map<string, IMarketToken>>(new Map());
  itemsByKeyRef.current = useMemo(
    () =>
      new Map(orderedItems.map((item) => [getWatchlistTokenKey(item), item])),
    [orderedItems],
  );

  const removeAccessibilityLabel = intl.formatMessage({
    id: ETranslations.global_remove,
  });

  const generationRef = useRef(0);
  const snapshot = useMemo<NativeListSnapshot>(() => {
    generationRef.current += 1;
    const rows = orderedItems.map((item) =>
      buildWatchlistEditRow({
        item,
        removeAccessibilityLabel,
        verifiedTintColor: listTheme.positive,
        fallbackTintColor: iconSubdued.val,
        fallbackBackground: bgStrong.val,
        badgeColor: textInfo.val,
      }),
    );
    return {
      schemaVersion: 1,
      generation: generationRef.current,
      layout: { kind: 'linear', contentPaddingHorizontal: 0 },
      capabilities: {
        // cspell:ignore reorderable
        reorderable: true,
        reorderActivation: 'handle',
      },
      theme: listTheme,
      rows,
    };
  }, [
    bgStrong.val,
    iconSubdued.val,
    listTheme,
    orderedItems,
    removeAccessibilityLabel,
    textInfo.val,
  ]);

  const handleRemove = useCallback(
    async (item: IMarketToken) => {
      try {
        await onRemove(item);
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.market_remove_from_watchlist,
          }),
        });
      } catch {
        // removal failed — data will remain unchanged via cache
      }
    },
    [intl, onRemove],
  );

  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey !== 'remove' || !event.rowKey) {
        return;
      }
      const item = itemsByKeyRef.current.get(event.rowKey);
      if (!item) {
        return;
      }
      void handleRemove(item);
    },
    [handleRemove],
  );

  const handleReorder = useCallback(
    (event: ReorderEvent) => {
      const fromIndex = orderedItems.findIndex(
        (item) => getWatchlistTokenKey(item) === event.key,
      );
      if (fromIndex < 0) {
        return;
      }
      const nextItems = [...orderedItems];
      const [dragItem] = nextItems.splice(fromIndex, 1);
      if (!dragItem) {
        return;
      }
      const toIndex = Math.max(0, Math.min(event.toIndex, nextItems.length));
      nextItems.splice(toIndex, 0, dragItem);
      const prevItem = nextItems[toIndex - 1];
      const nextItem = nextItems[toIndex + 1];
      setOrderedItems(nextItems);
      onSort({ dragItem, prevItem, nextItem });
    },
    [onSort, orderedItems],
  );

  return (
    <YStack h={EDIT_DIALOG_HEIGHT}>
      <NativeList
        style={{ flex: 1 }}
        snapshot={snapshot}
        onRowAction={handleRowAction}
        onReorder={handleReorder}
      />
    </YStack>
  );
}

export function useOpenMarketWatchlistEditDialog() {
  const intl = useIntl();
  const dialogRef = useRef<IDialogInstance | null>(null);
  const [watchlistState] = useMarketWatchListV2Atom();
  const actions = useWatchListV2Actions();
  const watchlistRef = useRef<IMarketWatchListItemV2[]>([]);
  watchlistRef.current = watchlistState.data || [];

  const handleRemove = useCallback(
    async (item: IMarketToken) => {
      if (item.perpsCoin) {
        await actions.current.removePerpsFromWatchListV2(item.perpsCoin);
      } else {
        await actions.current.removeFromWatchListV2(
          item.networkId,
          item.address,
          { assetId: item.assetId, stockId: item.stockId },
        );
      }
    },
    [actions],
  );

  const handleSort = useCallback(
    (params: IWatchlistSortParams) => {
      const { dragItem, prevItem, nextItem } = params;
      void actions.current.sortWatchListV2Items({
        target: tokenToWatchListItem(dragItem),
        prev: prevItem ? tokenToWatchListItem(prevItem) : undefined,
        next: nextItem ? tokenToWatchListItem(nextItem) : undefined,
      });
    },
    [actions],
  );

  useEffect(
    () => () => {
      if (dialogRef.current?.isExist()) {
        void dialogRef.current.close();
      }
      dialogRef.current = null;
    },
    [],
  );

  return useCallback(() => {
    if (dialogRef.current?.isExist()) {
      return;
    }

    const cached = getWatchlistTokenCache();
    if (cached.length === 0) {
      return;
    }

    dialogRef.current = Dialog.show({
      title: intl.formatMessage({
        id: ETranslations.global_favorites,
      }),
      renderContent: (
        <MarketWatchlistEditDialogContent
          onRemove={handleRemove}
          onSort={handleSort}
        />
      ),
      estimatedContentHeight: EDIT_DIALOG_HEIGHT,
      disableDrag: true,
      showFooter: false,
      onClose: async () => {
        dialogRef.current = null;
      },
    });
  }, [handleRemove, handleSort, intl]);
}
