// cspell:ignore Postback
import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';
import { TurboModuleRegistry } from 'react-native';
import { z } from 'zod';

import { APP_STORE_APP_ID } from '../../config/appConfig';
import { OneKeyLocalError } from '../../errors';
import {
  LogLevel,
  NativeLogger,
} from '../../modules3rdParty/react-native-file-logger';
import RNFS from '../../modules3rdParty/react-native-fs';
import platformEnv from '../../platformEnv';
import appStorage from '../../storage/appStorage';
import { travelModeManager } from '../../travelMode';
import { isFreshInstallSync } from '../../utils/freshInstallDetector';

import { parseTikTokAttributionConfig } from './config';

const CONFIG_URL = 'https://config.onekeycn.com/tiktok-attribution.json';
const CONFIG_TIMEOUT_MS = 5000;
const RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
const INSTALL_ATTEMPT_KEY = 'onekey-tiktok-install-attempt-v1';

const installAttemptSchema = z.object({
  revision: z.number().int().nonnegative(),
  appIds: z.array(z.string()),
  retryUntil: z.number(),
  testMode: z.boolean(),
});
type IInstallAttempt = z.infer<typeof installAttemptSchema>;

let startTask: Promise<void> | undefined;

function log(message: string, level: number = LogLevel.Info) {
  try {
    NativeLogger.write(level, `[TikTokAttribution] ${message}`);
  } catch {
    // Attribution must never affect application startup.
  }
}

async function readConfigFile(path: string): Promise<unknown> {
  if (!RNFS || !(await RNFS.exists(path))) return undefined;
  return JSON.parse(await RNFS.readFile(path, 'utf8')) as unknown;
}

async function fetchConfig(): Promise<unknown> {
  if (platformEnv.isDev) {
    return readConfigFile(
      `${RNFS?.DocumentDirectoryPath}/tiktok-attribution-test.json`,
    );
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG_TIMEOUT_MS);
  try {
    const response = await fetch(CONFIG_URL, {
      signal: controller.signal,
      credentials: 'omit',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    // Only an absent override selects the bundled defaults. A kill switch,
    // bad response or network error must never reactivate a disabled SDK.
    if (response.status === 404) {
      const ios = await readConfigFile(
        `${RNFS?.MainBundlePath}/tiktok-attribution.json`,
      );
      return {
        version: 1,
        enabled: true,
        revision: 0,
        measurementMode: 'nonTrackingInstall',
        expiresAt: Date.now() + RETRY_WINDOW_MS,
        ios,
      };
    }
    return response.ok ? await response.json() : undefined;
  } finally {
    clearTimeout(timeout);
  }
}

async function readInstallAttempt(): Promise<IInstallAttempt | undefined> {
  const raw = await appStorage.getItem(INSTALL_ATTEMPT_KEY);
  if (!raw) {
    return undefined;
  }
  const result = installAttemptSchema.safeParse(JSON.parse(raw) as unknown);
  // A corrupt marker must not allow the install event to be emitted twice.
  if (!result.success) {
    throw new OneKeyLocalError('Invalid install attempt marker');
  }
  return result.data;
}

type ICheckResetSuppression = () => Promise<boolean>;

async function start(hasResetSuppression: ICheckResetSuppression) {
  if (
    !platformEnv.isNativeMainThread ||
    !platformEnv.isNativeIOS ||
    platformEnv.isNativeIOSMacCatalyst ||
    platformEnv.isE2E ||
    (!platformEnv.isDev && !platformEnv.isNativeIOSStore) ||
    travelModeManager.isMaskingDataSync()
  ) {
    return;
  }
  const now = Date.now();
  const attempt = await readInstallAttempt();
  const freshInstall = isFreshInstallSync();
  if ((!attempt && !freshInstall) || (attempt && attempt.retryUntil <= now)) {
    return;
  }

  if (
    !TurboModuleRegistry.get('TiktokBusinessReactNativeSdk') ||
    (await hasResetSuppression())
  ) {
    return;
  }
  const testMode = Boolean(platformEnv.isDev);
  if (
    !testMode &&
    (await ReactNativeDeviceUtils.getInstallerPackageNameAsync()) !== 'appStore'
  ) {
    return;
  }
  const value = await fetchConfig();
  const config = parseTikTokAttributionConfig({
    value,
    platform: 'ios',
    now: Date.now(),
  });
  if (!config || travelModeManager.isMaskingDataSync()) {
    log('Configuration unavailable or disabled');
    return;
  }

  // The upstream SDK persists a queue. Only resume that queue using the same
  // original account list and configuration; do not replay it to new accounts.
  if (
    attempt &&
    (attempt.revision !== config.revision ||
      attempt.testMode !== testMode ||
      attempt.appIds.join(',') !== config.appIds.join(','))
  ) {
    log('Configuration changed; skipping previously submitted installation');
    return;
  }

  // Lazy import keeps the native module inaccessible to web, desktop and older
  // OTA shells. It is reached only for an eligible native installation.
  const { default: sdk } =
    await import('@tiktok-for-business/react-native-sdk');
  const retryUntil = Math.min(
    config.expiresAt,
    attempt?.retryUntil ?? now + RETRY_WINDOW_MS,
  );
  // Reset can start in the background runtime during any native or network await.
  const canSubmit = async () =>
    !(await hasResetSuppression()) &&
    !travelModeManager.isMaskingDataSync() &&
    Date.now() < retryUntil;
  if (!(await canSubmit())) {
    return;
  }
  const result = await sdk.initialize({
    appId: APP_STORE_APP_ID,
    accessToken: config.sdkAccessToken,
    tiktokAppId: config.appIds,
    disableAutoTrack: true,
    disableInstallTrack: true,
    disableLaunchTrack: true,
    disableRetentionTrack: true,
    disablePayTrack: true,
    disableEnhancedDataPostbackTrack: true,
    debug: { enabled: testMode, logLevel: 'none' },
    ios: { disableSKAdNetworkSupport: true },
  });
  if (!result.success) {
    log('SDK initialization failed', LogLevel.Warning);
    return;
  }

  if (!attempt) {
    if (!(await canSubmit())) {
      return;
    }
    // Record the attempt before handing it to the SDK to avoid duplicates
    // across JS reloads or an ambiguous native response. SDK retries own the
    // persisted event; do not manually generate another event on retry.
    const marker: IInstallAttempt = {
      revision: config.revision,
      appIds: config.appIds,
      retryUntil,
      testMode,
    };
    await appStorage.setItem(INSTALL_ATTEMPT_KEY, JSON.stringify(marker));
    if (!(await canSubmit())) {
      return;
    }
    await sdk.trackEvent('InstallApp');
    log('Installation event accepted by SDK');
  }
  if (await canSubmit()) {
    await sdk.flush();
    log('SDK flush requested');
  }
}

export function startTikTokInstallAttribution(
  hasResetSuppression: ICheckResetSuppression,
): Promise<void> {
  if (!startTask) {
    startTask = start(hasResetSuppression).catch(() => {
      // SDK errors can contain the runtime app credential or request payload.
      log('Installation attribution attempt failed', LogLevel.Warning);
    });
  }
  return startTask;
}
