import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import type { ICloudSyncCredential } from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';
import type { ICloudPublicAccountSnapshot } from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import { CloudSyncFlowManagerAccount } from './CloudSyncFlowManager/CloudSyncFlowManagerAccount';
import cloudSyncItemBuilder from './cloudSyncItemBuilder';
import { publicAccountSnapshotToAccount } from './publicAccountSnapshot';
import {
  buildWalletAccountsV4AccountKeyFromAccount,
  buildWalletAccountsV4Record,
  getWalletAccountsV4KeyInfoForWallet,
  isWalletAccountsV4Tombstone,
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
});
