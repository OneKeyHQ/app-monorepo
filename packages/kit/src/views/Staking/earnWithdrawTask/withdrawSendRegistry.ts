import { useSyncExternalStore } from 'react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { normalizeTaskAccountAddress } from '../../Earn/tasks/taskAddress';

type INavigateToTxConfirm = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];
type INavigateParams = Parameters<INavigateToTxConfirm>[0];

// A withdrawal the wallet may have sent without saying which transaction:
// it holds the position's Withdraw until a Recheck finds it on record or the
// user lets it go after checking History (T5)
export type IWithdrawSendBlocked = { attemptId: string };

type ISend = {
  accountId: string;
  networkId: string;
  // The transactions the confirmation was about to sign; the last one is
  // the withdrawal itself
  uuids: readonly string[];
};
type IEntry = IWithdrawSendBlocked & ISend;

/** One position's withdrawals: an account's provider vault on a network. */
export function getWithdrawSendKey({
  accountId,
  networkId,
  provider,
  vault,
}: {
  accountId: string;
  networkId: string;
  provider: string;
  vault?: string;
}) {
  return JSON.stringify([
    accountId,
    networkId,
    provider.toLowerCase(),
    // As the withdrawal request names it: only these providers send a vault
    earnUtils.shouldSendEarnProtocolVault({ providerName: provider })
      ? (normalizeTaskAccountAddress(networkId, vault) ?? '')
      : '',
  ]);
}

export function createWithdrawSendRegistry() {
  const entries = new Map<string, IEntry>();
  const listeners = new Set<() => void>();
  let revision = 0;
  const notify = () => {
    revision += 1;
    listeners.forEach((listener) => listener());
  };
  const findBlocked = (key: string): IWithdrawSendBlocked | undefined => {
    const entry = entries.get(key);
    return entry ? { attemptId: entry.attemptId } : undefined;
  };
  const settle = (key: string, attemptId: string) => {
    if (entries.get(key)?.attemptId !== attemptId) return false;
    entries.delete(key);
    notify();
    return true;
  };
  return {
    block: (key: string, attemptId: string, send: ISend) => {
      entries.set(key, { attemptId, ...send });
      notify();
    },
    // That attempt reported its hash after all: History has it
    settle,
    findBlocked,
    // A withdrawal the chain or a node took is on record, so it no longer
    // needs holding; anything else stays blocked
    recheck: async (key: string) => {
      const entry = entries.get(key);
      const uuid = entry?.uuids[entry.uuids.length - 1];
      if (!entry || !uuid) return false;
      try {
        const fact =
          await backgroundApiProxy.serviceSend.resolveBroadcastAcceptanceFactByUuid(
            {
              uuid,
              accountId: entry.accountId,
              networkId: entry.networkId,
            },
          );
        return fact.status === 'accepted' && settle(key, entry.attemptId);
      } catch (error) {
        // Not found is what a failed lookup says too: still blocked
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'withdrawal',
            step: 'recheckWithdrawal',
            attemptId: entry.attemptId,
            networkId: entry.networkId,
          },
          error,
        );
        return false;
      }
    },
    // The user checked History and lets the blocked withdrawal go. Only this
    // runtime's hold is released; nothing on chain changes.
    dismissBlocked: (key: string, blocked: IWithdrawSendBlocked) => {
      const released = settle(key, blocked.attemptId);
      defaultLogger.staking.page.workflowDiagnostic({
        flow: 'withdrawal',
        step: 'abandonWithdrawal',
        attemptId: blocked.attemptId,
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

export const withdrawSendRegistry = createWithdrawSendRegistry();

/** The blocked withdrawal of this position, kept current. */
export function useWithdrawSendBlocked(
  key: string | undefined,
  registry: Pick<
    ReturnType<typeof createWithdrawSendRegistry>,
    'findBlocked' | 'subscribe' | 'getRevision'
  > = withdrawSendRegistry,
) {
  useSyncExternalStore(registry.subscribe, registry.getRevision);
  return key ? registry.findBlocked(key) : undefined;
}

const getSentTxid = (data: ISendTxOnSuccessData[]) => {
  const transaction = data[data.length - 1];
  return (
    transaction?.signedTx?.txid?.trim() || transaction?.decodedTx?.txid?.trim()
  );
};

/**
 * Reports a withdrawal confirmation whose send may have gone out without a
 * result: it passed the pre-send check and then failed or closed (a known
 * pre-broadcast failure excepted), or it succeeded without a hash. A hash
 * that arrives for it later reports it known again.
 */
export function watchWithdrawSend(
  navigate: INavigateToTxConfirm,
  {
    onUnknown,
    onKnown,
  }: {
    onUnknown: (send: { uuids: readonly string[] }) => void;
    onKnown: () => void;
  },
): INavigateToTxConfirm {
  return (params) => {
    // A sign-only confirmation hands its signature back to the caller, which
    // sends it itself
    if (params.signOnly) return navigate(params);
    const {
      onBeforeSend,
      onSafePreSendFail,
      onSuccess,
      onFail,
      onConfirmationFail,
      onCancel,
      onLateBroadcastAccepted,
    } = params;
    // Without a pre-send check nothing tells when the send starts
    let sendStarted = !onBeforeSend;
    let uuids: readonly string[] = [];
    const endUnknown = () => {
      if (!sendStarted) return;
      sendStarted = false;
      onUnknown({ uuids });
    };
    const watched: INavigateParams = {
      ...params,
      onSuccess: (data) => {
        sendStarted = false;
        if (getSentTxid(data)) onKnown();
        else onUnknown({ uuids });
        return onSuccess?.(data);
      },
      onCancel: () => {
        endUnknown();
        onCancel?.();
      },
    };
    if (onBeforeSend)
      watched.onBeforeSend = async (args) => {
        await onBeforeSend(args);
        if (args?.unsignedTxs)
          uuids = args.unsignedTxs.flatMap((tx) => (tx.uuid ? [tx.uuid] : []));
        sendStarted = true;
      };
    if (onSafePreSendFail)
      watched.onSafePreSendFail = (error) => {
        sendStarted = false;
        onSafePreSendFail(error);
      };
    // Which of these exist decides where the confirmation reports a failure,
    // so none is added
    if (onFail)
      watched.onFail = (error) => {
        endUnknown();
        onFail(error);
      };
    if (onConfirmationFail)
      watched.onConfirmationFail = (error) => {
        endUnknown();
        onConfirmationFail(error);
      };
    if (onLateBroadcastAccepted)
      watched.onLateBroadcastAccepted = async (fact) => {
        try {
          await onLateBroadcastAccepted(fact);
        } finally {
          if (fact.txid.trim()) onKnown();
        }
      };
    return navigate(watched);
  };
}
