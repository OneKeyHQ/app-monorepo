// The desktop app's sidebar. It answers two things: whose account it is, and where you can go. Besides these it has only
// the ways to find things and what needs attention. Before anything goes in it, ask in this order; the first yes is where
// it goes:
//   1. A place you often go to?                          The pages.
//   2. A website you opened yourself?                    Its tab on the Browser page, not here.
//   3. A state of the app or the device to deal with?    The bottom row.
//   4. A promotion?                                      Only in place of the one at the bottom, never one more.
//   5. None of these (settings, now and then)?           The avatar's menu.
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
} from 'react';
import type { ComponentType } from 'react';

import { useIntl } from 'react-intl';

import { Image, XStack } from '@onekeyhq/components';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { Row, useFit } from '@onekeyhq/components/src/desktop/parts';
import { TipGroup } from '@onekeyhq/components/src/desktop/tip';
import { switchTab } from '@onekeyhq/components/src/layouts/Navigation/Navigator/NavigationContainer';
import type { IDesktopSidebarProps } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/DesktopLeftSideBar.desktop';
import avatarFallback from '@onekeyhq/kit/assets/avatar-fallback.png';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import {
  EMarketHomeEntrySource,
  markMarketHomeEntry,
} from '@onekeyhq/shared/src/logger/scopes/market/marketHomeEntry';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ESwapSource } from '@onekeyhq/shared/types/swap/types';

import { BrowserRow } from '../../views/Discovery/desktop/BrowserRow';
import { TabKeeper } from '../../views/Discovery/desktop/TabKeeper';

import { frame, useFrame } from './frame';
import { usePeek } from './peek';
import { usePlaces } from './places';
import { ResizeHandle, atOnce } from './ResizeHandle';
import { SidebarAccount } from './SidebarAccount';
import { SidebarTop } from './SidebarTop';
import { useStartFrame } from './startFrame';

import type { IPlaceRoute } from './places';

type IOptions = {
  tabBarLabel?: unknown;
  collapseTabBarLabel?: string;
  hiddenIcon?: boolean;
  hideOnTabBar?: boolean;
  trackId?: string;
  tabbarOnPress?: () => void;
  onPressWhenSelected?: () => void;
};

// Tools to check the window with, on top of it.
export type ISidebarParts = {
  // Drawn over the sidebar, and beside it over the page.
  Over?: ComponentType;
  Beside?: ComponentType<{ route: IPlaceRoute }>;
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
// At the bottom right, in this order: the promotion, then the device.
const CORNER_ROUTES = [ETabRoutes.ReferFriends, ETabRoutes.DeviceManagement];

const glyphOf = (route: IPlaceRoute) => ROUTE_GLYPH[route.name] ?? 'more';

const PROFILE_FALLBACK = (
  <span className="ws-row">
    <span className="ws-ico">
      <Image size="$4.5" borderRadius="$full" source={avatarFallback} />
    </span>
  </span>
);
// Loads on its own; the default avatar holds its place until then.
const LazyProfile = lazy(async () => {
  const { Profile } = await import('./Profile');
  return { default: Profile };
});
// Most of the time there is no update, so it is not waited for.
const LazyUpdate = lazy(async () => {
  const { SidebarUpdate } = await import('./update/SidebarUpdate');
  return { default: SidebarUpdate };
});

const toggleSidebar = () => frame.set({ collapsed: !frame.get().collapsed });

// Hiding takes the whole sidebar away. ⌃⌘S is the Mac's own shortcut for it.
function useCollapse() {
  const { collapsed } = useFrame();
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-ws-collapsed', collapsed);
    return () => document.documentElement.removeAttribute('data-ws-collapsed');
  }, [collapsed]);
  useEffect(() => {
    if (!platformEnv.isDesktopMac) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey && event.ctrlKey) || event.code !== 'KeyS') return;
      event.preventDefault();
      atOnce(toggleSidebar);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
  return collapsed;
}

