import {
  EUpdateErrorCode,
  isRetryableUpdateError,
} from '../modules3rdParty/auto-update/error';

import {
  Machine,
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
  const input = Machine.rules.ReleaseInput({ decision });
  if (input === 'Ignore') return null;
  const mode = modes[strategy];
  if (mode === undefined && input !== 'BundleOlder') return null;
  let action = actionFor(PolicyState.Compare, PolicyEvent[input]);
  if (action === 'ReadChannel') {
    const channel: IResult<'onReadChannel'> =
      PolicyEvent[
        Machine.rules.ChannelInput({
          store: !!store,
          forced: strategy === EUpdateStrategy.force,
        })
      ];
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
  const input = Machine.rules.FinalInput({
    rollback: !!rollback,
    desktopPackage: !!desktopPackage,
    alreadySeen: !!alreadySeen,
  });
  const result: IResult<'onFinalize'> =
    input === 'Mode' ? modes[strategy] : PolicyEvent[input];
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
  const input = Machine.rules.QueueInput({
    decision,
    manualDesktop: !!manualDesktop,
    manual: strategy === EUpdateStrategy.manual,
  });
  if (input === 'Ignore') return false;
  const mode: IResult<'onReadReadyMode'> =
    input === 'Mode' ? modes[strategy] : PolicyEvent[input];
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

// Generated numeric ordinals stay local. The same names key finite decisions.
type ILabel<T, E> = { [K in keyof T]: T[K] extends E ? K : never }[keyof T];
export function eventName<E extends PolicyEvent>(event: E) {
  return PolicyEvent[event] as ILabel<typeof PolicyEvent, E>;
}
export function stateName<T extends PolicyState>(state: T) {
  return PolicyState[state] as ILabel<typeof PolicyState, T>;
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
  return PolicyEvent[Machine.rules.Receipt(receiptFacts(info, isJsBundle))];
}

export function receiptFacts(info: IAppUpdateInfo, isJsBundle: boolean) {
  const { status, downloadedEvent: receipt, updateError: error } = info;
  const valid = !(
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
      info.jsBundle?.diffSignature !== receipt.diffSignature)
  );
  return {
    status,
    valid,
    unsafe: Machine.rules.UnsafeReceipt({
      code: error?.code ?? EUpdateErrorCode.unknown,
    }),
    retryable: !!error && isRetryableUpdateError(error),
  };
}

export function reconcileStartup(
  aligned: boolean,
  sameBuild: boolean,
  retryDue: boolean,
) {
  const result: IResult<'onReadStartup'> =
    PolicyEvent[
      Machine.rules.StartupInput({
        aligned: !!aligned,
        sameBuild: !!sameBuild,
        retryDue: !!retryDue,
      })
    ];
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
  const result: IResult<'onReadRollback'> =
    PolicyEvent[
      Machine.rules.RollbackInput({
        older: !!older,
        alreadyBuiltin: !!alreadyBuiltin,
      })
    ];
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
  const result: IResult<'onCheckGate'> =
    PolicyEvent[
      Machine.rules.GateInput({
        expired: !!expired,
        quarantined: !!quarantined,
      })
    ];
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
    !Number.isSafeInteger(Number(jsBundleVersion)) ||
    !Number.isSafeInteger(Number(currentBundle)) ||
    !Machine.rules.CanApplyBundle({
      rollback: !!(live.isRollbackTarget || captured.isRollbackTarget),
      newer: Number(jsBundleVersion) > Number(currentBundle),
    }) ||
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
