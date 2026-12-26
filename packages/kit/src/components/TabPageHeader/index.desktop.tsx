// What a tab's page gives its bar in the desktop window (components' HeaderView.desktop.tsx): its name when it was opened
// from another page, and its tools. Search, notifications and updates are the app's, so they are in the sidebar.
import { useCallback, useContext } from 'react';

import {
  NavigationContext,
  NavigationRouteContext,
  StackActions,
} from '@react-navigation/native';

import { Page, XStack, useMedia } from '@onekeyhq/components';
import { BackTool } from '@onekeyhq/components/src/desktop/parts';
import { useIsDesktopModeUIInTabPages } from '@onekeyhq/components/src/hooks';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';

import useAppNavigation from '../../hooks/useAppNavigation';
import { BrowserHeader } from '../../views/Discovery/desktop/BrowserBar';
import { urlAccountNavigation } from '../../views/Home/pages/urlAccount/urlAccountUtils';
import { BarSlot } from '../DesktopFrame/BarSlot';
import { useDetailTitle } from '../DesktopFrame/detailTitle';
import { PAGE_TOOLS } from '../DesktopFrame/pageTools';
import { WalletScope } from '../DesktopFrame/WalletScope';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { TabPageHeader as SharedTabPageHeader } from './index.tsx';
import { UrlAccountPageHeader } from './urlAccountPageHeader';

import type { ITabPageHeaderProp } from './type';

export { DiscoveryHeaderSegment } from './HeaderLeft';

// These two put a name there, not a way back.
const NAMED_LEFT = new Set<ETabRoutes>([
  ETabRoutes.Perp,
  ETabRoutes.WebviewPerpTrade,
]);

type IBack = { canGoBack?: boolean; onPress?: () => void };

function BarOfPage({
  sceneName,
  tabRoute,
  customHeaderLeftItems,
}: ITabPageHeaderProp) {
  const appNavigation = useAppNavigation();
  const navigation = useContext(NavigationContext);
  const route = useContext(NavigationRouteContext);
  const key = route?.key ?? '';
  const isUrlAccount = sceneName === EAccountSelectorSceneName.homeUrlAccount;
  const state = navigation?.getState();
  const isOpened =
    (state?.index ?? 0) > 0 ||
    Boolean(
      customHeaderLeftItems &&
      !NAMED_LEFT.has(tabRoute) &&
      state?.routeNames[0] !== route?.name,
    );
  const name = useDetailTitle(isOpened ? route : undefined);

  const left = useCallback(
    ({ canGoBack, onPress }: IBack) => (
      // Opened with nothing under it (by a link, or straight from another tab), back goes to the tab's first page.
      <BackTool
        onClick={() => {
          const first = navigation?.getState()?.routeNames[0];
          if (canGoBack) onPress?.();
          else if (first) navigation?.dispatch(StackActions.replace(first));
        }}
      />
    ),
    [navigation],
  );
  const urlAccountLeft = useCallback(
    () => (
      <BackTool onClick={() => urlAccountNavigation.goBack(appNavigation)} />
    ),
    [appNavigation],
  );
  const tools = isOpened || isUrlAccount ? undefined : PAGE_TOOLS[tabRoute];
  const right = useCallback(
    () => (
      <>
        {tools}
        <BarSlot page={key} />
      </>
    ),
    [key, tools],
  );
  const backLeft = isOpened ? left : undefined;
  if (tabRoute === ETabRoutes.Discovery && !isOpened) {
    return <BrowserHeader isStartPage />;
  }
  return (
    <Page.Header
      headerShown
      headerTitle={isOpened ? (name ?? '') : ''}
      headerLeft={isUrlAccount ? urlAccountLeft : backLeft}
      headerRight={right}
      // Perps is ruled edge to edge, so it stops under the bar.
      headerShadowVisible={tabRoute === ETabRoutes.Perp}
    />
  );
}

function InPage({ sceneName, tabRoute }: ITabPageHeaderProp) {
  if (sceneName === EAccountSelectorSceneName.homeUrlAccount) {
    return (
      <XStack px="$pagePadding" pt="$5" pb="$2.5">
        <UrlAccountPageHeader />
      </XStack>
    );
  }
  return tabRoute === ETabRoutes.Home ? <WalletScope /> : null;
}

export function TabPageHeader(props: ITabPageHeaderProp) {
  const { gtMd } = useMedia();
  const isTabPage = useIsDesktopModeUIInTabPages();
  if (!gtMd || !isTabPage) return <SharedTabPageHeader {...props} />;
  return (
    <>
      <BarOfPage {...props} />
      <InPage {...props} />
    </>
  );
}
