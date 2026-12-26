// The browser's tabs as the strip shows them, and what can be done with them. The app has the tabs; their order and the
// rest of their rules are ours (tabRules.ts), kept by TabKeeper.tsx.
import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { useClipboard } from '@onekeyhq/components';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import useAppNavigation from '../../../hooks/useAppNavigation';
import {
  useBrowserAction,
  useBrowserBookmarkAction,
  useBrowserTabActions,
  useWebTabsMapAtom,
} from '../../../states/jotai/contexts/discovery';
import { useActiveTabId, useWebTabs } from '../hooks/useWebTabs';

import { tabNotes, useTabNotes } from './tabNotes';
import { isBlankStart, sameUrl, shownOrder } from './tabRules';
import { DesktopBrowserTestIDs } from './testIDs';

import type { IMenuItem } from './TabMenu';
import type { IModel } from './tabModel';

export function useTabs() {
  const navigation = useAppNavigation();
  const { tabs } = useWebTabs();
  // The list only changes when tabs are added, closed or reordered; an address or a title changing in place reaches the
  // map alone.
  const [tabMap] = useWebTabsMapAtom();
  const { activeTabId } = useActiveTabId();
  const { order } = useTabNotes();
  const actions = useBrowserTabActions().current;

  const { byId, sites, blank, model } = useMemo(() => {
    const all = (tabs ?? []).map((tab) => tabMap[tab.id] ?? tab);
    // The blank start tab is not one of them: it always stands at the end.
    const list = all.filter((tab) => !isBlankStart(tab));
    const map = new Map(all.map((tab) => [tab.id, tab]));
    const isPinned = (id: string) => Boolean(map.get(id)?.isPinned);
    const shown = shownOrder(list, order);
    return {
      byId: map,
      sites: list,
      blank: all.find((tab) => isBlankStart(tab)),
      model: {
        pinned: shown.filter(isPinned),
        open: shown.filter((id) => !isPinned(id)),
      },
    };
  }, [order, tabMap, tabs]);

  const openTab = useCallback(
    (id: string) => {
      actions.setCurrentWebTab(id);
      switchTab(ETabRoutes.MultiTabBrowser);
    },
    [actions],
  );
  // There is one blank start tab at most.
  const openStartTab = useCallback(() => {
    if (blank) openTab(blank.id);
    else {
      actions.addBrowserHomeTab();
      switchTab(ETabRoutes.MultiTabBrowser);
    }
  }, [actions, blank, openTab]);
  // The tab after a closed one takes over, else the one before, as the strip shows them; with none left the start page
  // opens.
  const closeTab = useCallback(
    (id: string, entry: 'Menu' | 'ShortCut' = 'Menu') => {
      if (id === activeTabId) {
        const shown = [
          ...model.pinned,
          ...model.open,
          ...(blank ? [blank.id] : []),
        ];
        const at = shown.indexOf(id);
        const next = shown[at + 1] ?? shown[at - 1];
        if (next && next !== id) actions.setCurrentWebTab(next);
      }
      void actions.closeWebTab({ tabId: id, entry, navigation });
    },
    [actions, activeTabId, blank, model, navigation],
  );
  // A drop writes the whole order back to the app too, which keeps its own.
  const commit = useCallback(
    (next: IModel) => {
      const placed = [...next.pinned, ...next.open];
      const isPlaced = new Set(placed);
      const pins = new Set(next.pinned);
      const now = Date.now();
      tabNotes.set({ order: placed, openers: {} });
      actions.setTabs(
        [
          ...placed.flatMap((id) => byId.get(id) ?? []),
          ...[...byId.values()].filter(({ id }) => !isPlaced.has(id)),
        ].map((tab, at) => ({
          ...tab,
          isPinned: pins.has(tab.id),
          timestamp: now + at,
        })),
      );
      defaultLogger.discovery.browser.tabDragSorting();
    },
    [actions, byId],
  );
  const rename = useCallback(
    (id: string, title: string) =>
      actions.setWebTabData({ id, customTitle: title }),
    [actions],
  );
  return {
    byId,
    sites,
    blank,
    model,
    activeTabId,
    openTab,
    openStartTab,
    closeTab,
    commit,
    rename,
  };
}
export type ITabs = ReturnType<typeof useTabs>;

export function useToggleBookmark() {
  const { setWebTabData } = useBrowserTabActions().current;
  const { addOrUpdateBrowserBookmark, removeBrowserBookmark } =
    useBrowserBookmarkAction().current;
  return useCallback(
    ({ id, url, title, isBookmark }: IWebTab) => {
      if (isBookmark) void removeBrowserBookmark(url);
      else {
        void addOrUpdateBrowserBookmark({
          url,
          title: title ?? '',
          logo: undefined,
          sortIndex: undefined,
        });
      }
      void setWebTabData({ id, isBookmark: !isBookmark });
    },
    [addOrUpdateBrowserBookmark, removeBrowserBookmark, setWebTabData],
  );
}

// What a right click on a tab offers. Disconnecting a site is with what is known about it, in its address.
export function useTabMenu({ byId, closeTab }: ITabs) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { copyText } = useClipboard();
  const actions = useBrowserTabActions().current;
  const browser = useBrowserAction().current;
  const toggleBookmark = useToggleBookmark();
  return useCallback(
    (id: string, rename: () => void): IMenuItem[][] => {
      const tab = byId.get(id);
      if (!tab) return [];
      const { isPinned, isBookmark, url } = tab;
      const pinnedAt = tabNotes.get().pinnedAt[id];
      const isAway = isPinned && pinnedAt && !sameUrl(pinnedAt, url);
      const word = (text: ETranslations) => intl.formatMessage({ id: text });
      const item = (
        name: string,
        glyph: IMenuItem['glyph'],
        label: string,
        onPress: () => void,
      ) => ({
        glyph,
        label,
        onPress,
        testID: DesktopBrowserTestIDs.menuItem(name),
      });
      return [
        [
          item(
            'pin',
            isPinned ? 'unpin' : 'pin',
            word(
              isPinned
                ? ETranslations.explore_unpin
                : ETranslations.explore_pin,
            ),
            () => void actions.setPinnedTab({ id, pinned: !isPinned }),
          ),
          item('rename', 'pencil', word(ETranslations.explore_rename), rename),
          item(
            'bookmark',
            isBookmark ? 'starOn' : 'star',
            word(
              isBookmark
                ? ETranslations.explore_remove_bookmark
                : ETranslations.explore_add_bookmark,
            ),
            () => toggleBookmark(tab),
          ),
          item('copy', 'copy', word(ETranslations.global_copy_url), () =>
            copyText(url),
          ),
        ],
        [
          ...(isAway
            ? [
                item('home', 'back', 'Back to Pinned Page', () => {
                  // As typing the address in that tab would.
                  void browser.gotoSite({
                    id,
                    url: pinnedAt,
                    title: tab.title,
                    favicon: tab.favicon,
                    isNewWindow: false,
                  });
                  actions.setCurrentWebTab(id);
                }),
              ]
            : []),
          item('close', 'close', word(ETranslations.explore_close_tab), () =>
            closeTab(id),
          ),
          {
            ...item(
              'close-all',
              'closeAll',
              word(ETranslations.explore_close_all),
              () => void actions.closeAllWebTabs({ navigation }),
            ),
            destructive: true,
          },
        ],
      ];
    },
    [
      actions,
      browser,
      byId,
      closeTab,
      copyText,
      intl,
      navigation,
      toggleBookmark,
    ],
  );
}
