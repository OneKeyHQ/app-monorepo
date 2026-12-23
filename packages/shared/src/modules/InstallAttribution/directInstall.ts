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

export type { IDirectInstallChannel };

export const DIRECT_INSTALL_STORAGE_KEY = 'install_attr_direct_v1';
export const MAX_DIRECT_INSTALL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_DIRECT_INSTALL_CLOCK_SKEW_MS = 60 * 60 * 1000;
export const DIRECT_INSTALL_UTM_SOURCE = 'official_website';
export const DIRECT_INSTALL_UTM_MEDIUM = 'direct_download';
export const DIRECT_INSTALL_ATTRIBUTION_SOURCE =
  'direct_install_inferred' as const;

const DIRECT_INSTALL_CHANNELS: ReadonlySet<IDirectInstallChannel> = new Set([
  'win',
  'macosARM',
  'macosX86',
  'apk',
]);

export type IDirectInstallPendingRecord = {
  schemaVersion: 1;
  status: 'pending';
  channel: IDirectInstallChannel;
  installedAt: number;
  insertId: string;
};

export type IDirectInstallAttributionRecord =
  | IDirectInstallPendingRecord
  | {
      schemaVersion: 1;
      status: 'reported' | 'skipped';
      channel: IDirectInstallChannel;
    };

export type IDirectInstallFreshEvaluation =
  | { eligible: true; installedAt: number }
  | { eligible: false };

export interface IDirectInstallAttributionSource {
  channel: IDirectInstallChannel;
  evaluateFreshInstall: () => Promise<IDirectInstallFreshEvaluation>;
  hasPostResetSuppression?: () => Promise<boolean>;
  now?: () => number;
  generateId?: () => string;
  isMasked?: () => boolean;
  sendReport?: (params: IDirectInstallAttributionParams) => Promise<void>;
}

let inFlightTask: Promise<void> | undefined;
let queuedSource: IDirectInstallAttributionSource | undefined;
let queuedPendingOnly = true;

export function getDirectInstallChannel(
  env: Partial<
    Pick<
      typeof platformEnv,
      'appChannel' | 'isE2E' | 'isNative' | 'isNativeMainThread'
    >
  > = platformEnv,
): IDirectInstallChannel | undefined {
  if (env.isE2E || (env.isNative && !env.isNativeMainThread)) {
    return undefined;
  }
  const { appChannel } = env;
  if (
    appChannel &&
    DIRECT_INSTALL_CHANNELS.has(appChannel as IDirectInstallChannel)
  ) {
    return appChannel as IDirectInstallChannel;
  }
  return undefined;
}

export function isWithinDirectInstallWindow(
  installedAt: number,
  now: number,
): boolean {
  return (
    Number.isFinite(installedAt) &&
    installedAt > 0 &&
    now - installedAt <= MAX_DIRECT_INSTALL_AGE_MS &&
    installedAt - now <= MAX_DIRECT_INSTALL_CLOCK_SKEW_MS
  );
}

