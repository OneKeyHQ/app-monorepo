import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IEarnDestinationRecovery } from '@onekeyhq/shared/types/earn/funding';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { resolveEarnFundingTxOutcome } from '../../tasks/earnFundingTxOutcome';

import {
  EarnFundingUnavailableError,
  completeEarnFunding,
  recoverEarnFundingDestination,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  settleEarnFunding,
} from './earnFundingRegistry';
import {
  createEarnFundingTxReaders,
  getEarnFundingNonce,
  toEarnFundingOrder,
} from './earnFundingTxReaders';

type IContinuationIdentity = {
  depositKey: string;
  accountId: string;
  networkId: string;
  accountAddress: string;
};

/** Reconcile only the saved transaction on its bound account and network. */
export async function reconcileEarnFundingContinuation({
  depositKey,
  accountId,
  networkId,
  accountAddress,
  expectedTxId,
}: IContinuationIdentity & { expectedTxId?: string }) {
  let current = await refreshEarnFunding(depositKey);
  if (current?.status === 'unknown' && current.destinationRecovery) {
    const recovery = current.destinationRecovery;
    if (
      recovery.accountId !== accountId ||
      recovery.networkId !== networkId ||
      normalizeTaskAccountAddress(networkId, recovery.accountAddress) !==
        normalizeTaskAccountAddress(networkId, accountAddress)
    )
      return 'pending' as const;
    current = (await recoverEarnFundingDestination(depositKey)) ?? undefined;
  }
  if (
    !current ||
    current.status === 'preparing' ||
    current.status === 'unknown'
  )
    return 'pending' as const;
  if (
    expectedTxId &&
    (networkUtils.isEvmNetwork({ networkId })
      ? current.txId.toLowerCase() !== expectedTxId.toLowerCase()
      : current.txId !== expectedTxId)
  )
    return 'pending' as const;
  if (current.status === 'funded') {
    return (await completeEarnFunding(depositKey, current.txId))
      ? ('confirmed' as const)
      : ('pending' as const);
  }
  const amount = new BigNumber(current.intentAmount ?? '');
  if (!amount.isFinite() || amount.lte(0)) return 'pending' as const;
  if (current.replacements?.length || current.nonce !== undefined) {
    // History's speed-ups and cancels share the deposit's nonce and the chain
    // runs at most one of them: that one decides the record (PR-30, G3.7)
    const outcome = await resolveEarnFundingTxOutcome({
      state: current,
      ...createEarnFundingTxReaders({ networkId, address: accountAddress }),
      syncReplacements: () =>
        backgroundApiProxy.serviceStaking.syncEarnFundingReplacements(
          depositKey,
        ),
    });
    if (outcome.type === 'executed') {
      await settleEarnFunding(depositKey, outcome.txId, amount.toFixed());
      return (await completeEarnFunding(depositKey, outcome.txId))
        ? ('confirmed' as const)
        : ('pending' as const);
    }
    if (outcome.type !== 'pending') {
      // None of them can spend the funded receipt any more
      await releaseEarnFunding(depositKey, current.txId);
      return 'failed' as const;
    }
    // History's status of a replaced hash says nothing of the one that runs.
    // An unreplaced send may advance once History confirms success, while a
    // failure release below goes by the send's own receipt.
    const latest = await refreshEarnFunding(depositKey);
    if (
      latest?.status !== 'submitted' ||
      latest.txId !== current.txId ||
      latest.replacements?.length
    )
      return 'pending' as const;
  }
  const status = await waitForTxFinalStatus({
    accountId,
    networkId,
    txid: current.txId,
    expectedAccountAddress: accountAddress,
  });
  if (status === EOnChainHistoryTxStatus.Failed) {
    if (
      networkUtils.isEvmNetwork({ networkId }) &&
      (await createEarnFundingTxReaders({
        networkId,
        address: accountAddress,
      })
        .readTx(current.txId)
        .catch((error: unknown) => {
          defaultLogger.staking.page.workflowDiagnostic(
            {
              flow: 'funding',
              step: 'reconcileEarnFundingContinuation',
              reason: 'readFailedRevertCheckFailed',
              networkId,
            },
            error,
          );
          return 'unreadable' as const;
        })) !== 'reverted'
    )
      return 'pending' as const;
    await releaseEarnFunding(depositKey, current.txId);
    return 'failed' as const;
  }
  if (status !== EOnChainHistoryTxStatus.Success) return 'pending' as const;
  await settleEarnFunding(depositKey, current.txId, amount.toFixed());
  return (await completeEarnFunding(depositKey, current.txId))
    ? ('confirmed' as const)
    : ('pending' as const);
}

/**
 * Ties a deposit to the funded receipt it spends, until the deposit confirms
 * on-chain. Only a safe cancellation frees the receipt. An uncertain send
 * keeps the original reservation for recovery or a late acceptance.
 */
