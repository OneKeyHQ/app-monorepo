import fs from 'fs';
import path from 'path';

import { app, safeStorage } from 'electron';
import logger from 'electron-log/main';
import Store from 'electron-store';
import semver from 'semver';

import { PLACEHOLDER_SIGNATURE } from '@onekeyhq/shared/src/appUpdate/type';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  SECURE_STORAGE_PERMANENT_READ_ERROR_NAME,
  buildSecureStoragePermanentReadErrorMessage,
} from '@onekeyhq/shared/src/storage/secureStorage/types';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';
import { EDesktopStoreKeys } from '@onekeyhq/shared/types/desktop';
import type {
  IDesktopBootAttempt,
  IDesktopFailedOtaBundles,
  IDesktopStoreFallbackUpdateBundleData,
  IDesktopStoreMap,
  IDesktopStoreNetworkThrottle,
  IDesktopStoreUpdateBundleData,
} from '@onekeyhq/shared/types/desktop';

import { DESKTOP_BOOT_FAIL_THRESHOLD } from './bootFailRecovery';
import {
  assertSafeBundleVersion,
  getBundleCacheRoot,
  parseOtaBundleData,
  resolveBundleExtractDir,
} from './bundlePaths';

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
  [EDesktopStoreKeys.DevTools]: store,
  [EDesktopStoreKeys.Theme]: store,
  [EDesktopStoreKeys.EncryptedData]: store,
  [EDesktopStoreKeys.Language]: store,
  [EDesktopStoreKeys.DisableKeyboardShortcuts]: store,
  [EDesktopStoreKeys.AppInstanceMetaBackup]: store,
  [EDesktopStoreKeys.NetworkThrottle]: store,
  [EDesktopStoreKeys.ASCFile]: updateStateStore,
  [EDesktopStoreKeys.UpdateBuildNumber]: updateStateStore,
  [EDesktopStoreKeys.UpdateBundleData]: updateStateStore,
  [EDesktopStoreKeys.FallbackUpdateBundleData]: updateStateStore,
  [EDesktopStoreKeys.FailedOtaBundles]: updateStateStore,
  [EDesktopStoreKeys.EvictedOtaBundles]: updateStateStore,
  [EDesktopStoreKeys.NativeVersion]: updateStateStore,
  [EDesktopStoreKeys.NativeBuildNumber]: updateStateStore,
  [EDesktopStoreKeys.GPUCrashCount]: runtimeStateStore,
  [EDesktopStoreKeys.LastGPUCrashTime]: runtimeStateStore,
  [EDesktopStoreKeys.ConsecutiveBootFailCount]: runtimeStateStore,
  [EDesktopStoreKeys.BootFailAppVersion]: runtimeStateStore,
  [EDesktopStoreKeys.BootAttempt]: runtimeStateStore,
  [EDesktopStoreKeys.WindowInitializationAttempt]: runtimeStateStore,
} satisfies Record<EDesktopStoreKeys, Store<IDesktopStoreMap>>;

export const getStoreForKey = (key: keyof IDesktopStoreMap) => storeByKey[key];

export const instance = store;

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

export const getUpdateBundleData = () =>
  parseOtaBundleData(updateStateStore.get(EDesktopStoreKeys.UpdateBundleData));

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

export const getFallbackUpdateBundleData = () => {
  const entries: unknown = updateStateStore.get(
    EDesktopStoreKeys.FallbackUpdateBundleData,
  );
  if (!Array.isArray(entries)) return [];
  return entries.map(parseOtaBundleData).filter((entry) => entry !== undefined);
};

export const clearFallbackUpdateBundleData = () => {
  updateStateStore.delete(EDesktopStoreKeys.FallbackUpdateBundleData);
};

export const getNativeVersion = () =>
  updateStateStore.get(EDesktopStoreKeys.NativeVersion, '');

export const getNativeBuildNumber = () =>
  updateStateStore.get(EDesktopStoreKeys.NativeBuildNumber, '');

export const MAX_OTA_HISTORY = 3;

export const hasCompatibleOtaNativeVersion = () => {
  const appVersion = app.getVersion();
  const buildNumber = process.env.BUILD_NUMBER ?? '';
  const previousVersion = getNativeVersion();
  return (
    typeof previousVersion === 'string' &&
    semver.valid(previousVersion) !== null &&
    semver.eq(previousVersion, appVersion) &&
    getNativeBuildNumber() === buildNumber
  );
};

