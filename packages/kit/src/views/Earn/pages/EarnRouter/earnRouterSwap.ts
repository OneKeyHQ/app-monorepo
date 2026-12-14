import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { buildMarketExecutionPayload } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils';
import { checkSwapLatestBalanceSufficient } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils';
import type {
  IUSDaiSwapRequest,
  IVerifiedUSDaiSwap,
} from '@onekeyhq/kit-bg/src/services/ServiceSwap/usdAiSwap';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { isWalletSignRejection } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { sortSwapQuotes } from '@onekeyhq/shared/src/utils/swapQuoteSortUtils';
import {
  USD_AI_SWAP_MAX_SLIPPAGE_PERCENT,
  getUSDaiSwapSlippage,
} from '@onekeyhq/shared/src/utils/usdAiSwapSlippage';
import type {
  IEarnFundingState,
  IEarnSwapRecovery,
} from '@onekeyhq/shared/types/earn/funding';
import { swapSlippageAutoValue } from '@onekeyhq/shared/types/swap/SwapProvider.constants';
import {
  EProtocolOfExchange,
  ESwapQuoteKind,
  ESwapQuoteSource,
  ESwapTabSwitchType,
  ESwapTradeSource,
  ESwapTxHistoryStatus,
} from '@onekeyhq/shared/types/swap/types';
import type {
  IFetchBuildTxResponse,
  IFetchQuoteResult,
  ISwapQuoteEventData,
  ISwapQuoteEventPayload,
  ISwapToken,
} from '@onekeyhq/shared/types/swap/types';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import { resolveEarnFundingTxOutcome } from '../../tasks/earnFundingTxOutcome';
import { createEarnPreActionTracker } from '../../tasks/earnPreActionTracker';
import {
  isTaskAccountAddress,
  isTaskAccountCurrent,
  normalizeTaskAccountAddress,
} from '../../tasks/taskAccount';

import {
  getEarnFunding,
  refreshEarnFunding,
  releaseEarnFunding,
  settleEarnFunding,
} from './earnFundingRegistry';
import {
  EVM_ADDRESS,
  EVM_WORD,
  createEarnFundingTxReaders,
  createEarnRpcReader,
  getEarnFundingNonce,
  isCanonicalReceiptBlock,
  isRpcRecord,
  readEarnTxReceipt,
} from './earnFundingTxReaders';
import {
  canVerifyEarnSwapOutput,
  capEarnSwapCredit,
  getEarnSwapSlippage,
  getEarnSwapSpender,
  isEarnBridge,
  isUsableEarnSwapQuote,
} from './earnRouter.utils';
import { getEarnSwapSettlement } from './earnSwapSettlement';

import type { reserveEarnFunding } from './earnFundingRegistry';

// Paying with another token on a provider that takes only its own: a real
// swap through the app's swap service, then the provider's own deposit form

export type IEarnSwapReason =
  // No provider quotes the pair for this amount
  | 'noRoute'
  // Quoted, but not as one on-chain swap this path can wait on
  | 'unsupported'
  // The prepared route lapsed before the wallet sent it: a fresh quote is
  // needed, not another route
  | 'expired'
  // The swap reverted, expired or was refunded
  | 'failed'
  | 'cancelled'
  | 'unknown';

export class EarnSwapError extends OneKeyLocalError {
  reason: IEarnSwapReason;

  constructor(reason: IEarnSwapReason, message?: string) {
    super(message ?? reason);
    this.reason = reason;
  }
}

export type IEarnSwapAccount = {
  accountId: string;
  networkId: string;
  address: string;
};

const QUOTE_TIMEOUT_MS = 15_000;
const PREPARATION_VALIDITY_MS = 60_000;

/**
 * Asks the swap service for the pair and keeps the best quote it can carry
 * out, as the Swap page ranks them (recommended). `onBest` hears each better
 * one as the providers answer
 */
