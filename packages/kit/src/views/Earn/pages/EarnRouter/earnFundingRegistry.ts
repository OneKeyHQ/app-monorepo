import { useEffect, useState, useSyncExternalStore } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type {
  IEarnDestinationRecovery,
  IEarnFundingChange,
  IEarnFundingReceipt,
  IEarnFundingState,
  IEarnSwapRecovery,
} from '@onekeyhq/shared/types/earn/funding';

type IEarnFunding = IEarnFundingState | { status: 'preparing' };

// The store turned a claim down: another send of the deposit or of its
// group is pending, or the receipt it would spend is gone
export class EarnFundingUnavailableError extends OneKeyLocalError {}

const active = new Map<
  string,
  { id: string; claimed: boolean; retrySafeCancel?: () => Promise<void> }
>();
const saved = new Map<string, IEarnFundingState>();
const reads = new Map<string, Promise<IEarnFunding | undefined>>();
const listeners = new Set<() => void>();
const preparing = { status: 'preparing' } as const;
let revision = 0;

function notifyFundingChange() {
  revision += 1;
  listeners.forEach((listener) => listener());
}

export function subscribeEarnFunding(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getEarnFundingRevision = () => revision;

export function getEarnFunding(scope: string): IEarnFunding | undefined {
  const attempt = active.get(scope);
  return (
    saved.get(scope) ?? (attempt && !attempt.claimed ? preparing : undefined)
  );
}

function publishFunding(scope: string, state: IEarnFundingState | null) {
  if (state) saved.set(scope, state);
  else saved.delete(scope);
  notifyFundingChange();
}

// Tracks an active confirmation so the same runtime can hide its unknown-send notice.
const liveSends = new Map<string, number>();

export function holdEarnFundingSend(scope: string): Promise<() => void> {
  liveSends.set(scope, (liveSends.get(scope) ?? 0) + 1);
  notifyFundingChange();
  let isHeld = true;
  return Promise.resolve(() => {
    if (!isHeld) return;
    isHeld = false;
    const count = (liveSends.get(scope) ?? 1) - 1;
    if (count > 0) liveSends.set(scope, count);
    else liveSends.delete(scope);
    notifyFundingChange();
  });
}

// This runtime only, for rendering: subscribers are told when it changes
export function isEarnFundingSendHeld(scope: string) {
  return liveSends.has(scope);
}

export function refreshEarnFunding(scope: string) {
  const pending = reads.get(scope);
  if (pending) return pending;
  const request = Promise.resolve()
    .then(async () => {
      try {
        await active.get(scope)?.retrySafeCancel?.();
      } catch {
        // Keep the persisted state visible when cancellation cannot be applied.
      }
      if (!reads.has(scope)) reads.set(scope, request);
      return backgroundApiProxy.serviceStaking.getEarnFunding(scope);
    })
    .then(
      (state) => {
        if (reads.get(scope) === request) {
          reads.delete(scope);
          publishFunding(scope, state);
        }
        return getEarnFunding(scope);
      },
      (error: unknown) => {
        if (reads.get(scope) === request) reads.delete(scope);
        throw error;
      },
    );
  reads.set(scope, request);
  return request;
}

export async function recoverEarnFundingDestination(scope: string) {
  const state =
    await backgroundApiProxy.serviceStaking.recoverEarnFundingDestination(
      scope,
    );
  reads.delete(scope);
  publishFunding(scope, state);
  return state;
}

export async function recoverEarnSwapFunding(scope: string) {
  const state =
    await backgroundApiProxy.serviceStaking.recoverEarnSwapFunding(scope);
  reads.delete(scope);
  publishFunding(scope, state ?? null);
  return state;
}

export function useEarnFunding(scope?: string) {
  useSyncExternalStore(subscribeEarnFunding, getEarnFundingRevision);
  useEffect(() => {
    if (!scope) return;
    let channel: BroadcastChannel | undefined;
    if (
      platformEnv.isWeb &&
      typeof globalThis.BroadcastChannel === 'function'
    ) {
      try {
        channel = new BroadcastChannel('onekey-earn-funding-changed');
      } catch {
        // Focus refresh remains available when cross-tab notifications are unavailable.
      }
    }
    const refresh = () => {
      void refreshEarnFunding(scope).catch(() => {
        // The submit path rechecks storage before any transaction is sent.
      });
    };
    const onChange = (event: { scope: string }) => {
      if (event.scope !== scope) return;
      reads.delete(scope);
      refresh();
    };
    const onCrossTabChange = () => {
      reads.delete(scope);
      refresh();
    };
    const onVisibility = () => {
      if (globalThis.document?.visibilityState === 'visible')
        onCrossTabChange();
    };
    appEventBus.on(EAppEventBusNames.EarnFundingChanged, onChange);
    channel?.addEventListener('message', onCrossTabChange);
    if (platformEnv.isWeb) {
      globalThis.addEventListener('focus', onCrossTabChange);
      globalThis.document?.addEventListener('visibilitychange', onVisibility);
    }
    refresh();
    return () => {
      appEventBus.off(EAppEventBusNames.EarnFundingChanged, onChange);
      channel?.close();
      if (platformEnv.isWeb) {
        globalThis.removeEventListener('focus', onCrossTabChange);
        globalThis.document?.removeEventListener(
          'visibilitychange',
          onVisibility,
        );
      }
    };
  }, [scope]);
  return scope ? getEarnFunding(scope) : undefined;
}

export type IEarnFundingGroupRecord = {
  scope: string;
  funding: IEarnFundingState;
};

// What holds a group, read before a press (LOANS-33)
export async function listEarnFundingGroup(
  group: string,
): Promise<IEarnFundingGroupRecord[]> {
  return backgroundApiProxy.serviceStaking.getEarnFundingGroup(group);
}

/**
 * The records of a group that turn a claim down, by the store's rule: a
 * claim that starts the group fails on any of them, another one on any that
 * is not funded. The scopes a window resumes itself are left to it.
 */
export function findEarnFundingGroupConflicts(
  records: readonly IEarnFundingGroupRecord[],
  {
    ownScopes,
    startsGroup,
  }: { ownScopes: readonly string[]; startsGroup: boolean },
) {
  return records.filter(
    ({ scope, funding }) =>
      !ownScopes.includes(scope) &&
      (startsGroup || funding.status !== 'funded'),
  );
}

// A group's records, read again whenever a funding record changes here or in
// the background. Undefined means pending, null means the first read failed.
export function useEarnFundingGroup(group?: string, refreshKey = 0) {
  const [read, setRead] = useState<{
    group: string;
    records: IEarnFundingGroupRecord[] | null;
  }>();
  useEffect(() => {
    if (!group) return;
    let isCurrent = true;
    let request = 0;
    const refresh = () => {
      request += 1;
      const current = request;
      void listEarnFundingGroup(group).then(
        (records) => {
          if (isCurrent && current === request) setRead({ group, records });
        },
        () => {
          if (isCurrent && current === request) {
            setRead((previous) =>
              previous?.group === group ? previous : { group, records: null },
            );
          }
        },
      );
    };
    // Another web tab's change, as useEarnFunding hears it: its channel, and
    // the tab coming back into view
    let channel: BroadcastChannel | undefined;
    if (
      platformEnv.isWeb &&
      typeof globalThis.BroadcastChannel === 'function'
    ) {
      try {
        channel = new BroadcastChannel('onekey-earn-funding-changed');
      } catch {
        // The focus and visibility reads below still catch up
      }
    }
    const onVisibility = () => {
      if (globalThis.document?.visibilityState === 'visible') refresh();
    };
    const unsubscribe = subscribeEarnFunding(refresh);
    appEventBus.on(EAppEventBusNames.EarnFundingChanged, refresh);
    channel?.addEventListener('message', refresh);
    if (platformEnv.isWeb) {
      globalThis.addEventListener('focus', refresh);
      globalThis.document?.addEventListener('visibilitychange', onVisibility);
    }
    refresh();
    return () => {
      isCurrent = false;
      unsubscribe();
      appEventBus.off(EAppEventBusNames.EarnFundingChanged, refresh);
      channel?.close();
      if (platformEnv.isWeb) {
        globalThis.removeEventListener('focus', refresh);
        globalThis.document?.removeEventListener(
          'visibilitychange',
          onVisibility,
        );
      }
    };
  }, [group, refreshKey]);
  return read && read.group === group ? read.records : undefined;
}

async function changeFunding(scope: string, change: IEarnFundingChange) {
  const result = await backgroundApiProxy.serviceStaking.changeEarnFunding(
    scope,
    change,
  );
  reads.delete(scope);
  publishFunding(scope, result.funding);
  return result;
}

export async function releaseEarnFunding(
  scope: string,
  expectedTxId?: string,
  expectedStatus: 'submitted' | 'funded' = expectedTxId
    ? 'submitted'
    : 'funded',
) {
  const state = getEarnFunding(scope);
  const txId =
    expectedTxId ?? (state?.status === 'funded' ? state.txId : undefined);
  if (!txId) return;
  const { applied } = await changeFunding(scope, {
    type: 'clear',
    status: expectedStatus,
    txId,
  });
  if (applied) {
    active.delete(scope);
    notifyFundingChange();
  }
}

export async function settleEarnFunding(
  scope: string,
  txId: string,
  receivedAmount: string,
) {
  await changeFunding(scope, { type: 'settled', txId, receivedAmount });
}

export async function completeEarnFunding(
  scope: string,
  txId: string,
  { keepDestination }: { keepDestination?: true } = {},
) {
  const result = await changeFunding(scope, {
    type: 'complete',
    txId,
    keepDestination,
  });
  if (!result.applied || !result.consumedScope) return false;
  active.delete(scope);
  active.delete(result.consumedScope);
  reads.delete(result.consumedScope);
  publishFunding(result.consumedScope, null);
  return true;
}

// A missing acceptance is not proof that a signed transaction was never sent.
export function isEarnFundingHeld(scope: string) {
  return Boolean(getEarnFunding(scope));
}

export function isEarnFundingActive(scope: string) {
  return active.has(scope);
}

export async function readHeldEarnFunding(scope: string) {
  const funding = await refreshEarnFunding(scope);
  if (funding?.status === 'unknown' && !active.has(scope)) {
    try {
      if (funding.destinationRecovery) {
        await recoverEarnFundingDestination(scope);
      } else if (funding.swapTxUuid) {
        await recoverEarnSwapFunding(scope);
      }
    } catch {
      // Preserve the claim if the acceptance service is unavailable.
    }
  }
  return getEarnFunding(scope);
}

export function reserveEarnFunding(
  scope: string,
  {
    amount,
    conflictScopes,
    group,
    positionBefore,
    source,
    startsGroup,
  }: {
    amount?: string;
    conflictScopes?: string[];
    group?: string;
    positionBefore?: string;
    source?: IEarnFundingReceipt;
    startsGroup?: true;
  } = {},
) {
  if (!scope || getEarnFunding(scope)) return undefined;
  const attempt: {
    id: string;
    claimed: boolean;
    retrySafeCancel?: () => Promise<void>;
  } = { id: generateUUID(), claimed: false };
  const attemptId = attempt.id;
  const abandon = () => {
    if (active.get(scope) !== attempt) return;
    active.delete(scope);
    notifyFundingChange();
  };
  active.set(scope, attempt);
  notifyFundingChange();
  return {
    markUnknown: async (
      swapRecovery?: IEarnSwapRecovery,
      swapTxUuid?: string,
      destinationRecovery?: IEarnDestinationRecovery,
    ) => {
      if (active.get(scope) !== attempt) {
        throw new OneKeyLocalError('Earn funding ownership changed');
      }
      if (attempt.claimed) return;
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'funding',
        step: 'reserveBeforeSend',
        attemptId: swapTxUuid ?? destinationRecovery?.uuid ?? attemptId,
        networkId:
          swapRecovery?.sender.networkId ?? destinationRecovery?.networkId,
      });
      const { applied } = await changeFunding(scope, {
        type: 'claim',
        attemptId,
        ...(conflictScopes === undefined ? {} : { conflictScopes }),
        group,
        intentAmount: amount,
        positionBefore,
        source,
        startsGroup,
        swapRecovery,
        swapTxUuid,
        destinationRecovery,
      });
      if (!applied)
        throw new EarnFundingUnavailableError(
          'Earn funding is already pending or unavailable',
        );
      if (active.get(scope) !== attempt) {
        await changeFunding(scope, { type: 'cancelled', attemptId });
        throw new OneKeyLocalError('Earn funding ownership changed');
      }
      attempt.claimed = true;
    },
    // nonce: the sender's nonce of the send, so a recheck can tell when it
    // and History's replacements of it can no longer run (PR-30)
    markSubmitted: async (txId: string, options?: { nonce?: number }) => {
      // Also after abandon: the store keeps the hash only while the claim is
      // still this attempt's
      if (!attempt.claimed) return;
      const { funding } = await changeFunding(scope, {
        type: 'submitted',
        attemptId,
        txId,
        ...(options?.nonce === undefined ? {} : { nonce: options.nonce }),
      }).catch((error: unknown) => {
        // The durable UUID still belongs to this send. Allow recovery on refresh.
        abandon();
        throw error;
      });
      const networkId =
        funding?.swapRecovery?.sender.networkId ??
        funding?.destinationRecovery?.networkId;
      const normalize = (value: string) =>
        networkId && networkUtils.isEvmNetwork({ networkId })
          ? value.toLowerCase()
          : value;
      // The record's own hash, or one kept beside it for the same send
      const matches =
        funding &&
        'txId' in funding &&
        [
          funding.txId,
          ...(funding.status === 'submitted'
            ? (funding.replacements ?? []).map((item) => item.txId)
            : []),
        ]
          .map(normalize)
          .includes(normalize(txId));
      if (!matches) {
        abandon();
        throw new OneKeyLocalError(
          'Unable to associate the Earn funding transaction',
        );
      }
    },
    markFunded: async (receivedAmount: string) => {
      const phase = getEarnFunding(scope);
      if (active.get(scope) === attempt && phase?.status === 'submitted') {
        await settleEarnFunding(scope, phase.txId, receivedAmount);
      }
    },
    abandon,
    // Called only when nothing was sent. A failed storage write is retried
    // on refresh, by the same attempt ID and never by a competing tab.
    release: async () => {
      if (active.get(scope) !== attempt) return;
      if (attempt.retrySafeCancel) return attempt.retrySafeCancel();
      let flight: Promise<void> | undefined;
      const cancel = () => {
        if (flight) return flight;
        flight = changeFunding(scope, { type: 'cancelled', attemptId })
          .then(abandon)
          .finally(() => {
            flight = undefined;
          });
        return flight;
      };
      if (attempt.claimed) attempt.retrySafeCancel = cancel;
      try {
        await cancel();
      } finally {
        if (!attempt.claimed) abandon();
      }
    },
  };
}
