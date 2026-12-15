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

import {
  getPerpTwoColumnLayout,
  isPerpTabBarHidden,
  perpChartFullscreenStore,
} from './perpTabLayoutState';

import type {
  NavigationProp,
  ParamListBase,
  RouteProp,
} from '@react-navigation/native';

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
  const { mountChart, showChart } = getPerpTwoColumnLayout({
    isTwoColumn,
    hasVisitedTab,
    topRouteName: topRoute.name,
  });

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

  const hideTabBar = isPerpTabBarHidden({
    isTabFocused,
    topRouteName: topRoute.name,
    isChartWide: showChart && isChartWide,
  });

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
