// cspell:ignore Postback
import { z } from 'zod';

import { ANDROID_PACKAGE_NAME, APP_STORE_APP_ID } from '../../config/appConfig';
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

const privacyAuditedPlatforms = { ios: true, android: false };
const platformAppIds = { ios: APP_STORE_APP_ID, android: ANDROID_PACKAGE_NAME };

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

async function fetchConfig(): Promise<{ value: unknown; testMode: boolean }> {
  // A local file permits isolated SDK Test Events without publishing credentials
  // to the OneKey config service. Never use it in a release build.
  if (platformEnv.isDev && RNFS?.DocumentDirectoryPath) {
    const testPath = `${RNFS.DocumentDirectoryPath}/tiktok-attribution-test.json`;
    if (await RNFS.exists(testPath)) {
      const contents = await RNFS.readFile(testPath, 'utf8');
      return { value: JSON.parse(contents) as unknown, testMode: true };
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG_TIMEOUT_MS);
  try {
    const response = await fetch(CONFIG_URL, {
      signal: controller.signal,
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return { value: undefined, testMode: false };
    }
    const value: unknown = await response.json();
    return { value, testMode: false };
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

async function start() {
  if (
    !platformEnv.isNativeMainThread ||
    platformEnv.isNativeIOSMacCatalyst ||
    travelModeManager.isMaskingDataSync()
  ) {
    return;
  }
  // The shared RN bridge builds for Android too. Its native privacy patch must
  // be audited before initializing there; the first experiment is iOS-only.
  const platform = platformEnv.isNativeIOS ? 'ios' : 'android';
  if (!privacyAuditedPlatforms[platform]) {
    return;
  }
  const now = Date.now();
  const attempt = await readInstallAttempt();
  const freshInstall = isFreshInstallSync();
  if ((!attempt && !freshInstall) || (attempt && attempt.retryUntil <= now)) {
    return;
  }

  const { value, testMode } = await fetchConfig();
  const config = parseTikTokAttributionConfig({
    value,
    platform,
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
  if (travelModeManager.isMaskingDataSync() || config.expiresAt <= Date.now()) {
    return;
  }
  const result = await sdk.initialize({
    appId: platformAppIds[platform],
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

  if (!attempt && !travelModeManager.isMaskingDataSync()) {
    // Record the attempt before handing it to the SDK to avoid duplicates
    // across JS reloads or an ambiguous native response. SDK retries own the
    // persisted event; do not manually generate another event on retry.
    const marker: IInstallAttempt = {
      revision: config.revision,
      appIds: config.appIds,
      retryUntil: Math.min(config.expiresAt, now + RETRY_WINDOW_MS),
      testMode,
    };
    await appStorage.setItem(INSTALL_ATTEMPT_KEY, JSON.stringify(marker));
    if (
      travelModeManager.isMaskingDataSync() ||
      config.expiresAt <= Date.now()
    ) {
      return;
    }
    await sdk.trackEvent('InstallApp');
    log('Installation event accepted by SDK');
  }
  if (!travelModeManager.isMaskingDataSync()) {
    await sdk.flush();
    log('SDK flush requested');
  }
}

export function startTikTokInstallAttribution(): Promise<void> {
  if (!startTask) {
    startTask = start().catch(() => {
      // SDK errors can contain the runtime app credential or request payload.
      log('Installation attribution attempt failed', LogLevel.Warning);
    });
  }
  return startTask;
}
