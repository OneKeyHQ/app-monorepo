import { useCallback, useEffect, useState } from 'react';

import { useWindowDimensions } from 'react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type { ScaledSize } from 'react-native';

// What the tab in front needs to settle in a resized window.
const FRONT_TAB_SETTLE_MS = 500;
// Leaves room for a touch between two of the tabs behind it.
const NEXT_TAB_MS = 100;

type ITabSceneWindowsState = {
  window: ScaledSize;
  // Tabs that are still laid out for an earlier window.
  late: Record<string, ScaledSize>;
  isFrontSettled: boolean;
};

// iPad only. Every opened tab stays mounted, so turning the device used to lay
// all of them out again at once, with the one in front waiting for the others.
// The tabs behind it now keep their size until it has settled, and follow one
// by one. A tab that comes to the front follows at once.
export function useTabSceneWindows({
  routeKeys,
  focusedKey,
}: {
  routeKeys: string[];
  focusedKey: string | undefined;
}) {
  const window = useWindowDimensions();
  const [state, setState] = useState<ITabSceneWindowsState>({
    window,
    late: {},
    isFrontSettled: true,
  });
  let { late } = state;

  const isResized = state.window !== window;
  if (isResized || (focusedKey && late[focusedKey])) {
    late = {};
    for (const key of routeKeys) {
      const laidOut = state.late[key] ?? state.window;
      const isLate =
        laidOut.width !== window.width || laidOut.height !== window.height;
      if (platformEnv.isNativeIOSPad && key !== focusedKey && isLate) {
        late[key] = laidOut;
      }
    }
    setState({
      window,
      late,
      isFrontSettled: state.isFrontSettled && !isResized,
    });
  }

  const nextKey = Object.keys(late)[0];
  const { isFrontSettled } = state;
  useEffect(() => {
    if (!nextKey) return;
    const timer = setTimeout(
      () =>
        setState((current) => {
          const { [nextKey]: _, ...rest } = current.late;
          return { ...current, late: rest, isFrontSettled: true };
        }),
      isFrontSettled ? NEXT_TAB_MS : FRONT_TAB_SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [isFrontSettled, nextKey, window]);

  const getSceneWindow = useCallback(
    (key: string): ScaledSize | undefined =>
      platformEnv.isNativeIOSPad ? (late[key] ?? window) : undefined,
    [late, window],
  );
  const getSceneSize = useCallback(
    (key: string) => {
      const sceneWindow = getSceneWindow(key);
      return sceneWindow
        ? { width: sceneWindow.width, height: sceneWindow.height }
        : undefined;
    },
    [getSceneWindow],
  );
  const isSceneLate = useCallback((key: string) => key in late, [late]);
  return { getSceneWindow, getSceneSize, isSceneLate };
}