export function fetchEarnSwapQuote({
  fromToken,
  toToken,
  amount,
  account,
  toAccount,
  signal,
  onBest,
  distinguishQuoteErrors,
  acceptQuote,
  source,
  usdAiRoute,
}: {
  fromToken: ISwapToken;
  toToken: ISwapToken;
  amount: string;
  // The account paying, on the pay token's network
  account?: IEarnSwapAccount;
  // Where the tokens land when that is another network (a bridge); unset,
  // the paying account
  toAccount?: IEarnSwapAccount;
  signal?: AbortSignal;
  onBest?: (quote: IFetchQuoteResult) => void;
  distinguishQuoteErrors?: boolean;
  acceptQuote?: (quote: IFetchQuoteResult) => boolean;
  source?: ESwapQuoteSource;
  usdAiRoute?: IUSDaiSwapRequest['route'];
}): Promise<IFetchQuoteResult> {
  const isBridge = isEarnBridge({ fromToken, toToken });
  // A same-network swap funds the next step only with an output its receipt
  // can prove; any other would stop after the swap, before the deposit
  if (
    !isBridge &&
    !canVerifyEarnSwapOutput({
      payNetworkId: fromToken.networkId,
      token: toToken,
    })
  ) {
    return Promise.reject(new EarnSwapError('unsupported'));
  }
  const receiver = isBridge ? toAccount : account;
  const quoteRequestId = `earn-swap-${generateUUID()}`;
  return new Promise((resolve, reject) => {
    const quotes = new Map<string, IFetchQuoteResult>();
    let isDone = false;
    let best: IFetchQuoteResult | undefined;
    let quoteHadError = false;
    let receivedQuoteResults = false;
    const finishRef: { current: (error?: Error) => void } = {
      current: () => undefined,
    };
    const abort = () => finishRef.current(new EarnSwapError('cancelled'));
    const listener = (event: ISwapQuoteEventPayload) => {
      if (event.quoteRequestId !== quoteRequestId) {
        return;
      }
      if (event.type === 'error') {
        finishRef.current(
          distinguishQuoteErrors && !best
            ? new EarnSwapError('unknown')
            : undefined,
        );
        return;
      }
      if (event.type === 'done' || event.type === 'close') {
        // The last quotes can trail the done event by a tick
        void Promise.resolve().then(() =>
          finishRef.current(
            distinguishQuoteErrors &&
              !best &&
              (quoteHadError || !receivedQuoteResults || event.type === 'close')
              ? new EarnSwapError('unknown')
              : undefined,
          ),
        );
        return;
      }
      if (event.type !== 'message') {
        return;
      }
      try {
        const payload = JSON.parse(
          String((event.event as { data?: string }).data),
        ) as ISwapQuoteEventData;
        if ('errorMessage' in payload && payload.errorMessage) {
          quoteHadError = true;
          if (distinguishQuoteErrors) return;
        }
        if ('totalQuoteCount' in payload && payload.totalQuoteCount === 0) {
          finishRef.current(
            distinguishQuoteErrors && quoteHadError && !best
              ? new EarnSwapError('unknown')
              : undefined,
          );
          return;
        }
        if ('data' in payload && Array.isArray(payload.data)) {
          receivedQuoteResults = true;
          payload.data.forEach((quote) => {
            if (
              distinguishQuoteErrors &&
              (typeof quote?.info?.provider !== 'string' ||
                !quote.info.provider.trim() ||
                !quote.fromTokenInfo?.networkId ||
                !quote.toTokenInfo?.networkId)
            ) {
              quoteHadError = true;
              return;
            }
            if (quote.errorMessage) quoteHadError = true;
            if (
              quote.info?.provider &&
              isUsableEarnSwapQuote({ quote, fromToken, toToken, amount }) &&
              (acceptQuote?.(quote) ?? true)
            ) {
              quotes.set(quote.info.provider, quote);
            }
          });
          const [top] = sortSwapQuotes([...quotes.values()], {
            fromTokenAmount: amount,
          });
          if (top && top !== best) {
            best = top;
            onBest?.(top);
          }
        }
      } catch {
        quoteHadError = true;
      }
    };
    const timeout = setTimeout(
      () =>
        finishRef.current(
          distinguishQuoteErrors && !best
            ? new EarnSwapError('unknown')
            : undefined,
        ),
      QUOTE_TIMEOUT_MS,
    );
    finishRef.current = (error?: Error) => {
      if (isDone) {
        return;
      }
      isDone = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
      appEventBus.off(EAppEventBusNames.SwapQuoteEvent, listener);
      void backgroundApiProxy.serviceSwap
        .cancelFetchQuoteEvents(quoteRequestId)
        .catch(() => undefined);
      if (error) {
        reject(error);
      } else if (best) {
        resolve(best);
      } else {
        reject(new EarnSwapError('noRoute'));
      }
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener('abort', abort, { once: true });
    appEventBus.on(EAppEventBusNames.SwapQuoteEvent, listener);
    void backgroundApiProxy.serviceSwap
      .fetchQuotesEvents({
        fromToken,
        toToken,
        fromTokenAmount: amount,
        userAddress: account?.address,
        receivingAddress: receiver?.address,
        accountId: account?.accountId,
        slippagePercentage: usdAiRoute
          ? USD_AI_SWAP_MAX_SLIPPAGE_PERCENT
          : swapSlippageAutoValue,
        autoSlippage: !usdAiRoute,
        kind: ESwapQuoteKind.SELL,
        protocol: isBridge
          ? ESwapTabSwitchType.BRIDGE
          : ESwapTabSwitchType.SWAP,
        quoteRequestId,
        ...(source ? { source } : {}),
        cancelOnGlobalStop: false,
      })
      .catch((error: unknown) => {
        if (distinguishQuoteErrors && best) {
          finishRef.current();
          return;
        }
        let quoteError =
          error instanceof Error ? error : new EarnSwapError('noRoute');
        if (distinguishQuoteErrors && !(error instanceof Error)) {
          quoteError = new EarnSwapError('unknown');
        }
        finishRef.current(quoteError);
      });
  });
}

// An ERC20 pay token needs the swap's spender approved for the amount, in
// the same confirm as the swap. Exactly the amount, as Dust Sweep approves;
// a token that must go back to zero first gets both
async function prepareEarnSwapApprovals({
  quote,
  fromToken,
  amount,
  account,
  verifiedSpender,
}: {
  quote: IFetchQuoteResult;
  fromToken: ISwapToken;
  amount: string;
  account: IEarnSwapAccount;
  verifiedSpender?: string;
}): Promise<IApproveInfo[]> {
  const spender = verifiedSpender ?? getEarnSwapSpender(fromToken, quote);
  if (spender === null) return [];
  if (!spender) {
    throw new EarnSwapError('unsupported');
  }
  const allowance =
    await backgroundApiProxy.serviceSwap.fetchApproveAllowanceForDisplay({
      accountId: account.accountId,
      networkId: account.networkId,
      tokenAddress: fromToken.contractAddress,
      spenderAddress: spender,
      walletAddress: account.address,
      amount,
    });
  if (allowance.isApproved) {
    return [];
  }
  const amounts = allowance.shouldResetApprove ? ['0', amount] : [amount];
  return amounts.map((value) => ({
    owner: account.address,
    spender,
    amount: value,
    isMax: false,
    tokenInfo: {
      address: fromToken.contractAddress,
      decimals: fromToken.decimals,
      symbol: fromToken.symbol,
      name: fromToken.name ?? fromToken.symbol,
      isNative: false,
    },
  }));
}

export type IEarnSwapPrepared = {
  verifiedUSDaiSwap?: IVerifiedUSDaiSwap;
  buildRes: IFetchBuildTxResponse;
  execution: Awaited<ReturnType<typeof buildMarketExecutionPayload>>;
  approvesInfo: IApproveInfo[];
  payer: IEarnSwapAccount;
  receiver: IEarnSwapAccount;
  validUntil: number;
};

async function assertEarnSwapAccounts(
  payer: IEarnSwapAccount,
  receiver: IEarnSwapAccount,
) {
  const matches = (account: IEarnSwapAccount) =>
    isTaskAccountCurrent({
      accountId: account.accountId,
      networkId: account.networkId,
      accountAddress: account.address,
    });
  const [payerMatches, receiverMatches] = await Promise.all([
    matches(payer),
    receiver === payer ? true : matches(receiver),
  ]);
  if (!payerMatches || !receiverMatches) {
    throw new EarnSwapError('cancelled');
  }
}

async function assertEarnSwapSendAllowed(
  prepared: IEarnSwapPrepared,
  signal?: AbortSignal,
) {
  await assertEarnSwapAccounts(prepared.payer, prepared.receiver);
  if (signal?.aborted) throw new EarnSwapError('cancelled');
  if (Date.now() >= prepared.validUntil) throw new EarnSwapError('expired');
}

export function confirmEarnSwap({
  prepared,
  reservation,
  fundingKey,
  isCurrent,
  isSendCurrent,
  signal,
  navigateToConfirm,
  onAccepted,
  onConfirmationEnd,
  swapRecovery,
}: {
  prepared: IEarnSwapPrepared;
  reservation: NonNullable<ReturnType<typeof reserveEarnFunding>>;
  fundingKey: string;
  isCurrent: () => boolean;
  isSendCurrent?: () => boolean;
  signal: AbortSignal;
  navigateToConfirm: ReturnType<
    typeof useSignatureConfirm
  >['navigationToTxConfirm'];
  onAccepted: (txId: string, sent?: ISendTxOnSuccessData) => Promise<void>;
  // Once no send of this confirmation can start or is still out, which can
  // be after the promise settles: the page closed while the wallet signs
  onConfirmationEnd?: () => void;
  swapRecovery?: IEarnSwapRecovery;
}) {
  return new Promise<ISendTxOnSuccessData | undefined>((resolve, reject) => {
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      onConfirmationEnd?.();
    };
    let closed = false;
    let sendObserved = false;
    let uncertain = false;
    const preActions = createEarnPreActionTracker();
    let cancelledDuringPreActions = false;
    let preActionGuardAttempts = 0;
    let firstPreActionGuardFailed = false;
    let preActionGuardPending = false;
    let duplicatePreActionGuard = false;
    let claim: Promise<void> | undefined;
    let cancellation: Promise<void> | undefined;
    let accepted: { txId: string; saved: Promise<void> } | undefined;
    let swapTxId: string | undefined;
    const canTrack = () => !closed && !signal.aborted && isCurrent();
    const canConfirm = () => canTrack() && (isSendCurrent?.() ?? true);
    const assertOpen = () => {
      if (!canConfirm() || sendObserved || uncertain)
        throw new EarnSwapError('cancelled');
    };
    const startClaim = () => {
      claim ??= reservation.markUnknown(swapRecovery, swapTxId);
      return claim;
    };
    const release = (retrySafeCancel = false) => {
      if (accepted) return accepted.saved;
      closed = true;
      cancellation ??= (async () => {
        try {
          await claim;
        } finally {
          if (retrySafeCancel)
            await reservation.release({ retrySafeCancel: true });
          else await reservation.release();
        }
      })();
      return cancellation;
    };
    const retainUncertain = () => {
      if (closed) return Promise.resolve();
      uncertain = true;
      return startClaim();
    };
    const sameSwapTxId = (first: string, second: string) =>
      networkUtils.isEvmNetwork({ networkId: prepared.payer.networkId })
        ? first.toLowerCase() === second.toLowerCase()
        : first === second;
    const accept = (txId: string, sent?: ISendTxOnSuccessData) => {
      if (closed) return Promise.reject(new EarnSwapError('cancelled'));
      if (accepted && sameSwapTxId(accepted.txId, txId)) return accepted.saved;
      const previous = accepted;
      sendObserved = true;
      const saved = (async () => {
        await startClaim();
        if (previous) {
          // Let the registry reject conflicting hashes for this same claim.
          await previous.saved.catch(() => undefined);
          await reservation.markSubmitted(txId);
          throw new EarnSwapError('unknown');
        }
        const nonce = getEarnFundingNonce(prepared.payer, sent);
        await (nonce === undefined
          ? reservation.markSubmitted(txId)
          : reservation.markSubmitted(txId, { nonce }));
        const pending = getEarnFunding(fundingKey);
        const sameTx =
          pending?.status === 'submitted' && sameSwapTxId(pending.txId, txId);
        if (!sameTx) throw new EarnSwapError('unknown');
        await onAccepted(txId, uncertain ? undefined : sent);
      })();
      accepted = { txId, saved };
      return saved;
    };
    const finish = (sent?: ISendTxOnSuccessData) => {
      signal.removeEventListener('abort', abort);
      resolve(sent);
    };
    const fail = (error: unknown) => {
      signal.removeEventListener('abort', abort);
      reject(error);
    };
    const cancel = () => {
      // A send under way ends through its own outcome callback
      const endIfNotSent = sendObserved ? undefined : end;
      if (sendObserved || uncertain || preActions.mayHaveSideEffects) {
        if (!sendObserved && !uncertain && preActions.hasRunningAttempt)
          cancelledDuringPreActions = true;
        void retainUncertain()
          .then(() => {
            if (!cancellation) finish();
          }, fail)
          .finally(endIfNotSent);
      } else {
        void release()
          .then(() => finish(), fail)
          .finally(end);
      }
    };
    function abort() {
      cancel();
    }
    const failSafely = (error: unknown) => {
      if (uncertain) {
        fail(error);
        end();
      } else
        void release()
          .then(() => fail(error), fail)
          .finally(end);
    };
    if (!canConfirm()) {
      cancel();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    void navigateToConfirm({
      isInternalSwap: true,
      preserveBatchTxIds: true,
      encodedTx: prepared.execution.encodedTx,
      approvesInfo: prepared.approvesInfo.length
        ? prepared.approvesInfo
        : undefined,
      swapInfo: prepared.execution.swapInfo,
      isNavigationCurrent: canConfirm,
      onBeforePreActions: async () => {
        preActionGuardAttempts += 1;
        if (preActionGuardPending) {
          duplicatePreActionGuard = true;
          throw new EarnSwapError('unknown');
        }
        preActionGuardPending = true;
        try {
          assertOpen();
          await assertEarnSwapSendAllowed(prepared, signal);
          assertOpen();
          if (duplicatePreActionGuard) throw new EarnSwapError('unknown');
        } catch (error) {
          if (
            preActionGuardAttempts === 1 &&
            !preActions.mayHaveSideEffects &&
            !sendObserved &&
            !uncertain
          )
            firstPreActionGuardFailed = true;
          throw error;
        } finally {
          preActionGuardPending = false;
        }
        preActions.guardPassed();
      },
      onPreActionsLifecycle: (event) => {
        if (
          preActions.record(event) &&
          cancelledDuringPreActions &&
          !sendObserved &&
          !preActions.mayHaveSideEffects
        )
          void release(true)
            .then(() => finish(), fail)
            .finally(end);
      },
      onBeforeSend: async (params) => {
        const txs = params?.unsignedTxs;
        if (sendObserved || uncertain) {
          uncertain = true;
          throw new EarnSwapError('unknown');
        }
        assertOpen();
        preActions.beforeSend(params);
        await assertEarnSwapSendAllowed(prepared, signal);
        assertOpen();
        const swapTx = txs?.at(-1);
        const uuids = txs?.map((tx) => tx.uuid);
        swapTxId =
          swapTx?.swapInfo &&
          !swapTx.approveInfo &&
          swapTx.uuid &&
          uuids?.every(Boolean) &&
          new Set(uuids).size === uuids.length
            ? swapTx.uuid
            : undefined;
        if (swapRecovery && !swapTxId) throw new EarnSwapError('unknown');
        if (prepared.verifiedUSDaiSwap) {
          if (!txs) throw new EarnSwapError('unsupported');
          await backgroundApiProxy.serviceSwap.assertUSDaiSwapBatch({
            verified: prepared.verifiedUSDaiSwap,
            approvalCount: prepared.approvesInfo.length,
            unsignedTxs: txs,
          });
          assertOpen();
        }
        await startClaim();
        assertOpen();
        await assertEarnSwapSendAllowed(prepared, signal);
        assertOpen();
        sendObserved = true;
      },
      onSuccess: (data) => {
        sendObserved = true;
        const swaps = data.filter(
          (item) =>
            !item.approveInfo &&
            item.signedTx.txid &&
            (item.signedTx.swapInfo || prepared.approvesInfo.length === 0),
        );
        if (swaps.length === 1) {
          const [sent] = swaps;
          void accept(sent.signedTx.txid, sent)
            .then(() => finish(uncertain ? undefined : sent), fail)
            .finally(end);
        } else {
          void retainUncertain()
            .then(() => finish(), fail)
            .finally(end);
        }
      },
      onLateBroadcastAccepted: async (fact) => {
        if (
          fact.accountId !== prepared.payer.accountId ||
          fact.networkId !== prepared.payer.networkId ||
          !fact.txid.trim()
        )
          return;
        sendObserved = true;
        if (
          (swapTxId && fact.uuid === swapTxId) ||
          (!swapRecovery && !swapTxId && prepared.approvesInfo.length === 0)
        )
          await accept(fact.txid);
        else await retainUncertain();
      },
      onFail: failSafely,
      onConfirmationFail: (error) => {
        cancelledDuringPreActions = false;
        if (
          firstPreActionGuardFailed &&
          preActionGuardAttempts === 1 &&
          !preActions.mayHaveSideEffects &&
          !sendObserved &&
          !uncertain
        ) {
          failSafely(error);
        } else {
          void retainUncertain()
            .then(() => fail(error), fail)
            .finally(end);
        }
      },
      // A signature the wallet turned down sent nothing: a cancel, never
      // "Swap failed"
      onSafePreSendFail: (error) =>
        failSafely(
          isWalletSignRejection(error) ? new EarnSwapError('cancelled') : error,
        ),
      onCancel: () => {
        if (!accepted) cancel();
      },
    })
      .then(() => {
        if (
          !canTrack() ||
          (!sendObserved &&
            !uncertain &&
            !preActions.mayHaveSideEffects &&
            !canConfirm())
        )
          cancel();
      })
      .catch(failSafely);
  });
}

// The swap's transaction from a fresh quote, ready for the wallet's confirm
export async function prepareEarnSwap({
  quote,
  fromToken,
  toToken,
  amount,
  account,
  toAccount,
  source,
  usdAiRoute,
}: {
  usdAiRoute?: IUSDaiSwapRequest['route'];
  source?: ESwapQuoteSource;
  quote: IFetchQuoteResult;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  amount: string;
  account: IEarnSwapAccount;
  // Where a bridge's tokens land; unset, the paying account
  toAccount?: IEarnSwapAccount;
}): Promise<IEarnSwapPrepared> {
  const validUntil = Date.now() + PREPARATION_VALIDITY_MS;
  const isBridge = isEarnBridge({ fromToken, toToken });
  const receiver = isBridge && toAccount ? toAccount : account;
  if (
    account.networkId !== fromToken.networkId ||
    receiver.networkId !== toToken.networkId ||
    !isUsableEarnSwapQuote({ quote, fromToken, toToken, amount })
  ) {
    throw new EarnSwapError('unsupported');
  }
  await assertEarnSwapAccounts(account, receiver);
  const slippage = usdAiRoute
    ? getUSDaiSwapSlippage(quote)
    : getEarnSwapSlippage(quote);
  const response = await backgroundApiProxy.serviceSwap.fetchBuildTx({
    fromToken,
    toToken,
    fromTokenAmount: amount,
    toTokenAmount: quote.toAmount ?? '0',
    provider: quote.info.provider,
    userAddress: account.address,
    receivingAddress: receiver.address,
    slippagePercentage: slippage,
    accountId: account.accountId,
    quoteResultCtx: quote.quoteResultCtx,
    ...(source ? { source } : {}),
    protocol: EProtocolOfExchange.SWAP,
    kind: ESwapQuoteKind.SELL,
    tradeSource: ESwapTradeSource.SWAP_BRIDGE,
  });
  if (!response) {
    throw new EarnSwapError('noRoute');
  }
  // Confirmation prefers the build's slippage over the requested value.
  const buildRes = usdAiRoute
    ? {
        ...response,
        result: {
          ...response.result,
          slippage: getUSDaiSwapSlippage(quote, response.result.slippage),
        },
      }
    : response;
  const approvalQuote =
    buildRes.result.allowanceResult || buildRes.result.approvedInfo
      ? buildRes.result
      : quote;
  // A build may supply a previously unknown target, but cannot redirect a quoted approval.
  const quotedSpender = getEarnSwapSpender(fromToken, quote);
  const builtSpender = getEarnSwapSpender(fromToken, approvalQuote);
  if (
    (source === ESwapQuoteSource.EARN &&
      quotedSpender &&
      builtSpender &&
      quotedSpender.toLowerCase() !== builtSpender.toLowerCase()) ||
    buildRes.result.info.provider !== quote.info.provider ||
    !isUsableEarnSwapQuote({
      quote: {
        ...buildRes.result,
        allowanceResult: approvalQuote.allowanceResult,
        approvedInfo: approvalQuote.approvedInfo,
      },
      fromToken,
      toToken,
      amount,
    })
  ) {
    throw new EarnSwapError('noRoute');
  }
  // Orders paid by a transfer to a desk settle elsewhere, later
  if (
    buildRes.swftOrder ||
    buildRes.changellyOrder ||
    buildRes.thorSwapCallData
  ) {
    throw new EarnSwapError('unsupported');
  }
  const deriveAddressEncoding =
    buildRes.btcData &&
    fromToken.isNative &&
    networkUtils.isBTCNetwork(account.networkId)
      ? await backgroundApiProxy.serviceNetwork.getAddressEncodingByAddress({
          networkId: account.networkId,
          address: account.address,
        })
      : undefined;
  const execution = await buildMarketExecutionPayload({
    accountId: account.accountId,
    buildRes,
    currentFromToken: fromToken,
    currentToToken: toToken,
    deriveAddressEncoding,
    fromAmount: amount,
    receivingAccountId: receiver.accountId,
    receivingAddress: receiver.address,
    userAddress: account.address,
    slippage,
    swapType: isBridge ? ESwapTabSwitchType.BRIDGE : ESwapTabSwitchType.SWAP,
    onBuildOkxSwapEncodedTx: (params) =>
      backgroundApiProxy.serviceSwap.buildOkxSwapEncodedTx(params),
    onBuildLMSwapEncodedTx: (params) =>
      backgroundApiProxy.serviceSwap.buildLMSwapEncodedTx(params),
    onBuildInternalDappTx: (params) =>
      backgroundApiProxy.serviceStaking.buildInternalDappTx(params),
  });
  if (
    execution.skipSendTransAction ||
    !execution.encodedTx ||
    execution.transferInfo
  ) {
    throw new EarnSwapError('unsupported');
  }
  const verifiedUSDaiSwap = usdAiRoute
    ? await backgroundApiProxy.serviceSwap.verifyUSDaiSwap({
        route: usdAiRoute,
        accountId: account.accountId,
        networkId: account.networkId,
        owner: account.address,
        amount,
        quote,
        build: response.result,
        encodedTx: execution.encodedTx,
      })
    : undefined;
  if (verifiedUSDaiSwap) {
    // The verified debit already includes all USDC fee legs. Local decoding
    // would otherwise add service-provided transfers to the signed amount.
    const { sender, swapBuildResData } = execution.swapInfo;
    const { result } = swapBuildResData;
    execution.swapInfo = {
      ...execution.swapInfo,
      sender: { ...sender, amount: verifiedUSDaiSwap.amount },
      swapBuildResData: {
        ...swapBuildResData,
        result: {
          ...result,
          fromAmount: verifiedUSDaiSwap.amount,
          fee: result.fee
            ? { ...result.fee, otherFeeInfos: undefined }
            : undefined,
        },
      },
    };
  }
  const approvesInfo = await prepareEarnSwapApprovals({
    quote: approvalQuote,
    verifiedSpender: verifiedUSDaiSwap?.spender,
    fromToken,
    amount,
    account,
  });
  return {
    buildRes,
    verifiedUSDaiSwap,
    execution,
    approvesInfo,
    payer: account,
    receiver,
    validUntil,
  };
}

const POLL_MS = 3000;

const waitPoll = (signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', finish);
      resolve();
    }, POLL_MS);
    function finish() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    }
    if (signal?.aborted) finish();
    else signal?.addEventListener('abort', finish, { once: true });
  });

