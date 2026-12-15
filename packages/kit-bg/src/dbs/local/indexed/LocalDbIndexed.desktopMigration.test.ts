import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { openDB } from 'idb';

import { clearDesktopIndexedDbStartupFault } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import indexedToBucketsMigration from '../../../migrations/indexedToBucketsMigration/indexedToBucketsMigration';
import legacyIndexedDb from '../../../migrations/indexedToBucketsMigration/legacyIndexedDb';
import {
  clearWalletMigrationBlock,
  readDesktopWalletLayoutCompleted,
  writeAppResetMarker,
  writeWalletMigrationBlock,
} from '../../../services/appResetState';
import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_NAME,
  LEGACY_INDEXED_DB_NAME,
} from '../consts';
import { ELocalDBStoreNames } from '../localDBStoreNames';
import { EIndexedDBBucketNames } from '../types';

import { LocalDbIndexed } from './LocalDbIndexed';

import type { IndexedDBAgent } from './IndexedDBAgent';

const desktopApi = Object.getOwnPropertyDescriptor(globalThis, 'desktopApi');
const migrationStore = DESKTOP_LEGACY_MIGRATION_STORE;
const { Account, Context, Wallet, Address, ConnectedSite } = ELocalDBStoreNames;
const {
  account: mainBucket,
  backupAccount,
  address,
  archive,
} = EIndexedDBBucketNames;
const legacyAccount = { id: 'fixture-account', data: 'legacy' };
const backupRecord = { id: legacyAccount.id, data: 'newer backup' };
const addressRecord = { id: 'fixture-address' };

function setCapability(supported: boolean) {
  Object.defineProperty(globalThis, 'desktopApi', {
    configurable: true,
    value: { supportsWalletBucketVersion22: supported },
  });
}

async function boot() {
  return (await new LocalDbIndexed().readyDb) as IndexedDBAgent;
}

function openBucket(bucket: EIndexedDBBucketNames) {
  return openDB(INDEXED_DB_NAME(bucket));
}

async function addToBucket(
  bucket: EIndexedDBBucketNames,
  store: ELocalDBStoreNames,
  record: { id: string },
) {
  const db = await openBucket(bucket);
  try {
    await db.put(store, record);
  } finally {
    db.close();
  }
}

async function makeLegacy() {
  const db = await openDB(LEGACY_INDEXED_DB_NAME, 21, {
    upgrade(upgraded) {
      for (const name of Object.values(ELocalDBStoreNames)) {
        upgraded.createObjectStore(name, { keyPath: 'id' });
      }
    },
  });
  await Promise.all([
    db.put(Account, legacyAccount),
    db.put(Address, addressRecord),
  ]);
  jest
    .spyOn(legacyIndexedDb, 'open')
    .mockResolvedValue(db as Awaited<ReturnType<typeof legacyIndexedDb.open>>);
  return db;
}

beforeEach(() => {
  jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  setCapability(true);
});

afterEach(() => {
  clearDesktopIndexedDbStartupFault();
  jest.restoreAllMocks();
  if (desktopApi) Object.defineProperty(globalThis, 'desktopApi', desktopApi);
  else Reflect.deleteProperty(globalThis, 'desktopApi');
});

it.each([
  { legacy: true, placeholder: false, sibling: undefined, v22: true },
  { legacy: false, placeholder: false, sibling: undefined, v22: true },
  { legacy: true, placeholder: true, sibling: undefined, v22: true },
  { legacy: true, placeholder: false, sibling: address, v22: true },
  { legacy: true, placeholder: false, sibling: archive, v22: true },
  { legacy: true, placeholder: true, sibling: undefined, v22: false },
])(
  'protects the backup before any automatic migration ($legacy, $placeholder, $sibling, $v22)',
  async ({ legacy, placeholder, sibling, v22 }) => {
    // Seed empty v21 schemas. The reset fence skips even placeholder writes.
    setCapability(false);
    await writeWalletMigrationBlock('fixture-reset');
    const seed = await boot();
    await clearWalletMigrationBlock();
    const placeholders = placeholder ? await boot() : undefined;
    if (sibling === address) await addToBucket(address, Address, addressRecord);
    if (sibling === archive) {
      await addToBucket(archive, ConnectedSite, { id: 'fixture-site' });
    }
    await addToBucket(backupAccount, Account, backupRecord);
    for (const bucket of Object.values(EIndexedDBBucketNames)) {
      seed.getIndexedByBucketName(bucket).close();
      placeholders?.getIndexedByBucketName(bucket).close();
    }
    setCapability(v22);
    const source = legacy ? await makeLegacy() : undefined;
    const genericBackup = jest.spyOn(
      indexedToBucketsMigration,
      'migrateBackupedDataToBucket',
    );
    await expect(boot()).rejects.toMatchObject({
      name: 'WalletBackupConfirmationRequired',
    });
    expect(genericBackup).not.toHaveBeenCalled();
    await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(false);
    const main = await openBucket(mainBucket);
    const backup = await openBucket(backupAccount);
    try {
      await expect(main.count(Account)).resolves.toBe(0);
      await expect(main.count(Context)).resolves.toBe(placeholder ? 1 : 0);
      await expect(main.count(Wallet)).resolves.toBe(placeholder ? 3 : 0);
      if (v22) await expect(main.count(migrationStore)).resolves.toBe(0);
      await expect(backup.get(Account, backupRecord.id)).resolves.toEqual(
        backupRecord,
      );
      if (source)
        await expect(source.get(Account, legacyAccount.id)).resolves.toEqual(
          legacyAccount,
        );
    } finally {
      main.close();
      backup.close();
      source?.close();
    }
  },
);

it('copies legacy data in stages and resumes after an interrupted address read', async () => {
  const source = await makeLegacy();
  const failure = new DOMException('Fixture read failed', 'NotReadableError');
  const getAll = legacyIndexedDb.getAll.bind(legacyIndexedDb);
  const read = jest.spyOn(legacyIndexedDb, 'getAll');
  read.mockImplementation((store) => {
    if (store === Address) return Promise.reject(failure);
    return getAll(store);
  });
  const genericBackup = jest.spyOn(
    indexedToBucketsMigration,
    'migrateBackupedDataToBucket',
  );
  await expect(boot()).rejects.toBe(failure);
  const account = await openBucket(mainBucket);
  await expect(account.get(Account, legacyAccount.id)).resolves.toEqual(
    legacyAccount,
  );
  await expect(
    account.get(migrationStore, LEGACY_INDEXED_DB_NAME),
  ).resolves.toMatchObject({ state: 'copied' });
  await expect(account.count(Context)).resolves.toBe(0);
  account.close();
  await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(false);

  read.mockRestore();
  const db = await boot();
  const addresses = db.getIndexedByBucketName(address);
  await expect(addresses.get(Address, addressRecord.id)).resolves.toEqual(
    addressRecord,
  );
  await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(true);
  expect(genericBackup).not.toHaveBeenCalled();
  source.close();
});

it('blocks startup migration for both pending and completed reset fences', async () => {
  const source = await makeLegacy();
  await writeAppResetMarker(
    { operationId: 'fixture-reset', preserveBackupRecovery: false },
    true,
  );
  await expect(boot()).rejects.toThrow('Wallet storage reset is pending');
  await writeAppResetMarker();
  const db = await boot();
  const account = db.getIndexedByBucketName(mainBucket);
  await expect(account.count(Account)).resolves.toBe(0);
  await expect(account.count(Context)).resolves.toBe(0);
  await expect(account.count(migrationStore)).resolves.toBe(0);
  await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(false);
  source.close();
});
