// useDownloadPackage hook — extracted from useAppUpdate.tsx so that
// AppUpdateForeground.tsx can import it without going through useAppUpdate
// (which would close a require cycle, since useAppUpdate.tsx also imports
// useAppUpdateForegroundEffects from AppUpdateForeground.tsx).
//
// Transfer commands share one foreground mutex. The generated machine owns
// stage transitions. Only the background service publishes durable status.

import { useCallback, useMemo } from 'react';

import { isEqual } from 'lodash';
import { useIntl } from 'react-intl';

import { Dialog, Toast } from '@onekeyhq/components';
import {
  EAppUpdateStatus,
  EUpdateFileType,
  EUpdateStrategy,
  getUpdateFileType,
  reentryFacts,
  updateIntent,
} from '@onekeyhq/shared/src/appUpdate';
import type { IAppUpdateInfo } from '@onekeyhq/shared/src/appUpdate';
import {
  Machine,
  Event as Outcome,
  State as PolicyState,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  type IRecoveryStep,
  canInstallBundleFromUi,
  eventName,
  receiptFacts,
  sameSha256,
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

import { runFromSnapshot } from './commandClient';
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
import { isShowToastError, presentationIntent } from './updateStrategy';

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
  return Machine.flow(
    'RenewResult',
    {
      changed: !!refreshed.superseded,
      refreshed: refreshed.refreshed,
      error: !!refreshed.refreshError,
      transient: !!refreshed.transientError,
    },
    {
      TargetChanged: () =>
        ({ ok: false, outcome: Outcome.TargetChanged }) as const,
      Classify: (): never => {
        throw createUpdateError({ ...refreshed.refreshError!, step });
      },
      Retry: () =>
        ({
          ok: false,
          outcome: {
            refreshed: false,
            retryableError: { code: EUpdateErrorCode.networkError, step },
          },
        }) as const,
      Renewed: () => ({ ok: true, data: refreshed }) as const,
      Expired: () => ({ ok: false, outcome: false }) as const,
    },
  );
}

enum EInstallPackageState {
  installing = 'installing',
  awaitingBundleRestart = 'awaitingBundleRestart',
}

let installPackageState: EInstallPackageState | undefined;
let installerToken: string | undefined;
function installerUnavailable(error: unknown) {
  defaultLogger.app.appUpdate.log(getUpdateError(error, 'install').code);
  return undefined;
}

async function confirmInstall(info: IAppUpdateInfo, manualPage = false) {
  const token = installerToken;
  if (!token) return false;
  const expires = await backgroundApiProxy.serviceAppUpdate
    .confirmUiInstall(token, info, manualPage)
    .catch(installerUnavailable);
  // A reply can arrive after a suspension or local cancellation.
  return token === installerToken && !!expires && expires > Date.now();
}
function releaseInstallSlot() {
  const token = installerToken;
  installerToken = undefined;
  installPackageState = undefined;
  if (token)
    void backgroundApiProxy.serviceAppUpdate
      .releaseUiInstall(token)
      .catch(installerUnavailable);
}
let bundleRestartLockTimer: ReturnType<typeof setTimeout> | undefined;

function clearBundleRestartLockTimer() {
  if (bundleRestartLockTimer !== undefined) {
    appEventBus.off(
      EAppEventBusNames.BundleUpdateRestartFailed,
      releaseBundleRestartLock,
    );
    clearTimeout(bundleRestartLockTimer);
    bundleRestartLockTimer = undefined;
  }
}

function setAwaitingBundleRestartLock() {
  installPackageState = EInstallPackageState.awaitingBundleRestart;
  clearBundleRestartLockTimer();
  // Keep the listener independent of the screen, but only while a restart is pending.
  appEventBus.on(
    EAppEventBusNames.BundleUpdateRestartFailed,
    releaseBundleRestartLock,
  );
  bundleRestartLockTimer = setTimeout(
    releaseBundleRestartLock,
    BUNDLE_RESTART_LOCK_TIMEOUT_MS,
  );
  (bundleRestartLockTimer as { unref?: () => void })?.unref?.();
}

export async function runWithInstallPackageLock(
  run: (handoff: () => void) => Promise<{ lockUntilRestart?: boolean } | void>,
): Promise<boolean> {
  if (installPackageState) return false;
  installPackageState = EInstallPackageState.installing;
  let handedOff = false;
  const handoff = () => {
    if (handedOff) return;
    handedOff = true;
    setAwaitingBundleRestartLock();
  };
  try {
    installerToken = await backgroundApiProxy.serviceAppUpdate
      .claimUiInstall()
      .catch(installerUnavailable);
    if (!installerToken) return false;
    const result = await run(handoff);
    if (result?.lockUntilRestart) handoff();
    return true;
  } finally {
    // A restart failure may release the handoff and admit another install
    // before the old command reply arrives. Never clear that newer lock.
    if (!handedOff) releaseInstallSlot();
  }
}

function releaseBundleRestartLock() {
  if (installPackageState === EInstallPackageState.awaitingBundleRestart) {
    clearBundleRestartLockTimer();
    releaseInstallSlot();
  }
}

