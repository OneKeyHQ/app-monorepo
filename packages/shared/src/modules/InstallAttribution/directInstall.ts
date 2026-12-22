import { analytics } from '../../analytics';
import { defaultLogger } from '../../logger/logger';
import platformEnv from '../../platformEnv';
import appStorage from '../../storage/appStorage';
import { travelModeManager } from '../../travelMode';
import stringUtils from '../../utils/stringUtils';

import {
  DIRECT_INSTALL_ATTRIBUTION_SOURCE,
  DIRECT_INSTALL_UTM_MEDIUM,
  DIRECT_INSTALL_UTM_SOURCE,
  MAX_DIRECT_INSTALL_AGE_MS,
  MAX_DIRECT_INSTALL_CLOCK_SKEW_MS,
  buildDirectInstallEventParams,
  createPendingDirectInstallRecord,
  isWithinDirectInstallWindow,
  parseDirectInstallRecord,
} from './directInstallState';

import type {
  IDirectInstallAttributionRecord,
  IDirectInstallChannel,
  IDirectInstallPendingRecord,
} from './directInstallState';
import type { IDirectInstallAttributionParams } from '../../logger/scopes/app/scenes/install';

export {
  DIRECT_INSTALL_ATTRIBUTION_SOURCE,
  DIRECT_INSTALL_UTM_MEDIUM,
  DIRECT_INSTALL_UTM_SOURCE,
  MAX_DIRECT_INSTALL_AGE_MS,
  MAX_DIRECT_INSTALL_CLOCK_SKEW_MS,
};
export type { IDirectInstallAttributionRecord };

export const DIRECT_INSTALL_STORAGE_KEY = 'install_attr_direct_v1';

export type IDirectInstallFreshEvaluation =
  | { eligible: true; installedAt: number }
  | { eligible: false };

export interface IDirectInstallAttributionSource {
  channel: IDirectInstallChannel;
  evaluateFreshInstall: () => Promise<IDirectInstallFreshEvaluation>;
  hasPostResetSuppression: () => Promise<boolean>;
  now?: () => number;
  generateId?: () => string;
  isMasked?: () => boolean;
  sendReport?: (params: IDirectInstallAttributionParams) => Promise<void>;
}

type IDirectChannelEnv = Pick<
  typeof platformEnv,
  | 'appChannel'
  | 'isDesktopMac'
  | 'isDesktopMacArm64'
  | 'isDesktopStore'
  | 'isDesktopWin'
  | 'isDesktopWinMsStore'
  | 'isE2E'
  | 'isMas'
  | 'isNativeAndroid'
  | 'isNativeAndroidGooglePlay'
  | 'isNativeAndroidHuawei'
  | 'isNativeMainThread'
>;

let inFlightTask: { promise: Promise<void>; pendingOnly: boolean } | undefined;

/**
 * Resolves whether the current runtime belongs to one of the four supported
 * non-store official direct distribution channels:
 * - desktop non-store Windows (`win`)
 * - desktop non-MAS macOS (`macosARM` / `macosX86`)
 * - Android direct APK on main thread (`apk`)
 *
 * Returns `undefined` for all store builds, Linux, iOS, web, extension,
 * mobile background threads, and E2E runs.
 */
export function resolveDirectInstallChannel(
  env: Partial<IDirectChannelEnv> = platformEnv,
): IDirectInstallChannel | undefined {
  if (env.isE2E) {
    return undefined;
  }

  let resolved: IDirectInstallChannel | undefined;
  if ((env.isDesktopWin || env.isDesktopMac) && !env.isDesktopStore) {
    if (env.isDesktopWin && !env.isDesktopWinMsStore) {
      resolved = 'win';
    } else if (env.isDesktopMac && !env.isMas) {
      resolved = env.isDesktopMacArm64 ? 'macosARM' : 'macosX86';
    }
  } else if (
    env.isNativeAndroid &&
    !env.isNativeAndroidGooglePlay &&
    !env.isNativeAndroidHuawei &&
    env.isNativeMainThread
  ) {
    resolved = 'apk';
  }

  if (!resolved) {
    return undefined;
  }
  if (env.appChannel && env.appChannel !== resolved) {
    return undefined;
  }
  return resolved;
}

