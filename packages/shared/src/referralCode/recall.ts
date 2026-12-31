import BigNumber from 'bignumber.js';

import uriUtils from '../utils/uriUtils';

export type IPerpsRecallCampaignType = 'recall_a' | 'new_user_b';
export type IPerpsRecallJoinStatus = 'invited' | 'joined';
export type IPerpsRecallRowStatus = 'invited' | 'running' | 'achieved' | 'paid';

export type IPerpsRecallProgressCopy = {
  activityName: string | null;
  sheetDescription: string | null;
  sheetFootnote: string | null;
  confirmButton: string | null;
  loginGuide: string | null;
  joinedAccountLabel: string | null;
  otherDeviceHint: string | null;
  addressMergedHint: string | null;
};

export type IPerpsRecallProgress = {
  activityId: string;
  activityStatus: 'running' | 'ended';
  status: 'invited' | 'running' | 'achieved';
  volume: string;
  totalReward: string;
  earnedReward: string;
  topTarget: string;
  current: {
    index: number;
    target: string;
    remaining: string;
    reward: string;
  } | null;
  deadline: string;
  payoutStatus: 'pending' | 'paid' | 'skipped';
  paidAmount: string | null;
  paidAt: string | null;
  title: string | null;
  closable: boolean;
  reopenAfterMinutes: number | null;
  blogUrl: string | null;
  campaignType?: IPerpsRecallCampaignType;
  joinStatus?: IPerpsRecallJoinStatus;
  rowStatus?: IPerpsRecallRowStatus;
  joinDeadlineAt?: string | null;
  personalEndAt?: string | null;
  confirmedAt?: string | null;
  onekeyIdDisplay?: string | null;
  isOtherDevice?: boolean;
  isAddressMerged?: boolean;
  copy?: IPerpsRecallProgressCopy;
};

export type IPerpsRecallConfirmRejectReason =
  | 'invalid_request'
  | 'activity_not_found'
  | 'activity_not_started'
  | 'activity_ended'
  | 'activity_finalized'
  | 'app_version_too_low'
  | 'participant_not_found'
  | 'calc_not_ready'
  | 'pre_start_traded'
  | 'traded_unjoined_24h'
  | 'activity_ended_unjoined'
  | 'join_window_expired'
  | 'participant_hidden'
  | 'already_joined_other_account'
  | 'master_settled'
  | 'conflict'
  | 'transient_error';

export type IPerpsRecallConfirmResult =
  | {
      ok: true;
      outcome: 'joined' | 'already_joined' | 'merged';
      activityId: string;
      rosterId: string;
      mergedIntoRosterId?: string;
      joinStatus: 'joined' | 'merged';
      confirmedAt?: string;
      personalEndAt?: string;
    }
  | {
      ok: false;
      outcome: 'rejected';
      reason: IPerpsRecallConfirmRejectReason;
      activityId?: string;
      minAppVersion?: string;
    };

const COPY_KEYS: ReadonlyArray<keyof IPerpsRecallProgressCopy> = [
  'activityName',
  'sheetDescription',
  'sheetFootnote',
  'confirmButton',
  'loginGuide',
  'joinedAccountLabel',
  'otherDeviceHint',
  'addressMergedHint',
];

