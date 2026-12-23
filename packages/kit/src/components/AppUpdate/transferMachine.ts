import {
  Machine,
  Event as PolicyEvent,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import type { Actions } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EUpdateErrorCode,
  type IUpdateErrorDTO,
  type TUpdateErrorStep,
  getUpdateError,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

// Transfer is one transaction under the foreground native-operation lock.
// Any policy edit that crosses into another owner must fail closed.
function outsideTransfer(): never {
  throw new OneKeyLocalError(
    'Unexpected non-transfer action in update transaction',
  );
}

const outside = {
  onAssessTarget: outsideTransfer,
  onCheckGate: outsideTransfer,
  onClearBuiltin: outsideTransfer,
  onClearOldDownload: outsideTransfer,
  onFinalize: outsideTransfer,
  onFreeze: outsideTransfer,
  onInspectActivation: outsideTransfer,
  onInspectBuiltin: outsideTransfer,
  onInspectDownload: outsideTransfer,
  onInspectQueue: outsideTransfer,
  onInspectRollback: outsideTransfer,
  onInspectStore: outsideTransfer,
  onNotifyDesktop: outsideTransfer,
  onOpenStore: outsideTransfer,
  onQuarantine: outsideTransfer,
  onQueueBuiltin: outsideTransfer,
  onQueueRollback: outsideTransfer,
  onQueueTarget: outsideTransfer,
  onReadBudget: outsideTransfer,
  onReadChannel: outsideTransfer,
  onReadMode: outsideTransfer,
  onReadPreference: outsideTransfer,
  onReadReadyMode: outsideTransfer,
  onReadRecoveryBudget: outsideTransfer,
  onReadRelease: outsideTransfer,
  onReadRevision: outsideTransfer,
  onReadRollback: outsideTransfer,
  onReadStartup: outsideTransfer,
  onRefreshSignedUrl: outsideTransfer,
  onRestartOnly: outsideTransfer,
  onRestoreBuiltin: outsideTransfer,
  onRetire: outsideTransfer,
  onRevalidateAndApply: outsideTransfer,
  onShowChangelog: outsideTransfer,
  onShowForced: outsideTransfer,
  onShowForcedReady: outsideTransfer,
  onShowForcedStore: outsideTransfer,
  onShowIncomplete: outsideTransfer,
  onShowOffer: outsideTransfer,
  onShowOptIn: outsideTransfer,
  onShowReady: outsideTransfer,
  onShowStore: outsideTransfer,
};

// Use the shared transport retry rules and classify every wire error code.
export function failureOutcome(
  error: IUpdateErrorDTO,
):
  | PolicyEvent.ActionFailed
  | PolicyEvent.Rejected
  | PolicyEvent.Cancelled
  | PolicyEvent.Transient {
  switch (error.code) {
    case EUpdateErrorCode.cancelled:
      return PolicyEvent.Cancelled;
    case EUpdateErrorCode.integrityFailed:
    case EUpdateErrorCode.securityRejected:
    case EUpdateErrorCode.incompatible:
    case EUpdateErrorCode.invalidArgument:
      return PolicyEvent.Rejected;
    case EUpdateErrorCode.timeout:
    case EUpdateErrorCode.networkError:
    case EUpdateErrorCode.httpError:
      return isRetryableUpdateError(error)
        ? PolicyEvent.Transient
        : PolicyEvent.ActionFailed;
    case EUpdateErrorCode.installFailed:
    case EUpdateErrorCode.installLocation:
    case EUpdateErrorCode.storageError:
    case EUpdateErrorCode.packageMissing:
    case EUpdateErrorCode.unknown:
      return PolicyEvent.ActionFailed;
  }
}

// Catch only host errors. The generated runtime still checks the actual
// returned event against each action's allowlist and rejects invalid events.
function guarded<R extends PolicyEvent>(
  run: (step: number) => Promise<R>,
  phase: TUpdateErrorStep,
) {
  return async (step: number) => {
    try {
      return await run(step);
    } catch (e) {
      return failureOutcome(getUpdateError(e, phase));
    }
  };
}

export function runTransferMachine(
  actions: Omit<Actions, keyof typeof outside>,
) {
  const machine = new Machine({
    ...outside,
    onReadTransfer: guarded(actions.onReadTransfer, 'download'),
    onReadArtifact: guarded(actions.onReadArtifact, 'download'),
    onDownloadPackage: guarded(actions.onDownloadPackage, 'download'),
    onFetchSignature: guarded(actions.onFetchSignature, 'downloadASC'),
    onVerifySignature: guarded(actions.onVerifySignature, 'verifyASC'),
    onCheckPackage: guarded(actions.onCheckPackage, 'verifyPackage'),
    onDisableDiff: guarded(actions.onDisableDiff, 'cleanup'),
    onPrepareTarget: guarded(actions.onPrepareTarget, 'install'),
  });
  return machine.send(PolicyEvent.Transfer);
}
