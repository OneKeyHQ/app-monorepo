import { useCallback, useContext, useSyncExternalStore } from 'react';

import {
  NavigationContext,
  NavigationRouteContext,
} from '@react-navigation/native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

/**
 * How much of the logical start edge a surface that takes horizontal drags,
 * such as a chart, leaves to the iOS swipe-back.
 */
export const BACK_SWIPE_EDGE_WIDTH = 32;

const noopUnsubscribe = () => undefined;

/**
 * The start edge to leave to the iOS swipe-back of the screen this renders
 * in: `BACK_SWIPE_EDGE_WIDTH` while the screen has another one below it in its
 * stack, otherwise 0. Other platforms, screens outside a navigator (e.g. an
 * overlay at the app root) and stack roots get 0. A stack root reserves
 * nothing even when a parent modal can be dismissed: that is not a horizontal
 * swipe-back.
 */
export function useBackSwipeEdgeWidth() {
  const navigation = useContext(NavigationContext);
  const routeKey = useContext(NavigationRouteContext)?.key;
  const subscribe = useCallback(
    (onChange: () => void) =>
      platformEnv.isNativeIOS && navigation
        ? navigation.addListener('state', onChange)
        : noopUnsubscribe,
    [navigation],
  );
  const getHasPreviousScreen = useCallback(() => {
    if (!platformEnv.isNativeIOS || !navigation || !routeKey) {
      return false;
    }
    const state = navigation.getState();
    return (
      state?.type === 'stack' &&
      state.routes.findIndex((route) => route.key === routeKey) > 0
    );
  }, [navigation, routeKey]);
  const hasPreviousScreen = useSyncExternalStore(
    subscribe,
    getHasPreviousScreen,
    getHasPreviousScreen,
  );
  return hasPreviousScreen ? BACK_SWIPE_EDGE_WIDTH : 0;
}
