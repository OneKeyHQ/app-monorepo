// useDownloadPackage hook — extracted from useAppUpdate.tsx so that
// AppUpdateForeground.tsx can import it without going through useAppUpdate
// (which would close a require cycle, since useAppUpdate.tsx also imports
// useAppUpdateForegroundEffects from AppUpdateForeground.tsx).
//
// Transfer commands share one foreground mutex. The generated machine owns
// stage transitions. Only the background service publishes durable status.

import { useCallback, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Dialog, Toast } from '@onekeyhq/components';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import {
  Event as Outcome,
  State as TransferState,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { canInstallBundleFromUi } from '@onekeyhq/shared/src/appUpdate/policy';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  IDownloadPackageParams,
  IUpdateDownloadedEvent,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update';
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
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getRequestHeaders } from '@onekeyhq/shared/src/request/Interceptor';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';

import { failureOutcome, runTransferMachine } from './transferMachine';
import {
  asOptionalString,
  buildSoftwareUpdateParams,
  ensureUpdateAttemptId,
  getUpdateAttemptId,
  rotateUpdateAttemptId,
} from './updateAnalytics';
import {
  claimQueuedSettlementCallbackForCurrentSlot,
  hasPendingNativeOperation,
  retainDownloadMutexUntil,
  scheduleAfterPendingNativeOperation,
  withDownloadMutex,
} from './updateMutex';
import { DownloadGaveUpError, runDownloadWithRetry } from './updateRetry';
import { isShowToastError } from './updateStrategy';

const MIN_EXECUTION_DURATION = 3000; // 3 seconds minimum execution time

const BUNDLE_RESTART_LOCK_TIMEOUT_MS = 15_000;
const FOREGROUND_VERIFY_STAGE_TIMEOUT_MS = timerUtils.getTimeDurationMs({
  minute: 60,
});

const FOREGROUND_STAGE_TIMEOUT_CANCEL_GRACE_MS = 5000;

export function withForegroundStageTimeout<T>(
  operation: Promise<T>,
  step: 'downloadASC' | 'verifyASC' | 'verifyPackage',
  options?: {
    onTimeout?: () => Promise<void> | void;
    awaitOperationOnTimeout?: boolean;
  },
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let stageState: 'pending' | 'timedOut' | 'completed' = 'pending';
    const isCompleted = () => stageState === 'completed';
    const timerRef: { id?: ReturnType<typeof setTimeout> } = {};
    const operationSettled = operation.then(
      (value) => {
        const wasPending = stageState === 'pending';
        stageState = 'completed';
        if (wasPending) {
          clearTimeout(timerRef.id);
          resolve(value);
        }
      },
      (error: unknown) => {
        const wasPending = stageState === 'pending';
        stageState = 'completed';
        if (wasPending) {
          clearTimeout(timerRef.id);
          reject(error);
        }
      },
    );
    timerRef.id = setTimeout(() => {
      if (stageState !== 'pending') return;
      stageState = 'timedOut';
      const timeoutError = createUpdateError({
        code: EUpdateErrorCode.timeout,
        step,
      });
      void (async () => {
        const graceDeadline =
          Date.now() + FOREGROUND_STAGE_TIMEOUT_CANCEL_GRACE_MS;
        if (options?.onTimeout) {
          const safeCancel = Promise.resolve()
            .then(() => options.onTimeout?.())
            .catch((cancelError: unknown) => {
              defaultLogger.app.appUpdate.log(
                `withForegroundStageTimeout(${step}): onTimeout cancel failed: ${
                  cancelError instanceof Error
                    ? cancelError.message
                    : String(cancelError)
                }`,
              );
            });
          await Promise.race([
            safeCancel,
            timerUtils.wait(FOREGROUND_STAGE_TIMEOUT_CANCEL_GRACE_MS),
          ]);
        }
        if (options?.awaitOperationOnTimeout && !isCompleted()) {
          const remainingGraceMs = graceDeadline - Date.now();
          if (remainingGraceMs > 0) {
            await Promise.race([
              operationSettled,
              timerUtils.wait(remainingGraceMs),
            ]);
          }
        }
        reject(timeoutError);
      })();
    }, FOREGROUND_VERIFY_STAGE_TIMEOUT_MS);
    (timerRef.id as { unref?: () => void })?.unref?.();
  });
}

function createRetryBudgetOptions(targetKey: string) {
  return {
    getBudget: () =>
      backgroundApiProxy.serviceAppUpdate.getDownloadAttemptBudget({
        targetKey,
      }),
    recordAttempt: () =>
      backgroundApiProxy.serviceAppUpdate.recordDownloadAttempt({
        targetKey,
      }),
    resetBudget: () =>
      backgroundApiProxy.serviceAppUpdate.resetDownloadAttemptBudget({
        targetKey,
      }),
  };
}

async function requestRefreshedDownloadUrl(step: 'download' | 'verifyASC') {
  const refreshed =
    await backgroundApiProxy.serviceAppUpdate.refreshDownloadUrlForRetry();
  if (refreshed.transientError) {
    return {
      ok: false as const,
      outcome: {
        refreshed: false,
        retryableError: refreshed.refreshError ?? {
          code: EUpdateErrorCode.networkError,
          step,
        },
      },
    };
  }
  if (!refreshed.refreshed) {
    return { ok: false as const, outcome: false as const };
  }
  return { ok: true as const, data: refreshed };
}

enum EInstallPackageState {
  installing = 'installing',
  awaitingBundleRestart = 'awaitingBundleRestart',
}

let installPackageState: EInstallPackageState | undefined;
let bundleRestartLockTimer: ReturnType<typeof setTimeout> | undefined;

function clearBundleRestartLockTimer() {
  if (bundleRestartLockTimer) {
    clearTimeout(bundleRestartLockTimer);
    bundleRestartLockTimer = undefined;
  }
}

