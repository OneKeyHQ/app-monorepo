import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { ESwapEventAPIStatus } from '@onekeyhq/shared/src/logger/scopes/swap/scenes/swapEstimateFee';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { getSwapErrorMessage } from '@onekeyhq/shared/src/utils/sensitiveErrorMessageUtils';
import type {
  ISwapReviewAnalyticsContext,
  ISwapReviewClose,
  ISwapReviewCloseReason,
  ISwapReviewConfirm,
  ISwapReviewOpen,
  ISwapReviewReady,
  ISwapReviewStage,
  ITwapProtectionAnalytics,
} from '@onekeyhq/shared/types/swap/reviewAnalytics';
import { ESwapQuoteSource } from '@onekeyhq/shared/types/swap/types';
import type {
  ESwapSource,
  ISwapTxInfo,
} from '@onekeyhq/shared/types/swap/types';

import { safelyLogSwapEvent } from './safelyLogSwapEvent';
import { getSwapExecutionTypeFromQuoteResult } from './swapTypeUtils';

function now() {
  return globalThis.performance?.now() ?? Date.now();
}

function duration(start: number, end: number) {
  return Math.max(0, Math.round(end - start));
}

export function getSwapReviewErrorMessage(error: unknown) {
  return getSwapErrorMessage(error);
}

export function getSwapReviewOrderId(swapInfo?: ISwapTxInfo) {
  return swapInfo?.reviewAnalyticsContext
    ? swapInfo.reviewAnalyticsContext.orderId
    : swapInfo?.swapBuildResData.orderId;
}

export type ISwapReviewPreparation = {
  timings: Partial<Record<`${ISwapReviewStage}Ms`, number>>;
  failedStage?: ISwapReviewStage;
  message?: string;
  fail: (stage: ISwapReviewStage, error: unknown) => void;
  measure: <T>(stage: ISwapReviewStage, action: () => Promise<T>) => Promise<T>;
};

export function measureSwapReviewStage<T>(
  preparation: ISwapReviewPreparation | undefined,
  stage: ISwapReviewStage,
  action: () => Promise<T>,
): Promise<T> {
  return preparation ? preparation.measure(stage, action) : action();
}

type ISwapReviewLogger = {
  swapReviewOpen: (params: ISwapReviewOpen) => void;
  swapReviewReady: (params: ISwapReviewReady) => void;
  swapReviewConfirm: (params: ISwapReviewConfirm) => void;
  swapReviewClose: (params: ISwapReviewClose) => void;
};

