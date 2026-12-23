import {
  EPrimeCloudSyncDataType,
  PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
} from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type {
  ICloudSyncCredential,
  ICloudSyncRawDataJson,
  ICloudSyncTargetAccount,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import { ELocalDBStoreNames } from '../../../dbs/local/localDBStoreNames';
import cloudSyncItemBuilder from '../cloudSyncItemBuilder';
import { withPublicAccountCreationContext } from '../publicAccountCreationContext';
import {
  getPublicAccountSnapshotId,
  normalizePublicAccountSnapshot,
  publicAccountSnapshotToAccount,
} from '../publicAccountSnapshot';
import { publicAccountAllChainFixtures } from '../publicAccountSnapshot.allChains.test-utils';
import {
  PUBLIC_ACCOUNT_TEST_XFP,
  publicAccountTestSnapshot,
} from '../publicAccountSnapshot.test-utils';
import { importPublicAccountSnapshots } from '../publicAccountSnapshotImport';
import {
  buildWalletAccountsV4AccountKeyFromAccount,
  buildWalletAccountsV4Record,
  getWalletAccountsV4KeyInfoForWallet,
  isWalletAccountsV4Tombstone,
  parseWalletAccountsV4Record,
  snapshotToWalletAccountsV4Entry,
} from '../walletAccountsV4';

import { CloudSyncFlowManagerAccount } from './CloudSyncFlowManagerAccount';

import type { IBackgroundApi } from '../../../apis/IBackgroundApi';
import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBSetAccountNameParams,
  IDBWallet,
} from '../../../dbs/local/types';
import type { IPrimeCloudSyncPersistAtomData } from '../../../states/jotai/atoms/prime';

let mockConfig: IPrimeCloudSyncPersistAtomData;
jest.mock('../../../states/jotai/atoms', () => ({
  primeCloudSyncPersistAtom: {
    set: jest.fn(
      async (
        update: (
          value: IPrimeCloudSyncPersistAtomData,
        ) => IPrimeCloudSyncPersistAtomData,
      ) => {
        mockConfig = update(mockConfig);
      },
    ),
  },
}));
jest.mock('../publicAccountSnapshotImport', () => ({
  importPublicAccountSnapshots: jest.fn(),
}));

const credential: ICloudSyncCredential = {
  primeAccountSalt: '',
  securityPasswordR1: '',
  masterPasswordUUID: '',
  keylessCredential: {
    keylessWalletId: 'public-crypto-fixture',
    signingPrivateKey: '11'.repeat(32),
    signingPublicKey: '02'.repeat(33),
    encryptionKey: '22'.repeat(32),
    pwdHash: 'keyless-public-fixture',
  },
};

function harness() {
  let generation = 0;
  const pool = new Map<string, IDBCloudSyncItem>();
  const wallet: IDBWallet = {
    id: 'hw-target',
    type: 'hw',
    name: 'Local hardware',
    xfp: PUBLIC_ACCOUNT_TEST_XFP,
    associatedDevice: 'local-device',
    backuped: true,
    walletNo: 1,
    accounts: [],
    nextIds: {},
  };
  const updateSyncItem = jest.fn(
    async ({
      ids,
      updater,
    }: Parameters<IBackgroundApi['localDb']['updateSyncItem']>[0]) => {
      for (const id of ids) {
        const row = pool.get(id);
        if (row) pool.set(id, await updater(row));
      }
    },
  );
  const getWalletSafe = jest.fn(async () => wallet);
  const getDeviceSafe = jest.fn(async () => ({
    id: 'local-device',
    vendor: 'onekey',
  }));
  const bg = {
    localDb: {
      getWalletSafe,
      getDeviceSafe,
      getAllWallets: jest.fn(async () => ({ wallets: [wallet] })),
      getAllIndexedAccounts: jest.fn(async () => ({
        indexedAccounts: [0, 1].map((index) => ({
          id: publicAccountSnapshotToAccount(
            publicAccountTestSnapshot(index),
            wallet.id,
          ).indexedAccountId,
        })),
      })),
      getRecordsByIds: jest.fn(
        async ({ ids }: { ids: string[]; name: ELocalDBStoreNames }) => ({
          records: ids.map((id): { id: string } | undefined => ({ id })),
        }),
      ),
      getSyncItemSafe: jest.fn(async ({ id }: { id: string }) => pool.get(id)),
      getAccountSafe: jest.fn(async () => undefined),
      updateSyncItem,
    },
    serviceAccount: {
      setAccountName: jest.fn(async () => undefined),
      setAccountNameFromCloud: jest.fn(
        async (_params: IDBSetAccountNameParams, _isCurrent: () => boolean) =>
          undefined,
      ),
    },
    serviceKeylessCloudSync: {
      getCloudAccountImportGeneration: () => generation,
      getLocalMutationSyncCredential: jest.fn(async () => undefined),
      runWithCloudAccountImportLock: async <T>(operation: () => Promise<T>) =>
        operation(),
    },
    servicePrimeCloudSync: {
      getSyncCredentialSafe: jest.fn(async () => credential),
      getPublicAccountSnapshotImportGeneration: () => 0,
      getAllLocalSyncItems: jest.fn(async () => ({
        items: Array.from(pool.values()),
      })),
      getCloudSyncDataTime: jest.fn(
        async (
          _params?: Parameters<
            IBackgroundApi['servicePrimeCloudSync']['getCloudSyncDataTime']
          >[0],
        ) => 1_750_000_000_000,
      ),
      publishPublicAccountSnapshotStatus: jest.fn(
        async ({
          counts,
        }: {
          counts: NonNullable<
            IPrimeCloudSyncPersistAtomData['publicAccountSnapshotStatus']
          >;
        }) => {
          mockConfig = { ...mockConfig, publicAccountSnapshotStatus: counts };
        },
      ),
    },
  };
  const manager = new CloudSyncFlowManagerAccount({
    backgroundApi: bg as unknown as IBackgroundApi,
  });
  return {
    manager,
    pool,
    wallet,
    bg,
    updateSyncItem,
    cancel: () => {
      generation += 1;
    },
  };
}