export function resetInstallPackageLockForTest() {
  clearBundleRestartLockTimer();
  releaseInstallSlot();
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

function transferIntentFacts(info: IAppUpdateInfo, options?: ITransferOptions) {
  return {
    same:
      (options?.intent === undefined ||
        options.intent === updateIntent(info)) &&
      (options?.expectedStatus === undefined ||
        options.expectedStatus === info.status),
    current: !!info,
    manual: !!options?.userInitiated,
  };
}

async function readPendingSignatureTarget(options?: ITransferOptions) {
  const service = backgroundApiProxy.serviceAppUpdate;
  const info = await service.getUpdateInfo();
  if (!info?.status) return undefined;
  const read = async () => {
    const receipt = await service.getDownloadEvent();
    if (!receipt) return undefined;
    return Machine.flow(
      'SignatureTarget',
      { status: info.status },
      {
        true: () => getVerifyASCTargetIdentity(info, receipt),
        false: () => undefined,
      },
    );
  };
  return Machine.flow('Intent', transferIntentFacts(info, options), {
    Discard: () => undefined,
    Accept: read,
    AutoEnabled: read,
  });
}

export function resetDiffFallbackTargetsForTest() {
  diffFallbackTargets.clear();
}

type ITransferOptions = {
  onDownloadStarted?: (target: IAppUpdateInfo) => Promise<void>;
  automatic?: boolean;
  intent?: string;
  expectedStatus?: EAppUpdateStatus;
  userInitiated?: boolean;
  onForceUpdate?: (version: string) => void;
};

type ICheckStep = 'downloadASC' | 'verifyASC' | 'verifyPackage';

function matchesRequest(
  live: IAppUpdateInfo,
  expected: IAppUpdateInfo,
  attemptId: string | undefined,
  status: EAppUpdateStatus.downloadPackage | EAppUpdateStatus.verifyASC,
) {
  return (
    live.status === status &&
    live.currentUpdateAttemptId === attemptId &&
    live.latestVersion === expected.latestVersion &&
    live.jsBundleVersion === expected.jsBundleVersion &&
    sameSha256(live.jsBundle?.sha256, expected.jsBundle?.sha256) &&
    getUpdateFileType(live) === getUpdateFileType(expected)
  );
}

async function verifySignature(
  expected: IAppUpdateInfo,
  onRenewed: (current: IAppUpdateInfo) => void,
  params: NonNullable<IUpdateDownloadedEvent>,
  fileType: EUpdateFileType,
  skipGPGVerification: boolean,
  transferSignal?: AbortSignal,
) {
  const verifyTargetKey = `${asOptionalString(params.latestVersion) ?? ''}:${
    params.bundleVersion ?? fileType
  }`;
  const stageAbortController = new AbortController();
  let cancelledByTransfer = Boolean(transferSignal?.aborted);
  const onTransferAbort = () => {
    cancelledByTransfer = true;
    stageAbortController.abort();
  };
  if (cancelledByTransfer) {
    stageAbortController.abort();
  } else {
    transferSignal?.addEventListener('abort', onTransferAbort, { once: true });
  }
  let activeVerifyParams = {
    ...params,
    skipGPGVerification,
  };
  let activeVerifyCall: Promise<unknown> | undefined;
  try {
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
                abortCode: () =>
                  cancelledByTransfer
                    ? EUpdateErrorCode.cancelled
                    : EUpdateErrorCode.timeout,
                ...createRetryBudgetOptions(verifyTargetKey),
                isCurrent: async () =>
                  matchesRequest(
                    await backgroundApiProxy.serviceAppUpdate.getUpdateInfo(),
                    expected,
                    expected.currentUpdateAttemptId,
                    EAppUpdateStatus.verifyASC,
                  ),
                refreshUrl: async () => {
                  const refreshed =
                    await requestRefreshedDownloadUrl('verifyASC');
                  if (!refreshed.ok) return refreshed.outcome;
                  const nextUrl = refreshed.data.jsBundleDownloadUrl;
                  const snapshot = refreshed.data.snapshot;
                  return Machine.flow(
                    'LinkUpdate',
                    {
                      url: !!nextUrl,
                      same: nextUrl === activeVerifyParams.downloadUrl,
                      owner:
                        !snapshot ||
                        (snapshot.currentUpdateAttemptId ===
                          expected.currentUpdateAttemptId &&
                          snapshot.latestVersion === expected.latestVersion &&
                          snapshot.jsBundleVersion ===
                            expected.jsBundleVersion &&
                          snapshot.status === EAppUpdateStatus.verifyASC &&
                          sameSha256(
                            snapshot.jsBundle?.sha256,
                            expected.jsBundle?.sha256,
                          ) &&
                          snapshot.updateStrategy === expected.updateStrategy &&
                          sameSha256(
                            snapshot.downloadedEvent?.diffSha256,
                            params.diffSha256,
                          ) &&
                          snapshot.downloadedEvent?.diffSignature ===
                            params.diffSignature),
                    },
                    {
                      Expired: () => false,
                      Superseded: () => Outcome.TargetChanged as const,
                      Renewed: () => {
                        if (snapshot) onRenewed(snapshot);
                        activeVerifyParams = {
                          ...activeVerifyParams,
                          downloadUrl: nextUrl!,
                        };
                        return true;
                      },
                    },
                  );
                },
              },
            )
          : (() => {
              if (cancelledByTransfer) {
                throw createUpdateError({
                  code: EUpdateErrorCode.cancelled,
                  step: 'verifyASC',
                });
              }
              activeVerifyCall = AppUpdate.verifyASC(params);
              return activeVerifyCall;
            })(),
        timerUtils.wait(MIN_EXECUTION_DURATION),
      ]),
      'verifyASC',
      {
        onTimeout: () => {
          // Abort further retries without calling clearDownload() so
          // resumable partial bytes and diff fallback metadata stay
          // intact, and retain mutex ownership until any in-flight
          // native/desktop verifyASC bridge call settles so resumes cannot collide.
          stageAbortController.abort();
          if (activeVerifyCall) {
            retainDownloadMutexUntil(activeVerifyCall);
          }
        },
        awaitOperationOnTimeout: true,
      },
    );
  } finally {
    transferSignal?.removeEventListener('abort', onTransferAbort);
  }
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
  transferSignal?: AbortSignal,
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
      signal: transferSignal,
      abortCode: EUpdateErrorCode.cancelled,
      isCurrent: async () =>
        matchesRequest(
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo(),
          params,
          attemptId,
          EAppUpdateStatus.downloadPackage,
        ),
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
          change = Machine.flow(
            'RefreshDiff',
            {
              complete,
              same:
                refreshed.jsBundleDiffSha256 ===
                  activeDownloadParams.diffSha256 &&
                refreshed.jsBundleDiffSignature ===
                  activeDownloadParams.diffSignature,
            },
            {
              Unchanged: () => undefined,
              DiffChanged: () => Outcome.DiffChanged as const,
              DiffWithdrawn: () => Outcome.DiffWithdrawn as const,
            },
          );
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