/** UI-runtime session; only context() is passed across the background bridge. */
export function createSwapReviewAnalytics({
  clock = now,
  reviewSessionId = generateUUID(),
  logger = defaultLogger.swap.swapReview,
  swapSource,
  twapProtection,
}: {
  clock?: () => number;
  reviewSessionId?: string;
  logger?: ISwapReviewLogger;
  swapSource?: ESwapSource;
  twapProtection?: ITwapProtectionAnalytics;
} = {}) {
  const clickedAt = clock();
  // Every review event and the context handed to order/send events carry the
  // entry, so a completed trade can be attributed without a cross-event join.
  const createIdentity = (quoteId?: string): ISwapReviewAnalyticsContext =>
    swapSource
      ? { reviewSessionId, quoteId, swapSource }
      : { reviewSessionId, quoteId };
  let tipShownAt: number | undefined;
  let tipWaitMs: number | undefined;
  let openedAt: number | undefined;
  let readyAt: number | undefined;
  let closed = false;
  let confirmed = false;
  let firstResultReported = false;
  let supportsPreBuild = false;
  let closeStage: ISwapReviewClose['closeStage'] = 'loading';
  let preparation: ISwapReviewPreparation | undefined;
  let identity: ISwapReviewAnalyticsContext = createIdentity();
  let orderId: string | undefined;

  return {
    isConfirmed() {
      return confirmed;
    },
    context(quoteId?: string): ISwapReviewAnalyticsContext {
      return createIdentity(quoteId ?? identity.quoteId);
    },
    tipShown() {
      tipShownAt ??= clock();
    },
    tipContinued() {
      if (tipShownAt !== undefined) tipWaitMs ??= duration(tipShownAt, clock());
    },
    open(
      params: Omit<
        ISwapReviewOpen,
        'reviewSessionId' | 'openDelayMs' | 'tipWaitMs'
      >,
    ) {
      if (closed || openedAt !== undefined) return;
      const currentOpenedAt = clock();
      openedAt = currentOpenedAt;
      supportsPreBuild = params.supportPreBuild;
      identity = createIdentity(params.quoteId);
      safelyLogSwapEvent(() => {
        logger.swapReviewOpen({
          ...params,
          ...twapProtection,
          ...identity,
          openDelayMs: duration(clickedAt, currentOpenedAt),
          ...(tipWaitMs === undefined ? {} : { tipWaitMs }),
        });
      });
    },
    beginPreparation(): ISwapReviewPreparation | undefined {
      // Before-open Market work belongs to openDelayMs, not totalMs.
      if (
        closed ||
        openedAt === undefined ||
        !supportsPreBuild ||
        preparation ||
        firstResultReported
      ) {
        return undefined;
      }
      const stageIntervals: Partial<
        Record<ISwapReviewStage, [number, number][]>
      > = {};
      const result: ISwapReviewPreparation = {
        timings: {},
        fail(stage, error) {
          result.failedStage ??= stage;
          result.message ??= getSwapReviewErrorMessage(error);
        },
        async measure<T>(stage: ISwapReviewStage, action: () => Promise<T>) {
          const startedAt = clock();
          try {
            return await action();
          } catch (error) {
            result.fail(stage, error);
            throw error;
          } finally {
            // Concurrent and nested work in one stage contributes wall time once.
            const intervals = stageIntervals[stage] ?? [];
            intervals.push([startedAt, Math.max(startedAt, clock())]);
            intervals.sort(([left], [right]) => left - right);
            stageIntervals[stage] = intervals;
            let elapsed = 0;
            let previousEnd = Number.NEGATIVE_INFINITY;
            for (const [start, end] of intervals) {
              elapsed += Math.max(0, end - Math.max(start, previousEnd));
              previousEnd = Math.max(previousEnd, end);
            }
            const key = `${stage}Ms` as const;
            result.timings[key] = Math.round(elapsed);
          }
        },
      };
      preparation = result;
      return result;
    },
    observe({
      ready,
      error,
      loading,
      fallback,
      supportPreBuild,
      quoteId,
      orderId: currentOrderId,
      twapPlan,
    }: {
      ready: boolean;
      error: boolean;
      loading: boolean;
      fallback: boolean;
      twapPlan?: Pick<
        ISwapReviewReady,
        'needApprove' | 'needWrap' | 'blockedReason'
      >;
      supportPreBuild: boolean;
      quoteId?: string;
      orderId?: string;
    }) {
      const currentOpenedAt = openedAt;
      if (closed || currentOpenedAt === undefined) return;
      identity = createIdentity(quoteId);
      orderId = currentOrderId;
      if (error) {
        closeStage = 'error';
      } else if (loading) {
        closeStage = 'loading';
      } else if (ready || readyAt !== undefined) {
        closeStage = 'ready';
      }
      if (loading || (!ready && !error)) return;
      const firstReady = !error && readyAt === undefined;
      if (firstReady) readyAt = clock();
      // TWAP can recover from a gas shortfall in the same dialog by repricing.
      if (firstResultReported && !(twapPlan && firstReady)) return;
      firstResultReported = true;
      let status: ISwapReviewReady['status'] = 'ready';
      if (error) {
        status = 'error';
      } else if (fallback) {
        status = 'fallback';
      }
      safelyLogSwapEvent(() => {
        logger.swapReviewReady({
          ...identity,
          orderId,
          status,
          supportPreBuild,
          totalMs: duration(currentOpenedAt, clock()),
          ...twapPlan,
          ...(supportPreBuild ? preparation?.timings : undefined),
          failedStage:
            status === 'error' ? preparation?.failedStage : undefined,
          message: status === 'error' ? preparation?.message : undefined,
        });
      });
    },
    confirm(quoteId?: string, currentOrderId?: string) {
      const currentOpenedAt = openedAt;
      if (closed || confirmed || currentOpenedAt === undefined) return;
      confirmed = true;
      const confirmedAt = clock();
      safelyLogSwapEvent(() => {
        logger.swapReviewConfirm({
          ...twapProtection,
          ...identity,
          quoteId: quoteId ?? identity.quoteId,
          orderId: currentOrderId ?? orderId,
          sinceOpenMs: duration(currentOpenedAt, confirmedAt),
          sinceReadyMs:
            readyAt === undefined ? undefined : duration(readyAt, confirmedAt),
        });
      });
    },
    close(closeReason: ISwapReviewCloseReason = 'user') {
      if (closed) return;
      closed = true;
      const currentOpenedAt = openedAt;
      if (confirmed || currentOpenedAt === undefined) return;
      safelyLogSwapEvent(() => {
        logger.swapReviewClose({
          ...identity,
          closeStage,
          closeReason,
          sinceOpenMs: duration(currentOpenedAt, clock()),
        });
      });
    },
  };
}