// Bridges can take longer when the route waits for source or destination finality.
const SWAP_WAIT_MS = 10 * 60 * 1000;
const BRIDGE_WAIT_MS = 45 * 60 * 1000;

const ERC20_TRANSFER_TOPIC =
  '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ERC20_DECIMALS_SELECTOR = '0x313ce567';

function readSingleErc20Credit({
  logs,
  contract,
  recipient,
  txId,
  blockHash,
}: {
  logs: unknown[];
  contract: string;
  recipient: string;
  txId: string;
  blockHash: string;
}) {
  const recipientTopic = `0x${recipient.slice(2).padStart(64, '0')}`;
  const indexedAddress = /^0x0{24}[0-9a-f]{40}$/i;
  let credit: BigNumber | undefined;
  for (const log of logs) {
    if (!isRpcRecord(log) || typeof log.address !== 'string') return undefined;
    if (log.address.toLowerCase() === contract) {
      if (!Array.isArray(log.topics)) return undefined;
      const [signature, from, to]: unknown[] = log.topics;
      if (
        typeof signature === 'string' &&
        signature.toLowerCase() === ERC20_TRANSFER_TOPIC
      ) {
        if (
          log.topics.length !== 3 ||
          (log.removed !== undefined && log.removed !== false) ||
          typeof log.transactionHash !== 'string' ||
          log.transactionHash.toLowerCase() !== txId ||
          typeof log.blockHash !== 'string' ||
          log.blockHash.toLowerCase() !== blockHash ||
          typeof from !== 'string' ||
          !indexedAddress.test(from) ||
          typeof to !== 'string' ||
          !indexedAddress.test(to) ||
          typeof log.data !== 'string' ||
          !EVM_WORD.test(log.data) ||
          from.toLowerCase() === recipientTopic
        )
          return undefined;
        if (to.toLowerCase() === recipientTopic) {
          if (credit) return undefined;
          credit = new BigNumber(log.data.slice(2), 16);
        }
      }
    }
  }
  return credit?.gt(0) ? credit : undefined;
}

