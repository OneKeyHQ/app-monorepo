import { createIntl } from 'react-intl';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { withStakeFundingConfirmation } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/fundedStakeConfirmation';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';
import { EEarnLabels } from '@onekeyhq/shared/types/staking';
import type { ISendTxOnSuccessData } from '@onekeyhq/shared/types/tx';

import {
  type IEarnFundingTxRead,
  resolveEarnFundingTxOutcome,
} from '../../tasks/earnFundingTxOutcome';

import {
  reconcileEarnFundingContinuation,
  reserveEarnFundingContinuation,
} from './earnFundingContinuation';
import {
  completeEarnFunding,
  holdEarnFundingSend,
  recoverEarnFundingDestination,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  settleEarnFunding,
} from './earnFundingRegistry';
import { createEarnFundingTxReaders } from './earnFundingTxReaders';

jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: { syncEarnFundingReplacements: jest.fn() },
  },
}));

jest.mock('../../tasks/earnFundingTxOutcome', () => ({
  resolveEarnFundingTxOutcome: jest.fn(),
}));

jest.mock('./earnFundingRegistry', () => ({
  completeEarnFunding: jest.fn(),
  holdEarnFundingSend: jest.fn(),
  refreshEarnFunding: jest.fn(),
  recoverEarnFundingDestination: jest.fn(),
  releaseEarnFunding: jest.fn(),
  reserveEarnFunding: jest.fn(),
  settleEarnFunding: jest.fn(),
}));

jest.mock('./earnFundingTxReaders', () => ({
  ...jest.requireActual<typeof import('./earnFundingTxReaders')>(
    './earnFundingTxReaders',
  ),
  createEarnFundingTxReaders: jest.fn(),
}));

const scope = {
  depositKey: 'destination',
  amount: '1.5',
  fundingKey: 'source',
  fundingTxId: 'swap-tx',
  accountId: 'account',
  networkId: 'evm--1',
  accountAddress: '0xaccount',
};

const destinationTx = {
  unsignedTxs: [
    {
      encodedTx: '0x',
      uuid: 'destination-uuid',
      accountId: 'account',
      networkId: 'evm--1',
    },
  ],
};

function makeReservation() {
  return {
    markUnknown: jest.fn(async (): Promise<void> => undefined),
    markSubmitted: jest.fn(async (_txId: string): Promise<void> => undefined),
    markFunded: jest.fn(async (_amount: string): Promise<void> => undefined),
    release: jest.fn(async (): Promise<void> => undefined),
  };
}

const endHold = jest.fn();
const readFundingTx = jest.fn<Promise<IEarnFundingTxRead>, [string]>();

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(completeEarnFunding).mockResolvedValue(true);
  jest.mocked(holdEarnFundingSend).mockImplementation(async () => endHold);
  readFundingTx.mockResolvedValue('unreadable');
  jest.mocked(createEarnFundingTxReaders).mockReturnValue({
    readTx: readFundingTx,
    readConfirmedNonce: jest.fn(),
  });
});

it('does not claim funding for missing, multiple or mismatched destination transactions', async () => {
  const reservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  await expect(guard.beforeSend()).rejects.toThrow(
    'Missing destination transaction identity',
  );
  await expect(
    guard.beforeSend({
      unsignedTxs: [...destinationTx.unsignedTxs, ...destinationTx.unsignedTxs],
    }),
  ).rejects.toThrow('Missing destination transaction identity');
  await expect(
    guard.beforeSend({
      unsignedTxs: [{ ...destinationTx.unsignedTxs[0], accountId: 'other' }],
    }),
  ).rejects.toThrow('Missing destination transaction identity');
  await expect(
    guard.beforeSend({
      unsignedTxs: [{ ...destinationTx.unsignedTxs[0], networkId: 'evm--2' }],
    }),
  ).rejects.toThrow('Missing destination transaction identity');
  await expect(
    guard.beforeSend({
      unsignedTxs: [
        {
          ...destinationTx.unsignedTxs[0],
          approveInfo: {
            owner: '0xaccount',
            spender: '0xspender',
            amount: '1',
          },
        },
      ],
    }),
  ).rejects.toThrow('Missing destination transaction identity');
  expect(reservation.markUnknown).not.toHaveBeenCalled();
});