export const readOtaStartupState = () => {
  const rawActive: unknown = updateStateStore.get(
    EDesktopStoreKeys.UpdateBundleData,
  );
  return {
    hasActive: rawActive !== undefined,
    active: parseOtaBundleData(rawActive),
    history: getFallbackUpdateBundleData(),
    compatible: hasCompatibleOtaNativeVersion(),
    legacyBuild:
      getNativeVersion() === app.getVersion() && getNativeBuildNumber() === ''
        ? process.env.BUILD_NUMBER || undefined
        : undefined,
  };
};

export const clearIncompatibleOtaState = () => {
  const next = updateStateStore.store;
  Reflect.deleteProperty(next, EDesktopStoreKeys.UpdateBundleData);
  Reflect.deleteProperty(next, EDesktopStoreKeys.FallbackUpdateBundleData);
  updateStateStore.store = next;
};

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

const getOtaShell = () => ({
  appVersion: app.getVersion(),
  buildNumber: process.env.BUILD_NUMBER ?? '',
});

// ==================== Boot Recovery ====================
function isBootFailCount(count: unknown): count is number {
  return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0;
}

export function getBootAttempt(): IDesktopBootAttempt | undefined {
  const attempt = runtimeStateStore.get(EDesktopStoreKeys.BootAttempt);
  if (
    attempt?.appVersion !== app.getVersion() ||
    attempt.buildNumber !== (process.env.BUILD_NUMBER ?? '') ||
    !isBootFailCount(attempt.count)
  ) {
    return undefined;
  }
  if (attempt.bundleVersion !== null) {
    try {
      assertSafeBundleVersion(attempt.bundleVersion);
    } catch {
      return undefined;
    }
  }
  return attempt;
}

export function recordBootAttempt(bundleVersion: string | null, count: number) {
  const next = runtimeStateStore.store;
  next[EDesktopStoreKeys.BootAttempt] = {
    ...getOtaShell(),
    bundleVersion,
    count,
  };
  Reflect.deleteProperty(next, EDesktopStoreKeys.WindowInitializationAttempt);
  runtimeStateStore.store = next;
}

export function getWindowInitializationAttempts() {
  const attempt = runtimeStateStore.get(
    EDesktopStoreKeys.WindowInitializationAttempt,
  );
  if (
    attempt?.appVersion === app.getVersion() &&
    attempt.buildNumber === (process.env.BUILD_NUMBER ?? '') &&
    isBootFailCount(attempt.count)
  ) {
    return attempt.count;
  }
  return 0;
}

export function beginWindowInitialization() {
  const count = Math.min(
    getWindowInitializationAttempts() + 1,
    DESKTOP_BOOT_FAIL_THRESHOLD,
  );
  runtimeStateStore.set(EDesktopStoreKeys.WindowInitializationAttempt, {
    ...getOtaShell(),
    count,
  });
  return count;
}

function getLegacyBootFailCount() {
  if (runtimeStateStore.get(EDesktopStoreKeys.BootAttempt) !== undefined)
    return 0;
  const count = runtimeStateStore.get(
    EDesktopStoreKeys.ConsecutiveBootFailCount,
  );
  return isBootFailCount(count) ? count : 0;
}

export const getBootFailAppVersion = () =>
  runtimeStateStore.get(EDesktopStoreKeys.BootFailAppVersion, '');

export const setBootFailAppVersion = (version: string) =>
  runtimeStateStore.set(EDesktopStoreKeys.BootFailAppVersion, version);

export const getConsecutiveBootFailCount = () =>
  getBootAttempt()?.count ?? getLegacyBootFailCount();

export function setConsecutiveBootFailCount(count: number) {
  if (!isBootFailCount(count)) return;
  const attempt = getBootAttempt();
  if (attempt) {
    runtimeStateStore.set(EDesktopStoreKeys.BootAttempt, { ...attempt, count });
  } else {
    runtimeStateStore.set(EDesktopStoreKeys.ConsecutiveBootFailCount, count);
  }
}

export function resetWindowInitializationAttempts() {
  runtimeStateStore.delete(EDesktopStoreKeys.WindowInitializationAttempt);
}

export function resetConsecutiveBootFailCount() {
  const attempt = getBootAttempt();
  if (attempt) {
    recordBootAttempt(attempt.bundleVersion, 0);
  } else {
    const next = runtimeStateStore.store;
    Reflect.deleteProperty(next, EDesktopStoreKeys.WindowInitializationAttempt);
    next[EDesktopStoreKeys.ConsecutiveBootFailCount] = 0;
    runtimeStateStore.store = next;
  }
}

