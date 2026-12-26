// PROTO(wide-sidebar) — the browser's tabs: their order, their rules, their menu and what the row of them on the Browser
// page (TabStrip.tsx) shares. They lie in a row on top of that page, as Chrome's do (12-24); before that they were listed in
// the sidebar on every page (Section, 12-21), which is kept outside the repo (desktop-70/browser/four-variants-1224), as is
// the version with groups, taken out for now (with-groups-1224).
// Real tabs, real actions.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';

import { useIntl } from 'react-intl';

import { useShortcuts } from '@onekeyhq/components';
import type { IActionListItemProps } from '@onekeyhq/components';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import useAppNavigation from '../../hooks/useAppNavigation';
import {
  useBrowserAction,
  useBrowserDataReadyAtom,
  useBrowserTabActions,
  useWebTabsMapAtom,
} from '../../states/jotai/contexts/discovery';
import { HandleRebuildBrowserData } from '../../views/Discovery/components/HandleData/HandleRebuildBrowserTabData';
import { useDesktopNewWindow } from '../../views/Discovery/hooks/useDesktopNewWindow';
import { useDiscoveryShortcuts } from '../../views/Discovery/hooks/useShortcuts';
import {
  useActiveTabId,
  useWebTabs,
} from '../../views/Discovery/hooks/useWebTabs';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';

import { openMenu } from './Menu';
import { store, useProto } from './store';

import type { IModel } from './tabModel';

// A start tab nothing has been opened in yet.
export const isBlankStart = (tab?: IWebTab) => tab?.type === 'home' && !tab.url;
// The app drops a trailing slash when it loads an address.
const sameUrl = (a: string, b: string) =>
  a.replace(/\/$/, '') === b.replace(/\/$/, '');
export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

// The tab rules (12-21, from the research in desktop-70/wide-sidebar/research-tabs-1221.md): 1 a tab never moves while
// you use it; 2 a new tab lands after the tab it came from, else at the end; 3 was about groups
// (out since 12-24); 4 pinned tabs stay, and go back to the address they were pinned at; 5 one tab per
// site; 6 tabs left alone for 12 hours go, and one click clears the rest; 8 tab names a step lighter than the pages.
// Only the tab section's own instance (primary) writes; the seeder's copy only reads.
const IDLE_MS = 12 * 60 * 60 * 1000;
// Where a link from `from` goes: after it and after the tabs already opened from it (Chrome's and Vivaldi's "after
// related tabs"), so three links open in the order you clicked them.
const afterRelated = (
  ids: string[],
  from: string,
  openers: Record<string, string>,
) => {
  let at = ids.indexOf(from);
  while (at + 1 < ids.length && openers[ids[at + 1]] === from) at += 1;
  return at + 1;
};
// The site a tab belongs to, for rule 5: its domain without subdomains, so app.ether.fi and www.ether.fi (where it
// redirects) are one site. On hosts that give every site its own subdomain, the subdomain is the site.
const SHARED_HOSTS = new Set([
  'vercel.app',
  'netlify.app',
  'pages.dev',
  'github.io',
  'web.app',
  'firebaseapp.com',
  'eth.limo',
  'eth.link',
  'on-fleek.app',
]);
const siteOf = (url: string) => {
  const host = hostOf(url);
  if (!host.includes('.') || /^[\d.]+$/.test(host)) return host;
  const labels = host.split('.');
  const base = labels.slice(-2).join('.');
  return SHARED_HOSTS.has(base) ? labels.slice(-3).join('.') : base;
};
const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

