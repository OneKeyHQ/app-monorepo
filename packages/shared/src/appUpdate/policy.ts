import {
  EUpdateErrorCode,
  isRetryableUpdateError,
} from '../modules3rdParty/auto-update/error';

import {
  Event as PolicyEvent,
  State as PolicyState,
  actionFor,
  destination,
} from './formal/generated/UpdatePolicyDecisions';
import { EAppUpdateStatus, EUpdateStrategy } from './type';

import type { Actions } from './formal/generated/UpdatePolicyDecisions';
import type { IAppUpdateInfo, IUpdateDecision } from './type';

// Keep the wire enums and persisted statuses independent of generated ordinals.
type IResult<K extends keyof Actions> = Awaited<ReturnType<Actions[K]>>;

const modes = {
  [EUpdateStrategy.manual]: PolicyEvent.Manual,
  [EUpdateStrategy.force]: PolicyEvent.Force,
  [EUpdateStrategy.silent]: PolicyEvent.Silent,
  [EUpdateStrategy.seamless]: PolicyEvent.Seamless,
} as const satisfies Record<EUpdateStrategy, IResult<'onReadMode'>>;

export function isAutoUpdateStrategy(strategy: EUpdateStrategy) {
  const mode = modes[strategy];
  return (
    mode !== undefined &&
    destination(PolicyState.Mode, mode) === PolicyState.Preference
  );
}

type IReleaseInput = {
  decision: IUpdateDecision;
  strategy: EUpdateStrategy;
  store: boolean;
  autoEnabled: boolean;
};

// A release is already classified by resolveUpdateDecision. Project its
// observed inputs until the next UI or transfer action. No heap owns a second
// mutable copy of the persisted update status.
export function releaseAction({
  decision,
  strategy,
  store,
  autoEnabled,
}: IReleaseInput) {
  if (decision === 'jsBundleRollback') {
    return actionFor(PolicyState.Compare, PolicyEvent.BundleOlder);
  }
  if (decision !== 'appShellUpdate' && decision !== 'jsBundleUpgrade')
    return null;
  const mode = modes[strategy];
  if (mode === undefined) return null;
  const shell = decision === 'appShellUpdate';
  let action = actionFor(
    PolicyState.Compare,
    shell ? PolicyEvent.ShellNewer : PolicyEvent.BundleNewer,
  );
  if (action === 'ReadChannel') {
    let channel: IResult<'onReadChannel'> = PolicyEvent.Direct;
    if (store)
      channel =
        strategy === EUpdateStrategy.force
          ? PolicyEvent.ForcedStore
          : PolicyEvent.Store;
    action = actionFor(PolicyState.Channel, channel);
  }
  if (action === 'ReadMode') action = actionFor(PolicyState.Mode, mode);
  if (action === 'ReadPreference') {
    return actionFor(
      PolicyState.Preference,
      autoEnabled ? PolicyEvent.Enabled : PolicyEvent.AutoOff,
    );
  }
  return action;
}

export function shouldDownloadRelease(input: IReleaseInput) {
  return releaseAction(input) === 'ReadArtifact';
}

export const recoverySteps = {
  [PolicyState.RetryDownload]: 'downloadPackage',
  [PolicyState.RetryFetch]: 'downloadASC',
  [PolicyState.RetryVerify]: 'verifyASC',
  [PolicyState.RetryPackage]: 'verifyPackage',
} as const;
export type IRecoveryStep = (typeof recoverySteps)[keyof typeof recoverySteps];
export function transferStep(status: EAppUpdateStatus) {
  return (
    Object.values(recoverySteps).find(
      (step) => EAppUpdateStatus[step] === status,
    ) ?? null
  );
}

export function completionAction({
  strategy,
  rollback,
  desktopPackage,
  alreadySeen,
}: {
  strategy: EUpdateStrategy;
  rollback: boolean;
  desktopPackage: boolean;
  alreadySeen: boolean;
}) {
  let result: IResult<'onFinalize'> = modes[strategy];
  if (rollback) result = PolicyEvent.Rollback;
  else if (desktopPackage) result = PolicyEvent.DesktopPackage;
  else if (alreadySeen) result = PolicyEvent.AlreadySeen;
  return result === undefined
    ? null
    : actionFor(PolicyState.Completion, result);
}

export function shouldQueuePreparedUpdate({
  decision,
  strategy,
  manualDesktop,
}: {
  decision: IUpdateDecision;
  strategy: EUpdateStrategy;
  manualDesktop: boolean;
}) {
  if (
    decision !== 'jsBundleRollback' &&
    decision !== 'jsBundleUpgrade' &&
    decision !== 'appShellUpdate'
  )
    return false;
  let mode: IResult<'onReadReadyMode'> = modes[strategy];
  if (decision === 'jsBundleRollback') mode = PolicyEvent.Rollback;
  else if (
    decision === 'appShellUpdate' &&
    manualDesktop &&
    strategy === EUpdateStrategy.manual
  )
    mode = PolicyEvent.ManualDesktop;
  if (mode === undefined) return false;
  const next = destination(PolicyState.Ready, mode);
  return next === PolicyState.Queue || next === PolicyState.Cold;
}

