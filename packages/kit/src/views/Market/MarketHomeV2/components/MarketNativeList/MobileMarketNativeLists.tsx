import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { useIntl } from 'react-intl';
import { Dimensions, PixelRatio, ScrollView, StyleSheet } from 'react-native';
import { NativeScroller } from 'react-native-pager-view';

import {
  Haptics,
  Icon,
  Image,
  ImpactFeedbackStyle,
  SizableText,
  Stack,
  Toast,
  XStack,
  YStack,
  useTheme,
} from '@onekeyhq/components';
import { LazyPopover } from '@onekeyhq/components/src/actions/LazyPopover';
import type { IPortalManager } from '@onekeyhq/components/src/hocs/Portal';
import { mountImperativeOverlay } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useNativeListSnapshot } from '@onekeyhq/kit/src/hooks/useNativeListSnapshot';
import { useThemeVariant } from '@onekeyhq/kit/src/hooks/useThemeVariant';
import {
  useMarketWatchListV2Atom,
  useWatchListV2Actions,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { StockIsOpenBadge } from '@onekeyhq/kit/src/views/Market/components/PerpsBadges';
import { useMarketBasicConfig } from '@onekeyhq/kit/src/views/Market/hooks';
import { prewarmMarketTokenImages } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailImagePreload';
import { preloadMarketDetailV2Page } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import { resolveMarketStockId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EEnterWay,
  EMarketEntryCategory,
  EWatchlistFrom,
} from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { getMarketWatchlistKey } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import { parseDexCoin } from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IMarketAssetListItem,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';
import type {
  IMarketStockInfo,
  IMarketStockPublicItem,
} from '@onekeyhq/shared/types/marketV2';

import { useWatchListV2Action } from '../../../components/watchListHooksV2';
import { usePerpsNavigation } from '../../../hooks/usePerpsNavigation';
import { MarketTestIDs } from '../../../testIDs';
import { useMarketPerpsTokenList } from '../MarketPerpsList/hooks/useMarketPerpsTokenList';
import { MarketRecommendList } from '../MarketRecommendList';
import { useMarketStockList } from '../MarketStockList/hooks/useMarketStockList';
import { useToMarketStockDetailPage } from '../MarketStockList/hooks/useToMarketStockDetailPage';
import { InlineActionBar } from '../MarketTokenList/components/InlineActionBar';
import { useMarketTokenList } from '../MarketTokenList/hooks/useMarketTokenList';
import {
  type IMarketWatchlistDataCache,
  useMarketWatchlistTokenList,
} from '../MarketTokenList/hooks/useMarketWatchlistTokenList';
import { useToDetailPage } from '../MarketTokenList/hooks/useToMarketDetailPage';
import { useWatchlistFilteredGroups } from '../MarketTokenList/hooks/useWatchlistFilteredGroups';
import { DEFAULT_WATCHLIST_FILTER } from '../MarketTokenList/MarketWatchlistCategorySelector';
import {
  marketTokenKey,
  shouldUseStockMetadataColumnsForTokens,
} from '../MarketTokenList/utils/tokenListHelpers';
import { useMarketTopCoins } from '../MarketTopCoinsList/hooks/useMarketTopCoins';

import {
  WATCHLIST_ADD_ACTION,
  WATCHLIST_MOVE_TO_TOP_ACTION,
  WATCHLIST_REMOVE_ACTION,
  buildMarketNativeRowPatches,
  buildMarketNativeSnapshot,
  buildPerpsMarketRow,
  buildStockMarketRow,
  buildTokenMarketRow,
  buildTopCoinMarketRow,
  buildWatchlistContextMenu,
} from './marketNativeListRows';

import type {
  IMarketNativeListPresentation,
  IPerpsMarketRowItem,
  IResponsiveMarketRow,
} from './marketNativeListRows';
import type { IMarketTimeRangeValue } from '../../types';
import type { IMarketPerpsDataCache } from '../MarketPerpsList/hooks/useMarketPerpsTokenList';
import type { IMarketToken } from '../MarketTokenList/MarketTokenData';
import type { IWatchlistFilterType } from '../MarketTokenList/MarketWatchlistCategorySelector';
import type { IMarketTopCoinsDataCache } from '../MarketTopCoinsList/hooks/useMarketTopCoins';
import type {
  ActionAnchorInvalidatedEvent,
  MarketRow,
  NativeListActionAnchor,
  NativeListContextMenu,
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';
import type { LayoutChangeEvent, ViewInstance } from 'react-native';

const NATIVE_LIST_STYLE = StyleSheet.create({
  fill: { flex: 1 },
});

export type IMarketColumnMode = 'compact' | 'two' | 'three';

export function resolveMarketColumnMode(
  width: number,
  hasLeadingAction: boolean,
): IMarketColumnMode {
  const fixedWidth = 40 + 32 + 14 + (hasLeadingAction ? 41 : 0);
  if (width >= 1024 && width - fixedWidth - 3 * 8 >= 256 + 3 * 104)
    return 'three';
  if (width >= 768 && width - fixedWidth - 2 * 8 >= 256 + 2 * 104) return 'two';
  return 'compact';
}

function useMarketNativeListPresentation(): IMarketNativeListPresentation {
  const intl = useIntl();
  const theme = useTheme();
  const themeVariant = useThemeVariant();
  return useMemo(
    () => ({
      androidPixelRatio: platformEnv.isNativeAndroid
        ? PixelRatio.get()
        : undefined,
      theme: {
        background: theme.bgApp.val,
        rowBackground: theme.bgApp.val,
        rowSelectedBackground: theme.bgActive.val,
        rowPressedBackground: theme.bgActive.val,
        subduedBackground: theme.bgSubdued.val,
        strongBackground: theme.bgStrong.val,
        primaryText: theme.text.val,
        secondaryText: theme.textSubdued.val,
        disabledText: theme.textDisabled.val,
        icon: theme.icon.val,
        iconSubdued: theme.iconSubdued.val,
        separator: theme.borderSubdued.val,
        accent: theme.iconActive.val,
        positive: theme.textSuccess.val,
        negative: theme.textCritical.val,
        criticalBackground: theme.bgCritical.val,
        inverseBackground: theme.bgInverse.val,
        inverseText: theme.textInverse.val,
        info: theme.textInfo.val,
        caution: theme.textCaution.val,
      },
      communityRecognizedAccessibilityLabel: intl.formatMessage({
        id: ETranslations.dexmarket_communityRecognized,
      }),
      leverageAccessibilityLabel: intl.formatMessage({
        id: ETranslations.perp_leverage,
      }),
      providerAccessibilityLabel: intl.formatMessage({
        id: ETranslations.swap_history_detail_provider,
      }),
      positiveBackground: theme.bgSuccessStrong.val,
      negativeBackground: theme.bgCriticalStrong.val,
      neutralBackground: theme.neutral9.val,
      infoBackground: theme.bgInfo.val,
      infoText: theme.textInfo.val,
      tokenBackground:
        themeVariant === 'dark' ? theme.neutral6.val : theme.bgApp.val,
      tokenBorderColor:
        themeVariant === 'dark' ? theme.neutral2.val : undefined,
    }),
    [intl, theme, themeVariant],
  );
}

function useSnapshotGeneration(identity: string) {
  const identityRef = useRef(identity);
  const generationRef = useRef(1);
  if (identityRef.current !== identity) {
    identityRef.current = identity;
    generationRef.current += 1;
  }
  return generationRef.current;
}

type INativeMarketListProps = {
  listRef: RefObject<NativeListRef | null>;
  rows: readonly MarketRow[];
  loading: boolean;
  loadingMore?: boolean;
  loadMoreError?: boolean;
  errorMessage?: string;
  canLoadMore?: boolean;
  showEnd?: boolean;
  contentPaddingBottom: number;
  emptyContentHeight?: number;
  emptyContentTopSpacing?: number;
  testID?: string;
  onRowAction: (event: RowActionEvent) => void;
  onActionAnchorInvalidated?: (event: ActionAnchorInvalidatedEvent) => void;
  onEndReached?: () => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  listEmpty?: ReactElement;
  backgroundColor?: string;
  changeColumnTitle?: string;
  onColumnModeChange?: (mode: IMarketColumnMode) => void;
};

function NativeMarketList({
  listRef,
  rows,
  loading,
  loadingMore,
  loadMoreError,
  errorMessage,
  canLoadMore,
  showEnd,
  contentPaddingBottom,
  emptyContentHeight,
  emptyContentTopSpacing,
  testID,
  onRowAction,
  onActionAnchorInvalidated,
  onEndReached,
  onRefresh,
  refreshing,
  listEmpty,
  backgroundColor,
  changeColumnTitle,
  onColumnModeChange,
}: INativeMarketListProps) {
  const intl = useIntl();
  const basePresentation = useMarketNativeListPresentation();
  const presentation = useMemo(
    () =>
      backgroundColor
        ? {
            ...basePresentation,
            theme: {
              ...basePresentation.theme,
              background: backgroundColor,
              rowBackground: backgroundColor,
            },
          }
        : basePresentation,
    [backgroundColor, basePresentation],
  );
  const [listWidth, setListWidth] = useState(0);
  const hasLeadingAction = rows.some((row) => Boolean(row.leadingAction));
  const columnMode = platformEnv.isNative
    ? resolveMarketColumnMode(listWidth, hasLeadingAction)
    : 'compact';
  const responsiveRows = useMemo(
    () =>
      rows.map((row) => {
        const { metrics, volumeSubtitle, ...compactRow } =
          row as IResponsiveMarketRow;
        if (columnMode === 'compact' || !metrics) return compactRow;
        if (columnMode === 'three' && volumeSubtitle) {
          const {
            subtitle: _subtitle,
            subtitleSegments: _subtitleSegments,
            ...identityRow
          } = compactRow;
          return { ...identityRow, metrics };
        }
        return {
          ...compactRow,
          metrics: metrics.slice(0, columnMode === 'two' ? 2 : 3),
        };
      }),
    [columnMode, rows],
  );
  const onListLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      setListWidth(width);
      onColumnModeChange?.(resolveMarketColumnMode(width, hasLeadingAction));
    },
    [hasLeadingAction, onColumnModeChange],
  );
  const structuralIdentity = `${rows.map((row) => row.key).join('|')}:${
    loading && rows.length === 0
  }:${Boolean(errorMessage && rows.length === 0)}:${Boolean(
    loadingMore,
  )}:${Boolean(loadMoreError)}:${Boolean(canLoadMore)}:${Boolean(showEnd)}:${
    rows.length === 0 ? (emptyContentHeight ?? 0) : 0
  }`;
  const generation = useSnapshotGeneration(structuralIdentity);
  const hasCustomEmpty = Boolean(listEmpty);
  const snapshot = useMemo(() => {
    const result = buildMarketNativeSnapshot({
      rows: responsiveRows,
      generation,
      presentation,
      loading,
      loadingMore,
      loadMoreError,
      errorMessage,
      noDataMessage: intl.formatMessage({
        id: ETranslations.global_no_data,
      }),
      retryMessage: intl.formatMessage({ id: ETranslations.global_retry }),
      canLoadMore,
      showEnd,
      contentPaddingBottom,
      canRefresh: Boolean(onRefresh),
      refreshing,
      emptyContentHeight,
      emptyContentTopSpacing,
    });
    return hasCustomEmpty ? { ...result, emptyState: undefined } : result;
  }, [
    canLoadMore,
    contentPaddingBottom,
    emptyContentHeight,
    emptyContentTopSpacing,
    errorMessage,
    hasCustomEmpty,
    refreshing,
    onRefresh,
    generation,
    intl,
    loadMoreError,
    loading,
    loadingMore,
    presentation,
    responsiveRows,
    showEnd,
  ]);
  const nativeSnapshot = useNativeListSnapshot({
    snapshot,
    listRef,
    planPatches: buildMarketNativeRowPatches,
  });
  const listHeader =
    columnMode !== 'compact' ? (
      <XStack px={20} py="$2">
        <Stack width={hasLeadingAction ? 87 : 46} />
        <XStack flex={1} gap="$2">
          <SizableText flex={2} size="$bodySmMedium" color="$textSubdued">
            {columnMode === 'three'
              ? intl.formatMessage({ id: ETranslations.global_name })
              : `${intl.formatMessage({
                  id: ETranslations.global_name,
                })} / ${intl.formatMessage({
                  id: ETranslations.market_stock_volume__title,
                })}`}
          </SizableText>
          <SizableText
            flex={1}
            textAlign="right"
            size="$bodySmMedium"
            color="$textSubdued"
          >
            {intl.formatMessage({ id: ETranslations.global_price })}
          </SizableText>
          <SizableText
            flex={1}
            textAlign="right"
            size="$bodySmMedium"
            color="$textSubdued"
          >
            {changeColumnTitle ??
              intl.formatMessage({
                id: ETranslations.dexmarket_banner_token_24hchange,
              })}
          </SizableText>
          {columnMode === 'three' ? (
            <SizableText
              flex={1}
              textAlign="right"
              size="$bodySmMedium"
              color="$textSubdued"
            >
              {intl.formatMessage({
                id: ETranslations.market_stock_volume__title,
              })}
            </SizableText>
          ) : null}
        </XStack>
      </XStack>
    ) : undefined;
  return (
    <NativeList
      ref={listRef}
      style={NATIVE_LIST_STYLE.fill}
      snapshot={nativeSnapshot}
      listHeader={listHeader}
      listEmpty={listEmpty}
      onRefresh={onRefresh}
      testID={testID}
      onLayout={onListLayout}
      onRowAction={onRowAction}
      onActionAnchorInvalidated={onActionAnchorInvalidated}
      onEndReached={onEndReached}
    />
  );
}

