/* eslint-disable @typescript-eslint/naming-convention */
import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import BottomTabs from '@onekeyfe/react-native-bottom-tabs';
import {
  CommonActions,
  NavigationMetaContext,
  type ParamListBase,
  type Route,
  StackActions,
  type TabNavigationState,
} from '@react-navigation/native';
import { StyleSheet, View } from 'react-native';
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  useSafeAreaFrame,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { TabSceneWindowContext } from '../../../hooks/useTabSceneWindow';
import { Spinner, Stack } from '../../../primitives';
import { BottomTabBarVerticalContext } from '../../Page/BottomTabBarVisibilityContext';

import { TabSceneContext } from './TabSceneContext';
import { useTabSceneWindows } from './useTabSceneWindows';

import type {
  NativeBottomTabDescriptorMap,
  NativeBottomTabNavigationConfig,
  NativeBottomTabNavigationHelpers,
} from './types';
import type { TabBarPlacement } from '@onekeyfe/react-native-bottom-tabs';

type Props = NativeBottomTabNavigationConfig & {
  state: TabNavigationState<ParamListBase>;
  navigation: NativeBottomTabNavigationHelpers;
  descriptors: NativeBottomTabDescriptorMap;
};

// Native stacks pop to their root on every press of the focused tab unless they
// sit in native tabs. Here a single press does nothing and a double press is
// resolved in `onTabDoublePress`.
const NATIVE_TABS_NAVIGATION_META = { type: 'native-tabs' };

const styles = StyleSheet.create({
  scene: {
    flex: 1,
  },
  hiddenTabBarScene: {
    width: '100%',
    height: '100%',
  },
  activationSignal: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});

function SceneLoadingView() {
  return (
    <Stack
      position="absolute"
      top={0}
      right={0}
      bottom={0}
      left={0}
      alignItems="center"
      justifyContent="center"
      backgroundColor="$bgApp"
      pointerEvents="none"
    >
      <Spinner size="large" />
    </Stack>
  );
}

function SceneWithActivationPlaceholder({
  routeKey,
  routeName,
  focused,
  preloaded,
  activated,
  onActivated,
  children,
}: {
  routeKey: string;
  routeName: string;
  focused: boolean;
  preloaded: boolean;
  activated: boolean;
  onActivated: (routeKey: string) => void;
  children: ReactNode;
}) {
  const sceneInfo = useMemo(
    () => ({ tabName: routeName, preloaded }),
    [routeName, preloaded],
  );
  const handleLayout = useCallback(() => {
    defaultLogger.app.perf.tabPreloadStage({
      stage: 'sceneRevealed',
      tab: routeName,
      aheadOfFocus: !focused,
    });
    onActivated(routeKey);
  }, [focused, onActivated, routeKey, routeName]);

  return (
    <View style={styles.scene}>
      <TabSceneContext.Provider value={sceneInfo}>
        {children}
      </TabSceneContext.Provider>
      {/* A preloaded scene is laid out while still blurred, so let every
          scene that has not been activated yet raise the signal. Gating this
          on `focused` kept each preloaded tab behind SceneLoadingView until
          its first tap, which hid the whole benefit of preloading. */}
      {!activated ? (
        <View
          collapsable={false}
          pointerEvents="none"
          style={styles.activationSignal}
          onLayout={handleLayout}
        />
      ) : null}
      {activated ? null : <SceneLoadingView />}
    </View>
  );
}

