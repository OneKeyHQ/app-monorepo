import { useCallback, useEffect, useMemo, useState } from 'react';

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
import { MarketListWidthContext } from '../../../components/NativePerpsMarketList/MarketListWidthContext';
import { MarketHomeLoadingFallback } from '../MarketHomeV2/components/MarketHomeLoadingFallback';

import {
  MARKET_TWO_COLUMN_OPTIONS,
  getMarketSideListWidth,
  getMarketTwoColumnLayout,
  highlightRowOpenedByTab,
  isLeavingMarketColumns,
  isOpenOverMarketHome,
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
import { useScreensSlide } from './useScreensSlide';

import type { IMarketShownScreen } from './marketTabLayoutState';
import type { NavigationProp } from '@react-navigation/core';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParamListBase } from '@react-navigation/routers';

// Loaded on first use so the tab router does not pull the Market home into
// app startup.
const MarketHomeInTabLayout = LazyLoadPage(
  () =>
    import('../MarketHome').then((module) => ({
      default: module.MarketHomeInTabLayout,
    })),
  undefined,
  true,
  <MarketHomeLoadingFallback />,
);

const styles = StyleSheet.create({
  columns: { flex: 1 },
  list: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  screens: { position: 'absolute', top: 0, bottom: 0 },
});

// The native stack reports every screen it shows. The timeout only guards
// against a report that never comes, so the screen cannot stay hidden.
const SHOWN_FALLBACK_MS = 500;

function useIsLeavingMarketColumns(
  next: IMarketShownScreen,
  navigation: NavigationProp<ParamListBase> | undefined,
) {
  const [shown, setShown] = useState(next);
  const isLeaving = isLeavingMarketColumns(shown, next);
  useEffect(() => {
    if (!isLeaving) {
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
  }, [isLeaving, navigation, next]);
  return isLeaving;
}

// iPad only. The market home lies below the tab's screens, so one list stays
// through everything that opens over it or beside it, and through a rotation.
// A token detail opened from the home slides in beside the list, and can take
// the whole width. A window too narrow for two phones shows one page at a time.
export const MarketTabNavigatorLayout: ITabStackNavigatorLayout = ({
  state,
  descriptors,
  children,
}) => {
  const isTwoColumn = useIsInPageTwoColumn(MARKET_TWO_COLUMN_OPTIONS);
  const { width: windowWidth } = useWindowDimensions();
  const topRoute = state.routes[state.index];
  const topDescriptor = descriptors[topRoute.key];

  const routeNames = state.routes.map((route) => route.name);

  const isFullscreen = marketDetailFullscreenStore.useIsFullscreen();
  const isChartFullscreen = marketChartFullscreenStore.useIsFullscreen();
  const { detailIndex, isTwoColumnDetail, showList } = getMarketTwoColumnLayout(
    {
      isTwoColumn,
      routeNames,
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
  const isLeavingColumns = useIsLeavingMarketColumns(
    useMemo(
      () => ({ key: topKey, name: topName, isTwoColumnDetail }),
      [isTwoColumnDetail, topKey, topName],
    ),
    topNavigation,
  );

  const listWidth = getMarketSideListWidth(windowWidth);
  const detailWidth = isTwoColumn ? windowWidth - listWidth : 0;
  const rowKey = marketSelectedRowKeyStore.useKey();
  const { isClosing, closePage, listRef, listStyle, screensStyle } =
    useScreensSlide({
      pageKey: isOnMarketHome ? undefined : topKey,
      rowKey,
      isTwoColumn,
      hasColumns,
      detailWidth,
      windowWidth,
    });
  const leavePage = useCallback(
    (leave: () => void) => {
      // It is off the window by the time the stack closes it.
      topNavigation?.setOptions({ animation: 'none' });
      closePage(leave);
      // The list gets its width back while a detail that covers it slides out.
      marketDetailFullscreenStore.setFullscreen(false);
    },
    [closePage, topNavigation],
  );
  const canClosePage = isOpenOverMarketHome(routeNames, state.index);
  const {
    isRightWide: isDetailWide,
    pushRef,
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
            besideListWidth: detailWidth,
            fullWidth: windowWidth,
          }
        : undefined,
      closePage: canClosePage ? leavePage : undefined,
    }),
    [
      canClosePage,
      detailWidth,
      isDetailWide,
      isFullscreen,
      isTwoColumnDetail,
      leavePage,
      rightProgress,
      windowWidth,
    ],
  );

  const screensFrame = hasColumns
    ? { left: listWidth, width: isDetailWide ? windowWidth : detailWidth }
    : { left: 0, width: windowWidth };
  // The list navigates as the detail beside it, so opening a token there
  // replaces that detail.
  const listDescriptor = detailDescriptor ?? descriptors[state.routes[0].key];

  return (
    <YStack flex={1} overflow="hidden">
      <Animated.View ref={pushRef} style={[styles.columns, pushStyle]}>
        <Animated.View
          ref={listRef}
          collapsable={false}
          style={[styles.list, listStyle]}
          pointerEvents={isClosing ? 'none' : 'auto'}
          accessibilityElementsHidden={!showList && !isOnMarketHome}
        >
          <NavigationContext.Provider value={listDescriptor.navigation}>
            <NavigationRouteContext.Provider value={listDescriptor.route}>
              <MarketSideListContext.Provider
                value={hasColumns ? sideListContext : undefined}
              >
                <MarketListWidthContext.Provider
                  value={hasColumns && !isClosing ? listWidth : windowWidth}
                >
                  <MarketHomeInTabLayout />
                </MarketListWidthContext.Provider>
              </MarketSideListContext.Provider>
            </NavigationRouteContext.Provider>
          </NavigationContext.Provider>
        </Animated.View>
        <Animated.View
          collapsable={false}
          style={[styles.screens, screensFrame, screensStyle]}
          pointerEvents={isOnMarketHome || isClosing ? 'none' : 'auto'}
          onLayout={handleRightLayout}
        >
          <YStack
            flex={1}
            opacity={isLeavingColumns ? 0 : 1}
            borderLeftWidth={hasColumns ? StyleSheet.hairlineWidth : 0}
            borderLeftColor="$borderSubdued"
          >
            <MarketTwoColumnContext.Provider value={twoColumnContext}>
              {children}
            </MarketTwoColumnContext.Provider>
          </YStack>
        </Animated.View>
      </Animated.View>
    </YStack>
  );
};
