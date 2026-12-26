// PROTO(wide-sidebar) — the wide sidebar, settled 12-21 (dev-only exploration space). Today's sidebar stays the
// shipped one until the team has seen this one.
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ReactElement,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';

import { useIntl } from 'react-intl';

import {
  Image,
  Popover,
  XStack,
  rootNavigationRef,
} from '@onekeyhq/components';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import avatarFallback from '@onekeyhq/kit/assets/avatar-fallback.png';
import { useNotificationsAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EModalRoutes } from '@onekeyhq/shared/src/routes';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import useAppNavigation from '../../hooks/useAppNavigation';
import { NotificationListViewPopover } from '../../views/Notifications/components/NotificationListView';
import { getUniversalSearchSource } from '../../views/UniversalSearch/universalSearchSource';
import { LazyDesktopDeviceUpdateDot } from '../ProfileDrawer/LazyDesktopProfileMenu';
import { HeaderUpdateButton } from '../TabPageHeader/components';

import { AccountPlace, useAlignOnReturn } from './Account';
import { BrowserRow } from './BrowserPage';
import { Glyph } from './Glyph';
import { Lines, LinesPanel } from './Lines';
import { ModePicker } from './ModePicker';
import { Count, Row, Tool } from './parts';
import { usePeek } from './peek';
import { usePlaces } from './places';
import { SIDEBAR_WIDTH, WIDTH_RANGE, store, useProto } from './store';
import { TabSeeder } from './Tabs';
import { Tip, TipGroup } from './tip';
import { TopBar } from './TopBar';

import type { IGlyph } from './glyphs';
import type { ITopBarRoute } from './TopBar';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import type { NavigationState } from '@react-navigation/routers';

type IRoute = NavigationState['routes'][0];
type IOptions = {
  tabBarLabel?: unknown;
  collapseTabBarLabel?: string;
  hiddenIcon?: boolean;
  hideOnTabBar?: boolean;
  tabbarOnPress?: () => void;
  onPressWhenSelected?: () => void;
};
export type ISidebarProps = BottomTabBarProps & {
  extraConfig?: { name: string };
  webPageTabBar: ReactElement;
};

const ROUTE_GLYPH: Partial<Record<string, IGlyph>> = {
  [ETabRoutes.Home]: 'wallet',
  [ETabRoutes.Market]: 'market',
  [ETabRoutes.Swap]: 'swap',
  [ETabRoutes.Perp]: 'perps',
  [ETabRoutes.WebviewPerpTrade]: 'perps',
  [ETabRoutes.Earn]: 'defi',
  [ETabRoutes.ReferFriends]: 'gift',
  [ETabRoutes.Discovery]: 'browser',
  [ETabRoutes.DeviceManagement]: 'device',
};
const CORNER_ROUTES = [ETabRoutes.ReferFriends, ETabRoutes.DeviceManagement];

const clampWidth = (value: number) =>
  Math.round(Math.min(WIDTH_RANGE.max, Math.max(WIDTH_RANGE.min, value)));
// At either end the cursor points the one way the edge can still go, as macOS split views do.
const limitOf = (value: number) => {
  if (value <= WIDTH_RANGE.min) return 'min';
  return value >= WIDTH_RANGE.max ? 'max' : '';
};

