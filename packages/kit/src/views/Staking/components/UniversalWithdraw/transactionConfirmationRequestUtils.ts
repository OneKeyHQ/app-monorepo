import type {
  IEarnTransactionTip,
  IStakeTransactionConfirmation,
} from '@onekeyhq/shared/types/staking';

type ILatestTransactionConfirmationRequestParams = {
  requestId: number;
  requestKey: string;
  latestRequestId: number;
  latestRequestKey: string;
};

export function isLatestTransactionConfirmationRequest({
  requestId,
  requestKey,
  latestRequestId,
  latestRequestKey,
}: ILatestTransactionConfirmationRequestParams) {
  return requestId === latestRequestId && requestKey === latestRequestKey;
}

export function selectCurrentTransactionConfirmation<T>({
  snapshot,
  currentRequestKey,
  resolvedRequestKey,
  requiresCurrentRequest,
}: {
  snapshot: T | undefined;
  currentRequestKey: string;
  resolvedRequestKey: string | undefined;
  requiresCurrentRequest: boolean;
}) {
  if (requiresCurrentRequest && currentRequestKey !== resolvedRequestKey) {
    return undefined;
  }
  return snapshot;
}

export function getWithdrawFormTips(
  confirmation: IStakeTransactionConfirmation | undefined,
  selectedPathIndex: number,
) {
  const path = confirmation?.withdrawPath?.data;
  const pathTip = path?.confirmBoxes?.[selectedPathIndex]?.tip;
  const rootTip = path?.tip ?? confirmation?.tip;
  // The picked way's tip goes on its row, or on a line of its own when there
  // are no rows; the form's tip keeps its own line unless it says the same
  const isSameText =
    !!rootTip?.text?.text?.trim() &&
    rootTip.text.text.trim() === pathTip?.text?.text?.trim();
  return { formTip: isSameText ? undefined : rootTip, inlinePathTip: pathTip };
}

export function shouldShowPendleSummaryTip({
  formTip,
  transactionTip,
}: {
  formTip?: IEarnTransactionTip;
  transactionTip?: IEarnTransactionTip;
}) {
  // A path-specific tip can carry different information even if its text matches.
  return !formTip?.text || formTip !== transactionTip;
}

/** A preview is scoped to the full confirmation request and selected path. */
export function getWithdrawPathPreviewKey(
  request: object,
  withdrawType: string | undefined,
) {
  return JSON.stringify({ ...request, withdrawType });
}

export function getFreshWithdrawPathPreview<T>(
  cache: Map<string, { at: number; confirmation: T }>,
  key: string,
  now: number,
): T | undefined {
  const entry = cache.get(key);
  if (!entry || now < entry.at || now - entry.at >= 30_000) return undefined;
  return entry.confirmation;
}
