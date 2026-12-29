/* eslint-disable import/first */

const mockRead = jest.fn<Promise<unknown>, [string]>();
const mockChange = jest.fn<
  Promise<unknown>,
  [string, { type: string; attemptId: string }]
>();
const mockRecoverSwap = jest.fn<Promise<unknown>, [string]>();
const mockRecoverDestination = jest.fn<Promise<unknown>, [string]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnFunding: (scope: string) => mockRead(scope),
      changeEarnFunding: (
        scope: string,
        change: { type: string; attemptId: string },
      ) => mockChange(scope, change),
      recoverEarnSwapFunding: (scope: string) => mockRecoverSwap(scope),
      recoverEarnFundingDestination: (scope: string) =>
        mockRecoverDestination(scope),
    },
  },
}));

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  EarnFundingUnavailableError,
  getEarnFunding,
  getEarnFundingRevision,
  isEarnFundingHeld,
  readHeldEarnFunding,
  refreshEarnFunding,
  reserveEarnFunding,
  subscribeEarnFunding,
} from './earnFundingRegistry';

beforeEach(() => {
  mockRead.mockReset();
  mockChange.mockReset();
  mockRecoverSwap.mockReset();
  mockRecoverDestination.mockReset();
});

const cancelCalls = () =>
  mockChange.mock.calls.filter((call) => call[1].type === 'cancelled');

it('keeps the persisted claim when cancellation cannot be written', async () => {
  const scope = 'failed-cancel';
  let attemptId = '';
  mockChange.mockImplementation(
    async (_scope: string, change: { type: string; attemptId: string }) => {
      if (change.type === 'claim') {
        attemptId = change.attemptId;
        return { applied: true, funding: { status: 'unknown' } };
      }
      expect(change.attemptId).toBe(attemptId);
      throw new OneKeyLocalError('storage unavailable');
    },
  );
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown();
  expect(isEarnFundingHeld(scope)).toBe(true);
  await expect(reservation.release()).rejects.toThrow('storage unavailable');
  expect(getEarnFunding(scope)?.status).toBe('unknown');
  expect(isEarnFundingHeld(scope)).toBe(true);
  expect(reserveEarnFunding(scope)).toBeUndefined();
  expect(cancelCalls()).toHaveLength(1);
  mockChange.mockResolvedValueOnce({ applied: true, funding: null });
  mockRead.mockResolvedValue(null);
  await Promise.all([refreshEarnFunding(scope), refreshEarnFunding(scope)]);
  expect(cancelCalls()).toHaveLength(2);
  expect(cancelCalls()[1][1]).toEqual({ type: 'cancelled', attemptId });
  expect(isEarnFundingHeld(scope)).toBe(false);
});

it('keeps a claim whose cancellation the store turns down', async () => {
  const scope = 'refused-cancel';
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
  await expect(reservation.release()).resolves.toBeUndefined();
  await expect(refreshEarnFunding(scope)).resolves.toEqual(funding);
  expect(isEarnFundingHeld(scope)).toBe(true);
  expect(reserveEarnFunding(scope)).toBeUndefined();
  expect(mockChange).toHaveBeenCalledTimes(2);
});

it('shows the submitted transaction a cancellation finds in its place, which holds the scope', async () => {
  const scope = 'submitted-at-cancel';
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
  await reservation.release();
  expect(getEarnFunding(scope)).toEqual(submitted);
  expect(isEarnFundingHeld(scope)).toBe(true);
  expect(reserveEarnFunding(scope)).toBeUndefined();
});

it('treats an already absent record as a completed cancellation', async () => {
  const scope = 'already-cancelled';
  mockChange.mockResolvedValue({ applied: false, funding: null });
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.release();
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
  await expect(reservation.release()).rejects.toThrow('response lost');
  await expect(refreshEarnFunding(scope)).resolves.toBeUndefined();
  expect(reserveEarnFunding(scope)).toBeDefined();
});

it('publishes what storage holds after a cancellation that failed', async () => {
  const scope = 'refresh-after-cancel';
  const pending = { status: 'unknown' };
  const replacement = { status: 'submitted', txId: 'new-transaction' };
  mockRead.mockResolvedValue(replacement);
  mockChange
    .mockResolvedValueOnce({ applied: true, funding: pending })
    .mockRejectedValueOnce(new Error('storage unavailable'))
    .mockResolvedValueOnce({ applied: false, funding: replacement });
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown();
  await expect(reservation.release()).rejects.toThrow('storage unavailable');
  await expect(refreshEarnFunding(scope)).resolves.toEqual(replacement);
  expect(getEarnFunding(scope)).toEqual(replacement);
});