export const incrementConsecutiveBootFailCount = () => {
  const count = Math.min(
    Number.MAX_SAFE_INTEGER,
    getConsecutiveBootFailCount() + 1,
  );
  setConsecutiveBootFailCount(count);
  return count;
};

// ==================== MMKV Persistent Store ====================
const OTA_FILE_RETRY_DELAY_MS = 30_000;
const PENDING_INSTALL_TASK_KEY = 'onekey_pending_install_task';
const FAILED_OTA_BUNDLE_KEY = EAppSyncStorageKeys.onekey_failed_ota_bundle;
const FAILED_OTA_BUNDLES_KEY = EAppSyncStorageKeys.onekey_failed_ota_bundles;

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
  mmkvAppSettingStore.delete(PENDING_INSTALL_TASK_KEY);
  mmkvAppSettingStore.delete('onekey_whats_new_shown');
  mmkvAppSettingStore.delete('last_valid_server_time');
  mmkvAppSettingStore.delete('last_valid_local_time');
};

type IPendingOtaFields = {
  status?: unknown;
  type?: unknown;
  action?: unknown;
  targetAppVersion?: unknown;
  targetBundleVersion?: unknown;
  scheduledEnvAppVersion?: unknown;
  scheduledEnvBuildNumber?: unknown;
  scheduledEnvBundleVersion?: unknown;
  expiresAt?: unknown;
  nextRetryAt?: unknown;
  runningStartedAt?: unknown;
  payload?: unknown;
};

function readStoredBundleSwitch(taskJson: unknown) {
  if (typeof taskJson !== 'string') return undefined;
  const task = JSON.parse(taskJson) as IPendingOtaFields | null;
  if (task?.type !== 'jsbundle-switch' || task.action !== 'switch-bundle') {
    return undefined;
  }
  const bundle = parseOtaBundleData(task.payload);
  if (
    !bundle ||
    task.targetAppVersion !== bundle.appVersion ||
    task.targetBundleVersion !== bundle.bundleVersion ||
    (bundle.bundleVersion === '0' && bundle.signature === PLACEHOLDER_SIGNATURE)
  ) {
    return undefined;
  }
  return { task, bundle };
}

function readPendingOtaSwitch(taskJson: unknown) {
  const pending = readStoredBundleSwitch(taskJson);
  if (!pending) return undefined;
  const { task, bundle } = pending;
  if (
    !bundle.signature ||
    (task.status !== 'pending' && task.status !== 'applied_waiting_verify') ||
    task.scheduledEnvAppVersion !== app.getVersion() ||
    task.scheduledEnvBuildNumber !== (process.env.BUILD_NUMBER ?? '')
  ) {
    return undefined;
  }
  return pending;
}

export function getUnexpiredPendingOtaSwitch(originBundleVersion: string) {
  try {
    const pending = readPendingOtaSwitch(
      mmkvAppSettingStore.get(PENDING_INSTALL_TASK_KEY),
    );
    if (
      typeof pending?.task.expiresAt === 'number' &&
      Number.isFinite(pending.task.expiresAt) &&
      pending.task.expiresAt > Date.now() &&
      pending.task.status === 'pending' &&
      pending.task.scheduledEnvBundleVersion === originBundleVersion
    ) {
      return pending.bundle;
    }
  } catch (error) {
    logger.warn('[OTA startup] could not read pending switch:', error);
  }
  return undefined;
}

export const revokePendingSwitchForFailedBundle = (
  appVersion: string,
  bundleVersion: string,
  signature?: string,
): boolean => {
  try {
    const pending = readPendingOtaSwitch(
      mmkvAppSettingStore.get(PENDING_INSTALL_TASK_KEY),
    );
    if (
      pending?.bundle.appVersion !== appVersion ||
      pending.bundle.bundleVersion !== bundleVersion ||
      (signature !== undefined && pending.bundle.signature !== signature)
    ) {
      return false;
    }
    mmkvAppSettingStore.delete(PENDING_INSTALL_TASK_KEY);
    return true;
  } catch (error) {
    logger.warn('[OTA startup] could not revoke pending switch:', error);
    return false;
  }
};

