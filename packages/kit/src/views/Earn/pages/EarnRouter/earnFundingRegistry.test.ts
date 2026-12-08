/* eslint-disable import/first */

const mockRead = jest.fn<Promise<unknown>, [string]>();
const mockAbandonCandidate = jest.fn<Promise<unknown>, [string]>();
const mockAbandon = jest.fn<Promise<unknown>, [string, string]>();
const mockChange = jest.fn<
  Promise<unknown>,
  [string, { type: string; attemptId: string }]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnFunding: (scope: string) => mockRead(scope),
      getEarnFundingAbandonCandidate: (scope: string) =>
        mockAbandonCandidate(scope),
      abandonEarnFunding: (scope: string, attemptId: string) =>
        mockAbandon(scope, attemptId),
      changeEarnFunding: (
        scope: string,
        change: { type: string; attemptId: string },
      ) => mockChange(scope, change),
    },
  },
}));

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  abandonEarnFunding,
  getEarnFunding,
  getEarnFundingAbandonCandidate,
  getEarnFundingRevision,
  holdEarnFundingSend,
  isEarnFundingSendHeld,
  isEarnFundingSendLive,
  refreshEarnFunding,
  reserveEarnFunding,
  subscribeEarnFunding,
} from './earnFundingRegistry';

beforeEach(() => {
  mockRead.mockReset();
  mockChange.mockReset();
  mockAbandonCandidate.mockReset();
  mockAbandon.mockReset();
});

it('retries an explicitly safe cancellation on refresh after a storage error', async () => {
  const scope = 'retry-safe-cancel';
  let funding: { status: 'unknown' } | null = null;
  let attemptId = '';
  mockRead.mockImplementation(async () => funding);
  mockChange.mockImplementation(
    async (_scope: string, change: { type: string; attemptId: string }) => {
      if (change.type === 'claim') {
        attemptId = change.attemptId;
        funding = { status: 'unknown' };
        return { applied: true, funding };
      }
      expect(change.attemptId).toBe(attemptId);
      if (
        mockChange.mock.calls.filter((call) => call[1].type === 'cancelled')
          .length === 1
      )
        throw new OneKeyLocalError('storage unavailable');
      funding = null;
      return { applied: true, funding };
    },
  );
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown();
  await expect(reservation.release({ retrySafeCancel: true })).rejects.toThrow(
    'storage unavailable',
  );
  expect(getEarnFunding(scope)?.status).toBe('unknown');
  await Promise.all([refreshEarnFunding(scope), refreshEarnFunding(scope)]);
  expect(getEarnFunding(scope)).toBeUndefined();
  expect(reserveEarnFunding(scope)).toBeDefined();
  expect(
    mockChange.mock.calls.filter((call) => call[1].type === 'cancelled'),
  ).toHaveLength(2);
});

it('keeps an attempt locked when a safe cancellation conflicts with persisted funding', async () => {
  const scope = 'conflicting-safe-cancel';
  const funding = { status: 'unknown' };
  mockRead.mockResolvedValue(funding);
  mockChange.mockImplementation(
    async (_scope: string, change: { type: string }) =>
      change.type === 'claim'
        ? { applied: true, funding }
        : { applied: false, funding },
  );
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown();
  await expect(reservation.release({ retrySafeCancel: true })).rejects.toThrow(
    'Unable to release',
  );
  await expect(refreshEarnFunding(scope)).resolves.toEqual(funding);
  expect(getEarnFunding(scope)?.status).toBe('unknown');
  expect(reserveEarnFunding(scope)).toBeUndefined();
  expect(mockChange).toHaveBeenCalledTimes(2);
});