it.each([EOnChainHistoryTxStatus.Success, EOnChainHistoryTxStatus.Failed])(
  'recovers an unknown destination before reconciling its %s chain status',
  async (status) => {
    const recovery = {
      uuid: 'destination-uuid',
      accountId: scope.accountId,
      networkId: scope.networkId,
      accountAddress: scope.accountAddress,
    };
    jest
      .mocked(refreshEarnFunding)
      .mockResolvedValue({ status: 'unknown', destinationRecovery: recovery });
    jest.mocked(recoverEarnFundingDestination).mockResolvedValue({
      status: 'submitted',
      txId: 'deposit-tx',
      intentAmount: '1.5',
      destinationRecovery: recovery,
    });
    jest.mocked(waitForTxFinalStatus).mockResolvedValue(status);
    if (status === EOnChainHistoryTxStatus.Failed) {
      readFundingTx.mockResolvedValue('reverted');
    }
    await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
      status === EOnChainHistoryTxStatus.Success ? 'confirmed' : 'failed',
    );
    if (status === EOnChainHistoryTxStatus.Success) {
      expect(settleEarnFunding).toHaveBeenCalledWith(
        'destination',
        'deposit-tx',
        '1.5',
      );
      expect(completeEarnFunding).toHaveBeenCalledWith(
        'destination',
        'deposit-tx',
      );
      expect(releaseEarnFunding).not.toHaveBeenCalled();
    } else {
      expect(releaseEarnFunding).toHaveBeenCalledWith(
        'destination',
        'deposit-tx',
      );
      expect(completeEarnFunding).not.toHaveBeenCalled();
    }
  },
);

it('claims the exact source and retains it after broadcast until chain confirmation', async () => {
  const reservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  expect(guard).toBeDefined();
  expect(reserveEarnFunding).toHaveBeenCalledWith('destination', {
    amount: '1.5',
    source: { scope: 'source', txId: 'swap-tx' },
  });
  await guard?.beforeSend(destinationTx);
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.markUnknown).toHaveBeenCalledWith(undefined, undefined, {
    uuid: 'destination-uuid',
    accountId: 'account',
    networkId: 'evm--1',
    accountAddress: '0xaccount',
  });
  expect(completeEarnFunding).not.toHaveBeenCalled();
  await Promise.all([
    guard?.onAccepted('deposit-tx'),
    guard?.onAccepted('deposit-tx'),
  ]);
  expect(reservation.markSubmitted).toHaveBeenCalledTimes(1);
  expect(reservation.markSubmitted).toHaveBeenCalledWith('deposit-tx');
  expect(completeEarnFunding).not.toHaveBeenCalled();
  expect(reservation.release).not.toHaveBeenCalled();
});

it('waits for an in-flight claim before releasing a safely cancelled attempt', async () => {
  let resolveClaim: (() => void) | undefined;
  const reservation = makeReservation();
  reservation.markUnknown.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveClaim = resolve;
      }),
  );
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  const sending = guard.beforeSend(destinationTx);
  const cancellation = guard.onSafeCancel();
  expect(reservation.release).not.toHaveBeenCalled();
  resolveClaim?.();
  await expect(sending).rejects.toThrow('cancelled');
  await cancellation;
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it('waits for the real funding claim before releasing a cancelled pre-action with a safe late result', async () => {
  let resolveClaim: (() => void) | undefined;
  const reservation = makeReservation();
  reservation.markUnknown.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveClaim = resolve;
      }),
  );
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  type INavigation = Parameters<
    typeof withStakeFundingConfirmation
  >[0]['navigationToTxConfirm'];
  let confirmation: Parameters<INavigation>[0] | undefined;
  const navigate = withStakeFundingConfirmation({
    guard,
    intl: createIntl({ locale: 'en' }),
    onFundingError: jest.fn(),
    navigationToTxConfirm: async (params) => {
      confirmation = params;
    },
  });
  await navigate({
    encodedTx: '0x',
    onCancel: () => {
      void guard.onNotStarted();
    },
  });
  if (!confirmation) throw new OneKeyLocalError('Missing confirmation');
  confirmation.onPreActionsLifecycle?.({
    attemptId: 'attempt-a',
    status: 'started',
  });
  confirmation.onCancel?.();
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.release).not.toHaveBeenCalled();
  confirmation.onPreActionsLifecycle?.({
    attemptId: 'attempt-a',
    status: 'noSideEffect',
  });
  await Promise.resolve();
  expect(reservation.release).not.toHaveBeenCalled();
  resolveClaim?.();
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
  expect(reservation.release).toHaveBeenCalledTimes(1);
  expect(reservation.release).toHaveBeenCalledWith({ retrySafeCancel: true });
});

