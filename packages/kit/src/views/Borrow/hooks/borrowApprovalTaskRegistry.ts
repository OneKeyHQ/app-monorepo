import type { IEarnTaskScope } from '@onekeyhq/kit/src/views/Earn/tasks/earnTaskPlan';
import { createEarnTaskReservationRegistry } from '@onekeyhq/kit/src/views/Earn/tasks/earnTaskReservationRegistry';
import type { IEarnWorkflowTask } from '@onekeyhq/kit/src/views/Earn/tasks/earnWorkflowTaskState';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

// An unknown outcome keeps its token locked only for a while, counted from when
// it was first seen. A send the confirmation lost track of is reported within
// moments; a known transaction still unfinished long after is stuck, dropped or
// replaced. Approve sets an absolute allowance, so approving again cannot move
// funds.
export const BORROW_APPROVAL_UNKNOWN_HOLD_MS = timerUtils.getTimeDurationMs({
  minute: 1,
});
export const BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS = timerUtils.getTimeDurationMs({
  minute: 10,
});

export type IBorrowApprovalScope = {
  accountId: string;
  networkId: string;
  accountAddress: string;
  kind: 'token' | 'delegation';
  target: string;
  asset: string;
};
type IApprovalController = {
  getTask: () => IEarnWorkflowTask<IEarnTaskScope>;
  recordRecovery: (params: {
    stepId: string;
    attemptId: string;
    txid: string;
    status: 'confirmed' | 'failed';
  }) => boolean;
};
type IApprovalReservation = {
  accountId: string;
  controller: IApprovalController;
  unknownSince?: number;
};

function keyOf(scope: IBorrowApprovalScope) {
  const normalize = (address: string) =>
    normalizeTaskAccountAddress(scope.networkId, address);
  return JSON.stringify([
    scope.networkId,
    normalize(scope.accountAddress),
    scope.kind,
    normalize(scope.target),
    normalize(scope.asset),
  ]);
}

/** Runtime-local reservations retain the task itself, not a copy of its status. */
export function createBorrowApprovalTaskRegistry({
  now = () => Date.now(),
}: { now?: () => number } = {}) {
  const registry = createEarnTaskReservationRegistry<
    string,
    IApprovalReservation
  >();
  // Lookups apply the hook's own release rules, because the hook stops
  // listening once an outcome turns unknown or its observer fails.
  const isSettled = (reservation: IApprovalReservation) => {
    const task = reservation.controller.getTask();
    if (
      task.steps.some(
        (step) => step.kind === 'approve' && step.status.type === 'succeeded',
      )
    )
      return true;
    const status = task.steps[task.currentStepIndex]?.status;
    if (status?.type !== 'unknown')
      return status?.type === 'cancelled' || status?.type === 'failed';
    const at = now();
    reservation.unknownSince ??= at;
    const sent =
      'chainConfirmed' in status &&
      Boolean(status.txid || status.txidConflict?.length);
    return (
      at - reservation.unknownSince >=
      (sent
        ? BORROW_APPROVAL_UNKNOWN_TX_HOLD_MS
        : BORROW_APPROVAL_UNKNOWN_HOLD_MS)
    );
  };
  // A reset stays the current step until it succeeds, so one that was not
  // cancelled and has not failed is live or unknown and may still land.
  const hasPendingReset = (reservation: IApprovalReservation) => {
    const task = reservation.controller.getTask();
    const step = task.steps[task.currentStepIndex];
    return (
      step?.kind === 'resetApproval' &&
      step.status.type !== 'cancelled' &&
      step.status.type !== 'failed'
    );
  };
  // A recovery in progress settles the reservation itself.
  const settle = (key: string) => {
    const entry = registry.find(key);
    if (entry && !entry.recoveryLease && isSettled(entry.controller))
      registry.release(key, entry.token);
  };
  const owned = (scope: IBorrowApprovalScope, token: symbol) => {
    const entry = registry.find(keyOf(scope));
    return Boolean(
      entry &&
      entry.token === token &&
      entry.controller.accountId === scope.accountId,
    );
  };
  return {
    find: (scope: IBorrowApprovalScope) => {
      const key = keyOf(scope);
      settle(key);
      const entry = registry.find(key);
      if (!entry) return undefined;
      if (entry.controller.accountId !== scope.accountId)
        return { type: 'conflict' as const };
      return {
        type: 'owned' as const,
        token: entry.token,
        controller: entry.controller.controller,
      };
    },
    reserve: (scope: IBorrowApprovalScope, controller: IApprovalController) => {
      if (controller.getTask().identity.accountId !== scope.accountId)
        return undefined;
      const key = keyOf(scope);
      settle(key);
      return registry.reserve(key, {
        accountId: scope.accountId,
        controller,
      });
    },
    release: (scope: IBorrowApprovalScope, token: symbol) =>
      owned(scope, token) && registry.release(keyOf(scope), token),
    /** Whether the reserved approval is a reset to zero that may still land. */
    isResetPending: (scope: IBorrowApprovalScope) => {
      const key = keyOf(scope);
      settle(key);
      const entry = registry.find(key);
      return Boolean(entry && hasPendingReset(entry.controller));
    },
    /** Starts the hold as the reserved approval's outcome becomes unknown. */
    markUnknown: (scope: IBorrowApprovalScope, token: symbol) => {
      if (owned(scope, token)) settle(keyOf(scope));
    },
    acquireRecovery: (scope: IBorrowApprovalScope, token: symbol) =>
      owned(scope, token)
        ? registry.acquireRecovery(keyOf(scope), token)
        : undefined,
    releaseRecovery: (
      scope: IBorrowApprovalScope,
      token: symbol,
      lease: symbol,
    ) =>
      owned(scope, token) &&
      registry.releaseRecovery(keyOf(scope), token, lease),
  };
}

export const borrowApprovalTaskRegistry = createBorrowApprovalTaskRegistry();