function setAwaitingBundleRestartLock() {
  installPackageState = EInstallPackageState.awaitingBundleRestart;
  clearBundleRestartLockTimer();
  // Auto-release if the restart event is lost across split runtimes or fails silently (V7).
  bundleRestartLockTimer = setTimeout(() => {
    bundleRestartLockTimer = undefined;
    if (installPackageState === EInstallPackageState.awaitingBundleRestart) {
      installPackageState = undefined;
    }
  }, BUNDLE_RESTART_LOCK_TIMEOUT_MS);
  (bundleRestartLockTimer as { unref?: () => void })?.unref?.();
}

export async function runWithInstallPackageLock(
  run: () => Promise<{ lockUntilRestart?: boolean } | void>,
): Promise<boolean> {
  if (installPackageState) return false;
  installPackageState = EInstallPackageState.installing;
  let lockUntilRestart = false;
  try {
    const result = await run();
    if (result?.lockUntilRestart) {
      setAwaitingBundleRestartLock();
      lockUntilRestart = true;
    }
    return true;
  } finally {
    if (!lockUntilRestart) {
      clearBundleRestartLockTimer();
      installPackageState = undefined;
    }
  }
}

// Release the lock even if its initiating screen has unmounted.
appEventBus.on(EAppEventBusNames.BundleUpdateRestartFailed, () => {
  if (installPackageState === EInstallPackageState.awaitingBundleRestart) {
    clearBundleRestartLockTimer();
    installPackageState = undefined;
  }
});

export function resetInstallPackageLockForTest() {
  clearBundleRestartLockTimer();
  installPackageState = undefined;
}

const diffFallbackTargets = new Set<string>();

function getDiffFallbackTargetKey(
  latestVersion?: string,
  bundleVersion?: string,
  sha256?: string,
  diffSha256?: string,
  diffSignature?: string,
): string {
  return `${latestVersion ?? ''}:${bundleVersion ?? ''}:${sha256 ?? ''}:${
    diffSha256 ?? ''
  }:${diffSignature ?? ''}`;
}

function isRecoverableVerifyASCStatus(
  status: EAppUpdateStatus | undefined,
): boolean {
  return (
    status === EAppUpdateStatus.verifyASC ||
    status === EAppUpdateStatus.verifyASCFailed
  );
}

function getVerifyASCTargetIdentity(
  info: IAppUpdateInfo | undefined,
  event?: IUpdateDownloadedEvent | null,
): string {
  const fileType = info ? getUpdateFileType(info) : undefined;
  const isJsBundle = fileType === EUpdateFileType.jsBundle;
  return [
    fileType ?? '',
    asOptionalString(info?.latestVersion) ??
      asOptionalString(event?.latestVersion) ??
      '',
    isJsBundle
      ? (asOptionalString(info?.jsBundleVersion) ??
        asOptionalString(event?.bundleVersion) ??
        '')
      : '',
    isJsBundle
      ? (asOptionalString(info?.jsBundle?.sha256) ??
        asOptionalString(event?.sha256) ??
        '')
      : (asOptionalString(info?.sha256) ??
        asOptionalString(event?.sha256) ??
        ''),
    isJsBundle
      ? (asOptionalString(info?.jsBundle?.diffSha256) ??
        asOptionalString(event?.diffSha256) ??
        '')
      : '',
    isJsBundle
      ? (asOptionalString(info?.jsBundle?.diffSignature) ??
        asOptionalString(event?.diffSignature) ??
        '')
      : '',
  ].join(':');
}

export function resetDiffFallbackTargetsForTest() {
  diffFallbackTargets.clear();
}

type ITransferOptions = {
  userInitiated?: boolean;
  onForceUpdate?: (version: string) => void;
};

type ICheckStep = 'downloadASC' | 'verifyASC' | 'verifyPackage';

async function verifySignature(
  params: NonNullable<IUpdateDownloadedEvent>,
  fileType: EUpdateFileType,
  skipGPGVerification: boolean,
) {
  const verifyTargetKey = `${asOptionalString(params.latestVersion) ?? ''}:${
    params.bundleVersion ?? fileType
  }`;
  const stageAbortController = new AbortController();
  let activeVerifyParams = {
    ...params,
    skipGPGVerification,
  };
  let activeVerifyCall: Promise<unknown> | undefined;
  await withForegroundStageTimeout(
    Promise.all([
      fileType === EUpdateFileType.jsBundle
        ? runDownloadWithRetry(
            () => {
              activeVerifyCall =
                BundleUpdate.verifyBundleASC(activeVerifyParams);
              return activeVerifyCall;
            },
            'verifyASC',
            {
              step: 'verifyASC',
              signal: stageAbortController.signal,
              ...createRetryBudgetOptions(verifyTargetKey),
              refreshUrl: async () => {
                const refreshed =
                  await requestRefreshedDownloadUrl('verifyASC');
                if (!refreshed.ok) return refreshed.outcome;
                const nextUrl = refreshed.data.jsBundleDownloadUrl;
                if (!nextUrl || nextUrl === activeVerifyParams.downloadUrl) {
                  return false;
                }
                activeVerifyParams = {
                  ...activeVerifyParams,
                  downloadUrl: nextUrl,
                };
                return true;
              },
            },
          )
        : AppUpdate.verifyASC(params),
      timerUtils.wait(MIN_EXECUTION_DURATION),
    ]),
    'verifyASC',
    fileType === EUpdateFileType.jsBundle
      ? {
          onTimeout: () => {
            // Abort further retries without calling clearDownload() so
            // resumable partial bytes and diff fallback metadata stay
            // intact, and retain mutex ownership until any in-flight
            // verifyBundleASC bridge call settles so resumes cannot collide.
            stageAbortController.abort();
            if (activeVerifyCall) {
              retainDownloadMutexUntil(activeVerifyCall);
            }
          },
          awaitOperationOnTimeout: true,
        }
      : undefined,
  );
}

async function getSkipGPGVerification(isJsBundle: boolean) {
  if (
    !isJsBundle ||
    !(await BundleUpdate.isSkipGpgVerificationAllowed().catch(() => false))
  )
    return false;
  return backgroundApiProxy.serviceDevSetting.getSkipBundleGPGVerification();
}

