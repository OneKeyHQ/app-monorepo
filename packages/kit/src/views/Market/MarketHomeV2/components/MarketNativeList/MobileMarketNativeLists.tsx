import { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';

import { useIntl } from 'react-intl';
import { Dimensions } from 'react-native';
import { NativeScroller } from 'react-native-pager-view';

import {
  Haptics,
  ImpactFeedbackStyle,
  Stack,
  Toast,
} from '@onekeyhq/components';
import type { IPortalManager } from '@onekeyhq/components/src/hocs/Portal';
import { mountImperativeOverlay } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { NativePerpsMarketList } from '@onekeyhq/kit/src/components/NativePerpsMarketList';
import {
  WATCHLIST_MOVE_TO_TOP_ACTION,
  WATCHLIST_REMOVE_ACTION,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/marketNativeListRows';
import {
  type ISharedListProps,
  NATIVE_LIST_STYLE,
  NativeMarketBadgeInfo,
  NativeMarketList,
  useMarketNativeListPresentation,
  useNativeMarketBadgeInfo,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList';
import {
  type IFavoriteMenuTarget,
  type INativeFavoriteState,
  isFavoriteMenuEnabled,
  useNativeFavoriteMenu,
  useWatchlistContextMenus,
  withContextMenu,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/useNativeFavoriteMenu';
import { SelectedMarketRowContext } from '@onekeyhq/kit/src/components/NativePerpsMarketList/useSelectedMarketRow';
import {
  useMarketWatchListV2Atom,
  useRefreshWatchListV2OnEvents,
  useWatchListV2Actions,
} from '@onekeyhq/kit/src/states/jotai/contexts/marketV2';
import { useMarketBasicConfig } from '@onekeyhq/kit/src/views/Market/hooks';
import { prewarmMarketTokenImages } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailImagePreload';
import { preloadMarketDetailV2Page } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/marketDetailPagePreload';
import { resolveMarketStockId } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/utils/resolveIsStockToken';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  EEnterWay,
  EMarketEntryCategory,
  EWatchlistFrom,
} from '@onekeyhq/shared/src/logger/scopes/dex';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getMarketWatchlistKey } from '@onekeyhq/shared/src/utils/marketWatchlistIdentity';
import { parseDexCoin } from '@onekeyhq/shared/src/utils/perpsUtils';
import type {
  IMarketAssetListItem,
  IMarketWatchListItemV2,
} from '@onekeyhq/shared/types/market';
import type { IMarketStockPublicItem } from '@onekeyhq/shared/types/marketV2';

import { useWatchListV2Action } from '../../../components/watchListHooksV2';
import { usePerpsNavigation } from '../../../hooks/usePerpsNavigation';
import { marketSelectedRowKeyStore } from '../../../MarketTabLayout/marketTabLayoutState';
import { MarketTestIDs } from '../../../testIDs';
import { useMarketPerpsTokenList } from '../MarketPerpsList/hooks/useMarketPerpsTokenList';
import { MarketRecommendList } from '../MarketRecommendList';
import { useMarketStockList } from '../MarketStockList/hooks/useMarketStockList';
import { useToMarketStockDetailPage } from '../MarketStockList/hooks/useToMarketStockDetailPage';
import { InlineActionBar } from '../MarketTokenList/components/InlineActionBar';
import { useMobileMarketTokenListLiveQuotes } from '../MarketTokenList/hooks/useMarketHomeTokenListWebSocket';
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
  buildStockMarketRow,
  buildTokenMarketRow,
  buildTopCoinMarketRow,
} from './marketNativeListRows';

import type { IMarketTimeRangeValue } from '../../types';
import type { IMarketPerpsDataCache } from '../MarketPerpsList/hooks/useMarketPerpsTokenList';
import type { IMarketToken } from '../MarketTokenList/MarketTokenData';
import type { IWatchlistFilterType } from '../MarketTokenList/MarketWatchlistCategorySelector';
import type { IMarketTopCoinsDataCache } from '../MarketTopCoinsList/hooks/useMarketTopCoins';
import type {
  ActionAnchorInvalidatedEvent,
  NativeListActionAnchor,
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

export {
  resolveMarketColumnMode,
  type IMarketColumnMode,
} from '@onekeyhq/kit/src/components/NativePerpsMarketList/NativeMarketList';

function prewarmTokenDetail(item: IMarketToken) {
  void preloadMarketDetailV2Page({
    includeBodyModules: !platformEnv.isNative || platformEnv.isNativeIOSPad,
    includeHeavyModules: true,
    isStockRoute: Boolean(resolveMarketStockId(item)),
    layout: 'mobile',
  });
  prewarmMarketTokenImages(item);
}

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

function useMarketFavoriteState(): INativeFavoriteState {
  const intl = useIntl();
  const watchListActions = useWatchListV2Action();
  // The perps wrappers report failures on their own and return nothing, so
  // perps go through the atom actions to know whether to confirm.
  const rawWatchListActions = useWatchListV2Actions();
  const [{ data: watchListData, isMounted }] = useMarketWatchListV2Atom();
  const watchlistKeys = useMemo(
    () => new Set(watchListData.map(getMarketWatchlistKey)),
    [watchListData],
  );
  const isFavorite = useCallback(
    (target: IFavoriteMenuTarget) =>
      watchlistKeys.has(getMarketWatchlistKey(target)),
    [watchlistKeys],
  );
  const toggleFavorite = useCallback(
    async (target: IFavoriteMenuTarget, isInWatchlist: boolean) => {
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
        const removed = await watchListActions.removeFromWatchListV2(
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
        const added = await watchListActions.addIntoWatchListV2([item]);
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
    [intl, rawWatchListActions, watchListActions],
  );
  return { isMounted, isFavorite, toggleFavorite };
}

function useMarketFavoriteMenu(listRef: RefObject<NativeListRef | null>) {
  const state = useMarketFavoriteState();
  return useNativeFavoriteMenu(listRef, state);
}

export type IMobileMarketNativeTokenListProps = ISharedListProps & {
  networkId: string;
  selectedCategory?: string;
  stockCategory?: string;
  timeRange?: IMarketTimeRangeValue;
  isTabActive?: boolean;
  isRouteFocused?: boolean;
  onStockDataChange?: (categoryId: string, isStockData: boolean) => void;
};

function MobileMarketNativeTokenListImpl({
  networkId,
  selectedCategory,
  stockCategory,
  timeRange,
  isTabActive = true,
  isRouteFocused = false,
  onStockDataChange,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativeTokenListProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation({
    labelVolumeSubtitle: true,
  });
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
    isTabActive,
  });
  const { data: liveData, onVisibleRangeChanged } =
    useMobileMarketTokenListLiveQuotes({
      tokens: result.data,
      enabled: Boolean(isRouteFocused && isTabActive),
    });
  const isStockData = useMemo(
    () => shouldUseStockMetadataColumnsForTokens(liveData),
    [liveData],
  );
  useEffect(() => {
    if (selectedCategory) {
      onStockDataChange?.(selectedCategory, isStockData);
    }
  }, [isStockData, onStockDataChange, selectedCategory]);
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useMarketFavoriteMenu(listRef);
  const { getContextMenu } = favoriteMenu;
  const rows = useMemo(
    () =>
      liveData.map((item) =>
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
    [getContextMenu, isFavoriteMenuOn, liveData, presentation],
  );
  const itemsByKey = useMemo(
    () => new Map(liveData.map((item) => [marketTokenKey(item), item])),
    [liveData],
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
        marketSelectedRowKeyStore.set(event.rowKey);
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
        onVisibleRangeChanged={onVisibleRangeChanged}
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
  isTabActive?: boolean;
  isRouteFocused?: boolean;
  // Reports whether the list renders its empty state, so the owning layout
  // can hide the watchlist sub-header in step with the list body.
  onEmptyStateChange?: (showsEmptyState: boolean) => void;
};

function MobileMarketNativeWatchlistImpl({
  selectedFilter = DEFAULT_WATCHLIST_FILTER,
  dataCacheRef,
  isTabActive = true,
  isRouteFocused = false,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
  onEmptyStateChange,
}: IMobileMarketNativeWatchlistProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation({
    labelVolumeSubtitle: true,
  });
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

  useRefreshWatchListV2OnEvents(actions);

  useEffect(() => {
    if (!watchlistState.isMounted) return;
    void backgroundApiProxy.serviceMarketV2.reconcilePerpsFavorites();
  }, [watchlistState.isMounted]);

  const watchlist = useMemo(
    () => watchlistState.data || [],
    [watchlistState.data],
  );
  const result = useMarketWatchlistTokenList({
    watchlist,
    isWatchlistReady: watchlistState.isMounted,
    pageSize: 999,
    dataCacheRef,
    isTabActive,
  });
  const { showsEmptyState } = result;
  useEffect(() => {
    onEmptyStateChange?.(showsEmptyState);
  }, [onEmptyStateChange, showsEmptyState]);
  useEffect(() => () => onEmptyStateChange?.(false), [onEmptyStateChange]);

  const filteredGroups = useWatchlistFilteredGroups(result.data);
  const filteredData = filteredGroups[selectedFilter];
  const { data: liveFilteredData, onVisibleRangeChanged } =
    useMobileMarketTokenListLiveQuotes({
      tokens: filteredData,
      enabled: Boolean(
        isRouteFocused &&
        isTabActive &&
        watchlistState.isMounted &&
        !showsEmptyState,
      ),
    });
  const contextMenus = useWatchlistContextMenus();
  const rows = useMemo(
    () =>
      liveFilteredData.map((item, index) =>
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
    [contextMenus, liveFilteredData, presentation],
  );
  const itemsByKey = useMemo(
    () => new Map(liveFilteredData.map((item) => [marketTokenKey(item), item])),
    [liveFilteredData],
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
        showContextMenu(item, liveFilteredData.indexOf(item), event.anchor);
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
          marketSelectedRowKeyStore.set(event.rowKey);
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
      itemsByKey,
      liveFilteredData,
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

  const emptyContentPaddingTop =
    listContainerProps.emptyContentPaddingTop ?? 16;
  const isNativeAndroid = Boolean(platformEnv.isNativeAndroid);
  const isNativeIOS = Boolean(platformEnv.isNativeIOS);
  const emptyScrollContentContainerStyle = useMemo(
    () =>
      isNativeAndroid
        ? {
            paddingTop: emptyContentPaddingTop,
            paddingBottom: listContainerProps.paddingBottom,
            minHeight: listContainerProps.emptyScrollContentMinHeight,
          }
        : {
            // Keep blank-area touches inside the iOS scroll view's content.
            flexGrow: isNativeIOS ? 1 : undefined,
            paddingTop: emptyContentPaddingTop,
            minHeight: listContainerProps.emptyScrollContentMinHeight,
          },
    [
      emptyContentPaddingTop,
      isNativeAndroid,
      isNativeIOS,
      listContainerProps.emptyScrollContentMinHeight,
      listContainerProps.paddingBottom,
    ],
  );

  const showSkeleton = Boolean(result.isLoading) && result.data.length === 0;
  // Pager pages must not use React Native's ScrollView. The pager makes
  // horizontal ScrollViews in its header wait for its vertical drag gesture,
  // that link cannot be removed, and Fabric recycles the native view into the
  // next ScrollView, whose one-finger vertical drags would then never start.
  if (!watchlistState.isMounted) {
    return <NativeScroller style={NATIVE_LIST_STYLE.fill} />;
  }
  if (showsEmptyState) {
    return (
      <NativeScroller
        style={NATIVE_LIST_STYLE.fill}
        testID="market-favorites-empty-scroll"
        contentContainerStyle={emptyScrollContentContainerStyle}
      >
        <Stack alignItems="center">
          <MarketRecommendList
            maxSize={8}
            recommendedTokens={recommendedTokens}
          />
        </Stack>
      </NativeScroller>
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
        onVisibleRangeChanged={onVisibleRangeChanged}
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
  isTabActive?: boolean;
};

function MobileMarketNativeStockListImpl({
  selectedCategoryId,
  isTabActive,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativeStockListProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation({
    labelVolumeSubtitle: true,
  });
  const toMarketStockDetailPage = useToMarketStockDetailPage({
    from: EEnterWay.MarketList,
    entryCategory: EMarketEntryCategory.Stocks,
  });
  const result = useMarketStockList({
    category: selectedCategoryId === 'all' ? undefined : selectedCategoryId,
    isTabActive,
  });
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useMarketFavoriteMenu(listRef);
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
        marketSelectedRowKeyStore.set(event.rowKey);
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
  isTabActive?: boolean;
};

function MobileMarketNativeTopCoinsListImpl({
  dataCacheRef,
  selectedCategoryId,
  isTabActive,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativeTopCoinsListProps) {
  const intl = useIntl();
  const listRef = useRef<NativeListRef>(null);
  const presentation = useMarketNativeListPresentation({
    labelVolumeSubtitle: true,
  });
  const { data, handleItemPress, isLoading, isError, refresh } =
    useMarketTopCoins({
      categoryId: selectedCategoryId,
      dataCacheRef,
      isTabActive,
    });
  const isFavoriteMenuOn = isFavoriteMenuEnabled();
  const favoriteMenu = useMarketFavoriteMenu(listRef);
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
        marketSelectedRowKeyStore.set(event.rowKey);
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
  isTabActive?: boolean;
};

function MobileMarketNativePerpsListImpl({
  dataCacheRef,
  selectedCategoryId,
  isTabActive,
  listContainerProps,
  onColumnModeChange,
  shouldSuppressItemPress,
}: IMobileMarketNativePerpsListProps) {
  const { navigateToPerps } = usePerpsNavigation();
  const favorites = useMarketFavoriteState();
  const { tokens, isLoading, isError, refresh } = useMarketPerpsTokenList({
    dataCacheRef,
    selectedCategoryId,
    isTabActive,
  });
  // A contract opens in the Perps tab, never beside this list. Its row key can
  // be the same as that of a stock that is open here.
  return (
    <SelectedMarketRowContext.Provider value={undefined}>
      <NativePerpsMarketList
        favorites={favorites}
        tokens={tokens}
        isLoading={Boolean(isLoading)}
        isError={isError}
        retry={refresh}
        onOpen={navigateToPerps}
        listContainerProps={listContainerProps}
        onColumnModeChange={onColumnModeChange}
        shouldSuppressItemPress={shouldSuppressItemPress}
      />
    </SelectedMarketRowContext.Provider>
  );
}

export const MobileMarketNativePerpsList = memo(
  MobileMarketNativePerpsListImpl,
);
