// Inter fonts are not used — Tamagui uses the brand sans slot. The JS keys (e.g. "Inter_400Regular")
// also don't match the font's internal PostScript names (e.g. "Inter-Regular"), so the
// useFonts registration was ineffective anyway.
// import {
//   Inter_400Regular,
//   Inter_500Medium,
//   Inter_600SemiBold,
// } from '@expo-google-fonts/inter';
// import { useFonts } from 'expo-font';
import type { PropsWithChildren } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useIntl } from 'react-intl';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import {
  Button,
  SizableText,
  Splash,
  Toast,
  YStack,
} from '@onekeyhq/components';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import LazyLoad from '@onekeyhq/shared/src/lazyLoad';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { useIOSBootRecoveryMainUILayout } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import type { IBootRecoveryInteractiveOperationController } from '@onekeyhq/shared/src/modules/BootRecovery/useIOSBootRecoveryMainUILayout';
import { debugLandingLog } from '@onekeyhq/shared/src/performance/init';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import { useDebugComponentRemountLog } from '@onekeyhq/shared/src/utils/debug/debugUtils';

import backgroundApiProxy from '../background/instance/backgroundApiProxy';
import { GlobalJotaiReady } from '../components/GlobalJotaiReady';
import SupabaseAuthProvider from '../components/OneKeyAuth/supabase/SupabaseAuthProvider';
import { SystemLocaleTracker } from '../components/SystemLocaleTracker';

import { Container } from './Container';
import { ColdStartByNotification } from './Container/ColdStartByNotification';
import { NetworkReachabilityTracker } from './Container/NetworkReachabilityTracker';
import { KeyboardProvider } from './KeyboardProvider';
import { navigateModalFromBackground } from './navigateModalFromBackground';
import { SplashProvider } from './SplashProvider';
import { ThemeProvider } from './ThemeProvider';

if (platformEnv.isRuntimeBrowser) {
  // FIXME need reanimated update, see https://github.com/software-mansion/react-native-reanimated/issues/3355
  // @ts-ignore
  globalThis._frameTimestamp = null;
}

appGlobals.$Toast = Toast;

const KitProviderLazyContentBeforeLocale = LazyLoad(async () => {
  const { KitProviderLazyContentBeforeLocale: Component } =
    await import('./KitProviderLazyContent');
  return { default: Component };
}, 500);

const KitProviderLazyContentAfterLocale = LazyLoad(async () => {
  const { KitProviderLazyContentAfterLocale: Component } =
    await import('./KitProviderLazyContent');
  return { default: Component };
}, 300);

// Non-first-screen siblings are grouped into one lazy module to keep cold-start
// script count low. KitProviderLazyContent preserves the previous mount delays:
// PasswordVerify 500ms, StateActive 300ms, Hardware 500ms, WebView/SyncDapp
// 1500ms, and LastActivity 3000ms.
const flexStyle = { flex: 1 };

// Relay navigation events from the background thread to the main thread.
// In dual-thread mode, ServiceDApp.openModal emits an event because it has
// no access to the navigation ref. This listener performs the actual navigation.
function BackgroundNavigationRelay() {
  useEffect(() => {
    appEventBus.on(
      EAppEventBusNames.NavigateModalFromBackgroundThread,
      navigateModalFromBackground,
    );
    return () => {
      appEventBus.off(
        EAppEventBusNames.NavigateModalFromBackgroundThread,
        navigateModalFromBackground,
      );
    };
  }, []);
  return null;
}

function logKitProvider(message: string) {
  if (
    platformEnv.isNativeMainThread &&
    platformEnv.enableNativeBackgroundThread
  ) {
    defaultLogger.app.appUpdate.log(`[KitProvider] ${message}`);
  }
}

// Bounded lease durations derived from ServiceApp.resetAppInternal iOS stage
// contracts: 30s recoveryDrain + 3s liveActivityCleanup + 2x1s optional
// cleanups + 21x15s sequential local/DB/marker/restart stages = 350s;
// cancellation only acquires the reset lock, clears the marker, and restarts.
const APP_RESET_RESUME_OPERATION_MAX_DURATION_MS = 350_000;
const APP_RESET_CANCEL_OPERATION_MAX_DURATION_MS = 30_000;

