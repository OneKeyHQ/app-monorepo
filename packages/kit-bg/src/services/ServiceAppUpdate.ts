// cspell:ignore OCDS
import { Mutex } from 'async-mutex';
import semver from 'semver';

import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import type {
  IAppUpdateInfo,
  IFeaturedChangelog,
  IPendingInstallTask,
  IResponseAppUpdateInfo,
} from '@onekeyhq/shared/src/appUpdate';
import {
  APP_UPDATE_DOWNLOAD_ENTRY_STATUSES,
  APP_UPDATE_FAILED_STATUSES,
  APP_UPDATE_IN_FLIGHT_STATUSES,
  EAppUpdateStatus,
  EPendingInstallTaskAction,
  EPendingInstallTaskStatus,
  EPendingInstallTaskType,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isAutoUpdateStrategy,
  isFirstLaunchAfterUpdated,
  isStoreUpdateChannel,
  normalizeFeaturedChangelog,
  resolveUpdateDecision,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  type CommandMessage,
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
  createCommandHost,
  createOwner,
  runFromSnapshot,
  runSnapshotResult,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  type IRecoveryStep,
  eventName,
  isMatchingDownloadedRelease,
  recoverySteps,
  retryEvidence,
  sameSha256,
  sameUpdateArtifact,
  shouldDownloadRelease,
  stateName,
  wireMode,
} from '@onekeyhq/shared/src/appUpdate/policy';
import {
  type EDesktopUpdateArch,
  isAllowedDesktopUpdateUrl,
  matchesLinuxAppImageArch,
  parseDesktopUpdateArch,
} from '@onekeyhq/shared/src/appUpdate/type';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { buildServiceEndpoint } from '@onekeyhq/shared/src/config/appConfig';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import loggerUtils from '@onekeyhq/shared/src/logger/utils';
import type { IUpdateDownloadedEvent } from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import {
  AppUpdate,
  BundleUpdate,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import {
  EUpdateErrorCode,
  type IUpdateErrorDTO,
  getUpdateError,
  getUpdateErrorI18nKey,
  isRetryableUpdateError,
  normalizeUpdateErrorDTO,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import {
  EAppUpdatePackageAvailabilityStatus,
  type IAppUpdatePackageAvailability,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getRequestHeaders } from '@onekeyhq/shared/src/request/Interceptor';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import type { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';
import { memoizee } from '@onekeyhq/shared/src/utils/cacheUtils';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';
import { EBatchTxSignStatus } from '@onekeyhq/shared/types/batchTxSign';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import { batchTxSignAtom, settingsPersistAtom } from '../states/jotai/atoms';
import { devSettingsPersistAtom } from '../states/jotai/atoms/devSettings';

import {
  checkDesktopRecovery,
  reconcileForeground,
} from './appUpdateForeground';
import { queueBuiltin, recoverUpdateQueue } from './appUpdateQueue';
import {
  commandStorage,
  completionStore,
  launchStorage,
  markQuitRevocation,
  readTask,
  retireTransferCommandSessions,
  retireUnapprovedTask,
  updateStore,
  withQuitRevocation,
} from './appUpdateStorage';
import ServiceBase from './ServiceBase';
import {
  APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX,
  FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX,
  MAX_FULL_FLOW_RETRY,
  PLACEHOLDER_SIGNATURE,
  getMatchingInstallerUrl,
  getPendingInstallTask,
  getTargetKey,
  isForwardBundleSwitch,
  pendingTaskMatches,
  readNativeBuildIdentity,
  replacePendingTask,
} from './servicePendingInstallTask';

let syncTimerId: ReturnType<typeof setTimeout>;
let downloadTimeoutId: ReturnType<typeof setTimeout>;
let failedRecoveryTimerId: ReturnType<typeof setTimeout>;
let firstLaunch = true;

// ---------------------------------------------------------------------------
// Failed-recovery retry tracking
// ---------------------------------------------------------------------------
// Native positional RPC serializes absent array elements as null.
function ownsAttempt(info: IAppUpdateInfo, attemptId?: string | null) {
  return (
    (info.currentUpdateAttemptId ?? undefined) === (attemptId ?? undefined)
  );
}

function matchesFailedPackageSnapshot(
  current: IAppUpdateInfo,
  snapshot: IAppUpdateInfo,
) {
  return (
    current.status === snapshot.status &&
    current.currentUpdateAttemptId === snapshot.currentUpdateAttemptId &&
    current.latestVersion === snapshot.latestVersion &&
    current.jsBundleVersion === snapshot.jsBundleVersion &&
    current.downloadUrl === snapshot.downloadUrl &&
    sameSha256(current.sha256, snapshot.sha256) &&
    current.sha512 === snapshot.sha512 &&
    sameSha256(current.jsBundle?.sha256, snapshot.jsBundle?.sha256) &&
    current.downloadedEvent?.latestVersion ===
      snapshot.downloadedEvent?.latestVersion &&
    current.downloadedEvent?.bundleVersion ===
      snapshot.downloadedEvent?.bundleVersion &&
    current.downloadedEvent?.downloadUrl ===
      snapshot.downloadedEvent?.downloadUrl &&
    sameSha256(
      current.downloadedEvent?.sha256,
      snapshot.downloadedEvent?.sha256,
    ) &&
    current.downloadedEvent?.sha512 === snapshot.downloadedEvent?.sha512
  );
}

type IReleaseSyncOptions = {
  isManualCheck?: boolean;
  // Fire-and-forget callers bypass the cache but have no UI to present a force response.
  background?: boolean;
  allowInFlightDiffMetadataRefresh?: boolean;
};

type IReleasePolicy = {
  decision: ReturnType<typeof resolveUpdateDecision>;
  releaseInfo: IResponseAppUpdateInfo;
};

// A zero bundle count says nothing about the installed shell. Route ordinary
// refreshes through the regular release publisher unless an OTA actually exists.
function hasWithdrawableBundle(
  info: IAppUpdateInfo,
  task?: IPendingInstallTask,
) {
  if (task) {
    return (
      task.type === EPendingInstallTaskType.jsBundleSwitch &&
      task.targetAppVersion === platformEnv.version &&
      task.targetBundleVersion !== '0' &&
      !task.restartOnly
    );
  }
  return (
    info.latestVersion === platformEnv.version &&
    !!info.jsBundleVersion &&
    info.jsBundleVersion !== String(platformEnv.bundleVersion)
  );
}

function forceRelaxationFacts(
  current: IAppUpdateInfo,
  { decision, releaseInfo }: IReleasePolicy,
) {
  return {
    kind: decision.decision,
    forced: current.updateStrategy === EUpdateStrategy.force,
    known: releaseInfo.updateStrategy !== undefined,
    nextForce: releaseInfo.updateStrategy === EUpdateStrategy.force,
  };
}

function matchesExpectedUpdateSnapshot(
  current: IAppUpdateInfo,
  expected: IAppUpdateInfo,
) {
  return (
    current.updateStrategy === expected.updateStrategy &&
    matchesUpdateSnapshotExceptStrategy(current, expected)
  );
}

function matchesUpdateSnapshotExceptStrategy(
  current: IAppUpdateInfo,
  expected: IAppUpdateInfo,
) {
  return (
    matchesFailedPackageSnapshot(current, expected) &&
    Object.is(current.readyAt, expected.readyAt) &&
    current.isRollbackTarget === expected.isRollbackTarget &&
    current.fileSize === expected.fileSize &&
    current.jsBundle?.signature === expected.jsBundle?.signature &&
    current.jsBundle?.fileSize === expected.jsBundle?.fileSize &&
    current.jsBundle?.diffFileSize === expected.jsBundle?.diffFileSize &&
    current.storeUrl === expected.storeUrl &&
    current.jsBundle?.diffDownloadUrl === expected.jsBundle?.diffDownloadUrl &&
    sameSha256(current.jsBundle?.diffSha256, expected.jsBundle?.diffSha256) &&
    current.jsBundle?.diffSignature === expected.jsBundle?.diffSignature &&
    current.downloadedEvent?.diffDownloadUrl ===
      expected.downloadedEvent?.diffDownloadUrl &&
    sameSha256(
      current.downloadedEvent?.diffSha256,
      expected.downloadedEvent?.diffSha256,
    ) &&
    current.downloadedEvent?.diffSignature ===
      expected.downloadedEvent?.diffSignature &&
    current.jsBundle?.downloadUrl === expected.jsBundle?.downloadUrl &&
    current.downloadedEvent?.signature === expected.downloadedEvent?.signature
  );
}

function matchesRecoverySnapshot(
  current: IAppUpdateInfo,
  expected: IAppUpdateInfo,
) {
  return (
    matchesExpectedUpdateSnapshot(current, expected) &&
    current.updateError?.code === expected.updateError?.code &&
    current.updateError?.httpStatus === expected.updateError?.httpStatus &&
    current.updateError?.step === expected.updateError?.step
  );
}

function clearDesktopAppShellTarget(info: IAppUpdateInfo): IAppUpdateInfo {
  return {
    ...info,
    status: EAppUpdateStatus.done,
    updateStrategy: EUpdateStrategy.manual,
    downloadUrl: undefined,
    storeUrl: undefined,
    sha256: undefined,
    sha512: undefined,
    fileSize: undefined,
    downloadedEvent: undefined,
    errorText: undefined,
    updateError: undefined,
    readyAt: undefined,
    installSource: undefined,
    blockedDownloadUrl: undefined,
    updateAt: Date.now(),
  };
}

// Attempts reset on restart. The freeze and ignored target survive in the atom.
const failedRecoveryRetryCount = new Map<string, number>();
const MAX_FAILED_RECOVERY_RETRY = Machine.rules.Limits({ kind: 'Recovery' });
const FAILED_RECOVERY_FREEZE_MS =
  Machine.rules.Limits({ kind: 'FreezeHours' }) * 60 * 60 * 1000;
const FAILED_RECOVERY_IGNORE_TTL_MS =
  Machine.rules.Limits({ kind: 'IgnoreDays' }) * 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Download attempt budget
// ---------------------------------------------------------------------------
// The in-memory retry loop (updateRetry.ts) bounds attempts WITHIN a single
// invocation. This service-instance counter adds a bound across invocations,
// while a cold restart creates a new service instance and a fresh budget.
// Keep the former storage key only so reset can remove stale MMKV data written
// by an earlier bundle; it is never read or written by the gate.
const DOWNLOAD_ATTEMPT_BUDGET_STORAGE_KEY =
  'onekey_app_update_download_attempt_budget';
// Service-instance give-up threshold. Distinct from updateRetry's
// per-invocation cap: this counts attempts across retry-loop invocations within
// one bg service instance. A cold restart creates a fresh budget. There is no
// wall-clock deadline because idle time must not abandon a resumable partial.
const DOWNLOAD_INSTANCE_MAX_ATTEMPTS = Machine.rules.Limits({
  kind: 'Attempts',
});

interface IDownloadAttemptBudgetRecord {
  targetKey: string;
  attemptCount: number;
  firstAttemptAt: number;
  nativeRuntimeKey?: string;
}

export interface IDownloadAttemptBudgetResult {
  targetKey: string;
  attemptCount: number;
  firstAttemptAt: number;
  // True once the service-instance attempt count is exhausted: the caller must
  // stop retrying and surface a terminal outcome.
  givenUp: boolean;
  // Populated when givenUp, for the terminal reason.
  reason?: 'maxAttempts';
}

// Exposed for tests only — clears volatile retry counters.
export function resetFailedRecoveryRetryCount() {
  failedRecoveryRetryCount.clear();
}

// Exposed for tests only — resets volatile first-launch state.
export function resetFirstLaunchForTest() {
  firstLaunch = true;
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  return String(value);
}

// ---------------------------------------------------------------------------
// OTA funnel telemetry (fire-and-forget, never blocks the update flow)
// ---------------------------------------------------------------------------
type IOtaTelemetryEvent =
  | 'DOWNLOAD_START'
  | 'DOWNLOAD_SUCCESS'
  | 'DOWNLOAD_FAILED'
  | 'VERIFY_SUCCESS'
  | 'VERIFY_FAILED'
  | 'INSTALL_SUCCESS'
  | 'INSTALL_FAILED';

// Must match the server-side OtaErrorCode whitelist
type IOtaTelemetryErrorCode =
  | 'NETWORK_TIMEOUT'
  | 'DOWNLOAD_HTTP_ERROR'
  | 'DISK_SPACE_INSUFFICIENT'
  | 'SHA256_MISMATCH'
  | 'UNZIP_OR_FILE_CORRUPT'
  | 'SIGNATURE_INVALID'
  | 'INSTALL_OR_APPLY_ERROR'
  | 'STARTUP_ROLLBACK'
  | 'UNKNOWN_ERROR';

const OTA_TELEMETRY_TIMEOUT_MS = 3000;
const OTA_TELEMETRY_SAMPLE_MAX_LENGTH = 180;

function mapDownloadErrorToOtaCode(
  error?: IUpdateErrorDTO,
): IOtaTelemetryErrorCode {
  switch (error?.code) {
    case EUpdateErrorCode.timeout:
      return 'NETWORK_TIMEOUT';
    case EUpdateErrorCode.networkError:
    case EUpdateErrorCode.httpError:
    case EUpdateErrorCode.packageMissing:
      return 'DOWNLOAD_HTTP_ERROR';
    case EUpdateErrorCode.storageError:
      return 'DISK_SPACE_INSUFFICIENT';
    case EUpdateErrorCode.integrityFailed:
      return 'UNZIP_OR_FILE_CORRUPT';
    default:
      return 'UNKNOWN_ERROR';
  }
}

export function resolveVerifyErrorCode(
  error: unknown,
  defaultCode: 'SIGNATURE_INVALID' | 'SHA256_MISMATCH',
): IOtaTelemetryErrorCode {
  let rawCode = '';
  if (typeof error === 'object' && error !== null && 'code' in error) {
    rawCode = String((error as { code?: unknown }).code ?? '');
  } else if (typeof error === 'string') {
    rawCode = error;
  }
  switch (rawCode) {
    case EUpdateErrorCode.packageMissing:
    case 'packageMissing':
      return 'UNZIP_OR_FILE_CORRUPT';
    case EUpdateErrorCode.httpError:
    case EUpdateErrorCode.networkError:
    case 'responseNot200':
    case 'RESPONSE_NOT_200':
      return 'DOWNLOAD_HTTP_ERROR';
    case EUpdateErrorCode.storageError:
    case 'storageError':
      return 'DISK_SPACE_INSUFFICIENT';
    case EUpdateErrorCode.timeout:
    case 'downloadTimeout':
    case 'DOWNLOAD_TIMEOUT':
    case 'timeout':
      return 'NETWORK_TIMEOUT';
    case EUpdateErrorCode.integrityFailed:
    case 'sha256Mismatch':
    case 'SHA256_MISMATCH':
      return 'SHA256_MISMATCH';
    case EUpdateErrorCode.securityRejected:
    case 'ascVerifyFailed':
    case 'ASC_VERIFY_FAILED':
      return 'SIGNATURE_INVALID';
    default:
      return defaultCode;
  }
}

function extractUpdateErrorDTO(
  error: unknown,
  step: 'verifyASC' | 'verifyPackage' | 'install',
): IUpdateErrorDTO {
  const normalized = normalizeUpdateErrorDTO(error, step);
  if (normalized.code !== EUpdateErrorCode.unknown) {
    return normalized;
  }
  return getUpdateError(error, step);
}

// Structured, PII-free error sample: normalized code/step/httpStatus only
function buildOtaErrorSample(error?: IUpdateErrorDTO): string | undefined {
  if (!error) return undefined;
  return [error.code, error.step, error.httpStatus]
    .filter((part) => part !== undefined && part !== null)
    .join(':');
}

function normalizeOptionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function hasJsBundleDiffRepair(
  prev: IAppUpdateInfo,
  nextJsBundle: IResponseAppUpdateInfo['jsBundle'] | undefined,
): boolean {
  const prevDiffUrl =
    prev.downloadedEvent?.diffDownloadUrl ||
    prev.jsBundle?.diffDownloadUrl ||
    undefined;
  if (!prevDiffUrl) return false;
  const nextDiffUrl = nextJsBundle?.diffDownloadUrl || undefined;
  if (!nextDiffUrl) return true;
  const prevDiffSha256 =
    prev.downloadedEvent?.diffSha256 || prev.jsBundle?.diffSha256 || undefined;
  const prevDiffSignature =
    prev.downloadedEvent?.diffSignature ||
    prev.jsBundle?.diffSignature ||
    undefined;
  return (
    prevDiffSha256 !== (nextJsBundle?.diffSha256 || undefined) ||
    prevDiffSignature !== (nextJsBundle?.diffSignature || undefined)
  );
}

// The background heap serializes claims, including across service replacement.
// Persist only the opaque owner and deadline, never download or account data.
const installerMutex = new Mutex();
const INSTALLER_KEY = 'app-update:ui-installer:v1';
const INSTALLER_TTL_MS = 120_000;
const installerWaiters = new Set<() => void>();
let activeTaskCalls = 0;

// Register under the same mutex as release, then wait outside it. A timer
// also wakes a new BG heap whose predecessor cannot notify it.
function waitForInstaller(expires: number) {
  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      installerWaiters.delete(wake);
      resolve();
    };
    timer = setTimeout(wake, Math.max(0, expires - Date.now()));
    installerWaiters.add(wake);
  });
}

async function readInstallerLease() {
  const value = await appStorage.getItem(INSTALLER_KEY);
  if (!value) return undefined;
  const [deadline, id] = value.split(':');
  const expires = Number(deadline);
  const now = Date.now();
  // A renderer reload shares the Electron main process. Only a later main
  // process proves the previous installer cannot still own this lease.
  const start = platformEnv.isDesktop
    ? globalThis.desktopApi?.processStartAt
    : undefined;
  const issued = expires - INSTALLER_TTL_MS;
  const earliest = start && Number.isFinite(start) ? start : 0;
  return id && expires > now && issued >= earliest && issued <= now
    ? { id, expires }
    : undefined;
}

async function readUiInstaller() {
  return (await readInstallerLease())?.id;
}

async function writeUiInstaller(id: string) {
  const expires = Date.now() + INSTALLER_TTL_MS;
  await appStorage.setItem(INSTALLER_KEY, id ? `${expires}:${id}` : '');
  return id && (await readUiInstaller()) === id ? expires : undefined;
}

@backgroundClass()
class ServiceAppUpdate extends ServiceBase {
  private releaseGeneration = 0;
  private configGeneration = 0;
  private releaseCommitMutex = new Mutex();
  private appShellTargetMutex = new Mutex();

  constructor({ backgroundApi }: { backgroundApi: any }) {
    super({ backgroundApi });
  }

  private isResetting = false;

  // Synchronous handoff flag consumed on entry to fetchAppUpdateInfo() so an
  // explicit 401/403 retry refresh can adopt same-target diff replacement or
  // disablement while ordinary polling keeps in-flight diff identity intact.
  private nextFetchAllowInFlightDiffRefresh = false;

  // Session-level dedupe: one report per target + event + errorCode per runtime
  private reportedOtaTelemetryKeys = new Set<string>();