type IMarketBadgeInfo =
  | {
      kind: 'token-tags';
      communityRecognized?: boolean;
      stock?: IMarketStockInfo;
      anchor: NativeListActionAnchor;
      left: number;
      top: number;
    }
  | {
      kind: 'perps-dex';
      dexLabel: string;
      anchor: NativeListActionAnchor;
      left: number;
      top: number;
    };

function getPerpsDexDescriptionId(dexLabel: string) {
  if (dexLabel === 'xyz') return ETranslations.perp_xyz_market__desc;
  if (dexLabel === 'para') return ETranslations.perp_para_market__desc;
  return ETranslations.perp_io_market__desc;
}

function getStockLabelId(stock: IMarketStockInfo | undefined) {
  if (stock?.source === 'ondo') {
    return ETranslations.dexmarket_tokenized_ondo;
  }
  if (stock?.source === 'xstock') {
    return ETranslations.dexmarket_tokenized_xstock;
  }
  return undefined;
}

function NativeMarketBadgeInfo({
  info,
  onClose,
}: {
  info: IMarketBadgeInfo | undefined;
  onClose: () => void;
}) {
  const intl = useIntl();
  if (!info) return null;

  const anchorElement = (
    <Stack
      width={info.anchor.windowRect.width}
      height={info.anchor.windowRect.height}
      pointerEvents="none"
    />
  );

  let popover;
  if (info.kind === 'perps-dex') {
    const descriptionId = getPerpsDexDescriptionId(info.dexLabel);
    popover = (
      <LazyPopover
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={info.dexLabel}
        placement="top"
        renderTrigger={anchorElement}
        renderContent={
          <YStack px="$5" pb="$4" maxWidth={360}>
            <SizableText size="$bodyLg">
              {intl.formatMessage({ id: descriptionId })}
            </SizableText>
          </YStack>
        }
      />
    );
  } else {
    const { communityRecognized, stock } = info;
    const stockLabelId = getStockLabelId(stock);
    popover = (
      <LazyPopover
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        title={intl.formatMessage({ id: ETranslations.send_tag })}
        placement="bottom"
        renderTrigger={anchorElement}
        renderContent={
          <YStack px="$5" pb="$5" pt="$1" gap="$4">
            {communityRecognized ? (
              <XStack alignItems="center" gap="$3">
                <Icon
                  name="BadgeRecognizedSolid"
                  size="$6"
                  color="$iconSuccess"
                />
                <SizableText size="$bodyLgMedium" flex={1} flexWrap="wrap">
                  {intl.formatMessage({
                    id: ETranslations.dexmarket_communityRecognized,
                  })}
                </SizableText>
              </XStack>
            ) : null}
            {stock?.sourceLogoUri ? (
              <XStack alignItems="center" gap="$3">
                <Stack
                  width="$6"
                  height="$6"
                  alignItems="center"
                  justifyContent="center"
                >
                  <Image
                    width={20}
                    height={20}
                    borderRadius="$full"
                    source={{ uri: stock.sourceLogoUri }}
                  />
                </Stack>
                <SizableText size="$bodyLgMedium" flex={1} flexWrap="wrap">
                  {stockLabelId
                    ? intl.formatMessage({ id: stockLabelId })
                    : stock.title}
                </SizableText>
              </XStack>
            ) : null}
            {stock ? (
              <YStack gap="$2">
                <XStack>
                  <StockIsOpenBadge stock={stock} />
                </XStack>
                {stock.description ? (
                  <SizableText size="$bodyMd" color="$textSubdued">
                    {stock.description}
                  </SizableText>
                ) : null}
              </YStack>
            ) : null}
          </YStack>
        }
      />
    );
  }

  return (
    <Stack
      position="absolute"
      left={info.left}
      top={info.top}
      width={info.anchor.windowRect.width}
      height={info.anchor.windowRect.height}
      pointerEvents="box-none"
    >
      {popover}
    </Stack>
  );
}