export function Sidebar({
  state,
  descriptors,
  navigation,
  extraConfig,
  deviceTabBadge,
  parts,
}: IDesktopSidebarProps & { parts?: ISidebarParts }) {
  const openRoute = state.routes[state.index];
  const focused = openRoute.name;
  const collapsed = useCollapse();
  const peek = usePeek(collapsed);
  const watchFit = useFit();
  const intl = useIntl();
  // The row the open page belongs to, which is not always the tab the app keeps it in.
  const { owner, press: pressPlace } = usePlaces({ state, navigation });
  const { Over, Beside } = parts ?? ({} as ISidebarParts);

  // Windows and Linux have the app's menu where the Mac has its window buttons.
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute(
      'data-ws-menu',
      !platformEnv.isDesktopMac,
    );
  }, []);

  const { pages, corner } = useMemo(() => {
    const found: Partial<Record<string, IPlaceRoute>> = {};
    const rest = state.routes.filter((route) => {
      const options = descriptors[route.key].options as IOptions;
      if (options.hiddenIcon || options.hideOnTabBar) return false;
      if (CORNER_ROUTES.includes(route.name as ETabRoutes)) {
        found[route.name] = route;
        return false;
      }
      return route.name !== extraConfig?.name;
    });
    return {
      pages: rest,
      corner: CORNER_ROUTES.flatMap((name) => found[name] ?? []),
    };
  }, [descriptors, extraConfig?.name, state.routes]);

  // Any website that is open belongs to Browser.
  const isActive = (route: IPlaceRoute) =>
    route.name === owner ||
    (route.name === ETabRoutes.Discovery && owner === extraConfig?.name);

  const press = useCallback(
    (route: IPlaceRoute, active: boolean, openBrowser?: () => void) => {
      const options = descriptors[route.key].options as IOptions;
      if (options.trackId) {
        defaultLogger.app.page.tabBarClick(options.trackId);
      }
      if (options.tabbarOnPress) {
        options.tabbarOnPress();
        return;
      }
      if (openBrowser) {
        // Lit, it goes back to the browser from a page opened there.
        const isToOpen = pressPlace(
          active ? owner : (extraConfig?.name ?? route.name),
        );
        if (isToOpen) openBrowser();
        else if (active) options.onPressWhenSelected?.();
        return;
      }
      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (route.name === ETabRoutes.Swap) {
        defaultLogger.swap.enterSwap.enterSwap({ enterFrom: ESwapSource.TAB });
      }
      if (event.defaultPrevented) return;
      const stays = active && focused === route.name;
      if (!pressPlace(route.name)) {
        if (stays) options.onPressWhenSelected?.();
        return;
      }
      switchTab(route.name as ETabRoutes);
      if (route.name === ETabRoutes.Market) {
        markMarketHomeEntry(EMarketHomeEntrySource.TabBar);
        appEventBus.emit(EAppEventBusNames.MarketHomePageEnter, {
          from: EEnterWay.HomeTab,
        });
      }
    },
    [descriptors, extraConfig?.name, focused, navigation, owner, pressPlace],
  );

  const titleOf = (route: IPlaceRoute) => {
    const options = descriptors[route.key].options as IOptions;
    return (
      options.collapseTabBarLabel ??
      (typeof options.tabBarLabel === 'string'
        ? options.tabBarLabel
        : route.name)
    );
  };

  // The app always opens on Wallet.
  useStartFrame({
    pages: pages.map((route) => ({
      glyph: glyphOf(route),
      label: titleOf(route),
      active: route.name === ETabRoutes.Home,
    })),
    corner: corner.map(glyphOf),
    loadingLabel: intl.formatMessage({ id: ETranslations.tray_loading_title }),
  });

  return (
    <TipGroup>
      <XStack testID="Desktop-AppSideBar-Container" zIndex={2}>
        <SidebarTop
          collapsed={collapsed}
          peek={peek}
          focused={focused}
          onToggle={toggleSidebar}
        />
        {/* The page's bar moves the window and takes the pointer with it, so the float's own top is cut out of it while
            it is there (DesktopDragZoneBox). */}
        {peek.open ? (
          <div data-onekey-overlay-entry="">
            <div className="app-region-no-drag ws-peek-top" />
          </div>
        ) : null}
        <nav
          className="ws-sidebar"
          data-testid="Desktop-AppSideBar-Content-Container"
          inert={collapsed ? !peek.open : undefined}
        >
          <div className="ws-inner">
            <div className="app-region-drag ws-top" />
            <div ref={watchFit} className="ws-list">
              <SidebarAccount route={openRoute} />
              {pages.map((route) => {
                const active = isActive(route);
                return route.name === ETabRoutes.Discovery ? (
                  <BrowserRow
                    key={route.key}
                    label={titleOf(route)}
                    active={active}
                    onPress={(open) => press(route, active, open)}
                  />
                ) : (
                  <Row
                    key={route.key}
                    label={titleOf(route)}
                    glyph={glyphOf(route)}
                    active={active}
                    data-testid={route.name.toLowerCase()}
                    onClick={() => press(route, active)}
                  />
                );
              })}
            </div>
            <div className="ws-space" />
            <Suspense fallback={null}>
              <LazyUpdate />
            </Suspense>
            <div className="ws-foot">
              <div className="ws-account">
                <Suspense fallback={PROFILE_FALLBACK}>
                  <LazyProfile />
                </Suspense>
              </div>
              {corner.map((route) => (
                <Row
                  key={route.key}
                  label={titleOf(route)}
                  glyph={glyphOf(route)}
                  active={isActive(route)}
                  badge={
                    route.name === ETabRoutes.DeviceManagement
                      ? deviceTabBadge
                      : undefined
                  }
                  data-testid={route.name.toLowerCase()}
                  iconOnly
                  onClick={() => press(route, isActive(route))}
                />
              ))}
            </div>
            {Over ? <Over /> : null}
          </div>
        </nav>
        <ResizeHandle />
        <TabKeeper focused={focused} />
        {Beside ? <Beside route={openRoute} /> : null}
      </XStack>
    </TipGroup>
  );
}