const CONFIRM_REJECT_REASONS: ReadonlySet<string> =
  new Set<IPerpsRecallConfirmRejectReason>([
    'invalid_request',
    'activity_not_found',
    'activity_not_started',
    'activity_ended',
    'activity_finalized',
    'app_version_too_low',
    'participant_not_found',
    'calc_not_ready',
    'pre_start_traded',
    'traded_unjoined_24h',
    'activity_ended_unjoined',
    'join_window_expired',
    'participant_hidden',
    'already_joined_other_account',
    'master_settled',
    'conflict',
    'transient_error',
  ]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAmount(value: unknown, positive = false): value is string {
  if (typeof value !== 'string' || !/^\d+(\.\d+)?$/.test(value)) {
    return false;
  }
  const amount = new BigNumber(value);
  return amount.isFinite() && (positive ? amount.gt(0) : amount.gte(0));
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNullableDate(value: unknown): value is string | null {
  return value === null || isDate(value);
}

function isPerpsRecallProgressCopy(
  value: unknown,
): value is IPerpsRecallProgressCopy {
  if (!isRecord(value)) return false;
  return COPY_KEYS.every((key) => isNullableString(value[key]));
}

// This optional promotion must never render broken amounts or an incomplete
// target when an empty/degraded response reaches the client.
export function isPerpsRecallProgress(
  value: unknown,
): value is IPerpsRecallProgress {
  if (!isRecord(value)) return false;
  const current = value.current;
  const baseValid =
    typeof value.activityId === 'string' &&
    value.activityId.length > 0 &&
    (value.activityStatus === 'running' || value.activityStatus === 'ended') &&
    (value.status === 'invited' ||
      value.status === 'running' ||
      value.status === 'achieved') &&
    isAmount(value.volume) &&
    isAmount(value.totalReward) &&
    isAmount(value.earnedReward) &&
    isAmount(value.topTarget, true) &&
    isDate(value.deadline) &&
    (value.payoutStatus === 'pending' ||
      value.payoutStatus === 'paid' ||
      value.payoutStatus === 'skipped') &&
    (value.paidAmount === null || isAmount(value.paidAmount)) &&
    (value.paidAt === null || isDate(value.paidAt)) &&
    (value.title === null || typeof value.title === 'string') &&
    typeof value.closable === 'boolean' &&
    (value.reopenAfterMinutes === null ||
      (typeof value.reopenAfterMinutes === 'number' &&
        Number.isSafeInteger(value.reopenAfterMinutes) &&
        value.reopenAfterMinutes >= 0 &&
        Number.isSafeInteger(value.reopenAfterMinutes * 60_000))) &&
    (value.blogUrl === null ||
      (typeof value.blogUrl === 'string' &&
        (value.blogUrl === '' ||
          uriUtils.safeParseURL(value.blogUrl)?.protocol === 'https:'))) &&
    (value.status === 'achieved'
      ? current === null
      : isRecord(current) &&
        typeof current.index === 'number' &&
        Number.isInteger(current.index) &&
        current.index >= 0 &&
        isAmount(current.target, true) &&
        isAmount(current.remaining) &&
        isAmount(current.reward));

  if (!baseValid) return false;

  return (
    (value.campaignType === undefined ||
      value.campaignType === 'recall_a' ||
      value.campaignType === 'new_user_b') &&
    (value.joinStatus === undefined ||
      value.joinStatus === 'invited' ||
      value.joinStatus === 'joined') &&
    (value.rowStatus === undefined ||
      value.rowStatus === 'invited' ||
      value.rowStatus === 'running' ||
      value.rowStatus === 'achieved' ||
      value.rowStatus === 'paid') &&
    (value.joinDeadlineAt === undefined ||
      isNullableDate(value.joinDeadlineAt)) &&
    (value.personalEndAt === undefined ||
      isNullableDate(value.personalEndAt)) &&
    (value.confirmedAt === undefined || isNullableDate(value.confirmedAt)) &&
    (value.onekeyIdDisplay === undefined ||
      isNullableString(value.onekeyIdDisplay)) &&
    (value.isOtherDevice === undefined ||
      typeof value.isOtherDevice === 'boolean') &&
    (value.isAddressMerged === undefined ||
      typeof value.isAddressMerged === 'boolean') &&
    (value.copy === undefined || isPerpsRecallProgressCopy(value.copy))
  );
}

export function isPerpsRecallConfirmResult(
  value: unknown,
): value is IPerpsRecallConfirmResult {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return false;
  if (value.ok) {
    const validOutcome =
      value.outcome === 'joined' ||
      value.outcome === 'already_joined' ||
      value.outcome === 'merged';
    const expectedJoinStatus = value.outcome === 'merged' ? 'merged' : 'joined';
    return (
      validOutcome &&
      typeof value.activityId === 'string' &&
      value.activityId.length > 0 &&
      typeof value.rosterId === 'string' &&
      (value.mergedIntoRosterId === undefined ||
        typeof value.mergedIntoRosterId === 'string') &&
      value.joinStatus === expectedJoinStatus &&
      (value.confirmedAt === undefined || isDate(value.confirmedAt)) &&
      (value.personalEndAt === undefined || isDate(value.personalEndAt))
    );
  }
  return (
    value.outcome === 'rejected' &&
    typeof value.reason === 'string' &&
    CONFIRM_REJECT_REASONS.has(value.reason) &&
    (value.activityId === undefined || typeof value.activityId === 'string') &&
    (value.minAppVersion === undefined ||
      typeof value.minAppVersion === 'string')
  );
}
