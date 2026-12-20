import type { ComponentType } from 'react';
import { memo, useMemo } from 'react';

import { useNavigationState } from '@react-navigation/native';

import { useTheme, useThemeName } from '@onekeyhq/components';
import { TabSubStackNavigator } from '@onekeyhq/components/src/layouts/Navigation/Navigator';
import { LazyLoadPage } from '@onekeyhq/kit/src/components/LazyLoadPage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  buildSubSettingsPaneStack,
  resolveLinkPaneRootOptions,
} from './subSettingsStack';

import type { RouteProp } from '@react-navigation/native';

const NotificationsSettingsPage = LazyLoadPage(
  () => import('../Notifications/NotificationsSettings'),
  undefined,
  true,
);

const ConnectionListPage = LazyLoadPage(
  () => import('@onekeyhq/kit/src/views/DAppConnection/pages/ConnectionList'),
  undefined,
  true,
);

function useLinkPaneRootOptions() {
  const theme = useTheme();
  // `theme.*.val` reads do not re-render on native; the theme name does.
  useThemeName();
  const bgColor = theme.bgApp.val;
  return useMemo(
    () =>
      resolveLinkPaneRootOptions({
        isNativeIOS26Plus: Boolean(platformEnv.isNativeIOS26Plus),
        bgColor,
      }),
    [bgColor],
  );
}

function makeLinkPane(component: ComponentType<any>) {
  function LinkPane({ route }: { route: RouteProp<any, any> }) {
    const activeRouteName = useNavigationState(
      (state) => state.routes[state.index]?.name,
    );
    const { name } = route;
    const rootOptions = useLinkPaneRootOptions();
    const config = useMemo(
      () => buildSubSettingsPaneStack(name as string, component, rootOptions),
      [name, rootOptions],
    );
    // The settings tab navigator mounts every screen eagerly (`lazy: false`).
    // Link panes host full feature pages that fetch on mount, so mount them
    // only while their tab is selected — each visit re-mounts with fresh data.
    // Key off the tab navigator's own state, NOT `useIsFocused`: hierarchical
    // focus also drops when another modal covers the settings modal, and
    // unmounting there loses in-flight state such as the connection pane's
    // account-change observer.
    if (activeRouteName !== name) {
      return null;
    }
    return (
      <TabSubStackNavigator pushedScreenPresentation="modal" config={config} />
    );
  }
  return memo(LinkPane);
}

export const SubNotificationsSettings = makeLinkPane(NotificationsSettingsPage);

// The pane is as tall as the desktop one, so the empty list centers its empty
// state; the modal routes keep the default.
function ConnectionListPane() {
  return <ConnectionListPage centerEmpty />;
}

export const SubConnectionsSettings = makeLinkPane(ConnectionListPane);
