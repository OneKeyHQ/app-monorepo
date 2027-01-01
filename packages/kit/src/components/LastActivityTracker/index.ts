import { useCallback, useEffect, useMemo, useRef } from 'react';

import { AppState } from 'react-native';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { useHandleAppStateActive } from '@onekeyhq/kit/src/hooks/useHandleAppStateActive';
import { useInterval } from '@onekeyhq/kit/src/hooks/useInterval';
import {
  usePasswordAtom,
  usePasswordPersistAtom,
  useSystemIdleLockSupport,
} from '@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock';
import { analytics } from '@onekeyhq/shared/src/analytics';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import LaunchOptionsManager from '@onekeyhq/shared/src/modules/LaunchOptionsManager';
import { startTikTokInstallAttribution } from '@onekeyhq/shared/src/modules/TikTokAttribution';
import { initPosthog } from '@onekeyhq/shared/src/modules3rdParty/posthog';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import {
  prefetchInstallInviteCode,
  reportInstallAttribution,
  retryAppleAdsInstallAttribution,
  retryPendingInstallAttribution,
} from './installAttribution';

const LAST_ACTIVITY_TRACKER_START_DELAY_MS = platformEnv.isWeb ? 3000 : 0;
const LAST_ACTIVITY_TRACKER_REFRESH_INTERVAL_MS = platformEnv.isWeb
  ? 6000
  : 5 * 1000;

function logInstallAttributionError() {
  console.warn('[InstallAttribution] Attribution report failed');
}

