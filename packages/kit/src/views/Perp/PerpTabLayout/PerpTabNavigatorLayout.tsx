import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';

import {
  StackActions,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';

import {
  InPagePaneContext,
  YStack,
  useIsInPageTwoColumn,
} from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';
import {
  createHideTabBarOwnerId,
  releaseHideTabBar,
  requestHideTabBar,
} from '@onekeyhq/shared/src/tabBar/hideTabBarRequests';

import { getInPageColumnWidths } from '../../../components/InPageTwoColumn/getInPageColumnWidths';
import { LentNavigation } from '../../../components/InPageTwoColumn/LentNavigation';
import { useScreensSlide } from '../../../components/InPageTwoColumn/useScreensSlide';
import { MarketListWidthContext } from '../../../components/NativePerpsMarketList/MarketListWidthContext';
import { usePerpsSavedTradingUiMode } from '../hooks/usePerpsTradingUiMode';
import { PagePerp } from '../router';

import {
  PerpSelectedPairContext,
  PerpSimplePairContext,
  findPerpPairRoute,
  usePerpModalPairCoin,
} from './perpTabLayoutState';

import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import type { ViewStyle } from 'react-native';

const DEFAULT_COIN = 'BTC';

const styles = StyleSheet.create({
  list: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  screens: { flex: 1, overflow: 'hidden' },
});

// iPad only. In the simple mode the tab has two columns in landscape: the home
// on the left, and the stack with the pair's pages on the right. The home lies
// below the stack, whose own first screen is empty. So the home stays through
// every page opened beside it and through a rotation. The tab opens with a
// default pair. Closing the pair gives the home the window until another one is
// opened. Under a modal with a pair, the pair is the modal's.
// The professional mode's columns are in its home screen (see PerpProColumns).
export const PerpTabNavigatorLayout: ITabStackNavigatorLayout = ({
  state,
  descriptors,
  children,
}) => {
  const isTwoColumn = useIsInPageTwoColumn();
  const isTabFocused = useIsFocused();
  const tabNavigation = useNavigation<NavigationProp<ParamListBase>>();
  const tabRoute = useRoute();
  const mode = usePerpsSavedTradingUiMode();
  const isSimple = mode === 'simple';
  const [hasVisitedTab, setHasVisitedTab] = useState(false);
  useEffect(() => {
    if (isTabFocused) setHasVisitedTab(true);
  }, [isTabFocused]);

  const topRoute = state.routes[state.index];
  const topDescriptor = descriptors[topRoute.key];
  const topNavigation = topDescriptor?.navigation;
  const isOnRoot = state.index === 0;

  const { width: windowWidth } = useWindowDimensions();
  const { leftWidth, rightWidth } = getInPageColumnWidths(windowWidth);

  const rootNavigation = descriptors[state.routes[0].key].navigation;
  const closePairPages = useCallback(
    () => rootNavigation.dispatch(StackActions.popToTop()),
    [rootNavigation],
  );
  const pairRoute = findPerpPairRoute(state.routes);
  const pairParams = pairRoute?.params as
    | { coin: string; isDefault?: boolean }
    | undefined;
  const modalCoin = usePerpModalPairCoin();
  const [isPairClosed, setIsPairClosed] = useState(false);
  useEffect(() => {
    if (pairRoute || modalCoin) setIsPairClosed(false);
  }, [modalCoin, pairRoute]);
  const isDefaultPairDue = isSimple && isTwoColumn && isOnRoot && !isPairClosed;
  useEffect(() => {
    if (!isDefaultPairDue || !hasVisitedTab) return;
    // Unlike navigate, a push does not bring the tab to the front, where it
    // would close a modal.
    rootNavigation.dispatch(
      StackActions.push(EModalPerpRoutes.MobilePerpSimpleMarket, {
        coin: modalCoin ?? DEFAULT_COIN,
        isDefault: true,
      }),
    );
  }, [hasVisitedTab, isDefaultPairDue, modalCoin, rootNavigation]);
  const isOtherPairInModal =
    isSimple &&
    isTwoColumn &&
    topRoute.name === EModalPerpRoutes.MobilePerpSimpleMarket &&
    !!modalCoin &&
    modalCoin !== pairParams?.coin;
  useEffect(() => {
    if (isOtherPairInModal) topNavigation.setParams({ coin: modalCoin });
  }, [isOtherPairInModal, modalCoin, topNavigation]);
  // The default pair only fills the second column. A pair the user opened, or
  // an order on its way, stays over the home in a window turned upright.
  const isDefaultPairLeft =
    !isTwoColumn && state.index === 1 && Boolean(pairParams?.isDefault);
  // The pages of the simple mode close with it, before the professional one
  // shows.
  const isPairToLeave = isDefaultPairLeft || (mode === 'pro' && !!pairRoute);
  useLayoutEffect(() => {
    if (isPairToLeave) closePairPages();
  }, [closePairPages, isPairToLeave]);

  const isPairBesideList =
    isSimple && isTwoColumn && (Boolean(pairRoute) || isDefaultPairDue);
  const hasPage =
    !isSimple || isPairBesideList || (!isOnRoot && !isDefaultPairLeft);
  const left = useSharedValue(0);
  const { isClosing, closePage, listRef, listStyle, screensStyle } =
    useScreensSlide({
      pageKey: hasPage ? 'page' : undefined,
      content: pairParams,
      isTwoColumn,
      columnWidth: isPairBesideList ? rightWidth : 0,
      windowWidth,
      left,
    });
  const pairContext = useMemo(
    () => ({
      isBesideList: isPairBesideList,
      close: () => {
        // It is off the window by the time the stack closes it.
        topNavigation?.setOptions({ animation: 'none' });
        closePage(() => {
          // In portrait it only gave way to the home.
          setIsPairClosed(isPairBesideList);
          closePairPages();
        });
      },
    }),
    [closePage, closePairPages, isPairBesideList, topNavigation],
  );

  // An order needs the height of the tab bar, and a pair over the home is an
  // inner page. Beside the list the pair's buttons sit above the bar.
  const isInnerPage =
    state.routes.some(
      ({ name }) => name === EModalPerpRoutes.MobilePerpSimpleOrder,
    ) ||
    (Boolean(pairRoute) && !isPairBesideList && !isDefaultPairLeft);
  const hideTabBar = isTabFocused && isInnerPage;

  useEffect(() => {
    if (!hideTabBar) return;
    const ownerId = createHideTabBarOwnerId('perp-tab-layout');
    requestHideTabBar(ownerId);
    return () => {
      releaseHideTabBar(ownerId);
    };
  }, [hideTabBar]);

  const screensFrame: ViewStyle = isPairBesideList
    ? { marginLeft: leftWidth, width: rightWidth }
    : { width: windowWidth };

  return (
    <YStack flex={1} overflow="hidden">
      {isSimple ? (
        <Animated.View
          ref={listRef}
          collapsable={false}
          testID="perp-tab-list"
          style={[styles.list, listStyle]}
          pointerEvents={isClosing && !isPairBesideList ? 'none' : 'auto'}
          accessibilityElementsHidden={hasPage && !isPairBesideList}
        >
          <InPagePaneContext.Provider
            value={isTwoColumn ? 'primary' : undefined}
          >
            <PerpSelectedPairContext.Provider
              value={isPairBesideList ? pairParams?.coin : undefined}
            >
              <MarketListWidthContext.Provider
                value={isPairBesideList && !isClosing ? leftWidth : windowWidth}
              >
                {/* The tab's own navigation: the pages beside the home do not
                    take its focus. */}
                <LentNavigation navigation={tabNavigation} route={tabRoute}>
                  <PagePerp />
                </LentNavigation>
              </MarketListWidthContext.Provider>
            </PerpSelectedPairContext.Provider>
          </InPagePaneContext.Provider>
        </Animated.View>
      ) : null}
      <Animated.View
        testID="perp-tab-screens"
        collapsable={false}
        style={[styles.screens, screensFrame, screensStyle]}
        pointerEvents={isSimple && (isOnRoot || isClosing) ? 'none' : 'auto'}
      >
        <YStack
          flex={1}
          borderLeftWidth={isPairBesideList ? StyleSheet.hairlineWidth : 0}
          borderLeftColor="$borderSubdued"
        >
          <PerpSimplePairContext.Provider value={pairContext}>
            {children}
          </PerpSimplePairContext.Provider>
        </YStack>
      </Animated.View>
    </YStack>
  );
};
