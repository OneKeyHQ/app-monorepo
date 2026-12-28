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

import type { IEarnVaultQuoteLimits } from './earnRouter.utils';
import type { IEarnSwapAccount } from './earnRouterSwap';
import type { IEarnSwapReviewDialogOptions } from './EarnSwapReviewDialog';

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
  conflictScopes,
  transferLimits,
  beforeSend,
  onQuote,
  onBroadcast,
  reviewDialog,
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
  conflictScopes?: string[];
  transferLimits?: IEarnVaultQuoteLimits;
  // An empty minimum means the quote makes no guarantee. Only the receiving
  // protocol can decide whether the estimate alone is enough.
  beforeSend?: (
    expectedAmount: string,
    quotedAmount?: string,
  ) => Promise<boolean>;
  // The quote the wallet is asked to confirm, for the window to show
  onQuote?: (quote: IFetchQuoteResult) => void;
  // The moment the wallet has sent it
  onBroadcast: (txId: string) => void;
  reviewDialog?: Omit<IEarnSwapReviewDialogOptions, 'rebuildPrepared'>;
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
  const notifyBroadcast = (txId: string) => {
    try {
      onBroadcast(txId);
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
    notifyBroadcast(held.txId);
    await releaseEarnFunding(fundingKey, held.txId);
    return true;
  }
  const quote = await fetchEarnSwapQuote({
    fromToken,
    toToken,
    amount,
    account,
    toAccount,
    standalone: true,
    transferLimits,
  });
  if (!isCurrent()) return false;
  onQuote?.(quote);
  const mayProceed =
    !beforeSend || (await beforeSend(quote.minToAmount || '', quote.toAmount));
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
  let activePrepared = prepared;
  if (!isCurrent()) return false;
  // The builder can reduce the quoted minimum before the first review,
  // just as it can when the user edits slippage.
  const built = prepared.buildRes.result;
  const minimum = built.minToAmount || '';
  if (
    beforeSend &&
    (minimum !== (quote.minToAmount || '') ||
      built.toAmount !== quote.toAmount) &&
    (!(await beforeSend(minimum, built.toAmount)) || !isCurrent())
  ) {
    return false;
  }
  const swapRecovery = createEarnSwapRecovery({
    prepared: activePrepared,
    currencyInfo,
  });
  const reservation = reserveEarnFunding(fundingKey, {
    amount,
    conflictScopes,
  });
  if (!reservation) throw new EarnSwapError('unknown');
  let broadcast = false;
  try {
    await confirmEarnSwap({
      prepared: activePrepared,
      swapRecovery,
      reservation,
      fundingKey,
      isCurrent,
      signal: new AbortController().signal,
      navigateToConfirm,
      onPreparedChange: (nextPrepared) => {
        activePrepared = nextPrepared;
      },
      reviewDialog: reviewDialog
        ? {
            ...reviewDialog,
            rebuildPrepared: async (slippagePercentage) => {
              const rebuiltPrepared = await prepareEarnSwap({
                quote,
                fromToken,
                toToken,
                amount,
                account,
                toAccount,
                allowsDeskOrder: true,
                slippageOverride: slippagePercentage,
              });
              const rebuiltResult = rebuiltPrepared.buildRes.result;
              const mayUseRebuilt =
                !beforeSend ||
                (await beforeSend(
                  rebuiltResult.minToAmount || '',
                  rebuiltResult.toAmount || quote.toAmount,
                ));
              if (!mayUseRebuilt) {
                const blockedError = new EarnSwapError('unsupported');
                blockedError.autoToast = false;
                throw blockedError;
              }
              return {
                prepared: rebuiltPrepared,
                swapRecovery: createEarnSwapRecovery({
                  prepared: rebuiltPrepared,
                  currencyInfo,
                }),
              };
            },
          }
        : undefined,
      onAccepted: async (txId, sent) => {
        broadcast = true;
        try {
          notifyBroadcast(txId);
          await persistEarnSwapHistory({
            txId,
            swapInfo: activePrepared.execution.swapInfo,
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
