import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';

import {
  CommonActions,
  NavigationContext,
  NavigationRouteContext,
  useRoute,
} from '@react-navigation/native';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';

import { YStack, useIsInPageTwoColumn } from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { useColumnPush } from '../../../components/InPageTwoColumn/useColumnPush';
import { LazyLoadPage } from '../../../components/LazyLoadPage';
import { MarketListWidthContext } from '../../../components/NativePerpsMarketList/MarketListWidthContext';
import { MarketHomeLoadingFallback } from '../MarketHomeV2/components/MarketHomeLoadingFallback';

import { MarketListPageLayer } from './MarketListPageLayer';
import {
  MARKET_TWO_COLUMN_OPTIONS,
  arrangeMarketColumns,
  closeMarketDetail,
  closeMarketListPage,
  getMarketSideListWidth,
  getMarketTwoColumnLayout,
  highlightRowOpenedByTab,
  isLeavingMarketColumns,
  isMarketListReplaced,
  isMarketListRoute,
  isOpenOverMarketList,
  marketChartFullscreenStore,
  marketDetailFullscreenStore,
  marketSelectedRowKeyStore,
  openMarketListPage,
} from './marketTabLayoutState';
import {
  MarketSideListContext,
  MarketTwoColumnContext,
} from './MarketTwoColumnContext';
import { useScreensSlide } from './useScreensSlide';

import type {
  IMarketListPage,
  IMarketShownColumns,
  IMarketShownScreen,
  IMarketStackRoute,
} from './marketTabLayoutState';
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
  listPage: { position: 'absolute', top: 0, bottom: 0, left: 0 },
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

function useOnMarketListReplaced(
  { detailKey, listPageKey }: IMarketShownColumns,
  onReplaced: () => void,
) {
  const shownRef = useRef<IMarketShownColumns>({ detailKey, listPageKey });
  const onReplacedRef = useRef(onReplaced);
  onReplacedRef.current = onReplaced;
  // In the commit that starts the new page's slide, so both move as one.
  useLayoutEffect(() => {
    const next = { detailKey, listPageKey };
    const isReplaced = isMarketListReplaced(shownRef.current, next);
    shownRef.current = next;
    if (isReplaced) onReplacedRef.current();
  }, [detailKey, listPageKey]);
}

