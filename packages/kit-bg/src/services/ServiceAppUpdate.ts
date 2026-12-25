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
  isLegalAppUpdateTransition,
  normalizeFeaturedChangelog,
  resolveUpdateDecision,
} from '@onekeyhq/shared/src/appUpdate';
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
import {
  redactUrlForLog,
  redactUrlsInTextForLog,
} from '@onekeyhq/shared/src/logger/scopes/app/scenes/appUpdate';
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

import {
  appUpdatePersistAtom,
  batchTxSignAtom,
  settingsPersistAtom,
} from '../states/jotai/atoms';
import { devSettingsPersistAtom } from '../states/jotai/atoms/devSettings';

import ServiceBase from './ServiceBase';
import {
  APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX,
  MAX_FULL_FLOW_RETRY,
  PLACEHOLDER_SIGNATURE,
  clearPendingInstallTask,
  getPendingInstallTask,
  isMatchingDownloadedRelease,
  setPendingInstallTask,
} from './servicePendingInstallTask';

let syncTimerId: ReturnType<typeof setTimeout>;
let downloadTimeoutId: ReturnType<typeof setTimeout>;
let failedRecoveryTimerId: ReturnType<typeof setTimeout>;
let firstLaunch = true;

// ---------------------------------------------------------------------------
// Failed-recovery retry tracking
// ---------------------------------------------------------------------------
function matchesFailedPackageSnapshot(
  current: IAppUpdateInfo,
  snapshot: IAppUpdateInfo,
) {
  return (
    current.status === snapshot.status &&
    current.latestVersion === snapshot.latestVersion &&
    current.jsBundleVersion === snapshot.jsBundleVersion &&
    current.downloadUrl === snapshot.downloadUrl &&
    current.sha256 === snapshot.sha256 &&
    current.sha512 === snapshot.sha512 &&
    current.jsBundle?.downloadUrl === snapshot.jsBundle?.downloadUrl &&
    current.jsBundle?.sha256 === snapshot.jsBundle?.sha256 &&
    current.jsBundle?.signature === snapshot.jsBundle?.signature &&
    current.jsBundle?.diffDownloadUrl === snapshot.jsBundle?.diffDownloadUrl &&
    current.jsBundle?.diffSha256 === snapshot.jsBundle?.diffSha256 &&
    current.jsBundle?.diffSignature === snapshot.jsBundle?.diffSignature &&
    current.downloadedEvent?.latestVersion ===
      snapshot.downloadedEvent?.latestVersion &&
    current.downloadedEvent?.bundleVersion ===
      snapshot.downloadedEvent?.bundleVersion &&
    current.downloadedEvent?.downloadUrl ===
      snapshot.downloadedEvent?.downloadUrl &&
    current.downloadedEvent?.sha256 === snapshot.downloadedEvent?.sha256 &&
    current.downloadedEvent?.sha512 === snapshot.downloadedEvent?.sha512 &&
    current.downloadedEvent?.signature ===
      snapshot.downloadedEvent?.signature &&
    current.downloadedEvent?.diffDownloadUrl ===
      snapshot.downloadedEvent?.diffDownloadUrl &&
    current.downloadedEvent?.diffSha256 ===
      snapshot.downloadedEvent?.diffSha256 &&
    current.downloadedEvent?.diffSignature ===
      snapshot.downloadedEvent?.diffSignature
  );
}

