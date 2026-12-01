import fs from 'fs';
import path from 'path';

import { app, safeStorage } from 'electron';
import logger from 'electron-log/main';
import Store from 'electron-store';
import semver from 'semver';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  SECURE_STORAGE_PERMANENT_READ_ERROR_NAME,
  buildSecureStoragePermanentReadErrorMessage,
} from '@onekeyhq/shared/src/storage/secureStorage/types';
import { EDesktopStoreKeys } from '@onekeyhq/shared/types/desktop';
import type {
  IDesktopStoreFallbackUpdateBundleData,
  IDesktopStoreMap,
  IDesktopStoreNetworkThrottle,
  IDesktopStoreUpdateBundleData,
  IDesktopStoreUpdateSettings,
} from '@onekeyhq/shared/types/desktop';

import { assertSafeBundleVersion } from './bundlePaths';

// OneKey.json is frozen: do not add fields. Put new state in a dedicated store.
// Keep existing preferences, encrypted data, and instance metadata here.
// Native upgrades invalidate old bundles; disposable legacy state starts fresh.
// This module loads before app.ts redirects userData for desktop E2E runs, so
// isolated instances would otherwise share one store (and secure items).
const e2eUserDataDir =
  process.env.DESKTOP_E2E_MODE === 'true'
    ? process.env.DESKTOP_E2E_USER_DATA_DIR
    : undefined;
const store = new Store<IDesktopStoreMap>({
  name: 'OneKey',
  ...(e2eUserDataDir ? { cwd: e2eUserDataDir } : {}),
});
const updateStateStore = new Store<IDesktopStoreMap>({
  name: 'OneKey-update-state',
  clearInvalidConfig: true,
  cwd: path.dirname(store.path),
});
const runtimeStateStore = new Store<IDesktopStoreMap>({
  name: 'OneKey-runtime-state',
  clearInvalidConfig: true,
  cwd: path.dirname(store.path),
});

const storeByKey = {
  [EDesktopStoreKeys.WinBounds]: store,
  [EDesktopStoreKeys.UpdateSettings]: store,
  [EDesktopStoreKeys.DevTools]: store,
  [EDesktopStoreKeys.Theme]: store,
  [EDesktopStoreKeys.EncryptedData]: store,
  [EDesktopStoreKeys.Language]: store,
  [EDesktopStoreKeys.DisableKeyboardShortcuts]: store,
  [EDesktopStoreKeys.AppInstanceMetaBackup]: store,
  [EDesktopStoreKeys.NetworkThrottle]: store,
  [EDesktopStoreKeys.PerpsChartWindowBounds]: store,
  [EDesktopStoreKeys.ASCFile]: updateStateStore,
  [EDesktopStoreKeys.UpdateBuildNumber]: updateStateStore,
  [EDesktopStoreKeys.UpdateBundleData]: updateStateStore,
  [EDesktopStoreKeys.FallbackUpdateBundleData]: updateStateStore,
  [EDesktopStoreKeys.NativeVersion]: updateStateStore,
  [EDesktopStoreKeys.NativeBuildNumber]: updateStateStore,
  [EDesktopStoreKeys.GPUCrashCount]: runtimeStateStore,
  [EDesktopStoreKeys.LastGPUCrashTime]: runtimeStateStore,
  [EDesktopStoreKeys.ConsecutiveBootFailCount]: runtimeStateStore,
  [EDesktopStoreKeys.BootFailAppVersion]: runtimeStateStore,
} satisfies Record<EDesktopStoreKeys, Store<IDesktopStoreMap>>;

export const getStoreForKey = (key: keyof IDesktopStoreMap) => storeByKey[key];

export type ILocalStore = {
  getUpdateSettings(): IDesktopStoreUpdateSettings;
  setUpdateSettings(updateSettings: IDesktopStoreUpdateSettings): void;
  clear(): void;
};

export const instance = store;

export const getUpdateSettings = () =>
  store.get(EDesktopStoreKeys.UpdateSettings, {
    useTestFeedUrl: false,
  });

export const setUpdateSettings = (
  updateSettings: IDesktopStoreUpdateSettings,
): void => {
  store.set(EDesktopStoreKeys.UpdateSettings, updateSettings);
};

export const getDevTools = () => store.get(EDesktopStoreKeys.DevTools, false);

