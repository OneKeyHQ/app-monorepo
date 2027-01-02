import BigNumber from 'bignumber.js';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { useSignatureConfirm } from '@onekeyhq/kit/src/hooks/useSignatureConfirm';
import { buildSwapQuoteProviderKey } from '@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress';
import { buildMarketExecutionPayload } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/SwapPanel/hooks/marketBuildExecutionUtils';
import { checkSwapLatestBalanceSufficient } from '@onekeyhq/kit/src/views/Swap/utils/swapBalanceUtils';
import { buildCustomSlippageQuoteResultCtx } from '@onekeyhq/kit/src/views/Swap/utils/swapReviewState';
import type {
  IUSDaiSwapRequest,
  IVerifiedUSDaiSwap,
} from '@onekeyhq/kit-bg/src/services/ServiceSwap/usdAiSwap';
import type { IApproveInfo } from '@onekeyhq/kit-bg/src/vaults/types';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { BeforeSendAbortError } from '@onekeyhq/shared/src/errors/BeforeSendAbortError';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { isReceiptFinalized } from '@onekeyhq/shared/src/utils/earnSwapRecovery';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import { sortSwapQuotes } from '@onekeyhq/shared/src/utils/swapQuoteSortUtils';
import tokenRebaseUtils from '@onekeyhq/shared/src/utils/tokenRebaseUtils';
import {
  USD_AI_SWAP_MAX_SLIPPAGE_PERCENT,
  getUSDaiSwapSlippage,
  isUSDaiSwapQuoteExpiredError,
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
import type {
  IBroadcastAcceptedFact,
  ISendTxOnSuccessData,
} from '@onekeyhq/shared/types/tx';

import { resolveEarnFundingTxOutcome } from '../../tasks/earnFundingTxOutcome';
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
  canVerifyEarnBridgeAmounts,
  canVerifyEarnStandaloneSwapOutput,
  canVerifyEarnSwapOutput,
  capEarnSwapCredit,
  checkEarnVaultQuote,
  getEarnSwapSlippage,
  getEarnSwapSpender,
  getEarnUnsupportedOrderKind,
  isEarnBridge,
  isOmittedEarnQuoteMinToAmount,
  isUsableEarnSwapQuote,
  matchesEarnQuoteDiagnostic,
  matchesEarnQuoteRequest,
  readEarnSwapQuoteLimit,
} from './earnRouter.utils';
import { getEarnSwapSettlement } from './earnSwapSettlement';

import type { reserveEarnFunding } from './earnFundingRegistry';
import type {
  IEarnSwapLimitIssue,
  IEarnSwapQuoteIssue,
  IEarnVaultQuoteLimits,
} from './earnRouter.utils';
import type {
  IEarnSwapFallbackConfirmRequest,
  IEarnSwapReviewDialogOptions,
} from './EarnSwapReviewDialog';
import type { IntlShape } from 'react-intl';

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

  quoteIssue?: IEarnSwapQuoteIssue;

  constructor(
    reason: IEarnSwapReason,
    message?: string,
    quoteIssue?: IEarnSwapQuoteIssue,
  ) {
    super(message ?? reason);
    this.reason = reason;
    this.quoteIssue = quoteIssue;
  }
}

export type IEarnSwapAccount = {
  accountId: string;
  networkId: string;
  address: string;
};

const QUOTE_TIMEOUT_MS = 15_000;
const PREPARATION_VALIDITY_MS = 60_000;

export function readEarnProviderMinimum({
  intl,
  message,
  fromToken,
  amount,
  quoteLimit,
  allowEqualMin = true,
}: {
  intl: IntlShape;
  message: unknown;
  fromToken: ISwapToken;
  amount: string;
  quoteLimit?: unknown;
  allowEqualMin?: boolean;
}): IEarnSwapLimitIssue | 'invalid' | undefined {
  if (
    typeof message !== 'string' ||
    message.length > 256 ||
    !fromToken.symbol ||
    !tokenRebaseUtils.equalBalanceMultipliers(fromToken.balanceMultiplier, '1')
  ) {
    return undefined;
  }
  const marker = '__earn_min_amount__';
  const template = intl.formatMessage(
    { id: ETranslations.provider_min_amount_required },
    { amount: marker, token: fromToken.symbol },
  );
  const parts = template.split(marker);
  if (parts.length !== 2) return undefined;
  const [prefix, suffix] = parts;
  if (
    !message.startsWith(prefix) ||
    !message.endsWith(suffix) ||
    message.length <= prefix.length + suffix.length
  ) {
    return undefined;
  }
  const value = message.slice(prefix.length, message.length - suffix.length);
  const parsedMin = /^\d+(?:\.\d+)?$/.test(value)
    ? new BigNumber(value)
    : undefined;
  if (!parsedMin || !parsedMin.isFinite() || !parsedMin.gt(0)) {
    return undefined;
  }
  const bounds =
    quoteLimit && typeof quoteLimit === 'object' && !Array.isArray(quoteLimit)
      ? quoteLimit
      : undefined;
  const rawMax = bounds && 'max' in bounds ? bounds.max : undefined;
  const rawMin = bounds && 'min' in bounds ? bounds.min : undefined;
  if (typeof fromToken.decimals !== 'number') {
    return rawMax === undefined ? undefined : 'invalid';
  }
  // A translated minimum can omit trailing zeroes. For an equal rejection,
  // use the more precise declaration to determine the next allowed amount.
  const useStructuredStep =
    allowEqualMin &&
    parsedMin.eq(amount) &&
    typeof rawMin === 'string' &&
    parsedMin.eq(rawMin) &&
    (rawMin.trim().split('.')[1]?.length ?? 0) >
      (value.split('.')[1]?.length ?? 0);
  const result = readEarnSwapQuoteLimit({
    limit: useStructuredStep ? bounds : { min: value, max: rawMax },
    amount,
    decimals: fromToken.decimals,
    source: useStructuredStep ? 'structured' : 'providerText',
    allowEqualMin,
  });
  if (!result) return undefined;
  if (result === 'invalid') return 'invalid';
  return result.side === 'min' ? result : undefined;
}