export function useTabs({
  focused,
  primary = false,
}: { focused?: string; primary?: boolean } = {}) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { tabs } = useWebTabs();
  // The list only changes when tabs are added, closed or reordered; an address or title changing in place reaches the
  // map alone, so the rows read their data from it.
  const [tabMap] = useWebTabsMapAtom();
  const { activeTabId } = useActiveTabId();
  const [dataReady] = useBrowserDataReadyAtom();
  // The tab on screen: the open one, while the browser is the page you are on.
  const inView =
    focused === ETabRoutes.MultiTabBrowser ? activeTabId : undefined;
  const { tabOrder, pinnedHome, openedFrom } = useProto();
  const actions = useBrowserTabActions().current;
  const browser = useBrowserAction().current;
  const [renaming, setRenaming] = useState<string>();
  // The site you were on a moment ago: a tab that shows up while you have been on a site for a while came from it. Opening
  // a site from another page switches to the browser first and adds the tab a moment later, so the first second in the
  // browser doesn't count.
  const lastActive = useRef<string | undefined>(undefined);
  const enteredBrowser = useRef(0);
  useEffect(() => {
    enteredBrowser.current =
      focused === ETabRoutes.MultiTabBrowser ? Date.now() : 0;
  }, [focused]);

  const { all, byId, model, orderNext, twins, openersNext } = useMemo(() => {
    const every = (tabs ?? []).map((tab) => tabMap[tab.id] ?? tab);
    // Browser stands for the blank start tab, so the list leaves it out.
    const list = every.filter((tab) => !isBlankStart(tab));
    const map = new Map(list.map((tab) => [tab.id, tab]));
    // Rule 1: the order is ours, kept from before; a tab's address changing never moves it.
    const order = tabOrder.filter((id) => map.has(id));
    const known = new Set(order);
    const arrivals = list.filter((tab) => !known.has(tab.id));
    // Rule 5: a site you open again goes to its open tab; the new one never shows and is closed.
    const dupes: Array<{ id: string; twin: string }> = [];
    const openers = { ...openedFrom };
    if (order.length === 0) {
      // First run, or every tab replaced: take the list as it comes.
      list.forEach((tab) => order.push(tab.id));
    } else {
      const inBrowser =
        enteredBrowser.current > 0 &&
        Date.now() - enteredBrowser.current > 1000;
      const opener = inBrowser ? lastActive.current : undefined;
      arrivals.forEach((tab) => {
        const from =
          opener && opener !== tab.id && known.has(opener) && !tab.isPinned
            ? opener
            : undefined;
        const site = siteOf(tab.url);
        const twin =
          !from && arrivals.length === 1 && site
            ? list.find(
                (other) =>
                  other.id !== tab.id &&
                  known.has(other.id) &&
                  siteOf(other.url) === site,
              )
            : undefined;
        if (twin) {
          dupes.push({ id: tab.id, twin: twin.id });
          return;
        }
        if (from) {
          // Rule 2: a link opens right under the tab it came from; anything else goes to the end.
          order.splice(afterRelated(order, from, openers), 0, tab.id);
          openers[tab.id] = from;
        } else {
          order.push(tab.id);
        }
        known.add(tab.id);
      });
    }
    const isPinned = (id: string) => Boolean(map.get(id)?.isPinned);
    return {
      all: every,
      byId: new Map(every.map((tab) => [tab.id, tab])),
      model: {
        // The pinned rows (called tiles since the first round; they are rows now).
        tiles: order.filter((id) => isPinned(id)),
        open: order.filter((id) => !isPinned(id)),
      },
      orderNext: order,
      twins: dupes,
      openersNext: openers,
    };
  }, [tabs, tabMap, tabOrder, openedFrom]);

  // The sidebar's instance, there on every page, keeps the order it worked out, once the saved tabs have loaded (before
  // that the list is empty and would wipe them).
  useEffect(() => {
    if (!primary || !actions.isBrowserDataReady()) return;
    // On the start tab there is no site: what you open from it goes where typed addresses go.
    if (activeTabId && orderNext.includes(activeTabId)) {
      lastActive.current = activeTabId;
    } else if (isBlankStart(byId.get(activeTabId ?? ''))) {
      lastActive.current = undefined;
    }
    // Never an empty order: closing every tab leaves old ids, which drop out anyway.
    if (orderNext.length > 0 && !sameIds(orderNext, tabOrder)) {
      store.set({ tabOrder: orderNext });
    }
    // Pinned tabs only; one pinned before this rule existed is pinned at the address it has when first seen.
    const homes: Record<string, string> = {};
    model.tiles.forEach((id) => {
      const url = pinnedHome[id] ?? byId.get(id)?.url;
      if (url) homes[id] = url;
    });
    if (JSON.stringify(homes) !== JSON.stringify(pinnedHome)) {
      store.set({ pinnedHome: homes });
    }
    // Links remembered only while both tabs are open.
    const openers = Object.fromEntries(
      Object.entries(openersNext).filter(
        ([id, from]) => byId.has(id) && byId.has(from),
      ),
    );
    if (JSON.stringify(openers) !== JSON.stringify(openedFrom)) {
      store.set({ openedFrom: openers });
    }
  }, [
    actions,
    activeTabId,
    byId,
    model.tiles,
    openedFrom,
    openersNext,
    orderNext,
    pinnedHome,
    primary,
    tabOrder,
  ]);

  const pick = useCallback(
    (ids: string[]) =>
      ids.flatMap((id) => {
        const tab = byId.get(id);
        return tab ? [tab] : [];
      }),
    [byId],
  );
  const openTabs = useMemo(() => pick(model.open), [model.open, pick]);
  // A drop writes the whole order back: the pinned rows pinned, the list not.
  const commit = useCallback(
    (next: IModel) => {
      const list = next.open;
      const placed = new Set([...next.tiles, ...list]);
      let timestamp = Date.now();
      const stamp = (tab: IWebTab, isPinned: boolean) => {
        timestamp += 1;
        return { ...tab, isPinned, timestamp };
      };
      actions.setTabs([
        ...pick(next.tiles).map((tab) => stamp(tab, true)),
        ...pick(list).map((tab) => stamp(tab, false)),
        ...all
          .filter((tab) => !placed.has(tab.id))
          .map((tab) => stamp(tab, Boolean(tab.isPinned))),
      ]);
      // The drop is the new order; a tab dragged into the pinned rows is pinned at the address it has now.
      // Pinned tabs keep their address; one dragged out forgets it.
      const saved = store.get().pinnedHome;
      const homes: Record<string, string> = {};
      pick(next.tiles).forEach((tab) => {
        homes[tab.id] = saved[tab.id] ?? tab.url;
      });
      store.set({
        tabOrder: [...next.tiles, ...list],
        pinnedHome: homes,
        openedFrom: {},
      });
    },
    [actions, all, pick],
  );

  const openTab = useCallback(
    (id: string) => {
      actions.setCurrentWebTab(id);
      switchTab(ETabRoutes.MultiTabBrowser);
    },
    [actions],
  );
  const newTab = useCallback(() => {
    actions.addBrowserHomeTab();
    switchTab(ETabRoutes.MultiTabBrowser);
  }, [actions]);
  // Browser goes back to the blank start tab if there is one, and opens one only if not.
  const openStartTab = useCallback(() => {
    const blank = all.find((tab) => isBlankStart(tab));
    if (blank) {
      actions.setCurrentWebTab(blank.id);
      switchTab(ETabRoutes.MultiTabBrowser);
      return;
    }
    newTab();
  }, [actions, all, newTab]);
  const count = model.tiles.length + openTabs.length;
  // Closing the open tab lights the one after it, else the one before, as the row shows them (the app would pick by
  // its own order); with none left the start page opens.
  const shownOrder = useMemo(
    () => pick([...model.tiles, ...model.open]).map((tab) => tab.id),
    [model, pick],
  );
  const closeTab = useCallback(
    (id: string) => {
      if (id === activeTabId) {
        const at = shownOrder.indexOf(id);
        const next = shownOrder[at + 1] ?? shownOrder[at - 1];
        if (next && next !== id) actions.setCurrentWebTab(next);
      }
      void actions.closeWebTab({ tabId: id, entry: 'Menu', navigation });
    },
    [actions, activeTabId, navigation, shownOrder],
  );
  const pinTab = useCallback(
    (tab: IWebTab, pin: boolean) => {
      // Rule 4: remember where it was pinned, to go back there.
      const homes = { ...store.get().pinnedHome };
      if (pin) homes[tab.id] = tab.url;
      else delete homes[tab.id];
      store.set({ pinnedHome: homes });
      void actions.setPinnedTab({ id: tab.id, pinned: pin });
    },
    [actions],
  );
  // Loads the pinned address in the tab, as typing it would.
  const backToPinned = useCallback(
    (tab: IWebTab) => {
      const home = store.get().pinnedHome[tab.id];
      if (!home) return;
      void browser.gotoSite({
        id: tab.id,
        url: home,
        title: tab.title,
        favicon: tab.favicon,
        isNewWindow: false,
      });
      switchTab(ETabRoutes.MultiTabBrowser);
    },
    [browser],
  );
  const finishRename = useCallback(
    (title?: string) => {
      const next = title?.trim();
      if (renaming && next) {
        actions.setWebTabData({ id: renaming, customTitle: next });
      }
      setRenaming(undefined);
    },
    [actions, renaming],
  );
  // The app's own menu, at the pointer.
  const showMenu = useCallback(
    (event: ReactMouseEvent, tab: IWebTab) => {
      // Rule 4: a pinned tab can go back to where it was pinned; it closes only when you close it.
      const home = pinnedHome[tab.id];
      const closeItems: IActionListItemProps[] = [];
      if (tab.isPinned && home && !sameUrl(home, tab.url)) {
        closeItems.push({
          label: 'Back to Pinned Page',
          icon: 'ArrowLeftOutline',
          onPress: () => backToPinned(tab),
        });
      }
      closeItems.push({
        label: intl.formatMessage({ id: ETranslations.explore_close_tab }),
        icon: 'CrossedSmallOutline',
        onPress: () => closeTab(tab.id),
      });
      openMenu(event, [
        {
          items: [
            {
              label: intl.formatMessage({
                id: tab.isPinned
                  ? ETranslations.explore_unpin
                  : ETranslations.explore_pin,
              }),
              icon: tab.isPinned ? 'PinSolid' : 'PinOutline',
              onPress: () => pinTab(tab, !tab.isPinned),
            },
            {
              label: 'Rename',
              icon: 'EditOutline',
              onPress: () => setRenaming(tab.id),
            },
          ],
        },
        {
          items: [
            ...closeItems,
            {
              label: intl.formatMessage({
                id: ETranslations.explore_close_all,
              }),
              icon: 'CrossedLargeOutline',
              destructive: true,
              onPress: () => {
                void actions.closeAllWebTabs({ navigation });
              },
            },
          ],
        },
      ]);
    },
    [actions, backToPinned, closeTab, intl, pinnedHome, navigation, pinTab],
  );
  // Rule 5: the open tab comes forward and the duplicate closes (it never showed).
  const twinKey = twins.map((item) => item.id).join(',');
  useEffect(() => {
    if (!primary || twins.length === 0) return;
    twins.forEach(({ id, twin }) => {
      actions.setCurrentWebTab(twin);
      switchTab(ETabRoutes.MultiTabBrowser);
      void actions.closeWebTab({ tabId: id, entry: 'Menu', navigation });
    });
    // Only when a duplicate shows up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [twinKey]);

  // Rule 6: tabs not pinned that you have not looked at for 12 hours close by themselves. Pinned ones are kept, as in Arc.
  useEffect(() => {
    if (!primary || !inView) return;
    store.set({
      lastActive: { ...store.get().lastActive, [inView]: Date.now() },
    });
  }, [inView, primary]);
  const sweepRef = useRef<() => void>(() => undefined);
  sweepRef.current = () => {
    const now = Date.now();
    const before = store.get().lastActive;
    // Only tabs still open keep a time; one never seen starts counting now. The tab on screen counts from when you leave
    // it, not from when you opened it.
    const seen = Object.fromEntries(
      Object.entries(before).filter(([id]) => byId.has(id)),
    );
    if (inView && byId.has(inView)) seen[inView] = now;
    openTabs.forEach(({ id }) => {
      if (!seen[id]) {
        seen[id] = now;
      } else if (now - seen[id] > IDLE_MS && id !== activeTabId) {
        // No navigation passed: with it, closing the last tab takes you to the browser from whatever page you are on.
        void actions.closeWebTab({ tabId: id, entry: 'Menu' });
      }
    });
    if (JSON.stringify(seen) !== JSON.stringify(before)) {
      store.set({ lastActive: seen });
    }
  };
  // Runs before the saved tabs first paint, and again when you come back to the window, so tabs left from last night are
  // gone before you look instead of closing in front of you. The minute timer covers the time in between.
  useLayoutEffect(() => {
    if (!primary || !dataReady) return undefined;
    const sweep = () => sweepRef.current();
    const sweepIfShown = () => {
      if (!document.hidden) sweep();
    };
    sweep();
    const timer = setInterval(sweep, 60_000);
    window.addEventListener('focus', sweep);
    document.addEventListener('visibilitychange', sweepIfShown);
    (globalThis as { $$protoSweepTabs?: () => void }).$$protoSweepTabs = sweep;
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', sweep);
      document.removeEventListener('visibilitychange', sweepIfShown);
    };
  }, [dataReady, primary]);

  return {
    all,
    model,
    commit,
    count,
    byId,
    activeTabId,
    renaming,
    setRenaming,
    finishRename,
    openTab,
    openStartTab,
    closeTab,
    showMenu,
    addWebTab: actions.addWebTab,
    isBrowserDataReady: actions.isBrowserDataReady,
  };
}

