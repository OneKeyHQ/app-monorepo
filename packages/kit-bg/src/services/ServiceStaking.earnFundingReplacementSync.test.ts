import type { IEarnFundingState } from '@onekeyhq/shared/types/earn/funding';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EDecodedTxStatus, EReplaceTxType } from '@onekeyhq/shared/types/tx';

import ServiceStaking from './ServiceStaking';

const history = (
  id: string,
  txid: string,
  extra: Partial<IAccountHistoryTx> = {},
): IAccountHistoryTx => ({
  id,
  decodedTx: {
    txid,
    owner: '0xowner',
    signer: '0xowner',
    nonce: 7,
    actions: [],
    status: EDecodedTxStatus.Pending,
    networkId: 'evm--1',
    accountId: 'account',
    extraInfo: null,
  },
  ...extra,
});

const submitted: IEarnFundingState = {
  status: 'submitted',
  txId: '0xA',
  destinationRecovery: {
    uuid: 'uuid',
    accountId: 'account',
    networkId: 'evm--1',
    accountAddress: '0xowner',
  },
};

// PR-30: a record recovered after a restart, or one that missed a History
// update, reads History's speed-ups and cancels before its send is ruled out
describe('syncing History replacements into a funding record', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });
  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  const setup = (
    funding: IEarnFundingState | null,
    histories: IAccountHistoryTx[],
  ) => {
    let state = funding;
    const recordReplacement = jest.fn(
      async (change: {
        prevTxId: string;
        nextTxId: string;
        cancel?: boolean;
      }) => {
        if (state?.status !== 'submitted') return [];
        state = {
          ...state,
          replacements: [
            ...(state.replacements ?? []),
            change.cancel
              ? { txId: change.nextTxId, cancel: true as const }
              : { txId: change.nextTxId },
          ],
        };
        return ['scope'];
      },
    );
    const recordNonce = jest.fn(
      async (_scope: string, _txId: string, nonce: number) => {
        if (state?.status === 'submitted' && state.nonce === undefined)
          state = { ...state, nonce };
      },
    );
    const service = new ServiceStaking({
      backgroundApi: {
        serviceAccount: { getAccountXpub: jest.fn(async () => undefined) },
        simpleDb: {
          localHistory: {
            getAccountLocalHistoryPendingTxs: jest.fn(async () =>
              histories.filter(
                (item) => item.decodedTx.status === EDecodedTxStatus.Pending,
              ),
            ),
            getAccountLocalHistoryConfirmedTxs: jest.fn(async () =>
              histories.filter(
                (item) => item.decodedTx.status !== EDecodedTxStatus.Pending,
              ),
            ),
          },
        },
      },
    });
    Reflect.set(service, 'earnFunding', {
      getFunding: jest.fn(async () => state),
      recordReplacement,
      recordNonce,
    });
    return { service, recordReplacement, recordNonce };
  };

  it('follows the whole chain, keeps a cancel and reads the nonce', async () => {
    const dropped = history('h1', '0xa', { replacedNextId: 'h2' });
    dropped.decodedTx.status = EDecodedTxStatus.Dropped;
    const { service, recordReplacement, recordNonce } = setup(submitted, [
      dropped,
      history('h2', '0xB', {
        replacedPrevId: 'h1',
        replacedNextId: 'h3',
        replacedType: EReplaceTxType.SpeedUp,
      }),
      history('h3', '0xC', {
        replacedPrevId: 'h2',
        replacedType: EReplaceTxType.Cancel,
      }),
    ]);
    await expect(service.syncEarnFundingReplacements('scope')).resolves.toEqual(
      {
        funding: {
          ...submitted,
          nonce: 7,
          replacements: [{ txId: '0xB' }, { txId: '0xC', cancel: true }],
        },
        whole: true,
      },
    );
    expect(recordReplacement.mock.calls.map(([change]) => change)).toEqual([
      { networkId: 'evm--1', prevTxId: '0xa', nextTxId: '0xB', cancel: false },
      { networkId: 'evm--1', prevTxId: '0xB', nextTxId: '0xC', cancel: true },
    ]);
    expect(recordNonce).toHaveBeenCalledWith('scope', '0xA', 7);
  });

  it('is whole for a transaction History never replaced', async () => {
    const { service } = setup(submitted, [history('h1', '0xa')]);
    await expect(service.syncEarnFundingReplacements('scope')).resolves.toEqual(
      {
        funding: { ...submitted, nonce: 7 },
        whole: true,
      },
    );
  });

  it.each([
    ['History lost a link', [history('h1', '0xa', { replacedNextId: 'h2' })]],
    ['History does not hold the transaction', [history('h9', '0xf')]],
    [
      'the record holds a hash that replaced an earlier one',
      [
        history('h0', '0x0', { replacedNextId: 'h1' }),
        history('h1', '0xa', { replacedPrevId: 'h0' }),
      ],
    ],
    [
      'the chain is longer than a record keeps',
      Array.from({ length: 10 }, (_, index) =>
        history(`h${index}`, `0x${index === 0 ? 'a' : index}`, {
          replacedNextId: `h${index + 1}`,
        }),
      ),
    ],
  ])('is not whole when %s', async (_case, histories) => {
    const { service } = setup(submitted, histories);
    await expect(service.syncEarnFundingReplacements('scope')).resolves.toEqual(
      expect.objectContaining({ whole: false }),
    );
  });

  // An external wallet may sign with another nonce than the one OneKey
  // suggested, so History's nonce never rules its send out
  it('records links but no nonce for an external wallet', async () => {
    const external: IEarnFundingState = {
      ...submitted,
      destinationRecovery: {
        uuid: 'uuid',
        accountId: 'external--evm--0xowner',
        networkId: 'evm--1',
        accountAddress: '0xowner',
      },
    };
    const { service, recordReplacement, recordNonce } = setup(external, [
      history('h1', '0xa', { replacedNextId: 'h2' }),
      history('h2', '0xb', {
        replacedPrevId: 'h1',
        replacedType: EReplaceTxType.SpeedUp,
      }),
    ]);
    await expect(service.syncEarnFundingReplacements('scope')).resolves.toEqual(
      {
        funding: { ...external, replacements: [{ txId: '0xb' }] },
        whole: false,
      },
    );
    expect(recordReplacement).toHaveBeenCalledTimes(1);
    expect(recordNonce).not.toHaveBeenCalled();
  });

  it('is not whole when a link could not be stored', async () => {
    const { service, recordReplacement } = setup(submitted, [
      history('h1', '0xa', { replacedNextId: 'h2' }),
      history('h2', '0xb', { replacedPrevId: 'h1' }),
    ]);
    recordReplacement.mockResolvedValueOnce([]);
    await expect(service.syncEarnFundingReplacements('scope')).resolves.toEqual(
      expect.objectContaining({ whole: false }),
    );
  });

  it.each([
    ['no submitted record', null],
    [
      'a funded record',
      { status: 'funded', txId: '0xa', receivedAmount: '1' } as const,
    ],
    [
      'a non-EVM record',
      {
        ...submitted,
        destinationRecovery: {
          uuid: 'uuid',
          accountId: 'account',
          networkId: 'sol--101',
          accountAddress: 'owner',
        },
      },
    ],
  ])('reads nothing for %s', async (_case, funding) => {
    const { service, recordReplacement } = setup(funding, [
      history('h1', '0xa'),
    ]);
    await expect(service.syncEarnFundingReplacements('scope')).resolves.toEqual(
      {
        funding,
        whole: false,
      },
    );
    expect(recordReplacement).not.toHaveBeenCalled();
  });
});
