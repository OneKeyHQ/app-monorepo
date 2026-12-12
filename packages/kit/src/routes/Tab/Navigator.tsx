import { useContext, useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';

import { CommonActions, useNavigationState } from '@react-navigation/native';
import { useIntl } from 'react-intl';

import type { ITabNavigatorConfig } from '@onekeyhq/components';
import {
  Button,
  Stack,
  TabStackNavigator,
  rootNavigationRef,
  switchTab,
  useIsSplitView,
  useMedia,
  useSplitSubView,
} from '@onekeyhq/components';
import { setLastBrowserRoute } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/lastBrowserRoute';
import { SidebarAppearanceContext } from '@onekeyhq/components/src/layouts/Navigation/Tab/TabBar/SidebarAppearanceContext';
import { showIntercom } from '@onekeyhq/kit/src/views/Intercom/client';
import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { ERootRoutes } from '@onekeyhq/shared/src/routes/root';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';

import { Footer } from '../../components/Footer';
import { useProfileTabDrawer } from '../../components/ProfileDrawer/useProfileTabDrawer';
import { WebOpenInAppBanner } from '../../components/WebOpenInAppBanner';
import { useGlobalShortcuts } from '../../hooks/useGlobalShortcuts';
import {
  setSidebarShowLabels,
  useSidebarShowLabels,
} from '../../hooks/useSidebarShowLabels';
import {
  BottomMenu,
  DeviceTabBadge,
} from '../../provider/Container/PortalBodyContainer/BottomMenu';
import { WebPageTabBar } from '../../provider/Container/PortalBodyContainer/WebPageTabBar';
import { TabFreezeOnBlurContext } from '../../provider/Container/TabFreezeOnBlurContainer';

import { getTabPreloadPolicy } from './preloadPolicy';
import { tabExtraConfig, useTabRouterConfig } from './router';

const useCheckTabsChangedInDev = platformEnv.isDev
  ? (config: ITabNavigatorConfig<ETabRoutes>[]) => {
      const previousConfig = useRef(config.map((item) => item.name));
      useEffect(() => {
        const keys = config.map((item) => item.name);
        if (
          keys.length !== previousConfig.current.length ||
          keys.every((item) => !previousConfig.current.includes(item))
        ) {
          // @react-navigation/core/src/useNavigationBuilder.tsx 532L
          // eslint-disable-next-line no-restricted-syntax
          console.warn(
            'tabs changed, please check the config. This may cause infinite rendering loops in react navigation tab navigator',
          );
        }
        previousConfig.current = keys;
      }, [config]);
    }
  : () => {};

// Extension popup/side panel navigate through in-page entries on md layouts
// instead of a bottom tab bar.
const isExtPopupOrSidePanel =
  platformEnv.isExtensionUiPopup || platformEnv.isExtensionUiSidePanel;

// The Developer tab is entered from the More menu on ext popup/side panel (see
// MoreActionButton), but with the bottom tab bar hidden its own "back to Home"
// button is buried at the bottom of a long scroll. Show a floating return
// button while on the Developer tab so it's always escapable. It renders ONLY
// on the Developer tab, where nothing else occupies the bottom edge (the
// dApp-connection bar lives on Home), so there is no overlap. box-none lets the
// full-width container pass touches through to the content behind it.
function FloatingDevModeBackButton() {
  const intl = useIntl();
  const isOnDevTab = useNavigationState((state) => {
    const mainRoute = state?.routes?.find((r) => r.name === ERootRoutes.Main);
    const tabState = mainRoute?.state as
      | { routes?: { name: string }[]; index?: number }
      | undefined;
    return (
      tabState?.routes?.[tabState?.index ?? 0]?.name === ETabRoutes.Developer
    );
  });
  if (!isOnDevTab) {
    return null;
  }
  return (
    <Stack
      position="absolute"
      bottom="$4"
      left="$0"
      right="$0"
      ai="center"
      zIndex={1000}
      pointerEvents="box-none"
    >
      <Button
        size="small"
        variant="primary"
        icon="Wallet4Outline"
        onPress={() => switchTab(ETabRoutes.Home)}
        testID="floating-dev-mode-back-button"
      >
        {intl.formatMessage({ id: ETranslations.global_wallet })}
      </Button>
    </Stack>
  );
}

// Records the browser page the Browser entries return to. Kept out of the
// sidebar, which unmounts when a narrow window swaps it for the bottom tab bar.
function LastBrowserRouteTracker() {
  const focusedTabName = useNavigationState((state) => {
    const mainRoute = state?.routes?.find((r) => r.name === ERootRoutes.Main);
    const tabState = mainRoute?.state as
      | { routes?: { name: string }[]; index?: number }
      | undefined;
    return tabState?.routes?.[tabState?.index ?? 0]?.name;
  });
  useEffect(() => {
    if (
      focusedTabName === ETabRoutes.Discovery ||
      focusedTabName === ETabRoutes.MultiTabBrowser
    ) {
      setLastBrowserRoute(focusedTabName);
    }
  }, [focusedTabName]);
  return null;
}

const setShowLabelsFromSidebar = (showLabels: boolean) => {
  void setSidebarShowLabels(showLabels, 'sidebarContextMenu');
};

// Labels can be turned off on desktop only. Kept apart so a settings change
// re-renders the provider, not the navigator.
function DesktopSidebarAppearanceProvider({
  children,
}: {
  children: ReactNode;
}) {
  const showLabels = useSidebarShowLabels();
  const [{ browserTabsExpandOnHover }] = useSettingsPersistAtom();
  const value = useMemo(
    () => ({
      showLabels,
      setShowLabels: setShowLabelsFromSidebar,
      browserTabsExpandOnHover: browserTabsExpandOnHover !== false,
    }),
    [showLabels, browserTabsExpandOnHover],
  );
  return (
    <SidebarAppearanceContext.Provider value={value}>
      {children}
    </SidebarAppearanceContext.Provider>
  );
}

const SidebarAppearanceProvider = platformEnv.isDesktop
  ? DesktopSidebarAppearanceProvider
  : ({ children }: { children: ReactNode }) => children;

export function TabNavigator() {
  const intl = useIntl();
  const { freezeOnBlur } = useContext(TabFreezeOnBlurContext);
  // Customer service sits above the tab bar while iOS shows it as a vertical
  // bar in the iPhone Duo side strip; the native tab bar hides it otherwise.
  // Travel mode hides support entry points, as in More and Settings.
  const isTravelMode =
    travelModeManager.getRuntimeEnvironmentSync().profile.kind ===
    'travel-mode';
  const sideAccessory = useMemo(
    () =>
      platformEnv.isNativeIOS && !isTravelMode
        ? {
            icon: 'HelpSupportOutline' as const,
            label: intl.formatMessage({
              id: ETranslations.settings_contact_us,
            }),
            onPress: () => {
              void showIntercom();
            },
          }
        : undefined,
    [intl, isTravelMode],
  );
  const isLandscape = useIsSplitView();
  const profileDrawer = useProfileTabDrawer();
  const routerConfigParams = useMemo(() => ({ freezeOnBlur }), [freezeOnBlur]);
  const config = useTabRouterConfig(routerConfigParams);
  const isShowWebTabBar = platformEnv.isDesktop;
  const { gtMd, md } = useMedia();
  const isTabletDetailView = useSplitSubView();
  const shouldHideExtTabBar = isExtPopupOrSidePanel && md;

  useGlobalShortcuts();
  useCheckTabsChangedInDev(config);

  // Progressively preload tabs during idle time using a feature-specific policy.
  // Tabs are lazy-loaded on all platforms; this ensures key tabs are
  // pre-rendered in the background before the user navigates to them.
  // IMPORTANT: Must use `target` to send the PRELOAD action directly to the
  // Tab Navigator. Without `target`, the action goes to the focused Stack first,
  // and StackRouter's PRELOAD handler blindly creates preloadedRoutes for
  // unknown route names, causing StackView to crash.
  // Also do NOT pass params — mismatched params cause TabRouter to regenerate
  // route keys via nanoid(), which unmounts/remounts screens.
  useEffect(() => {
    const { queue: preloadQueue, intervalMs: PRELOAD_INTERVAL_MS } =
      getTabPreloadPolicy();

    if (preloadQueue.length === 0) return;
    let index = 0;
    let timerId: ReturnType<typeof setTimeout> | undefined;
    let idleHandle: ReturnType<typeof requestIdleCallback> | undefined;
    let cancelled = false;

    // Space steps out by PRELOAD_INTERVAL_MS, then run each preload inside
    // requestIdleCallback (every step, not just the first).
    // NOTE: this only yields to a genuinely idle main thread on web/desktop,
    // where requestIdleCallback is the real Chromium API. On native it is the
    // setTimeout(..., 1ms) shim (see shared/src/polyfills/requestIdleCallbackShim),
    // which has no idle awareness; there each step is deferred and paced by the
    // interval timer, not gated on actual main-thread idleness.
    function scheduleNext() {
      timerId = setTimeout(() => {
        idleHandle = requestIdleCallback(preloadNext);
      }, PRELOAD_INTERVAL_MS);
    }

    function preloadNext() {
      if (cancelled || index >= preloadQueue.length) return;

      const rootState = rootNavigationRef.current?.getRootState();
      const mainRoute = rootState?.routes?.find(
        (r) => r.name === ERootRoutes.Main,
      );
      const tabStateKey = mainRoute?.state?.key;

      if (!tabStateKey) {
        scheduleNext();
        return;
      }

      const tabName = preloadQueue[index];

      try {
        rootNavigationRef.current?.dispatch({
          ...CommonActions.preload(tabName),
          target: tabStateKey,
        });
        defaultLogger.app.perf.tabPreloadStage({
          stage: 'dispatch',
          tab: tabName,
        });
      } catch {
        // Tab might not exist in current config (e.g. perp disabled).
      }
      index += 1;
      scheduleNext();
    }

    idleHandle = requestIdleCallback(preloadNext);

    return () => {
      cancelled = true;
      if (idleHandle !== undefined) cancelIdleCallback(idleHandle);
      if (timerId !== undefined) clearTimeout(timerId);
    };
  }, []);

  return (
    <>
      <SidebarAppearanceProvider>
        <TabStackNavigator<ETabRoutes>
          config={config}
          extraConfig={isShowWebTabBar ? tabExtraConfig : undefined}
          showTabBar={Boolean(
            !(isTabletDetailView && isLandscape) && !shouldHideExtTabBar,
          )}
          bottomMenu={<BottomMenu />}
          deviceTabBadge={<DeviceTabBadge />}
          webPageTabBar={<WebPageTabBar />}
          mobileTabBarAccessory={
            platformEnv.isWeb ? (
              <WebOpenInAppBanner placement="tabBar" />
            ) : undefined
          }
          sideAccessory={sideAccessory}
          // The phone profile drawer (OneKey ID, account and app entries).
          drawer={profileDrawer}
        />
      </SidebarAppearanceProvider>
      {isShowWebTabBar ? <LastBrowserRouteTracker /> : null}
      {platformEnv.isDev && shouldHideExtTabBar ? (
        <FloatingDevModeBackButton />
      ) : null}
      <WebOpenInAppBanner placement="floating" />
      {platformEnv.isWebDappMode && gtMd ? <Footer /> : null}
    </>
  );
}