export type ITabs = ReturnType<typeof useTabs>;

// Dev tools. globalThis.$$protoSeedTabs() fills the browser with tabs that break layouts (long titles, many tabs, three
// pinned) without opening them, so no page loads.
const SEED: Array<Pick<IWebTab, 'url' | 'title' | 'isPinned'>> = [
  {
    url: 'https://app.uniswap.org/',
    title:
      'Uniswap Interface | Swap, earn, and build on the leading decentralized crypto trading protocol',
    isPinned: true,
  },
  {
    url: 'https://app.aave.com/',
    title: 'Aave - Open Source Liquidity Protocol',
    isPinned: true,
  },
  {
    url: 'https://etherscan.io/',
    title: 'Etherscan: Ethereum (ETH) Blockchain Explorer',
    isPinned: true,
  },
  { url: 'https://opensea.io/', title: 'OpenSea, the largest NFT marketplace' },
  { url: 'https://lido.fi/', title: 'Lido: Liquid Staking for Digital Tokens' },
  { url: 'https://app.hyperliquid.xyz/trade', title: 'Hyperliquid' },
  { url: 'https://jup.ag/', title: 'Jupiter' },
  {
    url: 'https://curve.fi/',
    title:
      'Curve.fi — Curve is a decentralized exchange liquidity pool on Ethereum designed for extremely efficient stablecoin trading',
  },
  { url: 'https://defillama.com/', title: 'DefiLlama - DeFi Dashboard' },
  {
    url: 'https://app.1inch.io/',
    title:
      '1inch Network | Leading DeFi aggregator, swap tokens at the best rates',
  },
  { url: 'https://magiceden.io/', title: 'Magic Eden - NFT Marketplace' },
  { url: 'https://raydium.io/swap/', title: 'Swap | Raydium' },
  { url: 'https://compound.finance/', title: 'Compound' },
  { url: 'https://blur.io/', title: 'Blur: NFT Marketplace for Pro Traders' },
  { url: 'https://pump.fun/', title: 'pump' },
];
const SEED_PIN = 'app.hyperliquid.xyz';

