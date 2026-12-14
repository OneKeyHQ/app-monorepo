import { Interface } from '@ethersproject/abi';
import BigNumber from 'bignumber.js';

import type { IEncodedTx } from '@onekeyhq/core/src/types';
import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import earnUtils from '@onekeyhq/shared/src/utils/earnUtils';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';

import { reserveEarnFundingContinuation } from '../../Earn/pages/EarnRouter/earnFundingContinuation';
import { refreshEarnFunding } from '../../Earn/pages/EarnRouter/earnFundingRegistry';
import {
  isTaskAccountCurrent,
  isTaskEncodedTxOwner,
} from '../../Earn/tasks/taskAccount';
import { recordStakeOrder } from '../earnDepositTask/recordStakeOrder';
import { buildEarnStakeConfirmation } from '../earnDepositTask/transactionBuilder';
import { waitForEarnTransactionConfirm } from '../earnDepositTask/transactionConfirm';

import { USD_AI_ARBITRUM_ADDRESSES } from './planner';
import { usdAiGroup, usdAiScope } from './usdAiFundingStore';
import { pendingFunding } from './usdAiSettlement';

import type { IUSDaiFundingRecord, TUSDaiFundingStepKind } from './types';

export class USDaiCancelled extends OneKeyLocalError {}

type INavigate = ReturnType<
  typeof useSignatureConfirm
>['navigationToTxConfirm'];

const mintCall = new Interface(['function deposit(uint256,address)']);
const stakeCall = new Interface([
  'function deposit(uint256,address,uint256,uint16)',
]);

// Bind the call reviewed in the wallet to the funded step. Fee and nonce edits
// are allowed, but even the quoted minShares and referral must stay unchanged.
export function verifyUSDaiCall(
  tx: IEncodedTx | undefined,
  identity: Pick<IUSDaiFundingRecord, 'networkId' | 'accountAddress'>,
  mint: boolean,
  amount: string,
  reviewedData?: string,
) {
  const target = mint
    ? USD_AI_ARBITRUM_ADDRESSES.usdAi
    : USD_AI_ARBITRUM_ADDRESSES.sUSDai;
  const invalid = () =>
    new OneKeyLocalError('Unexpected USD.AI deposit transaction');
  if (
    identity.networkId !== getNetworkIdsMap().arbitrum ||
    !tx ||
    typeof tx !== 'object' ||
    !isTaskEncodedTxOwner(identity, tx) ||
    !('to' in tx) ||
    typeof tx.to !== 'string' ||
    tx.to.toLowerCase() !== target ||
    !('value' in tx) ||
    typeof tx.value !== 'string' ||
    !/^(?:0x)?0+$/i.test(tx.value) ||
    ('chainId' in tx &&
      tx.chainId !== undefined &&
      Number(tx.chainId) !== 42_161) ||
    !('data' in tx) ||
    typeof tx.data !== 'string' ||
    tx.data.length !== (mint ? 138 : 266) ||
    (reviewedData !== undefined && tx.data.toLowerCase() !== reviewedData)
  )
    throw invalid();
  const raw = new BigNumber(amount).shiftedBy(mint ? 6 : 18);
  if (!raw.isInteger() || !raw.gt(0)) throw invalid();
  const args = [raw.toFixed(), identity.accountAddress.toLowerCase()];
  const abi = mint ? mintCall : stakeCall;
  if (!mint) {
    const [, , minShares, referral]: readonly unknown[] =
      abi.decodeFunctionData('deposit', tx.data);
    if (
      !new BigNumber(String(minShares)).gt(0) ||
      typeof referral !== 'number' ||
      referral <= 0
    )
      throw invalid();
    args.push(String(minShares), String(referral));
  }
  const expected = abi.encodeFunctionData('deposit', args);
  if (tx.data.toLowerCase() !== expected) throw invalid();
  return expected;
}

export async function sendUSDaiContinuation({
  record,
  kind,
  amount,
  token,
  spender,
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
  const canSend = () => isCurrent() && Date.now() < validUntil;
  const expiredMessage = 'USD.AI confirmation expired';
  const checkAccount = async () => {
    if (!canSend() || !(await isTaskAccountCurrent(record)) || !canSend())
      throw new OneKeyLocalError(expiredMessage);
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
      expiredMessage,
      isNavigationCurrent: canSend,
      canSendNow: canSend,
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
      onBeforePreActions: checkAccount,
      beforeSendGuard: async (params) => {
        if (checking || uuid) throw pendingFunding();
        checking = true;
        try {
          await checkAccount();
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
          await guard.beforeSend(params);
          uuid = params?.unsignedTxs?.[0]?.uuid;
          await checkAccount();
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
    if (result.status === 'cancel') throw new USDaiCancelled();
    const sent = result.data.at(-1);
    const txId = (sent?.signedTx?.txid || sent?.decodedTx?.txid)?.trim();
    if (!txId || !started || !uuid) throw pendingFunding();
    await guard.onAccepted(txId);
    return { txId, orderId: built?.stakeInfoWithOrderId?.orderId };
  } finally {
    if (!started) await guard.onSafeCancel();
    else await guard.onNotStarted();
  }
}