type IEarnSourceTxOutcome =
  // Its finalized receipt shows a revert: the source tokens were not spent
  | 'reverted'
  // Its finalized receipt shows it ran
  | 'executed'
  // No finalized receipt yet, or the node could not be read
  | 'pending'
  // Not a transaction whose receipt can be read here
  | 'unverifiable';

/**
 * What the chain itself says about the funding swap's own transaction. A
 * failure reported by the swap service alone never releases funding: the
 * source tokens may already be spent, and a retry would spend them again
 */
async function readEarnSourceTxOutcome({
  txId,
  sender,
}: {
  txId: string;
  sender: IEarnSwapAccount;
}): Promise<IEarnSourceTxOutcome> {
  const { networkId } = sender;
  if (!networkUtils.isEvmNetwork({ networkId })) return 'unverifiable';
  try {
    const read = await createEarnFundingTxReaders({
      networkId,
      address: sender.address,
    }).readTx(txId);
    return read === 'unreadable' ? 'pending' : read;
  } catch (error) {
    defaultLogger.staking.page.workflowDiagnostic(
      {
        flow: 'funding',
        step: 'readEarnSourceTxOutcome',
        reason: 'readTxFailed',
        networkId,
      },
      error,
    );
    return 'pending';
  }
}

/** Verifies the amount delivered by the funding order's own transaction. */
export async function readDeliveredSwapAmount({
  txId,
  receiver,
  token,
  sender,
}: {
  txId: string;
  receiver: IEarnSwapAccount;
  token: ISwapToken;
  sender: IEarnSwapAccount;
}) {
  const networkId = receiver.networkId;
  if (
    !canVerifyEarnSwapOutput({ payNetworkId: sender.networkId, token }) ||
    token.networkId !== networkId ||
    sender.accountId !== receiver.accountId ||
    !EVM_WORD.test(txId) ||
    !EVM_ADDRESS.test(receiver.address) ||
    sender.address.toLowerCase() !== receiver.address.toLowerCase()
  )
    return undefined;

  const hash = txId.toLowerCase();
  const recipient = receiver.address.toLowerCase();
  const contract = token.contractAddress.toLowerCase();
  const readRpc = createEarnRpcReader(networkId);
  try {
    await assertEarnSwapAccounts(sender, receiver);
    const receipt = await readEarnTxReceipt({
      readRpc,
      networkId,
      txId: hash,
      from: recipient,
    });
    if (!receipt || receipt.status !== '0x1') return undefined;

    const credit = readSingleErc20Credit({
      logs: receipt.logs,
      contract,
      recipient,
      txId: hash,
      blockHash: receipt.blockHash,
    });
    if (!credit) return undefined;

    const [block, decimals] = await Promise.all([
      readRpc('eth_getBlockByNumber', [receipt.blockNumber, false]),
      readRpc('eth_call', [
        { to: contract, data: ERC20_DECIMALS_SELECTOR },
        receipt.blockNumber,
      ]),
    ]);
    if (
      !isCanonicalReceiptBlock(block, receipt) ||
      typeof decimals !== 'string' ||
      !EVM_WORD.test(decimals) ||
      !new BigNumber(decimals.slice(2), 16).eq(token.decimals)
    )
      return undefined;

    return credit.shiftedBy(-token.decimals).toFixed();
  } catch {
    return undefined;
  }
}

