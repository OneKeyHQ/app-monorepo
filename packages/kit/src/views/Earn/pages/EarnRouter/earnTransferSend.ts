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
import {
  isEarnBridge,
  resolveEarnQuoteExpectedAmount,
} from './earnRouter.utils';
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
  // Follows Swap's optional minToAmount contract: passes minToAmount when the
  // provider supplies one, or falls back to toAmount for estimate-only quotes.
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
  const quoteExpectedAmount = resolveEarnQuoteExpectedAmount(
    quote.minToAmount,
    quote.toAmount,
  );
  const mayProceed =
    !beforeSend || (await beforeSend(quoteExpectedAmount, quote.toAmount));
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
  const builtToAmount = built.toAmount || quote.toAmount;
  const minimum = resolveEarnQuoteExpectedAmount(
    built.minToAmount,
    builtToAmount,
  );
  if (
    beforeSend &&
    (minimum !== quoteExpectedAmount || builtToAmount !== quote.toAmount) &&
    (!(await beforeSend(minimum, builtToAmount)) || !isCurrent())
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
              const rebuiltToAmount = rebuiltResult.toAmount || quote.toAmount;
              const mayUseRebuilt =
                !beforeSend ||
                (await beforeSend(
                  resolveEarnQuoteExpectedAmount(
                    rebuiltResult.minToAmount,
                    rebuiltToAmount,
                  ),
                  rebuiltToAmount,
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