it('does not release funding for an unmatched uncertain pre-action event', async () => {
  const reservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  type INavigation = Parameters<
    typeof withStakeFundingConfirmation
  >[0]['navigationToTxConfirm'];
  let confirmation: Parameters<INavigation>[0] | undefined;
  const navigate = withStakeFundingConfirmation({
    guard,
    intl: createIntl({ locale: 'en' }),
    onFundingError: jest.fn(),
    navigationToTxConfirm: async (params) => {
      confirmation = params;
    },
  });
  await navigate({ encodedTx: '0x' });
  if (!confirmation) throw new OneKeyLocalError('Missing confirmation');
  confirmation.onPreActionsLifecycle?.({
    attemptId: 'orphan',
    status: 'unknown',
  });
  confirmation.onCancel?.();
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(reservation.release).not.toHaveBeenCalled();
});

it('allows retrying the same safe cancellation after a storage failure', async () => {
  const reservation = makeReservation();
  reservation.release.mockRejectedValueOnce(new Error('storage unavailable'));
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  await guard.beforeSend(destinationTx);
  await expect(guard.onSafeCancel()).rejects.toThrow('storage unavailable');
  await expect(guard.onSafeCancel()).resolves.toBeUndefined();
  expect(reservation.release).toHaveBeenCalledTimes(2);
  expect(reservation.release).toHaveBeenCalledWith({ retrySafeCancel: true });
  await expect(guard.onAccepted('late-tx')).rejects.toThrow('cancelled');
});

it('does not release an accepted destination while its transaction is being recorded', async () => {
  let resolveSubmitted: (() => void) | undefined;
  const reservation = makeReservation();
  reservation.markSubmitted.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        resolveSubmitted = resolve;
      }),
  );
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  await guard.beforeSend(destinationTx);
  const accepted = guard.onAccepted('deposit-tx');
  await Promise.resolve();
  await guard.onSafeCancel();
  expect(reservation.release).not.toHaveBeenCalled();
  resolveSubmitted?.();
  await accepted;
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it('settles and consumes only the exact confirmed destination transaction', async () => {
  jest.mocked(refreshEarnFunding).mockResolvedValue({
    status: 'submitted',
    txId: 'deposit-tx',
    intentAmount: '1.5',
  });
  jest
    .mocked(waitForTxFinalStatus)
    .mockResolvedValue(EOnChainHistoryTxStatus.Success);
  await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
    'confirmed',
  );
  expect(waitForTxFinalStatus).toHaveBeenCalledWith({
    accountId: 'account',
    networkId: 'evm--1',
    txid: 'deposit-tx',
    expectedAccountAddress: '0xaccount',
  });
  expect(settleEarnFunding).toHaveBeenCalledWith(
    'destination',
    'deposit-tx',
    '1.5',
  );
  expect(completeEarnFunding).toHaveBeenCalledWith('destination', 'deposit-tx');
});