async function writeRecord(
  record: IDirectInstallAttributionRecord,
): Promise<void> {
  await appStorage.setItem(DIRECT_INSTALL_STORAGE_KEY, JSON.stringify(record));
}

export async function sendDirectInstallAttributionEvent(
  record: Pick<
    IDirectInstallPendingRecord,
    'channel' | 'installedAt' | 'insertId'
  >,
): Promise<void> {
  await analytics.whenInitialized();
  await defaultLogger.app.install.reportDirectInstallAttribution(
    buildDirectInstallEventParams(record),
  );
}

async function defaultSendReport(
  params: IDirectInstallAttributionParams,
): Promise<void> {
  await analytics.whenInitialized();
  await defaultLogger.app.install.reportDirectInstallAttribution(params);
}

async function deliverPendingRecord(
  record: IDirectInstallPendingRecord,
  sendReport: (params: IDirectInstallAttributionParams) => Promise<void>,
): Promise<void> {
  await sendReport(buildDirectInstallEventParams(record));
  await writeRecord({
    schemaVersion: 1,
    status: 'reported',
    channel: record.channel,
  });
}

async function runDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
  { pendingOnly }: { pendingOnly: boolean },
): Promise<void> {
  const isMasked =
    source.isMasked ?? (() => travelModeManager.isMaskingDataSync());
  if (isMasked()) {
    return;
  }

  const now = (source.now ?? Date.now)();
  const sendReport = source.sendReport ?? defaultSendReport;
  const raw = await appStorage.getItem(DIRECT_INSTALL_STORAGE_KEY);

  if (raw !== null && raw !== undefined) {
    const existing = parseDirectInstallRecord(raw, {
      requireChannelOnSettled: true,
    });
    if (existing === 'invalid' || existing.status !== 'pending') {
      return;
    }
    if (!isWithinDirectInstallWindow(existing.installedAt, now)) {
      await writeRecord({
        schemaVersion: 1,
        status: 'skipped',
        channel: existing.channel,
      });
      return;
    }
    await deliverPendingRecord(existing, sendReport);
    return;
  }

  if (pendingOnly) {
    return;
  }

  let suppressedAfterReset: boolean;
  try {
    suppressedAfterReset = await source.hasPostResetSuppression();
  } catch {
    return;
  }
  if (suppressedAfterReset) {
    await writeRecord({
      schemaVersion: 1,
      status: 'skipped',
      channel: source.channel,
    });
    return;
  }

  let evaluation: IDirectInstallFreshEvaluation;
  try {
    evaluation = await source.evaluateFreshInstall();
  } catch {
    return;
  }

  if (
    !evaluation.eligible ||
    !isWithinDirectInstallWindow(evaluation.installedAt, now)
  ) {
    await writeRecord({
      schemaVersion: 1,
      status: 'skipped',
      channel: source.channel,
    });
    return;
  }

  const generateId = source.generateId ?? (() => stringUtils.generateUUID());
  const pendingRecord = createPendingDirectInstallRecord({
    channel: source.channel,
    installedAt: evaluation.installedAt,
    id: generateId(),
  });

  // Persist durable pending state BEFORE sending so retries across restarts or
  // foreground transitions reuse the exact same `$insertId` and `$timestamp`
  // even after one-shot first-launch signals flip to false.
  await writeRecord(pendingRecord);
  await deliverPendingRecord(pendingRecord, sendReport);
}

/**
 * Evaluates and reports official direct install attribution once per genuine
 * fresh installation, or retries an existing durable `pending` record.
 */
export function reportDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
): Promise<void> {
  if (inFlightTask?.pendingOnly) {
    return inFlightTask.promise
      .catch(() => undefined)
      .then(() => reportDirectInstallAttribution(source));
  }
  if (!inFlightTask) {
    const promise = runDirectInstallAttribution(source, {
      pendingOnly: false,
    }).finally(() => {
      inFlightTask = undefined;
    });
    inFlightTask = { promise, pendingOnly: false };
  }
  return inFlightTask.promise;
}

/**
 * Retries a durable `pending` direct install attribution record (for example
 * when returning to foreground after an offline first launch). Never initiates
 * a fresh-install evaluation when no pending record exists.
 */