function useNativeMarketBadgeInfo(listRef: RefObject<NativeListRef | null>) {
  const containerRef = useRef<ViewInstance>(null);
  const [info, setInfo] = useState<IMarketBadgeInfo>();

  const close = useCallback(() => {
    setInfo((current) => {
      if (current?.anchor) {
        listRef.current?.setActionAnchorState({
          token: current.anchor.token,
          open: false,
          restoreFocus: true,
        });
      }
      return undefined;
    });
  }, [listRef]);

  const openTokenTags = useCallback(
    (item: IMarketToken, anchor?: NativeListActionAnchor) => {
      if (!anchor) return;
      listRef.current?.setActionAnchorState({
        token: anchor.token,
        open: true,
      });
      containerRef.current?.measureInWindow((x, y) => {
        setInfo({
          kind: 'token-tags',
          communityRecognized: item.communityRecognized,
          stock: item.stock,
          anchor,
          left: anchor.windowRect.x - x,
          top: anchor.windowRect.y - y,
        });
      });
    },
    [listRef],
  );

  const openPerpsDex = useCallback(
    (dexLabel: string | undefined, anchor?: NativeListActionAnchor) => {
      const normalizedDexLabel = dexLabel?.toLowerCase();
      if (
        normalizedDexLabel !== 'xyz' &&
        normalizedDexLabel !== 'para' &&
        normalizedDexLabel !== 'io'
      ) {
        return;
      }
      if (!anchor) return;
      listRef.current?.setActionAnchorState({
        token: anchor.token,
        open: true,
      });
      containerRef.current?.measureInWindow((x, y) => {
        setInfo({
          kind: 'perps-dex',
          dexLabel: normalizedDexLabel,
          anchor,
          left: anchor.windowRect.x - x,
          top: anchor.windowRect.y - y,
        });
      });
    },
    [listRef],
  );

  const onActionAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      if (event.token === info?.anchor?.token) close();
    },
    [close, info?.anchor?.token],
  );

  return {
    containerRef,
    info,
    close,
    openTokenTags,
    openPerpsDex,
    onActionAnchorInvalidated,
  };
}

