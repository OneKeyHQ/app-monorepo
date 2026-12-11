import { StackActions } from '@react-navigation/native';

import type {
  NavigationAction,
  NavigationState,
} from '@react-navigation/native';

// What removes the Android confirm sheet's route once it has slid down, from the action that started it on its way
// out. Undefined when there is nothing left to remove.
export function getConfirmSheetLeaveAction({
  state,
  routeKey,
  action,
}: {
  // The sheet's navigator as it stands when the slide ends.
  state: Pick<NavigationState, 'key' | 'routes'> | undefined;
  routeKey: string;
  action: NavigationAction;
}): NavigationAction | undefined {
  // Already gone (a page opened below took the focus, and the stack dropped what was above it): going back now would
  // close whatever is on top instead, the page that took its place.
  if (!state?.routes.some((route) => route.key === routeKey)) {
    return undefined;
  }
  const isSingleBack =
    action.type === 'GO_BACK' ||
    (action.type === 'POP' &&
      ((action.payload as { count?: number } | undefined)?.count ?? 1) === 1);
  if (!isSingleBack) {
    return action;
  }
  // Going back names no route: replayed after the slide, it would take whichever route is on top by then. This sheet's
  // own route goes, wherever it stands.
  return { ...StackActions.pop(), source: routeKey, target: state.key };
}