it('exposes a submitted transaction when safe cancellation conflicts', async () => {
  const scope = 'submitted-safe-cancel';
  const pending = { status: 'unknown' };
  const submitted = { status: 'submitted', txId: 'accepted-tx' };
  mockRead.mockResolvedValue(submitted);
  mockChange.mockImplementation(
    async (_scope: string, change: { type: string }) =>
      change.type === 'claim'
        ? { applied: true, funding: pending }
        : { applied: false, funding: submitted },
  );
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown();
  await expect(reservation.release({ retrySafeCancel: true })).rejects.toThrow(
    'Unable to release',
  );
  await expect(refreshEarnFunding(scope)).resolves.toEqual(submitted);
  expect(getEarnFunding(scope)).toEqual(submitted);
  expect(reserveEarnFunding(scope)).toBeUndefined();
});

it('treats an already absent record as a completed safe cancellation', async () => {
  const scope = 'already-cancelled';
  mockChange.mockResolvedValue({ applied: false, funding: null });
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.release({ retrySafeCancel: true });
  expect(reserveEarnFunding(scope)).toBeDefined();
});

it('recovers when cancellation persisted but its response was lost', async () => {
  const scope = 'lost-cancel-response';
  const pending = { status: 'unknown' };
  mockRead.mockResolvedValue(null);
  mockChange
    .mockResolvedValueOnce({ applied: true, funding: pending })
    .mockRejectedValueOnce(new Error('response lost'))
    .mockResolvedValueOnce({ applied: false, funding: null });
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown();
  await expect(reservation.release({ retrySafeCancel: true })).rejects.toThrow(
    'response lost',
  );
  await expect(refreshEarnFunding(scope)).resolves.toBeUndefined();
  expect(reserveEarnFunding(scope)).toBeDefined();
});

it('publishes the fresh read after retrying a safe cancellation', async () => {
  const scope = 'refresh-after-cancel';
  const pending = { status: 'unknown' };
  const replacement = { status: 'submitted', txId: 'new-transaction' };
  mockRead.mockResolvedValue(replacement);
  mockChange
    .mockResolvedValueOnce({ applied: true, funding: pending })
    .mockRejectedValueOnce(new Error('storage unavailable'))
    .mockResolvedValueOnce({ applied: true, funding: null });
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown();
  await expect(reservation.release({ retrySafeCancel: true })).rejects.toThrow(
    'storage unavailable',
  );
  await expect(refreshEarnFunding(scope)).resolves.toEqual(replacement);
  expect(getEarnFunding(scope)).toEqual(replacement);
});

describe('dismissing an unknown send (T5)', () => {
  it('lets go of its own unknown claim and allows a new reservation', async () => {
    const scope = 'abandon-own-claim';
    let attemptId = '';
    const unknown = { status: 'unknown' };
    mockChange.mockImplementation(
      async (_scope: string, change: { type: string; attemptId: string }) => {
        attemptId = change.attemptId;
        return { applied: true, funding: unknown };
      },
    );
    mockAbandonCandidate.mockImplementation(async () => ({ attemptId }));
    mockAbandon.mockResolvedValue({ applied: true, funding: null });
    const reservation = reserveEarnFunding(scope);
    if (!reservation) throw new OneKeyLocalError('Missing reservation');
    await reservation.markUnknown();
    expect(getEarnFunding(scope)).toEqual(unknown);
    expect(reserveEarnFunding(scope)).toBeUndefined();

    const candidate = await getEarnFundingAbandonCandidate(scope);
    expect(candidate).toEqual({ attemptId });
    await expect(abandonEarnFunding(scope, attemptId)).resolves.toEqual({
      applied: true,
      funding: null,
    });
    expect(mockAbandon).toHaveBeenCalledWith(scope, attemptId);
    expect(getEarnFunding(scope)).toBeUndefined();
    // The dismissed attempt no longer reaches storage
    await reservation.markSubmitted('late-tx');
    expect(mockChange).toHaveBeenCalledTimes(1);
    expect(reserveEarnFunding(scope)).toBeDefined();
  });

  it('shows the record as it now is when the background keeps it', async () => {
    const scope = 'abandon-changed-claim';
    const submitted = { status: 'submitted', txId: 'accepted-tx' };
    mockAbandon.mockResolvedValue({ applied: false, funding: submitted });
    await expect(abandonEarnFunding(scope, 'stale-attempt')).resolves.toEqual({
      applied: false,
      funding: submitted,
    });
    expect(getEarnFunding(scope)).toEqual(submitted);
  });

  it('keeps the record when the background cannot write', async () => {
    const scope = 'abandon-storage-failure';
    const unknown = { status: 'unknown' };
    mockRead.mockResolvedValue(unknown);
    await refreshEarnFunding(scope);
    mockAbandon.mockRejectedValue(new OneKeyLocalError('storage unavailable'));
    await expect(abandonEarnFunding(scope, 'attempt')).rejects.toThrow(
      'storage unavailable',
    );
    expect(getEarnFunding(scope)).toEqual(unknown);
  });
});

