import { useEffect, useSyncExternalStore } from 'react';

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

// The store turned a claim down: a transaction of the deposit is on its
// way, or the receipt it would spend is gone
export class EarnFundingUnavailableError extends OneKeyLocalError {}

const active = new Map<string, { id: string; claimed: boolean }>();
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

export function refreshEarnFunding(scope: string) {
  const pending = reads.get(scope);
  if (pending) return pending;
  const request = Promise.resolve()
    .then(() => backgroundApiProxy.serviceStaking.getEarnFunding(scope))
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

/**
 * A claim with no hash is a confirmation that never sent, here or in a window
 * that has closed: it holds nothing, and the next press takes its place.
 */
export function isEarnFundingHeld(scope: string) {
  const funding = getEarnFunding(scope);
  return Boolean(
    funding && (funding.status !== 'unknown' || active.has(scope)),
  );
}

/**
 * The scope's record as a press acts on it: a send on its way or landed. A
 * claim with no hash is first looked up by the uuid it was sent under: found,
 * it is the pending send it is; otherwise it is no send, and the press goes on.
 */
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
      // The claim before the send reads storage again
    }
  }
  return isEarnFundingHeld(scope) ? getEarnFunding(scope) : undefined;
}

export function reserveEarnFunding(
  scope: string,
  {
    amount,
    positionBefore,
    source,
  }: {
    amount?: string;
    positionBefore?: string;
    source?: IEarnFundingReceipt;
  } = {},
) {
  if (!scope || isEarnFundingHeld(scope)) return undefined;
  const attempt = { id: generateUUID(), claimed: false };
  const attemptId = attempt.id;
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
        intentAmount: amount,
        positionBefore,
        source,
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
    // Ends this runtime's hold on a send whose outcome it could not learn.
    // The stored claim stays: a hash found for it later makes it a submitted
    // transaction, and until then the next press takes its place
    abandon: () => {
      if (active.get(scope) !== attempt) return;
      active.delete(scope);
      notifyFundingChange();
    },
    // Nothing was sent: the stored claim goes with this attempt
    release: async () => {
      if (active.get(scope) !== attempt) return;
      try {
        await changeFunding(scope, { type: 'cancelled', attemptId });
      } finally {
        if (active.get(scope) === attempt) {
          active.delete(scope);
          notifyFundingChange();
        }
      }
    },
  };
}
