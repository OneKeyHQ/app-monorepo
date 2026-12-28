import { createContext, useSyncExternalStore } from 'react';

import { CommonActions } from '@react-navigation/routers';

import {
  getIsInPageTwoColumn,
  resetAboveMainRoute,
  rootNavigationRef,
  switchTabAsync,
} from '@onekeyhq/components';
import type { IStackNavigationOptions } from '@onekeyhq/components';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';
import type { IModalPerpParamList } from '@onekeyhq/shared/src/routes/perp';
import { EModalPerpRoutes } from '@onekeyhq/shared/src/routes/perp';

type ISimpleMarketParams =
  IModalPerpParamList[EModalPerpRoutes.MobilePerpSimpleMarket];

// The simple mode's pages for one pair: what the market is like, then an order.
const PAIR_ROUTES = new Set<string>([
  EModalPerpRoutes.MobilePerpSimpleMarket,
  EModalPerpRoutes.MobilePerpSimpleOrder,
]);

export function findPerpPairRoute<T extends { name: string }>(routes: T[]) {
  return routes.findLast(({ name }) => PAIR_ROUTES.has(name));
}

// For the simple mode's pair page in the Perps tab. In a modal there is none.
export const PerpSimplePairContext = createContext<
  { isBesideList: boolean; close: () => void } | undefined
>(undefined);

// Beside the list a pair comes in and goes out with its column, and its close
// button is the only way out (see useScreensSlide).
// Read whenever the stack renders, so it follows the window at that moment.
export function getPerpPairScreenOptions(): IStackNavigationOptions {
  return getIsInPageTwoColumn()
    ? { animation: 'none', gestureEnabled: false, headerBackVisible: false }
    : {};
}

type IRouteNode = {
  name: string;
  params?: object;
  state?: { key?: string; index?: number; routes: IRouteNode[] };
};

function getRootRoutes(): IRouteNode[] {
  return rootNavigationRef.current?.getRootState()?.routes ?? [];
}

function getTabs() {
  return getRootRoutes().find(({ name }) => name === ERootRoutes.Main)?.state;
}

function getIsPerpTabInFront() {
  const tabs = getTabs();
  return tabs?.routes[tabs.index ?? 0]?.name === ETabRoutes.Perp;
}

function getModalPages() {
  return getRootRoutes()
    .filter(({ name }) => name === ERootRoutes.Modal)
    .flatMap(({ state }) => state?.routes ?? [])
    .flatMap(({ state }) => state?.routes ?? []);
}

function getModalPair(): ISimpleMarketParams | undefined {
  if (!getIsPerpTabInFront()) return undefined;
  const modalPages = getModalPages();
  const getParams = (route?: IRouteNode) =>
    route?.params as ISimpleMarketParams | undefined;
  const pair = getParams(findPerpPairRoute(modalPages));
  // An order knows its coin only, not the tab its pair was opened on.
  const market = getParams(
    modalPages.findLast(
      ({ name }) => name === EModalPerpRoutes.MobilePerpSimpleMarket,
    ),
  );
  return market?.coin === pair?.coin ? market : pair;
}

function subscribeToRootState(onChange: () => void) {
  return (
    rootNavigationRef.current?.addListener('state', onChange) ??
    (() => undefined)
  );
}

// The pair in a modal over the Perps tab. Pairs open in a modal in portrait, and
// the modal stays when the window is turned on its side.
export function usePerpModalPair() {
  return useSyncExternalStore(subscribeToRootState, getModalPair);
}

// True under a modal or a pushed page as well: on an iPad the tab still shows
// around them, which useIsFocused does not tell.
export function useIsPerpTabInFront() {
  return useSyncExternalStore(subscribeToRootState, getIsPerpTabInFront);
}

// On a phone a pair opens over the tab the user is on, so that closing it leaves
// them there. Perps is in use then as with its own tab in front: whatever waits
// for that tab has to count the pair as well.
export function getIsPerpPairOverOtherTab() {
  return !getIsPerpTabInFront() && !!findPerpPairRoute(getModalPages());
}

export function useIsPerpPairOverOtherTab() {
  return useSyncExternalStore(subscribeToRootState, getIsPerpPairOverOtherTab);
}

// The live data of a pair runs in the home of the Perps tab, which opens lazily
// and is not preloaded on every device.
export function mountPerpTab() {
  const tabs = getTabs();
  const perpTab = tabs?.routes.find(({ name }) => name === ETabRoutes.Perp);
  if (!tabs?.key || !perpTab || perpTab.state) return;
  // Without params, and to the tabs only (see the preload in TabNavigator).
  rootNavigationRef.current?.dispatch({
    ...CommonActions.preload(ETabRoutes.Perp),
    target: tabs.key,
  });
}

// Whoever leaves the simple mode in a pair goes on in the Perps tab, unless they
// tap another tab while the pair closes.
export function exitPerpPairModal(popStack: () => void) {
  if (getIsPerpPairOverOtherTab()) {
    const tabIndex = getTabs()?.index;
    void switchTabAsync(ETabRoutes.Perp, {
      shouldContinue: () => getTabs()?.index === tabIndex,
    });
  } else {
    popStack();
  }
}

// False in the professional mode of a tablet while another tab is in front: the
// chart then stays as it is, without live prices, and catches up on return.
export const PerpTabInFrontContext = createContext(true);

// Shows a pair beside the simple mode's list, in place of the one there and of
// any page opened over it. The Perps tab has to be in front: a modal closes
// itself first.
export function openPerpPairBesideList(params: ISimpleMarketParams) {
  rootNavigationRef.current?.navigate(ERootRoutes.Main, {
    screen: ETabRoutes.Perp,
    params: {
      screen: EModalPerpRoutes.MobilePerpSimpleMarket,
      params,
      initial: false,
      pop: true,
    },
  });
}

// For a modal that ends with a pair, such as the token selector.
export function openPerpPairFromModal(
  modal: {
    popStack: () => void;
    replace: (
      route: EModalPerpRoutes.MobilePerpSimpleMarket,
      params: ISimpleMarketParams,
    ) => void;
  },
  params: ISimpleMarketParams,
) {
  if (getIsInPageTwoColumn()) {
    modal.popStack();
    // The modal may have opened over another one.
    resetAboveMainRoute();
    openPerpPairBesideList(params);
  } else {
    modal.replace(EModalPerpRoutes.MobilePerpSimpleMarket, params);
  }
}
