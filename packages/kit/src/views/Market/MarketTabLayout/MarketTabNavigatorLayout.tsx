import { useEffect, useMemo, useState } from 'react';

import {
  CommonActions,
  NavigationContext,
  NavigationRouteContext,
  useRoute,
} from '@react-navigation/native';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';

import { YStack, useIsInPageTwoColumn } from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { useColumnPush } from '../../../components/InPageTwoColumn/useColumnPush';
import { LazyLoadPage } from '../../../components/LazyLoadPage';

import {
  getMarketSideListWidth,
  getMarketTwoColumnLayout,
  highlightRowOpenedByTab,
  isSwitchingMarketColumns,
  keepTopDetailOnly,
  marketChartFullscreenStore,
  marketDetailFullscreenStore,
  marketSelectedRowKeyStore,
} from './marketTabLayoutState';
import {
  MarketSideListContext,
  MarketTwoColumnContext,
} from './MarketTwoColumnContext';
import { useCoveredMarketDetail } from './useCoveredMarketDetail';

import type { IMarketShownScreen } from './marketTabLayoutState';
import type { NavigationProp } from '@react-navigation/core';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParamListBase } from '@react-navigation/routers';

// Loaded on first use so the tab router does not pull the Market home into
// app startup; by then the wide table has already loaded the same module.
const MarketSideList = LazyLoadPage(
  () =>
    import('../MarketHomeV2/MarketHomeV2').then((module) => ({
      default: module.MarketSideList,
    })),
  undefined,
  true,
  null,
);

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: 'row' },
});

// The native stack reports every screen it shows. The timeout only guards
// against a report that never comes, so the screen cannot stay hidden.
const SHOWN_FALLBACK_MS = 500;

function useIsSwitchingMarketColumns(
  next: IMarketShownScreen,
  navigation: NavigationProp<ParamListBase> | undefined,
) {
  const [shown, setShown] = useState(next);
  const isSwitching = isSwitchingMarketColumns(shown, next);
  useEffect(() => {
    if (!isSwitching) {
      setShown(next);
      return;
    }
    const showNext = () => setShown(next);
    const unsubscribe = (
      navigation as NativeStackNavigationProp<ParamListBase> | undefined
    )?.addListener('transitionEnd', showNext);
    const timer = setTimeout(showNext, SHOWN_FALLBACK_MS);
    return () => {
      unsubscribe?.();
      clearTimeout(timer);
    };
  }, [isSwitching, navigation, next]);
  return isSwitching;
}

