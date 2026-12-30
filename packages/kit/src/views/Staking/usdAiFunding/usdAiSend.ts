import BigNumber from 'bignumber.js';

import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import {
  captureUSDaiCall,
  verifyUSDaiApproval,
  verifyUSDaiCall,
} from '@onekeyhq/kit-bg/src/services/utils/usdAiTransaction';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { reserveEarnFundingContinuation } from '../../Earn/pages/EarnRouter/earnFundingContinuation';
import { refreshEarnFunding } from '../../Earn/pages/EarnRouter/earnFundingRegistry';
import { isTaskAccountCurrent } from '../../Earn/tasks/taskAccount';
import { recordStakeOrder } from '../earnDepositTask/recordStakeOrder';
import { buildEarnStakeConfirmation } from '../earnDepositTask/transactionBuilder';
import { waitForEarnTransactionConfirm } from '../earnDepositTask/transactionConfirm';

import { USD_AI_ARBITRUM_ADDRESSES } from './planner';
import { usdAiGroup, usdAiScope } from './usdAiFundingStore';
import { pendingFunding } from './usdAiSettlement';

import type { IUSDaiFundingRecord, TUSDaiFundingStepKind } from './types';

export class USDaiCancelled extends OneKeyLocalError {}

const USD_AI_CONFIRMATION_EXPIRED_MESSAGE = 'USD.AI confirmation expired';

export function createUSDaiConfirmationExpiredError() {
  return new OneKeyLocalError({
    message: USD_AI_CONFIRMATION_EXPIRED_MESSAGE,
    data: { usdAiReason: 'confirmation_expired' },
  });
}

export function isUSDaiConfirmationExpiredError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    message?: unknown;
    data?: { usdAiReason?: unknown };
  };
  return (
    candidate.data?.usdAiReason === 'confirmation_expired' ||
    candidate.message === USD_AI_CONFIRMATION_EXPIRED_MESSAGE
  );
}

type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];

// Bind the background-validated call to the final signed transaction. Keep
// the snapshot separate from the mutable transaction used for fee editing.
export function withUSDaiConfirmation(
  provider: string,
  navigate: INavigate,
): INavigate {
  if (!earnUtils.isUSDaiProvider({ providerName: provider })) return navigate;
  return async (params) => {
    if (!params.encodedTx && params.approvesInfo?.length)
      return navigate(params);
    const reviewed = captureUSDaiCall(params.encodedTx);
    return navigate({
      ...params,
      onBeforeSend: async (args) => {
        const txs = args?.unsignedTxs;
        if (txs?.length !== 1)
          throw new OneKeyLocalError('Unexpected USD.AI transaction batch');
        const final = captureUSDaiCall(txs[0].encodedTx);
        if (
          reviewed.from !== final.from ||
          reviewed.to !== final.to ||
          reviewed.data !== final.data
        )
          throw new OneKeyLocalError('USD.AI transaction changed');
        await params.onBeforeSend?.(args);
      },
    });
  };
}