export function reserveEarnFundingContinuation({
  depositKey,
  amount,
  fundingKey,
  fundingTxId,
  multiStep,
  accountId,
  networkId,
  accountAddress,
}: IContinuationIdentity & {
  amount: string;
  fundingKey: string;
  fundingTxId: string;
  // A multi-step caller verifies its own output and consumes the source atomically.
  multiStep?: { group: string; approval: boolean };
}) {
  if (
    !depositKey ||
    !fundingKey ||
    !fundingTxId.trim() ||
    !amount ||
    !accountId ||
    !networkId ||
    !accountAddress
  )
    return undefined;
  const reserve = () =>
    reserveEarnFunding(depositKey, {
      amount,
      ...(multiStep ? { group: multiStep.group } : {}),
      source: { scope: fundingKey, txId: fundingTxId },
    });
  let reservation = reserve();
  if (!reservation) return undefined;

  let acceptedTxId: string | undefined;
  let claim: Promise<void> | undefined;
  let uncertain = false;
  let ending: Promise<void> | undefined;
  const accepted = new Map<string, Promise<void>>();
  const sentNonces = new Map<string, number>();
  const startClaim = async (recovery?: IEarnDestinationRecovery) => {
    if (ending) {
      await ending.catch(() => undefined);
      if (uncertain) {
        // A late acceptance belongs to the original persisted claim.
        if (!recovery) return claim;
        throw new EarnFundingUnavailableError('Earn funding is still pending');
      }
      ending = undefined;
      claim = undefined;
      reservation = reserve();
    }
    if (!reservation)
      throw new EarnFundingUnavailableError(
        'Earn funding is already pending or unavailable',
      );
    claim ??= reservation.markUnknown(undefined, undefined, recovery);
    return claim;
  };
  const end = (keepStoredClaim: boolean) => {
    if (acceptedTxId) return Promise.resolve();
    if (keepStoredClaim) uncertain = true;
    const held = reservation;
    const pendingClaim = claim;
    ending ??= (async () => {
      let claimed = Boolean(pendingClaim);
      try {
        await pendingClaim;
      } catch {
        claimed = false;
      }
      if (keepStoredClaim && claimed) held?.abandon();
      else await held?.release();
    })();
    return ending;
  };
  return {
    beforeSend: async (params?: {
      unsignedTxs?: readonly IUnsignedTxPro[];
    }) => {
      const tx =
        params?.unsignedTxs?.length === 1 ? params.unsignedTxs[0] : undefined;
      if (
        !tx?.uuid?.trim() ||
        Boolean(tx.approveInfo) !== Boolean(multiStep?.approval) ||
        (tx.accountId && tx.accountId !== accountId) ||
        (tx.networkId && tx.networkId !== networkId)
      )
        throw new OneKeyLocalError('Missing destination transaction identity');
      const order = toEarnFundingOrder(tx.stakingInfo?.orderId, tx.stakingInfo);
      await startClaim({
        uuid: tx.uuid,
        accountId,
        networkId,
        accountAddress,
        ...(order ? { order } : {}),
      });
    },
    // Nothing was sent: the receipt is free again
    onSafeCancel: () => end(false),
    // A send may be out with no result. The stored claim keeps its uuid, so a
    // hash found for it later is picked up without letting another send consume the same receipt
    onUncertain: () => end(true),
    onNotStarted: () => end(false),
    // The wallet's report of the destination it sent, before it is accepted:
    // its nonce lets a recheck rule History's replacements out (PR-30)
    onSent: (data: ISendTxOnSuccessData[]) => {
      const sent = data[data.length - 1];
      const txId = (sent?.signedTx?.txid || sent?.decodedTx?.txid)?.trim();
      const nonce = getEarnFundingNonce({ accountId, networkId }, sent);
      if (txId && nonce !== undefined) sentNonces.set(txId, nonce);
    },
    onAccepted: (txId: string) => {
      const id = txId.trim();
      if (!id)
        return Promise.reject(
          new OneKeyLocalError('Missing destination transaction ID'),
        );
      const existing = accepted.get(id);
      if (existing) return existing;
      acceptedTxId = id;
      const operation = (async () => {
        // Also for a hash that arrives after the receipt was let go
        await startClaim();
        const nonce = sentNonces.get(id);
        await (nonce === undefined
          ? reservation?.markSubmitted(id)
          : reservation?.markSubmitted(id, { nonce }));
        if (multiStep) return;
        void reconcileEarnFundingContinuation({
          depositKey,
          accountId,
          networkId,
          accountAddress,
          expectedTxId: id,
        }).catch((error: unknown) => {
          defaultLogger.staking.page.workflowDiagnostic(
            { flow: 'funding', step: 'reconcileContinuation', networkId },
            error,
          );
        });
      })().catch((error: unknown) => {
        accepted.delete(id);
        throw error;
      });
      accepted.set(id, operation);
      return operation;
    },
  };
}
