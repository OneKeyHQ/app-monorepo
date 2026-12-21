import type { PropsWithChildren } from 'react';
import { memo, useMemo, useRef } from 'react';

import { View } from 'react-native';

import {
  NavigationContainer as NavigationContainerComponent,
  RouterEventProvider,
} from '@onekeyhq/components';
import { RootNavigator } from '@onekeyhq/kit/src/routes';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';

import { useRouterConfig } from '../../routes/config';

import { TabFreezeOnBlurContainer } from './TabFreezeOnBlurContainer';

type INavigationProps = PropsWithChildren<{
  seedColdStartOnboarding?: boolean;
}>;

const navigatorLayoutContainerStyle = { flex: 1 };

function BasicNavigation({
  children,
  seedColdStartOnboarding,
}: INavigationProps) {
  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('BasicNavigation render');
  }
  const { containerProps, routerConfig } = useRouterConfig(
    seedColdStartOnboarding,
  );
  const handleMainUILayout = useIOSBootRecoveryMainUILayout({
    source: 'NavigationContainer',
  });

  return useMemo(() => {
    if (process.env.NODE_ENV !== 'production') {
      debugLandingLog('BasicNavigation useMemo');
    }
    const navigatorContent = (
      <TabFreezeOnBlurContainer>
        <RootNavigator config={routerConfig} />
      </TabFreezeOnBlurContainer>
    );
    return (
      <NavigationContainerComponent {...containerProps}>
        {handleMainUILayout ? (
          <View
            style={navigatorLayoutContainerStyle}
            collapsable={false}
            onLayout={handleMainUILayout}
          >
            {navigatorContent}
          </View>
        ) : (
          navigatorContent
        )}
        {children}
      </NavigationContainerComponent>
    );
  }, [children, containerProps, handleMainUILayout, routerConfig]);
}

const MemoizedBasicNavigation = memo(BasicNavigation);

function NavigationWithEventProvider(props: INavigationProps) {
  const routerEventRef = useRef([]);
  return (
    <RouterEventProvider value={routerEventRef}>
      <MemoizedBasicNavigation {...props} />
    </RouterEventProvider>
  );
}

export const NavigationContainer = memo(NavigationWithEventProvider);