// Also loads the saved tabs at start, as today's column does (HandleRebuildBrowserData); without it the sidebar has no
// tabs until the browser page is opened.
function TabSeederView() {
  // Today's tab column also listens for pages opening a new window and for the browser shortcuts (⌘W, ⌘T…); without
  // them a link that opens a new tab does nothing here. Must be mounted once: the old column isn't, while this one is.
  useDiscoveryShortcuts();
  useDesktopNewWindow();
  const { addWebTab, isBrowserDataReady, all } = useTabs();
  const actions = useBrowserTabActions().current;
  const browser = useBrowserAction().current;
  // ⌘⇧T, which today's column handles itself: the tab closed last comes back, pinned if it was.
  const onShortcut = useCallback(
    (event: EShortcutEvents) => {
      if (
        event === EShortcutEvents.ReOpenLastClosedTab &&
        actions.reOpenLastClosedTab()
      ) {
        switchTab(ETabRoutes.MultiTabBrowser);
      }
    },
    [actions],
  );
  useShortcuts(undefined, onShortcut);
  const latest = useRef(all);
  latest.current = all;
  // Scenarios for comparing the browser's looks (12-21): the whole tab list is replaced, in the test profile only.
  // none: never opened a site · new: one blank start tab, open · few: three sites · many: the full seed, one more pinned.
  useEffect(() => {
    const g = globalThis as {
      $$protoScenario?: (name: string, pins?: number) => number | string;
    };
    // $$protoScenario('pins', n): the full seed with exactly n of it pinned.
    // A link opening a new tab from the tab you are on; typing an address on the start tab; time passing.
    const h = globalThis as {
      $$protoOpenFromActive?: (url: string, title: string) => void;
      $$protoStartTabGo?: (url: string, title: string) => string;
      $$protoAgeTabs?: (hours: number) => number;
    };
    (globalThis as { $$protoStore?: typeof store }).$$protoStore = store;
    (globalThis as { $$protoTabs?: () => unknown }).$$protoTabs = () =>
      latest.current.map((tab) => ({
        id: tab.id.slice(0, 4),
        type: tab.type,
        url: tab.url?.slice(0, 30),
        active: tab.isActive,
        pinned: tab.isPinned,
      }));
    h.$$protoOpenFromActive = (url, title) =>
      addWebTab({
        url,
        title,
        favicon: `${new URL(url).origin}/favicon.ico`,
        type: 'normal',
        isActive: false,
        loading: false,
        canGoBack: false,
      });
    h.$$protoStartTabGo = (url, title) => {
      const blank = latest.current.find((tab) => isBlankStart(tab));
      if (!blank) return 'no blank start tab';
      // As the start page does when you type an address or pick a site.
      void browser.gotoSite({ id: blank.id, url, title });
      return blank.id;
    };
    h.$$protoAgeTabs = (hours) => {
      const aged = Object.fromEntries(
        Object.entries(store.get().lastActive).map(([id, at]) => [
          id,
          at - hours * 60 * 60 * 1000,
        ]),
      );
      store.set({ lastActive: aged });
      return Object.keys(aged).length;
    };
    g.$$protoScenario = (name, pins = 0) => {
      if (!isBrowserDataReady()) return 'browser data not ready';
      let timestamp = Date.now();
      const build = (seed: typeof SEED) =>
        seed.map(
          (tab): IWebTab => ({
            ...tab,
            id: generateUUID(),
            favicon: `${new URL(tab.url).origin}/favicon.ico`,
            type: 'normal',
            isActive: false,
            loading: false,
            canGoBack: false,
            timestamp: (timestamp += 1),
          }),
        );
      if (name === 'none' || name === 'new') {
        actions.setTabs([]);
        if (name === 'new') {
          actions.addBrowserHomeTab();
          switchTab(ETabRoutes.MultiTabBrowser);
          return 1;
        }
        switchTab(ETabRoutes.Home);
        return 0;
      }
      if (name === 'pins') {
        const pinnedList = build(
          SEED.map((tab, index) => ({ ...tab, isPinned: index < pins })),
        );
        actions.setTabs(pinnedList);
        switchTab(ETabRoutes.Home);
        return pinnedList.length;
      }
      const list =
        name === 'few'
          ? build(SEED.slice(0, 3).map((tab) => ({ ...tab, isPinned: false })))
          : build(
              SEED.map((tab) =>
                hostOf(tab.url) === SEED_PIN ? { ...tab, isPinned: true } : tab,
              ),
            );
      actions.setTabs(list);
      switchTab(ETabRoutes.Home);
      return list.length;
    };
  }, [actions, addWebTab, browser, isBrowserDataReady]);
  useEffect(() => {
    const g = globalThis as { $$protoSeedTabs?: () => number | string };
    g.$$protoSeedTabs = () => {
      if (!isBrowserDataReady()) return 'browser data not ready';
      SEED.forEach((tab) =>
        addWebTab({
          ...tab,
          favicon: `${new URL(tab.url).origin}/favicon.ico`,
          type: 'normal',
          isActive: false,
          loading: false,
          canGoBack: false,
          shouldActivate: false,
        }),
      );
      return SEED.length;
    };
  }, [addWebTab, isBrowserDataReady]);
  return <HandleRebuildBrowserData />;
}

export const TabSeeder = withBrowserProvider(TabSeederView);
