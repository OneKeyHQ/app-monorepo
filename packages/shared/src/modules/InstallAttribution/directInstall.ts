import { analytics } from '../../analytics';
import { defaultLogger } from '../../logger/logger';
import platformEnv from '../../platformEnv';
import appStorage from '../../storage/appStorage';
import { travelModeManager } from '../../travelMode';
import stringUtils from '../../utils/stringUtils';

import type {
  IDirectInstallAttributionParams,
  IDirectInstallChannel,
} from '../../logger/scopes/app/scenes/install';

export const DIRECT_INSTALL_STORAGE_KEY = 'install_attr_direct_v1';
export const MAX_DIRECT_INSTALL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_DIRECT_INSTALL_CLOCK_SKEW_MS = 60 * 60 * 1000;

export const DIRECT_INSTALL_UTM_SOURCE = 'official_website';
export const DIRECT_INSTALL_UTM_MEDIUM = 'direct_download';
export const DIRECT_INSTALL_ATTRIBUTION_SOURCE =
  'direct_install_inferred' as const;

const VALID_DIRECT_CHANNELS = new Set<IDirectInstallChannel>([
  'win',
  'macosARM',
  'macosX86',
  'apk',
]);

export type IDirectInstallFreshEvaluation =
  | { eligible: true; installedAt: number }
  | { eligible: false };

type IDirectInstallPendingRecord = {
  schemaVersion: 1;
  status: 'pending';
  channel: IDirectInstallChannel;
  installedAt: number;
  insertId: string;
};

type IDirectInstallSettledRecord = {
  schemaVersion: 1;
  status: 'reported' | 'skipped';
  channel: IDirectInstallChannel;
};

export type IDirectInstallAttributionRecord =
  | IDirectInstallPendingRecord
  | IDirectInstallSettledRecord;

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

let inFlightTask: Promise<void> | undefined;

function isValidDirectChannel(value: unknown): value is IDirectInstallChannel {
  return (
    typeof value === 'string' &&
    VALID_DIRECT_CHANNELS.has(value as IDirectInstallChannel)
  );
}

function isValidInstalledAt(installedAt: number, now: number): boolean {
  if (!Number.isFinite(installedAt) || installedAt <= 0) {
    return false;
  }
  if (now - installedAt > MAX_DIRECT_INSTALL_AGE_MS) {
    return false;
  }
  if (installedAt - now > MAX_DIRECT_INSTALL_CLOCK_SKEW_MS) {
    return false;
  }
  return true;
}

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

function parseStoredRecord(
  raw: string,
): IDirectInstallAttributionRecord | 'invalid' {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'invalid';
  }
  if (!parsed || typeof parsed !== 'object') {
    return 'invalid';
  }
  const record = parsed as Record<string, unknown>;
  if (record.schemaVersion !== 1 || !isValidDirectChannel(record.channel)) {
    return 'invalid';
  }
  if (record.status === 'reported' || record.status === 'skipped') {
    return {
      schemaVersion: 1,
      status: record.status,
      channel: record.channel,
    };
  }
  if (
    record.status === 'pending' &&
    typeof record.installedAt === 'number' &&
    Number.isFinite(record.installedAt) &&
    record.installedAt > 0 &&
    typeof record.insertId === 'string' &&
    record.insertId.length > 0 &&
    record.insertId.length <= 128
  ) {
    return {
      schemaVersion: 1,
      status: 'pending',
      channel: record.channel,
      installedAt: record.installedAt,
      insertId: record.insertId,
    };
  }
  return 'invalid';
}