function prewarmTokenDetail(item: IMarketToken) {
  void preloadMarketDetailV2Page({
    includeBodyModules: !platformEnv.isNative || platformEnv.isNativeIOSPad,
    includeHeavyModules: true,
    isStockRoute: Boolean(resolveMarketStockId(item)),
    layout: 'mobile',
  });
  prewarmMarketTokenImages(item);
}

// NativeList presents these menus natively; older binaries ignore them and keep
// the inline action bars.
function useWatchlistContextMenus() {
  const intl = useIntl();
  return useMemo(() => {
    if (!platformEnv.isNative) return undefined;
    const titles = {
      moveToTop: intl.formatMessage({ id: ETranslations.market_move_to_top }),
      add: intl.formatMessage({ id: ETranslations.market_add_to_watchlist }),
      remove: intl.formatMessage({
        id: ETranslations.market_remove_from_watchlist,
      }),
    };
    return {
      add: buildWatchlistContextMenu(['add'], titles),
      remove: buildWatchlistContextMenu(['remove'], titles),
      moveToTopOrRemove: buildWatchlistContextMenu(
        ['moveToTop', 'remove'],
        titles,
      ),
    };
  }, [intl]);
}

function withContextMenu(
  row: IResponsiveMarketRow,
  contextMenu: NativeListContextMenu | undefined,
): IResponsiveMarketRow {
  return contextMenu ? { ...row, contextMenu } : row;
}

type IFavoriteMenuTarget = Omit<IMarketWatchListItemV2, 'sortIndex'> & {
  symbol: string;
};

function tokenToFavoriteMenuTarget(item: IMarketToken): IFavoriteMenuTarget {
  if (item.perpsCoin) {
    return {
      chainId: '',
      contractAddress: '',
      perpsCoin: item.perpsCoin,
      symbol: item.symbol,
    };
  }
  // Listings are keyed by assetId / stockId alone, like MarketStarV2.
  const isListing = Boolean(item.assetId || item.stockId);
  return {
    chainId: isListing ? '' : item.networkId,
    contractAddress: isListing ? '' : item.address,
    isNative: item.isNative,
    assetId: item.assetId,
    stockId: item.stockId,
    symbol: item.symbol,
  };
}

function stockToFavoriteMenuTarget(
  item: IMarketStockPublicItem,
): IFavoriteMenuTarget {
  return {
    chainId: '',
    contractAddress: '',
    stockId: item.stockId,
    symbol: item.symbol,
  };
}

function topCoinToFavoriteMenuTarget(
  item: IMarketAssetListItem,
): IFavoriteMenuTarget {
  return {
    chainId: '',
    contractAddress: '',
    assetId: item.assetId,
    symbol: item.symbol.toUpperCase(),
  };
}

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

function getFavoriteMenuAnchorPoint(anchor?: NativeListActionAnchor) {
  if (!anchor) return undefined;
  return {
    x: Dimensions.get('window').width * 0.48,
    y:
      (anchor.windowPoint?.y ??
        anchor.windowRect.y + anchor.windowRect.height / 2) - 4,
  };
}

// Favorites are hidden in travel mode (no stars, no Favorites tab), so the
// long-press shortcut to them is too.
function isFavoriteMenuEnabled() {
  return (
    travelModeManager.getRuntimeEnvironmentSync().profile.kind !== 'travel-mode'
  );
}

/**
 * Long-press menu for the non-Favorites lists: one entry that adds the row to
 * Favorites, or removes it when it is already there.
 */
type IFavoriteReorderAction = {
  isFirstItem: boolean;
  moveToTop: () => Promise<void>;
};

