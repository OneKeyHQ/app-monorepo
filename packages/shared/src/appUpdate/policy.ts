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

// A persisted in-flight stage requests resumption. The hook retains its
// mutex, receipt checks and retry budget.
export function transferStep(status: EAppUpdateStatus) {
  const waiting: Partial<Record<EAppUpdateStatus, PolicyState>> = {
    [EAppUpdateStatus.downloadPackage]: PolicyState.RetryDownload,
    [EAppUpdateStatus.downloadASC]: PolicyState.RetryFetch,
    [EAppUpdateStatus.verifyASC]: PolicyState.RetryVerify,
    [EAppUpdateStatus.verifyPackage]: PolicyState.RetryPackage,
  };
  const state = waiting[status];
  if (state === undefined) return null;
  switch (actionFor(state, PolicyEvent.Available)) {
    case 'ReadArtifact':
      return 'downloadPackage' as const;
    case 'FetchSignature':
      return 'downloadASC' as const;
    case 'VerifySignature':
      return 'verifyASC' as const;
    case 'CheckPackage':
      return 'verifyPackage' as const;
    default:
      return null;
  }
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

// Only classify persisted evidence here. Transfer selects the next action.
export function retryEvidence(
  info: IAppUpdateInfo,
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
  const digest = info.jsBundle?.sha256 ?? info.sha256;
  if (
    !receipt ||
    !info.latestVersion ||
    (receipt.latestVersion && receipt.latestVersion !== info.latestVersion) ||
    (receipt.bundleVersion && receipt.bundleVersion !== info.jsBundleVersion) ||
    (digest && receipt.sha256 && digest !== receipt.sha256) ||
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

export function resumeDownloadStage(
  status: EAppUpdateStatus,
  isBundle: boolean,
): 'downloadPackage' | 'downloadASC' | 'verifyASC' | null {
  const stages: Partial<Record<EAppUpdateStatus, EAppUpdateStatus>> = {
    [EAppUpdateStatus.downloadPackageFailed]: EAppUpdateStatus.downloadPackage,
    [EAppUpdateStatus.downloadASCFailed]: EAppUpdateStatus.downloadASC,
    [EAppUpdateStatus.verifyASCFailed]: isBundle
      ? EAppUpdateStatus.verifyASC
      : undefined,
  };
  const stage = stages[status];
  const next = stage && transferStep(stage);
  return next && next !== 'verifyPackage' ? next : null;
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
