import type { ReactElement } from 'react';
import { useCallback, useEffect, useMemo } from 'react';

import { StyleSheet, View } from 'react-native';
import { useThrottledCallback } from 'use-debounce';

import {
  isNativeTablet,
  useSafeAreaInsets,
} from '@onekeyhq/components/src/hooks';
import { Stack } from '@onekeyhq/components/src/primitives';
import type { IKeyOfIcons } from '@onekeyhq/components/src/primitives';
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
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ETabRoutes } from '@onekeyhq/shared/src/routes/tab';
import { ESwapSource } from '@onekeyhq/shared/types/swap/types';

import { switchTab } from '../../Navigator/NavigationContainer';

import { MobileTabItem } from './MobileTabItem';

import type { ITabNavigatorExtraConfig } from '../../Navigator/types';
import type {
  BottomTabBarProps,
  BottomTabNavigationOptions,
} from '@react-navigation/bottom-tabs';
import type { RouteProp } from '@react-navigation/native';
import type { LayoutChangeEvent } from 'react-native';

const tabBarRowStyle = {
  flexDirection: 'row' as const,
  justifyContent: 'space-around' as const,
};

export const WEB_MOBILE_BOTTOM_TAB_BAR_HEIGHT =
  '--mobile-bottom-tab-bar-height';

function updateWebTabBarHeight({ nativeEvent }: LayoutChangeEvent) {
  document.documentElement.style.setProperty(
    WEB_MOBILE_BOTTOM_TAB_BAR_HEIGHT,
    `${nativeEvent.layout.height}px`,
  );
}

export type IMobileBottomTabBarProps = BottomTabBarProps & {
  backgroundColor?: string;
  trackId?: string;
};

export default function MobileBottomTabBar({
  navigation,
  state,
  descriptors,
  extraConfig,
}: IMobileBottomTabBarProps & {
  webPageTabBar: ReactElement;
  bottomMenu: ReactElement;
  extraConfig?: ITabNavigatorExtraConfig<string>;
}) {
  const { routes } = state;
  const { bottom } = useSafeAreaInsets();
  const isTablet = isNativeTablet();

  useEffect(() => {
    if (platformEnv.isWeb) {
      return () => {
        document.documentElement.style.removeProperty(
          WEB_MOBILE_BOTTOM_TAB_BAR_HEIGHT,
        );
      };
    }
  }, []);

  const onTabPress = useCallback(
    (
      route: RouteProp<Record<string, object | undefined>, string>,
      isActive: boolean,
      options: BottomTabNavigationOptions,
    ) => {
      const event = navigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (isTablet) {
        appEventBus.emit(EAppEventBusNames.SwitchTabBar, {
          route: route.name as ETabRoutes,
        });
      }
      if (route.name === 'Swap') {
        defaultLogger.swap.enterSwap.enterSwap({
          enterFrom: ESwapSource.TAB,
        });
      }

      if (
        (route.name === ETabRoutes.Perp ||
          route.name === ETabRoutes.WebviewPerpTrade) &&
        !isActive
      ) {
        setPerpPageEnterSource(EPerpPageEnterSource.TabBar);
      }

      if (!isActive && !event.defaultPrevented) {
        switchTab(route.name as ETabRoutes);
        if (route.name === ETabRoutes.Market) {
          markMarketHomeEntry(EMarketHomeEntrySource.TabBar);
          appEventBus.emit(EAppEventBusNames.MarketHomePageEnter, {
            from: EEnterWay.HomeTab,
          });
        }
      }
      const trackId = (options as { trackId?: string })?.trackId;
      if (trackId) {
        defaultLogger.app.page.tabBarClick(trackId);
      }
    },
    [isTablet, navigation],
  );
  const onDebouncedTabPress = useThrottledCallback(onTabPress, 250);
  const handleRoutePress = platformEnv.isNativeAndroid
    ? onDebouncedTabPress
    : onTabPress;

  const tabs = useMemo(
    () =>
      routes.map((route, index) => {
        const isActive = index === state.index;
        const { options } = descriptors[route.key];

        if (
          route.name === extraConfig?.name ||
          (options as { hideOnTabBar?: boolean })?.hideOnTabBar
        ) {
          return null;
        }

        // Hide tab icon if hiddenIcon property is set to true
        if ((options as { hiddenIcon?: boolean })?.hiddenIcon) {
          return null;
        }

        // eslint-disable-next-line react-perf/jsx-no-new-function-as-prop
        const onPress = () => {
          // Check if custom tabbarOnPress exists, use it instead of default navigation
          const customPress = (options as { tabbarOnPress?: () => void })
            ?.tabbarOnPress;
          if (customPress) {
            customPress();
          } else {
            handleRoutePress(route, isActive, options);
          }
        };

        const renderItemContent = (
          renderActive: boolean,
          isOverlay: boolean,
        ) => (
          <MobileTabItem
            testID="Mobile-AppTabBar-TabItem-Icon"
            // @ts-expect-error
            icon={options?.tabBarIcon?.(renderActive) as IKeyOfIcons}
            label={options?.tabBarLabel as string}
            {...(isOverlay && { style: [StyleSheet.absoluteFill] })}
            selected={renderActive}
            {...(!(isActive === renderActive) && {
              opacity: 0,
            })}
          />
        );

        return (
          <Stack
            testID={route.name.toLowerCase()}
            flex={1}
            key={route.name}
            onPress={onPress}
          >
            {renderItemContent(false, false)}
            {renderItemContent(true, true)}
          </Stack>
        );
      }),
    [descriptors, extraConfig?.name, handleRoutePress, routes, state.index],
  );
  return (
    <Stack
      testID="Mobile-AppTabBar"
      borderTopWidth={StyleSheet.hairlineWidth}
      bg="$bgApp"
      borderTopColor="$borderSubdued"
      pb={bottom}
      onLayout={platformEnv.isWeb ? updateWebTabBarHeight : undefined}
    >
      <View style={tabBarRowStyle}>{tabs}</View>
    </Stack>
  );
}
