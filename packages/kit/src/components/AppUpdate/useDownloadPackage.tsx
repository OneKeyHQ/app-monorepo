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
  readReentry,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import {
  Machine,
  Event as Outcome,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  type IRecoveryStep,
  canInstallBundleFromUi,
  eventName,
  receiptFacts,
} from '@onekeyhq/shared/src/appUpdate/policy';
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
import {
  DownloadGaveUpError,
  TRANSFER_SUPERSEDED,
  runDownloadWithRetry,
} from './updateRetry';
import { isShowToastError } from './updateStrategy';

const MIN_EXECUTION_DURATION = Machine.rules.Timing({ kind: 'Display' }); // 3 seconds minimum execution time

const BUNDLE_RESTART_LOCK_TIMEOUT_MS = 15_000;
const FOREGROUND_VERIFY_STAGE_TIMEOUT_MS = timerUtils.getTimeDurationMs({
  minute: Machine.rules.Watchdog({ step: 'verifyPackage' }),
});

const FOREGROUND_STAGE_TIMEOUT_CANCEL_GRACE_MS = Machine.rules.Timing({
  kind: 'CancelGrace',
});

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
        refreshed: false as const,
        retryableError: refreshed.refreshError ?? {
          code: EUpdateErrorCode.networkError,
          step,
        },
      },
    };
  }
  if (refreshed.superseded)
    return {
      ok: false as const,
      outcome: Outcome.TargetChanged as const,
    };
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

function getVerifyASCTargetIdentity(
  info: IAppUpdateInfo,
  event?: IUpdateDownloadedEvent | null,
) {
  const fileType = getUpdateFileType(info);
  const bundle = fileType === EUpdateFileType.jsBundle;
  return JSON.stringify([
    fileType,
    info.currentUpdateAttemptId,
    info.sha512,
    info.latestVersion ?? event?.latestVersion,
    bundle ? (info.jsBundleVersion ?? event?.bundleVersion) : undefined,
    (bundle ? info.jsBundle?.sha256 : info.sha256) ?? event?.sha256,
    bundle ? (info.jsBundle?.diffSha256 ?? event?.diffSha256) : undefined,
    bundle ? (info.jsBundle?.diffSignature ?? event?.diffSignature) : undefined,
    event?.sha256,
    event?.sha512,
    event?.signature,
  ]);
}