/**
 * A swap that ended without an amount its own receipt proves: the user
 * finishes it (showUnquantifiedSwap) and deposits from the wallet.
 * `reportedFailed`: the swap service or the wallet's history reported it
 * failed while its receipt shows no revert, so its tokens may be spent
 */
export type IEarnUnquantifiedSwap = { reportedFailed?: true };

export async function finishUnquantifiedEarnSwap({
  scope,
  txId,
  account,
  receiver,
  expectedStatus = 'submitted',
  isCurrent,
}: {
  scope: string;
  txId: string;
  account: IEarnSwapAccount;
  receiver: IEarnSwapAccount;
  expectedStatus?: 'submitted' | 'funded';
  isCurrent?: () => boolean;
}) {
  await assertEarnSwapAccounts(account, receiver);
  if (!isCurrent || isCurrent())
    await releaseEarnFunding(scope, txId, expectedStatus);
}

export async function reconcileEarnSwapFunding({
  scope,
  fromToken,
  toToken,
  account,
  toAccount,
  onUnquantified,
}: {
  scope: string;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  account: IEarnSwapAccount;
  toAccount?: IEarnSwapAccount;
  onUnquantified?: (
    finish: () => Promise<void>,
    swap: IEarnUnquantifiedSwap,
  ) => void;
}) {
  let pending = await refreshEarnFunding(scope);
  if (
    (pending?.status === 'unknown' || pending?.status === 'submitted') &&
    !(pending.status === 'unknown' && pending.txIdConflict) &&
    !(pending.status === 'submitted' && pending.sourceTxFailed) &&
    pending.swapTxUuid &&
    pending.swapRecovery
  ) {
    await assertEarnSwapAccounts(account, toAccount ?? account);
    await backgroundApiProxy.serviceStaking.recoverEarnSwapFunding(scope);
    pending = await refreshEarnFunding(scope);
  }
  if (pending?.status !== 'submitted') return pending;
  const receiver = toAccount ?? account;
  if (
    account.networkId !== fromToken.networkId ||
    receiver.networkId !== toToken.networkId
  ) {
    throw new EarnSwapError('unsupported');
  }
  await assertEarnSwapAccounts(account, receiver);
  const matchesToken = (expected: ISwapToken, saved: ISwapToken) =>
    expected.networkId === saved.networkId &&
    Boolean(expected.isNative) === Boolean(saved.isNative) &&
    normalizeTaskAccountAddress(
      expected.networkId,
      expected.contractAddress,
    ) === normalizeTaskAccountAddress(saved.networkId, saved.contractAddress);
  // The record's snapshot is of this swap: its accounts, tokens and amount
  const isOwnRecovery = ({
    swapRecovery: recovery,
    intentAmount,
  }: IEarnFundingState) =>
    Boolean(
      recovery &&
      recovery.sender.accountId === account.accountId &&
      recovery.sender.networkId === account.networkId &&
      recovery.receiver.accountId === receiver.accountId &&
      recovery.receiver.networkId === receiver.networkId &&
      matchesToken(fromToken, recovery.sender.token) &&
      matchesToken(toToken, recovery.receiver.token) &&
      isTaskAccountAddress(
        { networkId: account.networkId, accountAddress: account.address },
        recovery.sender.address,
      ) &&
      isTaskAccountAddress(
        { networkId: receiver.networkId, accountAddress: receiver.address },
        recovery.receiver.address,
      ) &&
      intentAmount &&
      new BigNumber(intentAmount).eq(recovery.sender.amount),
    );
  const isBridge = account.networkId !== receiver.networkId;
  const recordTxId = pending.txId;
  // The hash whose receipt and history decide the record: its own, or the
  // replacement of it the chain ran
  let sourceTxId = recordTxId;
  let replacements = pending.replacements ?? [];
  if (replacements.length || pending.nonce !== undefined) {
    // History's speed-ups and cancels share the swap's nonce and the chain
    // runs at most one of them: that one decides the record (PR-30, G3.7)
    const outcome = await resolveEarnFundingTxOutcome({
      state: pending,
      ...createEarnFundingTxReaders(account),
      syncReplacements: () =>
        backgroundApiProxy.serviceStaking.syncEarnFundingReplacements(scope),
    });
    if (
      outcome.type === 'reverted' ||
      outcome.type === 'cancelled' ||
      outcome.type === 'nonceConsumed'
    ) {
      // None of them can spend the source tokens any more
      await releaseEarnFunding(scope, recordTxId);
      return getEarnFunding(scope);
    }
    const current = await refreshEarnFunding(scope);
    if (current?.status !== 'submitted' || current.txId !== recordTxId)
      return current;
    replacements = current.replacements ?? [];
    if (outcome.type === 'pending') {
      // No history is kept for a hash that may never run
      if (replacements.length) return current;
    } else {
      sourceTxId = outcome.txId;
      if (
        replacements.length &&
        !isBridge &&
        !current.sourceTxFailed &&
        isOwnRecovery(current)
      ) {
        // What the hash that ran delivered, held to the quote the record
        // kept (#328): History may hold the swap under another hash
        const received = capEarnSwapCredit({
          credit: await readDeliveredSwapAmount({
            txId: sourceTxId,
            sender: account,
            receiver,
            token: toToken,
          }),
          quoted: current.swapRecovery?.receiver.amount,
          decimals: toToken.decimals,
        });
        if (received) await settleEarnFunding(scope, sourceTxId, received);
        else
          onUnquantified?.(
            () =>
              finishUnquantifiedEarnSwap({
                scope,
                txId: recordTxId,
                account,
                receiver,
              }),
            {},
          );
        return getEarnFunding(scope);
      }
    }
  }
  let history = await backgroundApiProxy.serviceSwap.getSwapHistoryByTxId({
    txId: sourceTxId,
  });
  // History moves a replaced swap's entry along to the newest hash
  for (const { txId: replacedBy } of replacements.toReversed()) {
    if (history) break;
    history = await backgroundApiProxy.serviceSwap.getSwapHistoryByTxId({
      txId: replacedBy,
    });
  }
  if (
    (!history || pending.sourceTxFailed) &&
    pending.swapRecovery &&
    !replacements.length
  ) {
    const current = await refreshEarnFunding(scope);
    if (
      current?.status !== 'submitted' ||
      current.txId !== pending.txId ||
      current.replacements?.length ||
      !isOwnRecovery(current)
    )
      return current;
    await assertEarnSwapAccounts(account, receiver);
    const restored =
      await backgroundApiProxy.serviceSwap.restoreEarnSwapHistory({
        scope,
        txId: current.txId,
      });
    if (!restored) return current;
    history = await backgroundApiProxy.serviceSwap.getSwapHistoryByTxId({
      txId: current.txId,
    });
  }
  if (
    !history ||
    history.accountInfo.sender.accountId !== account.accountId ||
    history.accountInfo.receiver.accountId !== receiver.accountId ||
    !matchesToken(fromToken, history.baseInfo.fromToken) ||
    !matchesToken(toToken, history.baseInfo.toToken) ||
    !isTaskAccountAddress(
      { networkId: account.networkId, accountAddress: account.address },
      history.txInfo.sender,
    ) ||
    !isTaskAccountAddress(
      { networkId: receiver.networkId, accountAddress: receiver.address },
      history.txInfo.receiver,
    )
  ) {
    return getEarnFunding(scope);
  }
  const { txId } = pending;
  // The record lets go by its own hash, whichever of them ran
  const finishByUser = (swap: IEarnUnquantifiedSwap) =>
    onUnquantified?.(
      () => finishUnquantifiedEarnSwap({ scope, txId, account, receiver }),
      swap,
    );
  // What the confirm page quoted, kept with the record as it was sent; the
  // history's amount may since be the provider's own report
  const quoted =
    pending.swapRecovery?.receiver.amount ?? history.baseInfo.toAmount;
  // A proven credit continues the deposit by itself, never with more than
  // that quote (#328, #336); with no quote to hold it to, the user finishes it
  const capReceived = (received: string | undefined) =>
    capEarnSwapCredit({ credit: received, quoted, decimals: toToken.decimals });
  // A failure reported off chain lets the funding go only once the swap's
  // own receipt shows the revert, and waits while the chain can't tell. Any
  // other end is the user's to finish, as the tokens may be spent
  const settleReportedFailure = async ({ canFund }: { canFund: boolean }) => {
    const outcome = await readEarnSourceTxOutcome({
      txId: sourceTxId,
      sender: account,
    });
    if (outcome === 'pending') return;
    if (outcome === 'reverted') {
      await releaseEarnFunding(scope, txId);
      return;
    }
    // The chain shows the swap ran: a proven credit funds the deposit
    const received =
      canFund && outcome === 'executed'
        ? capReceived(
            await readDeliveredSwapAmount({
              txId: sourceTxId,
              sender: account,
              receiver,
              token: toToken,
            }),
          )
        : undefined;
    if (received) {
      await settleEarnFunding(scope, sourceTxId, received);
    } else {
      finishByUser({ reportedFailed: true });
    }
  };
  if (pending.sourceTxFailed) {
    if (
      history.sourceTxFailed &&
      [
        ESwapTxHistoryStatus.FAILED,
        ESwapTxHistoryStatus.CANCELED,
        ESwapTxHistoryStatus.EXPIRED,
        ESwapTxHistoryStatus.REFUNDED,
      ].includes(history.status)
    ) {
      // A record the wallet's history failed is never funded
      await settleReportedFailure({ canFund: false });
    }
    return getEarnFunding(scope);
  }
  const result = await backgroundApiProxy.serviceSwap.fetchTxState({
    txId: sourceTxId,
    orderId: history.swapInfo.orderId,
    provider: history.swapInfo.provider.provider,
    networkId: account.networkId,
    protocol: EProtocolOfExchange.SWAP,
    toTokenAddress: toToken.contractAddress,
    receivedAddress: receiver.address,
    ctx: history.ctx,
  });
  const settlement = getEarnSwapSettlement(result, isBridge);
  if (settlement === 'delivered') {
    const received = isBridge
      ? undefined
      : capReceived(
          await readDeliveredSwapAmount({
            txId: sourceTxId,
            sender: account,
            receiver,
            token: toToken,
          }),
        );
    if (received) {
      await settleEarnFunding(scope, sourceTxId, received);
    } else {
      finishByUser({});
    }
  } else if (settlement === 'failed') {
    await settleReportedFailure({ canFund: !isBridge });
  }
  return getEarnFunding(scope);
}