export function retryPendingDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
): Promise<void> {
  if (!inFlightTask) {
    const promise = runDirectInstallAttribution(source, {
      pendingOnly: true,
    }).finally(() => {
      inFlightTask = undefined;
    });
    inFlightTask = { promise, pendingOnly: true };
  }
  return inFlightTask.promise;
}

/**
 * Evaluates Android direct APK fresh-install proof using:
 * 1. Installer package guard (rejects Google Play & Huawei AppGallery installers)
 * 2. Builtin-bundle proof (rejects active OTA bundles or bundle-version mismatch,
 *    closing both OTA upgrades and pre-feature Android Reset App followed by OTA)
 * 3. Residual `.onekey_first_launch_reset` marker guard (catches same-process
 *    reloads or interrupted restarts before `Application.onCreate()` runs)
 * 4. Native `isFirstLaunch()` (fails closed on legacy native shells lacking the API)
 * 5. `firstInstallTime === lastUpdateTime` from PackageManager (`expo-application`)
 */
export async function evaluateAndroidApkDirectFreshInstall({
  getInstallationTime,
  getLastUpdateTime,
  isFirstLaunchFn,
  getInstallerPackageName,
  getActiveOtaBundlePath,
  getBuiltinBundleVersion,
  currentBundleVersion = platformEnv.bundleVersion,
  hasFirstLaunchResetMarker,
  isDev = Boolean(platformEnv.isDev),
}: {
  getInstallationTime: () => Promise<Date>;
  getLastUpdateTime: () => Promise<Date>;
  isFirstLaunchFn: () => boolean;
  getInstallerPackageName?: () => string | undefined;
  getActiveOtaBundlePath: () => Promise<string>;
  getBuiltinBundleVersion: () => Promise<string>;
  currentBundleVersion?: string;
  hasFirstLaunchResetMarker: () => Promise<boolean>;
  isDev?: boolean;
}): Promise<IDirectInstallFreshEvaluation> {
  let installer: string | undefined;
  try {
    installer = getInstallerPackageName?.();
  } catch {
    installer = undefined;
  }
  if (installer === 'playStore' || installer === 'huaweiAppGallery') {
    return { eligible: false };
  }

  let activeOtaBundlePath: string;
  let builtinBundleVersion: string;
  let hasResetMarker: boolean;
  try {
    [activeOtaBundlePath, builtinBundleVersion, hasResetMarker] =
      await Promise.all([
        getActiveOtaBundlePath(),
        getBuiltinBundleVersion(),
        hasFirstLaunchResetMarker(),
      ]);
  } catch {
    return { eligible: false };
  }
  if (hasResetMarker || activeOtaBundlePath.trim().length > 0) {
    return { eligible: false };
  }
  const normalizedBuiltinVersion = builtinBundleVersion.trim();
  const normalizedCurrentVersion = (currentBundleVersion ?? '').trim();
  if (
    !isDev &&
    (!normalizedBuiltinVersion ||
      normalizedBuiltinVersion === '0' ||
      !normalizedCurrentVersion ||
      normalizedCurrentVersion !== normalizedBuiltinVersion)
  ) {
    return { eligible: false };
  }
  if (
    normalizedBuiltinVersion &&
    normalizedBuiltinVersion !== '0' &&
    normalizedCurrentVersion &&
    normalizedCurrentVersion !== normalizedBuiltinVersion
  ) {
    return { eligible: false };
  }

  let firstLaunch: boolean;
  try {
    firstLaunch = isFirstLaunchFn();
  } catch {
    return { eligible: false };
  }
  if (!firstLaunch) {
    return { eligible: false };
  }

  const [installationTime, lastUpdateTime] = await Promise.all([
    getInstallationTime(),
    getLastUpdateTime(),
  ]);
  const installedAt = installationTime.getTime();
  const updatedAt = lastUpdateTime.getTime();
  if (
    !Number.isFinite(installedAt) ||
    !Number.isFinite(updatedAt) ||
    updatedAt !== installedAt
  ) {
    return { eligible: false };
  }
  return { eligible: true, installedAt };
}
