import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';

import { useIntl } from 'react-intl';
import { Dimensions } from 'react-native';

import { Haptics, ImpactFeedbackStyle, Toast } from '@onekeyhq/components';
import type { IPortalManager } from '@onekeyhq/components/src/hocs/Portal';
import { mountImperativeOverlay } from '@onekeyhq/components/src/shared/imperativeOverlayMount';
import { InlineActionBar } from '@onekeyhq/kit/src/views/Market/MarketHomeV2/components/MarketTokenList/components/InlineActionBar';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

import {
  WATCHLIST_ADD_ACTION,
  WATCHLIST_MOVE_TO_TOP_ACTION,
  WATCHLIST_REMOVE_ACTION,
  buildWatchlistContextMenu,
} from './marketNativeListRows';

import type { IResponsiveMarketRow } from './marketNativeListRows';
import type {
  ActionAnchorInvalidatedEvent,
  NativeListActionAnchor,
  NativeListContextMenu,
  NativeListRef,
  RowActionEvent,
} from '@onekeyfe/react-native-native-list';

// NativeList presents these menus natively; older binaries ignore them and keep
// the inline action bars.
export function useWatchlistContextMenus() {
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

export function withContextMenu(
  row: IResponsiveMarketRow,
  contextMenu: NativeListContextMenu | undefined,
): IResponsiveMarketRow {
  return contextMenu ? { ...row, contextMenu } : row;
}

export type IFavoriteMenuTarget = Omit<IMarketWatchListItemV2, 'sortIndex'> & {
  symbol: string;
};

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
export function isFavoriteMenuEnabled() {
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

export type INativeFavoriteState = {
  isMounted: boolean;
  isFavorite: (target: IFavoriteMenuTarget) => boolean;
  toggleFavorite: (
    target: IFavoriteMenuTarget,
    isInWatchlist: boolean,
  ) => Promise<void>;
};

export function useNativeFavoriteMenu(
  listRef: RefObject<NativeListRef | null>,
  state: INativeFavoriteState,
) {
  const intl = useIntl();
  const { isMounted, isFavorite, toggleFavorite } = state;
  const portalRef = useRef<IPortalManager | null>(null);
  const menuAnchorRef = useRef<NativeListActionAnchor | undefined>(undefined);
  const stateRef = useRef(state);
  stateRef.current = state;

  const contextMenus = useWatchlistContextMenus();
  const isEnabled = isFavoriteMenuEnabled();
  const getContextMenu = useCallback(
    (target: IFavoriteMenuTarget, canMoveToTop = false) => {
      if (!contextMenus || !isEnabled || !isMounted) return undefined;
      if (!isFavorite(target)) return contextMenus.add;
      return canMoveToTop
        ? contextMenus.moveToTopOrRemove
        : contextMenus.remove;
    },
    [contextMenus, isEnabled, isMounted, isFavorite],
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

  const moveFavorite = useCallback(
    async (target: IFavoriteMenuTarget, reorder: IFavoriteReorderAction) => {
      if (
        reorder.isFirstItem ||
        !isFavoriteMenuEnabled() ||
        !stateRef.current.isMounted
      )
        return;
      if (!stateRef.current.isFavorite(target)) return;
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
      const isInWatchlist = stateRef.current.isFavorite(target);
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
