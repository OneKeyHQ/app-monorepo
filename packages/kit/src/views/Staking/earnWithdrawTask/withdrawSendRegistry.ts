import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';

import {
  readHeldEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
} from '../../Earn/pages/EarnRouter/earnFundingRegistry';
import {
  getTaskAccountAddress,
  normalizeTaskAccountAddress,
} from '../../Earn/tasks/taskAccount';

type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];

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
    'withdraw',
    accountId,
    networkId,
    provider.toLowerCase(),
    earnUtils.shouldSendEarnProtocolVault({ providerName: provider })
      ? (normalizeTaskAccountAddress(networkId, vault) ?? '')
      : '',
  ]);
}

// A recheck that found a broadcast must not also submit another withdrawal.
export async function hasPendingWithdrawal(scope: string) {
  const held = await readHeldEarnFunding(scope);
  if (held?.status === 'submitted') await releaseEarnFunding(scope, held.txId);
  return Boolean(held);
}

export function watchWithdrawSend(
  navigate: INavigate,
  scope: string,
  { accountId, networkId }: { accountId: string; networkId: string },
): INavigate {
  return (params) => {
    if (params.signOnly || !params.encodedTx) return navigate(params);
    let claim: ReturnType<typeof reserveEarnFunding>;
    let uuid: string | undefined;
    let uncertain = false;
    let closed = false;
    const log = (error: unknown) =>
      defaultLogger.staking.page.workflowDiagnostic(
        {
          flow: 'withdrawal',
          step: 'recordWithdrawal',
          attemptId: uuid,
          networkId,
        },
        error,
      );
    const accepted = async (txId: string) => {
      if (!claim) return;
      const original = claim;
      claim = undefined;
      try {
        await original.markSubmitted(txId);
        await releaseEarnFunding(scope, txId);
      } catch (error) {
        original.abandon();
        log(error);
      }
    };
    return navigate({
      ...params,
      preserveBatchTxIds: true,
      onBeforeSend: async (args) => {
        const txs = args?.unsignedTxs;
        if (!txs) return params.onBeforeSend?.(args);
        const tx = txs.at(-1);
        if (
          closed ||
          !tx?.uuid?.trim() ||
          tx.approveInfo ||
          txs.length !== 1 ||
          (claim && tx.uuid !== uuid)
        ) {
          throw new OneKeyLocalError('Invalid withdrawal confirmation');
        }
        if (claim) {
          // The same confirmation can retry only its original transaction.
          await params.onBeforeSend?.(args);
          if (closed) throw new OneKeyLocalError('Withdrawal closed');
          return;
        }
        const accountAddress = await getTaskAccountAddress({
          accountId,
          networkId,
        });
        const reservation = reserveEarnFunding(scope);
        if (!reservation)
          throw new OneKeyLocalError('Withdrawal already pending');
        uuid = tx.uuid;
        try {
          await reservation.markUnknown(undefined, undefined, {
            uuid,
            accountId,
            networkId,
            accountAddress,
          });
          if (closed) throw new OneKeyLocalError('Withdrawal closed');
          await params.onBeforeSend?.(args);
          if (closed) throw new OneKeyLocalError('Withdrawal closed');
          claim = reservation;
        } catch (error) {
          await reservation.release();
          throw error;
        }
      },
      onConfirmationFail: (error) => {
        if (claim) uncertain = true;
        (params.onConfirmationFail ?? params.onFail)?.(error);
      },
      onSafePreSendFail: (error) => {
        if (!uncertain && claim) {
          void claim.release().catch(log);
          claim = undefined;
        }
        (params.onSafePreSendFail ?? params.onFail)?.(error);
      },
      onCancel: () => {
        closed = true;
        claim?.abandon();
        params.onCancel?.();
      },
      onSuccess: async (data) => {
        const sent = data.at(-1);
        const txid =
          sent?.signedTx?.txid?.trim() || sent?.decodedTx?.txid?.trim();
        if (claim && txid) await accepted(txid);
        else claim?.abandon();
        return params.onSuccess?.(data);
      },
      onLateBroadcastAccepted: async (fact) => {
        if (
          fact.accountId !== accountId ||
          fact.networkId !== networkId ||
          !fact.txid.trim() ||
          (uuid && fact.uuid !== uuid)
        )
          return;
        if (claim) await accepted(fact.txid.trim());
        await params.onLateBroadcastAccepted?.(fact);
      },
    });
  };
}