export const setDevTools = (devTools: boolean) => {
  store.set(EDesktopStoreKeys.DevTools, devTools);
};

const defaultNetworkThrottle: IDesktopStoreNetworkThrottle = {
  enabled: true,
  profile: 'slow4g',
};

export const getNetworkThrottle = (): IDesktopStoreNetworkThrottle =>
  store.get(EDesktopStoreKeys.NetworkThrottle, defaultNetworkThrottle);

export const setNetworkThrottle = (
  config: IDesktopStoreNetworkThrottle,
): void => {
  store.set(EDesktopStoreKeys.NetworkThrottle, config);
};

export const getDisableKeyboardShortcuts = () =>
  store.get(EDesktopStoreKeys.DisableKeyboardShortcuts, {
    disableAllShortcuts: false,
  });

export const setDisableKeyboardShortcuts = (config: {
  disableAllShortcuts?: boolean;
}) => {
  store.set(EDesktopStoreKeys.DisableKeyboardShortcuts, {
    ...getDisableKeyboardShortcuts(),
    ...config,
  });
};

export const getTheme = () => store.get(EDesktopStoreKeys.Theme, 'system');

export const setTheme = (theme: string) =>
  store.set(EDesktopStoreKeys.Theme, theme);

export const getLanguage = () =>
  store.get(EDesktopStoreKeys.Language, 'system');

export const setLanguage = (lang: string) =>
  store.set(EDesktopStoreKeys.Language, lang);

export const getWinBounds = (): Electron.Rectangle => {
  return store.get(EDesktopStoreKeys.WinBounds, {} as Electron.Rectangle);
};

export const setWinBounds = (bounds: Electron.Rectangle) => {
  store.set(EDesktopStoreKeys.WinBounds, bounds);
};

export const getPerpsChartWindowBounds = (): Electron.Rectangle | undefined =>
  store.get(EDesktopStoreKeys.PerpsChartWindowBounds);

export const setPerpsChartWindowBounds = (bounds: Electron.Rectangle) => {
  store.set(EDesktopStoreKeys.PerpsChartWindowBounds, bounds);
};

export const clearUpdateSettings = () => {
  store.delete(EDesktopStoreKeys.UpdateSettings);
};

// Failures must THROW, never collapse into the absent-value `undefined`:
// callers (e.g. the WalletConnect Pay durable-progress store) need to tell
// "no ciphertext stored" from "cannot read right now" — treating a decrypt
// failure (key rotation, Linux keyring change, copied config dir) as absent
// makes them destroy still-intact encrypted records. Only a genuinely
// missing value returns undefined.
export const getSecureItem = (key: string) => {
  const available = safeStorage.isEncryptionAvailable();
  if (!available) {
    logger.error('safeStorage is not available');
    throw new OneKeyLocalError('safeStorage is not available');
  }
  const item = store.get(EDesktopStoreKeys.EncryptedData, {});
  const value = item[key];
  if (value) {
    try {
      const result = safeStorage.decryptString(Buffer.from(value, 'hex'));
      return result;
    } catch (_e) {
      logger.error(`failed to decrypt ${key}`, _e);
      // encryption IS available (checked above) yet this value does not
      // decrypt: the blob was sealed with a different safeStorage key, which
      // no retry on this installation can fix. Label it permanent so
      // consumers of re-obtainable values (supabase sessions) may map it to
      // absent; the environmental !available failure above stays unlabeled
      // (transient).
      // The sentinel must ride in the MESSAGE: the DESKTOP_API_CALL IPC
      // boundary preserves only `message` (makeIpcSafeError in app.ts →
      // unwrapElectronIpcError rebuilds the error under its own name), and
      // the renderer-side adapter (secureStorage/index.desktop.ts) re-tags
      // `name` from it. The in-process `name` tag below is for main-side
      // consumers only. Assigned through the Error base type: OneKey errors
      // type `name` as their class-name enum.
      const decryptError = new OneKeyLocalError(
        buildSecureStoragePermanentReadErrorMessage(
          'failed to decrypt secure item',
        ),
      );
      (decryptError as Error).name = SECURE_STORAGE_PERMANENT_READ_ERROR_NAME;
      throw decryptError;
    }
  }
  return undefined;
};