// iPad landscape: a token detail opened from the market home shows the market
// list beside it, and can take the whole width. The detail routes open there
// without the push slide (see getMarketScreenOptions), so the list
// shows from the first frame.
export const MarketTabNavigatorLayout: ITabStackNavigatorLayout = ({
  state,
  descriptors,
  children,
}) => {
  const isTwoColumn = useIsInPageTwoColumn();
  const { width: windowWidth } = useWindowDimensions();
  const topRoute = state.routes[state.index];
  const topDescriptor = descriptors[topRoute.key];

  const isFullscreen = marketDetailFullscreenStore.useIsFullscreen();
  const isChartFullscreen = marketChartFullscreenStore.useIsFullscreen();
  const { detailIndex, isTwoColumnDetail, showList } = getMarketTwoColumnLayout(
    {
      isTwoColumn,
      routeNames: state.routes.map((route) => route.name),
      index: state.index,
      isFullscreen,
      isChartFullscreen,
    },
  );

  useEffect(() => {
    if (!isTwoColumnDetail) marketDetailFullscreenStore.setFullscreen(false);
  }, [isTwoColumnDetail]);
  // A detail opened from outside the list (a search, a link) replaces the one
  // in the right column, as tapping the list does, instead of stacking on it.
  const topNavigation = topDescriptor?.navigation;
  useEffect(() => {
    if (!isTwoColumnDetail) return;
    const routes = keepTopDetailOnly(state.routes, state.index);
    if (!routes) return;
    topNavigation?.dispatch({
      ...CommonActions.reset({ ...state, routes, index: routes.length - 1 }),
      target: state.key,
    });
  }, [isTwoColumnDetail, state, topNavigation]);
  // The highlighted row and the chart's full screen belong to the open
  // detail and survive rotation; both are dropped back on the wide table.
  const isOnMarketHome = topRoute.name === ETabMarketRoutes.TabMarket;
  useEffect(() => {
    if (!isOnMarketHome) return;
    marketChartFullscreenStore.setFullscreen(false);
    marketSelectedRowKeyStore.set(undefined);
  }, [isOnMarketHome]);
  // The list sets the row it opens itself. A detail that arrives through the
  // tab's params replaces that choice, or the list would keep highlighting
  // the detail shown before.
  const tabParams = useRoute().params;
  useEffect(() => {
    highlightRowOpenedByTab(tabParams);
  }, [tabParams]);

  const { key: topKey, name: topName } = topRoute;
  // A banner page over the detail takes the window. The list stays mounted off
  // its left edge, or going back would show the detail alone until it is there.
  const hasColumns = detailIndex !== -1;
  const detailRoute = hasColumns ? state.routes[detailIndex] : undefined;
  const detailDescriptor = detailRoute && descriptors[detailRoute.key];
  const { isCovered, coverDetail } = useCoveredMarketDetail({
    detailKey: detailRoute?.key,
    topKey,
    navigation: topNavigation,
  });
  const sideListContext = useMemo(() => ({ coverDetail }), [coverDetail]);
  const isSwitchingColumns = useIsSwitchingMarketColumns(
    useMemo(
      () => ({ key: topKey, name: topName, isTwoColumnDetail }),
      [isTwoColumnDetail, topKey, topName],
    ),
    topNavigation,
  );

  const listWidth = getMarketSideListWidth(windowWidth);
  const {
    isRightWide: isDetailWide,
    pushStyle,
    rightProgress,
    handleRightLayout,
  } = useColumnPush({
    isTwoColumn: hasColumns,
    isFullscreen,
    isChartFullscreen: isChartFullscreen || isCovered,
    leftWidth: listWidth,
    windowWidth,
  });
  const twoColumnContext = useMemo(
    () => ({
      canFullscreen: isTwoColumnDetail,
      isListShown: isTwoColumnDetail && !isDetailWide,
      isFullscreen,
      toggleFullscreen: marketDetailFullscreenStore.toggleFullscreen,
      setChartFullscreen: marketChartFullscreenStore.setFullscreen,
      detailMotion: isTwoColumnDetail
        ? {
            progress: rightProgress,
            besideListWidth: windowWidth - listWidth,
            fullWidth: windowWidth,
          }
        : undefined,
    }),
    [
      isDetailWide,
      isFullscreen,
      isTwoColumnDetail,
      listWidth,
      rightProgress,
      windowWidth,
    ],
  );

  let detailWidth: number | '100%' = '100%';
  if (hasColumns) {
    detailWidth = isDetailWide ? windowWidth : windowWidth - listWidth;
  }

  return (
    <YStack flex={1} overflow="hidden">
      <Animated.View style={[styles.columns, pushStyle]}>
        {/* Kept beside the full screen detail, off the window, so it can
            slide back in. */}
        {detailDescriptor ? (
          <YStack
            width={listWidth}
            flexShrink={0}
            overflow="hidden"
            borderRightWidth={StyleSheet.hairlineWidth}
            borderRightColor="$borderSubdued"
            accessibilityElementsHidden={!showList}
          >
            {/* The list navigates as the detail beside it, so opening a token
                there replaces that detail. */}
            <NavigationContext.Provider value={detailDescriptor.navigation}>
              <NavigationRouteContext.Provider value={detailDescriptor.route}>
                <MarketSideListContext.Provider value={sideListContext}>
                  <MarketSideList />
                </MarketSideListContext.Provider>
              </NavigationRouteContext.Provider>
            </NavigationContext.Provider>
          </YStack>
        ) : null}
        <YStack
          width={detailWidth}
          flexShrink={0}
          opacity={isSwitchingColumns ? 0 : 1}
          onLayout={handleRightLayout}
        >
          <MarketTwoColumnContext.Provider value={twoColumnContext}>
            {children}
          </MarketTwoColumnContext.Provider>
        </YStack>
      </Animated.View>
    </YStack>
  );
};