function matchesExpectedReadySnapshot(
  current: IAppUpdateInfo,
  expected: IAppUpdateInfo,
) {
  return (
    matchesFailedPackageSnapshot(current, expected) &&
    current.storeUrl === expected.storeUrl &&
    current.jsBundle?.downloadUrl === expected.jsBundle?.downloadUrl &&
    current.downloadedEvent?.signature === expected.downloadedEvent?.signature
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

// When a retryable download/verify fails, startFailedRecoveryTimer resets
// failed → notify after 2 hours so the user (or rollback auto-download)
// gets another attempt.  To prevent infinite retries we count per-target
// resets.  After MAX_FAILED_RECOVERY_RETRY the target is frozen & ignored.
//
// The counter is volatile (resets on app restart) — that is intentional:
// a restart is a fresh environment where the failure may no longer reproduce.
// The freeze/ignoredTargets written to the atom DO survive restarts so a
// target that was already given up on stays ignored.
// ---------------------------------------------------------------------------
const failedRecoveryRetryCount = new Map<string, number>();
const MAX_FAILED_RECOVERY_RETRY = 3;
const FAILED_RECOVERY_FREEZE_MS = 24 * 60 * 60 * 1000; // 24 h
const FAILED_RECOVERY_IGNORE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 d
const APP_SHELL_PACKAGE_RECONCILE_STATUSES: ReadonlySet<EAppUpdateStatus> =
  new Set([
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackage,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.ready,
    EAppUpdateStatus.manualInstall,
  ]);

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
const DOWNLOAD_INSTANCE_MAX_ATTEMPTS = 8;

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

@backgroundClass()
class ServiceAppUpdate extends ServiceBase {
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
        const info = params.appInfo ?? (await appUpdatePersistAtom.get());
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
  // path: clearPendingInstallTask → resetToBuiltInBundle → restart.
  // Returns true if the task was scheduled, false if skipped.
  private async scheduleRollbackToBuiltinTask({
    reason,
    requestSeq,
    appVersion,
  }: {
    reason: string;
    requestSeq: number;
    appVersion: string;
  }): Promise<boolean> {
    // Don't overwrite in-progress tasks (running / appliedWaitingVerify)
    const existingTask = await getPendingInstallTask();
    if (
      existingTask &&
      (existingTask.status === EPendingInstallTaskStatus.running ||
        existingTask.status === EPendingInstallTaskStatus.appliedWaitingVerify)
    ) {
      defaultLogger.app.appUpdate.log(
        `fetchAppUpdateInfo: ${reason} rollback skipped — existing task in progress`,
      );
      return false;
    }

    defaultLogger.app.appUpdate.log(
      `fetchAppUpdateInfo: ${reason} — scheduling rollback to builtin for next cold start`,
    );
    const [nativeAppVersion, nativeBuildNumber] = await Promise.all([
      BundleUpdate.getNativeAppVersion(),
      BundleUpdate.getNativeBuildNumber(),
    ]);
    const now = Date.now();
    await setPendingInstallTask({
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
    });
    clearTimeout(downloadTimeoutId);
    clearTimeout(failedRecoveryTimerId);
    return true;
  }

  private getTargetKey(taskOrTarget: {
    targetAppVersion: string;
    targetBundleVersion: string;
  }) {
    return this.pendingInstallTaskService.getTargetKey(taskOrTarget);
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
    appInfo?: Awaited<ReturnType<typeof appUpdatePersistAtom.get>>;
  }) {
    await this.pendingInstallTaskService.syncPendingInstallTaskWithReleaseInfo(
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
      if (!targetBundleVersion) return null;
      return this.getTargetKey({
        targetAppVersion: appInfo.latestVersion,
        targetBundleVersion,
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
    if (resolved.decision === 'appShellUpdate') {
      if (
        platformEnv.isDesktop &&
        (!this.hasCompatibleDesktopDownload(releaseInfo.downloadUrl) ||
          (!releaseInfo.sha256 && !releaseInfo.sha512)) &&
        !releaseInfo.storeUrl?.startsWith('https://')
      ) {
        return false;
      }
      return true;
    }
    return (
      resolved.decision === 'jsBundleUpgrade' ||
      resolved.decision === 'jsBundleRollback' ||
      resolved.decision === 'jsBundleRollbackToBuiltin'
    );
  }

  // After a retryable download/verify failure the timer resets failed → notify so the
  // user (or rollback auto-download) gets another chance.  A per-target retry
  // counter prevents infinite loops: after MAX_FAILED_RECOVERY_RETRY resets
  // the target is frozen and added to ignoredTargets.
  private startFailedRecoveryTimer() {
    clearTimeout(failedRecoveryTimerId);
    failedRecoveryTimerId = setTimeout(
      async () => {
        const appInfo = await appUpdatePersistAtom.get();
        defaultLogger.app.appUpdate.log(
          `Failed recovery timer fired, current status: ${appInfo.status}`,
        );
        if (
          !ServiceAppUpdate.FAILED_STATUSES.includes(appInfo.status) ||
          !appInfo.updateError ||
          !isRetryableUpdateError(appInfo.updateError)
        ) {
          return;
        }

        // --- retry-limit gate ---
        const targetKey = this.computeUpdateTargetKey(appInfo);
        if (targetKey) {
          const prev = failedRecoveryRetryCount.get(targetKey) || 0;
          const next = prev + 1;
          failedRecoveryRetryCount.set(targetKey, next);

          if (next > MAX_FAILED_RECOVERY_RETRY) {
            // Exhausted — freeze and ignore this target.
            const now = Date.now();
            defaultLogger.app.appUpdate.log(
              `Failed recovery: retry exhausted for ${targetKey} (count=${next}), freezing`,
            );
            await appUpdatePersistAtom.set((p) => ({
              ...p,
              downloadRetryExhausted: true,
              freezeUntil: now + FAILED_RECOVERY_FREEZE_MS,
              ignoredTargets: {
                ...p.ignoredTargets,
                [targetKey]: {
                  reason: 'DOWNLOAD_RETRY_EXHAUSTED',
                  createdAt: now,
                  expiresAt: now + FAILED_RECOVERY_IGNORE_TTL_MS,
                },
              },
            }));
            return;
          }
          defaultLogger.app.appUpdate.log(
            `Failed recovery: resetting for ${targetKey} (retry ${next}/${MAX_FAILED_RECOVERY_RETRY})`,
          );
        }

        // --- reset failed → notify for another attempt ---
        await this.resetDownloadAttemptBudget({
          targetKey: `${appInfo.latestVersion ?? ''}:${
            getUpdateFileType(appInfo) === EUpdateFileType.jsBundle
              ? (appInfo.jsBundleVersion ?? EUpdateFileType.jsBundle)
              : EUpdateFileType.appShell
          }`,
        });
        const isRetryableJsBundleVerifyAscFailed =
          appInfo.status === EAppUpdateStatus.verifyASCFailed &&
          getUpdateFileType(appInfo) === EUpdateFileType.jsBundle &&
          Boolean(appInfo.downloadedEvent);
        if (isRetryableJsBundleVerifyAscFailed) {
          // Preserve verifyASCFailed + downloadedEvent so persisted native/desktop
          // full-bundle fallback state and partial artifacts are resumed directly
          // via verifyASC instead of restarting downloadPackage(). Signal the
          // foreground so an already-foregrounded app retries without waiting
          // for an AppState transition or restart.
          defaultLogger.app.appUpdate.log(
            'Failed recovery: refreshed attempt budget and requesting foreground verifyASC resume while preserving retryable jsBundle verifyASCFailed state',
          );
          appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
            decision: 'jsBundleVerifyASCRecovery',
            step: 'verifyASC',
          });
          return;
        }
        const shouldClearDownload =
          ServiceAppUpdate.VERIFY_FAILED_STATUSES.includes(appInfo.status) ||
          appInfo.status === EAppUpdateStatus.failed ||
          appInfo.status === EAppUpdateStatus.updateIncomplete;
        await appUpdatePersistAtom.set((p) => ({
          ...p,
          errorText: undefined,
          updateError: undefined,
          status: EAppUpdateStatus.notify,
          downloadedEvent: shouldClearDownload ? undefined : p.downloadedEvent,
        }));
      },
      timerUtils.getTimeDurationMs({ hour: 2 }),
    );
    (failedRecoveryTimerId as { unref?: () => void })?.unref?.();
  }

  @backgroundMethod()
  async processPendingInstallTask() {
    return (
      (await this.pendingInstallTaskService.processPendingInstallTask()) ===
      true
    );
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
    return !(
      hardwareBusy ||
      dappPending ||
      migrating ||
      batchSign?.status === EBatchTxSignStatus.Overview ||
      batchSign?.status === EBatchTxSignStatus.Signing
    );
  }

  @backgroundMethod()
  public async recordInstallSource(
    source: 'capsule' | 'legacy' | 'startup',
    latestVersion: string,
    downloadUrl: string,
  ) {
    await appUpdatePersistAtom.set((prev) =>
      platformEnv.isDesktop &&
      getUpdateFileType(prev) === EUpdateFileType.appShell &&
      prev.updateStrategy !== EUpdateStrategy.force &&
      prev.latestVersion === latestVersion &&
      prev.downloadUrl === downloadUrl
        ? { ...prev, installSource: source }
        : prev,
    );
  }

  @backgroundMethod()
  public async restoreInstallSource(
    attemptedSource: 'capsule' | 'legacy' | 'startup',
    previousSource: 'capsule' | 'legacy' | 'quit' | 'startup' | undefined,
    latestVersion: string,
    downloadUrl: string,
  ) {
    await appUpdatePersistAtom.set((prev) =>
      prev.latestVersion === latestVersion &&
      prev.downloadUrl === downloadUrl &&
      prev.installSource === attemptedSource
        ? { ...prev, installSource: previousSource ?? 'quit' }
        : prev,
    );
  }

  @backgroundMethod()
  async reconcileAppShellPackage(options?: {
    forceMissing?: boolean;
    allowJsBundle?: boolean;
  }) {
    await this.cleanupUpdateControlState();
    let snapshot = await appUpdatePersistAtom.get();
    if (
      !options?.forceMissing &&
      ServiceAppUpdate.FAILED_STATUSES.includes(snapshot.status) &&
      snapshot.updateError &&
      isRetryableUpdateError(snapshot.updateError) &&
      !snapshot.downloadRetryExhausted
    ) {
      this.startFailedRecoveryTimer();
    }
    const fileType = getUpdateFileType(snapshot);
    const isJsBundle = fileType === EUpdateFileType.jsBundle;
    if (
      platformEnv.isDesktopLinux &&
      !isJsBundle &&
      snapshot.status !== EAppUpdateStatus.done &&
      !isFirstLaunchAfterUpdated(snapshot) &&
      snapshot.downloadUrl &&
      !snapshot.storeUrl &&
      !this.hasCompatibleDesktopDownload(snapshot.downloadUrl)
    ) {
      const result = await this.verifyDesktopAppShellBeforeDownload({
        latestVersion: snapshot.latestVersion,
      });
      snapshot = await appUpdatePersistAtom.get();
      if (!result.allowed) return snapshot;
    }
    // Bundle directories are only required once verification has completed.
    const canReconcile = isJsBundle
      ? snapshot.status === EAppUpdateStatus.ready ||
        snapshot.status === EAppUpdateStatus.manualInstall
      : APP_SHELL_PACKAGE_RECONCILE_STATUSES.has(snapshot.status);
    if (
      (!options?.forceMissing && !canReconcile) ||
      isFirstLaunchAfterUpdated(snapshot) ||
      (!options?.forceMissing && !isJsBundle && snapshot.storeUrl)
    ) {
      return snapshot;
    }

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
              const verifyError = getUpdateError(verifyErr, 'verifyPackage');
              if (verifyError.code === EUpdateErrorCode.packageMissing) {
                availability = {
                  status: EAppUpdatePackageAvailabilityStatus.missing,
                };
              } else if (
                verifyError.code === EUpdateErrorCode.integrityFailed ||
                verifyError.code === EUpdateErrorCode.securityRejected ||
                verifyError.code === EUpdateErrorCode.incompatible
              ) {
                return this.invalidateCorruptedReadyPackage(
                  verifyError,
                  snapshot,
                );
              } else {
                defaultLogger.app.appUpdate.log(
                  `reconcileAppShellPackage: extracted bundle integrity check failed (${verifyError.code})`,
                );
                return snapshot;
              }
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
        availability = await AppUpdate.checkPackageAvailability(snapshot);
      } catch {
        defaultLogger.app.appUpdate.log(
          'reconcileAppShellPackage: package availability check failed',
        );
        return snapshot;
      }
    }
    if (
      availability.status !== EAppUpdatePackageAvailabilityStatus.missing &&
      availability.status !== EAppUpdatePackageAvailabilityStatus.unavailable &&
      availability.status !== EAppUpdatePackageAvailabilityStatus.notPrepared
    ) {
      return snapshot;
    }

    const isAutoStrategy = isAutoUpdateStrategy(snapshot.updateStrategy);
    let nextStatus: EAppUpdateStatus;
    if (isAutoStrategy) {
      nextStatus = EAppUpdateStatus.notify;
    } else {
      nextStatus = EAppUpdateStatus.updateIncomplete;
    }
    const shouldConsumeRecoveryBudget = nextStatus === EAppUpdateStatus.notify;
    const updateTargetKey = shouldConsumeRecoveryBudget
      ? this.computeUpdateTargetKey(snapshot)
      : null;
    const recoveryTargetKey = updateTargetKey
      ? `${APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX}${updateTargetKey}`
      : null;
    let invalidated = false;
    await this.appShellTargetMutex.runExclusive(async () => {
      await appUpdatePersistAtom.set((current) => {
        const isSamePackageState =
          current.status === snapshot.status &&
          current.latestVersion === snapshot.latestVersion &&
          current.jsBundleVersion === snapshot.jsBundleVersion &&
          current.updateStrategy === snapshot.updateStrategy &&
          current.storeUrl === snapshot.storeUrl &&
          current.downloadUrl === snapshot.downloadUrl &&
          current.jsBundle?.downloadUrl === snapshot.jsBundle?.downloadUrl &&
          current.jsBundle?.sha256 === snapshot.jsBundle?.sha256 &&
          current.jsBundle?.signature === snapshot.jsBundle?.signature &&
          current.jsBundle?.diffDownloadUrl ===
            snapshot.jsBundle?.diffDownloadUrl &&
          current.jsBundle?.diffSha256 === snapshot.jsBundle?.diffSha256 &&
          current.jsBundle?.diffSignature ===
            snapshot.jsBundle?.diffSignature &&
          current.downloadedEvent?.latestVersion ===
            snapshot.downloadedEvent?.latestVersion &&
          current.downloadedEvent?.bundleVersion ===
            snapshot.downloadedEvent?.bundleVersion &&
          current.downloadedEvent?.downloadUrl ===
            snapshot.downloadedEvent?.downloadUrl &&
          current.downloadedEvent?.sha256 ===
            snapshot.downloadedEvent?.sha256 &&
          current.downloadedEvent?.signature ===
            snapshot.downloadedEvent?.signature &&
          current.downloadedEvent?.diffDownloadUrl ===
            snapshot.downloadedEvent?.diffDownloadUrl &&
          current.downloadedEvent?.diffSha256 ===
            snapshot.downloadedEvent?.diffSha256 &&
          current.downloadedEvent?.diffSignature ===
            snapshot.downloadedEvent?.diffSignature;
        if (!isSamePackageState) {
          return current;
        }
        invalidated = true;
        let fullFlowRetryByTarget = current.fullFlowRetryByTarget;
        if (recoveryTargetKey) {
          const recoveryCount =
            (current.fullFlowRetryByTarget?.[recoveryTargetKey]?.count || 0) +
            1;
          fullFlowRetryByTarget = {
            ...current.fullFlowRetryByTarget,
            [recoveryTargetKey]: {
              count: recoveryCount,
              updatedAt: Date.now(),
            },
          };
          if (recoveryCount > MAX_FULL_FLOW_RETRY) {
            nextStatus = EAppUpdateStatus.updateIncomplete;
          }
        }
        return {
          ...current,
          status: nextStatus,
          errorText: undefined,
          updateError: undefined,
          downloadedEvent: undefined,
          ...(current.readyAt !== undefined ? { readyAt: undefined } : null),
          fullFlowRetryByTarget,
        };
      });

      if (invalidated) {
        clearTimeout(failedRecoveryTimerId);
        if (isJsBundle) {
          await BundleUpdate.clearDownload?.().catch(() => undefined);
        } else if (platformEnv.isNativeAndroid) {
          await AppUpdate.clearPackage?.().catch(() => undefined);
        }
        const latest = await appUpdatePersistAtom.get();
        if (
          latest.status === nextStatus &&
          latest.latestVersion === snapshot.latestVersion &&
          latest.jsBundleVersion === snapshot.jsBundleVersion &&
          !latest.downloadedEvent
        ) {
          const pendingTask = await getPendingInstallTask();
          if (
            (pendingTask?.type === EPendingInstallTaskType.appInstall &&
              pendingTask.targetAppVersion === snapshot.latestVersion) ||
            (pendingTask?.type === EPendingInstallTaskType.jsBundleSwitch &&
              pendingTask.targetAppVersion === snapshot.latestVersion &&
              pendingTask.targetBundleVersion === snapshot.jsBundleVersion)
          ) {
            await clearPendingInstallTask();
          }
        }
      }
    });

    if (invalidated) {
      defaultLogger.app.appUpdate.log(
        `reconcileAppShellPackage: ${availability.status} package invalidated ${snapshot.status} state (${nextStatus})`,
      );
      if (nextStatus === EAppUpdateStatus.notify) {
        setTimeout(() => {
          void (async () => {
            const current = await appUpdatePersistAtom.get();
            if (
              current.status === nextStatus &&
              current.latestVersion === snapshot.latestVersion &&
              current.jsBundleVersion === snapshot.jsBundleVersion &&
              (nextStatus === EAppUpdateStatus.downloadPackage ||
                isAutoUpdateStrategy(current.updateStrategy)) &&
              !current.downloadedEvent
            ) {
              appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
                decision: isJsBundle
                  ? 'jsBundlePackageRecovery'
                  : 'appShellPackageRecovery',
              });
            }
          })();
        }, 0);
      }
    }
    return appUpdatePersistAtom.get();
  }

  @backgroundMethod()
  public async invalidateCorruptedReadyPackage(
    error?: IUpdateErrorDTO,
    expectedSnapshot?: IAppUpdateInfo,
  ): Promise<IAppUpdateInfo> {
    const fallbackStep =
      error?.step === 'install' ? 'install' : 'verifyPackage';
    const safeError = normalizeUpdateErrorDTO(error, fallbackStep);
    if (safeError.code === EUpdateErrorCode.cancelled) {
      return appUpdatePersistAtom.get();
    }
    return this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await appUpdatePersistAtom.get();
      if (
        (snapshot.status !== EAppUpdateStatus.ready &&
          snapshot.status !== EAppUpdateStatus.manualInstall) ||
        isFirstLaunchAfterUpdated(snapshot) ||
        (expectedSnapshot &&
          !matchesExpectedReadySnapshot(snapshot, expectedSnapshot))
      ) {
        return snapshot;
      }

      clearTimeout(downloadTimeoutId);
      clearTimeout(failedRecoveryTimerId);

      const fileType = getUpdateFileType(snapshot);
      const isJsBundle = fileType === EUpdateFileType.jsBundle;
      let postCleanupSnapshot = snapshot;

      if (isJsBundle) {
        await BundleUpdate.clearDownload?.().catch(() => undefined);
      } else if (platformEnv.isDesktop) {
        if (safeError.code === EUpdateErrorCode.integrityFailed) {
          postCleanupSnapshot = await this.quarantineInvalidAppShell(
            safeError,
            snapshot,
          );
        } else {
          await AppUpdate.clearPackage?.().catch(() => undefined);
        }
        if (snapshot.downloadedEvent?.downloadUrl) {
          await AppUpdate.prepareQuitInstall?.(undefined, {
            latestVersion: snapshot.latestVersion,
            downloadUrl: snapshot.downloadedEvent.downloadUrl,
          }).catch(() => undefined);
        }
      } else if (platformEnv.isNativeAndroid) {
        await AppUpdate.clearPackage?.().catch(() => undefined);
      }

      const isAutoStrategy = isAutoUpdateStrategy(snapshot.updateStrategy);
      const shouldAutoRecoverJsBundle = isJsBundle && isAutoStrategy;
      const updateTargetKey = shouldAutoRecoverJsBundle
        ? this.computeUpdateTargetKey(snapshot)
        : null;
      const recoveryTargetKey = updateTargetKey
        ? `${APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX}${updateTargetKey}`
        : null;

      let nextStatus: EAppUpdateStatus = shouldAutoRecoverJsBundle
        ? EAppUpdateStatus.notify
        : EAppUpdateStatus.verifyPackageFailed;
      const errorText =
        getUpdateErrorI18nKey(safeError) ?? ETranslations.global_update_failed;

      let invalidated = false;
      await appUpdatePersistAtom.set((current) => {
        if (!matchesExpectedReadySnapshot(current, postCleanupSnapshot)) {
          return current;
        }
        invalidated = true;
        let fullFlowRetryByTarget = current.fullFlowRetryByTarget;
        if (recoveryTargetKey) {
          const recoveryCount =
            (current.fullFlowRetryByTarget?.[recoveryTargetKey]?.count || 0) +
            1;
          fullFlowRetryByTarget = {
            ...current.fullFlowRetryByTarget,
            [recoveryTargetKey]: {
              count: recoveryCount,
              updatedAt: Date.now(),
            },
          };
          if (recoveryCount > MAX_FULL_FLOW_RETRY) {
            nextStatus = EAppUpdateStatus.verifyPackageFailed;
          }
        }
        const isResetToNotify = nextStatus === EAppUpdateStatus.notify;
        return {
          ...current,
          status: nextStatus,
          downloadedEvent: undefined,
          ...(current.readyAt !== undefined ? { readyAt: undefined } : null),
          errorText: isResetToNotify ? undefined : errorText,
          updateError: isResetToNotify ? undefined : safeError,
          fullFlowRetryByTarget,
        };
      });

      if (invalidated) {
        const pendingTask = await getPendingInstallTask();
        if (
          (pendingTask?.type === EPendingInstallTaskType.appInstall &&
            pendingTask.targetAppVersion === snapshot.latestVersion) ||
          (pendingTask?.type === EPendingInstallTaskType.jsBundleSwitch &&
            pendingTask.targetAppVersion === snapshot.latestVersion &&
            pendingTask.targetBundleVersion === snapshot.jsBundleVersion)
        ) {
          await clearPendingInstallTask();
        }
        if (nextStatus === EAppUpdateStatus.notify) {
          setTimeout(() => {
            void (async () => {
              const current = await appUpdatePersistAtom.get();
              if (
                current.status === EAppUpdateStatus.notify &&
                current.latestVersion === snapshot.latestVersion &&
                current.jsBundleVersion === snapshot.jsBundleVersion &&
                isAutoUpdateStrategy(current.updateStrategy) &&
                !current.downloadedEvent
              ) {
                appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
                  decision: 'jsBundlePackageRecovery',
                });
              }
            })();
          }, 0);
        }
      }

      return appUpdatePersistAtom.get();
    });
  }

  @backgroundMethod()
  public async prepareUserUpdateRetry(options?: {
    preserveArtifact?: boolean;
    refreshRelease?: boolean;
  }): Promise<IAppUpdateInfo> {
    const before = await this.appShellTargetMutex.runExclusive(async () => {
      clearTimeout(failedRecoveryTimerId);
      const snapshot = await appUpdatePersistAtom.get();
      const fileType = getUpdateFileType(snapshot);
      const isJsBundle = fileType === EUpdateFileType.jsBundle;

      const isRetryableJsBundleVerifyAscFailure =
        isJsBundle &&
        snapshot.status === EAppUpdateStatus.verifyASCFailed &&
        Boolean(
          snapshot.updateError && isRetryableUpdateError(snapshot.updateError),
        );
      const shouldCleanLocalArtifact =
        !options?.preserveArtifact &&
        !isRetryableJsBundleVerifyAscFailure &&
        (snapshot.updateError?.code === EUpdateErrorCode.integrityFailed ||
          snapshot.updateError?.code === EUpdateErrorCode.securityRejected ||
          snapshot.updateError?.code === EUpdateErrorCode.incompatible ||
          snapshot.status === EAppUpdateStatus.verifyASCFailed ||
          snapshot.status === EAppUpdateStatus.verifyPackageFailed ||
          snapshot.status === EAppUpdateStatus.updateIncomplete ||
          snapshot.status === EAppUpdateStatus.failed);

      if (shouldCleanLocalArtifact) {
        if (isJsBundle) {
          await BundleUpdate.clearDownload?.().catch(() => undefined);
        } else if (platformEnv.isDesktop || platformEnv.isNativeAndroid) {
          await AppUpdate.clearPackage?.().catch(() => undefined);
        }
      }

      const computedTargetKey = this.computeUpdateTargetKey(snapshot);
      const appShellTargetKey = snapshot.latestVersion
        ? this.getTargetKey({
            targetAppVersion: snapshot.latestVersion,
            targetBundleVersion: String(platformEnv.bundleVersion || ''),
          })
        : null;

      if (computedTargetKey) {
        failedRecoveryRetryCount.delete(computedTargetKey);
      }
      if (appShellTargetKey) {
        failedRecoveryRetryCount.delete(appShellTargetKey);
      }
      await this.resetDownloadAttemptBudget();

      try {
        const pendingTask = await getPendingInstallTask();
        if (
          pendingTask &&
          pendingTask.status !== EPendingInstallTaskStatus.running &&
          pendingTask.status !== EPendingInstallTaskStatus.appliedWaitingVerify
        ) {
          await clearPendingInstallTask();
        }
      } catch {
        // ignore storage read error during user retry prep
      }

      await appUpdatePersistAtom.set((prev) => {
        const nextIgnored = { ...prev.ignoredTargets };
        for (const key of [computedTargetKey, appShellTargetKey]) {
          if (
            key &&
            nextIgnored[key] &&
            nextIgnored[key].reason !== 'BOOT_FAILED'
          ) {
            delete nextIgnored[key];
          }
        }
        let nextFullFlow = prev.fullFlowRetryByTarget;
        if (nextFullFlow) {
          nextFullFlow = { ...nextFullFlow };
          for (const key of [computedTargetKey, appShellTargetKey]) {
            if (key) {
              delete nextFullFlow[key];
              delete nextFullFlow[
                `${APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX}${key}`
              ];
            }
          }
        }
        const nextStatus = ServiceAppUpdate.DOWNLOAD_ENTRY_STATUSES.includes(
          prev.status,
        )
          ? prev.status
          : EAppUpdateStatus.notify;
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
            nextFullFlow && Object.keys(nextFullFlow).length > 0
              ? nextFullFlow
              : undefined,
          downloadedEvent: shouldCleanLocalArtifact
            ? undefined
            : prev.downloadedEvent,
        };
      });
      return snapshot;
    });

    if (
      !options?.preserveArtifact &&
      options?.refreshRelease !== false &&
      ((!before.downloadUrl && !before.jsBundle?.downloadUrl) ||
        before.updateError?.code === EUpdateErrorCode.integrityFailed ||
        before.updateError?.code === EUpdateErrorCode.securityRejected ||
        before.updateError?.code === EUpdateErrorCode.httpError)
    ) {
      await this.fetchAppUpdateInfo(true).catch(() => undefined);
    }

    return appUpdatePersistAtom.get();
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
    if (code === 0 && data) {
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
        return this.cachedUpdateInfo;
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
        return this.cachedUpdateInfo;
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
        return this.cachedUpdateInfo;
      }
      if (
        normalizedData.sha256 &&
        !/^[a-fA-F0-9]{64}$/.test(normalizedData.sha256)
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error('sha256 is invalid'),
        );
        return this.cachedUpdateInfo;
      }
      if (
        normalizedData.sha512 &&
        !/^[A-Za-z0-9+/]{86}==$/.test(normalizedData.sha512)
      ) {
        defaultLogger.app.appUpdate.endInstallPackage(
          false,
          new Error('sha512 is invalid'),
        );
        return this.cachedUpdateInfo;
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
          return this.cachedUpdateInfo;
        }
        if (
          normalizedData.jsBundle.sha256 &&
          !/^[a-fA-F0-9]{64}$/.test(normalizedData.jsBundle.sha256)
        ) {
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            new Error('jsBundle sha256 is invalid'),
          );
          return this.cachedUpdateInfo;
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
          return this.cachedUpdateInfo;
        }
        if (
          typeof data.jsBundle?.signature !== 'string' ||
          typeof normalizedData.jsBundle.signature !== 'string' ||
          normalizedData.jsBundle.signature.trim().length === 0
        ) {
          defaultLogger.app.appUpdate.endInstallPackage(
            false,
            new Error('jsBundle signature is invalid'),
          );
          return this.cachedUpdateInfo;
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
      this.updateAt = Date.now();
      this.cachedUpdateInfo = normalizedData;
    }
    return this.cachedUpdateInfo;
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
  // this.updateAt, no appUpdatePersistAtom.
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
      await appUpdatePersistAtom.set((prev) =>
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
    if (
      !forceUpdate &&
      !options?.isManualCheck &&
      Date.now() - this.updateAt <
        timerUtils.getTimeDurationMs({
          minute: 5,
        }) &&
      this.cachedUpdateInfo
    ) {
      return this.cachedUpdateInfo;
    }
    return this.fetchConfig(options);
  }

  @backgroundMethod()
  async getUpdateStatus() {
    const appInfo = await appUpdatePersistAtom.get();
    return appInfo.status;
  }

  // Last time the foreground-resume gate let a caller through. Guards
  // against AppState 'active' bursts (foreground notifications, route
  // changes, scene transitions on iOS) hammering the download pipeline.
  // 30s is short enough that a real user-noticed "still failed" reflects
  // in the next foreground pass, long enough to swallow the 1-3 'change'
  // events that fire in quick succession on iOS scene transitions.
  // Module-scoped on the single ServiceAppUpdate instance so that multiple
  // useAppUpdateInfo mounts (UpdateReminder + MoreActionButton, etc.)
  // share one cooldown window — without this, each listener would race
  // through its own ref-based cooldown and we'd double-fire downloadPackage.
  private resumeStalledDownloadLastFiredAt = 0;

  /**
   * Pure query (no atom mutation, no side effects on download timers):
   * returns the step to resume ('downloadPackage' | 'downloadASC') iff
   * the caller should now invoke the matching JS hook, or null otherwise.
   *
   * Returning a step (rather than a boolean) lets the caller pick the
   * narrowest recovery: an ASC-only failure must NOT re-trigger
   * downloadPackage() because that path clears downloadedEvent and
   * forces a full-package re-download. With foreground/background
   * churn (and especially a permanent ASC 403/404), that would
   * repeatedly burn bandwidth and time on a package that was already
   * successfully downloaded.
   *
   * Eligibility deliberately excludes status === downloadPackage /
   * downloadASC. Those mean a transfer is in flight (or C1's in-flight
   * retry is mid-backoff) — don't disturb. Verify-failed / install-
   * failed / final-failed statuses are likewise excluded because they
   * need a user-facing decision (different signature, different
   * bundle, etc.) — silent re-download won't help.
   *
   * Returning a non-null step *consumes* the cooldown atomically so
   * that two concurrent foreground-listeners (UpdateReminder +
   * MoreActionButton) cannot both fire a download on the same
   * AppState event.
   */
  @backgroundMethod()
  async shouldResumeStalledDownload(): Promise<
    'downloadPackage' | 'downloadASC' | 'verifyASC' | null
  > {
    const now = Date.now();
    if (now - this.resumeStalledDownloadLastFiredAt < 30_000) {
      return null;
    }
    // Claim the cooldown BEFORE yielding to the event loop. Two AppState
    // listeners (UpdateReminder + MoreActionButton both mount
    // useAppUpdateInfo) can race into this method on the same 'active'
    // event. If we set the timestamp only after the await, both pass the
    // `now - last < 30_000` check, both reach the eligible check, and
    // both return a non-null step → double-fire. Claiming first means
    // the second caller's check fails immediately and bails.
    const claimedAt = now;
    this.resumeStalledDownloadLastFiredAt = claimedAt;
    const snapshot = await appUpdatePersistAtom.get();
    const { status, updateError } = snapshot;
    let step: 'downloadPackage' | 'downloadASC' | 'verifyASC' | null = null;
    if (
      status === EAppUpdateStatus.downloadPackageFailed &&
      updateError &&
      isRetryableUpdateError(updateError)
    ) {
      step = 'downloadPackage';
    } else if (
      status === EAppUpdateStatus.downloadASCFailed &&
      updateError &&
      isRetryableUpdateError(updateError)
    ) {
      step = 'downloadASC';
    } else if (
      status === EAppUpdateStatus.verifyASCFailed &&
      getUpdateFileType(snapshot) === EUpdateFileType.jsBundle &&
      updateError &&
      isRetryableUpdateError(updateError)
    ) {
      const targetKey = this.computeUpdateTargetKey(snapshot);
      const isForce = snapshot.updateStrategy === EUpdateStrategy.force;
      const skippedByControl =
        Boolean(targetKey) &&
        (await this.shouldSkipTargetByControl(
          targetKey!,
          'resume_stalled_download',
          await this.nextRequestSeq(),
          false,
          { isForceUpdate: isForce },
        ));
      if (!skippedByControl) {
        step = 'verifyASC';
      }
    }
    if (step === null) {
      // Release the claim so a subsequent foreground transition that DOES
      // find an eligible status can pass through promptly instead of
      // waiting out the full 30s window. Guard against a concurrent
      // sibling that claimed after us (only release if we still own it).
      if (this.resumeStalledDownloadLastFiredAt === claimedAt) {
        this.resumeStalledDownloadLastFiredAt = 0;
      }
      return null;
    }
    defaultLogger.app.appUpdate.log(
      `shouldResumeStalledDownload: green-lighting resume from status=${status} → ${step}`,
    );
    return step;
  }

  static FAILED_STATUSES: EAppUpdateStatus[] = [
    EAppUpdateStatus.downloadPackageFailed,
    EAppUpdateStatus.downloadASCFailed,
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackageFailed,
    EAppUpdateStatus.failed,
    EAppUpdateStatus.updateIncomplete,
  ];

  static VERIFY_FAILED_STATUSES: EAppUpdateStatus[] = [
    EAppUpdateStatus.verifyASCFailed,
    EAppUpdateStatus.verifyPackageFailed,
  ];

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
  async refreshUpdateStatus() {
    const appInfo = await appUpdatePersistAtom.get();
    if (isFirstLaunchAfterUpdated(appInfo)) {
      defaultLogger.app.appUpdate.log(
        'refreshUpdateStatus: first launch after updated, resetting to done',
      );
      // Snapshot before the reset below clears jsBundleVersion
      this.reportOtaTelemetry({ event: 'INSTALL_SUCCESS', appInfo });
      await appUpdatePersistAtom.set((prev) => ({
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
      }));
    } else if (
      ServiceAppUpdate.FAILED_STATUSES.includes(appInfo.status) &&
      appInfo.updateError &&
      isRetryableUpdateError(appInfo.updateError)
    ) {
      // Safety net: also subject to the same retry limit as
      // startFailedRecoveryTimer to prevent infinite resets.
      const targetKey = this.computeUpdateTargetKey(appInfo);
      if (targetKey) {
        const prev = failedRecoveryRetryCount.get(targetKey) || 0;
        if (prev >= MAX_FAILED_RECOVERY_RETRY) {
          await appUpdatePersistAtom.set((p) => ({
            ...p,
            downloadRetryExhausted: true,
          }));
          defaultLogger.app.appUpdate.log(
            `refreshUpdateStatus: retry exhausted for ${targetKey} (count=${prev}), skipping reset`,
          );
          return;
        }
        failedRecoveryRetryCount.set(targetKey, prev + 1);
      }

      defaultLogger.app.appUpdate.log(
        `refreshUpdateStatus: resetting failed status ${appInfo.status} to notify`,
      );
      await this.resetDownloadAttemptBudget({
        targetKey: `${appInfo.latestVersion ?? ''}:${
          getUpdateFileType(appInfo) === EUpdateFileType.jsBundle
            ? (appInfo.jsBundleVersion ?? EUpdateFileType.jsBundle)
            : EUpdateFileType.appShell
        }`,
      });
      const shouldClearDownload =
        ServiceAppUpdate.VERIFY_FAILED_STATUSES.includes(appInfo.status) ||
        appInfo.status === EAppUpdateStatus.failed ||
        appInfo.status === EAppUpdateStatus.updateIncomplete;
      await appUpdatePersistAtom.set((prev) => ({
        ...prev,
        errorText: undefined,
        updateError: undefined,
        status: EAppUpdateStatus.notify,
        downloadedEvent: shouldClearDownload ? undefined : prev.downloadedEvent,
      }));
    }
  }

  @backgroundMethod()
  async isNeedSyncAppUpdateInfo(forceUpdate = false) {
    const { updateAt } = await appUpdatePersistAtom.get();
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
    if (firstLaunch || forceUpdate) {
      firstLaunch = false;
      return true;
    }
    const now = Date.now();
    if (platformEnv.isExtension) {
      return (
        now - updateAt >
        timerUtils.getTimeDurationMs({
          day: 1,
        })
      );
    }
    return (
      now - updateAt >
      timerUtils.getTimeDurationMs({
        hour: 1,
      })
    );
  }

  // States from which downloadPackage is allowed to be called (derived from state machine)
  static DOWNLOAD_ENTRY_STATUSES: EAppUpdateStatus[] = Array.from(
    APP_UPDATE_DOWNLOAD_ENTRY_STATUSES,
  );

  private armStageWatchdog(
    stage: 'download' | 'downloadASC' | 'verifyASC' | 'verifyPackage',
  ) {
    clearTimeout(downloadTimeoutId);
    // Keep verify-stage watchdogs longer than the 30m download window so
    // slow GPG/hash steps never prematurely fail while still guaranteeing
    // bounded recovery against permanent hangs (V5).
    const timeoutMs =
      stage === 'download'
        ? timerUtils.getTimeDurationMs({ minute: 30 })
        : timerUtils.getTimeDurationMs({ minute: 60 });
    downloadTimeoutId = setTimeout(async () => {
      switch (stage) {
        case 'download':
          await this.downloadPackageFailed({
            code: EUpdateErrorCode.timeout,
            step: 'download',
          });
          break;
        case 'downloadASC':
          await this.downloadASCFailed({
            code: EUpdateErrorCode.timeout,
            step: 'downloadASC',
          });
          break;
        case 'verifyASC':
          await this.verifyASCFailed({
            code: EUpdateErrorCode.timeout,
            step: 'verifyASC',
          });
          break;
        case 'verifyPackage':
          await this.verifyPackageFailed({
            code: EUpdateErrorCode.timeout,
            step: 'verifyPackage',
          });
          break;
        default:
          break;
      }
    }, timeoutMs);
    (downloadTimeoutId as { unref?: () => void })?.unref?.();
  }

  /**
   * Safely unwinds an in-flight download/verification step when cancelled so
   * persisted status never remains stuck with no active worker (V3/V5).
   */
  @backgroundMethod()
  public async cancelInFlightUpdate(expectedTarget?: {
    latestVersion?: string;
    jsBundleVersion?: string;
  }): Promise<void> {
    await this.appShellTargetMutex.runExclusive(async () => {
      clearTimeout(downloadTimeoutId);
      await appUpdatePersistAtom.set((prev) => {
        if (!APP_UPDATE_IN_FLIGHT_STATUSES.has(prev.status)) {
          return prev;
        }
        if (
          expectedTarget &&
          (prev.latestVersion !== expectedTarget.latestVersion ||
            prev.jsBundleVersion !== expectedTarget.jsBundleVersion)
        ) {
          return prev;
        }
        if (!isLegalAppUpdateTransition(prev.status, EAppUpdateStatus.notify)) {
          return prev;
        }
        return {
          ...prev,
          status: EAppUpdateStatus.notify,
          errorText: undefined,
          updateError: undefined,
          downloadedEvent:
            prev.status === EAppUpdateStatus.downloadPackage
              ? undefined
              : prev.downloadedEvent,
        };
      });
    });
  }

  @backgroundMethod()
  public async downloadPackage(
    revalidatedTarget?: Pick<
      IAppUpdateInfo,
      | 'latestVersion'
      | 'updateStrategy'
      | 'downloadUrl'
      | 'sha256'
      | 'sha512'
      | 'fileSize'
    >,
  ): Promise<boolean> {
    return this.appShellTargetMutex.runExclusive(async () => {
      const current = await appUpdatePersistAtom.get();
      const { status } = current;
      if (
        revalidatedTarget &&
        (getUpdateFileType(current) !== EUpdateFileType.appShell ||
          current.latestVersion !== revalidatedTarget.latestVersion ||
          current.updateStrategy !== revalidatedTarget.updateStrategy ||
          current.downloadUrl !== revalidatedTarget.downloadUrl ||
          current.sha256 !== revalidatedTarget.sha256 ||
          current.sha512 !== revalidatedTarget.sha512 ||
          current.fileSize !== revalidatedTarget.fileSize)
      ) {
        return false;
      }
      if (
        !isLegalAppUpdateTransition(status, EAppUpdateStatus.downloadPackage)
      ) {
        defaultLogger.app.appUpdate.log(
          `downloadPackage: rejected, current status=${status}`,
        );
        return false;
      }
      if (!(await this.canDownloadCurrentTarget())) return false;
      clearTimeout(failedRecoveryTimerId);
      this.armStageWatchdog('download');
      await appUpdatePersistAtom.set((prev) => ({
        ...prev,
        errorText: undefined,
        updateError: undefined,
        downloadedEvent: undefined,
        downloadRetryExhausted: false,
        status: EAppUpdateStatus.downloadPackage,
      }));
      this.reportOtaTelemetry({ event: 'DOWNLOAD_START' });
      return true;
    });
  }

  @backgroundMethod()
  public async canDownloadCurrentTarget(): Promise<boolean> {
    const info = await appUpdatePersistAtom.get();
    if (
      !platformEnv.isDesktop ||
      getUpdateFileType(info) !== EUpdateFileType.appShell
    ) {
      return true;
    }
    // The quarantine check stays truthy-guarded: an absent URL must never be
    // treated as "blocked" (undefined === undefined).
    const hasDownloadSource = this.hasCompatibleDesktopDownload(
      info.downloadUrl,
    );
    if (
      info.storeUrl ||
      !info.latestVersion ||
      !hasDownloadSource ||
      (!!info.blockedDownloadUrl &&
        !!info.downloadUrl &&
        info.blockedDownloadUrl === info.downloadUrl)
    ) {
      return false;
    }
    await this.cleanupUpdateControlState();
    const targetKey = this.getTargetKey({
      targetAppVersion: info.latestVersion,
      targetBundleVersion: String(platformEnv.bundleVersion || ''),
    });
    return !(await this.shouldSkipTargetByControl(
      targetKey,
      generateUUID(),
      await this.nextRequestSeq(),
      false,
      info.updateStrategy === EUpdateStrategy.force
        ? { isForceUpdate: true }
        : undefined,
    ));
  }

  /**
   * Self-heal hook for the failed → resuming race. Native progress events
   * keep firing while status sits at downloadPackageFailed when the
   * previous attempt rejected JS-side but native's transfer outlived the
   * rejection, or the AppState 'active' resume path didn't propagate
   * cleanly through serviceAppUpdate.downloadPackage. Flipping status
   * back here lets the UI catch up with reality.
   *
   * No-op unless status is exactly downloadPackageFailed — never touches
   * a healthy in-progress or post-download state. Idempotent against
   * repeat calls because the second one reads status === downloadPackage
   * and returns immediately.
   */
  @backgroundMethod()
  async onDownloadProgressHeartbeat(): Promise<void> {
    // Functional set with a re-check inside the updater closes the
    // get-then-set window: status may have already advanced to
    // downloadASC / verifyASC / done by the time we set, and we must
    // not regress those healthy states back to downloadPackage.
    let healed = false;
    await appUpdatePersistAtom.set((prev) => {
      if (
        prev.status !== EAppUpdateStatus.downloadPackageFailed ||
        !prev.updateError ||
        !isRetryableUpdateError(prev.updateError)
      )
        return prev;
      healed = true;
      return {
        ...prev,
        status: EAppUpdateStatus.downloadPackage,
        errorText: undefined,
        updateError: undefined,
      };
    });
    if (!healed) return;
    defaultLogger.app.appUpdate.log(
      'onDownloadProgressHeartbeat: native still progressing while status=failed → healing to downloadPackage',
    );
    // Restart the 30-min watchdog so we never get stuck silently when
    // native progress stalls or the JS download Promise is dead (e.g.,
    // the previous JS instance was killed and the foreground download
    // outlived it). Without this, percent could hit 100% but no further
    // step transitions would ever fire.
    clearTimeout(downloadTimeoutId);
    downloadTimeoutId = setTimeout(
      async () => {
        await this.downloadPackageFailed({
          code: EUpdateErrorCode.timeout,
          step: 'download',
        });
      },
      timerUtils.getTimeDurationMs({ minute: 30 }),
    );
  }

  private async updateErrorText(
    status: EAppUpdateStatus,
    updateError: IUpdateErrorDTO,
    downloadRetryExhausted = false,
  ) {
    const safeError = normalizeUpdateErrorDTO(
      updateError,
      status === EAppUpdateStatus.downloadASCFailed
        ? 'downloadASC'
        : 'download',
    );
    await appUpdatePersistAtom.set((prev) => ({
      ...prev,
      errorText:
        getUpdateErrorI18nKey(safeError) ?? ETranslations.global_update_failed,
      updateError: safeError,
      downloadRetryExhausted,
      status,
    }));
  }

  @backgroundMethod()
  public async downloadPackageFailed(
    error?: IUpdateErrorDTO,
    options?: { terminal?: boolean },
  ) {
    const safeError = normalizeUpdateErrorDTO(error, 'download');
    if (safeError.code === EUpdateErrorCode.cancelled) return;
    let updated = false;
    await this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await appUpdatePersistAtom.get();
      const { status } = snapshot;
      if (status !== EAppUpdateStatus.downloadPackage) {
        defaultLogger.app.appUpdate.log(
          `downloadPackageFailed: rejected, current status=${status}`,
        );
        return;
      }
      clearTimeout(downloadTimeoutId);
      clearTimeout(failedRecoveryTimerId);
      const failedSnapshot = await this.quarantineInvalidAppShell(
        safeError,
        snapshot,
      );
      await appUpdatePersistAtom.set((prev) => {
        if (!matchesFailedPackageSnapshot(prev, failedSnapshot)) {
          return prev;
        }
        updated = true;
        return {
          ...prev,
          errorText:
            getUpdateErrorI18nKey(safeError) ??
            ETranslations.global_update_failed,
          updateError: safeError,
          downloadRetryExhausted: options?.terminal === true,
          status: EAppUpdateStatus.downloadPackageFailed,
        };
      });
    });
    if (!updated) return;
    this.reportOtaTelemetry({
      event: 'DOWNLOAD_FAILED',
      errorCode: mapDownloadErrorToOtaCode(safeError),
      errorSample: buildOtaErrorSample(safeError),
    });
    if (isRetryableUpdateError(safeError)) this.startFailedRecoveryTimer();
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
    const attemptsExceeded = options?.allowRecordedAttempt
      ? record.attemptCount > DOWNLOAD_INSTANCE_MAX_ATTEMPTS
      : record.attemptCount >= DOWNLOAD_INSTANCE_MAX_ATTEMPTS;
    return {
      targetKey: record.targetKey,
      attemptCount: record.attemptCount,
      firstAttemptAt: record.firstAttemptAt,
      givenUp: attemptsExceeded,
      reason: attemptsExceeded ? 'maxAttempts' : undefined,
    };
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
  public async updateDownloadedEvent(downloadedEvent: IUpdateDownloadedEvent) {
    await this.appShellTargetMutex.runExclusive(async () => {
      await appUpdatePersistAtom.set((prev) => ({
        ...prev,
        downloadedEvent,
      }));
    });
  }

  @backgroundMethod()
  public async getDownloadEvent() {
    const appInfo = await appUpdatePersistAtom.get();
    return appInfo.downloadedEvent;
  }

  @backgroundMethod()
  public async getUpdateInfo() {
    const appInfo = await appUpdatePersistAtom.get();
    return appInfo;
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
    const current = await appUpdatePersistAtom.get();
    if (
      !options?.latestVersion ||
      current.latestVersion !== options.latestVersion ||
      getUpdateFileType(current) !== EUpdateFileType.appShell
    ) {
      return { allowed: false };
    }

    await this.isNeedSyncAppUpdateInfo(true);
    const latest = await this.fetchConfig(options).catch(() => undefined);
    const matchesTarget = (prev: IAppUpdateInfo) =>
      matchesFailedPackageSnapshot(prev, current) &&
      prev.updateStrategy === current.updateStrategy;
    if (
      !latest &&
      (current.storeUrl ||
        this.hasCompatibleDesktopDownload(current.downloadUrl))
    ) {
      // Keep a retryable target on a transient configuration failure.
      const info = await appUpdatePersistAtom.get();
      return matchesTarget(info)
        ? { allowed: true, updateInfo: info }
        : { allowed: false };
    }

    const currentVersion = platformEnv.version;
    const eligible =
      latest?.version &&
      semver.valid(latest.version) &&
      currentVersion &&
      semver.valid(currentVersion) &&
      semver.gt(latest.version, currentVersion) &&
      this.shouldUpdateFromReleaseInfo(latest);

    if (!latest || !eligible) {
      await appUpdatePersistAtom.set((prev) =>
        matchesTarget(prev) ? clearDesktopAppShellTarget(prev) : prev,
      );
      return { allowed: false };
    }

    const strategy = latest.updateStrategy ?? current.updateStrategy;
    if (
      latest.version !== current.latestVersion ||
      (!options.isManualCheck && strategy !== current.updateStrategy)
    ) {
      // Publish the same release that superseded the old download. A second
      // request could see a different rollout or strategy.
      const replacement = await this.syncAppUpdateInfo(true, options, {
        release: {
          ...latest,
          updateStrategy: latest.updateStrategy ?? EUpdateStrategy.manual,
        },
        matchesTarget,
      });
      return {
        allowed: false,
        forceUpdateVersion:
          current.updateStrategy !== EUpdateStrategy.force &&
          replacement.status === EAppUpdateStatus.notify &&
          replacement.updateStrategy === EUpdateStrategy.force
            ? replacement.latestVersion
            : undefined,
      };
    }

    let updateInfo: IAppUpdateInfo | undefined;
    await appUpdatePersistAtom.set((prev) => {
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
    return updateInfo ? { allowed: true, updateInfo } : { allowed: false };
  }

  @backgroundMethod()
  public async refreshDownloadUrlForRetry(): Promise<{
    refreshed: boolean;
    transientError?: boolean;
    refreshError?: IUpdateErrorDTO;
    downloadUrl?: string;
    sha256?: string;
    sha512?: string;
    fileSize?: number;
    jsBundleDownloadUrl?: string;
    jsBundleFileSize?: number;
    jsBundleDiffDownloadUrl?: string;
    jsBundleDiffFileSize?: number;
    jsBundleDiffSha256?: string;
    jsBundleDiffSignature?: string;
  }> {
    const before = await appUpdatePersistAtom.get();
    const beforeUrl = before.downloadUrl;
    const beforeBundleUrl = before.jsBundle?.downloadUrl;
    const beforeBundleDiffUrl = before.jsBundle?.diffDownloadUrl;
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
      const transientError =
        isRetryableUpdateError(refreshError) ||
        refreshError.code === EUpdateErrorCode.unknown;
      defaultLogger.app.appUpdate.log(
        `refreshDownloadUrlForRetry: fetchAppUpdateInfo failed (transient=${String(
          transientError,
        )}, code=${refreshError.code}): ${redactUrlsInTextForLog(
          (e as Error)?.message ?? '',
        )}`,
      );
      return {
        refreshed: false,
        transientError,
        refreshError:
          refreshError.code === EUpdateErrorCode.unknown
            ? { ...refreshError, code: EUpdateErrorCode.networkError }
            : refreshError,
      };
    }
    const after = await appUpdatePersistAtom.get();
    const sameTarget =
      after.latestVersion === before.latestVersion &&
      (after.jsBundleVersion || '') === (before.jsBundleVersion || '') &&
      (after.jsBundle?.sha256 || '') === (before.jsBundle?.sha256 || '');
    if (!sameTarget) {
      return {
        refreshed: false,
        downloadUrl: undefined,
        jsBundleDownloadUrl: undefined,
        jsBundleDiffDownloadUrl: undefined,
        jsBundleDiffFileSize: undefined,
        jsBundleDiffSha256: undefined,
        jsBundleDiffSignature: undefined,
      };
    }
    const downloadUrl = after.downloadUrl;
    const jsBundleDownloadUrl = after.jsBundle?.downloadUrl;
    const jsBundleFileSize = after.jsBundle?.fileSize;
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
      jsBundleFileSize,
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
    await appUpdatePersistAtom.set((prev) => ({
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
    return appUpdatePersistAtom.get();
  }

  @backgroundMethod()
  public async verifyPackage() {
    await this.appShellTargetMutex.runExclusive(async () => {
      const appInfo = await appUpdatePersistAtom.get();
      const { status } = appInfo;
      if (!isLegalAppUpdateTransition(status, EAppUpdateStatus.verifyPackage)) {
        defaultLogger.app.appUpdate.log(
          `verifyPackage: rejected, current status=${status}`,
        );
        return;
      }
      this.armStageWatchdog('verifyPackage');
      await appUpdatePersistAtom.set((prev) => ({
        ...prev,
        errorText: undefined,
        updateError: undefined,
        status: EAppUpdateStatus.verifyPackage,
      }));
      // Entering verification means the package download has completed;
      // skip when Desktop appShell enters verifyPackage without a downloadedEvent during missing-package recovery.
      if (!platformEnv.isDesktop || appInfo.downloadedEvent) {
        this.reportOtaTelemetry({ event: 'DOWNLOAD_SUCCESS', appInfo });
      }
    });
  }

  @backgroundMethod()
  public async verifyASC() {
    await this.appShellTargetMutex.runExclusive(async () => {
      const appInfo = await appUpdatePersistAtom.get();
      const { status } = appInfo;
      if (!isLegalAppUpdateTransition(status, EAppUpdateStatus.verifyASC)) {
        defaultLogger.app.appUpdate.log(
          `verifyASC: rejected, current status=${status}`,
        );
        return;
      }
      this.armStageWatchdog('verifyASC');
      await appUpdatePersistAtom.set((prev) => ({
        ...prev,
        errorText: undefined,
        updateError: undefined,
        status: EAppUpdateStatus.verifyASC,
      }));
      // Entering verification means the package download has completed;
      // skip when Desktop appShell enters verifyASC without a downloadedEvent during missing-package recovery.
      if (!platformEnv.isDesktop || appInfo.downloadedEvent) {
        this.reportOtaTelemetry({ event: 'DOWNLOAD_SUCCESS', appInfo });
      }
    });
  }

  @backgroundMethod()
  public async downloadASC() {
    await this.appShellTargetMutex.runExclusive(async () => {
      const { status } = await appUpdatePersistAtom.get();
      // downloadASCFailed is an explicit retry entry: the package itself is
      // already on disk (downloadedEvent is intact), only the ASC fetch
      // tripped. Foreground resume routes here instead of re-running the
      // full package download.
      if (!isLegalAppUpdateTransition(status, EAppUpdateStatus.downloadASC)) {
        defaultLogger.app.appUpdate.log(
          `downloadASC: rejected, current status=${status}`,
        );
        return;
      }
      clearTimeout(failedRecoveryTimerId);
      this.armStageWatchdog('downloadASC');
      await appUpdatePersistAtom.set((prev) => ({
        ...prev,
        errorText: undefined,
        updateError: undefined,
        status: EAppUpdateStatus.downloadASC,
      }));
    });
  }

  @backgroundMethod()
  public async verifyASCFailed(error?: IUpdateErrorDTO) {
    const safeError = normalizeUpdateErrorDTO(error, 'verifyASC');
    if (safeError.code === EUpdateErrorCode.cancelled) return;
    let updated = false;
    await this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await appUpdatePersistAtom.get();
      const { status } = snapshot;
      if (status !== EAppUpdateStatus.verifyASC) {
        defaultLogger.app.appUpdate.log(
          `verifyASCFailed: rejected, current status=${status}`,
        );
        return;
      }
      clearTimeout(downloadTimeoutId);
      clearTimeout(failedRecoveryTimerId);
      const errorText = getUpdateErrorI18nKey(safeError);
      const failedSnapshot = await this.quarantineInvalidAppShell(
        safeError,
        snapshot,
      );
      await appUpdatePersistAtom.set((prev) => {
        if (!matchesFailedPackageSnapshot(prev, failedSnapshot)) {
          return prev;
        }
        updated = true;
        return {
          ...prev,
          errorText: errorText ?? ETranslations.global_update_failed,
          updateError: safeError,
          status: EAppUpdateStatus.verifyASCFailed,
        };
      });
    });
    if (!updated) return;
    this.reportOtaTelemetry({
      event: 'VERIFY_FAILED',
      errorCode: resolveVerifyErrorCode(
        error ?? safeError,
        'SIGNATURE_INVALID',
      ),
      errorSample: buildOtaErrorSample(safeError),
    });
    if (isRetryableUpdateError(safeError)) this.startFailedRecoveryTimer();
  }

  @backgroundMethod()
  public async verifyPackageFailed(error?: IUpdateErrorDTO) {
    if (error?.step === 'install') {
      const installError = normalizeUpdateErrorDTO(error, 'install');
      if (installError.code === EUpdateErrorCode.cancelled) return;
      if (installError.code !== EUpdateErrorCode.integrityFailed) {
        await this.appShellTargetMutex.runExclusive(async () => {
          clearTimeout(downloadTimeoutId);
          await appUpdatePersistAtom.set((prev) =>
            prev.status === EAppUpdateStatus.verifyPackage
              ? {
                  ...prev,
                  status: EAppUpdateStatus.failed,
                  updateError: installError,
                }
              : prev,
          );
        });
        return;
      }
    }
    const safeError = normalizeUpdateErrorDTO(
      error,
      error?.step === 'install' ? 'install' : 'verifyPackage',
    );
    if (safeError.code === EUpdateErrorCode.cancelled) return;
    if (safeError.code === EUpdateErrorCode.installLocation) {
      clearTimeout(downloadTimeoutId);
      await this.installLocationFailed(safeError);
      return;
    }
    let updated = false;
    await this.appShellTargetMutex.runExclusive(async () => {
      const snapshot = await appUpdatePersistAtom.get();
      const { status } = snapshot;
      if (status !== EAppUpdateStatus.verifyPackage) {
        defaultLogger.app.appUpdate.log(
          `verifyPackageFailed: rejected, current status=${status}`,
        );
        return;
      }
      clearTimeout(downloadTimeoutId);
      clearTimeout(failedRecoveryTimerId);
      const errorText = getUpdateErrorI18nKey(safeError);
      const failedSnapshot = await this.quarantineInvalidAppShell(
        safeError,
        snapshot,
      );
      await appUpdatePersistAtom.set((prev) => {
        if (!matchesFailedPackageSnapshot(prev, failedSnapshot)) {
          return prev;
        }
        updated = true;
        return {
          ...prev,
          errorText: errorText ?? ETranslations.global_update_failed,
          updateError: safeError,
          status: EAppUpdateStatus.verifyPackageFailed,
        };
      });
    });
    if (!updated) return;
    this.reportOtaTelemetry({
      event: 'VERIFY_FAILED',
      errorCode: resolveVerifyErrorCode(error ?? safeError, 'SHA256_MISMATCH'),
      errorSample: buildOtaErrorSample(safeError),
    });
    if (isRetryableUpdateError(safeError)) this.startFailedRecoveryTimer();
  }

  @backgroundMethod()
  public async installLocationFailed(error: IUpdateErrorDTO) {
    const safeError = normalizeUpdateErrorDTO(error, 'install');
    if (safeError.code !== EUpdateErrorCode.installLocation) return;
    await appUpdatePersistAtom.set((prev) =>
      prev.status === EAppUpdateStatus.verifyPackage ||
      prev.status === EAppUpdateStatus.ready
        ? {
            ...prev,
            status: EAppUpdateStatus.failed,
            updateError: safeError,
          }
        : prev,
    );
  }

  private async quarantineInvalidAppShell(
    error: IUpdateErrorDTO,
    snapshot: IAppUpdateInfo,
  ) {
    if (
      !platformEnv.isDesktop ||
      error.code !== EUpdateErrorCode.integrityFailed ||
      getUpdateFileType(snapshot) !== EUpdateFileType.appShell
    )
      return snapshot;
    let quarantined = false;
    await appUpdatePersistAtom.set((prev) => {
      if (!matchesFailedPackageSnapshot(prev, snapshot)) return prev;
      quarantined = true;
      return { ...prev, blockedDownloadUrl: snapshot.downloadUrl };
    });
    if (
      !quarantined ||
      !matchesFailedPackageSnapshot(await appUpdatePersistAtom.get(), snapshot)
    )
      return snapshot;
    try {
      await AppUpdate.clearPackage();
      await appUpdatePersistAtom.set((prev) =>
        matchesFailedPackageSnapshot(prev, snapshot)
          ? { ...prev, downloadedEvent: undefined }
          : prev,
      );
      return { ...snapshot, downloadedEvent: undefined };
    } catch (cleanupError) {
      defaultLogger.app.appUpdate.log(
        `Failed to clear invalid app package: ${redactUrlsInTextForLog(
          cleanupError instanceof Error
            ? cleanupError.message
            : String(cleanupError),
        )}`,
      );
    }
    return snapshot;
  }

  @backgroundMethod()
  public async downloadASCFailed(error?: IUpdateErrorDTO) {
    const safeError = normalizeUpdateErrorDTO(error, 'downloadASC');
    if (safeError.code === EUpdateErrorCode.cancelled) return;
    await this.appShellTargetMutex.runExclusive(async () => {
      const { status } = await appUpdatePersistAtom.get();
      if (status !== EAppUpdateStatus.downloadASC) {
        defaultLogger.app.appUpdate.log(
          `downloadASCFailed: rejected, current status=${status}`,
        );
        return;
      }
      clearTimeout(downloadTimeoutId);
      clearTimeout(failedRecoveryTimerId);
      await this.updateErrorText(EAppUpdateStatus.downloadASCFailed, safeError);
      this.reportOtaTelemetry({
        event: 'DOWNLOAD_FAILED',
        errorCode: mapDownloadErrorToOtaCode(safeError),
        errorSample: buildOtaErrorSample(safeError),
      });
      if (isRetryableUpdateError(safeError)) this.startFailedRecoveryTimer();
    });
  }

  @backgroundMethod()
  public async readyToInstall() {
    return this.appShellTargetMutex.runExclusive(async () => {
      const appInfo = await appUpdatePersistAtom.get();
      const { status } = appInfo;
      if (
        status !== EAppUpdateStatus.verifyPackage &&
        status !== EAppUpdateStatus.ready
      ) {
        defaultLogger.app.appUpdate.log(
          `readyToInstall: rejected, current status=${status}`,
        );
        return;
      }
      const latest = appInfo;
      const downloadedEvent = latest.downloadedEvent;
      const isMatchingDownload = isMatchingDownloadedRelease({
        event: downloadedEvent,
        appVersion: latest.latestVersion,
        bundleVersion: latest.jsBundleVersion,
        sha256: latest.jsBundle?.sha256,
        signature: latest.jsBundle?.signature,
        isJsBundle: getUpdateFileType(latest) === EUpdateFileType.jsBundle,
      });
      if (!isMatchingDownload) {
        defaultLogger.app.appUpdate.log(
          'readyToInstall: downloaded release identity does not match target',
        );
        let resetToNotify = false;
        await appUpdatePersistAtom.set((prev) => {
          if (
            prev.status !== status ||
            prev.latestVersion !== latest.latestVersion ||
            prev.jsBundleVersion !== latest.jsBundleVersion ||
            prev.jsBundle?.sha256 !== latest.jsBundle?.sha256 ||
            prev.jsBundle?.signature !== latest.jsBundle?.signature ||
            prev.downloadedEvent?.latestVersion !==
              downloadedEvent?.latestVersion ||
            prev.downloadedEvent?.bundleVersion !==
              downloadedEvent?.bundleVersion ||
            prev.downloadedEvent?.downloadUrl !==
              downloadedEvent?.downloadUrl ||
            prev.downloadedEvent?.sha256 !== downloadedEvent?.sha256 ||
            prev.downloadedEvent?.signature !== downloadedEvent?.signature
          ) {
            return prev;
          }
          resetToNotify = true;
          return {
            ...prev,
            status: EAppUpdateStatus.notify,
            downloadedEvent: undefined,
          };
        });
        if (resetToNotify) {
          clearTimeout(downloadTimeoutId);
          clearTimeout(failedRecoveryTimerId);
          if (
            latest.latestVersion &&
            isAutoUpdateStrategy(latest.updateStrategy)
          ) {
            appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
              decision: 'downloadedReleaseMismatch',
            });
          }
        }
        return;
      }
      clearTimeout(downloadTimeoutId);
      clearTimeout(failedRecoveryTimerId);
      const traceId = generateUUID();
      const requestSeq = await this.nextRequestSeq();
      if (
        platformEnv.isDesktopMac &&
        getUpdateFileType(latest) === EUpdateFileType.appShell &&
        latest.updateStrategy !== EUpdateStrategy.force &&
        !latest.storeUrl
      ) {
        const targetKey = this.getTargetKey({
          targetAppVersion: latest.latestVersion || '',
          targetBundleVersion: String(platformEnv.bundleVersion || ''),
        });
        if (
          await this.shouldSkipTargetByControl(
            targetKey,
            traceId,
            requestSeq,
            false,
          )
        ) {
          await appUpdatePersistAtom.set((prev) =>
            prev.status === status &&
            prev.latestVersion === latest.latestVersion &&
            prev.downloadedEvent?.downloadUrl === downloadedEvent?.downloadUrl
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
          return;
        }
        if (!AppUpdate.prepareMacInstall) {
          throw new OneKeyLocalError('macOS update staging is unavailable');
        }
        await AppUpdate.prepareMacInstall(latest);
      }
      if (
        platformEnv.isDesktop &&
        !platformEnv.isDesktopMac &&
        getUpdateFileType(latest) === EUpdateFileType.appShell &&
        latest.updateStrategy !== EUpdateStrategy.force &&
        !latest.storeUrl
      ) {
        await AppUpdate.prepareQuitInstall?.(latest);
      }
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
      let reachedReady = false;
      await appUpdatePersistAtom.set((prev) => {
        const isSameVerifiedPackage =
          (prev.status === EAppUpdateStatus.verifyPackage ||
            prev.status === EAppUpdateStatus.ready) &&
          prev.latestVersion === latest.latestVersion &&
          prev.jsBundleVersion === latest.jsBundleVersion &&
          prev.jsBundle?.sha256 === latest.jsBundle?.sha256 &&
          prev.jsBundle?.signature === latest.jsBundle?.signature &&
          prev.downloadedEvent?.latestVersion === latest.latestVersion &&
          prev.downloadedEvent?.bundleVersion ===
            latest.downloadedEvent?.bundleVersion &&
          prev.downloadedEvent?.downloadUrl ===
            latest.downloadedEvent?.downloadUrl &&
          prev.downloadedEvent?.sha256 === latest.downloadedEvent?.sha256 &&
          prev.downloadedEvent?.signature ===
            latest.downloadedEvent?.signature &&
          isMatchingDownloadedRelease({
            event: prev.downloadedEvent,
            appVersion: prev.latestVersion,
            bundleVersion: prev.jsBundleVersion,
            sha256: prev.jsBundle?.sha256,
            signature: prev.jsBundle?.signature,
            isJsBundle: getUpdateFileType(prev) === EUpdateFileType.jsBundle,
          });
        if (!isSameVerifiedPackage) {
          return prev;
        }
        reachedReady = true;
        return {
          ...prev,
          status: EAppUpdateStatus.ready,
          readyAt:
            platformEnv.isDesktop &&
            getUpdateFileType(prev) === EUpdateFileType.appShell &&
            prev.updateStrategy === EUpdateStrategy.manual &&
            status === EAppUpdateStatus.ready
              ? prev.readyAt
              : (prev.readyAt ?? Date.now()),
          installSource:
            platformEnv.isDesktop &&
            getUpdateFileType(prev) === EUpdateFileType.appShell &&
            prev.updateStrategy !== EUpdateStrategy.force
              ? (prev.installSource ?? 'quit')
              : prev.installSource,
        };
      });
      if (
        !reachedReady &&
        platformEnv.isDesktop &&
        downloadedEvent?.downloadUrl
      ) {
        await AppUpdate.prepareQuitInstall?.(undefined, {
          latestVersion: latest.latestVersion,
          downloadUrl: downloadedEvent.downloadUrl,
        });
      }
      if (reachedReady) {
        this.reportOtaTelemetry({ event: 'DOWNLOAD_SUCCESS', appInfo: latest });
        if (status === EAppUpdateStatus.verifyPackage) {
          this.reportOtaTelemetry({ event: 'VERIFY_SUCCESS', appInfo: latest });
        }
      }
    });
  }

  private async resetUnlocked() {
    clearTimeout(syncTimerId);
    clearTimeout(downloadTimeoutId);
    clearTimeout(failedRecoveryTimerId);
    // Full-replace set: every field absent from the object literal becomes
    // undefined. The explicit values below document fields whose clearing
    // is load-bearing — most notably lastUpdateDialogShownAt, so that
    // "Clear update cache" in Settings (which calls this via clearCache)
    // genuinely re-arms the 24h dialog throttle. We write `0` (not
    // `undefined`) for that field because the jotai persist layer drops
    // `undefined` keys during JSON serialization, which would leave the
    // previous timestamp on disk and silently re-suppress the dialog.
    await appUpdatePersistAtom.set({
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
    });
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
  public async reset() {
    await this.appShellTargetMutex.runExclusive(async () => {
      await this.resetUnlocked();
    });
  }

  @backgroundMethod()
  public async resetToManualInstall() {
    await appUpdatePersistAtom.set((prev) => ({
      ...prev,
      errorText: undefined,
      updateError: undefined,
      status: EAppUpdateStatus.manualInstall,
    }));
  }

  @backgroundMethod()
  public async resetToInComplete() {
    await appUpdatePersistAtom.set((prev) => ({
      ...prev,
      errorText: undefined,
      updateError: undefined,
      status: EAppUpdateStatus.updateIncomplete,
    }));
  }

  @backgroundMethod()
  public async updateLastDialogShownAt() {
    await appUpdatePersistAtom.set((prev) => ({
      ...prev,
      lastUpdateDialogShownAt: Date.now(),
    }));
  }

  // Persist the in-flight attemptId so the post-install success event
  // (fired after app/install relaunch, when JS module memory is gone) can
  // re-emit the same id as the original softwareUpdateStarted event.
  @backgroundMethod()
  public async setCurrentUpdateAttemptId(attemptId: string | undefined) {
    await appUpdatePersistAtom.set((prev) => ({
      ...prev,
      currentUpdateAttemptId: attemptId,
    }));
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
    await appUpdatePersistAtom.set((prev) => ({
      ...prev,
      lastUpdateDialogShownAt: 0,
    }));
  }

  @backgroundMethod()
  public async clearCache() {
    await this.appShellTargetMutex.runExclusive(async () => {
      clearTimeout(downloadTimeoutId);
      await this.resetDownloadAttemptBudget();
      try {
        await AppUpdate.clearPackage();
      } catch (error) {
        defaultLogger.app.appUpdate.log(
          `clearCache: AppUpdate.clearPackage failed: ${redactUrlsInTextForLog(
            (error as Error)?.message ?? String(error),
          )}`,
        );
      }
      try {
        await BundleUpdate.clearDownload();
      } catch (error) {
        defaultLogger.app.appUpdate.log(
          `clearCache: BundleUpdate.clearDownload failed: ${redactUrlsInTextForLog(
            (error as Error)?.message ?? String(error),
          )}`,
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
    });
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
    options?: { isManualCheck?: boolean },
  ) {
    const allowInFlightDiffMetadataRefresh =
      this.nextFetchAllowInFlightDiffRefresh;
    this.nextFetchAllowInFlightDiffRefresh = false;
    return this.syncAppUpdateInfo(forceUpdate, {
      ...options,
      allowInFlightDiffMetadataRefresh,
    });
  }

  private async syncAppUpdateInfo(
    forceUpdate: boolean,
    options?: {
      isManualCheck?: boolean;
      allowInFlightDiffMetadataRefresh?: boolean;
    },
    revalidation?: {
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
        return await appUpdatePersistAtom.get();
      }
    } catch {
      // ignore — proceed with normal flow
    }

    // If a pending install task is currently running, skip the fetch before
    // hitting the server. When a task is in `pending` state (waiting for next
    // cold start), still fetch releaseInfo so urgent updates (force, newer
    // target, rollback) can preempt it, while skipping if the server still
    // points to the exact same non-urgent pending target.
    let pendingTask: IPendingInstallTask | undefined;
    try {
      pendingTask = (await getPendingInstallTask()) ?? undefined;
      if (
        pendingTask &&
        pendingTask.status === EPendingInstallTaskStatus.running
      ) {
        defaultLogger.app.appUpdate.appUpdateFetchResult({
          traceId,
          requestSeq,
          hasReleaseInfo: null,
          httpStatus: null,
          reason: 'skip_pending_task_not_executed',
          finalStatus: (await appUpdatePersistAtom.get()).status,
        });
        return await appUpdatePersistAtom.get();
      }
    } catch {
      // ignore — proceed with normal flow
    }

    // NOTE: refreshUpdateStatus() was previously called here, but it resets
    // ANY failed status to notify unconditionally — including same-version
    // failures.  For rollback targets (which auto-download on notify) this
    // created an infinite download → fail → reset → download loop.
    //
    // The failed → notify transition is now handled by:
    //   1. startFailedRecoveryTimer  — 2 h fallback with per-target retry
    //      limit; freezes the target after MAX_FAILED_RECOVERY_RETRY.
    //   2. The atom-set logic below  — resets only when the server pushes a
    //      *different* version (isDifferentFromAttempted).
    //
    // downloading app or ready to update via local package
    const isManualCheck = Boolean(options?.isManualCheck);
    const isNeedSync =
      Boolean(revalidation) ||
      (await this.isNeedSyncAppUpdateInfo(forceUpdate || isManualCheck));
    defaultLogger.app.appUpdate.isNeedSyncAppUpdateInfo(isNeedSync);
    if (!isNeedSync) {
      const latest = await appUpdatePersistAtom.get();
      defaultLogger.app.appUpdate.appUpdateFetchResult({
        traceId,
        requestSeq,
        hasReleaseInfo: null,
        httpStatus: null,
        reason: 'skip_sync',
        finalStatus: latest.status,
      });
      return latest;
    }

    const releaseInfo =
      revalidation?.release ??
      (await this.getAppLatestInfo(forceUpdate, options));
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
    // jsBundleCount === 0 means the server has no hot-update records for
    // this version — admin removed them.  If the client has an active
    // custom bundle, schedule a rollback to builtin on next cold start.
    // jsBundleCount > 0 means hot-update records exist but the client
    // already has the same bundleVersion (filtered by server's $ne query)
    // — no action needed, fall through to normal flow.
    if (
      !revalidation &&
      typeof releaseInfo?.jsBundleCount === 'number' &&
      releaseInfo.jsBundleCount === 0
    ) {
      let hasActiveCustomBundle = false;
      try {
        const jsBundlePath = await BundleUpdate.getJsBundlePath();
        hasActiveCustomBundle = !!jsBundlePath;
      } catch {
        // ignore — default to false
      }

      if (hasActiveCustomBundle) {
        defaultLogger.app.appUpdate.appUpdateDecisionResolved({
          traceId,
          requestSeq,
          decision: 'jsBundleRollbackToBuiltin',
          reason: 'jsBundleCount_is_zero',
          allowRollback: true,
          currentAppVersion: platformEnv.version || '',
          currentBundleVersion: String(platformEnv.bundleVersion || ''),
          targetAppVersion: null,
          targetBundleVersion: null,
          ...this.buildTaskLogFields(null),
        });
        const scheduled = await this.scheduleRollbackToBuiltinTask({
          reason: 'jsBundleCount_is_zero',
          requestSeq,
          appVersion: platformEnv.version || '',
        });
        await appUpdatePersistAtom.set((prev) => ({
          ...prev,
          ...(scheduled
            ? {
                status: EAppUpdateStatus.done,
                jsBundleVersion: undefined,
                jsBundle: undefined,
                downloadedEvent: undefined,
                readyAt: undefined,
                isRollbackTarget: false,
                errorText: undefined,
                updateError: undefined,
              }
            : null),
          updateAt: Date.now(),
        }));
        const latest = await appUpdatePersistAtom.get();
        return latest;
      }
    }

    if (releaseInfo?.version || releaseInfo?.jsBundleVersion) {
      let hasActiveCustomBundle = false;
      try {
        const jsBundlePath = await BundleUpdate.getJsBundlePath();
        hasActiveCustomBundle = !!jsBundlePath;
      } catch {
        // ignore — default to false
      }
      // When the server finds appVersion and bundleVersion match the
      // client's current versions, it returns a response like:
      //   { version: "5.x.x", jsBundleCount: 3, jsBundleVersion: undefined }
      // jsBundleCount > 0 indicates bundles exist on server, but
      // jsBundleVersion is omitted (no newer bundle available).
      // In this case, don't treat the absent jsBundleVersion as a
      // rollback signal — the client is already on the latest bundle.
      // Likewise, when jsBundleCount is omitted (undefined), never treat
      // the absent jsBundleVersion as a rollback signal.
      if (releaseInfo?.jsBundleCount !== 0 && !releaseInfo.jsBundleVersion) {
        hasActiveCustomBundle = false;
      }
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

      // Rollback to builtin: no download needed — schedule a pending task
      // with targetBundleVersion="0" so the reset happens on next cold start,
      // consistent with jsBundleRollback behavior.
      //
      // On cold start, executeBundleSwitchTask will:
      //   1. isBundleExists("X.Y.Z", "0") → false
      //   2. targetBundle(0) < currentBundle → true (rollback)
      //   3. Fall into the existing builtin fallback path:
      //      clearPendingInstallTask → resetToBuiltInBundle → restart
      if (
        decision.decision === 'jsBundleRollbackToBuiltin' &&
        releaseInfo.jsBundleCount === 0
      ) {
        const scheduled = await this.scheduleRollbackToBuiltinTask({
          reason: 'jsBundleRollbackToBuiltin',
          requestSeq,
          appVersion: releaseInfo.version || platformEnv.version || '',
        });
        await appUpdatePersistAtom.set((prev) => ({
          ...prev,
          ...(scheduled
            ? {
                status: EAppUpdateStatus.done,
                jsBundleVersion: undefined,
                jsBundle: undefined,
                downloadedEvent: undefined,
                isRollbackTarget: false,
                errorText: undefined,
                updateError: undefined,
              }
            : null),
          updateAt: Date.now(),
        }));
        const latest = await appUpdatePersistAtom.get();
        return latest;
      }

      let isPendingTaskSameTarget = false;
      if (pendingTask?.status === EPendingInstallTaskStatus.pending) {
        isPendingTaskSameTarget =
          pendingTask.targetAppVersion === releaseInfo.version &&
          (pendingTask.type === EPendingInstallTaskType.appInstall
            ? decision.decision === 'appShellUpdate'
            : pendingTask.targetBundleVersion ===
              String(releaseInfo.jsBundleVersion || ''));
        const isForceUpdate =
          releaseInfo.updateStrategy === EUpdateStrategy.force;
        const isRollback =
          decision.decision === 'jsBundleRollback' ||
          (releaseInfo.jsBundleCount ?? 1) === 0;
        if (isPendingTaskSameTarget && !isForceUpdate && !isRollback) {
          if (releaseInfo.updateStrategy !== undefined) {
            await appUpdatePersistAtom.set((prev) =>
              prev.updateStrategy !== releaseInfo.updateStrategy
                ? {
                    ...prev,
                    updateStrategy: releaseInfo.updateStrategy,
                    updateAt: Date.now(),
                  }
                : prev,
            );
          }
          const latest = await appUpdatePersistAtom.get();
          defaultLogger.app.appUpdate.appUpdateFetchResult({
            traceId,
            requestSeq,
            hasReleaseInfo: !!releaseInfo,
            httpStatus: null,
            reason: 'skip_pending_task_not_executed',
            finalStatus: latest.status,
          });
          return latest;
        }
      }

      const effectiveJsBundleVersion =
        decision.decision === 'appShellUpdate'
          ? undefined
          : releaseInfo.jsBundleVersion || undefined;
      const effectiveJsBundle =
        decision.decision === 'appShellUpdate'
          ? undefined
          : releaseInfo.jsBundle || undefined;

      let shouldUpdate = this.shouldUpdateFromReleaseInfo(
        releaseInfo,
        hasActiveCustomBundle,
      );
      let blockedByControl = false;
      let shouldClearSupersededPendingTask = false;
      await this.appShellTargetMutex.runExclusive(async () => {
        if (
          (decision.decision === 'jsBundleUpgrade' ||
            decision.decision === 'jsBundleRollback' ||
            decision.decision === 'appShellUpdate') &&
          releaseInfo.version &&
          (effectiveJsBundleVersion || decision.decision === 'appShellUpdate')
        ) {
          // Must use the same bundleVersion fallback as
          // buildPendingAppShellTask (which uses platformEnv.bundleVersion)
          // so the target key matches for freeze/ignore checks.
          const targetKey = this.getTargetKey({
            targetAppVersion: releaseInfo.version,
            targetBundleVersion:
              decision.decision === 'appShellUpdate'
                ? String(platformEnv.bundleVersion || '')
                : effectiveJsBundleVersion!,
          });
          if (
            (decision.decision === 'jsBundleUpgrade' ||
              decision.decision === 'jsBundleRollback') &&
            effectiveJsBundleVersion
          ) {
            const prevSnapshot = await appUpdatePersistAtom.get();
            const isSameFailedBundle =
              ServiceAppUpdate.FAILED_STATUSES.includes(prevSnapshot.status) &&
              prevSnapshot.latestVersion === releaseInfo.version &&
              (prevSnapshot.jsBundleVersion || undefined) ===
                effectiveJsBundleVersion;
            if (
              isSameFailedBundle &&
              hasJsBundleDiffRepair(prevSnapshot, effectiveJsBundle)
            ) {
              const ignoredEntry = prevSnapshot.ignoredTargets?.[targetKey];
              const isDownloadRetryExhausted =
                ignoredEntry?.reason === 'DOWNLOAD_RETRY_EXHAUSTED' ||
                Boolean(prevSnapshot.downloadRetryExhausted);
              const isBlockedByOtherFreeze =
                Boolean(
                  prevSnapshot.freezeUntil &&
                  prevSnapshot.freezeUntil > Date.now(),
                ) && !isDownloadRetryExhausted;
              if (
                !isBlockedByOtherFreeze &&
                (!ignoredEntry ||
                  ignoredEntry.reason === 'DOWNLOAD_RETRY_EXHAUSTED')
              ) {
                if (isDownloadRetryExhausted) {
                  failedRecoveryRetryCount.delete(targetKey);
                  await appUpdatePersistAtom.set((prev) => {
                    const nextIgnored = prev.ignoredTargets
                      ? { ...prev.ignoredTargets }
                      : undefined;
                    if (
                      nextIgnored &&
                      nextIgnored[targetKey]?.reason ===
                        'DOWNLOAD_RETRY_EXHAUSTED'
                    ) {
                      delete nextIgnored[targetKey];
                    }
                    return {
                      ...prev,
                      downloadRetryExhausted: undefined,
                      freezeUntil: undefined,
                      ignoredTargets:
                        nextIgnored && Object.keys(nextIgnored).length > 0
                          ? nextIgnored
                          : undefined,
                    };
                  });
                }
                const currentBeforeClear = await appUpdatePersistAtom.get();
                if (
                  ServiceAppUpdate.FAILED_STATUSES.includes(
                    currentBeforeClear.status,
                  ) &&
                  currentBeforeClear.latestVersion === releaseInfo.version &&
                  (currentBeforeClear.jsBundleVersion || undefined) ===
                    effectiveJsBundleVersion
                ) {
                  await BundleUpdate.clearDownload?.().catch(
                    (clearError: unknown) => {
                      const classified = getUpdateError(clearError, 'cleanup');
                      defaultLogger.app.appUpdate.log(
                        `fetchAppUpdateInfo: diff repair clearDownload failed code=${classified.code}`,
                      );
                    },
                  );
                  await this.resetDownloadAttemptBudget({
                    targetKey: `${releaseInfo.version}:${effectiveJsBundleVersion}`,
                  });
                }
              }
            }
          }
          blockedByControl = await this.shouldSkipTargetByControl(
            targetKey,
            traceId,
            requestSeq,
            false,
            releaseInfo.updateStrategy === EUpdateStrategy.force
              ? { isForceUpdate: true }
              : undefined,
          );
          if (blockedByControl) {
            shouldUpdate = false;
            defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
              traceId,
              requestSeq,
              upsertAction: 'drop',
              reason: 'frozen_or_ignored_target_for_notify',
              target: targetKey,
            });
          }
        }
        let supersededQuitTarget:
          | { latestVersion?: string; downloadUrl?: string }
          | undefined;
        let revokedQuitTarget: typeof supersededQuitTarget;
        const publishReleaseInfo = (prev: IAppUpdateInfo): IAppUpdateInfo => {
          if (revalidation) {
            if (!revalidation.matchesTarget(prev)) return prev;
            if (!shouldUpdate) return clearDesktopAppShellTarget(prev);
          }
          const isUpdating = prev.status !== EAppUpdateStatus.done;
          const isFailed = ServiceAppUpdate.FAILED_STATUSES.includes(
            prev.status,
          );
          const isRollbackDecision = decision.decision === 'jsBundleRollback';
          const prevTargetBundle = prev.jsBundleVersion || undefined;
          const nextTargetBundle = effectiveJsBundleVersion;
          const isDifferentTarget =
            prev.latestVersion !== releaseInfo.version ||
            prevTargetBundle !== nextTargetBundle ||
            prev.jsBundle?.sha256 !== effectiveJsBundle?.sha256 ||
            Boolean(prev.isRollbackTarget) !== isRollbackDecision;

          // Bug B: When !shouldUpdate, never overwrite an active update's state
          // or pollute the persisted atom with invalid/stale/blocked remote data.
          if (
            !shouldUpdate &&
            (isUpdating ||
              decision.decision === 'invalidRemote' ||
              decision.decision === 'staleRemote' ||
              decision.decision === 'invalidLocal' ||
              blockedByControl ||
              (platformEnv.isDesktop && decision.decision === 'appShellUpdate'))
          ) {
            defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
              traceId,
              requestSeq,
              upsertAction: 'noop',
              reason: 'status_kept',
              decision: 'no_update',
              prevStatus: prev.status,
              nextStatus: prev.status,
              prevLatestVersion: prev.latestVersion ?? null,
              nextVersion: prev.latestVersion ?? null,
              prevBundleVersion: prev.jsBundleVersion ?? null,
              nextBundleVersion: prev.jsBundleVersion ?? null,
            });
            const shouldDowngradeForceStrategy =
              prev.updateStrategy === EUpdateStrategy.force &&
              releaseInfo.updateStrategy !== undefined &&
              releaseInfo.updateStrategy !== EUpdateStrategy.force &&
              decision.decision !== 'invalidRemote' &&
              decision.decision !== 'invalidLocal';
            return {
              ...prev,
              ...(shouldDowngradeForceStrategy
                ? { updateStrategy: releaseInfo.updateStrategy }
                : null),
              updateAt: Date.now(),
            };
          }

          // Bug C (in-flight transfer): When an active download/verify is in
          // flight for `prev` and a different target or changed diff identity
          // arrives, preserve `prev` unchanged (only updating `updateAt`) so
          // mid-download metadata and the attempted diff identity stay intact
          // until the transfer settles.
          const isInFlightTransferOrVerify = [
            EAppUpdateStatus.downloadPackage,
            EAppUpdateStatus.downloadASC,
            EAppUpdateStatus.verifyASC,
            EAppUpdateStatus.verifyPackage,
          ].includes(prev.status);
          const isDiffIdentityChanged =
            Boolean(prev.jsBundle?.diffDownloadUrl) !==
              Boolean(effectiveJsBundle?.diffDownloadUrl) ||
            (prev.jsBundle?.diffSha256 || undefined) !==
              (effectiveJsBundle?.diffSha256 || undefined) ||
            (prev.jsBundle?.diffSignature || undefined) !==
              (effectiveJsBundle?.diffSignature || undefined);
          if (
            !revalidation &&
            shouldUpdate &&
            isUpdating &&
            !isFailed &&
            (isDifferentTarget ||
              (!options?.allowInFlightDiffMetadataRefresh &&
                isDiffIdentityChanged)) &&
            isInFlightTransferOrVerify
          ) {
            defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
              traceId,
              requestSeq,
              upsertAction: 'noop',
              reason: 'status_kept',
              decision: 'should_update',
              prevStatus: prev.status,
              nextStatus: prev.status,
              prevLatestVersion: prev.latestVersion ?? null,
              nextVersion: prev.latestVersion ?? null,
              prevBundleVersion: prev.jsBundleVersion ?? null,
              nextBundleVersion: prev.jsBundleVersion ?? null,
            });
            // Keep prev.updateStrategy: the response describes another target,
            // so it cannot unlock the mandatory package still in flight.
            return {
              ...prev,
              updateAt: Date.now(),
            };
          }

          // Check if the current state is a failed state and the server has
          // a different version/target than the one we were trying to update to.
          // In that case, reset to notify so the user gets the new version
          // instead of retrying a stale download.
          let isDifferentFromAttempted = false;
          if (isFailed && releaseInfo.version && prev.latestVersion) {
            try {
              isDifferentFromAttempted =
                semver.gt(releaseInfo.version, prev.latestVersion) ||
                semver.lt(releaseInfo.version, prev.latestVersion);
            } catch (error) {
              defaultLogger.app.appUpdate.log(
                `fetchAppUpdateInfo: semver compare failed, releaseVersion=${
                  releaseInfo.version ?? 'nil'
                }, prevVersion=${prev.latestVersion ?? 'nil'}, error=${
                  (error as Error)?.message ?? 'unknown'
                }`,
              );
            }
          }
          if (isFailed && !isDifferentFromAttempted) {
            isDifferentFromAttempted = (() => {
              const prevBundle = Number(prev.jsBundleVersion);
              const remoteBundle = Number(effectiveJsBundleVersion);
              if (
                prev.jsBundleVersion !== null &&
                prev.jsBundleVersion !== undefined &&
                effectiveJsBundleVersion !== null &&
                effectiveJsBundleVersion !== undefined &&
                Number.isFinite(prevBundle) &&
                Number.isFinite(remoteBundle) &&
                remoteBundle !== prevBundle
              ) {
                return true;
              }
              if (prevTargetBundle !== nextTargetBundle) {
                return true;
              }
              if (
                prev.jsBundle?.sha256 &&
                effectiveJsBundle?.sha256 &&
                prev.jsBundle.sha256 !== effectiveJsBundle.sha256
              ) {
                return true;
              }
              if (hasJsBundleDiffRepair(prev, effectiveJsBundle)) {
                return true;
              }
              if (
                prev.blockedDownloadUrl &&
                releaseInfo.downloadUrl &&
                (releaseInfo.downloadUrl !== prev.blockedDownloadUrl ||
                  (releaseInfo.sha512 || undefined) !==
                    (prev.sha512 || undefined) ||
                  (releaseInfo.sha256 || undefined) !==
                    (prev.sha256 || undefined))
              ) {
                return true;
              }
              return false;
            })();
          }
          const shouldResetFailed = isFailed && isDifferentFromAttempted;
          const shouldReplaceTarget =
            shouldUpdate &&
            (Boolean(revalidation) ||
              (isUpdating &&
                !isFailed &&
                isDifferentTarget &&
                (prev.status === EAppUpdateStatus.ready ||
                  prev.status === EAppUpdateStatus.manualInstall ||
                  prev.status === EAppUpdateStatus.notify)));
          // Corrupted/tampered packages or superseded targets must be re-downloaded
          const shouldClearDownloadedEvent =
            shouldReplaceTarget ||
            (shouldResetFailed &&
              (ServiceAppUpdate.VERIFY_FAILED_STATUSES.includes(prev.status) ||
                prev.status === EAppUpdateStatus.failed ||
                prev.status === EAppUpdateStatus.updateIncomplete));

          const shouldTransitionToNotify =
            shouldUpdate &&
            (!isUpdating || shouldResetFailed || shouldReplaceTarget);
          if (
            platformEnv.isDesktop &&
            shouldClearDownloadedEvent &&
            prev.downloadedEvent?.downloadUrl &&
            (revokedQuitTarget?.latestVersion !== prev.latestVersion ||
              revokedQuitTarget?.downloadUrl !==
                prev.downloadedEvent.downloadUrl)
          ) {
            supersededQuitTarget = {
              latestVersion: prev.latestVersion,
              downloadUrl: prev.downloadedEvent.downloadUrl,
            };
            return prev;
          }
          shouldClearSupersededPendingTask =
            pendingTask?.status === EPendingInstallTaskStatus.pending &&
            !isPendingTaskSameTarget &&
            shouldTransitionToNotify;
          const nextStatus = shouldTransitionToNotify
            ? EAppUpdateStatus.notify
            : prev.status;

          defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
            traceId,
            requestSeq,
            upsertAction: shouldTransitionToNotify ? 'update' : 'noop',
            reason: shouldTransitionToNotify
              ? 'status_transition_to_notify'
              : 'status_kept',
            decision: shouldUpdate ? 'should_update' : 'no_update',
            prevStatus: prev.status,
            nextStatus,
            prevLatestVersion: prev.latestVersion ?? null,
            nextVersion: releaseInfo.version || prev.latestVersion || null,
            prevBundleVersion: prev.jsBundleVersion ?? null,
            nextBundleVersion: effectiveJsBundleVersion ?? null,
          });

          return {
            ...prev,
            ...releaseInfo,
            // Explicitly clear stale URLs when server no longer returns them
            // (e.g. switch from App Store update to jsBundle update).
            storeUrl: releaseInfo.storeUrl || undefined,
            downloadUrl: releaseInfo.downloadUrl || undefined,
            changeLog: releaseInfo.changeLog || undefined,
            fileSize: releaseInfo.fileSize,
            sha256: releaseInfo.sha256 || undefined,
            sha512: releaseInfo.sha512 || undefined,
            jsBundleVersion: effectiveJsBundleVersion,
            jsBundle: effectiveJsBundle,
            summary: releaseInfo?.summary || '',
            latestVersion: releaseInfo.version || prev.latestVersion,
            updateAt: Date.now(),
            errorText:
              shouldResetFailed || shouldReplaceTarget
                ? undefined
                : prev.errorText,
            updateError:
              shouldResetFailed || shouldReplaceTarget
                ? undefined
                : prev.updateError,
            downloadedEvent: shouldClearDownloadedEvent
              ? undefined
              : prev.downloadedEvent,
            readyAt: shouldTransitionToNotify ? undefined : prev.readyAt,
            installSource: shouldTransitionToNotify
              ? undefined
              : prev.installSource,
            // A quarantine is bound to the target that failed, so reuse it only
            // while the download URL, target version, and expected checksums
            // are all unchanged.
            blockedDownloadUrl:
              releaseInfo.downloadUrl === prev.blockedDownloadUrl &&
              releaseInfo.version === prev.latestVersion &&
              (releaseInfo.sha512 || undefined) ===
                (prev.sha512 || undefined) &&
              (releaseInfo.sha256 || undefined) === (prev.sha256 || undefined)
                ? prev.blockedDownloadUrl
                : undefined,
            status: nextStatus,
            // Always refresh based on current decision — a stale flag from a
            // previous rollback would break first-launch detection for upgrades.
            isRollbackTarget: isRollbackDecision,
            previousAppVersion: shouldTransitionToNotify
              ? platformEnv.version
              : prev.previousAppVersion,
          };
        };
        for (;;) {
          supersededQuitTarget = undefined;
          await appUpdatePersistAtom.set(publishReleaseInfo);
          if (!supersededQuitTarget) break;
          await AppUpdate.prepareQuitInstall?.(undefined, supersededQuitTarget);
          revokedQuitTarget = supersededQuitTarget;
        }
      });
      if (shouldClearSupersededPendingTask) {
        await clearPendingInstallTask();
        defaultLogger.app.appUpdate.pendingTaskCleared?.({
          traceId,
          requestSeq,
          reason: 'superseded_by_newer_target',
          ...this.buildTaskLogFields(pendingTask),
        });
      }

      // Auto-trigger the background download so the user does not need to
      // manually initiate the update. Two cases qualify:
      //   1. jsBundleRollback — always auto-downloaded; a rollback is a
      //      corrective action, independent of the server-provided strategy.
      //   2. A normal upgrade (jsBundleUpgrade / appShellUpdate) whose server
      //      strategy is silent/seamless (isAutoUpdateStrategy). Without this,
      //      an update discovered mid-session only flips status to `notify`
      //      and the silent download never starts until the next cold start
      //      re-runs the once-per-launch first-launch dispatch in
      //      AppUpdateForeground — i.e. "must restart the app before the
      //      download begins" (OK-55397). This mirrors that cold-start
      //      auto-download path so mid-session discovery is handled the same
      //      way. (Store-based app-shell updates are shipped as `manual` by
      //      the server, so isAutoUpdateStrategy excludes them here.)
      // The download flow eventually calls readyToInstall →
      // syncPendingInstallTask → relaunch.
      const shouldAutoDownload =
        decision.decision === 'jsBundleRollback' ||
        (isAutoUpdateStrategy(releaseInfo.updateStrategy) &&
          (decision.decision === 'jsBundleUpgrade' ||
            decision.decision === 'appShellUpdate'));
      const autoDownloadEnabled =
        decision.decision !== 'appShellUpdate' ||
        !platformEnv.isDesktop ||
        (await settingsPersistAtom.get()).enableAutoDownloadAppUpdate !== false;
      if (
        shouldAutoDownload &&
        autoDownloadEnabled &&
        (await appUpdatePersistAtom.get()).status === EAppUpdateStatus.notify
      ) {
        // Verify target is not frozen/ignored before auto-triggering download.
        // Mirror the freeze-check target key built above (line ~1442) so the
        // app-shell fallback to the current bundleVersion stays consistent.
        const autoDownloadTargetKey =
          releaseInfo.version &&
          (effectiveJsBundleVersion || decision.decision === 'appShellUpdate')
            ? this.getTargetKey({
                targetAppVersion: releaseInfo.version,
                targetBundleVersion:
                  decision.decision === 'appShellUpdate'
                    ? String(platformEnv.bundleVersion || '')
                    : effectiveJsBundleVersion!,
              })
            : null;
        const autoDownloadBlocked = autoDownloadTargetKey
          ? await this.shouldSkipTargetByControl(
              autoDownloadTargetKey,
              traceId,
              requestSeq,
              false,
              releaseInfo.updateStrategy === EUpdateStrategy.force
                ? { isForceUpdate: true }
                : undefined,
            )
          : false;
        if (!autoDownloadBlocked) {
          // Use setTimeout to avoid blocking the current fetch flow.
          // Re-check status inside the callback: if the UI hook already
          // called downloadPackage(), status will be 'downloadPackage'
          // by now — skip to avoid duplicate concurrent downloads.
          setTimeout(() => {
            void (async () => {
              const current = await appUpdatePersistAtom.get();
              if (current.status !== EAppUpdateStatus.notify) {
                return;
              }
              defaultLogger.app.appUpdate.log(
                `fetchAppUpdateInfo: auto-starting silent download for ${decision.decision}`,
              );
              // Drive the real transfer via the foreground. The background
              // cannot pull bytes — the native transfer
              // (BundleUpdate.downloadBundle, with request headers and
              // retry/backoff) plus the persist-atom `downloadPackage` flip
              // both live in the foreground useDownloadPackage hook. Emit a
              // bg→foreground event so the mounted AppUpdateForeground kicks it
              // off immediately; the status stays at `notify` until the
              // foreground hook advances it. Without this, a mid-session
              // discovery would sit at `notify` until the next cold start —
              // "detected the server push but never started downloading".
              appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
                decision: decision.decision,
              });
            })();
          }, 0);
        }
      }
    } else {
      if (pendingTask?.status === EPendingInstallTaskStatus.pending) {
        const latest = await appUpdatePersistAtom.get();
        defaultLogger.app.appUpdate.appUpdateFetchResult({
          traceId,
          requestSeq,
          hasReleaseInfo: !!releaseInfo,
          httpStatus: null,
          reason: 'skip_pending_task_not_executed',
          finalStatus: latest.status,
        });
        return latest;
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
    }
    const latest = await appUpdatePersistAtom.get();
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
        redactUrlsInTextForLog((e as Error)?.message || 'Unknown error'),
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
      if (code === 0 && Array.isArray(data)) {
        const maxBundleBytes = 512 * 1024 * 1024;
        const sha256Re = /^[a-fA-F0-9]{64}$/;
        const validBundles = data.flatMap((item) => {
          const validFull =
            typeof item?.downloadUrl === 'string' &&
            item.downloadUrl.startsWith('https://') &&
            typeof item.sha256 === 'string' &&
            sha256Re.test(item.sha256) &&
            typeof item.fileSize === 'number' &&
            Number.isFinite(item.fileSize) &&
            item.fileSize > 0 &&
            item.fileSize <= maxBundleBytes;
          if (!validFull) {
            defaultLogger.app.appUpdate.log(
              `devFetchBundlesForVersion: skipping invalid bundle metadata for version=${version}`,
            );
            return [];
          }
          const hasAnyDiffField =
            item.diffDownloadUrl !== undefined ||
            item.diffSha256 !== undefined ||
            item.diffFileSize !== undefined ||
            item.diffSignature !== undefined;
          const hasValidDiff =
            typeof item.diffDownloadUrl === 'string' &&
            item.diffDownloadUrl.startsWith('https://') &&
            typeof item.diffSha256 === 'string' &&
            sha256Re.test(item.diffSha256) &&
            (item.diffFileSize === undefined ||
              (typeof item.diffFileSize === 'number' &&
                Number.isFinite(item.diffFileSize) &&
                item.diffFileSize > 0 &&
                item.diffFileSize <= maxBundleBytes)) &&
            (item.diffSignature === undefined ||
              (typeof item.diffSignature === 'string' &&
                item.diffSignature.trim().length > 0));
          if (hasAnyDiffField && !hasValidDiff) {
            defaultLogger.app.appUpdate.log(
              `devFetchBundlesForVersion: clearing invalid diff metadata for version=${version}`,
            );
          }
          return [
            {
              bundleVersion: item.bundleVersion,
              ciBundleVersion: item.ciBundleVersion,
              downloadUrl: item.downloadUrl,
              sha256: item.sha256,
              signature: item.signature || PLACEHOLDER_SIGNATURE,
              fileSize: item.fileSize,
              ...(hasValidDiff
                ? {
                    diffDownloadUrl: item.diffDownloadUrl,
                    diffSha256: item.diffSha256,
                    ...(item.diffFileSize !== undefined
                      ? { diffFileSize: item.diffFileSize }
                      : {}),
                    ...(item.diffSignature !== undefined
                      ? { diffSignature: item.diffSignature }
                      : {}),
                  }
                : {}),
              commitHash: item.commitHash,
              branch: item.branch,
              prTitle: item.prTitle,
              changeLog: item.commitHash
                ? `${item.branch || ''} ${item.commitHash.slice(0, 8)}`.trim()
                : undefined,
              buildNumber: item.buildNumber,
            },
          ];
        });
        defaultLogger.app.jsBundleDev.fetchBundles({
          version,
          resultCount: validBundles.length,
          bundles: validBundles.map((item) => ({
            bundleVersion: item.ciBundleVersion,
            downloadUrl: redactUrlForLog(item.downloadUrl) ?? '',
            sha256: item.sha256,
            fileSize: item.fileSize,
          })),
        });
        return validBundles;
      }
      defaultLogger.app.jsBundleDev.fetchBundlesError({
        version,
        error: `Unexpected response code: ${code}`,
      });
      return [];
    } catch (e) {
      defaultLogger.app.jsBundleDev.fetchBundlesError({
        version,
        error: redactUrlsInTextForLog((e as Error)?.message || 'Unknown error'),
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

  // Statuses that mean an OTA bundle / app-shell update transfer or install
  // is mid-flight. While in any of these, the bundle prune is skipped so we
  // never delete a directory that is actively being written / installed.
  // The native / desktop prune additionally hard-refuses to delete the
  // current appVersion, so this is a second, conservative belt.
  static IN_PROGRESS_STATUSES: EAppUpdateStatus[] = [
    EAppUpdateStatus.downloadPackage,
    EAppUpdateStatus.downloadASC,
    EAppUpdateStatus.verifyASC,
    EAppUpdateStatus.verifyPackage,
    EAppUpdateStatus.ready,
  ];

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

    const appInfo = await appUpdatePersistAtom.get();
    const { status } = appInfo;

    // Persistent 24h rate-limit (survives relaunch). The per-launch flag above
    // only dedupes within one process; this caps the sweep to once per day
    // across cold starts so frequent restarts don't repeatedly hit the disk.
    const now = Date.now();
    const lastPrunedAt = appInfo.lastPruneStaleArtifactsAt ?? 0;
    if (
      now - lastPrunedAt <
      ServiceAppUpdate.PRUNE_STALE_ARTIFACTS_MIN_INTERVAL
    ) {
      defaultLogger.app.appUpdate.log(
        `pruneStaleArtifacts: skip — last sweep ${Math.round(
          (now - lastPrunedAt) / 1000,
        )}s ago (<24h)`,
      );
      return;
    }
    // Stamp the attempt up-front so a partial failure still respects the 24h
    // window — cleanup is best-effort and must not retry every launch.
    await appUpdatePersistAtom.set((prev) => ({
      ...prev,
      lastPruneStaleArtifactsAt: now,
    }));

    // An in-progress OTA transfer/install is reflected either in the
    // app-update status machine or in a running/pending install task.
    let pendingTaskInProgress = false;
    try {
      const pendingTask = await getPendingInstallTask();
      pendingTaskInProgress = Boolean(
        pendingTask &&
        (pendingTask.status === EPendingInstallTaskStatus.pending ||
          pendingTask.status === EPendingInstallTaskStatus.running ||
          pendingTask.status ===
            EPendingInstallTaskStatus.appliedWaitingVerify),
      );
    } catch (error) {
      defaultLogger.app.appUpdate.log(
        `pruneStaleArtifacts: failed to read pending install task: ${
          (error as Error)?.message ?? 'unknown'
        }`,
      );
    }

    const bundleUpdateInProgress =
      ServiceAppUpdate.IN_PROGRESS_STATUSES.includes(status) ||
      pendingTaskInProgress;

    // --- Bundle prune (all platforms) ---
    if (bundleUpdateInProgress) {
      defaultLogger.app.appUpdate.log(
        `pruneStaleArtifacts: skip bundle prune — update in progress (status=${status}, pendingTask=${String(
          pendingTaskInProgress,
        )})`,
      );
    } else {
      try {
        const deletedDirCount =
          await BundleUpdate.pruneStaleAppVersionBundles();
        defaultLogger.app.appUpdate.log(
          `pruneStaleArtifacts: bundle prune done, deletedDirCount=${deletedDirCount}`,
        );
      } catch (error) {
        // Swallow — cleanup must never crash boot.
        defaultLogger.app.appUpdate.log(
          `pruneStaleArtifacts: bundle prune failed: ${
            (error as Error)?.message ?? 'unknown'
          }`,
        );
      }
    }

    // --- APK cache wipe (Android only) ---
    // Only when there is genuinely no update available do we wipe the
    // standalone APK cache (install-then-dead packages). Any
    // available / downloading / downloaded-pending-install state keeps the
    // apks so the pending package is not destroyed.
    if (!platformEnv.isNativeAndroid) {
      return;
    }
    const noUpdateAvailable =
      status === EAppUpdateStatus.done && !pendingTaskInProgress;
    if (!noUpdateAvailable) {
      defaultLogger.app.appUpdate.log(
        `pruneStaleArtifacts: skip apk cache wipe — update present (status=${status}, pendingTask=${String(
          pendingTaskInProgress,
        )})`,
      );
      return;
    }
    try {
      await AppUpdate.clearApkCache();
      defaultLogger.app.appUpdate.log(
        'pruneStaleArtifacts: apk cache wiped (no update available)',
      );
    } catch (error) {
      // Swallow — cacheDir may already be reclaimed by the OS, and cleanup
      // must never crash boot.
      defaultLogger.app.appUpdate.log(
        `pruneStaleArtifacts: apk cache wipe failed: ${
          (error as Error)?.message ?? 'unknown'
        }`,
      );
    }
  }
}

export default ServiceAppUpdate;