// Same contract on the write side: a swallowed encrypt/persist failure lets
// callers believe the payload landed (WalletConnect Pay writes its plaintext
// index only after this succeeds — a silent failure here would leave an
// index whose missing ciphertext later reads as confirmed-absent).
export const setSecureItem = (key: string, value: string): void => {
  const available = safeStorage.isEncryptionAvailable();
  if (!available) {
    logger.error('safeStorage is not available');
    throw new OneKeyLocalError('safeStorage is not available');
  }
  try {
    const items = store.get(EDesktopStoreKeys.EncryptedData, {});
    items[key] = safeStorage.encryptString(value).toString('hex');
    store.set(EDesktopStoreKeys.EncryptedData, items);
  } catch (_e) {
    logger.error(`failed to encrypt ${key}`, _e);
    throw new OneKeyLocalError('failed to encrypt secure item');
  }
};

export const deleteSecureItem = (key: string) => {
  const items = store.get(EDesktopStoreKeys.EncryptedData, {});
  delete items[key];
  store.set(EDesktopStoreKeys.EncryptedData, items);
};

export const isSecureStorageAvailable = (): boolean => {
  const available = safeStorage.isEncryptionAvailable();
  if (!available) {
    return false;
  }
  // On Linux, check if we have a real secure backend (not basic_text)
  // basic_text means data is encrypted with a hardcoded password, which is not secure
  if (process.platform === 'linux') {
    const backend = safeStorage.getSelectedStorageBackend();
    if (backend === 'basic_text') {
      logger.warn(
        'safeStorage backend is basic_text, secure storage is not truly secure',
      );
      return false;
    }
  }
  return true;
};

export const setASCFile = (ascFile: string) => {
  updateStateStore.set(EDesktopStoreKeys.ASCFile, ascFile);
};

export const getASCFile = () =>
  updateStateStore.get(EDesktopStoreKeys.ASCFile, '');

export const clearASCFile = () => {
  updateStateStore.delete(EDesktopStoreKeys.ASCFile);
};

export const setUpdateBuildNumber = (buildNumber: string) => {
  updateStateStore.set(EDesktopStoreKeys.UpdateBuildNumber, buildNumber);
};

export const getUpdateBuildNumber = () =>
  updateStateStore.get(EDesktopStoreKeys.UpdateBuildNumber, '');

export const clearUpdateBuildNumber = () => {
  updateStateStore.delete(EDesktopStoreKeys.UpdateBuildNumber);
};

export const setUpdateBundleData = (
  updateBundleData: IDesktopStoreUpdateBundleData,
) => {
  assertSafeBundleVersion(updateBundleData.appVersion);
  assertSafeBundleVersion(updateBundleData.bundleVersion);
  updateStateStore.set(EDesktopStoreKeys.UpdateBundleData, updateBundleData);
};

export const getUpdateBundleData = () =>
  updateStateStore.get(
    EDesktopStoreKeys.UpdateBundleData,
    {} as IDesktopStoreUpdateBundleData,
  );

export const clearUpdateBundleData = () => {
  updateStateStore.delete(EDesktopStoreKeys.UpdateBundleData);
};

export const setFallbackUpdateBundleData = (
  fallbackUpdateBundleData: IDesktopStoreFallbackUpdateBundleData,
) => {
  for (const entry of fallbackUpdateBundleData) {
    assertSafeBundleVersion(entry.appVersion);
    assertSafeBundleVersion(entry.bundleVersion);
  }
  updateStateStore.set(
    EDesktopStoreKeys.FallbackUpdateBundleData,
    fallbackUpdateBundleData,
  );
};

export const getFallbackUpdateBundleData = () =>
  updateStateStore.get(
    EDesktopStoreKeys.FallbackUpdateBundleData,
    [] as IDesktopStoreFallbackUpdateBundleData,
  );

export const clearFallbackUpdateBundleData = () => {
  updateStateStore.delete(EDesktopStoreKeys.FallbackUpdateBundleData);
};

export const setNativeVersion = (nativeVersion: string) => {
  updateStateStore.set(EDesktopStoreKeys.NativeVersion, nativeVersion);
};

export const getNativeVersion = () =>
  updateStateStore.get(EDesktopStoreKeys.NativeVersion, '');

export const setNativeBuildNumber = (buildNumber: string) => {
  updateStateStore.set(EDesktopStoreKeys.NativeBuildNumber, buildNumber);
};