it('releases only a definitively failed destination, retaining the source', async () => {
  jest.mocked(refreshEarnFunding).mockResolvedValue({
    status: 'submitted',
    txId: 'deposit-tx',
    intentAmount: '1.5',
  });
  jest
    .mocked(waitForTxFinalStatus)
    .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
  readFundingTx.mockResolvedValue('reverted');
  await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe('failed');
  expect(readFundingTx).toHaveBeenCalledWith('deposit-tx');
  expect(releaseEarnFunding).toHaveBeenCalledWith('destination', 'deposit-tx');
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it.each(['unreadable', 'pending'] as const)(
  'keeps the deposit protected when History reports failure and the chain read is %s',
  async (chainRead) => {
    jest.mocked(refreshEarnFunding).mockResolvedValue({
      status: 'submitted',
      txId: 'deposit-tx',
      intentAmount: '1.5',
    });
    jest
      .mocked(waitForTxFinalStatus)
      .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
    readFundingTx.mockResolvedValue(chainRead);

    await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
      'pending',
    );
    expect(readFundingTx).toHaveBeenCalledWith('deposit-tx');
    expect(releaseEarnFunding).not.toHaveBeenCalled();
    expect(settleEarnFunding).not.toHaveBeenCalled();
    expect(completeEarnFunding).not.toHaveBeenCalled();
  },
);

it('keeps an unresolved transaction locked and rejects a different txid', async () => {
  jest.mocked(refreshEarnFunding).mockResolvedValue({
    status: 'submitted',
    txId: 'deposit-tx',
    intentAmount: '1.5',
  });
  jest.mocked(waitForTxFinalStatus).mockResolvedValue(undefined);
  await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
    'pending',
  );
  await expect(
    reconcileEarnFundingContinuation({ ...scope, expectedTxId: 'other' }),
  ).resolves.toBe('pending');
  expect(waitForTxFinalStatus).toHaveBeenCalledTimes(1);
  expect(releaseEarnFunding).not.toHaveBeenCalled();
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it('accepts the same EVM destination hash with different casing', async () => {
  jest.mocked(refreshEarnFunding).mockResolvedValue({
    status: 'submitted',
    txId: '0xabc',
    intentAmount: '1.5',
  });
  jest
    .mocked(waitForTxFinalStatus)
    .mockResolvedValue(EOnChainHistoryTxStatus.Success);
  await expect(
    reconcileEarnFundingContinuation({ ...scope, expectedTxId: '0xABC' }),
  ).resolves.toBe('confirmed');
  expect(completeEarnFunding).toHaveBeenCalledWith('destination', '0xabc');
});

it('refuses a missing destination txid and keeps the source receipt', async () => {
  const reservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  await guard.beforeSend(destinationTx);
  await expect(guard.onAccepted('  ')).rejects.toThrow(
    'Missing destination transaction ID',
  );
  expect(reservation.release).not.toHaveBeenCalled();
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

it('only releases a not-started operation before its send guard begins', async () => {
  const reservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const first = reserveEarnFundingContinuation(scope);
  if (!first) throw new OneKeyLocalError('Missing reservation');
  await first.onNotStarted();
  expect(reservation.release).toHaveBeenCalledTimes(1);
  await expect(first.beforeSend(destinationTx)).rejects.toThrow('cancelled');

  const nextReservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(nextReservation);
  const second = reserveEarnFundingContinuation(scope);
  if (!second) throw new OneKeyLocalError('Missing reservation');
  await second.beforeSend(destinationTx);
  await second.onNotStarted();
  expect(nextReservation.release).not.toHaveBeenCalled();
});

it('holds the destination send from before its claim until it is accepted', async () => {
  const reservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  reservation.markUnknown.mockImplementation(async () => {
    // The claim is only written once other windows can see the send
    expect(holdEarnFundingSend).toHaveBeenCalledWith('destination');
  });
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  await guard.beforeSend(destinationTx);
  expect(reservation.markUnknown).toHaveBeenCalledTimes(1);
  expect(endHold).not.toHaveBeenCalled();
  await guard.onAccepted('deposit-tx');
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  expect(endHold).toHaveBeenCalledTimes(1);
  await guard.onAccepted('deposit-tx');
  expect(endHold).toHaveBeenCalledTimes(1);
});

it.each(['onUncertain', 'onSafeCancel', 'onNotStarted'] as const)(
  'stops holding the destination send when the confirmation settles by %s',
  async (settle) => {
    const reservation = makeReservation();
    jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
    const guard = reserveEarnFundingContinuation(scope);
    if (!guard) throw new OneKeyLocalError('Missing reservation');
    await guard.beforeSend(destinationTx);
    expect(endHold).not.toHaveBeenCalled();
    await guard[settle]();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    // An unknown claim left behind is no longer a send under way (T5)
    expect(endHold).toHaveBeenCalledTimes(1);
  },
);

it('stops holding the destination send when its claim cannot be written', async () => {
  const reservation = makeReservation();
  reservation.markUnknown.mockRejectedValue(
    new OneKeyLocalError('storage unavailable'),
  );
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  await expect(guard.beforeSend(destinationTx)).rejects.toThrow(
    'storage unavailable',
  );
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  expect(endHold).toHaveBeenCalledTimes(1);
});

it('does not hold a send for a confirmation that never reached its guard', async () => {
  const reservation = makeReservation();
  jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
  const guard = reserveEarnFundingContinuation(scope);
  if (!guard) throw new OneKeyLocalError('Missing reservation');
  await guard.onNotStarted();
  expect(holdEarnFundingSend).not.toHaveBeenCalled();
});

// PR-30 (G3.7): History's speed-ups and cancels of a destination deposit
// share its nonce, and the one the chain ran decides the record
describe('a destination deposit History sped up or cancelled', () => {
  const replaced = {
    status: 'submitted' as const,
    txId: 'deposit-tx',
    intentAmount: '1.5',
    replacements: [
      { txId: 'deposit-fast' },
      { txId: 'deposit-cancel', cancel: true as const },
    ],
    nonce: 3,
  };
  const nonceOnly = {
    status: 'submitted' as const,
    txId: 'deposit-tx',
    intentAmount: '1.5',
    nonce: 3,
  };

  it('settles and completes with the speed-up that ran', async () => {
    jest.mocked(refreshEarnFunding).mockResolvedValue(replaced);
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'executed', txId: 'deposit-fast' });
    await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
      'confirmed',
    );
    expect(resolveEarnFundingTxOutcome).toHaveBeenCalledWith(
      expect.objectContaining({ state: replaced }),
    );
    expect(settleEarnFunding).toHaveBeenCalledWith(
      'destination',
      'deposit-fast',
      '1.5',
    );
    expect(completeEarnFunding).toHaveBeenCalledWith(
      'destination',
      'deposit-fast',
    );
    expect(waitForTxFinalStatus).not.toHaveBeenCalled();
    expect(releaseEarnFunding).not.toHaveBeenCalled();
  });

  it.each([
    { type: 'reverted', txId: 'deposit-fast' },
    { type: 'cancelled', txId: 'deposit-cancel' },
    { type: 'nonceConsumed' },
  ] as const)('releases by its own hash when $type', async (outcome) => {
    jest.mocked(refreshEarnFunding).mockResolvedValue(replaced);
    jest.mocked(resolveEarnFundingTxOutcome).mockResolvedValue(outcome);
    await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
      'failed',
    );
    expect(releaseEarnFunding).toHaveBeenCalledWith(
      'destination',
      'deposit-tx',
    );
    expect(settleEarnFunding).not.toHaveBeenCalled();
    expect(completeEarnFunding).not.toHaveBeenCalled();
  });

  it("waits while none has run, never by a replaced hash's history", async () => {
    jest
      .mocked(refreshEarnFunding)
      .mockResolvedValueOnce(nonceOnly)
      .mockResolvedValueOnce(replaced);
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'pending' });
    await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
      'pending',
    );
    expect(waitForTxFinalStatus).not.toHaveBeenCalled();
    expect(releaseEarnFunding).not.toHaveBeenCalled();
    expect(settleEarnFunding).not.toHaveBeenCalled();
  });

  it('completes an unreplaced nonce-tracked deposit once History confirms success, without waiting on L1 finality', async () => {
    jest.mocked(refreshEarnFunding).mockResolvedValue(nonceOnly);
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'pending' });
    jest
      .mocked(waitForTxFinalStatus)
      .mockResolvedValue(EOnChainHistoryTxStatus.Success);

    await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
      'confirmed',
    );
    expect(settleEarnFunding).toHaveBeenCalledWith(
      'destination',
      'deposit-tx',
      '1.5',
    );
    expect(releaseEarnFunding).not.toHaveBeenCalled();
  });

  it('keeps an unreplaced nonce-tracked deposit protected when History reports Failed before the revert is finalized', async () => {
    jest.mocked(refreshEarnFunding).mockResolvedValue(nonceOnly);
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'pending' });
    jest
      .mocked(waitForTxFinalStatus)
      .mockResolvedValue(EOnChainHistoryTxStatus.Failed);
    readFundingTx.mockResolvedValue('unreadable');

    await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe(
      'pending',
    );
    expect(readFundingTx).toHaveBeenCalledWith('deposit-tx');
    expect(settleEarnFunding).not.toHaveBeenCalled();
    expect(releaseEarnFunding).not.toHaveBeenCalled();
  });

  it("syncs History's replacements of its own record", async () => {
    jest.mocked(refreshEarnFunding).mockResolvedValue(replaced);
    jest
      .mocked(resolveEarnFundingTxOutcome)
      .mockResolvedValue({ type: 'pending' });
    const syncFundingReplacements = jest
      .spyOn(backgroundApiProxy.serviceStaking, 'syncEarnFundingReplacements')
      .mockResolvedValue({ funding: null, whole: false });
    await reconcileEarnFundingContinuation(scope);
    const [[{ syncReplacements }]] = jest.mocked(resolveEarnFundingTxOutcome)
      .mock.calls;
    await syncReplacements();
    expect(syncFundingReplacements).toHaveBeenCalledWith('destination');
  });
});

