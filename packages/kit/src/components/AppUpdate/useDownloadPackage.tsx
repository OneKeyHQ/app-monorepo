// useDownloadPackage hook — extracted from useAppUpdate.tsx so that
// AppUpdateForeground.tsx can import it without going through useAppUpdate
// (which would close a require cycle, since useAppUpdate.tsx also imports
// useAppUpdateForegroundEffects from AppUpdateForeground.tsx).
//
// This is the orchestration layer for the bundle / app update flow:
// downloadPackage → downloadASC → verifyASC → verifyPackage → readyToInstall,
// plus installPackage / manualInstallPackage / showUpdateInCompleteDialog.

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
  type TUpdateErrorStep,
  createUpdateError,
  getUpdateError,
  getUpdateErrorI18nKey,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { getRequestHeaders } from '@onekeyhq/shared/src/request/Interceptor';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';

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

async function markDiffFallbackIfPackageMissing({
  fileType,
  error,
  params,
  appUpdateInfo,
}: {
  fileType: EUpdateFileType;
  error: IUpdateErrorDTO;
  params?: IUpdateDownloadedEvent;
  appUpdateInfo?: IAppUpdateInfo;
}): Promise<boolean> {
  const isDiffEnabled = Boolean(
    params?.diffDownloadUrl ||
    params?.diffSha256 ||
    appUpdateInfo?.jsBundle?.diffDownloadUrl ||
    appUpdateInfo?.jsBundle?.diffSha256,
  );
  if (
    fileType === EUpdateFileType.jsBundle &&
    error.code === EUpdateErrorCode.packageMissing &&
    isDiffEnabled
  ) {
    const targetKey = getDiffFallbackTargetKey(
      params?.latestVersion ?? appUpdateInfo?.latestVersion,
      params?.bundleVersion ?? appUpdateInfo?.jsBundleVersion,
      params?.sha256 ?? appUpdateInfo?.jsBundle?.sha256,
      params?.diffSha256 ?? appUpdateInfo?.jsBundle?.diffSha256,
      params?.diffSignature ?? appUpdateInfo?.jsBundle?.diffSignature,
    );
    diffFallbackTargets.add(targetKey);
    defaultLogger.app.appUpdate.log(
      `markDiffFallbackIfPackageMissing: forcing full-bundle fallback for ${targetKey} (step=${error.step})`,
    );
    await BundleUpdate.clearDownload?.().catch((clearError: unknown) => {
      defaultLogger.app.appUpdate.log(
        `markDiffFallbackIfPackageMissing: clearDownload failed for ${targetKey}: ${
          clearError instanceof Error ? clearError.message : String(clearError)
        }`,
      );
    });
    return true;
  }
  return false;
}