// Drag the right edge to resize; double-click puts the default width back; with the edge focused, the arrow keys move
// it 10 (Shift: 40) and Home or End jump to the narrowest or widest. While dragging, only the CSS width changes, so
// nothing re-renders; the store keeps the result when the pointer lets go.
function ResizeHandle() {
  const { width } = useProto();
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const root = document.documentElement;
    // While dragging, the width rides on the sidebar's own container: on the page root, every move would restyle the
    // whole page (about 2ms a frame here, against 0.3ms).
    const scope = handle.parentElement ?? root;
    const startX = event.clientX;
    const startWidth = store.get().width;
    let next = startWidth;
    let limit = limitOf(startWidth);
    handle.setPointerCapture(event.pointerId);
    root.setAttribute('data-ws-resizing', limit);
    root.toggleAttribute('data-ws-instant', true);
    const onMove = (moveEvent: PointerEvent) => {
      next = clampWidth(startWidth + moveEvent.clientX - startX);
      scope.style.setProperty('--ws-w', `${next}px`);
      if (limitOf(next) !== limit) {
        limit = limitOf(next);
        root.setAttribute('data-ws-resizing', limit);
      }
    };
    const onEnd = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onEnd);
      handle.removeEventListener('pointercancel', onEnd);
      root.removeAttribute('data-ws-resizing');
      // The store writes the width back on the root; the container's copy goes in the same frame.
      store.set({ width: next });
      scope.style.removeProperty('--ws-w');
      root.removeAttribute('data-ws-instant');
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onEnd);
    handle.addEventListener('pointercancel', onEnd);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 40 : 10;
    const target = {
      ArrowLeft: width - step,
      ArrowRight: width + step,
      Home: WIDTH_RANGE.min,
      End: WIDTH_RANGE.max,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    // Keyboard steps land at once, like the keyboard toggle; held keys would otherwise trail behind.
    const root = document.documentElement;
    root.toggleAttribute('data-ws-instant', true);
    store.set({ width: clampWidth(target) });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => root.removeAttribute('data-ws-instant')),
    );
  };
  return (
    <div
      className="ws-resize"
      data-at={limitOf(width) || undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={WIDTH_RANGE.min}
      aria-valuemax={WIDTH_RANGE.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={() => store.set({ width: SIDEBAR_WIDTH })}
      onKeyDown={onKeyDown}
    />
  );
}

// Beside the sidebar: 14 past its edge.
const BELL_PANEL_OFFSET = 24;
const BELL_PANEL_SIZE = { width: 434, maxWidth: 434, height: 592 } as const;

// Same panel as today's bell. The button sits outside the Popover, which would remount it on first use.
function NotificationButton({ collapsed }: { collapsed: boolean }) {
  const intl = useIntl();
  // Today's bell rule: a dot until the notifications guide has been opened, then the unread count.
  const [{ firstTimeGuideOpened, badge }] = useNotificationsAtom();
  const unread = firstTimeGuideOpened ? (badge ?? 0) : 0;
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const label = intl.formatMessage({ id: ETranslations.global_notifications });
  // Quiet while its panel is open.
  // The button goes away with the sidebar, so its panel does too.
  useEffect(() => {
    if (collapsed) setOpen(false);
  }, [collapsed]);
  return (
    <>
      <Tip label={label} side="bottom" disabled={open}>
        <button
          ref={setAnchor}
          type="button"
          className="ws-tool ws-bell ws-only-open"
          data-testid="ws-notifications"
          aria-label={unread ? `${label}, ${unread}` : label}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <Glyph name="bell" />
          {firstTimeGuideOpened ? null : <Count />}
          {unread ? <Count value={unread} /> : null}
        </button>
      </Tip>
      <Popover
        title=""
        showHeader={false}
        placement="right-start"
        offset={BELL_PANEL_OFFSET}
        open={open}
        onOpenChange={setOpen}
        webAnchorElement={anchor ?? undefined}
        renderTrigger={null}
        floatingPanelProps={{ ...BELL_PANEL_SIZE, px: 0, overflow: 'hidden' }}
        renderContent={
          <NotificationListViewPopover
            showPageHeader={false}
            containerStyle={BELL_PANEL_SIZE}
          />
        }
      />
    </>
  );
}

const ACCOUNT_FALLBACK = (
  <span className="ws-row">
    <span className="ws-ico">
      <Image size="$4.5" borderRadius="$full" source={avatarFallback} />
    </span>
  </span>
);
// Loads on its own, as today's does; the default avatar holds its place until then.
const LazyProfile = lazy(async () => {
  const { Profile } = await import('./Profile');
  return { default: Profile };
});

const MARK = 'data-ws-el';
const painted = (el: Element) => {
  const bg = getComputedStyle(el).backgroundColor;
  return bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)';
};

