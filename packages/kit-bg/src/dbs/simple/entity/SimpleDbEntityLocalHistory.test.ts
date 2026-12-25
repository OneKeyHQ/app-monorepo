import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { createUntrackedMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';
import { EParseTxType } from '@onekeyhq/shared/types/signatureConfirm';
import { EDecodedTxStatus } from '@onekeyhq/shared/types/tx';

import {
  SimpleDbEntityLocalHistory,
  canPersistLocalHistoryTx,
} from './SimpleDbEntityLocalHistory';

function tx(
  side?: IAccountHistoryTx['privacyChainHistorySide'],
  poolIds?: number[],
): IAccountHistoryTx {
  return {
    id: 'history-id',
    decodedTx: { networkId: getNetworkIdsMap().zec },
    privacyChainHistorySide: side,
    privacyChainHistoryPoolIds: poolIds,
  } as IAccountHistoryTx;
}

describe('local wallet history persistence boundary', () => {
  it('keeps public-side rows and rows without a side marker', () => {
    for (const row of [tx('public', [0]), tx()]) {
      expect(
        canPersistLocalHistoryTx({
          networkId: getNetworkIdsMap().zec,
          tx: row,
        }),
      ).toBe(true);
    }
  });

  it('never persists private, mixed, or unmarked runtime rows', () => {
    for (const row of [
      tx('private', [4]),
      tx('mixed', [0, 4]),
      tx(undefined, []),
      tx(undefined, [0]),
    ]) {
      expect(
        canPersistLocalHistoryTx({
          networkId: getNetworkIdsMap().zec,
          tx: row,
        }),
      ).toBe(false);
    }
  });

  it('does not change persistence rules for other networks', () => {
    expect(
      canPersistLocalHistoryTx({
        networkId: getNetworkIdsMap().btc,
        tx: tx(),
      }),
    ).toBe(true);
  });
});

it('reserves both nonces for a pending self-sponsored revocation', async () => {
  const entity = new SimpleDbEntityLocalHistory();
  const base = tx();
  jest.spyOn(entity, 'getAccountLocalHistoryPendingTxs').mockResolvedValue([
    { ...base, decodedTx: { ...base.decodedTx, nonce: 1 } },
    {
      ...base,
      decodedTx: {
        ...base.decodedTx,
        nonce: 3,
        txParseType: EParseTxType.RevokeDelegation,
      },
    },
  ]);
  await expect(
    entity.getPendingNonceList({ networkId: 'evm--1', accountAddress: '0x1' }),
  ).resolves.toEqual([1, 3, 4]);
});

describe('pending history timestamps', () => {
  it('preserves submission time across refreshes and restores an older journal time', async () => {
    const storage = createUntrackedMemoryStorage(null);
    const entity = new SimpleDbEntityLocalHistory();
    (entity as { appStorage: unknown }).appStorage = {
      getItem: storage.getItem,
      setItem: storage.setItem,
    };
    const params = {
      networkId: getNetworkIdsMap().zec,
      accountAddress: 't1-test',
    };
    const pending = {
      ...tx('public', [0]),
      decodedTx: {
        ...tx().decodedTx,
        status: EDecodedTxStatus.Pending,
        createdAt: 1000,
        updatedAt: 1000,
      },
    };
    await entity.saveLocalHistoryTxs({ ...params, pendingTxs: [pending] });
    await entity.saveLocalHistoryTxs({
      ...params,
      pendingTxs: [
        {
          ...pending,
          decodedTx: { ...pending.decodedTx, createdAt: 2000, updatedAt: 2000 },
        },
      ],
    });
    expect(
      (await entity.getAccountLocalHistoryPendingTxs(params))[0].decodedTx,
    ).toMatchObject({ createdAt: 1000, updatedAt: 1000 });
    await entity.saveLocalHistoryTxs({
      ...params,
      pendingTxs: [
        {
          ...pending,
          decodedTx: { ...pending.decodedTx, createdAt: 500, updatedAt: 500 },
        },
      ],
    });
    expect(
      (await entity.getAccountLocalHistoryPendingTxs(params))[0].decodedTx,
    ).toMatchObject({ createdAt: 500, updatedAt: 500 });
  });
});

describe('batch-updated pending history', () => {
  it('settles independent receipts atomically and keeps the paid fee on a later read', async () => {
    const storage = createUntrackedMemoryStorage(null);
    const createEntity = () => {
      const entity = new SimpleDbEntityLocalHistory();
      Object.assign(entity, { appStorage: storage });
      return entity;
    };
    const entity = createEntity();
    const params = { networkId: 'starknet--mainnet', accountAddress: '0x7' };
    const pending = ['0x10', '0x11'].map((id) => ({
      ...tx(),
      id,
      decodedTx: {
        ...tx().decodedTx,
        networkId: params.networkId,
        txid: id,
        status: EDecodedTxStatus.Pending,
        totalFeeInNative: '2',
      },
    }));
    await entity.saveLocalHistoryTxs({ ...params, pendingTxs: pending });
    await Promise.all(
      pending.map((row) => {
        const settled = {
          ...row,
          decodedTx: {
            ...row.decodedTx,
            status: EDecodedTxStatus.Confirmed,
            totalFeeInNative: '1',
          },
        };
        return entity.batchUpdateLocalHistoryTxs([
          { ...params, confirmedTxs: [settled], confirmedTxsToSave: [settled] },
        ]);
      }),
    );
    const restored = createEntity();
    expect(
      await restored.getAccountLocalHistoryPendingTxs(params),
    ).toHaveLength(0);
    const txs = await restored.getAccountLocalHistoryConfirmedTxs(params);
    expect(txs.map((row) => row.id).toSorted()).toEqual(['0x10', '0x11']);
    expect(txs.every((row) => row.decodedTx.totalFeeInNative === '1')).toBe(
      true,
    );
  });
  it('never persists a private pending row', async () => {
    const setItem = jest.fn(async () => undefined);
    const entity = new SimpleDbEntityLocalHistory();
    (entity as { appStorage: unknown }).appStorage = {
      getItem: async () => null,
      setItem,
    };
    const pendingTx = (side: 'public' | 'private', txid: string) => ({
      ...tx(side, [side === 'public' ? 0 : 4]),
      id: txid,
      decodedTx: {
        ...tx().decodedTx,
        txid,
        status: EDecodedTxStatus.Pending,
      },
    });
    await entity.batchUpdateLocalHistoryTxs([
      {
        networkId: getNetworkIdsMap().zec,
        accountAddress: 't1-test',
        pendingTxs: [
          pendingTx('public', 'public-row-txid'),
          pendingTx('private', 'private-row-txid'),
        ],
      },
    ]);
    const lastWrite = JSON.stringify(setItem.mock.calls.at(-1));
    expect(lastWrite).toContain('public-row-txid');
    expect(lastWrite).not.toContain('private-row-txid');
  });
});

describe('fiat currency of cached rows', () => {
  it('records the given currency on rows that name none', async () => {
    const storage = createUntrackedMemoryStorage(null);
    const entity = new SimpleDbEntityLocalHistory();
    (entity as { appStorage: unknown }).appStorage = {
      getItem: storage.getItem,
      setItem: storage.setItem,
    };
    const row = (id: string, fiatCurrency?: string) =>
      ({
        id,
        fiatCurrency,
        decodedTx: { networkId: getNetworkIdsMap().btc },
      }) as IAccountHistoryTx;
    await entity.setRawData({
      pendingTxs: { key: [row('pending')] },
      confirmedTxs: { key: [row('unknown'), row('known', 'eur')] },
    });

    await entity.stampUnknownFiatCurrency({ fiatCurrency: 'usd' });

    const data = await entity.getRawData();
    expect(data?.pendingTxs.key.map((item) => item.fiatCurrency)).toEqual([
      'usd',
    ]);
    expect(data?.confirmedTxs.key.map((item) => item.fiatCurrency)).toEqual([
      'usd',
      'eur',
    ]);
  });
});

describe('a transaction cached under both the old and the current id', () => {
  const params = { networkId: 'sol--101', accountAddress: 'owner-address' };
  const bucket = accountUtils.buildAccountLocalAssetsKey(params);
  const currentId = (txid: string, $key?: string) =>
    accountUtils.buildLocalHistoryId({ ...params, txid, $key });
  // Ids ended at the owner before they carried the row key.
  const oldId = (txid: string) =>
    `${params.networkId}_${txid}_${params.accountAddress}`;
  const row = (id: string, txid: string, updatedAt: number) =>
    ({
      id,
      decodedTx: {
        networkId: params.networkId,
        txid,
        owner: params.accountAddress,
        status: EDecodedTxStatus.Confirmed,
        updatedAt,
      },
    }) as IAccountHistoryTx;
  const setup = async (rows: IAccountHistoryTx[]) => {
    const storage = createUntrackedMemoryStorage(null);
    const entity = new SimpleDbEntityLocalHistory();
    Object.assign(entity, { appStorage: storage });
    await entity.setRawData({
      pendingTxs: {},
      confirmedTxs: { [bucket]: rows },
    });
    const storedIds = () => {
      const saved = (
        typeof storage.value === 'string'
          ? JSON.parse(storage.value)
          : storage.value
      ) as { data: { confirmedTxs: Record<string, IAccountHistoryTx[]> } };
      return saved.data.confirmedTxs[bucket].map((item) => item.id);
    };
    return { entity, storedIds };
  };

  it('lists the transaction once and keeps the row with the current id', async () => {
    const { entity } = await setup([
      row(currentId('tx-1'), 'tx-1', 3000),
      row(oldId('tx-1'), 'tx-1', 3000),
      row(oldId('tx-2'), 'tx-2', 2000),
      row(currentId('tx-3', 'a'), 'tx-3', 1000),
      row(currentId('tx-3', 'b'), 'tx-3', 1000),
    ]);

    const txs = await entity.getAccountLocalHistoryConfirmedTxs(params);

    expect(txs.map((item) => item.id)).toEqual([
      currentId('tx-1'),
      // A row that is cached under the old id only is still listed.
      oldId('tx-2'),
      // Rows of one transaction that differ by row key are separate rows.
      currentId('tx-3', 'a'),
      currentId('tx-3', 'b'),
    ]);
    await expect(
      entity.getAccountsLocalHistoryConfirmedTxs([params]),
    ).resolves.toHaveLength(4);
  });

  it('removes the old row from storage when the history is next saved', async () => {
    const { entity, storedIds } = await setup([
      row(currentId('tx-1'), 'tx-1', 3000),
      row(oldId('tx-1'), 'tx-1', 3000),
      row(oldId('tx-2'), 'tx-2', 2000),
    ]);

    await entity.batchUpdateLocalHistoryTxs([
      {
        ...params,
        confirmedTxsToSave:
          await entity.getAccountLocalHistoryConfirmedTxs(params),
      },
    ]);
    expect(storedIds()).toEqual([currentId('tx-1'), oldId('tx-2')]);

    // The server returns the second transaction again, now under the current id.
    await entity.saveLocalHistoryConfirmedTxs({
      ...params,
      txs: [row(currentId('tx-2'), 'tx-2', 2000)],
    });
    expect(storedIds()).toEqual([currentId('tx-2'), currentId('tx-1')]);
  });
});
