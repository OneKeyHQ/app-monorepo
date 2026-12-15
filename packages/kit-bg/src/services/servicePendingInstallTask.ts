import type {
  IAppUpdateInstallTaskPayload,
  IIgnoredUpdateTargetInfo,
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
  resolveUpdateDecision,
} from '@onekeyhq/shared/src/appUpdate';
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
import type { IUpdateDownloadedEvent } from '@onekeyhq/shared/src/modules3rdParty/auto-update';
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
import type { IDesktopFailedOtaBundles } from '@onekeyhq/shared/types/desktop';

import { appUpdatePersistAtom } from '../states/jotai/atoms';

export const PLACEHOLDER_SIGNATURE = 'dev-no-signature';

export function isMatchingDownloadedRelease({
  event,
  appVersion,
  bundleVersion,
  sha256,
  isJsBundle,
}: {
  event: IUpdateDownloadedEvent;
  appVersion?: string;
  bundleVersion?: string;
  sha256?: string;
  isJsBundle: boolean;
}): boolean {
  if (
    !appVersion ||
    event?.latestVersion !== appVersion ||
    !event.downloadUrl?.trim()
  ) {
    return false;
  }
  if (!isJsBundle) return true;
  return Boolean(
    bundleVersion &&
    event.bundleVersion === bundleVersion &&
    sha256 &&
    /^[a-fA-F0-9]{64}$/.test(sha256) &&
    event.sha256?.toLowerCase() === sha256.toLowerCase(),
  );
}
const MAX_TASK_RETRY = 3;
export const MAX_FULL_FLOW_RETRY = 2;
export const APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX = 'recovery:';
const MAX_RETRY_DELAY_MS = 10 * 60 * 1000;
const RETRY_BASE_DELAY_MS = 30 * 1000;
const RETRY_JITTER_MS = 5 * 1000;
const TASK_FUSE_DURATION_MS = 24 * 60 * 60 * 1000;
const RUNNING_TASK_STALE_MS = timerUtils.getTimeDurationMs({ minute: 5 });
const APPLIED_APP_INSTALL_GRACE_MS = timerUtils.getTimeDurationMs({
  minute: 10,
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

export async function getPendingInstallTask() {
  return appStorage.syncStorage.getObject<IPendingInstallTask>(
    EAppSyncStorageKeys.onekey_pending_install_task,
  );
}

export async function setPendingInstallTask(task: IPendingInstallTask) {
  await Promise.resolve(
    appStorage.syncStorage.setObject(
      EAppSyncStorageKeys.onekey_pending_install_task,
      task as Record<string, any>,
    ),
  );
}

export async function clearPendingInstallTask() {
  await Promise.resolve(
    appStorage.syncStorage.delete(
      EAppSyncStorageKeys.onekey_pending_install_task,
    ),
  );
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
          | { refreshUpdateStatus?: () => Promise<void> }
          | undefined;
        await svc?.refreshUpdateStatus?.();
      });
  }

  private backgroundApi?: any;

  private refreshUpdateStatus: () => Promise<void>;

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

  public setRefreshUpdateStatus(refreshUpdateStatus: () => Promise<void>) {
    this.refreshUpdateStatus = refreshUpdateStatus;
  }

  @backgroundMethod()
  public async getPendingInstallTask() {
    return getPendingInstallTask();
  }

  @backgroundMethod()
  public async setPendingInstallTask(task: IPendingInstallTask) {
    await setPendingInstallTask(task);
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

  private async clearPendingTaskWithLog({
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
    await clearPendingInstallTask();
    defaultLogger.app.appUpdate.pendingTaskCleared(
      {
        traceId,
        requestSeq: requestSeq ?? null,
        ...this.buildTaskLogFields(task),
        clearReason,
      },
      level,
    );
  }

  public getTargetKey(taskOrTarget: {
    targetAppVersion: string;
    targetBundleVersion: string;
  }) {
    return `${taskOrTarget.targetAppVersion}:${taskOrTarget.targetBundleVersion}`;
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
    await appUpdatePersistAtom.set((prev) => {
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

  private async getQuarantineBuildNumber(): Promise<string | undefined> {
    if (!platformEnv.isDesktop) return platformEnv.buildNumber || '';
    try {
      return await BundleUpdate.getNativeBuildNumber();
    } catch {
      // A failed IPC read cannot establish that an existing quarantine is stale.
      return undefined;
    }
  }

  private readFailedOtaTargets(
    nativeBuildNumber: string | undefined,
    includeUnconfirmedBuild = false,
  ) {
    const matchingBuild = (build: unknown) =>
      typeof build === 'string' &&
      (build === nativeBuildNumber ||
        (includeUnconfirmedBuild && nativeBuildNumber === undefined));
    const failed = new Map<
      string,
      { appVersion: string; bundleVersion: string; buildNumber?: string }
    >();
    const shellVersion = platformEnv.version;
    if (!shellVersion) return failed;
    const add = (
      appVersion: string,
      version: unknown,
      buildNumber?: string,
    ) => {
      if (
        typeof version === 'string' &&
        /^[A-Za-z0-9._-]+$/.test(version) &&
        !version.includes('..')
      ) {
        failed.set(
          this.getTargetKey({
            targetAppVersion: appVersion,
            targetBundleVersion: version,
          }),
          { appVersion, bundleVersion: version, buildNumber },
        );
      }
    };
    const legacy = appStorage.syncStorage.getObject<{
      appVersion?: string;
      bundleVersion?: unknown;
      buildNumber?: string;
    }>(EAppSyncStorageKeys.onekey_failed_ota_bundle);
    if (
      legacy &&
      legacy.appVersion === shellVersion &&
      (legacy.buildNumber === undefined || matchingBuild(legacy.buildNumber))
    ) {
      add(legacy.appVersion, legacy.bundleVersion, legacy.buildNumber);
    }
    const recorded = platformEnv.isDesktop
      ? appStorage.syncStorage.getObject<Partial<IDesktopFailedOtaBundles>>(
          EAppSyncStorageKeys.onekey_failed_ota_bundles,
        )
      : undefined;
    if (
      recorded &&
      recorded.appVersion === shellVersion &&
      typeof recorded.buildNumber === 'string' &&
      matchingBuild(recorded.buildNumber) &&
      Array.isArray(recorded.bundleVersions)
    ) {
      for (const version of recorded.bundleVersions) {
        add(recorded.appVersion, version, recorded.buildNumber);
      }
    }
    return failed;
  }

  private isCurrentIgnoredTarget(
    info: IIgnoredUpdateTargetInfo,
    now: number,
    nativeBuildNumber: string | undefined,
  ): boolean {
    return (
      info.expiresAt > now &&
      (info.nativeBuildNumber === undefined ||
        nativeBuildNumber === undefined ||
        info.nativeBuildNumber === nativeBuildNumber)
    );
  }

  private pruneIgnoredTargets(
    ignoredTargets: Record<string, IIgnoredUpdateTargetInfo>,
    now: number,
    nativeBuildNumber: string | undefined,
  ) {
    const entries = Object.entries(ignoredTargets).filter(([, info]) =>
      this.isCurrentIgnoredTarget(info, now, nativeBuildNumber),
    );
    const quarantined = entries.filter(
      ([, info]) => info.reason === 'BOOT_FAILED',
    );
    const ignored = entries
      .filter(([, info]) => info.reason !== 'BOOT_FAILED')
      .toSorted((a, b) => b[1].createdAt - a[1].createdAt)
      .slice(0, MAX_IGNORED_TARGETS);
    return Object.fromEntries([...quarantined, ...ignored]);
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
    const now = Date.now();
    const nativeBuildNumber = await this.getQuarantineBuildNumber();
    const failedTargets = this.readFailedOtaTargets(nativeBuildNumber);
    const activeTraceId = traceId || 'n/a';
    const activeRequestSeq = requestSeq ?? null;
    const activeProcessStartedAt = processStartedAt ?? now;
    let updaterInvoked = false;
    // The native rollback marker persists across launches; only the first
    // quarantine of a target is a new startup rollback worth reporting.
    const newQuarantines = new Set<string>();
    this.logPendingTaskTrace({
      traceId: activeTraceId,
      requestSeq: activeRequestSeq,
      processStartedAt: activeProcessStartedAt,
      step: 'cleanupUpdateControlState:start',
    });
    await appUpdatePersistAtom.set((prev) => {
      updaterInvoked = true;
      newQuarantines.clear();
      const ignoredTargets = this.pruneIgnoredTargets(
        prev.ignoredTargets || {},
        now,
        nativeBuildNumber,
      );
      for (const [key, target] of failedTargets) {
        const previous = ignoredTargets[key];
        if (previous?.reason !== 'BOOT_FAILED') newQuarantines.add(key);
        ignoredTargets[key] = {
          reason: 'BOOT_FAILED',
          createdAt: previous?.createdAt ?? now,
          expiresAt: Number.MAX_SAFE_INTEGER,
          nativeBuildNumber: target.buildNumber ?? previous?.nativeBuildNumber,
        };
      }
      const isFailedBundle =
        getUpdateFileType(prev) === EUpdateFileType.jsBundle &&
        failedTargets.has(
          this.getTargetKey({
            targetAppVersion: prev.latestVersion || '',
            targetBundleVersion: prev.jsBundleVersion || '',
          }),
        );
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
    for (const key of newQuarantines) {
      const target = failedTargets.get(key);
      const bundleVersion = Number(target?.bundleVersion);
      if (target && Number.isFinite(bundleVersion) && bundleVersion > 0) {
        this.reportInstallFailure({
          category: 'hotUpdate',
          targetVersion: target.appVersion,
          bundleVersion,
          errorCode: 'STARTUP_ROLLBACK',
          errorSample: 'BOOT_FAILED',
        });
      }
    }
    if (failedTargets.size) {
      // Read and delete synchronously so a different task cannot replace it
      // between the target check and the storage mutation.
      const task = appStorage.syncStorage.getObject<IPendingInstallTask>(
        EAppSyncStorageKeys.onekey_pending_install_task,
      );
      if (task?.type === EPendingInstallTaskType.jsBundleSwitch) {
        const target = failedTargets.get(this.getTargetKey(task));
        if (
          target &&
          task.action === PENDING_ACTION_SWITCH_BUNDLE &&
          task.scheduledEnvAppVersion === target.appVersion &&
          (target.buildNumber === undefined ||
            task.scheduledEnvBuildNumber === target.buildNumber) &&
          task.payload?.appVersion === target.appVersion &&
          task.payload.bundleVersion === target.bundleVersion
        ) {
          await clearPendingInstallTask();
        }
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

  private async resetTargetControlState(targetKey: string) {
    await appUpdatePersistAtom.set((prev) => {
      const nextIgnoredTargets = { ...prev.ignoredTargets };
      if (nextIgnoredTargets[targetKey]?.reason !== 'BOOT_FAILED') {
        delete nextIgnoredTargets[targetKey];
      }
      const nextFullFlowRetryByTarget = { ...prev.fullFlowRetryByTarget };
      delete nextFullFlowRetryByTarget[targetKey];
      delete nextFullFlowRetryByTarget[
        `${APP_SHELL_PACKAGE_RECOVERY_RETRY_KEY_PREFIX}${targetKey}`
      ];
      return {
        ...prev,
        ignoredTargets: nextIgnoredTargets,
        fullFlowRetryByTarget: nextFullFlowRetryByTarget,
      };
    });
  }

  private async incrementFullFlowRetry(targetKey: string) {
    let nextCount = 0;
    await appUpdatePersistAtom.set((prev) => {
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
    });
    return nextCount;
  }

  private async freezeAndIgnoreTarget(
    targetKey: string,
    reason: string,
    traceId: string,
  ) {
    const now = Date.now();
    const nativeBuildNumber = await this.getQuarantineBuildNumber();
    await appUpdatePersistAtom.set((prev) => {
      const ignoredTargets = { ...prev.ignoredTargets };
      const previous = ignoredTargets[targetKey];
      if (
        previous?.reason !== 'BOOT_FAILED' ||
        !this.isCurrentIgnoredTarget(previous, now, nativeBuildNumber)
      ) {
        ignoredTargets[targetKey] = {
          reason,
          createdAt: now,
          expiresAt: now + IGNORED_TARGET_TTL_MS,
        };
      }
      return {
        ...prev,
        freezeUntil: now + TASK_FUSE_DURATION_MS,
        ignoredTargets: this.pruneIgnoredTargets(
          ignoredTargets,
          now,
          nativeBuildNumber,
        ),
      };
    });
    defaultLogger.app.appUpdate.updateControlFrozenOrIgnored(
      {
        traceId,
        target: targetKey,
        freezeUntil: now + TASK_FUSE_DURATION_MS,
        terminalReason: reason,
      },
      'error',
    );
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
    if (!p?.appVersion || !p.bundleVersion || !p.signature) {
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

  private shouldUpdateFromReleaseInfo(releaseInfo: IResponseAppUpdateInfo) {
    const resolved = resolveUpdateDecision({
      currentAppVersion: platformEnv.version,
      currentBundleVersion: platformEnv.bundleVersion,
      remoteAppVersion: releaseInfo.version,
      remoteBundleVersion: releaseInfo.jsBundleVersion,
      allowRollback: true,
    });
    return (
      resolved.decision === 'appShellUpdate' ||
      resolved.decision === 'jsBundleUpgrade' ||
      resolved.decision === 'jsBundleRollback'
    );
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

    const [nativeAppVersion, nativeBuildNumber] = await Promise.all([
      BundleUpdate.getNativeAppVersion(),
      BundleUpdate.getNativeBuildNumber(),
    ]);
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
        signature: releaseInfo.jsBundle?.signature ?? PLACEHOLDER_SIGNATURE,
      },
    };
  }

  private async buildPendingAppShellTask(
    appInfo: Awaited<ReturnType<typeof appUpdatePersistAtom.get>>,
    revision: number,
  ): Promise<IPendingInstallTask | undefined> {
    if (!appInfo.latestVersion) {
      return undefined;
    }
    const downloadUrl = appInfo.downloadedEvent?.downloadUrl;
    if (
      !downloadUrl ||
      !isMatchingDownloadedRelease({
        event: appInfo.downloadedEvent,
        appVersion: appInfo.latestVersion,
        isJsBundle: false,
      })
    ) {
      return undefined;
    }
    const [nativeAppVersion, nativeBuildNumber] = await Promise.all([
      BundleUpdate.getNativeAppVersion(),
      BundleUpdate.getNativeBuildNumber(),
    ]);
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
    const now = Date.now();
    const nativeBuildNumber = await this.getQuarantineBuildNumber();
    const appInfo = await appUpdatePersistAtom.get();
    if (!options?.isForceUpdate && (appInfo.freezeUntil || 0) > now) {
      if (emitLog) {
        defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
          traceId,
          requestSeq,
          upsertAction: 'drop',
          reason: 'frozen',
          freezeUntil: appInfo.freezeUntil,
          target: targetKey,
        });
      }
      return true;
    }
    const ignored = appInfo.ignoredTargets?.[targetKey];
    if (
      (ignored &&
        this.isCurrentIgnoredTarget(ignored, now, nativeBuildNumber) &&
        (!options?.isForceUpdate || ignored.reason === 'BOOT_FAILED')) ||
      (platformEnv.isDesktop &&
        this.readFailedOtaTargets(nativeBuildNumber, true).has(targetKey))
    ) {
      if (emitLog) {
        defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
          traceId,
          requestSeq,
          upsertAction: 'drop',
          reason: 'ignored_target',
          target: targetKey,
        });
      }
      return true;
    }
    return false;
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
    appInfo?: Awaited<ReturnType<typeof appUpdatePersistAtom.get>>;
  }) {
    if (!releaseInfo) {
      return;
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
    if (
      decision.decision !== 'jsBundleRollback' &&
      releaseInfo.updateStrategy !== EUpdateStrategy.seamless &&
      releaseInfo.updateStrategy !== EUpdateStrategy.silent &&
      !isManualDesktopAppUpdate
    ) {
      defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
        traceId,
        requestSeq,
        upsertAction: 'drop',
        reason: 'strategy_not_restart_install',
        updateStrategy: releaseInfo.updateStrategy ?? null,
        stage,
      });
      return;
    }

    if (stage !== 'ready_to_install') {
      defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
        traceId,
        requestSeq,
        upsertAction: 'drop',
        reason: 'resources_not_ready',
        stage,
      });
      return;
    }

    const runtimeAppInfo = appInfo || (await appUpdatePersistAtom.get());
    if (
      isManualDesktopAppUpdate &&
      runtimeAppInfo.status === EAppUpdateStatus.ready &&
      (typeof runtimeAppInfo.readyAt !== 'number' ||
        !Number.isFinite(runtimeAppInfo.readyAt) ||
        runtimeAppInfo.readyAt <= 0 ||
        runtimeAppInfo.readyAt > Date.now())
    ) {
      // Rearming a legacy ready package must not invent a new startup lifetime.
      return;
    }
    const downloadedEvent = runtimeAppInfo.downloadedEvent;
    const isMatchingDownload = isMatchingDownloadedRelease({
      event: downloadedEvent,
      appVersion: releaseInfo.version,
      bundleVersion: releaseInfo.jsBundleVersion,
      sha256: releaseInfo.jsBundle?.sha256,
      isJsBundle: decision.decision !== 'appShellUpdate',
    });
    if (!isMatchingDownload) {
      defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
        traceId,
        requestSeq,
        upsertAction: 'drop',
        reason: 'downloaded_event_missing',
        stage,
      });
      return;
    }

    const task =
      decision.decision === 'appShellUpdate'
        ? await this.buildPendingAppShellTask(runtimeAppInfo, requestSeq)
        : await this.buildPendingJsBundleTask(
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
          );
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

    if (isManualDesktopAppUpdate && task.expiresAt <= Date.now()) {
      defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
        traceId,
        requestSeq,
        upsertAction: 'drop',
        reason: 'ready_window_expired',
        stage,
      });
      return;
    }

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

    const targetKey = this.getTargetKey(task);
    if (await this.shouldSkipTargetByControl(targetKey, traceId, requestSeq)) {
      return;
    }

    const existingRaw = await getPendingInstallTask();
    const isCurrentTarget = async () => {
      const current = await appUpdatePersistAtom.get();
      const sameTarget =
        (current.status === EAppUpdateStatus.verifyPackage ||
          current.status === EAppUpdateStatus.ready) &&
        current.latestVersion === runtimeAppInfo.latestVersion &&
        current.jsBundleVersion === runtimeAppInfo.jsBundleVersion &&
        current.updateStrategy === runtimeAppInfo.updateStrategy &&
        current.jsBundle?.sha256?.toLowerCase() ===
          runtimeAppInfo.jsBundle?.sha256?.toLowerCase() &&
        current.downloadedEvent?.downloadUrl === downloadedEvent?.downloadUrl &&
        current.downloadedEvent?.signature === downloadedEvent?.signature &&
        isMatchingDownloadedRelease({
          event: current.downloadedEvent,
          appVersion: releaseInfo.version,
          bundleVersion: releaseInfo.jsBundleVersion,
          sha256: releaseInfo.jsBundle?.sha256,
          isJsBundle: decision.decision !== 'appShellUpdate',
        });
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
      await setPendingInstallTask(task);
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
          taskType: (existingRaw as { type?: string })?.type || 'unknown',
        },
        'warn',
      );
      await this.clearPendingTaskWithLog({
        traceId,
        requestSeq,
        task: existingRaw as IPendingInstallTask,
        clearReason: 'replace_invalid_task',
        level: 'warn',
      });
      if (!(await isCurrentTarget())) return;
      await setPendingInstallTask(task);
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
    if (existing.revision > requestSeq) {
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
      return;
    }

    if (
      existing.revision === requestSeq &&
      existing.taskId === task.taskId &&
      existing.action === task.action
    ) {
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
      return;
    }

    if (existing.taskId === task.taskId) {
      if (
        existing.status === EPendingInstallTaskStatus.running ||
        existing.status === EPendingInstallTaskStatus.appliedWaitingVerify
      ) {
        defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
          traceId,
          requestSeq,
          upsertAction: 'drop',
          reason: 'same_target_in_progress',
          existingStatus: existing.status,
          ...this.buildTaskLogFields(existing),
          stage,
        });
        return;
      }
      if (!(await isCurrentTarget())) return;
      await setPendingInstallTask({
        ...task,
        ...(isManualDesktopAppUpdate
          ? { createdAt: existing.createdAt, expiresAt: existing.expiresAt }
          : undefined),
        retryCount: existing.retryCount,
        nextRetryAt: existing.nextRetryAt,
        status: existing.status,
        runningStartedAt: existing.runningStartedAt,
        startupProcessStartAt: existing.startupProcessStartAt,
        lastError: existing.lastError,
      });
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
      return;
    }

    if (
      existing.status === EPendingInstallTaskStatus.running ||
      existing.status === EPendingInstallTaskStatus.appliedWaitingVerify
    ) {
      defaultLogger.app.appUpdate.pendingTaskUpsertDecision({
        traceId,
        requestSeq,
        upsertAction: 'drop',
        reason: 'existing_task_in_progress',
        existingStatus: existing.status,
        ...this.buildTaskLogFields(existing),
        stage,
      });
      return;
    }

    if (!(await isCurrentTarget())) return;
    await setPendingInstallTask(task);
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
      currentTask?.taskId !== task.taskId ||
      currentTask.revision !== task.revision
    )
      return false;
    const targetKey = this.getTargetKey(task);
    const isAppPackageInvalid =
      task.type === EPendingInstallTaskType.appInstall &&
      error.code === EUpdateErrorCode.packageMissing;
    const isJsBundleInvalid =
      task.type === EPendingInstallTaskType.jsBundleSwitch &&
      error.code === EUpdateErrorCode.packageMissing;
    const isFullFlowRetryTrigger =
      error.code === EUpdateErrorCode.packageMissing;

    if (isFullFlowRetryTrigger) {
      const fullFlowTrigger = isAppPackageInvalid
        ? 'app_package_missing'
        : 'bundle_missing';
      let didInvalidateAppPackage = !isAppPackageInvalid;
      let didInvalidateJsBundle = false;
      let jsBundleAlreadyInvalidated = false;
      if (isAppPackageInvalid) {
        await appUpdatePersistAtom.set((current) => {
          if (
            current.latestVersion !== task.targetAppVersion ||
            current.status !== EAppUpdateStatus.ready
          ) {
            return current;
          }
          didInvalidateAppPackage = true;
          return {
            ...current,
            status: isAutoUpdateStrategy(current.updateStrategy)
              ? EAppUpdateStatus.notify
              : EAppUpdateStatus.updateIncomplete,
            errorText: undefined,
            updateError: undefined,
            downloadedEvent: undefined,
            readyAt: undefined,
          };
        });
      } else if (isJsBundleInvalid) {
        await appUpdatePersistAtom.set((current) => {
          const matchesTarget =
            current.latestVersion === task.targetAppVersion &&
            current.jsBundleVersion === task.targetBundleVersion;
          if (!matchesTarget) {
            return current;
          }
          if (
            (current.status === EAppUpdateStatus.notify ||
              current.status === EAppUpdateStatus.updateIncomplete) &&
            !current.downloadedEvent
          ) {
            jsBundleAlreadyInvalidated = true;
            return current;
          }
          if (current.status !== EAppUpdateStatus.ready) {
            return current;
          }
          didInvalidateJsBundle = true;
          return {
            ...current,
            status: isAutoUpdateStrategy(current.updateStrategy)
              ? EAppUpdateStatus.notify
              : EAppUpdateStatus.updateIncomplete,
            errorText: undefined,
            updateError: undefined,
            downloadedEvent: undefined,
            readyAt: undefined,
          };
        });
        if (didInvalidateJsBundle) {
          await BundleUpdate.clearDownload?.().catch(() => undefined);
        }
      }
      if (!didInvalidateAppPackage || jsBundleAlreadyInvalidated) {
        await this.clearPendingTaskWithLog({
          traceId,
          requestSeq,
          task,
          clearReason: jsBundleAlreadyInvalidated
            ? 'bundle_already_invalidated'
            : 'app_package_already_invalidated',
          level: 'warn',
        });
        return false;
      }
      const fullFlowRetryCount = await this.incrementFullFlowRetry(targetKey);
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
      if (fullFlowRetryCount > MAX_FULL_FLOW_RETRY) {
        this.reportTaskTerminalFailure(task, error);
        await this.clearPendingTaskWithLog({
          traceId,
          requestSeq,
          task,
          clearReason: 'full_flow_retry_exhausted',
          level: 'warn',
        });
        await this.freezeAndIgnoreTarget(
          targetKey,
          TERMINAL_REASON_FULL_FLOW_RETRY_EXHAUSTED,
          traceId,
        );
        if (isAppPackageInvalid || didInvalidateJsBundle) {
          await appUpdatePersistAtom.set((current) => {
            if (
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
          });
        }
        return Boolean(isAppPackageInvalid || didInvalidateJsBundle);
      }
      await this.clearPendingTaskWithLog({
        traceId,
        requestSeq,
        task,
        clearReason: 'full_flow_retry_fallback_to_refetch',
        level: 'warn',
      });
      if (isAppPackageInvalid || didInvalidateJsBundle) {
        const current = await appUpdatePersistAtom.get();
        if (
          current.latestVersion === task.targetAppVersion &&
          (!didInvalidateJsBundle ||
            current.jsBundleVersion === task.targetBundleVersion) &&
          current.status === EAppUpdateStatus.notify &&
          !current.downloadedEvent &&
          isAutoUpdateStrategy(current.updateStrategy)
        ) {
          appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
            decision: didInvalidateJsBundle
              ? 'jsBundlePackageRecovery'
              : 'appShellPackageRecovery',
          });
        }
        if (current.status === EAppUpdateStatus.updateIncomplete) {
          return true;
        }
      }
      return false;
    }

    if (!interrupted && !isRetryableUpdateError(error)) {
      this.reportTaskTerminalFailure(task, error);
      const shouldDropCorruptArtifact =
        error.code === EUpdateErrorCode.integrityFailed ||
        error.code === EUpdateErrorCode.securityRejected ||
        error.code === EUpdateErrorCode.incompatible;
      if (shouldDropCorruptArtifact) {
        const persisted = await appUpdatePersistAtom.get();
        if (persisted.status === EAppUpdateStatus.ready) {
          if (
            task.type === EPendingInstallTaskType.jsBundleSwitch &&
            persisted.latestVersion === task.targetAppVersion &&
            persisted.jsBundleVersion === task.targetBundleVersion
          ) {
            await BundleUpdate.clearDownload?.().catch(() => undefined);
          } else if (
            task.type === EPendingInstallTaskType.appInstall &&
            persisted.latestVersion === task.targetAppVersion &&
            getUpdateFileType(persisted) === EUpdateFileType.appShell
          ) {
            await AppUpdate.clearPackage?.().catch(() => undefined);
          }
        }
      }
      const canAutoRecoverCorruptJsBundle =
        task.type === EPendingInstallTaskType.jsBundleSwitch &&
        task.status !== EPendingInstallTaskStatus.appliedWaitingVerify &&
        (error.code === EUpdateErrorCode.integrityFailed ||
          error.code === EUpdateErrorCode.securityRejected);
      if (canAutoRecoverCorruptJsBundle) {
        const snapshot = await appUpdatePersistAtom.get();
        const matchesAutoReadyTarget =
          snapshot.latestVersion === task.targetAppVersion &&
          (!snapshot.jsBundleVersion ||
            snapshot.jsBundleVersion === task.targetBundleVersion) &&
          snapshot.status === EAppUpdateStatus.ready &&
          isAutoUpdateStrategy(snapshot.updateStrategy);
        if (matchesAutoReadyTarget) {
          const fullFlowRetryCount =
            await this.incrementFullFlowRetry(targetKey);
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
          if (fullFlowRetryCount <= MAX_FULL_FLOW_RETRY) {
            await this.clearPendingTaskWithLog({
              traceId,
              requestSeq,
              task,
              clearReason: 'full_flow_retry_fallback_to_refetch',
              level: 'warn',
            });
            let resetToNotify = false;
            await appUpdatePersistAtom.set((current) => {
              if (
                current.latestVersion !== task.targetAppVersion ||
                (current.jsBundleVersion &&
                  current.jsBundleVersion !== task.targetBundleVersion) ||
                current.status !== EAppUpdateStatus.ready ||
                !isAutoUpdateStrategy(current.updateStrategy)
              ) {
                return current;
              }
              resetToNotify = true;
              return {
                ...current,
                status: EAppUpdateStatus.notify,
                errorText: undefined,
                updateError: undefined,
                downloadedEvent: undefined,
                readyAt: undefined,
              };
            });
            if (resetToNotify) {
              appEventBus.emit(EAppEventBusNames.StartAutoDownloadUpdate, {
                decision: 'jsBundlePackageRecovery',
              });
              return false;
            }
          } else {
            await this.freezeAndIgnoreTarget(
              targetKey,
              TERMINAL_REASON_FULL_FLOW_RETRY_EXHAUSTED,
              traceId,
            );
          }
        }
      }
      await this.clearPendingTaskWithLog({
        traceId,
        requestSeq,
        task,
        clearReason: 'non_retryable_update_error',
        level: 'warn',
      });
      await appUpdatePersistAtom.set((current) => {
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
          ...(shouldDropCorruptArtifact
            ? { downloadedEvent: undefined, readyAt: undefined }
            : null),
        };
      });
      return true;
    }

    const nextRetryCount = task.retryCount + 1;
    const now = Date.now();
    if (nextRetryCount >= MAX_TASK_RETRY) {
      this.reportTaskTerminalFailure(task, error);
      await this.clearPendingTaskWithLog({
        traceId,
        requestSeq,
        task,
        clearReason: 'switch_retry_exhausted',
        level: 'warn',
      });
      await this.freezeAndIgnoreTarget(
        targetKey,
        TERMINAL_REASON_RETRY_EXHAUSTED,
        traceId,
      );
      return false;
    }

    const delayMs = this.getRetryDelayMs(nextRetryCount);
    const nextRetryAt = now + delayMs;
    await setPendingInstallTask({
      ...task,
      retryCount: nextRetryCount,
      status: EPendingInstallTaskStatus.pending,
      runningStartedAt: undefined,
      lastError: error.code,
      nextRetryAt,
    });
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
          if (task.action === PENDING_ACTION_INSTALL_APP) return 'install';
          return 'switch';
        })(),
      },
      'warn',
    );
    return false;
  }

  private async executeBundleSwitchTask(
    task: Extract<
      IPendingInstallTask,
      { type: EPendingInstallTaskType.jsBundleSwitch }
    >,
    onRestartRequested: (isBuiltinFallback: boolean) => void,
  ) {
    const payload = task.payload;
    const { appVersion, bundleVersion, signature } = payload;
    const bundleExists = await BundleUpdate.isBundleExists(
      appVersion,
      bundleVersion,
    );
    if (!bundleExists) {
      // The target bundle is not extracted locally.  If this is a rollback
      // (target < current), fall back to the builtin bundle instead of
      // retrying the download — the builtin bundle is always available.
      const currentBundle = Number(platformEnv.bundleVersion || '0');
      const targetBundle = Number(bundleVersion || '0');
      if (
        Number.isFinite(currentBundle) &&
        Number.isFinite(targetBundle) &&
        targetBundle < currentBundle
      ) {
        // If native already rolled back to builtin (e.g. bundle validation
        // failed at native startup), we are already running the builtin
        // bundle.  Just clear native metadata and the pending task — no
        // restart needed.
        const alreadyBuiltin = await this.isRunningBuiltinBundle();
        if (alreadyBuiltin) {
          defaultLogger.app.appUpdate.log(
            `executeBundleSwitchTask: rollback target ${bundleVersion} not found locally, already on builtin — clearing without restart`,
          );
          await clearPendingInstallTask();
          await BundleUpdate.resetToBuiltInBundle();
          // Throw to skip the caller's success path which would re-persist
          // the cleared task as appliedWaitingVerify.
          throw new OneKeyLocalError('BUILTIN_ALREADY_ACTIVE');
        }

        defaultLogger.app.appUpdate.log(
          `executeBundleSwitchTask: rollback target ${bundleVersion} not found locally, falling back to builtin`,
        );
        // Clear the pending task before relaunch — the task targets the
        // missing bundle version, not builtin.  Without clearing, post-
        // relaunch verification would fail against the stale target.
        // We clear AND throw so the caller's success path (which would
        // re-persist the task as appliedWaitingVerify) is skipped.
        await clearPendingInstallTask();
        await BundleUpdate.resetToBuiltInBundle();
        onRestartRequested(true);
        try {
          await BundleUpdate.restart();
        } catch (error) {
          if (!(await getPendingInstallTask())) {
            await setPendingInstallTask(task);
          }
          throw error;
        }
        // restart schedules app relaunch after 2.5s on native / app.exit(0)
        // on desktop, so the throw below is a safety net for unexpected
        // survival.
        throw new OneKeyLocalError('BUILTIN_FALLBACK_RELAUNCH');
      }
      throw createUpdateError({
        code: EUpdateErrorCode.packageMissing,
        step: 'verifyPackage',
      });
    }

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

    // Persist appliedWaitingVerify BEFORE switchBundle because switchBundle
    // terminates the process (desktop: app.exit(0), native:
    // appRestart({ mode: All }) after 2.5s).  Code after switchBundle never
    // executes, so the caller's post-execution status update is unreachable.
    // Without this, the task stays stuck in "running" and blocks subsequent
    // tasks for up to 5 min.
    await setPendingInstallTask({
      ...task,
      status: EPendingInstallTaskStatus.appliedWaitingVerify,
      lastError: undefined,
    });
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
  }

  private async executeAppShellInstallTask(
    task: Extract<
      IPendingInstallTask,
      { type: EPendingInstallTaskType.appInstall }
    >,
  ) {
    if (
      platformEnv.isDesktop &&
      task.payload.updateStrategy !== EUpdateStrategy.force &&
      !(await (
        this.backgroundApi?.serviceAppUpdate as
          | { canRestartForUpdate?: () => Promise<boolean> }
          | undefined
      )?.canRestartForUpdate?.())
    ) {
      return false;
    }
    const payload = task.payload;
    if (payload.channel !== 'direct') {
      throw createUpdateError({
        code: EUpdateErrorCode.incompatible,
        step: 'install',
      });
    }
    const appInfo = await appUpdatePersistAtom.get();
    const downloadUrl = appInfo.downloadedEvent?.downloadUrl;
    if (
      !downloadUrl ||
      downloadUrl !== payload.downloadUrl ||
      appInfo.downloadedEvent?.latestVersion !== payload.latestVersion
    ) {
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
    const recordStartupSource =
      platformEnv.isDesktop &&
      payload.updateStrategy !== EUpdateStrategy.force &&
      getUpdateFileType(appInfo) === EUpdateFileType.appShell;
    if (recordStartupSource) {
      await appUpdatePersistAtom.set((prev) =>
        prev.latestVersion === payload.latestVersion &&
        prev.downloadUrl === appInfo.downloadUrl
          ? { ...prev, installSource: 'startup' }
          : prev,
      );
    }
    await setPendingInstallTask({
      ...task,
      status: EPendingInstallTaskStatus.appliedWaitingVerify,
      lastError: undefined,
    });
    const restoreStartupSource = async () => {
      if (!recordStartupSource) return;
      await appUpdatePersistAtom.set((prev) =>
        prev.latestVersion === payload.latestVersion &&
        prev.downloadUrl === appInfo.downloadUrl &&
        prev.installSource === 'startup'
          ? { ...prev, installSource: appInfo.installSource ?? 'quit' }
          : prev,
      );
    };
    try {
      const started = await AppUpdate.installPackage({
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
      });
      if (!started) await restoreStartupSource();
      return started;
    } catch (error) {
      await restoreStartupSource();
      if (
        getUpdateError(error, 'install').code === EUpdateErrorCode.cancelled
      ) {
        return false;
      }
      throw error;
    }
  }

  private async executePendingInstallTask(
    task: IPendingInstallTask,
    onRestartRequested: (isBuiltinFallback: boolean) => void,
  ) {
    if (task.type === EPendingInstallTaskType.jsBundleSwitch) {
      await this.executeBundleSwitchTask(task, onRestartRequested);
      return true;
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

  @backgroundMethod()
  public async processPendingInstallTask() {
    const traceId = generateUUID();
    const requestSeq = null;
    const processStartedAt = Date.now();
    let currentStep = 'init';
    const processHeartbeat = setInterval(() => {
      this.logPendingTaskTrace({
        traceId,
        requestSeq,
        processStartedAt,
        step: 'heartbeat',
        extra: { currentStep },
      });
    }, 5000);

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
    let shouldRunPostRefresh = false;
    let shouldEmitProcessFinishedEvent = true;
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
    this.pendingTaskLockAcquiredAt = Date.now();
    defaultLogger.app.appUpdate.pendingTaskLockState({
      traceId,
      requestSeq,
      lockState: 'acquired',
      lockTimeoutMs: PROCESS_LOCK_TIMEOUT_MS,
    });
    markStep('lock:acquired');

    try {
      markStep('cleanupUpdateControlState:await:start');
      await this.cleanupUpdateControlState({
        traceId,
        requestSeq,
        processStartedAt,
      });
      markStep('cleanupUpdateControlState:await:done');

      markStep('getPendingInstallTask:await:start');
      let rawTask = await getPendingInstallTask();
      if (!rawTask && platformEnv.isDesktop && !platformEnv.isDesktopStore) {
        const appInfo = await appUpdatePersistAtom.get();
        if (
          appInfo.status === EAppUpdateStatus.ready &&
          appInfo.updateStrategy === EUpdateStrategy.manual &&
          !appInfo.storeUrl &&
          getUpdateFileType(appInfo) === EUpdateFileType.appShell &&
          typeof appInfo.readyAt === 'number' &&
          Number.isFinite(appInfo.readyAt) &&
          appInfo.readyAt > 0 &&
          appInfo.readyAt <= Date.now() &&
          appInfo.readyAt + PENDING_INSTALL_TASK_TTL_MS > Date.now()
        ) {
          // Older clients could persist ready without a pending task. Restore
          // it within the original ready window, without renewing its lifetime.
          await this.syncPendingInstallTaskWithReleaseInfo({
            releaseInfo: {
              version: appInfo.latestVersion,
              jsBundleVersion: appInfo.jsBundleVersion,
              updateStrategy: appInfo.updateStrategy,
              downloadUrl: appInfo.downloadUrl,
            },
            appInfo,
            requestSeq: await this.nextRequestSeq(),
            traceId,
            stage: 'ready_to_install',
          });
          rawTask = await getPendingInstallTask();
        }
      }
      markStep('getPendingInstallTask:await:done', {
        hasTask: !!rawTask,
        taskStatus:
          rawTask && typeof rawTask === 'object' && 'status' in rawTask
            ? ((rawTask as { status?: unknown }).status ?? null)
            : null,
      });
      if (!rawTask) {
        defaultLogger.app.appUpdate.pendingTaskValidation({
          traceId,
          requestSeq,
          isValid: false,
          invalidReason: 'no_task',
          ...this.buildTaskLogFields(null),
        });
        return;
      }
      shouldRunPostRefresh = true;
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
            ...this.buildTaskLogFields(rawTask as Partial<IPendingInstallTask>),
          },
          'warn',
        );
        await this.clearPendingTaskWithLog({
          traceId,
          task: rawTask as IPendingInstallTask,
          clearReason: 'invalid_task_payload',
          level: 'warn',
        });
        return;
      }

      let task = rawTask;
      const now = Date.now();
      defaultLogger.app.appUpdate.pendingTaskValidation({
        traceId,
        requestSeq,
        isValid: true,
        invalidReason: null,
        ...this.buildTaskLogFields(task),
      });

      if (task.expiresAt <= now) {
        await this.clearPendingTaskWithLog({
          traceId,
          task,
          clearReason: 'task_expired',
          level: 'warn',
        });
        return;
      }

      const targetKey = this.getTargetKey(task);
      if (task.status === EPendingInstallTaskStatus.failed) {
        await this.clearPendingTaskWithLog({
          traceId,
          task,
          clearReason: 'task_already_failed_self_heal',
          level: 'warn',
        });
        return;
      }

      if (
        platformEnv.isDesktop &&
        task.type === EPendingInstallTaskType.jsBundleSwitch &&
        task.status === EPendingInstallTaskStatus.pending &&
        task.nextRetryAt &&
        task.nextRetryAt > now
      ) {
        return;
      }

      if (task.status === EPendingInstallTaskStatus.appliedWaitingVerify) {
        const aligned = this.isTaskTargetAligned(task);
        // If target is already aligned, clear immediately — no grace period
        // needed.  This avoids blocking subsequent tasks (e.g. rollback) while
        // waiting for a grace period that serves no purpose when the switch has
        // clearly succeeded.
        if (aligned) {
          defaultLogger.app.appUpdate.pendingVerifyAfterRestart({
            traceId,
            requestSeq,
            aligned,
            currentAppVersion: platformEnv.version || '',
            currentBundleVersion: String(platformEnv.bundleVersion || ''),
            ...this.buildTaskLogFields(task),
          });
          await this.resetTargetControlState(targetKey);
          await this.clearPendingTaskWithLog({
            traceId,
            task,
            clearReason: 'applied_task_verified_success',
          });
          return;
        }
        const isUnconfirmedAppInstall =
          task.type === EPendingInstallTaskType.appInstall;
        if (
          isUnconfirmedAppInstall &&
          now - (task.runningStartedAt ?? task.createdAt) <
            APPLIED_APP_INSTALL_GRACE_MS
        ) {
          defaultLogger.app.appUpdate.pendingTaskValidation({
            traceId,
            requestSeq,
            isValid: true,
            invalidReason: 'applied_verify_grace_period',
            ...this.buildTaskLogFields(task),
          });
          return;
        }
        defaultLogger.app.appUpdate.pendingVerifyAfterRestart(
          {
            traceId,
            requestSeq,
            aligned,
            currentAppVersion: platformEnv.version || '',
            currentBundleVersion: String(platformEnv.bundleVersion || ''),
            ...this.buildTaskLogFields(task),
          },
          'error',
        );
        await this.markTaskFailed(
          task,
          {
            code: isUnconfirmedAppInstall
              ? EUpdateErrorCode.unknown
              : EUpdateErrorCode.incompatible,
            step: 'install',
          },
          traceId,
          undefined,
          isUnconfirmedAppInstall,
        );
        return;
      }

      if (task.status === EPendingInstallTaskStatus.running) {
        if (this.isTaskTargetAligned(task)) {
          await this.resetTargetControlState(targetKey);
          await this.clearPendingTaskWithLog({
            traceId,
            requestSeq: requestSeq ?? undefined,
            task,
            clearReason: 'running_task_target_aligned',
          });
          return;
        }
        const runningStartedAt = task.runningStartedAt || task.createdAt;
        const runningDuration = now - runningStartedAt;
        if (runningDuration <= RUNNING_TASK_STALE_MS) {
          defaultLogger.app.appUpdate.pendingTaskLockState({
            traceId,
            requestSeq,
            lockState: 'reentrant',
            runningDuration,
            runningStaleMs: RUNNING_TASK_STALE_MS,
            ...this.buildTaskLogFields(task),
          });
          return;
        }
        await this.markTaskFailed(
          task,
          { code: EUpdateErrorCode.unknown, step: 'install' },
          traceId,
          undefined,
          true,
        );
        const latestTask = await getPendingInstallTask();
        if (!latestTask || !this.isValidPendingInstallTask(latestTask)) {
          return;
        }
        task = latestTask;
      }

      const currentAppVersion = platformEnv.version || '';
      const currentBundleVersion = String(platformEnv.bundleVersion || '');
      const [nativeAppVersion, nativeBuildNumber] = await Promise.all([
        BundleUpdate.getNativeAppVersion(),
        BundleUpdate.getNativeBuildNumber(),
      ]);
      const targetMatch = this.isTaskTargetAligned(task);
      const scheduledAppVersionMatch =
        task.scheduledEnvAppVersion === currentAppVersion;
      const scheduledBundleVersionMatch =
        task.scheduledEnvBundleVersion === currentBundleVersion;
      // Compare against native values to detect same-version native rebuilds
      // (e.g. hotfix that keeps appVersion but bumps buildNumber).
      const nativeAppVersionMatch =
        !nativeAppVersion || task.scheduledEnvAppVersion === nativeAppVersion;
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

      if (targetMatch) {
        await this.resetTargetControlState(targetKey);
        await this.clearPendingTaskWithLog({
          traceId,
          task,
          clearReason: 'target_already_aligned',
        });
        return;
      }

      if (!scheduledMatch) {
        await this.clearPendingTaskWithLog({
          traceId,
          task,
          clearReason: 'scheduled_env_mismatch',
          level: 'warn',
        });
        return;
      }

      if (
        platformEnv.isDesktop &&
        task.type === EPendingInstallTaskType.jsBundleSwitch &&
        this.readFailedOtaTargets(nativeBuildNumber).has(targetKey)
      ) {
        // A legacy task without a build stamp can be ineligible for cleanup.
        // It must still never reactivate a quarantined target.
        return;
      }

      if (task.nextRetryAt && task.nextRetryAt > now) {
        defaultLogger.app.appUpdate.pendingTaskValidation({
          traceId,
          requestSeq,
          isValid: true,
          invalidReason: 'retry_backoff_not_elapsed',
          ...this.buildTaskLogFields(task),
        });
        return;
      }

      let startupProcessStartAt: number | undefined;
      if (
        platformEnv.isDesktop &&
        task.type === EPendingInstallTaskType.appInstall &&
        task.payload.updateStrategy === EUpdateStrategy.manual
      ) {
        const processStartAt = globalThis.desktopApi?.processStartAt;
        const appInfo = await appUpdatePersistAtom.get();
        if (
          !processStartAt ||
          !Number.isFinite(processStartAt) ||
          processStartAt <= 0 ||
          (appInfo.readyAt && appInfo.readyAt >= processStartAt) ||
          task.startupProcessStartAt === processStartAt
        ) {
          // Renderer reloads must not retry a startup attempt that was already
          // cancelled or deferred in this native process. Explicit UI installs
          // and the quit installer remain available.
          return;
        }
        startupProcessStartAt = processStartAt;
      }
      const runningTask: IPendingInstallTask = {
        ...task,
        status: EPendingInstallTaskStatus.running,
        runningStartedAt: Date.now(),
        ...(startupProcessStartAt ? { startupProcessStartAt } : undefined),
      };
      await setPendingInstallTask(runningTask);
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
        );
        if (!installStarted) {
          const currentTask = await getPendingInstallTask();
          if (
            currentTask?.taskId !== runningTask.taskId ||
            currentTask.revision !== runningTask.revision
          )
            return;
          await setPendingInstallTask({
            ...runningTask,
            status: EPendingInstallTaskStatus.pending,
            runningStartedAt: undefined,
            lastError: undefined,
          });
          defaultLogger.app.appUpdate.pendingSwitchResult({
            traceId,
            requestSeq,
            result: 'cancelled',
            durationMs: Date.now() - startedAt,
            ...this.buildTaskLogFields(runningTask),
          });
          return;
        }
        shouldEmitProcessFinishedEvent = false;
        if (runningTask.type === EPendingInstallTaskType.jsBundleSwitch) {
          return true;
        }
        const durationMs = Date.now() - startedAt;
        await setPendingInstallTask({
          ...runningTask,
          status: EPendingInstallTaskStatus.appliedWaitingVerify,
          lastError: undefined,
        });
        defaultLogger.app.appUpdate.pendingSwitchResult({
          traceId,
          requestSeq,
          result: 'success',
          durationMs,
          ...this.buildTaskLogFields(runningTask),
        });
        return true;
      } catch (error) {
        const durationMs = Date.now() - startedAt;
        const message = error instanceof Error ? error.message : '';
        const updateError = getUpdateError(error, 'install');
        if (updateError.code === EUpdateErrorCode.cancelled) {
          shouldRunPostRefresh = false;
          return;
        }
        // Builtin fallback already cleared the task and triggered relaunch,
        // or native already rolled back so no restart is needed.
        // Do not re-persist or retry.
        if (
          message === 'BUILTIN_FALLBACK_RELAUNCH' ||
          message === 'BUILTIN_ALREADY_ACTIVE'
        ) {
          shouldEmitProcessFinishedEvent =
            message !== 'BUILTIN_FALLBACK_RELAUNCH';
          if (message === 'BUILTIN_ALREADY_ACTIVE') {
            defaultLogger.app.appUpdate.pendingSwitchResult({
              traceId,
              requestSeq,
              result: 'builtin_already_active',
              durationMs,
              ...this.buildTaskLogFields(runningTask),
            });
          }
        } else {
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
          const reachedTerminalState = await this.markTaskFailed(
            runningTask,
            updateError,
            traceId,
            undefined,
            runningTask.type === EPendingInstallTaskType.jsBundleSwitch &&
              updateError.code === EUpdateErrorCode.installFailed,
          );
          if (reachedTerminalState) {
            shouldRunPostRefresh = false;
          }
        }
      }
    } finally {
      if (shouldRunPostRefresh) {
        markStep('runPostPendingRefresh:await:start');
        await this.runPostPendingRefresh({
          traceId,
          requestSeq,
          task: processedTaskSnapshot,
        });
        markStep('runPostPendingRefresh:await:done');
      }
      this.isProcessingPendingTask = false;
      this.pendingTaskLockAcquiredAt = 0;
      markStep('lock:released:beforeEmit');
      defaultLogger.app.appUpdate.pendingTaskLockState({
        traceId,
        requestSeq,
        lockState: 'released',
        lockTimeoutMs: PROCESS_LOCK_TIMEOUT_MS,
      });
      if (shouldEmitProcessFinishedEvent) {
        appEventBus.emit(
          EAppEventBusNames.PendingInstallTaskProcessFinished,
          undefined,
        );
        markStep('processFinishedEvent:emitted');
      }
      clearInterval(processHeartbeat);
      markStep('process:done');
    }
  }
}

export { ServicePendingInstallTask };
export default ServicePendingInstallTask;