// iPad only. A tab that still waits for its turn (see useTabSceneWindows) keeps
// what it rendered last, with the safe area of that window: the same elements
// again, which React skips.
function HeldScene({
  isHeld,
  children,
}: {
  isHeld: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  const latest = { children, insets, frame };
  const sceneRef = useRef(latest);
  if (!isHeld) sceneRef.current = latest;
  const scene = sceneRef.current;
  return (
    <SafeAreaFrameContext.Provider value={scene.frame}>
      <SafeAreaInsetsContext.Provider value={scene.insets}>
        {scene.children}
      </SafeAreaInsetsContext.Provider>
    </SafeAreaFrameContext.Provider>
  );
}

export function NativeBottomTabView({
  state,
  navigation,
  descriptors,
  tabBar,
  tabBarHidden,
  sideAccessoryIcon,
  onTabBarPlacementChange,
  ...rest
}: Props) {
  const [isVerticalTabBar, setIsVerticalTabBar] = useState(false);
  const handleTabBarPlacementChange = useCallback(
    (placement: TabBarPlacement) => {
      setIsVerticalTabBar(placement !== 'bottom');
      onTabBarPlacementChange?.(placement);
    },
    [onTabBarPlacementChange],
  );
  const focusedKey = state.routes[state.index]?.key;
  const [activatedRouteKeys, setActivatedRouteKeys] = useState<string[]>(() =>
    focusedKey ? [focusedKey] : [],
  );
  const routeKeys = useMemo(
    () => state.routes.map((route) => route.key),
    [state.routes],
  );
  const { getSceneWindow, getSceneSize, isSceneLate } = useTabSceneWindows({
    routeKeys,
    focusedKey,
  });
  const handleSceneActivated = useCallback((focusedRouteKey: string) => {
    setActivatedRouteKeys((current) =>
      current.includes(focusedRouteKey)
        ? current
        : [...current, focusedRouteKey],
    );
  }, []);
  const renderScene = useCallback(
    ({ route }: { route: Route<string> }) => {
      const sceneWindow = getSceneWindow(route.key);
      const scene = (
        <SceneWithActivationPlaceholder
          routeKey={route.key}
          routeName={route.name}
          focused={focusedKey === route.key}
          preloaded={Boolean(state.preloadedRouteKeys?.includes(route.key))}
          activated={activatedRouteKeys.includes(route.key)}
          onActivated={handleSceneActivated}
        >
          <NavigationMetaContext.Provider value={NATIVE_TABS_NAVIGATION_META}>
            <TabSceneWindowContext.Provider value={sceneWindow}>
              {descriptors[route.key]?.render()}
            </TabSceneWindowContext.Provider>
          </NavigationMetaContext.Provider>
        </SceneWithActivationPlaceholder>
      );
      return platformEnv.isNativeIOSPad ? (
        <HeldScene isHeld={isSceneLate(route.key)}>{scene}</HeldScene>
      ) : (
        scene
      );
    },
    [
      activatedRouteKeys,
      descriptors,
      focusedKey,
      getSceneWindow,
      handleSceneActivated,
      isSceneLate,
      state.preloadedRouteKeys,
    ],
  );
  const renderLazyPlaceholder = useCallback(() => <SceneLoadingView />, []);
  const getActiveTintColor = useCallback(
    ({ route }: { route: Route<string> }) =>
      descriptors[route.key]?.options.tabBarActiveTintColor,
    [descriptors],
  );
  const getLabelText = useCallback(
    ({ route }: { route: Route<string> }) => {
      const options = descriptors[route.key]?.options;

      if (options?.tabBarLabel !== undefined) {
        return options.tabBarLabel;
      }
      if (options?.title !== undefined) {
        return options.title;
      }
      return route.name;
    },
    [descriptors],
  );
  const getBadge = useCallback(
    ({ route }: { route: Route<string> }) =>
      descriptors[route.key]?.options.tabBarBadge,
    [descriptors],
  );
  const getBadgeBackgroundColor = useCallback(
    ({ route }: { route: Route<string> }) =>
      descriptors[route.key]?.options.tabBarBadgeBackgroundColor,
    [descriptors],
  );
  const getBadgeTextColor = useCallback(
    ({ route }: { route: Route<string> }) =>
      descriptors[route.key]?.options.tabBarBadgeTextColor,
    [descriptors],
  );
  const getHidden = useCallback(
    ({ route }: { route: Route<string> }) => {
      const options = descriptors[route.key]?.options;
      return options?.tabBarItemHidden === true;
    },
    [descriptors],
  );
  const getTestID = useCallback(
    ({ route }: { route: Route<string> }) =>
      descriptors[route.key]?.options.tabBarButtonTestID,
    [descriptors],
  );
  const getRole = useCallback(
    ({ route }: { route: Route<string> }) =>
      descriptors[route.key]?.options.role,
    [descriptors],
  );
  const tabBarCallback = useCallback(
    () => (tabBar ? tabBar({ state, descriptors, navigation }) : undefined),
    [tabBar, state, descriptors, navigation],
  );
  const getIcon = useCallback(
    ({ route, focused }: { route: Route<string>; focused: boolean }) => {
      const options = descriptors[route.key]?.options;

      if (options?.tabBarIcon) {
        const { tabBarIcon } = options;
        return tabBarIcon({ focused });
      }

      return null;
    },
    [descriptors],
  );
  const getLazy = useCallback(
    ({ route }: { route: Route<string> }) => {
      // Preloaded routes bypass lazy — treat as already loaded
      if (state.preloadedRouteKeys?.includes(route.key)) {
        return false;
      }
      return descriptors[route.key]?.options.lazy ?? true;
    },
    [descriptors, state.preloadedRouteKeys],
  );
  const getFreezeOnBlur = useCallback(
    ({ route }: { route: Route<string> }) => {
      // Don't freeze preloaded routes so they can complete their first render
      if (state.preloadedRouteKeys?.includes(route.key)) return false;
      return descriptors[route.key]?.options.freezeOnBlur;
    },
    [descriptors, state.preloadedRouteKeys],
  );
  const getSceneStyle = useCallback(
    ({ route }: { route: Route<string> }) => [
      descriptors[route.key]?.options.sceneStyle,
      // Hidden-tab scenes follow the native holder through bar changes and
      // rotation without waiting for JS to receive its new dimensions.
      tabBarHidden ? styles.hiddenTabBarScene : undefined,
      // On iPad the tab in front takes the size of a resized window together
      // with its new layout, not once the native side reports it, and the tabs
      // behind it wait for their turn.
      tabBarHidden && route.key === focusedKey
        ? undefined
        : getSceneSize(route.key),
    ],
    [descriptors, focusedKey, getSceneSize, tabBarHidden],
  );
  const onTabDoublePress = useCallback(
    (index: number, didScrollToTop?: boolean) => {
      const route = state.routes[index];
      if (!route) {
        return;
      }

      navigation.emit({
        type: 'tabDoublePress',
        target: route.key,
      });

      // The native side already scrolled the visible page when it was not at
      // the top, so only a page sitting at the top leaves for the tab root.
      // Native builds without the flag report nothing and must not pop.
      const stackState = route.state;
      if (
        didScrollToTop === false &&
        stackState?.key &&
        (stackState.index ?? 0) > 0
      ) {
        navigation.dispatch({
          ...StackActions.popToTop(),
          target: stackState.key,
        });
      }
    },
    [state.routes, navigation],
  );
  const getPreventsDefault = useCallback(
    ({ route }: { route: Route<string> }) =>
      descriptors[route.key]?.options.preventsDefault,
    [descriptors],
  );
  const onIndexChange = useCallback(
    (index: number) => {
      const focused = index === state.index;
      const route = state.routes[index];
      if (!route) {
        return;
      }

      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });

      const accepted =
        focused ||
        (!event.defaultPrevented &&
          !descriptors[route.key]?.options.preventsDefault);

      if (!accepted) {
        return false;
      }

      if (!focused) {
        navigation.dispatch({
          ...CommonActions.navigate(route),
          target: state.key,
        });
      }

      return true;
    },
    [state.index, state.routes, state.key, navigation, descriptors],
  );

  return (
    <BottomTabBarVerticalContext.Provider value={isVerticalTabBar}>
      <BottomTabs
        {...rest}
        sideAccessoryIcon={sideAccessoryIcon}
        tabBarHidden={tabBarHidden}
        navigationState={state}
        renderScene={renderScene}
        renderLazyPlaceholder={renderLazyPlaceholder}
        getActiveTintColor={getActiveTintColor}
        getLabelText={getLabelText}
        getBadge={getBadge}
        getBadgeBackgroundColor={getBadgeBackgroundColor}
        getBadgeTextColor={getBadgeTextColor}
        getHidden={getHidden}
        getTestID={getTestID}
        getRole={getRole}
        tabBar={tabBar ? tabBarCallback : undefined}
        getIcon={getIcon}
        getLazy={getLazy}
        getFreezeOnBlur={getFreezeOnBlur}
        getSceneStyle={getSceneStyle}
        onTabDoublePress={onTabDoublePress}
        getPreventsDefault={getPreventsDefault}
        onIndexChange={onIndexChange}
        onTabBarPlacementChange={handleTabBarPlacementChange}
      />
    </BottomTabBarVerticalContext.Provider>
  );
}