// PR-30: the nonce the wallet signed the destination with stays on its
// record, never the one an external wallet was only offered
it.each([
  ['keeps', 'account', { nonce: 4 }],
  ["never keeps an external wallet's", 'external--evm--0xaccount', undefined],
])(
  '%s nonce for the accepted destination',
  async (_case, accountId, options) => {
    const reservation = makeReservation();
    jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
    const guard = reserveEarnFundingContinuation({ ...scope, accountId });
    if (!guard) throw new OneKeyLocalError('Missing reservation');
    await guard.beforeSend({
      unsignedTxs: [{ ...destinationTx.unsignedTxs[0], accountId }],
    });
    guard.onSent([
      {
        signedTx: { txid: 'deposit-tx', rawTx: '', encodedTx: null },
        decodedTx: { nonce: 4 },
      } as ISendTxOnSuccessData,
    ]);
    await guard.onAccepted('deposit-tx');
    expect(reservation.markSubmitted.mock.calls).toEqual([
      options ? ['deposit-tx', options] : ['deposit-tx'],
    ]);
  },
);

// #99: the stake order a destination reports to stays with its claim, so a
// send recovered after a restart can still report it; a field its record
// refuses would fail the claim, so it stays out
it.each([
  [
    'keeps',
    {
      orderId: 'order-1',
      label: EEarnLabels.Stake,
      protocol: 'lido',
      tags: ['lido-eth'],
    },
    {
      orderId: 'order-1',
      label: EEarnLabels.Stake,
      protocol: 'lido',
      tags: ['lido-eth'],
    },
  ],
  [
    'leaves refused fields out of',
    {
      orderId: 'order-1',
      label: EEarnLabels.Stake,
      protocol: ' ',
      tags: Array.from({ length: 17 }, (_, index) => `tag-${index}`),
    },
    { orderId: 'order-1', label: EEarnLabels.Stake },
  ],
])(
  '%s the stake order of the destination claim',
  async (_case, stakingInfo, order) => {
    const reservation = makeReservation();
    jest.mocked(reserveEarnFunding).mockReturnValue(reservation);
    const guard = reserveEarnFundingContinuation(scope);
    if (!guard) throw new OneKeyLocalError('Missing reservation');
    await guard.beforeSend({
      unsignedTxs: [{ ...destinationTx.unsignedTxs[0], stakingInfo }],
    });
    expect(reservation.markUnknown).toHaveBeenCalledWith(undefined, undefined, {
      uuid: 'destination-uuid',
      accountId: 'account',
      networkId: 'evm--1',
      accountAddress: '0xaccount',
      order,
    });
  },
);
