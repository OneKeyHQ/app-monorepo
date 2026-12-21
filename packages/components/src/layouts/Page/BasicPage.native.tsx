import { useCallback, useContext, useMemo, useSyncExternalStore } from 'react';

import { NavigationContext } from '@react-navigation/native';
import { StatusBar } from 'react-native';

import { useThemeName } from '@onekeyhq/components/src/shared/tamagui';
import BootRecovery from '@onekeyhq/shared/src/modules/BootRecovery';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useIsModalPage } from '../../hocs';
import { Stack, YStack } from '../../primitives';

import { useIsIpadModalPage } from './hooks';
import {
  iPadModalPageContext,
  useIPadModalPageSizeChange,
} from './iPadModalPageContext';
import { PageOverlayOwner } from './PageOverlayOwner';

import type { IBasicPageProps } from './type';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';

type INavigation = NavigationProp<ParamListBase>;

const getServerFocusSnapshot = () => false;
const noopUnsubscribe = () => undefined;

function useIOSBootRecoveryPageFocus(
  navigation: INavigation | undefined,
  enabled: boolean,
): boolean {
  const canSubscribe =
    enabled &&
    Boolean(navigation) &&
    typeof navigation?.isFocused === 'function' &&
    typeof navigation?.addListener === 'function';

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!canSubscribe || !navigation) {
        return noopUnsubscribe;
      }
      const unsubscribeFocus = navigation.addListener('focus', onStoreChange);
      const unsubscribeBlur = navigation.addListener('blur', onStoreChange);
      return () => {
        unsubscribeFocus();
        unsubscribeBlur();
      };
    },
    [canSubscribe, navigation],
  );

  const getSnapshot = useCallback(
    () =>
      canSubscribe && navigation ? Boolean(navigation.isFocused()) : false,
    [canSubscribe, navigation],
  );

  return useSyncExternalStore(subscribe, getSnapshot, getServerFocusSnapshot);
}

/**
 * Renders a status bar with the appropriate style based on the current theme and whether the page is a modal.
 *
 * Uses a light content style for dark themes or modal pages, and a dark content style otherwise.
 */
function PageStatusBar() {
  const isModalPage = useIsModalPage();
  const themeName: 'light' | 'dark' = useThemeName();

  if (themeName === 'dark') {
    return <StatusBar animated barStyle="light-content" />;
  }

  if (isModalPage) {
    return <StatusBar animated barStyle="light-content" />;
  }
  return <StatusBar animated barStyle="dark-content" />;
}

// Native pages render their content immediately. The Android lazy-load overlay
// (a spinner that deferred children) predates native page transitions and now
// only flashed during the slide-in; iOS already rendered directly.
export function BasicPage({
  children,
  testID,
  backgroundColor,
}: IBasicPageProps) {
  const { layout, onPageLayout } = useIPadModalPageSizeChange();
  const isIpadModalPage = useIsIpadModalPage();
  const navigation = useContext(NavigationContext) as INavigation | undefined;
  const isIOSBootRecoveryAvailable =
    platformEnv.isNativeIOS === true &&
    BootRecovery.isIOSLifecycleCoordinatorAvailable();
  const isBootRecoveryPageFocused = useIOSBootRecoveryPageFocus(
    navigation,
    isIOSBootRecoveryAvailable,
  );
  const handleBootRecoveryLayout = useIOSBootRecoveryMainUILayout({
    source: 'BasicPage',
    enabled: isIOSBootRecoveryAvailable && Boolean(navigation),
    canReport: isBootRecoveryPageFocused,
  });

  const content = useMemo(() => {
    return (
      <Stack
        backgroundColor={backgroundColor ?? '$bgApp'}
        flex={1}
        testID={testID}
        collapsable={handleBootRecoveryLayout ? false : undefined}
        onLayout={handleBootRecoveryLayout}
      >
        {platformEnv.isNativeIOS ? <PageStatusBar /> : undefined}
        <PageOverlayOwner>{children}</PageOverlayOwner>
      </Stack>
    );
  }, [backgroundColor, children, handleBootRecoveryLayout, testID]);
  return isIpadModalPage ? (
    <YStack flex={1} onLayout={onPageLayout}>
      <iPadModalPageContext.Provider value={layout}>
        {content}
      </iPadModalPageContext.Provider>
    </YStack>
  ) : (
    content
  );
}
