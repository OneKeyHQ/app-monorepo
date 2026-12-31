import { isPerpsRecallConfirmResult, isPerpsRecallProgress } from './recall';

const baseProgress = {
  activityId: 'recall-a-1',
  activityStatus: 'running',
  status: 'running',
  volume: '100',
  totalReward: '100',
  earnedReward: '0',
  topTarget: '400000',
  current: {
    index: 0,
    target: '400000',
    remaining: '399900',
    reward: '100',
  },
  deadline: '2030-01-29T18:00:00.000Z',
  payoutStatus: 'pending',
  paidAmount: null,
  paidAt: null,
  title: 'Trade $399.9K more to earn 100 USDC',
  closable: true,
  reopenAfterMinutes: 30,
  blogUrl: 'https://onekey.so/blog/recall',
};

const baseCopy = {
  activityName: 'Welcome Back Rewards',
  sheetDescription: 'Click Confirm Join to start tracking.',
  sheetFootnote: 'Only listed addresses count.',
  confirmButton: 'Confirm Join',
  loginGuide: 'Sign in with OneKey ID to participate.',
  joinedAccountLabel: 'Joined account:',
  otherDeviceHint: 'Confirm separately on other devices.',
  addressMergedHint: 'Your address has been added to your joined campaign.',
};

describe('isPerpsRecallProgress', () => {
  it('accepts legacy v1 running and achieved payloads', () => {
    expect(isPerpsRecallProgress(baseProgress)).toBe(true);
    expect(
      isPerpsRecallProgress({
        ...baseProgress,
        status: 'achieved',
        current: null,
      }),
    ).toBe(true);
  });

  it('accepts v2 invited and joined payloads with optional copy fields', () => {
    expect(
      isPerpsRecallProgress({
        ...baseProgress,
        status: 'invited',
        campaignType: 'new_user_b',
        joinStatus: 'invited',
        rowStatus: 'invited',
        joinDeadlineAt: '2030-01-20T00:00:00.000Z',
        personalEndAt: null,
        confirmedAt: null,
        onekeyIdDisplay: null,
        isOtherDevice: false,
        isAddressMerged: false,
        copy: baseCopy,
      }),
    ).toBe(true);

    expect(
      isPerpsRecallProgress({
        ...baseProgress,
        status: 'running',
        campaignType: 'recall_a',
        joinStatus: 'joined',
        rowStatus: 'running',
        joinDeadlineAt: null,
        personalEndAt: '2030-01-29T18:00:00.000Z',
        confirmedAt: '2030-01-16T00:00:00.000Z',
        onekeyIdDisplay: 'ali***@example.com',
        isOtherDevice: true,
        isAddressMerged: true,
        copy: {
          ...baseCopy,
          sheetDescription: null,
          loginGuide: null,
        },
      }),
    ).toBe(true);
  });

  it.each([
    { status: 'unknown' },
    { campaignType: 'recall_c' },
    { joinStatus: 'merged' },
    { rowStatus: 'hidden' },
    { joinDeadlineAt: 'not-a-date' },
    { personalEndAt: 'not-a-date' },
    { confirmedAt: 12_345 },
    { onekeyIdDisplay: 42 },
    { isOtherDevice: 'true' },
    { isAddressMerged: 1 },
    { copy: 'invalid' },
    { copy: { ...baseCopy, confirmButton: 123 } },
    { copy: { ...baseCopy, addressMergedHint: undefined } },
    { blogUrl: 'http://onekey.so/recall' },
  ])('rejects invalid payload patch: %j', (patch) => {
    expect(isPerpsRecallProgress({ ...baseProgress, ...patch })).toBe(false);
  });
});

describe('isPerpsRecallConfirmResult', () => {
  it('accepts valid joined, already_joined, and merged results', () => {
    expect(
      isPerpsRecallConfirmResult({
        ok: true,
        outcome: 'joined',
        activityId: 'recall-a-1',
        rosterId: 'roster-1',
        joinStatus: 'joined',
        confirmedAt: '2030-01-16T00:00:00.000Z',
        personalEndAt: '2030-01-29T18:00:00.000Z',
      }),
    ).toBe(true);
    expect(
      isPerpsRecallConfirmResult({
        ok: true,
        outcome: 'already_joined',
        activityId: 'recall-a-1',
        rosterId: 'roster-1',
        joinStatus: 'joined',
      }),
    ).toBe(true);
    expect(
      isPerpsRecallConfirmResult({
        ok: true,
        outcome: 'merged',
        activityId: 'recall-a-1',
        rosterId: 'roster-2',
        mergedIntoRosterId: 'roster-1',
        joinStatus: 'merged',
        confirmedAt: '2030-01-16T00:00:00.000Z',
      }),
    ).toBe(true);
  });

  it('accepts valid rejected results', () => {
    expect(
      isPerpsRecallConfirmResult({
        ok: false,
        outcome: 'rejected',
        reason: 'app_version_too_low',
        activityId: 'recall-a-1',
        minAppVersion: '5.20.0',
      }),
    ).toBe(true);
    expect(
      isPerpsRecallConfirmResult({
        ok: false,
        outcome: 'rejected',
        reason: 'pre_start_traded',
      }),
    ).toBe(true);
  });

  it.each([
    null,
    {},
    {
      ok: true,
      outcome: 'joined',
      activityId: '',
      rosterId: 'r1',
      joinStatus: 'joined',
    },
    {
      ok: true,
      outcome: 'merged',
      activityId: 'a1',
      rosterId: 'r2',
      joinStatus: 'joined',
    },
    {
      ok: true,
      outcome: 'joined',
      activityId: 'a1',
      rosterId: 'r1',
      joinStatus: 'joined',
      confirmedAt: 'bad',
    },
    { ok: false, outcome: 'rejected', reason: 'unknown_reason' },
    { ok: false, outcome: 'other', reason: 'transient_error' },
  ])('rejects invalid confirm result: %j', (payload) => {
    expect(isPerpsRecallConfirmResult(payload)).toBe(false);
  });
});