export function deferPendingSwitchForUnavailableBundle(
  bundle: IDesktopStoreUpdateBundleData,
): void {
  try {
    const pending = readPendingOtaSwitch(
      mmkvAppSettingStore.get(PENDING_INSTALL_TASK_KEY),
    );
    if (
      pending?.bundle.appVersion === bundle.appVersion &&
      pending.bundle.bundleVersion === bundle.bundleVersion &&
      pending.bundle.signature === bundle.signature
    ) {
      const { task } = pending;
      task.status = 'pending';
      task.nextRetryAt = Math.max(
        typeof task.nextRetryAt === 'number' &&
          Number.isFinite(task.nextRetryAt)
          ? task.nextRetryAt
          : 0,
        Date.now() + OTA_FILE_RETRY_DELAY_MS,
      );
      delete task.runningStartedAt;
      mmkvAppSettingStore.set(PENDING_INSTALL_TASK_KEY, JSON.stringify(task));
    }
  } catch (error) {
    logger.warn('[OTA startup] could not defer pending switch:', error);
  }
}

let failedBundlesInProcess: IDesktopFailedOtaBundles | undefined;

function readOtaShellBundleVersions(value: unknown): string[] {
  const failed = value as Partial<IDesktopFailedOtaBundles> | null | undefined;
  const shell = getOtaShell();
  if (
    failed?.appVersion !== shell.appVersion ||
    failed.buildNumber !== shell.buildNumber ||
    !Array.isArray(failed.bundleVersions)
  ) {
    return [];
  }
  return failed.bundleVersions.filter((version) => typeof version === 'string');
}

function readFailedOtaBundles({ requirePersisted = false } = {}) {
  const failed = new Set(
    requirePersisted ? [] : readOtaShellBundleVersions(failedBundlesInProcess),
  );
  try {
    for (const version of readOtaShellBundleVersions(
      updateStateStore.get(EDesktopStoreKeys.FailedOtaBundles),
    )) {
      failed.add(version);
    }
  } catch (error) {
    if (requirePersisted) throw error;
    logger.warn('[OTA startup] could not read update-state failures:', error);
  }
  try {
    const value = mmkvAppSettingStore.get(FAILED_OTA_BUNDLES_KEY);
    if (typeof value === 'string') {
      for (const version of readOtaShellBundleVersions(JSON.parse(value))) {
        failed.add(version);
      }
    }
  } catch (error) {
    if (requirePersisted) throw error;
    logger.warn('[OTA startup] could not read MMKV failures:', error);
  }
  return failed;
}

export const isFailedOtaBundle = (
  bundle: Pick<IDesktopStoreUpdateBundleData, 'appVersion' | 'bundleVersion'>,
) =>
  bundle.appVersion === app.getVersion() &&
  readFailedOtaBundles().has(bundle.bundleVersion);

export function shouldRepairPendingOtaOnly(previous?: IDesktopBootAttempt) {
  if (previous) return previous.count > 0;
  // A legacy count can restrict prelaunch work on a compatible active OTA.
  // It cannot prove which bundle the renderer actually ran.
  if (
    getBootFailAppVersion() !== app.getVersion() ||
    getLegacyBootFailCount() === 0
  ) {
    return false;
  }
  try {
    const { active, compatible } = readOtaStartupState();
    return (
      compatible &&
      active?.appVersion === app.getVersion() &&
      !isFailedOtaBundle(active)
    );
  } catch {
    return false;
  }
}

export const recordFailedOtaBundle = (
  appVersion: string,
  bundleVersion: string,
) => {
  assertSafeBundleVersion(appVersion);
  assertSafeBundleVersion(bundleVersion);
  const shell = getOtaShell();
  if (appVersion !== shell.appVersion) return;
  const versions = readFailedOtaBundles();
  versions.add(bundleVersion);
  const failed = { ...shell, bundleVersions: [...versions] };
  failedBundlesInProcess = failed;
  try {
    updateStateStore.set(EDesktopStoreKeys.FailedOtaBundles, failed);
  } catch (error) {
    logger.warn('[OTA startup] could not persist update-state failure:', error);
  }
  try {
    const next = mmkvAppSettingStore.store;
    next[FAILED_OTA_BUNDLES_KEY] = JSON.stringify(failed);
    next[FAILED_OTA_BUNDLE_KEY] = JSON.stringify({
      ...shell,
      bundleVersion,
    });
    mmkvAppSettingStore.store = next;
  } catch (error) {
    logger.warn('[OTA startup] could not persist MMKV failure:', error);
  }
};

