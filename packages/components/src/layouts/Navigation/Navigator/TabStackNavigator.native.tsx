import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { BottomTabsDrawerNative } from '@onekeyfe/react-native-bottom-tabs';
import { useIntl } from 'react-intl';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { EEnterWay } from '@onekeyhq/shared/src/logger/scopes/dex';
import {
  EMarketHomeEntrySource,
  markMarketHomeEntry,
} from '@onekeyhq/shared/src/logger/scopes/market/marketHomeEntry';
import {
  EPerpPageEnterSource,
  setPerpPageEnterSource,
} from '@onekeyhq/shared/src/logger/scopes/perp/perpPageSource';
import { isFoldableIPhone } from '@onekeyhq/shared/src/modules/DualScreenInfo/isFoldableIPhone';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ESwapSource } from '@onekeyhq/shared/types/swap/types';

import { EPageType } from '../../../hocs';
import { useSettingConfig } from '../../../hocs/Provider/hooks/useProviderValue';
import {
  ESplitViewType,
  useIsSplitView,
  useSplitMainView,
  useSplitViewType,
  useTheme,
  useThemeName,
} from '../../../hooks';
import { useSafeAreaInsets } from '../../../hooks/useLayout';
import { BottomTabBarVisibilityContext } from '../../Page/BottomTabBarVisibilityContext';
import { createNativeBottomTabNavigator } from '../BottomTabs';
import { ANDROID_TAB_BAR_STYLE } from '../BottomTabs/tabBarOverlay';
import {
  makeModalStackNavigatorOptions,
  makeTabScreenOptions,
} from '../GlobalScreenOptions';
import { createStackNavigator } from '../StackNavigator';

import { shouldApplyHorizontalSafeArea } from './ModalHorizontalSafeArea';
import {
  rootNavigationRef,
  tabletMainViewNavigationRef,
  willTabFocusTransition,
} from './NavigationContainer';

import type { ITabNavigatorProps, ITabSubStackNavigatorProps } from './types';

// An animated host lets the drawer's progress handler run as a worklet.
const AnimatedDrawerHost = Animated.createAnimatedComponent(
  BottomTabsDrawerNative,
);

const Stack = createStackNavigator();

const styles = StyleSheet.create({
  screen: { flex: 1 },
});

// iPhone Duo places the status bar, camera and vertical tab bar in a side strip
// and reports it as a horizontal safe area inset. Tab pages only handle
// top/bottom insets, so keep their content out of that strip here. Pad inside
// each screen: UIKit lays out the vertical bar against the navigation
// controller's edge, so padding around the navigator drags the bar out of the
// strip.
//
// Only foldable iPhones get the padding. A regular iPhone reports horizontal
// insets solely while the fullscreen chart holds the window in landscape, and
// the chart covers the tab pages there. JS still held those landscape insets
// for a layout pass after the window was back in portrait, so every mounted
// tab page was laid out 124pt narrower once on each exit (OK-67080).
function HorizontalSafeAreaTabScreen({ children }: { children: ReactNode }) {
  const { left, right } = useSafeAreaInsets();
  const style = useMemo(
    () => [styles.screen, { paddingLeft: left, paddingRight: right }],
    [left, right],
  );
  return <View style={style}>{children}</View>;
}

// React Navigation calls `screenLayout` as a plain function while looping over
// routes, so it must return an element instead of running hooks itself.
function renderHorizontalSafeAreaTabScreen({
  children,
}: {
  children: ReactElement;
}) {
  return <HorizontalSafeAreaTabScreen>{children}</HorizontalSafeAreaTabScreen>;
}

