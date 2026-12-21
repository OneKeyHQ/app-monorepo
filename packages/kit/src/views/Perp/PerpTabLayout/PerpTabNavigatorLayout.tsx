import { useCallback, useEffect, useLayoutEffect, useMemo } from 'react';

import {
  StackActions,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { StyleSheet } from 'react-native';
import Animated, { useSharedValue } from 'react-native-reanimated';

import {
  InPagePaneContext,
  YStack,
  useIsInPageTwoColumn,
  useTabSceneWindow,
} from '@onekeyhq/components';
import type { ITabStackNavigatorLayout } from '@onekeyhq/components';
import { IOSBootRecoveryMainUIVisibilityProvider } from '@onekeyhq/shared/src/modules/BootRecovery/iosBootRecoveryVisibilityContext';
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
import { SelectedMarketRowContext } from '../../../components/NativePerpsMarketList/useSelectedMarketRow';
import { usePerpsSavedTradingUiMode } from '../hooks/usePerpsTradingUiMode';
import { PagePerp } from '../router';

import {
  PerpSimplePairContext,
  findPerpPairRoute,
  usePerpModalPair,
} from './perpTabLayoutState';

import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import type { ViewStyle } from 'react-native';

const styles = StyleSheet.create({
  list: { position: 'absolute', top: 0, bottom: 0, left: 0 },
  screens: { flex: 1, overflow: 'hidden' },
});

// Tablets only. In the simple mode the home has the window until a pair is
// opened. In landscape there are two columns then: the home on the left, and the
// stack with the pair's pages on the right. The home lies below the stack, whose
// own first screen is empty. So the home stays through every page opened beside
// it and through a rotation. Under a modal with a pair, the pair is the modal's.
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

  const topRoute = state.routes[state.index];
  const topDescriptor = descriptors[topRoute.key];
  const topNavigation = topDescriptor?.navigation;
  const isOnRoot = state.index === 0;

  const { width: windowWidth } = useTabSceneWindow();
  const { leftWidth, rightWidth } = getInPageColumnWidths(windowWidth);

  const rootNavigation = descriptors[state.routes[0].key].navigation;
  const closePairPages = useCallback(
    () => rootNavigation.dispatch(StackActions.popToTop()),
    [rootNavigation],
  );
  const pairRoute = findPerpPairRoute(state.routes);
  const pairParams = pairRoute?.params as { coin: string } | undefined;
  const { coin: modalCoin, initialPortfolioTab } = usePerpModalPair() ?? {};
  const isModalPairDue = isSimple && isTwoColumn && isOnRoot && !!modalCoin;
  useEffect(() => {
    if (!isModalPairDue) return;
    // Unlike navigate, a push does not bring the tab to the front, where it
    // would close the modal.
    rootNavigation.dispatch(
      StackActions.push(EModalPerpRoutes.MobilePerpSimpleMarket, {
        coin: modalCoin,
        initialPortfolioTab,
      }),
    );
  }, [initialPortfolioTab, isModalPairDue, modalCoin, rootNavigation]);
  const isPairUnderModal =
    topRoute.name === EModalPerpRoutes.MobilePerpSimpleMarket && !!modalCoin;
  const isOtherPairInModal =
    isSimple &&
    isTwoColumn &&
    isPairUnderModal &&
    modalCoin !== pairParams?.coin;
  useEffect(() => {
    if (!isOtherPairInModal) return;
    topNavigation.setParams({ coin: modalCoin, initialPortfolioTab });
  }, [initialPortfolioTab, isOtherPairInModal, modalCoin, topNavigation]);
  // A pair, or an order on its way, stays over the home in a window turned
  // upright. Only a pair that is in a modal as well goes: closing the modal
  // leads back to the home.
  const isPairLeftToModal = !isTwoColumn && isPairUnderModal;
  // The pages of the simple mode close with it, before the professional one
  // shows.
  const isPairToLeave = isPairLeftToModal || (mode === 'pro' && !!pairRoute);
  useLayoutEffect(() => {
    if (isPairToLeave) closePairPages();
  }, [closePairPages, isPairToLeave]);

  const isPairBesideList =
    isSimple && isTwoColumn && (Boolean(pairRoute) || isModalPairDue);
  const hasPage =
    !isSimple || isPairBesideList || (!isOnRoot && !isPairLeftToModal);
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
        closePage(closePairPages);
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
    (Boolean(pairRoute) && !isPairBesideList && !isPairLeftToModal);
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
  const isListCovered = hasPage && !isPairBesideList;

  return (
    <YStack flex={1} overflow="hidden">
      {isSimple ? (
        <Animated.View
          ref={listRef}
          collapsable={false}
          testID="perp-tab-list"
          style={[styles.list, listStyle]}
          pointerEvents={isClosing && !isPairBesideList ? 'none' : 'auto'}
          accessibilityElementsHidden={isListCovered}
        >
          <InPagePaneContext.Provider
            value={isTwoColumn ? 'primary' : undefined}
          >
            <SelectedMarketRowContext.Provider
              value={isPairBesideList ? pairParams?.coin : undefined}
            >
              <MarketListWidthContext.Provider
                value={isPairBesideList && !isClosing ? leftWidth : windowWidth}
              >
                {/* The tab's own navigation: the pages beside the home do not
                    take its focus. Gate iOS boot-recovery visibility when a
                    detail page covers this retained pane. */}
                <IOSBootRecoveryMainUIVisibilityProvider
                  visible={!isListCovered}
                >
                  <LentNavigation navigation={tabNavigation} route={tabRoute}>
                    <PagePerp />
                  </LentNavigation>
                </IOSBootRecoveryMainUIVisibilityProvider>
              </MarketListWidthContext.Provider>
            </SelectedMarketRowContext.Provider>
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