it('checks alternate scopes at the last durable claim before sending', async () => {
  const scope = 'new-supply';
  const conflictScopes = ['old-supply'];
  mockChange.mockResolvedValue({ applied: false, funding: null });
  const reservation = reserveEarnFunding(scope, { conflictScopes });
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await expect(reservation.markUnknown()).rejects.toBeInstanceOf(
    EarnFundingUnavailableError,
  );
  expect(mockChange).toHaveBeenCalledWith(
    scope,
    expect.objectContaining({ type: 'claim', conflictScopes }),
  );
  await reservation.release();
  expect(isEarnFundingHeld(scope)).toBe(false);
});

it('turns a claim down as unavailable when the store refuses it', async () => {
  const scope = 'refused-claim';
  mockChange.mockResolvedValue({
    applied: false,
    funding: { status: 'submitted', txId: 'other-window' },
  });
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await expect(reservation.markUnknown()).rejects.toBeInstanceOf(
    EarnFundingUnavailableError,
  );
});

describe('a claim with no hash', () => {
  it('holds its scope after this runtime closes the confirmation', async () => {
    const scope = 'open-confirmation';
    const listener = jest.fn();
    const unsubscribe = subscribeEarnFunding(listener);
    const revision = getEarnFundingRevision();
    mockChange.mockResolvedValue({
      applied: true,
      funding: { status: 'unknown', swapTxUuid: 'uuid' },
    });
    const reservation = reserveEarnFunding(scope);
    if (!reservation) throw new OneKeyLocalError('Missing reservation');
    // Reserved, then claimed: a second press is turned away meanwhile
    expect(isEarnFundingHeld(scope)).toBe(true);
    await reservation.markUnknown(undefined, 'uuid');
    expect(isEarnFundingHeld(scope)).toBe(true);
    expect(reserveEarnFunding(scope)).toBeUndefined();
    // The confirmation closed with a send that may be out: the stored claim
    // stays available to the original sender only
    reservation.abandon();
    expect(getEarnFunding(scope)?.status).toBe('unknown');
    expect(isEarnFundingHeld(scope)).toBe(true);
    expect(isEarnFundingHeld('other-scope')).toBe(false);
    expect(reserveEarnFunding(scope)).toBeUndefined();
    // Rendering surfaces hear about each change
    expect(getEarnFundingRevision()).toBeGreaterThan(revision);
    expect(listener).toHaveBeenCalled();
    unsubscribe();
  });

  it.each([
    ['a swap', { swapTxUuid: 'uuid' }, mockRecoverSwap],
    [
      'a deposit',
      { destinationRecovery: { uuid: 'uuid' } },
      mockRecoverDestination,
    ],
  ])(
    'is looked up by the uuid of %s before a press acts on it',
    async (_case, recovery, recover) => {
      const scope = `lost-${Object.keys(recovery)[0]}`;
      const lost = { status: 'unknown', ...recovery };
      const found = { status: 'submitted', txId: 'found-tx' };
      mockRead.mockResolvedValue(lost);
      // Missing evidence must not release the scope.
      recover.mockResolvedValueOnce(lost);
      await expect(readHeldEarnFunding(scope)).resolves.toMatchObject({
        status: 'unknown',
      });
      expect(recover).toHaveBeenCalledWith(scope);
      // Found: it is the pending send it is
      recover.mockResolvedValueOnce(found);
      await expect(readHeldEarnFunding(scope)).resolves.toEqual(found);
      expect(isEarnFundingHeld(scope)).toBe(true);
    },
  );

  it('blocks a second press when the look-up fails', async () => {
    const scope = 'failed-look-up';
    mockRead.mockResolvedValue({ status: 'unknown', swapTxUuid: 'uuid' });
    mockRecoverSwap.mockRejectedValue(new Error('offline'));
    await expect(readHeldEarnFunding(scope)).resolves.toMatchObject({
      status: 'unknown',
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

it('allows UUID recovery without a second claim after a submitted write fails', async () => {
  const scope = 'lost-submit';
  const pending = { status: 'unknown', swapTxUuid: 'signed' };
  const found = { status: 'submitted', txId: 'tx' };
  mockChange
    .mockResolvedValueOnce({ applied: true, funding: pending })
    .mockRejectedValueOnce(new Error('write failed'));
  mockRead.mockResolvedValue(pending);
  mockRecoverSwap.mockResolvedValue(found);
  const reservation = reserveEarnFunding(scope);
  if (!reservation) throw new OneKeyLocalError('Missing reservation');
  await reservation.markUnknown(undefined, 'signed');
  await expect(reservation.markSubmitted('tx')).rejects.toThrow('write failed');
  expect(reserveEarnFunding(scope)).toBeUndefined();
  await expect(readHeldEarnFunding(scope)).resolves.toEqual(found);
  expect(mockRecoverSwap).toHaveBeenCalledWith(scope);
  expect(cancelCalls()).toHaveLength(0);
});