export const getNativeBuildNumber = () =>
  updateStateStore.get(EDesktopStoreKeys.NativeBuildNumber, '');

// ==================== GPU Crash Statistics ====================
// Functions for tracking GPU crash events
export const recordGPUCrash = () => {
  const crashes = runtimeStateStore.get(EDesktopStoreKeys.GPUCrashCount, 0);
  const newCount = crashes + 1;
  runtimeStateStore.set(EDesktopStoreKeys.GPUCrashCount, newCount);
  runtimeStateStore.set(EDesktopStoreKeys.LastGPUCrashTime, Date.now());
  logger.error(`GPU crash recorded. Total crashes: ${newCount}`);
};

export const getGPUCrashStats = () => ({
  count: runtimeStateStore.get(EDesktopStoreKeys.GPUCrashCount, 0),
  lastCrashTime: runtimeStateStore.get(EDesktopStoreKeys.LastGPUCrashTime, 0),
});

export const clearGPUCrashStats = () => {
  runtimeStateStore.delete(EDesktopStoreKeys.GPUCrashCount);
  runtimeStateStore.delete(EDesktopStoreKeys.LastGPUCrashTime);
  logger.info('GPU crash statistics cleared');
};

// ==================== Boot Recovery ====================
export const getConsecutiveBootFailCount = () =>
  runtimeStateStore.get(EDesktopStoreKeys.ConsecutiveBootFailCount, 0);

export const incrementConsecutiveBootFailCount = () => {
  const newCount = getConsecutiveBootFailCount() + 1;
  runtimeStateStore.set(EDesktopStoreKeys.ConsecutiveBootFailCount, newCount);
  return newCount;
};

export const resetConsecutiveBootFailCount = () =>
  runtimeStateStore.set(EDesktopStoreKeys.ConsecutiveBootFailCount, 0);

export const setConsecutiveBootFailCount = (count: number) =>
  runtimeStateStore.set(EDesktopStoreKeys.ConsecutiveBootFailCount, count);

export const getBootFailAppVersion = () =>
  runtimeStateStore.get(EDesktopStoreKeys.BootFailAppVersion, '');

export const setBootFailAppVersion = (version: string) =>
  runtimeStateStore.set(EDesktopStoreKeys.BootFailAppVersion, version);

// ==================== MMKV Persistent Store ====================
const mmkvAppSettingStore = new Store({ name: 'mmkv-onekey-app-setting' });
const mmkvDevSettingStore = new Store({ name: 'mmkv-onekey-app-dev-setting' });

export const clear = () => {
  store.clear();
  updateStateStore.clear();
  runtimeStateStore.clear();
  mmkvDevSettingStore.clear();
};

export const getDevSettingsEnabled = (): boolean => {
  const devSettingEnabled = mmkvDevSettingStore.get(
    'onekey_developer_mode_enabled',
  );
  if (typeof devSettingEnabled === 'boolean') {
    return devSettingEnabled;
  }
  return mmkvAppSettingStore.get('onekey_developer_mode_enabled') === true;
};

export const getSkipGPGVerification = (): boolean =>
  mmkvDevSettingStore.get('onekey_bundle_skip_gpg_verification') === true;

export const clearMmkvRecoveryKeys = () => {
  mmkvAppSettingStore.delete('onekey_pending_install_task');
  mmkvAppSettingStore.delete('onekey_whats_new_shown');
  mmkvAppSettingStore.delete('last_valid_server_time');
  mmkvAppSettingStore.delete('last_valid_local_time');
};

export const revokePendingSwitchForFailedBundle = (
  appVersion: string,
  bundleVersion: string,
): boolean => {
  try {
    const taskJson = mmkvAppSettingStore.get('onekey_pending_install_task');
    if (typeof taskJson !== 'string') return false;
    const task = JSON.parse(taskJson) as {
      status?: string;
      type?: string;
      action?: string;
      targetAppVersion?: string;
      targetBundleVersion?: string;
      payload?: { appVersion?: string; bundleVersion?: string };
    };
    if (
      task.status !== 'pending' ||
      task.type !== 'jsbundle-switch' ||
      task.action !== 'switch-bundle' ||
      task.targetAppVersion !== appVersion ||
      task.targetBundleVersion !== bundleVersion ||
      task.payload?.appVersion !== appVersion ||
      task.payload?.bundleVersion !== bundleVersion
    ) {
      return false;
    }
    mmkvAppSettingStore.delete('onekey_pending_install_task');
    return true;
  } catch {
    return false;
  }
};