// Marks the window's painted layers so css.ts can restyle them: clear (under the sidebar), band (the top
// bar), gutter (around the page card), card (the page card). Each tab mounts its own page, so it re-scans
// after tab switches; every marker is removed on unmount.
function useFlushContent(
  sidebarRef: { current: HTMLElement | null },
  focusKey?: string,
) {
  useLayoutEffect(() => {
    const marked = new Set<Element>();
    const mark = (el: Element, value: string) => {
      if (el.getAttribute(MARK) !== value) el.setAttribute(MARK, value);
      marked.add(el);
    };
    const scan = () => {
      const sidebarRow = sidebarRef.current?.parentElement;
      const navRow = sidebarRow?.parentElement;
      if (!sidebarRow || !navRow) return;
      for (
        let n: Element | null = navRow;
        n && n !== document.documentElement;
        n = n.parentElement
      ) {
        if (marked.has(n) || painted(n)) mark(n, 'clear');
      }
      const content = [...navRow.children].find((c) => c !== sidebarRow);
      if (!content) return;
      const box = content.getBoundingClientRect();
      const cards: Element[] = [];
      let level: Element[] = [content];
      for (let depth = 0; depth < 40 && level.length; depth += 1) {
        const next: Element[] = [];
        level.forEach((el) =>
          [...el.children].forEach((child) => {
            const r = child.getBoundingClientRect();
            if (r.width < box.width * 0.5 || r.height === 0) return;
            const filled = painted(child) || marked.has(child);
            if (
              // Once marked it takes our bar's height (css.ts), so a marked band stays one on re-scans.
              child.getAttribute(MARK) === 'band' ||
              (filled &&
                Math.abs(r.top - box.top) <= 1 &&
                Math.abs(r.height - 52) <= 2)
            ) {
              mark(child, 'band');
            } else if (
              // Once flattened its radius reads 0, so a marked card stays a card on re-scans.
              child.getAttribute(MARK) === 'card' ||
              (filled && getComputedStyle(child).borderTopLeftRadius === '16px')
            ) {
              cards.push(child);
              return;
            }
            next.push(child);
          }),
        );
        level = next;
      }
      cards.forEach((card) => {
        mark(card, 'card');
        for (
          let n = card.parentElement;
          n && n !== navRow;
          n = n.parentElement
        ) {
          if (marked.has(n) || painted(n)) mark(n, 'gutter');
        }
      });
    };
    let timers: ReturnType<typeof setTimeout>[] = [];
    const scanSoon = () => {
      timers.forEach(clearTimeout);
      timers = [0, 300, 1200].map((ms) => setTimeout(scan, ms));
    };
    scan();
    scanSoon();
    // A page opened inside a tab mounts its own top bar and card.
    const stopListening = rootNavigationRef.current?.addListener(
      'state',
      scanSoon,
    );
    window.addEventListener('resize', scan);
    return () => {
      stopListening?.();
      timers.forEach(clearTimeout);
      window.removeEventListener('resize', scan);
      marked.forEach((el) => el.removeAttribute(MARK));
    };
  }, [sidebarRef, focusKey]);
}

const TOGGLE_KEYS = ['⌃', '⌘', 'S'];