function useNativeFavoriteMenu(listRef: RefObject<NativeListRef | null>) {
  const intl = useIntl();
  const watchListActions = useWatchListV2Action();
  // The perps wrappers report failures on their own and return nothing, so
  // perps go through the atom actions to know whether to confirm.
  const rawWatchListActions = useWatchListV2Actions();
  const [{ data: watchListData, isMounted }] = useMarketWatchListV2Atom();
  const portalRef = useRef<IPortalManager | null>(null);
  const menuAnchorRef = useRef<NativeListActionAnchor | undefined>(undefined);
  const stateRef = useRef({ watchListActions, watchListData, isMounted });
  stateRef.current = { watchListActions, watchListData, isMounted };

  const contextMenus = useWatchlistContextMenus();
  const isEnabled = isFavoriteMenuEnabled();
  const watchlistKeys = useMemo(
    () => new Set(watchListData.map(getMarketWatchlistKey)),
    [watchListData],
  );
  const getContextMenu = useCallback(
    (target: IFavoriteMenuTarget, canMoveToTop = false) => {
      if (!contextMenus || !isEnabled || !isMounted) return undefined;
      if (!watchlistKeys.has(getMarketWatchlistKey(target)))
        return contextMenus.add;
      return canMoveToTop
        ? contextMenus.moveToTopOrRemove
        : contextMenus.remove;
    },
    [contextMenus, isEnabled, isMounted, watchlistKeys],
  );

  const close = useCallback(
    (restoreFocus = true) => {
      const anchor = menuAnchorRef.current;
      if (anchor) {
        listRef.current?.setActionAnchorState({
          token: anchor.token,
          open: false,
          restoreFocus,
        });
      }
      menuAnchorRef.current = undefined;
      portalRef.current?.destroy();
      portalRef.current = null;
    },
    [listRef],
  );

  const toggleFavorite = useCallback(
    async (target: IFavoriteMenuTarget, isInWatchlist: boolean) => {
      const { watchListActions: actions } = stateRef.current;
      const { symbol, ...item } = target;
      if (item.perpsCoin) {
        try {
          if (isInWatchlist) {
            await rawWatchListActions.current.removePerpsFromWatchListV2(
              item.perpsCoin,
            );
          } else {
            await rawWatchListActions.current.addPerpsIntoWatchListV2(
              item.perpsCoin,
            );
          }
        } catch {
          Toast.error({
            title: intl.formatMessage({
              id: ETranslations.global_an_error_occurred,
            }),
          });
          return;
        }
      } else if (isInWatchlist) {
        const removed = await actions.removeFromWatchListV2(
          item.chainId,
          item.contractAddress,
          { assetId: item.assetId, stockId: item.stockId },
        );
        if (!removed) return;
        defaultLogger.dex.watchlist.dexRemoveFromWatchlist({
          network: item.chainId,
          tokenSymbol: symbol,
          tokenContract: item.contractAddress,
          removeFrom: EWatchlistFrom.Homepage,
        });
      } else {
        const added = await actions.addIntoWatchListV2([item]);
        if (!added) return;
        defaultLogger.dex.watchlist.dexAddToWatchlist({
          network: item.chainId,
          tokenSymbol: symbol,
          tokenContract: item.contractAddress,
          addFrom: EWatchlistFrom.Homepage,
        });
      }
      Toast.success({
        title: intl.formatMessage({
          id: isInWatchlist
            ? ETranslations.market_remove_from_watchlist
            : ETranslations.market_add_to_watchlist,
        }),
      });
    },
    [intl, rawWatchListActions],
  );

  const moveFavorite = useCallback(
    async (target: IFavoriteMenuTarget, reorder: IFavoriteReorderAction) => {
      if (
        reorder.isFirstItem ||
        !isFavoriteMenuEnabled() ||
        !stateRef.current.isMounted
      )
        return;
      const key = getMarketWatchlistKey(target);
      if (
        !stateRef.current.watchListData.some(
          (entry) => getMarketWatchlistKey(entry) === key,
        )
      )
        return;
      try {
        await reorder.moveToTop();
        Toast.success({
          title: intl.formatMessage({ id: ETranslations.market_move_to_top }),
        });
      } catch {
        Toast.error({
          title: intl.formatMessage({
            id: ETranslations.global_an_error_occurred,
          }),
        });
      }
    },
    [intl],
  );

  const show = useCallback(
    (
      target: IFavoriteMenuTarget,
      anchor?: NativeListActionAnchor,
      reorder?: IFavoriteReorderAction,
    ) => {
      close(false);
      if (!isFavoriteMenuEnabled() || !stateRef.current.isMounted) return;
      const targetKey = getMarketWatchlistKey(target);
      const isInWatchlist = stateRef.current.watchListData.some(
        (item) => getMarketWatchlistKey(item) === targetKey,
      );
      menuAnchorRef.current = anchor;
      if (anchor) {
        listRef.current?.setActionAnchorState({
          token: anchor.token,
          open: true,
        });
      }
      Haptics.impact(ImpactFeedbackStyle.Medium);
      portalRef.current = mountImperativeOverlay({
        target: 'global',
        node: (
          <InlineActionBar
            isInWatchlist={isInWatchlist}
            isFirstItem={reorder?.isFirstItem}
            onMoveToTop={
              reorder && isInWatchlist
                ? () => {
                    close();
                    void moveFavorite(target, reorder);
                  }
                : undefined
            }
            anchor={getFavoriteMenuAnchorPoint(anchor)}
            onToggleWatchlist={() => {
              close();
              // Travel mode can switch on while the bar is open.
              if (!isFavoriteMenuEnabled()) return;
              void toggleFavorite(target, isInWatchlist);
            }}
            onDismiss={() => close()}
          />
        ),
      });
    },
    [close, listRef, moveFavorite, toggleFavorite],
  );

  /** Runs a favorite action; false leaves the event to the list. */
  const handleAction = useCallback(
    (
      event: RowActionEvent,
      target: IFavoriteMenuTarget,
      reorder?: IFavoriteReorderAction,
    ) => {
      switch (event.actionKey) {
        case 'favorite-menu':
          show(target, event.anchor, reorder);
          return true;
        case WATCHLIST_MOVE_TO_TOP_ACTION:
          if (reorder) void moveFavorite(target, reorder);
          return true;
        case WATCHLIST_ADD_ACTION:
        case WATCHLIST_REMOVE_ACTION:
          // Travel mode can switch on while the menu is open.
          if (isFavoriteMenuEnabled()) {
            void toggleFavorite(
              target,
              event.actionKey === WATCHLIST_REMOVE_ACTION,
            );
          }
          return true;
        default:
          return false;
      }
    },
    [moveFavorite, show, toggleFavorite],
  );

  const onActionAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      if (event.token === menuAnchorRef.current?.token) close(false);
    },
    [close],
  );

  useEffect(() => () => close(false), [close]);

  return { getContextMenu, handleAction, onActionAnchorInvalidated };
}

type ISharedListProps = {
  listContainerProps: {
    emptyContentPaddingTop?: number;
    emptyContentHeight?: number;
    emptyScrollContentMinHeight?: number;
    paddingBottom: number;
  };
  shouldSuppressItemPress?: () => boolean;
  onColumnModeChange?: (mode: IMarketColumnMode) => void;
};

export type IMobileMarketNativeTokenListProps = ISharedListProps & {
  networkId: string;
  selectedCategory?: string;
  stockCategory?: string;
  timeRange?: IMarketTimeRangeValue;
  onStockDataChange?: (categoryId: string, isStockData: boolean) => void;
};