export function isMatchingDownloadedRelease({
  event,
  appVersion,
  bundleVersion,
  sha256,
  isJsBundle,
}: {
  event: IAppUpdateInfo['downloadedEvent'];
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

// Only classify persisted evidence here. Transfer selects the next action.
export function retryEvidence(
  info: IAppUpdateInfo,
  isJsBundle = Boolean(info.jsBundle),
):
  | PolicyEvent.BeginDownload
  | PolicyEvent.InvalidReceipt
  | PolicyEvent.RetryFetchOnly
  | PolicyEvent.RetrySignature
  | PolicyEvent.RetryArchive {
  const { status, downloadedEvent: receipt, updateError: error } = info;
  if (
    ![
      EAppUpdateStatus.downloadASCFailed,
      EAppUpdateStatus.verifyASCFailed,
      EAppUpdateStatus.verifyPackageFailed,
    ].includes(status)
  )
    return PolicyEvent.BeginDownload;
  if (
    !receipt ||
    !isMatchingDownloadedRelease({
      event: receipt,
      appVersion: info.latestVersion,
      bundleVersion: info.jsBundleVersion,
      sha256: info.jsBundle?.sha256,
      isJsBundle,
    }) ||
    (!isJsBundle &&
      info.sha256 &&
      info.sha256.toLowerCase() !== receipt.sha256?.toLowerCase()) ||
    (receipt.bundleVersion && receipt.bundleVersion !== info.jsBundleVersion) ||
    (info.sha512 && info.sha512 !== receipt.sha512) ||
    (receipt.diffSha256 &&
      info.jsBundle?.diffSha256?.toLowerCase() !==
        receipt.diffSha256.toLowerCase()) ||
    (receipt.diffSignature &&
      info.jsBundle?.diffSignature !== receipt.diffSignature) ||
    (error &&
      [
        EUpdateErrorCode.integrityFailed,
        EUpdateErrorCode.securityRejected,
        EUpdateErrorCode.incompatible,
        EUpdateErrorCode.packageMissing,
        EUpdateErrorCode.invalidArgument,
      ].includes(error.code))
  )
    return PolicyEvent.InvalidReceipt;
  if (status === EAppUpdateStatus.downloadASCFailed)
    return PolicyEvent.RetryFetchOnly;
  if (status === EAppUpdateStatus.verifyASCFailed)
    return PolicyEvent.RetrySignature;
  return error && isRetryableUpdateError(error)
    ? PolicyEvent.RetryArchive
    : PolicyEvent.InvalidReceipt;
}

export function reconcileStartup(
  aligned: boolean,
  sameBuild: boolean,
  retryDue: boolean,
) {
  let result: IResult<'onReadStartup'> = PolicyEvent.PendingValid;
  if (aligned) result = PolicyEvent.Aligned;
  else if (!sameBuild) result = PolicyEvent.BuildChanged;
  else if (!retryDue) result = PolicyEvent.NotDue;
  switch (destination(PolicyState.StartupCheck, result)) {
    case PolicyState.Completion:
      return 'complete';
    case PolicyState.Stopped:
      return 'discard';
    case PolicyState.Gate:
      return 'check';
    default:
      return 'wait';
  }
}

export function missingBundleRecovery(older: boolean, alreadyBuiltin: boolean) {
  let result: IResult<'onReadRollback'> = PolicyEvent.OtherTarget;
  if (older)
    result = alreadyBuiltin
      ? PolicyEvent.AlreadyBuiltin
      : PolicyEvent.OlderCustom;
  switch (destination(PolicyState.Missing, result)) {
    case PolicyState.Confirm:
      return 'restore';
    case PolicyState.Stopped:
      return 'clear';
    default:
      return 'recover';
  }
}

export function canHandOffUpdate({
  expired,
  quarantined,
}: {
  expired: boolean;
  quarantined: boolean;
}) {
  let result: IResult<'onCheckGate'> = PolicyEvent.Allowed;
  if (expired) result = PolicyEvent.Expired;
  else if (quarantined) result = PolicyEvent.BootFailed;
  return actionFor(PolicyState.Gate, result) === 'RevalidateAndApply';
}

// Only the pending-task owner can downgrade. A UI callback may outlive
// the ready snapshot or a different revision may reuse the same URL.
export function canInstallBundleFromUi(
  captured: IAppUpdateInfo,
  live: IAppUpdateInfo,
  currentBundle: string,
  receipt = captured.downloadedEvent,
) {
  const { latestVersion, jsBundleVersion } = live;
  if (
    !receipt ||
    !latestVersion ||
    !jsBundleVersion ||
    live.isRollbackTarget ||
    captured.isRollbackTarget ||
    !Number.isSafeInteger(Number(jsBundleVersion)) ||
    !Number.isSafeInteger(Number(currentBundle)) ||
    Number(jsBundleVersion) <= Number(currentBundle) ||
    captured.latestVersion !== latestVersion ||
    captured.jsBundleVersion !== jsBundleVersion ||
    captured.currentUpdateAttemptId !== live.currentUpdateAttemptId ||
    captured.updateStrategy !== live.updateStrategy ||
    captured.readyAt !== live.readyAt ||
    captured.status !== live.status ||
    (receipt.latestVersion && receipt.latestVersion !== latestVersion) ||
    (receipt.bundleVersion &&
      String(receipt.bundleVersion) !== String(jsBundleVersion))
  )
    return false;
  const stored = live.downloadedEvent;
  if (captured.downloadedEvent && !stored) return false;
  if (
    stored &&
    (receipt.signature !== stored.signature ||
      receipt.sha256 !== stored.sha256 ||
      receipt.downloadUrl !== stored.downloadUrl ||
      receipt.bundleVersion !== stored.bundleVersion ||
      receipt.latestVersion !== stored.latestVersion)
  )
    return false;
  const ignored = live.ignoredTargets?.[`${latestVersion}:${jsBundleVersion}`];
  return canHandOffUpdate({
    expired: false,
    quarantined:
      ignored?.reason === 'BOOT_FAILED' && ignored.expiresAt > Date.now(),
  });
}