// Hide, search and notifications. Once the sidebar is hidden only Hide stays (12-22). The overlay-entry
// marker makes DesktopDragZoneBox cut a clickable hole for each button. Without it the page's window-drag bar covers
// them once the sidebar is hidden, and the click never arrives.
function Tools({
  collapsed,
  peek,
  onToggle,
  onSearch,
}: {
  collapsed: boolean;
  peek: ReturnType<typeof usePeek>;
  onToggle: () => void;
  onSearch: () => void;
}) {
  const intl = useIntl();
  const searchLabel = intl.formatMessage({ id: ETranslations.global_search });
  const toggleLabel = collapsed ? 'Show sidebar' : 'Hide sidebar';
  return (
    <div className="ws-tools" data-onekey-overlay-entry="">
      <Tool
        glyph="sidebar"
        label={toggleLabel}
        shortcut={TOGGLE_KEYS}
        className="ws-toggle"
        aria-expanded={!collapsed}
        onPointerEnter={peek.onPoint}
        onClick={onToggle}
      />
      <Tool
        glyph="search"
        label={searchLabel}
        shortcut={EShortcutEvents.UniversalSearch}
        className="ws-search ws-only-open"
        data-testid="ws-search"
        onClick={onSearch}
      />
      <NotificationButton collapsed={collapsed} />
    </div>
  );
}

// Collapsing hides the whole sidebar (decided 12-09). ⌃⌘S is the macOS Show/Hide Sidebar shortcut; keyboard
// toggles skip the motion.
function useCollapse() {
  const { collapsed } = useProto();
  const toggle = useCallback(
    () => store.set({ collapsed: !store.get().collapsed }),
    [],
  );
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-ws-collapsed', collapsed);
    return () => document.documentElement.removeAttribute('data-ws-collapsed');
  }, [collapsed]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey && event.ctrlKey) || event.code !== 'KeyS') return;
      event.preventDefault();
      const root = document.documentElement;
      root.toggleAttribute('data-ws-instant', true);
      toggle();
      requestAnimationFrame(() =>
        requestAnimationFrame(() => root.removeAttribute('data-ws-instant')),
      );
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [toggle]);
  return { collapsed, toggle };
}

// Marks the list while everything in it fits. Its fades follow its scrolling, and once there is nothing left to scroll
// (a group folded, a taller window) the browser leaves them as they last were, so then they are taken off (css.ts).
// Its height changes whenever it starts or stops fitting.
const watchFit = (list: HTMLElement | null) => {
  if (!list) return undefined;
  const observer = new ResizeObserver(() =>
    list.toggleAttribute('data-fits', list.scrollHeight <= list.clientHeight),
  );
  observer.observe(list);
  return () => observer.disconnect();
};

