import { useSyncExternalStore } from 'react';

import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { createEarnTaskReservationRegistry } from '../../Earn/tasks/earnTaskReservationRegistry';

import type { createPermitStakeWorkflow } from './permitStakeWorkflow';

type IWorkflow = ReturnType<typeof createPermitStakeWorkflow>;
type IController = Pick<IWorkflow, 'getTask' | 'recordRecovery' | 'subscribe'>;
type IEntry = { ownerAccountId: string; controller: IController };

// A permit deposit the wallet may have sent without telling which
// transaction: nothing can check it, so only the user can let it go (T5)
export type IPermitStakeWorkflowBlocked = {
  token: symbol;
  attemptId: string;
};

export function getPermitStakeWorkflowKey({
  networkId,
  accountAddress,
  provider,
  vault,
}: {
  networkId: string;
  accountAddress: string;
  provider: string;
  vault?: string;
}) {
  return JSON.stringify([
    networkId,
    normalizeTaskAccountAddress(networkId, accountAddress),
    provider.toLowerCase(),
    normalizeTaskAccountAddress(networkId, vault ?? ''),
  ]);
}

export function createPermitStakeWorkflowRegistry() {
  const entries = createEarnTaskReservationRegistry<string, IEntry>();
  const listeners = new Set<() => void>();
  const watchers = new Map<symbol, () => void>();
  let revision = 0;
  const notify = () => {
    revision += 1;
    listeners.forEach((listener) => listener());
  };
  entries.subscribe(notify);
  const owned = (key: string, ownerAccountId: string, token: symbol) => {
    const entry = entries.find(key);
    return Boolean(
      entry &&
      entry.token === token &&
      entry.controller.ownerAccountId === ownerAccountId,
    );
  };
  const release = (key: string, ownerAccountId: string, token: symbol) => {
    if (!owned(key, ownerAccountId, token) || !entries.release(key, token))
      return false;
    watchers.get(token)?.();
    watchers.delete(token);
    return true;
  };
  const findBlocked = (
    key: string,
    ownerAccountId: string,
  ): IPermitStakeWorkflowBlocked | undefined => {
    const entry = entries.find(key);
    if (
      !entry ||
      entry.recoveryLease ||
      entry.controller.ownerAccountId !== ownerAccountId
    )
      return undefined;
    const task = entry.controller.controller.getTask();
    const step = task.steps[task.currentStepIndex];
    // A hash that is the only one reported can still be checked on chain
    if (
      step?.kind !== 'deposit' ||
      step.status.type !== 'unknown' ||
      (step.status.txid && !step.status.txidConflict)
    )
      return undefined;
    return { token: entry.token, attemptId: step.attemptId ?? '' };
  };
  return {
    find: (key: string, ownerAccountId: string) => {
      const entry = entries.find(key);
      if (!entry) return undefined;
      if (entry.controller.ownerAccountId !== ownerAccountId)
        return { kind: 'conflict' as const };
      return {
        kind: 'owned' as const,
        controller: entry.controller.controller,
        token: entry.token,
      };
    },
    reserve: (key: string, ownerAccountId: string, controller: IController) => {
      const token = entries.reserve(key, { ownerAccountId, controller });
      // Its task moving to unknown is what a blocked line shows
      if (token) watchers.set(token, controller.subscribe(notify));
      return token;
    },
    release,
    acquireRecovery: (key: string, ownerAccountId: string, token: symbol) =>
      owned(key, ownerAccountId, token)
        ? entries.acquireRecovery(key, token)
        : undefined,
    releaseRecovery: (
      key: string,
      ownerAccountId: string,
      token: symbol,
      lease: symbol,
    ) =>
      owned(key, ownerAccountId, token) &&
      entries.releaseRecovery(key, token, lease),
    findBlocked,
    // The user checked History and lets the blocked deposit go. Only this
    // runtime's lock is released; nothing on chain changes.
    dismissBlocked: (
      key: string,
      ownerAccountId: string,
      blocked: IPermitStakeWorkflowBlocked,
    ) => {
      const current = findBlocked(key, ownerAccountId);
      const released =
        current?.token === blocked.token &&
        current.attemptId === blocked.attemptId &&
        release(key, ownerAccountId, blocked.token);
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'earn',
        step: 'abandonPermitDeposit',
        attemptId: blocked.attemptId || undefined,
        reason: released ? 'userDismissed' : 'claimUnchanged',
      });
      return released;
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getRevision: () => revision,
  };
}

export const permitStakeWorkflowRegistry = createPermitStakeWorkflowRegistry();

/** The blocked permit deposit for this vault and owner, kept current. */
export function usePermitStakeWorkflowBlocked(
  key: string | undefined,
  ownerAccountId: string | undefined,
  registry: Pick<
    ReturnType<typeof createPermitStakeWorkflowRegistry>,
    'findBlocked' | 'subscribe' | 'getRevision'
  > = permitStakeWorkflowRegistry,
) {
  useSyncExternalStore(registry.subscribe, registry.getRevision);
  return key && ownerAccountId
    ? registry.findBlocked(key, ownerAccountId)
    : undefined;
}
