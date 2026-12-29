import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { createUntrackedMemoryStorage } from '@onekeyhq/shared/src/test-utils/mocks/memoryStorage';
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
