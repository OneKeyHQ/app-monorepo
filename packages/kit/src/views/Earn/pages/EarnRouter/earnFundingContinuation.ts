import BigNumber from 'bignumber.js';

import type { IUnsignedTxPro } from '@onekeyhq/core/src/types';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { normalizeTaskAccountAddress } from '@onekeyhq/kit/src/views/Earn/tasks/taskAddress';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IEarnDestinationRecovery } from '@onekeyhq/shared/types/earn/funding';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';

import {
  completeEarnFunding,
  recoverEarnFundingDestination,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  settleEarnFunding,
} from './earnFundingRegistry';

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
  const status = await waitForTxFinalStatus({
    accountId,
    networkId,
    txid: current.txId,
    expectedAccountAddress: accountAddress,
  });
  if (status === EOnChainHistoryTxStatus.Failed) {
    await releaseEarnFunding(depositKey, current.txId);
    return 'failed' as const;
  }
  if (status !== EOnChainHistoryTxStatus.Success) return 'pending' as const;
  await settleEarnFunding(depositKey, current.txId, amount.toFixed());
  return (await completeEarnFunding(depositKey, current.txId))
    ? ('confirmed' as const)
    : ('pending' as const);
}

/** Keeps the source receipt reserved until its destination confirms on-chain. */
export function reserveEarnFundingContinuation({
  depositKey,
  amount,
  fundingKey,
  fundingTxId,
  accountId,
  networkId,
  accountAddress,
}: IContinuationIdentity & {
  amount: string;
  fundingKey: string;
  fundingTxId: string;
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
  const reservation = reserveEarnFunding(depositKey, {
    amount,
    source: { scope: fundingKey, txId: fundingTxId },
  });
  if (!reservation) return undefined;

  let cancelled = false;
  let uncertain = false;
  let acceptedTxId: string | undefined;
  let claim: Promise<void> | undefined;
  let release: Promise<void> | undefined;
  const accepted = new Map<string, Promise<void>>();
  const startClaim = (recovery?: IEarnDestinationRecovery) => {
    if (cancelled)
      throw new OneKeyLocalError('Earn funding continuation was cancelled');
    claim ??= reservation.markUnknown(undefined, undefined, recovery);
    return claim;
  };
  const onSafeCancel = () => {
    if (acceptedTxId) return Promise.resolve();
    cancelled = true;
    release ??= (async () => {
      try {
        await claim;
      } catch {
        // A failed claim can still leave a local reservation to release.
      }
      await reservation.release({ retrySafeCancel: true });
    })().catch((error: unknown) => {
      release = undefined;
      throw error;
    });
    return release;
  };
  return {
    beforeSend: async (params?: {
      unsignedTxs?: readonly IUnsignedTxPro[];
    }) => {
      const tx =
        params?.unsignedTxs?.length === 1 ? params.unsignedTxs[0] : undefined;
      if (
        !tx?.uuid?.trim() ||
        tx.approveInfo ||
        (tx.accountId && tx.accountId !== accountId) ||
        (tx.networkId && tx.networkId !== networkId)
      )
        throw new OneKeyLocalError('Missing destination transaction identity');
      await startClaim({ uuid: tx.uuid, accountId, networkId, accountAddress });
      if (cancelled)
        throw new OneKeyLocalError('Earn funding continuation was cancelled');
    },
    onSafeCancel,
    onUncertain: () => {
      uncertain = true;
      return startClaim();
    },
    onNotStarted: () =>
      claim || uncertain ? Promise.resolve() : onSafeCancel(),
    onAccepted: (txId: string) => {
      const id = txId.trim();
      if (!id)
        return Promise.reject(
          new OneKeyLocalError('Missing destination transaction ID'),
        );
      const existing = accepted.get(id);
      if (existing) return existing;
      if (cancelled)
        return Promise.reject(
          new OneKeyLocalError('Earn funding continuation was cancelled'),
        );
      acceptedTxId = id;
      const operation = (async () => {
        await startClaim();
        await reservation.markSubmitted(id);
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
