import { waitForTxFinalStatus } from '@onekeyhq/kit/src/utils/waitForTxFinalStatus';
import { withStakeFundingConfirmation } from '@onekeyhq/kit/src/views/Staking/earnDepositTask/fundedStakeConfirmation';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { EOnChainHistoryTxStatus } from '@onekeyhq/shared/types/history';

import {
  reconcileEarnFundingContinuation,
  reserveEarnFundingContinuation,
} from './earnFundingContinuation';
import {
  completeEarnFunding,
  recoverEarnFundingDestination,
  refreshEarnFunding,
  releaseEarnFunding,
  reserveEarnFunding,
  settleEarnFunding,
} from './earnFundingRegistry';

jest.mock('@onekeyhq/kit/src/utils/waitForTxFinalStatus', () => ({
  waitForTxFinalStatus: jest.fn(),
}));

jest.mock('./earnFundingRegistry', () => ({
  completeEarnFunding: jest.fn(),
  refreshEarnFunding: jest.fn(),
  recoverEarnFundingDestination: jest.fn(),
  releaseEarnFunding: jest.fn(),
  reserveEarnFunding: jest.fn(),
  settleEarnFunding: jest.fn(),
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

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(completeEarnFunding).mockResolvedValue(true);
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
  await expect(reconcileEarnFundingContinuation(scope)).resolves.toBe('failed');
  expect(releaseEarnFunding).toHaveBeenCalledWith('destination', 'deposit-tx');
  expect(completeEarnFunding).not.toHaveBeenCalled();
});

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