async function encryptedItem(
  manager: CloudSyncFlowManagerAccount,
  snapshot: unknown = publicAccountTestSnapshot(),
  accountId = getPublicAccountSnapshotId(publicAccountTestSnapshot()),
  selectedCredential = credential,
) {
  const rawKey = `${EPrimeCloudSyncDataType.Account} >> ${accountId}`;
  const item = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
    key: manager.rawKeyToHashKey(rawKey),
    rawDataJson: {
      dataType: EPrimeCloudSyncDataType.Account,
      rawKey,
      payload: {
        name: (snapshot as { account?: { name?: string } }).account?.name ?? '',
        accountId,
        publicAccountSnapshot: snapshot,
      },
    } as ICloudSyncRawDataJson,
    syncCredential: selectedCredential,
    dataTime: 1_750_000_000_000,
  });
  item.rawData = '';
  item.rawKey = '';
  item.serverUploaded = true;
  return item;
}

describe('public account snapshot Cloud scene integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConfig = { isCloudSyncEnabled: false, isCloudSyncEnabledKeyless: true };
    jest
      .mocked(importPublicAccountSnapshots)
      .mockImplementation(async ({ snapshots, action }) => ({
        appliedSnapshotIds: snapshots.map((value) =>
          getPublicAccountSnapshotId(
            value as ReturnType<typeof publicAccountTestSnapshot>,
          ),
        ),
        added: action === 'delete' ? 0 : snapshots.length,
        deleted: action === 'delete' ? snapshots.length : 0,
        skippedSnapshotIds: [],
        updated: 0,
        indexedAccountsChanged: false,
        issuesBySnapshotId: {},
        unchanged: 0,
        pending: 0,
        conflicts: 0,
        rejected: 0,
        cancelled: false,
      }));
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('offline public account apply never reselects using the generic credential reader', async () => {
    const h = harness();
    const item = await encryptedItem(h.manager);
    await h.manager.syncToScene({
      items: [item],
      syncCredential: credential,
      localOnly: true,
    });
    expect(
      h.bg.serviceKeylessCloudSync.getLocalMutationSyncCredential,
    ).toHaveBeenCalledTimes(1);
    expect(
      h.bg.servicePrimeCloudSync.getSyncCredentialSafe,
    ).not.toHaveBeenCalled();
    expect(importPublicAccountSnapshots).not.toHaveBeenCalled();
  });

  test.each([
    ['valid', false],
    ['valid', true],
    ['invalid cipher', true],
    ['wrong ID', true],
  ] as const)(
    'only forwards a collision with authenticated current ciphertext and wire identity to the account apply boundary: %s (deleted=%s)',
    async (scenario, isDeleted) => {
      const h = harness();
      const fixtureCredential = credential.keylessCredential;
      if (!fixtureCredential)
        throw new OneKeyLocalError('Missing fixture credential');
      const selected: ICloudSyncCredential = {
        ...credential,
        keylessCredential: {
          ...fixtureCredential,
          pwdHash: 'hw-dek-archive-fixture',
        },
      };
      h.bg.servicePrimeCloudSync.getSyncCredentialSafe.mockResolvedValue(
        selected,
      );
      const snapshot = publicAccountTestSnapshot();
      const item = await encryptedItem(
        h.manager,
        snapshot,
        undefined,
        selected,
      );
      item.isDeleted = isDeleted;
      if (scenario === 'invalid cipher') item.data = 'inauthentic-fixture';
      if (scenario === 'wrong ID') item.id = `wrong-${item.id}`;
      const foreignCopy: IDBCloudSyncItem = {
        ...item,
        pwdHash: 'foreign-cloud-fixture',
        data: 'opaque-foreign-ciphertext',
        localSceneUpdated: true,
        isDeleted: false,
      };
      const foreignAccountsByWireId = new Map([[item.id, foreignCopy]]);
      await h.manager.syncToScene({
        syncCredential: selected,
        items: [item],
        foreignAccountsByWireId,
      });
      if (scenario === 'valid') {
        expect(importPublicAccountSnapshots).toHaveBeenCalledWith(
          expect.objectContaining({
            action: isDeleted ? 'delete' : 'copy',
            foreignAccountsByWireId,
            snapshots: [snapshot],
          }),
        );
      } else {
        expect(importPublicAccountSnapshots).not.toHaveBeenCalled();
      }
      // Only the atomic database path may acknowledge a collided source.
      expect(h.updateSyncItem).not.toHaveBeenCalled();
    },
  );

  test('clears pending issues for skipped snapshots and keeps them available for later replay', async () => {
    const h = harness();
    const matching = publicAccountTestSnapshot(0);
    const missing = publicAccountTestSnapshot(1);
    missing.wallet.kind = 'hd';
    const matchingId = getPublicAccountSnapshotId(matching);
    const missingId = getPublicAccountSnapshotId(missing);
    const items = await Promise.all([
      encryptedItem(h.manager, matching, matchingId),
      encryptedItem(h.manager, missing, missingId),
    ]);
    const [matchingItem, missingItem] = items;
    items.forEach((item) => h.pool.set(item.id, item));
    jest.mocked(importPublicAccountSnapshots).mockResolvedValueOnce({
      appliedSnapshotIds: [matchingId],
      skippedSnapshotIds: [missingId],
      updated: 0,
      indexedAccountsChanged: false,
      added: 1,
      deleted: 0,
      unchanged: 0,
      pending: 0,
      conflicts: 0,
      rejected: 0,
      cancelled: false,
      issuesBySnapshotId: {},
    });

    await h.manager.syncToScene({ syncCredential: credential, items });

    expect(mockConfig.publicAccountSnapshotStatus).toMatchObject({
      added: 1,
      pending: 0,
    });
    expect(
      h.bg.servicePrimeCloudSync.publishPublicAccountSnapshotStatus,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        updates: expect.arrayContaining([
          { id: missingItem.id, issue: undefined },
        ]),
      }),
    );
    expect(h.pool.get(matchingItem.id)?.localSceneUpdated).toBe(true);
    expect(h.pool.get(missingItem.id)).toMatchObject({
      localSceneUpdated: false,
      data: missingItem.data,
      serverUploaded: true,
    });

    await h.manager.syncToScene({ syncCredential: credential, items });

    expect(importPublicAccountSnapshots).toHaveBeenLastCalledWith(
      expect.objectContaining({ snapshots: [missing] }),
    );
    expect(h.pool.get(missingItem.id)?.localSceneUpdated).toBe(true);
  });

  test('skipping a wallet does not notify account consumers of a change', async () => {
    const h = harness();
    const snapshot = publicAccountTestSnapshot();
    const id = getPublicAccountSnapshotId(snapshot);
    const item = await encryptedItem(h.manager, snapshot, id);
    h.pool.set(item.id, item);
    jest.mocked(importPublicAccountSnapshots).mockResolvedValueOnce({
      appliedSnapshotIds: [],
      skippedSnapshotIds: [id],
      updated: 0,
      indexedAccountsChanged: false,
      added: 0,
      deleted: 0,
      unchanged: 0,
      pending: 0,
      conflicts: 0,
      rejected: 0,
      cancelled: false,
      issuesBySnapshotId: {},
    });
    const onAccountsChanged = jest.fn();
    await h.manager.syncToScene({
      syncCredential: credential,
      items: [item],
      onAccountsChanged,
    });
    expect(onAccountsChanged).not.toHaveBeenCalled();
    expect(h.updateSyncItem).not.toHaveBeenCalled();
  });

  test('forced replay can repair the index of a locally built snapshot', async () => {
    const h = harness();
    const item = await encryptedItem(h.manager);
    item.localSceneUpdated = true;
    item.serverUploaded = false;
    h.pool.set(item.id, item);
    jest.mocked(importPublicAccountSnapshots).mockResolvedValueOnce({
      appliedSnapshotIds: [
        getPublicAccountSnapshotId(publicAccountTestSnapshot()),
      ],
      skippedSnapshotIds: [],
      updated: 0,
      indexedAccountsChanged: true,
      added: 0,
      deleted: 0,
      unchanged: 1,
      pending: 0,
      conflicts: 0,
      rejected: 0,
      cancelled: false,
      issuesBySnapshotId: {},
    });
    const onAccountsChanged = jest.fn();
    await h.manager.syncToScene({
      syncCredential: credential,
      items: [item],
      forceSync: true,
      onAccountsChanged,
    });
    expect(importPublicAccountSnapshots).toHaveBeenCalledTimes(1);
    expect(onAccountsChanged).toHaveBeenCalledTimes(1);
  });

  test('decrypts real Cloud ciphertext, copies data and acknowledges in batches without an echo', async () => {
    const h = harness();
    const items = await Promise.all(
      Array.from({ length: 100 }, async (_, index) => {
        const snapshot = publicAccountTestSnapshot(index);
        return encryptedItem(
          h.manager,
          snapshot,
          getPublicAccountSnapshotId(snapshot),
        );
      }),
    );
    items.forEach((item) => h.pool.set(item.id, item));
    await h.manager.syncToScene({ syncCredential: credential, items });
    expect(importPublicAccountSnapshots).toHaveBeenCalledTimes(1);
    expect(
      jest.mocked(importPublicAccountSnapshots).mock.calls[0][0].snapshots,
    ).toHaveLength(100);
    expect(h.updateSyncItem).toHaveBeenCalledTimes(2);
    expect(
      Array.from(h.pool.values()).every(
        (item) =>
          item.localSceneUpdated && item.serverUploaded && !item.rawData,
      ),
    ).toBe(true);
    expect(h.bg.localDb.getAccountSafe).not.toHaveBeenCalled();
    expect(mockConfig.publicAccountSnapshotStatus?.added).toBe(100);
  });

  test('future formats, unknown fields, wrong keys and oversized records never reach import', async () => {
    const h = harness();
    const known = await encryptedItem(h.manager);
    const future = await encryptedItem(
      h.manager,
      { ...publicAccountTestSnapshot(), version: 2, futureField: true },
      'cloud-public-account:v2:future',
    );
    const unknownField = await encryptedItem(
      h.manager,
      { ...publicAccountTestSnapshot(), secret: 'invalid-field' },
      'cloud-public-account:v1:bad-fields',
    );
    const wrongKey = await encryptedItem(
      h.manager,
      publicAccountTestSnapshot(),
      'cloud-public-account:v1:wrong-key',
    );
    const large = {
      ...known,
      id: 'oversized',
      data: 'x'.repeat(64 * 1024 + 1),
    };
    const items = [future, unknownField, wrongKey, large, known];
    items.forEach((item) => h.pool.set(item.id, item));
    await h.manager.syncToScene({ syncCredential: credential, items });
    expect(
      jest.mocked(importPublicAccountSnapshots).mock.calls[0][0].snapshots,
    ).toHaveLength(1);
    expect(h.pool.get(future.id)?.localSceneUpdated).toBe(false);
    expect(h.pool.get(unknownField.id)?.localSceneUpdated).toBe(false);
    expect(h.pool.get(known.id)?.localSceneUpdated).toBe(true);
    expect(mockConfig.publicAccountSnapshotStatus).toMatchObject({
      needsUpdate: 1,
      rejected: 3,
      added: 1,
    });
    expect(h.pool.size).toBe(5);
  });

  test('applies a remote deletion before acknowledging its retained tombstone', async () => {
    const h = harness();
    const item = await encryptedItem(h.manager);
    item.isDeleted = true;
    h.pool.set(item.id, item);
    await h.manager.syncToScene({ syncCredential: credential, items: [item] });
    expect(importPublicAccountSnapshots).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'delete',
        snapshots: [publicAccountTestSnapshot()],
      }),
    );
    expect(h.pool.get(item.id)).toMatchObject({
      isDeleted: true,
      localSceneUpdated: true,
    });
    expect(h.manager.removeSyncItemIfServerDeleted).toBe(false);
  });

  test('does not acknowledge a remote deletion that lacks a local wallet or has conflicting data', async () => {
    const h = harness();
    const item = await encryptedItem(h.manager);
    item.isDeleted = true;
    h.pool.set(item.id, item);
    jest.mocked(importPublicAccountSnapshots).mockResolvedValueOnce({
      appliedSnapshotIds: [],
      skippedSnapshotIds: [],
      updated: 0,
      indexedAccountsChanged: false,
      added: 0,
      deleted: 0,
      unchanged: 0,
      pending: 0,
      conflicts: 1,
      rejected: 0,
      cancelled: false,
      issuesBySnapshotId: {
        [getPublicAccountSnapshotId(publicAccountTestSnapshot())]: 'conflicts',
      },
    });
    await h.manager.syncToScene({ syncCredential: credential, items: [item] });
    expect(h.pool.get(item.id)?.localSceneUpdated).toBe(false);
    expect(
      h.bg.servicePrimeCloudSync.publishPublicAccountSnapshotStatus,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        updates: [{ id: item.id, issue: 'conflicts' }],
      }),
    );
  });

  test.each([false, true])(
    'floors ordinary account updates against downloaded versions after restart (deleted=%s)',
    async (isDeleted) => {
      const h = harness();
      const snapshot = publicAccountTestSnapshot();
      const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
      const { accountKey, entry } = snapshotToWalletAccountsV4Entry(
        snapshot,
        1_750_000_000_000,
      );
      const { keyInfo, rawDataJson } = buildWalletAccountsV4Record({
        v: 4,
        w: snapshot.wallet,
        a: { [accountKey]: entry },
      });
      const correctedNow = 1_750_000_000_000;
      const downloaded =
        await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
          key: keyInfo.key,
          rawDataJson,
          syncCredential: credential,
          dataTime: correctedNow + 1000,
        });
      downloaded.rawData = '';
      h.pool.set(downloaded.id, downloaded);
      // A fresh process has no last-issued timestamp for this downloaded row.
      h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockImplementation(
        async (params) =>
          Math.max(correctedNow, (params?.existingDataTime ?? 0) + 1),
      );

      const updated = await h.manager.buildSyncItemByDBQuery({
        dbRecord: account,
        isDeleted,
        dataTime: undefined,
        syncCredential: credential,
      });

      expect(
        h.bg.servicePrimeCloudSync.getCloudSyncDataTime,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          existingDataTime: downloaded.dataTime,
        }),
      );
      expect(updated).toMatchObject({
        id: keyInfo.key,
        isDeleted: false,
        dataTime: (downloaded.dataTime ?? 0) + 1,
        serverUploaded: false,
      });
      const decrypted = await cloudSyncItemBuilder.decryptSyncItem({
        item: { ...updated! },
        syncCredential: credential,
      });
      const { bundle } = parseWalletAccountsV4Record(decrypted.rawDataJson);
      expect(isWalletAccountsV4Tombstone(bundle.a[accountKey])).toBe(isDeleted);
    },
  );

  test('explicit trusted re-add restores the historical name with a newer existing timestamp', async () => {
    const h = harness();
    const snapshot = publicAccountTestSnapshot();
    snapshot.account.name = 'Historical account name';
    const tombstone = await encryptedItem(h.manager, snapshot);
    tombstone.isDeleted = true;
    h.pool.set(tombstone.id, tombstone);
    h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockResolvedValue(
      1_750_000_000_001,
    );
    const account = {
      ...publicAccountSnapshotToAccount(snapshot, h.wallet.id),
      name: 'New default name',
    };
    const target: ICloudSyncTargetAccount = {
      targetId: account.id,
      dataType: EPrimeCloudSyncDataType.Account,
      account,
    };
    expect(
      await h.manager.buildSyncItemForExplicitAccountCreation({
        target,
        syncCredential: credential,
        creationContext: {},
      }),
    ).toBeUndefined();
    await withPublicAccountCreationContext(async (creationContext) => {
      const restored = await h.manager.buildSyncItemForExplicitAccountCreation({
        target,
        syncCredential: credential,
        creationContext,
      });
      expect(restored).toMatchObject({
        name: 'Historical account name',
        item: { isDeleted: false, dataTime: 1_750_000_000_001 },
      });
      const decrypted =
        restored &&
        (await cloudSyncItemBuilder.decryptSyncItem({
          item: { ...restored.item },
          syncCredential: credential,
        }));
      expect(decrypted?.rawDataJson?.payload).toMatchObject({
        name: 'Historical account name',
      });
    });
    expect(h.pool.get(tombstone.id)?.isDeleted).toBe(true);
    const v4KeyInfo = getWalletAccountsV4KeyInfoForWallet(h.wallet);
    if (v4KeyInfo) {
      h.pool.set(v4KeyInfo.key, {
        ...tombstone,
        id: v4KeyInfo.key,
        rawKey: v4KeyInfo.rawKey,
        isDeleted: false,
      });
    }
    await expect(
      h.manager.buildInitSyncDBItems({
        dbRecords: [account],
        allDevices: [
          { id: 'local-device', vendor: 'onekey' },
        ] as unknown as Parameters<
          CloudSyncFlowManagerAccount['buildInitSyncDBItems']
        >[0]['allDevices'],
        initDataTime: undefined,
        syncCredential: credential,
      }),
    ).resolves.toEqual([]);
  });

  test.each(['missing', 'mismatch', 'decrypt-failed'] as const)(
    'explicit re-add records local creation when its credential is %s',
    async (scenario) => {
      const h = harness();
      const snapshot = publicAccountTestSnapshot();
      const record = await encryptedItem(h.manager, snapshot);
      record.isDeleted = true;
      if (scenario === 'mismatch') record.pwdHash = 'foreign-cloud-fixture';
      if (scenario === 'decrypt-failed') record.data = 'invalid-ciphertext';
      h.pool.set(record.id, record);
      const saved = { ...record };
      const creationTime = 1_750_000_000_100;
      h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockResolvedValue(
        creationTime,
      );
      const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
      const onDeferred = jest.fn();
      await withPublicAccountCreationContext(async (creationContext) => {
        await expect(
          h.manager.buildSyncItemForExplicitAccountCreation({
            target: {
              targetId: account.id,
              dataType: EPrimeCloudSyncDataType.Account,
              account,
            },
            syncCredential: scenario === 'missing' ? undefined : credential,
            creationContext,
            onDeferred,
          }),
        ).resolves.toMatchObject({
          item: {
            id: record.id,
            dataTime: creationTime,
            isDeleted: false,
            pwdHash: '',
            data: undefined,
            serverUploaded: false,
            localSceneUpdated: true,
          },
        });
      });
      expect(onDeferred).not.toHaveBeenCalled();
      expect(h.pool.get(record.id)).toEqual(saved);
    },
  );

  test('explicit re-add defers when a pending removal belongs to a different Cloud key', async () => {
    const h = harness();
    const snapshot = publicAccountTestSnapshot();
    const record = await encryptedItem(h.manager, snapshot);
    record.pwdHash = 'foreign-cloud-fixture';
    record.pendingPublicAccountDeletionAt = 1_750_000_000_050;
    h.pool.set(record.id, record);
    const saved = { ...record };
    const requestedAt = 1_750_000_000_100;
    h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockResolvedValue(
      requestedAt,
    );
    const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
    const onDeferred = jest.fn();
    await withPublicAccountCreationContext(async (creationContext) => {
      await expect(
        h.manager.buildSyncItemForExplicitAccountCreation({
          target: {
            targetId: account.id,
            dataType: EPrimeCloudSyncDataType.Account,
            account,
          },
          syncCredential: credential,
          creationContext,
          requestedAt,
          onDeferred,
        }),
      ).resolves.toBeUndefined();
    });
    expect(onDeferred).toHaveBeenCalledWith(record.id);
    expect(h.pool.get(record.id)).toEqual(saved);
  });

  test.each([true, false])(
    'explicit re-add rebuilds an unsupported snapshot only when newer: %s',
    async (isNewer) => {
      const h = harness();
      const snapshot = publicAccountTestSnapshot();
      const account = {
        ...publicAccountSnapshotToAccount(snapshot, h.wallet.id),
        name: 'Fresh local name',
      };
      const old = await encryptedItem(h.manager, { ...snapshot, version: 3 });
      old.isDeleted = true;
      h.pool.set(old.id, old);
      const requestedAt = (old.dataTime ?? 0) + (isNewer ? 100 : 0);
      h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockResolvedValue(
        requestedAt,
      );
      const onDeferred = jest.fn();
      const result = await withPublicAccountCreationContext((creationContext) =>
        h.manager.buildSyncItemForExplicitAccountCreation({
          target: {
            targetId: account.id,
            dataType: EPrimeCloudSyncDataType.Account,
            account,
          },
          syncCredential: credential,
          creationContext,
          requestedAt,
          onDeferred,
        }),
      );
      if (isNewer) {
        expect(result?.item).toMatchObject({
          id: old.id,
          dataTime: requestedAt,
          isDeleted: false,
        });
        expect(result?.item.rawData).toContain(account.name);
        expect(result?.item.data).toBeFalsy();
        expect(onDeferred).not.toHaveBeenCalled();
      } else {
        expect(result).toBeUndefined();
        expect(onDeferred).toHaveBeenCalledWith(old.id);
      }
      expect(h.pool.get(old.id)).toBe(old);
    },
  );

  test('explicit re-add keeps a same-ID deletion with a conflicting public identity', async () => {
    const h = harness();
    const snapshot = publicAccountTestSnapshot();
    const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
    const old = await encryptedItem(h.manager, snapshot);
    old.isDeleted = true;
    h.pool.set(old.id, old);
    const requestedAt = (old.dataTime ?? 0) + 100;
    h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockResolvedValue(
      requestedAt,
    );
    const onDeferred = jest.fn();
    const result = await withPublicAccountCreationContext((creationContext) =>
      h.manager.buildSyncItemForExplicitAccountCreation({
        target: {
          targetId: account.id,
          dataType: EPrimeCloudSyncDataType.Account,
          account: {
            ...account,
            address: '0x2222222222222222222222222222222222222222',
          },
        },
        syncCredential: credential,
        creationContext,
        requestedAt,
        onDeferred,
      }),
    );
    expect(result).toBeUndefined();
    expect(onDeferred).toHaveBeenCalledWith(old.id);
    expect(h.pool.get(old.id)).toBe(old);
  });

  test.each([
    { kind: 'uploaded-tombstone', changed: false },
    { kind: 'uploaded-tombstone', changed: true },
    { kind: 'local-tombstone', changed: false },
    { kind: 'local-tombstone', changed: true },
    { kind: 'pending-deletion', changed: false },
    { kind: 'pending-deletion', changed: true },
  ] as const)(
    'only advances an explicit re-add past its initial $kind version (changed: $changed)',
    async ({ kind, changed }) => {
      const h = harness();
      const snapshot = publicAccountTestSnapshot();
      const observed = await encryptedItem(h.manager, snapshot);
      const requestedAt = 1_750_000_000_000;
      if (kind === 'pending-deletion') {
        observed.isDeleted = false;
        observed.dataTime = requestedAt - 10;
        observed.pendingPublicAccountDeletionAt = requestedAt + 5;
      } else {
        observed.isDeleted = true;
        observed.serverUploaded = kind === 'uploaded-tombstone';
      }
      const expectedFloor = Math.max(
        observed.dataTime ?? 0,
        observed.pendingPublicAccountDeletionAt ?? 0,
      );
      h.pool.set(
        observed.id,
        changed
          ? {
              ...observed,
              ...(kind === 'pending-deletion'
                ? { pendingPublicAccountDeletionAt: expectedFloor + 1 }
                : { dataTime: expectedFloor + 1 }),
            }
          : { ...observed },
      );
      h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockResolvedValue(
        requestedAt,
      );
      const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
      const restored = await withPublicAccountCreationContext(
        (creationContext) =>
          h.manager.buildSyncItemForExplicitAccountCreation({
            target: {
              targetId: account.id,
              dataType: EPrimeCloudSyncDataType.Account,
              account,
            },
            syncCredential: credential,
            creationContext,
            requestedAt,
            observedVersions: new Map([[observed.id, observed]]),
          }),
      );
      if (changed) {
        expect(restored).toBeUndefined();
      } else {
        expect(restored?.item).toMatchObject({
          dataTime: expectedFloor + 1,
          isDeleted: false,
        });
        expect(restored?.item.pendingPublicAccountDeletionAt).toBeUndefined();
        expect(restored?.item.data).toBeTruthy();
      }
    },
  );

  test('explicit re-add recovers the legacy indexed display name when the account tombstone retained a default name', async () => {
    const h = harness();
    const snapshot = publicAccountTestSnapshot();
    const tombstone = await encryptedItem(h.manager, snapshot);
    tombstone.isDeleted = true;
    h.pool.set(tombstone.id, tombstone);
    h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockResolvedValue(
      1_750_000_000_001,
    );
    const indexedItem = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson(
      {
        key: 'legacy-indexed-fixture',
        syncCredential: credential,
        dataTime: 1_749_000_000_000,
        rawDataJson: {
          dataType: EPrimeCloudSyncDataType.IndexedAccount,
          rawKey: 'indexed-fixture',
          payload: {
            walletXfp: PUBLIC_ACCOUNT_TEST_XFP,
            index: 0,
            name: 'Original indexed display name',
          },
        },
      },
    );
    Object.assign(h.bg.servicePrimeCloudSync, {
      syncManagers: {
        indexedAccount: { getSyncItem: async () => indexedItem },
      },
    });
    const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
    await withPublicAccountCreationContext(async (creationContext) => {
      const restored = await h.manager.buildSyncItemForExplicitAccountCreation({
        target: {
          targetId: account.id,
          dataType: EPrimeCloudSyncDataType.Account,
          account,
        },
        syncCredential: credential,
        creationContext,
      });
      expect(restored?.name).toBe('Original indexed display name');
    });
  });

  test('an aborted runner operation cannot reach apply or acknowledge a tombstone', async () => {
    const h = harness();
    const item = await encryptedItem(h.manager);
    item.isDeleted = true;
    h.pool.set(item.id, item);
    await h.manager.syncToScene({
      syncCredential: credential,
      items: [item],
      isCurrent: () => false,
    });
    expect(importPublicAccountSnapshots).not.toHaveBeenCalled();
    expect(h.updateSyncItem).not.toHaveBeenCalled();
  });

  test('cancellation during decryption does not copy data or acknowledge records', async () => {
    const h = harness();
    const item = await encryptedItem(h.manager);
    h.pool.set(item.id, item);
    const decrypt =
      cloudSyncItemBuilder.decryptSyncItem.bind(cloudSyncItemBuilder);
    jest
      .spyOn(cloudSyncItemBuilder, 'decryptSyncItem')
      .mockImplementationOnce(async (params) => {
        const result = await decrypt(params);
        h.cancel();
        return result;
      });
    await h.manager.syncToScene({ syncCredential: credential, items: [item] });
    expect(importPublicAccountSnapshots).not.toHaveBeenCalled();
    expect(h.updateSyncItem).not.toHaveBeenCalled();
  });

  test('a recovery scan creates a missing snapshot at the historical timestamp and skips it on replay', async () => {
    const h = harness();
    const snapshot = publicAccountTestSnapshot();
    const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
    const params = {
      dbRecords: [account],
      initDataTime: PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
      syncCredential: credential,
    };
    const getDataTime = h.bg.servicePrimeCloudSync.getCloudSyncDataTime;
    getDataTime.mockImplementation(async (options) =>
      options?.allowHistoricalTime
        ? (options.explicitHistoricalTime ?? 1_750_000_000_000)
        : 1_750_000_000_000,
    );

    const recovered = await h.manager.buildInitSyncDBItems(params);

    expect(recovered).toEqual([
      expect.objectContaining({
        data: expect.any(String),
        dataTime: PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
        isDeleted: false,
        serverUploaded: false,
      }),
    ]);
    recovered.forEach((item) => h.pool.set(item.id, item));
    await expect(h.manager.buildInitSyncDBItems(params)).resolves.toEqual([]);
  });

  test.each([undefined, PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME])(
    'initialization skips a legacy deleted account before cleanup (time: %s)',
    async (initDataTime) => {
      const h = harness();
      const lookupIndexedAccountsById = initDataTime !== undefined;
      const [second, deleted, tenth] = [1, 4, 9].map((index) =>
        publicAccountSnapshotToAccount(
          publicAccountTestSnapshot(index),
          h.wallet.id,
        ),
      );
      h.bg.localDb.getAllIndexedAccounts.mockResolvedValue({
        indexedAccounts: [second, tenth].map(({ indexedAccountId }) => ({
          id: indexedAccountId,
        })),
      });

      h.bg.localDb.getRecordsByIds.mockResolvedValue({
        records: [
          { id: second.indexedAccountId ?? '' },
          undefined,
          { id: tenth.indexedAccountId ?? '' },
        ],
      });
      const items = await h.manager.buildInitSyncDBItems({
        dbRecords: [second, deleted, tenth, deleted],
        initDataTime,
        syncCredential: credential,
        lookupIndexedAccountsById,
      });

      const v4KeyInfo = getWalletAccountsV4KeyInfoForWallet(h.wallet);
      expect(items.map(({ id }) => id)).toEqual([v4KeyInfo?.key]);
      const decrypted = await cloudSyncItemBuilder.decryptSyncItem({
        item: { ...items[0] },
        syncCredential: credential,
      });
      const { bundle } = parseWalletAccountsV4Record(decrypted.rawDataJson);
      expect(Object.keys(bundle.a).toSorted()).toEqual(
        [
          buildWalletAccountsV4AccountKeyFromAccount(second)!,
          buildWalletAccountsV4AccountKeyFromAccount(tenth)!,
        ].toSorted(),
      );
      if (lookupIndexedAccountsById) {
        expect(h.bg.localDb.getRecordsByIds).toHaveBeenCalledTimes(1);
        expect(h.bg.localDb.getRecordsByIds).toHaveBeenCalledWith({
          name: ELocalDBStoreNames.IndexedAccount,
          ids: [
            second.indexedAccountId,
            deleted.indexedAccountId,
            tenth.indexedAccountId,
          ],
        });
      } else {
        expect(h.bg.localDb.getRecordsByIds).not.toHaveBeenCalled();
      }
    },
  );

  test('stops the recovery scan on cancellation before processing the next account', async () => {
    const h = harness();
    let current = true;
    const original = h.manager.buildWalletAccountsV4SyncItemForWallet.bind(
      h.manager,
    );
    const buildV4 = jest
      .spyOn(h.manager, 'buildWalletAccountsV4SyncItemForWallet')
      .mockImplementationOnce(async (params) => {
        const built = await original(params);
        current = false;
        return built;
      });
    const accounts = [0, 1].map((index) =>
      publicAccountSnapshotToAccount(
        publicAccountTestSnapshot(index),
        h.wallet.id,
      ),
    );

    await expect(
      h.manager.buildInitSyncDBItems({
        dbRecords: accounts,
        initDataTime: PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
        syncCredential: credential,
        isCurrent: () => current,
      }),
    ).resolves.toEqual([]);
    expect(buildV4).toHaveBeenCalledTimes(1);
  });

  test('the shared initializer bounds 1000 lookups and does not re-encrypt unchanged Keyless rows', async () => {
    const h = harness();
    let active = 0;
    let maximum = 0;
    h.bg.localDb.getSyncItemSafe.mockImplementation(async ({ id }) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      active -= 1;
      return {
        id,
        rawKey: '',
        rawData: '',
        dataType: EPrimeCloudSyncDataType.Account,
        data: 'existing encrypted fixture',
        pwdHash: cloudSyncItemBuilder.getPwdHash(credential),
        dataTime: 1_750_000_000_000,
        isDeleted: false,
        localSceneUpdated: true,
        serverUploaded: true,
      };
    });
    const encrypt = jest.spyOn(cloudSyncItemBuilder, 'encryptSyncItem');
    const records = Array.from({ length: 1000 }, (_, index) => ({
      ...publicAccountSnapshotToAccount(
        publicAccountTestSnapshot(),
        'hw-unused',
      ),
      id: `watching--60--public-fixture-${index}`,
      indexedAccountId: undefined,
    }));
    await expect(
      h.manager._buildInitSyncDBItems({
        dbRecords: records,
        syncCredential: credential,
        initDataTime: undefined,
      }),
    ).resolves.toEqual([]);
    expect(h.bg.localDb.getSyncItemSafe).toHaveBeenCalledTimes(1000);
    expect(maximum).toBe(50);
    expect(encrypt).not.toHaveBeenCalled();
  });

  test('a tombstone is sticky inside wallet-accounts-v4 and never overwrites unrelated legacy pool rows', async () => {
    const h = harness();
    const snapshot = publicAccountTestSnapshot();
    const account = publicAccountSnapshotToAccount(snapshot, h.wallet.id);
    const future = await encryptedItem(h.manager, { ...snapshot, version: 2 });
    h.pool.set(future.id, future);
    const deletedV4 = await h.manager.buildSyncItemByDBQuery({
      dbRecord: account,
      isDeleted: true,
      dataTime: undefined,
      syncCredential: credential,
    });
    expect(deletedV4).toBeDefined();
    expect(deletedV4?.id).not.toBe(future.id);
    expect(deletedV4?.isDeleted).toBe(false);
    expect(h.pool.get(future.id)?.data).toBe(future.data);
  });

  test.each([
    'second-decrypt',
    'target-lookup',
    'rename-await',
    'selected-key',
    'unchanged',
  ])('legacy labels honor key/cancel guards through %s', async (phase) => {
    const h = harness();
    const account = {
      ...publicAccountSnapshotToAccount(
        publicAccountTestSnapshot(),
        h.wallet.id,
      ),
      id: 'watching--60--legacy',
      indexedAccountId: undefined,
    };
    const item = await encryptedItem(h.manager, undefined, account.id);
    item.localSceneUpdated = false;
    h.pool.set(item.id, { ...item });
    let current = true;
    let applied = 0;
    jest
      .spyOn(h.manager, 'buildSyncTargetByPayload')
      .mockImplementation(async () => {
        if (phase === 'target-lookup') current = false;
        return {
          targetId: account.id,
          dataType: EPrimeCloudSyncDataType.Account,
          account,
        };
      });
    if (phase === 'selected-key')
      h.bg.servicePrimeCloudSync.getSyncCredentialSafe.mockResolvedValue({
        ...credential,
        masterPasswordUUID: 'changed',
        keylessCredential: undefined,
      });
    const decrypt =
      cloudSyncItemBuilder.decryptSyncItem.bind(cloudSyncItemBuilder);
    let decryptCalls = 0;
    jest
      .spyOn(cloudSyncItemBuilder, 'decryptSyncItem')
      .mockImplementation(async (params) => {
        const result = await decrypt(params);
        decryptCalls += 1;
        if (phase === 'second-decrypt' && decryptCalls === 2) h.cancel();
        return result;
      });
    h.bg.serviceAccount.setAccountNameFromCloud.mockImplementation(
      async (_params, isCurrent) => {
        if (phase === 'rename-await') current = false;
        if (isCurrent()) applied += 1;
      },
    );
    await h.manager.syncToScene({
      syncCredential: credential,
      items: [item],
      isCurrent: () => current,
    });
    expect(h.bg.serviceAccount.setAccountName).not.toHaveBeenCalled();
    expect(applied).toBe(phase === 'unchanged' ? 1 : 0);
    expect(h.pool.get(item.id)?.localSceneUpdated).toBe(phase === 'unchanged');
    if (phase === 'unchanged') {
      expect(h.bg.serviceAccount.setAccountNameFromCloud).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: account.id,
          cloudSyncSource: expect.objectContaining({ id: item.id }),
        }),
        expect.any(Function),
      );
    }
  });

  test.each(['lightning', 'tlightning'] as const)(
    'skips %s accounts in isSupportSync and silently acknowledges legacy remote snapshots in syncToScene',
    async (impl) => {
      const h = harness();
      const fixture = (await publicAccountAllChainFixtures()).find(
        (entry) => entry.impl === impl,
      );
      if (!fixture) throw new OneKeyLocalError(`Missing ${impl} fixture`);
      const account: IDBAccount = {
        ...fixture.account,
        id: fixture.account.id.replace(/^hw-[^-]+/, h.wallet.id),
        indexedAccountId: `${h.wallet.id}--0`,
      };
      expect(
        await h.manager.isSupportSync({
          targetId: account.id,
          dataType: EPrimeCloudSyncDataType.Account,
          account,
          wallet: h.wallet,
        }),
      ).toBe(false);

      const legacySnapshot = normalizePublicAccountSnapshot({
        schema: 'onekey-public-account',
        version: 2,
        capabilities: ['account-copy-v2'],
        wallet: {
          kind: 'hardware',
          xfp: PUBLIC_ACCOUNT_TEST_XFP,
          hidden: false,
        },
        account: {
          impl: fixture.account.impl,
          type: fixture.account.type,
          networkId: fixture.networkId,
          coinType: fixture.account.coinType,
          path: fixture.account.path,
          pathIndex: fixture.account.pathIndex,
          template: fixture.account.template,
          name: fixture.account.name,
          address: fixture.account.address,
          pub: fixture.account.pub || '',
          relPath: fixture.account.relPath,
          addresses:
            'addresses' in fixture.account
              ? fixture.account.addresses
              : undefined,
          networks: fixture.account.networks,
          createAtNetwork: fixture.account.createAtNetwork,
        },
      });
      const item = await encryptedItem(
        h.manager,
        legacySnapshot,
        getPublicAccountSnapshotId(legacySnapshot),
      );
      item.localSceneUpdated = false;
      h.pool.set(item.id, { ...item });

      await h.manager.syncToScene({
        syncCredential: credential,
        items: [item],
      });

      expect(importPublicAccountSnapshots).not.toHaveBeenCalled();
      expect(h.pool.get(item.id)?.localSceneUpdated).toBe(true);
      expect(h.pool.get(item.id)?.data).toBe(item.data);
      expect(
        h.bg.servicePrimeCloudSync.publishPublicAccountSnapshotStatus,
      ).toHaveBeenCalledWith(
        expect.objectContaining({
          counts: expect.objectContaining({
            needsUpdate: 0,
            rejected: 0,
            pending: 0,
            added: 0,
            deleted: 0,
          }),
          updates: [{ id: item.id, issue: undefined }],
        }),
      );
    },
  );

  test('allows per-entry deletion after unrelated wallet updates and blocks historical overwrite/revival', async () => {
    const h = harness();
    const baseTime = 1_750_000_010_000;
    h.bg.servicePrimeCloudSync.getCloudSyncDataTime.mockImplementation(
      async (params) => {
        if (
          params?.allowHistoricalTime &&
          typeof params.explicitHistoricalTime === 'number'
        ) {
          return params.explicitHistoricalTime;
        }
        return Math.max(baseTime, (params?.existingDataTime ?? 0) + 1);
      },
    );
    const accountA = publicAccountSnapshotToAccount(
      publicAccountTestSnapshot(),
      h.wallet.id,
    );
    const accountB: IDBAccount = {
      ...accountA,
      id: `${h.wallet.id}--m/44'/60'/0'/0/1`,
      path: "m/44'/60'/0'/0/1",
      pathIndex: 1,
      indexedAccountId: `${h.wallet.id}--1`,
      address: '0x2222222222222222222222222222222222222222',
      name: 'Account #2',
    };
    const itemA = await h.manager.buildSyncItem({
      target: {
        targetId: accountA.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: accountA,
        wallet: h.wallet,
      },
      syncCredential: credential,
      dataTime: baseTime - 5000,
      allowHistoricalTime: true,
    });
    expect(itemA).toBeDefined();
    if (!itemA) return;
    h.pool.set(itemA.id, itemA);

    // Account B advances the wallet bundle timestamp past baseTime.
    const itemB = await h.manager.buildSyncItem({
      target: {
        targetId: accountB.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: accountB,
        wallet: h.wallet,
      },
      syncCredential: credential,
      dataTime: baseTime,
    });
    expect(itemB).toBeDefined();
    if (!itemB) return;
    h.pool.set(itemB.id, itemB);

    // Deleting account A with an action time (baseTime - 2000) newer than A
    // (baseTime - 5000) but older than B (baseTime) must still write A's
    // tombstone and advance outer time.
    const deletedA = await h.manager.buildSyncItem({
      target: {
        targetId: accountA.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: accountA,
        wallet: h.wallet,
      },
      isDeleted: true,
      allowHistoricalTime: true,
      dataTime: baseTime - 2000,
      syncCredential: credential,
    });
    expect(deletedA).toBeDefined();
    if (!deletedA) return;
    expect(deletedA.dataTime).toBeGreaterThan(itemB.dataTime ?? 0);
    h.pool.set(deletedA.id, deletedA);

    // Historical write older than A's tombstone must NOT revive it.
    const staleRevival = await h.manager.buildSyncItem({
      target: {
        targetId: accountA.id,
        dataType: EPrimeCloudSyncDataType.Account,
        account: accountA,
        wallet: h.wallet,
      },
      isDeleted: false,
      allowHistoricalTime: true,
      dataTime: baseTime - 4000,
      syncCredential: credential,
    });
    expect(staleRevival).toBeUndefined();

    // Custom indexed account name must NOT be overwritten by a historical default name.
    const renamedIa =
      await h.manager.buildWalletAccountsV4ItemForIndexedAccountMutation({
        indexedAccount: {
          id: `${h.wallet.id}--0`,
          walletId: h.wallet.id,
          index: 0,
          name: 'Treasury',
        },
        wallet: h.wallet,
        isDeleted: false,
        syncCredential: credential,
        dataTime: baseTime + 1000,
      });
    expect(renamedIa).toBeDefined();
    if (!renamedIa) return;
    h.pool.set(renamedIa.id, renamedIa);

    const historicalDefaultIa =
      await h.manager.buildWalletAccountsV4ItemForIndexedAccountMutation({
        indexedAccount: {
          id: `${h.wallet.id}--0`,
          walletId: h.wallet.id,
          index: 0,
          name: 'Account #1',
        },
        wallet: h.wallet,
        isDeleted: false,
        syncCredential: credential,
        dataTime: baseTime - 3000,
        allowHistoricalTime: true,
      });
    expect(historicalDefaultIa).toBeUndefined();

    const decrypted = await cloudSyncItemBuilder.decryptSyncItem({
      item: renamedIa,
      syncCredential: credential,
    });
    const { bundle } = parseWalletAccountsV4Record(decrypted.rawDataJson);
    const ia0 = bundle.ia?.['0'];
    expect(ia0 && !('d' in ia0) ? ia0.n : undefined).toBe('Treasury');
  });
});