function MobileMarketNativeTokenListImpl({
  networkId,
  selectedCategory,
  stockCategory,
  timeRange,
  onStockDataChange,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativeTokenListProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation();
  const toMarketDetailPage = useToDetailPage({
    marketTokenCategory: selectedCategory,
    from: EEnterWay.MarketList,
  });
  const result = useMarketTokenList({
    networkId,
    initialSortBy: 'v24hUSD',
    initialSortType: 'desc',
    pageSize: 20,
    type: selectedCategory,
    category: stockCategory,
    timeRange,
  });
  const isStockData = useMemo(
    () => shouldUseStockMetadataColumnsForTokens(result.data),
    [result.data],
  );
  useEffect(() => {
    if (selectedCategory) {
      onStockDataChange?.(selectedCategory, isStockData);
    }
  }, [isStockData, onStockDataChange, selectedCategory]);
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useNativeFavoriteMenu(listRef);
  const { getContextMenu } = favoriteMenu;
  const rows = useMemo(
    () =>
      result.data.map((item) =>
        withContextMenu(
          buildTokenMarketRow({
            item,
            presentation,
            favoriteMenu: isFavoriteMenuOn,
            responsive: true,
          }),
          getContextMenu(tokenToFavoriteMenuTarget(item)),
        ),
      ),
    [getContextMenu, isFavoriteMenuOn, presentation, result.data],
  );
  const itemsByKey = useMemo(
    () => new Map(result.data.map((item) => [marketTokenKey(item), item])),
    [result.data],
  );
  const badgeInfo = useNativeMarketBadgeInfo(listRef);
  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey === 'retry') {
        void result.refetch().catch(() => undefined);
        return;
      }
      if (event.actionKey === 'load-more-retry') {
        void result.loadMore();
        return;
      }
      const item = event.rowKey ? itemsByKey.get(event.rowKey) : undefined;
      if (!item) return;
      if (favoriteMenu.handleAction(event, tokenToFavoriteMenuTarget(item))) {
        return;
      }
      if (event.actionKey === 'prewarm-detail') {
        prewarmTokenDetail(item);
      } else if (event.actionKey === 'token-tags') {
        badgeInfo.openTokenTags(item, event.anchor);
      } else if (
        event.actionKey === 'open-detail' &&
        !shouldSuppressItemPress?.()
      ) {
        void toMarketDetailPage({
          ...item,
          tokenAddress: item.address,
          networkId: item.networkId,
          symbol: item.symbol,
          isNative: item.isNative,
        });
      }
    },
    [
      badgeInfo,
      favoriteMenu,
      itemsByKey,
      result,
      shouldSuppressItemPress,
      toMarketDetailPage,
    ],
  );
  const onTokenListAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      favoriteMenu.onActionAnchorInvalidated(event);
      badgeInfo.onActionAnchorInvalidated(event);
    },
    [badgeInfo, favoriteMenu],
  );
  const showSkeleton =
    (Boolean(result.isLoading) && result.data.length === 0) ||
    Boolean(result.isNetworkSwitching);
  return (
    <Stack ref={badgeInfo.containerRef} flex={1}>
      <NativeMarketList
        listRef={listRef}
        onColumnModeChange={onColumnModeChange}
        rows={rows}
        changeColumnTitle={intl.formatMessage({
          id: ETranslations.dexmarket_token_change,
        })}
        loading={showSkeleton}
        errorMessage={
          result.isError
            ? intl.formatMessage({ id: ETranslations.global_an_error_occurred })
            : undefined
        }
        loadingMore={result.isLoadingMore}
        loadMoreError={result.isLoadMoreError}
        canLoadMore={result.canLoadMore}
        contentPaddingBottom={listContainerProps.paddingBottom}
        emptyContentHeight={listContainerProps.emptyContentHeight}
        onRowAction={handleRowAction}
        onActionAnchorInvalidated={onTokenListAnchorInvalidated}
        onEndReached={() => {
          if (
            result.canLoadMore &&
            !result.isLoadingMore &&
            !result.isLoadMoreError &&
            !result.isProvisionalFirstPageResult
          ) {
            void result.loadMore();
          }
        }}
      />
      <NativeMarketBadgeInfo info={badgeInfo.info} onClose={badgeInfo.close} />
    </Stack>
  );
}

export const MobileMarketNativeTokenList = memo(
  MobileMarketNativeTokenListImpl,
);

export type IMobileMarketNativeWatchlistProps = ISharedListProps & {
  selectedFilter?: IWatchlistFilterType;
  dataCacheRef?: RefObject<IMarketWatchlistDataCache | undefined>;
};

