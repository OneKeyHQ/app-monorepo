import type { ESwapSource } from './types';

export type ISwapReviewAnalyticsContext = {
  reviewSessionId: string;
  quoteId?: string;
  // Only the service build ID; never a provider ID or a synthetic quote ID.
  orderId?: string;
  // Entry that opened this trade (e.g. Market). Kept apart from `createFrom`,
  // which describes the swap surface and must keep its historical values.
  swapSource?: ESwapSource;
};

export type ISwapReviewStage =
  | 'balanceCheck'
  | 'buildTx'
  | 'approveTx'
  | 'prepareTx'
  | 'estimateFee';

export type ISwapReviewCloseReason = 'user' | 'focusLost' | 'reviewChanged';

export type ITwapProtectionAnalytics = {
  protectionMode?: 'default' | 'percent' | 'rate';
  // Exact TWAP percentage (50 means 50%). Older clients sent range labels.
  protectionRange: number;
  highProtectionConfirmed: boolean;
  // Unix milliseconds of the last valid check, independent of review and retry times.
  highProtectionConfirmedAtMs?: number;
};

export type ISwapReviewOpen = Omit<ISwapReviewAnalyticsContext, 'orderId'> &
  Partial<ITwapProtectionAnalytics> & {
    swapProvider: string;
    swapType: string;
    sourceChain: string;
    receivedChain: string;
    sourceTokenSymbol: string;
    receivedTokenSymbol: string;
    createFrom: string;
    walletType: string;
    supportPreBuild: boolean;
    // TWAP resolves approval during preparation, after the dialog opens.
    needApprove?: boolean;
    visitId?: string;
    numberOfParts?: number;
    intervalSeconds?: number;
    isAddReceiveAddress?: boolean;
    openDelayMs: number;
    // Time spent on the optional pre-review tip, included in openDelayMs.
    tipWaitMs?: number;
  };

export type ISwapReviewReady = ISwapReviewAnalyticsContext &
  Partial<Record<`${ISwapReviewStage}Ms`, number>> & {
    status: 'ready' | 'error' | 'fallback';
    supportPreBuild: boolean;
    totalMs: number;
    needApprove?: boolean;
    needWrap?: boolean;
    blockedReason?: 'gasShortfall' | 'preparationFailed';
    failedStage?: ISwapReviewStage;
    message?: string;
  };

export type ISwapReviewConfirm = ISwapReviewAnalyticsContext &
  Partial<ITwapProtectionAnalytics> & {
    sinceOpenMs: number;
    sinceReadyMs?: number;
  };

export type ISwapReviewClose = Omit<ISwapReviewAnalyticsContext, 'orderId'> & {
  closeStage: 'loading' | 'ready' | 'error';
  closeReason: ISwapReviewCloseReason;
  sinceOpenMs: number;
};
