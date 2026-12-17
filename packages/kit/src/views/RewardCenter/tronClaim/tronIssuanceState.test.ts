/*
yarn jest packages/kit/src/views/RewardCenter/tronClaim/tronIssuanceState.test.ts

OK-67058: the free claim and the code redemption of the TRON energy view are
one explicit state machine. These cases pin the transitions the view relies
on; the requests around them are covered by pages/RewardCenter.test.tsx.
*/
import {
  getClaimValidUntil,
  getConfirmedClaimDay,
  getCountedClaimDay,
  getMsUntilTronClaimReset,
  getTronClaimDay,
  initialTronIssuanceState,
  tronIssuanceReducer,
} from './tronIssuanceState';

import type {
  ITronIssuanceAction,
  ITronIssuanceState,
} from './tronIssuanceState';

const owner = { accountId: 'hd-1--account-1', networkId: 'tron--0x2b6653dc' };
const other = { accountId: 'hd-1--account-2', networkId: 'tron--0x2b6653dc' };
// 2026-11-23 12:00 GMT+8.
const noon = Date.UTC(2026, 10, 23, 4, 0, 0);
// One minute before that claim day ends (00:00 GMT+8).
const beforeReset = Date.UTC(2026, 10, 23, 15, 59, 0);
const afterReset = Date.UTC(2026, 10, 23, 16, 1, 0);

function run(actions: ITronIssuanceAction[], from = initialTronIssuanceState) {
  return actions.reduce<ITronIssuanceState>(tronIssuanceReducer, from);
}

describe('TRON claim day', () => {
  it('turns over at 00:00 GMT+8', () => {
    expect(getTronClaimDay(afterReset)).toBe(getTronClaimDay(beforeReset) + 1);
    expect(getTronClaimDay(noon)).toBe(getTronClaimDay(beforeReset));
    expect(getMsUntilTronClaimReset(beforeReset)).toBe(60_000);
  });

  it('counts a claim only when it started and settled on the same day', () => {
    expect(getCountedClaimDay({ startedAt: noon, settledAt: noon + 500 })).toBe(
      getTronClaimDay(noon),
    );
    expect(
      getCountedClaimDay({ startedAt: beforeReset, settledAt: afterReset }),
    ).toBeUndefined();
  });
});

describe('tronIssuanceReducer', () => {
  it('walks a claim from idle through pending back to idle', () => {
    const pending = run([{ type: 'claimStarted' }]);
    expect(pending.claim).toBe('pending');
    expect(pending.redeem).toBe('idle');
    expect(run([{ type: 'claimSettled' }], pending).claim).toBe('idle');
  });

  it('records a confirmed claim for its address and its day', () => {
    const state = run([
      { type: 'claimStarted' },
      { type: 'claimConfirmed', owner, startedAt: noon, settledAt: noon + 500 },
      { type: 'claimSettled' },
    ]);
    expect(getConfirmedClaimDay(state, owner)).toBe(getTronClaimDay(noon));
    expect(getConfirmedClaimDay(state, other)).toBeUndefined();
    expect(getClaimValidUntil(state, owner)).toBe(noon + 10 * 60_000);
    expect(getClaimValidUntil(state, other)).toBeUndefined();
    expect(state.closeResult).toEqual({
      isResourceClaimed: true,
      isResourceRedeemed: false,
    });
  });

  it('does not count a claim that crossed the daily reset, but still reports it', () => {
    const state = run([
      {
        type: 'claimConfirmed',
        owner,
        startedAt: beforeReset,
        settledAt: afterReset,
      },
    ]);
    expect(getConfirmedClaimDay(state, owner)).toBeUndefined();
    expect(getClaimValidUntil(state, owner)).toBe(beforeReset + 10 * 60_000);
    expect(state.closeResult.isResourceClaimed).toBe(true);
  });

  it('keeps a confirmed claim when a later request fails', () => {
    const confirmed = run([
      { type: 'claimConfirmed', owner, startedAt: noon, settledAt: noon },
    ]);
    const state = run(
      [{ type: 'claimStarted' }, { type: 'claimSettled' }],
      confirmed,
    );
    expect(getConfirmedClaimDay(state, owner)).toBe(getTronClaimDay(noon));
  });

  it('forgets the use-by time when it expires and every claim when the day ends', () => {
    const confirmed = run([
      { type: 'claimConfirmed', owner, startedAt: noon, settledAt: noon },
      {
        type: 'claimConfirmed',
        owner: other,
        startedAt: noon,
        settledAt: noon,
      },
    ]);
    const expired = run([{ type: 'claimWindowExpired' }], confirmed);
    expect(getClaimValidUntil(expired, other)).toBeUndefined();
    expect(getConfirmedClaimDay(expired, other)).toBe(getTronClaimDay(noon));

    const nextDay = run([{ type: 'claimDayEnded' }], expired);
    expect(getConfirmedClaimDay(nextDay, owner)).toBeUndefined();
    expect(getConfirmedClaimDay(nextDay, other)).toBeUndefined();
    expect(nextDay.closeResult.isResourceClaimed).toBe(true);
  });

  it('marks the redeemed selection until its code is edited or the selection changes', () => {
    const redeemed = run([
      { type: 'redeemStarted' },
      { type: 'redeemConfirmed', selectionKey: 'wallet/0/account/tron' },
      { type: 'redeemSettled' },
    ]);
    expect(redeemed.redeem).toBe('idle');
    expect(redeemed.redeemedSelection).toBe('wallet/0/account/tron');
    expect(redeemed.closeResult).toEqual({
      isResourceClaimed: false,
      isResourceRedeemed: true,
    });
    expect(
      run([{ type: 'redeemCodeEdited' }], redeemed).redeemedSelection,
    ).toBeUndefined();
    expect(
      run([{ type: 'selectionChanged' }], redeemed).redeemedSelection,
    ).toBeUndefined();
  });

  it('keeps the claim and the redemption independent', () => {
    const state = run([
      { type: 'claimStarted' },
      { type: 'redeemStarted' },
      { type: 'claimSettled' },
    ]);
    expect(state.claim).toBe('idle');
    expect(state.redeem).toBe('pending');
  });

  it('returns the same state when there is nothing to clear', () => {
    expect(
      tronIssuanceReducer(initialTronIssuanceState, {
        type: 'selectionChanged',
      }),
    ).toBe(initialTronIssuanceState);
  });
});