export function selectEarnSwapQuoteIssue(
  issues: Iterable<IEarnSwapQuoteIssue>,
  amount: string,
): IEarnSwapQuoteIssue | undefined {
  const input = new BigNumber(amount);
  let wrap: IEarnSwapQuoteIssue | undefined;
  let selected: IEarnSwapLimitIssue | undefined;
  let selectedDistance: BigNumber | undefined;

  for (const issue of issues) {
    if (issue.kind === 'signedOrderUnsupported') {
      return issue;
    }
    if (issue.kind === 'wrapUnsupported') {
      wrap = issue;
    } else {
      const distance = new BigNumber(issue.value).minus(input).abs();
      const preferMin = selected?.side === 'max' && issue.side === 'min';
      const preferStructured =
        selected?.side === issue.side &&
        selected.source === 'providerText' &&
        issue.source === 'structured';
      if (
        !selectedDistance ||
        distance.lt(selectedDistance) ||
        (distance.eq(selectedDistance) && (preferMin || preferStructured))
      ) {
        selected = issue;
        selectedDistance = distance;
      }
    }
  }
  return wrap ?? selected;
}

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
  depositQuoteIntl,
  acceptQuote,
  transferLimits,
  source = ESwapQuoteSource.EARN,
  usdAiRoute,
  standalone = false,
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
  depositQuoteIntl?: IntlShape;
  acceptQuote?: (quote: IFetchQuoteResult) => boolean;
  transferLimits?: IEarnVaultQuoteLimits;
  source?: ESwapQuoteSource;
  usdAiRoute?: IUSDaiSwapRequest['route'];
  // True when the swap settles as its own order through Swap history and
  // balance arrival (12-10), rather than chaining directly from an EVM receipt
  standalone?: boolean;
}): Promise<IFetchQuoteResult> {
  const isBridge = isEarnBridge({ fromToken, toToken });
  // A combined same-network swap funds the next step only with an output its
  // receipt can prove; a standalone two-step swap checks balance arrival
  const canVerifySameNetworkOutput = standalone
    ? !tokenRebaseUtils.isScalingBalanceMultiplier(
        fromToken.balanceMultiplier,
      ) &&
      canVerifyEarnStandaloneSwapOutput({
        payNetworkId: fromToken.networkId,
        token: toToken,
      })
    : canVerifyEarnSwapOutput({
        payNetworkId: fromToken.networkId,
        token: toToken,
      });
  if (
    isBridge
      ? !canVerifyEarnBridgeAmounts(fromToken, toToken)
      : !canVerifySameNetworkOutput
  ) {
    return Promise.reject(new EarnSwapError('unsupported'));
  }
  const receiver = isBridge ? toAccount : account;
  const quoteRequestId = `earn-swap-${generateUUID()}`;
  return new Promise((resolve, reject) => {
    const quotes = new Map<string, IFetchQuoteResult>();
    const quoteIssues = new Map<string, IEarnSwapQuoteIssue>();
    let isDone = false;
    let best: IFetchQuoteResult | undefined;
    let quoteHadError = false;
    let receivedQuoteResults = false;
    const finishRef: { current: (error?: Error) => void } = {
      current: () => undefined,
    };
    const finishQuoteResults = (end: 'done' | 'close' | 'empty') => {
      if (best) {
        finishRef.current();
        return;
      }
      if (!distinguishQuoteErrors) {
        finishRef.current();
        return;
      }
      if (end === 'close') {
        finishRef.current(new EarnSwapError('unknown'));
        return;
      }
      const issue = selectEarnSwapQuoteIssue(quoteIssues.values(), amount);
      if (issue) {
        finishRef.current(new EarnSwapError('unsupported', undefined, issue));
        return;
      }
      if (quoteHadError || (end === 'done' && !receivedQuoteResults)) {
        finishRef.current(new EarnSwapError('unknown'));
        return;
      }
      finishRef.current();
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
        const end = event.type;
        // The last quotes can trail the done event by a tick
        void Promise.resolve().then(() => {
          finishQuoteResults(end);
        });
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
          finishQuoteResults('empty');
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
            if (quote?.errorMessage) quoteHadError = true;
            if (!quote?.info?.provider) return;
            const routeKey = buildSwapQuoteProviderKey(quote);
            // A provider can return several named routes in one stream.
            const key = transferLimits ? routeKey : quote.info.provider;
            const request = { quote, fromToken, toToken, amount };
            if (
              isUsableEarnSwapQuote(request) &&
              (acceptQuote?.(quote) ?? true)
            ) {
              quotes.set(key, quote);
              quoteIssues.delete(routeKey);
              return;
            }
            const stored = quotes.get(key);
            const evictSupersededRoute = () => {
              if (stored && buildSwapQuoteProviderKey(stored) === routeKey) {
                quotes.delete(key);
              }
            };
            if (transferLimits && stored && matchesEarnQuoteRequest(request)) {
              // A withdrawal of this route supersedes its last usable quote.
              quotes.delete(key);
            }
            if (!matchesEarnQuoteDiagnostic(request)) {
              return;
            }
            const toAmount = new BigNumber(quote.toAmount ?? '');
            const isLimitOnlyRejection =
              !quote.errorMessage && (!toAmount.isFinite() || !toAmount.gt(0));
            let limit: ReturnType<typeof readEarnSwapQuoteLimit>;
            if (typeof fromToken.decimals === 'number') {
              limit = readEarnSwapQuoteLimit({
                limit: quote.limit,
                amount,
                decimals: fromToken.decimals,
                allowEqualMin: isLimitOnlyRejection,
              });
            } else if (quote.limit !== undefined) {
              limit = 'invalid';
            }
            if (limit === 'invalid') {
              evictSupersededRoute();
              if (depositQuoteIntl) {
                quoteIssues.delete(routeKey);
                quoteHadError = true;
              }
              return;
            }
            let minimum: IEarnSwapLimitIssue | undefined;
            if (depositQuoteIntl && quote.errorMessage) {
              const rawMinimum = readEarnProviderMinimum({
                intl: depositQuoteIntl,
                message: quote.errorMessage,
                fromToken,
                amount,
                quoteLimit: quote.limit,
                allowEqualMin: !limit,
              });
              if (rawMinimum === 'invalid') {
                evictSupersededRoute();
                quoteIssues.delete(routeKey);
                quoteHadError = true;
                return;
              }
              minimum = rawMinimum;
            }
            let resolvedLimit = limit ?? minimum;
            if (limit && minimum) {
              resolvedLimit =
                limit.side === 'max' ||
                new BigNumber(limit.value).gte(minimum.value)
                  ? limit
                  : minimum;
            }
            if (resolvedLimit) {
              evictSupersededRoute();
              if (depositQuoteIntl) {
                quoteIssues.set(routeKey, resolvedLimit);
              }
              return;
            }
            if (!depositQuoteIntl) {
              return;
            }
            quoteIssues.delete(routeKey);
            if (
              quote.errorMessage ||
              !matchesEarnQuoteRequest(request) ||
              !toAmount.isFinite() ||
              !toAmount.gt(0)
            ) {
              return;
            }
            const kind = getEarnUnsupportedOrderKind(quote);
            if (kind) {
              quoteIssues.set(routeKey, { kind });
            }
          });
          const candidates = [...quotes.values()];
          // Rank the latest quote per route. If none qualify, keep the
          // original estimate so the vault can explain why payment is blocked.
          const eligible = transferLimits
            ? candidates.filter(
                (item) => !checkEarnVaultQuote(item, transferLimits).error,
              )
            : candidates;
          const [top] = sortSwapQuotes(
            eligible.length ? eligible : candidates,
            {
              fromTokenAmount: amount,
            },
          );
          if (top !== best) {
            best = top;
            if (top) onBest?.(top);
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
        source,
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

// Both standalone and combined payments must still belong to this form
// after the asynchronous account reads, including on a confirmation retry.
function createEarnSwapSendGuard(
  getPrepared: () => IEarnSwapPrepared,
  isCurrent: () => boolean,
  onAbort: (error: unknown) => void,
) {
  const closeWith = (error: unknown) =>
    new BeforeSendAbortError(
      error instanceof Error ? error.message : 'Earn swap closed',
      () => {
        onAbort(error);
        return true;
      },
    );
  const assertSendable = async () => {
    try {
      const current = getPrepared();
      if (!isCurrent()) throw new EarnSwapError('cancelled');
      await assertEarnSwapAccounts(current.payer, current.receiver);
      if (!isCurrent()) throw new EarnSwapError('cancelled');
      if (Date.now() >= current.validUntil) throw new EarnSwapError('expired');
    } catch (error) {
      throw closeWith(error);
    }
  };
  return { closeWith, assertSendable };
}

/**
 * The wallet's confirmation of a prepared swap. A failed attempt leaves the
 * page open, as any send's does: the user tries again there or closes it, and
 * only then does this settle. A hardware or external wallet confirms an
 * approval on a page of its own first, so each callback can run once per
 * transaction.
 */
export function confirmEarnSwap({
  prepared: initialPrepared,
  reservation,
  fundingKey,
  isCurrent,
  isSendCurrent,
  signal,
  navigateToConfirm,
  onAccepted,
  onConfirmationEnd,
  swapRecovery: initialSwapRecovery,
  reviewDialog,
  onPreparedChange,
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
  onConfirmationEnd?: () => void;
  onAccepted: (txId: string, sent?: ISendTxOnSuccessData) => Promise<void>;
  swapRecovery?: IEarnSwapRecovery;
  reviewDialog?: IEarnSwapReviewDialogOptions;
  onPreparedChange?: (nextPrepared: IEarnSwapPrepared) => void;
}) {
  return new Promise<ISendTxOnSuccessData | undefined>((resolve, reject) => {
    let activePrepared = initialPrepared;
    let activeSwapRecovery = initialSwapRecovery;
    let settled = false;
    // The swap's own send is under way
    let sendObserved = false;
    // A send of the swap ended without a result, on this page's last attempt
    // or an earlier one
    let uncertain = false;
    let claim: Promise<void> | undefined;
    let cancellation: Promise<void> | undefined;
    let accepted: { txId: string; saved: Promise<void> } | undefined;
    let acceptedSent: ISendTxOnSuccessData | undefined;
    let swapTxId: string | undefined;
    // The page is closing: nothing more is sent from it
    let ending = false;
    const canTrack = () =>
      !settled && !ending && !signal.aborted && isCurrent();
    const canConfirm = () => canTrack() && (isSendCurrent?.() ?? true);
    const finish = (sent?: ISendTxOnSuccessData) => {
      if (settled) return;
      settled = true;
      onConfirmationEnd?.();
      signal.removeEventListener('abort', abort);
      resolve(sent);
    };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      onConfirmationEnd?.();
      signal.removeEventListener('abort', abort);
      reject(error);
    };
    const startClaim = () => {
      claim ??= reservation.markUnknown(activeSwapRecovery, swapTxId);
      return claim;
    };
    // Nothing was sent: the claim goes, and the form is free at once
    const release = () => {
      if (accepted) return accepted.saved;
      cancellation ??= (async () => {
        try {
          await claim;
        } finally {
          await reservation.release();
        }
      })();
      return cancellation;
    };
    // A send may be out with no result: this window lets go of it. The stored
    // claim stays, and a hash that still arrives, or is found for it later,
    // updates that same claim without opening the scope to another order
    const letGo = async () => {
      if (!claim) return release();
      try {
        await claim;
      } catch {
        return release();
      }
      reservation.abandon();
    };
    const sameSwapTxId = (first: string, second: string) =>
      networkUtils.isEvmNetwork({ networkId: activePrepared.payer.networkId })
        ? first.toLowerCase() === second.toLowerCase()
        : first === second;
    const accept = (txId: string, sent?: ISendTxOnSuccessData) => {
      if (cancellation) return Promise.reject(new EarnSwapError('cancelled'));
      if (accepted) {
        // A second hash for the same send is kept beside the first
        if (!sameSwapTxId(accepted.txId, txId))
          void accepted.saved
            .then(() => reservation.markSubmitted(txId))
            .catch(() => undefined);
        return accepted.saved;
      }
      sendObserved = true;
      if (sent) {
        acceptedSent = sent;
      }
      const saved = (async () => {
        await startClaim();
        const nonce = getEarnFundingNonce(activePrepared.payer, sent);
        await (nonce === undefined
          ? reservation.markSubmitted(txId)
          : reservation.markSubmitted(txId, { nonce }));
        const pending = getEarnFunding(fundingKey);
        const isOnRecord =
          pending?.status === 'submitted' &&
          [
            pending.txId,
            ...(pending.replacements ?? []).map((item) => item.txId),
          ].some((id) => sameSwapTxId(id, txId));
        if (!isOnRecord) throw new EarnSwapError('unknown');
        await onAccepted(txId, sent);
      })();
      accepted = { txId, saved };
      return saved;
    };
    const end = (settle: () => void) => {
      if (settled || ending) return;
      ending = true;
      void (sendObserved || uncertain ? letGo() : release()).then(settle, fail);
    };
    const cancel = () => end(() => finish());
    function abort() {
      cancel();
    }
    const failSafely = (error: unknown) => end(() => fail(error));
    const { closeWith, assertSendable } = createEarnSwapSendGuard(
      () => activePrepared,
      canConfirm,
      failSafely,
    );
    if (!canConfirm()) {
      cancel();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    const handleLateBroadcastAccepted = async (
      fact: IBroadcastAcceptedFact,
    ) => {
      if (
        fact.accountId !== activePrepared.payer.accountId ||
        fact.networkId !== activePrepared.payer.networkId ||
        !fact.txid.trim() ||
        // An approval's hash is not the swap's
        !(
          (swapTxId && fact.uuid === swapTxId) ||
          (!activeSwapRecovery &&
            !swapTxId &&
            activePrepared.approvesInfo.length === 0)
        )
      )
        return;
      uncertain = true;
      await accept(fact.txid).then(() => finish(), fail);
    };
    const launchTxConfirm = (fallback?: IEarnSwapFallbackConfirmRequest) => {
      const approvesInfo =
        fallback && 'approvesInfo' in fallback
          ? fallback.approvesInfo
          : activePrepared.approvesInfo;
      const lockFeeEditor = Boolean(
        fallback?.feeInfo || fallback?.feeInfos?.length,
      );
      void navigateToConfirm({
        isInternalSwap: true,
        preserveBatchTxIds: true,
        encodedTx: activePrepared.execution.encodedTx,
        transfersInfo: activePrepared.execution.transferInfo
          ? [activePrepared.execution.transferInfo]
          : undefined,
        approvesInfo: approvesInfo?.length ? approvesInfo : undefined,
        swapInfo: activePrepared.execution.swapInfo,
        feeInfo: fallback?.feeInfo,
        feeInfos: fallback?.feeInfos,
        useFeeInTx: lockFeeEditor ? true : undefined,
        feeInfoEditable: lockFeeEditor ? false : undefined,
        isNavigationCurrent: canConfirm,
        reviewQuoteValidUntil: activePrepared.validUntil,
        onBeforePreActions: assertSendable,
        onBeforeSend: async (params) => {
          await assertSendable();
          const txs = params?.unsignedTxs ?? [];
          const swapTx = txs.at(-1);
          // An approval confirmed by itself: only the swap's own send is claimed
          const deskTransfer =
            activePrepared.execution.transferInfo && txs.length === 1;
          if (
            !swapTx ||
            swapTx.approveInfo ||
            (!swapTx.swapInfo && !deskTransfer)
          ) {
            if (
              activePrepared.verifiedUSDaiSwap ||
              (activeSwapRecovery && !txs.every((tx) => tx.approveInfo))
            )
              throw closeWith(new EarnSwapError('unsupported'));
            return;
          }
          const uuids = txs.map((tx) => tx.uuid);
          const uuid =
            swapTx.uuid?.trim() &&
            uuids.every(Boolean) &&
            new Set(uuids).size === uuids.length
              ? swapTx.uuid
              : undefined;
          try {
            if (activeSwapRecovery && (!uuid || (claim && uuid !== swapTxId)))
              throw new EarnSwapError('unknown');
            swapTxId = uuid;
            if (activePrepared.verifiedUSDaiSwap) {
              await backgroundApiProxy.serviceSwap.assertUSDaiSwapBatch({
                verified: activePrepared.verifiedUSDaiSwap,
                approvalCount: activePrepared.approvesInfo.length,
                unsignedTxs: txs,
              });
              await assertSendable();
            }
            await startClaim();
          } catch (error) {
            if (error instanceof BeforeSendAbortError) throw error;
            throw closeWith(error);
          }
          await assertSendable();
          sendObserved = true;
        },
        onSuccess: (data) => {
          const swaps = data.filter(
            (item) =>
              !item.approveInfo &&
              item.signedTx.txid &&
              (item.signedTx.swapInfo ||
                activePrepared.approvesInfo.length === 0),
          );
          if (swaps.length === 1) {
            const [sent] = swaps;
            void accept(sent.signedTx.txid, sent).then(
              () => finish(sent),
              fail,
            );
          } else {
            uncertain = true;
            void letGo().then(() => finish(), fail);
          }
        },
        onLateBroadcastAccepted: handleLateBroadcastAccepted,
        onFail: failSafely,
        // The page stays open after a failed send and owns the retry. A send
        // that may be out is let go only when the page closes
        onConfirmationFail: () => {
          // An approval that failed on a page of its own sent no swap
          if (accepted || !sendObserved) return;
          sendObserved = false;
          uncertain = true;
        },
        onSafePreSendFail: () => {
          if (accepted) return;
          sendObserved = false;
        },
        onCancel: () => {
          if (!accepted) cancel();
        },
      })
        .then(() => {
          if (!canTrack() || (!sendObserved && !uncertain && !canConfirm()))
            cancel();
        })
        .catch(failSafely);
    };

    if (reviewDialog && !activePrepared.verifiedUSDaiSwap) {
      void import('./EarnSwapReviewDialog')
        .then(async ({ openEarnSwapReviewConfirm }) => {
          if (!canConfirm()) {
            cancel();
            return;
          }
          await openEarnSwapReviewConfirm({
            prepared: activePrepared,
            options: reviewDialog,
            signal,
            canOpen: canConfirm,
            assertSendable,
            onPreparedUpdated: (nextPrepared, nextSwapRecovery) => {
              activePrepared = nextPrepared;
              if (nextSwapRecovery) {
                activeSwapRecovery = nextSwapRecovery;
              }
              onPreparedChange?.(nextPrepared);
            },
            onBeforeSwapSend: async (uuid) => {
              const normalizedUuid = uuid?.trim() ? uuid : undefined;
              if (
                activeSwapRecovery &&
                (!normalizedUuid || (claim && normalizedUuid !== swapTxId))
              ) {
                throw closeWith(new EarnSwapError('unknown'));
              }
              swapTxId = normalizedUuid;
              await startClaim();
              await assertSendable();
              sendObserved = true;
            },
            onSwapSent: async (txId, sent) => {
              await accept(txId, sent);
            },
            onLateBroadcastAccepted: handleLateBroadcastAccepted,
            onUncertainSwapSend: () => {
              if (accepted) return;
              sendObserved = false;
              uncertain = true;
            },
            onSafePreSendFail: () => {
              if (accepted) return;
              sendObserved = false;
            },
            onFallbackToTxConfirm: async (fallbackRequest) => {
              launchTxConfirm(fallbackRequest);
            },
            onDialogClosed: () => {
              if (accepted) {
                void accepted.saved.then(() => finish(acceptedSent), fail);
                return;
              }
              cancel();
            },
          });
        })
        .catch(failSafely);
      return;
    }

    launchTxConfirm();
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
  allowsDeskOrder = false,
  source = ESwapQuoteSource.EARN,
  usdAiRoute,
  slippageOverride,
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
  // An order paid by a transfer to the provider's desk settles elsewhere,
  // later, with nothing its own transaction can prove: never for a deposit
  // that goes on by itself. A whole payment followed through Swap's history,
  // then deposited on the user's own press, takes one as Swap's page does
  // (12-11)
  allowsDeskOrder?: boolean;
  slippageOverride?: number;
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
    : (slippageOverride ?? getEarnSwapSlippage(quote));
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
    quoteResultCtx:
      slippageOverride !== undefined && !usdAiRoute
        ? buildCustomSlippageQuoteResultCtx(quote.quoteResultCtx)
        : quote.quoteResultCtx,
    source,
    protocol: EProtocolOfExchange.SWAP,
    kind: ESwapQuoteKind.SELL,
    tradeSource: ESwapTradeSource.SWAP_BRIDGE,
  });
  if (!response) {
    throw new EarnSwapError('noRoute');
  }
  // Confirmation prefers the build's slippage over the requested value.
  let buildRes = response;
  if (usdAiRoute) {
    buildRes = {
      ...response,
      result: {
        ...response.result,
        slippage: getUSDaiSwapSlippage(quote, response.result.slippage),
      },
    };
  } else if (
    slippageOverride === undefined &&
    isOmittedEarnQuoteMinToAmount(response.result.minToAmount) &&
    !isOmittedEarnQuoteMinToAmount(quote.minToAmount) &&
    typeof quote.minToAmount === 'string' &&
    new BigNumber(quote.minToAmount).lte(response.result.toAmount ?? '')
  ) {
    // Preserve the quoted guarantee when build-tx omits minToAmount, matching
    // Swap's mergeMarketBuildResultWithQuote behavior.
    buildRes = {
      ...response,
      result: {
        ...response.result,
        minToAmount: quote.minToAmount,
      },
    };
  }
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
  const isDeskOrder = Boolean(
    buildRes.swftOrder || buildRes.changellyOrder || buildRes.thorSwapCallData,
  );
  if (isDeskOrder && (!allowsDeskOrder || usdAiRoute)) {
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
  // One transaction of the swap's own, or a desk order's one transfer
  const isSendable = isDeskOrder
    ? Boolean(execution.transferInfo) && !execution.encodedTx
    : Boolean(execution.encodedTx) && !execution.transferInfo;
  if (execution.skipSendTransAction || !isSendable) {
    throw new EarnSwapError('unsupported');
  }
  if (isDeskOrder) {
    // The vault signs transferInfo, while the review shows the swap sender.
    const { decimals, networkId, contractAddress } = fromToken;
    const payment = execution.transferInfo;
    const token = payment?.tokenInfo;
    const isNative = Boolean(fromToken.isNative);
    const address = token?.address;
    const nativeAlias =
      isNative &&
      networkUtils.isEvmNetwork({ networkId }) &&
      typeof address === 'string' &&
      (address === '' || /^0xe{40}$/i.test(address));
    const transfer = payment?.amount;
    const units = new BigNumber(amount).shiftedBy(decimals);
    if (
      !payment ||
      !token ||
      typeof address !== 'string' ||
      token.networkId !== networkId ||
      token.isNative !== isNative ||
      token.decimals !== decimals ||
      (!nativeAlias &&
        normalizeTaskAccountAddress(networkId, address) !==
          normalizeTaskAccountAddress(networkId, contractAddress)) ||
      !transfer ||
      !units.isFinite() ||
      !units.isInteger() ||
      !units.gt(0) ||
      ![
        transfer,
        buildRes.result.fromAmount,
        execution.swapInfo.sender.amount,
      ].every(
        (value) => value && new BigNumber(value).shiftedBy(decimals).eq(units),
      )
    )
      throw new EarnSwapError('unsupported');
    payment.tokenInfo = {
      ...fromToken,
      address: contractAddress,
      name: fromToken.name ?? fromToken.symbol,
      isNative,
    };
  }
  const verifiedUSDaiSwap = usdAiRoute
    ? await backgroundApiProxy.serviceSwap
        .verifyUSDaiSwap({
          route: usdAiRoute,
          accountId: account.accountId,
          networkId: account.networkId,
          owner: account.address,
          amount,
          quote,
          build: response.result,
          encodedTx: execution.encodedTx,
        })
        .catch((error: unknown) => {
          if (isUSDaiSwapQuoteExpiredError(error)) {
            throw new EarnSwapError('expired');
          }
          throw error;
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
  // A transfer to the desk spends the token itself: nothing to approve
  const approvesInfo = isDeskOrder
    ? []
    : await prepareEarnSwapApprovals({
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

/**
 * What the transaction added to the recipient's balance of the token: every
 * transfer to it, less any from it. A route split across pools pays in
 * several transfers.
 */
function readErc20Credit({
  logs,
  contract,
  recipient,
  txId,
  blockHash,
  singleTransfer,
}: {
  logs: unknown[];
  contract: string;
  recipient: string;
  txId: string;
  blockHash: string;
  singleTransfer: boolean;
}) {
  const recipientTopic = `0x${recipient.slice(2).padStart(64, '0')}`;
  const indexedAddress = /^0x0{24}[0-9a-f]{40}$/i;
  let credit = new BigNumber(0);
  let received = false;
  for (const log of logs) {
    if (
      isRpcRecord(log) &&
      typeof log.address === 'string' &&
      log.address.toLowerCase() === contract &&
      Array.isArray(log.topics)
    ) {
      const [signature, from, to]: unknown[] = log.topics;
      if (
        typeof signature === 'string' &&
        signature.toLowerCase() === ERC20_TRANSFER_TOPIC
      ) {
        // A transfer the node reports for another transaction or block, one
        // a reorg removed, or one that cannot be read, leaves the amount
        // unproven
        if (
          log.removed === true ||
          log.topics.length !== 3 ||
          typeof log.transactionHash !== 'string' ||
          log.transactionHash.toLowerCase() !== txId ||
          typeof log.blockHash !== 'string' ||
          log.blockHash.toLowerCase() !== blockHash ||
          typeof from !== 'string' ||
          !indexedAddress.test(from) ||
          typeof to !== 'string' ||
          !indexedAddress.test(to) ||
          typeof log.data !== 'string' ||
          !EVM_WORD.test(log.data)
        )
          return undefined;
        const value = new BigNumber(log.data.slice(2), 16);
        const isIn = to.toLowerCase() === recipientTopic;
        const isOut = from.toLowerCase() === recipientTopic;
        if (singleTransfer && (isOut || (isIn && received))) return undefined;
        if (isIn && !isOut) {
          received = true;
          credit = credit.plus(value);
        } else if (isOut && !isIn) credit = credit.minus(value);
      }
    }
  }
  return credit;
}

type IEarnSourceTxOutcome =
  // Its receipt shows a revert: the source tokens were not spent
  | 'reverted'
  // Its receipt shows it ran
  | 'executed'
  // No receipt yet, or the node could not be read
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

/**
 * What the funding order's own transaction shows on chain: the credit it
 * brought the receiver, a revert, or a run that brought the receiver nothing
 */
export type IEarnSwapCreditEvidence =
  | { type: 'credit'; amount: string }
  | { type: 'reverted' }
  | { type: 'noCredit' };

/**
 * Reads what the funding order's own transaction delivered. Undefined where
 * the chain can't tell here: no receipt yet, a node that can't be read, or a
 * swap whose output this check can't follow.
 */
export async function readEarnSwapCredit({
  txId,
  receiver,
  token,
  sender,
  singleTransfer = false,
}: {
  singleTransfer?: boolean;
  txId: string;
  receiver: IEarnSwapAccount;
  token: ISwapToken;
  sender: IEarnSwapAccount;
}): Promise<IEarnSwapCreditEvidence | undefined> {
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
    if (!receipt || (receipt.status !== '0x0' && receipt.status !== '0x1'))
      return undefined;
    const ran = receipt.status === '0x1';
    const credit = ran
      ? readErc20Credit({
          singleTransfer,
          logs: receipt.logs,
          contract,
          recipient,
          txId: hash,
          blockHash: receipt.blockHash,
        })
      : undefined;
    if (ran && !credit) return undefined;

    const positive = ran && credit?.gt(0);
    if (!positive) {
      // A negative result may unlock another spend. Read the finalized
      // head before checking that the receipt is still canonical.
      const finalized = await readRpc('eth_getBlockByNumber', [
        'finalized',
        false,
      ]);
      if (!isReceiptFinalized(receipt, finalized)) return undefined;
    }
    const [block, decimals] = await Promise.all([
      readRpc('eth_getBlockByNumber', [receipt.blockNumber, false]),
      positive
        ? readRpc('eth_call', [
            { to: contract, data: ERC20_DECIMALS_SELECTOR },
            receipt.blockNumber,
          ])
        : undefined,
    ]);
    if (!isCanonicalReceiptBlock(block, receipt)) return undefined;
    if (!ran) return { type: 'reverted' };
    if (!credit?.gt(0)) return { type: 'noCredit' };
    if (
      typeof decimals !== 'string' ||
      !EVM_WORD.test(decimals) ||
      !new BigNumber(decimals.slice(2), 16).eq(token.decimals)
    )
      return undefined;

    return {
      type: 'credit',
      amount: credit.shiftedBy(-token.decimals).toFixed(),
    };
  } catch {
    return undefined;
  }
}

const provenCredit = (evidence?: IEarnSwapCreditEvidence) =>
  evidence?.type === 'credit' ? evidence.amount : undefined;

// USD.AI requires one unambiguous inbound transfer, without any outflows.
export async function readDeliveredSwapAmount(
  params: Parameters<typeof readEarnSwapCredit>[0],
) {
  return provenCredit(
    await readEarnSwapCredit({ ...params, singleTransfer: true }),
  );
}

// Live polling and recovery must agree about when a delivered order can
// advance. No receipt means pending, even when the provider reports success.
async function readFundingDelivery({
  txId,
  sender,
  receiver,
  token,
  quoted,
}: Parameters<typeof readEarnSwapCredit>[0] & { quoted?: string }) {
  const evidence = await readEarnSwapCredit({ txId, sender, receiver, token });
  if (
    !evidence &&
    canVerifyEarnSwapOutput({ payNetworkId: sender.networkId, token })
  )
    return undefined;
  if (evidence?.type === 'reverted') return { type: 'reverted' } as const;
  if (evidence?.type === 'noCredit') return { type: 'unquantified' } as const;
  const amount = capEarnSwapCredit({
    credit: provenCredit(evidence),
    quoted,
    decimals: token.decimals,
  });
  if (amount) return { type: 'credit', amount } as const;
  // Legacy routes and amounts below one base unit cannot fund another
  // step. Do not release an EVM source while it can still change.
  const outcome = await readEarnSourceTxOutcome({ txId, sender });
  if (outcome === 'pending') return undefined;
  return outcome === 'reverted'
    ? ({ type: 'reverted' } as const)
    : ({ type: 'unquantified' } as const);
}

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
}: {
  scope: string;
  fromToken: ISwapToken;
  toToken: ISwapToken;
  account: IEarnSwapAccount;
  toAccount?: IEarnSwapAccount;
}) {
  let pending = await refreshEarnFunding(scope);
  if (
    (pending?.status === 'unknown' || pending?.status === 'submitted') &&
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
  const needsReceipt = canVerifyEarnSwapOutput({
    payNetworkId: account.networkId,
    token: toToken,
  });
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
        const evidence = await readEarnSwapCredit({
          txId: sourceTxId,
          sender: account,
          receiver,
          token: toToken,
        });
        if (needsReceipt && !evidence) return current;
        const received = capEarnSwapCredit({
          credit: provenCredit(evidence),
          quoted: current.swapRecovery?.receiver.amount,
          decimals: toToken.decimals,
        });
        if (received) await settleEarnFunding(scope, sourceTxId, received);
        else
          await finishUnquantifiedEarnSwap({
            scope,
            txId: recordTxId,
            account,
            receiver,
          });
        return getEarnFunding(scope);
      }
    }
  }
  // A provider may rename the history row. Only follow it on the source
  // network; the wallet's own hash still determines the receipt below.
  let history = await backgroundApiProxy.serviceSwap.getSwapHistoryByTxId({
    txId: sourceTxId,
    replacementNetworkId: account.networkId,
  });
  // History moves a replaced swap's entry along to the newest hash
  for (const { txId: replacedBy } of replacements.toReversed()) {
    if (history) break;
    history = await backgroundApiProxy.serviceSwap.getSwapHistoryByTxId({
      txId: replacedBy,
      replacementNetworkId: account.networkId,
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
      replacementNetworkId: account.networkId,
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
  const letGo = () =>
    finishUnquantifiedEarnSwap({ scope, txId, account, receiver });
  // What the confirm page quoted, kept with the record as it was sent; the
  // history's amount may since be the provider's own report
  const quoted =
    pending.swapRecovery?.receiver.amount ?? history.baseInfo.toAmount;
  // What the swap brought continues the deposit by itself, never with more
  // than that quote (#328, #336)
  // A failure reported off chain is checked against the swap's own receipt
  // where there is one: a revert lets the funding go, and a swap that ran
  // after all carries on with what it brought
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
    const evidence =
      canFund && outcome === 'executed'
        ? await readEarnSwapCredit({
            txId: sourceTxId,
            sender: account,
            receiver,
            token: toToken,
          })
        : undefined;
    if (canFund && needsReceipt && !evidence) return;
    const received = capEarnSwapCredit({
      credit: provenCredit(evidence),
      quoted,
      decimals: toToken.decimals,
    });
    if (received) {
      await settleEarnFunding(scope, sourceTxId, received);
    } else {
      await letGo();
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
    if (isBridge) {
      await letGo();
      return getEarnFunding(scope);
    }
    const delivery = await readFundingDelivery({
      txId: sourceTxId,
      sender: account,
      receiver,
      token: toToken,
      quoted,
    });
    if (delivery?.type === 'reverted') await releaseEarnFunding(scope, txId);
    else if (delivery?.type === 'credit')
      await settleEarnFunding(scope, sourceTxId, delivery.amount);
    else if (delivery?.type === 'unquantified') await letGo();
  } else if (settlement === 'failed') {
    await settleReportedFailure({ canFund: !isBridge });
  }
  return getEarnFunding(scope);
}

// A verifiable output must have its own receipt. Inconclusive reads keep
// polling and leave the transaction submitted if the deadline expires.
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
}): Promise<{ receivedAmount?: string }> {
  if (!txId.trim()) throw new EarnSwapError('unknown');
  const isBridge = Boolean(
    toAccount && toAccount.networkId !== account.networkId,
  );
  const receiver = isBridge && toAccount ? toAccount : account;
  const deadline = Date.now() + (isBridge ? BRIDGE_WAIT_MS : SWAP_WAIT_MS);
  // What the swap brought continues the deposit by itself, never with more
  // than the quote the confirm page showed (#328, #336)
  const needsReceipt = canVerifyEarnSwapOutput({
    payNetworkId: account.networkId,
    token: toToken,
  });
  const capReceived = (credit?: string) =>
    capEarnSwapCredit({
      credit,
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
        const delivery = await readFundingDelivery({
          txId,
          sender: account,
          receiver,
          token: toToken,
          quoted: prepared.execution.swapInfo.receiver.amount,
        });
        if (signal?.aborted) throw new EarnSwapError('cancelled');
        if (delivery?.type === 'reverted')
          throw new EarnSwapError('failed', result.stateDetail);
        if (delivery?.type === 'credit')
          return { receivedAmount: delivery.amount };
        if (delivery?.type === 'unquantified') return {};
      }
      if (settlement === 'failed') {
        const outcome = await readEarnSourceTxOutcome({
          txId,
          sender: account,
        });
        // The service's word stands where no receipt can be read for it
        if (outcome === 'reverted' || outcome === 'unverifiable') {
          throw new EarnSwapError('failed', result.stateDetail);
        }
        // While the chain can't tell, the funding waits
        if (outcome !== 'pending') {
          if (signal?.aborted) throw new EarnSwapError('cancelled');
          // The chain shows the swap ran: a proven credit funds the deposit
          const evidence = !isBridge
            ? await readEarnSwapCredit({
                txId,
                sender: account,
                receiver,
                token: toToken,
              })
            : undefined;
          if (signal?.aborted) throw new EarnSwapError('cancelled');
          if (evidence || !needsReceipt) {
            const receivedAmount = capReceived(provenCredit(evidence));
            return receivedAmount ? { receivedAmount } : {};
          }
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
  try {
    const { balance } = await checkSwapLatestBalanceSufficient({
      token,
      amount: '0',
      accountId: account.accountId,
      accountAddress: account.address,
      throwOnError: true,
    });
    if (balance !== undefined) return balance;
    defaultLogger.staking.page.workflowDiagnostic({
      flow: 'funding',
      step: 'readEarnSwapBalance',
      reason: 'balanceUnavailable',
      networkId: token.networkId,
    });
  } catch (error) {
    // The background proxy checks autoToast after rejecting this silent read.
    errorToastUtils.toastIfErrorDisable(error);
    defaultLogger.staking.page.workflowDiagnostic(
      {
        flow: 'funding',
        step: 'readEarnSwapBalance',
        reason: 'readFailed',
        networkId: token.networkId,
      },
      error,
    );
  }
  return undefined;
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
