import type {
  IAppUpdateInfo,
  IAppUpdateInstallTaskPayload,
  IJsBundleSwitchTaskPayload,
  IPendingInstallTask,
  IResponseAppUpdateInfo,
} from '@onekeyhq/shared/src/appUpdate';
import {
  EAppUpdateStatus,
  EPendingInstallTaskAction,
  EPendingInstallTaskStatus,
  EPendingInstallTaskType,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  isAutoUpdateStrategy,
  isStoreUpdateChannel,
  resolveUpdateDecision,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import {
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
  runFromSnapshot,
  runSnapshotResult,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  eventName,
  isMatchingDownloadedRelease,
  sameSha256,
  sameUpdateArtifact,
  shellReceiptDigest,
  wireMode,
} from '@onekeyhq/shared/src/appUpdate/policy';
import {
  backgroundClass,
  backgroundMethod,
} from '@onekeyhq/shared/src/background/backgroundDecorators';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import {
  AppUpdate,
  BundleUpdate,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update';
import {
  EUpdateErrorCode,
  type IUpdateErrorDTO,
  createUpdateError,
  getUpdateError,
  getUpdateErrorI18nKey,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import { EAppUpdatePackageAvailabilityStatus } from '@onekeyhq/shared/src/modules3rdParty/auto-update/type';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorageKeys';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import { dispatchReady } from './appUpdateQueue';
import {
  clearPendingInstallTask,
  getPendingInstallTask,
  pendingTaskMatches,
  readTask,
  replacePendingTask,
  retireUnapprovedTask,
  sameTask,
  updateStore,
} from './appUpdateStorage';
export {
  clearPendingInstallTask,
  getPendingInstallTask,
  pendingTaskMatches,
  replacePendingTask,
  setPendingInstallTask,
} from './appUpdateStorage';

export const PLACEHOLDER_SIGNATURE = 'dev-no-signature';

const MAX_TASK_RETRY = Machine.rules.TaskTiming({ key: 'Retries' });
export const MAX_FULL_FLOW_RETRY = Machine.rules.Timing({
  kind: 'FullRetries',
});
export const APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX = 'recovery:';
export const FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX = 'transfer:';
const MAX_RETRY_DELAY_MS = Machine.rules.TaskTiming({ key: 'MaxDelay' });
const RETRY_BASE_DELAY_MS = Machine.rules.TaskTiming({ key: 'BaseDelay' });
const RETRY_JITTER_MS = Machine.rules.TaskTiming({ key: 'Jitter' });
const TASK_FUSE_DURATION_MS = 24 * 60 * 60 * 1000;
const RUNNING_TASK_STALE_MS = timerUtils.getTimeDurationMs({
  minute: Machine.rules.TaskTiming({ key: 'Running' }),
});
const APPLIED_APP_INSTALL_GRACE_MS = timerUtils.getTimeDurationMs({
  minute: Machine.rules.TaskTiming({ key: 'Grace' }),
});
const PROCESS_LOCK_TIMEOUT_MS = timerUtils.getTimeDurationMs({ seconds: 30 });
const IGNORED_TARGET_TTL_MS = timerUtils.getTimeDurationMs({ day: 30 });
const FULL_FLOW_RETRY_TTL_MS = timerUtils.getTimeDurationMs({ day: 7 });
const MAX_IGNORED_TARGETS = 50;
const MAX_FULL_FLOW_RETRY_TARGETS = 100;
const PENDING_INSTALL_TASK_TTL_MS = timerUtils.getTimeDurationMs({ day: 7 });
const TERMINAL_REASON_RETRY_EXHAUSTED = 'RETRY_EXHAUSTED';
const TERMINAL_REASON_FULL_FLOW_RETRY_EXHAUSTED = 'FULL_FLOW_RETRY_EXHAUSTED';
const PENDING_ACTION_SWITCH_BUNDLE = EPendingInstallTaskAction.switchBundle;
const PENDING_ACTION_INSTALL_APP = EPendingInstallTaskAction.installApp;

export function getTargetKey(taskOrTarget: {
  targetAppVersion: string;
  targetBundleVersion: string;
}) {
  return `${taskOrTarget.targetAppVersion}:${taskOrTarget.targetBundleVersion}`;
}

// Startup and quit must agree on the exact receipt owned by the queued installer.
export function getMatchingInstallerUrl(
  appInfo: IAppUpdateInfo,
  payload: IAppUpdateInstallTaskPayload,
) {
  const receipt = appInfo.downloadedEvent;
  const sha512 = shellReceiptDigest(payload, receipt);
  if (
    !receipt?.downloadUrl ||
    receipt.downloadUrl !== payload.downloadUrl ||
    !sameSha256(receipt.sha256, payload.sha256) ||
    receipt.sha512 !== sha512 ||
    receipt.signature !== payload.signature ||
    (appInfo.sha256 && !sameSha256(appInfo.sha256, payload.sha256)) ||
    (appInfo.sha512 && appInfo.sha512 !== sha512) ||
    receipt.latestVersion !== payload.latestVersion
  )
    return undefined;
  return receipt.downloadUrl;
}

export async function readNativeBuildIdentity(): Promise<{
  nativeAppVersion: string | undefined;
  nativeBuildNumber: string | undefined;
  unavailable: boolean;
}> {
  const [verRes, buildRes] = await Promise.allSettled([
    BundleUpdate.getNativeAppVersion(),
    BundleUpdate.getNativeBuildNumber(),
  ]);
  if (verRes.status === 'rejected' || buildRes.status === 'rejected') {
    return {
      nativeAppVersion: undefined,
      nativeBuildNumber: undefined,
      unavailable: true,
    };
  }
  return {
    nativeAppVersion: verRes.value,
    nativeBuildNumber: buildRes.value,
    unavailable: false,
  };
}

@backgroundClass()
class ServicePendingInstallTask {
  constructor({
    backgroundApi,
    refreshUpdateStatus,
  }: {
    backgroundApi?: any;
    refreshUpdateStatus?: () => Promise<void>;
  } = {}) {
    this.backgroundApi = backgroundApi;
    this.refreshUpdateStatus =
      refreshUpdateStatus ??
      (async () => {
        const svc = this.backgroundApi?.serviceAppUpdate as
          | {
              refreshUpdateStatus?: (
                intent?: string,
                postTask?: boolean,
              ) => Promise<void>;
            }
          | undefined;
        await svc?.refreshUpdateStatus?.(undefined, true);
      });
  }

  private backgroundApi?: any;

  private refreshUpdateStatus: () => Promise<void>;

  private inspection?: Promise<void>;

  private isProcessingPendingTask = false;

  private pendingTaskLockAcquiredAt = 0;

  private fallbackRequestSeqCounter = 0;

  private safeStringifyForLog(value: unknown) {
    try {
      return JSON.stringify(value);
    } catch {
      return '"[unserializable]"';
    }
  }

  private logPendingTaskTrace({
    traceId,
    requestSeq,
    processStartedAt,
    step,
    extra,
  }: {
    traceId: string;
    requestSeq: number | null;
    processStartedAt: number;
    step: string;
    extra?: Record<string, unknown>;
  }) {
    const processElapsedMs = Date.now() - processStartedAt;
    const extraText =
      extra && Object.keys(extra).length > 0
        ? ` extra=${this.safeStringifyForLog(extra)}`
        : '';
    defaultLogger.app.appUpdate.log(
      `[PendingTaskTrace] traceId=${traceId}, requestSeq=${String(
        requestSeq,
      )}, step=${step}, processElapsedMs=${processElapsedMs}${extraText}`,
    );
  }

  @backgroundMethod()
  public async getPendingInstallTask() {
    return getPendingInstallTask();
  }

  @backgroundMethod()
  public async clearPendingInstallTask() {
    await clearPendingInstallTask();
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

  private clearPendingTaskWithLog({
    traceId,
    requestSeq,
    task,
    clearReason,
    level = 'info',
  }: {
    traceId: string;
    requestSeq?: number;
    task?: IPendingInstallTask | null;
    clearReason: string;
    level?: 'info' | 'warn' | 'error';
  }) {
    if (!replacePendingTask(task, undefined, true)) return false;
    defaultLogger.app.appUpdate.pendingTaskCleared(
      {
        traceId,
        requestSeq: requestSeq ?? null,
        ...this.buildTaskLogFields(task),
        clearReason,
      },
      level,
    );
    return true;
  }

  private isTargetAligned(
    targetAppVersion: string,
    targetBundleVersion: string,
  ) {
    return (
      targetAppVersion === (platformEnv.version || '') &&
      targetBundleVersion === String(platformEnv.bundleVersion || '')
    );
  }

  private isTaskTargetAligned(task: IPendingInstallTask) {
    if (task.type === EPendingInstallTaskType.appInstall) {
      return task.targetAppVersion === (platformEnv.version || '');
    }
    return this.isTargetAligned(
      task.targetAppVersion,
      task.targetBundleVersion,
    );
  }

  private async isRunningBuiltinBundle(): Promise<boolean> {
    try {
      const builtinVersion = await BundleUpdate.getBuiltinBundleVersion();
      const currentVersion = String(platformEnv.bundleVersion || '');
      return !!builtinVersion && currentVersion === builtinVersion;
    } catch {
      return false;
    }
  }

  @backgroundMethod()
  public async nextRequestSeq() {
    this.fallbackRequestSeqCounter += 1;
    const fallbackSeq = this.fallbackRequestSeqCounter;
    let requestSeq = 0;
    await updateStore.set((prev) => {
      const prevSeq = Number(prev.lastRequestSeq || 0);
      const nextSeq =
        Number.isSafeInteger(prevSeq) && prevSeq > 0
          ? prevSeq + 1
          : Date.now() * 1000 + fallbackSeq;
      requestSeq = nextSeq;
      return {
        ...prev,
        lastRequestSeq: nextSeq,
      };
    });
    return requestSeq || Date.now() * 1000 + fallbackSeq;
  }

  private pruneIgnoredTargets(
    ignoredTargets: Record<
      string,
      { reason: string; createdAt: number; expiresAt: number }
    >,
    now: number,
  ) {
    const entries = Object.entries(ignoredTargets)
      .filter(([, info]) => info.expiresAt > now)
      .toSorted((a, b) => b[1].createdAt - a[1].createdAt)
      .slice(0, MAX_IGNORED_TARGETS);
    return Object.fromEntries(entries);
  }

  private pruneFullFlowRetryByTarget(
    fullFlowRetryByTarget: Record<string, { count: number; updatedAt: number }>,
    now: number,
  ) {
    const entries = Object.entries(fullFlowRetryByTarget)
      .filter(([, info]) => now - info.updatedAt <= FULL_FLOW_RETRY_TTL_MS)
      .toSorted((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_FULL_FLOW_RETRY_TARGETS);
    return Object.fromEntries(entries);
  }

  private inspectFailedOtaBundle() {
    const failedTarget = appStorage.syncStorage.getObject<{
      appVersion?: unknown;
      bundleVersion?: unknown;
    }>(EAppSyncStorageKeys.onekey_failed_ota_bundle);
    const failedAppVersion = failedTarget?.appVersion;
    const failedBundleVersion = failedTarget?.bundleVersion;
    if (
      typeof failedAppVersion !== 'string' ||
      failedAppVersion !== platformEnv.version ||
      typeof failedBundleVersion !== 'string' ||
      !/^[A-Za-z0-9._-]+$/.test(failedBundleVersion) ||
      failedBundleVersion.includes('..')
    ) {
      return undefined;
    }
    return {
      appVersion: failedAppVersion,
      bundleVersion: failedBundleVersion,
      targetKey: getTargetKey({
        targetAppVersion: failedAppVersion,
        targetBundleVersion: failedBundleVersion,
      }),
    };
  }

  private async applyControlStateCleanup({
    traceId,
    requestSeq,
    processStartedAt,
    failedOta,
  }: {
    traceId?: string;
    requestSeq?: number | null;
    processStartedAt?: number;
    failedOta?: {
      appVersion: string;
      bundleVersion: string;
      targetKey: string;
    };
  }) {
    const now = Date.now();
    const failedAppVersion = failedOta?.appVersion;
    const failedBundleVersion = failedOta?.bundleVersion;
    const failedTargetKey = failedOta?.targetKey;
    const activeTraceId = traceId || 'n/a';
    const activeRequestSeq = requestSeq ?? null;
    const activeProcessStartedAt = processStartedAt ?? now;
    let updaterInvoked = false;
    // The native rollback marker persists across launches; only the first
    // quarantine of a target is a new startup rollback worth reporting.
    let isNewQuarantine = false;
    this.logPendingTaskTrace({
      traceId: activeTraceId,
      requestSeq: activeRequestSeq,
      processStartedAt: activeProcessStartedAt,
      step: 'cleanupUpdateControlState:start',
    });
    await updateStore.set((prev) => {
      updaterInvoked = true;
      const ignoredTargets = this.pruneIgnoredTargets(
        prev.ignoredTargets || {},
        now,
      );
      if (failedTargetKey) {
        // A target ignored for another reason (e.g. retry exhaustion) has not
        // been reported as a startup rollback yet.
        isNewQuarantine =
          ignoredTargets[failedTargetKey]?.reason !== 'BOOT_FAILED';
        // Keep a crashed target quarantined for this native app version.
        ignoredTargets[failedTargetKey] = {
          reason: 'BOOT_FAILED',
          createdAt: ignoredTargets[failedTargetKey]?.createdAt ?? now,
          expiresAt: Number.MAX_SAFE_INTEGER,
        };
      }
      const isFailedBundle =
        failedTargetKey &&
        prev.latestVersion === failedAppVersion &&
        prev.jsBundleVersion === failedBundleVersion &&
        getUpdateFileType(prev) === EUpdateFileType.jsBundle;
      return {
        ...prev,
        ...(isFailedBundle
          ? {
              latestVersion: platformEnv.version,
              jsBundleVersion: platformEnv.bundleVersion,
              status: EAppUpdateStatus.done,
              updateStrategy: EUpdateStrategy.manual,
              updateAt: 0,
              jsBundle: undefined,
              downloadUrl: undefined,
              downloadedEvent: undefined,
              previousAppVersion: undefined,
              isRollbackTarget: undefined,
              errorText: undefined,
              updateError: undefined,
              currentUpdateAttemptId: undefined,
            }
          : {}),
        ignoredTargets,
        fullFlowRetryByTarget: this.pruneFullFlowRetryByTarget(
          prev.fullFlowRetryByTarget || {},
          now,
        ),
      };
    });
    if (failedTargetKey) {
      const parsedFailedBundle = Number(failedBundleVersion);
      if (
        isNewQuarantine &&
        typeof failedAppVersion === 'string' &&
        Number.isFinite(parsedFailedBundle) &&
        parsedFailedBundle > 0
      ) {
        this.reportInstallFailure({
          category: 'hotUpdate',
          targetVersion: failedAppVersion,
          bundleVersion: parsedFailedBundle,
          errorCode: 'STARTUP_ROLLBACK',
          errorSample: 'BOOT_FAILED',
        });
      }
      // Read and delete synchronously so a different task cannot replace it
      // between the target check and the storage mutation.
      const task = readTask();
      if (
        task?.type === EPendingInstallTaskType.jsBundleSwitch &&
        task.targetAppVersion === failedAppVersion &&
        task.targetBundleVersion === failedBundleVersion
      ) {
        replacePendingTask(task, undefined, true);
      }
    }
    this.logPendingTaskTrace({
      traceId: activeTraceId,
      requestSeq: activeRequestSeq,
      processStartedAt: activeProcessStartedAt,
      step: 'cleanupUpdateControlState:done',
      extra: { updaterInvoked },
    });
  }

  @backgroundMethod()
  public async cleanupUpdateControlState({
    traceId,
    requestSeq,
    processStartedAt,
  }: {
    traceId?: string;
    requestSeq?: number | null;
    processStartedAt?: number;
  } = {}) {
    const failedOta = this.inspectFailedOtaBundle();
    if (failedOta) {
      await runFromSnapshot(PolicyState.Launch, PolicyEvent.RestartError, {
        onQuarantine: async () => {
          await this.applyControlStateCleanup({
            traceId,
            requestSeq,
            processStartedAt,
            failedOta,
          });
          return null;
        },
      });
    } else {
      await this.applyControlStateCleanup({
        traceId,
        requestSeq,
        processStartedAt,
      });
    }
    return !!failedOta;
  }

  private async resetTargetControlState(targetKey: string) {
    await updateStore.set((prev) => {
      const nextIgnoredTargets = { ...prev.ignoredTargets };
      delete nextIgnoredTargets[targetKey];
      const nextFullFlowRetryByTarget = { ...prev.fullFlowRetryByTarget };
      delete nextFullFlowRetryByTarget[targetKey];
      delete nextFullFlowRetryByTarget[
        `${APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX}${targetKey}`
      ];
      delete nextFullFlowRetryByTarget[
        `${FAILED_TRANSFER_RECOVERY_RETRY_KEY_PREFIX}${targetKey}`
      ];
      return {
        ...prev,
        ignoredTargets: nextIgnoredTargets,
        fullFlowRetryByTarget: nextFullFlowRetryByTarget,
      };
    });
  }

  private async incrementFullFlowRetry(
    task: IPendingInstallTask,
    targetKey: string,
    receipt?: IAppUpdateInfo['downloadedEvent'],
  ) {
    let nextCount = 0;
    await updateStore.set((prev) =>
      Machine.flow(
        'ReleaseOwner',
        {
          current:
            pendingTaskMatches(task) &&
            !this.targetConflict(prev, task, receipt),
        },
        {
          Discard: () => {
            // Retire the old running task on a release change, but never
            // remove a newer revision that has already taken its place.
            replacePendingTask(task, undefined, true);
            return prev;
          },
          Commit: () => {
            const fullFlowRetryByTarget = {
              ...prev.fullFlowRetryByTarget,
            };
            const current = fullFlowRetryByTarget[targetKey]?.count || 0;
            nextCount = current + 1;
            fullFlowRetryByTarget[targetKey] = {
              count: nextCount,
              updatedAt: Date.now(),
            };
            return {
              ...prev,
              fullFlowRetryByTarget,
            };
          },
        },
      ),
    );
    return nextCount;
  }

  private isBuiltinRollbackTask(task: IPendingInstallTask) {
    return (
      task.type === EPendingInstallTaskType.jsBundleSwitch &&
      task.targetBundleVersion === '0'
    );
  }

  // An older release could update the live strategy without replacing the
  // queued task. Check the live grant before expiry can turn it into a new
  // manual desktop task, and again after the last asynchronous host probe.
  private consentRetirement(
    task: IPendingInstallTask,
    control: IAppUpdateInfo,
  ) {
    const shell = task.type === EPendingInstallTaskType.appInstall;
    const ownsReady =
      control.status === EAppUpdateStatus.ready &&
      control.latestVersion === task.targetAppVersion &&
      (shell ||
        !control.jsBundleVersion ||
        control.jsBundleVersion === task.targetBundleVersion);
    const rollback =
      !shell &&
      resolveUpdateDecision({
        currentAppVersion: platformEnv.version,
        currentBundleVersion: platformEnv.bundleVersion,
        remoteAppVersion: task.targetAppVersion,
        remoteBundleVersion: task.targetBundleVersion,
        allowRollback: true,
      }).decision === 'jsBundleRollback';
    return Machine.flow(
      'StartupConsent',
      {
        unresolved: !!task.quitRevocation,
        store:
          shell &&
          task.payload.channel === 'direct' &&
          (isStoreUpdateChannel(control) || !!task.payload.storeUrl),
        rollback,
        withdrawn: Machine.rules.ConsentWithdrawn({
          manual:
            ownsReady && control.updateStrategy === EUpdateStrategy.manual,
          bundle: !shell,
          wasManual:
            shell &&
            !!platformEnv.isDesktop &&
            task.payload.updateStrategy === EUpdateStrategy.manual,
        }),
      },
      {
        Continue: () => undefined,
        Retire: () => async () => {
          if (!ownsReady || (!shell && !control.jsBundleVersion)) {
            // No matching release survives. Discard only this queue entry.
            replacePendingTask(task, undefined, true);
            return;
          }
          try {
            await retireUnapprovedTask(task, control);
          } catch (error) {
            // The durable revocation must be reconciled before another launch.
            defaultLogger.app.appUpdate.log(
              `Startup consent revocation deferred: ${getUpdateError(error, 'cleanup').code}`,
            );
          }
        },
      },
    );
  }

  private targetConflict(
    control: IAppUpdateInfo,
    task: IPendingInstallTask,
    receipt?: IAppUpdateInfo['downloadedEvent'],
    requireReady = false,
  ) {
    const builtin = this.isBuiltinRollbackTask(task);
    const resetOrCleared =
      !builtin &&
      (control.status === EAppUpdateStatus.done
        ? !control.downloadedEvent
        : requireReady && control.status !== EAppUpdateStatus.ready);
    return Machine.rules.HandoffTarget({
      active:
        !!control.latestVersion &&
        control.latestVersion !== '0.0.0' &&
        (control.status !== EAppUpdateStatus.done || resetOrCleared),
      conflict:
        resetOrCleared ||
        !sameUpdateArtifact(
          control.latestVersion === task.targetAppVersion &&
            (task.type === EPendingInstallTaskType.appInstall ||
              !control.jsBundleVersion ||
              control.jsBundleVersion === task.targetBundleVersion),
          task.payload,
          task.type === EPendingInstallTaskType.appInstall
            ? control
            : control.jsBundle,
          control.downloadedEvent ?? receipt,
        ),
    });
  }

  private async settleTask(
    task: IPendingInstallTask,
    traceId: string,
    requestSeq: number | undefined,
    clearReason: string,
    commit: (current: IAppUpdateInfo) => IAppUpdateInfo,
    reason?: string,
    receipt?: IAppUpdateInfo['downloadedEvent'],
  ) {
    const targetKey = getTargetKey(task);
    let settled = false;
    const now = Date.now();
    await updateStore.set((prev) => {
      // Claim the exact pending revision in the same synchronous callback
      // that commits retry controls. Cleanup may have yielded to a new task.
      if (
        !this.clearPendingTaskWithLog({
          task,
          traceId,
          requestSeq,
          clearReason,
          level: 'warn',
        })
      )
        return prev;
      return Machine.flow(
        'ReleaseOwner',
        { current: !this.targetConflict(prev, task, receipt) },
        {
          Discard: () => prev,
          Commit: () => {
            settled = true;
            const next = commit(prev);
            if (!reason) return next;
            const ignoredTargets = this.pruneIgnoredTargets(
              {
                ...prev.ignoredTargets,
                [targetKey]: {
                  reason,
                  createdAt: now,
                  expiresAt: now + IGNORED_TARGET_TTL_MS,
                },
              },
              now,
            );
            return {
              ...next,
              freezeUntil: now + TASK_FUSE_DURATION_MS,
              ignoredTargets,
            };
          },
        },
      );
    });
    if (!settled || !reason) return settled;
    defaultLogger.app.appUpdate.updateControlFrozenOrIgnored(
      {
        traceId,
        target: targetKey,
        freezeUntil: now + TASK_FUSE_DURATION_MS,
        terminalReason: reason,
      },
      'error',
    );
    return settled;
  }

  private isValidTaskBase(task: unknown): task is IPendingInstallTask {
    if (!task || typeof task !== 'object') {
      return false;
    }
    const t = task as IPendingInstallTask;
    if (
      !t.taskId ||
      !Number.isFinite(t.revision) ||
      ![PENDING_ACTION_SWITCH_BUNDLE, PENDING_ACTION_INSTALL_APP].includes(
        t.action,
      ) ||
      !t.type ||
      !t.targetAppVersion ||
      !t.targetBundleVersion ||
      !t.scheduledEnvAppVersion ||
      !t.scheduledEnvBundleVersion ||
      !Number.isFinite(t.createdAt) ||
      !Number.isFinite(t.expiresAt) ||
      (t.restartOnly !== undefined &&
        (t.type !== EPendingInstallTaskType.jsBundleSwitch ||
          typeof t.restartOnly !== 'boolean')) ||
      !Number.isFinite(t.retryCount)
    ) {
      return false;
    }
    if (!Object.values(EPendingInstallTaskStatus).includes(t.status)) {
      return false;
    }
    if (!t.payload || typeof t.payload !== 'object') {
      return false;
    }
    return true;
  }

  private isValidJsBundleSwitchPayload(payload: unknown) {
    const p = payload as IJsBundleSwitchTaskPayload;
    if (
      !p?.appVersion ||
      !p.bundleVersion ||
      !p.signature ||
      (p.sha256 !== undefined && typeof p.sha256 !== 'string')
    ) {
      return false;
    }
    return true;
  }

  private async isUnsignedBundleAllowed(): Promise<boolean> {
    try {
      const service = this.backgroundApi?.serviceDevSetting as
        | {
            getDevSetting: () => Promise<{ enabled?: boolean }>;
            getSkipBundleGPGVerification: () => Promise<boolean>;
          }
        | undefined;
      if (!service) return false;
      const devSettings = await service.getDevSetting();
      return Boolean(
        devSettings?.enabled &&
        (await BundleUpdate.isSkipGpgVerificationAllowed()) &&
        (await service.getSkipBundleGPGVerification()),
      );
    } catch {
      return false;
    }
  }

  private isValidAppShellInstallPayload(payload: unknown) {
    const p = payload as IAppUpdateInstallTaskPayload;
    if (!p?.latestVersion) {
      return false;
    }
    if (p.channel !== 'direct' && p.channel !== 'store') {
      return false;
    }
    if (p.channel === 'direct') {
      return !!p.downloadUrl;
    }
    return !!p.storeUrl;
  }

  private isValidPendingInstallTask(
    task: unknown,
  ): task is IPendingInstallTask {
    if (!this.isValidTaskBase(task)) {
      return false;
    }
    if (task.type === EPendingInstallTaskType.jsBundleSwitch) {
      return (
        task.action === PENDING_ACTION_SWITCH_BUNDLE &&
        this.isValidJsBundleSwitchPayload(task.payload)
      );
    }
    if (task.type === EPendingInstallTaskType.appInstall) {
      return (
        task.action === PENDING_ACTION_INSTALL_APP &&
        this.isValidAppShellInstallPayload(task.payload)
      );
    }
    return false;
  }

  private getRetryDelayMs(retryCount: number) {
    const expDelay = RETRY_BASE_DELAY_MS * 2 ** (retryCount - 1);
    const baseDelay = Math.min(MAX_RETRY_DELAY_MS, expDelay);
    const jitter = Math.floor(Math.random() * (RETRY_JITTER_MS + 1));
    return baseDelay + jitter;
  }

  private async buildPendingJsBundleTask(
    releaseInfo: IResponseAppUpdateInfo,
    revision: number,
  ): Promise<IPendingInstallTask | undefined> {
    const appVersion = releaseInfo.version;
    const bundleVersion = releaseInfo.jsBundleVersion;
    if (!appVersion || !bundleVersion) {
      return undefined;
    }

    const { nativeAppVersion, nativeBuildNumber, unavailable } =
      await readNativeBuildIdentity();
    if (unavailable) {
      return undefined;
    }
    const now = Date.now();
    return {
      taskId: `jsbundle:${appVersion}:${bundleVersion}`,
      revision,
      action: PENDING_ACTION_SWITCH_BUNDLE,
      type: EPendingInstallTaskType.jsBundleSwitch,
      targetAppVersion: appVersion,
      targetBundleVersion: bundleVersion,
      scheduledEnvAppVersion: nativeAppVersion || platformEnv.version || '',
      scheduledEnvBundleVersion: String(platformEnv.bundleVersion || ''),
      scheduledEnvBuildNumber: nativeBuildNumber || '',
      createdAt: now,
      expiresAt: now + PENDING_INSTALL_TASK_TTL_MS,
      retryCount: 0,
      status: EPendingInstallTaskStatus.pending,
      payload: {
        appVersion,
        bundleVersion,
        sha256: releaseInfo.jsBundle?.sha256,
        signature: releaseInfo.jsBundle?.signature ?? PLACEHOLDER_SIGNATURE,
      },
    };
  }

  private async buildPendingAppShellTask(
    appInfo: Awaited<ReturnType<typeof updateStore.get>>,
    revision: number,
  ): Promise<IPendingInstallTask | undefined> {
    if (!appInfo.latestVersion) {
      return undefined;
    }
    const downloadUrl = appInfo.downloadedEvent?.downloadUrl;
    if (!downloadUrl || !isMatchingDownloadedRelease(appInfo, false)) {
      return undefined;
    }
    const { nativeAppVersion, nativeBuildNumber, unavailable } =
      await readNativeBuildIdentity();
    if (unavailable) {
      return undefined;
    }
    const now = Date.now();
    const createdAt =
      platformEnv.isDesktop &&
      appInfo.updateStrategy === EUpdateStrategy.manual &&
      Number.isFinite(appInfo.readyAt) &&
      appInfo.readyAt &&
      appInfo.readyAt > 0 &&
      appInfo.readyAt <= now
        ? appInfo.readyAt
        : now;
    return {
      taskId: `appShell:${appInfo.latestVersion}:direct`,
      revision,
      action: PENDING_ACTION_INSTALL_APP,
      type: EPendingInstallTaskType.appInstall,
      targetAppVersion: appInfo.latestVersion,
      targetBundleVersion:
        appInfo.jsBundleVersion || String(platformEnv.bundleVersion || ''),
      scheduledEnvAppVersion: nativeAppVersion || platformEnv.version || '',
      scheduledEnvBundleVersion: String(platformEnv.bundleVersion || ''),
      scheduledEnvBuildNumber: nativeBuildNumber || '',
      createdAt,
      expiresAt: createdAt + PENDING_INSTALL_TASK_TTL_MS,
      retryCount: 0,
      status: EPendingInstallTaskStatus.pending,
      payload: {
        latestVersion: appInfo.latestVersion,
        updateStrategy: appInfo.updateStrategy,
        channel: 'direct',
        storeUrl: appInfo.storeUrl,
        downloadUrl,
        fileSize: appInfo.fileSize,
        sha256: appInfo.downloadedEvent?.sha256,
        sha512: appInfo.downloadedEvent?.sha512,
        signature: appInfo.downloadedEvent?.signature,
      },
    };
  }

  @backgroundMethod()
  public async shouldSkipTargetByControl(
    targetKey: string,
    traceId: string,
    requestSeq: number,
    emitLog = true,
    options?: { isForceUpdate?: boolean },
  ) {
    return this.withTaskControl(
      targetKey,
      traceId,
      requestSeq,
      emitLog,
      !!options?.isForceUpdate,
      () => false,
      () => true,
    );
  }

  private async withTaskControl<R>(
    targetKey: string,
    traceId: string,
    requestSeq: number,
    emitLog: boolean,
    forced: boolean,
    allow: () => R,
    deny: () => R,
  ) {
    const now = Date.now();
    const appInfo = await updateStore.get();
    const ignored = appInfo.ignoredTargets?.[targetKey];
    const block = (reason: 'frozen' | 'ignored_target') => {
      if (emitLog)
        defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
          traceId,
          requestSeq,
          upsertAction: 'drop',
          target: targetKey,
          reason,
          ...(reason === 'frozen'
            ? { freezeUntil: appInfo.freezeUntil }
            : null),
        });
      return deny();
    };
    return Machine.flow(
      'Control',
      {
        forced,
        frozen: (appInfo.freezeUntil ?? 0) > now,
        ignored: !!ignored && ignored.expiresAt > now,
        boot: ignored?.reason === 'BOOT_FAILED',
      },
      {
        Allow: allow,
        Freeze: () => block('frozen'),
        Ignore: () => block('ignored_target'),
      },
    );
  }

  @backgroundMethod()
  public async syncPendingInstallTaskWithReleaseInfo({
    releaseInfo,
    requestSeq,
    traceId,
    stage,
    appInfo,
  }: {
    releaseInfo: IResponseAppUpdateInfo | undefined;
    requestSeq: number;
    traceId: string;
    stage: 'fetch' | 'ready_to_install';
    appInfo?: Awaited<ReturnType<typeof updateStore.get>>;
  }) {
    if (!releaseInfo) {
      return {
        result: 'Rejected' as const,
        rollback: false,
        written: undefined,
      };
    }

    const decision = resolveUpdateDecision({
      currentAppVersion: platformEnv.version,
      currentBundleVersion: platformEnv.bundleVersion,
      remoteAppVersion: releaseInfo.version,
      remoteBundleVersion: releaseInfo.jsBundleVersion,
      allowRollback: true,
    });
    defaultLogger.app.appUpdate.appUpdateDecisionResolved({
      traceId,
      requestSeq,
      decision: decision.decision,
      reason: decision.reason,
      allowRollback: true,
      currentAppVersion: platformEnv.version,
      currentBundleVersion: String(platformEnv.bundleVersion || ''),
      targetAppVersion: releaseInfo.version ?? null,
      targetBundleVersion: releaseInfo.jsBundleVersion ?? null,
      stage,
    });

    // jsBundleRollbackToBuiltin is handled by fetchAppUpdateInfo which
    // creates a pending task with targetBundleVersion="0".  On next cold
    // start, executeBundleSwitchTask detects the missing bundle and falls
    // back to builtin via resetToBuiltInBundle + restart.

    // Rollback always creates a pending task regardless of server strategy —
    // it is a corrective action that should not require user confirmation.
    // OK-55397: silent now also queues a pending install task instead of
    // showing a "ready" dialog, so the downloaded update is applied on the
    // next restart (or immediately when the user taps the update button).
    // A verified manual desktop app update also needs a startup fallback
    // when the native quit installer was interrupted or never ran.
    const isManualDesktopAppUpdate =
      platformEnv.isDesktop &&
      !platformEnv.isDesktopStore &&
      !releaseInfo.storeUrl &&
      decision.decision === 'appShellUpdate' &&
      releaseInfo.updateStrategy === EUpdateStrategy.manual;
    let written: IPendingInstallTask | undefined;
    let stored = false;
    let windowExpired = false;
    const store = (
      previous: IPendingInstallTask | undefined,
      task: IPendingInstallTask,
    ) => {
      if (!replacePendingTask(previous, task)) return false;
      stored = true;
      written = task;
      return true;
    };
    const skip = async () => {
      if (
        decision.decision !== 'appShellUpdate' &&
        decision.decision !== 'jsBundleUpgrade' &&
        decision.decision !== 'jsBundleRollback'
      ) {
        defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
          traceId,
          requestSeq,
          upsertAction: 'noop',
          reason: `decision_${decision.decision}`,
          stage,
        });
        return;
      }

      defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
        traceId,
        requestSeq,
        upsertAction: 'drop',
        reason: 'strategy_not_restart_install',
        updateStrategy: releaseInfo.updateStrategy ?? null,
        stage,
      });
    };
    const queue = async () => {
      const runtimeAppInfo = appInfo || (await updateStore.get());
      const downloadedEvent = runtimeAppInfo.downloadedEvent;
      const isMatchingDownload = isMatchingDownloadedRelease(
        {
          ...runtimeAppInfo,
          ...releaseInfo,
          latestVersion: releaseInfo.version,
        },
        decision.decision !== 'appShellUpdate',
      );

      const drop = (reason: string) =>
        defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
          traceId,
          requestSeq,
          upsertAction: 'drop',
          reason,
          stage,
        });
      const enqueue = async (task: IPendingInstallTask | undefined | null) => {
        if (!task || !this.isValidPendingInstallTask(task)) {
          defaultLogger.app.appUpdate.pendingTaskUpsertDecision(
            {
              traceId,
              requestSeq,
              upsertAction: 'drop',
              reason: 'invalid_new_task',
              stage,
            },
            'warn',
          );
          return;
        }

        const commitTask = async () => {
          if (
            task.type === EPendingInstallTaskType.jsBundleSwitch &&
            task.payload.bundleVersion !== '0' &&
            task.payload.signature === PLACEHOLDER_SIGNATURE &&
            !(await this.isUnsignedBundleAllowed())
          ) {
            defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
              traceId,
              requestSeq,
              upsertAction: 'drop',
              reason: 'unsigned_bundle_not_allowed',
              stage,
            });
            return;
          }

          const targetKey = getTargetKey(task);
          const commit = async () => {
            const existingRaw = await getPendingInstallTask();
            const isCurrentTarget = async () => {
              const current = await updateStore.get();
              const sameTarget =
                (current.status === EAppUpdateStatus.verifyPackage ||
                  current.status === EAppUpdateStatus.ready) &&
                current.latestVersion === runtimeAppInfo.latestVersion &&
                current.jsBundleVersion === runtimeAppInfo.jsBundleVersion &&
                current.updateStrategy === runtimeAppInfo.updateStrategy &&
                sameSha256(current.sha256, runtimeAppInfo.sha256) &&
                current.sha512 === runtimeAppInfo.sha512 &&
                current.jsBundle?.signature ===
                  runtimeAppInfo.jsBundle?.signature &&
                sameSha256(
                  current.downloadedEvent?.sha256,
                  downloadedEvent?.sha256,
                ) &&
                current.downloadedEvent?.sha512 === downloadedEvent?.sha512 &&
                sameSha256(
                  current.jsBundle?.sha256,
                  runtimeAppInfo.jsBundle?.sha256,
                ) &&
                current.downloadedEvent?.downloadUrl ===
                  downloadedEvent?.downloadUrl &&
                current.downloadedEvent?.signature ===
                  downloadedEvent?.signature &&
                isMatchingDownloadedRelease(
                  {
                    ...current,
                    ...releaseInfo,
                    latestVersion: releaseInfo.version,
                  },
                  decision.decision !== 'appShellUpdate',
                );
              if (!sameTarget) {
                defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                  traceId,
                  requestSeq,
                  upsertAction: 'drop',
                  reason: 'target_changed_during_scheduling',
                  stage,
                });
              }
              return sameTarget;
            };
            if (!existingRaw) {
              if (!(await isCurrentTarget())) return;
              if (!store(existingRaw, task)) return;
              defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                traceId,
                requestSeq,
                taskId: task.taskId,
                revision: task.revision,
                action: task.action,
                upsertAction: 'create',
                reason: 'no_existing_task',
                stage,
              });
              return;
            }

            if (!this.isValidPendingInstallTask(existingRaw)) {
              if (!(await isCurrentTarget())) return;
              defaultLogger.app.appUpdate.pendingTaskUnknownTypeDropped(
                {
                  traceId,
                  requestSeq,
                  taskType:
                    (existingRaw as { type?: string })?.type || 'unknown',
                },
                'warn',
              );
              this.clearPendingTaskWithLog({
                traceId,
                requestSeq,
                task: existingRaw as IPendingInstallTask,
                clearReason: 'replace_invalid_task',
                level: 'warn',
              });
              if (!(await isCurrentTarget())) return;
              if (!store(undefined, task)) return;
              defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                traceId,
                requestSeq,
                taskId: task.taskId,
                revision: task.revision,
                action: task.action,
                upsertAction: 'create',
                reason: 'replace_invalid_task',
                stage,
              });
              return;
            }

            const existing = existingRaw;
            return Machine.flow(
              'TaskWrite',
              {
                phase: existing.status,
                older: existing.revision > requestSeq,
                equal: existing.revision === requestSeq,
                same: sameUpdateArtifact(
                  existing.taskId === task.taskId,
                  existing.payload,
                  task.payload,
                  downloadedEvent,
                ),
                action: existing.action === task.action,
              },
              {
                Stale: () => {
                  defaultLogger.app.appUpdate.pendingTaskUpsertDecision(
                    {
                      traceId,
                      requestSeq,
                      taskId: existing.taskId,
                      revision: existing.revision,
                      action: existing.action,
                      upsertAction: 'drop',
                      reason: 'stale_request_seq',
                      stage,
                    },
                    'warn',
                  );
                },
                Duplicate: () => {
                  if (pendingTaskMatches(existing)) stored = true;
                  defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                    traceId,
                    requestSeq,
                    taskId: task.taskId,
                    revision: task.revision,
                    action: task.action,
                    upsertAction: 'noop',
                    reason: 'same_revision_same_target',
                    stage,
                  });
                },
                Busy: () => {
                  defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                    traceId,
                    requestSeq,
                    upsertAction: 'drop',
                    reason:
                      existing.taskId === task.taskId
                        ? 'same_target_in_progress'
                        : 'existing_task_in_progress',
                    existingStatus: existing.status,
                    ...this.buildTaskLogFields(existing),
                    stage,
                  });
                },
                Retain: async () => {
                  if (!(await isCurrentTarget())) return;
                  if (
                    !store(existing, {
                      ...task,
                      ...(isManualDesktopAppUpdate
                        ? {
                            createdAt: existing.createdAt,
                            expiresAt: existing.expiresAt,
                          }
                        : undefined),
                      retryCount: existing.retryCount,
                      nextRetryAt: existing.nextRetryAt,
                      status: existing.status,
                      runningStartedAt: existing.runningStartedAt,
                      startupProcessStartAt: existing.startupProcessStartAt,
                      lastError: existing.lastError,
                      restartOnly: existing.restartOnly,
                    })
                  )
                    return;
                  defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                    traceId,
                    requestSeq,
                    taskId: task.taskId,
                    revision: task.revision,
                    action: task.action,
                    upsertAction: 'update',
                    reason: 'same_target_keep_retry_state',
                    stage,
                  });
                },
                Replace: async () => {
                  if (!(await isCurrentTarget()) || !store(existing, task))
                    return;
                  defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                    traceId,
                    requestSeq,
                    taskId: task.taskId,
                    revision: task.revision,
                    action: task.action,
                    upsertAction: 'update',
                    reason: 'newer_revision_replace_target',
                    stage,
                  });
                },
              },
            );
          };
          return this.withTaskControl(
            targetKey,
            traceId,
            requestSeq,
            true,
            releaseInfo.updateStrategy === EUpdateStrategy.force,
            commit,
            async () => undefined,
          );
        };
        return commitTask();
      };
      return Machine.flow(
        'QueueResource',
        {
          ready: stage === 'ready_to_install',
          matches: !!isMatchingDownload,
          shell: decision.decision === 'appShellUpdate',
        },
        {
          Wait: () => {
            drop('resources_not_ready');
          },
          Missing: () => {
            drop('downloaded_event_missing');
          },
          Shell: async () =>
            enqueue(
              await this.buildPendingAppShellTask(runtimeAppInfo, requestSeq),
            ),
          Bundle: async () =>
            enqueue(
              await this.buildPendingJsBundleTask(
                {
                  ...releaseInfo,
                  jsBundle: {
                    ...releaseInfo.jsBundle,
                    signature:
                      runtimeAppInfo.downloadedEvent?.signature ??
                      releaseInfo.jsBundle?.signature,
                  },
                },
                requestSeq,
              ),
            ),
        },
      );
    };
    const enqueue = async () => {
      await queue();
      return PolicyEvent[Machine.rules.QueueResult({ stored })];
    };
    const show = async () => {
      if (!windowExpired) await skip();
      return null;
    };
    const event = await dispatchReady(
      {
        taskId:
          decision.decision === 'appShellUpdate'
            ? `appShell:${releaseInfo.version}:direct`
            : `jsbundle:${releaseInfo.version}:${releaseInfo.jsBundleVersion}`,
        revision: requestSeq,
      },
      {
        onReadReadyMode: async () => {
          const runtimeAppInfo = appInfo || (await updateStore.get());
          const now = Date.now();
          const readyAt = runtimeAppInfo.readyAt;
          const valid =
            typeof readyAt === 'number' &&
            Number.isFinite(readyAt) &&
            readyAt > 0 &&
            readyAt <= now;
          const manualDesktop = Machine.flow(
            'QueueWindow',
            {
              manual: !!isManualDesktopAppUpdate,
              ready: runtimeAppInfo.status === EAppUpdateStatus.ready,
              valid,
              expired: valid && readyAt + PENDING_INSTALL_TASK_TTL_MS <= now,
            },
            {
              Queue: () => !!isManualDesktopAppUpdate,
              Expired: () => {
                windowExpired = true;
                defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
                  traceId,
                  requestSeq,
                  upsertAction: 'drop',
                  reason: 'ready_window_expired',
                  stage,
                });
                return false;
              },
            },
          );
          return PolicyEvent[
            Machine.rules.DispatchMode({
              decision: decision.decision,
              mode: wireMode(releaseInfo.updateStrategy),
              manualDesktop,
            })
          ];
        },
        onQueueTarget: enqueue,
        onQueueRollback: enqueue,
        onShowReady: show,
        onShowForcedReady: show,
        onRetire: show,
      },
    );
    return {
      result: Machine.rules.PublicationResult({ event: eventName(event) }),
      written,
      rollback: decision.decision === 'jsBundleRollback',
    };
  }

  private reportInstallFailure(params: {
    category: 'fullUpdate' | 'hotUpdate';
    targetVersion: string;
    bundleVersion?: number;
    errorCode: 'INSTALL_OR_APPLY_ERROR' | 'STARTUP_ROLLBACK';
    errorSample?: string;
  }): void {
    try {
      const svc = this.backgroundApi?.serviceAppUpdate as
        | {
            reportOtaInstallFailure?: (p: typeof params) => void;
          }
        | undefined;
      svc?.reportOtaInstallFailure?.(params);
    } catch {
      // Telemetry must never affect pending install task state
    }
  }

  private reportTaskTerminalFailure(
    task: IPendingInstallTask,
    error: IUpdateErrorDTO,
  ): void {
    const isHot = task.type === EPendingInstallTaskType.jsBundleSwitch;
    const bundleNum = isHot ? Number(task.targetBundleVersion) : undefined;
    const sample = [error.code, error.step, error.httpStatus]
      .filter((part) => part !== undefined && part !== null)
      .join(':');
    this.reportInstallFailure({
      category: isHot ? 'hotUpdate' : 'fullUpdate',
      targetVersion: task.targetAppVersion,
      bundleVersion:
        bundleNum !== undefined && Number.isFinite(bundleNum)
          ? bundleNum
          : undefined,
      errorCode: 'INSTALL_OR_APPLY_ERROR',
      errorSample: sample || undefined,
    });
  }

  private async markTaskFailed(
    task: IPendingInstallTask,
    error: IUpdateErrorDTO,
    traceId: string,
    requestSeq?: number,
    interrupted = false,
  ): Promise<boolean> {
    const currentTask = await getPendingInstallTask();
    if (
      !currentTask ||
      currentTask.taskId !== task.taskId ||
      currentTask.revision !== task.revision ||
      currentTask.runningStartedAt !== task.runningStartedAt ||
      currentTask.targetAppVersion !== task.targetAppVersion ||
      currentTask.targetBundleVersion !== task.targetBundleVersion ||
      currentTask.type !== task.type ||
      (currentTask.status !== task.status &&
        !(
          task.status === EPendingInstallTaskStatus.running &&
          currentTask.status === EPendingInstallTaskStatus.appliedWaitingVerify
        ))
    )
      return false;
    const targetKey = getTargetKey(task);
    return Machine.flow(
      'TaskFailure',
      {
        code: error.code,
        interrupted: !!interrupted,
        retryable: isRetryableUpdateError(error),
      },
      {
        Missing: () =>
          this.handleMissing(
            currentTask,
            error,
            traceId,
            targetKey,
            requestSeq,
          ),
        Drop: async () => {
          await this.dropCorruptArtifact(currentTask, error);
          return this.handleTerminal(
            currentTask,
            error,
            traceId,
            targetKey,
            { downloadedEvent: undefined, readyAt: undefined },
            requestSeq,
          );
        },
        Terminal: () =>
          this.handleTerminal(
            currentTask,
            error,
            traceId,
            targetKey,
            {},
            requestSeq,
          ),
        Retry: () =>
          this.retryTask(
            currentTask,
            error,
            traceId,
            targetKey,
            interrupted,
            requestSeq,
          ),
      },
    );
  }
  private async handleMissing(
    task: IPendingInstallTask,
    error: IUpdateErrorDTO,
    traceId: string,
    targetKey: string,
    requestSeq?: number,
  ) {
    const isAppPackageInvalid =
      task.type === EPendingInstallTaskType.appInstall;
    const bundle = task.type === EPendingInstallTaskType.jsBundleSwitch;
    const fullFlowTrigger = isAppPackageInvalid
      ? 'app_package_missing'
      : 'bundle_missing';
    let didInvalidateJsBundle = false;
    let jsBundleAlreadyInvalidated = false;
    let conflict = false;
    let invalidated = false;
    let receipt: IAppUpdateInfo['downloadedEvent'];
    if (isAppPackageInvalid || bundle) {
      await updateStore.set((current) => {
        conflict =
          !pendingTaskMatches(task) || this.targetConflict(current, task);
        if (
          current.latestVersion !== task.targetAppVersion ||
          (bundle && current.jsBundleVersion !== task.targetBundleVersion)
        ) {
          return current;
        }
        const invalidate = (status: EAppUpdateStatus) => {
          // Legacy queue payloads omitted the digest. Keep the verified
          // receipt only for this attempt and compare it to the live release.
          receipt = current.downloadedEvent;
          invalidated = true;
          didInvalidateJsBundle = bundle;
          return {
            ...current,
            status,
            errorText: undefined,
            updateError: undefined,
            downloadedEvent: undefined,
            readyAt: undefined,
          };
        };
        return Machine.flow(
          'ReleaseOwner',
          { current: !conflict },
          {
            Discard: () => current,
            Commit: () =>
              Machine.flow(
                'Invalidate',
                {
                  status: current.status,
                  bundle,
                  receipt: !!current.downloadedEvent,
                  auto: isAutoUpdateStrategy(current.updateStrategy),
                },
                {
                  Duplicate: () => {
                    jsBundleAlreadyInvalidated = true;
                    return current;
                  },
                  Skip: () => current,
                  notify: () => invalidate(EAppUpdateStatus.notify),
                  updateIncomplete: () =>
                    invalidate(EAppUpdateStatus.updateIncomplete),
                },
              ),
          },
        );
      });
      if (didInvalidateJsBundle)
        await BundleUpdate.clearDownload?.().catch(() => undefined);
    }
    return Machine.flow(
      'TaskLoss',
      { bundle, invalidated, duplicate: jsBundleAlreadyInvalidated, conflict },
      {
        Skip: async () => {
          this.clearPendingTaskWithLog({
            traceId,
            requestSeq,
            task,
            clearReason: jsBundleAlreadyInvalidated
              ? 'bundle_already_invalidated'
              : 'app_package_already_invalidated',
            level: 'warn',
          });
          return false;
        },
        Charge: async () => {
          const fullFlowRetryCount = await this.incrementFullFlowRetry(
            task,
            targetKey,
            receipt,
          );
          if (!fullFlowRetryCount) return false;
          defaultLogger.app.appUpdate.fullFlowRetryTriggered(
            {
              traceId,
              requestSeq: requestSeq ?? null,
              taskId: task.taskId,
              revision: task.revision,
              action: task.action,
              trigger: fullFlowTrigger,
              fullFlowRetryCount,
              target: targetKey,
            },
            'warn',
          );
          const freeze = async () => {
            this.reportTaskTerminalFailure(task, error);
            const settled = await this.settleTask(
              task,
              traceId,
              requestSeq,
              'full_flow_retry_exhausted',
              (current) => {
                if (
                  !invalidated ||
                  current.latestVersion !== task.targetAppVersion ||
                  (didInvalidateJsBundle &&
                    current.jsBundleVersion !== task.targetBundleVersion) ||
                  current.status !== EAppUpdateStatus.notify
                ) {
                  return current;
                }
                return {
                  ...current,
                  status: EAppUpdateStatus.updateIncomplete,
                };
              },
              TERMINAL_REASON_FULL_FLOW_RETRY_EXHAUSTED,
              receipt,
            );
            return settled && invalidated;
          };
          return Machine.flow(
            'TaskBudget',
            { full: fullFlowRetryCount > MAX_FULL_FLOW_RETRY, task: false },
            {
              FreezeTask: freeze,
              FreezeFull: freeze,
              Retry: async () => {
                if (
                  !this.clearPendingTaskWithLog({
                    traceId,
                    requestSeq,
                    task,
                    clearReason: 'full_flow_retry_fallback_to_refetch',
                    level: 'warn',
                  })
                )
                  return false;
                if (invalidated) {
                  const current = await updateStore.get();
                  return Machine.flow(
                    'TaskWake',
                    {
                      status: current.status,
                      receipt: !!current.downloadedEvent,
                      auto: isAutoUpdateStrategy(current.updateStrategy),
                    },
                    {
                      Incomplete: () => true,
                      Ignore: () => false,
                      Start: () => {
                        if (
                          current.latestVersion === task.targetAppVersion &&
                          (!didInvalidateJsBundle ||
                            current.jsBundleVersion ===
                              task.targetBundleVersion)
                        ) {
                          appEventBus.emit(
                            EAppEventBusNames.StartAutoDownloadUpdate,
                            {
                              intent: updateIntent(current),
                              decision: didInvalidateJsBundle
                                ? 'jsBundlePackageRecovery'
                                : 'appShellPackageRecovery',
                            },
                          );
                        }
                        return false;
                      },
                    },
                  );
                }
                return false;
              },
            },
          );
        },
      },
    );
  }
  private async dropCorruptArtifact(
    task: IPendingInstallTask,
    error: IUpdateErrorDTO,
  ) {
    const persisted = await updateStore.get();
    if (
      persisted.status !== EAppUpdateStatus.ready ||
      persisted.latestVersion !== task.targetAppVersion
    ) {
      return;
    }
    const isJsBundle = task.type === EPendingInstallTaskType.jsBundleSwitch;
    if (isJsBundle && persisted.jsBundleVersion !== task.targetBundleVersion) {
      return;
    }
    if (
      !isJsBundle &&
      getUpdateFileType(persisted) !== EUpdateFileType.appShell
    ) {
      return;
    }
    await Machine.flow(
      'CorruptCleanup',
      {
        bundle: isJsBundle,
        desktop: !!platformEnv.isDesktop,
        android: !!platformEnv.isNativeAndroid,
        integrity: error.code === EUpdateErrorCode.integrityFailed,
      },
      {
        Bundle: () => BundleUpdate.clearDownload?.().catch(() => undefined),
        Quarantine: async () => {
          const blockedUrl = persisted.downloadUrl;
          if (blockedUrl) {
            await updateStore.set((prev) =>
              prev.latestVersion === persisted.latestVersion &&
              prev.downloadUrl === blockedUrl
                ? { ...prev, blockedDownloadUrl: blockedUrl }
                : prev,
            );
          }
          await AppUpdate.clearPackage?.().catch(() => undefined);
        },
        Package: () => AppUpdate.clearPackage?.().catch(() => undefined),
        Skip: () => undefined,
      },
    );
  }

  private async handleTerminal(
    task: IPendingInstallTask,
    error: IUpdateErrorDTO,
    traceId: string,
    targetKey: string,
    receiptPatch: Partial<Pick<IAppUpdateInfo, 'downloadedEvent' | 'readyAt'>>,
    requestSeq?: number,
  ) {
    this.reportTaskTerminalFailure(task, error);

    const stop = (reason?: string) =>
      this.settleTask(
        task,
        traceId,
        requestSeq,
        'non_retryable_update_error',
        (current) => {
          if (
            current.latestVersion !== task.targetAppVersion ||
            (task.type === EPendingInstallTaskType.jsBundleSwitch &&
              current.jsBundleVersion &&
              current.jsBundleVersion !== task.targetBundleVersion) ||
            current.status !== EAppUpdateStatus.ready
          )
            return current;
          return {
            ...current,
            status: EAppUpdateStatus.verifyPackageFailed,
            errorText: getUpdateErrorI18nKey(error),
            updateError: error,
            ...receiptPatch,
          };
        },
        reason,
      );
    const candidate = (info: IAppUpdateInfo) => ({
      same:
        info.latestVersion === task.targetAppVersion &&
        (!info.jsBundleVersion ||
          info.jsBundleVersion === task.targetBundleVersion),
      ready: info.status === EAppUpdateStatus.ready,
      auto: isAutoUpdateStrategy(info.updateStrategy),
    });
    return Machine.flow(
      'RecoverCorrupt',
      {
        bundle: task.type === EPendingInstallTaskType.jsBundleSwitch,
        applied: task.status === EPendingInstallTaskStatus.appliedWaitingVerify,
        code: error.code,
      },
      {
        false: () => stop(),
        true: async () => {
          const snapshot = await updateStore.get();
          return Machine.flow('CorruptRetry', candidate(snapshot), {
            false: () => stop(),
            true: async () => {
              const fullFlowRetryCount = await this.incrementFullFlowRetry(
                task,
                targetKey,
              );
              if (!fullFlowRetryCount) return false;
              defaultLogger.app.appUpdate.fullFlowRetryTriggered(
                {
                  traceId,
                  requestSeq: requestSeq ?? null,
                  taskId: task.taskId,
                  revision: task.revision,
                  action: task.action,
                  trigger: 'js_bundle_corrupt',
                  fullFlowRetryCount,
                  target: targetKey,
                },
                'warn',
              );
              const freeze = () =>
                stop(TERMINAL_REASON_FULL_FLOW_RETRY_EXHAUSTED);
              return Machine.flow(
                'TaskBudget',
                { full: fullFlowRetryCount > MAX_FULL_FLOW_RETRY, task: false },
                {
                  FreezeFull: freeze,
                  FreezeTask: freeze,
                  Retry: async () => {
                    let intent: string | undefined;
                    await this.settleTask(
                      task,
                      traceId,
                      requestSeq,
                      'full_flow_retry_fallback_to_refetch',
                      (current) =>
                        Machine.flow('CorruptRetry', candidate(current), {
                          false: () => current,
                          true: () => {
                            const next = {
                              ...current,
                              status: EAppUpdateStatus.notify,
                              errorText: undefined,
                              updateError: undefined,
                              downloadedEvent: undefined,
                              readyAt: undefined,
                            };
                            intent = updateIntent(next);
                            return next;
                          },
                        }),
                    );
                    if (intent)
                      appEventBus.emit(
                        EAppEventBusNames.StartAutoDownloadUpdate,
                        { decision: 'jsBundlePackageRecovery', intent },
                      );
                    return false;
                  },
                },
              );
            },
          });
        },
      },
    );
  }
  private async retryTask(
    task: IPendingInstallTask,
    error: IUpdateErrorDTO,
    traceId: string,
    targetKey: string,
    interrupted: boolean,
    requestSeq?: number,
  ) {
    const nextRetryCount = task.retryCount + 1;
    const now = Date.now();
    const freeze = async () => {
      this.reportTaskTerminalFailure(task, error);
      await this.settleTask(
        task,
        traceId,
        requestSeq,
        'switch_retry_exhausted',
        (current) => current,
        TERMINAL_REASON_RETRY_EXHAUSTED,
      );
      return false;
    };
    return Machine.flow(
      'TaskBudget',
      { task: nextRetryCount >= MAX_TASK_RETRY, full: false },
      {
        FreezeTask: freeze,
        FreezeFull: freeze,
        Retry: () => {
          const delayMs = this.getRetryDelayMs(nextRetryCount);
          const nextRetryAt = now + delayMs;
          if (
            !replacePendingTask(
              task,
              {
                ...task,
                retryCount: nextRetryCount,
                status: EPendingInstallTaskStatus.pending,
                runningStartedAt: undefined,
                lastError: error.code,
                nextRetryAt,
              },
              true,
            )
          )
            return false;
          defaultLogger.app.appUpdate.pendingRetryScheduled(
            {
              traceId,
              requestSeq: requestSeq ?? null,
              taskId: task.taskId,
              revision: task.revision,
              action: task.action,
              retryCount: nextRetryCount,
              nextRetryAt,
              retryType: (() => {
                if (interrupted) return 'interrupted';
                if (task.action === PENDING_ACTION_INSTALL_APP)
                  return 'install';
                return 'switch';
              })(),
            },
            'warn',
          );
          return false;
        },
      },
    );
  }

  // Verification and package lookup yield to other writers. Never resurrect a
  // withdrawn revision or overwrite a successor with an old install receipt.
  private async withCurrentHandoff<R>(
    task: IPendingInstallTask,
    next: IPendingInstallTask | undefined,
    invoke: () => Promise<R>,
  ): Promise<R> {
    const control = await updateStore.get();
    const current = readTask();
    if (
      !current ||
      !this.isValidPendingInstallTask(current) ||
      current.taskId !== task.taskId ||
      current.revision !== task.revision ||
      current.runningStartedAt !== task.runningStartedAt ||
      current.status !== EPendingInstallTaskStatus.running ||
      current.type !== task.type ||
      getTargetKey(current) !== getTargetKey(task)
    ) {
      throw createUpdateError({
        code: EUpdateErrorCode.cancelled,
        step: 'install',
      });
    }
    const ignored = control.ignoredTargets?.[getTargetKey(task)];
    const now = Date.now();
    const cancel = (): never => {
      throw createUpdateError({
        code: EUpdateErrorCode.cancelled,
        step: 'install',
      });
    };
    const retire = this.consentRetirement(task, control);
    if (retire) {
      await retire();
      return cancel();
    }
    return Machine.flow(
      'CanHandOff',
      {
        conflict: this.targetConflict(control, task, undefined, true),
        expired: Math.min(current.expiresAt, task.expiresAt) <= now,
        quarantined:
          ignored?.reason === 'BOOT_FAILED' && ignored.expiresAt > now,
      },
      {
        false: () => {
          replacePendingTask(current, undefined, true);
          return cancel();
        },
        true: () => {
          if (!replacePendingTask(task, next, true)) return cancel();
          return invoke();
        },
      },
    );
  }

  // Probes can yield. Gate on the latest task, then compare again inside
  // withCurrentHandoff immediately before the native mutation.
  private async checkTaskGate<
    R extends
      | 'HandedOff'
      | 'ManualRequired'
      | 'Busy'
      | 'NotStarted'
      | 'Cancelled'
      | void,
  >(
    task: IPendingInstallTask,
    probe: () => Promise<(() => Promise<R>) | 'Busy' | 'Missing'>,
    busy: () => R,
    rollback?: {
      older: boolean;
      isRunningBuiltin: () => Promise<boolean>;
      clearBuiltin: () => Promise<void>;
      restoreBuiltin: () => Promise<void>;
    },
  ): Promise<R> {
    let apply: (() => Promise<R>) | undefined;
    let outcome: R | undefined;
    let failure: unknown;
    const retireTask = () => {
      const current = readTask();
      if (
        current &&
        sameTask({ ...task, expiresAt: current.expiresAt }, current)
      )
        replacePendingTask(current, undefined, true);
      failure = createUpdateError({
        code: EUpdateErrorCode.cancelled,
        step: 'install',
      });
      return null;
    };
    const result = await runSnapshotResult(
      PolicyState.Gate,
      PolicyEvent.InstallNow,
      {
        onCheckGate: async () => {
          try {
            const prepared = await probe();
            if (prepared === 'Busy') return PolicyEvent.Busy as const;
            if (typeof prepared === 'function') apply = prepared;
            const control = await updateStore.get();
            const current = readTask();
            const ignored = control.ignoredTargets?.[getTargetKey(task)];
            const now = Date.now();
            return PolicyEvent[
              Machine.rules.TaskGate({
                missing: prepared === 'Missing',
                expired:
                  Math.min(
                    task.expiresAt,
                    current?.expiresAt ?? task.expiresAt,
                  ) <= now,
                quarantined:
                  ignored?.reason === 'BOOT_FAILED' && ignored.expiresAt > now,
                conflict:
                  !current ||
                  current.taskId !== task.taskId ||
                  current.revision !== task.revision ||
                  current.status !== task.status ||
                  current.runningStartedAt !== task.runningStartedAt ||
                  this.targetConflict(control, task, undefined, true),
              })
            ];
          } catch (error) {
            failure = error;
            return PolicyEvent[
              Machine.rules.TaskProbeError({
                code: getUpdateError(error, 'install').code,
              })
            ];
          }
        },
        onQuarantine: async () => retireTask(),
        onExpireTask: async () => retireTask(),
        onRetire: async () => retireTask(),
        onRevalidateAndApply: async () => {
          try {
            if (!apply) {
              failure = createUpdateError({
                code: EUpdateErrorCode.unknown,
                step: 'install',
              });
              return PolicyEvent.Rejected as const;
            }
            const res = await apply();
            if (res === 'ManualRequired') {
              outcome = 'NotStarted' as R;
              return PolicyEvent.ManualRequired as const;
            }
            outcome = res;
            if (res === 'NotStarted') return PolicyEvent.NotStarted as const;
            if (res === 'Cancelled') return PolicyEvent.Cancelled as const;
            return PolicyEvent.HandedOff as const;
          } catch (error) {
            failure = error;
            return PolicyEvent[
              Machine.rules.ApplyError({
                code: getUpdateError(error, 'install').code,
              })
            ];
          }
        },
        onEnterManual: async () => {
          const current = readTask();
          if (
            current &&
            current.taskId === task.taskId &&
            current.revision === task.revision
          ) {
            replacePendingTask(current, undefined, true);
          }
          await updateStore.set((prev) =>
            prev.latestVersion === task.targetAppVersion &&
            getUpdateFileType(prev) === EUpdateFileType.appShell
              ? {
                  ...prev,
                  status: EAppUpdateStatus.manualInstall,
                  readyAt: undefined,
                  installSource: undefined,
                  currentUpdateAttemptId: undefined,
                }
              : prev,
          );
          return null;
        },
        // Only a negative existence probe permits the builtin fallback.
        // Losing a file during verification is a package recovery instead.
        onReadRollback: async () => {
          if (!rollback) {
            failure = createUpdateError({
              code: EUpdateErrorCode.packageMissing,
              step: 'verifyPackage',
            });
            return PolicyEvent.OtherTarget as const;
          }
          return PolicyEvent[
            Machine.rules.RollbackEvent({
              older: rollback.older,
              alreadyBuiltin:
                rollback.older && (await rollback.isRunningBuiltin()),
            })
          ];
        },
        onClearBuiltin: async () => {
          try {
            await rollback?.clearBuiltin();
            failure = new OneKeyLocalError('BUILTIN_ALREADY_ACTIVE');
          } catch (error) {
            failure = error;
          }
          return null;
        },
        onRestoreBuiltin: async () => {
          let resetting = false;
          try {
            await this.withCurrentHandoff(task, task, async () => {
              resetting = true;
              await BundleUpdate.resetToBuiltInBundle();
              resetting = false;
              await rollback?.restoreBuiltin();
            });
            failure = new OneKeyLocalError('BUILTIN_FALLBACK_RELAUNCH');
            return PolicyEvent.HandedOff as const;
          } catch (error) {
            failure = error;
            const { code } = getUpdateError(error, 'install');
            if (code === EUpdateErrorCode.cancelled && !resetting)
              return PolicyEvent.Withdrawn as const;
            if (code === EUpdateErrorCode.installFailed)
              return PolicyEvent.NotStarted as const;
            return PolicyEvent[Machine.rules.ApplyError({ code })];
          }
        },
      },
    );
    if (result.event === PolicyEvent.Busy) return busy();
    if (result.event === PolicyEvent.OtherTarget && failure === undefined) {
      throw createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      });
    }
    if (failure !== undefined) throw failure;
    return outcome as R;
  }

  private async executeBundleSwitchTask(
    task: Extract<
      IPendingInstallTask,
      { type: EPendingInstallTaskType.jsBundleSwitch }
    >,
    onRestartRequested: (isBuiltinFallback: boolean) => void,
    probe?: { exists: boolean } | { error: unknown },
  ) {
    const payload = task.payload;
    const { appVersion, bundleVersion, signature } = payload;
    const complete = () => {
      throw new OneKeyLocalError('BUILTIN_ALREADY_ACTIVE');
    };
    const checkpoint = { ...task, restartOnly: true };
    const restart = async () => {
      onRestartRequested(true);
      try {
        await BundleUpdate.restart();
      } catch (error) {
        throw createUpdateError({
          ...getUpdateError(error, 'install'),
          code: EUpdateErrorCode.installFailed,
        });
      }
      replacePendingTask(checkpoint, undefined, true);
    };
    const relaunch = (): never => {
      throw new OneKeyLocalError('BUILTIN_FALLBACK_RELAUNCH');
    };
    const restartOnly = async () => {
      let failure: unknown;
      const result = await runSnapshotResult(
        PolicyState.Restart,
        PolicyEvent.InstallNow,
        {
          onRestartOnly: async () => {
            try {
              await this.withCurrentHandoff(task, checkpoint, restart);
              return PolicyEvent.HandedOff as const;
            } catch (error) {
              failure = error;
              return getUpdateError(error, 'install').code ===
                EUpdateErrorCode.cancelled
                ? (PolicyEvent.Withdrawn as const)
                : (PolicyEvent.RestartFailed as const);
            }
          },
        },
      );
      if (result.event === PolicyEvent.HandedOff) return relaunch();
      throw failure;
    };
    const current = Number(platformEnv.bundleVersion || '0');
    const target = Number(bundleVersion || '0');
    const older =
      Number.isFinite(current) && Number.isFinite(target) && target < current;
    const rollback = {
      older,
      isRunningBuiltin: () => this.isRunningBuiltinBundle(),
      clearBuiltin: () =>
        this.withCurrentHandoff(task, task, async () => {
          await BundleUpdate.resetToBuiltInBundle();
          replacePendingTask(task, undefined, true);
        }),
      restoreBuiltin: () => this.withCurrentHandoff(task, checkpoint, restart),
    };
    const apply = async () => {
      if (probe && 'error' in probe) throw probe.error;
      const bundleExists =
        probe?.exists ??
        (await BundleUpdate.isBundleExists(appVersion, bundleVersion));
      if (!bundleExists) return 'Missing' as const;
      if (!signature || signature === PLACEHOLDER_SIGNATURE) {
        const skipAllowed = await this.isUnsignedBundleAllowed();
        if (!skipAllowed) {
          throw createUpdateError({
            code: EUpdateErrorCode.integrityFailed,
            step: 'verifyPackage',
          });
        }
      }

      try {
        await BundleUpdate.verifyExtractedBundle(
          appVersion,
          bundleVersion,
          signature,
        );
      } catch (error) {
        throw createUpdateError(getUpdateError(error, 'verifyPackage'));
      }

      // NOTE: switchBundle no longer has its own version-downgrade guard.
      // Version-downgrade (rollback) is intentionally allowed ONLY through
      // this pending-task engine path.  UI-driven paths (installPackage /
      // manualInstallPackage) cannot trigger rollback because
      // isNeedUpdate.shouldUpdate excludes jsBundleRollback.

      // Persist the activation receipt before switchBundle can terminate this runtime.
      return () =>
        this.withCurrentHandoff(
          task,
          {
            ...task,
            status: EPendingInstallTaskStatus.appliedWaitingVerify,
            lastError: undefined,
          },
          async () => {
            onRestartRequested(false);
            try {
              await BundleUpdate.switchBundle({
                appVersion,
                bundleVersion,
                signature,
              });
            } catch (error) {
              throw createUpdateError(getUpdateError(error, 'install'));
            }
          },
        );
    };
    return Machine.flow(
      'RestartCheckpoint',
      {
        retry: !!task.restartOnly,
        builtin: !!task.restartOnly && (await this.isRunningBuiltinBundle()),
      },
      {
        Apply: () => this.checkTaskGate(task, apply, () => undefined, rollback),
        Complete: () =>
          this.withCurrentHandoff(task, undefined, async () => complete()),
        RestartOnly: restartOnly,
      },
    );
  }

  private async executeAppShellInstallTask(
    task: Extract<
      IPendingInstallTask,
      { type: EPendingInstallTaskType.appInstall }
    >,
  ) {
    const install = async () => {
      const payload = task.payload;
      if (payload.channel !== 'direct') {
        throw createUpdateError({
          code: EUpdateErrorCode.incompatible,
          step: 'install',
        });
      }
      const appInfo = await updateStore.get();
      const downloadUrl = getMatchingInstallerUrl(appInfo, payload);
      if (!downloadUrl) {
        throw createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'install',
        });
      }
      const availability = await AppUpdate.checkPackageAvailability(appInfo);
      if (availability.status === EAppUpdatePackageAvailabilityStatus.missing) {
        throw createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'install',
        });
      }
      if (
        availability.status === EAppUpdatePackageAvailabilityStatus.notPrepared
      ) {
        throw createUpdateError({
          code: EUpdateErrorCode.packageMissing,
          step: 'install',
        });
      }
      if (
        availability.status === EAppUpdatePackageAvailabilityStatus.unavailable
      ) {
        throw createUpdateError({
          code: EUpdateErrorCode.storageError,
          step: 'install',
        });
      }
      return async () => {
        const recordStartupSource =
          platformEnv.isDesktop &&
          payload.updateStrategy !== EUpdateStrategy.force &&
          getUpdateFileType(appInfo) === EUpdateFileType.appShell;
        if (recordStartupSource) {
          await updateStore.set((prev) =>
            prev.latestVersion === payload.latestVersion &&
            prev.downloadUrl === appInfo.downloadUrl
              ? { ...prev, installSource: 'startup' }
              : prev,
          );
        }
        const restoreStartupSource = async () => {
          if (!recordStartupSource) return;
          await updateStore.set((prev) =>
            prev.latestVersion === payload.latestVersion &&
            prev.downloadUrl === appInfo.downloadUrl &&
            prev.installSource === 'startup'
              ? { ...prev, installSource: appInfo.installSource ?? 'quit' }
              : prev,
          );
        };
        try {
          const started = await this.withCurrentHandoff(
            task,
            {
              ...task,
              status: EPendingInstallTaskStatus.appliedWaitingVerify,
              lastError: undefined,
            },
            () =>
              AppUpdate.installPackage({
                ...appInfo,
                installSource:
                  payload.updateStrategy === EUpdateStrategy.force
                    ? undefined
                    : 'startup',
                latestVersion: payload.latestVersion,
                updateStrategy: payload.updateStrategy,
                storeUrl: payload.storeUrl || appInfo.storeUrl,
                downloadUrl: payload.downloadUrl || appInfo.downloadUrl,
                fileSize: payload.fileSize ?? appInfo.fileSize,
                downloadedEvent: {
                  ...appInfo.downloadedEvent,
                  downloadUrl,
                },
              }),
          );
          await Machine.flow(
            'HandoffStarted',
            { started: started === true },
            { false: restoreStartupSource, true: () => undefined },
          );
          return Machine.flow(
            'HandoffOutcome',
            {
              started: started === true,
              manual: started === 'ManualRequired',
            },
            {
              HandedOff: () => 'HandedOff' as const,
              ManualRequired: () => 'ManualRequired' as const,
              NotStarted: () => 'NotStarted' as const,
            },
          );
        } catch (error) {
          await restoreStartupSource();
          if (
            getUpdateError(error, 'install').code === EUpdateErrorCode.cancelled
          ) {
            return 'Cancelled' as const;
          }
          throw error;
        }
      };
    };
    const gateOutcome = await this.checkTaskGate<
      'HandedOff' | 'ManualRequired' | 'Busy' | 'NotStarted' | 'Cancelled'
    >(
      task,
      async () =>
        Machine.flow(
          'RestartGate',
          {
            source: 'Startup',
            desktop: !!platformEnv.isDesktop,
            forced: task.payload.updateStrategy === EUpdateStrategy.force,
          },
          {
            Allow: install,
            Probe: async () => {
              const allowed = await (
                this.backgroundApi?.serviceAppUpdate as
                  | { canRestartForUpdate?: () => Promise<boolean> }
                  | undefined
              )?.canRestartForUpdate?.();
              return Machine.flow(
                'RestartProbe',
                { allowed: !!allowed },
                { Busy: () => 'Busy' as const, Proceed: install },
              );
            },
          },
        ),
      () => 'Busy',
    );
    return gateOutcome === 'ManualRequired' ? 'NotStarted' : gateOutcome;
  }

  private async executePendingInstallTask(
    task: IPendingInstallTask,
    onRestartRequested: (isBuiltinFallback: boolean) => void,
    probe?: { exists: boolean } | { error: unknown },
  ) {
    if (task.type === EPendingInstallTaskType.jsBundleSwitch) {
      await this.executeBundleSwitchTask(task, onRestartRequested, probe);
      return 'HandedOff' as const;
    }
    if (task.type === EPendingInstallTaskType.appInstall) {
      return this.executeAppShellInstallTask(task);
    }
    const unknownType =
      (task as unknown as { type?: string })?.type || 'unknown';
    throw new OneKeyLocalError(`Unknown pending task type: ${unknownType}`);
  }

  private async runPostPendingRefresh({
    traceId,
    requestSeq,
    task,
  }: {
    traceId: string;
    requestSeq: number | null;
    task?: Partial<IPendingInstallTask> | null;
  }) {
    const startedAt = Date.now();
    defaultLogger.app.appUpdate.pendingPostProcessRefreshStart({
      traceId,
      requestSeq,
      ...this.buildTaskLogFields(task),
    });
    try {
      await this.refreshUpdateStatus();
      defaultLogger.app.appUpdate.pendingPostProcessRefreshResult({
        traceId,
        requestSeq,
        result: 'success',
        durationMs: Date.now() - startedAt,
        ...this.buildTaskLogFields(task),
      });
    } catch (error) {
      const updateError = getUpdateError(error, 'install');
      defaultLogger.app.appUpdate.pendingPostProcessRefreshResult(
        {
          traceId,
          requestSeq,
          result: 'fail',
          durationMs: Date.now() - startedAt,
          errorCode: updateError.code,
          errorStep: updateError.step,
          httpStatus: updateError.httpStatus,
          ...this.buildTaskLogFields(task),
        },
        'warn',
      );
    }
  }

  // Refresh can inspect either handoff without starting an installer or fetching recursively.
  @backgroundMethod()
  public async inspectActivation(expected: IPendingInstallTask) {
    if (this.isProcessingPendingTask) return;
    let release!: () => void;
    this.inspection = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.isProcessingPendingTask = true;
    this.pendingTaskLockAcquiredAt = Date.now();
    try {
      const current = readTask();
      if (!this.isValidPendingInstallTask(current)) return;
      await Machine.flow(
        'TaskScope',
        {
          inspect: true,
          same: sameTask(current, expected),
          running: current.status === EPendingInstallTaskStatus.running,
          applied: Machine.rules.InspectHandoff({
            applied:
              current.status === EPendingInstallTaskStatus.appliedWaitingVerify,
            shell: current.type === EPendingInstallTaskType.appInstall,
            aligned: this.isTaskTargetAligned(current),
            expired: current.expiresAt <= Date.now(),
            grace:
              Date.now() - (current.runningStartedAt ?? current.createdAt) <
              APPLIED_APP_INSTALL_GRACE_MS,
          }),
        },
        {
          Startup: () => undefined,
          Discard: () => undefined,
          Inspect: () => this.processTaskClock(current, generateUUID()),
        },
      );
    } finally {
      this.isProcessingPendingTask = false;
      this.pendingTaskLockAcquiredAt = 0;
      this.inspection = undefined;
      release();
    }
  }

  private async readTaskClock(task: IPendingInstallTask) {
    const now = Date.now();
    const aligned =
      this.isTaskTargetAligned(task) ||
      (task.status !== EPendingInstallTaskStatus.pending &&
        !!task.restartOnly &&
        (await this.isRunningBuiltinBundle()));
    const runningDuration = now - (task.runningStartedAt || task.createdAt);
    const applied =
      task.status === EPendingInstallTaskStatus.appliedWaitingVerify;

    const clock = {
      phase: task.status,
      expired: task.expiresAt <= now,
      aligned,
      shell: task.type === EPendingInstallTaskType.appInstall,
      grace:
        now - (task.runningStartedAt ?? task.createdAt) <
        APPLIED_APP_INSTALL_GRACE_MS,
      stale: runningDuration > RUNNING_TASK_STALE_MS,
    };
    return { clock, runningDuration, applied };
  }

  private async processTaskClock(task: IPendingInstallTask, traceId: string) {
    const requestSeq = null;
    const { clock, applied } = await this.readTaskClock(task);
    const { aligned } = clock;
    const report = () => {
      if (applied) {
        defaultLogger.app.appUpdate.pendingVerifyAfterRestart(
          {
            traceId,
            requestSeq,
            aligned,
            currentAppVersion: platformEnv.version || '',
            currentBundleVersion: String(platformEnv.bundleVersion || ''),
            ...this.buildTaskLogFields(task),
          },
          aligned ? 'info' : 'error',
        );
      }
    };
    const clear = async (clearReason: string) => {
      this.clearPendingTaskWithLog({
        traceId,
        task,
        clearReason,
        level: 'warn',
      });
    };
    const fail = async (interrupted: boolean) => {
      report();
      await this.markTaskFailed(
        task,
        {
          code: interrupted
            ? EUpdateErrorCode.unknown
            : EUpdateErrorCode.incompatible,
          step: 'install',
        },
        traceId,
        undefined,
        interrupted,
      );
    };
    const acknowledge = async () => {
      report();
      if (
        this.clearPendingTaskWithLog({
          traceId,
          task,
          clearReason: applied
            ? 'applied_task_verified_success'
            : 'running_task_target_aligned',
        })
      )
        await this.resetTargetControlState(getTargetKey(task));
    };
    await runFromSnapshot(PolicyState.Confirm, PolicyEvent.Refresh, {
      onInspectActivation: async () =>
        PolicyEvent[
          Machine.rules.ActivationResult({
            same: pendingTaskMatches(task),
            clock: Machine.rules.TaskClock(clock),
          })
        ],
      onAcknowledge: async () => {
        await acknowledge();
        return null;
      },
      onExpireTask: async () => {
        await clear('task_expired');
        return null;
      },
      onRejectMismatch: async () => {
        await fail(false);
        return null;
      },
      onRetryInterrupted: async () => {
        await fail(true);
        return null;
      },
    });
  }

  public async processPendingInstallTask() {
    // Inspection has no startup completion event. Wait for it and re-read
    // the durable task before recording this launch as handled.
    while (this.inspection) await this.inspection;
    const traceId = generateUUID();
    const requestSeq = null;
    const processStartedAt = Date.now();
    let currentStep = 'init';
    const markStep = (step: string, extra?: Record<string, unknown>) => {
      currentStep = step;
      this.logPendingTaskTrace({
        traceId,
        requestSeq,
        processStartedAt,
        step,
        extra,
      });
    };

    markStep('process:start');
    let started = false;
    let acknowledged = false;
    let cancelled = false;
    let terminal = false;
    let restarting = false;
    let processedTaskSnapshot: Partial<IPendingInstallTask> | null = null;
    const lockNow = Date.now();
    if (this.isProcessingPendingTask) {
      const lockHeldMs = lockNow - this.pendingTaskLockAcquiredAt;
      if (lockHeldMs > PROCESS_LOCK_TIMEOUT_MS) {
        defaultLogger.app.appUpdate.pendingTaskLockState(
          {
            traceId,
            requestSeq,
            lockState: 'timeout',
            lockHeldMs,
            lockTimeoutMs: PROCESS_LOCK_TIMEOUT_MS,
          },
          'warn',
        );
        this.isProcessingPendingTask = false;
        this.pendingTaskLockAcquiredAt = 0;
      } else {
        defaultLogger.app.appUpdate.pendingTaskLockState({
          traceId,
          requestSeq,
          lockState: 'reentrant',
          lockHeldMs,
          lockTimeoutMs: PROCESS_LOCK_TIMEOUT_MS,
        });
        return;
      }
    }

    this.isProcessingPendingTask = true;
    const processHeartbeat = setInterval(() => {
      this.logPendingTaskTrace({
        traceId,
        requestSeq,
        processStartedAt,
        step: 'heartbeat',
        extra: { currentStep },
      });
    }, 5000);

    this.pendingTaskLockAcquiredAt = Date.now();
    defaultLogger.app.appUpdate.pendingTaskLockState({
      traceId,
      requestSeq,
      lockState: 'acquired',
      lockTimeoutMs: PROCESS_LOCK_TIMEOUT_MS,
    });
    markStep('lock:acquired');

    try {
      let task!: IPendingInstallTask;
      let clock!: Awaited<
        ReturnType<ServicePendingInstallTask['readTaskClock']>
      >;
      let probe: { exists: boolean } | { error: unknown } | undefined;
      let processStartAt: number | undefined;

      const launch = async (startupProcessStartAt?: number) => {
        const runningTask: IPendingInstallTask = {
          ...task,
          status: EPendingInstallTaskStatus.running,
          runningStartedAt: Date.now(),
          ...(startupProcessStartAt ? { startupProcessStartAt } : undefined),
        };
        if (!replacePendingTask(task, runningTask))
          return PolicyEvent.Superseded as const;
        const startedAt = Date.now();
        defaultLogger.app.appUpdate.pendingSwitchStart({
          traceId,
          requestSeq,
          fromStatus: task.status,
          ...this.buildTaskLogFields(runningTask),
        });

        try {
          const installStarted = await this.executePendingInstallTask(
            runningTask,
            (isBuiltinFallback) => {
              // A successful restart destroys this runtime before the await returns.
              defaultLogger.app.appUpdate.pendingSwitchResult({
                traceId,
                requestSeq,
                result: isBuiltinFallback
                  ? 'builtin_fallback_restart_requested'
                  : 'restart_requested',
                durationMs: Date.now() - startedAt,
                ...this.buildTaskLogFields(runningTask),
              });
            },
            probe,
          );
          const defer = () => {
            const currentTask = readTask();
            if (
              currentTask?.taskId !== runningTask.taskId ||
              currentTask.revision !== runningTask.revision ||
              currentTask.runningStartedAt !== runningTask.runningStartedAt
            )
              return;
            if (
              !replacePendingTask(
                currentTask,
                {
                  ...runningTask,
                  status: EPendingInstallTaskStatus.pending,
                  runningStartedAt: undefined,
                  lastError: undefined,
                },
                true,
              )
            )
              return;
            defaultLogger.app.appUpdate.pendingSwitchResult({
              traceId,
              requestSeq,
              result: 'cancelled',
              durationMs: Date.now() - startedAt,
              ...this.buildTaskLogFields(runningTask),
            });
          };
          Machine.flow(
            'HandoffResult',
            { result: installStarted },
            {
              Busy: defer,
              Defer: defer,
              Confirm: () => {
                restarting = true;
                if (
                  runningTask.type === EPendingInstallTaskType.jsBundleSwitch
                ) {
                  return true;
                }
                // Both installers persist the intent before handing off. The old
                // revision may no longer own the task when the installer returns.
                const durationMs = Date.now() - startedAt;
                defaultLogger.app.appUpdate.pendingSwitchResult({
                  traceId,
                  requestSeq,
                  result: 'success',
                  durationMs,
                  ...this.buildTaskLogFields(runningTask),
                });
                return true;
              },
            },
          );
          return PolicyEvent[installStarted];
        } catch (error) {
          const durationMs = Date.now() - startedAt;
          const message = error instanceof Error ? error.message : '';
          const updateError = getUpdateError(error, 'install');
          return await Machine.flow(
            'HandoffError',
            {
              cancelled: updateError.code === EUpdateErrorCode.cancelled,
              builtin: message === 'BUILTIN_ALREADY_ACTIVE',
              relaunched: message === 'BUILTIN_FALLBACK_RELAUNCH',
            },
            {
              Cancel: () => {
                // A cancelled reset did not change the active bundle. Release
                // only the running claim, never an applied or successor receipt.
                replacePendingTask(runningTask, task, true);
                cancelled = true;
                return PolicyEvent.Cancelled as const;
              },
              Restart: () => {
                restarting = true;
                return PolicyEvent.HandedOff as const;
              },
              Complete: () => {
                defaultLogger.app.appUpdate.pendingSwitchResult({
                  traceId,
                  requestSeq,
                  result: 'builtin_already_active',
                  durationMs,
                  ...this.buildTaskLogFields(runningTask),
                });
                return PolicyEvent.Aligned as const;
              },
              Fail: async () => {
                defaultLogger.app.appUpdate.pendingSwitchResult(
                  {
                    traceId,
                    requestSeq,
                    result: 'fail',
                    durationMs,
                    errorCode: updateError.code,
                    errorStep: updateError.step,
                    httpStatus: updateError.httpStatus,
                    ...this.buildTaskLogFields(runningTask),
                  },
                  'error',
                );
                terminal = await this.markTaskFailed(
                  runningTask,
                  updateError,
                  traceId,
                  undefined,
                  runningTask.type === EPendingInstallTaskType.jsBundleSwitch &&
                    updateError.code === EUpdateErrorCode.installFailed,
                );
                const next = readTask();
                return PolicyEvent[
                  Machine.rules.TaskExit({
                    same:
                      !next ||
                      (next.taskId === runningTask.taskId &&
                        next.revision === runningTask.revision),
                    retry:
                      next?.status === EPendingInstallTaskStatus.pending &&
                      !!next.nextRetryAt,
                  })
                ];
              },
            },
          );
        }
      };
      let retireConsent: (() => Promise<void>) | undefined;
      let invalidRawTask: IPendingInstallTask | undefined;
      let legacyAppInfo: IAppUpdateInfo | undefined;
      let legacyMigrated = false;
      let controlCleaned = false;
      const ensureControlCleaned = async () => {
        if (controlCleaned) return;
        controlCleaned = true;
        markStep('cleanupUpdateControlState:await:start');
        await this.applyControlStateCleanup({
          traceId,
          requestSeq,
          processStartedAt,
          failedOta: this.inspectFailedOtaBundle(),
        });
        markStep('cleanupUpdateControlState:await:done');
      };
      const reportAppliedVerify = () => {
        if (clock?.applied) {
          defaultLogger.app.appUpdate.pendingVerifyAfterRestart(
            {
              traceId,
              requestSeq,
              aligned: clock.clock.aligned,
              currentAppVersion: platformEnv.version || '',
              currentBundleVersion: String(platformEnv.bundleVersion || ''),
              ...this.buildTaskLogFields(task),
            },
            clock.clock.aligned ? 'info' : 'error',
          );
        }
      };

      const readStartup = async () => {
        const failedOta = this.inspectFailedOtaBundle();
        markStep('getPendingInstallTask:await:start');
        const rawTask = await getPendingInstallTask();
        markStep('getPendingInstallTask:await:done', {
          hasTask: !!rawTask,
          taskStatus:
            rawTask && typeof rawTask === 'object' && 'status' in rawTask
              ? ((rawTask as { status?: unknown }).status ?? null)
              : null,
        });
        const isCrashedBundleTask =
          !!failedOta &&
          !!rawTask &&
          this.isValidTaskBase(rawTask) &&
          rawTask.type === EPendingInstallTaskType.jsBundleSwitch &&
          rawTask.targetAppVersion === failedOta.appVersion &&
          rawTask.targetBundleVersion === failedOta.bundleVersion;
        if (isCrashedBundleTask) {
          started = true;
          processedTaskSnapshot = rawTask;
          return PolicyEvent.BootFailed as const;
        }
        if (!rawTask) {
          const noTask = () => {
            defaultLogger.app.appUpdate.pendingTaskValidation({
              traceId,
              requestSeq,
              isValid: false,
              invalidReason: 'no_task',
              ...this.buildTaskLogFields(null),
            });
            return failedOta
              ? (PolicyEvent.BootFailed as const)
              : (PolicyEvent.NoTask as const);
          };
          if (platformEnv.isDesktop) {
            const appInfo = await updateStore.get();
            return Machine.flow(
              'LegacyQueue',
              {
                desktop: !!platformEnv.isDesktop,
                store: !!platformEnv.isDesktopStore || !!appInfo.storeUrl,
                manual: appInfo.updateStrategy === EUpdateStrategy.manual,
                ready: appInfo.status === EAppUpdateStatus.ready,
                shell: getUpdateFileType(appInfo) === EUpdateFileType.appShell,
                validWindow:
                  typeof appInfo.readyAt === 'number' &&
                  Number.isFinite(appInfo.readyAt) &&
                  appInfo.readyAt > 0 &&
                  appInfo.readyAt <= Date.now() &&
                  appInfo.readyAt + PENDING_INSTALL_TASK_TTL_MS > Date.now(),
              },
              {
                false: noTask,
                true: () => {
                  // Older clients could persist ready without a pending task.
                  // Defer migration mutation to onMigrateLegacy.
                  legacyAppInfo = appInfo;
                  return PolicyEvent.LegacyReady as const;
                },
              },
            );
          }
          return noTask();
        }
        started = true;
        processedTaskSnapshot = rawTask as Partial<IPendingInstallTask>;

        if (!this.isValidPendingInstallTask(rawTask)) {
          defaultLogger.app.appUpdate.pendingTaskUnknownTypeDropped(
            {
              traceId,
              requestSeq,
              taskType: (rawTask as { type?: string })?.type || 'unknown',
            },
            'warn',
          );
          defaultLogger.app.appUpdate.pendingTaskValidation(
            {
              traceId,
              requestSeq,
              isValid: false,
              invalidReason: 'invalid_task_payload',
              ...this.buildTaskLogFields(
                rawTask as Partial<IPendingInstallTask>,
              ),
            },
            'warn',
          );
          invalidRawTask = rawTask as IPendingInstallTask;
          return PolicyEvent.InvalidTask as const;
        }

        task = rawTask;
        const now = Date.now();
        defaultLogger.app.appUpdate.pendingTaskValidation({
          traceId,
          requestSeq,
          isValid: true,
          invalidReason: null,
          ...this.buildTaskLogFields(task),
        });

        clock = await this.readTaskClock(task);
        if (
          task.status === EPendingInstallTaskStatus.pending &&
          !clock.clock.aligned
        ) {
          retireConsent = this.consentRetirement(task, await updateStore.get());
          if (retireConsent) return PolicyEvent.Withdrawn as const;
        }
        const pending = async () => {
          const currentAppVersion = platformEnv.version || '';
          const currentBundleVersion = String(platformEnv.bundleVersion || '');
          const { nativeAppVersion, nativeBuildNumber, unavailable } =
            await readNativeBuildIdentity();
          if (unavailable) {
            return PolicyEvent.NotDue as const;
          }
          const targetMatch = this.isTaskTargetAligned(task);
          const scheduledAppVersionMatch =
            task.scheduledEnvAppVersion === currentAppVersion;
          const scheduledBundleVersionMatch =
            task.scheduledEnvBundleVersion === currentBundleVersion;
          // Compare against native values to detect same-version native rebuilds
          // (e.g. hotfix that keeps appVersion but bumps buildNumber).
          const nativeAppVersionMatch =
            !nativeAppVersion ||
            task.scheduledEnvAppVersion === nativeAppVersion;
          const nativeBuildNumberMatch =
            !task.scheduledEnvBuildNumber ||
            !nativeBuildNumber ||
            task.scheduledEnvBuildNumber === nativeBuildNumber;
          const scheduledMatch =
            scheduledAppVersionMatch &&
            scheduledBundleVersionMatch &&
            nativeAppVersionMatch &&
            nativeBuildNumberMatch;
          let envMatch: 'target' | 'scheduled' | 'mismatch' = 'mismatch';
          if (targetMatch) {
            envMatch = 'target';
          } else if (scheduledMatch) {
            envMatch = 'scheduled';
          }

          defaultLogger.app.appUpdate.pendingTaskEnvCheck({
            traceId,
            requestSeq,
            envMatch,
            currentAppVersion,
            currentBundleVersion,
            nativeAppVersion: nativeAppVersion || null,
            nativeBuildNumber: nativeBuildNumber || null,
            scheduledEnvAppVersion: task.scheduledEnvAppVersion,
            scheduledEnvBundleVersion: task.scheduledEnvBundleVersion,
            scheduledEnvBuildNumber: task.scheduledEnvBuildNumber || null,
            ...this.buildTaskLogFields(task),
          });

          const facts = {
            aligned: targetMatch,
            sameBuild: scheduledMatch,
            retryDue: !task.nextRetryAt || task.nextRetryAt <= now,
          };
          const inspect = async () => {
            if (
              task.type === EPendingInstallTaskType.jsBundleSwitch &&
              !task.restartOnly
            ) {
              try {
                probe = {
                  exists: await BundleUpdate.isBundleExists(
                    task.payload.appVersion,
                    task.payload.bundleVersion,
                  ),
                };
                if (!probe.exists) return PolicyEvent.Missing as const;
              } catch (error) {
                // Charge failed probes through the normal task budget after claiming this revision.
                probe = { error };
              }
            }
            return PolicyEvent.PendingValid as const;
          };
          return Machine.flow('PendingEvent', facts, {
            Aligned: async () => PolicyEvent.Aligned as const,
            BuildChanged: async () => PolicyEvent.BuildChanged as const,
            NotDue: async () => PolicyEvent.NotDue as const,
            PendingValid: async () =>
              Machine.flow(
                'ManualLaunch',
                {
                  desktop: !!platformEnv.isDesktop,
                  shell: task.type === EPendingInstallTaskType.appInstall,
                  manual:
                    'updateStrategy' in task.payload &&
                    task.payload.updateStrategy === EUpdateStrategy.manual,
                },
                {
                  false: inspect,
                  true: async () => {
                    const start = globalThis.desktopApi?.processStartAt;
                    const info = await updateStore.get();
                    return Machine.flow(
                      'ProcessAdmission',
                      {
                        valid: !!start && Number.isFinite(start) && start > 0,
                        fresh:
                          !!info.readyAt && !!start && info.readyAt >= start,
                        attempted: task.startupProcessStartAt === start,
                      },
                      {
                        false: async () => PolicyEvent.AlreadyTried as const,
                        true: () => {
                          processStartAt = start;
                          return inspect();
                        },
                      },
                    );
                  },
                },
              ),
          });
        };
        return Machine.flow(
          'StartupClock',
          { clock: Machine.rules.TaskClock(clock.clock) },
          {
            PendingValid: pending,
            Aligned: async () => PolicyEvent.Aligned as const,
            Expired: async () => PolicyEvent.Expired as const,
            PreApplied: async () => PolicyEvent.PreApplied as const,
            Running: async () => {
              defaultLogger.app.appUpdate.pendingTaskLockState({
                traceId,
                requestSeq,
                lockState: 'reentrant',
                runningDuration: clock.runningDuration,
                runningStaleMs: RUNNING_TASK_STALE_MS,
                ...this.buildTaskLogFields(task),
              });
              return PolicyEvent.Running as const;
            },
            StaleRunning: async () => PolicyEvent.StaleRunning as const,
          },
        );
      };

      const seed =
        readTask()?.status === EPendingInstallTaskStatus.pending
          ? PolicyState.Pending
          : PolicyState.Cold;
      await runFromSnapshot(seed, PolicyEvent.Startup, {
        onReadStartup: readStartup,
        onQuarantine: async () => {
          await ensureControlCleaned();
          return null;
        },
        onMigrateLegacy: async () => {
          // A prior OTA failure quarantines only that bundle. A verified
          // desktop installer still owns its original startup window.
          await ensureControlCleaned();
          if (!legacyAppInfo) return PolicyEvent.Rejected as const;
          await this.syncPendingInstallTaskWithReleaseInfo({
            releaseInfo: {
              version: legacyAppInfo.latestVersion,
              jsBundleVersion: legacyAppInfo.jsBundleVersion,
              updateStrategy: legacyAppInfo.updateStrategy,
              downloadUrl: legacyAppInfo.downloadUrl,
            },
            appInfo: legacyAppInfo,
            requestSeq: await this.nextRequestSeq(),
            traceId,
            stage: 'ready_to_install',
          });
          const migrated = await getPendingInstallTask();
          if (!migrated || !this.isValidPendingInstallTask(migrated)) {
            return PolicyEvent.Rejected as const;
          }
          started = true;
          processedTaskSnapshot = migrated;
          task = migrated;
          legacyMigrated = true;
          defaultLogger.app.appUpdate.pendingTaskValidation({
            traceId,
            requestSeq,
            isValid: true,
            invalidReason: null,
            ...this.buildTaskLogFields(task),
          });
          clock = await this.readTaskClock(task);
          return PolicyEvent.Migrated as const;
        },
        onInspectActivation: async () => {
          await ensureControlCleaned();
          const outcome = Machine.rules.ActivationResult({
            same: pendingTaskMatches(task),
            clock: Machine.rules.TaskClock(clock.clock),
          });
          Machine.act(outcome, {
            HandedOff: () => {
              defaultLogger.app.appUpdate.pendingTaskValidation({
                traceId,
                requestSeq,
                isValid: true,
                invalidReason: 'applied_verify_grace_period',
                ...this.buildTaskLogFields(task),
              });
            },
            Active: () => undefined,
            GraceExpired: () => undefined,
            Mismatch: () => undefined,
            ReceiptExpired: () => undefined,
            Superseded: () => undefined,
          });
          return PolicyEvent[outcome];
        },
        onAcknowledge: async () => {
          await ensureControlCleaned();
          acknowledged = true;
          reportAppliedVerify();
          let clearReason = 'running_task_target_aligned';
          if (task.status === EPendingInstallTaskStatus.pending) {
            clearReason = 'target_already_aligned';
          } else if (clock?.applied) {
            clearReason = 'applied_task_verified_success';
          }
          if (
            this.clearPendingTaskWithLog({
              traceId,
              task,
              clearReason,
            })
          )
            await this.resetTargetControlState(getTargetKey(task));
          return null;
        },
        onRetryInterrupted: async () => {
          await ensureControlCleaned();
          reportAppliedVerify();
          await this.markTaskFailed(
            task,
            { code: EUpdateErrorCode.unknown, step: 'install' },
            traceId,
            undefined,
            true,
          );
          return null;
        },
        onRejectMismatch: async () => {
          await ensureControlCleaned();
          reportAppliedVerify();
          await this.markTaskFailed(
            task,
            { code: EUpdateErrorCode.incompatible, step: 'install' },
            traceId,
            undefined,
            false,
          );
          return null;
        },
        onExpireTask: async () => {
          await ensureControlCleaned();
          this.clearPendingTaskWithLog({
            traceId,
            task,
            clearReason: clock?.clock.expired
              ? 'task_expired'
              : 'task_already_failed_self_heal',
            level: 'warn',
          });
          return null;
        },
        onRetire: async () => {
          await ensureControlCleaned();
          if (retireConsent) {
            cancelled = true;
            await retireConsent();
            return null;
          }
          this.clearPendingTaskWithLog({
            traceId,
            task: invalidRawTask ?? task,
            clearReason: invalidRawTask
              ? 'invalid_task_payload'
              : 'scheduled_env_mismatch',
            level: 'warn',
          });
          return null;
        },
        onLogBackoff: async () => {
          await ensureControlCleaned();
          defaultLogger.app.appUpdate.pendingTaskValidation({
            traceId,
            requestSeq,
            isValid: true,
            invalidReason: 'retry_backoff_not_elapsed',
            ...this.buildTaskLogFields(task),
          });
          return null;
        },
        onApplyPending: async () => {
          await ensureControlCleaned();
          if (legacyMigrated) {
            const start = globalThis.desktopApi?.processStartAt;
            const info = await updateStore.get();
            const admitted = Machine.flow(
              'ProcessAdmission',
              {
                valid: !!start && Number.isFinite(start) && start > 0,
                fresh: !!info.readyAt && !!start && info.readyAt >= start,
                attempted: task.startupProcessStartAt === start,
              },
              {
                false: () => false,
                true: () => {
                  processStartAt = start;
                  return true;
                },
              },
            );
            if (!admitted) return PolicyEvent.AlreadyTried as const;
          }
          // Claim this exact revision before Gate rechecks whether a rollback is allowed.
          return launch(processStartAt);
        },
      });
      await ensureControlCleaned();
      return restarting || undefined;
    } finally {
      await Machine.flow(
        'AfterTask',
        { started, cancelled, terminal, acknowledged },
        {
          false: () => undefined,
          true: async () => {
            markStep('runPostPendingRefresh:await:start');
            await this.runPostPendingRefresh({
              traceId,
              requestSeq,
              task: processedTaskSnapshot,
            });
            markStep('runPostPendingRefresh:await:done');
          },
        },
      );
      this.isProcessingPendingTask = false;
      this.pendingTaskLockAcquiredAt = 0;
      markStep('lock:released:beforeEmit');
      defaultLogger.app.appUpdate.pendingTaskLockState({
        traceId,
        requestSeq,
        lockState: 'released',
        lockTimeoutMs: PROCESS_LOCK_TIMEOUT_MS,
      });
      Machine.flow(
        'TaskFinished',
        { restarting },
        {
          false: () => undefined,
          true: () => {
            appEventBus.emit(
              EAppEventBusNames.PendingInstallTaskProcessFinished,
              undefined,
            );
            markStep('processFinishedEvent:emitted');
          },
        },
      );
      clearInterval(processHeartbeat);
      markStep('process:done');
    }
  }
}

export { ServicePendingInstallTask };
export default ServicePendingInstallTask;