function BasicTabSubStackNavigator({
  config,
  pushedScreenPresentation = 'tab',
  applyHorizontalSafeArea = false,
  navigatorLayout,
}: ITabSubStackNavigatorProps) {
  const theme = useTheme();
  const intl = useIntl();

  if (!config || config.length === 0) {
    return null;
  }

  return (
    <Stack.Navigator
      layout={navigatorLayout}
      screenLayout={
        applyHorizontalSafeArea &&
        shouldApplyHorizontalSafeArea &&
        isFoldableIPhone()
          ? renderHorizontalSafeAreaTabScreen
          : undefined
      }
    >
      {config
        .filter(({ disable }) => !disable)
        .map(
          (
            { name, component, translationId, options, headerShown = true },
            index,
          ) => {
            if (index > 0 && pushedScreenPresentation === 'modal') {
              // Pages built for the modal stack expect its opaque header, not
              // the root tab's Liquid Glass bar that content extends under.
              // Their own title and options apply on top, as in the modal flow.
              // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
              const modalScreenOptions = (optionsInfo: {
                navigation: any;
                route: any;
              }) => ({
                freezeOnBlur: true,
                ...makeModalStackNavigatorOptions({
                  optionsInfo,
                  bgColor: theme.bgApp.val,
                  titleColor: theme.text.val,
                  pageType: EPageType.modal,
                }),
                title: translationId
                  ? intl.formatMessage({ id: translationId })
                  : '',
                ...(typeof options === 'function'
                  ? options(optionsInfo)
                  : options),
              });
              return (
                <Stack.Screen
                  key={name}
                  name={name}
                  component={component}
                  options={modalScreenOptions}
                />
              );
            }
            // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
            const screenOptions = (optionsInfo: {
              navigation: any;
              route: any;
            }) => ({
              freezeOnBlur: true,
              title: translationId
                ? intl.formatMessage({
                    id: translationId,
                  })
                : '',
              ...makeTabScreenOptions({
                navigation: optionsInfo.navigation,
                bgColor: theme.bgApp.val,
                titleColor: theme.text.val,
              }),
              headerShown,
              ...(typeof options === 'function'
                ? options(optionsInfo)
                : options),
            });
            return (
              <Stack.Screen
                key={name}
                name={name}
                component={component}
                options={screenOptions}
              />
            );
          },
        )}
    </Stack.Navigator>
  );
}

const TabSubStackNavigatorMemo = memo(BasicTabSubStackNavigator);

export const TabSubStackNavigator = TabSubStackNavigatorMemo;

const NativeTab = createNativeBottomTabNavigator();

const extraScreenOptions = {
  tabBarItemHidden: true,
};

const nativeTabScreenOptions = {
  // Keep root tab content mounted so native tab selection can display an
  // already-loaded scene without waiting for a JS unfreeze commit.
  // iOS also needs this to prevent react-freeze from suspending tab
  // content when a modal is on top. When frozen, Jotai/React state updates
  // (e.g. network switch) don't commit until the tab regains focus — but
  // the unfreeze path on iOS can fail to flush pending commits, leaving
  // the UI visually stale until a touch forces re-layout.
  freezeOnBlur: false,
  preventsDefault: false,
  lazy: true,
};

