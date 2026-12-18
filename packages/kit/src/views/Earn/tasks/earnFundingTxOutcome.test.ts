import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { IEarnFundingState } from '@onekeyhq/shared/types/earn/funding';

import { resolveEarnFundingTxOutcome } from './earnFundingTxOutcome';

import type { IEarnFundingTxRead } from './earnFundingTxOutcome';

const reader = (...rounds: Record<string, IEarnFundingTxRead>[]) => {
  const counts = new Map<string, number>();
  return jest.fn(async (txId: string) => {
    const round = counts.get(txId) ?? 0;
    counts.set(txId, round + 1);
    return rounds[Math.min(round, rounds.length - 1)][txId] ?? 'pending';
  });
};

const sped = {
  status: 'submitted' as const,
  txId: '0xa',
  replacements: [{ txId: '0xb' }, { txId: '0xc', cancel: true as const }],
  nonce: 7,
};

const synced = (funding: IEarnFundingState | null = sped, whole = true) =>
  jest.fn(async () => ({ funding, whole }));

// PR-30: a record follows its transaction through History's speed-ups and
// cancels; one outcome per nonce decides it
describe('the outcome of a replaced funding transaction', () => {
  it.each([
    [
      'a speed-up ran',
      { '0xb': 'executed' },
      { type: 'executed', txId: '0xb' },
    ],
    [
      'the original ran',
      { '0xa': 'executed' },
      { type: 'executed', txId: '0xa' },
    ],
    [
      'the action reverted',
      { '0xb': 'reverted' },
      { type: 'reverted', txId: '0xb' },
    ],
    [
      'a cancel landed',
      { '0xc': 'executed' },
      { type: 'cancelled', txId: '0xc' },
    ],
    [
      'a cancel reverted',
      { '0xc': 'reverted' },
      { type: 'cancelled', txId: '0xc' },
    ],
    [
      'two of them show a receipt',
      { '0xa': 'executed', '0xb': 'executed' },
      { type: 'pending' },
    ],
  ] as const)('reads %s', async (_case, round, expected) => {
    const readConfirmedNonce = jest.fn(async () => 8);
    const syncReplacements = synced();
    await expect(
      resolveEarnFundingTxOutcome({
        state: sped,
        readTx: reader(round),
        readConfirmedNonce,
        syncReplacements,
      }),
    ).resolves.toEqual(expected);
    expect(syncReplacements).not.toHaveBeenCalled();
    expect(readConfirmedNonce).not.toHaveBeenCalled();
  });

  it('rules the send out only after History, the nonce and a second read agree', async () => {
    const readTx = reader({});
    await expect(
      resolveEarnFundingTxOutcome({
        state: sped,
        readTx,
        readConfirmedNonce: async () => 8,
        syncReplacements: synced(),
      }),
    ).resolves.toEqual({ type: 'nonceConsumed' });
    expect(readTx).toHaveBeenCalledTimes(6);
  });

  it('reads a speed-up History had but the record missed', async () => {
    const readTx = reader({ '0xd': 'executed' });
    await expect(
      resolveEarnFundingTxOutcome({
        state: { txId: '0xa' },
        readTx,
        readConfirmedNonce: async () => 8,
        syncReplacements: synced({
          ...sped,
          replacements: [{ txId: '0xd' }],
        }),
      }),
    ).resolves.toEqual({ type: 'executed', txId: '0xd' });
  });

  it('reads a hash once whatever its case, so one receipt never counts twice', async () => {
    const readTx = jest.fn(
      async (txId: string): Promise<IEarnFundingTxRead> =>
        txId.toLowerCase() === '0xa' ? 'executed' : 'pending',
    );
    await expect(
      resolveEarnFundingTxOutcome({
        state: {
          ...sped,
          replacements: [{ txId: '0xA' }, ...sped.replacements],
        },
        readTx,
        readConfirmedNonce: async () => 8,
        syncReplacements: synced(),
      }),
    ).resolves.toEqual({ type: 'executed', txId: '0xa' });
    expect(readTx).toHaveBeenCalledTimes(3);
  });

  it('takes a receipt that arrives on the second read', async () => {
    await expect(
      resolveEarnFundingTxOutcome({
        state: sped,
        readTx: reader({}, { '0xb': 'executed' }),
        readConfirmedNonce: async () => 8,
        syncReplacements: synced(),
      }),
    ).resolves.toEqual({ type: 'executed', txId: '0xb' });
  });

  it.each([
    ['the nonce is still open', synced(), async () => 7],
    [
      'the nonce read fails',
      synced(),
      async () => Promise.reject(new OneKeyLocalError('rpc')),
    ],
    [
      'no nonce is known',
      synced({ ...sped, nonce: undefined }),
      async () => 99,
    ],
    ['History was not read whole', synced(sped, false), async () => 99],
    [
      'History could not be read',
      jest.fn(async () => Promise.reject(new OneKeyLocalError('storage'))),
      async () => 99,
    ],
    [
      'the record moved on',
      synced({ status: 'funded', txId: '0xa', receivedAmount: '1' }),
      async () => 99,
    ],
    [
      'the record holds another send',
      synced({ ...sped, txId: '0xe' }),
      async () => 99,
    ],
  ])('waits when %s', async (_case, syncReplacements, readConfirmedNonce) => {
    await expect(
      resolveEarnFundingTxOutcome({
        state: sped,
        readTx: reader({}),
        readConfirmedNonce,
        syncReplacements,
      }),
    ).resolves.toEqual({ type: 'pending' });
  });

  it('treats a failed receipt read as no receipt', async () => {
    const readTx = jest.fn(async (txId: string) => {
      if (txId === '0xa') throw new OneKeyLocalError('rpc');
      return 'pending' as const;
    });
    await expect(
      resolveEarnFundingTxOutcome({
        state: { txId: '0xa' },
        readTx,
        readConfirmedNonce: async () => 7,
        syncReplacements: synced(),
      }),
    ).resolves.toEqual({ type: 'pending' });
  });

  // The receipt a node failed to read may be the one that took the nonce:
  // ruling the send out then would let go of funds it spent
  it.each([
    [
      'fails',
      async (txId: string): Promise<IEarnFundingTxRead> => {
        if (txId === '0xb') throw new OneKeyLocalError('rpc');
        return 'pending';
      },
    ],
    [
      'cannot tell',
      async (txId: string): Promise<IEarnFundingTxRead> =>
        txId === '0xb' ? 'unreadable' : 'pending',
    ],
  ])(
    'waits after the nonce moved on when a receipt read %s',
    async (_case, read) => {
      const readTx = jest.fn(read);
      await expect(
        resolveEarnFundingTxOutcome({
          state: sped,
          readTx,
          readConfirmedNonce: async () => 8,
          syncReplacements: synced(),
        }),
      ).resolves.toEqual({ type: 'pending' });
      expect(readTx).toHaveBeenCalledTimes(6);
    },
  );

  it('still takes a receipt read beside one that failed', async () => {
    const readTx = jest.fn(async (txId: string) => {
      if (txId === '0xa') throw new OneKeyLocalError('rpc');
      return txId === '0xb' ? ('executed' as const) : ('pending' as const);
    });
    await expect(
      resolveEarnFundingTxOutcome({
        state: sped,
        readTx,
        readConfirmedNonce: async () => 8,
        syncReplacements: synced(),
      }),
    ).resolves.toEqual({ type: 'executed', txId: '0xb' });
  });

  it('records sanitized workflowDiagnostic warnings when receipt, replacement, or finalized nonce reads throw', async () => {
    const spy = jest.spyOn(defaultLogger.staking.page, 'workflowDiagnostic');
    const rpcErr = Object.assign(new OneKeyLocalError('secret 0xdeadbeef'), {
      code: -32_602,
    });
    try {
      await expect(
        resolveEarnFundingTxOutcome({
          state: { txId: '0xsecretTxHash' },
          networkId: 'evm--59144',
          readTx: async () => {
            throw rpcErr;
          },
          syncReplacements: async () => {
            throw rpcErr;
          },
          readConfirmedNonce: async () => 10,
        }),
      ).resolves.toEqual({ type: 'pending' });

      await expect(
        resolveEarnFundingTxOutcome({
          state: { txId: '0xsecretTxHash' },
          networkId: 'evm--59144',
          readTx: async () => 'pending',
          syncReplacements: synced({
            status: 'submitted',
            txId: '0xsecretTxHash',
            nonce: 5,
          }),
          readConfirmedNonce: async () => {
            throw rpcErr;
          },
        }),
      ).resolves.toEqual({ type: 'pending' });

      expect(spy).toHaveBeenCalledWith(
        {
          flow: 'funding',
          step: 'resolveEarnFundingTxOutcome',
          reason: 'readTxFailed',
          networkId: 'evm--59144',
        },
        rpcErr,
      );
      expect(spy).toHaveBeenCalledWith(
        {
          flow: 'funding',
          step: 'resolveEarnFundingTxOutcome',
          reason: 'syncReplacementsFailed',
          networkId: 'evm--59144',
        },
        rpcErr,
      );
      expect(spy).toHaveBeenCalledWith(
        {
          flow: 'funding',
          step: 'resolveEarnFundingTxOutcome',
          reason: 'readFinalizedNonceFailed',
          networkId: 'evm--59144',
        },
        rpcErr,
      );
    } finally {
      spy.mockRestore();
    }
  });
});