export function Sidebar({
  state,
  descriptors,
  navigation,
  extraConfig,
}: ISidebarProps) {
  const appNavigation = useAppNavigation();
  const focused = state.routes[state.index]?.name;
  const ref = useRef<HTMLElement | null>(null);
  useFlushContent(ref, focused);
  const { collapsed, toggle } = useCollapse();
  const peek = usePeek(collapsed);
  useAlignOnReturn(focused);
  const openRoute = state.routes[state.index] as ITopBarRoute;
  // The row the open page belongs to, which is not always the tab the app keeps it in (places.ts).
  const { owner, press: pressPlace } = usePlaces({ state, navigation });

  const { tabs, corner } = useMemo(() => {
    // Referral and the device sit at the bottom right, in this order.
    const found: Partial<Record<string, IRoute>> = {};
    const rest = state.routes.filter((route) => {
      const options = descriptors[route.key].options as IOptions;
      if (options.hiddenIcon || options.hideOnTabBar) return false;
      if (CORNER_ROUTES.includes(route.name as ETabRoutes)) {
        found[route.name] = route;
        return false;
      }
      // Developer is a dev-build tab nobody ships with.
      return (
        route.name !== extraConfig?.name && route.name !== ETabRoutes.Developer
      );
    });
    return {
      tabs: rest,
      corner: CORNER_ROUTES.flatMap((name) => found[name] ?? []),
    };
  }, [descriptors, extraConfig?.name, state.routes]);

  // An open tab lights its own row in the tab section, not Browser.
  const isActive = (route: IRoute) => route.name === owner;
  const discovery = tabs.find((route) => route.name === ETabRoutes.Discovery);

  const press = (route: IRoute, active: boolean) => {
    const options = descriptors[route.key].options as IOptions;
    if (options.tabbarOnPress) {
      options.tabbarOnPress();
      return;
    }
    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });
    if (event.defaultPrevented) return;
    const stays = active && focused === route.name;
    if (pressPlace(route.name)) switchTab(route.name as ETabRoutes);
    else if (stays) options.onPressWhenSelected?.();
  };

  const titleOf = (route: IRoute) => {
    const options = descriptors[route.key].options as IOptions;
    return (
      options.collapseTabBarLabel ??
      (typeof options.tabBarLabel === 'string'
        ? options.tabBarLabel
        : route.name)
    );
  };

  const openSearch = () =>
    appNavigation.pushModal(EModalRoutes.UniversalSearchModal, {
      screen: EUniversalSearchPages.UniversalSearch,
      params: { source: getUniversalSearchSource(focused as ETabRoutes) },
    });

  return (
    <TipGroup>
      <XStack testID="Desktop-AppSideBar-Container" zIndex={2}>
        <Tools
          collapsed={collapsed}
          peek={peek}
          onToggle={toggle}
          onSearch={openSearch}
        />
        {/* The page's title bar moves the window and takes the pointer with it, so the float's own top row is cut out of
            it while it is there (DesktopDragZoneBox). */}
        {peek.open ? (
          <div data-onekey-overlay-entry="">
            <div className="app-region-no-drag ws-peek-top" />
          </div>
        ) : null}
        <nav
          ref={ref}
          className="ws-sidebar"
          data-testid="ws-sidebar"
          inert={collapsed && !peek.open}
        >
          <div className="ws-inner">
            <div className="app-region-drag ws-top" />
            <div ref={watchFit} className="ws-list">
              <AccountPlace route={openRoute} />
              {tabs.map((route) => {
                // Browser is drawn by the tab section: it is the start page as a tab (12-21).
                if (route.name === ETabRoutes.Discovery) return null;
                const active = isActive(route);
                return (
                  <Row
                    key={route.key}
                    label={titleOf(route)}
                    glyph={ROUTE_GLYPH[route.name] ?? 'wallet'}
                    active={active}
                    data-testid={`ws-${route.name.toLowerCase()}`}
                    onClick={() => press(route, active)}
                  />
                );
              })}
              {/* The last of the pages; its tabs are on it (12-24). */}
              <BrowserRow
                focused={owner}
                label={discovery ? titleOf(discovery) : undefined}
              />
              <TabSeeder />
            </div>
            <div className="ws-space" />
            <div className="ws-update">
              <HeaderUpdateButton />
            </div>
            <div className="ws-foot">
              <div className="ws-account">
                <Suspense fallback={ACCOUNT_FALLBACK}>
                  <LazyProfile />
                </Suspense>
              </div>
              {corner.map((route) => {
                const isDevice = route.name === ETabRoutes.DeviceManagement;
                return (
                  <Row
                    key={route.key}
                    label={titleOf(route)}
                    glyph={ROUTE_GLYPH[route.name] ?? 'device'}
                    active={isActive(route)}
                    badge={
                      isDevice ? <LazyDesktopDeviceUpdateDot /> : undefined
                    }
                    data-testid={
                      isDevice ? 'ws-device' : `ws-${route.name.toLowerCase()}`
                    }
                    iconOnly
                    onClick={() => press(route, isActive(route))}
                  />
                );
              })}
            </div>
            <Lines group="sidebar" />
          </div>
        </nav>
        <ResizeHandle />
        <span className="ws-blank-anchor">
          <TopBar route={openRoute} />
        </span>
        <Lines group="header" />
        <LinesPanel />
        <ModePicker route={openRoute} />
      </XStack>
    </TipGroup>
  );
}