async function readPendingSignatureTarget() {
  const service = backgroundApiProxy.serviceAppUpdate;
  const info = await service.getUpdateInfo();
  const receipt = await service.getDownloadEvent();
  if (
    !receipt ||
    !info?.status ||
    !Machine.rules.SignatureTarget({ status: info.status })
  )
    return undefined;
  return getVerifyASCTargetIdentity(info, receipt);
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
  allowDiff: boolean,
  attemptId: string,
): Promise<IUpdateDownloadedEvent> {
  const log = defaultLogger.app.appUpdate;
  const fileType = getUpdateFileType(params);
  const isJsBundle = fileType === EUpdateFileType.jsBundle;
  const { latestVersion, jsBundleVersion, jsBundle, downloadUrl } = params;

  const skipGPGVerification = await getSkipGPGVerification(isJsBundle);
  const headers = await getRequestHeaders();
  let activeDownloadParams: IDownloadPackageParams = {
    ...params.downloadedEvent,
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
        let change: Outcome.DiffChanged | Outcome.DiffWithdrawn | undefined;
        if (allowDiff) {
          const complete = Boolean(
            refreshed.jsBundleDiffDownloadUrl &&
            refreshed.jsBundleDiffSha256 &&
            refreshed.jsBundleDiffSignature,
          );
          const revision = Machine.rules.RefreshDiff({
            complete,
            same:
              refreshed.jsBundleDiffSha256 ===
                activeDownloadParams.diffSha256 &&
              refreshed.jsBundleDiffSignature ===
                activeDownloadParams.diffSignature,
          });
          if (revision !== 'Unchanged') change = Outcome[revision];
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
        return change ?? true;
      },
      clearOldDownload: () =>
        backgroundApiProxy.serviceAppUpdate.clearReplacedDiff({
          attemptId,
          latestVersion,
          jsBundleVersion,
          sha256: jsBundle?.sha256,
          diffSha256: activeDownloadParams.diffSha256,
          diffSignature: activeDownloadParams.diffSignature,
          downloadUrl: activeDownloadParams.downloadUrl,
        }),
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
  return Machine.rules.Corrupt({ code: error.code });
}

export async function installReadyBundle(
  info: IAppUpdateInfo,
  receipt = info.downloadedEvent,
) {
  if (!receipt)
    throw createUpdateError({
      code: EUpdateErrorCode.packageMissing,
      step: 'install',
    });
  const live = await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
  if (
    !canInstallBundleFromUi(
      info,
      live,
      String(platformEnv.bundleVersion || '0'),
      receipt,
    )
  )
    return false;
  await BundleUpdate.installBundle(receipt);
  return true;
}

const useDownloadPackageImpl = () => {
  const intl = useIntl();
  const showUpdateError = useCallback(
    (error: IUpdateErrorDTO) => {
      Toast.error({
        title: intl.formatMessage({
          id:
            getUpdateErrorI18nKey(error) ?? ETranslations.global_update_failed,
        }),
      });
    },
    [intl],
  );
  const navigation = useAppNavigation();

  const recoverAppShellPackage = useCallback(
    async ({
      fileType,
      error,
      showIncompleteDialog,
    }: {
      fileType: EUpdateFileType;
      error: IUpdateErrorDTO;
      showIncompleteDialog: boolean;
    }): Promise<EAppUpdateStatus | undefined> => {
      const source = Machine.rules.MissingSource({
        desktop: !!platformEnv.isDesktop,
        native: !!platformEnv.isNative,
        shell: fileType === EUpdateFileType.appShell,
        bundle: fileType === EUpdateFileType.jsBundle,
        missing: error.code === EUpdateErrorCode.packageMissing,
      });
      if (source === 'Ignore') return undefined;
      try {
        let info =
          await backgroundApiProxy.serviceAppUpdate.reconcileAppShellPackage(
            source === 'Force'
              ? { forceMissing: true, allowJsBundle: true }
              : undefined,
          );
        if (
          source === 'Probe' &&
          info?.status &&
          Machine.rules.RepeatProbe({ status: info.status })
        ) {
          info =
            await backgroundApiProxy.serviceAppUpdate.reconcileAppShellPackage({
              forceMissing: true,
              allowJsBundle: true,
            });
        }
        if (
          !info?.status ||
          !Machine.rules.Recovered({ status: info.status, corrupt: false })
        )
          return undefined;
        const recoveredStatus = info.status;
        if (
          Machine.rules.PromptIncomplete({
            status: recoveredStatus,
            enabled: showIncompleteDialog,
          })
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
        return info?.status &&
          Machine.rules.Recovered({ status: info.status, corrupt: true })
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
              lockUntilRestart = await installReadyBundle(data);
              if (!lockUntilRestart) return { lockUntilRestart };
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
            const effect = Machine.rules.InstallError({
              code: error.code,
              manual: false,
            });
            if (effect === 'Cancel') return { lockUntilRestart: false };
            if (effect === 'Location') {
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
            const repair = async () => {
              await recoverCorruptedReadyPackage({
                error,
                expectedSnapshot: data,
              });
            };
            await Machine.act(
              Machine.rules.InstallRecovery({
                recovered: !!recoveredStatus,
                incomplete:
                  recoveredStatus === EAppUpdateStatus.updateIncomplete,
                toast: !!showToastError,
                user: !!options?.userInitiated,
                missing: error.code === EUpdateErrorCode.packageMissing,
              }),
              {
                Fail: async () => onFail(),
                Toast: async () => showUpdateError(error),
                Done: async () => undefined,
                Repair: repair,
                RepairAndToast: async () => {
                  await repair();
                  showUpdateError(error);
                },
              },
            );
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
    [showUpdateError, recoverAppShellPackage, recoverCorruptedReadyPackage],
  );

  const runTransfer = useCallback(
    async (
      entry: 'download' | ICheckStep,
      options?: ITransferOptions,
      snapshot?: IAppUpdateInfo,
    ) => {
      const service = backgroundApiProxy.serviceAppUpdate;
      const log = defaultLogger.app.appUpdate;
      let params: IAppUpdateInfo;
      let fileType: EUpdateFileType;
      let isDesktopAppShell: boolean;
      let isJsBundle: boolean;
      let desktopPrepare: boolean;
      let attemptId: string | undefined;
      let stageInfo: IAppUpdateInfo | undefined;
      let receipt: IUpdateDownloadedEvent;
      let failure:
        | {
            step: ICheckStep | 'download';
            error: IUpdateErrorDTO;
            terminal?: boolean;
          }
        | undefined;
      let resuming = entry !== 'download';

      // Only translate the native result here. The machine alone selects the
      // next action, including DisableDiff and the handoff to PrepareTarget.
      function admit(step: ICheckStep) {
        const resume = resuming;
        resuming = false;
        return Machine.act(step, {
          downloadASC: () => service.downloadASC(resume, attemptId),
          verifyASC: () => service.verifyASC(resume, attemptId),
          verifyPackage: () => service.verifyPackage(resume, attemptId),
        });
      }

      async function check(step: ICheckStep) {
        receipt = undefined;
        stageInfo = params;
        try {
          if (!resuming) stageInfo = await service.getUpdateInfo();
          if (
            !Machine.rules.InspectStage({
              ready: stageInfo.status === EAppUpdateStatus.ready,
              done: stageInfo.status === EAppUpdateStatus.done,
              notify: stageInfo.status === EAppUpdateStatus.notify,
              same:
                getUpdateFileType(stageInfo) === fileType &&
                stageInfo.latestVersion === params.latestVersion &&
                stageInfo.jsBundleVersion === params.jsBundleVersion,
            })
          )
            return Outcome.Superseded;
          ensureUpdateAttemptId();
          receipt = await service.getDownloadEvent();
          if (!receipt) {
            if (isDesktopAppShell && !(await admit(step)))
              return Outcome.Rejected;
            failure = {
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
          if (e === TRANSFER_SUPERSEDED) return Outcome.Superseded;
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
          failure = { step, error };
          if (error.code === EUpdateErrorCode.packageMissing)
            return Outcome.Missing;
          return failureOutcome(error);
        }
      }

      async function verify(step: 'verifyASC' | 'verifyPackage') {
        const result = await check(step);
        if (
          Machine.rules.DiffLoss({
            missing: result === Outcome.Missing,
            sameStep: failure?.error.step === step,
            bundle: isJsBundle,
            diff: Boolean(receipt?.diffDownloadUrl || receipt?.diffSha256),
          })
        )
          return Outcome.DiffMissing;
        return result;
      }

      async function download(allowDiff: boolean) {
        attemptId = rotateUpdateAttemptId();
        const softwareUpdateParams = buildSoftwareUpdateParams(
          fileType,
          params,
          attemptId,
        );
        log.softwareUpdateStarted(softwareUpdateParams);
        log.startCheckForUpdates(fileType, params.updateStrategy);
        try {
          const canStart = await service.downloadPackage(params, attemptId);
          if (!canStart) {
            return Outcome.Rejected;
          }
          const result = await downloadArtifact(params, allowDiff, attemptId);
          if (!result) {
            failure = {
              step: 'download',
              error: { code: EUpdateErrorCode.unknown, step: 'download' },
            };
            return Outcome.ActionFailed;
          }
          const recorded = await service.updateDownloadedEvent(
            result,
            attemptId,
          );
          if (!recorded) return Outcome.Superseded;
          return Outcome[
            Machine.rules.ArchiveResult({
              bundle: isJsBundle,
              diff: !!result.diffDownloadUrl,
              allowed: allowDiff,
            })
          ];
        } catch (e) {
          if (e === TRANSFER_SUPERSEDED) return Outcome.Superseded;
          const failureSource =
            e instanceof DownloadGaveUpError &&
            (e.reason === 'maxAttempts' || e.reason === 'deadline') &&
            e.downloadCause === undefined &&
            params.status === EAppUpdateStatus.downloadPackageFailed &&
            params.updateError?.step === 'download'
              ? createUpdateError(params.updateError)
              : e;
          const error = getUpdateError(failureSource, 'download');
          const terminal = e instanceof DownloadGaveUpError;
          failure = { step: 'download', error, terminal };
          const outcome = failureOutcome(error);
          return Outcome[
            Machine.rules.FullRetry({ terminal, reason: eventName(outcome) })
          ];
        }
      }

      function setTarget(info: IAppUpdateInfo) {
        params = info;
        isDesktopAppShell =
          Boolean(platformEnv.isDesktop) &&
          getUpdateFileType(params) === EUpdateFileType.appShell;
        fileType = getUpdateFileType(params);
        isJsBundle = fileType === EUpdateFileType.jsBundle;
        desktopPrepare = Machine.rules.QuitSource({
          desktopShell: isDesktopAppShell,
          forced: params.updateStrategy === EUpdateStrategy.force,
        });
        attemptId = params.currentUpdateAttemptId;
      }
      async function prepareRetry(preserveArtifact: boolean) {
        const updated = await service.prepareUserUpdateRetry({
          expected: params,
          preserveArtifact,
          ...(!Machine.rules.RetryRefresh({
            desktopShell: isDesktopAppShell,
            preserve: preserveArtifact,
          }) && { refreshRelease: false }),
        });
        if (
          !updated ||
          updated.currentUpdateAttemptId !== params.currentUpdateAttemptId ||
          updated.latestVersion !== params.latestVersion ||
          updated.jsBundleVersion !== params.jsBundleVersion ||
          (preserveArtifact &&
            (updated.status !== params.status ||
              !updated.downloadedEvent ||
              getVerifyASCTargetIdentity(updated, updated.downloadedEvent) !==
                getVerifyASCTargetIdentity(params, params.downloadedEvent)))
        )
          return Outcome.Superseded;
        if (preserveArtifact && !(await service.canDownloadCurrentTarget()))
          return Outcome.Rejected;
        setTarget(updated);
        resuming = preserveArtifact;
        return Outcome.Rechecked;
      }

      await runTransferMachine(
        {
          async onReadTransfer() {
            setTarget(snapshot ?? (await service.getUpdateInfo()));
            if (
              options?.userInitiated &&
              readReentry(params, 'Accept') === 'Ineligible'
            )
              return Outcome.Superseded;
            return Outcome[
              Machine.rules.TransferEntry({
                ...receiptFacts(params, isJsBundle),
                status: params.status ?? EAppUpdateStatus.notify,
                entry,
                manual: !!options?.userInitiated,
              })
            ];
          },
          onKeepRetry: () => prepareRetry(true),
          onResetRetry: () => prepareRetry(false),
          async onReadArtifact() {
            if (isDesktopAppShell) {
              const checkResult =
                await service.verifyDesktopAppShellBeforeDownload({
                  latestVersion: params.latestVersion,
                  isManualCheck: options?.userInitiated,
                });
              if (!checkResult.allowed) {
                if (checkResult.forceUpdateVersion) {
                  options?.onForceUpdate?.(checkResult.forceUpdateVersion);
                }
                return Outcome.Rejected;
              }
              setTarget(checkResult.updateInfo ?? params);
            }

            const bundle = params.jsBundle;
            const key = getDiffFallbackTargetKey(
              params.latestVersion,
              params.jsBundleVersion,
              bundle?.sha256,
              bundle?.diffSha256,
              bundle?.diffSignature,
            );
            return Outcome[
              Machine.rules.Artifact({
                bundle: isJsBundle,
                advertised: !!bundle?.diffDownloadUrl,
                disabled: diffFallbackTargets.has(key),
              })
            ];
          },
          async onDownloadFull() {
            const result = await download(false);
            return result === Outcome.DiffDownloaded
              ? Outcome.Rejected
              : result;
          },
          async onFetchFullSignature() {
            return (await check('downloadASC')) ?? Outcome.FullFetched;
          },
          async onVerifyFullSignature() {
            return (await check('verifyASC')) ?? Outcome.FullSigned;
          },
          async onCheckFullPackage() {
            return (await check('verifyPackage')) ?? Outcome.PackageValid;
          },
          onDownloadDiff: () => download(true),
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
            if (
              !stageInfo ||
              !receipt ||
              !failure ||
              failure.step === 'download'
            )
              return Outcome.Superseded;
            const { step } = failure;
            try {
              const restored = await service.recoverMissingDiff({
                ...stageInfo,
                status: EAppUpdateStatus[step],
                downloadedEvent: receipt,
              });
              if (!restored) return Outcome.Superseded;
              diffFallbackTargets.add(
                getDiffFallbackTargetKey(
                  receipt.latestVersion,
                  receipt.bundleVersion,
                  receipt.sha256 ?? stageInfo.jsBundle?.sha256,
                  receipt.diffSha256 ?? stageInfo.jsBundle?.diffSha256,
                  receipt.diffSignature ?? stageInfo.jsBundle?.diffSignature,
                ),
              );
              if (
                restored.status &&
                Machine.rules.PromptIncomplete({
                  status: restored.status,
                  enabled: true,
                })
              )
                appEventBus.emit(
                  EAppEventBusNames.ShowAppUpdateIncompleteDialog,
                  undefined,
                );
              return Outcome.Marked;
            } catch (e) {
              const error = getUpdateError(e, 'cleanup');
              failure = { step, error };
              return failureOutcome(error);
            }
          },
          async onReconcileMissing() {
            if (!failure || !stageInfo) return Outcome.Unresolved;
            const recovered = await recoverAppShellPackage({
              fileType,
              error: failure.error,
              showIncompleteDialog: true,
            });
            return recovered ? Outcome.Reconciled : Outcome.Unresolved;
          },
          async onCancelAttempt() {
            const target = stageInfo ?? params;
            const committed = await service.cancelInFlightUpdate({
              attemptId,
              latestVersion: target.latestVersion,
              jsBundleVersion: target.jsBundleVersion,
            });
            return Outcome[
              Machine.rules.CancelResult({ committed: !!committed })
            ];
          },
          async onRecordFailure() {
            if (!failure) return Outcome.ActionFailed;
            const { step, error, terminal } = failure;
            if (step === 'download' || receipt) {
              log.softwareUpdateResult({
                ...buildSoftwareUpdateParams(
                  fileType,
                  stageInfo ?? params,
                  attemptId ?? getUpdateAttemptId(),
                ),
                status: 'failed',
                failedStep: error.step === 'install' ? 'install' : step,
                errorCode: error.code,
                httpStatus: error.httpStatus,
              });
            }
            if (step === 'download') {
              if (
                !(await service.downloadPackageFailed(error, {
                  attemptId,
                  terminal,
                }))
              )
                return Outcome.Rejected;
              if (
                terminal !== undefined &&
                isShowToastError(params.updateStrategy)
              )
                showUpdateError(error);
              return Outcome.Recorded;
            }
            if (!stageInfo) return Outcome.ActionFailed;
            if (receipt) {
              const reason = createUpdateError(error);
              if (step === 'downloadASC') log.endDownloadASC(false, reason);
              else if (step === 'verifyASC') log.endVerifyASC(false, reason);
              else if (error.step !== 'install')
                log.endVerifyPackage(false, reason);
            }
            const recorded = await Machine.act(step, {
              downloadASC: () => service.downloadASCFailed(error, attemptId),
              verifyASC: () => service.verifyASCFailed(error, attemptId),
              verifyPackage: () =>
                service.verifyPackageFailed(error, attemptId),
            });
            return recorded ? Outcome.Recorded : Outcome.Rejected;
          },
          async onPrepareTarget() {
            try {
              if (!(await service.readyToInstall(attemptId)))
                return Outcome.Rejected;
              if (!desktopPrepare) log.endVerifyPackage(true);
              return Outcome.Published;
            } catch (e) {
              // Preparation precedes the installer. A transient error must recheck the package.
              const error = getUpdateError(e, 'verifyPackage');
              failure = { step: 'verifyPackage', error };
              return failureOutcome(error);
            }
          },
        },
        (error, method) => {
          log.log(`Transfer ${method} failed: ${error.code}`);
          if (
            Machine.rules.ResumeToast({
              manual: !!options?.userInitiated,
              cancelled: error.code === EUpdateErrorCode.cancelled,
            })
          )
            showUpdateError(error);
        },
      );
    },
    [showUpdateError, recoverAppShellPackage],
  );

  const onBlocked = useCallback(
    async (entry: 'download' | ICheckStep, options?: ITransferOptions) => {
      defaultLogger.app.appUpdate.log(
        `${entry}: blocked by unsettled prior native update operation after bounded wait; preserving resume artifacts`,
      );
      if (options?.userInitiated)
        showUpdateError({ code: EUpdateErrorCode.timeout, step: entry });
      const next = Machine.rules.OnBlocked({
        manual: !!options?.userInitiated,
        verify: entry === 'verifyASC',
      });
      if (next === 'Ignore') return;
      const target = await readPendingSignatureTarget();
      if (!target) return;
      const resume = () => runTransfer(next, options);
      await Machine.act(
        Machine.rules.Defer({ pending: hasPendingNativeOperation() }),
        {
          Inline: async () => {
            claimQueuedSettlementCallbackForCurrentSlot();
            await resume();
          },
          Queue: async () => {
            scheduleAfterPendingNativeOperation(() => {
              void (async () => {
                if ((await readPendingSignatureTarget()) !== target) return;
                await withDownloadMutex(
                  async () => {
                    if ((await readPendingSignatureTarget()) !== target)
                      return 'skipped';
                    await resume();
                    return 'executed';
                  },
                  { isDeferredRecovery: true },
                );
              })();
            });
          },
        },
      );
    },
    [showUpdateError, runTransfer],
  );

  const {
    downloadPackage,
    downloadASC,
    verifyASC,
    verifyPackage,
    resumeTransfer,
  } = useMemo(() => {
    function dispatch(
      entry: 'download' | ICheckStep,
      options?: ITransferOptions,
    ) {
      return withDownloadMutex(() => runTransfer(entry, options), {
        onPendingTimeout: () => onBlocked(entry, options),
      });
    }
    return {
      downloadPackage: (options?: ITransferOptions) =>
        dispatch('download', options),
      downloadASC: () => dispatch('downloadASC'),
      verifyASC: () => dispatch('verifyASC'),
      verifyPackage: () => dispatch('verifyPackage'),
      resumeTransfer: (
        onForceUpdate: ITransferOptions['onForceUpdate'],
        request?: { step?: IRecoveryStep; recoveryId?: string },
        cancelled?: () => boolean,
      ) =>
        withDownloadMutex(
          async () => {
            const service = backgroundApiProxy.serviceAppUpdate;
            const expected = await service.getUpdateInfo();
            if (cancelled?.()) return;
            const step = await service.shouldResumeStalledDownload({
              ...request,
              expected,
            });
            // The foreground owns the operation once the background grants the claim.
            if (step)
              await runTransfer(
                Machine.rules.ResumeAction({ entry: step }),
                { onForceUpdate },
                expected,
              );
          },
          { onPendingTimeout: () => onBlocked('download') },
        ),
    };
  }, [onBlocked, runTransfer]);

  const requestTransfer = useCallback(
    (status?: EAppUpdateStatus) => {
      if (!status) return undefined;
      return Machine.act(Machine.rules.Manual({ status }), {
        Start: () => downloadPackage(),
        Retry: () => downloadPackage({ userInitiated: true }),
        Ignore: () => undefined,
      });
    },
    [downloadPackage],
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
          lockUntilRestart = await installReadyBundle(
            initialUpdateInfo,
            params,
          );
          if (!lockUntilRestart) return { lockUntilRestart };
        } else {
          await AppUpdate.manualInstallPackage({
            ...params,
            buildNumber: String(platformEnv.buildNumber || 1),
          });
        }
        defaultLogger.app.appUpdate.endManualInstallPackage(true);
      } catch (e) {
        const error = getUpdateError(e, 'install');
        if (
          Machine.rules.InstallError({ code: error.code, manual: true }) ===
          'Cancel'
        ) {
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
        const corruptedStatus = recoveredStatus
          ? undefined
          : await recoverCorruptedReadyPackage({
              error,
              expectedSnapshot: initialUpdateInfo,
            });
        const prompt = () =>
          showUpdateInCompleteDialog({
            onConfirm: () => {
              navigation.popStack();
            },
          });
        await Machine.act(
          Machine.rules.ManualFailure({
            recovered: !!recoveredStatus,
            incomplete: recoveredStatus === EAppUpdateStatus.updateIncomplete,
            corrupted: !!corruptedStatus,
            retry: corruptedStatus === EAppUpdateStatus.notify,
          }),
          {
            Recovered: async () => undefined,
            Prompt: async () => {
              prompt();
            },
            Error: async () => {
              showUpdateError(error);
              prompt();
            },
            Reset: async () => {
              showUpdateError(error);
              await backgroundApiProxy.serviceAppUpdate.resetToInComplete();
              prompt();
            },
          },
        );
        return { lockUntilRestart: false };
      }
      return { lockUntilRestart };
    });
  }, [
    showUpdateError,
    navigation,
    recoverAppShellPackage,
    recoverCorruptedReadyPackage,
    showUpdateInCompleteDialog,
  ]);

  return useMemo(
    () => ({
      downloadPackage,
      requestTransfer,
      resumeTransfer,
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
      requestTransfer,
      resumeTransfer,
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
  requestTransfer: () => undefined,
  resumeTransfer: async () => undefined,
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