export function cleanEvictedOtaDirectories() {
  try {
    const shell = getOtaShell();
    const { appVersion } = shell;
    // Cleanup requires readable persisted state. In-process quarantine alone
    // keeps a failed renderer out of selection if both stores failed to write.
    const failed = readFailedOtaBundles({ requirePersisted: true });
    const evicted = new Set(
      readOtaShellBundleVersions(
        updateStateStore.get(EDesktopStoreKeys.EvictedOtaBundles),
      ),
    );
    const candidates = new Set([...evicted, ...failed]);
    if (!candidates.size) return;

    const root = getBundleCacheRoot();
    if (!fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory()) return;
    const realRoot = fs.realpathSync.native(root);
    const { active, history } = readOtaStartupState();
    const pending = readStoredBundleSwitch(
      mmkvAppSettingStore.get(PENDING_INSTALL_TASK_KEY),
    );
    const protectedDirs = new Set(
      history
        .filter(
          (entry) =>
            entry.appVersion !== appVersion || !failed.has(entry.bundleVersion),
        )
        .map(resolveBundleExtractDir),
    );
    for (const entry of [active, pending?.bundle]) {
      if (entry) protectedDirs.add(resolveBundleExtractDir(entry));
    }
    const runningIndex =
      globalThis.$desktopMainAppFunctions?.getBundleIndexHtmlPath?.();
    if (runningIndex) protectedDirs.add(path.resolve(runningIndex, '..', '..'));
    const protectedRealDirs = new Set<string>();
    for (const dir of protectedDirs) {
      if (fs.lstatSync(dir, { throwIfNoEntry: false })) {
        protectedRealDirs.add(fs.realpathSync.native(dir));
      }
    }

    const removedDirs = new Set<string>();
    const evictionCount = evicted.size;
    for (const bundleVersion of candidates) {
      try {
        const dir = resolveBundleExtractDir({ appVersion, bundleVersion });
        if (!protectedDirs.has(dir)) {
          const entry = fs.lstatSync(dir, { throwIfNoEntry: false });
          if (!entry?.isDirectory()) {
            evicted.delete(bundleVersion);
          } else {
            const realDir = fs.realpathSync.native(dir);
            const isReferenced = [...protectedRealDirs].some(
              (reference) =>
                reference === realDir ||
                reference.startsWith(`${realDir}${path.sep}`),
            );
            if (path.dirname(realDir) === realRoot && !isReferenced) {
              if (!removedDirs.has(realDir)) {
                fs.rmSync(dir, { recursive: true, force: true });
                removedDirs.add(realDir);
              }
              evicted.delete(bundleVersion);
            }
          }
        }
      } catch (error) {
        logger.warn('[OTA activation] could not remove evicted bundle:', error);
      }
    }
    if (evicted.size !== evictionCount) {
      updateStateStore.set(EDesktopStoreKeys.EvictedOtaBundles, {
        ...shell,
        bundleVersions: [...evicted],
      });
    }
  } catch (error) {
    logger.warn(
      '[OTA activation] could not resolve cleanup references:',
      error,
    );
  }
}

export const activateOtaBundle = (
  bundle: IDesktopStoreUpdateBundleData,
  verifiedLegacyHistory: IDesktopStoreFallbackUpdateBundleData = [],
) => {
  assertSafeBundleVersion(bundle.appVersion);
  assertSafeBundleVersion(bundle.bundleVersion);
  const failedBundles = readFailedOtaBundles();
  if (
    bundle.appVersion !== app.getVersion() ||
    failedBundles.has(bundle.bundleVersion)
  ) {
    throw new OneKeyLocalError('OTA bundle cannot be activated on this shell');
  }
  const { active, history, compatible } = readOtaStartupState();
  const nextHistory = (compatible ? history : verifiedLegacyHistory).filter(
    (entry) =>
      entry.appVersion === bundle.appVersion &&
      entry.bundleVersion !== bundle.bundleVersion &&
      (entry.bundleVersion !== active?.bundleVersion ||
        entry.signature !== active?.signature) &&
      !failedBundles.has(entry.bundleVersion),
  );
  if (
    compatible &&
    active?.appVersion === bundle.appVersion &&
    active.bundleVersion !== bundle.bundleVersion &&
    active.signature &&
    !failedBundles.has(active.bundleVersion)
  ) {
    nextHistory.push(active);
  }
  const evicted = nextHistory.splice(
    0,
    Math.max(0, nextHistory.length - MAX_OTA_HISTORY),
  );
  const next = updateStateStore.store;
  next[EDesktopStoreKeys.UpdateBundleData] = bundle;
  next[EDesktopStoreKeys.FallbackUpdateBundleData] = nextHistory;
  next[EDesktopStoreKeys.NativeVersion] = app.getVersion();
  next[EDesktopStoreKeys.NativeBuildNumber] = process.env.BUILD_NUMBER ?? '';
  if (evicted.length) {
    next[EDesktopStoreKeys.EvictedOtaBundles] = {
      ...getOtaShell(),
      bundleVersions: [
        ...new Set([
          ...readOtaShellBundleVersions(
            next[EDesktopStoreKeys.EvictedOtaBundles],
          ),
          ...evicted.map(({ bundleVersion }) => bundleVersion),
        ]),
      ],
    };
  }
  // Conf persists the whole object with one atomic replacement.
  updateStateStore.store = next;
  cleanEvictedOtaDirectories();
  return evicted;
};

