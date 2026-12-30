import {
  EUpdateErrorCode,
  isRetryableUpdateError,
} from '../modules3rdParty/auto-update/error';

import {
  Machine,
  Event as PolicyEvent,
  State as PolicyState,
} from './formal/generated/UpdatePolicyDecisions';
import { EAppUpdateStatus, EUpdateStrategy } from './type';

import type { IAppUpdateInfo, IUpdateDecision } from './type';

// Older shell tasks did not persist SHA-512. Only borrow it from the
// corresponding downloaded file and compare it with the release digest.
export function shellReceiptDigest(
  queued: { latestVersion?: string; downloadUrl?: string; sha512?: string },
  receipt?: IAppUpdateInfo['downloadedEvent'],
) {
  return (
    queued.sha512 ??
    (queued.downloadUrl &&
    queued.downloadUrl === receipt?.downloadUrl &&
    queued.latestVersion === receipt.latestVersion
      ? receipt.sha512
      : undefined)
  );
}

// A signed URL may rotate while the immutable artifact stays the same.
export function sameUpdateArtifact(
  version: boolean,
  queued: {
    latestVersion?: string;
    downloadUrl?: string;
    sha256?: string;
    sha512?: string;
    signature?: string;
  } = {},
  incoming?: { sha256?: string; sha512?: string; signature?: string },
  legacyReceipt?: IAppUpdateInfo['downloadedEvent'],
) {
  // The original JS task stored the signature but omitted the digest.
  const receiptMatches =
    !!legacyReceipt &&
    !!queued.signature &&
    queued.signature === legacyReceipt.signature &&
    'appVersion' in queued &&
    queued.appVersion === legacyReceipt.latestVersion &&
    'bundleVersion' in queued &&
    queued.bundleVersion === legacyReceipt.bundleVersion &&
    !!incoming?.sha256 &&
    /^[a-fA-F0-9]{64}$/.test(incoming.sha256) &&
    legacyReceipt.sha256?.toLowerCase() === incoming.sha256.toLowerCase();
  return Machine.rules.ArtifactOwner({
    version,
    digest:
      (!incoming?.sha256 ||
        queued.sha256?.toLowerCase() === incoming.sha256.toLowerCase() ||
        (!queued.sha256 && receiptMatches)) &&
      (!incoming?.sha512 ||
        shellReceiptDigest(queued, legacyReceipt) === incoming.sha512),
    signature: !incoming?.signature || queued.signature === incoming.signature,
  });
}

// Keep the wire enums and persisted statuses independent of generated ordinals.
const modes = {
  [EUpdateStrategy.manual]: 'Manual',
  [EUpdateStrategy.force]: 'Force',
  [EUpdateStrategy.silent]: 'Silent',
  [EUpdateStrategy.seamless]: 'Seamless',
} as const satisfies Record<EUpdateStrategy, string>;

export function wireMode(strategy?: EUpdateStrategy) {
  return (strategy === undefined ? undefined : modes[strategy]) ?? 'Unknown';
}

export function isAutoUpdateStrategy(strategy: EUpdateStrategy) {
  return Machine.rules.IsAuto({ mode: wireMode(strategy) });
}

type IReleaseInput = {
  decision: IUpdateDecision;
  strategy: EUpdateStrategy;
  store: boolean;
  autoEnabled: boolean;
};

export function releaseFacts({
  decision,
  strategy,
  store,
  autoEnabled,
}: IReleaseInput) {
  return {
    decision,
    mode: wireMode(strategy),
    store: !!store,
    enabled: !!autoEnabled,
  } as const;
}

export function releaseAction(input: IReleaseInput) {
  return Machine.flow('Release', releaseFacts(input), {
    None: () => null,
    ShowStore: () => 'ShowStore' as const,
    ShowForced: () => 'ShowForced' as const,
    ShowForcedStore: () => 'ShowForcedStore' as const,
    ReadArtifact: () => 'ReadArtifact' as const,
    ShowOptIn: () => 'ShowOptIn' as const,
    ShowOffer: () => 'ShowOffer' as const,
  });
}

export function shouldDownloadRelease(input: IReleaseInput) {
  return Machine.rules.DownloadRelease(releaseFacts(input));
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
  return Machine.flow(
    'CompletionAction',
    {
      mode: wireMode(strategy),
      rollback: !!rollback,
      desktopPackage: !!desktopPackage,
      alreadySeen: !!alreadySeen,
    },
    {
      None: () => null,
      ShowChangelog: () => 'ShowChangelog' as const,
      NotifyDesktop: () => 'NotifyDesktop' as const,
    },
  );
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
  return Machine.rules.ReadyQueue({
    decision,
    manualDesktop: !!manualDesktop,
    mode: wireMode(strategy),
  });
}

export function sameSha256(a?: string, b?: string) {
  return a?.toLowerCase() === b?.toLowerCase();
}

export function isMatchingDownloadedRelease(
  info: IAppUpdateInfo,
  isJsBundle: boolean,
): boolean {
  const { downloadedEvent: event, latestVersion, jsBundle } = info;
  if (
    !latestVersion ||
    event?.latestVersion !== latestVersion ||
    !event.downloadUrl?.trim()
  )
    return false;
  if (!isJsBundle)
    return (
      (!info.sha256 || sameSha256(info.sha256, event.sha256)) &&
      (!info.sha512 || info.sha512 === event.sha512)
    );
  return Boolean(
    info.jsBundleVersion &&
    event.bundleVersion === info.jsBundleVersion &&
    jsBundle?.sha256 &&
    /^[a-fA-F0-9]{64}$/.test(jsBundle.sha256) &&
    sameSha256(event.sha256, jsBundle.sha256) &&
    (!event.signature || event.signature === jsBundle.signature) &&
    (!event.diffSha256 || sameSha256(event.diffSha256, jsBundle.diffSha256)) &&
    (!event.diffSignature || event.diffSignature === jsBundle.diffSignature),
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
  const valid =
    isMatchingDownloadedRelease(info, isJsBundle) &&
    (!receipt?.bundleVersion || receipt.bundleVersion === info.jsBundleVersion);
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
  return Machine.rules.Startup({
    aligned: !!aligned,
    sameBuild: !!sameBuild,
    retryDue: !!retryDue,
  });
}

export function missingBundleRecovery(older: boolean, alreadyBuiltin: boolean) {
  return Machine.rules.MissingBundle({
    older: !!older,
    alreadyBuiltin: !!alreadyBuiltin,
  });
}

export function canHandOffUpdate(facts: {
  expired: boolean;
  quarantined: boolean;
}) {
  return Machine.rules.CanHandOff({ conflict: false, ...facts });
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
      !sameSha256(receipt.sha256, stored.sha256) ||
      receipt.downloadUrl !== stored.downloadUrl ||
      receipt.bundleVersion !== stored.bundleVersion ||
      receipt.latestVersion !== stored.latestVersion)
  )
    return false;
  const ignored = live.ignoredTargets?.[`${latestVersion}:${jsBundleVersion}`];
  return Machine.flow(
    'CanApplyBundle',
    {
      rollback: !!(live.isRollbackTarget || captured.isRollbackTarget),
      newer: Number(jsBundleVersion) > Number(currentBundle),
    },
    {
      false: () => false,
      true: () =>
        canHandOffUpdate({
          expired: false,
          quarantined:
            ignored?.reason === 'BOOT_FAILED' && ignored.expiresAt > Date.now(),
        }),
    },
  );
}