/**
 * Waits on the chain for a sent swap: what it delivered once it lands (the
 * receipt's amount, when the service has it), or a failure once its own
 * receipt shows the revert. A balance increase alone cannot identify which
 * order delivered it. Without an amount the swap is the user's to finish.
 */
export async function waitForEarnSwap({
  txId,
  prepared,
  toToken,
  account,
  toAccount,
  signal,
}: {
  txId: string;
  prepared: IEarnSwapPrepared;
  toToken: ISwapToken;
  // The account that sent it, on the pay token's network
  account: IEarnSwapAccount;
  // Where a bridge's tokens land; unset, the sending account
  toAccount?: IEarnSwapAccount;
  signal?: AbortSignal;
}): Promise<{ receivedAmount?: string } & IEarnUnquantifiedSwap> {
  if (!txId.trim()) throw new EarnSwapError('unknown');
  const isBridge = Boolean(
    toAccount && toAccount.networkId !== account.networkId,
  );
  const receiver = isBridge && toAccount ? toAccount : account;
  const deadline = Date.now() + (isBridge ? BRIDGE_WAIT_MS : SWAP_WAIT_MS);
  // A proven credit continues the deposit by itself, never with more than
  // the quote the confirm page showed (#328, #336); with no quote to hold it
  // to, the user finishes it
  const capReceived = (received: string | undefined) =>
    capEarnSwapCredit({
      credit: received,
      quoted: prepared.execution.swapInfo.receiver.amount,
      decimals: toToken.decimals,
    });
  for (;;) {
    if (signal?.aborted) {
      throw new EarnSwapError('cancelled');
    }
    try {
      const result = await backgroundApiProxy.serviceSwap.fetchTxState({
        txId,
        orderId: prepared.execution.orderId,
        provider: prepared.buildRes.result.info.provider,
        networkId: account.networkId,
        protocol: EProtocolOfExchange.SWAP,
        toTokenAddress: toToken.contractAddress,
        receivedAddress: receiver.address,
        ctx: prepared.buildRes.ctx,
      });
      // A bridge is done once its tokens are out on the other network, not
      // when its first transaction lands
      const settlement = getEarnSwapSettlement(result, isBridge);
      if (settlement === 'delivered') {
        if (signal?.aborted) throw new EarnSwapError('cancelled');
        // The destination transaction can batch payouts across orders.
        if (isBridge) return {};
        const receivedAmount = capReceived(
          await readDeliveredSwapAmount({
            txId,
            sender: account,
            receiver,
            token: toToken,
          }),
        );
        if (signal?.aborted) throw new EarnSwapError('cancelled');
        return receivedAmount ? { receivedAmount } : {};
      }
      if (settlement === 'failed') {
        const outcome = await readEarnSourceTxOutcome({
          txId,
          sender: account,
        });
        if (outcome === 'reverted') {
          throw new EarnSwapError('failed', result.stateDetail);
        }
        // While the chain can't tell, the funding waits
        if (outcome !== 'pending') {
          if (signal?.aborted) throw new EarnSwapError('cancelled');
          // The chain shows the swap ran: a proven credit funds the deposit
          const receivedAmount =
            outcome === 'executed' && !isBridge
              ? capReceived(
                  await readDeliveredSwapAmount({
                    txId,
                    sender: account,
                    receiver,
                    token: toToken,
                  }),
                )
              : undefined;
          if (signal?.aborted) throw new EarnSwapError('cancelled');
          // Any other end is the user's to finish, as the tokens may be spent
          return receivedAmount ? { receivedAmount } : { reportedFailed: true };
        }
      }
    } catch (error) {
      if (error instanceof EarnSwapError) {
        throw error;
      }
    }
    if (Date.now() > deadline) {
      throw new EarnSwapError('unknown');
    }
    await waitPoll(signal);
  }
}