export function AppResetStartupGate({ children }: PropsWithChildren) {
  const intl = useIntl();
  const [operationId, setOperationId] = useState<string | null>();
  const [status, setStatus] = useState<'idle' | 'working' | 'failed'>('idle');
  const [check, setCheck] = useState(0);
  const operationControllerRef =
    useRef<IBootRecoveryInteractiveOperationController | null>(null);
  const isInteractiveGateVisible = Boolean(operationId) || status === 'failed';
  const handleResetGateLayout = useIOSBootRecoveryMainUILayout({
    source: 'AppResetStartupGate',
    enabled: isInteractiveGateVisible,
    canReport: status !== 'working',
    operationControllerRef,
  });

  useEffect(() => {
    if (!platformEnv.isExtension) return;
    const clearStorage = () => {
      try {
        globalThis.localStorage.clear();
      } catch {
        console.error('window.localStorage.clear() error');
      }
      try {
        globalThis.sessionStorage.clear();
      } catch {
        console.error('window.sessionStorage.clear() error');
      }
    };
    appEventBus.on(EAppEventBusNames.ClearStorageOnExtension, clearStorage);
    return () => {
      appEventBus.off(EAppEventBusNames.ClearStorageOnExtension, clearStorage);
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    const readPending = async () => {
      const profile = await travelModeManager.getRuntimeProfile();
      return profile.kind === 'travel-mode'
        ? undefined
        : backgroundApiProxy.serviceApp.getInterruptedAppResetId();
    };
    void readPending().then(
      (id) => {
        if (mounted) setOperationId(id ?? null);
      },
      () => {
        if (mounted) setStatus('failed');
      },
    );
    return () => {
      mounted = false;
    };
  }, [check]);

  if (operationId === null) return children;
  if (!operationId && status !== 'failed') return null;

  const decide = async (continueReset: boolean) => {
    if (!operationId || status === 'working') return;
    const endOperation =
      operationControllerRef.current?.beginInteractiveOperation({
        maxDurationMs: continueReset
          ? APP_RESET_RESUME_OPERATION_MAX_DURATION_MS
          : APP_RESET_CANCEL_OPERATION_MAX_DURATION_MS,
      });
    setStatus('working');
    try {
      const restarting = continueReset
        ? await backgroundApiProxy.serviceApp.resumeInterruptedAppReset(
            operationId,
          )
        : await backgroundApiProxy.serviceApp.cancelInterruptedAppReset(
            operationId,
          );
      if (!restarting) {
        const pending =
          await backgroundApiProxy.serviceApp.getInterruptedAppResetId();
        setOperationId(pending ?? null);
        setStatus('idle');
      }
    } catch {
      setStatus('failed');
    } finally {
      endOperation?.();
    }
  };
  return (
    <Splash canDismissSplash>
      <YStack
        flex={1}
        justifyContent="center"
        alignItems="center"
        p="$6"
        gap="$4"
        onLayout={handleResetGateLayout}
      >
        <SizableText size="$headingLg">
          {intl.formatMessage({ id: ETranslations.settings_reset_app })}
        </SizableText>
        {status === 'failed' ? (
          <SizableText textAlign="center">
            {intl.formatMessage({ id: ETranslations.global_failed })}
          </SizableText>
        ) : null}
        {operationId ? (
          <>
            <SizableText textAlign="center">
              {intl.locale === 'zh-CN'
                ? '上次重置未完成。继续清理，或取消本次重置。已删除的数据无法恢复。'
                : 'The previous reset is incomplete. Continue or cancel it. Deleted data cannot be restored.'}
            </SizableText>
            <Button
              testID="interrupted-reset-continue"
              variant="destructive"
              disabled={status === 'working'}
              onPress={() => decide(true)}
            >
              {intl.formatMessage({ id: ETranslations.global_continue })}
            </Button>
            <Button
              testID="interrupted-reset-cancel"
              disabled={status === 'working'}
              onPress={() => decide(false)}
            >
              {intl.formatMessage({ id: ETranslations.global_cancel })}
            </Button>
          </>
        ) : (
          <Button
            testID="interrupted-reset-retry"
            onPress={() => {
              setStatus('idle');
              setCheck((value) => value + 1);
            }}
          >
            {intl.formatMessage({ id: ETranslations.global_retry })}
          </Button>
        )}
      </YStack>
    </Splash>
  );
}

export function KitProvider(props: any = {}) {
  const {
    UIApplicationLaunchOptionsRemoteNotificationKey: launchNotification,
    onekeyColdStartLocalNotification: localLaunchNotification,
  } = props;

  const hasLaunchNotification = useMemo(() => {
    ColdStartByNotification.launchNotification = launchNotification;
    ColdStartByNotification.localLaunchNotification = localLaunchNotification;
    return Boolean(launchNotification || localLaunchNotification);
  }, [launchNotification, localLaunchNotification]);

  if (process.env.NODE_ENV !== 'production') {
    debugLandingLog('KitProvider render');
  }
  logKitProvider('render');

  useDebugComponentRemountLog({ name: 'KitProvider' });

  // useFonts({
  //   Inter_400Regular,
  //   Inter_500Medium,
  //   Inter_600SemiBold,
  // });

  const content = (
    <SafeAreaProvider>
      <GlobalJotaiReady>
        <SupabaseAuthProvider>
          <KeyboardProvider>
            <GestureHandlerRootView style={flexStyle}>
              <ThemeProvider>
                <AppResetStartupGate>
                  <NetworkReachabilityTracker />
                  <SplashProvider hasLaunchNotification={hasLaunchNotification}>
                    <Container />
                  </SplashProvider>
                  <KitProviderLazyContentBeforeLocale />
                  <SystemLocaleTracker />
                  <KitProviderLazyContentAfterLocale />
                  <BackgroundNavigationRelay />
                </AppResetStartupGate>
              </ThemeProvider>
            </GestureHandlerRootView>
          </KeyboardProvider>
        </SupabaseAuthProvider>
      </GlobalJotaiReady>
    </SafeAreaProvider>
  );

  return content;
}
