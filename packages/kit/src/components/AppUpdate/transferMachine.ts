import {
  Event as PolicyEvent,
  runCommand,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import type { CommandActions } from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  EUpdateErrorCode,
  type IUpdateErrorDTO,
  getUpdateError,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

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

export function runTransferMachine(
  actions: CommandActions<PolicyEvent.Transfer>,
) {
  return runCommand(PolicyEvent.Transfer, actions, (error) =>
    failureOutcome(getUpdateError(error, 'download')),
  );
}
