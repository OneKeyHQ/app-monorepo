import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';

import {
  completeEarnFunding,
  recoverEarnFundingDestination,
  refreshEarnFunding,
  releaseEarnFunding,
  settleEarnFunding,
} from '../../Earn/pages/EarnRouter/earnFundingRegistry';
import { createEarnFundingTxReaders } from '../../Earn/pages/EarnRouter/earnFundingTxReaders';
import { capEarnSwapCredit } from '../../Earn/pages/EarnRouter/earnRouter.utils';
import { readDeliveredSwapAmount } from '../../Earn/pages/EarnRouter/earnRouterSwap';
import { resolveEarnFundingTxOutcome } from '../../Earn/tasks/earnFundingTxOutcome';

import { USD_AI_ARBITRUM_ADDRESSES } from './planner';
import { usdAiScope } from './usdAiFundingStore';

import type { IUSDaiFundingRecord, TUSDaiFundingStepKind } from './types';

export const pendingFunding = () =>
  new OneKeyLocalError('Transaction pending confirmation');

export async function settleUSDaiStep({
  record,
  kind,
  signal,
  expectedTxId,
}: {
  record: IUSDaiFundingRecord;
  kind: TUSDaiFundingStepKind;
  signal: AbortSignal;
  expectedTxId?: string;
}) {
  const { accountId, networkId, accountAddress: address, route } = record;
  const account = { accountId, networkId, address };
  const scope = usdAiScope(record, kind);
  let state = await refreshEarnFunding(scope);
  if (state?.status === 'unknown') {
    if (kind === 'swap') {
      await backgroundApiProxy.serviceStaking.recoverEarnSwapFunding(scope);
      state = await refreshEarnFunding(scope);
    } else state = (await recoverEarnFundingDestination(scope)) ?? undefined;
  }
  if (
    !state ||
    state.status === 'preparing' ||
    state.status === 'unknown' ||
    (expectedTxId && state.txId !== expectedTxId)
  )
    throw pendingFunding();
  let txId = state.txId;
  if (state.status === 'submitted') {
    const status = state.replacements?.length
      ? undefined
      : await waitForTxFinalStatus({
          accountId,
          networkId,
          txid: txId,
          expectedAccountAddress: address,
          signal,
          ...(!expectedTxId ? { maxAttempts: 1 } : {}),
        });
    if (signal.aborted) throw pendingFunding();
    // A provider failure, timeout or a replacement alone never authorizes resending.
    if (status !== EOnChainHistoryTxStatus.Success) {
      const outcome = await resolveEarnFundingTxOutcome({
        state,
        ...createEarnFundingTxReaders({ networkId, address }),
        networkId,
        syncReplacements: () =>
          backgroundApiProxy.serviceStaking.syncEarnFundingReplacements(scope),
      });
      if (outcome.type === 'pending') throw pendingFunding();
      if (outcome.type !== 'executed') {
        await releaseEarnFunding(scope, state.txId);
        throw new OneKeyLocalError('Transaction failed onchain');
      }
      txId = outcome.txId;
    }
    if (kind === 'approve_pyusd' || kind === 'approve_usdai') {
      await releaseEarnFunding(scope, state.txId);
      return { txId };
    }
    let credit = state.intentAmount;
    if (kind === 'swap' || kind === 'mint_usdai') {
      const mint = kind === 'mint_usdai';
      const direct = route === 'route_a_direct_susdai';
      const swapOutput = direct
        ? {
            contractAddress: USD_AI_ARBITRUM_ADDRESSES.sUSDai,
            symbol: 'sUSDai',
            decimals: 18,
          }
        : {
            contractAddress: USD_AI_ARBITRUM_ADDRESSES.pyusd,
            symbol: 'PYUSD',
            decimals: 6,
          };
      const token = {
        networkId,
        isNative: false,
        ...(mint
          ? {
              contractAddress: USD_AI_ARBITRUM_ADDRESSES.usdAi,
              symbol: 'USDai',
              decimals: 18,
            }
          : swapOutput),
      };
      const recovery = state.swapRecovery;
      if (
        !mint &&
        (!recovery ||
          recovery.receiver.token.contractAddress.toLowerCase() !==
            token.contractAddress ||
          recovery.receiver.address.toLowerCase() !== address.toLowerCase() ||
          recovery.receiver.accountId !== accountId ||
          recovery.receiver.networkId !== networkId)
      )
        throw pendingFunding();
      // Only this transaction's transfer to the payer is spendable. A PYUSD
      // mint is capped by its 1:1 input, a swap by the user's confirmed quote.
      credit = capEarnSwapCredit({
        credit: await readDeliveredSwapAmount({
          txId,
          sender: account,
          receiver: account,
          token: { ...token, name: token.symbol, logoURI: '' },
        }),
        quoted: mint ? state.intentAmount : recovery?.receiver.amount,
        decimals: token.decimals,
      });
    }
    if (!credit) throw pendingFunding();
    await settleEarnFunding(scope, txId, credit);
    state = await refreshEarnFunding(scope);
  }
  if (state?.status !== 'funded' || state.txId !== txId) throw pendingFunding();
  if (kind === 'stake' || kind === 'mint_usdai') {
    if (
      !(await completeEarnFunding(
        scope,
        txId,
        kind === 'mint_usdai' ? { keepDestination: true } : {},
      ))
    )
      throw pendingFunding();
  } else if (route === 'route_a_direct_susdai') {
    await releaseEarnFunding(scope, txId, 'funded');
  }
  return { txId, credit: state.receivedAmount };
}