export async function sendUSDaiContinuation({
  record,
  kind,
  amount,
  token,
  spender,
  protocolLogoURI,
  fundingTxId,
  navigationToTxConfirm,
  isCurrent,
  signal,
}: {
  record: IUSDaiFundingRecord;
  kind: Exclude<TUSDaiFundingStepKind, 'swap'>;
  amount: string;
  token: { address: string; symbol: string; name: string; decimals: number };
  spender?: string;
  protocolLogoURI?: string;
  fundingTxId: string;
  navigationToTxConfirm: INavigate;
  isCurrent: () => boolean;
  signal: AbortSignal;
}) {
  const { accountId, networkId, accountAddress, vault } = record;
  let expectedSpender: string | undefined;
  if (kind === 'approve_pyusd')
    expectedSpender = USD_AI_ARBITRUM_ADDRESSES.usdAi;
  if (kind === 'approve_usdai')
    expectedSpender = USD_AI_ARBITRUM_ADDRESSES.sUSDai;
  if (
    vault.toLowerCase() !== USD_AI_ARBITRUM_ADDRESSES.sUSDai ||
    spender !== expectedSpender
  )
    throw new OneKeyLocalError('Unexpected USD.AI approval target');
  const fundingKey = usdAiScope(
    record,
    kind === 'approve_pyusd' || kind === 'mint_usdai' ? 'swap' : 'mint_usdai',
  );
  const source = await refreshEarnFunding(fundingKey);
  const value = new BigNumber(amount);
  if (
    !isCurrent() ||
    source?.status !== 'funded' ||
    source.txId !== fundingTxId ||
    !value.isFinite() ||
    !value.gt(0) ||
    !value.lte(source.receivedAmount)
  )
    throw pendingFunding();

  const validUntil = Date.now() + 120_000;
  const isNavigationStillCurrent = () => isCurrent() && !signal.aborted;
  let abortError: Error | undefined;
  const failCheck = (error: Error, closeModal: boolean): never => {
    if (closeModal) {
      abortError = error;
      throw new BeforeSendAbortError(error.message, () => true);
    }
    throw error;
  };
  const checkAccount = async (closeModal = false) => {
    if (!isNavigationStillCurrent()) {
      return failCheck(new USDaiCancelled(), closeModal);
    }
    const accountMatches = await isTaskAccountCurrent(record);
    if (!isNavigationStillCurrent() || !accountMatches) {
      return failCheck(new USDaiCancelled(), closeModal);
    }
    if (Date.now() >= validUntil) {
      return failCheck(createUSDaiConfirmationExpiredError(), closeModal);
    }
    return undefined;
  };
  await checkAccount();
  const built = spender
    ? undefined
    : await buildEarnStakeConfirmation({
        request: {
          networkId,
          accountId,
          symbol: 'USDai',
          provider: 'usdai',
          protocolVault: vault,
          amount,
          stakeType: kind === 'mint_usdai' ? 'mint' : 'normal',
          inputTokenAddress: token.address,
          expectedAccountAddress: accountAddress,
        },
        stakingInfo: {
          label: EEarnLabels.Stake,
          protocol: earnUtils.getEarnProviderName({ providerName: 'usdai' }),
          protocolLogoURI,
          tags: [],
          send: { amount, token: { ...token, isNative: false } },
        },
      });
  const reviewedData = built
    ? verifyUSDaiCall(built.encodedTx, record, kind === 'mint_usdai', amount)
    : undefined;
  await checkAccount();
  const guard = reserveEarnFundingContinuation({
    depositKey: usdAiScope(record, kind),
    amount,
    fundingKey,
    fundingTxId,
    accountId,
    networkId,
    accountAddress,
    multiStep: { group: usdAiGroup(record), approval: Boolean(spender) },
  });
  if (!guard) throw pendingFunding();
  let uuid: string | undefined;
  let started = false;
  let checking = false;
  const log = (error: unknown) =>
    defaultLogger.staking.page.workflowDiagnostic(
      { flow: 'funding', step: 'usdAiConfirmation', networkId },
      error,
    );
  try {
    const result = await waitForEarnTransactionConfirm({
      navigationToTxConfirm,
      signal,
      isNavigationCurrent: isNavigationStillCurrent,
      canSendNow: () => {
        if (!isNavigationStillCurrent()) {
          abortError = new USDaiCancelled();
          return false;
        }
        if (Date.now() >= validUntil) {
          abortError = createUSDaiConfirmationExpiredError();
          return false;
        }
        return true;
      },
      encodedTx: built?.encodedTx,
      stakingInfo: built?.stakeInfoWithOrderId,
      approvesInfo: spender
        ? [
            {
              owner: accountAddress,
              spender,
              amount,
              isMax: false,
              tokenInfo: { ...token, isNative: false },
            },
          ]
        : undefined,
      onBeforePreActions: () => checkAccount(true),
      beforeSendGuard: async (params) => {
        if (checking || uuid) throw pendingFunding();
        checking = true;
        try {
          await checkAccount(true);
          const unsigned = params?.unsignedTxs?.[0];
          if (built)
            verifyUSDaiCall(
              unsigned?.encodedTx,
              record,
              kind === 'mint_usdai',
              amount,
              reviewedData,
            );
          const approval = unsigned?.approveInfo;
          if (
            spender &&
            (!approval ||
              approval.isMax ||
              approval.permit2Info ||
              approval.owner.toLowerCase() !== accountAddress.toLowerCase() ||
              approval.spender.toLowerCase() !== spender ||
              approval.tokenInfo?.address.toLowerCase() !==
                token.address.toLowerCase() ||
              approval.tokenInfo.decimals !== token.decimals ||
              !value.eq(approval.amount))
          )
            throw new OneKeyLocalError('USD.AI approval changed');
          if (spender)
            verifyUSDaiApproval(
              unsigned?.encodedTx,
              accountAddress,
              amount,
              kind === 'approve_pyusd',
            );
          await guard.beforeSend(params);
          uuid = params?.unsignedTxs?.[0]?.uuid;
          await checkAccount(true);
        } finally {
          checking = false;
        }
      },
      onSendStarted: () => {
        started = true;
      },
      onSendBlocked: () => {
        started = false;
      },
      onUncertainFailure: () => {
        void guard.onUncertain().catch(log);
      },
      onPreActionsUncertain: () => {
        started = true;
        void guard.onUncertain().catch(log);
      },
      onLateBroadcastAccepted: async (fact) => {
        if (
          uuid &&
          fact.uuid === uuid &&
          fact.accountId === accountId &&
          fact.networkId === networkId &&
          fact.txid.trim()
        )
          await guard.onAccepted(fact.txid);
      },
      onSubmitted: (data) => {
        const item = data.at(-1);
        const txId = item?.signedTx?.txid || item?.decodedTx?.txid;
        if (!txId || !uuid) return;
        guard.onSent(data);
        void guard.onAccepted(txId).catch(log);
        void recordStakeOrder({
          data,
          stakeInfo: built?.stakeInfoWithOrderId,
          networkId,
          remoteSync: 'once',
          preserveExistingTx: true,
        }).catch(log);
      },
    });
    if (result.status === 'cancel') {
      throw abortError ?? new USDaiCancelled();
    }
    const sent = result.data.at(-1);
    const txId = (sent?.signedTx?.txid || sent?.decodedTx?.txid)?.trim();
    if (!txId || !started || !uuid) throw pendingFunding();
    await guard.onAccepted(txId);
    return { txId, orderId: built?.stakeInfoWithOrderId?.orderId };
  } finally {
    if (!started) await guard.onSafeCancel();
    else await guard.onUncertain();
  }
}
