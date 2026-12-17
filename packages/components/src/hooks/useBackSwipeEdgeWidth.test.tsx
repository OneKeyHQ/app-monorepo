/** @jest-environment jsdom */
// Navigation fixtures model a navigator's state without a live navigator.
/* oxlint-disable react-perf/jsx-no-new-object-as-prop, react/jsx-no-constructed-context-values */

import type { ReactNode } from 'react';

import {
  NavigationContext,
  NavigationRouteContext,
} from '@react-navigation/native';
import { act, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  BACK_SWIPE_EDGE_WIDTH,
  useBackSwipeEdgeWidth,
} from './useBackSwipeEdgeWidth';

import type { NavigationProp, ParamListBase } from '@react-navigation/native';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOS: true },
}));
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    NavigationContext: React.createContext(undefined),
    NavigationRouteContext: React.createContext(undefined),
  };
});

function createNavigator(routeKeys: string[], type = 'stack') {
  const listeners = new Set<() => void>();
  let state = { type, routes: routeKeys.map((key) => ({ key, name: key })) };
  const navigation = {
    getState: () => state,
    addListener: (_event: string, listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    navigation: navigation as unknown as NavigationProp<ParamListBase>,
    listenerCount: () => listeners.size,
    setRoutes: (keys: string[]) =>
      act(() => {
        state = { ...state, routes: keys.map((key) => ({ key, name: key })) };
        listeners.forEach((listener) => listener());
      }),
  };
}

function renderEdgeWidth(
  navigation: NavigationProp<ParamListBase> | undefined,
  routeKey?: string,
) {
  return renderHook(() => useBackSwipeEdgeWidth(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NavigationContext.Provider value={navigation}>
        <NavigationRouteContext.Provider
          value={routeKey ? { key: routeKey, name: routeKey } : undefined}
        >
          {children}
        </NavigationRouteContext.Provider>
      </NavigationContext.Provider>
    ),
  });
}

describe('useBackSwipeEdgeWidth', () => {
  beforeEach(() => {
    platformEnv.isNativeIOS = true;
  });

  it('leaves the edge on a screen pushed onto its stack', () => {
    const { navigation } = createNavigator(['home', 'detail']);

    expect(renderEdgeWidth(navigation, 'detail').result.current).toBe(
      BACK_SWIPE_EDGE_WIDTH,
    );
  });

  it('leaves nothing on the root of its stack, also below a pushed screen', () => {
    const { navigation } = createNavigator(['home', 'detail']);

    expect(renderEdgeWidth(navigation, 'home').result.current).toBe(0);
  });

  it('follows the screens below it as they come and go', () => {
    const stack = createNavigator(['detail']);
    const { result, unmount } = renderEdgeWidth(stack.navigation, 'detail');
    expect(result.current).toBe(0);

    stack.setRoutes(['home', 'detail']);
    expect(result.current).toBe(BACK_SWIPE_EDGE_WIDTH);

    stack.setRoutes(['detail']);
    expect(result.current).toBe(0);

    unmount();
    expect(stack.listenerCount()).toBe(0);
  });

  it('leaves nothing on a screen of another navigator, such as a tab', () => {
    const { navigation } = createNavigator(['wallet', 'perps'], 'tab');

    expect(renderEdgeWidth(navigation, 'perps').result.current).toBe(0);
  });

  it('leaves nothing outside a navigator, e.g. in an app-root overlay', () => {
    expect(renderEdgeWidth(undefined).result.current).toBe(0);
  });

  it('leaves nothing and does not subscribe off iOS', () => {
    platformEnv.isNativeIOS = false;
    const stack = createNavigator(['home', 'detail']);

    expect(renderEdgeWidth(stack.navigation, 'detail').result.current).toBe(0);
    expect(stack.listenerCount()).toBe(0);
  });
});