function MobileMarketNativeWatchlistImpl({
  selectedFilter = DEFAULT_WATCHLIST_FILTER,
  dataCacheRef,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativeWatchlistProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation();
  const toMarketDetailPage = useToDetailPage({
    from: EEnterWay.MarketList,
    entryCategory: EMarketEntryCategory.Watchlist,
  });
  const { navigateToPerps } = usePerpsNavigation();
  const [watchlistState] = useMarketWatchListV2Atom();
  const { recommendedTokens } = useMarketBasicConfig();
  const actions = useWatchListV2Actions();
  const portalRef = useRef<IPortalManager | null>(null);
  const menuAnchorRef = useRef<NativeListActionAnchor | undefined>(undefined);

  useEffect(() => {
    const refresh = async () => {
      await actions.current.refreshWatchListV2();
    };
    appEventBus.on(EAppEventBusNames.RefreshMarketWatchList, refresh);
    appEventBus.on(EAppEventBusNames.MarketWatchListV2Changed, refresh);
    return () => {
      appEventBus.off(EAppEventBusNames.RefreshMarketWatchList, refresh);
      appEventBus.off(EAppEventBusNames.MarketWatchListV2Changed, refresh);
    };
  }, [actions]);

  useEffect(() => {
    void backgroundApiProxy.serviceMarketV2.reconcilePerpsFavorites();
  }, []);

  const watchlist = useMemo(
    () => watchlistState.data || [],
    [watchlistState.data],
  );
  const result = useMarketWatchlistTokenList({
    watchlist,
    isWatchlistReady: watchlistState.isMounted,
    pageSize: 999,
    dataCacheRef,
  });
  const filteredGroups = useWatchlistFilteredGroups(result.data);
  const filteredData = filteredGroups[selectedFilter];
  const contextMenus = useWatchlistContextMenus();
  const rows = useMemo(
    () =>
      filteredData.map((item, index) =>
        withContextMenu(
          buildTokenMarketRow({
            item,
            presentation,
            watchlist: true,
            responsive: true,
          }),
          // A row that is already first has no Move to top entry.
          index === 0 ? contextMenus?.remove : contextMenus?.moveToTopOrRemove,
        ),
      ),
    [contextMenus, filteredData, presentation],
  );
  const itemsByKey = useMemo(
    () => new Map(filteredData.map((item) => [marketTokenKey(item), item])),
    [filteredData],
  );
  const badgeInfo = useNativeMarketBadgeInfo(listRef);

  const tokenToWatchListItem = useCallback(
    (token: IMarketToken): IMarketWatchListItemV2 => ({
      chainId: token.networkId,
      contractAddress: token.address,
      sortIndex: token.sortIndex,
      isNative: token.isNative,
      perpsCoin: token.perpsCoin,
      assetId: token.assetId,
      stockId: token.stockId,
    }),
    [],
  );

  const moveToTop = useCallback(
    async (item: IMarketToken) => {
      try {
        await actions.current.moveToTopV2(tokenToWatchListItem(item));
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.market_move_to_top,
          }),
        });
      } catch {
        // Errors are handled by the watchlist service.
      }
    },
    [actions, intl, tokenToWatchListItem],
  );

  const removeFromWatchlist = useCallback(
    async (item: IMarketToken) => {
      try {
        if (item.perpsCoin) {
          await actions.current.removePerpsFromWatchListV2(item.perpsCoin);
        } else {
          await actions.current.removeFromWatchListV2(
            item.networkId,
            item.address,
            { assetId: item.assetId, stockId: item.stockId },
          );
        }
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.market_remove_from_watchlist,
          }),
        });
      } catch {
        // Errors are handled by the watchlist service.
      }
    },
    [actions, intl],
  );

  const closeMenu = useCallback((restoreFocus = true) => {
    const anchor = menuAnchorRef.current;
    if (anchor) {
      listRef.current?.setActionAnchorState({
        token: anchor.token,
        open: false,
        restoreFocus,
      });
    }
    menuAnchorRef.current = undefined;
    portalRef.current?.destroy();
    portalRef.current = null;
  }, []);

  const showContextMenu = useCallback(
    (item: IMarketToken, index: number, anchor?: NativeListActionAnchor) => {
      closeMenu(false);
      menuAnchorRef.current = anchor;
      if (anchor) {
        listRef.current?.setActionAnchorState({
          token: anchor.token,
          open: true,
        });
      }
      Haptics.impact(ImpactFeedbackStyle.Medium);
      portalRef.current = mountImperativeOverlay({
        target: 'global',
        node: (
          <InlineActionBar
            isFirstItem={index === 0}
            anchor={
              anchor
                ? {
                    x: Dimensions.get('window').width * 0.48,
                    y:
                      (anchor.windowPoint?.y ??
                        anchor.windowRect.y + anchor.windowRect.height / 2) - 4,
                  }
                : undefined
            }
            onMoveToTop={async () => {
              closeMenu();
              await moveToTop(item);
            }}
            onToggleWatchlist={async () => {
              closeMenu();
              await removeFromWatchlist(item);
            }}
            onDismiss={() => closeMenu()}
          />
        ),
      });
    },
    [closeMenu, moveToTop, removeFromWatchlist],
  );

  useEffect(() => () => closeMenu(false), [closeMenu]);

  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey === 'retry') {
        void result.refetch();
        return;
      }
      const item = event.rowKey ? itemsByKey.get(event.rowKey) : undefined;
      if (!item) return;
      if (event.actionKey === 'prewarm-detail') {
        prewarmTokenDetail(item);
      } else if (event.actionKey === 'token-tags') {
        badgeInfo.openTokenTags(item, event.anchor);
      } else if (event.actionKey === 'perps-dex-info') {
        badgeInfo.openPerpsDex(
          item.perpsCoin ? parseDexCoin(item.perpsCoin).dexLabel : undefined,
          event.anchor,
        );
      } else if (event.actionKey === 'watchlist-menu') {
        showContextMenu(item, filteredData.indexOf(item), event.anchor);
      } else if (event.actionKey === WATCHLIST_MOVE_TO_TOP_ACTION) {
        void moveToTop(item);
      } else if (event.actionKey === WATCHLIST_REMOVE_ACTION) {
        void removeFromWatchlist(item);
      } else if (
        event.actionKey === 'open-detail' &&
        !shouldSuppressItemPress?.()
      ) {
        if (item.perpsCoin) {
          navigateToPerps(item.perpsCoin);
        } else {
          void toMarketDetailPage({
            ...item,
            tokenAddress: item.address,
            networkId: item.networkId,
            symbol: item.symbol,
            isNative: item.isNative,
          });
        }
      }
    },
    [
      badgeInfo,
      filteredData,
      itemsByKey,
      moveToTop,
      navigateToPerps,
      removeFromWatchlist,
      result,
      shouldSuppressItemPress,
      showContextMenu,
      toMarketDetailPage,
    ],
  );

  const onActionAnchorInvalidated = useCallback(
    (event: ActionAnchorInvalidatedEvent) => {
      if (event.token === menuAnchorRef.current?.token) closeMenu(false);
      badgeInfo.onActionAnchorInvalidated(event);
    },
    [badgeInfo, closeMenu],
  );

  const showSkeleton = Boolean(result.isLoading) && result.data.length === 0;
  if (!watchlistState.isMounted) {
    return <ScrollView style={NATIVE_LIST_STYLE.fill} />;
  }
  if (watchlist.length === 0 || (!showSkeleton && result.data.length === 0)) {
    const paddingTop = listContainerProps.emptyContentPaddingTop ?? 16;
    const recommendations = (
      <Stack alignItems="center">
        <MarketRecommendList
          maxSize={8}
          recommendedTokens={recommendedTokens}
        />
      </Stack>
    );
    if (platformEnv.isNativeAndroid) {
      return (
        <NativeScroller
          style={NATIVE_LIST_STYLE.fill}
          testID="market-favorites-empty-scroll"
          contentContainerStyle={{
            paddingTop,
            paddingBottom: listContainerProps.paddingBottom,
            minHeight: listContainerProps.emptyScrollContentMinHeight,
          }}
        >
          {recommendations}
        </NativeScroller>
      );
    }
    return (
      <ScrollView
        style={NATIVE_LIST_STYLE.fill}
        nestedScrollEnabled
        contentInsetAdjustmentBehavior="never"
        testID="market-favorites-empty-scroll"
        contentContainerStyle={{
          // Keep blank-area touches inside the iOS scroll view's content.
          flexGrow: platformEnv.isNativeIOS ? 1 : undefined,
          paddingTop,
          minHeight: listContainerProps.emptyScrollContentMinHeight,
        }}
      >
        {recommendations}
      </ScrollView>
    );
  }

  return (
    <Stack ref={badgeInfo.containerRef} flex={1}>
      <NativeMarketList
        listRef={listRef}
        onColumnModeChange={onColumnModeChange}
        rows={rows}
        loading={showSkeleton}
        errorMessage={
          result.isError
            ? intl.formatMessage({ id: ETranslations.global_an_error_occurred })
            : undefined
        }
        showEnd={false}
        contentPaddingBottom={listContainerProps.paddingBottom}
        emptyContentTopSpacing={40}
        testID={MarketTestIDs.watchList}
        onRowAction={handleRowAction}
        onActionAnchorInvalidated={onActionAnchorInvalidated}
      />
      <NativeMarketBadgeInfo info={badgeInfo.info} onClose={badgeInfo.close} />
    </Stack>
  );
}

export const MobileMarketNativeWatchlist = memo(
  MobileMarketNativeWatchlistImpl,
);

export type IMobileMarketNativeStockListProps = ISharedListProps & {
  selectedCategoryId: string;
};