const LastActivityTracker = () => {
  const [{ enableSystemIdleLock, appLockDuration }] = usePasswordPersistAtom();
  const [{ unLock }] = usePasswordAtom();
  const [supportSystemIdle] = useSystemIdleLockSupport();
  const analyticsReadyRef = useRef(false);
  const retryAppleAdsRef = useRef<(() => void) | undefined>(undefined);

  useEffect(() => {
    let isCancelled = false;
    // Not behind the analytics bootstrap below: a fresh install's invite code
    // should already be stored when onboarding asks for it, and a failing
    // endpoint lookup must not hold it back. Keep it the first thing this
    // effect does — see the FIRST-LAUNCH CONTRACT in
    // `installInviteCodeCapture.ts`.
    void prefetchInstallInviteCode();
    void startTikTokInstallAttribution(() =>
      backgroundApiProxy.serviceApp.hasInstallAttributionResetSuppression(),
    );
    const timer = setTimeout(async () => {
      const instanceId =
        await backgroundApiProxy.serviceSetting.getInstanceId();
      const devSettings =
        await backgroundApiProxy.serviceDevSetting.getDevSetting();
      const utilityEndpointInfo =
        await backgroundApiProxy.serviceApp.getEndpointInfo({
          name: EServiceEndpointEnum.Utility,
        });
      analytics.init({
        instanceId,
        baseURL: utilityEndpointInfo.endpoint,
        enableAnalyticsInDev:
          devSettings.enabled && devSettings.settings?.enableAnalyticsRequest,
      });
      analyticsReadyRef.current = true;
      const appleAdsEndpoint =
        !isCancelled && platformEnv.isNativeIOSStore
          ? utilityEndpointInfo.endpoint
          : undefined;
      if (appleAdsEndpoint) {
        retryAppleAdsRef.current = () => {
          void retryAppleAdsInstallAttribution(
            appleAdsEndpoint,
            instanceId,
          ).catch(logInstallAttributionError);
        };
      } else if (!isCancelled && platformEnv.isNativeIOS) {
        defaultLogger.app.install.appleAdsAttribution({
          step: 'skip',
          reason: 'non_ios_store',
        });
      }
      void reportInstallAttribution(appleAdsEndpoint, instanceId).catch(
        logInstallAttributionError,
      );
      initPosthog({
        enableTestEndpoint:
          devSettings.enabled && devSettings.settings?.enableTestEndpoint,
      });
      void import('@onekeyhq/shared/src/modules3rdParty/sentry').then(
        ({ setUser: setSentryUser }) =>
          setSentryUser({
            id: instanceId,
            instanceId,
            platform: platformEnv.appPlatform || '',
            appChannel: platformEnv.appChannel || '',
          }),
      );
      const jsReadyTime = await LaunchOptionsManager.getJSReadyTime();
      if (jsReadyTime > 0) {
        LaunchOptionsManager.reportStartupTiming('jsReadyTime', () => {
          defaultLogger.app.page.jsReadyTime(jsReadyTime);
        });
      }
      const uiVisibleTime = await LaunchOptionsManager.getUIVisibleTime();
      if (uiVisibleTime > 0) {
        LaunchOptionsManager.reportStartupTiming('uiVisibleTime', () => {
          defaultLogger.app.page.uiVisibleTime(uiVisibleTime);
        });
      }
    }, LAST_ACTIVITY_TRACKER_START_DELAY_MS);
    defaultLogger.app.page.appStart();
    defaultLogger.app.page.jsVersion({
      appVersion: platformEnv.version ?? '',
      buildNumber: platformEnv.buildNumber ?? '',
      bundleVersion: platformEnv.bundleVersion ?? '',
      githubSHA: platformEnv.githubSHA ?? '',
    });
    return () => {
      isCancelled = true;
      retryAppleAdsRef.current = undefined;
      clearTimeout(timer);
    };
  }, []);

  const handleAppActiveForInstallAttribution = useCallback(() => {
    if (!analyticsReadyRef.current) {
      return;
    }
    if (platformEnv.isNativeIOSStore) {
      retryAppleAdsRef.current?.();
      return;
    }
    void retryPendingInstallAttribution().catch((error) => {
      defaultLogger.app.install.warnInstallAttribution(
        '[InstallAttribution] Pending attribution retry failed',
        error instanceof Error ? error.message : 'unknown_error',
      );
    });
  }, []);
  const desktopActiveHandlers = useMemo(
    () =>
      platformEnv.isDesktop
        ? { onActiveFromBlur: handleAppActiveForInstallAttribution }
        : undefined,
    [handleAppActiveForInstallAttribution],
  );
  useHandleAppStateActive(
    handleAppActiveForInstallAttribution,
    desktopActiveHandlers,
  );

  const refresh = useCallback(() => {
    if (AppState.currentState === 'active') {
      backgroundApiProxy.serviceSetting
        .refreshLastActivity()
        .catch(console.error);
    }
  }, []);
  const extHandleSystemIdle = useCallback(
    (state: 'idle' | 'locked' | 'active') => {
      if (state === 'idle' || state === 'locked') {
        void backgroundApiProxy.servicePassword.lockApp();
      }
    },
    [],
  );
  useInterval(refresh, LAST_ACTIVITY_TRACKER_REFRESH_INTERVAL_MS);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const timer = setTimeout(refresh, LAST_ACTIVITY_TRACKER_START_DELAY_MS);
    return () => clearTimeout(timer);
  }, [refresh]);

  // idle event trigger
  useEffect(() => {
    setTimeout(() => {
      if (supportSystemIdle && enableSystemIdleLock && unLock) {
        if (platformEnv.isExtension) {
          chrome.idle.setDetectionInterval(appLockDuration * 60);
          chrome.idle.onStateChanged.addListener(extHandleSystemIdle);
        }

        if (platformEnv.isDesktop) {
          globalThis?.desktopApi?.setSystemIdleTime(
            appLockDuration * 60,
            () => {
              void backgroundApiProxy.servicePassword.lockApp();
            },
          );
        }
      } else {
        if (platformEnv.isExtension) {
          chrome.idle.onStateChanged.removeListener(extHandleSystemIdle);
        }
        if (platformEnv.isDesktop) {
          globalThis?.desktopApi?.setSystemIdleTime(0); // set 0 to disable
        }
      }
    }, 0);
  }, [
    appLockDuration,
    enableSystemIdleLock,
    extHandleSystemIdle,
    supportSystemIdle,
    unLock,
  ]);
  return null;
};

export default LastActivityTracker;
