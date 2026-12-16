import { createContext, useContext, useSyncExternalStore } from 'react';

import { Dimensions } from 'react-native';

import type { ScaledSize } from 'react-native';

// The window a tab is laid out for. On iPad the tabs behind the one in front
// follow a resized window a little later (see useTabSceneWindows).
export const TabSceneWindowContext = createContext<ScaledSize | undefined>(
  undefined,
);

const getWindow = () => Dimensions.get('window');
const subscribeToWindow = (onChange: () => void) => {
  const subscription = Dimensions.addEventListener('change', onChange);
  return () => subscription.remove();
};
const subscribeToNothing = () => () => undefined;

// Use it instead of useWindowDimensions for the layout of a tab's page: it does
// not render a tab that keeps its size for now.
export function useTabSceneWindow(): ScaledSize {
  const sceneWindow = useContext(TabSceneWindowContext);
  const window = useSyncExternalStore(
    sceneWindow ? subscribeToNothing : subscribeToWindow,
    getWindow,
  );
  return sceneWindow ?? window;
}