export const recordFailedOtaBundle = (
  appVersion: string,
  bundleVersion: string,
) => {
  assertSafeBundleVersion(appVersion);
  assertSafeBundleVersion(bundleVersion);
  mmkvAppSettingStore.set(
    'onekey_failed_ota_bundle',
    JSON.stringify({ appVersion, bundleVersion }),
  );
};

/**
 * Checks MMKV for a pending bundle-switch task and applies it before JS bundle loads.
 * Only handles the happy path (status=pending, bundle exists, env matches).
 * All complex logic (retry, download, error handling) remains in JS layer.
 */
export const processPreLaunchPendingTask = (): boolean => {
  try {
    const taskJson = mmkvAppSettingStore.get('onekey_pending_install_task') as
      | string
      | undefined;
    if (!taskJson || typeof taskJson !== 'string') return false;

    const task = JSON.parse(taskJson);
    if (task.status !== 'pending') return false;
    if (task.action !== 'switch-bundle') return false;
    if (task.type !== 'jsbundle-switch') return false;

    const now = Date.now();
    if (typeof task.expiresAt !== 'number' || task.expiresAt <= now)
      return false;
    if (task.nextRetryAt && task.nextRetryAt > now) return false;

    // Verify scheduledEnv matches current state (including buildNumber)
    const currentAppVersion = app.getVersion();
    if (task.scheduledEnvAppVersion !== currentAppVersion) return false;

    const scheduledBuildNumber = task.scheduledEnvBuildNumber ?? '';
    const currentBuildNumber = process.env.BUILD_NUMBER ?? '';
    if (
      scheduledBuildNumber &&
      currentBuildNumber &&
      scheduledBuildNumber !== currentBuildNumber
    ) {
      logger.info(
        'processPreLaunchPendingTask: buildNumber changed from',
        scheduledBuildNumber,
        'to',
        currentBuildNumber,
        ', skipping stale task',
      );
      return false;
    }

    const currentBundleData = getUpdateBundleData();
    const currentBundleVersion =
      currentBundleData?.bundleVersion || process.env.BUNDLE_VERSION || '';
    if (task.scheduledEnvBundleVersion !== currentBundleVersion) return false;

    // Extract payload
    const { appVersion, bundleVersion, signature } = task.payload || {};
    if (!appVersion || !bundleVersion || !signature) return false;
    assertSafeBundleVersion(appVersion);
    assertSafeBundleVersion(bundleVersion);
    if (
      !semver.valid(appVersion) ||
      !semver.eq(appVersion, currentAppVersion)
    ) {
      logger.warn(
        'processPreLaunchPendingTask: payload appVersion mismatch, clearing pending task',
        appVersion,
        currentAppVersion,
      );
      mmkvAppSettingStore.delete('onekey_pending_install_task');
      return false;
    }

    // Verify bundle directory and entry file exist
    const bundleDirName = path.join(app.getPath('userData'), 'onekey-bundle');
    const extractDir = path.join(
      bundleDirName,
      `${appVersion}-${bundleVersion}`,
    );
    if (!fs.existsSync(extractDir)) return false;
    const indexHtmlPath = path.join(extractDir, 'build', 'index.html');
    if (!fs.existsSync(indexHtmlPath)) return false;

    // Apply: set new bundle data
    setUpdateBundleData({ appVersion, bundleVersion, signature });
    setNativeVersion(currentAppVersion);
    if (currentBuildNumber) {
      setNativeBuildNumber(currentBuildNumber);
    }

    // Update MMKV task status → applied_waiting_verify
    // Do NOT set runningStartedAt — a falsy value lets JS skip the
    // 10-minute grace period and verify alignment immediately on boot.
    task.status = 'applied_waiting_verify';
    delete task.runningStartedAt;
    mmkvAppSettingStore.set(
      'onekey_pending_install_task',
      JSON.stringify(task),
    );

    logger.info(
      'processPreLaunchPendingTask: switched to',
      appVersion,
      bundleVersion,
    );
    return true;
  } catch (e) {
    logger.error('processPreLaunchPendingTask failed:', e);
    return false;
  }
};
