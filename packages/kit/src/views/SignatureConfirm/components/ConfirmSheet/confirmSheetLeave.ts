import { StackActions } from '@react-navigation/native';

import type {
  NavigationAction,
  NavigationState,
} from '@react-navigation/native';

// One step back, which names no route: whichever route is on top goes.
export function isSingleBackAction(action: NavigationAction) {
  return (
    action.type === 'GO_BACK' ||
    (action.type === 'POP' &&
      ((action.payload as { count?: number } | undefined)?.count ?? 1) === 1)
  );
}

// What removes the Android confirm sheet's route once it has slid down, from the action that started it on its way
// out. Undefined when there is nothing left to remove.
export function getConfirmSheetLeaveAction({
  state,
  routeKey,
  action,
  laterBacks = 0,
}: {
  // The sheet's navigator as it stands when the slide ends.
  state: Pick<NavigationState, 'key' | 'routes'> | undefined;
  routeKey: string;
  action: NavigationAction;
  // Steps back that came while the sheet slid down, held until it has gone.
  laterBacks?: number;
}): NavigationAction | undefined {
  // Already gone (a page opened below took the focus, and the stack dropped what was above it): going back now would
  // close whatever is on top instead, the page that took its place.
  if (!state?.routes.some((route) => route.key === routeKey)) {
    return undefined;
  }
  if (!isSingleBackAction(action)) {
    return action;
  }
  // A step back that came while the sheet slid down was for the page under it: a request that, once sent, closes the
  // page it was opened from and then itself (speeding up from a transaction's details). With the sheet on top they
  // leave in one change, as they do where nothing holds the first step back.
  const isOnTop = state.routes[state.routes.length - 1]?.key === routeKey;
  if (laterBacks > 0 && isOnTop) {
    return StackActions.pop(1 + laterBacks);
  }
  // Going back names no route: replayed after the slide, it would take whichever route is on top by then. This sheet's
  // own route goes, wherever it stands.
  return { ...StackActions.pop(), source: routeKey, target: state.key };
}
