import { useEffect, useMemo, useState } from 'react';

import {
  NavigationContext,
  NavigationRouteContext,
} from '@react-navigation/native';
import { StyleSheet } from 'react-native';

import { XStack, YStack, useIsInPageTwoColumn } from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';

import { LazyLoadPage } from '../../../components/LazyLoadPage';

import {
  MARKET_SIDE_LIST_WIDTH,
  getMarketTwoColumnLayout,
  marketChartFullscreenStore,
  marketDetailFullscreenStore,
  marketSelectedRowKeyStore,
} from './marketTabLayoutState';
import {
  MarketSideListContext,
  MarketTwoColumnContext,
} from './MarketTwoColumnContext';

import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParamListBase } from '@react-navigation/routers';

// The push animation normally reports its end well within this.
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

const PUSH_SETTLE_FALLBACK_MS = 1000;

// iPad landscape: a token detail opened from the market home shows the market
// list beside it, and can take the whole width.
export const MarketTabNavigatorLayout: ITabStackNavigatorLayout = ({
  state,
  descriptors,
  children,
}) => {
  const isTwoColumn = useIsInPageTwoColumn();
  const topRoute = state.routes[state.index];
  const topDescriptor = descriptors[topRoute.key];

  // A detail pushed from the wide table keeps the whole width until the push
  // ends; showing the list earlier squeezes the outgoing table for a frame.
  const [lastTopKey, setLastTopKey] = useState(topRoute.key);
  const [pushingKey, setPushingKey] = useState<string>();
  if (lastTopKey !== topRoute.key) {
    setLastTopKey(topRoute.key);
    setPushingKey(
      state.index === 1 && state.routes[0]?.key === lastTopKey
        ? topRoute.key
        : undefined,
    );
  }
  // Rotating into landscape shows the list at once.
  const [lastIsTwoColumn, setLastIsTwoColumn] = useState(isTwoColumn);
  if (lastIsTwoColumn !== isTwoColumn) {
    setLastIsTwoColumn(isTwoColumn);
    if (isTwoColumn) setPushingKey(undefined);
  }
  const pushingNavigation = pushingKey
    ? (descriptors[pushingKey]?.navigation as
        | NativeStackNavigationProp<ParamListBase>
        | undefined)
    : undefined;
  useEffect(() => {
    if (!pushingNavigation) return;
    const settle = () => setPushingKey(undefined);
    const timer = setTimeout(settle, PUSH_SETTLE_FALLBACK_MS);
    const unsubscribe = pushingNavigation.addListener('transitionEnd', (e) => {
      if (!e.data.closing) settle();
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [pushingNavigation]);

  const isFullscreen = marketDetailFullscreenStore.useIsFullscreen();
  const isChartFullscreen = marketChartFullscreenStore.useIsFullscreen();
  const { isTwoColumnDetail, showList } = getMarketTwoColumnLayout({
    isTwoColumn,
    routeNames: state.routes.map((route) => route.name),
    index: state.index,
    isFullscreen,
    isChartFullscreen,
    isPushSettled: pushingKey !== topRoute.key,
  });
  // Mounted while the detail is full screen so collapsing it is instant.
  const mountList = isTwoColumnDetail && pushingKey !== topRoute.key;

  useEffect(() => {
    if (!isTwoColumnDetail) marketDetailFullscreenStore.setFullscreen(false);
  }, [isTwoColumnDetail]);
  // The highlighted row and the chart's full screen belong to the open
  // detail and survive rotation; both are dropped back on the wide table.
  const isOnMarketHome = state.index === 0;
  useEffect(() => {
    if (!isOnMarketHome) return;
    marketChartFullscreenStore.setFullscreen(false);
    marketSelectedRowKeyStore.set(undefined);
  }, [isOnMarketHome]);

  const twoColumnContext = useMemo(
    () => ({
      canFullscreen: isTwoColumnDetail,
      isFullscreen,
      toggleFullscreen: marketDetailFullscreenStore.toggleFullscreen,
      setChartFullscreen: marketChartFullscreenStore.setFullscreen,
    }),
    [isFullscreen, isTwoColumnDetail],
  );

  return (
    <XStack flex={1}>
      {mountList && topDescriptor ? (
        <YStack
          width={showList ? MARKET_SIDE_LIST_WIDTH : 0}
          overflow="hidden"
          borderRightWidth={showList ? StyleSheet.hairlineWidth : 0}
          borderRightColor="$borderSubdued"
        >
          {/* The list navigates as the detail beside it, so opening a token
              there replaces that detail. */}
          <NavigationContext.Provider value={topDescriptor.navigation}>
            <NavigationRouteContext.Provider value={topDescriptor.route}>
              <MarketSideListContext.Provider value>
                <MarketSideList />
              </MarketSideListContext.Provider>
            </NavigationRouteContext.Provider>
          </NavigationContext.Provider>
        </YStack>
      ) : null}
      <YStack flex={1}>
        <MarketTwoColumnContext.Provider value={twoColumnContext}>
          {children}
        </MarketTwoColumnContext.Provider>
      </YStack>
    </XStack>
  );
};
