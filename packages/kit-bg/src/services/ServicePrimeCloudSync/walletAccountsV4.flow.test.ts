import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import type { ICloudSyncCredential } from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';
import type { ICloudPublicAccountSnapshot } from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import simpleDb from '../../dbs/simple/simpleDb';
import { primeCloudSyncPersistAtom } from '../../states/jotai/atoms/prime';

import { CloudSyncFlowManagerAccount } from './CloudSyncFlowManager/CloudSyncFlowManagerAccount';
import cloudSyncItemBuilder from './cloudSyncItemBuilder';
import { withPublicAccountCreationContext } from './publicAccountCreationContext';
import {
  buildPublicAccountSnapshot,
  getPublicAccountSnapshotId,
  publicAccountSnapshotToAccount,
} from './publicAccountSnapshot';
import { isPreparedAccountDeletion } from './publicAccountSnapshotWriteGuard';
import ServicePrimeCloudSync from './ServicePrimeCloudSync';
import {
  WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX,
  buildWalletAccountsV4AccountKeyFromAccount,
  buildWalletAccountsV4Record,
  coalesceWalletAccountsV4Items,
  getWalletAccountsV4KeyInfoForWallet,
  isWalletAccountsV4Tombstone,
  parseAccountSnapshotOrV4Record,
  parseWalletAccountsV4Record,
  snapshotToWalletAccountsV4Entry,
} from './walletAccountsV4';

import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBWallet,
} from '../../dbs/local/types';

const TEST_XFP = `abcdef12--${'b'.repeat(111)}`;

const TEST_CREDENTIAL: ICloudSyncCredential = {
  primeAccountSalt: '',
  securityPasswordR1: '',
  masterPasswordUUID: '',
  keylessCredential: {
    keylessWalletId: 'hd-keyless-1',
    signingPrivateKey: '',
    signingPublicKey: '',
    encryptionKey: '11'.repeat(32),
    pwdHash: 'keyless-test-space-hash',
  },
};

function makeWallet(id = 'hd-1'): IDBWallet {
  return {
    id,
    name: 'My HD Wallet',
    type: 'hd',
    xfp: TEST_XFP,
    passphraseState: '',
    isMocked: false,
    isTemp: false,
    backuped: true,
    accounts: [],
    nextIds: {},
    walletNo: 1,
  } as unknown as IDBWallet;
}

function makeEvmAccount(
  walletId: string,
  index: number,
  name: string,
): { account: IDBAccount; snapshot: ICloudPublicAccountSnapshot } {
  const snapshot: ICloudPublicAccountSnapshot = {
    schema: 'onekey-public-account',
    version: 1,
    capabilities: ['account-copy-v1'],
    wallet: { kind: 'hd', xfp: TEST_XFP, hidden: false },
    account: {
      impl: 'evm',
      type: 'simple',
      networkId: 'evm--1',
      coinType: '60',
      path: `m/44'/60'/0'/0/${index}`,
      pathIndex: index,
      template: "m/44'/60'/0'/0/$$INDEX$$",
      name,
      address: `0x${(index + 1).toString(16).padStart(40, '0')}`,
      pub: `02${(index + 1).toString(16).padStart(64, 'a')}`,
    },
  };
  return {
    account: publicAccountSnapshotToAccount(snapshot, walletId),
    snapshot,
  };
}