function getFailure(error: unknown, step: TUpdateErrorStep): IUpdateErrorDTO {
  return getUpdateError(error, step);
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

  const getFileTypeFromUpdateInfo = useCallback(async () => {
    const appUpdateInfo =
      await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
    return getUpdateFileType(appUpdateInfo);
  }, []);

  const getSkipGPGVerification = useCallback(
    async (isJsBundle: boolean): Promise<boolean> => {
      if (!isJsBundle) {
        return false;
      }
      const isSkipGpgVerificationAllowed =
        await BundleUpdate.isSkipGpgVerificationAllowed().catch(() => false);
      if (!isSkipGpgVerificationAllowed) {
        return false;
      }
      return backgroundApiProxy.serviceDevSetting.getSkipBundleGPGVerification();
    },
    [],
  );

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
          if (data.status !== EAppUpdateStatus.ready) {
            defaultLogger.app.appUpdate.log(
              `installPackage: skipping because status=${String(data.status)}`,
            );
            return { lockUntilRestart: false };
          }
          const fileType = getUpdateFileType(data);
          const showToastError = isShowToastError(data.updateStrategy);
          let didAsyncPrecheck = false;
          if (
            platformEnv.isDesktop &&
            data.updateStrategy !== EUpdateStrategy.force
          ) {
            didAsyncPrecheck = true;
            if (
              !(await backgroundApiProxy.serviceAppUpdate.canRestartForUpdate())
            ) {
              return { lockUntilRestart: false };
            }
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
              didAsyncPrecheck = true;
              installSourceSnapshot = data;
              await backgroundApiProxy.serviceAppUpdate.recordInstallSource(
                options.installSource,
                data.latestVersion,
                data.downloadUrl,
              );
              recordedInstallSource = true;
            }
            if (didAsyncPrecheck) {
              const currentData =
                await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
              const isSameTarget =
                currentData.status === EAppUpdateStatus.ready &&
                currentData.latestVersion === data.latestVersion &&
                currentData.jsBundleVersion === data.jsBundleVersion &&
                currentData.downloadUrl === data.downloadUrl &&
                currentData.jsBundle?.sha256 === data.jsBundle?.sha256 &&
                currentData.jsBundle?.signature === data.jsBundle?.signature &&
                currentData.downloadedEvent?.latestVersion ===
                  data.downloadedEvent?.latestVersion &&
                currentData.downloadedEvent?.bundleVersion ===
                  data.downloadedEvent?.bundleVersion &&
                currentData.downloadedEvent?.downloadUrl ===
                  data.downloadedEvent?.downloadUrl &&
                currentData.downloadedEvent?.sha256 ===
                  data.downloadedEvent?.sha256 &&
                currentData.downloadedEvent?.signature ===
                  data.downloadedEvent?.signature;
              if (!isSameTarget) {
                defaultLogger.app.appUpdate.log(
                  `installPackage: aborting because target or status changed during precheck (status=${String(
                    currentData.status,
                  )})`,
                );
                return { lockUntilRestart: false };
              }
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
            const error = getFailure(e, 'install');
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

  const verifyPackageInternal = useCallback(async () => {
    const appUpdateInfo =
      await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
    if (
      appUpdateInfo.status === EAppUpdateStatus.notify ||
      appUpdateInfo.status === EAppUpdateStatus.done ||
      appUpdateInfo.status === EAppUpdateStatus.ready
    ) {
      defaultLogger.app.appUpdate.log(
        `verifyPackage: skipping stale verification because status=${appUpdateInfo.status}`,
      );
      return;
    }

    const fileType = getUpdateFileType(appUpdateInfo);
    const isDesktopPackage =
      platformEnv.isDesktop &&
      fileType === EUpdateFileType.appShell &&
      appUpdateInfo.updateStrategy !== EUpdateStrategy.force;
    let packageVerified = false;
    let params: IUpdateDownloadedEvent;
    ensureUpdateAttemptId();
    try {
      params = await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
      if (!params) {
        if (platformEnv.isDesktop && fileType === EUpdateFileType.appShell) {
          await backgroundApiProxy.serviceAppUpdate.verifyPackage();
        }
        const recoveredStatus = await recoverAppShellPackage({
          fileType,
          error: {
            code: EUpdateErrorCode.packageMissing,
            step: 'verifyPackage',
          },
          showIncompleteDialog: true,
        });
        if (recoveredStatus) {
          return;
        }
        await backgroundApiProxy.serviceAppUpdate.verifyPackageFailed({
          code: EUpdateErrorCode.packageMissing,
          step: 'verifyPackage',
        });
        return;
      }
      const skipGPGVerification = await getSkipGPGVerification(
        fileType === EUpdateFileType.jsBundle,
      );
      defaultLogger.app.appUpdate.startVerifyPackage(params);
      await backgroundApiProxy.serviceAppUpdate.verifyPackage();
      await withForegroundStageTimeout(
        Promise.all([
          fileType === EUpdateFileType.jsBundle
            ? BundleUpdate.verifyBundle({
                ...params,
                skipGPGVerification,
              })
            : AppUpdate.verifyPackage(params),
          timerUtils.wait(MIN_EXECUTION_DURATION),
        ]),
        'verifyPackage',
      );
      packageVerified = true;
      if (isDesktopPackage) defaultLogger.app.appUpdate.endVerifyPackage(true);
      await backgroundApiProxy.serviceAppUpdate.readyToInstall();
      if (!isDesktopPackage) defaultLogger.app.appUpdate.endVerifyPackage(true);
    } catch (e) {
      const installStageFailure = isDesktopPackage && packageVerified;
      const error = getFailure(
        e,
        installStageFailure ? 'install' : 'verifyPackage',
      );
      if (error.code === EUpdateErrorCode.cancelled) {
        await backgroundApiProxy.serviceAppUpdate.cancelInFlightUpdate?.({
          latestVersion: appUpdateInfo.latestVersion,
          jsBundleVersion: appUpdateInfo.jsBundleVersion,
        });
        return;
      }
      if (!installStageFailure) {
        defaultLogger.app.appUpdate.endVerifyPackage(
          false,
          createUpdateError(error),
        );
      }
      defaultLogger.app.appUpdate.softwareUpdateResult({
        ...buildSoftwareUpdateParams(
          fileType,
          appUpdateInfo,
          getUpdateAttemptId(),
        ),
        status: 'failed',
        failedStep: installStageFailure ? 'install' : 'verifyPackage',
        errorCode: error.code,
        httpStatus: error.httpStatus,
      });
      if (installStageFailure) {
        await backgroundApiProxy.serviceAppUpdate.verifyPackageFailed(error);
        return;
      }
      const markedDiffFallback = await markDiffFallbackIfPackageMissing({
        fileType,
        error,
        params,
        appUpdateInfo,
      });
      const recoveredStatus = await recoverAppShellPackage({
        fileType,
        error,
        showIncompleteDialog: true,
        forceJsBundleFallback: markedDiffFallback,
      });
      if (recoveredStatus) {
        return;
      }
      await backgroundApiProxy.serviceAppUpdate.verifyPackageFailed(error);
    }
  }, [getSkipGPGVerification, recoverAppShellPackage]);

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
      withDownloadMutex(() => verifyPackageInternal(), {
        onPendingTimeout: createPendingMutexTimeoutHandler('verifyPackage'),
      }),
    [createPendingMutexTimeoutHandler, verifyPackageInternal],
  );

  const verifyASCInternal = useCallback(async () => {
    const preVerifyUpdateInfo =
      await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
    if (
      preVerifyUpdateInfo.status === EAppUpdateStatus.notify ||
      preVerifyUpdateInfo.status === EAppUpdateStatus.done ||
      preVerifyUpdateInfo.status === EAppUpdateStatus.ready
    ) {
      defaultLogger.app.appUpdate.log(
        `verifyASC: skipping stale verification because status=${preVerifyUpdateInfo.status}`,
      );
      return;
    }
    const fileType = getUpdateFileType(preVerifyUpdateInfo);
    let params: IUpdateDownloadedEvent;
    ensureUpdateAttemptId();
    try {
      params = await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
      if (!params) {
        if (platformEnv.isDesktop && fileType === EUpdateFileType.appShell) {
          await backgroundApiProxy.serviceAppUpdate.verifyASC();
        }
        const recoveredStatus = await recoverAppShellPackage({
          fileType,
          error: { code: EUpdateErrorCode.packageMissing, step: 'verifyASC' },
          showIncompleteDialog: true,
        });
        if (recoveredStatus) {
          return;
        }
        await backgroundApiProxy.serviceAppUpdate.verifyASCFailed({
          code: EUpdateErrorCode.packageMissing,
          step: 'verifyASC',
        });
        return;
      }
      const skipGPGVerification = await getSkipGPGVerification(
        fileType === EUpdateFileType.jsBundle,
      );
      defaultLogger.app.appUpdate.startVerifyASC(params);
      await backgroundApiProxy.serviceAppUpdate.verifyASC();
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
                    const refreshedData = refreshed.data;
                    const nextUrl = refreshedData.jsBundleDownloadUrl;
                    if (!nextUrl) {
                      return false;
                    }
                    const nextFileSize =
                      refreshedData.jsBundleFileSize ??
                      refreshedData.fileSize ??
                      activeVerifyParams.fileSize;
                    let refreshedDiffFields: Partial<
                      typeof activeVerifyParams
                    > = {};
                    let diffChanged = false;
                    const hasCompleteRefreshedDiff = Boolean(
                      refreshedData.jsBundleDiffDownloadUrl &&
                      refreshedData.jsBundleDiffSha256 &&
                      refreshedData.jsBundleDiffSignature,
                    );
                    if (hasCompleteRefreshedDiff) {
                      const nextDiffUrl = refreshedData.jsBundleDiffDownloadUrl;
                      const nextDiffSha256 = refreshedData.jsBundleDiffSha256;
                      const nextDiffSignature =
                        refreshedData.jsBundleDiffSignature;
                      const nextDiffFileSize =
                        refreshedData.jsBundleDiffFileSize;
                      const diffIdentityChanged =
                        nextDiffSha256 !== activeVerifyParams.diffSha256 ||
                        nextDiffSignature !== activeVerifyParams.diffSignature;
                      if (diffIdentityChanged) {
                        defaultLogger.app.appUpdate.log(
                          'verifyASC refreshUrl: replacement diff identity detected, clearing stale diff download artifacts',
                        );
                        await BundleUpdate.clearDownload?.().catch(
                          (clearError: unknown) => {
                            defaultLogger.app.appUpdate.log(
                              `verifyASC refreshUrl: clearDownload failed: ${
                                clearError instanceof Error
                                  ? clearError.message
                                  : String(clearError)
                              }`,
                            );
                          },
                        );
                      }
                      diffChanged =
                        diffIdentityChanged ||
                        nextDiffUrl !== activeVerifyParams.diffDownloadUrl ||
                        nextDiffFileSize !== activeVerifyParams.diffFileSize;
                      refreshedDiffFields = {
                        diffDownloadUrl: nextDiffUrl,
                        diffFileSize: nextDiffFileSize,
                        diffSha256: nextDiffSha256,
                        diffSignature: nextDiffSignature,
                      };
                    } else if (
                      activeVerifyParams.diffDownloadUrl ||
                      activeVerifyParams.diffSha256 ||
                      activeVerifyParams.diffSignature ||
                      activeVerifyParams.diffFileSize !== undefined
                    ) {
                      defaultLogger.app.appUpdate.log(
                        'verifyASC refreshUrl: server removed or returned incomplete diff metadata, clearing stale diff fields',
                      );
                      await BundleUpdate.clearDownload?.().catch(
                        () => undefined,
                      );
                      diffChanged = true;
                      refreshedDiffFields = {
                        diffDownloadUrl: undefined,
                        diffFileSize: undefined,
                        diffSha256: undefined,
                        diffSignature: undefined,
                      };
                    }
                    const urlChanged =
                      nextUrl !== activeVerifyParams.downloadUrl;
                    const fileSizeChanged =
                      nextFileSize !== activeVerifyParams.fileSize;
                    if (!urlChanged && !diffChanged && !fileSizeChanged) {
                      return false;
                    }
                    activeVerifyParams = {
                      ...activeVerifyParams,
                      downloadUrl: nextUrl,
                      fileSize: nextFileSize,
                      ...refreshedDiffFields,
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
      defaultLogger.app.appUpdate.endVerifyASC(true);
      await verifyPackageInternal();
    } catch (e) {
      const appUpdateInfo =
        await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
      let failureSource: unknown = e;
      if (e instanceof DownloadGaveUpError && e.downloadCause !== undefined) {
        failureSource = e.downloadCause;
      } else if (
        e instanceof DownloadGaveUpError &&
        (e.reason === 'maxAttempts' || e.reason === 'deadline') &&
        preVerifyUpdateInfo.status === EAppUpdateStatus.verifyASCFailed &&
        preVerifyUpdateInfo.updateError?.step === 'verifyASC'
      ) {
        failureSource = createUpdateError(preVerifyUpdateInfo.updateError);
      }
      const error = getFailure(failureSource, 'verifyASC');
      if (error.code === EUpdateErrorCode.cancelled) {
        await backgroundApiProxy.serviceAppUpdate.cancelInFlightUpdate?.({
          latestVersion: appUpdateInfo.latestVersion,
          jsBundleVersion: appUpdateInfo.jsBundleVersion,
        });
        return;
      }
      defaultLogger.app.appUpdate.endVerifyASC(false, createUpdateError(error));
      defaultLogger.app.appUpdate.softwareUpdateResult({
        ...buildSoftwareUpdateParams(
          fileType,
          appUpdateInfo,
          getUpdateAttemptId(),
        ),
        status: 'failed',
        failedStep: 'verifyASC',
        errorCode: error.code,
        httpStatus: error.httpStatus,
      });
      const markedDiffFallback = await markDiffFallbackIfPackageMissing({
        fileType,
        error,
        params,
        appUpdateInfo,
      });
      const recoveredStatus = await recoverAppShellPackage({
        fileType,
        error,
        showIncompleteDialog: true,
        forceJsBundleFallback: markedDiffFallback,
      });
      if (recoveredStatus) {
        return;
      }
      await backgroundApiProxy.serviceAppUpdate.verifyASCFailed(error);
    }
  }, [getSkipGPGVerification, recoverAppShellPackage, verifyPackageInternal]);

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
          await verifyASCInternal();
          return 'executed';
        },
        { isDeferredRecovery: true },
      );
    },
    [verifyASCInternal],
  );

  const verifyASC = useCallback(
    () =>
      withDownloadMutex(() => verifyASCInternal(), {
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
            await verifyASCInternal();
            return;
          }
          scheduleAfterPendingNativeOperation(() => {
            void resumePendingVerifyASC(expectedTarget);
          });
        },
      }),
    [resumePendingVerifyASC, verifyASCInternal],
  );

  const downloadASCInternal = useCallback(async () => {
    const fileType = await getFileTypeFromUpdateInfo();
    ensureUpdateAttemptId();
    try {
      const params =
        await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
      if (!params) {
        if (platformEnv.isDesktop && fileType === EUpdateFileType.appShell) {
          await backgroundApiProxy.serviceAppUpdate.downloadASC();
        }
        const recoveredStatus = await recoverAppShellPackage({
          fileType,
          error: { code: EUpdateErrorCode.packageMissing, step: 'downloadASC' },
          showIncompleteDialog: true,
        });
        if (recoveredStatus) {
          return;
        }
        await backgroundApiProxy.serviceAppUpdate.downloadASCFailed({
          code: EUpdateErrorCode.packageMissing,
          step: 'downloadASC',
        });
        return;
      }
      const skipGPGVerification = await getSkipGPGVerification(
        fileType === EUpdateFileType.jsBundle,
      );
      defaultLogger.app.appUpdate.startDownloadASC(params);
      await backgroundApiProxy.serviceAppUpdate.downloadASC();
      await withForegroundStageTimeout(
        Promise.all([
          fileType === EUpdateFileType.jsBundle
            ? BundleUpdate.downloadBundleASC({
                ...params,
                skipGPGVerification,
              })
            : AppUpdate.downloadASC(params),
          timerUtils.wait(MIN_EXECUTION_DURATION),
        ]),
        'downloadASC',
      );
      defaultLogger.app.appUpdate.endDownloadASC(true);
      await verifyASCInternal();
    } catch (e) {
      const appUpdateInfo =
        await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
      const error = getFailure(e, 'downloadASC');
      if (error.code === EUpdateErrorCode.cancelled) {
        await backgroundApiProxy.serviceAppUpdate.cancelInFlightUpdate?.({
          latestVersion: appUpdateInfo.latestVersion,
          jsBundleVersion: appUpdateInfo.jsBundleVersion,
        });
        return;
      }
      defaultLogger.app.appUpdate.endDownloadASC(
        false,
        createUpdateError(error),
      );
      defaultLogger.app.appUpdate.softwareUpdateResult({
        ...buildSoftwareUpdateParams(
          fileType,
          appUpdateInfo,
          getUpdateAttemptId(),
        ),
        status: 'failed',
        failedStep: 'downloadASC',
        errorCode: error.code,
        httpStatus: error.httpStatus,
      });
      const recoveredStatus = await recoverAppShellPackage({
        fileType,
        error,
        showIncompleteDialog: true,
      });
      if (recoveredStatus) {
        return;
      }
      await backgroundApiProxy.serviceAppUpdate.downloadASCFailed(error);
    }
  }, [
    getFileTypeFromUpdateInfo,
    getSkipGPGVerification,
    recoverAppShellPackage,
    verifyASCInternal,
  ]);

  const downloadASC = useCallback(
    () =>
      withDownloadMutex(() => downloadASCInternal(), {
        onPendingTimeout: createPendingMutexTimeoutHandler('downloadASC'),
      }),
    [createPendingMutexTimeoutHandler, downloadASCInternal],
  );

  const downloadPackage = useCallback(
    async (options?: {
      userInitiated?: boolean;
      onForceUpdate?: (version: string) => void;
    }) => {
      return withDownloadMutex(
        async () => {
          let params =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          const targetVersion = params.latestVersion;
          const isDesktopAppShell =
            platformEnv.isDesktop &&
            getUpdateFileType(params) === EUpdateFileType.appShell;
          if (options?.userInitiated) {
            const prepared = await backgroundApiProxy.serviceAppUpdate
              .prepareUserUpdateRetry?.(
                isDesktopAppShell ? { refreshRelease: false } : undefined,
              )
              .catch(() => undefined);
            params =
              prepared ??
              (await backgroundApiProxy.serviceAppUpdate.getUpdateInfo());
          }
          if (isDesktopAppShell) {
            const checkResult =
              await backgroundApiProxy.serviceAppUpdate.verifyDesktopAppShellBeforeDownload?.(
                {
                  latestVersion: targetVersion,
                  isManualCheck: options?.userInitiated,
                },
              );
            if (checkResult && !checkResult.allowed) {
              if (checkResult.forceUpdateVersion) {
                options?.onForceUpdate?.(checkResult.forceUpdateVersion);
              }
              return;
            }
            params = checkResult?.updateInfo ?? params;
          }
          const fileType = getUpdateFileType(params);
          // Fresh attempt → rotate the attempt id so this download (and any
          // chained downloadASC / verifyASC / verifyPackage / install steps)
          // get a stable id distinct from prior attempts. Also persist it so
          // the post-install / post-relaunch success event (fired in
          // AppUpdateForeground after JS memory is gone) re-emits the same id.
          const attemptId = rotateUpdateAttemptId();
          void backgroundApiProxy.serviceAppUpdate.setCurrentUpdateAttemptId(
            attemptId,
          );
          const softwareUpdateParams = buildSoftwareUpdateParams(
            fileType,
            params,
            attemptId,
          );
          defaultLogger.app.appUpdate.softwareUpdateStarted(
            softwareUpdateParams,
          );
          defaultLogger.app.appUpdate.startCheckForUpdates(
            fileType,
            params.updateStrategy,
          );
          const showToastError = isShowToastError(params.updateStrategy);
          try {
            const updateEvent =
              await backgroundApiProxy.serviceAppUpdate.getDownloadEvent();
            const canStart =
              await backgroundApiProxy.serviceAppUpdate.downloadPackage(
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
              );
            if (canStart === false) {
              return;
            }
            const { latestVersion, jsBundleVersion, jsBundle, downloadUrl } =
              params;
            const isJsBundle = fileType === EUpdateFileType.jsBundle;
            const skipGPGVerification =
              await getSkipGPGVerification(isJsBundle);
            const headers = await getRequestHeaders();
            const diffTargetKey = getDiffFallbackTargetKey(
              asOptionalString(latestVersion),
              asOptionalString(jsBundleVersion),
              asOptionalString(jsBundle?.sha256),
              asOptionalString(jsBundle?.diffSha256),
              asOptionalString(jsBundle?.diffSignature),
            );
            const allowDiff =
              isJsBundle && !diffFallbackTargets.has(diffTargetKey);
            const downloadParams: IDownloadPackageParams = {
              ...updateEvent,
              signature: isJsBundle
                ? asOptionalString(jsBundle?.signature)
                : undefined,
              latestVersion: asOptionalString(latestVersion),
              bundleVersion: isJsBundle
                ? asOptionalString(jsBundleVersion)
                : undefined,
              downloadUrl: isJsBundle
                ? asOptionalString(jsBundle?.downloadUrl)
                : asOptionalString(downloadUrl),
              fileSize: isJsBundle
                ? jsBundle?.fileSize
                : (params.fileSize ?? 0),
              sha256: isJsBundle
                ? asOptionalString(jsBundle?.sha256)
                : asOptionalString(params.sha256),
              sha512: isJsBundle ? undefined : asOptionalString(params.sha512),
              diffDownloadUrl: allowDiff
                ? asOptionalString(jsBundle?.diffDownloadUrl)
                : undefined,
              diffFileSize: allowDiff ? jsBundle?.diffFileSize : undefined,
              diffSha256: allowDiff
                ? asOptionalString(jsBundle?.diffSha256)
                : undefined,
              diffSignature: allowDiff
                ? asOptionalString(jsBundle?.diffSignature)
                : undefined,
              skipGPGVerification: isJsBundle ? skipGPGVerification : undefined,
              headers,
            };
            defaultLogger.app.appUpdate.startDownload(downloadParams);
            // Retry transient failures up to 5x with reachability-aware backoff.
            // While NetInfo reports offline we camp on its listener (capped at
            // 5 min); when online we use exp backoff capped at 60s. Each retry
            // reuses the on-disk resume artifact (iOS .resume / Android & Desktop
            // .partial), so attempts after the first are real range-resumes.
            // Bails immediately on SHA256_MISMATCH / HTTP 4xx-permanent.
            // OCDS §5.11 — ServiceAppUpdate owns the bg service instance's attempt
            // budget, so a permanently failing target eventually gives up within
            // that instance. A cold restart creates a fresh budget; success resets
            // it, and a new target version also starts fresh.
            // `activeDownloadParams` is mutable so a 401/403 URL refresh can swap in
            // a freshly-signed URL for the next attempt (OCDS §4).
            const targetKey = `${asOptionalString(latestVersion) ?? ''}:${
              downloadParams.bundleVersion ?? fileType
            }`;
            let activeDownloadParams = downloadParams;
            const result = await runDownloadWithRetry(
              () =>
                fileType === EUpdateFileType.jsBundle
                  ? BundleUpdate.downloadBundle(activeDownloadParams)
                  : AppUpdate.downloadPackage(activeDownloadParams),
              'downloadPackage',
              {
                ...createRetryBudgetOptions(targetKey),
                refreshUrl: async () => {
                  const refreshedResult =
                    await requestRefreshedDownloadUrl('download');
                  if (!refreshedResult.ok) return refreshedResult.outcome;
                  const refreshed = refreshedResult.data;
                  const freshUrl = isJsBundle
                    ? refreshed.jsBundleDownloadUrl
                    : refreshed.downloadUrl;
                  if (!freshUrl) return false;
                  let refreshedDiffFields: Partial<
                    typeof activeDownloadParams
                  > = {};
                  if (isJsBundle && allowDiff) {
                    const hasCompleteRefreshedDiff = Boolean(
                      refreshed.jsBundleDiffDownloadUrl &&
                      refreshed.jsBundleDiffSha256 &&
                      refreshed.jsBundleDiffSignature,
                    );
                    if (hasCompleteRefreshedDiff) {
                      const nextDiffSha256 = refreshed.jsBundleDiffSha256;
                      const nextDiffSignature = refreshed.jsBundleDiffSignature;
                      const nextDiffFileSize = refreshed.jsBundleDiffFileSize;
                      const diffIdentityChanged =
                        nextDiffSha256 !== activeDownloadParams.diffSha256 ||
                        nextDiffSignature !==
                          activeDownloadParams.diffSignature;
                      if (diffIdentityChanged) {
                        defaultLogger.app.appUpdate.log(
                          'downloadPackage refreshUrl: replacement diff identity detected, clearing stale diff download artifacts',
                        );
                        await BundleUpdate.clearDownload?.().catch(
                          (clearError: unknown) => {
                            defaultLogger.app.appUpdate.log(
                              `downloadPackage refreshUrl: clearDownload failed: ${
                                clearError instanceof Error
                                  ? clearError.message
                                  : String(clearError)
                              }`,
                            );
                          },
                        );
                      }
                      refreshedDiffFields = {
                        diffDownloadUrl: refreshed.jsBundleDiffDownloadUrl,
                        diffFileSize: nextDiffFileSize,
                        diffSha256: nextDiffSha256,
                        diffSignature: nextDiffSignature,
                      };
                    } else if (activeDownloadParams.diffDownloadUrl) {
                      defaultLogger.app.appUpdate.log(
                        'downloadPackage refreshUrl: server removed or returned incomplete diff metadata, switching retry to full bundle',
                      );
                      await BundleUpdate.clearDownload?.().catch(
                        () => undefined,
                      );
                      refreshedDiffFields = {
                        diffDownloadUrl: undefined,
                        diffFileSize: undefined,
                        diffSha256: undefined,
                        diffSignature: undefined,
                      };
                    }
                  }
                  let refreshedMetaFields: Partial<
                    typeof activeDownloadParams
                  > = {};
                  if (!isJsBundle) {
                    refreshedMetaFields = {
                      sha256: refreshed.sha256,
                      sha512: refreshed.sha512,
                      fileSize: refreshed.fileSize ?? 0,
                    };
                  } else if (refreshed.jsBundleFileSize !== undefined) {
                    refreshedMetaFields = {
                      fileSize: refreshed.jsBundleFileSize,
                    };
                  }
                  activeDownloadParams = {
                    ...activeDownloadParams,
                    downloadUrl: freshUrl,
                    ...refreshedDiffFields,
                    ...refreshedMetaFields,
                  };
                  return true;
                },
              },
            );
            defaultLogger.app.appUpdate.endDownload(result || {});
            if (!result) {
              await backgroundApiProxy.serviceAppUpdate.downloadPackageFailed({
                code: EUpdateErrorCode.unknown,
                step: 'download',
              });
              return;
            }
            await backgroundApiProxy.serviceAppUpdate.updateDownloadedEvent({
              ...activeDownloadParams,
              ...result,
              ...(isJsBundle && !result.diffDownloadUrl
                ? {
                    diffDownloadUrl: undefined,
                    diffFileSize: undefined,
                    diffSha256: undefined,
                    diffSignature: undefined,
                  }
                : null),
            });
            await downloadASCInternal();
          } catch (e) {
            const failureSource =
              e instanceof DownloadGaveUpError &&
              (e.reason === 'maxAttempts' || e.reason === 'deadline') &&
              e.downloadCause === undefined &&
              params.status === EAppUpdateStatus.downloadPackageFailed &&
              params.updateError?.step === 'download'
                ? createUpdateError(params.updateError)
                : e;
            const error = getFailure(failureSource, 'download');
            if (error.code === EUpdateErrorCode.cancelled) {
              await backgroundApiProxy.serviceAppUpdate.cancelInFlightUpdate?.({
                latestVersion: params.latestVersion,
                jsBundleVersion: params.jsBundleVersion,
              });
              return;
            }
            defaultLogger.app.appUpdate.softwareUpdateResult({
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
              defaultLogger.app.appUpdate.log(
                `downloadPackage: OCDS §5.11 terminal give-up reason=${e.reason}`,
              );
            }
            await backgroundApiProxy.serviceAppUpdate.downloadPackageFailed(
              error,
              {
                terminal: e instanceof DownloadGaveUpError,
              },
            );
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
        },
        {
          onPendingTimeout: createPendingMutexTimeoutHandler(
            'download',
            Boolean(options?.userInitiated),
          ),
        },
      );
    },
    [
      createPendingMutexTimeoutHandler,
      downloadASCInternal,
      getSkipGPGVerification,
      intl,
    ],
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
        const error = getFailure(e, 'install');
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
