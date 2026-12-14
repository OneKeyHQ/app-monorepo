import { useEffect, useMemo, useState } from 'react';

import { OverlayPageOwnerScope } from '@onekeyfe/react-native-native-overlay';
import {
  NavigationContext,
  NavigationRouteContext,
  useIsFocused,
} from '@react-navigation/native';
import { StyleSheet } from 'react-native';

import {
  InPagePaneContext,
  XStack,
  YStack,
  useIsInPageTwoColumn,
  useSafeAreaInsets,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';
import {
  createHideTabBarOwnerId,
  releaseHideTabBar,
  requestHideTabBar,
} from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import { MobilePerpMarketRoute } from '../pages/MobilePerpMarketRoute';

import {
  getPerpTwoColumnLayout,
  perpChartFullscreenStore,
} from './perpTabLayoutState';

// iPad landscape: the Perps tab's own stack on the left and the current
// pair's chart on the right. Fullscreen only collapses the left column, so the
// chart keeps its WebView and does not reload.
export const PerpTabNavigatorLayout: ITabStackNavigatorLayout = ({
  state,
  descriptors,
  children,
}) => {
  const isTwoColumn = useIsInPageTwoColumn();
  const isTabFocused = useIsFocused();
  const [hasVisitedTab, setHasVisitedTab] = useState(false);
  useEffect(() => {
    if (isTabFocused) setHasVisitedTab(true);
  }, [isTabFocused]);

  const isFullscreen = perpChartFullscreenStore.useIsFullscreen();
  useEffect(() => {
    if (!isTwoColumn) perpChartFullscreenStore.setFullscreen(false);
  }, [isTwoColumn]);

  const topRoute = state.routes[state.index];
  const topDescriptor = descriptors[topRoute.key];
  const topNavigation = topDescriptor?.navigation;
  // The chart lends the top screen's navigation for focus and pushes, but its
  // own header settings (it hides the stack header) must not reach the screen
  // shown in the left column.
  const chartNavigation = useMemo(
    () =>
      topNavigation &&
      new Proxy(topNavigation, {
        get: (target, key, receiver) =>
          key === 'setOptions'
            ? () => {}
            : (Reflect.get(target, key, receiver) as unknown),
      }),
    [topNavigation],
  );
  const { mountChart, showChart, showLeft, hideTabBar } =
    getPerpTwoColumnLayout({
      isTwoColumn,
      hasVisitedTab,
      isTabFocused,
      topRouteName: topRoute.name,
      isFullscreen,
    });

  useEffect(() => {
    if (!hideTabBar) return;
    const ownerId = createHideTabBarOwnerId('perp-chart-fullscreen');
    requestHideTabBar(ownerId);
    return () => {
      releaseHideTabBar(ownerId);
    };
  }, [hideTabBar]);

  // The tab bar is hidden in fullscreen and while a pair's trade page is
  // open; the chart then still keeps clear of the home indicator.
  const tabBarOffset = useScrollContentTabBarOffset() ?? 0;
  const { bottom: safeAreaBottom } = useSafeAreaInsets();

  return (
    <XStack flex={1}>
      <YStack
        flex={showLeft ? 1 : 0}
        width={showLeft ? undefined : 0}
        overflow="hidden"
      >
        <InPagePaneContext.Provider value={showChart ? 'primary' : undefined}>
          {children}
        </InPagePaneContext.Provider>
      </YStack>
      {mountChart && topDescriptor && chartNavigation ? (
        <YStack
          flex={1}
          display={showChart ? 'flex' : 'none'}
          pb={Math.max(tabBarOffset, safeAreaBottom)}
          borderLeftWidth={showLeft ? StyleSheet.hairlineWidth : 0}
          borderLeftColor="$borderSubdued"
        >
          <InPagePaneContext.Provider value="secondary">
            <NavigationContext.Provider value={chartNavigation}>
              <NavigationRouteContext.Provider value={topDescriptor.route}>
                {/* The chart page shares the top screen's route key; inside
                    that screen's owner scope it does not register a second
                    page-overlay owner, whose removal on unmount would stop the
                    screen's own dialogs from opening. */}
                <OverlayPageOwnerScope ownerKey={topDescriptor.route.key}>
                  <MobilePerpMarketRoute />
                </OverlayPageOwnerScope>
              </NavigationRouteContext.Provider>
            </NavigationContext.Provider>
          </InPagePaneContext.Provider>
        </YStack>
      ) : null}
    </XStack>
  );
};
