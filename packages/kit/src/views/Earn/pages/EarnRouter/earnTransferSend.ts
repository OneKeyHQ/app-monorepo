import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';

import { normalizeTaskAccountAddress } from '../../tasks/taskAddress';

import {
  readHeldEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
} from './earnFundingRegistry';
import { isEarnBridge } from './earnRouter.utils';
import {
  EarnSwapError,
  confirmEarnSwap,
  fetchEarnSwapQuote,
  prepareEarnSwap,
} from './earnRouterSwap';
import {
  createEarnSwapRecovery,
  persistEarnSwapHistory,
} from './earnRouterSwapHistory';

import type { IEarnSwapAccount } from './earnRouterSwap';

// Standalone payments hand the order to Swap history. Until then the same
// payment is reserved across forms, including when its broadcast is uncertain.
export async function sendEarnTransfer({
  amount,
  fromToken,
  toToken,
  account,
  toAccount,
  currencyInfo,
  navigateToConfirm,
  isCurrent,
  beforeSend,
  onQuote,
  onBroadcast,
}: {
  amount: string;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  // The account paying, on the pay token's network
  account: IEarnSwapAccount;
  // Where it lands when that is another network; unset, the paying account
  toAccount?: IEarnSwapAccount;
  currencyInfo: { id: string; symbol: string };
  navigateToConfirm: ReturnType<
    typeof useSignatureConfirm
  >['navigationToTxConfirm'];
  // A stale window cannot initiate a send. Accepted broadcasts still belong to this order.
  isCurrent: () => boolean;
  // The provider's own check of the least that will arrive; false stops it
  beforeSend?: (
    expectedAmount: string,
    quotedAmount?: string,
  ) => Promise<boolean>;
  // The quote the wallet is asked to confirm, for the window to show
  onQuote?: (quote: IFetchQuoteResult) => void;
  // The moment the wallet has sent it
  onBroadcast: () => void;
}): Promise<boolean> {
  const receiver =
    isEarnBridge({ fromToken, toToken }) && toAccount ? toAccount : account;
  // The first eight fields identify the order for restoreEarnSwapHistory.
  const fundingKey = JSON.stringify([
    account.accountId,
    account.networkId,
    normalizeTaskAccountAddress(account.networkId, account.address),
    receiver.accountId,
    receiver.networkId,
    normalizeTaskAccountAddress(receiver.networkId, receiver.address),
    normalizeTaskAccountAddress(fromToken.networkId, fromToken.contractAddress),
    normalizeTaskAccountAddress(toToken.networkId, toToken.contractAddress),
    'standalone',
    Boolean(fromToken.isNative),
    Boolean(toToken.isNative),
    new BigNumber(amount).toFixed(),
  ]);
  const log = (error: unknown) =>
    defaultLogger.staking.page.workflowDiagnostic(
      { flow: 'funding', step: 'recordTransfer', networkId: account.networkId },
      error,
    );
  const notifyBroadcast = () => {
    try {
      onBroadcast();
    } catch (error) {
      log(error);
    }
  };
  const held = await readHeldEarnFunding(fundingKey);
  if (!isCurrent()) return false;
  if (held) {
    // Recovery consumes this press. Never build a second order for it.
    if (
      held.status !== 'submitted' ||
      !(await backgroundApiProxy.serviceSwap.restoreEarnSwapHistory({
        scope: fundingKey,
        txId: held.txId,
      }))
    )
      throw new EarnSwapError('unknown');
    notifyBroadcast();
    await releaseEarnFunding(fundingKey, held.txId);
    return true;
  }
  const quote = await fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount,
    account,
    toAccount,
  });
  if (!isCurrent()) return false;
  onQuote?.(quote);
  const mayProceed =
    !beforeSend ||
    (await beforeSend(
      quote.minToAmount || quote.toAmount || '0',
      quote.toAmount,
    ));
  if (!mayProceed || !isCurrent()) return false;
  const prepared = await prepareEarnSwap({
    quote,
    fromToken,
    toToken,
    amount,
    account,
    toAccount,
    allowsDeskOrder: true,
  });
  if (!isCurrent()) return false;
  const swapRecovery = createEarnSwapRecovery({ prepared, currencyInfo });
  const reservation = reserveEarnFunding(fundingKey, { amount });
  if (!reservation) throw new EarnSwapError('unknown');
  let broadcast = false;
  try {
    await confirmEarnSwap({
      prepared,
      swapRecovery,
      reservation,
      fundingKey,
      isCurrent,
      signal: new AbortController().signal,
      navigateToConfirm,
      onAccepted: async (txId, sent) => {
        broadcast = true;
        try {
          notifyBroadcast();
          await persistEarnSwapHistory({
            txId,
            swapInfo: prepared.execution.swapInfo,
            sent,
            currencyInfo,
          });
          await releaseEarnFunding(fundingKey, txId);
        } catch (error) {
          // Leave the submitted order available for a durable history repair.
          reservation.abandon();
          log(error);
        }
      },
    });
    return broadcast;
  } catch (error) {
    if (!isCurrent()) return false;
    throw error;
  }
}
