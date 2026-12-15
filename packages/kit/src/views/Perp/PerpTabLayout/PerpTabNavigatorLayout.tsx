import { memo, useEffect, useState } from 'react';

import { OverlayPageOwnerScope } from '@onekeyfe/react-native-native-overlay';
import { useIsFocused } from '@react-navigation/native';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';

import {
  InPagePaneContext,
  YStack,
  useIsInPageTwoColumn,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';
import { ETabRoutes } from '@onekeyhq/shared/src/routes';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import {
  createHideTabBarOwnerId,
  releaseHideTabBar,
  requestHideTabBar,
} from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import { getInPageColumnWidths } from '../../../components/InPageTwoColumn/getInPageColumnWidths';
import { LentNavigation } from '../../../components/InPageTwoColumn/LentNavigation';
import { useColumnPush } from '../../../components/InPageTwoColumn/useColumnPush';
import { useInPageTabBarSpace } from '../../../components/InPageTwoColumn/useInPageTabBarSpace';
import { MobilePerpMarketRoute } from '../pages/MobilePerpMarketRoute';

import { perpChartFullscreenStore } from './perpTabLayoutState';

import type {
  NavigationProp,
  ParamListBase,
  RouteProp,
} from '@react-navigation/native';

// Pushed onto the Perps tab (opened in iPad landscape) these pages own the
// screen like a market detail: the tab bar would cover their bottom buttons.
const ROUTES_WITHOUT_TAB_BAR = new Set<string>([
  EModalPerpRoutes.MobilePerpSimpleMarket,
  EModalPerpRoutes.MobilePerpSimpleOrder,
]);

// Pages that trade the pair the chart shows. Any other page pushed onto the
// Perps tab (portfolio, guide, …) takes the whole width and the chart waits
// behind it, mounted.
const ROUTES_BESIDE_CHART = new Set<string>([
  ETabRoutes.Perp,
  ...ROUTES_WITHOUT_TAB_BAR,
]);

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: 'row' },
});

// The chart lends the top screen's navigation for focus and pushes. Its own
// header settings (it hides the stack header) do not reach the screen shown in
// the left column.
// Memoized so the tab bar sliding in or out, which reports its height while the
// columns move, does not render the chart again.
const PerpChartPage = memo(function PerpChartPage({
  navigation,
  route,
  width,
}: {
  navigation: NavigationProp<ParamListBase>;
  route: RouteProp<ParamListBase>;
  width: number;
}) {
  return (
    <InPagePaneContext.Provider value="secondary">
      <LentNavigation navigation={navigation} route={route}>
        {/* The chart page shares the top screen's route key; inside that
            screen's owner scope it does not register a second page-overlay
            owner, whose removal on unmount would stop the screen's own
            dialogs from opening. */}
        <OverlayPageOwnerScope ownerKey={route.key}>
          <MobilePerpMarketRoute columnWidth={width} />
        </OverlayPageOwnerScope>
      </LentNavigation>
    </InPagePaneContext.Provider>
  );
});

// iPad landscape: the Perps tab's own stack on the left and the current
// pair's chart on the right. Fullscreen only pushes the left column off the
// window, so the chart keeps its WebView and does not reload.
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
  // The Perps tab is rendered at launch; its chart only loads once the user
  // has opened the tab.
  const mountChart = isTwoColumn && hasVisitedTab;
  const showChart = mountChart && ROUTES_BESIDE_CHART.has(topRoute.name);

  const { width: windowWidth } = useWindowDimensions();
  const { leftWidth, rightWidth } = getInPageColumnWidths(windowWidth);
  const {
    isRightWide: isChartWide,
    pushRef,
    pushStyle,
    handleRightLayout,
  } = useColumnPush({
    isTwoColumn: showChart,
    isFullscreen,
    leftWidth,
    windowWidth,
  });

  const chartWidth = isChartWide ? windowWidth : rightWidth;

  const hideTabBar =
    isTabFocused &&
    ((showChart && isChartWide) || ROUTES_WITHOUT_TAB_BAR.has(topRoute.name));

  useEffect(() => {
    if (!hideTabBar) return;
    const ownerId = createHideTabBarOwnerId('perp-tab-layout');
    requestHideTabBar(ownerId);
    return () => {
      releaseHideTabBar(ownerId);
    };
  }, [hideTabBar]);

  // The tab bar is hidden in fullscreen and while a pair's trade page is
  // open; the chart then still keeps clear of the home indicator.
  const tabBarSpace = useInPageTabBarSpace(!hideTabBar);
  const { bottom: safeAreaBottom } = useSafeAreaInsets();

  return (
    <YStack flex={1} overflow="hidden">
      <Animated.View ref={pushRef} style={[styles.columns, pushStyle]}>
        <YStack
          width={showChart ? leftWidth : '100%'}
          flexShrink={0}
          overflow="hidden"
          accessibilityElementsHidden={showChart && isFullscreen}
        >
          <InPagePaneContext.Provider value={showChart ? 'primary' : undefined}>
            {children}
          </InPagePaneContext.Provider>
        </YStack>
        {mountChart && topDescriptor ? (
          <YStack
            width={chartWidth}
            flexShrink={0}
            display={showChart ? 'flex' : 'none'}
            pb={Math.max(tabBarSpace, safeAreaBottom)}
            borderLeftWidth={isChartWide ? 0 : StyleSheet.hairlineWidth}
            borderLeftColor="$borderSubdued"
            onLayout={handleRightLayout}
          >
            <PerpChartPage
              navigation={topDescriptor.navigation}
              route={topDescriptor.route}
              width={chartWidth}
            />
          </YStack>
        ) : null}
      </Animated.View>
    </YStack>
  );
};