export type ISwapReviewAnalytics = ReturnType<typeof createSwapReviewAnalytics>;

export function logSwapReviewApiResult({
  event,
  swapInfo,
  status,
  error,
  isBatch,
}: {
  event: 'estimateFee' | 'sendTx';
  swapInfo?: ISwapTxInfo;
  status: ESwapEventAPIStatus;
  error?: unknown;
  isBatch?: boolean;
}) {
  if (!swapInfo || swapInfo.quoteSource === ESwapQuoteSource.SWEEP) return;
  safelyLogSwapEvent(() => {
    const quote = swapInfo.swapBuildResData.result;
    const params = {
      ...swapInfo.reviewAnalyticsContext,
      quoteId: swapInfo.reviewAnalyticsContext?.quoteId ?? quote.quoteId,
      orderId: getSwapReviewOrderId(swapInfo) ?? '',
      status,
      swapType: getSwapExecutionTypeFromQuoteResult(quote),
      slippage: String(quote.slippage ?? ''),
      fromNetworkId: swapInfo.sender.token.networkId,
      toNetworkId: swapInfo.receiver.token.networkId,
      fromTokenSymbol: swapInfo.sender.token.symbol,
      toTokenSymbol: swapInfo.receiver.token.symbol,
      fromTokenAmount: swapInfo.sender.amount,
      toTokenAmount: swapInfo.receiver.amount,
      provider: quote.info.provider,
      providerName: quote.info.providerName ?? '',
      networkId: swapInfo.sender.token.networkId,
      accountId: '',
      encodedTx: '',
      fromAddress: '',
      toAddress: '',
    };
    if (event === 'estimateFee') {
      defaultLogger.swap.swapEstimateFee.swapEstimateFee({
        ...params,
        message:
          error === undefined ? undefined : getSwapReviewErrorMessage(error),
        isBatch,
      });
    } else {
      defaultLogger.swap.swapSendTx.swapSendTx({ ...params, error });
    }
  });
}

/** The catch covers the request only; parsing/history failures keep their owner. */
export async function trackSwapReviewApi<T>(
  event: 'estimateFee' | 'sendTx',
  swapInfo: ISwapTxInfo | undefined,
  request: () => Promise<T>,
  isBatch?: boolean,
  options?: {
    shouldReportError?: (error: unknown) => boolean;
  },
): Promise<T> {
  let result: T;
  try {
    result = await request();
  } catch (error) {
    if (options?.shouldReportError?.(error) !== false) {
      logSwapReviewApiResult({
        event,
        swapInfo,
        status: ESwapEventAPIStatus.FAIL,
        error,
        isBatch,
      });
    }
    throw error;
  }
  logSwapReviewApiResult({
    event,
    swapInfo,
    status: ESwapEventAPIStatus.SUCCESS,
    isBatch,
  });
  return result;
}