export function TabStackNavigator<RouteName extends string>({
  config,
  extraConfig,
  sideAccessory,
  drawer,
}: ITabNavigatorProps<RouteName>) {
  const intl = useIntl();
  const theme = useTheme();
  const { hapticFeedbackEnabled } = useSettingConfig();
  const isSplitMainView = useSplitMainView();
  // Subscribe to theme name so OS dark/light switch triggers re-render —
  // `theme.*.val` reads are non-reactive on native.
  const themeName = useThemeName();
  const [tabBarHidden, setTabBarHidden] = useState(false);

  // Listen for HideTabBar events to show/hide the tab bar
  useEffect(() => {
    const handler = (hidden: boolean) => {
      setTabBarHidden((prev) => (prev === hidden ? prev : hidden));
    };
    appEventBus.on(EAppEventBusNames.HideTabBar, handler);
    return () => {
      appEventBus.off(EAppEventBusNames.HideTabBar, handler);
    };
  }, []);

  // Handle tab press events for logging and event bus notifications
  const handleTabPress = useCallback(
    (routeName: string) => {
      if (routeName === ETabRoutes.Swap) {
        defaultLogger.swap.enterSwap.enterSwap({
          enterFrom: ESwapSource.TAB,
        });
      }
      if (routeName === ETabRoutes.Market) {
        // Pressing the already focused tab is not an entry; a marker left by it
        // would be consumed by the next return from a page above the home.
        if (
          willTabFocusTransition(
            routeName,
            isSplitMainView ? tabletMainViewNavigationRef : rootNavigationRef,
          )
        ) {
          markMarketHomeEntry(EMarketHomeEntrySource.TabBar);
        }
        appEventBus.emit(EAppEventBusNames.MarketHomePageEnter, {
          from: EEnterWay.HomeTab,
        });
      }
      if (
        (routeName === ETabRoutes.Perp ||
          routeName === ETabRoutes.WebviewPerpTrade) &&
        willTabFocusTransition(
          routeName,
          isSplitMainView ? tabletMainViewNavigationRef : rootNavigationRef,
        )
      ) {
        setPerpPageEnterSource(EPerpPageEnterSource.TabBar);
      }
    },
    [isSplitMainView],
  );

  const tabScreens = useMemo(() => {
    const screens = config
      .filter(({ disable }) => !disable)
      .filter(({ hideOnTabBar }) => !hideOnTabBar)
      .filter(({ hiddenIcon }) => !hiddenIcon)
      .map(
        ({
          name,
          children,
          nativeTabBarIcon,
          translationId,
          trackId,
          navigatorLayout,
        }) => {
          // eslint-disable-next-line react/no-unstable-nested-components
          const ScreenComponent = () => (
            <TabSubStackNavigator
              config={children}
              applyHorizontalSafeArea
              navigatorLayout={navigatorLayout}
            />
          );

          // eslint-disable-next-line react-perf/jsx-no-new-object-as-prop
          const options = {
            // Type assertion needed because our INativeTabBarIcon uses string for sfSymbol
            // while react-native-bottom-tabs expects SFSymbol type from sf-symbols-typescript
            tabBarIcon: nativeTabBarIcon as any,
            tabBarLabel: intl.formatMessage({ id: translationId }),
            tabBarButtonTestID: `bottom-tab-${name}`,
          };

          // eslint-disable-next-line react-perf/jsx-no-new-object-as-prop
          const listeners = {
            tabPress: () => {
              handleTabPress(name);
              if (trackId) {
                defaultLogger.app.page.tabBarClick(trackId);
              }
            },
          };

          return (
            <NativeTab.Screen
              key={name}
              name={name}
              options={options}
              listeners={listeners}
            >
              {ScreenComponent}
            </NativeTab.Screen>
          );
        },
      );

    // Add extra config screen if exists (but hidden from tab bar)
    if (extraConfig) {
      // eslint-disable-next-line react/no-unstable-nested-components
      const ExtraScreenComponent = () => (
        <TabSubStackNavigator
          config={extraConfig.children}
          applyHorizontalSafeArea
        />
      );

      screens.push(
        <NativeTab.Screen
          key={extraConfig.name}
          name={extraConfig.name}
          options={extraScreenOptions}
        >
          {ExtraScreenComponent}
        </NativeTab.Screen>,
      );
    }

    return screens;
  }, [config, extraConfig, intl, handleTabPress]);

  const splitViewType = useSplitViewType();
  const isLandscape = useIsSplitView();
  const hidden = useMemo(() => {
    switch (splitViewType) {
      case ESplitViewType.MAIN:
        return false;
      case ESplitViewType.SUB:
        // In landscape the main pane carries the side-rail tab bar, so the
        // sub pane has no tab bar. In portrait the main pane is collapsed
        // via display:none and the sub pane is the only visible surface — it
        // must honor the HideTabBar event the same way the single-pane
        // layout does, otherwise detail screens like MarketDetail can't hide
        // the bottom tab bar on iPad portrait.
        return isLandscape || tabBarHidden;
      default:
        return tabBarHidden;
    }
  }, [tabBarHidden, splitViewType, isLandscape]);
  const tabBarStyle = useMemo(
    () =>
      // On iOS 26+ omit backgroundColor so UITabBar renders the system
      // Liquid Glass material via configureWithDefaultBackground. Setting
      // appearance.backgroundColor in @onekeyfe/react-native-bottom-tabs would
      // overwrite the glass material with an opaque fill.
      platformEnv.isNativeIOS26Plus
        ? undefined
        : { backgroundColor: theme.bg.val },
    [theme.bg.val],
  );

  return (
    <BottomTabBarVisibilityContext.Provider value={!hidden}>
      <NativeTab.Navigator
        labeled
        hapticFeedbackEnabled={hapticFeedbackEnabled !== false}
        disablePageAnimations
        sidebarAdaptable={false}
        androidTabBarStyle={ANDROID_TAB_BAR_STYLE}
        tabBarHidden={hidden}
        tabBarActiveTintColor={theme.iconActive.val}
        tabBarInactiveTintColor={theme.iconSubdued.val}
        tabBarStyle={tabBarStyle}
        screenOptions={nativeTabScreenOptions}
        sideAccessoryIcon={sideAccessory?.icon}
        sideAccessoryLabel={sideAccessory?.label}
        onSideAccessoryPress={sideAccessory?.onPress}
        renderDrawerContent={drawer?.renderContent}
        drawerOpen={drawer?.open}
        drawerSwipeEnabled={drawer?.swipeEnabled}
        onDrawerOpenChange={drawer?.onOpenChange}
        onDrawerProgress={drawer?.onProgress}
        drawerHostComponent={
          drawer?.onProgress ? AnimatedDrawerHost : undefined
        }
        // Android's native night mode follows the system, not the app theme.
        drawerColorScheme={themeName === 'dark' ? 'dark' : 'light'}
      >
        {tabScreens}
      </NativeTab.Navigator>
    </BottomTabBarVisibilityContext.Provider>
  );
}