/**
 * Verifies a pending bundle before activating it. If update-state already
 * contains the exact target, repair MMKV without rotating bundle history.
 */
export const processPreLaunchPendingTask = async (
  verify: (
    bundle: IDesktopStoreUpdateBundleData,
    allowMissingDirectory: boolean,
  ) => Promise<void | false>,
  {
    repairOnly = false,
    onVerificationFailure,
  }: {
    repairOnly?: boolean;
    onVerificationFailure?: (
      bundle: IDesktopStoreUpdateBundleData,
      error: unknown,
    ) => void;
  } = {},
): Promise<boolean> => {
  try {
    const taskJson = mmkvAppSettingStore.get(PENDING_INSTALL_TASK_KEY);
    const pending = readPendingOtaSwitch(taskJson);
    if (!pending) return false;
    const { task, bundle } = pending;
    const now = Date.now();
    if (
      typeof task.expiresAt !== 'number' ||
      !Number.isFinite(task.expiresAt) ||
      task.expiresAt <= now ||
      (task.nextRetryAt !== undefined &&
        (typeof task.nextRetryAt !== 'number' ||
          !Number.isFinite(task.nextRetryAt) ||
          task.nextRetryAt > now)) ||
      bundle.appVersion !== app.getVersion() ||
      isFailedOtaBundle(bundle)
    ) {
      return false;
    }

    const { active, compatible, hasActive } = readOtaStartupState();
    const alreadyActive =
      compatible &&
      active?.appVersion === bundle.appVersion &&
      active.bundleVersion === bundle.bundleVersion &&
      active.signature === bundle.signature;
    if (!alreadyActive) {
      if (repairOnly) return false;
      let origin = process.env.BUNDLE_VERSION ?? '';
      if (hasActive) {
        if (!compatible || active?.appVersion !== app.getVersion()) {
          return false;
        }
        origin = active.bundleVersion;
      }
      if (
        task.status !== 'pending' ||
        task.scheduledEnvBundleVersion !== origin
      ) {
        return false;
      }
    }

    const isCurrent = () => {
      if (mmkvAppSettingStore.get(PENDING_INSTALL_TASK_KEY) !== taskJson)
        return false;
      const current = readOtaStartupState();
      return (
        current.hasActive === hasActive &&
        current.compatible === compatible &&
        current.active?.appVersion === active?.appVersion &&
        current.active?.bundleVersion === active?.bundleVersion &&
        current.active?.signature === active?.signature &&
        !isFailedOtaBundle(bundle)
      );
    };
    try {
      // The task engine handles uninstalled targets, including downgrade fallback.
      if ((await verify(bundle, !alreadyActive)) === false) return false;
    } catch (error) {
      if (isCurrent()) onVerificationFailure?.(bundle, error);
      throw error;
    }
    // Renderer writes can happen while signature verification is in flight.
    if (!isCurrent()) return false;
    if (!alreadyActive) {
      activateOtaBundle(bundle);
    }
    if (task.status === 'pending' || task.runningStartedAt !== undefined) {
      task.status = 'applied_waiting_verify';
      delete task.runningStartedAt;
      mmkvAppSettingStore.set(PENDING_INSTALL_TASK_KEY, JSON.stringify(task));
    }
    logger.info('[OTA startup] applied pending switch', {
      bundleVersion: bundle.bundleVersion,
      alreadyActive,
    });
    return true;
  } catch (error) {
    logger.warn('[OTA startup] pending switch could not be applied:', error);
    return false;
  }
};
