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

export type ISwapReviewOpen = Omit<ISwapReviewAnalyticsContext, 'orderId'> & {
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
  protectionMode?: 'default' | 'percent' | 'rate';
  protectionRange?:
    | 'below1'
    | '1to5'
    | '5to15'
    | '15to25'
    | '25to40'
    | '40plus';
  highProtectionConfirmed?: boolean;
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

export type ISwapReviewConfirm = ISwapReviewAnalyticsContext & {
  sinceOpenMs: number;
  sinceReadyMs?: number;
};

export type ISwapReviewClose = Omit<ISwapReviewAnalyticsContext, 'orderId'> & {
  closeStage: 'loading' | 'ready' | 'error';
  closeReason: ISwapReviewCloseReason;
  sinceOpenMs: number;
};
