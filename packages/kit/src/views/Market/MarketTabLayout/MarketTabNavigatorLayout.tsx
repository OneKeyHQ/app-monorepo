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

import { CommonActions, useRoute } from '@react-navigation/native';
import { StyleSheet, View } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';

import {
  YStack,
  useIsInPageTwoColumn,
  useTabSceneWindow,
} from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabMarketRoutes } from '@onekeyhq/shared/src/routes';

import { getInPageColumnWidths } from '../../../components/InPageTwoColumn/getInPageColumnWidths';
import { LentNavigation } from '../../../components/InPageTwoColumn/LentNavigation';
import { useColumnPush } from '../../../components/InPageTwoColumn/useColumnPush';
import { useIsLeavingColumns } from '../../../components/InPageTwoColumn/useIsLeavingColumns';
import { useScreensSlide } from '../../../components/InPageTwoColumn/useScreensSlide';
import { LazyLoadPage } from '../../../components/LazyLoadPage';
import { MarketListWidthContext } from '../../../components/NativePerpsMarketList/MarketListWidthContext';
import { SelectedMarketRowContext } from '../../../components/NativePerpsMarketList/useSelectedMarketRow';
import { MarketHomeLoadingFallback } from '../MarketHomeV2/components/MarketHomeLoadingFallback';

import { MarketListPageLayer } from './MarketListPageLayer';
import {
  MARKET_TWO_COLUMN_OPTIONS,
  arrangeMarketColumns,
  closeMarketDetail,
  closeMarketListPage,
  highlightRowOpenedByTab,
  isMarketDetailBesideList,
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

import type {
  IMarketListPageParams,
  IMarketStackRoute,
} from './marketTabLayoutState';

// Loaded on first use so the tab router does not pull the Market home into
// app startup.
const MarketHome = LazyLoadPage(
  () => import('../MarketHome'),
  undefined,
  true,
  <MarketHomeLoadingFallback />,
);

const styles = StyleSheet.create({
  columns: { flex: 1 },
  list: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  screens: { position: 'absolute', top: 0, bottom: 0 },
});

// Tablets only. The list pages (the market home and the banner pages opened from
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
  const { width: windowWidth } = useTabSceneWindow();
  const topRoute = state.routes[state.index];
  const topDescriptor = descriptors[topRoute.key];

  const routeNames = state.routes.map((route) => route.name);

  const isFullscreen = marketDetailFullscreenStore.useIsFullscreen();
  const isChartFullscreen = marketChartFullscreenStore.useIsFullscreen();
  const isTwoColumnDetail = isMarketDetailBesideList(routeNames, isTwoColumn);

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
    arrangeMarketColumns(state.routes, isTwoColumn) !== undefined;
  useEffect(() => {
    if (!isToArrange) return;
    setRoutes((routes) => arrangeMarketColumns(routes, isTwoColumn));
  }, [isToArrange, isTwoColumn, setRoutes]);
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

  const topKey = topRoute.key;
  const selectedRow = marketSelectedRowKeyStore.useSelection();
  const openListPage = useCallback(
    (params: IMarketListPageParams) =>
      setRoutes((routes) => openMarketListPage(routes, params)),
    [setRoutes],
  );
  const isLeavingColumns = useIsLeavingColumns({
    hasDetail: isTwoColumnDetail,
    isOnListPage,
    navigation: topNavigation,
  });

  const { leftWidth: listWidth, rightWidth: detailWidth } =
    getInPageColumnWidths(windowWidth);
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
    content: selectedRow,
    isTwoColumn,
    columnWidth: isTwoColumnDetail ? detailWidth : 0,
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
  const canClosePage = isOpenOverMarketList(routeNames);
  const {
    isRightWide: isDetailWide,
    pushRef,
    pushStyle,
    rightProgress,
    handleRightLayout,
  } = useColumnPush({
    isTwoColumn: isTwoColumnDetail,
    isFullscreen,
    isWindowCovered: isChartFullscreen,
    leftWidth: listWidth,
    windowWidth,
  });
  const bannerRoutes = state.routes.filter(
    (route) => route.name === ETabMarketRoutes.MarketBannerDetail,
  );
  const frontRoute = bannerRoutes[bannerRoutes.length - 1];
  const isListPageOpen = Boolean(frontRoute);
  const frontPageKey = frontRoute?.key;
  const detailKey = isTwoColumnDetail ? topKey : undefined;
  const shownRef = useRef({ detailKey, frontPageKey });
  // The detail beside a list belongs to it, so another list page closes it: in
  // the commit that starts that page's slide, so both move as one.
  useLayoutEffect(() => {
    const shown = shownRef.current;
    shownRef.current = { detailKey, frontPageKey };
    const isListReplaced =
      shown.detailKey === detailKey && shown.frontPageKey !== frontPageKey;
    if (detailKey && isListReplaced) {
      leavePage(() => setRoutes(closeMarketDetail));
    }
  }, [detailKey, frontPageKey, leavePage, setRoutes]);
  const [leavingPageKey, setLeavingPageKey] = useState<string>();
  const isPageLeaving = isListPageOpen && frontPageKey === leavingPageKey;
  useEffect(() => {
    left.value = 0;
  }, [frontPageKey, left]);
  const twoColumnContext = useMemo(
    () => ({
      isListShown: isTwoColumnDetail && !isDetailWide,
      isListPageOpen,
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
        style={[styles.list, { width: isUncovered ? windowWidth : '100%' }]}
        accessibilityElementsHidden={!isInFront}
      >
        <MarketSideListContext.Provider
          value={isBesideDetail ? openListPage : undefined}
        >
          <SelectedMarketRowContext.Provider
            value={isBesideDetail ? selectedRow.key : undefined}
          >
            <MarketListWidthContext.Provider
              value={isBesideDetail && !isClosing ? listWidth : windowWidth}
            >
              <LentNavigation navigation={navigation} route={contextRoute}>
                {page}
              </LentNavigation>
            </MarketListWidthContext.Provider>
          </SelectedMarketRowContext.Provider>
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
          testID="market-tab-list"
          style={[styles.list, listStyle]}
          pointerEvents={
            isPageLeaving || (isClosing && !isTwoColumnDetail) ? 'none' : 'auto'
          }
          accessibilityElementsHidden={
            !isOnListPage &&
            (!isTwoColumnDetail || isFullscreen || isChartFullscreen)
          }
        >
          {renderListPage(
            state.routes[0],
            !frontRoute,
            <MarketHome isInTabLayout />,
          )}
          {bannerRoutes.map((route) => (
            <Fragment key={route.key}>
              {renderListPage(
                route,
                route === frontRoute,
                <MarketListPageLayer
                  params={route.params as IMarketListPageParams}
                  width={isTwoColumnDetail ? listWidth : windowWidth}
                  windowWidth={windowWidth}
                  left={left}
                  isCovered={route !== frontRoute}
                  isTopPage={route.key === topKey}
                  onLeavingChange={(isLeaving) =>
                    setLeavingPageKey(isLeaving ? route.key : undefined)
                  }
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
            // Android 16, RN 0.88.0 (2026-12-30): leaving both stacks in
            // one commit reattached the ScreenStack before its old parent
            // released it. Retest this overlap after an RN upgrade.
            opacity={isLeavingColumns ? 0 : 1}
            borderLeftWidth={isTwoColumnDetail ? StyleSheet.hairlineWidth : 0}
            borderLeftColor="$borderSubdued"
            collapsable={platformEnv.isNativeAndroid ? false : undefined}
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