const noDiff = {
  diffDownloadUrl: undefined,
  diffFileSize: undefined,
  diffSha256: undefined,
  diffSignature: undefined,
};

// Retries refresh transport parameters without starting a second transfer.
async function downloadArtifact(
  params: IAppUpdateInfo,
  updateEvent: IUpdateDownloadedEvent,
  allowDiff: boolean,
): Promise<IUpdateDownloadedEvent> {
  const log = defaultLogger.app.appUpdate;
  const fileType = getUpdateFileType(params);
  const isJsBundle = fileType === EUpdateFileType.jsBundle;
  const { latestVersion, jsBundleVersion, jsBundle, downloadUrl } = params;

  const skipGPGVerification = await getSkipGPGVerification(isJsBundle);
  const headers = await getRequestHeaders();
  let activeDownloadParams: IDownloadPackageParams = {
    ...updateEvent,
    signature: isJsBundle ? asOptionalString(jsBundle?.signature) : undefined,
    latestVersion: asOptionalString(latestVersion),
    bundleVersion: isJsBundle ? asOptionalString(jsBundleVersion) : undefined,
    downloadUrl: isJsBundle
      ? asOptionalString(jsBundle?.downloadUrl)
      : asOptionalString(downloadUrl),
    fileSize: isJsBundle ? jsBundle?.fileSize : (params.fileSize ?? 0),
    sha256: isJsBundle
      ? asOptionalString(jsBundle?.sha256)
      : asOptionalString(params.sha256),
    sha512: isJsBundle ? undefined : asOptionalString(params.sha512),
    diffDownloadUrl: allowDiff
      ? asOptionalString(jsBundle?.diffDownloadUrl)
      : undefined,
    diffFileSize: allowDiff ? jsBundle?.diffFileSize : undefined,
    diffSha256: allowDiff ? asOptionalString(jsBundle?.diffSha256) : undefined,
    diffSignature: allowDiff
      ? asOptionalString(jsBundle?.diffSignature)
      : undefined,
    skipGPGVerification: isJsBundle ? skipGPGVerification : undefined,
    headers,
  };
  log.startDownload(activeDownloadParams);
  const targetKey = `${asOptionalString(latestVersion) ?? ''}:${
    activeDownloadParams.bundleVersion ?? fileType
  }`;
  const result = await runDownloadWithRetry(
    () =>
      fileType === EUpdateFileType.jsBundle
        ? BundleUpdate.downloadBundle(activeDownloadParams)
        : AppUpdate.downloadPackage(activeDownloadParams),
    'downloadPackage',
    {
      ...createRetryBudgetOptions(targetKey),
      refreshUrl: async () => {
        const refreshedResult = await requestRefreshedDownloadUrl('download');
        if (!refreshedResult.ok) return refreshedResult.outcome;
        const refreshed = refreshedResult.data;
        const freshUrl = isJsBundle
          ? refreshed.jsBundleDownloadUrl
          : refreshed.downloadUrl;
        if (!freshUrl) return false;
        if (allowDiff) {
          const complete = Boolean(
            refreshed.jsBundleDiffDownloadUrl &&
            refreshed.jsBundleDiffSha256 &&
            refreshed.jsBundleDiffSignature,
          );
          if (
            !complete ||
            refreshed.jsBundleDiffSha256 !== activeDownloadParams.diffSha256 ||
            refreshed.jsBundleDiffSignature !==
              activeDownloadParams.diffSignature
          ) {
            log.log(
              'downloadPackage refreshUrl: diff changed or withdrawn, clearing stale bytes',
            );
            await BundleUpdate.clearDownload();
          }
          const diff = complete
            ? {
                diffDownloadUrl: refreshed.jsBundleDiffDownloadUrl,
                diffFileSize: refreshed.jsBundleDiffFileSize,
                diffSha256: refreshed.jsBundleDiffSha256,
                diffSignature: refreshed.jsBundleDiffSignature,
              }
            : noDiff;
          activeDownloadParams = { ...activeDownloadParams, ...diff };
        }
        activeDownloadParams = {
          ...activeDownloadParams,
          downloadUrl: freshUrl,
          ...(!isJsBundle && {
            sha256: refreshed.sha256,
            sha512: refreshed.sha512,
            fileSize: refreshed.fileSize ?? 0,
          }),
        };
        return true;
      },
    },
  );
  if (result?.diffDownloadUrl && !activeDownloadParams.diffDownloadUrl) {
    // A full-only attempt must never reuse an old incremental receipt.
    throw createUpdateError({
      code: EUpdateErrorCode.integrityFailed,
      step: 'download',
    });
  }
  log.endDownload(result || {});
  if (!result) return undefined;
  // Request headers and developer flags must never enter the persisted receipt.
  const {
    headers: _headers,
    skipGPGVerification: _skip,
    ...artifact
  } = { ...activeDownloadParams, ...result };
  return {
    ...artifact,
    ...(isJsBundle && !result.diffDownloadUrl ? noDiff : undefined),
  };
}

function isCorruptedPackageError(error: IUpdateErrorDTO): boolean {
  return (
    error.code === EUpdateErrorCode.integrityFailed ||
    error.code === EUpdateErrorCode.securityRejected ||
    error.code === EUpdateErrorCode.incompatible
  );
}