function promptIncomplete(info: IAppUpdateInfo, enabled: boolean) {
  Machine.flow(
    'PromptIncomplete',
    { status: info.status, enabled },
    {
      true: () =>
        appEventBus.emit(EAppEventBusNames.ShowAppUpdateIncompleteDialog, {
          intent: updateIntent(info),
        }),
      false: () => undefined,
    },
  );
}

function installFacts(
  captured: IAppUpdateInfo,
  live: IAppUpdateInfo,
  manualPage: boolean,
) {
  return {
    same:
      captured.status === live.status &&
      updateIntent(captured) === updateIntent(live) &&
      captured.downloadUrl === live.downloadUrl &&
      isEqual(captured.jsBundle, live.jsBundle) &&
      isEqual(captured.downloadedEvent, live.downloadedEvent),
    ready: live.status === EAppUpdateStatus.ready,
    manual: live.status === EAppUpdateStatus.manualInstall,
    manualPage,
  };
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
  return Machine.flow(
    'BundleAdmission',
    {
      owner: Machine.rules.InstallOwner(installFacts(info, live, false)),
      eligible: canInstallBundleFromUi(
        info,
        live,
        String(platformEnv.bundleVersion || '0'),
        receipt,
      ),
    },
    {
      Install: async () => {
        if (!(await confirmInstall(live))) return false;
        await BundleUpdate.installBundle(receipt);
        return true;
      },
      Reject: () => false,
    },
  );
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

  const reconcilePackage = useCallback(
    async ({
      fileType,
      error,
      showIncompleteDialog,
      expected,
    }: {
      expected: IAppUpdateInfo;
      fileType: EUpdateFileType;
      error: IUpdateErrorDTO;
      showIncompleteDialog: boolean;
    }): Promise<EAppUpdateStatus | 'Superseded' | undefined> => {
      const service = backgroundApiProxy.serviceAppUpdate;
      const force = () =>
        service.reconcileAppShellPackage({
          expected,
          forceMissing: true,
          allowJsBundle: true,
        });
      const info = await Machine.flow(
        'MissingSource',
        {
          desktop: !!platformEnv.isDesktop,
          native: !!platformEnv.isNative,
          shell: fileType === EUpdateFileType.appShell,
          bundle: fileType === EUpdateFileType.jsBundle,
          missing: error.code === EUpdateErrorCode.packageMissing,
        },
        {
          Ignore: () => undefined,
          Force: force,
          Probe: async () => {
            const found = await service.reconcileAppShellPackage({
              expected,
            });
            if (!found?.status) return undefined;
            return Machine.flow(
              'RepeatProbe',
              { status: found.status },
              { true: force, false: () => found },
            );
          },
        },
      );
      if (!info?.status) return undefined;
      if (info.transferSuperseded) return 'Superseded' as const;
      return Machine.flow(
        'Recovered',
        { status: info.status, corrupt: false },
        {
          true: () => {
            promptIncomplete(info, showIncompleteDialog);
            return info.status;
          },
          false: () => undefined,
        },
      );
    },
    [],
  );
  const recoverAppShellPackage = useCallback(
    async (request: Parameters<typeof reconcilePackage>[0]) => {
      try {
        const status = await reconcilePackage(request);
        return status === 'Superseded' ? undefined : status;
      } catch (error) {
        defaultLogger.app.appUpdate.log(
          `reconcileAppShellPackage: ${getUpdateError(error, 'cleanup').code}`,
        );
        return undefined;
      }
    },
    [reconcilePackage],
  );

  const recoverCorruptedReadyPackage = useCallback(
    async ({
      error,
      expectedSnapshot,
    }: {
      error: IUpdateErrorDTO;
      expectedSnapshot?: IAppUpdateInfo;
    }): Promise<EAppUpdateStatus | undefined> => {
      try {
        const info = await Machine.flow(
          'Corrupt',
          { code: error.code },
          {
            false: () => undefined,
            true: () =>
              backgroundApiProxy.serviceAppUpdate.invalidateCorruptedReadyPackage?.(
                error,
                expectedSnapshot,
              ),
          },
        );
        if (!info?.status) return undefined;
        return Machine.flow(
          'Recovered',
          { status: info.status, corrupt: true },
          { true: () => info.status, false: () => undefined },
        );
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
        intent?: string;
      },
    ) => {
      await runWithInstallPackageLock(async (handoff) => {
        let nativeInstallStarted = false;
        let manualInstallEntered = false;
        let recordedInstallSource = false;
        let installSourceSnapshot: IAppUpdateInfo | undefined;
        let confirmedLive: IAppUpdateInfo | undefined;
        try {
          const data =
            await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
          const fileType = getUpdateFileType(data);
          const showToastError = isShowToastError(data.updateStrategy);
          const install = async () => {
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
              const live =
                fileType === EUpdateFileType.jsBundle
                  ? data
                  : await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
              confirmedLive = live;
              return await Machine.flow(
                'InstallOwner',
                installFacts(data, live, false),
                {
                  false: () => Outcome.Withdrawn as const,
                  true: async () => {
                    defaultLogger.app.appUpdate.startInstallPackage({
                      fileType,
                      data,
                      installSource: options?.installSource,
                      readyWaitMs: data.readyAt
                        ? Math.max(0, Date.now() - data.readyAt)
                        : undefined,
                    });
                    if (
                      fileType === EUpdateFileType.appShell &&
                      !(await confirmInstall(live))
                    )
                      return Outcome.Withdrawn as const;
                    const started =
                      fileType === EUpdateFileType.jsBundle
                        ? await installReadyBundle(data)
                        : await AppUpdate.installPackage({
                            ...data,
                            ...options,
                          });
                    return Machine.flow(
                      'HandoffOutcome',
                      {
                        started: started === true,
                        manual: started === 'ManualRequired',
                      },
                      {
                        NotStarted: () => Outcome.NotStarted as const,
                        ManualRequired: () => {
                          defaultLogger.app.appUpdate.endInstallPackage(true);
                          return Outcome.ManualRequired as const;
                        },
                        HandedOff: () => {
                          nativeInstallStarted = true;
                          if (fileType === EUpdateFileType.jsBundle) handoff();
                          defaultLogger.app.appUpdate.endInstallPackage(true);
                          onSuccess();
                          return Outcome.HandedOff as const;
                        },
                      },
                    );
                  },
                },
              );
            } catch (e: unknown) {
              const error = getUpdateError(e, 'install');
              const report = async () => {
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
                  expected: data,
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
                await Machine.flow(
                  'InstallRecovery',
                  {
                    recovered: !!recoveredStatus,
                    incomplete:
                      recoveredStatus === EAppUpdateStatus.updateIncomplete,
                    toast: !!showToastError,
                    user: !!options?.userInitiated,
                    missing: error.code === EUpdateErrorCode.packageMissing,
                  },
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
              };
              await Machine.flow(
                'InstallError',
                { code: error.code, manual: false },
                {
                  Cancel: () => undefined,
                  Location: async () => {
                    await backgroundApiProxy.serviceAppUpdate
                      .installLocationFailed(error, data)
                      .catch(() => undefined);
                    await report();
                  },
                  Report: report,
                },
              );
              return Outcome[Machine.rules.ApplyError({ code: error.code })];
            }
          };
          const checkGate = () =>
            Machine.flow(
              'RestartGate',
              {
                source: 'Install',
                desktop: !!platformEnv.isDesktop,
                forced: data.updateStrategy === EUpdateStrategy.force,
              },
              {
                Allow: () => Outcome.Allowed as const,
                Probe: async () =>
                  Machine.flow(
                    'RestartProbe',
                    {
                      allowed:
                        !!(await backgroundApiProxy.serviceAppUpdate.canRestartForUpdate()),
                    },
                    {
                      Proceed: () => Outcome.Allowed as const,
                      Busy: () => Outcome.Busy as const,
                    },
                  ),
              },
            );
          await runFromSnapshot(PolicyState.Ready, Outcome.InstallNow, {
            onCheckManualGate: async () => {
              try {
                return await Machine.flow(
                  'Intent',
                  {
                    same:
                      options?.intent === undefined ||
                      options.intent === updateIntent(data),
                    current: !!data,
                    manual: true,
                  },
                  {
                    Discard: () => Outcome.Rejected as const,
                    Accept: checkGate,
                    AutoEnabled: checkGate,
                  },
                );
              } catch (error) {
                defaultLogger.app.appUpdate.log(
                  getUpdateError(error, 'install').code,
                );
                return Outcome.Rejected;
              }
            },
            onRevalidateAndApply: install,
            onEnterManual: async () => {
              manualInstallEntered = true;
              await backgroundApiProxy.serviceAppUpdate
                .resetToManualInstall(confirmedLive ?? data)
                .catch((error) => {
                  defaultLogger.app.appUpdate.log(
                    getUpdateError(error, 'install').code,
                  );
                });
              return null;
            },
          });
        } finally {
          if (
            recordedInstallSource &&
            !nativeInstallStarted &&
            !manualInstallEntered &&
            options?.installSource &&
            installSourceSnapshot?.latestVersion &&
            installSourceSnapshot.downloadUrl
          ) {
            await backgroundApiProxy.serviceAppUpdate
              .restoreInstallSource(
                options.installSource,
                installSourceSnapshot.installSource,
                installSourceSnapshot.latestVersion,
                installSourceSnapshot.downloadUrl,
              )
              .catch(() => undefined);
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
      const onPrepare = (before: boolean) =>
        Machine.flow(
          'QuitSource',
          {
            desktopShell: isDesktopAppShell,
            forced: params.updateStrategy === EUpdateStrategy.force,
          },
          {
            true: () => {
              if (before) log.endVerifyPackage(true);
            },
            false: () => {
              if (!before) log.endVerifyPackage(true);
            },
          },
        );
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
      // A retry may start by verifying an existing installer. Publish just the
      // first admitted stage, including to callers joining the same transfer.
      let publishStart = options?.onDownloadStarted;
      const publishAccepted = async (info: IAppUpdateInfo) => {
        const publish = publishStart;
        publishStart = undefined;
        await publish?.(info);
      };
      let resuming = entry !== 'download';
      const transferAbortController = new AbortController();
      const onCancelTransfer = () => {
        transferAbortController.abort();
      };
      appEventBus.on(
        EAppEventBusNames.CancelAppUpdateTransfer,
        onCancelTransfer,
      );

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
          const observed = stageInfo;
          return await Machine.flow(
            'InspectStage',
            {
              ready: stageInfo.status === EAppUpdateStatus.ready,
              done: stageInfo.status === EAppUpdateStatus.done,
              notify: stageInfo.status === EAppUpdateStatus.notify,
              same:
                getUpdateFileType(stageInfo) === fileType &&
                stageInfo.latestVersion === params.latestVersion &&
                stageInfo.jsBundleVersion === params.jsBundleVersion,
            },
            {
              false: () => Outcome.Superseded as const,
              true: async (): Promise<
                Outcome.Missing | Outcome.Rejected | null
              > => {
                ensureUpdateAttemptId();
                receipt = await service.getDownloadEvent();
                if (!receipt) {
                  const report = () => {
                    failure = {
                      step,
                      error: { code: EUpdateErrorCode.packageMissing, step },
                    };
                    return Outcome.Missing as const;
                  };
                  return Machine.flow(
                    'MissingAdmission',
                    { desktopShell: !!isDesktopAppShell },
                    {
                      Report: async () => report(),
                      Admit: async () =>
                        (await admit(step))
                          ? report()
                          : (Outcome.Rejected as const),
                    },
                  );
                }
                const skip = await getSkipGPGVerification(isJsBundle);
                if (!(await admit(step))) return Outcome.Rejected;
                if (isDesktopAppShell && publishStart) {
                  await publishAccepted({
                    ...observed,
                    status: EAppUpdateStatus[step],
                  });
                }
                if (step === 'verifyASC') {
                  log.startVerifyASC(receipt);
                  await verifySignature(
                    observed,
                    (current) => {
                      stageInfo = current;
                    },
                    receipt,
                    fileType,
                    skip,
                    transferAbortController.signal,
                  );
                  if (transferAbortController.signal.aborted) {
                    throw createUpdateError({
                      code: EUpdateErrorCode.cancelled,
                      step,
                    });
                  }
                  log.endVerifyASC(true);
                } else {
                  if (transferAbortController.signal.aborted) {
                    throw createUpdateError({
                      code: EUpdateErrorCode.cancelled,
                      step,
                    });
                  }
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
                    Promise.all([
                      operation,
                      timerUtils.wait(MIN_EXECUTION_DURATION),
                    ]),
                    step,
                    {
                      onTimeout: () => {
                        retainDownloadMutexUntil(operation);
                      },
                      awaitOperationOnTimeout: true,
                    },
                  );
                  if (transferAbortController.signal.aborted) {
                    throw createUpdateError({
                      code: EUpdateErrorCode.cancelled,
                      step,
                    });
                  }
                  if (fetch) log.endDownloadASC(true);
                  else onPrepare(true);
                }
                return null;
              },
            },
          );
        } catch (e) {
          if (e instanceof Machine.Error) throw e;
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
        return Machine.flow(
          'DiffLoss',
          {
            missing: result === Outcome.Missing,
            sameStep: failure?.error.step === step,
            bundle: isJsBundle,
            diff: Boolean(receipt?.diffDownloadUrl || receipt?.diffSha256),
          },
          { true: () => Outcome.DiffMissing as const, false: () => result },
        );
      }

      let downloaded: IUpdateDownloadedEvent;
      function archiveResult(
        allowDiff: boolean,
        result: IUpdateDownloadedEvent,
      ) {
        return Outcome[
          Machine.rules.ArchiveResult({
            bundle: isJsBundle,
            diff: !!result?.diffDownloadUrl,
            allowed: allowDiff,
          })
        ];
      }
      const classifyFailure = (error: IUpdateErrorDTO, terminal: boolean) =>
        Outcome[
          Machine.rules.FullRetry({
            terminal,
            reason: eventName(failureOutcome(error)),
          })
        ];

      function inspectDownload(
        allowDiff: false,
      ): ReturnType<IActions['onDownloadFull']>;
      function inspectDownload(
        allowDiff: true,
      ): ReturnType<IActions['onDownloadDiff']>;
      async function inspectDownload(
        allowDiff: boolean,
      ): ReturnType<IActions['onDownloadDiff']> {
        // The BG writer fences RecordFailure by attempt ID. Missing proof
        // must not leave our own transfer waiting for the watchdog.
        const unavailable = () => {
          failure = {
            step: 'download',
            error: { step: 'download', code: EUpdateErrorCode.storageError },
            terminal: false,
          };
          return Outcome.ActionFailed as const;
        };
        let live: IAppUpdateInfo;
        try {
          live = await service.getUpdateInfo();
        } catch (error) {
          if (error instanceof Machine.Error) throw error;
          return unavailable();
        }
        const observed = live.downloadedEvent;
        const failed = failure?.step === 'download' ? failure : undefined;
        const proof = receiptFacts(live, isJsBundle);
        return Machine.flow(
          'DownloadProbe',
          {
            same:
              !!attemptId &&
              matchesRequest(
                live,
                params,
                attemptId,
                EAppUpdateStatus.downloadPackage,
              ),
            failed: !!failed,
            receipt: Machine.rules.TrustedReceipt({
              valid:
                proof.valid &&
                !!downloaded &&
                !!observed &&
                downloaded.downloadUrl === observed.downloadUrl &&
                downloaded.diffDownloadUrl === observed.diffDownloadUrl &&
                downloaded.signature === observed.signature &&
                downloaded.diffSignature === observed.diffSignature &&
                sameSha256(downloaded.sha256, observed.sha256) &&
                sameSha256(downloaded.diffSha256, observed.diffSha256) &&
                downloaded.sha512 === observed.sha512,
              unsafe: proof.unsafe,
            }),
          },
          {
            ActionFailed: unavailable,
            Superseded: () => Outcome.Superseded as const,
            Failure: () =>
              failed
                ? classifyFailure(failed.error, !!failed.terminal)
                : Outcome.ActionFailed,
            Downloaded: () => archiveResult(allowDiff, observed),
          },
        );
      }

      // ArchiveResult guarantees a full-only request cannot emit DiffDownloaded.
      type IActions = Parameters<typeof runTransferMachine>[0];
      function download(
        allowDiff: false,
      ): ReturnType<IActions['onDownloadFull']>;
      function download(
        allowDiff: true,
      ): ReturnType<IActions['onDownloadDiff']>;
      async function download(
        allowDiff: boolean,
      ): ReturnType<IActions['onDownloadDiff']> {
        downloaded = undefined;
        failure = undefined;
        attemptId = rotateUpdateAttemptId();
        const softwareUpdateParams = buildSoftwareUpdateParams(
          fileType,
          params,
          attemptId,
        );
        log.softwareUpdateStarted(softwareUpdateParams);
        log.startCheckForUpdates(fileType, params.updateStrategy);
        try {
          const canStart = await service.downloadPackage(
            params,
            attemptId,
            !!options?.automatic,
          );
          if (!canStart) return Outcome.Superseded;
          await publishAccepted({
            ...params,
            status: EAppUpdateStatus.downloadPackage,
          });
          const result = await downloadArtifact(
            params,
            allowDiff,
            attemptId,
            transferAbortController.signal,
          );
          if (transferAbortController.signal.aborted) {
            throw createUpdateError({
              code: EUpdateErrorCode.cancelled,
              step: 'download',
            });
          }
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
          downloaded = result;
          return archiveResult(allowDiff, result);
        } catch (e) {
          if (e instanceof Machine.Error) throw e;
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
          return classifyFailure(error, terminal);
        }
      }

      function setTarget(info: IAppUpdateInfo) {
        params = info;
        isDesktopAppShell =
          Boolean(platformEnv.isDesktop) &&
          getUpdateFileType(params) === EUpdateFileType.appShell;
        fileType = getUpdateFileType(params);
        isJsBundle = fileType === EUpdateFileType.jsBundle;
        attemptId = params.currentUpdateAttemptId;
      }
      async function prepareRetry(preserveArtifact: boolean) {
        const updated = await service.prepareUserUpdateRetry({
          expected: params,
          preserveArtifact,
          ...Machine.flow(
            'RetryRefresh',
            {
              desktopShell: isDesktopAppShell,
              preserve: preserveArtifact,
            },
            { true: () => ({}), false: () => ({ refreshRelease: false }) },
          ),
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
        return Machine.flow(
          'ClaimTarget',
          {
            matching: true,
            eligible:
              !preserveArtifact || (await service.canDownloadCurrentTarget()),
          },
          {
            false: () => Outcome.Rejected as const,
            true: () => {
              setTarget(updated);
              resuming = preserveArtifact;
              return Outcome.Rechecked as const;
            },
          },
        );
      }

      try {
        await runTransferMachine(
          {
            async onReadTransfer() {
              setTarget(snapshot ?? (await service.getUpdateInfo()));
              const read = () => {
                const { valid, unsafe, retryable } = receiptFacts(
                  params,
                  isJsBundle,
                );
                return Outcome[
                  Machine.rules.TransferEntry({
                    valid: Machine.rules.TrustedReceipt({ valid, unsafe }),
                    retryable,
                    status: params.status ?? EAppUpdateStatus.notify,
                    entry,
                    manual: !!options?.userInitiated,
                  })
                ];
              };
              const discard = () => Outcome.Superseded as const;
              return Machine.flow(
                'Intent',
                transferIntentFacts(params, options),
                {
                  Discard: discard,
                  AutoEnabled: read,
                  Accept: () =>
                    Machine.flow('Reenter', reentryFacts(params, 'Accept'), {
                      Eligible: read,
                      Ineligible: discard,
                    }),
                },
              );
            },
            onKeepRetry: () => prepareRetry(true),
            onResetRetry: () => prepareRetry(false),
            async onReadArtifact() {
              const select = () => {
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
              };
              if (!isDesktopAppShell) return select();
              const checkResult =
                await service.verifyDesktopAppShellBeforeDownload({
                  latestVersion: params.latestVersion,
                  isManualCheck: options?.userInitiated,
                });
              const refreshed = checkResult.allowed
                ? checkResult.updateInfo
                : undefined;
              // Preflight can publish new metadata at the same version. Only
              // the confirmed optional installer may proceed on this click.
              const changed =
                !!options?.userInitiated &&
                !!options.intent &&
                !!refreshed &&
                params.updateStrategy !== EUpdateStrategy.force &&
                presentationIntent(refreshed) !== presentationIntent(params);
              const promoted =
                changed && refreshed?.updateStrategy === EUpdateStrategy.force;
              const forced = checkResult.allowed
                ? undefined
                : checkResult.forceUpdateVersion;
              const forceVersion = promoted ? refreshed.latestVersion : forced;
              return Machine.flow(
                'DesktopArtifact',
                {
                  allowed: checkResult.allowed,
                  force: !!forceVersion,
                  changed,
                  manualToSilent:
                    params.status === EAppUpdateStatus.notify &&
                    params.updateStrategy === EUpdateStrategy.manual &&
                    refreshed?.status === EAppUpdateStatus.notify &&
                    refreshed.updateStrategy === EUpdateStrategy.silent,
                  sameArtifact:
                    !!refreshed &&
                    updateIntent({
                      ...refreshed,
                      updateStrategy: params.updateStrategy,
                    }) === updateIntent(params),
                },
                {
                  RecheckAuto: () => {
                    // The foreground waits for this transfer to release its slot
                    // before checking the new intent, preference and eligibility.
                    if (refreshed && !transferAbortController.signal.aborted) {
                      appEventBus.emit(
                        EAppEventBusNames.StartAutoDownloadUpdate,
                        {
                          decision: 'appShellUpdate',
                          intent: updateIntent(refreshed),
                        },
                      );
                    }
                    return Outcome.Rejected as const;
                  },
                  Stop: () => Outcome.Rejected as const,
                  Prompt: () => {
                    if (forceVersion) options?.onForceUpdate?.(forceVersion);
                    return Outcome.Rejected as const;
                  },
                  Continue: () => {
                    if (refreshed) setTarget(refreshed);
                    return select();
                  },
                },
              );
            },
            onDownloadFull: () => download(false),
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
                  downloadedEvent: stageInfo.downloadedEvent ?? receipt,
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
                if (restored.status) promptIncomplete(restored, true);
                return Outcome.Marked;
              } catch (e) {
                const error = getUpdateError(e, 'cleanup');
                failure = { step, error };
                return failureOutcome(error);
              }
            },
            async onReconcileMissing() {
              if (!failure || !stageInfo || failure.step === 'download')
                return Outcome.Unresolved;
              try {
                const recovered = await reconcilePackage({
                  expected: {
                    ...stageInfo,
                    status: EAppUpdateStatus[failure.step],
                    downloadedEvent: stageInfo.downloadedEvent ?? receipt,
                  },
                  fileType,
                  error: failure.error,
                  showIncompleteDialog: true,
                });
                return Outcome[
                  Machine.rules.RecoverResult({
                    same: recovered !== 'Superseded',
                    recovered: !!recovered,
                  })
                ];
              } catch (e) {
                const error = getUpdateError(e, 'cleanup');
                failure = { step: failure.step, error };
                return failureOutcome(error);
              }
            },
            async onCancelAttempt() {
              try {
                const target = stageInfo ?? params;
                const committed = await service.cancelInFlightUpdate({
                  attemptId,
                  latestVersion: target.latestVersion,
                  jsBundleVersion: target.jsBundleVersion,
                });
                return Outcome[
                  Machine.rules.CancelResult({ committed: !!committed })
                ];
              } catch (e) {
                const error = getUpdateError(e, 'download');
                defaultLogger.app.appUpdate.log(error.code);
                return failureOutcome(error);
              }
            },
            async onRecordFailure() {
              try {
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
                  if (terminal !== undefined)
                    Machine.flow(
                      'ShowError',
                      {
                        silent:
                          params.updateStrategy === EUpdateStrategy.silent,
                        seamless:
                          params.updateStrategy === EUpdateStrategy.seamless,
                      },
                      {
                        true: () => showUpdateError(error),
                        false: () => undefined,
                      },
                    );
                  return Outcome.Recorded;
                }
                if (!stageInfo) return Outcome.ActionFailed;
                if (receipt) {
                  const reason = createUpdateError(error);
                  if (step === 'downloadASC') log.endDownloadASC(false, reason);
                  else if (step === 'verifyASC')
                    log.endVerifyASC(false, reason);
                  else if (error.step !== 'install')
                    log.endVerifyPackage(false, reason);
                }
                const recorded = await Machine.act(step, {
                  downloadASC: () =>
                    service.downloadASCFailed(error, attemptId),
                  verifyASC: () => service.verifyASCFailed(error, attemptId),
                  verifyPackage: () =>
                    service.verifyPackageFailed(error, attemptId),
                });
                return recorded ? Outcome.Recorded : Outcome.Rejected;
              } catch (e) {
                const error = getUpdateError(e, 'download');
                defaultLogger.app.appUpdate.log(error.code);
                return failureOutcome(error);
              }
            },
            async onPrepareTarget() {
              try {
                const result = await service.readyToInstall(
                  attemptId,
                  stageInfo
                    ? {
                        ...stageInfo,
                        status: EAppUpdateStatus.verifyPackage,
                        downloadedEvent: stageInfo.downloadedEvent ?? receipt,
                      }
                    : undefined,
                );
                return Machine.flow(
                  'Prepared',
                  { result },
                  {
                    Publish: () => {
                      onPrepare(false);
                      return Outcome.Published as const;
                    },
                    Stop: () => {
                      failure = {
                        step: 'verifyPackage',
                        error: {
                          step: 'verifyPackage',
                          code: EUpdateErrorCode.installFailed,
                        },
                      };
                      return Outcome[result];
                    },
                  },
                );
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
            Machine.flow(
              'ResumeToast',
              {
                manual: !!options?.userInitiated,
                cancelled: error.code === EUpdateErrorCode.cancelled,
              },
              {
                true: () => showUpdateError(error),
                false: () => undefined,
              },
            );
          },
          {
            onInspectDownload: () => inspectDownload(true),
            onInspectFull: () => inspectDownload(false),
          },
        );
      } catch (e) {
        if (
          e instanceof Machine.Error &&
          (e.reason === Machine.Failure.Conflict ||
            e.reason === Machine.Failure.Cancelled)
        ) {
          return;
        }
        throw e;
      } finally {
        appEventBus.off(
          EAppEventBusNames.CancelAppUpdateTransfer,
          onCancelTransfer,
        );
      }
    },
    [showUpdateError, reconcilePackage],
  );

  const onBlocked = useCallback(
    async (
      entry: 'download' | ICheckStep,
      options?: ITransferOptions,
      claim?: (
        publishStarted?: ITransferOptions['onDownloadStarted'],
      ) => Promise<'executed' | 'skipped'>,
    ) => {
      defaultLogger.app.appUpdate.log(
        `${entry}: blocked by unsettled prior native update operation after bounded wait; preserving resume artifacts`,
      );
      if (options?.userInitiated)
        showUpdateError({ code: EUpdateErrorCode.timeout, step: entry });
      const defer = async (next: 'download' | 'verifyASC') => {
        const target = await readPendingSignatureTarget(options);
        if (!target) return;
        const resume = async (onDownloadStarted = options?.onDownloadStarted) =>
          claim
            ? claim(onDownloadStarted)
            : runTransfer(next, { ...options, onDownloadStarted }).then(
                () => 'executed' as const,
              );
        await Machine.flow(
          'Defer',
          { pending: hasPendingNativeOperation() },
          {
            Inline: async () => {
              claimQueuedSettlementCallbackForCurrentSlot();
              await resume();
            },
            Queue: async () => {
              scheduleAfterPendingNativeOperation(() => {
                void (async () => {
                  const current = async () => ({
                    present: !!target,
                    same:
                      (await readPendingSignatureTarget(options)) === target,
                  });
                  await Machine.flow('DeferredTarget', await current(), {
                    Skip: () => undefined,
                    Continue: () =>
                      withDownloadMutex(
                        async (publishStarted) =>
                          Machine.flow('DeferredTarget', await current(), {
                            Skip: () => 'skipped' as const,
                            Continue: () => resume(publishStarted),
                          }),
                        { isDeferredRecovery: true },
                      ),
                  });
                })();
              });
            },
          },
        );
      };
      await Machine.flow(
        'OnBlocked',
        { manual: !!options?.userInitiated, verify: entry === 'verifyASC' },
        {
          Ignore: () => undefined,
          download: () => defer('download'),
          verifyASC: () => defer('verifyASC'),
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
      return withDownloadMutex(
        (publishStarted) =>
          runTransfer(entry, { ...options, onDownloadStarted: publishStarted }),
        {
          onDownloadStarted: options?.onDownloadStarted,
          onPendingTimeout: () => onBlocked(entry, options),
        },
      );
    }
    return {
      downloadPackage: (options?: ITransferOptions) =>
        dispatch('download', options),
      downloadASC: (options?: ITransferOptions) =>
        dispatch('downloadASC', options),
      verifyASC: (options?: ITransferOptions) => dispatch('verifyASC', options),
      verifyPackage: (options?: ITransferOptions) =>
        dispatch('verifyPackage', options),
      resumeTransfer: (
        onForceUpdate: ITransferOptions['onForceUpdate'],
        request?: { step?: IRecoveryStep; recoveryId?: string },
        cancelled?: () => boolean,
      ) => {
        const claim = async (
          onDownloadStarted?: ITransferOptions['onDownloadStarted'],
        ) => {
          const service = backgroundApiProxy.serviceAppUpdate;
          const expected = await service.getUpdateInfo();
          const cancelledBeforeClaim = !!cancelled?.();
          const step = cancelledBeforeClaim
            ? undefined
            : await service.shouldResumeStalledDownload({
                ...request,
                expected,
              });
          return Machine.flow(
            'ResumeClaim',
            { claimed: !!step, cancelled: cancelledBeforeClaim },
            {
              Skip: () => 'skipped' as const,
              Execute: async () => {
                if (!step) return 'skipped' as const;
                await runTransfer(
                  Machine.rules.ResumeAction({ entry: step }),
                  { onForceUpdate, automatic: true, onDownloadStarted },
                  expected,
                );
                return 'executed' as const;
              },
            },
          );
        };
        return withDownloadMutex(claim, {
          isDeferredRecovery: true,
          onPendingTimeout: () =>
            onBlocked('verifyASC', { onForceUpdate }, claim),
        }).catch((error: unknown) => {
          defaultLogger.app.appUpdate.log(
            `Recovery failed ${getUpdateError(error, 'download').code}`,
          );
        });
      },
    };
  }, [onBlocked, runTransfer]);

  const requestTransfer = useCallback(
    (status?: EAppUpdateStatus, intent?: string) => {
      if (!status) return undefined;
      return Machine.flow(
        'Manual',
        { status },
        {
          Start: () => downloadPackage({ userInitiated: true, intent }),
          Retry: () => downloadPackage({ userInitiated: true, intent }),
          Ignore: () => undefined,
        },
      );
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
      intent,
    }: {
      intent: string;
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
        onConfirm: async () => {
          const checks = await Promise.all([
            backgroundApiProxy.serviceAppUpdate.getUpdateInfo(),
            backgroundApiProxy.serviceApp.isAppLocked(),
          ]).catch((error: unknown) => {
            defaultLogger.app.appUpdate.log(
              getUpdateError(error, 'download').code,
            );
          });
          if (!checks) return;
          const [live, locked] = checks;
          Machine.flow(
            'IncompleteDialog',
            {
              same: updateIntent(live) === intent,
              status: live.status,
              locked,
            },
            {
              true: () => {
                void downloadPackage({ userInitiated: true, intent });
                onConfirm?.();
              },
              false: () => undefined,
            },
          );
        },
        onCancelText: intl.formatMessage({
          id: ETranslations.global_later,
        }),
        onCancel: () => onCancel?.(),
      });
    },
    [downloadPackage, intl],
  );

  const manualInstallPackage = useCallback(
    async (captured: IAppUpdateInfo) => {
      await runWithInstallPackageLock(async () => {
        let lockUntilRestart = false;
        const initialUpdateInfo =
          await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
        return Machine.flow(
          'InstallOwner',
          installFacts(captured, initialUpdateInfo, true),
          {
            false: () => ({ lockUntilRestart: false }),
            true: async () => {
              const params = initialUpdateInfo.downloadedEvent;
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
                } else {
                  if (!(await confirmInstall(initialUpdateInfo, true)))
                    return { lockUntilRestart: false };
                  await AppUpdate.manualInstallPackage({
                    ...params,
                    buildNumber: String(platformEnv.buildNumber || 1),
                  });
                }
                Machine.flow(
                  'HandoffStarted',
                  {
                    started:
                      fileType !== EUpdateFileType.jsBundle || lockUntilRestart,
                  },
                  {
                    true: () =>
                      defaultLogger.app.appUpdate.endManualInstallPackage(true),
                    false: () => undefined,
                  },
                );
              } catch (e) {
                const error = getUpdateError(e, 'install');
                const report = async () => {
                  defaultLogger.app.appUpdate.endManualInstallPackage(
                    false,
                    createUpdateError(error),
                  );
                  const appUpdateInfo =
                    await backgroundApiProxy.serviceAppUpdate.getUpdateInfo();
                  void backgroundApiProxy.serviceAppUpdate.reportOtaInstallFailure?.(
                    initialUpdateInfo,
                    error,
                  );
                  await Machine.flow(
                    'InstallOwner',
                    installFacts(initialUpdateInfo, appUpdateInfo, true),
                    {
                      false: () => undefined,
                      true: async () => {
                        const recoveredStatus = await recoverAppShellPackage({
                          expected: initialUpdateInfo,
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
                        const prompt = (info: IAppUpdateInfo) =>
                          showUpdateInCompleteDialog({
                            intent: updateIntent(info),
                            onConfirm: () => {
                              navigation.popStack();
                            },
                          });
                        await Machine.flow(
                          'ManualFailure',
                          {
                            recovered: !!recoveredStatus,
                            incomplete:
                              recoveredStatus ===
                              EAppUpdateStatus.updateIncomplete,
                            corrupted: !!corruptedStatus,
                            retry: corruptedStatus === EAppUpdateStatus.notify,
                          },
                          {
                            Recovered: async () => undefined,
                            Prompt: async () => {
                              prompt({
                                ...initialUpdateInfo,
                                downloadedEvent: undefined,
                                readyAt: undefined,
                              });
                            },
                            Error: async () => {
                              showUpdateError(error);
                              prompt({
                                ...initialUpdateInfo,
                                downloadedEvent: undefined,
                                readyAt: undefined,
                              });
                            },
                            Reset: async () => {
                              showUpdateError(error);
                              await backgroundApiProxy.serviceAppUpdate.resetToInComplete(
                                updateIntent(initialUpdateInfo),
                                initialUpdateInfo,
                              );
                              prompt(initialUpdateInfo);
                            },
                          },
                        );
                      },
                    },
                  );
                };
                await Machine.flow(
                  'InstallError',
                  { code: error.code, manual: true },
                  {
                    Cancel: () => undefined,
                    Report: report,
                    Location: report,
                  },
                );
                return { lockUntilRestart: false };
              }
              return { lockUntilRestart };
            },
          },
        );
      });
    },
    [
      showUpdateError,
      navigation,
      recoverAppShellPackage,
      recoverCorruptedReadyPackage,
      showUpdateInCompleteDialog,
    ],
  );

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