describe('wallet-accounts-v4 integration', () => {
  it('aggregates add, rename, and delete into a single deterministic wallet-accounts-v4 record with minimal tombstones', async () => {
    const wallet = makeWallet('hd-1');
    const { account: acc0 } = makeEvmAccount(wallet.id, 0, 'EVM #1');
    const { account: acc1 } = makeEvmAccount(wallet.id, 1, 'EVM #2');
    const pool = new Map<string, IDBCloudSyncItem>();
    let clock = 1_750_000_000_000;

    const manager = new CloudSyncFlowManagerAccount({
      backgroundApi: {
        localDb: {
          getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) =>
            walletId === wallet.id ? wallet : undefined,
          ),
          getAllAccounts: jest.fn(async () => ({ accounts: [acc0, acc1] })),
          getAllIndexedAccounts: jest.fn(async () => ({
            indexedAccounts: [
              { id: acc0.indexedAccountId, walletId: wallet.id, index: 0 },
              { id: acc1.indexedAccountId, walletId: wallet.id, index: 1 },
            ],
          })),
          getSyncItemSafe: jest.fn(async ({ id }: { id: string }) =>
            pool.get(id),
          ),
        },
        servicePrimeCloudSync: {
          getCloudSyncDataTime: jest.fn(async () => {
            clock += 1000;
            return clock;
          }),
        },
      } as any,
    });

    // 1. Add / update account 0 -> creates wallet-accounts-v4 aggregate item
    const itemAfterAdd = await manager.buildSyncItem({
      target: {
        targetId: acc0.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: acc0,
        wallet,
      },
      dataTime: undefined,
      syncCredential: TEST_CREDENTIAL,
      isDeleted: false,
    });
    expect(itemAfterAdd).toBeDefined();
    const expectedKeyInfo = getWalletAccountsV4KeyInfoForWallet(wallet);
    expect(itemAfterAdd?.id).toBe(expectedKeyInfo?.key);
    expect(itemAfterAdd?.isDeleted).toBe(false);
    expect(itemAfterAdd?.data).toBeTruthy();
    expect(itemAfterAdd?.rawData).toBe('');
    pool.set(itemAfterAdd!.id, itemAfterAdd!);

    // 2. Rename account 0 -> updates same deterministic key in-place
    const itemAfterRename = await manager.buildSyncItem({
      target: {
        targetId: acc0.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: { ...acc0, name: 'Main Vault' },
        wallet,
      },
      dataTime: undefined,
      syncCredential: TEST_CREDENTIAL,
      isDeleted: false,
    });
    expect(itemAfterRename?.id).toBe(expectedKeyInfo?.key);
    pool.set(itemAfterRename!.id, itemAfterRename!);

    // 3. Delete account 1 -> writes minimal tombstone inside bundle; outer item stays live
    const itemAfterDelete = await manager.buildSyncItem({
      target: {
        targetId: acc1.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: acc1,
        wallet,
      },
      dataTime: undefined,
      syncCredential: TEST_CREDENTIAL,
      isDeleted: true,
    });
    expect(itemAfterDelete?.id).toBe(expectedKeyInfo?.key);
    expect(itemAfterDelete?.isDeleted).toBe(false);

    // Decrypt and verify bundle contents
    const decrypted = await cloudSyncItemBuilder.decryptSyncItem({
      item: { ...itemAfterDelete! },
      syncCredential: TEST_CREDENTIAL,
    });
    const { bundle } = parseWalletAccountsV4Record(decrypted.rawDataJson);
    const key0 = buildWalletAccountsV4AccountKeyFromAccount(acc0)!;
    const key1 = buildWalletAccountsV4AccountKeyFromAccount(acc1)!;

    expect(isWalletAccountsV4Tombstone(bundle.a[key0])).toBe(false);
    if (!isWalletAccountsV4Tombstone(bundle.a[key0])) {
      expect(bundle.a[key0].n).toBe('Main Vault');
    }
    // Account 1 is a minimal tombstone with zero business fields
    expect(isWalletAccountsV4Tombstone(bundle.a[key1])).toBe(true);
    expect(Object.keys(bundle.a[key1]).toSorted()).toEqual(['d', 't']);
  });

  it('produces identical deterministic keys and merges remote bundle cleanly via buildWalletAccountsV4Record', async () => {
    const wallet = makeWallet('hd-1');
    const { snapshot: snap0 } = makeEvmAccount(wallet.id, 0, 'Local Account');
    const { accountKey: key0, entry: entry0 } = snapshotToWalletAccountsV4Entry(
      snap0,
      2000,
    );
    const { keyInfo, rawDataJson } = buildWalletAccountsV4Record({
      v: 4,
      w: snap0.wallet,
      a: { [key0]: entry0 },
    });
    const encryptedItem =
      await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
        key: keyInfo.key,
        rawDataJson,
        syncCredential: TEST_CREDENTIAL,
        dataTime: 2000,
      });

    expect(encryptedItem.id).toBe(
      getWalletAccountsV4KeyInfoForWallet(wallet)?.key,
    );
    // Ciphertext must remain hex-encoded v1 AES-GCM so legacy clients decrypt without password errors
    expect(/^[0-9a-f]+$/i.test(encryptedItem.data || '')).toBe(true);
    expect((encryptedItem.data || '').length).toBeLessThan(64 * 1024);
  });

  it('preserves bundle.ia across normal account edits (T10) and coalesces same-wallet batch mutations (T7)', async () => {
    const wallet = makeWallet('hd-1');
    const { account: acc0 } = makeEvmAccount(wallet.id, 0, 'EVM #1');
    const { account: acc1 } = makeEvmAccount(wallet.id, 1, 'EVM #2');
    const pool = new Map<string, IDBCloudSyncItem>();
    let clock = 1_750_000_000_000;

    const manager = new CloudSyncFlowManagerAccount({
      backgroundApi: {
        localDb: {
          getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) =>
            walletId === wallet.id ? wallet : undefined,
          ),
          getAllAccounts: jest.fn(async () => ({ accounts: [acc0, acc1] })),
          getAllIndexedAccounts: jest.fn(async () => ({
            indexedAccounts: [
              {
                id: acc0.indexedAccountId,
                walletId: wallet.id,
                index: 0,
                name: 'Custom Index 0',
              },
              {
                id: acc1.indexedAccountId,
                walletId: wallet.id,
                index: 1,
                name: 'Custom Index 1',
              },
            ],
          })),
          getSyncItemSafe: jest.fn(async ({ id }: { id: string }) =>
            pool.get(id),
          ),
        },
        servicePrimeCloudSync: {
          getCloudSyncDataTime: jest.fn(async () => {
            clock += 1000;
            return clock;
          }),
        },
      } as any,
    });

    // Write indexed name mutation first
    const iaItem =
      await manager.buildWalletAccountsV4ItemForIndexedAccountMutation({
        indexedAccount: {
          id: acc0.indexedAccountId!,
          walletId: wallet.id,
          index: 0,
          name: 'Treasury Index',
        },
        wallet,
        isDeleted: false,
        syncCredential: TEST_CREDENTIAL,
        dataTime: undefined,
      });
    expect(iaItem).toBeDefined();
    pool.set(iaItem!.id, iaItem!);

    // Mutate acc0 and acc1 concurrently against the same uncommitted pool snapshot
    const itemDel0 = await manager.buildSyncItem({
      target: {
        targetId: acc0.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: acc0,
        wallet,
      },
      dataTime: undefined,
      syncCredential: TEST_CREDENTIAL,
      isDeleted: true,
    });
    const itemDel1 = await manager.buildSyncItem({
      target: {
        targetId: acc1.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: acc1,
        wallet,
      },
      dataTime: undefined,
      syncCredential: TEST_CREDENTIAL,
      isDeleted: true,
    });
    const iaDel0 =
      await manager.buildWalletAccountsV4ItemForIndexedAccountMutation({
        indexedAccount: {
          id: acc0.indexedAccountId!,
          walletId: wallet.id,
          index: 0,
          name: 'Treasury Index',
        },
        wallet,
        isDeleted: true,
        syncCredential: TEST_CREDENTIAL,
        dataTime: undefined,
      });

    // T10: single account mutation must keep existing ia map intact
    const dec0 = await cloudSyncItemBuilder.decryptSyncItem({
      item: { ...itemDel0! },
      syncCredential: TEST_CREDENTIAL,
    });
    const parsed0 = parseWalletAccountsV4Record(dec0.rawDataJson);
    expect(parsed0.bundle.ia?.['0']).toMatchObject({ n: 'Treasury Index' });

    // T7: coalescing batch items targeting the same wallet v4 key retains all tombstones
    const coalesced = await coalesceWalletAccountsV4Items({
      items: [itemDel0!, itemDel1!, iaDel0!],
      syncCredential: TEST_CREDENTIAL,
      decryptSyncItem: (p) => cloudSyncItemBuilder.decryptSyncItem(p),
      buildSyncItemFromRawDataJson: (p) =>
        cloudSyncItemBuilder.buildSyncItemFromRawDataJson(p),
    });
    expect(coalesced).toHaveLength(1);
    const decMerged = await cloudSyncItemBuilder.decryptSyncItem({
      item: { ...coalesced[0] },
      syncCredential: TEST_CREDENTIAL,
    });
    const mergedBundle = parseWalletAccountsV4Record(
      decMerged.rawDataJson,
    ).bundle;
    const key0 = buildWalletAccountsV4AccountKeyFromAccount(acc0)!;
    const key1 = buildWalletAccountsV4AccountKeyFromAccount(acc1)!;
    expect(isWalletAccountsV4Tombstone(mergedBundle.a[key0])).toBe(true);
    expect(isWalletAccountsV4Tombstone(mergedBundle.a[key1])).toBe(true);
    const mergedIa0 = mergedBundle.ia?.['0'];
    expect(mergedIa0).toBeDefined();
    expect(isWalletAccountsV4Tombstone(mergedIa0!)).toBe(true);
  });

  it('revives a tombstoned account inside wallet-accounts-v4 via buildSyncItemForExplicitAccountCreation (T17)', async () => {
    const wallet = makeWallet('hd-1');
    const { account: acc0, snapshot: snap0 } = makeEvmAccount(
      wallet.id,
      0,
      'EVM #1',
    );
    const key0 = buildWalletAccountsV4AccountKeyFromAccount(acc0)!;
    const { keyInfo, rawDataJson } = buildWalletAccountsV4Record({
      v: 4,
      w: snap0.wallet,
      a: { [key0]: { t: 5000, d: 1 } },
      ia: { '0': { t: 5000, n: 'Restored Index Name' } },
    });
    const existingV4 = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
      key: keyInfo.key,
      rawDataJson,
      syncCredential: TEST_CREDENTIAL,
      dataTime: 5000,
    });

    const manager = new CloudSyncFlowManagerAccount({
      backgroundApi: {
        localDb: {
          getWalletSafe: jest.fn(async () => wallet),
          getAllAccounts: jest.fn(async () => ({ accounts: [] })),
          getAllIndexedAccounts: jest.fn(async () => ({ indexedAccounts: [] })),
          getSyncItemSafe: jest.fn(async ({ id }: { id: string }) =>
            id === keyInfo.key ? existingV4 : undefined,
          ),
        },
        servicePrimeCloudSync: {
          getCloudSyncDataTime: jest.fn(async () => 6000),
        },
      } as any,
    });

    const revived = await withPublicAccountCreationContext((creationContext) =>
      manager.buildSyncItemForExplicitAccountCreation({
        target: {
          targetId: acc0.id,
          dataType: EPrimeCloudSyncDataType.Account,
          account: acc0,
          wallet,
        },
        syncCredential: TEST_CREDENTIAL,
        creationContext,
        requestedAt: 6000,
      }),
    );
    expect(revived).toBeDefined();
    expect(revived?.item.id).toBe(keyInfo.key);
    expect(revived?.item.rawKey).toBe(keyInfo.rawKey);
    expect(revived?.name).toBe('Restored Index Name');

    const dec = await cloudSyncItemBuilder.decryptSyncItem({
      item: { ...revived!.item },
      syncCredential: TEST_CREDENTIAL,
    });
    const parsed = parseWalletAccountsV4Record(dec.rawDataJson);
    const entry = parsed.bundle.a[key0];
    expect(isWalletAccountsV4Tombstone(entry)).toBe(false);
    expect(entry.t).toBeGreaterThan(5000);
  });

  it('parses both wallet-accounts-v4 and legacy snapshots via unified parseAccountSnapshotOrV4Record (T9, T19)', () => {
    const wallet = makeWallet('hd-1');
    const { snapshot: snap0 } = makeEvmAccount(wallet.id, 0, 'EVM #1');
    const { accountKey: key0, entry: entry0 } = snapshotToWalletAccountsV4Entry(
      snap0,
      2000,
    );
    const { keyInfo, rawDataJson: v4Raw } = buildWalletAccountsV4Record({
      v: 4,
      w: snap0.wallet,
      a: { [key0]: entry0 },
    });

    const parsedV4 = parseAccountSnapshotOrV4Record(v4Raw);
    expect(parsedV4.kind).toBe('v4');
    if (parsedV4.kind === 'v4') {
      expect(parsedV4.key).toBe(keyInfo.key);
      expect(parsedV4.rawKey).toBe(keyInfo.rawKey);
      expect(parsedV4.accountId).toBe(keyInfo.accountId);
    }

    const legacySnapshotId = getPublicAccountSnapshotId(snap0);
    const legacyRaw = {
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: `${EPrimeCloudSyncDataType.Account} >> ${legacySnapshotId}`,
      payload: {
        accountId: legacySnapshotId,
        name: snap0.account.name,
        publicAccountSnapshot: snap0,
      },
    };
    const parsedLegacy = parseAccountSnapshotOrV4Record(legacyRaw);
    expect(parsedLegacy.kind).toBe('snapshot');
  });

  it('inherits legacy scattered tombstones during initial v4 baseline packing (OPEN #5)', async () => {
    const wallet = makeWallet('hd-1');
    const { account: acc0, snapshot: snap0 } = makeEvmAccount(
      wallet.id,
      0,
      'Deleted Before Upgrade',
    );
    const { account: acc1 } = makeEvmAccount(wallet.id, 1, 'Still Alive');
    const manager = new CloudSyncFlowManagerAccount({
      backgroundApi: {
        localDb: {
          getAllAccounts: jest.fn(async () => ({ accounts: [acc0, acc1] })),
          getAllIndexedAccounts: jest.fn(async () => ({ indexedAccounts: [] })),
          getSyncItemSafe: jest.fn(async () => undefined),
        },
      } as any,
    });
    const legacyDeletedKey = manager.rawKeyToHashKey(
      `${EPrimeCloudSyncDataType.Account} >> ${getPublicAccountSnapshotId(snap0)}`,
    );
    const built = await manager.buildWalletAccountsV4SyncItemForWallet({
      wallet,
      accounts: [acc0, acc1],
      indexedAccountIds: new Set([
        acc0.indexedAccountId!,
        acc1.indexedAccountId!,
      ]),
      syncCredential: TEST_CREDENTIAL,
      initDataTime: 1,
      legacyDeletedSnapshotTimes: new Map([[legacyDeletedKey, 9000]]),
    });
    expect(built).toBeDefined();
    const dec = await cloudSyncItemBuilder.decryptSyncItem({
      item: { ...built! },
      syncCredential: TEST_CREDENTIAL,
    });
    const parsed = parseWalletAccountsV4Record(dec.rawDataJson);
    const key0 = snapshotToWalletAccountsV4Entry(snap0, 1).accountKey;
    expect(isWalletAccountsV4Tombstone(parsed.bundle.a[key0])).toBe(true);
    expect(parsed.bundle.a[key0].t).toBe(9000);
    expect(Object.keys(parsed.bundle.a)).toHaveLength(2);
  });

  it('keeps shared QR wallet account live until the last sibling QR wallet is removed (OPEN #14)', async () => {
    const qrWallet1: IDBWallet = {
      id: 'qr-1',
      name: 'QR Wallet 1',
      type: 'qr',
      xfp: TEST_XFP,
      associatedDevice: 'dev-qr-1',
    } as any;
    const qrWallet2: IDBWallet = {
      id: 'qr-2',
      name: 'QR Wallet 2',
      type: 'qr',
      xfp: TEST_XFP,
      associatedDevice: 'dev-qr-2',
    } as any;
    const qrDevices = [
      {
        id: 'dev-qr-1',
        featuresInfo: { deviceType: 'pro' },
        airGapAccountsInfo: { verified: true },
      },
      {
        id: 'dev-qr-2',
        featuresInfo: { deviceType: 'pro' },
        airGapAccountsInfo: { verified: true },
      },
    ];
    const snap1 = buildPublicAccountSnapshot({
      wallet: qrWallet1,
      account: makeEvmAccount(qrWallet1.id, 0, 'Shared QR #1').account,
    })!;
    const { accountKey, entry } = snapshotToWalletAccountsV4Entry(snap1, 2000);
    const { keyInfo, rawDataJson } = buildWalletAccountsV4Record({
      v: 4,
      w: snap1.wallet,
      a: { [accountKey]: entry },
    });
    let storedV4 = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
      key: keyInfo.key,
      rawDataJson,
      syncCredential: TEST_CREDENTIAL,
      dataTime: 2000,
    });

    const manager = new CloudSyncFlowManagerAccount({
      backgroundApi: {
        localDb: {
          getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) =>
            walletId === qrWallet1.id ? qrWallet1 : qrWallet2,
          ),
          getAllDevices: jest.fn(async () => ({ devices: qrDevices })),
          getDeviceSafe: jest.fn(async (id: string) =>
            qrDevices.find((d) => d.id === id),
          ),
          getAllAccounts: jest.fn(async () => ({ accounts: [] })),
          getAllIndexedAccounts: jest.fn(async () => ({ indexedAccounts: [] })),
          getSyncItemSafe: jest.fn(async ({ id }: { id: string }) =>
            id === keyInfo.key ? storedV4 : undefined,
          ),
        },
        servicePrimeCloudSync: {
          getCloudSyncDataTime: jest.fn(async () => 4000),
        },
      } as any,
    });

    // Removing the first sibling while qr-2 still shares the same wallet match key
    // skips deletion tombstone preparation (mirrors LocalDbBase.ts:10477).
    const survivingSiblingsAfterFirstRemove = [qrWallet2].filter(
      (w) => w.xfp === qrWallet1.xfp,
    );
    expect(survivingSiblingsAfterFirstRemove).toHaveLength(1);
    const decAfterFirst = await cloudSyncItemBuilder.decryptSyncItem({
      item: { ...storedV4 },
      syncCredential: TEST_CREDENTIAL,
    });
    expect(
      isWalletAccountsV4Tombstone(
        parseWalletAccountsV4Record(decAfterFirst.rawDataJson).bundle.a[
          accountKey
        ],
      ),
    ).toBe(false);

    // Removing the last sibling publishes a v4 tombstone for the shared account.
    const tombstoneItem = await manager.buildSyncItem({
      target: {
        targetId: makeEvmAccount(qrWallet2.id, 0, 'Shared QR #1').account.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: makeEvmAccount(qrWallet2.id, 0, 'Shared QR #1').account,
        wallet: qrWallet2,
      },
      isDeleted: true,
      syncCredential: TEST_CREDENTIAL,
      dataTime: 4000,
    });
    expect(tombstoneItem).toBeDefined();
    storedV4 = tombstoneItem!;
    const decAfterLast = await cloudSyncItemBuilder.decryptSyncItem({
      item: { ...storedV4 },
      syncCredential: TEST_CREDENTIAL,
    });
    expect(
      isWalletAccountsV4Tombstone(
        parseWalletAccountsV4Record(decAfterLast.rawDataJson).bundle.a[
          accountKey
        ],
      ),
    ).toBe(true);
    expect(isPreparedAccountDeletion(tombstoneItem!)).toBe(true);
  });

  it('rejects historical deletion when clock check adjusts time even with a newer sibling entry (#5)', async () => {
    const wallet = makeWallet('hd-1');
    const { account: acc0, snapshot: snap0 } = makeEvmAccount(
      wallet.id,
      0,
      'Old Target',
    );
    const { snapshot: snap1 } = makeEvmAccount(wallet.id, 1, 'Newer Sibling');
    const { accountKey: key0, entry: entry0 } = snapshotToWalletAccountsV4Entry(
      snap0,
      1000,
    );
    const { accountKey: key1, entry: entry1 } = snapshotToWalletAccountsV4Entry(
      snap1,
      5000,
    );
    const { keyInfo, rawDataJson } = buildWalletAccountsV4Record({
      v: 4,
      w: snap0.wallet,
      a: { [key0]: entry0, [key1]: entry1 },
    });
    const storedV4 = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
      key: keyInfo.key,
      rawDataJson,
      syncCredential: TEST_CREDENTIAL,
      dataTime: 5000,
    });

    const getCloudSyncDataTime = jest.fn(
      async ({
        explicitHistoricalTime,
        allowHistoricalTime,
      }: {
        explicitHistoricalTime?: number;
        allowHistoricalTime?: boolean;
      }) => {
        if (allowHistoricalTime && explicitHistoricalTime === 4000) {
          // Simulate future-skew clamp adjusting the unchecked action time.
          return 2500;
        }
        return explicitHistoricalTime ?? 6000;
      },
    );
    const manager = new CloudSyncFlowManagerAccount({
      backgroundApi: {
        localDb: {
          getWalletSafe: jest.fn(async () => wallet),
          getAllAccounts: jest.fn(async () => ({ accounts: [acc0] })),
          getAllIndexedAccounts: jest.fn(async () => ({ indexedAccounts: [] })),
          getSyncItemSafe: jest.fn(async ({ id }: { id: string }) =>
            id === keyInfo.key ? storedV4 : undefined,
          ),
        },
        servicePrimeCloudSync: { getCloudSyncDataTime },
      } as any,
    });

    const rejected = await manager.buildSyncItem({
      target: {
        targetId: acc0.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: acc0,
        wallet,
      },
      isDeleted: true,
      syncCredential: TEST_CREDENTIAL,
      dataTime: 4000,
      allowHistoricalTime: true,
    });
    expect(rejected).toBeUndefined();

    // When historical clock check accepts the time, outer timestamp advances monotonically.
    const accepted = await manager.buildSyncItem({
      target: {
        targetId: acc0.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: acc0,
        wallet,
      },
      isDeleted: true,
      syncCredential: TEST_CREDENTIAL,
      dataTime: 3000,
      allowHistoricalTime: true,
    });
    expect(accepted).toBeDefined();
    expect(accepted!.dataTime).toBe(6000);
    expect(isPreparedAccountDeletion(accepted!)).toBe(true);
  });

  it('withholds v4 items while preserving non-v4 items when pre-upload check fails (#6)', async () => {
    const wallet = makeWallet('hd-1');
    const { snapshot } = makeEvmAccount(wallet.id, 0, 'EVM #1');
    const { accountKey, entry } = snapshotToWalletAccountsV4Entry(
      snapshot,
      2000,
    );
    const { keyInfo, rawDataJson } = buildWalletAccountsV4Record({
      v: 4,
      w: snapshot.wallet,
      a: { [accountKey]: entry },
    });
    const v4Item = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
      key: keyInfo.key,
      rawDataJson,
      syncCredential: TEST_CREDENTIAL,
      dataTime: 2000,
    });
    const nonV4Item = {
      id: 'bookmark-1',
      dataType: EPrimeCloudSyncDataType.BrowserBookmark,
      data: 'cipher',
      dataTime: 2000,
    } as IDBCloudSyncItem;

    const fakeService = {
      checkServerStatusWithRequestOptions: jest.fn(async () => {
        throw new OneKeyLocalError('timeout');
      }),
    };
    const result =
      await ServicePrimeCloudSync.prototype.mergeWalletAccountsV4BeforeUpload.call(
        fakeService,
        {
          items: [v4Item, nonV4Item],
          syncCredential: TEST_CREDENTIAL,
        },
      );
    expect(result).toEqual([nonV4Item]);
  });

  it('does not block legacy cleanup when an ineligible hardware wallet is present (#8, #20)', async () => {
    const ineligibleHwWallet = {
      id: 'hw-unsupported',
      name: 'Legacy HW',
      type: 'hw',
      xfp: TEST_XFP,
      associatedDevice: 'dev-old',
    } as unknown as IDBWallet;
    const cleanupSpy = jest.fn(async () => undefined);
    const fakeService = {
      backgroundApi: {
        localDb: {
          getAllWallets: jest.fn(async () => ({
            wallets: [ineligibleHwWallet],
          })),
          getAllAccounts: jest.fn(async () => ({ accounts: [] })),
          getAllDevices: jest.fn(async () => ({
            devices: [{ id: 'dev-old', featuresInfo: {} }],
          })),
          getAllIndexedAccounts: jest.fn(async () => ({ indexedAccounts: [] })),
        },
      },
      getAllLocalSyncItems: jest.fn(async () => ({ items: [] })),
      syncManagers: {
        account: {
          isEligibleWalletForV4Sync: jest.fn(async () => false),
          buildWalletAccountsV4SyncItemForWallet: jest.fn(
            async () => undefined,
          ),
        },
      },
      writeCloudSyncPoolInBatches: jest.fn(async () => undefined),
      cleanupLegacyScatteredLocalPoolItems: cleanupSpy,
    };

    await (
      ServicePrimeCloudSync.prototype as unknown as {
        backfillHardwareAccountSnapshots: (params: {
          syncCredential: ICloudSyncCredential;
          isCurrent: () => boolean;
        }) => Promise<void>;
      }
    ).backfillHardwareAccountSnapshots.call(fakeService, {
      syncCredential: TEST_CREDENTIAL,
      isCurrent: () => true,
    });

    expect(
      fakeService.syncManagers.account.isEligibleWalletForV4Sync,
    ).toHaveBeenCalledTimes(1);
    expect(cleanupSpy).toHaveBeenCalledTimes(1);
  });

  it('clears needsUpdate issues for removed unowned legacy/v4 items and already-orphaned IDs while preserving live pool issues', async () => {
    const pwdHash = TEST_CREDENTIAL.keylessCredential?.pwdHash ?? '';
    const unownedStaleRow = {
      id: 'unowned-v4-downloaded-by-6-8',
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: '',
      data: 'cipher-unowned',
      rawData: '',
      dataTime: 1000,
      pwdHash,
      serverUploaded: true,
      localSceneUpdated: false,
      isDeleted: false,
    } as unknown as IDBCloudSyncItem;
    const liveOwnedRow = {
      id: 'live-owned-account-key',
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: 'Account >> public-account:wallet-accounts-v4:hd:abc',
      data: 'cipher-live',
      rawData: '',
      dataTime: 2000,
      pwdHash,
      serverUploaded: true,
      localSceneUpdated: false,
      isDeleted: false,
    } as unknown as IDBCloudSyncItem;

    const foreignHandoffRow = {
      id: 'foreign-handoff-pending-account',
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: '',
      data: 'cipher-foreign',
      rawData: '',
      dataTime: 1500,
      pwdHash: 'other-space-pwd-hash',
      serverUploaded: true,
      localSceneUpdated: false,
      isDeleted: false,
    } as unknown as IDBCloudSyncItem;
    const appliedLocalV4Row = {
      id: 'applied-local-v4-key',
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: `${WALLET_ACCOUNTS_V4_FULL_RAW_KEY_PREFIX}hd:local-applied`,
      data: 'cipher-local-v4',
      rawData: '',
      dataTime: 2500,
      pwdHash,
      serverUploaded: false,
      localSceneUpdated: true,
      isDeleted: false,
    } as unknown as IDBCloudSyncItem;
    const atomSpy = jest
      .spyOn(primeCloudSyncPersistAtom, 'get')
      .mockResolvedValue({
        publicAccountSnapshotStatus: {
          needsUpdate: 3,
          pending: 2,
          conflicts: 0,
          rejected: 0,
          added: 0,
          unchanged: 0,
        },
      } as never);
    const getIssuesSpy = jest
      .spyOn(simpleDb, 'cloudSyncAccountIssues', 'get')
      .mockReturnValue({
        getRawData: jest.fn(async () => ({
          spaceId: pwdHash,
          issues: {
            [unownedStaleRow.id]: 'needsUpdate',
            'already-removed-orphan-id': 'needsUpdate',
            [appliedLocalV4Row.id]: 'needsUpdate',
            [liveOwnedRow.id]: 'pending',
            [foreignHandoffRow.id]: 'pending',
          },
        })),
      } as unknown as typeof simpleDb.cloudSyncAccountIssues);
    const removeCloudSyncPoolItems = jest.fn(
      async ({
        keys,
        receipt,
      }: {
        keys: string[];
        receipt?: { onCommitted: (committedKeys: string[]) => void };
      }) => {
        receipt?.onCommitted(keys);
      },
    );
    const publishPublicAccountSnapshotStatus = jest.fn(
      async (_params: {
        syncCredential: ICloudSyncCredential;
        updates: { id: string; issue?: string }[];
      }) => true,
    );
    const fakeService = {
      backgroundApi: {
        localDb: {
          removeCloudSyncPoolItems,
        },
      },
      getAllLocalSyncItems: jest.fn(async () => ({
        items: [
          unownedStaleRow,
          liveOwnedRow,
          foreignHandoffRow,
          appliedLocalV4Row,
        ],
      })),
      collectKnownLocalAccountSyncKeys: jest.fn(
        async () => new Set<string>([liveOwnedRow.id, appliedLocalV4Row.id]),
      ),
      publishPublicAccountSnapshotStatus,
    };

    try {
      await (
        ServicePrimeCloudSync.prototype as unknown as {
          cleanupLegacyScatteredLocalPoolItems: (params: {
            syncCredential: ICloudSyncCredential;
            isCurrent: () => boolean;
          }) => Promise<void>;
        }
      ).cleanupLegacyScatteredLocalPoolItems.call(fakeService, {
        syncCredential: TEST_CREDENTIAL,
        isCurrent: () => true,
      });

      expect(removeCloudSyncPoolItems).toHaveBeenCalledWith(
        expect.objectContaining({
          keys: [unownedStaleRow.id],
        }),
      );
      expect(publishPublicAccountSnapshotStatus).toHaveBeenCalledTimes(1);
      expect(publishPublicAccountSnapshotStatus).toHaveBeenCalledWith({
        syncCredential: TEST_CREDENTIAL,
        updates: expect.arrayContaining([
          { id: unownedStaleRow.id },
          { id: 'already-removed-orphan-id' },
          { id: appliedLocalV4Row.id },
        ]),
      });
      const updatesArg =
        publishPublicAccountSnapshotStatus.mock.calls[0]?.[0]?.updates;
      expect(updatesArg).toHaveLength(3);
    } finally {
      atomSpy.mockRestore();
      getIssuesSpy.mockRestore();
    }
  });

  it('retains needsUpdate issue when removeCloudSyncPoolItems resolves without commit receipt and does not abort on publish failure', async () => {
    const pwdHash = TEST_CREDENTIAL.keylessCredential?.pwdHash ?? '';
    const unownedStaleRow = {
      id: 'unowned-failed-remove',
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: '',
      data: 'cipher-unowned',
      rawData: '',
      dataTime: 1000,
      pwdHash,
      serverUploaded: true,
      localSceneUpdated: false,
      isDeleted: false,
    } as unknown as IDBCloudSyncItem;

    const atomSpy = jest
      .spyOn(primeCloudSyncPersistAtom, 'get')
      .mockResolvedValue({
        publicAccountSnapshotStatus: {
          needsUpdate: 2,
          pending: 0,
          conflicts: 0,
          rejected: 0,
          added: 0,
          unchanged: 0,
        },
      } as never);
    const getIssuesSpy = jest
      .spyOn(simpleDb, 'cloudSyncAccountIssues', 'get')
      .mockReturnValue({
        getRawData: jest.fn(async () => ({
          spaceId: pwdHash,
          issues: {
            [unownedStaleRow.id]: 'needsUpdate',
            'orphan-from-previous-run': 'needsUpdate',
          },
        })),
      } as unknown as typeof simpleDb.cloudSyncAccountIssues);
    // Simulate LocalDbBase.txRemoveCloudSyncPoolItems swallowing DB error and resolving without onCommitted.
    const removeCloudSyncPoolItems = jest.fn(async () => undefined);
    const publishPublicAccountSnapshotStatus = jest.fn(
      async (_params: {
        syncCredential: ICloudSyncCredential;
        updates: { id: string; issue?: string }[];
      }) => {
        throw new OneKeyLocalError('status write failed');
      },
    );
    const fakeService = {
      backgroundApi: {
        localDb: {
          removeCloudSyncPoolItems,
        },
      },
      getAllLocalSyncItems: jest.fn(async () => ({
        items: [unownedStaleRow],
      })),
      collectKnownLocalAccountSyncKeys: jest.fn(async () => new Set<string>()),
      publishPublicAccountSnapshotStatus,
    };

    const cleanupLogSpy = jest
      .spyOn(defaultLogger.cloudSync.reconciliation, 'legacyCleanup')
      .mockImplementation(() => ({}) as never);
    try {
      await (
        ServicePrimeCloudSync.prototype as unknown as {
          cleanupLegacyScatteredLocalPoolItems: (params: {
            syncCredential: ICloudSyncCredential;
            isCurrent: () => boolean;
          }) => Promise<void>;
        }
      ).cleanupLegacyScatteredLocalPoolItems.call(fakeService, {
        syncCredential: TEST_CREDENTIAL,
        isCurrent: () => true,
      });

      expect(publishPublicAccountSnapshotStatus).toHaveBeenCalledTimes(1);
      expect(publishPublicAccountSnapshotStatus).toHaveBeenCalledWith({
        syncCredential: TEST_CREDENTIAL,
        updates: [{ id: 'orphan-from-previous-run' }],
      });
      expect(cleanupLogSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          removeFailed: true,
          prunedCount: 0,
          prunedNeedsUpdate: 0,
          remainingNeedsUpdate: 2,
        }),
      );
    } finally {
      cleanupLogSpy.mockRestore();
      atomSpy.mockRestore();
      getIssuesSpy.mockRestore();
    }
  });

  it('re-reads the pool under withWriteLock so concurrently pushed accounts keep their issues', async () => {
    const pwdHash = TEST_CREDENTIAL.keylessCredential?.pwdHash ?? '';
    const pushedRow = {
      id: 'concurrently-pushed-account',
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey: '',
      data: 'cipher-pushed',
      rawData: '',
      dataTime: 3000,
      pwdHash,
      serverUploaded: true,
      localSceneUpdated: false,
      isDeleted: false,
    } as unknown as IDBCloudSyncItem;
    const atomSpy = jest
      .spyOn(primeCloudSyncPersistAtom, 'get')
      .mockResolvedValue({
        publicAccountSnapshotStatus: {
          needsUpdate: 1,
          pending: 0,
          conflicts: 0,
          rejected: 0,
          added: 0,
          unchanged: 0,
        },
      } as never);
    const getIssuesSpy = jest
      .spyOn(simpleDb, 'cloudSyncAccountIssues', 'get')
      .mockReturnValue({
        getRawData: jest.fn(async () => ({
          spaceId: pwdHash,
          issues: {
            [pushedRow.id]: 'needsUpdate',
          },
        })),
      } as unknown as typeof simpleDb.cloudSyncAccountIssues);
    const publishPublicAccountSnapshotStatus = jest.fn(
      async (_params: {
        syncCredential: ICloudSyncCredential;
        updates: { id: string; issue?: string }[];
      }) => true,
    );
    const getAllLocalSyncItems = jest
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ items: [pushedRow] });
    const withWriteLock = jest.fn(async (fn: () => Promise<unknown>) => fn());
    const fakeService = {
      backgroundApi: {
        localDb: {
          removeCloudSyncPoolItems: jest.fn(async () => undefined),
        },
      },
      getAllLocalSyncItems,
      collectKnownLocalAccountSyncKeys: jest.fn(async () => undefined),
      publishPublicAccountSnapshotStatus,
    };

    try {
      await (
        ServicePrimeCloudSync.prototype as unknown as {
          cleanupLegacyScatteredLocalPoolItems: (params: {
            syncCredential: ICloudSyncCredential;
            isCurrent: () => boolean;
            withWriteLock?: <T>(fn: () => Promise<T>) => Promise<T>;
          }) => Promise<void>;
        }
      ).cleanupLegacyScatteredLocalPoolItems.call(fakeService, {
        syncCredential: TEST_CREDENTIAL,
        isCurrent: () => true,
        withWriteLock: withWriteLock as unknown as <T>(
          fn: () => Promise<T>,
        ) => Promise<T>,
      });

      expect(withWriteLock).toHaveBeenCalledTimes(1);
      expect(getAllLocalSyncItems).toHaveBeenCalledTimes(2);
      expect(publishPublicAccountSnapshotStatus).not.toHaveBeenCalled();
    } finally {
      atomSpy.mockRestore();
      getIssuesSpy.mockRestore();
    }
  });

  it('resyncs stale atom needsUpdate status when simpleDb issues are empty or from another space', async () => {
    const atomSpy = jest
      .spyOn(primeCloudSyncPersistAtom, 'get')
      .mockResolvedValue({
        publicAccountSnapshotStatus: {
          needsUpdate: 1,
          pending: 0,
          conflicts: 0,
          rejected: 0,
          added: 0,
          unchanged: 0,
        },
      } as never);
    const getIssuesSpy = jest
      .spyOn(simpleDb, 'cloudSyncAccountIssues', 'get')
      .mockReturnValue({
        getRawData: jest.fn(async () => null),
      } as unknown as typeof simpleDb.cloudSyncAccountIssues);
    const publishPublicAccountSnapshotStatus = jest.fn(
      async (_params: {
        syncCredential: ICloudSyncCredential;
        updates: { id: string; issue?: string }[];
      }) => true,
    );
    const fakeService = {
      backgroundApi: {
        localDb: {
          removeCloudSyncPoolItems: jest.fn(async () => undefined),
        },
      },
      getAllLocalSyncItems: jest.fn(async () => ({ items: [] })),
      collectKnownLocalAccountSyncKeys: jest.fn(async () => undefined),
      publishPublicAccountSnapshotStatus,
    };

    try {
      await (
        ServicePrimeCloudSync.prototype as unknown as {
          cleanupLegacyScatteredLocalPoolItems: (params: {
            syncCredential: ICloudSyncCredential;
            isCurrent: () => boolean;
          }) => Promise<void>;
        }
      ).cleanupLegacyScatteredLocalPoolItems.call(fakeService, {
        syncCredential: TEST_CREDENTIAL,
        isCurrent: () => true,
      });

      expect(publishPublicAccountSnapshotStatus).toHaveBeenCalledTimes(1);
      expect(publishPublicAccountSnapshotStatus).toHaveBeenCalledWith({
        syncCredential: TEST_CREDENTIAL,
        updates: [],
      });
    } finally {
      atomSpy.mockRestore();
      getIssuesSpy.mockRestore();
    }
  });
});
