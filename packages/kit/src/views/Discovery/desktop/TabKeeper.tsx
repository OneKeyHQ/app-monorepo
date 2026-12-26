// What the browser does by itself, on every page of the app: it brings back the saved tabs, keeps their order and their
// rules (tabRules.ts), and answers the shortcuts and events that are not about one page. Drawn once, by the sidebar.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { isEqual, pick } from 'lodash';

import { rootNavigationRef, useShortcuts } from '@onekeyhq/components';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { useAppIsLockedAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import useAppNavigation from '../../../hooks/useAppNavigation';
import {
  useBrowserAction,
  useBrowserDataReadyAtom,
  useBrowserTabActions,
} from '../../../states/jotai/contexts/discovery';
import { isSupportPanelFocused } from '../../Intercom/client/supportPanel';
import { HandleRebuildBrowserData } from '../components/HandleData/HandleRebuildBrowserTabData';
import { useDesktopNewWindow } from '../hooks/useDesktopNewWindow';
import { useDiscoveryShortcuts } from '../hooks/useShortcuts.desktop';
import { withBrowserProvider } from '../pages/Browser/WithBrowserProvider';

import { tabNotes } from './tabNotes';
import { isBlankStart, settle, sweep } from './tabRules';
import { useAskAddress } from './useAskAddress';
import { useTabs } from './useTabs';

import type { ITabs } from './useTabs';

const SWEEP_MS = 60_000;
// Opening a site from another page switches to the browser first and adds the tab a moment later; only a tab that shows up
// later than that was opened by the site you are on.
const ENTER_MS = 1000;

function useOrder(tabs: ITabs, inBrowser: boolean, isReady: boolean) {
  const navigation = useAppNavigation();
  const actions = useBrowserTabActions().current;
  const { sites, blank, activeTabId } = tabs;
  const enteredAt = useRef<number>(undefined);
  useLayoutEffect(() => {
    enteredAt.current = inBrowser ? performance.now() : undefined;
  }, [inBrowser]);
  const lastSite = useRef<string>(undefined);
  // Before paint, so a new tab is never seen anywhere but in its place.
  useLayoutEffect(() => {
    if (!isReady) return;
    const notes = tabNotes.get();
    const isIn =
      enteredAt.current !== undefined &&
      performance.now() - enteredAt.current > ENTER_MS;
    const { twins, ...next } = settle(
      sites,
      notes,
      isIn ? lastSite.current : undefined,
    );
    if (activeTabId && next.order.includes(activeTabId)) {
      lastSite.current = activeTabId;
    } else if (activeTabId && activeTabId === blank?.id) {
      // What is opened from the start tab came from no site.
      lastSite.current = undefined;
    }
    if (
      !isEqual(next, pick(notes, ['order', 'openers', 'openedAt', 'pinnedAt']))
    ) {
      tabNotes.set(next);
    }
    twins.forEach(({ id, twin }) => {
      actions.setCurrentWebTab(twin);
      switchTab(ETabRoutes.MultiTabBrowser);
      void actions.closeWebTab({ tabId: id, entry: 'Menu', navigation });
    });
  }, [actions, activeTabId, blank?.id, isReady, navigation, sites]);
}

// Tabs left alone go before you look, not in front of you: before the saved ones are first drawn and when you come back to
// the window. The timer is for the time in between.
function useSweep(tabs: ITabs, inView: string | undefined, isReady: boolean) {
  const actions = useBrowserTabActions().current;
  const latest = useRef(() => {});
  latest.current = () => {
    const { seenAt } = tabNotes.get();
    const { seen, idle } = sweep(tabs.sites, seenAt, Date.now(), {
      inView,
      active: tabs.activeTabId,
    });
    if (!isEqual(seen, seenAt)) tabNotes.set({ seenAt: seen });
    // Without the navigation: with it, closing the last one would open the browser from whatever page you are on.
    idle.forEach(
      (id) => void actions.closeWebTab({ tabId: id, entry: 'Menu' }),
    );
  };
  useLayoutEffect(() => {
    if (!isReady) return undefined;
    const run = () => latest.current();
    const runIfShown = () => {
      if (!document.hidden) run();
    };
    run();
    const timer = setInterval(run, SWEEP_MS);
    globalThis.addEventListener('focus', run);
    document.addEventListener('visibilitychange', runIfShown);
    return () => {
      clearInterval(timer);
      globalThis.removeEventListener('focus', run);
      document.removeEventListener('visibilitychange', runIfShown);
    };
  }, [isReady]);
  // The one on screen counts from when it is left.
  useEffect(() => {
    if (!inView) return undefined;
    const see = () =>
      tabNotes.set({
        seenAt: { ...tabNotes.get().seenAt, [inView]: Date.now() },
      });
    see();
    return see;
  }, [inView]);
}

// Off the browser its site rests: it gets no answers and its connections wait. Its tab stays the open one, so whatever
// goes by the site is asked to look again on the way back.
function useRest(inBrowser: boolean, activeTabId: string | null) {
  const { pauseDappInteraction, resumeDappInteraction } =
    useBrowserAction().current;
  const active = useRef(activeTabId);
  active.current = activeTabId;
  useEffect(() => {
    if (!inBrowser) return undefined;
    if (active.current) resumeDappInteraction(active.current);
    const timer = setTimeout(
      () => appEventBus.emit(EAppEventBusNames.DAppConnectUpdate, undefined),
      100,
    );
    return () => {
      clearTimeout(timer);
      if (active.current) pauseDappInteraction(active.current);
    };
  }, [inBrowser, pauseDappInteraction, resumeDappInteraction]);
}

// Goes straight to typing an address, over a site as well: the start tab opens, then the address search on it. Not under
// a window such as a signature, nor while locked.
function useNewTabKey(tabs: ITabs, isOnStart: boolean) {
  const [isLocked] = useAppIsLockedAtom();
  const ask = useAskAddress(tabs.blank);
  const asksNext = useRef(false);
  const latest = useRef(() => {});
  latest.current = () => {
    if (isOnStart) {
      ask();
      return;
    }
    asksNext.current = true;
    tabs.openStartTab();
  };
  useShortcuts(
    EShortcutEvents.NewTab,
    useCallback(() => {
      const windows = rootNavigationRef.current?.getRootState()?.routes.length;
      if (isLocked || (windows ?? 1) > 1 || isSupportPanelFocused()) return;
      // After the start page's own answer to this key, which knows nothing of the tab it is in.
      setTimeout(() => latest.current());
    }, [isLocked]),
  );
  useEffect(() => {
    if (!isOnStart || !asksNext.current) return;
    asksNext.current = false;
    latest.current();
  }, [isOnStart]);
}

function TabKeeperView({ focused }: { focused: string }) {
  const tabs = useTabs();
  const actions = useBrowserTabActions().current;
  const [isReady] = useBrowserDataReadyAtom();
  const { activeTabId, byId, closeTab, openStartTab } = tabs;
  const inBrowser = focused === ETabRoutes.MultiTabBrowser;

  useOrder(tabs, inBrowser, isReady);
  useSweep(tabs, inBrowser ? (activeTabId ?? undefined) : undefined, isReady);
  useRest(inBrowser, activeTabId);
  useNewTabKey(
    tabs,
    focused === ETabRoutes.Discovery ||
      (inBrowser && isBlankStart(byId.get(activeTabId ?? ''))),
  );
  useDesktopNewWindow();
  useDiscoveryShortcuts({ closeTab });
  useShortcuts(
    EShortcutEvents.ReOpenLastClosedTab,
    useCallback(() => {
      if (actions.reOpenLastClosedTab()) switchTab(ETabRoutes.MultiTabBrowser);
    }, [actions]),
  );

  const latest = useRef({ activeTabId, closeTab, openStartTab });
  latest.current = { activeTabId, closeTab, openStartTab };
  useEffect(() => {
    // From the page that warns of a site.
    const onClose = () => {
      const { activeTabId: id, closeTab: close } = latest.current;
      if (id) close(id);
    };
    const onNew = () => latest.current.openStartTab();
    appEventBus.on(EAppEventBusNames.CloseCurrentBrowserTab, onClose);
    appEventBus.on(EAppEventBusNames.CreateNewBrowserTab, onNew);
    return () => {
      appEventBus.off(EAppEventBusNames.CloseCurrentBrowserTab, onClose);
      appEventBus.off(EAppEventBusNames.CreateNewBrowserTab, onNew);
    };
  }, []);
  return <HandleRebuildBrowserData />;
}

export const TabKeeper = withBrowserProvider(TabKeeperView);
