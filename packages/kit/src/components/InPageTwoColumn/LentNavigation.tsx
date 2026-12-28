import { useMemo } from 'react';
import type { ReactNode } from 'react';

import {
  NavigationContext,
  NavigationRouteContext,
} from '@react-navigation/native';

import type {
  NavigationProp,
  ParamListBase,
  RouteProp,
} from '@react-navigation/native';

// For a page that a tab's layout draws outside the tab's screens. It is in
// focus and navigates as the screen whose navigation it gets, but the header
// options it sets must not reach that screen.
export function LentNavigation({
  navigation,
  route,
  children,
}: {
  navigation: NavigationProp<ParamListBase>;
  route: RouteProp<ParamListBase>;
  children: ReactNode;
}) {
  const lentNavigation = useMemo(
    () =>
      new Proxy(navigation, {
        get: (target, key, receiver) =>
          key === 'setOptions'
            ? () => {}
            : (Reflect.get(target, key, receiver) as unknown),
      }),
    [navigation],
  );
  return (
    <NavigationContext.Provider value={lentNavigation}>
      <NavigationRouteContext.Provider value={route}>
        {children}
      </NavigationRouteContext.Provider>
    </NavigationContext.Provider>
  );
}
