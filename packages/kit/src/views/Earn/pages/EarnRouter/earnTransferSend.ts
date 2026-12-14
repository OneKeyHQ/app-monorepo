import { noop } from 'lodash';

import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type {
  IFetchQuoteResult,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import {
  createEarnSwapSendGuard,
  fetchEarnSwapQuote,
  prepareEarnSwap,
} from './earnRouterSwap';
import { persistEarnSwapHistory } from './earnRouterSwapHistory';

import type { IEarnSwapAccount } from './earnRouterSwap';

/**
 * A whole payment (12-10), sent from the window that asked for it (12-11):
 * a fresh quote, the caller's own check of what will arrive, the swap
 * service's transaction, then the wallet's confirmation, with its approval
 * in the same confirm where one is due. No Swap page opens over the window.
 *
 * Nothing here holds a funding or goes on to the deposit: the order is in
 * Swap's history from the moment it is sent, where the ways follow it to its
 * landing, and what landed is deposited on the user's own press. So an order
 * paid by a transfer to the provider's desk is taken too, as Swap's page
 * takes it.
 *
 * Resolves true once the order is sent and recorded, false where nothing
 * was sent (turned down by the check, or the wallet closed on it). A route
 * that can't be prepared throws, for the caller to say so.
 */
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
  beforeSend?: (expectedAmount: string) => Promise<boolean>;
  // The quote the wallet is asked to confirm, for the window to show
  onQuote?: (quote: IFetchQuoteResult) => void;
  // The moment the wallet has sent it
  onBroadcast: () => void;
}): Promise<boolean> {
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
    (await beforeSend(quote.minToAmount || quote.toAmount || '0'));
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
  const { encodedTx, transferInfo, swapInfo } = prepared.execution;
  return new Promise<boolean>((resolve, reject) => {
    let isOver = false;
    // The swap's own transaction among those the confirm sends (an approval
    // may go first), known before any of them is out
    const swapUuids = new Set<string>();
    let accepted: Promise<void> | undefined;
    const finish = (sent: boolean) => {
      if (isOver) return;
      isOver = true;
      resolve(sent);
    };
    // Closing the confirmation settles the UI promise, not an in-flight broadcast.
    const accept = (txId: string, sent?: ISendTxOnSuccessData) => {
      if (accepted) return accepted;
      const log = (error: unknown) => {
        defaultLogger.staking.page.workflowDiagnostic(
          {
            flow: 'funding',
            step: 'recordTransfer',
            networkId: account.networkId,
          },
          error,
        );
      };
      accepted = persistEarnSwapHistory({ txId, swapInfo, sent, currencyInfo })
        .catch(log)
        .finally(() => finish(true));
      try {
        onBroadcast();
      } catch (error) {
        log(error);
      }
      return accepted;
    };
    const canSend = () => !isOver && !accepted && isCurrent();
    const { assertSendable } = createEarnSwapSendGuard(
      prepared,
      canSend,
      (error) => {
        if (isOver || accepted) return;
        if (!isCurrent()) {
          finish(false);
          return;
        }
        isOver = true;
        reject(error);
      },
    );
    void navigateToConfirm({
      isInternalSwap: true,
      preserveBatchTxIds: true,
      // A desk order is its one transfer, as Swap's page sends it
      transfersInfo: transferInfo ? [transferInfo] : undefined,
      encodedTx,
      approvesInfo: prepared.approvesInfo.length
        ? prepared.approvesInfo
        : undefined,
      swapInfo,
      isNavigationCurrent: canSend,
      reviewQuoteValidUntil: prepared.validUntil,
      onBeforePreActions: assertSendable,
      onBeforeSend: async (params) => {
        await assertSendable();
        const unsigned = params?.unsignedTxs ?? [];
        const swapTx = unsigned.at(-1);
        if (
          swapTx?.uuid &&
          !swapTx.approveInfo &&
          (swapTx.swapInfo || (transferInfo && unsigned.length === 1)) &&
          unsigned.filter((tx) => tx.uuid === swapTx.uuid).length === 1
        )
          swapUuids.add(swapTx.uuid);
      },
      onSuccess: (data) => {
        const swaps = data.filter(
          (item) =>
            !item.approveInfo &&
            item.signedTx.txid &&
            (item.signedTx.swapInfo || prepared.approvesInfo.length === 0),
        );
        if (swaps.length === 1) {
          void accept(swaps[0].signedTx.txid, swaps[0]);
        } else {
          finish(false);
        }
      },
      // Signed on a device after its confirmation closed: still sent
      onLateBroadcastAccepted: async (fact) => {
        if (
          fact.accountId === account.accountId &&
          fact.networkId === account.networkId &&
          fact.txid.trim() &&
          swapUuids.has(fact.uuid)
        )
          await accept(fact.txid.trim());
      },
      // The open confirmation owns retries. Only setup failure or cancellation ends the attempt here.
      onConfirmationFail: noop,
      onFail: () => finish(false),
      onCancel: () => {
        if (!accepted) finish(false);
      },
    }).catch(() => finish(false));
  });
}
