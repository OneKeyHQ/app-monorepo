import { createContext, useContext, useSyncExternalStore } from 'react';

import { Dimensions } from 'react-native';

import { subscribeToTransientWindowRotation } from '@onekeyhq/shared/src/utils/transientWindowRotation';

import type { ScaledSize } from 'react-native';

// The window a tab is laid out for. On iPad the tabs behind the one in front
// follow a resized window a little later (see useTabSceneWindows).
export const TabSceneWindowContext = createContext<ScaledSize | undefined>(
  undefined,
);

const getWindow = () => Dimensions.get('window');
// A window that stays the way a chart turned it is no longer a passing one once
// the chart lets go, and reports no change then.
const subscribeToWindow = (onChange: () => void) => {
  const subscription = Dimensions.addEventListener('change', onChange);
  const unsubscribe = subscribeToTransientWindowRotation(onChange);
  return () => {
    subscription.remove();
    unsubscribe();
  };
};
const subscribeToNothing = () => () => undefined;

// Renders only when the answer changes, not for every step of a resize.
export function useTabSceneWindowValue<T>(
  select: (window: ScaledSize) => T,
): T {
  const sceneWindow = useContext(TabSceneWindowContext);
  const value = useSyncExternalStore(
    sceneWindow ? subscribeToNothing : subscribeToWindow,
    () => select(getWindow()),
  );
  return sceneWindow ? select(sceneWindow) : value;
}

const selectWindow = (window: ScaledSize) => window;

// Use it instead of useWindowDimensions for the layout of a tab's page: it does
// not render a tab that keeps its size for now.
export function useTabSceneWindow(): ScaledSize {
  return useTabSceneWindowValue(selectWindow);
}