const useDownloadPackageImpl = () => {
  const intl = useIntl();
  const navigation = useAppNavigation();

  const recoverAppShellPackage = useCallback(
    async ({
      fileType,
      error,
      showIncompleteDialog,
      forceJsBundleFallback = false,
    }: {
      fileType: EUpdateFileType;
      error: IUpdateErrorDTO;
      showIncompleteDialog: boolean;
      forceJsBundleFallback?: boolean;
    }): Promise<EAppUpdateStatus | undefined> => {
      const isDesktopAppShellInvalid =
        platformEnv.isDesktop &&
        (fileType === EUpdateFileType.appShell ||
          fileType === EUpdateFileType.jsBundle) &&
        error.code === EUpdateErrorCode.packageMissing;
      const isNativeMissingFile =
        Boolean(platformEnv.isNative) &&
        error.code === EUpdateErrorCode.packageMissing;

      if (!isDesktopAppShellInvalid && !isNativeMissingFile) {
        return undefined;
      }
      try {
        let info =
          await backgroundApiProxy.serviceAppUpdate.reconcileAppShellPackage(
            isNativeMissingFile || forceJsBundleFallback
              ? { forceMissing: true, allowJsBundle: true }
              : undefined,
          );
        if (
          isDesktopAppShellInvalid &&
          (info?.status === EAppUpdateStatus.ready ||
            info?.status === EAppUpdateStatus.manualInstall)
        ) {
          info =
            await backgroundApiProxy.serviceAppUpdate.reconcileAppShellPackage({
              forceMissing: true,
              allowJsBundle: true,
            });
        }
        const recoveredStatus =
          info?.status === EAppUpdateStatus.updateIncomplete ||
          info?.status === EAppUpdateStatus.notify
            ? info.status
            : undefined;
        if (
          showIncompleteDialog &&
          recoveredStatus === EAppUpdateStatus.updateIncomplete
        ) {
          appEventBus.emit(
            EAppEventBusNames.ShowAppUpdateIncompleteDialog,
            undefined,
          );
        }
        return recoveredStatus;
      } catch {
        defaultLogger.app.appUpdate.log(
          'recoverAppShellPackage: reconciliation failed',
        );
        return undefined;
      }
    },
    [],
  );

  const recoverCorruptedReadyPackage = useCallback(
    async ({
      error,
      expectedSnapshot,
    }: {
      error: IUpdateErrorDTO;
      expectedSnapshot?: IAppUpdateInfo;
    }): Promise<EAppUpdateStatus | undefined> => {
      if (!isCorruptedPackageError(error)) {
        return undefined;
      }
      try {
        const info = expectedSnapshot
          ? await backgroundApiProxy.serviceAppUpdate.invalidateCorruptedReadyPackage?.(
              error,
              expectedSnapshot,
            )
          : await backgroundApiProxy.serviceAppUpdate.invalidateCorruptedReadyPackage?.(
              error,
            );
        return info?.status === EAppUpdateStatus.verifyPackageFailed ||
          info?.status === EAppUpdateStatus.notify
          ? info.status
          : undefined;
      } catch {
        defaultLogger.app.appUpdate.log(
          'recoverCorruptedReadyPackage: invalidation failed',
        );
        return undefined;
      }
    },
    [],
  );

  const installPackage = useCallback(
    async (
      onSuccess: () => void,
      onFail: () => void,
      options?: {
        userInitiated?: boolean;
        installSource?: 'capsule' | 'legacy';
      },
    ) => {
      await runWithInstallPackageLock(async () => {
        let lockUntilRestart = false;
        let nativeInstallStarted = false;
        let recordedInstallSource = false;
        let installSourceSnapshot: IAppUpdateInfo | undefined;
        try {
          const data =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          const fileType = getUpdateFileType(data);
          const showToastError = isShowToastError(data.updateStrategy);
          if (
            platformEnv.isDesktop &&
            data.updateStrategy !== EUpdateStrategy.force &&
            !(await backgroundApiProxy.serviceAppUpdate.canRestartForUpdate())
          ) {
            return { lockUntilRestart: false };
          }
          ensureUpdateAttemptId();
          try {
            if (
              platformEnv.isDesktop &&
              fileType === EUpdateFileType.appShell &&
              options?.installSource &&
              data.latestVersion &&
              data.downloadUrl
            ) {
              installSourceSnapshot = data;
              await backgroundApiProxy.serviceAppUpdate.recordInstallSource(
                options.installSource,
                data.latestVersion,
                data.downloadUrl,
              );
              recordedInstallSource = true;
            }
            defaultLogger.app.appUpdate.startInstallPackage({
              fileType,
              data,
              installSource: options?.installSource,
              readyWaitMs: data.readyAt
                ? Math.max(0, Date.now() - data.readyAt)
                : undefined,
            });
            if (fileType === EUpdateFileType.jsBundle) {
              if (!data.downloadedEvent) {
                throw createUpdateError({
                  code: EUpdateErrorCode.packageMissing,
                  step: 'install',
                });
              }
              const live =
                await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
              if (
                !canInstallBundleFromUi(
                  data,
                  live,
                  String(platformEnv.bundleVersion || '0'),
                )
              )
                return { lockUntilRestart: false };
              await BundleUpdate.installBundle(data.downloadedEvent);
              lockUntilRestart = true;
            } else {
              const installStarted = await AppUpdate.installPackage({
                ...data,
                ...options,
              });
              if (!installStarted) {
                return { lockUntilRestart: false };
              }
              nativeInstallStarted = true;
            }
            defaultLogger.app.appUpdate.endInstallPackage(true);
            onSuccess();
          } catch (e: unknown) {
            const error = getUpdateError(e, 'install');
            if (error.code === EUpdateErrorCode.cancelled) {
              return { lockUntilRestart: false };
            }
            if (error.code === EUpdateErrorCode.installLocation) {
              await backgroundApiProxy.serviceAppUpdate.installLocationFailed(
                error,
              );
            }
            defaultLogger.app.appUpdate.endInstallPackage(
              false,
              createUpdateError(error),
            );
            defaultLogger.app.appUpdate.softwareUpdateResult({
              ...buildSoftwareUpdateParams(
                fileType,
                data,
                getUpdateAttemptId(),
              ),
              installSource: options?.installSource ?? data.installSource,
              status: 'failed',
              failedStep: 'install',
              errorCode: error.code,
              httpStatus: error.httpStatus,
            });
            void backgroundApiProxy.serviceAppUpdate.reportOtaInstallFailure?.(
              data,
              error,
            );
            const recoveredStatus = await recoverAppShellPackage({
              fileType,
              error,
              showIncompleteDialog: false,
            });
            if (recoveredStatus) {
              if (recoveredStatus === EAppUpdateStatus.updateIncomplete) {
                onFail();
              } else if (showToastError && options?.userInitiated) {
                Toast.error({
                  title: intl.formatMessage({
                    id:
                      getUpdateErrorI18nKey(error) ??
                      ETranslations.global_update_failed,
                  }),
                });
              }
            } else if (error.code === EUpdateErrorCode.packageMissing) {
              onFail();
            } else {
              await recoverCorruptedReadyPackage({
                error,
                expectedSnapshot: data,
              });
              if (showToastError) {
                Toast.error({
                  title: intl.formatMessage({
                    id:
                      getUpdateErrorI18nKey(error) ??
                      ETranslations.global_update_failed,
                  }),
                });
              }
            }
          }
          return { lockUntilRestart };
        } finally {
          if (
            recordedInstallSource &&
            !nativeInstallStarted &&
            options?.installSource &&
            installSourceSnapshot?.latestVersion &&
            installSourceSnapshot.downloadUrl
          ) {
            await backgroundApiProxy.serviceAppUpdate.restoreInstallSource(
              options.installSource,
              installSourceSnapshot.installSource,
              installSourceSnapshot.latestVersion,
              installSourceSnapshot.downloadUrl,
            );
          }
        }
      });
    },
    [intl, recoverAppShellPackage, recoverCorruptedReadyPackage],
  );

  const runTransfer = useCallback(
    async (entry: 'download' | ICheckStep, options?: ITransferOptions) => {
      const service = backgroundApiProxy.serviceAppUpdate;
      const log = defaultLogger.app.appUpdate;
      let params: IAppUpdateInfo;
      let fileType: EUpdateFileType;
      let isDesktopAppShell: boolean;
      let isJsBundle: boolean;
      let desktopPrepare: boolean;
      let attemptId: string | undefined;
      let allowDiff = false;
      let stageInfo: IAppUpdateInfo | undefined;
      let receipt: IUpdateDownloadedEvent;
      const report: {
        failure?: { step: ICheckStep; error: IUpdateErrorDTO };
        fullOnly?: boolean;
      } = {};

      // Only translate the native result here. The machine alone selects the
      // next action, including DisableDiff and the handoff to PrepareTarget.
      function admit(step: ICheckStep) {
        const resume = entry === step;
        switch (step) {
          case 'downloadASC':
            return service.downloadASC(resume, attemptId);
          case 'verifyASC':
            return service.verifyASC(resume, attemptId);
          case 'verifyPackage':
            return service.verifyPackage(resume, attemptId);
        }
      }

      async function check(step: ICheckStep) {
        receipt = undefined;
        stageInfo = params;
        try {
          if (entry !== step) stageInfo = await service.getUpdateInfo();
          if (
            getUpdateFileType(stageInfo) !== fileType ||
            stageInfo.latestVersion !== params.latestVersion ||
            stageInfo.jsBundleVersion !== params.jsBundleVersion ||
            stageInfo.status === EAppUpdateStatus.done ||
            stageInfo.status === EAppUpdateStatus.ready ||
            stageInfo.status === EAppUpdateStatus.notify
          )
            return Outcome.Superseded;
          ensureUpdateAttemptId();
          receipt = await service.getDownloadEvent();
          if (!receipt) {
            if (isDesktopAppShell && !(await admit(step)))
              return Outcome.Rejected;
            report.failure = {
              step,
              error: { code: EUpdateErrorCode.packageMissing, step },
            };
            return Outcome.Missing;
          }
          const skip = await getSkipGPGVerification(isJsBundle);
          if (!(await admit(step))) return Outcome.Rejected;
          if (step === 'verifyASC') {
            log.startVerifyASC(receipt);
            await verifySignature(receipt, fileType, skip);
            log.endVerifyASC(true);
          } else {
            const fetch = step === 'downloadASC';
            if (fetch) log.startDownloadASC(receipt);
            else log.startVerifyPackage(receipt);
            const bundle = { ...receipt, skipGPGVerification: skip };
            let operation: Promise<unknown>;
            if (fetch) {
              operation = isJsBundle
                ? BundleUpdate.downloadBundleASC(bundle)
                : AppUpdate.downloadASC(receipt);
            } else {
              operation = isJsBundle
                ? BundleUpdate.verifyBundle(bundle)
                : AppUpdate.verifyPackage(receipt);
            }
            await withForegroundStageTimeout(
              Promise.all([operation, timerUtils.wait(MIN_EXECUTION_DURATION)]),
              step,
            );
            if (fetch) log.endDownloadASC(true);
            else if (desktopPrepare) log.endVerifyPackage(true);
          }
          return null;
        } catch (e) {
          const cause =
            e instanceof DownloadGaveUpError && step === 'verifyASC'
              ? (e.downloadCause ??
                ((e.reason === 'maxAttempts' || e.reason === 'deadline') &&
                stageInfo.status === EAppUpdateStatus.verifyASCFailed &&
                stageInfo.updateError?.step === step
                  ? createUpdateError(stageInfo.updateError)
                  : e))
              : e;
          const error = getUpdateError(cause, step);
          report.failure = { step, error };
          if (error.code === EUpdateErrorCode.packageMissing)
            return Outcome.Missing;
          return failureOutcome(error);
        }
      }

      async function verify(step: 'verifyASC' | 'verifyPackage') {
        const result = await check(step);
        if (
          result === Outcome.Missing &&
          report.failure?.error.step === step &&
          isJsBundle &&
          (receipt?.diffDownloadUrl || receipt?.diffSha256)
        ) {
          return Outcome.DiffMissing;
        }
        return result;
      }

      const state = await runTransferMachine({
        async onReadTransfer() {
          params = await service.getUpdateInfo();
          const targetVersion = params.latestVersion;
          isDesktopAppShell =
            Boolean(platformEnv.isDesktop) &&
            getUpdateFileType(params) === EUpdateFileType.appShell;
          if (entry === 'download' && options?.userInitiated) {
            params = await service.prepareUserUpdateRetry(
              isDesktopAppShell ? { refreshRelease: false } : undefined,
            );
          }
          if (entry === 'download' && isDesktopAppShell) {
            const checkResult =
              await service.verifyDesktopAppShellBeforeDownload({
                latestVersion: targetVersion,
                isManualCheck: options?.userInitiated,
              });
            if (!checkResult.allowed) {
              if (checkResult.forceUpdateVersion) {
                options?.onForceUpdate?.(checkResult.forceUpdateVersion);
              }
              return Outcome.Rejected;
            }
            params = checkResult?.updateInfo ?? params;
          }

          fileType = getUpdateFileType(params);
          isJsBundle = fileType === EUpdateFileType.jsBundle;
          desktopPrepare =
            isDesktopAppShell &&
            params.updateStrategy !== EUpdateStrategy.force;
          attemptId = params.currentUpdateAttemptId;
          switch (entry) {
            case 'download':
              return Outcome.BeginDownload;
            case 'downloadASC':
              return Outcome.ResumeFetch;
            case 'verifyASC':
              return Outcome.ResumeVerify;
            case 'verifyPackage':
              return Outcome.ResumePackage;
          }
        },
        async onReadArtifact() {
          const bundle = params.jsBundle;
          const key = getDiffFallbackTargetKey(
            params.latestVersion,
            params.jsBundleVersion,
            bundle?.sha256,
            bundle?.diffSha256,
            bundle?.diffSignature,
          );
          allowDiff = Boolean(
            isJsBundle &&
            bundle?.diffDownloadUrl &&
            !diffFallbackTargets.has(key),
          );
          return allowDiff ? Outcome.DiffEligible : Outcome.FullOnly;
        },
        async onDownloadPackage() {
          attemptId = rotateUpdateAttemptId();
          const softwareUpdateParams = buildSoftwareUpdateParams(
            fileType,
            params,
            attemptId,
          );
          log.softwareUpdateStarted(softwareUpdateParams);
          log.startCheckForUpdates(fileType, params.updateStrategy);
          const showToastError = isShowToastError(params.updateStrategy);
          try {
            const updateEvent = await service.getDownloadEvent();
            const canStart = await service.downloadPackage(
              isDesktopAppShell
                ? {
                    latestVersion: params.latestVersion,
                    updateStrategy: params.updateStrategy,
                    downloadUrl: params.downloadUrl,
                    sha256: params.sha256,
                    sha512: params.sha512,
                    fileSize: params.fileSize,
                  }
                : undefined,
              attemptId,
            );
            if (!canStart) {
              return Outcome.Rejected;
            }
            const result = await downloadArtifact(
              params,
              updateEvent,
              allowDiff,
            );
            if (!result) {
              await service.downloadPackageFailed(
                {
                  code: EUpdateErrorCode.unknown,
                  step: 'download',
                },
                { attemptId },
              );
              return Outcome.ActionFailed;
            }
            const recorded = await service.updateDownloadedEvent(
              result,
              attemptId,
            );
            if (!recorded) return Outcome.Superseded;
            return isJsBundle && result.diffDownloadUrl
              ? Outcome.DiffDownloaded
              : Outcome.FullDownloaded;
          } catch (e) {
            const failureSource =
              e instanceof DownloadGaveUpError &&
              (e.reason === 'maxAttempts' || e.reason === 'deadline') &&
              e.downloadCause === undefined &&
              params.status === EAppUpdateStatus.downloadPackageFailed &&
              params.updateError?.step === 'download'
                ? createUpdateError(params.updateError)
                : e;
            const error = getUpdateError(failureSource, 'download');
            if (error.code === EUpdateErrorCode.cancelled) {
              await service.cancelInFlightUpdate?.({
                attemptId,
                latestVersion: params.latestVersion,
                jsBundleVersion: params.jsBundleVersion,
              });
              return Outcome.Cancelled;
            }
            log.softwareUpdateResult({
              ...softwareUpdateParams,
              status: 'failed',
              failedStep: 'download',
              errorCode: error.code,
              httpStatus: error.httpStatus,
            });
            if (e instanceof DownloadGaveUpError) {
              // §5.11 definitive give-up: the service-instance budget is spent (or
              // the single-stream fallback itself failed). Surface a terminal
              // failure for this bg service instance; a cold restart starts fresh.
              log.log(
                `downloadPackage: OCDS §5.11 terminal give-up reason=${e.reason}`,
              );
            }
            await service.downloadPackageFailed(error, {
              terminal: e instanceof DownloadGaveUpError,
              attemptId,
            });
            if (showToastError) {
              Toast.error({
                title: intl.formatMessage({
                  id:
                    getUpdateErrorI18nKey(error) ??
                    ETranslations.global_update_failed,
                }),
              });
            }
            const outcome = failureOutcome(error);
            return e instanceof DownloadGaveUpError &&
              outcome === Outcome.Transient
              ? Outcome.ActionFailed
              : outcome;
          }
        },
        async onFetchSignature() {
          return (await check('downloadASC')) ?? Outcome.Fetched;
        },
        async onVerifySignature() {
          return (await verify('verifyASC')) ?? Outcome.SignatureValid;
        },
        async onCheckPackage() {
          return (await verify('verifyPackage')) ?? Outcome.PackageValid;
        },
        async onDisableDiff() {
          const live = await service.getUpdateInfo();
          if (
            !receipt ||
            !report.failure ||
            !stageInfo ||
            live.status !== EAppUpdateStatus[report.failure.step] ||
            (receipt.latestVersion &&
              receipt.latestVersion !== live.latestVersion) ||
            (receipt.bundleVersion &&
              String(receipt.bundleVersion) !== String(live.jsBundleVersion)) ||
            getVerifyASCTargetIdentity(live) !==
              getVerifyASCTargetIdentity(stageInfo) ||
            live.currentUpdateAttemptId !== stageInfo.currentUpdateAttemptId
          ) {
            report.failure = undefined;
            return Outcome.Superseded;
          }
          const key = getDiffFallbackTargetKey(
            receipt.latestVersion ?? stageInfo.latestVersion,
            receipt.bundleVersion ?? stageInfo.jsBundleVersion,
            receipt.sha256 ?? stageInfo.jsBundle?.sha256,
            receipt.diffSha256 ?? stageInfo.jsBundle?.diffSha256,
            receipt.diffSignature ?? stageInfo.jsBundle?.diffSignature,
          );
          try {
            await BundleUpdate.clearDownload();
          } catch (e) {
            const error = getUpdateError(e, 'cleanup');
            report.failure = { step: report.failure.step, error };
            return failureOutcome(error);
          }
          diffFallbackTargets.add(key);
          report.fullOnly = true;
          return Outcome.Marked;
        },
        async onPrepareTarget() {
          try {
            if (!(await service.readyToInstall(attemptId)))
              return Outcome.Rejected;
            if (!desktopPrepare) log.endVerifyPackage(true);
            return Outcome.Published;
          } catch (e) {
            const error = getUpdateError(
              e,
              desktopPrepare ? 'install' : 'verifyPackage',
            );
            report.failure = { step: 'verifyPackage', error };
            return failureOutcome(error);
          }
        },
      });

      if (!report.failure || !stageInfo) return;
      const { step, error } = report.failure;
      if (state === TransferState.Paused) {
        await service.cancelInFlightUpdate?.({
          attemptId,
          latestVersion: stageInfo.latestVersion,
          jsBundleVersion: stageInfo.jsBundleVersion,
        });
        return;
      }
      if (receipt) {
        const reason = createUpdateError(error);
        if (step === 'downloadASC') log.endDownloadASC(false, reason);
        else if (step === 'verifyASC') log.endVerifyASC(false, reason);
        else if (error.step !== 'install') log.endVerifyPackage(false, reason);
        log.softwareUpdateResult({
          ...buildSoftwareUpdateParams(
            getUpdateFileType(stageInfo),
            stageInfo,
            getUpdateAttemptId(),
          ),
          status: 'failed',
          failedStep: error.step === 'install' ? 'install' : step,
          errorCode: error.code,
          httpStatus: error.httpStatus,
        });
      }
      if (
        state === TransferState.Recovery &&
        (await recoverAppShellPackage({
          fileType: getUpdateFileType(stageInfo),
          error,
          showIncompleteDialog: true,
          forceJsBundleFallback: report.fullOnly,
        }))
      )
        return;
      if (step === 'verifyPackage')
        await service.verifyPackageFailed(error, attemptId);
      else if (step === 'verifyASC')
        await service.verifyASCFailed(error, attemptId);
      else await service.downloadASCFailed(error, attemptId);
    },
    [intl, recoverAppShellPackage],
  );

  const createPendingMutexTimeoutHandler = useCallback(
    (
      step: 'download' | 'downloadASC' | 'verifyASC' | 'verifyPackage',
      showToastOnBlocked = false,
    ) =>
      () => {
        defaultLogger.app.appUpdate.log(
          `${step}: blocked by unsettled prior native update operation after bounded wait; preserving resume artifacts`,
        );
        if (showToastOnBlocked) {
          Toast.error({
            title: intl.formatMessage({
              id:
                getUpdateErrorI18nKey({
                  code: EUpdateErrorCode.timeout,
                  step,
                }) ?? ETranslations.global_update_failed,
            }),
          });
        }
      },
    [intl],
  );

  const verifyPackage = useCallback(
    () =>
      withDownloadMutex(() => runTransfer('verifyPackage'), {
        onPendingTimeout: createPendingMutexTimeoutHandler('verifyPackage'),
      }),
    [createPendingMutexTimeoutHandler, runTransfer],
  );

  const resumePendingVerifyASC = useCallback(
    async (expectedTarget: string) => {
      // Preflight outside the mutex so an obviously stale callback never even
      // occupies the shared download/verify slot.
      const preflightInfo =
        await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
      const preflightEvent =
        await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
      if (
        !isRecoverableVerifyASCStatus(preflightInfo?.status) ||
        !preflightEvent ||
        getVerifyASCTargetIdentity(preflightInfo, preflightEvent) !==
          expectedTarget
      ) {
        defaultLogger.app.appUpdate.log(
          `verifyASC: skipping late settlement recovery during preflight because status=${preflightInfo?.status} or target changed`,
        );
        return;
      }
      await withDownloadMutex(
        async () => {
          const currentInfo =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          const currentEvent =
            await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
          if (
            !isRecoverableVerifyASCStatus(currentInfo?.status) ||
            !currentEvent ||
            getVerifyASCTargetIdentity(currentInfo, currentEvent) !==
              expectedTarget
          ) {
            defaultLogger.app.appUpdate.log(
              `verifyASC: skipping late settlement recovery because status=${currentInfo?.status} or target changed`,
            );
            return 'skipped';
          }
          await runTransfer('verifyASC');
          return 'executed';
        },
        { isDeferredRecovery: true },
      );
    },
    [runTransfer],
  );

  const verifyASC = useCallback(
    () =>
      withDownloadMutex(() => runTransfer('verifyASC'), {
        onPendingTimeout: async () => {
          defaultLogger.app.appUpdate.log(
            'verifyASC: blocked by unsettled prior native update operation after bounded wait; preserving resume artifacts',
          );
          const snapshotInfo =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          const snapshotEvent =
            await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
          if (
            !isRecoverableVerifyASCStatus(snapshotInfo?.status) ||
            !snapshotEvent
          ) {
            defaultLogger.app.appUpdate.log(
              `verifyASC: skipping deferred recovery registration because status=${snapshotInfo?.status}`,
            );
            return;
          }
          const expectedTarget = getVerifyASCTargetIdentity(
            snapshotInfo,
            snapshotEvent,
          );
          if (!hasPendingNativeOperation()) {
            claimQueuedSettlementCallbackForCurrentSlot();
            await runTransfer('verifyASC');
            return;
          }
          scheduleAfterPendingNativeOperation(() => {
            void resumePendingVerifyASC(expectedTarget);
          });
        },
      }),
    [resumePendingVerifyASC, runTransfer],
  );

  const downloadASC = useCallback(
    () =>
      withDownloadMutex(() => runTransfer('downloadASC'), {
        onPendingTimeout: createPendingMutexTimeoutHandler('downloadASC'),
      }),
    [createPendingMutexTimeoutHandler, runTransfer],
  );

  const downloadPackage = useCallback(
    (options?: ITransferOptions) =>
      withDownloadMutex(() => runTransfer('download', options), {
        onPendingTimeout: createPendingMutexTimeoutHandler(
          'download',
          Boolean(options?.userInitiated),
        ),
      }),
    [createPendingMutexTimeoutHandler, runTransfer],
  );

  const resetToInComplete = useCallback(async () => {
    await backgroundApiProxy.serviceAppUpdate.resetToInComplete();
  }, []);

  const showUpdateInCompleteDialog = useCallback(
    ({
      onConfirm,
      onCancel,
    }: {
      onConfirm?: () => void;
      onCancel?: () => void;
    }) => {
      Dialog.show({
        title: intl.formatMessage({
          id: ETranslations.update_update_incomplete_text,
        }),
        icon: 'InfoCircleOutline',
        description: intl.formatMessage({
          id: ETranslations.update_update_incomplete_package_missing_desc,
        }),
        onConfirmText: intl.formatMessage({
          id: ETranslations.update_update_now,
        }),
        onConfirm: () => {
          void downloadPackage({ userInitiated: true });
          onConfirm?.();
        },
        onCancelText: intl.formatMessage({
          id: ETranslations.global_later,
        }),
        onCancel: () => {
          void resetToInComplete();
          onCancel?.();
        },
      });
    },
    [downloadPackage, intl, resetToInComplete],
  );

  const manualInstallPackage = useCallback(async () => {
    await runWithInstallPackageLock(async () => {
      let lockUntilRestart = false;
      const initialUpdateInfo =
        await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
      const params =
        await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
      const fileType = getUpdateFileType(initialUpdateInfo);
      try {
        defaultLogger.app.appUpdate.startManualInstallPackage(params);
        if (!params) {
          throw createUpdateError({
            code: EUpdateErrorCode.packageMissing,
            step: 'install',
          });
        }
        if (fileType === EUpdateFileType.jsBundle) {
          const live =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          if (
            !canInstallBundleFromUi(
              initialUpdateInfo,
              live,
              String(platformEnv.bundleVersion || '0'),
              params,
            )
          )
            return { lockUntilRestart: false };
          await BundleUpdate.installBundle(params);
          lockUntilRestart = true;
        } else {
          await AppUpdate.manualInstallPackage({
            ...params,
            buildNumber: String(platformEnv.buildNumber || 1),
          });
        }
        defaultLogger.app.appUpdate.endManualInstallPackage(true);
      } catch (e) {
        const error = getUpdateError(e, 'install');
        if (error.code === EUpdateErrorCode.cancelled) {
          return { lockUntilRestart: false };
        }
        defaultLogger.app.appUpdate.endManualInstallPackage(
          false,
          createUpdateError(error),
        );
        const appUpdateInfo =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        void backgroundApiProxy.serviceAppUpdate.reportOtaInstallFailure?.(
          appUpdateInfo,
          error,
        );
        const recoveredStatus = await recoverAppShellPackage({
          fileType,
          error,
          showIncompleteDialog: false,
        });
        if (recoveredStatus) {
          if (recoveredStatus === EAppUpdateStatus.updateIncomplete) {
            showUpdateInCompleteDialog({
              onConfirm: () => {
                navigation.popStack();
              },
            });
          }
          return { lockUntilRestart: false };
        }
        const corruptedStatus = await recoverCorruptedReadyPackage({
          error,
          expectedSnapshot: initialUpdateInfo,
        });
        if (corruptedStatus === EAppUpdateStatus.notify) {
          return { lockUntilRestart: false };
        }
        Toast.error({
          title: intl.formatMessage({
            id:
              getUpdateErrorI18nKey(error) ??
              ETranslations.global_update_failed,
          }),
        });
        if (!corruptedStatus) {
          await backgroundApiProxy.serviceAppUpdate.resetToInComplete();
        }
        showUpdateInCompleteDialog({
          onConfirm: () => {
            navigation.popStack();
          },
        });
      }
      return { lockUntilRestart };
    });
  }, [
    intl,
    navigation,
    recoverAppShellPackage,
    recoverCorruptedReadyPackage,
    showUpdateInCompleteDialog,
  ]);

  return useMemo(
    () => ({
      downloadPackage,
      verifyPackage,
      verifyASC,
      downloadASC,
      resetToInComplete,
      installPackage,
      manualInstallPackage,
      showUpdateInCompleteDialog,
    }),
    [
      downloadPackage,
      verifyPackage,
      verifyASC,
      downloadASC,
      resetToInComplete,
      installPackage,
      manualInstallPackage,
      showUpdateInCompleteDialog,
    ],
  );
};

type IUseDownloadPackageReturn = ReturnType<typeof useDownloadPackageImpl>;

const NOOP_WEB_DOWNLOAD_PACKAGE: IUseDownloadPackageReturn = {
  downloadPackage: async () => undefined,
  verifyPackage: async () => undefined,
  verifyASC: async () => undefined,
  downloadASC: async () => undefined,
  resetToInComplete: async () => undefined,
  installPackage: async () => undefined,
  manualInstallPackage: async () => undefined,
  showUpdateInCompleteDialog: () => undefined,
};

const useDownloadPackageWebStub = (): IUseDownloadPackageReturn =>
  NOOP_WEB_DOWNLOAD_PACKAGE;

// Web has no native/desktop AppUpdate or BundleUpdate runtime (auto-update/index.ts
// exports no-op stubs); folding platformEnv.isWeb at build time lets Rspack
// dead-code-eliminate the OTA downloader from the Web cold-start bundle.
export const useDownloadPackage = platformEnv.isWeb
  ? useDownloadPackageWebStub
  : useDownloadPackageImpl;
