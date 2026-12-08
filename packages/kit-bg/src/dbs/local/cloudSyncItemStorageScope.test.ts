import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';

import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';

import { SimpleDbEntityCloudSyncAccountIssues } from '../simple/entity/SimpleDbEntityCloudSyncAccountIssues';

import {
  TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX,
  fromScopedCloudSyncItemId,
  isCloudSyncItemIdInScope,
  runScopedCloudSyncRecordUpdater,
  toScopedCloudSyncItemId,
} from './cloudSyncItemStorageScope';
import { LocalDbIndexed } from './indexed/LocalDbIndexed';
import { ELocalDBStoreNames } from './localDBStoreNames';
import { EIndexedDBBucketNames } from './types';

import type { IDBCloudSyncItem } from './types';

let mockRuntimeEnv: 'prod' | 'test' | undefined;

jest.mock('../../states/jotai/jotaiStorageConsts', () => {
  const actual = jest.requireActual<
    typeof import('../../states/jotai/jotaiStorageConsts')
  >('../../states/jotai/jotaiStorageConsts');
  return {
    ...actual,
    getCloudSyncStorageEnvironmentForRuntime: () => mockRuntimeEnv,
    getEnvironmentScopedCloudSyncStorageKey: (
      productionKey: string,
      environment = mockRuntimeEnv,
    ) =>
      actual.getEnvironmentScopedCloudSyncStorageKey(
        productionKey,
        environment,
      ),
  };
});

function buildSyncItem(
  id: string,
  overrides: Partial<IDBCloudSyncItem> = {},
): IDBCloudSyncItem {
  return {
    id,
    dataType: EPrimeCloudSyncDataType.Account,
    rawKey: `Account >> ${id}`,
    rawData: JSON.stringify({ id }),
    data: `cipher-${id}`,
    pwdHash: 'pwd-hash-default',
    dataTime: 1000,
    isDeleted: false,
    localSceneUpdated: true,
    serverUploaded: false,
    ...overrides,
  };
}