function parseRecord(raw: string): IDirectInstallAttributionRecord | 'invalid' {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'invalid';
  }
  if (!parsed || typeof parsed !== 'object') {
    return 'invalid';
  }
  const obj = parsed as Record<string, unknown>;
  if (
    obj.schemaVersion !== 1 ||
    typeof obj.channel !== 'string' ||
    !DIRECT_INSTALL_CHANNELS.has(obj.channel as IDirectInstallChannel)
  ) {
    return 'invalid';
  }
  const channel = obj.channel as IDirectInstallChannel;
  if (obj.status === 'reported' || obj.status === 'skipped') {
    return { schemaVersion: 1, status: obj.status, channel };
  }
  if (
    obj.status === 'pending' &&
    typeof obj.installedAt === 'number' &&
    Number.isFinite(obj.installedAt) &&
    obj.installedAt > 0 &&
    typeof obj.insertId === 'string' &&
    obj.insertId.length > 0 &&
    obj.insertId.length <= 128
  ) {
    return {
      schemaVersion: 1,
      status: 'pending',
      channel,
      installedAt: obj.installedAt,
      insertId: obj.insertId,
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

function isTravelModeBlocking(): boolean {
  if (travelModeManager.isMaskingDataSync()) {
    return true;
  }
  const state = travelModeManager.getRuntimeStateSync?.();
  return state !== undefined && state !== 'inactive';
}

async function deliverPendingRecord(
  record: IDirectInstallPendingRecord,
  sendReport: (params: IDirectInstallAttributionParams) => Promise<void>,
  isMasked: () => boolean,
): Promise<void> {
  if (isMasked()) {
    return;
  }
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

async function checkPostResetSuppression(
  source: IDirectInstallAttributionSource,
): Promise<'suppressed' | 'clear' | 'error'> {
  if (!source.hasPostResetSuppression) {
    return 'clear';
  }
  try {
    return (await source.hasPostResetSuppression()) ? 'suppressed' : 'clear';
  } catch {
    return 'error';
  }
}

async function runDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
  { pendingOnly }: { pendingOnly: boolean },
): Promise<void> {
  const isMasked = source.isMasked ?? isTravelModeBlocking;
  if (isMasked()) {
    return;
  }

  const now = (source.now ?? Date.now)();
  const sendReport = source.sendReport ?? defaultSendReport;
  const raw = await appStorage.getItem(DIRECT_INSTALL_STORAGE_KEY);

  if (raw !== null && raw !== undefined) {
    const existing = parseRecord(raw);
    if (existing === 'invalid' || existing.status !== 'pending') {
      return;
    }
    const suppression = await checkPostResetSuppression(source);
    if (suppression === 'error') {
      return;
    }
    if (
      suppression === 'suppressed' ||
      !isWithinDirectInstallWindow(existing.installedAt, now)
    ) {
      await writeRecord({
        schemaVersion: 1,
        status: 'skipped',
        channel: existing.channel,
      });
      return;
    }
    await deliverPendingRecord(existing, sendReport, isMasked);
    return;
  }

  if (pendingOnly) {
    return;
  }

  const suppression = await checkPostResetSuppression(source);
  if (suppression === 'error') {
    return;
  }
  if (suppression === 'suppressed') {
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
  const pendingRecord: IDirectInstallPendingRecord = {
    schemaVersion: 1,
    status: 'pending',
    channel: source.channel,
    installedAt: evaluation.installedAt,
    insertId: `direct_install:${generateId()}`,
  };

  // Persist pending state BEFORE sending so offline retries reuse the exact
  // same $insertId and $timestamp after one-shot first-launch signals clear.
  await writeRecord(pendingRecord);
  await deliverPendingRecord(pendingRecord, sendReport, isMasked);
}

function scheduleDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
  pendingOnly: boolean,
): Promise<void> {
  if (inFlightTask) {
    queuedSource = source;
    queuedPendingOnly = queuedPendingOnly && pendingOnly;
    return inFlightTask;
  }
  const run = async () => {
    let nextSource: IDirectInstallAttributionSource | undefined = source;
    let nextPendingOnly = pendingOnly;
    while (nextSource) {
      const currentSource = nextSource;
      const currentPendingOnly = nextPendingOnly;
      nextSource = undefined;
      nextPendingOnly = true;
      try {
        await runDirectInstallAttribution(currentSource, {
          pendingOnly: currentPendingOnly,
        });
      } catch (error) {
        if (!queuedSource) {
          throw error;
        }
      }
      if (queuedSource) {
        nextSource = queuedSource;
        nextPendingOnly = queuedPendingOnly;
        queuedSource = undefined;
        queuedPendingOnly = true;
      }
    }
  };
  inFlightTask = run().finally(() => {
    inFlightTask = undefined;
    queuedSource = undefined;
    queuedPendingOnly = true;
  });
  return inFlightTask;
}

export function reportDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
): Promise<void> {
  return scheduleDirectInstallAttribution(source, false);
}

export function retryPendingDirectInstallAttribution(
  source: IDirectInstallAttributionSource,
): Promise<void> {
  return scheduleDirectInstallAttribution(source, true);
}

/**
 * Evaluates Android direct APK fresh-install proof using:
 * 1. Installer package guard (rejects Google Play & Huawei AppGallery)
 * 2. Builtin-bundle proof (rejects active OTA bundles or version mismatch)
 * 3. Residual `.onekey_first_launch_reset` marker guard
 * 4. Native `isFirstLaunch()` (fails closed on legacy shells lacking the API)
 * 5. `firstInstallTime === lastUpdateTime` from PackageManager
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
  const hasConcreteBuiltinVersion =
    Boolean(normalizedBuiltinVersion) && normalizedBuiltinVersion !== '0';
  if (
    (!isDev && (!hasConcreteBuiltinVersion || !normalizedCurrentVersion)) ||
    (hasConcreteBuiltinVersion &&
      normalizedCurrentVersion &&
      normalizedCurrentVersion !== normalizedBuiltinVersion)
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
