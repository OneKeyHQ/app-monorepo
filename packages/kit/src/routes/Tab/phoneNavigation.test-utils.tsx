import type { ComponentType, ReactNode } from 'react';
import { useEffect, useRef } from 'react';

import {
  BaseNavigationContainer,
  StackRouter,
  TabRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/core';
import { act } from '@testing-library/react';

import { ERootRoutes, type ETabRoutes } from '@onekeyhq/shared/src/routes';

import type { ParamListBase } from '@react-navigation/core';

type IBuilderProps = Parameters<typeof useNavigationBuilder>[1];
type ITestNavigator = {
  Navigator: ComponentType<{ children: ReactNode }>;
  Screen: ComponentType<
    | { name: string; component: ComponentType<any> }
    | { name: string; children: () => ReactNode }
  >;
};
type ITestRoute = { name: string; component?: ComponentType<any> };
type INavigator =
  typeof import('../../../../components/src/layouts/Navigation/Navigator/NavigationContainer');

function TestStack(props: IBuilderProps) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    StackRouter,
    props,
  );
  return (
    <NavigationContent>
      {state.routes.map((route) => (
        <div key={route.key}>{descriptors[route.key].render()}</div>
      ))}
    </NavigationContent>
  );
}

function TestTabs(props: IBuilderProps) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(
    TabRouter,
    props,
  );
  // Tabs mount on their first visit and stay mounted, as on a phone.
  const visited = useRef(new Set<string>());
  visited.current.add(state.routes[state.index].key);
  return (
    <NavigationContent>
      {state.routes.map((route) =>
        visited.current.has(route.key) ? (
          <div key={route.key}>{descriptors[route.key].render()}</div>
        ) : null,
      )}
    </NavigationContent>
  );
}

const Stack = createNavigatorFactory(TestStack)() as ITestNavigator;
const Tabs = createNavigatorFactory(TestTabs)() as ITestNavigator;
const EmptyPage = () => null;

export const phoneNavigationRef = createNavigationContainerRef<ParamListBase>();

/**
 * The phone's navigation: modals over the bottom tabs, a stack in every tab.
 * It runs React Navigation's own routers on the route lists it is given.
 */
export function createPhoneNavigation({
  tabs,
  modal,
}: {
  tabs: { name: ETabRoutes; routes: ITestRoute[] }[];
  modal: ComponentType<any>;
}) {
  const renderMain = () => (
    <Tabs.Navigator>
      {tabs.map(({ name, routes }) => (
        <Tabs.Screen key={name} name={name}>
          {() => (
            <Stack.Navigator>
              {routes.map((route) => (
                <Stack.Screen
                  key={route.name}
                  name={route.name}
                  component={route.component ?? EmptyPage}
                />
              ))}
            </Stack.Navigator>
          )}
        </Tabs.Screen>
      ))}
    </Tabs.Navigator>
  );
  return function PhoneNavigation() {
    return (
      <BaseNavigationContainer ref={phoneNavigationRef}>
        <Stack.Navigator>
          <Stack.Screen name={ERootRoutes.Main}>{renderMain}</Stack.Screen>
          <Stack.Screen name={ERootRoutes.Modal} component={modal} />
        </Stack.Navigator>
      </BaseNavigationContainer>
    );
  };
}

/**
 * `@onekeyhq/components` for a test on this navigation. The functions that
 * switch tabs and close overlays are the real ones.
 */
export function mockPhoneComponents() {
  const navigator = () => {
    const actual = jest.requireActual<
      typeof import('../../../../components/src/layouts/Navigation/Navigator/NavigationContainer')
    >(
      '../../../../components/src/layouts/Navigation/Navigator/NavigationContainer',
    );
    Object.assign(actual.rootNavigationRef, { current: phoneNavigationRef });
    return actual;
  };
  return {
    s: (value: number) => value,
    Toast: { error: jest.fn(), success: jest.fn() },
    Page: {
      Header: {
        usePageHeaderReloadOptions: () => ({
          reload: (options: unknown) => options,
        }),
      },
    },
    rootNavigationRef: { current: phoneNavigationRef },
    switchTab: (...args: Parameters<INavigator['switchTab']>) =>
      navigator().switchTab(...args),
    switchTabAsync: (...args: Parameters<INavigator['switchTabAsync']>) =>
      navigator().switchTabAsync(...args),
    resetAboveMainRoute: () => navigator().resetAboveMainRoute(),
    closeAllTooltips: jest.fn(),
    getIsInPageTwoColumn: () => false,
    isNativeTablet: jest.fn(() => false),
    useIsModalPage: () => true,
    useMedia: () => ({ gtLg: false }),
    useBackHandler: jest.fn(),
    useOnRouterChange: (callback: (state: unknown) => void) =>
      useEffect(() => {
        const update = () => callback(phoneNavigationRef.getRootState());
        update();
        return phoneNavigationRef.addListener('state', update);
        // The app registers the first callback only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []),
  };
}

/** What the user sees: the overlay, if any, and the pages of the shown tab. */
export function getShownPages() {
  const root = phoneNavigationRef.getRootState();
  const top = root.routes[root.index];
  const main = root.routes.find((route) => route.name === ERootRoutes.Main);
  const tab = main?.state?.routes[main.state.index ?? 0];
  return {
    overlay: top.name === ERootRoutes.Main ? undefined : top.name,
    tab: tab?.name,
    pages: tab?.state?.routes.map((route) => route.name),
  };
}

export function openOverlay() {
  act(() => phoneNavigationRef.navigate(ERootRoutes.Modal));
}

/** The user's own tap on the bottom bar. */
export function tapBottomBar(tab: ETabRoutes) {
  act(() =>
    phoneNavigationRef.navigate(ERootRoutes.Main, {
      screen: tab,
    }),
  );
}