describe('CloudSyncItem prod/test storage scope isolation', () => {
  beforeEach(() => {
    mockRuntimeEnv = undefined;
    globalThis.indexedDB = new IDBFactory();
  });

  afterEach(() => {
    mockRuntimeEnv = undefined;
    jest.restoreAllMocks();
  });

  it('defaults uninitialized/prod scope to zero key transformation and scopes test ids under test::', () => {
    const id = 'a1b2c3d4e5f6';
    expect(toScopedCloudSyncItemId(id)).toBe(id);
    expect(fromScopedCloudSyncItemId(id)).toBe(id);
    expect(isCloudSyncItemIdInScope(id)).toBe(true);
    expect(
      isCloudSyncItemIdInScope(
        `${TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX}${id}`,
      ),
    ).toBe(false);

    expect(toScopedCloudSyncItemId(id, 'prod')).toBe(id);
    expect(fromScopedCloudSyncItemId(id, 'prod')).toBe(id);
    expect(isCloudSyncItemIdInScope(id, 'prod')).toBe(true);

    const scopedTestId = toScopedCloudSyncItemId(id, 'test');
    expect(scopedTestId).toBe(`${TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX}${id}`);
    expect(toScopedCloudSyncItemId(scopedTestId, 'test')).toBe(scopedTestId);
    expect(fromScopedCloudSyncItemId(scopedTestId, 'test')).toBe(id);
    expect(isCloudSyncItemIdInScope(scopedTestId, 'test')).toBe(true);
    expect(isCloudSyncItemIdInScope(id, 'test')).toBe(false);
  });

  it('isolates prod and test CloudSyncItem CRUD, counts, and clearRecords in LocalDbIndexed', async () => {
    const db = new LocalDbIndexed();
    mockRuntimeEnv = 'prod';

    const sharedHashId = 'deadbeef0123456789';
    const prodOnlyId = 'prodonly0123456789';
    const testOnlyId = 'testonly0123456789';

    // Write in prod (stored without prefix).
    await db.withTransaction(
      EIndexedDBBucketNames.account,
      async (tx) => {
        const res = await db.txAddRecords({
          tx,
          name: ELocalDBStoreNames.CloudSyncItem,
          records: [
            buildSyncItem(sharedHashId, {
              pwdHash: 'prod-pwd-hash',
              data: 'prod-cipher',
            }),
            buildSyncItem(prodOnlyId, {
              pwdHash: 'prod-pwd-hash',
              data: 'prod-only-cipher',
            }),
          ],
        });
        expect(res.addedIds).toEqual([sharedHashId, prodOnlyId]);
      },
      { skipCloudCredentialWarmup: true },
    );

    // Switch to test runtime: prod rows must be completely invisible.
    mockRuntimeEnv = 'test';
    expect(
      (await db.getAllRecords({ name: ELocalDBStoreNames.CloudSyncItem }))
        .records,
    ).toEqual([]);
    expect(
      (await db.getRecordsCount({ name: ELocalDBStoreNames.CloudSyncItem }))
        .count,
    ).toBe(0);
    expect(
      (
        await db.getRecordsByIds({
          name: ELocalDBStoreNames.CloudSyncItem,
          ids: [sharedHashId],
        })
      ).records,
    ).toEqual([undefined]);

    // Write overlapping id + test-only id in test scope.
    await db.withTransaction(
      EIndexedDBBucketNames.account,
      async (tx) => {
        const res = await db.txAddRecords({
          tx,
          name: ELocalDBStoreNames.CloudSyncItem,
          records: [
            buildSyncItem(sharedHashId, {
              pwdHash: 'test-pwd-hash',
              data: 'test-cipher',
            }),
            buildSyncItem(testOnlyId, {
              pwdHash: 'test-pwd-hash',
              data: 'test-only-cipher',
            }),
          ],
        });
        expect(res.addedIds).toEqual([sharedHashId, testOnlyId]);
      },
      { skipCloudCredentialWarmup: true },
    );

    // Update in test scope sees logical id and stays inside test scope.
    await db.withTransaction(
      EIndexedDBBucketNames.account,
      async (tx) => {
        await db.txUpdateRecords({
          tx,
          name: ELocalDBStoreNames.CloudSyncItem,
          ids: [sharedHashId],
          updater: (record) => {
            expect(record.id).toBe(sharedHashId);
            record.data = 'test-cipher-updated';
            return record;
          },
        });
      },
      { skipCloudCredentialWarmup: true },
    );

    const testRecord = await db.getRecordById({
      name: ELocalDBStoreNames.CloudSyncItem,
      id: sharedHashId,
    });
    expect(testRecord?.id).toBe(sharedHashId);
    expect(testRecord?.data).toBe('test-cipher-updated');
    expect(
      (
        await db.getRecordIds({ name: ELocalDBStoreNames.CloudSyncItem })
      ).toSorted(),
    ).toEqual([sharedHashId, testOnlyId].toSorted());

    // Remove test records via recordPairs (one item) and ids (the other):
    // must delete scoped test rows while leaving prod records untouched.
    await db.withTransaction(
      EIndexedDBBucketNames.account,
      async (tx) => {
        expect(
          (
            await db.txGetRecordsCount({
              tx,
              name: ELocalDBStoreNames.CloudSyncItem,
              id: sharedHashId,
            })
          ).count,
        ).toBe(1);
        expect(
          (
            await db.txGetRecordsCount({
              tx,
              name: ELocalDBStoreNames.CloudSyncItem,
              id: prodOnlyId,
            })
          ).count,
        ).toBe(0);
        expect(
          (
            await db.txGetRecordsCount({
              tx,
              name: ELocalDBStoreNames.CloudSyncItem,
              id: testOnlyId,
            })
          ).count,
        ).toBe(1);
        const { recordPairs } = await db.txGetAllRecords({
          tx,
          name: ELocalDBStoreNames.CloudSyncItem,
        });
        const sharedPair = recordPairs.find(
          (pair) => pair?.[0]?.id === sharedHashId,
        );
        expect(sharedPair).toBeDefined();
        await db.txRemoveRecords({
          tx,
          name: ELocalDBStoreNames.CloudSyncItem,
          recordPairs: sharedPair ? [sharedPair] : [],
        });
        await db.txRemoveRecords({
          tx,
          name: ELocalDBStoreNames.CloudSyncItem,
          ids: [testOnlyId],
        });
      },
      { skipCloudCredentialWarmup: true },
    );
    expect(
      (await db.getRecordsCount({ name: ELocalDBStoreNames.CloudSyncItem }))
        .count,
    ).toBe(0);

    // Switch back to prod: original prod rows remain intact and uncorrupted.
    mockRuntimeEnv = 'prod';
    const prodAll = await db.getAllRecords({
      name: ELocalDBStoreNames.CloudSyncItem,
    });
    expect(prodAll.records.map((r) => r.id).toSorted()).toEqual(
      [prodOnlyId, sharedHashId].toSorted(),
    );
    const prodShared = await db.getRecordById({
      name: ELocalDBStoreNames.CloudSyncItem,
      id: sharedHashId,
    });
    expect(prodShared?.pwdHash).toBe('prod-pwd-hash');
    expect(prodShared?.data).toBe('prod-cipher');
    expect(
      (await db.getRecordsCount({ name: ELocalDBStoreNames.CloudSyncItem }))
        .count,
    ).toBe(2);

    // clearRecords clears the underlying table directly for O(1) cleanup.
    await db.clearRecords({ name: ELocalDBStoreNames.CloudSyncItem });
    expect(
      (await db.getRecordsCount({ name: ELocalDBStoreNames.CloudSyncItem }))
        .count,
    ).toBe(0);
  });

  it('preserves managed object identity and read-only primary key for Realm-like updaters in test scope', async () => {
    class MockRealmObject {
      private readonly _id: string;

      data = 'old';

      constructor(id: string) {
        this._id = id;
      }

      get id() {
        return this._id;
      }
    }

    const managed = new MockRealmObject(
      `${TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX}abc123`,
    );
    const seenIds: string[] = [];
    const result = await runScopedCloudSyncRecordUpdater(
      managed,
      (record) => {
        seenIds.push(record.id);
        record.data = 'new';
        return record;
      },
      'test',
    );

    expect(seenIds).toEqual(['abc123']);
    expect(result).toBe(managed);
    expect(managed.id).toBe(`${TEST_CLOUD_SYNC_ITEM_STORAGE_ID_PREFIX}abc123`);
    expect(managed.data).toBe('new');
  });

  it('scopes SimpleDbEntityCloudSyncAccountIssues entityKey for test while keeping prod key unchanged', () => {
    const entity = new SimpleDbEntityCloudSyncAccountIssues();

    mockRuntimeEnv = undefined;
    expect(entity.entityKey).toBe('simple_db_v5:cloudSyncAccountIssues');

    mockRuntimeEnv = 'prod';
    expect(entity.entityKey).toBe('simple_db_v5:cloudSyncAccountIssues');

    mockRuntimeEnv = 'test';
    expect(entity.entityKey).toBe('simple_db_v5:cloudSyncAccountIssues:test');
  });
});