// iPad only. The list pages (the market home and the banner pages opened from
// it) lie below the tab's native screens, where their own screens are empty.
// So each list stays through everything that opens over it or beside it, and
// through a rotation. A token detail opened from a full-width list slides in
// beside it, and can take the whole width. It belongs to that list: opening a
// banner page over the list, or closing one, closes the detail beside it. A
// window too narrow for two phones shows one page at a time.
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
  const { isTwoColumnDetail, showList } = getMarketTwoColumnLayout({
    isTwoColumn,
    routeNames,
    index: state.index,
    isFullscreen,
    isChartFullscreen,
  });

  useEffect(() => {
    if (!isTwoColumnDetail) marketDetailFullscreenStore.setFullscreen(false);
  }, [isTwoColumnDetail]);
  const topNavigation = topDescriptor?.navigation;
  const setRoutes = useCallback(
    (
      getRoutes: (
        routes: IMarketStackRoute[],
      ) => IMarketStackRoute[] | undefined,
    ) =>
      topNavigation?.dispatch((current) => {
        const routes = getRoutes(current.routes) ?? current.routes;
        return {
          ...CommonActions.reset({
            ...current,
            routes,
            index: routes.length - 1,
          }),
          target: current.key,
        };
      }),
    [topNavigation],
  );
  // A detail opened from outside the list (a search, a link) replaces the one
  // in the right column, as tapping the list does, instead of stacking on it.
  // A banner page opened that way closes it.
  const isToArrange =
    isTwoColumn && arrangeMarketColumns(state.routes) !== undefined;
  useEffect(() => {
    if (isToArrange) setRoutes(arrangeMarketColumns);
  }, [isToArrange, setRoutes]);
  // The highlighted row and the chart's full screen belong to the open
  // detail and survive rotation; both are dropped back on a full-width list.
  const isOnListPage = isMarketListRoute(topRoute.name);
  useEffect(() => {
    if (!isOnListPage) return;
    marketChartFullscreenStore.setFullscreen(false);
    marketSelectedRowKeyStore.set(undefined);
  }, [isOnListPage]);
  // The list sets the row it opens itself. A detail that arrives through the
  // tab's params replaces that choice, or the list would keep highlighting
  // the detail shown before.
  const tabParams = useRoute().params;
  useEffect(() => {
    highlightRowOpenedByTab(tabParams);
  }, [tabParams]);

  const { key: topKey, name: topName } = topRoute;
  const sideListContext = useMemo(
    () => ({
      openListPage: (page: IMarketListPage) =>
        setRoutes((routes) => openMarketListPage(routes, page)),
    }),
    [setRoutes],
  );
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
  // How far the banner page in front, with the detail beside it, has left.
  const left = useSharedValue(0);
  const {
    isClosing,
    closePage,
    hideScreens,
    listRef,
    listStyle,
    screensStyle,
  } = useScreensSlide({
    pageKey: isOnListPage ? undefined : topKey,
    rowKey,
    isTwoColumn,
    hasColumns: isTwoColumnDetail,
    detailWidth,
    windowWidth,
    left,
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
  const canClosePage = isOpenOverMarketList(routeNames, state.index);
  const {
    isRightWide: isDetailWide,
    pushRef,
    pushStyle,
    rightProgress,
    handleRightLayout,
  } = useColumnPush({
    isTwoColumn: isTwoColumnDetail,
    isFullscreen,
    isChartFullscreen,
    leftWidth: listWidth,
    windowWidth,
  });
  const bannerRoutes = state.routes.filter(
    (route) => route.name === ETabMarketRoutes.MarketBannerDetail,
  );
  const frontRoute = bannerRoutes[bannerRoutes.length - 1];
  const isListPageOpen = Boolean(frontRoute);
  const frontPageKey = frontRoute?.key;
  useOnMarketListReplaced(
    {
      detailKey: isTwoColumnDetail ? topKey : undefined,
      listPageKey: frontPageKey,
    },
    () => leavePage(() => setRoutes(closeMarketDetail)),
  );
  const [leavingPageKey, setLeavingPageKey] = useState<string>();
  const isPageLeaving = isListPageOpen && frontPageKey === leavingPageKey;
  useEffect(() => {
    left.value = 0;
  }, [frontPageKey, left]);
  const twoColumnContext = useMemo(
    () => ({
      canFullscreen: isTwoColumnDetail,
      isListShown: isTwoColumnDetail && !isDetailWide,
      isListPageOpen,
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
      isListPageOpen,
      isTwoColumnDetail,
      leavePage,
      rightProgress,
      windowWidth,
    ],
  );

  const screensFrame = isTwoColumnDetail
    ? { left: listWidth, width: isDetailWide ? windowWidth : detailWidth }
    : { left: 0, width: windowWidth };

  // The list in front navigates as the detail beside it, so opening a token
  // there replaces that detail. The ones it covers are out of focus, and show
  // across the window as soon as it starts to leave with the detail.
  const renderListPage = (
    route: typeof topRoute,
    isInFront: boolean,
    page: ReactNode,
  ) => {
    const isUncovered = isTwoColumnDetail && !isInFront && isPageLeaving;
    const isBesideDetail = isTwoColumnDetail && !isUncovered;
    const { navigation, route: contextRoute } =
      descriptors[isTwoColumnDetail && isInFront ? topKey : route.key];
    return (
      <View
        style={[styles.listPage, { width: isUncovered ? windowWidth : '100%' }]}
        accessibilityElementsHidden={!isInFront}
      >
        <MarketSideListContext.Provider
          value={isBesideDetail ? sideListContext : undefined}
        >
          <MarketListWidthContext.Provider
            value={isBesideDetail && !isClosing ? listWidth : windowWidth}
          >
            <NavigationContext.Provider value={navigation}>
              <NavigationRouteContext.Provider value={contextRoute}>
                {page}
              </NavigationRouteContext.Provider>
            </NavigationContext.Provider>
          </MarketListWidthContext.Provider>
        </MarketSideListContext.Provider>
      </View>
    );
  };

  return (
    <YStack flex={1} overflow="hidden">
      <Animated.View ref={pushRef} style={[styles.columns, pushStyle]}>
        <Animated.View
          ref={listRef}
          collapsable={false}
          style={[styles.list, listStyle]}
          pointerEvents={isClosing || isPageLeaving ? 'none' : 'auto'}
          accessibilityElementsHidden={!showList && !isOnListPage}
        >
          {renderListPage(
            state.routes[0],
            !frontRoute,
            <MarketHomeInTabLayout />,
          )}
          {bannerRoutes.map((route) => (
            <Fragment key={route.key}>
              {renderListPage(
                route,
                route === frontRoute,
                <MarketListPageLayer
                  params={route.params as IMarketListPage['params']}
                  width={isTwoColumnDetail ? listWidth : windowWidth}
                  windowWidth={windowWidth}
                  left={left}
                  isCovered={route !== frontRoute}
                  onLeaveStart={() => setLeavingPageKey(route.key)}
                  onLeaveCancel={() => setLeavingPageKey(undefined)}
                  onClose={() => {
                    hideScreens();
                    setRoutes((routes) =>
                      closeMarketListPage(routes, route.key),
                    );
                  }}
                />,
              )}
            </Fragment>
          ))}
        </Animated.View>
        <Animated.View
          collapsable={false}
          style={[styles.screens, screensFrame, screensStyle]}
          pointerEvents={
            isOnListPage || isClosing || isPageLeaving ? 'none' : 'auto'
          }
          onLayout={handleRightLayout}
        >
          <YStack
            flex={1}
            opacity={isLeavingColumns ? 0 : 1}
            borderLeftWidth={isTwoColumnDetail ? StyleSheet.hairlineWidth : 0}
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
