import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';

import { DB_MAIN_CONTEXT_ID } from '@onekeyhq/shared/src/consts/dbConsts';
import { clearDesktopIndexedDbStartupFault } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import indexedToBucketsMigration from '../../../migrations/indexedToBucketsMigration/indexedToBucketsMigration';
import legacyIndexedDb from '../../../migrations/indexedToBucketsMigration/legacyIndexedDb';
import {
  writeAppResetMarker,
  writeWalletMigrationBlock,
} from '../../../services/appResetState';
import ServiceDBBackup from '../../../services/ServiceDBBackup/ServiceDBBackup';
import {
  INDEXED_DB_NAME,
  INDEXED_DB_VERSION,
  LEGACY_INDEXED_DB_NAME,
} from '../consts';
import { ELocalDBStoreNames } from '../localDBStoreNames';
import { EIndexedDBBucketNames } from '../types';

import { LocalDbIndexed } from './LocalDbIndexed';

import type { IndexedDBAgent } from './IndexedDBAgent';

const { account, backupAccount, address, archive } = EIndexedDBBucketNames;
const { Account, Context, Address } = ELocalDBStoreNames;
const before = globalThis.$onekeyIsInBackground;
const handles: IndexedDBAgent[] = [];

beforeEach(() => {
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
  globalThis.$onekeyIsInBackground = true;
});

function closeAll() {
  for (const db of handles.splice(0)) {
    for (const name of Object.values(EIndexedDBBucketNames))
      db.getIndexedByBucketName(name).close();
  }
}

afterEach(() => {
  closeAll();
  globalThis.$onekeyIsInBackground = before;
  clearDesktopIndexedDbStartupFault();
  jest.restoreAllMocks();
});

async function boot() {
  const db = (await new LocalDbIndexed().readyDb) as IndexedDBAgent;
  handles.push(db);
  return db;
}

async function seedBackup() {
  const db = await boot();
  await db
    .getIndexedByBucketName(backupAccount)
    .put(Account, { id: 'fixture-backup' } as never);
  closeAll();
  await deleteDB(INDEXED_DB_NAME(account));
}

it.each([false, true])(
  'keeps manual restore available without importing on startup (old reset fence: %s)',
  async (blocked) => {
    await seedBackup();
    if (blocked) await writeWalletMigrationBlock('fixture');
    const automatic = jest.spyOn(
      indexedToBucketsMigration,
      'migrateBackupedDataToBucket',
    );
    for (let i = 0; i < 2; i += 1) {
      const db = await boot();
      const primary = db.getIndexedByBucketName(account);
      expect(await primary.count(Account)).toBe(0);
      expect(await primary.get(Context, DB_MAIN_CONTEXT_ID)).toBeDefined();
      expect(
        await db.getIndexedByBucketName(backupAccount).count(Account),
      ).toBe(1);
      const service = new ServiceDBBackup({
        backgroundApi: { localDb: { readyDb: Promise.resolve(db) } } as never,
      });
      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(true);
      closeAll();
    }
    expect(automatic).not.toHaveBeenCalled();
  },
);

it('opens an empty wallet with an old reset fence without replaying legacy data', async () => {
  await writeWalletMigrationBlock('fixture');
  const legacy = jest.spyOn(
    indexedToBucketsMigration,
    'migrateOneKeyV5LegacyDBToBucket',
  );
  const db = await boot();
  expect(await db.getIndexedByBucketName(account).count(Context)).toBe(1);
  expect(legacy).not.toHaveBeenCalled();
});

it('does not initialize a wallet during a pending reset', async () => {
  await writeAppResetMarker({
    operationId: 'fixture',
    preserveBackupRecovery: false,
  });
  await expect(boot()).rejects.toThrow('Wallet storage reset is pending');
  expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(
    INDEXED_DB_NAME(account),
  );
});

it.each([address, archive])(
  'keeps a readable primary when only %s is lost',
  async (missing) => {
    const db = await boot();
    await db
      .getIndexedByBucketName(account)
      .put(Account, { id: 'fixture-live' } as never);
    closeAll();
    await deleteDB(INDEXED_DB_NAME(missing));
    const reopened = await boot();
    expect(
      await reopened
        .getIndexedByBucketName(account)
        .get(Account, 'fixture-live'),
    ).toBeDefined();
    expect(
      (await indexedDB.databases()).find(
        (d) => d.name === INDEXED_DB_NAME(account),
      )?.version,
    ).toBe(INDEXED_DB_VERSION);
  },
);

it.each([true, false])(
  'refuses partial loss before creating a replacement primary (backup: %s)',
  async (backup) => {
    const db = await boot();
    if (backup)
      await db
        .getIndexedByBucketName(backupAccount)
        .put(Account, { id: 'fixture' } as never);
    await db
      .getIndexedByBucketName(address)
      .put(Address, { id: 'fixture-address' } as never);
    closeAll();
    await deleteDB(INDEXED_DB_NAME(account));
    await deleteDB(INDEXED_DB_NAME(archive));
    for (let i = 0; i < 2; i += 1)
      await expect(boot()).rejects.toMatchObject({
        name: 'WalletBucketMissing',
      });
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(
      INDEXED_DB_NAME(account),
    );
  },
);

it('aborts a failed legacy read and never falls back to importing a backup', async () => {
  const old = await openDB(LEGACY_INDEXED_DB_NAME, INDEXED_DB_VERSION, {
    upgrade(database) {
      for (const name of Object.values(ELocalDBStoreNames))
        database.createObjectStore(name, { keyPath: 'id' });
    },
  });
  try {
    await old.put(Account, { id: 'legacy-fixture' });
    jest
      .spyOn(legacyIndexedDb, 'open')
      .mockResolvedValue(
        old as Awaited<ReturnType<typeof legacyIndexedDb.open>>,
      );
    const failure = new DOMException('fixture', 'NotReadableError');
    jest.spyOn(legacyIndexedDb, 'getAll').mockRejectedValueOnce(failure);
    const automatic = jest.spyOn(
      indexedToBucketsMigration,
      'migrateBackupedDataToBucket',
    );
    await expect(boot()).rejects.toBe(failure);
    expect(automatic).not.toHaveBeenCalled();
    expect(await old.count(Account)).toBe(1);
    const db = await boot();
    expect(
      await db.getIndexedByBucketName(account).get(Account, 'legacy-fixture'),
    ).toBeDefined();
  } finally {
    old.close();
  }
});
