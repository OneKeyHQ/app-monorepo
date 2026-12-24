import {
  Machine,
  Event as PolicyEvent,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import type {
  Actions,
  CommandActions,
} from '@onekeyhq/shared/src/appUpdate/formal/generated/UpdatePolicyDecisions';
import {
  type IUpdateErrorDTO,
  getUpdateError,
  isRetryableUpdateError,
} from '@onekeyhq/shared/src/modules3rdParty/auto-update/error';

import { runCommand } from './commandClient';

// Use the shared transport retry rules and classify every wire error code.
export function failureOutcome(
  error: IUpdateErrorDTO,
):
  | PolicyEvent.ActionFailed
  | PolicyEvent.Rejected
  | PolicyEvent.Cancelled
  | PolicyEvent.Transient {
  return PolicyEvent[
    Machine.rules.Failure({
      code: error.code,
      retryable: isRetryableUpdateError(error),
    })
  ];
}

type ITransferActions = CommandActions<PolicyEvent.Transfer>;
export function runTransferMachine(
  actions: ITransferActions,
  onFailure?: (error: IUpdateErrorDTO, method: keyof ITransferActions) => void,
  probes?: Pick<Actions, 'onInspectFull' | 'onInspectDownload'>,
) {
  return runCommand(
    PolicyEvent.Transfer,
    actions,
    (error, method) => {
      const dto = getUpdateError(error, 'download');
      onFailure?.(dto, method);
      return failureOutcome(dto);
    },
    probes,
  );
}
