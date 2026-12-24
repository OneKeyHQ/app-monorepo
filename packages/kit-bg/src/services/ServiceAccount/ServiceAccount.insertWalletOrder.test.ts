import 'fake-indexeddb/auto';

import appGlobals from '@onekeyhq/shared/src/appGlobals';

import { LocalDbIndexed } from '../../dbs/local/indexed/LocalDbIndexed';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';

import ServiceAccount from './ServiceAccount';

import type { IDBWallet } from '../../dbs/local/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () => (_target: unknown, _key: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

let mockDb: LocalDbIndexed;
jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  get default() {
    return mockDb;
  },
}));

const bucket = EIndexedDBBucketNames.account;
const walletStore = ELocalDBStoreNames.Wallet as const;

// Ids as in the app: type, device and, for a hidden wallet, its passphrase.
const buildWallet = (id: string, walletNo: number, isTemp = false) => {
  const [type, associatedDevice, passphraseState] = id.split('-');
  return {
    id,
    name: id,
    type,
    associatedDevice: type === 'hd' ? undefined : associatedDevice,
    passphraseState,
    walletNo,
    isTemp,
    backuped: true,
    accounts: [],
    nextIds: {},
  } as IDBWallet;
};
const addWallets = (records: IDBWallet[]) =>
  mockDb.withTransaction(bucket, async (tx) => {
    await mockDb.txAddRecords({ tx, name: walletStore, records });
  });

// What the wallet list shows: every wallet with its hidden wallets.
const getList = async () => {
  const { wallets } = await mockDb.getWallets({
    nestedHiddenWallets: true,
    ignoreEmptySingletonWalletAccounts: true,
  });
  return wallets.map(({ id, hiddenWallets = [] }) =>
    [id, ...hiddenWallets.map((wallet) => wallet.id.split('-')[2])].join(' '),
  );
};

describe('insertWalletOrder', () => {
  const service = Object.create(ServiceAccount.prototype) as ServiceAccount;
  const insert = (
    target: string,
    start?: string,
    end?: string,
    parent?: string,
  ) =>
    service.insertWalletOrder({
      targetWalletId: target,
      startWalletId: start,
      endWalletId: end,
      parentWalletId: parent,
    });
  // Drops a hidden wallet of the first group between the wallets around it.
  const drop = (target: string, start = '', end = '') =>
    insert(
      `hw-one-${target}`,
      start && `hw-one-${start}`,
      end && `hw-one-${end}`,
      'hw-one',
    );
  const getGroup = async () => (await getList())[0];

  beforeAll(() => {
    jest.replaceProperty(appGlobals, '$backgroundApiProxy', {
      serviceKeylessCloudSync: {
        hydrateKeylessSyncCredentialFromStorageIfNeeded: async () => undefined,
      },
    } as unknown as typeof appGlobals.$backgroundApiProxy);
    mockDb = new LocalDbIndexed();
  });

  beforeEach(async () => {
    const { wallets } = await mockDb.getAllWallets();
    await mockDb.withTransaction(bucket, (tx) =>
      mockDb.txRemoveRecords({
        tx,
        name: walletStore,
        ids: wallets
          .map(({ id }) => id)
          .filter((id) => /^h[dw]-|^qr-/.test(id)),
      }),
    );
    await addWallets([
      buildWallet('hw-one', 1),
      buildWallet('hw-one-b', 2),
      buildWallet('hw-one-c', 3),
      buildWallet('hw-one-d', 4),
    ]);
  });

  describe('with a parent', () => {
    it.each([
      ['first', 'd', undefined, 'b', 'd b c'],
      ['between', 'b', 'c', 'd', 'c b d'],
      ['last', 'b', 'd', undefined, 'c d b'],
    ])('puts a hidden wallet %s', async (_, target, start, end, expected) => {
      await addWallets([
        buildWallet('hw-two', 5),
        buildWallet('hw-two-e', 6),
        buildWallet('hd-1', 7),
      ]);
      await drop(target, start, end);
      expect(await getList()).toEqual([
        `hw-one ${expected}`,
        'hw-two e',
        'hd-1',
      ]);
    });

    it('keeps every place, also after a new hidden wallet', async () => {
      await drop('b', 'd');
      await drop('c', 'b');
      expect(await getGroup()).toBe('hw-one d b c');
      // Its number is as high as that of a wallet moved to the end twice.
      await addWallets([buildWallet('hw-one-a', 5)]);
      expect(await getGroup()).toBe('hw-one d b c a');
      await drop('d', 'c', 'a');
      expect(await getGroup()).toBe('hw-one b c d a');
      await drop('a', 'c', 'd');
      expect(await getGroup()).toBe('hw-one b c a d');
    });

    it('keeps every place in the same gap', async () => {
      for (let i = 0; i < 30; i += 1) {
        await drop('d', 'b', 'c');
        expect(await getGroup()).toBe('hw-one b d c');
        await drop('c', 'b', 'd');
        expect(await getGroup()).toBe('hw-one b c d');
      }
    });

    it('gives a hidden wallet that is not shown a place of its own', async () => {
      await addWallets([buildWallet('hw-one-a', 5, true)]);
      await drop('d', undefined, 'b');
      await drop('d', 'c');
      expect(await getGroup()).toBe('hw-one b c d');
      await mockDb.setWalletTempStatus({ walletId: 'hw-one-a', isTemp: false });
      expect(await getGroup()).toBe('hw-one b c d a');
      await drop('d', 'a');
      expect(await getGroup()).toBe('hw-one b c a d');
    });
  });

  it.each([
    ['first', 'hd-1', undefined, 'hw-one', 0.5],
    ['between', 'hd-1', 'hw-one', 'hw-two', 3],
    ['last', 'hw-one', 'hd-1', undefined, 6.5],
  ])(
    'saves the middle between the neighbours of any other wallet: %s',
    async (_, target, start, end, walletOrder) => {
      await addWallets([buildWallet('hw-two', 5), buildWallet('hd-1', 6)]);
      await insert(target, start, end);
      expect(await mockDb.getWallet({ walletId: target })).toMatchObject({
        walletOrder,
      });
    },
  );

  it.each([
    ['a place in another group', 'hw-one-b', 'hw-two-e', 'hw-one'],
    ['a place among QR wallets', 'hw-one-b', 'qr-one-f', 'hw-one'],
    ['a place next to the parent', 'hw-one-b', 'hw-one', 'hw-one'],
    ['a wallet of another group', 'hw-two-e', 'hw-one-b', 'hw-one'],
    ['a hidden wallet without a parent', 'hw-one-b', 'hw-one-c', undefined],
    ['a place next to a hidden wallet', 'hw-two', 'hw-one-b', undefined],
  ])('refuses %s', async (_, target, start, parent) => {
    await addWallets([
      buildWallet('hw-two', 5),
      buildWallet('hw-two-e', 6),
      buildWallet('qr-one', 7),
      buildWallet('qr-one-f', 8),
    ]);
    const list = await getList();
    await expect(insert(target, start, undefined, parent)).rejects.toThrow(
      'WalletOrder ERROR',
    );
    expect(await getList()).toEqual(list);
  });
});