  private async postOtaTelemetry(params: {
    event: IOtaTelemetryEvent;
    appInfo?: IAppUpdateInfo;
    category?: 'fullUpdate' | 'hotUpdate';
    targetVersion?: string;
    bundleVersion?: number;
    errorCode?: IOtaTelemetryErrorCode;
    errorSample?: string;
  }): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dedupeKey: string | undefined;
    try {
      let category = params.category;
      let targetVersion = params.targetVersion;
      let bundleVersion = params.bundleVersion;

      if (!category || !targetVersion) {
        const info = params.appInfo ?? (await updateStore.get());
        targetVersion = targetVersion ?? info.latestVersion;
        if (!targetVersion) return;
        const bundleVersionNum = normalizeOptionalNumber(info.jsBundleVersion);
        // Skip reporting upgrade funnel completion when the launch is actually
        // completing a rollback (either to built-in bundle 0 or to an older
        // positive hot-update bundle), avoiding false upgrade completion noise.
        if (
          params.event === 'INSTALL_SUCCESS' &&
          (info.isRollbackTarget ||
            (info.jsBundleVersion !== undefined && bundleVersionNum === 0))
        ) {
          return;
        }
        // On first launch after a hot update is applied, APP_BUNDLE_VERSION
        // equals info.jsBundleVersion so getUpdateFileType(info) returns
        // appShell; check persisted jsBundleVersion > 0 when latestVersion matches
        // current app version to keep hotUpdate classification.
        const isHot =
          getUpdateFileType(info) === EUpdateFileType.jsBundle ||
          (Boolean(bundleVersionNum && bundleVersionNum > 0) &&
            info.latestVersion === platformEnv.version);
        bundleVersion = isHot ? bundleVersionNum : undefined;
        category = isHot ? 'hotUpdate' : 'fullUpdate';
      } else {
        bundleVersion =
          category === 'hotUpdate'
            ? normalizeOptionalNumber(bundleVersion)
            : undefined;
      }

      dedupeKey = [
        category,
        targetVersion,
        bundleVersion ?? 0,
        params.event,
        params.errorCode ?? '',
      ].join(':');
      if (this.reportedOtaTelemetryKeys.has(dedupeKey)) return;
      this.reportedOtaTelemetryKeys.add(dedupeKey);

      const client = await this.getRawDataClient(EServiceEndpointEnum.Utility);
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), OTA_TELEMETRY_TIMEOUT_MS);
      await client.post(
        '/utility/v1/app-update/telemetry',
        {
          category,
          targetVersion,
          bundleVersion,
          event: params.event,
          errorCode: params.errorCode,
          errorSample: params.errorSample?.slice(
            0,
            OTA_TELEMETRY_SAMPLE_MAX_LENGTH,
          ),
        },
        { signal: controller.signal, timeout: OTA_TELEMETRY_TIMEOUT_MS },
      );
    } catch {
      if (dedupeKey) {
        this.reportedOtaTelemetryKeys.delete(dedupeKey);
      }
      // Telemetry must never affect the update flow
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private reportOtaTelemetry(params: {
    event: IOtaTelemetryEvent;
    appInfo?: IAppUpdateInfo;
    category?: 'fullUpdate' | 'hotUpdate';
    targetVersion?: string;
    bundleVersion?: number;
    errorCode?: IOtaTelemetryErrorCode;
    errorSample?: string;
  }): void {
    void this.postOtaTelemetry(params);
  }

  @backgroundMethod()
  public async reportOtaInstallFailure(
    paramsOrAppInfo?:
      | {
          category: 'fullUpdate' | 'hotUpdate';
          targetVersion: string;
          bundleVersion?: number;
          errorCode?: 'INSTALL_OR_APPLY_ERROR' | 'STARTUP_ROLLBACK';
          errorSample?: string;
        }
      | IAppUpdateInfo,
    error?: unknown,
  ): Promise<void> {
    if (
      paramsOrAppInfo &&
      typeof paramsOrAppInfo === 'object' &&
      'category' in paramsOrAppInfo &&
      'targetVersion' in paramsOrAppInfo
    ) {
      await this.postOtaTelemetry({
        event: 'INSTALL_FAILED',
        category: paramsOrAppInfo.category,
        targetVersion: paramsOrAppInfo.targetVersion,
        bundleVersion: paramsOrAppInfo.bundleVersion,
        errorCode: paramsOrAppInfo.errorCode ?? 'INSTALL_OR_APPLY_ERROR',
        errorSample: paramsOrAppInfo.errorSample,
      });
      return;
    }
    const appInfo = paramsOrAppInfo as IAppUpdateInfo | undefined;
    const safeError =
      error !== undefined ? extractUpdateErrorDTO(error, 'install') : undefined;
    if (safeError?.code === EUpdateErrorCode.cancelled) {
      return;
    }
    await this.postOtaTelemetry({
      event: 'INSTALL_FAILED',
      appInfo,
      errorCode: 'INSTALL_OR_APPLY_ERROR',
      errorSample: buildOtaErrorSample(safeError),
    });
  }

  updateAt = 0;

  cachedUpdateInfo: IResponseAppUpdateInfo | undefined;

  private downloadAttemptBudget: IDownloadAttemptBudgetRecord | undefined;

  private get pendingInstallTaskService() {
    const service = this.backgroundApi.servicePendingInstallTask;
    if (!service) {
      throw new OneKeyLocalError('servicePendingInstallTask is not available');
    }
    return service;
  }

  private buildTaskLogFields(
    task?: Partial<IPendingInstallTask> | null,
  ): Record<string, unknown> {
    return {
      taskId: task?.taskId ?? null,
      revision: task?.revision ?? null,
      action: task?.action ?? null,
      targetAppVersion: task?.targetAppVersion ?? null,
      targetBundleVersion: task?.targetBundleVersion ?? null,
      retryCount: task?.retryCount ?? null,
      nextRetryAt: task?.nextRetryAt ?? null,
    };
  }

  // Schedule a pending task with targetBundleVersion="0" to rollback to
  // the builtin bundle on next cold start.  executeBundleSwitchTask will
  // detect the missing bundle and fall into the existing builtin fallback
  // path: resetToBuiltInBundle → checkpoint → restart.
  // Returns true if the task was scheduled, false if skipped.
  private async scheduleRollbackToBuiltinTask({
    policy,
    existingTask,
    withdraw,
    reason,
    requestSeq,
    appVersion,
  }: {
    policy: IReleasePolicy;
    existingTask?: IPendingInstallTask;
    withdraw: boolean;
    reason: string;
    requestSeq: number;
    appVersion: string;
  }): Promise<boolean> {
    defaultLogger.app.appUpdate.log(
      `fetchAppUpdateInfo: ${reason} — scheduling rollback to builtin for next cold start`,
    );
    // A pending OTA can be claimed during the native probe. Retire that
    // revision first, but keep an unqueued snapshot subject to the final CAS.
    let expected = existingTask;
    if (withdraw && existingTask) {
      if (!(await this.withdrawBundleRelease(policy, existingTask)))
        return false;
      expected = undefined;
    }
    const { nativeAppVersion, nativeBuildNumber, unavailable } =
      await readNativeBuildIdentity();
    if (unavailable) {
      if (withdraw && !existingTask) await this.withdrawBundleRelease(policy);
      return false;
    }
    const now = Date.now();
    const rollback: IPendingInstallTask = {
      taskId: `jsbundle:${appVersion}:builtin`,
      revision: requestSeq,
      action: EPendingInstallTaskAction.switchBundle,
      type: EPendingInstallTaskType.jsBundleSwitch,
      targetAppVersion: appVersion,
      targetBundleVersion: '0',
      scheduledEnvAppVersion: nativeAppVersion || platformEnv.version || '',
      scheduledEnvBundleVersion: String(platformEnv.bundleVersion || ''),
      scheduledEnvBuildNumber: nativeBuildNumber || '',
      createdAt: now,
      expiresAt: now + timerUtils.getTimeDurationMs({ day: 7 }),
      retryCount: 0,
      status: EPendingInstallTaskStatus.pending,
      payload: {
        appVersion,
        bundleVersion: '0',
        signature: PLACEHOLDER_SIGNATURE,
      },
    };
    return withQuitRevocation(() =>
      this.withdrawBundleRelease(policy, expected, rollback),
    );
  }

  // Called under appShellTargetMutex. An empty OTA list only retires the
  // current app's OTA unless a builtin rollback must take the install slot.
  private async withdrawBundleRelease(
    policy: IReleasePolicy,
    task?: IPendingInstallTask,
    rollback?: IPendingInstallTask,
  ) {
    const snapshot = await updateStore.get();
    if (!pendingTaskMatches(task) || task?.restartOnly) return false;
    const currentBundle = hasWithdrawableBundle(snapshot);
    if (!rollback && !hasWithdrawableBundle(snapshot, task)) return false;
    let expected = task;
    if (
      rollback &&
      platformEnv.isDesktop &&
      getUpdateFileType(snapshot) === EUpdateFileType.appShell &&
      snapshot.downloadedEvent?.downloadUrl
    ) {
      if (task?.type === EPendingInstallTaskType.appInstall) {
        if (task.status !== EPendingInstallTaskStatus.pending) return false;
        expected = markQuitRevocation(task, 'withdraw');
        if (!expected) return false;
      }
      await AppUpdate.prepareQuitInstall?.(undefined, {
        latestVersion: snapshot.latestVersion,
        downloadUrl: snapshot.downloadedEvent.downloadUrl,
      });
    }
    let committed = false;
    await updateStore.set((prev) => {
      if (!matchesExpectedUpdateSnapshot(prev, snapshot)) return prev;
      if (!replacePendingTask(expected, rollback)) return prev;
      committed = true;
      const next = Machine.flow(
        'RelaxForce',
        forceRelaxationFacts(prev, policy),
        {
          false: () => prev,
          true: () => ({
            ...prev,
            updateStrategy: policy.releaseInfo.updateStrategy,
            updateAt: Date.now(),
          }),
        },
      );
      if (!rollback && !currentBundle) return next;
      return {
        ...next,
        status: EAppUpdateStatus.done,
        jsBundleVersion: undefined,
        jsBundle: undefined,
        downloadedEvent: undefined,
        currentUpdateAttemptId: undefined,
        readyAt: undefined,
        installSource: undefined,
        isRollbackTarget: false,
        errorText: undefined,
        updateError: undefined,
        updateAt: Date.now(),
      };
    });
    if (committed && (rollback || currentBundle)) {
      clearTimeout(downloadTimeoutId);
      clearTimeout(failedRecoveryTimerId);
      this.recoveryOffer = undefined;
      if (
        APP_UPDATE_IN_FLIGHT_STATUSES.has(snapshot.status) ||
        snapshot.currentUpdateAttemptId
      ) {
        await retireTransferCommandSessions();
        appEventBus.emit(EAppEventBusNames.CancelAppUpdateTransfer, undefined);
      }
    }
    return committed;
  }

  private async nextRequestSeq() {
    return this.pendingInstallTaskService.nextRequestSeq();
  }

  private async cleanupUpdateControlState() {
    await this.pendingInstallTaskService.cleanupUpdateControlState();
  }

  private async shouldSkipTargetByControl(
    targetKey: string,
    traceId: string,
    requestSeq: number,
    emitLog = true,
    options?: { isForceUpdate?: boolean },
  ) {
    return this.pendingInstallTaskService.shouldSkipTargetByControl(
      targetKey,
      traceId,
      requestSeq,
      emitLog,
      options,
    );
  }

  private async syncPendingInstallTaskWithReleaseInfo(args: {
    releaseInfo: IResponseAppUpdateInfo | undefined;
    requestSeq: number;
    traceId: string;
    stage: 'fetch' | 'ready_to_install';
    appInfo?: Awaited<ReturnType<typeof updateStore.get>>;
  }) {
    return this.pendingInstallTaskService.syncPendingInstallTaskWithReleaseInfo(
      args,
    );
  }

  // Compute the target key from atom state.  Must produce the same key that
  // buildPendingAppShellTask / buildPendingJsBundleTask would produce so that
  // freeze/ignore checks are consistent across the download gate (here) and
  // the pending-task engine.
  private computeUpdateTargetKey(appInfo: {
    latestVersion?: string;
    jsBundleVersion?: string | null;
  }): string | null {
    if (!appInfo.latestVersion) return null;
    const decision = resolveUpdateDecision({
      currentAppVersion: platformEnv.version,
      currentBundleVersion: platformEnv.bundleVersion,
      remoteAppVersion: appInfo.latestVersion,
      remoteBundleVersion: appInfo.jsBundleVersion ?? undefined,
      allowRollback: true,
    });
    if (
      decision.decision === 'appShellUpdate' ||
      decision.decision === 'jsBundleUpgrade' ||
      decision.decision === 'jsBundleRollback'
    ) {
      const targetBundleVersion =
        decision.decision === 'appShellUpdate'
          ? appInfo.jsBundleVersion || String(platformEnv.bundleVersion || '')
          : appInfo.jsBundleVersion;
      // For jsBundleUpgrade/jsBundleRollback, jsBundleVersion must be present
      // (resolveUpdateDecision requires remoteBundleVersion). Return null if
      // unexpectedly empty rather than using a mismatched fallback.
      if (decision.decision !== 'appShellUpdate' && !targetBundleVersion)
        return null;
      return getTargetKey({
        targetAppVersion: appInfo.latestVersion,
        targetBundleVersion: targetBundleVersion ?? '',
      });
    }
    return null;
  }

  private hasCompatibleDesktopDownload(url?: string): boolean {
    if (!url) return false;
    try {
      const parsedUrl = new URL(url);
      if (!isAllowedDesktopUpdateUrl(parsedUrl)) return false;
      return (
        !platformEnv.isDesktopLinux ||
        matchesLinuxAppImageArch(
          decodeURIComponent(parsedUrl.pathname),
          this.cachedDesktopRuntimeArch ?? globalThis.desktopApi?.arch,
        )
      );
    } catch {
      return false;
    }
  }

  private shouldUpdateFromReleaseInfo(
    releaseInfo: IResponseAppUpdateInfo,
    hasActiveCustomBundle = false,
  ) {
    const resolved = resolveUpdateDecision({
      currentAppVersion: platformEnv.version,
      currentBundleVersion: platformEnv.bundleVersion,
      remoteAppVersion: releaseInfo.version,
      remoteBundleVersion: releaseInfo.jsBundleVersion,
      allowRollback: true,
      hasActiveCustomBundle,
    });
    return Machine.rules.AcceptRelease({
      kind: resolved.decision,
      desktop: !!platformEnv.isDesktop,
      compatible:
        this.hasCompatibleDesktopDownload(releaseInfo.downloadUrl) &&
        !!(releaseInfo.sha256 || releaseInfo.sha512),
      store: !!releaseInfo.storeUrl?.startsWith('https://'),
    });
  }

  // Timer and foreground resume use the same persisted receipt and retry rules.
  private startFailedRecoveryTimer() {
    clearTimeout(failedRecoveryTimerId);
    failedRecoveryTimerId = setTimeout(
      async () => this.recoverFailedTransfer(await updateStore.get()),
      timerUtils.getTimeDurationMs({
        hour: Machine.rules.Limits({ kind: 'WakeHours' }),
      }),
    );
    (failedRecoveryTimerId as { unref?: () => void })?.unref?.();
  }

  private async recoveryBlocked(info: IAppUpdateInfo) {
    const key = this.computeUpdateTargetKey(info);
    return (
      key &&
      this.shouldSkipTargetByControl(
        key,
        'resume_stalled_download',
        await this.nextRequestSeq(),
        false,
        { isForceUpdate: info.updateStrategy === EUpdateStrategy.force },
      )
    );
  }

  private bootFailed(info: IAppUpdateInfo, key: string | null) {
    const ignored = key ? info.ignoredTargets?.[key] : undefined;
    return ignored?.reason === 'BOOT_FAILED' && ignored.expiresAt > Date.now();
  }

  private retireOffer(info: IAppUpdateInfo) {
    if (
      this.recoveryOffer &&
      matchesRecoverySnapshot(this.recoveryOffer.info, info)
    )
      this.recoveryOffer = undefined;
  }

  private quarantineOffer(key: string | null) {
    // Native rollback already persisted the target ban. Revoke even a
    // different attempt for this target, without touching the next release.
    if (
      key &&
      this.recoveryOffer &&
      this.computeUpdateTargetKey(this.recoveryOffer.info) === key
    )
      this.recoveryOffer = undefined;
  }

  private getFailedRecoveryCount(
    info: IAppUpdateInfo,
    key: string | null,
  ): number {
    if (!key) return 0;
    const persisted =
      info.fullFlowRetryByTarget?.[
        `${FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX}${key}`
      ];
    const validPersisted =
      persisted &&
      Number.isFinite(persisted.updatedAt) &&
      Date.now() - persisted.updatedAt <= 7 * 24 * 60 * 60 * 1000
        ? persisted.count
        : 0;
    return Math.max(failedRecoveryRetryCount.get(key) ?? 0, validPersisted);
  }

  private getAttemptBudgetTargetKey(info: IAppUpdateInfo): string {
    return `${info.latestVersion ?? ''}:${
      getUpdateFileType(info) === EUpdateFileType.jsBundle
        ? (info.jsBundleVersion ?? EUpdateFileType.jsBundle)
        : EUpdateFileType.appShell
    }`;
  }

  private async recoveryStep(
    info: IAppUpdateInfo,
    timer: boolean,
  ): Promise<IRecoveryStep | null> {
    const key = this.computeUpdateTargetKey(info);
    const budgetExhausted = !timer
      ? (
          await this.getDownloadAttemptBudget({
            targetKey: this.getAttemptBudgetTargetKey(info),
          })
        ).givenUp
      : false;
    const recoveryCountExhausted =
      !!key &&
      this.getFailedRecoveryCount(info, key) >= MAX_FAILED_RECOVERY_RETRY;
    const facts = {
      status: info.status,
      timer,
      retryable: !!info.updateError && isRetryableUpdateError(info.updateError),
      exhausted: timer
        ? recoveryCountExhausted
        : budgetExhausted || recoveryCountExhausted,
    };
    // A download has no signed receipt to inspect. The whole-flow budget
    // still owns the persisted freeze, shared with signature/package retries.
    const recover = () => this.recoverReceipt(info, key, facts);
    return Machine.flow(
      'RetryPath',
      { timer, status: info.status },
      {
        Recovery: recover,
        RetryDownload: async () => {
          let step: IRecoveryStep | null = null;
          await runFromSnapshot(
            PolicyState.RetryDownload,
            PolicyEvent.RetryDue,
            {
              onReadBudget: async () => {
                let current: IAppUpdateInfo;
                try {
                  current = await updateStore.get();
                } catch (error) {
                  defaultLogger.app.appUpdate.log(
                    `Recovery ReadBudget failed: ${getUpdateError(error, 'download').code}`,
                  );
                  return PolicyEvent.ActionFailed as const;
                }
                if (!matchesRecoverySnapshot(current, info))
                  return PolicyEvent.Rejected as const;
                const ignored = key ? current.ignoredTargets?.[key] : undefined;
                const now = Date.now();
                return PolicyEvent[
                  Machine.rules.RetryBudget({
                    boot: this.bootFailed(current, key),
                    blocked:
                      !!key &&
                      Machine.flow(
                        'Control',
                        {
                          forced:
                            current.updateStrategy === EUpdateStrategy.force,
                          frozen: (current.freezeUntil ?? 0) > now,
                          ignored: !!ignored && ignored.expiresAt > now,
                          boot: ignored?.reason === 'BOOT_FAILED',
                        },
                        {
                          Allow: () => false,
                          Freeze: () => true,
                          Ignore: () => true,
                        },
                      ),
                    exhausted: facts.exhausted,
                    retryable: facts.retryable,
                  })
                ];
              },
              onRequestTransfer: async () => {
                step = recoverySteps[PolicyState.RetryDownload];
                return null;
              },
              onFreeze: () => this.freezeExhaustedTarget(info, key),
              onQuarantine: async () => {
                this.quarantineOffer(key);
                return null;
              },
            },
          );
          return step;
        },
      },
    );
  }

  private frozenTarget(info: IAppUpdateInfo, key: string): IAppUpdateInfo {
    if (this.bootFailed(info, key)) return info;
    const now = Date.now();
    return {
      ...info,
      downloadRetryExhausted: true,
      freezeUntil: now + FAILED_RECOVERY_FREEZE_MS,
      ignoredTargets: {
        ...info.ignoredTargets,
        [key]: {
          reason: 'DOWNLOAD_RETRY_EXHAUSTED',
          createdAt: now,
          expiresAt: now + FAILED_RECOVERY_IGNORE_TTL_MS,
        },
      },
    };
  }

  private async freezeExhaustedTarget(
    info: IAppUpdateInfo,
    key: string | null,
  ) {
    if (!key) return PolicyEvent.Superseded as const;
    let frozen = false;
    try {
      await updateStore.set((p) => {
        if (!matchesRecoverySnapshot(p, info)) return p;
        const next = this.frozenTarget(p, key);
        frozen = next !== p;
        return next;
      });
    } catch (error) {
      defaultLogger.app.appUpdate.log(
        `Recovery onFreeze failed: ${getUpdateError(error, 'download').code}`,
      );
      return PolicyEvent.ActionFailed as const;
    }
    return frozen
      ? (PolicyEvent.Frozen as const)
      : (PolicyEvent.Superseded as const);
  }

  private async recoverReceipt(
    info: IAppUpdateInfo,
    key: string | null,
    facts: {
      status: EAppUpdateStatus;
      timer: boolean;
      retryable: boolean;
      exhausted: boolean;
    },
    onFreeze = () => this.freezeExhaustedTarget(info, key),
  ): Promise<IRecoveryStep | null> {
    const state = await runFromSnapshot(
      PolicyState.Recovery,
      PolicyEvent.RetryDue,
      {
        onReadRecoveryBudget: async () => {
          return Machine.flow('Recovery', facts, {
            Rejected: () => PolicyEvent.Rejected as const,
            Exhausted: () => PolicyEvent.Exhausted as const,
            ReadControl: async () =>
              PolicyEvent[
                Machine.rules.RecoveryControl({
                  blocked: !!(await this.recoveryBlocked(info)),
                })
              ],
          });
        },
        onReadReceipt: async () =>
          matchesRecoverySnapshot(await updateStore.get(), info)
            ? retryEvidence(
                info,
                getUpdateFileType(info) === EUpdateFileType.jsBundle,
              )
            : PolicyEvent.Superseded,
        onFreeze,
      },
      (error, method) => {
        defaultLogger.app.appUpdate.log(
          `Recovery ${method} failed: ${getUpdateError(error, 'download').code}`,
        );
        return PolicyEvent.ActionFailed;
      },
    );
    return {
      ...recoverySteps,
      [PolicyState.Stopped]: null,
      [PolicyState.Recovery]: null,
    }[state];
  }

  // Only the background owns the offer. An event crossing JS heaps is not an admission.
  private recoveryOffer?: {
    id: string;
    info: IAppUpdateInfo;
    step: IRecoveryStep;
  };

  private async chargeRecovery(info: IAppUpdateInfo) {
    const key = this.computeUpdateTargetKey(info);
    if (key && !info.downloadRetryExhausted) {
      const nextCount = this.getFailedRecoveryCount(info, key) + 1;
      failedRecoveryRetryCount.set(key, nextCount);
      const storageKey = `${FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX}${key}`;
      await updateStore.set((prev) => {
        if (this.computeUpdateTargetKey(prev) !== key) return prev;
        const currentCount =
          prev.fullFlowRetryByTarget?.[storageKey]?.count ?? 0;
        const count = Math.max(nextCount, currentCount + 1);
        return {
          ...prev,
          fullFlowRetryByTarget: {
            ...prev.fullFlowRetryByTarget,
            [storageKey]: { count, updatedAt: Date.now() },
          },
        };
      });
    }
    await this.resetDownloadAttemptBudget({
      targetKey: this.getAttemptBudgetTargetKey(info),
    });
  }

  private async recoverFailedTransfer(info: IAppUpdateInfo) {
    await this.appShellTargetMutex.runExclusive(async () => {
      const step = await this.recoveryStep(info, true);
      if (!step) return;
      await Machine.flow(
        'ClaimTarget',
        {
          eligible: await this.canDownloadCurrentTarget(),
          matching: matchesRecoverySnapshot(await updateStore.get(), info),
        },
        {
          false: () => undefined,
          true: async () => {
            await Machine.act(Machine.rules.RecoveryAction({ step }), {
              Offer: async () => {
                const id = generateUUID();
                this.recoveryOffer = { id, info, step };
                appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
                  decision: 'transferRecovery',
                  recoveryId: id,
                  step,
                });
              },
              Publish: async () => {
                let published: IAppUpdateInfo | undefined;
                await updateStore.set((p) => {
                  if (!matchesRecoverySnapshot(p, info)) return p;
                  published = {
                    ...p,
                    errorText: undefined,
                    updateError: undefined,
                    status: EAppUpdateStatus.notify,
                    downloadedEvent: Machine.flow(
                      'RetainReceipt',
                      {
                        status: info.status,
                      },
                      { true: () => p.downloadedEvent, false: () => undefined },
                    ),
                  };
                  return published;
                });
                if (!published) return;
                await this.chargeRecovery(info);
                const next = published;
                appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
                  decision: 'transferRecovery',
                  intent: updateIntent(next),
                });
              },
            });
          },
        },
      );
    });
  }

  private readonly commandHost = createCommandHost(commandStorage);

  @backgroundMethod()
  async runUpdateStep(message: CommandMessage) {
    return this.commandHost(message);
  }

  private readonly launchId = generateUUID();

  private startupTask?: IPendingInstallTask | null;

  private readonly launch = createOwner(
    PolicyState.Launch,
    PolicyEvent.Startup,
    launchStorage(this.launchId),
    (context) => {
      // Re-enter through the task inspector. A running or applied task must
      // be reconciled against the native target before any new handoff.
      const reconcile = async (step: number) => {
        this.startupTask = await getPendingInstallTask();
        const restarting = await this.processPendingInstallTask();
        context.stage(step, { restarting });
        return PolicyEvent[Machine.rules.LaunchResult({ restarting })];
      };
      return { onReconcileLaunch: reconcile, onInspectLaunch: reconcile };
    },
  );

  private foregroundControl(info: IAppUpdateInfo, now: number) {
    const target = this.computeUpdateTargetKey(info);
    const ignored = target ? info.ignoredTargets?.[target] : undefined;
    return {
      forced: info.updateStrategy === EUpdateStrategy.force,
      ignored: !!ignored && ignored.expiresAt > now,
      boot: ignored?.reason === 'BOOT_FAILED',
      frozen: (info.freezeUntil ?? 0) > now,
    };
  }

  private async resumePendingQuitInstall(
    expected: IAppUpdateInfo,
    task?: IPendingInstallTask | null,
  ) {
    if (
      !platformEnv.isDesktop ||
      task?.type !== EPendingInstallTaskType.appInstall ||
      task.quitRevocation ||
      task.status !== EPendingInstallTaskStatus.pending
    )
      return;
    // Withdrawal revokes the Electron intent before clearing the persisted
    // target. Re-read both under the same lock, after startup has settled.
    await this.appShellTargetMutex.runExclusive(async () => {
      const info = await updateStore.get();
      if (
        !pendingTaskMatches(task) ||
        !matchesUpdateSnapshotExceptStrategy(info, expected)
      )
        return;
      await Machine.flow('Control', this.foregroundControl(info, Date.now()), {
        Freeze: () => undefined,
        Ignore: () => undefined,
        Allow: () =>
          Machine.flow(
            'ResumeDesktop',
            {
              desktop: !!platformEnv.isDesktop,
              ready:
                info.status === EAppUpdateStatus.ready &&
                task.payload?.channel === 'direct' &&
                isMatchingDownloadedRelease(info, false) &&
                task.targetAppVersion === info.latestVersion &&
                task.payload.latestVersion === info.latestVersion &&
                !!getMatchingInstallerUrl(info, task.payload) &&
                Machine.rules.QuitConsent({
                  queued: wireMode(task.payload.updateStrategy),
                  captured: wireMode(expected.updateStrategy),
                  live: wireMode(info.updateStrategy),
                }),
              shell: getUpdateFileType(info) === EUpdateFileType.appShell,
              forced: info.updateStrategy === EUpdateStrategy.force,
              store: isStoreUpdateChannel(info),
              installed: !!isFirstLaunchAfterUpdated(info),
            },
            {
              false: () => undefined,
              true: () =>
                AppUpdate.prepareQuitInstall?.(info).catch((error: unknown) => {
                  defaultLogger.app.appUpdate.log(
                    `Quit handoff unavailable: ${getUpdateError(error, 'install').code}`,
                  );
                }),
            },
          ),
      });
    });
  }

  // This is called by a mounted foreground effect only. It must never gate
  // local entry selection or the native splash.
  @backgroundMethod()
  async reconcileForeground() {
    const launch = await Machine.flow(
      'LaunchHost',
      { host: !!(platformEnv.isNative || platformEnv.isDesktop) },
      {
        Start: () =>
          this.dispatch({ type: 'Startup' }).catch((error: unknown) => {
            defaultLogger.app.appUpdate.log(
              `Launch startup reconcile failed: ${getUpdateError(error, 'install').code}`,
            );
            return { restarting: false };
          }),
        Skip: () => ({ restarting: false }),
      },
    );
    return Machine.flow('LaunchResult', launch, {
      HandedOff: () => undefined,
      Deferred: async () => {
        const info = await updateStore.get();
        const task = await getPendingInstallTask();
        const bundle = getUpdateFileType(info) === EUpdateFileType.jsBundle;
        const matches = (candidate?: IPendingInstallTask | null) =>
          !!candidate &&
          candidate.targetAppVersion === info.latestVersion &&
          (bundle
            ? candidate.type === EPendingInstallTaskType.jsBundleSwitch &&
              candidate.targetBundleVersion === info.jsBundleVersion
            : candidate.type === EPendingInstallTaskType.appInstall);
        const now = Date.now();
        const expiredManualWindow =
          !bundle &&
          info.updateStrategy === EUpdateStrategy.manual &&
          typeof this.startupTask?.expiresAt === 'number' &&
          this.startupTask.expiresAt <= now;
        const installed = !!isFirstLaunchAfterUpdated(info);
        return Machine.flow(
          'ForegroundOwner',
          {
            installed,
            ready: info.status === EAppUpdateStatus.ready,
            owned:
              matches(task) &&
              (task?.status === EPendingInstallTaskStatus.pending ||
                task?.status === EPendingInstallTaskStatus.running ||
                task?.status ===
                  EPendingInstallTaskStatus.appliedWaitingVerify),
            retired: matches(this.startupTask) && !matches(task),
            manualExpired: expiredManualWindow,
            control: Machine.rules.Control(this.foregroundControl(info, now)),
          },
          {
            Wait: async () => {
              // A recovered renderer has lost its polling timer. Keep the queue as
              // the sole installer while checking for withdrawals and strategy changes.
              if (
                platformEnv.isDesktop &&
                bundle &&
                matches(task) &&
                task?.status === EPendingInstallTaskStatus.pending &&
                isForwardBundleSwitch(task)
              ) {
                void this.fetchAppUpdateInfo().catch((error: unknown) => {
                  defaultLogger.app.appUpdate.log(
                    `Desktop OTA refresh after reload failed: ${getUpdateError(error, 'download').code}`,
                  );
                });
              }
              await this.resumePendingQuitInstall(info, task);
              return undefined;
            },
            Inspect: async () => {
              await Machine.flow(
                'DesktopHost',
                {
                  desktop: !!platformEnv.isDesktop,
                  store: !!platformEnv.isDesktopStore,
                },
                {
                  false: () => undefined,
                  true: () =>
                    checkDesktopRecovery(this).catch((error: unknown) => {
                      defaultLogger.app.appUpdate.log(
                        `Desktop update probe unavailable: ${getUpdateError(error, 'install').code}`,
                      );
                    }),
                },
              );
              return reconcileForeground(this);
            },
          },
        );
      },
    });
  }

  @backgroundMethod()
  async wasCompletionShown(legacy: boolean) {
    return completionStore.read(legacy);
  }

  @backgroundMethod()
  async claimCompletion(intent: string, legacy: boolean) {
    return completionStore.claim(intent, legacy, generateUUID());
  }

  @backgroundMethod()
  async recordCompletion(intent: string, id: string, presented: boolean) {
    return completionStore.record(intent, id, presented);
  }

  @backgroundMethod()
  async devResetCompletion() {
    await this.assertDevModeEnabled();
    await completionStore.reset();
    await this.resetToInComplete();
  }

  @backgroundMethod()
  async dispatch(command: { type: 'Startup' }) {
    if (command.type !== 'Startup')
      throw new OneKeyLocalError('Invalid update command');
    await recoverUpdateQueue();
    return (await this.launch.start(this.launchId, { restarting: false })).data;
  }

  private installerSlot(blocked: boolean) {
    const task = readTask();
    return {
      ui: blocked,
      bg: activeTaskCalls > 0,
      busy:
        !!task?.quitRevocation ||
        task?.status === EPendingInstallTaskStatus.running ||
        task?.status === EPendingInstallTaskStatus.appliedWaitingVerify,
    };
  }

  @backgroundMethod()
  async claimUiInstall() {
    return installerMutex.runExclusive(async () =>
      Machine.flow(
        'InstallerSlot',
        this.installerSlot(!!(await readUiInstaller())),
        {
          Wait: () => undefined,
          Acquire: async () => {
            const id = generateUUID();
            return (await writeUiInstaller(id)) ? id : undefined;
          },
        },
      ),
    );
  }

  // A suspended renderer may outlive its lease. Renew only the original
  // owner and re-read the release immediately before authorizing native I/O.
  @backgroundMethod()
  async confirmUiInstall(
    id: string,
    expected: IAppUpdateInfo,
    manualPage = false,
  ) {
    return installerMutex.runExclusive(async () => {
      const current = await readUiInstaller();
      return Machine.flow(
        'InstallerSlot',
        this.installerSlot(!current || current !== id),
        {
          Wait: () => undefined,
          Acquire: async () => {
            const expires = await writeUiInstaller(id);
            const live = await updateStore.get();
            return Machine.flow(
              'InstallOwner',
              {
                same: matchesExpectedUpdateSnapshot(live, expected),
                ready: live.status === EAppUpdateStatus.ready,
                manual: live.status === EAppUpdateStatus.manualInstall,
                manualPage,
              },
              { true: () => expires, false: () => undefined },
            );
          },
        },
      );
    });
  }

  @backgroundMethod()
  async releaseUiInstall(id: string) {
    await installerMutex.runExclusive(async () => {
      if (id && (await readUiInstaller()) === id) {
        await writeUiInstaller('');
        installerWaiters.forEach((wake) => wake());
      }
    });
  }

  async processPendingInstallTask(): Promise<boolean> {
    // Never hold the storage lock while an installer or a restart is pending.
    const run = await installerMutex.runExclusive(async () => {
      const lease = await readInstallerLease();
      return Machine.flow(
        'LaunchSlot',
        { lease: !!lease, pending: !!readTask() },
        {
          Skip: () => async () => false,
          Wait: () => {
            const released = waitForInstaller(lease?.expires ?? Date.now());
            return async () => {
              await released;
              return this.processPendingInstallTask();
            };
          },
          Acquire: () => {
            activeTaskCalls += 1;
            return async () => {
              try {
                return (
                  (await this.pendingInstallTaskService.processPendingInstallTask()) ===
                  true
                );
              } finally {
                activeTaskCalls -= 1;
              }
            };
          },
        },
      );
    });
    return run();
  }

  @backgroundMethod()
  public async canRestartForUpdate(): Promise<boolean> {
    const [hardwareBusy, dappPending, batchSign, migrating] = await Promise.all(
      [
        this.backgroundApi.serviceHardwareUI.isHardwareChannelBusy(),
        this.backgroundApi.serviceDApp.hasPendingDappRequest(),
        batchTxSignAtom.get(),
        this.backgroundApi.serviceV4Migration.isAtMigrationPage(),
      ],
    );
    return Machine.rules.RestartAllowed({
      hardware: !!hardwareBusy,
      dapp: !!dappPending,
      migrating: !!migrating,
      overview: batchSign?.status === EBatchTxSignStatus.Overview,
      signing: batchSign?.status === EBatchTxSignStatus.Signing,
    });
  }

  @backgroundMethod()
  public async recordInstallSource(
    source: 'capsule' | 'legacy' | 'startup',
    latestVersion: string,
    downloadUrl: string,
  ) {
    await updateStore.set((prev) =>
      Machine.flow(
        'RecordSource',
        {
          desktop: !!platformEnv.isDesktop,
          shell: getUpdateFileType(prev) === EUpdateFileType.appShell,
          forced: prev.updateStrategy === EUpdateStrategy.force,
          version: prev.latestVersion === latestVersion,
          url: prev.downloadUrl === downloadUrl,
        },
        { true: () => ({ ...prev, installSource: source }), false: () => prev },
      ),
    );
  }

  @backgroundMethod()
  public async restoreInstallSource(
    attemptedSource: 'capsule' | 'legacy' | 'startup',
    previousSource: 'capsule' | 'legacy' | 'quit' | 'startup' | undefined,
    latestVersion: string,
    downloadUrl: string,
  ) {
    await updateStore.set((prev) =>
      prev.latestVersion === latestVersion &&
      prev.downloadUrl === downloadUrl &&
      prev.installSource === attemptedSource
        ? { ...prev, installSource: previousSource ?? 'quit' }
        : prev,
    );
  }

  @backgroundMethod()
  async reconcileAppShellPackage(options?: {
    expected?: IAppUpdateInfo;
    forceMissing?: boolean;
    allowJsBundle?: boolean;
  }): Promise<IAppUpdateInfo & { transferSuperseded?: true }> {
    await this.cleanupUpdateControlState();
    let snapshot = await updateStore.get();
    const stale = () =>
      options?.expected &&
      !matchesExpectedUpdateSnapshot(snapshot, options.expected);
    const superseded = () => ({
      ...snapshot,
      transferSuperseded: true as const,
    });
    if (stale()) return superseded();
    Machine.flow(
      'Wake',
      {
        status: snapshot.status,
        missing: !!options?.forceMissing,
        retryable:
          !!snapshot.updateError &&
          isRetryableUpdateError(snapshot.updateError),
        exhausted: !!snapshot.downloadRetryExhausted,
      },
      { true: () => this.startFailedRecoveryTimer(), false: () => undefined },
    );
    const fileType = getUpdateFileType(snapshot);
    const isJsBundle = fileType === EUpdateFileType.jsBundle;
    // Bundle directories are only required once verification has completed.
    const reconcile = async () =>
      Machine.flow(
        'Reconcile',
        {
          status: snapshot.status,
          bundle: isJsBundle,
          missing: !!options?.forceMissing,
          installed: !!isFirstLaunchAfterUpdated(snapshot),
          store: !!snapshot.storeUrl,
        },
        {
          false: () => snapshot,
          true: async () => {
            let availability: IAppUpdatePackageAvailability;
            if (options?.forceMissing) {
              availability = {
                status: EAppUpdatePackageAvailabilityStatus.missing,
              };
            } else if (isJsBundle) {
              if (
                !snapshot.latestVersion ||
                !snapshot.jsBundleVersion ||
                !snapshot.downloadedEvent
              ) {
                availability = {
                  status: EAppUpdatePackageAvailabilityStatus.missing,
                };
              } else {
                try {
                  const exists = await BundleUpdate.isBundleExists(
                    snapshot.latestVersion,
                    snapshot.jsBundleVersion,
                  );
                  if (!exists) {
                    availability = {
                      status: EAppUpdatePackageAvailabilityStatus.missing,
                    };
                  } else {
                    try {
                      await BundleUpdate.verifyExtractedBundle?.(
                        snapshot.latestVersion,
                        snapshot.jsBundleVersion,
                        snapshot.downloadedEvent?.signature ??
                          snapshot.jsBundle?.signature,
                      );
                      availability = {
                        status: EAppUpdatePackageAvailabilityStatus.available,
                      };
                    } catch (verifyErr) {
                      const verifyError = getUpdateError(
                        verifyErr,
                        'verifyPackage',
                      );
                      // oxlint-disable-next-line typescript/return-await -- existing site, to be reviewed separately
                      return Machine.flow(
                        'CheckArtifact',
                        { code: verifyError.code },
                        {
                          Missing: async () =>
                            (await this.invalidateMissing(
                              snapshot,
                              EAppUpdatePackageAvailabilityStatus.missing,
                            )) ?? superseded(),
                          Invalidate: () =>
                            this.invalidateCorruptedReadyPackage(
                              verifyError,
                              snapshot,
                            ),
                          Keep: () => snapshot,
                        },
                      );
                    }
                  }
                } catch {
                  defaultLogger.app.appUpdate.log(
                    'reconcileAppShellPackage: bundle existence check failed',
                  );
                  return snapshot;
                }
              }
            } else {
              try {
                availability =
                  await AppUpdate.checkPackageAvailability(snapshot);
              } catch {
                defaultLogger.app.appUpdate.log(
                  'reconcileAppShellPackage: package availability check failed',
                );
                return snapshot;
              }
            }
            return Machine.flow(
              'Absent',
              { availability: availability.status },
              {
                false: () => snapshot,
                true: async () =>
                  (await this.invalidateMissing(
                    snapshot,
                    availability.status,
                  )) ?? (options?.expected ? superseded() : updateStore.get()),
              },
            );
          },
        },
      );
    const inspect = async () =>
      Machine.flow(
        'RevalidateLinux',
        {
          linux: !!platformEnv.isDesktopLinux,
          bundle: isJsBundle,
          done: snapshot.status === EAppUpdateStatus.done,
          installed: !!isFirstLaunchAfterUpdated(snapshot),
          source: !!snapshot.downloadUrl,
          store: !!snapshot.storeUrl,
          compatible:
            !platformEnv.isDesktopLinux ||
            this.hasCompatibleDesktopDownload(snapshot.downloadUrl),
        },
        {
          false: () => reconcile(),
          true: async () => {
            const result = await this.verifyDesktopAppShellBeforeDownload({
              latestVersion: snapshot.latestVersion,
            });
            snapshot = await updateStore.get();
            return Machine.flow(
              'RecheckResult',
              { allowed: result.allowed, current: !stale() },
              {
                Reconcile: reconcile,
                Keep: () => snapshot,
                Superseded: superseded,
              },
            );
          },
        },
      );
    return inspect();
  }

  @backgroundMethod()
  public async recoverMissingDiff(expected: IAppUpdateInfo) {
    const receipt = expected.downloadedEvent;
    if (
      (expected.status !== EAppUpdateStatus.verifyASC &&
        expected.status !== EAppUpdateStatus.verifyPackage) ||
      getUpdateFileType(expected) !== EUpdateFileType.jsBundle ||
      !(receipt?.diffDownloadUrl || receipt?.diffSha256) ||
      !isMatchingDownloadedRelease(expected, true)
    )
      return undefined;
    return this.invalidateMissing(expected, 'diff', true);
  }

  private async clearPendingForTarget(
    snapshot: IAppUpdateInfo,
    revokeRunning = false,
  ) {
    const task = await getPendingInstallTask();
    if (
      !task ||
      task.targetAppVersion !== snapshot.latestVersion ||
      (!revokeRunning && task.status === EPendingInstallTaskStatus.running) ||
      task.status === EPendingInstallTaskStatus.appliedWaitingVerify
    )
      return;
    const matches =
      getUpdateFileType(snapshot) === EUpdateFileType.jsBundle
        ? task.type === EPendingInstallTaskType.jsBundleSwitch &&
          task.targetBundleVersion === snapshot.jsBundleVersion
        : task.type === EPendingInstallTaskType.appInstall;
    if (matches) replacePendingTask(task, undefined, revokeRunning);
  }

  // Under the target mutex. Cleanup may yield while a new revision is published.
  private async publishPackageLoss(
    snapshot: IAppUpdateInfo,
    error?: IUpdateErrorDTO,
  ) {
    const bundle = getUpdateFileType(snapshot) === EUpdateFileType.jsBundle;
    const target = this.computeUpdateTargetKey(snapshot);
    const key =
      target && `${APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX}${target}`;
    const count = (key && snapshot.fullFlowRetryByTarget?.[key]?.count) || 0;
    const { state, event } = await runSnapshotResult(
      PolicyState.Recovery,
      PolicyEvent.PackageLost,
      {
        async onReadLossKind() {
          return PolicyEvent[Machine.rules.Loss({ corrupt: !!error, bundle })];
        },
        async onReadMissingBudget() {
          return PolicyEvent[
            Machine.rules.MissingBudget({
              auto: isAutoUpdateStrategy(snapshot.updateStrategy),
              exhausted: count >= MAX_FULL_FLOW_RETRY,
            })
          ];
        },
      },
    );
    const status =
      EAppUpdateStatus[Machine.rules.PublishLoss({ state: stateName(state) })];
    const failure = state === PolicyState.Stopped ? error : undefined;

    let published: IAppUpdateInfo | undefined;
    await updateStore.set((current) => {
      if (
        !matchesExpectedUpdateSnapshot(current, snapshot) ||
        (key && (current.fullFlowRetryByTarget?.[key]?.count ?? 0) !== count)
      )
        return current;
      published = {
        ...current,
        status,
        downloadedEvent: undefined,
        readyAt: undefined,
        updateError: failure,
        errorText: failure
          ? (getUpdateErrorI18nKey(failure) ??
            ETranslations.global_update_failed)
          : undefined,
        fullFlowRetryByTarget: Machine.flow(
          'LossCharge',
          { result: eventName(event) },
          {
            false: () => current.fullFlowRetryByTarget,
            true: () =>
              key
                ? {
                    ...current.fullFlowRetryByTarget,
                    [key]: { count: count + 1, updatedAt: Date.now() },
                  }
                : current.fullFlowRetryByTarget,
          },
        ),
      };
      return published;
    });
    return published;
  }

  private async finishPackageLoss(snapshot: IAppUpdateInfo) {
    const stillCurrent = async () =>
      matchesExpectedUpdateSnapshot(await updateStore.get(), snapshot);
    if (!(await stillCurrent())) return;
    await this.clearPendingForTarget(snapshot);
    const wake = (decision: string) =>
      setTimeout(async () => {
        if (await stillCurrent())
          appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
            decision,
            intent: updateIntent(snapshot),
          });
      }, 0);
    Machine.flow(
      'LossWake',
      {
        status: snapshot.status,
        bundle: getUpdateFileType(snapshot) === EUpdateFileType.jsBundle,
      },
      {
        Ignore: () => undefined,
        jsBundlePackageRecovery: () => wake('jsBundlePackageRecovery'),
        appShellPackageRecovery: () => wake('appShellPackageRecovery'),
      },
    );
  }

  private async invalidateMissing(
    snapshot: IAppUpdateInfo,
    reason: string,
    diff = false,
  ) {
    return this.appShellTargetMutex.runExclusive(async () => {
      const current = await updateStore.get();
      if (!matchesExpectedUpdateSnapshot(current, snapshot)) return undefined;
      await this.clearPendingForTarget(current, true);
      // A failed diff cleanup must leave the receipt available for recovery.
      if (diff) await BundleUpdate.clearDownload();
      const published = await this.publishPackageLoss(current);
      if (!published) return undefined;
      clearTimeout(failedRecoveryTimerId);
      if (getUpdateFileType(snapshot) === EUpdateFileType.jsBundle) {
        if (!diff) await BundleUpdate.clearDownload?.().catch(() => undefined);
      } else if (platformEnv.isNativeAndroid) {
        await AppUpdate.clearPackage?.().catch(() => undefined);
      }
      await this.finishPackageLoss(published);
      defaultLogger.app.appUpdate.log(
        `reconcileAppShellPackage: ${reason} package invalidated ${snapshot.status} state (${published.status})`,
      );
      return published;
    });
  }

  @backgroundMethod()
  public async invalidateCorruptedReadyPackage(
    error?: IUpdateErrorDTO,
    expectedSnapshot?: IAppUpdateInfo,
  ): Promise<IAppUpdateInfo> {
    const fallbackStep =
      error?.step === 'install' ? 'install' : 'verifyPackage';
    const safeError = normalizeUpdateErrorDTO(error, fallbackStep);
    return this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await updateStore.get();
      return Machine.flow(
        'DiscardCorrupt',
        {
          ready:
            snapshot.status === EAppUpdateStatus.ready ||
            snapshot.status === EAppUpdateStatus.manualInstall,
          installed: !!isFirstLaunchAfterUpdated(snapshot),
          cancelled: safeError.code === EUpdateErrorCode.cancelled,
          same:
            !expectedSnapshot ||
            matchesExpectedUpdateSnapshot(snapshot, expectedSnapshot),
        },
        {
          false: () => snapshot,
          true: async () => {
            clearTimeout(downloadTimeoutId);
            clearTimeout(failedRecoveryTimerId);

            const fileType = getUpdateFileType(snapshot);
            const isJsBundle = fileType === EUpdateFileType.jsBundle;
            let postCleanupSnapshot = snapshot;

            await this.clearPendingForTarget(snapshot, true);
            const cleanupFailed = (e: unknown) =>
              defaultLogger.app.appUpdate.log(
                `Update cleanup failed: ${getUpdateError(e, 'cleanup').code}`,
              );
            await Machine.flow(
              'CorruptCleanup',
              {
                bundle: isJsBundle,
                desktop: !!platformEnv.isDesktop,
                android: !!platformEnv.isNativeAndroid,
                integrity: safeError.code === EUpdateErrorCode.integrityFailed,
              },
              {
                Bundle: () =>
                  BundleUpdate.clearDownload?.().catch(cleanupFailed),
                Quarantine: async () => {
                  postCleanupSnapshot = await this.quarantineInvalidAppShell(
                    safeError,
                    snapshot,
                  );
                },
                Package: () => AppUpdate.clearPackage?.().catch(cleanupFailed),
                Skip: () => undefined,
              },
            );
            if (
              !isJsBundle &&
              platformEnv.isDesktop &&
              snapshot.downloadedEvent?.downloadUrl
            ) {
              await AppUpdate.prepareQuitInstall?.(undefined, {
                latestVersion: snapshot.latestVersion,
                downloadUrl: snapshot.downloadedEvent.downloadUrl,
              }).catch(cleanupFailed);
            }

            const published = await this.publishPackageLoss(
              postCleanupSnapshot,
              safeError,
            );
            if (published) await this.finishPackageLoss(published);
            return updateStore.get();
          },
        },
      );
    });
  }

  @backgroundMethod()
  public async prepareUserUpdateRetry(options?: {
    expected?: IAppUpdateInfo;
    preserveArtifact?: boolean;
    refreshRelease?: boolean;
  }) {
    const before = await this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await updateStore.get();
      if (
        options?.expected &&
        !matchesRecoverySnapshot(snapshot, options.expected)
      )
        return undefined;
      clearTimeout(failedRecoveryTimerId);
      const fileType = getUpdateFileType(snapshot);
      const isJsBundle = fileType === EUpdateFileType.jsBundle;

      let receipt = snapshot.downloadedEvent;
      await Machine.flow(
        'CleanRetry',
        {
          status: snapshot.status,
          preserve: !!options?.preserveArtifact,
          expected: !!options?.expected,
          bundle: isJsBundle,
          retryable:
            !!snapshot.updateError &&
            isRetryableUpdateError(snapshot.updateError),
          corrupt: Machine.rules.Corrupt({
            code: snapshot.updateError?.code ?? EUpdateErrorCode.unknown,
          }),
        },
        {
          false: () => undefined,
          true: async () => {
            receipt = undefined;
            if (isJsBundle) {
              await BundleUpdate.clearDownload?.().catch(() => undefined);
            } else if (platformEnv.isDesktop || platformEnv.isNativeAndroid) {
              await AppUpdate.clearPackage?.().catch(() => undefined);
            }
          },
        },
      );

      const computedTargetKey = this.computeUpdateTargetKey(snapshot);
      const appShellTargetKey = snapshot.latestVersion
        ? getTargetKey({
            targetAppVersion: snapshot.latestVersion,
            targetBundleVersion: String(platformEnv.bundleVersion || ''),
          })
        : null;

      const keys = [computedTargetKey, appShellTargetKey].filter(
        (key): key is string => Boolean(key),
      );
      for (const key of keys) failedRecoveryRetryCount.delete(key);
      await this.resetDownloadAttemptBudget();

      await this.clearPendingForTarget(snapshot, true).catch(() => undefined);

      let prepared = false;
      await updateStore.set((prev) => {
        if (!matchesExpectedUpdateSnapshot(prev, snapshot)) return prev;
        prepared = true;
        const nextIgnored = { ...prev.ignoredTargets };
        const nextFullFlow = { ...prev.fullFlowRetryByTarget };
        for (const key of keys) {
          Machine.flow(
            'RetryControl',
            { boot: nextIgnored[key]?.reason === 'BOOT_FAILED' },
            {
              Preserve: () => undefined,
              Clear: () => {
                delete nextIgnored[key];
              },
            },
          );
          delete nextFullFlow[key];
          delete nextFullFlow[
            `${APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX}${key}`
          ];
          delete nextFullFlow[
            `${FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX}${key}`
          ];
        }
        const nextStatus =
          EAppUpdateStatus[Machine.rules.NotifyRetry({ status: prev.status })];
        return {
          ...prev,
          status: nextStatus,
          errorText: undefined,
          updateError: undefined,
          blockedDownloadUrl: undefined,
          downloadRetryExhausted: false,
          freezeUntil: undefined,
          ignoredTargets:
            Object.keys(nextIgnored).length > 0 ? nextIgnored : undefined,
          fullFlowRetryByTarget:
            Object.keys(nextFullFlow).length > 0 ? nextFullFlow : undefined,
          downloadedEvent: receipt,
        };
      });
      return prepared ? snapshot : undefined;
    });

    if (!before) return undefined;
    await Machine.flow(
      'Refetch',
      {
        preserve: !!options?.preserveArtifact,
        enabled: options?.refreshRelease !== false,
        source: !!(before.downloadUrl || before.jsBundle?.downloadUrl),
        code: before.updateError?.code ?? EUpdateErrorCode.unknown,
      },
      {
        true: () => this.fetchAppUpdateInfo(true).catch(() => undefined),
        false: () => undefined,
      },
    );

    return updateStore.get();
  }

  private cachedDesktopRuntimeArch?: EDesktopUpdateArch;

  private async getDesktopRuntimeArch(): Promise<
    EDesktopUpdateArch | undefined
  > {
    if (this.cachedDesktopRuntimeArch) {
      return this.cachedDesktopRuntimeArch;
    }
    const runtimeArch = await globalThis.desktopApiProxy?.appUpdate
      ?.getRuntimeArch?.()
      .catch(() => undefined);
    const arch =
      parseDesktopUpdateArch(runtimeArch) ??
      parseDesktopUpdateArch(globalThis.desktopApi?.arch);
    if (arch) {
      this.cachedDesktopRuntimeArch = arch;
    }
    return arch;
  }

  @backgroundMethod()
  async fetchConfig(options?: { isManualCheck?: boolean }) {
    this.configGeneration += 1;
    const generation = this.configGeneration;
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const params: { checkSource?: string; arch?: EDesktopUpdateArch } = {};
    if (options?.isManualCheck) {
      params.checkSource = 'manual';
    }
    if (platformEnv.isDesktop) {
      const arch = await this.getDesktopRuntimeArch();
      if (arch) {
        params.arch = arch;
      }
    }
    const response = await (Object.keys(params).length > 0
      ? client.get<{
          code: number;
          data: IResponseAppUpdateInfo;
        }>('/utility/v1/app-update', {
          params,
        })
      : client.get<{
          code: number;
          data: IResponseAppUpdateInfo;
        }>('/utility/v1/app-update'));
    const { code, data } = response.data;
    const validate = () => {
      if (code !== 0 || !data) return undefined;
      const normalizedUpdateStrategy =
        data.updateStrategy === undefined ||
        data.updateStrategy === null ||
        (data.updateStrategy as unknown) === ''
          ? undefined
          : Number(data.updateStrategy);
      const responseVersion = normalizeOptionalString(data.version);
      const normalizedData: IResponseAppUpdateInfo = {
        ...data,
        updateStrategy: (normalizedUpdateStrategy ??
          data.updateStrategy) as EUpdateStrategy,
        version: responseVersion,
        storeUrl: normalizeOptionalString(data.storeUrl),
        downloadUrl: normalizeOptionalString(data.downloadUrl),
        changeLog: normalizeOptionalString(data.changeLog),
        summary: normalizeOptionalString(data.summary),
        jsBundleVersion: normalizeOptionalString(data.jsBundleVersion),
        fileSize: normalizeOptionalNumber(data.fileSize),
        sha256: normalizeOptionalString(data.sha256),
        sha512: normalizeOptionalString(data.sha512),
        jsBundleCount: normalizeOptionalNumber(data.jsBundleCount),
        jsBundle: data.jsBundle
          ? {
              downloadUrl: normalizeOptionalString(data.jsBundle.downloadUrl),
              fileSize: normalizeOptionalNumber(data.jsBundle.fileSize),
              sha256: normalizeOptionalString(data.jsBundle.sha256),
              signature: normalizeOptionalString(data.jsBundle.signature),
              diffDownloadUrl: normalizeOptionalString(
                data.jsBundle.diffDownloadUrl,
              ),
              diffFileSize: normalizeOptionalNumber(data.jsBundle.diffFileSize),
              diffSha256: normalizeOptionalString(data.jsBundle.diffSha256),
              diffSignature: normalizeOptionalString(
                data.jsBundle.diffSignature,
              ),
            }
          : undefined,
        featuredChangelog: normalizeFeaturedChangelog(
          data.featuredChangelog,
          responseVersion,
        ),
      };
      if (
        data.featuredChangelog &&
        !normalizedData.featuredChangelog &&
        responseVersion
      ) {
        defaultLogger.app.appUpdate.log(
          `featuredChangelog dropped: payload did not normalize to response version ${responseVersion}`,
        );
      }
      // Security: Validate updateStrategy is a known enum value
      if (
        normalizedUpdateStrategy !== undefined &&
        !Number.isFinite(normalizedUpdateStrategy)
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error(
            `Invalid updateStrategy value: ${String(data.updateStrategy)}`,
          ),
        );
        return undefined;
      }
      if (
        normalizedData.updateStrategy !== undefined &&
        ![
          EUpdateStrategy.silent,
          EUpdateStrategy.force,
          EUpdateStrategy.manual,
          EUpdateStrategy.seamless,
        ].includes(normalizedData.updateStrategy)
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error(
            `Invalid updateStrategy value: ${String(
              normalizedData.updateStrategy,
            )}`,
          ),
        );
        return undefined;
      }
      // Security: Validate downloadUrl, sha256, and storeUrl.
      if (
        normalizedData.downloadUrl &&
        !normalizedData.downloadUrl.startsWith('https://')
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error('downloadUrl must use HTTPS'),
        );
        return undefined;
      }
      if (
        normalizedData.sha256 &&
        !/^[a-fA-F0-9]{64}$/.test(normalizedData.sha256)
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error('sha256 is invalid'),
        );
        return undefined;
      }
      if (
        normalizedData.sha512 &&
        !/^[A-Za-z0-9+/]{86}==$/.test(normalizedData.sha512)
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error('sha512 is invalid'),
        );
        return undefined;
      }
      if (
        normalizedData.storeUrl &&
        !normalizedData.storeUrl.startsWith('https://')
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error('storeUrl must use HTTPS'),
        );
        normalizedData.storeUrl = undefined;
      }
      // Security: Validate jsBundle fields if present
      if (normalizedData.jsBundle) {
        if (
          normalizedData.jsBundle.downloadUrl &&
          !normalizedData.jsBundle.downloadUrl.startsWith('https://')
        ) {
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            new Error('jsBundle downloadUrl must use HTTPS'),
          );
          return undefined;
        }
        if (
          normalizedData.jsBundle.sha256 &&
          !/^[a-fA-F0-9]{64}$/.test(normalizedData.jsBundle.sha256)
        ) {
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            new Error('jsBundle sha256 is invalid'),
          );
          return undefined;
        }
        if (
          normalizedData.jsBundle.fileSize !== undefined &&
          (typeof normalizedData.jsBundle.fileSize !== 'number' ||
            !Number.isFinite(normalizedData.jsBundle.fileSize) ||
            normalizedData.jsBundle.fileSize <= 0 ||
            normalizedData.jsBundle.fileSize > 512 * 1024 * 1024)
        ) {
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            new Error('jsBundle fileSize is invalid'),
          );
          return undefined;
        }
        const hasAnyDiffField = Boolean(
          normalizedData.jsBundle.diffDownloadUrl ||
          normalizedData.jsBundle.diffSha256 ||
          normalizedData.jsBundle.diffSignature ||
          normalizedData.jsBundle.diffFileSize !== undefined,
        );
        const hasValidCompleteDiffMetadata =
          typeof normalizedData.jsBundle.diffDownloadUrl === 'string' &&
          normalizedData.jsBundle.diffDownloadUrl.startsWith('https://') &&
          typeof normalizedData.jsBundle.diffSha256 === 'string' &&
          /^[a-fA-F0-9]{64}$/.test(normalizedData.jsBundle.diffSha256) &&
          typeof normalizedData.jsBundle.diffSignature === 'string' &&
          normalizedData.jsBundle.diffSignature.trim().length > 0 &&
          (normalizedData.jsBundle.diffFileSize === undefined ||
            (typeof normalizedData.jsBundle.diffFileSize === 'number' &&
              Number.isFinite(normalizedData.jsBundle.diffFileSize) &&
              normalizedData.jsBundle.diffFileSize > 0 &&
              normalizedData.jsBundle.diffFileSize <= 512 * 1024 * 1024));
        if (hasAnyDiffField && !hasValidCompleteDiffMetadata) {
          defaultLogger.app.appUpdate.log(
            'fetchConfig: invalid or incomplete jsBundle diff metadata, clearing diff fields',
          );
          normalizedData.jsBundle.diffDownloadUrl = undefined;
          normalizedData.jsBundle.diffFileSize = undefined;
          normalizedData.jsBundle.diffSha256 = undefined;
          normalizedData.jsBundle.diffSignature = undefined;
        }
      }
      return normalizedData;
    };
    const release = validate();
    return Machine.flow(
      'CacheWrite',
      { valid: !!release, current: generation === this.configGeneration },
      {
        Fallback: () => this.cachedUpdateInfo,
        Return: () => release,
        Publish: () => {
          this.updateAt = Date.now();
          this.cachedUpdateInfo = release;
          return release;
        },
      },
    );
  }

  // Ops-only Featured Changelog preview. Looks up the changelog configured for
  // EXACTLY the requested version via the read-only preview endpoint
  // (/featured-changelog-preview), which bypasses the release-selection
  // pipeline server-side — the production /app-update response only attaches
  // featuredChangelog to the release the pipeline currently selects, so any
  // other version would be unreachable.
  //
  // Deliberately does NOT call the real /app-update: that path performs a
  // grayscale `$inc` (server-side write to shared release state) when the
  // selected release is under grayscale rollout, which would violate the
  // preview's zero-side-effect guarantee. The preview endpoint is a pure read.
  //
  // Writes NOTHING client-side either — no this.cachedUpdateInfo, no
  // this.updateAt, no updateStore.
  //
  // Runtime scope: bg-JS. The returned plain object crosses the
  // backgroundApiProxy boundary back to main-JS (JSON-safe).
  @backgroundMethod()
  public async previewFeaturedChangelog(params: {
    version: string;
    clientVersion?: string;
  }): Promise<{
    version: string | undefined;
    featuredChangelog: IFeaturedChangelog | undefined;
  }> {
    const version = params.version?.trim();
    if (!version) {
      throw new OneKeyLocalError(
        'previewFeaturedChangelog: version is required',
      );
    }
    const client = await this.getClient(EServiceEndpointEnum.Utility);
    const response = await client.get<{
      code: number;
      data: { version?: string; featuredChangelog?: unknown };
    }>('/utility/v1/app-update/featured-changelog-preview', {
      params: { version, clientVersion: params.clientVersion },
    });

    const { code, data } = response.data;
    if (code !== 0) {
      return { version: undefined, featuredChangelog: undefined };
    }
    // Use the version the server echoed as the expected-version guard for
    // normalizeFeaturedChangelog (same as the production path) so operator
    // input formatting never nukes an otherwise-valid payload.
    const responseVersion = normalizeOptionalString(data?.version);
    return {
      version: responseVersion,
      featuredChangelog: normalizeFeaturedChangelog(
        data?.featuredChangelog,
        responseVersion,
      ),
    };
  }

  @backgroundMethod()
  public async refreshCurrentFeaturedChangelog() {
    const installedVersion = String(platformEnv.version);
    try {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      // Read the full-release cards directly: version-info can select a hot
      // release for the installed bundle and omit Featured Changelog.
      const response = await client.get<{
        code: number;
        data: { version?: string; featuredChangelog?: unknown };
      }>('/utility/v1/app-update/featured-changelog-preview', {
        params: { version: installedVersion },
        timeout: 5000,
      });
      const { code, data } = response.data;
      if (code !== 0 || data?.version !== installedVersion) return;
      const featuredChangelog = normalizeFeaturedChangelog(
        data.featuredChangelog,
        installedVersion,
      );
      // Preserve cached content on malformed responses; an absent payload is a
      // valid empty result (e.g. platform filtering removed every card).
      if (data.featuredChangelog && !featuredChangelog) return;
      await updateStore.set((prev) =>
        prev.latestVersion === installedVersion && !prev.jsBundleVersion
          ? { ...prev, featuredChangelog }
          : prev,
      );
    } catch {
      // Offline first launch keeps the compatible content cached before install.
    }
  }

  @backgroundMethod()
  async getAppLatestInfo(
    forceUpdate = false,
    options?: { isManualCheck?: boolean },
  ) {
    return Machine.flow(
      'CacheRead',
      {
        force: forceUpdate,
        manual: !!options?.isManualCheck,
        recent:
          Date.now() - this.updateAt <
          timerUtils.getTimeDurationMs({ minute: 5 }),
        cached: !!this.cachedUpdateInfo,
      },
      {
        Fetch: () => this.fetchConfig(options),
        Reuse: () => this.cachedUpdateInfo,
      },
    );
  }

  @backgroundMethod()
  async getUpdateStatus() {
    const appInfo = await updateStore.get();
    return appInfo.status;
  }

  // All foreground listeners share this cooldown in the background heap.
  private resumeStalledDownloadLastFiredAt = 0;

  @backgroundMethod()
  async shouldResumeStalledDownload(request?: {
    recoveryId?: string;
    expected?: IAppUpdateInfo;
    step?: IRecoveryStep;
  }): Promise<IRecoveryStep | null> {
    return this.appShellTargetMutex.runExclusive(async () => {
      const now = Date.now();
      let selected: IRecoveryStep | null = null;
      let charge: (() => Promise<void>) | undefined;
      const read = async () => {
        const info = await updateStore.get();
        if (
          request?.expected &&
          !matchesRecoverySnapshot(info, request.expected)
        )
          return PolicyEvent.Superseded as const;
        const offer = this.recoveryOffer;
        const inspect = async (
          step?: IRecoveryStep | null,
          offered = false,
        ) => {
          if (!step) return PolicyEvent.Ineligible as const;
          return Machine.flow(
            'PublishClaim',
            {
              step: true,
              same: !request?.step || step === request.step,
              allowed: await this.canDownloadCurrentTarget(),
            },
            {
              false: () => PolicyEvent.Ineligible as const,
              true: async () => {
                const eligible =
                  !offered || !(await this.recoveryBlocked(info));
                const current = await updateStore.get();
                if (!matchesRecoverySnapshot(current, info))
                  return PolicyEvent.Superseded as const;
                return Machine.flow(
                  'ClaimTarget',
                  {
                    eligible,
                    matching: !offered || this.recoveryOffer === offer,
                  },
                  {
                    false: () => PolicyEvent.Ineligible as const,
                    true: () => {
                      selected = step;
                      return PolicyEvent.Eligible as const;
                    },
                  },
                );
              },
            },
          );
        };
        return Machine.flow(
          'Claim',
          {
            cooling:
              now - this.resumeStalledDownloadLastFiredAt <
              Machine.rules.Limits({ kind: 'Cooldown' }),
            requested: !!request?.recoveryId,
            matching: request?.recoveryId === offer?.id,
            offered: !!offer && matchesRecoverySnapshot(info, offer.info),
          },
          {
            Decline: () => PolicyEvent.Ineligible as const,
            Evaluate: async () => inspect(await this.recoveryStep(info, false)),
            Claim: () => {
              charge = () => this.chargeRecovery(info);
              return inspect(offer?.step, true);
            },
          },
        );
      };
      let claimed: IRecoveryStep | null = null;
      await runFromSnapshot(PolicyState.CheckLater, PolicyEvent.Accept, {
        onReadReentry: () =>
          read().catch((error: unknown) => {
            if (error instanceof Machine.Error) throw error;
            defaultLogger.app.appUpdate.log(
              `Recovery ReadReentry failed: ${getUpdateError(error, 'download').code}`,
            );
            return PolicyEvent.ActionFailed as const;
          }),
        onClaimReentry: async () => {
          await charge?.();
          this.recoveryOffer = undefined;
          this.resumeStalledDownloadLastFiredAt = now;
          claimed = selected;
          return null;
        },
      });
      return claimed;
    });
  }

  // Called by:
  //   - hooks.tsx isFirstLaunchAfterUpdated branch (once per app lifecycle)
  //   - servicePendingInstallTask post-process refresh
  //
  // NOT called by fetchAppUpdateInfo (removed to prevent infinite retry
  // loops — see comment in fetchAppUpdateInfo).
  //
  // The failed → notify branch below is a safety net.  The primary
  // failed → notify path is startFailedRecoveryTimer (with retry limit).
  @backgroundMethod()
  async refreshUpdateStatus(intent?: string, postTask = false) {
    const appInfo = await updateStore.get();
    if (intent !== undefined && updateIntent(appInfo) !== intent) return;
    return Machine.flow(
      'RecoveryStatus',
      {
        installed: !!isFirstLaunchAfterUpdated(appInfo),
        expected: intent !== undefined,
        postTask,
      },
      {
        Complete: async () => {
          defaultLogger.app.appUpdate.log(
            'refreshUpdateStatus: first launch after updated, resetting to done',
          );
          // Snapshot before the reset below clears jsBundleVersion
          let committed = false;
          await updateStore.set((prev) =>
            Machine.flow(
              'GuardRevision',
              {
                same:
                  updateIntent(prev) === updateIntent(appInfo) &&
                  prev.status === appInfo.status,
              },
              {
                Discard: () => prev,
                Commit: () => {
                  committed = true;
                  return {
                    ...prev,
                    updateAt: 0,
                    updateStrategy: EUpdateStrategy.manual,
                    errorText: undefined,
                    updateError: undefined,
                    status: EAppUpdateStatus.done,
                    jsBundleVersion: undefined,
                    jsBundle: undefined,
                    isRollbackTarget: undefined,
                    downloadedEvent: undefined,
                    readyAt: undefined,
                    installSource: undefined,
                  };
                },
              },
            ),
          );
          if (committed)
            this.reportOtaTelemetry({ event: 'INSTALL_SUCCESS', appInfo });
        },
        Discard: () => undefined,
        Recover: async () => {
          await this.recoverFailedTransfer(appInfo);
        },
      },
    );
  }

  @backgroundMethod()
  async isNeedSyncAppUpdateInfo(forceUpdate = false) {
    const { updateAt } = await updateStore.get();
    clearTimeout(syncTimerId);

    const timeout =
      timerUtils.getTimeDurationMs({
        hour: 1,
      }) +
      timerUtils.getTimeDurationMs({
        minute: 30,
      }) *
        Math.random();
    syncTimerId = setTimeout(() => {
      void this.fetchAppUpdateInfo().catch(() => undefined);
    }, timeout);
    const elapsed = Date.now() - updateAt;
    const sync = Machine.rules.Sync({
      launch: firstLaunch,
      forced: forceUpdate,
      extension: !!platformEnv.isExtension,
      hour: elapsed > timerUtils.getTimeDurationMs({ hour: 1 }),
      day: elapsed > timerUtils.getTimeDurationMs({ day: 1 }),
    });
    firstLaunch = false;
    return sync;
  }

  // States from which downloadPackage is allowed to be called (derived from state machine)
  static DOWNLOAD_ENTRY_STATUSES: EAppUpdateStatus[] = Array.from(
    APP_UPDATE_DOWNLOAD_ENTRY_STATUSES,
  );

  private armStageWatchdog(
    stage: 'download' | 'downloadASC' | 'verifyASC' | 'verifyPackage',
    attemptId?: string,
  ) {
    clearTimeout(downloadTimeoutId);
    // Keep verify-stage watchdogs longer than the 30m download window so
    // slow GPG/hash steps never prematurely fail while still guaranteeing
    // bounded recovery against permanent hangs (V5).
    const timeoutMs = timerUtils.getTimeDurationMs({
      minute: Machine.rules.Watchdog({ step: stage }),
    });
    downloadTimeoutId = setTimeout(async () => {
      await this.recordTransferFailure(
        stage === 'download' ? 'downloadPackage' : stage,
        { code: EUpdateErrorCode.timeout, step: stage },
        attemptId,
      );
    }, timeoutMs);
    (downloadTimeoutId as { unref?: () => void })?.unref?.();
  }

  /**
   * Safely unwinds an in-flight download/verification step when cancelled so
   * persisted status never remains stuck with no active worker (V3/V5).
   */
  @backgroundMethod()
  public async cancelInFlightUpdate(expectedTarget?: {
    attemptId?: string;
    latestVersion?: string;
    jsBundleVersion?: string;
  }): Promise<boolean> {
    return this.cancelTransfer(
      (prev) =>
        !expectedTarget ||
        (expectedTarget.attemptId === prev.currentUpdateAttemptId &&
          prev.latestVersion === expectedTarget.latestVersion &&
          prev.jsBundleVersion === expectedTarget.jsBundleVersion),
    );
  }

  private async cancelTransferUnlocked(
    owns: (current: IAppUpdateInfo) => boolean,
    clearCurrentAttempt = false,
  ) {
    let committed = false;
    await updateStore.set((prev) => {
      const commit = (downloadedEvent: IAppUpdateInfo['downloadedEvent']) => {
        if (!owns(prev)) return prev;
        committed = true;
        clearTimeout(downloadTimeoutId);
        return {
          ...prev,
          status: EAppUpdateStatus.notify,
          errorText: undefined,
          updateError: undefined,
          downloadedEvent,
          ...(clearCurrentAttempt
            ? { currentUpdateAttemptId: undefined }
            : undefined),
        };
      };
      return Machine.flow(
        'Cancel',
        { status: prev.status },
        {
          Ignore: () =>
            clearCurrentAttempt &&
            owns(prev) &&
            prev.currentUpdateAttemptId !== undefined
              ? { ...prev, currentUpdateAttemptId: undefined }
              : prev,
          Clear: () => commit(undefined),
          Retain: () => commit(prev.downloadedEvent),
        },
      );
    });
    return committed;
  }

  private async cancelTransfer(owns: (current: IAppUpdateInfo) => boolean) {
    return this.appShellTargetMutex.runExclusive(() =>
      this.cancelTransferUnlocked(owns),
    );
  }

  @backgroundMethod()
  public async downloadPackage(
    revalidatedTarget?: IAppUpdateInfo,
    attemptId?: string,
    automatic = false,
  ): Promise<boolean> {
    return this.appShellTargetMutex.runExclusive(async () => {
      const current = await updateStore.get();
      const { status } = current;
      if (
        revalidatedTarget &&
        !matchesExpectedUpdateSnapshot(current, revalidatedTarget)
      )
        return false;
      return Machine.flow(
        'MayCommit',
        { previous: status, next: EAppUpdateStatus.downloadPackage },
        {
          false: () => {
            defaultLogger.app.appUpdate.log(
              `downloadPackage: rejected, current status=${status}`,
            );
            return false;
          },
          true: async () =>
            Machine.flow(
              'AdmitTransfer',
              {
                eligible: await this.canDownloadCurrentTarget(),
                enabled: await Machine.flow(
                  'ReadPreference',
                  {
                    shell:
                      getUpdateFileType(current) === EUpdateFileType.appShell,
                    desktop: !!platformEnv.isDesktop,
                    auto:
                      automatic && isAutoUpdateStrategy(current.updateStrategy),
                  },
                  {
                    false: () => true,
                    true: async () =>
                      (await settingsPersistAtom.get())
                        .enableAutoDownloadAppUpdate !== false,
                  },
                ),
                matching:
                  !revalidatedTarget ||
                  matchesExpectedUpdateSnapshot(current, revalidatedTarget),
              },
              {
                false: async () => {
                  if (status === EAppUpdateStatus.downloadPackage) {
                    await updateStore.set((prev) =>
                      matchesExpectedUpdateSnapshot(prev, current)
                        ? {
                            ...prev,
                            status: EAppUpdateStatus.notify,
                            currentUpdateAttemptId: undefined,
                          }
                        : prev,
                    );
                  }
                  return false;
                },
                true: async () => {
                  let started = false;
                  await updateStore.set((prev) => {
                    if (!matchesExpectedUpdateSnapshot(prev, current))
                      return prev;
                    started = true;
                    return {
                      ...prev,
                      errorText: undefined,
                      updateError: undefined,
                      downloadedEvent: undefined,
                      currentUpdateAttemptId: attemptId,
                      downloadRetryExhausted: false,
                      status: EAppUpdateStatus.downloadPackage,
                    };
                  });
                  if (!started) return false;
                  clearTimeout(failedRecoveryTimerId);
                  this.armStageWatchdog('download', attemptId);
                  this.reportOtaTelemetry({ event: 'DOWNLOAD_START' });
                  return true;
                },
              },
            ),
        },
      );
    });
  }

  @backgroundMethod()
  public async canDownloadCurrentTarget(): Promise<boolean> {
    const info = await updateStore.get();
    return Machine.flow(
      'Desktop',
      {
        desktopShell:
          !!platformEnv.isDesktop &&
          getUpdateFileType(info) === EUpdateFileType.appShell,
        store: isStoreUpdateChannel(info),
        version: !!info.latestVersion,
        compatible:
          !platformEnv.isDesktop ||
          this.hasCompatibleDesktopDownload(info.downloadUrl),
        blocked:
          !!info.blockedDownloadUrl &&
          info.blockedDownloadUrl === info.downloadUrl,
      },
      {
        Reject: () => false,
        Control: async () => {
          await this.cleanupUpdateControlState();
          const targetKey = this.computeUpdateTargetKey(info);
          if (!targetKey) {
            return (
              info.updateStrategy === EUpdateStrategy.force ||
              (info.freezeUntil ?? 0) <= Date.now()
            );
          }
          return !(await this.shouldSkipTargetByControl(
            targetKey,
            generateUUID(),
            await this.nextRequestSeq(),
            false,
            info.updateStrategy === EUpdateStrategy.force
              ? { isForceUpdate: true }
              : undefined,
          ));
        },
      },
    );
  }

  private async recordTransferFailure(
    stage: 'downloadPackage' | 'downloadASC' | 'verifyASC' | 'verifyPackage',
    error?: IUpdateErrorDTO,
    attemptId?: string,
    terminal = false,
  ) {
    const safeError = normalizeUpdateErrorDTO(
      error,
      stage === 'downloadPackage' ? 'download' : stage,
    );
    const record = async (
      prepare: (snapshot: IAppUpdateInfo) => Promise<IAppUpdateInfo>,
    ) => {
      const snapshot = await updateStore.get();
      if (
        snapshot.status !== EAppUpdateStatus[stage] ||
        !ownsAttempt(snapshot, attemptId)
      )
        return false;
      const failed = await prepare(snapshot);
      const publish = async (downloading: boolean) => {
        let committed = false;
        let shouldArmTimer = false;
        await this.appShellTargetMutex.runExclusive(async () => {
          const current = await updateStore.get();
          if (!matchesFailedPackageSnapshot(current, failed)) return;
          const key =
            downloading && terminal
              ? this.computeUpdateTargetKey(current)
              : null;
          const count = key ? this.getFailedRecoveryCount(current, key) + 1 : 0;
          const status =
            EAppUpdateStatus[Machine.rules.WriteFailure({ stage })];
          // Publish the failure, charge and any freeze together. A failed write
          // must not advance the in-memory budget or stop the watchdog.
          const commit = async (freeze: boolean) => {
            let owned = false;
            let frozen = false;
            await updateStore.set((prev) => {
              if (!matchesFailedPackageSnapshot(prev, current)) return prev;
              owned = true;
              const next: IAppUpdateInfo = {
                ...prev,
                status,
                errorText:
                  getUpdateErrorI18nKey(safeError) ??
                  ETranslations.global_update_failed,
                updateError: safeError,
                ...(downloading && { downloadRetryExhausted: terminal }),
              };
              if (!key) return next;
              next.fullFlowRetryByTarget = {
                ...prev.fullFlowRetryByTarget,
                [`${FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX}${key}`]: {
                  count,
                  updatedAt: Date.now(),
                },
              };
              if (!freeze) return next;
              const result = this.frozenTarget(next, key);
              frozen = result !== next;
              return result;
            });
            if (owned) {
              committed = true;
              if (key) failedRecoveryRetryCount.set(key, count);
              clearTimeout(downloadTimeoutId);
              clearTimeout(failedRecoveryTimerId);
            }
            return frozen
              ? (PolicyEvent.Frozen as const)
              : (PolicyEvent.Superseded as const);
          };
          await Machine.flow(
            'FailureTimer',
            {
              downloading,
              terminal,
              exhausted: count >= MAX_FAILED_RECOVERY_RETRY,
              retryable: isRetryableUpdateError(safeError),
            },
            {
              Freeze: async () => {
                await this.recoverReceipt(
                  current,
                  key,
                  {
                    status,
                    timer: true,
                    retryable: true,
                    exhausted: true,
                  },
                  () => commit(true),
                );
              },
              Arm: async () => {
                await commit(false);
                shouldArmTimer = true;
              },
              Stop: async () => {
                await commit(false);
              },
            },
          );
        });
        if (!committed) return false;
        const fallbackCode =
          stage === 'verifyASC' ? 'SIGNATURE_INVALID' : 'SHA256_MISMATCH';
        this.reportOtaTelemetry({
          event: downloading ? 'DOWNLOAD_FAILED' : 'VERIFY_FAILED',
          errorCode: downloading
            ? mapDownloadErrorToOtaCode(safeError)
            : resolveVerifyErrorCode(error ?? safeError, fallbackCode),
          errorSample: buildOtaErrorSample(safeError),
        });
        if (shouldArmTimer) this.startFailedRecoveryTimer();
        return true;
      };
      return Machine.flow(
        'DownloadFailure',
        { stage },
        { true: () => publish(true), false: () => publish(false) },
      );
    };
    return Machine.flow(
      'RecordError',
      { stage, cancelled: safeError.code === EUpdateErrorCode.cancelled },
      {
        Ignore: () => false,
        Record: () => record(async (snapshot) => snapshot),
        CheckQuarantine: () =>
          record((snapshot) =>
            this.quarantineInvalidAppShell(safeError, snapshot),
          ),
      },
    );
  }

  @backgroundMethod()
  public async downloadPackageFailed(
    error?: IUpdateErrorDTO,
    options?: { terminal?: boolean; attemptId?: string },
  ) {
    return this.recordTransferFailure(
      'downloadPackage',
      error,
      options?.attemptId,
      options?.terminal,
    );
  }

  @backgroundMethod()
  public async downloadASCFailed(error?: IUpdateErrorDTO, attemptId?: string) {
    return this.recordTransferFailure('downloadASC', error, attemptId);
  }

  @backgroundMethod()
  public async verifyASCFailed(error?: IUpdateErrorDTO, attemptId?: string) {
    return this.recordTransferFailure('verifyASC', error, attemptId);
  }

  // -------------------------------------------------------------------------
  // Service-instance attempt budget. See the constants block above.
  // -------------------------------------------------------------------------

  // The typed syncStorage wrapper keys on EAppSyncStorageKeys; cast the legacy
  // service-local key at the cleanup boundary.
  private get downloadAttemptBudgetStorageKey(): EAppSyncStorageKeys {
    return DOWNLOAD_ATTEMPT_BUDGET_STORAGE_KEY as EAppSyncStorageKeys;
  }

  private readDownloadAttemptBudget():
    | IDownloadAttemptBudgetRecord
    | undefined {
    return this.downloadAttemptBudget;
  }

  private writeDownloadAttemptBudget(record: IDownloadAttemptBudgetRecord) {
    this.downloadAttemptBudget = record;
  }

  private evaluateDownloadBudget(
    record: IDownloadAttemptBudgetRecord,
    options?: { allowRecordedAttempt?: boolean },
  ): IDownloadAttemptBudgetResult {
    // Give up purely on the in-memory attempt count. We deliberately do NOT
    // impose a wall-clock deadline: it would be calendar time measured from the
    // first attempt, so a user who downloaded part of an update and reopened the
    // app days later would be denied the (still valid) resume — idle time must
    // not count against a resumable download. Attempts only ever accrue on real
    // failures, so the count alone bounds a permanently-failing target without
    // punishing legitimate idle gaps. `firstAttemptAt` is retained for telemetry.
    // recordDownloadAttempt runs before the native operation. Let attempt 8
    // run; entry checks (and attempt 9) then see an exhausted budget.
    const budget = {
      targetKey: record.targetKey,
      attemptCount: record.attemptCount,
      firstAttemptAt: record.firstAttemptAt,
    };
    return Machine.flow(
      'Attempt',
      {
        recorded: !!options?.allowRecordedAttempt,
        atLimit: record.attemptCount === DOWNLOAD_INSTANCE_MAX_ATTEMPTS,
        aboveLimit: record.attemptCount > DOWNLOAD_INSTANCE_MAX_ATTEMPTS,
      },
      {
        true: () => ({
          ...budget,
          givenUp: true,
          reason: 'maxAttempts' as const,
        }),
        false: () => ({ ...budget, givenUp: false, reason: undefined }),
      },
    );
  }

  private async getDownloadAttemptNativeRuntimeKey(): Promise<
    string | undefined
  > {
    if (!platformEnv.isDesktop) {
      return undefined;
    }
    const [nativeAppVersionResult, nativeBuildNumberResult] =
      await Promise.allSettled([
        BundleUpdate.getNativeAppVersion(),
        BundleUpdate.getNativeBuildNumber(),
      ]);
    const nativeAppVersion =
      nativeAppVersionResult.status === 'fulfilled'
        ? nativeAppVersionResult.value
        : undefined;
    const nativeBuildNumber =
      nativeBuildNumberResult.status === 'fulfilled'
        ? nativeBuildNumberResult.value
        : undefined;
    const version = nativeAppVersion || platformEnv.version || 'unknown';
    const buildNumber =
      nativeBuildNumber || platformEnv.buildNumber || 'unknown';
    // Desktop must always record a stable key. Returning undefined here makes a
    // transient native-info failure ambiguous: a later successful read can
    // either erase the same runtime's budget or inherit an older runtime's
    // exhausted budget. Build-time values are stable per installed shell and
    // provide a conservative fallback when either native getter is unavailable.
    return `${version}:${buildNumber}`;
  }

  /**
   * Read the current service instance's budget for `targetKey` without
   * mutating it. The caller checks `givenUp` before starting a download.
   *
   * A record belonging to a DIFFERENT target version is treated as absent: a
   * new release starts fresh, never inheriting a stale give-up.
   */
  @backgroundMethod()
  public async getDownloadAttemptBudget(params: {
    targetKey: string;
  }): Promise<IDownloadAttemptBudgetResult> {
    const { targetKey } = params;
    const nativeRuntimeKey = await this.getDownloadAttemptNativeRuntimeKey();
    const existing = this.readDownloadAttemptBudget();
    if (
      !existing ||
      existing.targetKey !== targetKey ||
      (nativeRuntimeKey !== undefined &&
        existing.nativeRuntimeKey !== nativeRuntimeKey)
    ) {
      return {
        targetKey,
        attemptCount: 0,
        firstAttemptAt: 0,
        givenUp: false,
      };
    }
    return this.evaluateDownloadBudget(existing);
  }

  /**
   * Increment the in-memory attempt counter for `targetKey`, then return the
   * post-increment budget state. Called once per download attempt. The first
   * attempt for a target stamps `firstAttemptAt` (retained for telemetry only;
   * there is no wall-clock deadline). A record for a different target version is
   * reset rather than carried forward.
   */
  @backgroundMethod()
  public async recordDownloadAttempt(params: {
    targetKey: string;
  }): Promise<IDownloadAttemptBudgetResult> {
    const { targetKey } = params;
    const nativeRuntimeKey = await this.getDownloadAttemptNativeRuntimeKey();
    const now = Date.now();
    const existing = this.readDownloadAttemptBudget();
    const base: IDownloadAttemptBudgetRecord =
      existing &&
      existing.targetKey === targetKey &&
      (nativeRuntimeKey === undefined ||
        existing.nativeRuntimeKey === nativeRuntimeKey)
        ? existing
        : { targetKey, attemptCount: 0, firstAttemptAt: 0 };
    const next: IDownloadAttemptBudgetRecord = {
      targetKey,
      attemptCount: base.attemptCount + 1,
      firstAttemptAt: base.firstAttemptAt > 0 ? base.firstAttemptAt : now,
      nativeRuntimeKey: nativeRuntimeKey ?? base.nativeRuntimeKey,
    };
    this.writeDownloadAttemptBudget(next);
    const result = this.evaluateDownloadBudget(next, {
      allowRecordedAttempt: true,
    });
    if (result.givenUp) {
      defaultLogger.app.appUpdate.log(
        `recordDownloadAttempt: budget exhausted target=${targetKey} attempts=${next.attemptCount} reason=${
          result.reason ?? ''
        }`,
      );
    }
    return result;
  }

  /**
   * Clear the in-memory attempt budget after success, a target change, or
   * a bounded failed-recovery reset that grants another download round.
   */
  @backgroundMethod()
  public async resetDownloadAttemptBudget(params?: {
    targetKey?: string;
  }): Promise<void> {
    const targetKey = params?.targetKey;
    if (targetKey) {
      const existing = this.readDownloadAttemptBudget();
      // Only clear when the in-memory record matches the target being reset,
      // so an unrelated in-flight target's budget is left intact.
      if (existing && existing.targetKey !== targetKey) {
        return;
      }
    }
    this.downloadAttemptBudget = undefined;
    // Remove a stale record written by an earlier bundle. The gate never reads
    // or writes this MMKV key, so ignore storage errors during legacy cleanup.
    try {
      await appStorage.syncStorage.delete(this.downloadAttemptBudgetStorageKey);
    } catch {
      // ignore legacy key cleanup failure
    }
  }

  @backgroundMethod()
  public async updateDownloadedEvent(
    downloadedEvent: IUpdateDownloadedEvent,
    attemptId?: string,
  ) {
    return this.appShellTargetMutex.runExclusive(async () => {
      const live = await updateStore.get();
      if (
        live.status !== EAppUpdateStatus.downloadPackage ||
        !ownsAttempt(live, attemptId) ||
        (downloadedEvent?.latestVersion &&
          downloadedEvent.latestVersion !== live.latestVersion) ||
        (downloadedEvent?.bundleVersion &&
          String(downloadedEvent.bundleVersion) !==
            String(live.jsBundleVersion))
      )
        return false;
      await updateStore.set((prev) => ({
        ...prev,
        downloadedEvent,
      }));
      return true;
    });
  }

  @backgroundMethod()
  public async clearReplacedDiff(expected: {
    attemptId: string;
    latestVersion?: string;
    jsBundleVersion?: string;
    sha256?: string;
    diffSha256?: string;
    diffSignature?: string;
    downloadUrl?: string;
  }) {
    return this.appShellTargetMutex.runExclusive(async () => {
      const current = await updateStore.get();
      return Machine.flow(
        'ReplaceDiff',
        {
          owner:
            current.status === EAppUpdateStatus.downloadPackage &&
            !!current.jsBundle &&
            current.currentUpdateAttemptId === expected.attemptId &&
            current.latestVersion === expected.latestVersion &&
            current.jsBundleVersion === expected.jsBundleVersion &&
            sameSha256(current.jsBundle?.sha256, expected.sha256),
          metadata:
            current.jsBundle?.downloadUrl === expected.downloadUrl &&
            sameSha256(current.jsBundle?.diffSha256, expected.diffSha256) &&
            current.jsBundle?.diffSignature === expected.diffSignature,
        },
        {
          Superseded: () => false,
          Fail: (): never => {
            throw new OneKeyLocalError('UPDATE_REFRESH_CHANGED');
          },
          Clear: async () => {
            await BundleUpdate.clearDownload();
            return true;
          },
        },
      );
    });
  }

  @backgroundMethod()
  public async getDownloadEvent() {
    const appInfo = await updateStore.get();
    return appInfo.downloadedEvent;
  }

  @backgroundMethod()
  public async getUpdateInfo() {
    const appInfo = await updateStore.get();
    return appInfo;
  }

  // Never take a release snapshot halfway through another response's commit.
  // Network I/O runs outside the mutex and may complete out of order.
  private async claimRelease() {
    return this.releaseCommitMutex.runExclusive(() => {
      this.releaseGeneration += 1;
      return this.releaseGeneration;
    });
  }

  // The caller holds appShellTargetMutex. Revoke the native intent before
  // removing its receipt, then compare the exact queue revision after IPC.
  private async withdrawDesktopHandoff(
    snapshot: IAppUpdateInfo,
    task: IPendingInstallTask | undefined,
    reset = false,
  ) {
    const owns = (current: IAppUpdateInfo) =>
      matchesExpectedUpdateSnapshot(current, snapshot) &&
      pendingTaskMatches(task);
    if (!owns(await updateStore.get())) return;
    const receipt = snapshot.downloadedEvent;
    const shell =
      !!platformEnv.isDesktop &&
      getUpdateFileType(snapshot) === EUpdateFileType.appShell;
    await Machine.flow(
      'RevokeQuit',
      {
        desktop: shell,
        clear: true,
        url: !!receipt?.downloadUrl,
        revoked: false,
      },
      {
        false: () => undefined,
        true: () =>
          AppUpdate.prepareQuitInstall?.(undefined, {
            latestVersion: snapshot.latestVersion,
            downloadUrl: receipt?.downloadUrl,
          }),
      },
    );
    const claim = (prev: IAppUpdateInfo) => {
      if (!owns(prev)) return false;
      if (
        !shell ||
        !task ||
        task.type !== EPendingInstallTaskType.appInstall ||
        (task.status !== EPendingInstallTaskStatus.pending &&
          task.status !== EPendingInstallTaskStatus.running) ||
        task.targetAppVersion !== snapshot.latestVersion
      )
        return true;
      return Machine.flow(
        'ReleaseOwner',
        {
          current: sameUpdateArtifact(true, task.payload, snapshot, receipt),
        },
        {
          Discard: () => false,
          Commit: () => replacePendingTask(task, undefined, true),
        },
      );
    };
    if (reset) await this.resetUnlocked(claim);
    else
      await updateStore.set((prev) =>
        claim(prev) ? clearDesktopAppShellTarget(prev) : prev,
      );
  }

  @backgroundMethod()
  public async verifyDesktopAppShellBeforeDownload(options?: {
    latestVersion?: string;
    isManualCheck?: boolean;
  }): Promise<
    | { allowed: true; updateInfo?: IAppUpdateInfo }
    | { allowed: false; forceUpdateVersion?: string }
  > {
    if (!platformEnv.isDesktop) return { allowed: true };
    const current = await updateStore.get();
    if (
      !options?.latestVersion ||
      current.latestVersion !== options.latestVersion ||
      getUpdateFileType(current) !== EUpdateFileType.appShell
    ) {
      return { allowed: false };
    }

    const task = readTask();
    await this.isNeedSyncAppUpdateInfo(true);
    const generation = await this.claimRelease();
    const latest = await this.fetchConfig(options).catch(() => undefined);
    const matchesTarget = (prev: IAppUpdateInfo) =>
      generation === this.releaseGeneration &&
      pendingTaskMatches(task) &&
      matchesFailedPackageSnapshot(prev, current) &&
      prev.updateStrategy === current.updateStrategy;
    const currentVersion = platformEnv.version;
    const eligible =
      latest?.version &&
      semver.valid(latest.version) &&
      currentVersion &&
      semver.valid(currentVersion) &&
      semver.gt(latest.version, currentVersion) &&
      this.shouldUpdateFromReleaseInfo(latest);

    const strategy = latest?.updateStrategy ?? current.updateStrategy;
    return Machine.flow(
      'DesktopRefresh',
      {
        latest: !!latest,
        usable:
          !!current.storeUrl ||
          this.hasCompatibleDesktopDownload(current.downloadUrl),
        eligible: !!eligible,
        versionChanged: latest?.version !== current.latestVersion,
        manual: !!options.isManualCheck,
        strategyChanged: strategy !== current.updateStrategy,
      },
      {
        Keep: async () => {
          const info = await updateStore.get();
          return matchesTarget(info)
            ? { allowed: true, updateInfo: info }
            : { allowed: false };
        },
        Withdraw: async () => {
          await this.releaseCommitMutex.runExclusive(() =>
            this.appShellTargetMutex.runExclusive(async () => {
              if (matchesTarget(await updateStore.get()))
                await this.withdrawDesktopHandoff(current, task);
            }),
          );
          return { allowed: false };
        },
        Replace: async () => {
          if (!latest) return { allowed: false };
          // Publish the same release that superseded the old download. A second
          // request could see a different rollout or strategy.
          const replacement = await this.syncAppUpdateInfo(true, options, {
            generation,
            release: {
              ...latest,
              updateStrategy: latest.updateStrategy ?? EUpdateStrategy.manual,
            },
            matchesTarget,
          });
          return {
            allowed: false,
            forceUpdateVersion: Machine.flow(
              'PromptForce',
              {
                forced: current.updateStrategy === EUpdateStrategy.force,
                notify: replacement.status === EAppUpdateStatus.notify,
                nowForced: replacement.updateStrategy === EUpdateStrategy.force,
              },
              { true: () => replacement.latestVersion, false: () => undefined },
            ),
          };
        },
        Update: async () => {
          if (!latest) return { allowed: false };
          let updateInfo: IAppUpdateInfo | undefined;
          await updateStore.set((prev) => {
            if (!matchesTarget(prev)) return prev;
            updateInfo = {
              ...prev,
              downloadUrl: latest.downloadUrl || undefined,
              fileSize: latest.fileSize,
              sha256: latest.sha256 || undefined,
              sha512: latest.sha512 || undefined,
              storeUrl: latest.storeUrl || undefined,
              updateStrategy: strategy,
              changeLog: latest.changeLog || prev.changeLog,
              summary: latest.summary ?? prev.summary,
              updateAt: Date.now(),
            };
            return updateInfo;
          });
          return updateInfo
            ? { allowed: true, updateInfo }
            : { allowed: false };
        },
      },
    );
  }

  @backgroundMethod()
  public async refreshDownloadUrlForRetry(): Promise<{
    superseded?: boolean;
    snapshot?: IAppUpdateInfo;
    refreshed: boolean;
    transientError?: boolean;
    refreshError?: IUpdateErrorDTO;
    downloadUrl?: string;
    sha256?: string;
    sha512?: string;
    fileSize?: number;
    jsBundleDownloadUrl?: string;
    jsBundleDiffDownloadUrl?: string;
    jsBundleDiffFileSize?: number;
    jsBundleDiffSha256?: string;
    jsBundleDiffSignature?: string;
  }> {
    const before = await updateStore.get();
    try {
      // Re-fetch release info; this re-signs the download URL(s) server-side
      // and writes them back into the persist atom.
      //
      // Must force (`true`): the dead URL refresh fires on a 401/403 download
      // retry, which can land inside the normal sync throttle window. With
      // `false`, `isNeedSyncAppUpdateInfo` short-circuits to the cached atom
      // (reason `skip_sync`) and never re-signs the URL, so `after.downloadUrl`
      // stays the dead one and the retry gives up as `urlDead`. `true` bypasses
      // both the sync gate and `getAppLatestInfo`'s 5-min cache so the server
      // actually re-signs.
      let fetchPromise: Promise<IAppUpdateInfo>;
      this.nextFetchAllowInFlightDiffRefresh = true;
      try {
        fetchPromise = this.fetchAppUpdateInfo(true);
      } finally {
        this.nextFetchAllowInFlightDiffRefresh = false;
      }
      await fetchPromise;
    } catch (e) {
      const refreshError = getUpdateError(e, 'download');
      const fail = () => ({
        refreshed: false,
        refreshError,
        transientError: false,
      });
      return Machine.flow(
        'RefreshFailure',
        {
          code: refreshError.code,
          retryable: isRetryableUpdateError(refreshError),
        },
        {
          Throw: fail,
          Expired: fail,
          Retry: () => ({
            refreshed: false,
            refreshError,
            transientError: true,
          }),
          Network: () => ({
            refreshed: false,
            transientError: true,
            refreshError: {
              ...refreshError,
              code: EUpdateErrorCode.networkError,
            },
          }),
        },
      );
    }
    const key = this.computeUpdateTargetKey(before);
    let after = before;
    let readError: unknown;
    const revision = await runSnapshotResult(
      PolicyState.RetryDownload,
      PolicyEvent.Refresh,
      {
        onReadRevision: async () => {
          try {
            after = await updateStore.get();
          } catch (error) {
            readError = error;
            return PolicyEvent.ActionFailed;
          }
          return PolicyEvent[
            Machine.rules.RefreshRevision({
              boot: this.bootFailed(after, key),
              owner:
                after.currentUpdateAttemptId === before.currentUpdateAttemptId,
              same:
                after.latestVersion === before.latestVersion &&
                (after.jsBundleVersion || '') ===
                  (before.jsBundleVersion || '') &&
                sameSha256(after.jsBundle?.sha256, before.jsBundle?.sha256),
              active:
                before.status !== after.status &&
                Machine.rules.InFlight({ status: after.status }),
              withdrawn:
                !!(before.downloadUrl || before.jsBundle?.downloadUrl) &&
                !(after.downloadUrl || after.jsBundle?.downloadUrl),
              changed: before.updateStrategy !== after.updateStrategy,
            })
          ];
        },
        onRetire: async () => {
          // The caller stops on supersession. Release an abandoned slot only
          // while both the old worker and the reviewed revision still own it.
          await this.cancelTransfer(
            (current) =>
              current.currentUpdateAttemptId ===
                before.currentUpdateAttemptId &&
              current.status === before.status &&
              current.latestVersion === before.latestVersion &&
              current.jsBundleVersion === before.jsBundleVersion &&
              sameSha256(current.jsBundle?.sha256, before.jsBundle?.sha256) &&
              matchesExpectedUpdateSnapshot(current, after),
          );
          this.retireOffer(before);
          return null;
        },
        onQuarantine: async () => {
          this.quarantineOffer(key);
          return null;
        },
      },
    );
    return Machine.flow(
      'RenewalAccess',
      { event: eventName(revision.event) },
      {
        Failed: () => {
          throw readError;
        },
        Retire: () => ({ refreshed: false, superseded: true }),
        Allow: () => this.renewedMetadata(before, after),
      },
    );
  }

  private renewedMetadata(before: IAppUpdateInfo, after: IAppUpdateInfo) {
    const beforeUrl = before.downloadUrl;
    const beforeBundleUrl = before.jsBundle?.downloadUrl;
    const beforeBundleDiffUrl = before.jsBundle?.diffDownloadUrl;
    const downloadUrl = after.downloadUrl;
    const jsBundleDownloadUrl = after.jsBundle?.downloadUrl;
    const jsBundleDiffDownloadUrl = after.jsBundle?.diffDownloadUrl;
    const jsBundleDiffFileSize = after.jsBundle?.diffFileSize;
    const jsBundleDiffSha256 = after.jsBundle?.diffSha256;
    const jsBundleDiffSignature = after.jsBundle?.diffSignature;
    // "Refreshed" means we actually have a usable HTTPS URL now AND it changed
    // from the dead one (a re-signed URL differs in its query token).
    const appUrlRefreshed =
      !!downloadUrl &&
      downloadUrl.startsWith('https://') &&
      downloadUrl !== beforeUrl;
    const beforeBundleEventUrl = before.downloadedEvent?.downloadUrl;
    const bundleUrlRefreshed =
      !!jsBundleDownloadUrl &&
      jsBundleDownloadUrl.startsWith('https://') &&
      (jsBundleDownloadUrl !== beforeBundleUrl ||
        (!!beforeBundleEventUrl &&
          jsBundleDownloadUrl !== beforeBundleEventUrl));
    const bundleDiffUrlRefreshed =
      !!jsBundleDiffDownloadUrl &&
      jsBundleDiffDownloadUrl.startsWith('https://') &&
      (jsBundleDiffDownloadUrl !== beforeBundleDiffUrl ||
        jsBundleDiffSha256 !== before.jsBundle?.diffSha256 ||
        jsBundleDiffSignature !== before.jsBundle?.diffSignature);
    const bundleDiffDisabled =
      Boolean(beforeBundleDiffUrl) &&
      !jsBundleDiffDownloadUrl &&
      !!jsBundleDownloadUrl &&
      jsBundleDownloadUrl.startsWith('https://');
    return {
      snapshot: after,
      refreshed:
        appUrlRefreshed ||
        bundleUrlRefreshed ||
        bundleDiffUrlRefreshed ||
        bundleDiffDisabled,
      downloadUrl,
      sha256: appUrlRefreshed ? after.sha256 : undefined,
      sha512: appUrlRefreshed ? after.sha512 : undefined,
      fileSize: appUrlRefreshed ? after.fileSize : undefined,
      jsBundleDownloadUrl,
      jsBundleDiffDownloadUrl,
      jsBundleDiffFileSize,
      jsBundleDiffSha256,
      jsBundleDiffSignature,
    };
  }

  private async assertDevModeEnabled() {
    if (platformEnv.isDev) {
      return;
    }
    const devSettings = await devSettingsPersistAtom.get();
    if (!devSettings?.enabled) {
      throw new OneKeyLocalError('Developer mode is not enabled');
    }
  }

  // DEV ONLY: seed the app-update atom into an arbitrary scenario so QA can
  // verify the update prompt (dot / desktop button / reminder) and the
  // unified click routing without a real server response or downloaded
  // bundle. For a real end-to-end hot-update (actual download + restart) use
  // the Dev Bundle Manager instead. `ready` seeds a placeholder
  // downloadedEvent so the install path is reachable (it will fail to install
  // a non-existent package — that is expected for a pure UI test).
  @backgroundMethod()
  public async devSimulateUpdate(params: {
    fileType: EUpdateFileType;
    updateStrategy: EUpdateStrategy;
    status: EAppUpdateStatus;
    channel?: 'direct' | 'store';
  }) {
    await this.assertDevModeEnabled();
    const { fileType, updateStrategy, status, channel = 'direct' } = params;
    const isJsBundle = fileType === EUpdateFileType.jsBundle;
    // appShell → bump the app version; jsBundle → keep the app version and
    // bump only the bundle version, so resolveUpdateDecision picks the
    // intended file type.
    const latestVersion = isJsBundle
      ? platformEnv.version || '1.0.0'
      : '999.0.0';
    // Bundle versions are "seconds since 2026-01-01" (already in the tens of
    // millions). Use a value far above any real bundle so resolveUpdateDecision
    // returns jsBundleUpgrade (not jsBundleRollback) and isNeedUpdate is true.
    const jsBundleVersion = isJsBundle ? '9999999999' : undefined;
    const downloadedEvent: IUpdateDownloadedEvent = {
      downloadUrl: 'https://localhost/onekey-dev-test',
      latestVersion,
      bundleVersion: jsBundleVersion,
      signature: 'dev-simulated-signature',
    };
    await updateStore.set((prev) => ({
      ...prev,
      updateAt: Date.now(),
      updateStrategy,
      status,
      latestVersion,
      jsBundleVersion,
      errorText: undefined,
      updateError: undefined,
      changeLog: '## Dev simulated update\n\n- This is a simulated changelog.',
      storeUrl:
        !isJsBundle && channel === 'store'
          ? 'https://apps.apple.com/app/onekey/id1609559473'
          : undefined,
      downloadUrl:
        !isJsBundle && channel === 'direct'
          ? 'https://localhost/onekey-dev-test.dmg'
          : undefined,
      jsBundle: isJsBundle
        ? {
            downloadUrl: 'https://localhost/onekey-dev-test-bundle.zip',
            fileSize: 1,
            sha256: 'dev',
            signature: 'dev-simulated-signature',
          }
        : undefined,
      downloadedEvent:
        status === EAppUpdateStatus.ready ? downloadedEvent : undefined,
    }));
    return updateStore.get();
  }

  private async beginVerification(
    step: 'downloadASC' | 'verifyASC' | 'verifyPackage',
    resume: boolean,
    attemptId?: string,
  ) {
    return this.appShellTargetMutex.runExclusive(async () => {
      const appInfo = await updateStore.get();
      const { status } = appInfo;
      const next = EAppUpdateStatus[step];
      // A cold resume has no proof of the preceding action succeeding.
      // Only the running machine may advance from the previous stage.
      if (!ownsAttempt(appInfo, attemptId)) return false;
      return Machine.flow(
        'AdmitCheck',
        { status, step, resume },
        {
          false: () => {
            defaultLogger.app.appUpdate.log(
              `${step}: rejected, current status=${status}`,
            );
            return false;
          },
          true: async () => {
            if (step === 'downloadASC') clearTimeout(failedRecoveryTimerId);
            this.armStageWatchdog(step, attemptId ?? undefined);
            await updateStore.set((prev) => ({
              ...prev,
              errorText: undefined,
              updateError: undefined,
              status: next,
            }));
            // Desktop missing-package recovery can enter without a receipt.
            if (
              step !== 'downloadASC' &&
              (!platformEnv.isDesktop || appInfo.downloadedEvent)
            ) {
              this.reportOtaTelemetry({ event: 'DOWNLOAD_SUCCESS', appInfo });
            }
            return true;
          },
        },
      );
    });
  }

  @backgroundMethod()
  public async verifyPackage(resume = false, attemptId?: string) {
    return this.beginVerification('verifyPackage', resume, attemptId);
  }

  @backgroundMethod()
  public async verifyASC(resume = false, attemptId?: string) {
    return this.beginVerification('verifyASC', resume, attemptId);
  }

  @backgroundMethod()
  public async downloadASC(resume = false, attemptId?: string) {
    return this.beginVerification('downloadASC', resume, attemptId);
  }

  @backgroundMethod()
  public async verifyPackageFailed(
    error?: IUpdateErrorDTO,
    attemptId?: string,
  ) {
    return Machine.flow(
      'RecoverInstall',
      {
        install: error?.step === 'install',
        location: error?.code === EUpdateErrorCode.installLocation,
      },
      {
        true: () =>
          this.recordTransferFailure('verifyPackage', error, attemptId),
        false: async () => {
          const installError = normalizeUpdateErrorDTO(error, 'install');
          if (installError.code === EUpdateErrorCode.cancelled) return false;
          return this.appShellTargetMutex.runExclusive(async () => {
            let committed = false;
            await updateStore.set((prev) => {
              if (
                prev.status !== EAppUpdateStatus.verifyPackage ||
                !ownsAttempt(prev, attemptId)
              )
                return prev;
              committed = true;
              clearTimeout(downloadTimeoutId);
              return {
                ...prev,
                status: EAppUpdateStatus.failed,
                updateError: installError,
              };
            });
            return committed;
          });
        },
      },
    );
  }

  @backgroundMethod()
  public async installLocationFailed(
    error: IUpdateErrorDTO,
    expected?: IAppUpdateInfo,
  ) {
    const safeError = normalizeUpdateErrorDTO(error, 'install');
    if (safeError.code !== EUpdateErrorCode.installLocation) return;
    await this.appShellTargetMutex.runExclusive(async () => {
      await updateStore.set((prev) =>
        (!expected || matchesExpectedUpdateSnapshot(prev, expected)) &&
        (prev.status === EAppUpdateStatus.verifyPackage ||
          prev.status === EAppUpdateStatus.ready)
          ? Machine.flow(
              'MayCommit',
              { previous: prev.status, next: EAppUpdateStatus.failed },
              {
                false: () => prev,
                true: () => ({
                  ...prev,
                  status: EAppUpdateStatus.failed,
                  errorText:
                    getUpdateErrorI18nKey(safeError) ??
                    ETranslations.global_update_failed,
                  updateError: safeError,
                }),
              },
            )
          : prev,
      );
    });
  }

  private async quarantineInvalidAppShell(
    error: IUpdateErrorDTO,
    snapshot: IAppUpdateInfo,
  ) {
    return Machine.flow(
      'Quarantine',
      {
        desktopShell:
          !!platformEnv.isDesktop &&
          getUpdateFileType(snapshot) === EUpdateFileType.appShell,
        code: error.code,
      },
      {
        false: () => snapshot,
        true: async () => {
          let quarantined = false;
          await updateStore.set((prev) => {
            if (!matchesFailedPackageSnapshot(prev, snapshot)) return prev;
            quarantined = true;
            return { ...prev, blockedDownloadUrl: snapshot.downloadUrl };
          });
          if (
            !quarantined ||
            !matchesFailedPackageSnapshot(await updateStore.get(), snapshot)
          )
            return snapshot;
          try {
            await AppUpdate.clearPackage();
            await updateStore.set((prev) =>
              matchesFailedPackageSnapshot(prev, snapshot)
                ? { ...prev, downloadedEvent: undefined }
                : prev,
            );
            return { ...snapshot, downloadedEvent: undefined };
          } catch (cleanupError) {
            defaultLogger.app.appUpdate.log(
              `Failed to clear invalid app package: ${String(cleanupError)}`,
            );
          }
          return snapshot;
        },
      },
    );
  }

  @backgroundMethod()
  public async readyToInstall(attemptId?: string, expected?: IAppUpdateInfo) {
    return this.appShellTargetMutex.runExclusive(async () => {
      const appInfo = await updateStore.get();
      if (expected && !matchesExpectedUpdateSnapshot(appInfo, expected))
        return 'Superseded' as const;
      // A desktop re-prepare of an already ready package has no transfer.
      if (
        !(
          (attemptId ?? undefined) === undefined &&
          appInfo.status === EAppUpdateStatus.ready
        ) &&
        !ownsAttempt(appInfo, attemptId)
      )
        return 'Superseded' as const;
      const { status } = appInfo;
      return Machine.flow(
        'MayCommit',
        { previous: status, next: EAppUpdateStatus.ready },
        {
          false: () => {
            defaultLogger.app.appUpdate.log(
              `readyToInstall: rejected, current status=${status}`,
            );
            return 'Rejected' as const;
          },
          true: async () => {
            const latest = appInfo;
            const downloadedEvent = latest.downloadedEvent;
            const isMatchingDownload = isMatchingDownloadedRelease(
              latest,
              getUpdateFileType(latest) === EUpdateFileType.jsBundle,
            );
            if (!isMatchingDownload) {
              defaultLogger.app.appUpdate.log(
                'readyToInstall: downloaded release identity does not match target',
              );
              let resetToNotify = false;
              await updateStore.set((prev) => {
                if (!matchesExpectedUpdateSnapshot(prev, latest)) return prev;
                resetToNotify = true;
                return {
                  ...prev,
                  status: EAppUpdateStatus.notify,
                  readyAt: undefined,
                  downloadedEvent: undefined,
                };
              });
              if (resetToNotify) {
                clearTimeout(downloadTimeoutId);
                clearTimeout(failedRecoveryTimerId);
                Machine.flow(
                  'ReadyMismatch',
                  {
                    published: resetToNotify,
                    target: !!latest.latestVersion,
                    auto: isAutoUpdateStrategy(latest.updateStrategy),
                  },
                  {
                    false: () => undefined,
                    true: () => {
                      appEventBus.emit(
                        EAppEventBusNames.StartAutoDownloadUpdate,
                        {
                          decision: 'downloadedReleaseMismatch',
                          intent: updateIntent({
                            ...latest,
                            readyAt: undefined,
                            downloadedEvent: undefined,
                          }),
                        },
                      );
                    },
                  },
                );
              }
              return 'Rejected' as const;
            }
            clearTimeout(downloadTimeoutId);
            clearTimeout(failedRecoveryTimerId);
            const traceId = generateUUID();
            const requestSeq = await this.nextRequestSeq();
            const publishReady = async () => {
              let written: IPendingInstallTask | undefined;
              let reachedReady = false;
              try {
                const publication =
                  await this.syncPendingInstallTaskWithReleaseInfo({
                    releaseInfo: {
                      version: latest.latestVersion,
                      jsBundleVersion: latest.jsBundleVersion,
                      updateStrategy: latest.updateStrategy,
                      jsBundle: latest.jsBundle,
                      downloadUrl: latest.downloadUrl,
                      storeUrl: latest.storeUrl,
                      changeLog: latest.changeLog,
                      fileSize: latest.fileSize,
                      sha256: latest.sha256,
                      sha512: latest.sha512,
                      summary: latest.summary,
                    },
                    requestSeq,
                    traceId,
                    stage: 'ready_to_install',
                    appInfo: latest,
                  });
                written = publication.written;
                let accepted = false;
                await Machine.flow(
                  'QueueCommit',
                  {
                    result: publication.result,
                    rollback: publication.rollback,
                  },
                  {
                    Reject: () => undefined,
                    Publish: () =>
                      updateStore.set((prev) => {
                        if (
                          publication.written &&
                          !pendingTaskMatches(publication.written)
                        )
                          return prev;
                        if (!matchesExpectedUpdateSnapshot(prev, latest))
                          return prev;
                        accepted = true;
                        const desktopShell =
                          !!platformEnv.isDesktop &&
                          getUpdateFileType(prev) === EUpdateFileType.appShell;
                        return {
                          ...prev,
                          status: EAppUpdateStatus.ready,
                          readyAt: Machine.flow(
                            'KeepReadyTime',
                            {
                              desktopShell,
                              manual:
                                prev.updateStrategy === EUpdateStrategy.manual,
                              ready: status === EAppUpdateStatus.ready,
                            },
                            {
                              true: () => prev.readyAt,
                              false: () => prev.readyAt ?? Date.now(),
                            },
                          ),
                          installSource: Machine.flow(
                            'QuitSource',
                            {
                              desktopShell,
                              forced:
                                prev.updateStrategy === EUpdateStrategy.force,
                            },
                            {
                              true: () =>
                                prev.installSource ?? ('quit' as const),
                              false: () => prev.installSource,
                            },
                          ),
                        };
                      }),
                  },
                );
                reachedReady = accepted;
                if (!reachedReady)
                  return Machine.rules.PublishFailure({
                    result: publication.result,
                  });
              } finally {
                try {
                  if (!reachedReady && written) replacePendingTask(written);
                } finally {
                  await Machine.flow(
                    'UndoPrepare',
                    {
                      published: reachedReady,
                      desktop: !!platformEnv.isDesktop,
                      source: !!downloadedEvent?.downloadUrl,
                    },
                    {
                      false: () => undefined,
                      true: async () => {
                        if (downloadedEvent?.downloadUrl)
                          await AppUpdate.prepareQuitInstall?.(undefined, {
                            latestVersion: latest.latestVersion,
                            downloadUrl: downloadedEvent.downloadUrl,
                          });
                      },
                    },
                  );
                }
              }
              this.reportOtaTelemetry({
                event: 'DOWNLOAD_SUCCESS',
                appInfo: latest,
              });
              if (status === EAppUpdateStatus.verifyPackage) {
                this.reportOtaTelemetry({
                  event: 'VERIFY_SUCCESS',
                  appInfo: latest,
                });
              }
              return 'Published' as const;
            };
            const publishAndPrepareQuitInstall = async () => {
              const result = await publishReady();
              return Machine.flow(
                'Prepared',
                { result },
                {
                  Stop: () => result,
                  Publish: async () => {
                    // Electron can quit independently of the target mutex.
                    // Authorize installation only after publication commits.
                    // A lost IPC reply cannot undo the persisted Ready state.
                    await AppUpdate.prepareQuitInstall?.(latest).catch(
                      (error) =>
                        defaultLogger.app.appUpdate.log(
                          `Quit handoff unavailable: ${getUpdateError(error, 'install').code}`,
                        ),
                    );
                    return result;
                  },
                },
              );
            };
            return Machine.flow(
              'Prepare',
              {
                desktop: !!platformEnv.isDesktop,
                mac: !!platformEnv.isDesktopMac,
                bundle: getUpdateFileType(latest) === EUpdateFileType.jsBundle,
                forced: latest.updateStrategy === EUpdateStrategy.force,
                store: !!latest.storeUrl,
              },
              {
                Mac: async () => {
                  const targetKey = getTargetKey({
                    targetAppVersion: latest.latestVersion || '',
                    targetBundleVersion: String(
                      platformEnv.bundleVersion || '',
                    ),
                  });
                  return Machine.flow(
                    'ClaimTarget',
                    {
                      matching: true,
                      eligible: !(await this.shouldSkipTargetByControl(
                        targetKey,
                        traceId,
                        requestSeq,
                        false,
                      )),
                    },
                    {
                      false: async () => {
                        await updateStore.set((prev) =>
                          matchesExpectedUpdateSnapshot(prev, latest)
                            ? {
                                ...prev,
                                status: EAppUpdateStatus.done,
                                downloadedEvent: undefined,
                                errorText: undefined,
                                updateError: undefined,
                                readyAt: undefined,
                              }
                            : prev,
                        );
                        return 'Rejected' as const;
                      },
                      true: async () => {
                        if (!AppUpdate.preflightMacInstall) {
                          throw new OneKeyLocalError(
                            'macOS update preflight is unavailable',
                          );
                        }
                        await AppUpdate.preflightMacInstall(latest);
                        return publishAndPrepareQuitInstall();
                      },
                    },
                  );
                },
                Quit: publishAndPrepareQuitInstall,
                Skip: publishReady,
              },
            );
          },
        },
      );
    });
  }

  private async resetUnlocked(claim?: (current: IAppUpdateInfo) => boolean) {
    // Full-replace set: every field absent from the object literal becomes
    // undefined. The explicit values below document fields whose clearing
    // is load-bearing — most notably lastUpdateDialogShownAt, so that
    // "Clear update cache" in Settings (which calls this via clearCache)
    // genuinely re-arms the 24h dialog throttle. We write `0` (not
    // `undefined`) for that field because the jotai persist layer drops
    // `undefined` keys during JSON serialization, which would leave the
    // previous timestamp on disk and silently re-suppress the dialog.
    let committed = false;
    await updateStore.set((current) => {
      if (claim && !claim(current)) return current;
      committed = true;
      return {
        latestVersion: platformEnv.version,
        jsBundleVersion: platformEnv.bundleVersion,
        updateStrategy: EUpdateStrategy.manual,
        updateAt: 0,
        summary: '',
        status: EAppUpdateStatus.done,
        jsBundle: undefined,
        previousAppVersion: undefined,
        isRollbackTarget: undefined,
        downloadedEvent: undefined,
        lastUpdateDialogShownAt: 0,
      };
    });
    if (!committed) return;
    clearTimeout(syncTimerId);
    clearTimeout(downloadTimeoutId);
    clearTimeout(failedRecoveryTimerId);
    await this.backgroundApi.serviceApp.resetLaunchTimesAfterUpdate();
    // Schedule an immediate check so that if a newer version was released
    // while the user was installing the current one, it's discovered right away
    // instead of waiting for the next 1–1.5 hour sync cycle.
    // Guard against re-entrancy: if fetchAppUpdateInfo gets empty data from the
    // server it calls reset() again, which would schedule another fetch, creating
    // an infinite loop.  The isResetting flag breaks the cycle.
    if (!this.isResetting) {
      this.isResetting = true;
      setTimeout(() => {
        void this.fetchAppUpdateInfo().finally(() => {
          this.isResetting = false;
        });
      }, 0);
    }
  }

  @backgroundMethod()
  public async reset(expected?: IAppUpdateInfo) {
    await this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await updateStore.get();
      if (expected && !matchesExpectedUpdateSnapshot(snapshot, expected))
        return;
      if (
        platformEnv.isDesktop &&
        snapshot.downloadedEvent?.downloadUrl &&
        getUpdateFileType(snapshot) === EUpdateFileType.appShell
      ) {
        await this.withdrawDesktopHandoff(snapshot, readTask(), true);
      } else {
        await this.clearPendingForTarget(snapshot, true);
        await this.resetUnlocked();
      }
    });
  }

  @backgroundMethod()
  public async resetToManualInstall(expected?: IAppUpdateInfo) {
    await this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await updateStore.get();
      if (expected && !matchesExpectedUpdateSnapshot(snapshot, expected))
        return;
      await Machine.flow(
        'MayCommit',
        { previous: snapshot.status, next: EAppUpdateStatus.manualInstall },
        {
          false: async () => undefined,
          true: async () => {
            const receiptUrl =
              snapshot.downloadedEvent?.downloadUrl ?? snapshot.downloadUrl;
            await Machine.flow(
              'RevokeQuit',
              {
                desktop:
                  !!platformEnv.isDesktop &&
                  getUpdateFileType(snapshot) === EUpdateFileType.appShell,
                clear: true,
                url: !!receiptUrl,
                revoked: false,
              },
              {
                false: () => undefined,
                true: () =>
                  AppUpdate.prepareQuitInstall?.(undefined, {
                    latestVersion: snapshot.latestVersion,
                    downloadUrl: receiptUrl,
                  }).catch((error: unknown) => {
                    defaultLogger.app.appUpdate.log(
                      `Manual install quit revocation failed: ${getUpdateError(error, 'cleanup').code}`,
                    );
                  }),
              },
            );
            await this.clearPendingForTarget(snapshot, true);
            await updateStore.set((prev) =>
              expected && !matchesExpectedUpdateSnapshot(prev, expected)
                ? prev
                : Machine.flow(
                    'MayCommit',
                    {
                      previous: prev.status,
                      next: EAppUpdateStatus.manualInstall,
                    },
                    {
                      false: () => prev,
                      true: () => ({
                        ...prev,
                        errorText: undefined,
                        updateError: undefined,
                        installSource: undefined,
                        status: EAppUpdateStatus.manualInstall,
                      }),
                    },
                  ),
            );
          },
        },
      );
    });
  }

  @backgroundMethod()
  public async resetToInComplete(intent?: string, expected?: IAppUpdateInfo) {
    await this.appShellTargetMutex.runExclusive(async () => {
      await updateStore.set((prev) =>
        (expected && !matchesExpectedUpdateSnapshot(prev, expected)) ||
        (intent !== undefined && updateIntent(prev) !== intent)
          ? prev
          : Machine.flow(
              'MayCommit',
              {
                previous: prev.status,
                next: EAppUpdateStatus.updateIncomplete,
              },
              {
                false: () => prev,
                true: () => ({
                  ...prev,
                  errorText: undefined,
                  updateError: undefined,
                  status: EAppUpdateStatus.updateIncomplete,
                }),
              },
            ),
      );
    });
  }

  @backgroundMethod()
  public async updateLastDialogShownAt(owner: {
    intent: string;
    status: EAppUpdateStatus;
    storeUrl?: string;
  }) {
    await updateStore.set((prev) =>
      Machine.flow(
        'GuardRevision',
        {
          same:
            updateIntent(prev) === owner.intent &&
            prev.status === owner.status &&
            prev.storeUrl === owner.storeUrl,
        },
        {
          Commit: () => ({ ...prev, lastUpdateDialogShownAt: Date.now() }),
          Discard: () => prev,
        },
      ),
    );
  }

  @backgroundMethod()
  public async clearLastDialogShownAt() {
    // Write `0`, not `undefined`. The jotai persist layer (AsyncStorage on
    // native, electron-store on desktop) drops `undefined` fields during
    // serialization — JSON.stringify({a: undefined}) === '{}' — so a
    // previously-stored timestamp survives the "clear" call. `0` is a real
    // number that round-trips through persist, and showUpdateDialogUI's
    // truthy gate (`if (lastUpdateDialogShownAt && now - ... < INTERVAL)`)
    // still treats it as "never shown".
    await updateStore.set((prev) => ({
      ...prev,
      lastUpdateDialogShownAt: 0,
    }));
  }

  @backgroundMethod()
  public async clearCache(): Promise<{ cleared: boolean }> {
    return this.appShellTargetMutex.runExclusive(() =>
      installerMutex.runExclusive(async () => {
        const slot = this.installerSlot(!!(await readUiInstaller()));
        return Machine.flow('InstallerSlot', slot, {
          Wait: async () => ({ cleared: false }),
          Acquire: async () => {
            const snapshot = await updateStore.get();
            let staged = false;
            try {
              await AppUpdate.prepareQuitInstall?.(undefined, undefined, {
                forCacheClear: true,
              });
            } catch (error) {
              // A failed host preflight must not retire a staged install.
              staged = true;
              defaultLogger.app.appUpdate.log(
                `clearCache: preflight failed: ${getUpdateError(error, 'install').code}`,
              );
            }
            return Machine.flow(
              'ClearCache',
              { staged },
              {
                Keep: async () => ({ cleared: false }),
                Reset: async () => {
                  const seed =
                    PolicyState[
                      Machine.rules.WithdrawSeed({
                        pending: !!readTask(),
                        status: snapshot.status,
                      })
                    ];
                  await runFromSnapshot(seed, PolicyEvent.Withdraw, {
                    onRetire: async () => {
                      this.recoveryOffer = undefined;
                      failedRecoveryRetryCount.clear();
                      await retireTransferCommandSessions();
                      await this.cancelTransferUnlocked(() => true, true);
                      appEventBus.emit(
                        EAppEventBusNames.CancelAppUpdateTransfer,
                        undefined,
                      );
                      return null;
                    },
                  });
                  clearTimeout(downloadTimeoutId);
                  let cleanupError: IUpdateErrorDTO | undefined;
                  try {
                    await AppUpdate.clearPackage({ cancelIncoming: true });
                  } catch (error) {
                    cleanupError = getUpdateError(error, 'cleanup');
                    const { code } = cleanupError;
                    defaultLogger.app.appUpdate.log(
                      `clearCache: AppUpdate.clearPackage failed: ${code}`,
                    );
                    // Older hosts only report staging at physical cleanup.
                    if (
                      platformEnv.isDesktop &&
                      code === EUpdateErrorCode.installFailed
                    )
                      return { cleared: false };
                  }
                  await this.resetDownloadAttemptBudget();
                  try {
                    await BundleUpdate.clearDownload();
                  } catch (error) {
                    const failure = getUpdateError(error, 'cleanup');
                    cleanupError ??= failure;
                    defaultLogger.app.appUpdate.log(
                      `clearCache: BundleUpdate.clearDownload failed: ${failure.code}`,
                    );
                  }
                  await this.backgroundApi.servicePendingInstallTask.clearPendingInstallTask();
                  // reset() below schedules an immediate fetchAppUpdateInfo(forceUpdate=false)
                  // which would hit getAppLatestInfo's 5-min in-memory cache and replay the
                  // release the user just asked us to clear straight back onto the atom.
                  this.cachedUpdateInfo = undefined;
                  this.updateAt = 0;
                  void this.fetchAppChangeLog.clear();
                  await this.resetUnlocked();
                  // Keep logical cancellation even when a file could not be
                  // deleted. Only a busy installer should produce "skipped".
                  if (cleanupError) {
                    throw new OneKeyLocalError({
                      key: ETranslations.global_failed,
                      autoToast: true,
                      data: { updateError: cleanupError },
                    });
                  }
                  return { cleared: true };
                },
              },
            );
          },
        });
      }),
    );
  }

  fetchAppChangeLog = memoizee(
    async () => {
      const client = await this.getClient(EServiceEndpointEnum.Utility);
      const response = await client.get<{
        code: number;
        data: {
          changeLog: string;
        };
      }>('/utility/v1/app-update/version-info');
      const { code, data } = response.data;
      return code === 0 ? data?.changeLog : undefined;
    },
    {
      maxAge: timerUtils.getTimeDurationMs({ minute: 5 }),
      promise: true,
    },
  );

  @backgroundMethod()
  public async fetchChangeLog() {
    const changeLog = await this.fetchAppChangeLog();
    return changeLog;
  }

  @backgroundMethod()
  public async fetchAppUpdateInfoByManual() {
    return this.fetchAppUpdateInfo(true, { isManualCheck: true });
  }

  @backgroundMethod()
  public async fetchAppUpdateInfo(
    forceUpdate = false,
    options?: Pick<IReleaseSyncOptions, 'isManualCheck' | 'background'>,
  ) {
    const allowInFlightDiffMetadataRefresh =
      this.nextFetchAllowInFlightDiffRefresh;
    this.nextFetchAllowInFlightDiffRefresh = false;
    return this.syncAppUpdateInfo(forceUpdate, {
      ...options,
      allowInFlightDiffMetadataRefresh,
    });
  }

  // Called under the target lock. Never reopen a frozen target before cleanup succeeds.
  private async repairFailedDiff(
    key: string,
    appVersion: string,
    bundleVersion: string,
    next: IResponseAppUpdateInfo['jsBundle'],
  ) {
    const info = await updateStore.get();
    const reason = info.ignoredTargets?.[key]?.reason;
    const exhausted =
      reason === 'DOWNLOAD_RETRY_EXHAUSTED' || info.downloadRetryExhausted;
    return Machine.flow(
      'DiffRepair',
      {
        failed: APP_UPDATE_FAILED_STATUSES.has(info.status),
        same:
          info.latestVersion === appVersion &&
          info.jsBundleVersion === bundleVersion,
        changed: hasJsBundleDiffRepair(info, next),
        ignored: !!reason,
        other: reason !== 'DOWNLOAD_RETRY_EXHAUSTED',
        frozen: !!info.freezeUntil && info.freezeUntil > Date.now(),
        exhausted: !!exhausted,
      },
      {
        false: () => true,
        true: async () => {
          try {
            await BundleUpdate.clearDownload();
          } catch (e) {
            defaultLogger.app.appUpdate.log(
              `fetchAppUpdateInfo: diff repair clearDownload failed code=${getUpdateError(e, 'cleanup').code}`,
            );
            return false;
          }
          let current = false;
          await updateStore.set((prev) => {
            if (
              !matchesExpectedUpdateSnapshot(prev, info) ||
              prev.ignoredTargets?.[key]?.reason !== reason ||
              prev.freezeUntil !== info.freezeUntil
            )
              return prev;
            current = true;
            if (!exhausted) return prev;
            const ignoredTargets = { ...prev.ignoredTargets };
            delete ignoredTargets[key];
            const nextFullFlow = { ...prev.fullFlowRetryByTarget };
            delete nextFullFlow[
              `${FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX}${key}`
            ];
            return {
              ...prev,
              downloadRetryExhausted: undefined,
              freezeUntil: undefined,
              fullFlowRetryByTarget: Object.keys(nextFullFlow).length
                ? nextFullFlow
                : undefined,
              ignoredTargets: Object.keys(ignoredTargets).length
                ? ignoredTargets
                : undefined,
            };
          });
          if (!current) return false;
          if (exhausted) failedRecoveryRetryCount.delete(key);
          await this.resetDownloadAttemptBudget({
            targetKey: `${appVersion}:${bundleVersion}`,
          });
          return true;
        },
      },
    );
  }

  private async logSyncSkippedPendingTask(
    traceId: string,
    requestSeq: number,
    hasReleaseInfo: boolean | null = null,
  ): Promise<IAppUpdateInfo> {
    const latest = await updateStore.get();
    defaultLogger.app.appUpdate.appUpdateFetchResult({
      traceId,
      requestSeq,
      hasReleaseInfo,
      httpStatus: null,
      reason: 'skip_pending_task_not_executed',
      finalStatus: latest.status,
    });
    return latest;
  }

  private async publishPostSyncSignal({
    background,
    releaseInfo,
    decision,
    shell,
    published,
    promoted,
    blocked,
  }: {
    background: boolean;
    releaseInfo: IResponseAppUpdateInfo;
    decision: ReturnType<typeof resolveUpdateDecision>;
    shell: boolean;
    published: IAppUpdateInfo | undefined;
    promoted: boolean;
    blocked: () => Promise<boolean> | string | undefined;
  }) {
    // Discovery and cold startup use the same pinned strategy. Store
    // handoffs never run the direct downloader, even on a bad response.
    const autoDownloadEnabled =
      decision.decision !== 'appShellUpdate' ||
      !platformEnv.isDesktop ||
      (await settingsPersistAtom.get()).enableAutoDownloadAppUpdate !== false;
    const expected = published;
    await Machine.flow(
      'AutoPublish',
      {
        notify: expected?.status === EAppUpdateStatus.notify,
        promoted,
        download: shouldDownloadRelease({
          decision: decision.decision,
          strategy: releaseInfo.updateStrategy,
          store:
            !!releaseInfo.storeUrl?.startsWith('https://') ||
            !!platformEnv.isDesktopStore,
          autoEnabled: autoDownloadEnabled,
        }),
        background,
        forced: expected?.updateStrategy === EUpdateStrategy.force,
      },
      {
        Ignore: () => undefined,
        Force: () => {
          if (!expected) return;
          setTimeout(() => {
            void (async () => {
              const current = await updateStore.get();
              if (!matchesExpectedUpdateSnapshot(current, expected)) return;
              appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
                decision: decision.decision,
                intent: updateIntent(current),
                promptForce: true,
              });
            })();
          }, 0);
        },
        Download: async () => {
          if (!expected) return;
          Machine.flow(
            'AutoConsent',
            {
              enabled: autoDownloadEnabled || !shell,
              allowed: !(await blocked()),
            },
            {
              Ignore: () => undefined,
              Start: () => {
                // Use setTimeout to avoid blocking the current fetch flow.
                // Re-check status inside the callback: if the UI hook already
                // called downloadPackage(), status will be 'downloadPackage'
                // by now — skip to avoid duplicate concurrent downloads.
                setTimeout(() => {
                  void (async () => {
                    const current = await updateStore.get();
                    if (!matchesExpectedUpdateSnapshot(current, expected))
                      return;
                    defaultLogger.app.appUpdate.log(
                      `fetchAppUpdateInfo: auto-starting silent download for ${decision.decision}`,
                    );
                    appEventBus.emit(
                      EAppEventBusNames.StartAutoDownloadUpdate,
                      {
                        decision: decision.decision,
                        intent: updateIntent(current),
                      },
                    );
                  })();
                }, 0);
              },
            },
          );
        },
      },
    );
  }

  private async commitReleaseRevision({
    traceId,
    requestSeq,
    forceUpdate,
    options,
    revalidation,
    pendingTask,
    releaseInfo,
    decision,
    hasActiveCustomBundle,
  }: {
    traceId: string;
    requestSeq: number;
    forceUpdate: boolean;
    options?: IReleaseSyncOptions;
    revalidation?: {
      generation: number;
      release: IResponseAppUpdateInfo;
      matchesTarget: (info: IAppUpdateInfo) => boolean;
    };
    pendingTask?: IPendingInstallTask;
    releaseInfo: IResponseAppUpdateInfo;
    decision: ReturnType<typeof resolveUpdateDecision>;
    hasActiveCustomBundle: boolean;
  }): Promise<IAppUpdateInfo> {
    const store =
      decision.decision === 'appShellUpdate' &&
      (!!releaseInfo.storeUrl?.startsWith('https://') ||
        !!platformEnv.isDesktopStore);
    let isPendingTaskSameTarget = false;
    if (pendingTask?.status === EPendingInstallTaskStatus.pending) {
      isPendingTaskSameTarget = sameUpdateArtifact(
        pendingTask.targetAppVersion === releaseInfo.version &&
          (pendingTask.type === EPendingInstallTaskType.appInstall
            ? decision.decision === 'appShellUpdate' &&
              (pendingTask.payload.channel === 'store') === store
            : pendingTask.targetBundleVersion ===
              String(releaseInfo.jsBundleVersion || '')),
        pendingTask.payload,
        pendingTask.type === EPendingInstallTaskType.appInstall
          ? { sha256: releaseInfo.sha256, sha512: releaseInfo.sha512 }
          : releaseInfo.jsBundle,
        (await updateStore.get()).downloadedEvent,
      );
    }
    const ownsRelease = (prev: IAppUpdateInfo) =>
      !!pendingTask &&
      pendingTaskMatches(pendingTask) &&
      prev.latestVersion === pendingTask.targetAppVersion &&
      (pendingTask.type === EPendingInstallTaskType.appInstall ||
        prev.jsBundleVersion === pendingTask.targetBundleVersion);

    const publish = async () => {
      const effectiveJsBundleVersion =
        decision.decision === 'appShellUpdate'
          ? undefined
          : releaseInfo.jsBundleVersion || undefined;
      const effectiveJsBundle =
        decision.decision === 'appShellUpdate'
          ? undefined
          : releaseInfo.jsBundle || undefined;

      const accepted = this.shouldUpdateFromReleaseInfo(
        releaseInfo,
        hasActiveCustomBundle,
      );
      const shell = decision.decision === 'appShellUpdate';
      const bundle =
        decision.decision === 'jsBundleUpgrade' ||
        decision.decision === 'jsBundleRollback';
      const version = shell
        ? String(platformEnv.bundleVersion || '')
        : effectiveJsBundleVersion;
      const targetKey =
        releaseInfo.version && (shell || (bundle && version))
          ? getTargetKey({
              targetAppVersion: releaseInfo.version,
              targetBundleVersion: version ?? '',
            })
          : undefined;
      // Check again before dispatch because publication can yield to another update.
      const blocked = () =>
        targetKey &&
        this.shouldSkipTargetByControl(
          targetKey,
          traceId,
          requestSeq,
          false,
          releaseInfo.updateStrategy === EUpdateStrategy.force
            ? { isForceUpdate: true }
            : undefined,
        );
      let blockedByControl = false;

      let published: IAppUpdateInfo | undefined;
      let wasForced = false;
      let promoted = false;
      await this.appShellTargetMutex.runExclusive(async () => {
        if (!pendingTaskMatches(pendingTask)) return;
        if (targetKey) {
          if (
            bundle &&
            releaseInfo.version &&
            effectiveJsBundleVersion &&
            !(await this.repairFailedDiff(
              targetKey,
              releaseInfo.version,
              effectiveJsBundleVersion,
              effectiveJsBundle,
            ))
          )
            return;
          blockedByControl = Boolean(await blocked());
        }
        let expectedTask = pendingTask;
        let supersededQuitTarget:
          | { latestVersion?: string; downloadUrl?: string }
          | undefined;
        let revokedQuitTarget: typeof supersededQuitTarget;
        let withdrawal: IAppUpdateInfo | undefined;
        const publishReleaseInfo = (prev: IAppUpdateInfo): IAppUpdateInfo => {
          published = undefined;
          wasForced = prev.updateStrategy === EUpdateStrategy.force;
          if (!pendingTaskMatches(expectedTask)) return prev;
          if (revalidation && !revalidation.matchesTarget(prev)) return prev;
          const consider = (shouldUpdate: boolean) => {
            const isUpdating = prev.status !== EAppUpdateStatus.done;
            const isFailed = APP_UPDATE_FAILED_STATUSES.has(prev.status);
            const isRollbackDecision = decision.decision === 'jsBundleRollback';
            const prevTargetBundle = prev.jsBundleVersion || undefined;
            const nextTargetBundle = effectiveJsBundleVersion;
            const isDifferentTarget =
              prev.latestVersion !== releaseInfo.version ||
              prevTargetBundle !== nextTargetBundle ||
              prev.jsBundle?.sha256?.toLowerCase() !==
                effectiveJsBundle?.sha256?.toLowerCase() ||
              prev.jsBundle?.signature !== effectiveJsBundle?.signature ||
              (pendingTask?.status === EPendingInstallTaskStatus.pending &&
                !!pendingTask.payload &&
                !isPendingTaskSameTarget) ||
              (shell &&
                (isStoreUpdateChannel(prev) !== store ||
                  prev.sha256?.toLowerCase() !==
                    releaseInfo.sha256?.toLowerCase() ||
                  prev.sha512 !== releaseInfo.sha512)) ||
              Boolean(prev.isRollbackTarget) !== isRollbackDecision;

            const isDiffIdentityChanged =
              Boolean(prev.jsBundle?.diffDownloadUrl) !==
                Boolean(effectiveJsBundle?.diffDownloadUrl) ||
              (prev.jsBundle?.diffSha256 || undefined) !==
                (effectiveJsBundle?.diffSha256 || undefined) ||
              (prev.jsBundle?.diffSignature || undefined) !==
                (effectiveJsBundle?.diffSignature || undefined);

            const hold = Machine.rules.HoldRevision({
              update: !!shouldUpdate,
              active: isUpdating,
              kind: decision.decision,
              blocked: !!blockedByControl,
              desktop: !!platformEnv.isDesktop,
            });
            const preserve = Machine.rules.PreserveTransfer({
              active: Machine.rules.InFlight({ status: prev.status }),
              update: !!shouldUpdate,
              revalidate: !!revalidation,
              changed: isDifferentTarget,
              diff: isDiffIdentityChanged,
              allowed: !!options?.allowInFlightDiffMetadataRefresh,
            });
            const keep = (updateStrategy: EUpdateStrategy) => {
              defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                traceId,
                requestSeq,
                upsertAction: 'noop',
                reason: 'status_kept',
                decision: shouldUpdate ? 'should_update' : 'no_update',
                prevStatus: prev.status,
                nextStatus: prev.status,
                prevLatestVersion: prev.latestVersion ?? null,
                nextVersion: prev.latestVersion ?? null,
                prevBundleVersion: prev.jsBundleVersion ?? null,
                nextBundleVersion: prev.jsBundleVersion ?? null,
              });
              return { ...prev, updateStrategy, updateAt: Date.now() };
            };
            const publishRevision = () => {
              const currentVersion = semver.valid(prev.latestVersion || '');
              const incomingVersion = semver.valid(releaseInfo.version || '');
              const repaired =
                isFailed &&
                ((!!currentVersion &&
                  !!incomingVersion &&
                  !semver.eq(currentVersion, incomingVersion)) ||
                  prevTargetBundle !== nextTargetBundle ||
                  (!!prev.jsBundle?.sha256 &&
                    !!effectiveJsBundle?.sha256 &&
                    !sameSha256(
                      prev.jsBundle.sha256,
                      effectiveJsBundle.sha256,
                    )) ||
                  hasJsBundleDiffRepair(prev, effectiveJsBundle) ||
                  (!!prev.blockedDownloadUrl &&
                    !!releaseInfo.downloadUrl &&
                    (releaseInfo.downloadUrl !== prev.blockedDownloadUrl ||
                      (releaseInfo.sha512 || undefined) !==
                        (prev.sha512 || undefined) ||
                      (releaseInfo.sha256 || undefined) !==
                        (prev.sha256 || undefined))));
              const write = (
                shouldTransitionToNotify: boolean,
                clearErrors: boolean,
                shouldClearDownloadedEvent: boolean,
              ) =>
                Machine.flow(
                  'RevokeQuit',
                  {
                    desktop: !!platformEnv.isDesktop,
                    clear: shouldClearDownloadedEvent,
                    url: !!prev.downloadedEvent?.downloadUrl,
                    revoked:
                      revokedQuitTarget?.latestVersion === prev.latestVersion &&
                      revokedQuitTarget?.downloadUrl ===
                        prev.downloadedEvent?.downloadUrl,
                  },
                  {
                    true: () => {
                      supersededQuitTarget = {
                        latestVersion: prev.latestVersion,
                        downloadUrl: prev.downloadedEvent?.downloadUrl,
                      };
                      return prev;
                    },
                    false: () => {
                      const forceBundle =
                        shouldUpdate &&
                        decision.decision === 'jsBundleUpgrade' &&
                        releaseInfo.updateStrategy === EUpdateStrategy.force &&
                        prev.status === EAppUpdateStatus.ready;
                      let owned = true;
                      Machine.flow(
                        'DropPending',
                        {
                          pending:
                            pendingTask?.status ===
                            EPendingInstallTaskStatus.pending,
                          same: isPendingTaskSameTarget,
                          forceBundle,
                          publish: shouldTransitionToNotify,
                        },
                        {
                          false: () => undefined,
                          true: () => {
                            owned = replacePendingTask(expectedTask);
                            if (owned)
                              defaultLogger.app.appUpdate.pendingTaskCleared?.({
                                traceId,
                                requestSeq,
                                reason: isPendingTaskSameTarget
                                  ? 'superseded_by_force'
                                  : 'superseded_by_newer_target',
                                ...this.buildTaskLogFields(pendingTask),
                              });
                          },
                        },
                      );
                      if (!owned) return prev;
                      const nextStatus = shouldTransitionToNotify
                        ? EAppUpdateStatus.notify
                        : prev.status;

                      defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                        traceId,
                        requestSeq,
                        upsertAction: shouldTransitionToNotify
                          ? 'update'
                          : 'noop',
                        reason: shouldTransitionToNotify
                          ? 'status_transition_to_notify'
                          : 'status_kept',
                        decision: shouldUpdate ? 'should_update' : 'no_update',
                        prevStatus: prev.status,
                        nextStatus,
                        prevLatestVersion: prev.latestVersion ?? null,
                        nextVersion:
                          releaseInfo.version || prev.latestVersion || null,
                        prevBundleVersion: prev.jsBundleVersion ?? null,
                        nextBundleVersion: effectiveJsBundleVersion ?? null,
                      });

                      published = {
                        ...prev,
                        ...releaseInfo,
                        storeUrl: releaseInfo.storeUrl || undefined,
                        downloadUrl: releaseInfo.downloadUrl || undefined,
                        changeLog: releaseInfo.changeLog || undefined,
                        fileSize: releaseInfo.fileSize,
                        sha256: releaseInfo.sha256 || undefined,
                        sha512: releaseInfo.sha512 || undefined,
                        jsBundleVersion: effectiveJsBundleVersion,
                        jsBundle: effectiveJsBundle,
                        summary: releaseInfo?.summary || '',
                        latestVersion:
                          releaseInfo.version || prev.latestVersion,
                        updateAt: Date.now(),
                        errorText: clearErrors ? undefined : prev.errorText,
                        updateError: clearErrors ? undefined : prev.updateError,
                        downloadedEvent: shouldClearDownloadedEvent
                          ? undefined
                          : prev.downloadedEvent,
                        readyAt: shouldTransitionToNotify
                          ? undefined
                          : prev.readyAt,
                        installSource: shouldTransitionToNotify
                          ? undefined
                          : prev.installSource,
                        blockedDownloadUrl:
                          releaseInfo.downloadUrl === prev.blockedDownloadUrl &&
                          releaseInfo.version === prev.latestVersion &&
                          (releaseInfo.sha512 || undefined) ===
                            (prev.sha512 || undefined) &&
                          (releaseInfo.sha256 || undefined) ===
                            (prev.sha256 || undefined)
                            ? prev.blockedDownloadUrl
                            : undefined,
                        status: nextStatus,
                        isRollbackTarget: isRollbackDecision,
                        previousAppVersion: shouldTransitionToNotify
                          ? platformEnv.version
                          : prev.previousAppVersion,
                      };
                      return published;
                    },
                  },
                );
              return Machine.flow(
                'Publication',
                {
                  status: prev.status,
                  update: !!shouldUpdate,
                  revalidate: !!revalidation,
                  changed: isDifferentTarget,
                  repaired,
                },
                {
                  Replace: () => write(true, true, true),
                  Reset: () => write(true, true, false),
                  Publish: () => write(true, false, false),
                  Keep: () => write(false, false, false),
                },
              );
            };
            return Machine.flow(
              'RevisionPlan',
              {
                hold,
                preserve,
                relax: Machine.rules.RelaxForce(
                  forceRelaxationFacts(prev, { decision, releaseInfo }),
                ),
              },
              {
                Keep: () => keep(prev.updateStrategy),
                Relax: () => keep(releaseInfo.updateStrategy),
                Publish: publishRevision,
              },
            );
          };
          return Machine.flow(
            'ReleaseAdmission',
            {
              update: accepted,
              blocked: blockedByControl,
              revalidate: !!revalidation,
            },
            {
              Update: () => consider(true),
              Withdraw: () => {
                withdrawal = prev;
                return prev;
              },
              Keep: () => consider(false),
            },
          );
        };
        await withQuitRevocation(async () => {
          for (;;) {
            supersededQuitTarget = undefined;
            await updateStore.set(publishReleaseInfo);
            if (withdrawal) {
              await this.withdrawDesktopHandoff(withdrawal, pendingTask);
              return;
            }
            if (!supersededQuitTarget) break;
            if (!pendingTaskMatches(expectedTask)) return;
            if (expectedTask?.type === EPendingInstallTaskType.appInstall) {
              if (expectedTask.status !== EPendingInstallTaskStatus.pending)
                return;
              expectedTask = markQuitRevocation(expectedTask, 'withdraw');
              if (!expectedTask) return;
            }
            await AppUpdate.prepareQuitInstall?.(
              undefined,
              supersededQuitTarget,
            );
            revokedQuitTarget = supersededQuitTarget;
          }
        });
        const ready = published;
        if (!ready) return;
        await Machine.flow(
          'ReadyBundleSync',
          {
            readyUpgrade:
              ready.status === EAppUpdateStatus.ready &&
              decision.decision === 'jsBundleUpgrade',
            update: accepted,
            blocked: blockedByControl,
            wasForced,
            forced: ready.updateStrategy === EUpdateStrategy.force,
            auto: isAutoUpdateStrategy(ready.updateStrategy),
            empty: pendingTaskMatches(undefined),
          },
          {
            Ignore: () => undefined,
            Promote: () => {
              promoted = true;
            },
            Restore: async () => {
              await this.pendingInstallTaskService.syncPendingInstallTaskWithReleaseInfo(
                {
                  releaseInfo,
                  appInfo: ready,
                  traceId,
                  requestSeq,
                  stage: 'ready_to_install',
                  restoreReady: true,
                },
              );
            },
          },
        );
      });

      await this.publishPostSyncSignal({
        background: (!forceUpdate || !!options?.background) && !revalidation,
        releaseInfo,
        decision,
        shell,
        published,
        promoted,
        blocked,
      });
      return updateStore.get();
    };

    return Machine.flow(
      'RetainTask',
      {
        same: isPendingTaskSameTarget,
        forced: releaseInfo.updateStrategy === EUpdateStrategy.force,
        rollback: decision.decision === 'jsBundleRollback',
        consent: Machine.rules.ConsentWithdrawn({
          manual: releaseInfo.updateStrategy === EUpdateStrategy.manual,
          bundle: pendingTask?.type === EPendingInstallTaskType.jsBundleSwitch,
          wasManual:
            pendingTask?.type === EPendingInstallTaskType.appInstall &&
            pendingTask.payload.updateStrategy === EUpdateStrategy.manual,
        }),
      },
      {
        Review: publish,
        Retain: async () => {
          await updateStore.set((prev) =>
            ownsRelease(prev) &&
            releaseInfo.updateStrategy !== undefined &&
            prev.updateStrategy !== releaseInfo.updateStrategy
              ? {
                  ...prev,
                  updateStrategy: releaseInfo.updateStrategy,
                  updateAt: Date.now(),
                }
              : prev,
          );
          return this.logSyncSkippedPendingTask(traceId, requestSeq);
        },
        Retire: async () => {
          await runFromSnapshot(PolicyState.Pending, PolicyEvent.Withdraw, {
            onRetire: async () => {
              await this.appShellTargetMutex.runExclusive(async () => {
                if (!pendingTask) return;
                const snapshot = await updateStore.get();
                // The atom and queue have separate storage keys. RetainTask
                // already matched the artifact and excluded corrective rollback.
                if (
                  pendingTask.type === EPendingInstallTaskType.jsBundleSwitch &&
                  !pendingTask.restartOnly &&
                  snapshot.status === EAppUpdateStatus.done &&
                  (!snapshot.latestVersion ||
                    snapshot.latestVersion === '0.0.0')
                ) {
                  replacePendingTask(pendingTask);
                  return;
                }
                if (!ownsRelease(snapshot)) return;
                await retireUnapprovedTask(pendingTask, snapshot);
              });
              return null;
            },
          });
          return this.logSyncSkippedPendingTask(traceId, requestSeq);
        },
      },
    );
  }

  private async fetchAndEvaluateRelease({
    traceId,
    requestSeq,
    forceUpdate,
    options,
    revalidation,
    pendingTask,
  }: {
    traceId: string;
    requestSeq: number;
    forceUpdate: boolean;
    options?: IReleaseSyncOptions;
    revalidation?: {
      generation: number;
      release: IResponseAppUpdateInfo;
      matchesTarget: (info: IAppUpdateInfo) => boolean;
    };
    pendingTask?: IPendingInstallTask;
  }): Promise<IAppUpdateInfo> {
    const isManualCheck = Boolean(options?.isManualCheck);
    const due =
      !revalidation &&
      (await this.isNeedSyncAppUpdateInfo(forceUpdate || isManualCheck));
    const skip = async () => {
      defaultLogger.app.appUpdate.isNeedSyncAppUpdateInfo(false);
      const latest = await updateStore.get();
      defaultLogger.app.appUpdate.appUpdateFetchResult({
        traceId,
        requestSeq,
        hasReleaseInfo: null,
        httpStatus: null,
        reason: 'skip_sync',
        finalStatus: latest.status,
      });
      return latest;
    };
    const evaluate = async (
      releaseInfo: IResponseAppUpdateInfo | undefined,
    ) => {
      defaultLogger.app.appUpdate.fetchConfig(releaseInfo);
      defaultLogger.app.appUpdate.appUpdateFetchResult(
        {
          traceId,
          requestSeq,
          hasReleaseInfo: !!releaseInfo,
          httpStatus: null,
        },
        releaseInfo ? 'info' : 'warn',
      );
      const missing = async () => {
        if (pendingTask?.status === EPendingInstallTaskStatus.pending) {
          return this.logSyncSkippedPendingTask(
            traceId,
            requestSeq,
            !!releaseInfo,
          );
        }
        defaultLogger.app.appUpdate.appUpdateDecisionResolved(
          {
            traceId,
            requestSeq,
            decision: 'invalidRemote',
            reason: 'missing_release_versions',
            allowRollback: true,
            currentAppVersion: platformEnv.version || '',
            currentBundleVersion: String(platformEnv.bundleVersion || ''),
            targetAppVersion: releaseInfo?.version ?? null,
            targetBundleVersion: releaseInfo?.jsBundleVersion ?? null,
            ...this.buildTaskLogFields(null),
          },
          'warn',
        );
        const latest = await updateStore.get();
        defaultLogger.app.appUpdate.appUpdateFetchResult({
          traceId,
          requestSeq,
          hasReleaseInfo: !!releaseInfo,
          httpStatus: null,
          finalStatus: latest.status,
          latestVersion: latest.latestVersion ?? null,
          latestBundleVersion: latest.jsBundleVersion ?? null,
        });
        return latest;
      };
      if (!releaseInfo) return missing();
      // Only explicit emptiness can withdraw all custom bundles. A response
      // without a bundle version may just mean that the installed one matched.
      const empty = releaseInfo.jsBundleCount === 0;
      const hasActiveCustomBundle = await Machine.flow(
        'ProbeBuiltin',
        { empty, bundle: !!releaseInfo.jsBundleVersion },
        {
          false: () => false,
          true: async () => {
            try {
              return !!(await BundleUpdate.getJsBundlePath());
            } catch (error) {
              defaultLogger.app.appUpdate.appUpdateFetchResult(
                {
                  traceId,
                  requestSeq,
                  reason: 'builtin_probe_failed',
                  errorCode: getUpdateError(error, 'download').code,
                },
                'warn',
              );
              return false;
            }
          },
        },
      );
      const decision = resolveUpdateDecision({
        currentAppVersion: platformEnv.version,
        currentBundleVersion: platformEnv.bundleVersion,
        remoteAppVersion: releaseInfo.version,
        remoteBundleVersion: releaseInfo.jsBundleVersion,
        allowRollback: true,
        hasActiveCustomBundle,
      });
      defaultLogger.app.appUpdate.appUpdateDecisionResolved(
        {
          traceId,
          requestSeq,
          decision: decision.decision,
          reason: decision.reason,
          allowRollback: true,
          currentAppVersion: platformEnv.version || '',
          currentBundleVersion: String(platformEnv.bundleVersion || ''),
          targetAppVersion: releaseInfo.version ?? null,
          targetBundleVersion: releaseInfo.jsBundleVersion ?? null,
          ...this.buildTaskLogFields(null),
        },
        decision.isValid ? 'info' : 'warn',
      );
      const withdraw =
        empty &&
        releaseInfo.version === platformEnv.version &&
        !releaseInfo.jsBundleVersion &&
        hasWithdrawableBundle(await updateStore.get(), pendingTask);
      const schedule = async () => {
        await this.appShellTargetMutex.runExclusive(() =>
          queueBuiltin(
            {
              taskId: `jsbundle:${platformEnv.version || ''}:builtin`,
              revision: requestSeq,
            },
            {
              onQueueBuiltin: async () => {
                const stored = await this.scheduleRollbackToBuiltinTask({
                  policy: { decision, releaseInfo },
                  existingTask: pendingTask,
                  withdraw,
                  reason: 'jsBundleCount_is_zero',
                  requestSeq,
                  appVersion: platformEnv.version || '',
                });
                return PolicyEvent[Machine.rules.QueueResult({ stored })];
              },
            },
          ),
        );
        return updateStore.get();
      };
      return Machine.flow(
        'Discovery',
        {
          empty,
          custom: hasActiveCustomBundle,
          revalidate: !!revalidation,
          kind: decision.decision,
          version: !!(releaseInfo.version || releaseInfo.jsBundleVersion),
          withdraw,
        },
        {
          Schedule: schedule,
          Withdraw: async () => {
            await this.appShellTargetMutex.runExclusive(() =>
              this.withdrawBundleRelease(
                { decision, releaseInfo },
                pendingTask,
              ),
            );
            return updateStore.get();
          },
          Review: () =>
            this.commitReleaseRevision({
              traceId,
              requestSeq,
              forceUpdate,
              options,
              revalidation,
              pendingTask,
              releaseInfo,
              decision,
              hasActiveCustomBundle,
            }),
          Missing: missing,
        },
      );
    };
    const fetch = async () => {
      defaultLogger.app.appUpdate.isNeedSyncAppUpdateInfo(true);
      const generation =
        revalidation?.generation ?? (await this.claimRelease());
      const releaseInfo =
        revalidation?.release ??
        (await this.getAppLatestInfo(forceUpdate, options));
      return this.releaseCommitMutex.runExclusive(() =>
        Machine.flow(
          'ReleaseOwner',
          { current: generation === this.releaseGeneration },
          {
            Discard: () => updateStore.get(),
            Commit: () => evaluate(releaseInfo),
          },
        ),
      );
    };
    return Machine.flow(
      'SyncRequest',
      { due, revalidate: !!revalidation },
      { Skip: skip, Fetch: fetch },
    );
  }

  private async syncAppUpdateInfo(
    forceUpdate: boolean,
    options?: IReleaseSyncOptions,
    revalidation?: {
      generation: number;
      release: IResponseAppUpdateInfo;
      matchesTarget: (info: IAppUpdateInfo) => boolean;
    },
  ): Promise<IAppUpdateInfo> {
    await this.cleanupUpdateControlState();
    const traceId = generateUUID();
    const requestSeq = await this.nextRequestSeq();
    defaultLogger.app.appUpdate.appUpdateFetchStart({
      traceId,
      requestSeq,
      forceUpdate,
      taskId: null,
      revision: null,
      action: null,
    });

    // Dev mode: skip all server bundle update checks when the toggle is on.
    // This prevents auto-rollback from interfering with QA/dev bundle testing.
    try {
      const devSettings = await devSettingsPersistAtom.get();
      if (
        devSettings.enabled &&
        devSettings.settings?.ignoreServerBundleUpdate
      ) {
        defaultLogger.app.appUpdate.log(
          'fetchAppUpdateInfo: skipped — ignoreServerBundleUpdate is enabled',
        );
        return await updateStore.get();
      }
    } catch (error) {
      defaultLogger.app.appUpdate.appUpdateFetchResult(
        {
          traceId,
          requestSeq,
          reason: 'dev_override_check_failed',
          errorCode: getUpdateError(error, 'download').code,
        },
        'warn',
      );
    }

    const run = (pendingTask?: IPendingInstallTask) =>
      this.fetchAndEvaluateRelease({
        traceId,
        requestSeq,
        forceUpdate,
        options,
        revalidation,
        pendingTask,
      });
    const task = await this.releaseCommitMutex.runExclusive(async () => {
      const current = readTask();
      if (!current?.quitRevocation) return current;
      await this.appShellTargetMutex.runExclusive(async () =>
        retireUnapprovedTask(current, await updateStore.get()),
      );
      return readTask();
    });
    if (task?.quitRevocation) return updateStore.get();
    return Machine.flow(
      'RefreshOwner',
      {
        running: task?.status === EPendingInstallTaskStatus.running,
        applied:
          task?.status === EPendingInstallTaskStatus.appliedWaitingVerify,
      },
      {
        Refresh: () => run(task ?? undefined),
        InspectActivation: async () => {
          if (!task) return this.logSyncSkippedPendingTask(traceId, requestSeq);
          await this.pendingInstallTaskService.inspectActivation(task);
          const next = await getPendingInstallTask();
          return Machine.flow(
            'Activation',
            {
              same:
                !next ||
                (next.taskId === task.taskId &&
                  next.revision === task.revision),
              running: next?.status === EPendingInstallTaskStatus.running,
              applied:
                next?.status === EPendingInstallTaskStatus.appliedWaitingVerify,
            },
            {
              Wait: () => this.logSyncSkippedPendingTask(traceId, requestSeq),
              Refresh: () => run(next ?? undefined),
            },
          );
        },
      },
    );
  }

  // ---- Dev Bundle Switcher ----

  private getDevBundleSwitcherClient = memoizee(
    async () => {
      const client = await appApiClient.getBasicClient({
        name: EServiceEndpointEnum.Utility,
        endpoint: buildServiceEndpoint({
          serviceName: EServiceEndpointEnum.Utility,
          env: 'test',
        }),
      });
      // The test endpoint is not in the prod domain whitelist, so the global
      // interceptor skips x-onekey-* headers. Inject them explicitly here.
      client.interceptors.request.use(async (config) => {
        const headers = await getRequestHeaders();
        Object.entries(headers).forEach(([key, val]) => {
          config.headers[key] = val;
        });
        return config;
      });
      return client;
    },
    { promise: true },
  );

  private async _devFetchBundleVersions(): Promise<
    { version: string; bundleCount: number }[]
  > {
    try {
      const client = await this.getDevBundleSwitcherClient();
      const response = await client.get<{
        code: number;
        data: { version: string; bundleCount: number }[];
      }>('/utility/v1/app-update/bundle-versions');
      const { code, data } = response.data;
      if (code === 0 && data) {
        defaultLogger.app.jsBundleDev.fetchBundleVersions({
          resultCount: data.length,
          versions: data,
        });
        return data;
      }
      defaultLogger.app.jsBundleDev.fetchBundleVersionsError(
        `Unexpected response code: ${code}`,
      );
      return [];
    } catch (e) {
      defaultLogger.app.jsBundleDev.fetchBundleVersionsError(
        (e as Error)?.message || 'Unknown error',
      );
      return [];
    }
  }

  @backgroundMethod()
  async devFetchBundleVersions() {
    await this.assertDevModeEnabled();
    return this._devFetchBundleVersions();
  }

  private async _devFetchBundlesForVersion(version: string): Promise<
    {
      bundleVersion?: string;
      ciBundleVersion: string;
      downloadUrl: string;
      sha256: string;
      signature?: string;
      fileSize: number;
      diffDownloadUrl?: string;
      diffSha256?: string;
      diffFileSize?: number;
      diffSignature?: string;
      commitHash?: string;
      branch?: string;
      prTitle?: string;
      changeLog?: string;
      buildNumber?: string;
    }[]
  > {
    try {
      const client = await this.getDevBundleSwitcherClient();
      const response = await client.get<{
        code: number;
        data: {
          bundleVersion?: string;
          ciBundleVersion: string;
          downloadUrl: string;
          sha256: string;
          signature?: string;
          fileSize: number;
          diffDownloadUrl?: string;
          diffSha256?: string;
          diffFileSize?: number;
          diffSignature?: string;
          commitHash?: string;
          branch?: string;
          prTitle?: string;
          buildNumber?: string;
        }[];
      }>('/utility/v1/app-update/bundles', {
        params: { version },
      });
      const { code, data } = response.data;
      if (code === 0 && data) {
        defaultLogger.app.jsBundleDev.fetchBundles({
          version,
          resultCount: data.length,
          bundles: data.map((item) => ({
            bundleVersion: item.ciBundleVersion,
            downloadUrl: item.downloadUrl,
            sha256: item.sha256,
            fileSize: item.fileSize,
          })),
        });
        return data.map((item) => ({
          bundleVersion: item.bundleVersion,
          ciBundleVersion: item.ciBundleVersion,
          downloadUrl: item.downloadUrl,
          sha256: item.sha256,
          signature: item.signature || PLACEHOLDER_SIGNATURE,
          fileSize: item.fileSize,
          ...(item.diffDownloadUrl !== undefined
            ? { diffDownloadUrl: item.diffDownloadUrl }
            : {}),
          ...(item.diffSha256 !== undefined
            ? { diffSha256: item.diffSha256 }
            : {}),
          ...(item.diffFileSize !== undefined
            ? { diffFileSize: item.diffFileSize }
            : {}),
          ...(item.diffSignature !== undefined
            ? { diffSignature: item.diffSignature }
            : {}),
          commitHash: item.commitHash,
          branch: item.branch,
          prTitle: item.prTitle,
          changeLog: item.commitHash
            ? `${item.branch || ''} ${item.commitHash.slice(0, 8)}`.trim()
            : undefined,
          buildNumber: item.buildNumber,
        }));
      }
      defaultLogger.app.jsBundleDev.fetchBundlesError({
        version,
        error: `Unexpected response code: ${code}`,
      });
      return [];
    } catch (e) {
      defaultLogger.app.jsBundleDev.fetchBundlesError({
        version,
        error: (e as Error)?.message || 'Unknown error',
      });
      return [];
    }
  }

  @backgroundMethod()
  async devFetchBundlesForVersion(version: string) {
    await this.assertDevModeEnabled();
    return this._devFetchBundlesForVersion(version);
  }

  @backgroundMethod()
  async devSearchBundleByCommit(commitHash: string): Promise<
    {
      version: string;
      bundle: {
        bundleVersion?: string;
        ciBundleVersion: string;
        downloadUrl: string;
        sha256: string;
        signature?: string;
        fileSize: number;
        diffDownloadUrl?: string;
        diffSha256?: string;
        diffFileSize?: number;
        diffSignature?: string;
        commitHash?: string;
        branch?: string;
        prTitle?: string;
        changeLog?: string;
        buildNumber?: string;
      };
    }[]
  > {
    await this.assertDevModeEnabled();
    const needle = commitHash.trim().toLowerCase();
    if (!needle) return [];
    // Only search the current app version's bundles — dev builds
    // only switch bundles within the same major version.
    const currentVersion = String(platformEnv.version);
    const bundles = await this._devFetchBundlesForVersion(currentVersion);
    const match = bundles.find(
      (b) =>
        (b.commitHash || '').toLowerCase().startsWith(needle) ||
        (b.ciBundleVersion || '').toLowerCase().includes(needle),
    );
    return match ? [{ version: currentVersion, bundle: match }] : [];
  }

  // Persistent rate-limit window for pruneStaleArtifacts: at most one sweep
  // per 24h across launches (the per-launch flag only dedupes within a
  // single process).
  static PRUNE_STALE_ARTIFACTS_MIN_INTERVAL = 24 * 60 * 60 * 1000;

  // Volatile per-launch debounce: pruneStaleArtifacts is a cold-start idle
  // sweep that must run at most once per app launch.
  private hasPrunedStaleArtifactsThisLaunch = false;

  /**
   * Cold-start idle cleanup of stale download artifacts (called once per
   * launch from the post-first-render idle hook). Never throws — cleanup
   * must never crash boot.
   *
   * - Log archives: removes ZIPs left by the previous launch on every launch.
   * - Bundle: always attempts BundleUpdate.pruneStaleAppVersionBundles()
   *   (native / desktop self-contained: keeps every artifact whose
   *   appVersion == running native binary, deletes the rest, hard-refuses
   *   to delete the current appVersion). Skipped while an OTA
   *   download/install is in progress.
   * - APK (Android only): only when there is NO update available
   *   (status === done and no running pending-install task) do we wipe the
   *   standalone APK cache. If an update is available / downloading /
   *   downloaded-pending-install, the apk wipe is skipped so the pending
   *   package survives.
   */
  @backgroundMethod()
  public async pruneStaleArtifacts(
    logArchiveCreatedBefore: number,
  ): Promise<void> {
    if (this.hasPrunedStaleArtifactsThisLaunch) {
      return;
    }
    this.hasPrunedStaleArtifactsThisLaunch = true;

    try {
      await loggerUtils.cleanupLogArchives(logArchiveCreatedBefore);
    } catch (error) {
      defaultLogger.app.appUpdate.log(
        `pruneStaleArtifacts: log archive cleanup failed: ${
          (error as Error)?.message ?? 'unknown'
        }`,
      );
    }

    const now = Date.now();
    const previous = (await updateStore.get()).lastPruneStaleArtifactsAt ?? 0;
    await Machine.flow(
      'SweepDue',
      {
        recent:
          now - previous < ServiceAppUpdate.PRUNE_STALE_ARTIFACTS_MIN_INTERVAL,
      },
      {
        false: () => undefined,
        true: async () => {
          await updateStore.set((prev) => ({
            ...prev,
            lastPruneStaleArtifactsAt: now,
          }));
          const sweep = (apk: boolean, clear: () => Promise<unknown>) =>
            this.appShellTargetMutex.runExclusive(async () => {
              const phase = await getPendingInstallTask()
                .then((task) => task?.status ?? ('absent' as const))
                .catch(() => 'unknown' as const);
              const { status } = await updateStore.get();
              await Machine.flow(
                'Sweep',
                {
                  blocked: Machine.rules.SweepBlocked({ phase }),
                  status,
                  apk,
                  android: !!platformEnv.isNativeAndroid,
                },
                {
                  Keep: () => undefined,
                  Clear: async () => {
                    try {
                      await clear();
                    } catch (error) {
                      defaultLogger.app.appUpdate.log(
                        `pruneStaleArtifacts: ${
                          getUpdateError(error, 'cleanup').code
                        }`,
                      );
                    }
                  },
                },
              );
            });
          await sweep(false, () => BundleUpdate.pruneStaleAppVersionBundles());
          await sweep(true, () => AppUpdate.clearApkCache());
        },
      },
    );
  }
}

export default ServiceAppUpdate;
