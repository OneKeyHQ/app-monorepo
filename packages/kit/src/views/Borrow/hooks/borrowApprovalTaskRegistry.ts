import type { IEarnTaskScope } from '@onekeyhq/kit/src/views/Earn/tasks/earnTaskPlan';
import { createEarnTaskReservationRegistry } from '@onekeyhq/kit/src/views/Earn/tasks/earnTaskReservationRegistry';
import type { IEarnWorkflowTask } from '@onekeyhq/kit/src/views/Earn/tasks/earnWorkflowTaskState';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';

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
};
type IApprovalReservation = {
  accountId: string;
  controller: IApprovalController;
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

/**
 * One live approval per token at a time. Approve and its reset set an
 * absolute allowance, so sending either again cannot move funds: only an
 * approval still open or being confirmed holds the token. One that ended,
 * or whose outcome the app lost track of, holds nothing.
 */
export function createBorrowApprovalTaskRegistry() {
  const registry = createEarnTaskReservationRegistry<
    string,
    IApprovalReservation
  >();
  const isSettled = (reservation: IApprovalReservation) => {
    const task = reservation.controller.getTask();
    if (
      task.steps.some(
        (step) => step.kind === 'approve' && step.status.type === 'succeeded',
      )
    )
      return true;
    const status = task.steps[task.currentStepIndex]?.status;
    return (
      status?.type === 'unknown' ||
      status?.type === 'cancelled' ||
      status?.type === 'failed'
    );
  };
  // A reset stays the current step until it succeeds
  const hasPendingReset = (reservation: IApprovalReservation) => {
    const task = reservation.controller.getTask();
    const step = task.steps[task.currentStepIndex];
    return (
      step?.kind === 'resetApproval' &&
      step.status.type !== 'cancelled' &&
      step.status.type !== 'failed'
    );
  };
  const settle = (key: string) => {
    const entry = registry.find(key);
    if (entry && isSettled(entry.controller))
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
    /** Whether the open approval is a reset to zero that may still land. */
    isResetPending: (scope: IBorrowApprovalScope) => {
      const key = keyOf(scope);
      settle(key);
      const entry = registry.find(key);
      return Boolean(entry && hasPendingReset(entry.controller));
    },
  };
}

export const borrowApprovalTaskRegistry = createBorrowApprovalTaskRegistry();