describe('live funding sends', () => {
  const withNavigator = async (
    navigatorValue: object,
    run: () => Promise<void>,
  ) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: navigatorValue,
    });
    try {
      await run();
    } finally {
      if (previous) Object.defineProperty(globalThis, 'navigator', previous);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  };

  it('counts a send as live from its hold until each hold is released', () =>
    withNavigator({}, async () => {
      const scope = 'live-send';
      const listener = jest.fn();
      const unsubscribe = subscribeEarnFunding(listener);
      const revision = getEarnFundingRevision();
      const first = await holdEarnFundingSend(scope);
      const second = await holdEarnFundingSend(scope);
      expect(isEarnFundingSendHeld(scope)).toBe(true);
      await expect(isEarnFundingSendLive(scope)).resolves.toBe(true);
      expect(isEarnFundingSendHeld('other-scope')).toBe(false);
      first();
      first();
      expect(isEarnFundingSendHeld(scope)).toBe(true);
      second();
      expect(isEarnFundingSendHeld(scope)).toBe(false);
      await expect(isEarnFundingSendLive(scope)).resolves.toBe(false);
      // Rendering surfaces hear about each change
      expect(listener).toHaveBeenCalledTimes(4);
      expect(getEarnFundingRevision()).toBe(revision + 4);
      unsubscribe();
    }));

  it('asks other pages through a shared Web Lock', async () => {
    const scope = 'live-send-elsewhere';
    const request = jest.fn(
      (
        _name: string,
        _options: { mode: string },
        callback: () => Promise<void>,
      ) => callback(),
    );
    const query = jest.fn(async () => ({
      held: [{ name: `onekey-earn-funding-live-send:${scope}` }],
    }));
    await withNavigator({ locks: { request, query } }, async () => {
      const release = await holdEarnFundingSend(scope);
      expect(request).toHaveBeenCalledWith(
        `onekey-earn-funding-live-send:${scope}`,
        { mode: 'shared' },
        expect.any(Function),
      );
      release();
      // This page let go; another one still holds the lock
      expect(isEarnFundingSendHeld(scope)).toBe(false);
      await expect(isEarnFundingSendLive(scope)).resolves.toBe(true);
      query.mockRejectedValueOnce(new Error('unavailable'));
      await expect(isEarnFundingSendLive(scope)).resolves.toBe(false);
    });
  });
});

// PR-30: the send's nonce is kept with the record, so a recheck can tell
// when the transaction and its History replacements can no longer run
describe('the nonce of a funding send', () => {
  it('goes with the submitted transaction', async () => {
    const scope = 'nonce-at-submit';
    mockChange.mockImplementation(async (_scope, change) => ({
      applied: true,
      funding:
        change.type === 'claim'
          ? { status: 'unknown' }
          : { status: 'submitted', txId: '0xa', nonce: 3 },
    }));
    const reservation = reserveEarnFunding(scope);
    if (!reservation) throw new OneKeyLocalError('Missing reservation');
    await reservation.markUnknown();
    await reservation.markSubmitted('0xa', { nonce: 3 });
    expect(mockChange).toHaveBeenLastCalledWith(scope, {
      type: 'submitted',
      attemptId: expect.any(String),
      txId: '0xa',
      nonce: 3,
    });
  });
});