async function writeRecord(
  record: IDirectInstallAttributionRecord,
): Promise<void> {
  await appStorage.setItem(DIRECT_INSTALL_STORAGE_KEY, JSON.stringify(record));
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
  await sendReport({
    utmSource: DIRECT_INSTALL_UTM_SOURCE,
    utmMedium: DIRECT_INSTALL_UTM_MEDIUM,
    attributionSource: DIRECT_INSTALL_ATTRIBUTION_SOURCE,
    installChannel: record.channel,
    $insertId: record.insertId,
    $timestamp: record.installedAt,
  });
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
    const existing = parseStoredRecord(raw);
    if (existing === 'invalid') {
      // Fail closed on corrupted or future-schema records without inflating.
      return;
    }
    if (existing.status !== 'pending') {
      return;
    }
    if (!isValidInstalledAt(existing.installedAt, now)) {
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
    // Fail closed if post-reset suppression state cannot be verified.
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
    // Fail closed when fresh-install signals cannot be verified.
    return;
  }

  if (
    !evaluation.eligible ||
    !isValidInstalledAt(evaluation.installedAt, now)
  ) {
    await writeRecord({
      schemaVersion: 1,
      status: 'skipped',
      channel: source.channel,
    });
    return;
  }

  const generateId = source.generateId ?? (() => stringUtils.generateUUID());
  const pendingRecord: IDirectInstallPendingRecord = {
    schemaVersion: 1,
    status: 'pending',
    channel: source.channel,
    installedAt: evaluation.installedAt,
    insertId: `direct_install:${generateId()}`,
  };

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
  inFlightTask ??= runDirectInstallAttribution(source, {
    pendingOnly: false,
  }).finally(() => {
    inFlightTask = undefined;
  });
  return inFlightTask;
}

/**
 * Retries a durable `pending` direct install attribution record (for example
 * when returning to foreground after an offline first launch). Never initiates
 * a fresh-install evaluation when no pending record exists.
 */
export function retryPendingDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
): Promise<void> {
  inFlightTask ??= runDirectInstallAttribution(source, {
    pendingOnly: true,
  }).finally(() => {
    inFlightTask = undefined;
  });
  return inFlightTask;
}

/**
 * Evaluates desktop non-store fresh-install proof using both:
 * 1. `isFirstLaunch()` (backed by `preload-html-head.js` legacy probe + `initFirstLaunchForApp`)
 * 2. `launchTimes <= 1` from `simpleDb.appStatus` (protects against external `localStorage` clears)
 */
export async function evaluateDesktopDirectFreshInstall({
  isFirstLaunchFn,
  getLaunchTimes,
  now = Date.now,
}: {
  isFirstLaunchFn: () => boolean;
  getLaunchTimes: () => Promise<number>;
  now?: () => number;
}): Promise<IDirectInstallFreshEvaluation> {
  if (!isFirstLaunchFn()) {
    return { eligible: false };
  }
  const launchTimes = await getLaunchTimes();
  if (!Number.isFinite(launchTimes) || launchTimes > 1) {
    return { eligible: false };
  }
  return { eligible: true, installedAt: now() };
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

  // Fail closed when an OTA bundle is active or builtin bundle proof cannot be
  // established: a genuine fresh APK launch runs its builtin bundle, whereas an
  // existing install (including one that ran a pre-feature Reset App) receiving
  // this feature over OTA runs an active OTA bundle.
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
  if (hasResetMarker) {
    return { eligible: false };
  }
  if (activeOtaBundlePath.trim().length > 0) {
    return { eligible: false };
  }
  const normalizedBuiltinVersion = builtinBundleVersion.trim();
  const normalizedCurrentVersion = (currentBundleVersion ?? '').trim();
  if (!isDev && !normalizedBuiltinVersion) {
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
    // Legacy native hosts without native first-launch detection fail closed
    // rather than risk backfilling existing OTA users.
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
  if (!Number.isFinite(installedAt) || !Number.isFinite(updatedAt)) {
    return { eligible: false };
  }
  // Exact equality (`!==`): a fresh install has identical timestamps; any
  // APK upgrade moves `lastUpdateTime` even if the device clock moved back.
  if (updatedAt !== installedAt) {
    return { eligible: false };
  }
  return { eligible: true, installedAt };
}
