import { reduceEarnTransactionStep } from './transactionStep';

import type { IEarnTransactionStepState } from './transactionStep';

const active = (status: IEarnTransactionStepState['status']) => ({
  attemptId: 'attempt-1',
  status,
});
const holdLate = { lateSubmitted: 'unknown' as const };
const handoffLate = { lateSubmitted: 'confirming' as const };

it('separates chain confirmation from postcondition verification', () => {
  const confirmed = reduceEarnTransactionStep(
    active({ type: 'confirming', txid: 'tx' }),
    { type: 'confirmed', attemptId: 'attempt-1' },
    holdLate,
  );
  expect(confirmed).toEqual({
    attemptId: 'attempt-1',
    status: { type: 'verifying', txid: 'tx' },
    advance: false,
  });
  expect(
    reduceEarnTransactionStep(
      active({ type: 'verifying', txid: 'tx' }),
      { type: 'verified', attemptId: 'attempt-1' },
      holdLate,
    ),
  ).toEqual({
    attemptId: 'attempt-1',
    status: { type: 'succeeded', txid: 'tx' },
    advance: true,
  });
});

it('records an observed allowance without claiming chain confirmation', () => {
  expect(
    reduceEarnTransactionStep(
      active({ type: 'confirming', txid: 'tx' }),
      { type: 'allowanceSatisfied', attemptId: 'attempt-1' },
      holdLate,
    ),
  ).toEqual({
    attemptId: 'attempt-1',
    status: { type: 'allowanceSatisfied', txid: 'tx' },
    advance: true,
  });
  expect(
    reduceEarnTransactionStep(
      active({ type: 'unknown', txid: 'tx', chainConfirmed: false }),
      { type: 'allowanceSatisfied', attemptId: 'attempt-1' },
      holdLate,
    ),
  ).toBeUndefined();
  expect(
    reduceEarnTransactionStep(
      active({ type: 'confirming', txid: 'tx' }),
      { type: 'allowanceSatisfied', attemptId: 'other-attempt' },
      holdLate,
    ),
  ).toBeUndefined();
});

// A wrong password, a rejection or a closed page leaves nothing to follow
it('ends a send that has no hash as cancelled or failed, never unknown', () => {
  for (const type of ['preparing', 'awaitingUser', 'sending'] as const) {
    expect(
      reduceEarnTransactionStep(
        active({ type }),
        { type: 'cancel', attemptId: 'attempt-1' },
        holdLate,
      ),
    ).toEqual({
      attemptId: 'attempt-1',
      status: { type: 'cancelled' },
      advance: false,
    });
    expect(
      reduceEarnTransactionStep(
        active({ type }),
        { type: 'fail', attemptId: 'attempt-1' },
        holdLate,
      )?.status,
    ).toEqual({ type: 'failed', stage: 'beforeSend' });
  }
  // An attempt that fails on an open confirmation waits for the user again
  expect(
    reduceEarnTransactionStep(
      active({ type: 'sending' }),
      { type: 'sendBlocked', attemptId: 'attempt-1' },
      holdLate,
    )?.status,
  ).toEqual({ type: 'awaitingUser' });
  expect(
    reduceEarnTransactionStep(
      active({ type: 'awaitingUser' }),
      { type: 'sendBlocked', attemptId: 'attempt-1' },
      holdLate,
    ),
  ).toBeUndefined();
  // Reported sent with no hash: over, with nothing to ask about
  expect(
    reduceEarnTransactionStep(
      active({ type: 'sending' }),
      { type: 'submitted', attemptId: 'attempt-1', txid: ' ' },
      holdLate,
    )?.status,
  ).toEqual({ type: 'cancelled' });
});

it('keeps a send that has its hash unknown until its status is asked again', () => {
  const lost = reduceEarnTransactionStep(
    active({ type: 'confirming', txid: 'tx' }),
    { type: 'cancel', attemptId: 'attempt-1' },
    holdLate,
  );
  expect(lost?.status).toEqual({
    type: 'unknown',
    txid: 'tx',
    chainConfirmed: false,
  });
  expect(
    reduceEarnTransactionStep(
      active({ type: 'verifying', txid: 'tx' }),
      { type: 'fail', attemptId: 'attempt-1' },
      holdLate,
    )?.status,
  ).toEqual({ type: 'unknown', txid: 'tx', chainConfirmed: true });
  expect(
    reduceEarnTransactionStep(
      active({ type: 'unknown', txid: 'tx', chainConfirmed: false }),
      { type: 'retryStatus', attemptId: 'attempt-1' },
      holdLate,
    )?.status,
  ).toEqual({ type: 'confirming', txid: 'tx' });
  expect(
    reduceEarnTransactionStep(
      active({ type: 'unknown', txid: 'tx', chainConfirmed: true }),
      { type: 'retryStatus', attemptId: 'attempt-1' },
      holdLate,
    )?.status,
  ).toEqual({ type: 'verifying', txid: 'tx' });
});

it('asks about a hash that arrives once the confirmation is over', () => {
  const late = {
    type: 'lateBroadcastAccepted',
    attemptId: 'attempt-1',
  } as const;
  for (const status of [
    { type: 'awaitingUser' },
    { type: 'sending' },
    { type: 'cancelled' },
    { type: 'failed', stage: 'beforeSend' },
  ] as const) {
    for (const options of [holdLate, handoffLate]) {
      expect(
        reduceEarnTransactionStep(
          active(status),
          { ...late, txid: ' tx ' },
          options,
        )?.status,
      ).toEqual({ type: 'unknown', txid: 'tx', chainConfirmed: false });
    }
  }
  expect(
    reduceEarnTransactionStep(
      active({ type: 'cancelled' }),
      { ...late, txid: ' ' },
      holdLate,
    ),
  ).toBeUndefined();
  expect(
    reduceEarnTransactionStep(
      active({ type: 'failed', stage: 'onChain', txid: 'tx-1' }),
      { ...late, txid: 'tx-2' },
      holdLate,
    ),
  ).toBeUndefined();
});

it('rejects events of a stale attempt', () => {
  const state = active({ type: 'confirming', txid: 'tx-1' });
  expect(
    reduceEarnTransactionStep(
      state,
      { type: 'confirmed', attemptId: 'old' },
      holdLate,
    ),
  ).toBeUndefined();
  expect(
    reduceEarnTransactionStep(
      active({ type: 'cancelled' }),
      { type: 'lateBroadcastAccepted', attemptId: 'old', txid: 'tx-2' },
      holdLate,
    ),
  ).toBeUndefined();
});

it('uses a fresh attempt for retry and makes handoff explicit', () => {
  const failed = active({ type: 'failed', stage: 'beforeSend' });
  expect(
    reduceEarnTransactionStep(
      failed,
      { type: 'retry', attemptId: 'attempt-1' },
      holdLate,
    ),
  ).toBeUndefined();
  expect(
    reduceEarnTransactionStep(
      failed,
      { type: 'retry', attemptId: 'attempt-2' },
      holdLate,
    ),
  ).toEqual({
    attemptId: 'attempt-2',
    status: { type: 'preparing' },
    advance: false,
  });
  expect(
    reduceEarnTransactionStep(
      active({ type: 'confirming', txid: 'tx' }),
      { type: 'handoff', attemptId: 'attempt-1' },
      holdLate,
    ),
  ).toEqual({
    attemptId: 'attempt-1',
    status: { type: 'handedOff', txid: 'tx' },
    advance: true,
  });
});