function MobileMarketNativeStockListImpl({
  selectedCategoryId,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativeStockListProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation();
  const toMarketStockDetailPage = useToMarketStockDetailPage({
    from: EEnterWay.MarketList,
    entryCategory: EMarketEntryCategory.Stocks,
  });
  const result = useMarketStockList({
    category: selectedCategoryId === 'all' ? undefined : selectedCategoryId,
  });
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useNativeFavoriteMenu(listRef);
  const { getContextMenu } = favoriteMenu;
  const rows = useMemo(
    () =>
      result.items.map((item) =>
        withContextMenu(
          buildStockMarketRow({
            item,
            presentation,
            favoriteMenu: isFavoriteMenuOn,
            responsive: true,
          }),
          getContextMenu(stockToFavoriteMenuTarget(item)),
        ),
      ),
    [getContextMenu, isFavoriteMenuOn, presentation, result.items],
  );
  const itemsByKey = useMemo(
    () => new Map(result.items.map((item) => [item.stockId, item])),
    [result.items],
  );
  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey === 'retry') {
        void result.refresh();
        return;
      }
      if (event.actionKey === 'load-more-retry') {
        void (result.isRefreshError ? result.refresh() : result.loadMore());
        return;
      }
      const item = event.rowKey ? itemsByKey.get(event.rowKey) : undefined;
      if (!item) return;
      if (favoriteMenu.handleAction(event, stockToFavoriteMenuTarget(item))) {
        return;
      }
      if (event.actionKey === 'prewarm-stock-detail') {
        void preloadMarketDetailV2Page({
          includeBodyModules:
            !platformEnv.isNative || platformEnv.isNativeIOSPad,
          includeHeavyModules: true,
          isStockRoute: true,
          layout: 'mobile',
        });
      } else if (
        event.actionKey === 'open-detail' &&
        !shouldSuppressItemPress?.()
      ) {
        void toMarketStockDetailPage(item);
      }
    },
    [
      favoriteMenu,
      itemsByKey,
      result,
      shouldSuppressItemPress,
      toMarketStockDetailPage,
    ],
  );
  return (
    <NativeMarketList
      listRef={listRef}
      onColumnModeChange={onColumnModeChange}
      rows={rows}
      changeColumnTitle={intl.formatMessage({
        id: ETranslations.market_stock_change__title,
      })}
      loading={result.isLoading}
      loadingMore={
        result.isLoadingMore || (result.isRefreshing && result.isRefreshError)
      }
      loadMoreError={result.isLoadMoreError || result.isRefreshError}
      errorMessage={
        result.isError
          ? intl.formatMessage({ id: ETranslations.global_no_data })
          : undefined
      }
      canLoadMore={result.canLoadMore}
      showEnd={!result.isRevalidatingFirstPage}
      contentPaddingBottom={listContainerProps.paddingBottom}
      emptyContentHeight={listContainerProps.emptyContentHeight}
      testID={MarketTestIDs.stockList}
      onRowAction={handleRowAction}
      onActionAnchorInvalidated={favoriteMenu.onActionAnchorInvalidated}
      onEndReached={() => {
        if (
          result.canLoadMore &&
          !result.isLoadingMore &&
          !result.isLoadMoreError &&
          !result.isRefreshError
        ) {
          void result.loadMore();
        }
      }}
    />
  );
}

export const MobileMarketNativeStockList = memo(
  MobileMarketNativeStockListImpl,
);

export type IMobileMarketNativeTopCoinsListProps = ISharedListProps & {
  dataCacheRef: RefObject<IMarketTopCoinsDataCache | undefined>;
  selectedCategoryId: string;
};

function MobileMarketNativeTopCoinsListImpl({
  dataCacheRef,
  selectedCategoryId,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativeTopCoinsListProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation();
  const { data, handleItemPress, isLoading, isError, refresh } =
    useMarketTopCoins({ categoryId: selectedCategoryId, dataCacheRef });
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useNativeFavoriteMenu(listRef);
  const { getContextMenu } = favoriteMenu;
  const rows = useMemo(
    () =>
      data.map((item) =>
        withContextMenu(
          buildTopCoinMarketRow({
            item,
            presentation,
            favoriteMenu: isFavoriteMenuOn,
            responsive: true,
          }),
          getContextMenu(topCoinToFavoriteMenuTarget(item)),
        ),
      ),
    [data, getContextMenu, isFavoriteMenuOn, presentation],
  );
  const itemsByKey = useMemo(
    () => new Map(data.map((item) => [item.assetId, item])),
    [data],
  );
  const handleRowAction = useCallback(
    (event: RowActionEvent) => {
      if (event.actionKey === 'retry') {
        void refresh();
        return;
      }
      const item = event.rowKey ? itemsByKey.get(event.rowKey) : undefined;
      if (!item) return;
      if (favoriteMenu.handleAction(event, topCoinToFavoriteMenuTarget(item))) {
        return;
      }
      if (event.actionKey === 'open-detail' && !shouldSuppressItemPress?.()) {
        void handleItemPress(item);
      }
    },
    [
      favoriteMenu,
      handleItemPress,
      itemsByKey,
      refresh,
      shouldSuppressItemPress,
    ],
  );
  return (
    <NativeMarketList
      listRef={listRef}
      onColumnModeChange={onColumnModeChange}
      rows={rows}
      loading={isLoading !== false && data.length === 0}
      errorMessage={
        isError
          ? intl.formatMessage({ id: ETranslations.global_an_error_occurred })
          : undefined
      }
      showEnd={false}
      contentPaddingBottom={listContainerProps.paddingBottom}
      emptyContentHeight={listContainerProps.emptyContentHeight}
      onRowAction={handleRowAction}
      onActionAnchorInvalidated={favoriteMenu.onActionAnchorInvalidated}
    />
  );
}

export const MobileMarketNativeTopCoinsList = memo(
  MobileMarketNativeTopCoinsListImpl,
);

export type IMobileMarketNativePerpsListProps = ISharedListProps & {
  dataCacheRef: RefObject<IMarketPerpsDataCache | undefined>;
  selectedCategoryId: string;
};

function MobileMarketNativePerpsListImpl({
  dataCacheRef,
  selectedCategoryId,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativePerpsListProps) {
  const { navigateToPerps } = usePerpsNavigation();
  const { tokens, isLoading, isError, refresh } = useMarketPerpsTokenList({
    dataCacheRef,
    selectedCategoryId,
  });
  return (
    <NativePerpsMarketList
      tokens={tokens}
      isLoading={Boolean(isLoading)}
      isError={isError}
      retry={refresh}
      onOpen={navigateToPerps}
      listContainerProps={listContainerProps}
      onColumnModeChange={onColumnModeChange}
      shouldSuppressItemPress={shouldSuppressItemPress}
    />
  );
}

export function NativePerpsMarketList({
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
}: ISharedListProps & {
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
}) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation();
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useNativeFavoriteMenu(listRef);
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
        });
        cache.set(item, row);
      }
      return row;
    };
  }, [isFavoriteMenuOn, presentation]);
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
        rows={rows}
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

export const MobileMarketNativePerpsList = memo(
  MobileMarketNativePerpsListImpl,
);