// The token's balance on chain now, when it can be read
export async function readEarnSwapBalance({
  token,
  account,
}: {
  token: ISwapToken;
  account: IEarnSwapAccount;
}): Promise<string | undefined> {
  const result = await checkSwapLatestBalanceSufficient({
    token,
    amount: '0',
    accountId: account.accountId,
    accountAddress: account.address,
  }).catch(() => undefined);
  return result?.balance;
}

const BALANCE_TRIES = 10;

/**
 * The deposit token's balance on chain once it covers `atLeast`: the wallet's
 * own balance can trail the receipt by a few seconds. After a while the last
 * balance read is what there is
 */
export async function waitForEarnSwapBalance({
  token,
  atLeast,
  account,
  signal,
}: {
  token: ISwapToken;
  atLeast: string;
  account: IEarnSwapAccount;
  signal?: AbortSignal;
}): Promise<string | undefined> {
  let balance: string | undefined;
  for (let i = 0; i < BALANCE_TRIES; i += 1) {
    if (signal?.aborted) {
      break;
    }
    const result = await checkSwapLatestBalanceSufficient({
      token,
      amount: atLeast,
      accountId: account.accountId,
      accountAddress: account.address,
    }).catch(() => undefined);
    if (result?.balance !== undefined) {
      balance = result.balance;
      if (result.isSufficient) {
        return balance;
      }
    }
    await waitPoll(signal);
  }
  return balance;
}
