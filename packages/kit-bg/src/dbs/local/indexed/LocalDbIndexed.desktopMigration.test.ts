import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { deleteDB, openDB } from 'idb';

import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import {
  clearDesktopIndexedDbStartupFault,
  getDesktopIndexedDbStartupFault,
  setDesktopIndexedDbFaultReporter,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import WebStorage, {
  EWebStorageKeyPrefix,
} from '@onekeyhq/shared/src/storage/WebStorage';
import { ETransactionType } from '@onekeyhq/shared/types/signatureRecord';

import indexedToBucketsMigration from '../../../migrations/indexedToBucketsMigration/indexedToBucketsMigration';
import legacyIndexedDb from '../../../migrations/indexedToBucketsMigration/legacyIndexedDb';
import {
  authorizeDesktopBackupRestore,
  clearWalletMigrationBlock,
  finishAppResetMarker,
  prepareDesktopWalletBucketErasure,
  readAppResetMarker,
  readCancelledDesktopWalletErasure,
  readDesktopWalletLayoutCompleted,
  recordDesktopWalletErasure,
  runWithAppResetLock,
  writeAppResetMarker,
  writeWalletMigrationBlock,
} from '../../../services/appResetState';
import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  EDBAccountType,
  INDEXED_DB_NAME,
  LEGACY_INDEXED_DB_NAME,
  desktopPrimaryWalletStores,
} from '../consts';
import { ELocalDBStoreNames } from '../localDBStoreNames';
import { EIndexedDBBucketNames } from '../types';

import { writeDesktopBackupRestoreReceipt } from './desktopBackupRestore';
import { LocalDbIndexed } from './LocalDbIndexed';

import type { IndexedDBAgent } from './IndexedDBAgent';
import type { IAppResetMarker } from '../../../services/appResetState';

const desktopApi = Object.getOwnPropertyDescriptor(globalThis, 'desktopApi');
const beforeBackground = globalThis.$onekeyIsInBackground;
const desktopApiProxy = Object.getOwnPropertyDescriptor(
  globalThis,
  'desktopApiProxy',
);
const setAppSessionUnlocked = jest.fn(async (_unlocked: boolean) => {});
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
// These cases import the startup services for multiple independent cold boots.
const COLD_START_TEST_TIMEOUT_MS = 15_000;

function setCapability(supported: boolean | undefined) {
  Object.defineProperty(globalThis, 'desktopApi', {
    configurable: true,
    value:
      supported === undefined
        ? {}
        : { supportsWalletBucketVersion22: supported },
  });
}

async function boot() {
  return (await new LocalDbIndexed().readyDb) as IndexedDBAgent;
}

function openBucket(bucket: EIndexedDBBucketNames) {
  return openDB(INDEXED_DB_NAME(bucket));
}

async function addToBucket<Record extends { id: string }>(
  bucket: EIndexedDBBucketNames,
  store: ELocalDBStoreNames,
  record: Record,
) {
  const db = await openBucket(bucket);
  try {
    await db.put(store, record);
  } finally {
    db.close();
  }
}

async function makeLegacy({
  account = true,
  addresses = true,
  archived = false,
} = {}) {
  const db = await openDB(LEGACY_INDEXED_DB_NAME, 21, {
    upgrade(upgraded) {
      for (const name of Object.values(ELocalDBStoreNames)) {
        upgraded.createObjectStore(name, { keyPath: 'id' });
      }
    },
  });
  await Promise.all([
    account ? db.put(Account, legacyAccount) : undefined,
    addresses ? db.put(Address, addressRecord) : undefined,
    archived ? db.put(ConnectedSite, { id: 'fixture-site' }) : undefined,
  ]);
  jest
    .spyOn(legacyIndexedDb, 'open')
    .mockResolvedValue(db as Awaited<ReturnType<typeof legacyIndexedDb.open>>);
  return db;
}

beforeEach(() => {
  globalThis.$onekeyIsInBackground = true;
  jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  setCapability(true);
  setAppSessionUnlocked.mockClear();
  Object.defineProperty(globalThis, 'desktopApiProxy', {
    configurable: true,
    value: {
      security: {
        setAppSessionUnlocked,
        clearHyperLiquidAgentSession: jest.fn(async () => undefined),
      },
    },
  });
});

afterEach(() => {
  globalThis.$onekeyIsInBackground = beforeBackground;
  clearDesktopIndexedDbStartupFault();
  setDesktopIndexedDbFaultReporter(undefined);
  jest.restoreAllMocks();
  if (desktopApi) Object.defineProperty(globalThis, 'desktopApi', desktopApi);
  else Reflect.deleteProperty(globalThis, 'desktopApi');
  if (desktopApiProxy) {
    Object.defineProperty(globalThis, 'desktopApiProxy', desktopApiProxy);
  } else {
    Reflect.deleteProperty(globalThis, 'desktopApiProxy');
  }
});

it.each([
  { legacy: true, placeholder: false, sibling: undefined, v22: true },
  { legacy: false, placeholder: false, sibling: undefined, v22: true },
  { legacy: true, placeholder: true, sibling: undefined, v22: true },
  { legacy: true, placeholder: false, sibling: address, v22: true },
  { legacy: true, placeholder: false, sibling: archive, v22: true },
  { legacy: true, placeholder: false, sibling: 'both', v22: true },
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
    if (sibling === address || sibling === 'both')
      await addToBucket(address, Address, addressRecord);
    if (sibling === archive || sibling === 'both') {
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

it.each([
  { addressData: true, archiveData: false, readFails: false },
  { addressData: false, archiveData: true, readFails: false },
  { addressData: true, archiveData: true, readFails: false },
  { addressData: true, archiveData: true, readFails: true },
  { addressData: true, archiveData: true, readFails: true, hasBackup: true },
])(
  'preserves unmarked auxiliary data and the legacy wallet ($addressData/$archiveData, unreadable: $readFails, backup: $hasBackup)',
  async ({ addressData, archiveData, readFails, hasBackup = false }) => {
    setCapability(false);
    await writeWalletMigrationBlock('fixture-mixed-layout');
    closeBuckets(await boot());
    await clearWalletMigrationBlock();
    const archivedSite = { id: 'fixture-site' };
    if (addressData) await addToBucket(address, Address, addressRecord);
    if (archiveData) await addToBucket(archive, ConnectedSite, archivedSite);
    const source = await makeLegacy();
    if (hasBackup) await addToBucket(backupAccount, Account, backupRecord);
    setCapability(true);
    if (readFails) {
      const error = new DOMException(
        'Unreadable legacy fixture',
        'NotReadableError',
      );
      const read = jest.spyOn(IDBObjectStore.prototype, 'getAll');
      const getAll = read.getMockImplementation();
      if (!getAll) throw new OneKeyLocalError('Missing fixture store reader');
      read.mockImplementation(function (this: IDBObjectStore, ...args) {
        if (
          this.name === Account &&
          this.transaction.db.name === LEGACY_INDEXED_DB_NAME
        ) {
          throw error;
        }
        return getAll.apply(this, args);
      });
      try {
        if (hasBackup) {
          await expect(boot()).rejects.toMatchObject({
            name: 'WalletBackupConfirmationRequired',
          });
        } else {
          await expect(boot()).rejects.toBe(error);
        }
      } finally {
        read.mockRestore();
      }
    } else {
      await expect(boot()).rejects.toMatchObject({
        name: 'LegacyMigrationStateUnknown',
      });
    }
    const [primary, addresses, archives] = await Promise.all(
      [mainBucket, address, archive].map(openBucket),
    );
    try {
      await expect(primary.count(Context)).resolves.toBe(0);
      await expect(primary.count(Wallet)).resolves.toBe(0);
      for (const bucket of [primary, addresses, archives]) {
        await expect(bucket.count(migrationStore)).resolves.toBe(0);
      }
      await expect(addresses.get(Address, addressRecord.id)).resolves.toEqual(
        addressData ? addressRecord : undefined,
      );
      await expect(
        archives.get(ConnectedSite, archivedSite.id),
      ).resolves.toEqual(archiveData ? archivedSite : undefined);
      await expect(source.get(Account, legacyAccount.id)).resolves.toEqual(
        legacyAccount,
      );
      await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(false);
    } finally {
      [primary, addresses, archives, source].forEach((db) => db.close());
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

it.each([mainBucket, address, archive])(
  'reports a malformed migration marker for the %s bucket',
  async (bucket) => {
    await writeWalletMigrationBlock('fixture-reset');
    closeBuckets(await boot());
    await clearWalletMigrationBlock();
    const db = await openBucket(bucket);
    try {
      await db.put(migrationStore, {
        id: LEGACY_INDEXED_DB_NAME,
        state: 'fixture-private-marker',
      });
    } finally {
      db.close();
    }

    const report = jest.fn();
    setDesktopIndexedDbFaultReporter(report);
    report.mockClear();

    await expect(boot()).rejects.toMatchObject({
      name: 'LegacyMigrationMarkerInvalid',
      message: 'Invalid wallet bucket marker',
    });
    await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(false);
    expect(report.mock.calls).toStrictEqual([
      [
        {
          database: INDEXED_DB_NAME(bucket),
          phase: 'migration-marker',
          category: 'legacy-migration-marker-invalid',
          store: migrationStore,
          channel: 'other',
        },
      ],
    ]);
  },
);

it('reports and deduplicates a missing legacy source after the account copy', async () => {
  const source = await makeLegacy();
  const databases = globalThis.indexedDB.databases.bind(globalThis.indexedDB);
  jest
    .spyOn(globalThis.indexedDB, 'databases')
    .mockImplementationOnce(databases)
    .mockImplementationOnce(async () => {
      source.close();
      await deleteDB(LEGACY_INDEXED_DB_NAME);
      return databases();
    });
  const report = jest.fn();
  setDesktopIndexedDbFaultReporter(report);
  report.mockClear();

  const missingSourceError = {
    name: 'LegacyMigrationSourceMissing',
    message: 'The legacy wallet database is unavailable during migration.',
  };
  try {
    await expect(boot()).rejects.toMatchObject(missingSourceError);
    await expect(boot()).rejects.toMatchObject(missingSourceError);
    await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(false);
    const account = await openBucket(mainBucket);
    try {
      await expect(account.get(Account, legacyAccount.id)).resolves.toEqual(
        legacyAccount,
      );
      await expect(
        account.get(migrationStore, LEGACY_INDEXED_DB_NAME),
      ).resolves.toMatchObject({ state: 'copied' });
    } finally {
      account.close();
    }
    expect(report.mock.calls).toStrictEqual([
      [
        {
          database: LEGACY_INDEXED_DB_NAME,
          phase: 'migration-copy',
          category: 'legacy-migration-source-missing',
          store: 'other',
          channel: 'other',
        },
      ],
    ]);
  } finally {
    source.close();
  }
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

function closeBuckets(db: IndexedDBAgent) {
  for (const bucket of Object.values(EIndexedDBBucketNames)) {
    db.getIndexedByBucketName(bucket).close();
  }
}

it.each([
  { capability: undefined, account: true, addresses: false, archived: false },
  { capability: false, account: false, addresses: true, archived: false },
  { capability: false, account: false, addresses: false, archived: true },
])(
  'blocks an unsupported install with legacy data ($capability, $account, $addresses, $archived)',
  async (fixture) => {
    const source = await makeLegacy(fixture);
    setCapability(fixture.capability);
    await expect(boot()).rejects.toMatchObject({ name: 'VersionError' });
    expect(getDesktopIndexedDbStartupFault()).toMatchObject({
      database: LEGACY_INDEXED_DB_NAME,
      category: 'version',
    });
    const primary = await openBucket(mainBucket);
    expect(primary.version).toBe(21);
    await expect(primary.count(Wallet)).resolves.toBe(0);
    await expect(source.count(Account)).resolves.toBe(fixture.account ? 1 : 0);
    await expect(source.count(Address)).resolves.toBe(
      fixture.addresses ? 1 : 0,
    );
    await expect(source.count(ConnectedSite)).resolves.toBe(
      fixture.archived ? 1 : 0,
    );
    primary.close();
    setCapability(true);
    const upgraded = await boot();
    expect(
      await upgraded.getIndexedByBucketName(mainBucket).count(Account),
    ).toBe(fixture.account ? 1 : 0);
    expect(await upgraded.getIndexedByBucketName(address).count(Address)).toBe(
      fixture.addresses ? 1 : 0,
    );
    expect(
      await upgraded.getIndexedByBucketName(archive).count(ConnectedSite),
    ).toBe(fixture.archived ? 1 : 0);
    closeBuckets(upgraded);
    source.close();
  },
);

it.each([
  'all absent',
  'one absent',
  'real progress',
  'changed counter',
  'unknown field',
  'real wallet',
] as const)(
  'recognizes only compatible v21 placeholders (%s)',
  async (shape) => {
    setCapability(false);
    const prior = await boot();
    const primary = prior.getIndexedByBucketName(mainBucket);
    const context = await primary.get(Context, DB_MAIN_CONTEXT_ID);
    if (!context) throw new OneKeyLocalError('Missing fixture context');
    delete context.localSecretEnvelopeCredentialMigrationLastScannedCredentialId;
    if (shape !== 'one absent') {
      delete context.localSecretEnvelopeCredentialMigrated;
      delete context.localSecretEnvelopeCredentialMigratedTargetVersion;
    }
    if (shape === 'real progress')
      context.localSecretEnvelopeCredentialMigratedTargetVersion = 1;
    if (shape === 'changed counter') context.nextSignatureMessageId += 1;
    if (shape === 'unknown field')
      Object.assign(context, { futureField: 'fixture-value' });
    await primary.put(Context, context);
    if (shape === 'real wallet')
      await primary.put(Wallet, { id: 'fixture-wallet' } as never);
    closeBuckets(prior);

    const legacy = await makeLegacy();
    const placeholder = shape === 'all absent' || shape === 'one absent';
    if (placeholder) {
      await expect(boot()).rejects.toMatchObject({ name: 'VersionError' });
    }
    setCapability(true);
    const upgraded = await boot();
    const account = upgraded.getIndexedByBucketName(mainBucket);
    await expect(account.count(Account)).resolves.toBe(placeholder ? 1 : 0);
    await expect(
      account.get(migrationStore, LEGACY_INDEXED_DB_NAME),
    ).resolves.toMatchObject({
      state: placeholder ? 'copied' : 'kept',
    });
    if (!placeholder)
      await expect(account.get(Context, DB_MAIN_CONTEXT_ID)).resolves.toEqual(
        context,
      );
    closeBuckets(upgraded);
    legacy.close();
  },
);

it('initializes an older install with empty legacy storage and preserves an established primary', async () => {
  const source = await makeLegacy({ account: false, addresses: false });
  setCapability(false);
  const initial = await boot();
  expect(await initial.getIndexedByBucketName(mainBucket).count(Wallet)).toBe(
    3,
  );
  await initial
    .getIndexedByBucketName(mainBucket)
    .put(Account, legacyAccount as never);
  await source.put(Address, addressRecord);
  closeBuckets(initial);
  const reopened = await boot();
  expect(await reopened.getIndexedByBucketName(mainBucket).count(Account)).toBe(
    1,
  );
  expect(await reopened.getIndexedByBucketName(address).count(Address)).toBe(0);
  closeBuckets(reopened);
  source.close();
});

it('reports a failed legacy enumeration, blocking v21 without blocking an established v22 primary', async () => {
  const error = new DOMException('fixture read failure', 'SecurityError');
  const enumerate = jest.spyOn(globalThis.indexedDB, 'databases');
  const report = jest.fn();
  setDesktopIndexedDbFaultReporter(report);
  report.mockClear();
  setCapability(false);
  enumerate.mockRejectedValue(error);
  await expect(boot()).rejects.toBe(error);
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({
      database: LEGACY_INDEXED_DB_NAME,
      phase: 'legacy-enumeration',
      category: 'access-denied',
    }),
  );
  await addToBucket(mainBucket, Account, legacyAccount);
  setCapability(true);
  const db = await boot();
  expect(await db.getIndexedByBucketName(mainBucket).count(Account)).toBe(1);
  closeBuckets(db);
});

it.each(['kept', 'copied'] as const)(
  'rejects an archive marker without an address marker (%s)',
  async (state) => {
    const source = await makeLegacy();
    await writeWalletMigrationBlock('fixture-reset');
    closeBuckets(await boot());
    await clearWalletMigrationBlock();
    for (const bucket of [mainBucket, archive]) {
      const db = await openBucket(bucket);
      await db.put(migrationStore, { id: LEGACY_INDEXED_DB_NAME, state });
      db.close();
    }
    await expect(boot()).rejects.toMatchObject({ name: 'WalletBucketMissing' });
    expect(getDesktopIndexedDbStartupFault()).toMatchObject({
      database: INDEXED_DB_NAME(address),
    });
    const addressDb = await openBucket(address);
    expect(await addressDb.count(Address)).toBe(0);
    expect(await addressDb.count(migrationStore)).toBe(0);
    expect(await readDesktopWalletLayoutCompleted()).toBe(false);
    addressDb.close();
    source.close();
  },
);

const erasureCases = [false, true].flatMap((named) =>
  (
    [
      'none',
      'marker read',
      'prepare write',
      'completion write',
      'cancel read',
    ] as const
  ).map((failure) => ({ named, failure })),
);

it.each(erasureCases)(
  'reconciles a cancelled reset (named buckets: $named, failure: $failure)',
  async ({ named, failure }) => {
    const navigatorDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'navigator',
    );
    const factories = new Map<string, IDBFactory>();
    if (named) {
      const open = async (name: string) => {
        let factory = factories.get(name);
        if (!factory) {
          factory = new IDBFactory();
          factories.set(name, factory);
        }
        return { indexedDB: factory };
      };
      const storageBuckets = {
        open,
        keys: async () => Array.from(factories.keys()),
        delete: async (name: string) => {
          factories.delete(name);
        },
      };
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { storageBuckets },
      });
      jest
        .spyOn(IndexedDBPromised, 'getBucketIndexedDBFactory')
        .mockImplementation(async (name) => (await open(name)).indexedDB);
    }
    try {
      const source = await makeLegacy();
      const primary = await boot();
      expect(await primary.getIndexedByBucketName(address).count(Address)).toBe(
        1,
      );
      closeBuckets(primary);
      const marker = {
        operationId: 'fixture-erase',
        preserveBackupRecovery: false,
      };
      await writeAppResetMarker(marker, true);
      const name = (bucket: EIndexedDBBucketNames) =>
        named ? bucket : INDEXED_DB_NAME(bucket);
      const addressDbName = INDEXED_DB_NAME(address);
      const failMarkerRead = () => {
        const original = Object.getOwnPropertyDescriptor(
          IDBObjectStore.prototype,
          'get',
        )?.value as IDBObjectStore['get'];
        return jest
          .spyOn(IDBObjectStore.prototype, 'get')
          .mockImplementation(function (this: IDBObjectStore, key) {
            if (
              this.name === migrationStore &&
              this.transaction.db.name === addressDbName
            ) {
              throw new DOMException(
                'fixture read failure',
                'NotReadableError',
              );
            }
            return original.call(this, key);
          });
      };
      const failureBeforeClear =
        failure === 'marker read' || failure === 'prepare write';
      const journalFailure = failure !== 'none' && !failureBeforeClear;
      await runWithAppResetLock(async () => {
        await recordDesktopWalletErasure(marker.operationId);
        const failedRead =
          failure === 'marker read' ? failMarkerRead() : undefined;
        let writeRejected = false;
        const put = Object.getOwnPropertyDescriptor(
          IDBObjectStore.prototype,
          'put',
        )?.value as IDBObjectStore['put'];
        const failedWrite = jest
          .spyOn(IDBObjectStore.prototype, 'put')
          .mockImplementation(function (
            this: IDBObjectStore,
            value: unknown,
            key,
          ) {
            const erasure = (value as IAppResetMarker | undefined)
              ?.desktopWalletErasure;
            const buckets =
              failure === 'prepare write'
                ? erasure?.preparedBuckets
                : erasure?.clearedBuckets;
            if (
              !writeRejected &&
              failure !== 'none' &&
              failure !== 'marker read' &&
              this.name === 'control' &&
              buckets?.includes(name(address))
            ) {
              writeRejected = true;
              throw new DOMException(
                'fixture journal write failure',
                'QuotaExceededError',
              );
            }
            return put.call(this, value, key);
          });
        const reset = new LocalDbIndexed().reset({
          canClear: () => true,
          reportAfterMs: 1000,
          onBucketStage: jest.fn(),
          desktopWalletErasureOperationId: marker.operationId,
        });
        if (failure === 'none') await expect(reset).resolves.toBeUndefined();
        else await expect(reset).rejects.toThrow(address);
        failedRead?.mockRestore();
        failedWrite.mockRestore();
        expect(writeRejected).toBe(
          failure === 'prepare write' || journalFailure,
        );
        await writeAppResetMarker({ ...marker, desktopIndexedDBCleanup: true });
        const erasure = (await readAppResetMarker())?.desktopWalletErasure;
        expect(new Set(erasure?.clearedBuckets)).toEqual(
          new Set(
            (failure === 'none'
              ? [mainBucket, address, archive]
              : [mainBucket, archive]
            ).map(name),
          ),
        );
        expect(erasure?.preparedBuckets).toEqual(
          journalFailure ? [name(address)] : [],
        );
        if (failure === 'cancel read') {
          const storageBuckets = (
            globalThis.navigator as INavigator | undefined
          )?.storageBuckets;
          const readError = new DOMException(
            'fixture read failure',
            'NotReadableError',
          );
          const factory = globalThis.indexedDB;
          const open = factory.open.bind(factory);
          const failedOpen = storageBuckets
            ? jest
                .spyOn(storageBuckets, 'keys')
                .mockRejectedValueOnce(readError)
            : jest
                .spyOn(factory, 'open')
                .mockImplementation((dbName, version) => {
                  if (dbName === addressDbName) throw readError;
                  return open(dbName, version);
                });
          await expect(
            finishAppResetMarker(marker.operationId, 'cancelled'),
          ).rejects.toThrow();
          await expect(readAppResetMarker()).resolves.toMatchObject({
            operationId: marker.operationId,
          });
          await expect(
            readCancelledDesktopWalletErasure(),
          ).resolves.toBeUndefined();
          failedOpen.mockRestore();
        }
        await finishAppResetMarker(marker.operationId, 'cancelled');
      });
      const reopened = await boot();
      expect(
        await reopened.getIndexedByBucketName(mainBucket).count(Account),
      ).toBe(0);
      expect(
        await reopened.getIndexedByBucketName(address).count(Address),
      ).toBe(failureBeforeClear ? 1 : 0);
      expect(
        await reopened
          .getIndexedByBucketName(address)
          .get(migrationStore, LEGACY_INDEXED_DB_NAME),
      ).toMatchObject({ state: failureBeforeClear ? 'copied' : 'kept' });
      await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
        clearedBuckets: [],
      });
      await expect(source.count(Address)).resolves.toBe(1);
      closeBuckets(reopened);
      const repeat = await boot();
      expect(
        await repeat.getIndexedByBucketName(mainBucket).count(Account),
      ).toBe(0);
      await repeat
        .getIndexedByBucketName(address)
        .delete(migrationStore, LEGACY_INDEXED_DB_NAME);
      closeBuckets(repeat);
      await expect(boot()).rejects.toMatchObject({
        name: 'WalletBucketMissing',
      });
      source.close();
    } finally {
      if (navigatorDescriptor)
        Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  },
);

it.each([false, true])(
  'requires explicit continuation before clearing a persistently unreadable marker (named: %s)',
  async (named) => {
    const descriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'storageBuckets',
    );
    const factories = new Map<string, IDBFactory>();
    const storageBuckets = {
      keys: async () => [...factories.keys()],
      open: async (name: string) => {
        const indexedDB = factories.get(name) ?? new IDBFactory();
        factories.set(name, indexedDB);
        return { indexedDB };
      },
      delete: async (name: string) => {
        factories.delete(name);
      },
    };
    if (named) {
      Object.defineProperty(navigator, 'storageBuckets', {
        configurable: true,
        value: storageBuckets,
      });
      jest
        .spyOn(IndexedDBPromised, 'getBucketIndexedDBFactory')
        .mockImplementation(
          async (name) => (await storageBuckets.open(name)).indexedDB,
        );
    }
    const source = await makeLegacy();
    try {
      closeBuckets(await boot());
      const operationId = 'fixture-explicit-retry';
      await writeAppResetMarker(
        { operationId, preserveBackupRecovery: false },
        true,
      );
      const dbName = INDEXED_DB_NAME(address);
      const read = jest.spyOn(IDBObjectStore.prototype, 'get');
      const get = read.getMockImplementation();
      if (!get) throw new OneKeyLocalError('Missing fixture store reader');
      read.mockImplementation(function (this: IDBObjectStore, key) {
        if (
          this.name === migrationStore &&
          this.transaction.db.name === dbName
        ) {
          throw new DOMException(
            'fixture unreadable marker',
            'NotReadableError',
          );
        }
        return get.call(this, key);
      });
      const reset = (allowUnreadableDesktopWalletMarker: boolean) =>
        runWithAppResetLock(() =>
          new LocalDbIndexed().reset({
            canClear: () => true,
            reportAfterMs: 1000,
            onBucketStage: jest.fn(),
            desktopWalletErasureOperationId: operationId,
            allowUnreadableDesktopWalletMarker,
          }),
        );
      await expect(reset(false)).rejects.toThrow(address);
      expect(
        (await readAppResetMarker())?.desktopWalletErasure
          ?.unreadableMarkerBuckets,
      ).toBeUndefined();
      const factory = named ? factories.get(address) : globalThis.indexedDB;
      if (!factory) throw new OneKeyLocalError('Missing fixture bucket');
      const preserved = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(dbName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      expect(preserved.objectStoreNames.contains(Address)).toBe(true);
      preserved.close();
      const name = named ? address : dbName;
      let completionFailed = false;
      const journal = jest.spyOn(IDBObjectStore.prototype, 'put');
      const put = journal.getMockImplementation();
      if (!put) throw new OneKeyLocalError('Missing fixture store writer');
      journal.mockImplementation(function (this: IDBObjectStore, value, key) {
        if (
          this.name === 'control' &&
          (
            value as IAppResetMarker
          )?.desktopWalletErasure?.clearedBuckets.includes(name)
        ) {
          completionFailed = true;
          throw new DOMException(
            'fixture completion failure',
            'QuotaExceededError',
          );
        }
        return put.call(this, value, key);
      });
      await expect(reset(true)).rejects.toThrow(address);
      expect(completionFailed).toBe(true);
      journal.mockRestore();
      expect(
        (await readAppResetMarker())?.desktopWalletErasure
          ?.unreadableMarkerBuckets,
      ).toEqual([name]);
      await finishAppResetMarker(operationId, 'cancelled');
      expect(
        (await readCancelledDesktopWalletErasure())?.clearedBuckets,
      ).toContain(name);
      read.mockRestore();
    } finally {
      source.close();
      if (descriptor)
        Object.defineProperty(navigator, 'storageBuckets', descriptor);
      else Reflect.deleteProperty(navigator, 'storageBuckets');
    }
  },
);

it.each([false, true])(
  'does not attest an uncommitted erase (marker missing: %s)',
  async (markerMissing) => {
    const source = await makeLegacy();
    closeBuckets(await boot());
    const operationId = 'fixture-uncommitted-erase';
    await writeAppResetMarker(
      { operationId, preserveBackupRecovery: false },
      true,
    );
    await runWithAppResetLock(async () => {
      await expect(
        prepareDesktopWalletBucketErasure(operationId, address, undefined),
      ).resolves.toBe(true);
      if (markerMissing) {
        const addressDb = await openBucket(address);
        await addressDb.delete(migrationStore, LEGACY_INDEXED_DB_NAME);
        addressDb.close();
        await expect(
          finishAppResetMarker(operationId, 'cancelled'),
        ).rejects.toThrow('Unable to verify wallet bucket erasure');
        await expect(readAppResetMarker()).resolves.toMatchObject({
          operationId,
        });
      } else {
        await finishAppResetMarker(operationId, 'cancelled');
        await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
          clearedBuckets: [],
        });
      }
    });
    const addressDb = await openBucket(address);
    await expect(addressDb.get(Address, addressRecord.id)).resolves.toEqual(
      addressRecord,
    );
    addressDb.close();
    source.close();
  },
);

it('requires explicit backup confirmation after a proven primary erase and leaves unrelated markers intact', async () => {
  const source = await makeLegacy();
  closeBuckets(await boot());
  const marker = {
    operationId: 'fixture-partial',
    preserveBackupRecovery: false,
  };
  await writeAppResetMarker(marker, true);
  await recordDesktopWalletErasure(marker.operationId);
  await expect(
    prepareDesktopWalletBucketErasure(
      marker.operationId,
      mainBucket,
      undefined,
    ),
  ).resolves.toBe(true);
  await IndexedDBPromised.clearDatabaseForReset(
    globalThis.indexedDB,
    INDEXED_DB_NAME(mainBucket),
  );
  await recordDesktopWalletErasure(
    marker.operationId,
    INDEXED_DB_NAME(mainBucket),
  );
  await addToBucket(backupAccount, Account, backupRecord);
  await finishAppResetMarker(marker.operationId, 'cancelled');
  const db = new LocalDbIndexed();
  await expect(db.readyDb).rejects.toMatchObject({
    name: 'WalletBackupConfirmationRequired',
  });
  expect(setAppSessionUnlocked).not.toHaveBeenCalled();
  await expect(db.openDesktopBackupRestoreBuckets()).rejects.toThrow(
    'Desktop backup recovery is unavailable',
  );
  await runWithAppResetLock(async () => {
    const buckets = await db.openDesktopBackupRestoreBuckets();
    expect(await buckets[mainBucket].count(Wallet)).toBe(0);
    expect(await buckets[backupAccount].get(Account, backupRecord.id)).toEqual(
      backupRecord,
    );
    Object.values(buckets).forEach((bucket) => bucket.close());
  });
  const addresses = await openBucket(address);
  expect(
    await addresses.get(migrationStore, LEGACY_INDEXED_DB_NAME),
  ).toMatchObject({ state: 'copied' });
  addresses.close();
  source.close();
});

const passwordKey = 'g_states_v5:passwordPersistAtom';
const manualLockKey = 'g_states_v5:passwordPersistManualLockStateAtom';

function createStandaloneGlobalStates() {
  return new WebStorage({
    dbName: 'OneKeyGlobalStates',
    bucketName: 'global-states_onekey-bucket',
    tableName: 'keyvaluepairs',
    legacyKeyPrefix: EWebStorageKeyPrefix.GlobalStates,
  });
}

it.each([
  ['missing backup', 'WalletBucketMissing'],
  ['missing auxiliary bucket', 'WalletBucketMissing'],
  ['invalid backup', 'InvalidWalletPasswordVerification'],
  ['pending reset', 'OneKeyLocalError'],
  ['declined confirmation', 'WalletBackupConfirmationRequired'],
] as const)(
  'blocks cold startup after isolated primary loss: %s',
  async (condition, expectedError) => {
    const source = await makeLegacy();
    const prepared = await boot();
    const context = new LocalDbIndexed().buildInitialContext();
    closeBuckets(prepared);
    await deleteDB(INDEXED_DB_NAME(mainBucket));
    if (condition !== 'missing backup') {
      await addToBucket(backupAccount, Account, backupRecord);
    }
    if (condition === 'missing auxiliary bucket') {
      await deleteDB(INDEXED_DB_NAME(archive));
    }
    if (condition === 'invalid backup') {
      await addToBucket(backupAccount, Context, {
        ...context,
        verifyString: '',
      });
    }
    if (condition === 'pending reset') {
      await writeAppResetMarker({
        operationId: 'fixture-pending',
        preserveBackupRecovery: true,
      });
    }
    for (const _ of [1, 2]) {
      const db = new LocalDbIndexed();
      if (condition === 'pending reset') {
        await expect(db.readyDb).rejects.toThrow(
          'Wallet storage reset is pending',
        );
      } else {
        await expect(db.readyDb).rejects.toMatchObject({ name: expectedError });
      }
      expect(db.needsDesktopBackupConfirmation).toBe(
        condition === 'declined confirmation',
      );
      const primary = await openBucket(mainBucket);
      try {
        await expect(primary.count(Context)).resolves.toBe(0);
        await expect(primary.count(Wallet)).resolves.toBe(0);
        await expect(primary.count(migrationStore)).resolves.toBe(0);
      } finally {
        primary.close();
      }
    }
    await expect(source.count(Account)).resolves.toBe(1);
    source.close();
  },
);

it.each([
  'success',
  'marker write',
  'commit abort',
  'password sync',
  'concurrent wallet',
  'late auxiliary loss',
] as const)(
  'confirms a backup after completed layout loses its primary bucket (%s)',
  async (scenario) => {
    const source = await makeLegacy();
    closeBuckets(await boot());
    await addToBucket(address, Address, addressRecord);
    await deleteDB(INDEXED_DB_NAME(mainBucket));
    const verifyString = 'fixture-wallet-verifier';
    await addToBucket(backupAccount, Account, backupRecord);
    await addToBucket(backupAccount, Context, {
      ...new LocalDbIndexed().buildInitialContext(),
      verifyString,
    });

    await jest.isolateModulesAsync(async () => {
      const { default: env } = await import('@onekeyhq/shared/src/platformEnv');
      env.isDesktop = true;
      const { storageHub } =
        await import('@onekeyhq/shared/src/storage/appStorage');
      const { buildAppStorageFactory } =
        await import('@onekeyhq/shared/src/storage/appStorageBuildFactory');
      const storage = createStandaloneGlobalStates();
      storageHub.$webStorageGlobalStates = buildAppStorageFactory(storage);
      const { LocalDbIndexed: FreshLocalDb } = await import('./LocalDbIndexed');
      const { default: ServiceDBBackup } =
        await import('../../../services/ServiceDBBackup/ServiceDBBackup');
      const localDb = new FreshLocalDb();
      const restartApp = jest.fn();
      const service = new ServiceDBBackup({
        backgroundApi: { localDb, serviceApp: { restartApp } },
      });
      await expect(localDb.readyDb).rejects.toMatchObject({
        name: 'WalletBackupConfirmationRequired',
      });
      const injectedError = new DOMException(
        'fixture restore write failure',
        'QuotaExceededError',
      );
      const patch = jest.spyOn(storage, 'patchObjectItem');
      const marker = jest.spyOn(IDBObjectStore.prototype, 'add');
      const add = marker.getMockImplementation();
      if (!add) throw new OneKeyLocalError('Missing fixture store writer');
      if (scenario === 'marker write') {
        marker.mockImplementation(function (this: IDBObjectStore, value, key) {
          if (this.name === migrationStore) throw injectedError;
          return add.call(this, value, key);
        });
      } else if (scenario === 'commit abort') {
        marker.mockImplementation(function (this: IDBObjectStore, value, key) {
          const request = add.call(this, value, key);
          if (this.name === migrationStore) {
            request.addEventListener('success', () => this.transaction.abort());
          }
          return request;
        });
      } else if (scenario === 'password sync') {
        patch
          .mockRejectedValueOnce(injectedError)
          .mockRejectedValueOnce(injectedError);
      } else if (scenario === 'concurrent wallet') {
        setAppSessionUnlocked.mockImplementationOnce(async () => {
          await addToBucket(mainBucket, Account, legacyAccount);
        });
      } else if (scenario === 'late auxiliary loss') {
        await deleteDB(INDEXED_DB_NAME(address));
      }
      try {
        const confirmation = service.forceRestoreFromLocalBackup();
        if (scenario === 'success')
          await expect(confirmation).resolves.toBe(true);
        else if (scenario === 'marker write' || scenario === 'password sync') {
          await expect(confirmation).rejects.toBe(injectedError);
        } else if (scenario === 'commit abort') {
          await expect(confirmation).rejects.toMatchObject({
            name: 'AbortError',
          });
        } else if (scenario === 'concurrent wallet') {
          await expect(confirmation).rejects.toThrow(
            'Primary wallet database is not empty',
          );
        } else {
          await expect(confirmation).rejects.toMatchObject({
            name: 'WalletBucketMissing',
          });
        }
      } finally {
        marker.mockRestore();
      }
      const primary = await openBucket(mainBucket);
      const committed = scenario === 'success' || scenario === 'password sync';
      try {
        const existing =
          scenario === 'concurrent wallet' ? legacyAccount : undefined;
        await expect(primary.get(Account, backupRecord.id)).resolves.toEqual(
          committed ? backupRecord : existing,
        );
        await expect(
          primary.get(migrationStore, LEGACY_INDEXED_DB_NAME),
        ).resolves.toEqual(
          committed ? { id: LEGACY_INDEXED_DB_NAME, state: 'kept' } : undefined,
        );
        const context = await primary.get(Context, DB_MAIN_CONTEXT_ID);
        if (scenario === 'password sync')
          expect(context?.desktopBackupRestoreReceipt).toBeDefined();
        else if (!committed) expect(context).toBeUndefined();
      } finally {
        primary.close();
      }
      if (scenario !== 'late auxiliary loss') {
        const addresses = await openBucket(address);
        try {
          await expect(
            addresses.get(Address, addressRecord.id),
          ).resolves.toEqual(committed ? undefined : addressRecord);
        } finally {
          addresses.close();
        }
      }
      expect(restartApp).toHaveBeenCalledTimes(scenario === 'success' ? 1 : 0);
      if (committed) {
        for (const _ of [1, 2]) {
          const ready = (await new FreshLocalDb().readyDb) as IndexedDBAgent;
          try {
            const account = ready.getIndexedByBucketName(mainBucket);
            await expect(
              account.get(Account, backupRecord.id),
            ).resolves.toEqual(backupRecord);
            expect(
              await account.get(Context, DB_MAIN_CONTEXT_ID),
            ).not.toHaveProperty('desktopBackupRestoreReceipt');
          } finally {
            closeBuckets(ready);
          }
        }
        const password: unknown = await storage.getItem(passwordKey, undefined);
        expect(
          typeof password === 'string' ? JSON.parse(password) : password,
        ).toMatchObject({
          isPasswordSet: true,
        });
      }
      (await storage.indexed).close();
    });
    await expect(source.get(Account, legacyAccount.id)).resolves.toEqual(
      legacyAccount,
    );
    source.close();
  },
  COLD_START_TEST_TIMEOUT_MS,
);

it.each([false, true])(
  'starts v21 twice after cancelling an unmarked wallet bucket reset (cleared: %s)',
  async (cleared) => {
    setCapability(false);
    const prepared = await boot();
    const account = prepared.getIndexedByBucketName(mainBucket);
    const context = new LocalDbIndexed().buildInitialContext();
    await account.put(Context, {
      ...context,
      verifyString: 'fixture-v21-password',
    });
    await account.put(Account, legacyAccount as never);
    closeBuckets(prepared);
    const source = await makeLegacy();
    const storage = createStandaloneGlobalStates();
    await storage.setItem(
      passwordKey,
      '{"isPasswordSet":true,"enableSystemIdleLock":false}',
      undefined,
    );
    await storage.setItem(manualLockKey, '{"manualLocking":true}', undefined);
    const operationId = 'fixture-v21-reset';
    await writeAppResetMarker(
      { operationId, preserveBackupRecovery: false },
      true,
    );
    await runWithAppResetLock(async () => {
      await expect(
        prepareDesktopWalletBucketErasure(operationId, mainBucket, undefined),
      ).resolves.toBe(true);
      if (cleared) {
        await IndexedDBPromised.clearDatabaseForReset(
          globalThis.indexedDB,
          INDEXED_DB_NAME(mainBucket),
        );
      }
      await finishAppResetMarker(operationId, 'cancelled');
    });
    await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
      clearedBuckets: cleared ? [INDEXED_DB_NAME(mainBucket)] : [],
    });
    await bootJotai({ isPasswordSet: !cleared });
    await bootJotai({ isPasswordSet: !cleared });
    const primary = await openBucket(mainBucket);
    try {
      expect(primary.objectStoreNames.contains(migrationStore)).toBe(false);
      await expect(primary.count(Account)).resolves.toBe(cleared ? 0 : 1);
      await expect(source.count(Account)).resolves.toBe(1);
    } finally {
      primary.close();
      source.close();
      (await storage.indexed).close();
    }
  },
  COLD_START_TEST_TIMEOUT_MS,
);

async function bootJotai({
  failure,
  isPasswordSet = false,
}: {
  failure?: 'password write' | 'session lock';
  isPasswordSet?: boolean;
} = {}) {
  await jest.isolateModulesAsync(async () => {
    const { default: env } = await import('@onekeyhq/shared/src/platformEnv');
    env.isDesktop = true;
    env.isWeb = false;
    const { storageHub } =
      await import('@onekeyhq/shared/src/storage/appStorage');
    const { buildAppStorageFactory } =
      await import('@onekeyhq/shared/src/storage/appStorageBuildFactory');
    const storage = createStandaloneGlobalStates();
    const patch =
      failure === 'password write'
        ? jest
            .spyOn(storage, 'patchObjectItem')
            .mockRejectedValueOnce(
              new DOMException('fixture write failure', 'QuotaExceededError'),
            )
        : undefined;
    storageHub.$webStorageGlobalStates = buildAppStorageFactory(storage);

    const { LocalDbIndexed: FreshLocalDb } = await import('./LocalDbIndexed');
    const db = new FreshLocalDb();
    jest.doMock('../localDb', () => ({ __esModule: true, default: db }));
    try {
      const { jotaiInit } = await import('../../../states/jotai/jotaiInit');
      const { globalJotaiStorageReadyHandler } =
        await import('../../../states/jotai/jotaiStorage');
      if (failure) {
        await expect(jotaiInit()).rejects.toMatchObject({
          name:
            failure === 'password write'
              ? 'QuotaExceededError'
              : 'InvalidStateError',
        });
        expect(globalJotaiStorageReadyHandler.isReady).toBe(false);
        return;
      }
      const atoms = await jotaiInit();
      expect(globalJotaiStorageReadyHandler.isReady).toBe(true);
      await expect(atoms.passwordPersistAtom.get()).resolves.toMatchObject({
        isPasswordSet,
        enableSystemIdleLock: false,
      });
      await expect(atoms.passwordAtom.get()).resolves.toMatchObject({
        unLock: false,
      });
      await expect(
        atoms.passwordPersistManualLockStateAtom.get(),
      ).resolves.toMatchObject({ manualLocking: true });
    } finally {
      patch?.mockRestore();
      jest.dontMock('../localDb');
      const ready = await db.readyDb.catch(() => undefined);
      if (ready) closeBuckets(ready as IndexedDBAgent);
    }
  });
}

it.each([
  { v22: false, protectedWallet: true, failure: 'sync' },
  { v22: true, protectedWallet: false, failure: 'receipt clear' },
  { v22: true, protectedWallet: false, failure: 'commit abort' },
  { v22: true, protectedWallet: true, failure: 'altered wallet' },
  { v22: false, protectedWallet: true, failure: 'foreign receipt' },
] as const)(
  'cold boot verifies the primary restore receipt before using password storage ($v22, $protectedWallet, $failure)',
  async ({ v22, protectedWallet, failure }) => {
    setCapability(v22);
    await writeWalletMigrationBlock('fixture-reset-fence');
    const prepared = await boot();
    const bucket = prepared.getIndexedByBucketName(mainBucket);
    const localDb = new LocalDbIndexed();
    const id = 'fixture-local-restore';
    await authorizeDesktopBackupRestore(
      failure === 'foreign receipt' ? 'fixture-different-restore' : id,
    );
    const tx = await bucket.transactionAsync(
      desktopPrimaryWalletStores,
      'readwrite',
    );
    await tx.objectStore(Account).add(backupRecord as never);
    await tx.objectStore(Context).put({
      ...localDb.buildInitialContext(),
      verifyString: protectedWallet
        ? 'fixture-protected-wallet'
        : DEFAULT_VERIFY_STRING,
    });
    await writeDesktopBackupRestoreReceipt(tx, id, () =>
      localDb.buildInitialContext(),
    );
    await tx.done;
    if (failure === 'altered wallet') {
      await bucket.put(Account, {
        ...backupRecord,
        data: 'updated elsewhere',
      } as never);
    }
    closeBuckets(prepared);
    const prefs = createStandaloneGlobalStates();
    const stale = JSON.stringify({
      isPasswordSet: !protectedWallet,
      enableSystemIdleLock: false,
    });
    await prefs.setItem(passwordKey, stale, undefined);
    await prefs.setItem(manualLockKey, '{"manualLocking":true}', undefined);
    (await prefs.indexed).close();

    if (failure === 'altered wallet' || failure === 'foreign receipt') {
      await expect(boot()).rejects.toMatchObject({ name: 'InvalidStateError' });
      expect(getDesktopIndexedDbStartupFault()).toMatchObject({
        phase: 'backup-receipt-validation',
        store: Context,
        category:
          failure === 'foreign receipt'
            ? 'backup-receipt-authorization'
            : 'backup-receipt-fingerprint',
      });
      const report = jest.fn();
      setDesktopIndexedDbFaultReporter(report);
      report.mockClear();
      await expect(boot()).rejects.toMatchObject({ name: 'InvalidStateError' });
      expect(report).not.toHaveBeenCalled();
      const stored = createStandaloneGlobalStates();
      await expect(stored.getItem(passwordKey, undefined)).resolves.toBe(stale);
      (await stored.indexed).close();
      expect(setAppSessionUnlocked).not.toHaveBeenCalled();
      return;
    }

    await jest.isolateModulesAsync(async () => {
      const { default: env } = await import('@onekeyhq/shared/src/platformEnv');
      env.isDesktop = true;
      const { storageHub } =
        await import('@onekeyhq/shared/src/storage/appStorage');
      const { buildAppStorageFactory } =
        await import('@onekeyhq/shared/src/storage/appStorageBuildFactory');
      const storage = createStandaloneGlobalStates();
      storageHub.$webStorageGlobalStates = buildAppStorageFactory(storage);
      const { LocalDbIndexed: FreshLocalDb } = await import('./LocalDbIndexed');
      const patch = jest.spyOn(storage, 'patchObjectItem');
      const quota = new DOMException(
        'fixture restore settlement failure',
        'QuotaExceededError',
      );
      const diagnostics = jest.fn();
      const { setDesktopIndexedDbFaultReporter: reportTo } =
        await import('@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults');
      reportTo(diagnostics);
      let failureSpy: { mockRestore: () => void };
      if (failure === 'sync') {
        patch.mockRejectedValueOnce(quota).mockRejectedValueOnce(quota);
        failureSpy = patch;
      } else {
        const write = jest.spyOn(IDBObjectStore.prototype, 'put');
        const put = write.getMockImplementation();
        if (!put) throw new OneKeyLocalError('Missing fixture store writer');
        failureSpy = write.mockImplementation(function (
          this: IDBObjectStore,
          value: unknown,
          key,
        ) {
          if (
            this.name === Context &&
            (value as { id?: string }).id === DB_MAIN_CONTEXT_ID &&
            !Object.hasOwn(value as object, 'desktopBackupRestoreReceipt')
          ) {
            if (failure === 'receipt clear') throw quota;
            const request = put.call(this, value, key);
            request.addEventListener('success', () => this.transaction.abort());
            return request;
          }
          return put.call(this, value, key);
        });
      }
      try {
        const ready = new FreshLocalDb().readyDb;
        if (failure === 'commit abort') {
          await expect(ready).rejects.toMatchObject({ name: 'AbortError' });
        } else {
          await expect(ready).rejects.toBe(quota);
        }
        if (failure !== 'sync') {
          expect(diagnostics).toHaveBeenCalledWith(
            expect.objectContaining({
              phase: 'backup-receipt-cleanup',
              store: Context,
              category:
                failure === 'commit abort'
                  ? 'backup-receipt-transaction-aborted'
                  : 'quota-or-disk-full',
            }),
          );
          expect(patch).toHaveBeenCalledTimes(1);
        }
        expect(JSON.stringify(diagnostics.mock.calls)).not.toContain(id);
        const interrupted = await openBucket(mainBucket);
        try {
          await expect(
            interrupted.get(Context, DB_MAIN_CONTEXT_ID),
          ).resolves.toMatchObject({
            desktopBackupRestoreReceipt: { id },
          });
          await expect(interrupted.count(Account)).resolves.toBe(1);
        } finally {
          interrupted.close();
        }
      } finally {
        failureSpy.mockRestore();
      }
      const recovered = (await new FreshLocalDb().readyDb) as IndexedDBAgent;
      const primary = recovered.getIndexedByBucketName(mainBucket);
      try {
        await expect(primary.get(Account, backupRecord.id)).resolves.toEqual(
          backupRecord,
        );
        await expect(primary.count(Account)).resolves.toBe(1);
        expect(
          await primary.get(Context, DB_MAIN_CONTEXT_ID),
        ).not.toHaveProperty('desktopBackupRestoreReceipt');
        const passwordState: unknown = await storage.getItem(
          passwordKey,
          undefined,
        );
        expect(
          typeof passwordState === 'string'
            ? JSON.parse(passwordState)
            : passwordState,
        ).toEqual({
          isPasswordSet: protectedWallet,
          enableSystemIdleLock: false,
        });
        await expect(storage.getItem(manualLockKey, undefined)).resolves.toBe(
          '{"manualLocking":true}',
        );
        expect(setAppSessionUnlocked).toHaveBeenCalledWith(false);
        if (failure === 'receipt clear') expect(patch).toHaveBeenCalledTimes(1);
      } finally {
        patch.mockRestore();
        closeBuckets(recovered);
        (await storage.indexed).close();
      }
    });
  },
);

it.each(['none', 'password write', 'session lock', 'new wallet'] as const)(
  'starts Jotai twice after cancelling a standalone wallet erase (%s)',
  async (scenario) => {
    const source = await makeLegacy();
    const primary = await boot();
    const accountDb = primary.getIndexedByBucketName(mainBucket);
    const context = await accountDb.get(Context, DB_MAIN_CONTEXT_ID);
    if (!context) throw new OneKeyLocalError('Missing fixture context');
    const protectedContext = {
      ...context,
      verifyString: 'fixture-protected-wallet',
    };
    await accountDb.put(Context, protectedContext);
    closeBuckets(primary);

    const storage = createStandaloneGlobalStates();
    const savedPassword = { isPasswordSet: true, enableSystemIdleLock: false };
    await storage.setItem(
      passwordKey,
      JSON.stringify(savedPassword),
      undefined,
    );
    await storage.setItem(manualLockKey, '{"manualLocking":true}', undefined);
    await storage.setItem(
      'g_states_v5:settingsPersistAtom',
      '{"locale":"fr-FR"}',
      undefined,
    );
    const marker = {
      operationId: 'fixture-first-erase',
      preserveBackupRecovery: false,
    };
    await writeAppResetMarker(marker, true);
    await runWithAppResetLock(async () => {
      await expect(
        prepareDesktopWalletBucketErasure(
          marker.operationId,
          mainBucket,
          undefined,
        ),
      ).resolves.toBe(true);
      await IndexedDBPromised.clearDatabaseForReset(
        globalThis.indexedDB,
        INDEXED_DB_NAME(mainBucket),
      );
      // Interrupt before the first sweep can record completion or schedule the cold sweep.
      await finishAppResetMarker(marker.operationId, 'cancelled');
    });
    const erasure = { clearedBuckets: [INDEXED_DB_NAME(mainBucket)] };
    await expect(readCancelledDesktopWalletErasure()).resolves.toEqual(erasure);
    const retry = scenario === 'password write' || scenario === 'session lock';
    if (retry) {
      if (scenario === 'session lock') {
        setAppSessionUnlocked.mockRejectedValueOnce(
          new DOMException('fixture session failure', 'InvalidStateError'),
        );
      }
      await bootJotai({ failure: scenario });
      await expect(readCancelledDesktopWalletErasure()).resolves.toEqual(
        erasure,
      );
      await expect(storage.getItem(passwordKey, undefined)).resolves.toBe(
        JSON.stringify(savedPassword),
      );
    }
    const isPasswordSet = scenario === 'new wallet';
    if (isPasswordSet) {
      setAppSessionUnlocked.mockImplementationOnce(async () => {
        await addToBucket(mainBucket, Context, protectedContext);
      });
    }
    await bootJotai({ isPasswordSet });
    await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
      clearedBuckets: [],
    });
    await bootJotai({ isPasswordSet });
    expect(setAppSessionUnlocked.mock.calls).toEqual(
      Array.from({ length: retry ? 4 : 3 }, () => [false]),
    );
    const persisted = await storage.getItem(passwordKey, undefined);
    expect(JSON.parse(persisted ?? '{}')).toMatchObject({
      ...savedPassword,
      isPasswordSet,
    });
    await expect(source.count(Account)).resolves.toBe(1);
    source.close();
  },
  COLD_START_TEST_TIMEOUT_MS,
);

it.each([
  'checkCurrentDBIsMigrated',
  'migrateOneKeyV5LegacyDBToBucket',
  'migrateBackupedDataToBucket',
] as const)(
  'uses scoped diagnostics for a failed %s without exposing storage handles',
  async (operation) => {
    jest.replaceProperty(platformEnv, 'isDesktop', false);
    const log = jest.spyOn(defaultLogger.app.storage, 'storageOperationFailed');
    if (operation !== 'checkCurrentDBIsMigrated') {
      jest
        .spyOn(indexedToBucketsMigration, 'migrateOneKeyV5LegacyDBToBucket')
        .mockResolvedValue(undefined);
      jest
        .spyOn(indexedToBucketsMigration, 'migrateBackupedDataToBucket')
        .mockResolvedValue(undefined);
    }
    jest
      .spyOn(indexedToBucketsMigration, operation)
      .mockRejectedValueOnce(
        new DOMException('fixture-private-data', 'NotReadableError'),
      );
    const db = await boot();
    expect(log).toHaveBeenCalledWith({ operation, category: 'unreadable' });
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      'fixture-private-data',
    );
    expect(await db.getIndexedByBucketName(mainBucket).count(Wallet)).toBe(3);
    closeBuckets(db);
  },
);

it.each([false, true])(
  'opens only temporary backup restore buckets after a rejected startup (v22: %s)',
  async (supported) => {
    setCapability(supported);
    await writeWalletMigrationBlock('fixture-bootstrap');
    closeBuckets(await boot());
    await clearWalletMigrationBlock();
    await addToBucket(backupAccount, Account, backupRecord);
    const db = new LocalDbIndexed();
    await expect(db.readyDb).rejects.toMatchObject({
      name: 'WalletBackupConfirmationRequired',
    });
    await runWithAppResetLock(async () => {
      const buckets = await db.openDesktopBackupRestoreBuckets();
      try {
        expect(Object.keys(buckets).toSorted()).toEqual(
          [mainBucket, backupAccount, address, archive].toSorted(),
        );
        expect((await buckets[backupAccount].open()).version).toBe(21);
        expect((await buckets[mainBucket].open()).version).toBe(
          supported ? 22 : 21,
        );
        await expect(buckets[mainBucket].count(Wallet)).resolves.toBe(0);
        await expect(
          buckets[backupAccount].get(Account, backupRecord.id),
        ).resolves.toEqual(backupRecord);
      } finally {
        Object.values(buckets).forEach((bucket) => bucket.close());
      }
    });
    await expect(db.readyDb).rejects.toMatchObject({
      name: 'WalletBackupConfirmationRequired',
    });
  },
);

it.each([
  ['NotReadableError', 'unreadable'],
  ['AbortError', 'aborted-or-invalid-state'],
])(
  'blocks v21 without misclassifying an existing legacy DB error (%s)',
  async (errorName, category) => {
    const source = await makeLegacy();
    setCapability(false);
    const error = new DOMException(
      'fixture existing legacy database read failed',
      errorName,
    );
    const originalOpen = globalThis.indexedDB.open.bind(globalThis.indexedDB);
    jest
      .spyOn(globalThis.indexedDB, 'open')
      .mockImplementation((name, version) => {
        if (name === LEGACY_INDEXED_DB_NAME) throw error;
        return originalOpen(name, version);
      });
    await expect(boot()).rejects.toBe(error);
    expect(getDesktopIndexedDbStartupFault()).toMatchObject({
      database: LEGACY_INDEXED_DB_NAME,
      phase: 'read',
      category,
    });
    const main = await openBucket(mainBucket);
    expect(main.version).toBe(21);
    await expect(main.count(Wallet)).resolves.toBe(0);
    await expect(source.count(Account)).resolves.toBe(1);
    main.close();
    source.close();
  },
);

it('does not gate startup on a backup containing only discarded agent credentials', async () => {
  await writeWalletMigrationBlock('fixture-bootstrap');
  closeBuckets(await boot());
  await clearWalletMigrationBlock();
  const credential = {
    id: 'hyperliquid-agent--0x1111111111111111111111111111111111111111--fixture',
  };
  await addToBucket(backupAccount, ELocalDBStoreNames.Credential, credential);
  const db = await boot();
  try {
    await expect(
      db
        .getIndexedByBucketName(mainBucket)
        .count(ELocalDBStoreNames.Credential),
    ).resolves.toBe(0);
    await expect(
      db.getIndexedByBucketName(mainBucket).count(Wallet),
    ).resolves.toBe(3);
    await expect(
      db
        .getIndexedByBucketName(backupAccount)
        .get(ELocalDBStoreNames.Credential, credential.id),
    ).resolves.toEqual(credential);
  } finally {
    closeBuckets(db);
  }
});

it.each([false, true])(
  'fails startup when the enumerated legacy DB disappears (v22=%s)',
  async (v22) => {
    setCapability(false);
    if (v22) {
      const prepared = await boot();
      await prepared
        .getIndexedByBucketName(address)
        .put(Address, addressRecord as never);
      const primary = prepared.getIndexedByBucketName(mainBucket);
      await primary.clear(Context);
      await primary.clear(Wallet);
      closeBuckets(prepared);
      setCapability(true);
    }
    const source = await makeLegacy();
    source.close();
    const enumerate = globalThis.indexedDB.databases.bind(globalThis.indexedDB);
    jest
      .spyOn(globalThis.indexedDB, 'databases')
      .mockImplementationOnce(async () => {
        const databases = await enumerate();
        expect(databases).toContainEqual(
          expect.objectContaining({ name: LEGACY_INDEXED_DB_NAME }),
        );
        await deleteDB(LEGACY_INDEXED_DB_NAME);
        return databases;
      });

    await expect(boot()).rejects.toMatchObject({
      name: 'LegacyMigrationSourceMissing',
    });
    expect(getDesktopIndexedDbStartupFault()).toMatchObject({
      database: LEGACY_INDEXED_DB_NAME,
      phase: 'read',
      category: 'legacy-migration-source-missing',
    });
    const primary = await openBucket(mainBucket);
    try {
      await expect(primary.count(Context)).resolves.toBe(0);
      await expect(primary.count(Wallet)).resolves.toBe(0);
      // fake-indexeddb keeps an uncommitted version-0 entry after abort.
      expect(
        (await enumerate()).filter(({ version }) => version !== 0),
      ).not.toContainEqual(
        expect.objectContaining({ name: LEGACY_INDEXED_DB_NAME }),
      );
    } finally {
      primary.close();
    }
  },
);

it.each(
  [false, true].flatMap((named) =>
    [address, archive].map((clearedBucket) => ({ named, clearedBucket })),
  ),
)(
  'keeps existing v21 accounts after erasing $clearedBucket (named buckets: $named)',
  async ({ named, clearedBucket }) => {
    const descriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'storageBuckets',
    );
    const factories = new Map<string, IDBFactory>();
    const storageBuckets = {
      keys: async () => [...factories.keys()],
      open: async (name: string) => {
        const indexedDB = factories.get(name) ?? new IDBFactory();
        factories.set(name, indexedDB);
        return { indexedDB };
      },
      delete: async (name: string) => {
        factories.delete(name);
      },
    };
    if (named) {
      Object.defineProperty(navigator, 'storageBuckets', {
        configurable: true,
        value: storageBuckets,
      });
      jest
        .spyOn(IndexedDBPromised, 'getBucketIndexedDBFactory')
        .mockImplementation(
          async (name) => (await storageBuckets.open(name)).indexedDB,
        );
    }
    setCapability(false);
    const v21 = await boot();
    const current = { ...backupRecord, id: 'current-account' };
    await v21.getIndexedByBucketName(mainBucket).put(Account, current as never);
    await v21
      .getIndexedByBucketName(address)
      .put(Address, { id: 'current-address' } as never);
    await v21
      .getIndexedByBucketName(archive)
      .put(ConnectedSite, { id: 'current-site' } as never);
    closeBuckets(v21);
    const source = await makeLegacy({ archived: true });
    const operationId = 'fixture-v21-auxiliary-erasure';
    await writeAppResetMarker(
      { operationId, preserveBackupRecovery: false },
      true,
    );
    try {
      await runWithAppResetLock(async () => {
        await expect(
          prepareDesktopWalletBucketErasure(
            operationId,
            clearedBucket,
            named ? storageBuckets : undefined,
          ),
        ).resolves.toBe(true);
        if (named) {
          await storageBuckets.delete(clearedBucket);
        } else {
          await IndexedDBPromised.clearDatabaseForReset(
            globalThis.indexedDB,
            INDEXED_DB_NAME(clearedBucket),
          );
        }
        await finishAppResetMarker(operationId, 'cancelled');
      });
      closeBuckets(await boot());
      await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
        clearedBuckets: [
          named ? clearedBucket : INDEXED_DB_NAME(clearedBucket),
        ],
      });
      setCapability(true);
      for (const _ of [1, 2]) {
        const db = await boot();
        try {
          const primary = db.getIndexedByBucketName(mainBucket);
          await expect(primary.getAll(Account)).resolves.toEqual([current]);
          await expect(
            db.getIndexedByBucketName(address).getAllKeys(Address),
          ).resolves.toEqual(
            clearedBucket === address ? [] : ['current-address'],
          );
          await expect(
            db.getIndexedByBucketName(archive).getAllKeys(ConnectedSite),
          ).resolves.toEqual(clearedBucket === archive ? [] : ['current-site']);
          await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(true);
          await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
            clearedBuckets: [],
          });
        } finally {
          closeBuckets(db);
        }
      }
    } finally {
      source.close();
      if (descriptor)
        Object.defineProperty(navigator, 'storageBuckets', descriptor);
      else Reflect.deleteProperty(navigator, 'storageBuckets');
    }
  },
);

it.each(['evm', 'ton'] as const)(
  'rebuilds owned %s addresses and preserves archive history across an explicit desktop restore',
  async (impl) => {
    const { IndexedAccount, SignedMessage, SignedTransaction } =
      ELocalDBStoreNames;
    const walletId = 'hd-1';
    const indexedAccountId = 'hd-1--0';
    const ton = impl === 'ton';
    const networkId = ton ? 'ton--mainnet' : 'evm--1';
    const previousAddress = ton ? `0:${'1'.repeat(64)}` : `0x${'1'.repeat(40)}`;
    const realAddress = ton ? `0:${'2'.repeat(64)}` : `0x${'2'.repeat(40)}`;
    const forms = ton
      ? await (
          await import('@onekeyhq/core/src/chains/ton/sdkTon/address')
        ).genAddressFromAddress(realAddress)
      : undefined;
    const coinType = ton ? '607' : '60';
    const path = `m/44'/${coinType}'/0'/0/0`;
    const account = {
      id: `${walletId}--${path}`,
      name: 'Restored account',
      type: EDBAccountType.SIMPLE,
      impl,
      address: forms?.nonBounceAddress ?? realAddress,
      indexedAccountId,
      path,
      coinType,
      pub: '',
    };
    const addressRow = {
      id: `${impl}--${previousAddress}`,
      wallets: { [walletId]: indexedAccountId },
    };
    const prepared = await boot();
    closeBuckets(prepared);
    await addToBucket(address, Address, addressRow);
    await addToBucket(backupAccount, Account, account);
    await addToBucket(backupAccount, Wallet, {
      id: walletId,
      type: 'hd',
      name: 'Restored wallet',
    });
    await addToBucket(backupAccount, IndexedAccount, {
      id: indexedAccountId,
      walletId,
      name: account.name,
    });
    await addToBucket(backupAccount, Context, {
      ...new LocalDbIndexed().buildInitialContext(),
      nextSignatureMessageId: 2,
      nextSignatureTransactionId: 50,
      nextConnectedSiteId: 1,
    });
    const archives = [
      { store: SignedMessage, ids: ['1', '2', '9', '10'], next: 11 },
      { store: SignedTransaction, ids: ['2', '25'], next: 50 },
      { store: ConnectedSite, ids: ['4', '109'], next: 110 },
    ] as const;
    for (const { store, ids } of archives) {
      for (const id of ids)
        await addToBucket(archive, store, { id, createdAt: Number(id) });
    }
    await deleteDB(INDEXED_DB_NAME(mainBucket));
    const prefs = createStandaloneGlobalStates();
    await prefs.setItem(passwordKey, '{"isPasswordSet":false}', undefined);
    (await prefs.indexed).close();

    await jest.isolateModulesAsync(async () => {
      const { default: env } = await import('@onekeyhq/shared/src/platformEnv');
      env.isDesktop = true;
      const { storageHub } =
        await import('@onekeyhq/shared/src/storage/appStorage');
      const { buildAppStorageFactory } =
        await import('@onekeyhq/shared/src/storage/appStorageBuildFactory');
      const storage = createStandaloneGlobalStates();
      storageHub.$webStorageGlobalStates = buildAppStorageFactory(storage);
      const { LocalDbIndexed: FreshLocalDb } = await import('./LocalDbIndexed');
      const { default: ServiceDBBackup } =
        await import('../../../services/ServiceDBBackup/ServiceDBBackup');
      const localDb = new FreshLocalDb();
      await expect(localDb.readyDb).rejects.toMatchObject({
        name: 'WalletBackupConfirmationRequired',
      });
      const restartApp = jest.fn();
      const service = new ServiceDBBackup({
        backgroundApi: { localDb, serviceApp: { restartApp } },
      });
      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);
      const restored = new FreshLocalDb();
      const db = (await restored.readyDb) as IndexedDBAgent;
      try {
        const rebuiltAddress = jest.spyOn(restored, 'saveAccountAddresses');
        await expect(
          restored.getAccountNameFromAddress({
            networkId,
            address: previousAddress,
            normalizedAddress: previousAddress,
          }),
        ).resolves.toEqual([]);
        await expect(
          restored.getAccountNameFromAddress({
            networkId,
            address: forms?.bounceAddress ?? realAddress,
            normalizedAddress: realAddress,
          }),
        ).resolves.toMatchObject([{ walletId, accountId: indexedAccountId }]);
        expect(rebuiltAddress).toHaveBeenCalledTimes(1);
        const addressBatch = Reflect.get(
          restored,
          '_saveAccountAddressesBatchByCache',
        ) as {
          flush: () => Promise<void> | undefined;
        };
        await addressBatch.flush();
        await expect(
          restored.getAddressByNetworkImpl({
            networkId,
            normalizedAddress: realAddress,
          }),
        ).resolves.toMatchObject({ wallets: { [walletId]: indexedAccountId } });
        await expect(
          restored.getAccountNameFromAddress({
            networkId,
            address: realAddress,
            normalizedAddress: realAddress,
          }),
        ).resolves.toMatchObject([{ walletId, accountId: indexedAccountId }]);
        expect(rebuiltAddress).toHaveBeenCalledTimes(1);

        await expect(
          db
            .getIndexedByBucketName(address)
            .get(migrationStore, LEGACY_INDEXED_DB_NAME),
        ).resolves.toMatchObject({ state: 'kept' });
        await expect(
          db
            .getIndexedByBucketName(archive)
            .get(migrationStore, LEGACY_INDEXED_DB_NAME),
        ).resolves.toMatchObject({ state: 'kept' });
        let time = 200;
        jest.spyOn(restored, 'timeNow').mockImplementation(async () => {
          time += 1;
          return time;
        });
        const base = { networkId, address: realAddress, title: 'fixture' };
        for (const _ of [1, 2]) {
          await restored.addSignedMessage({
            ...base,
            contentType: 'text',
            message: 'fixture message',
          });
          await restored.addSignedTransaction({
            ...base,
            hash: 'fixture',
            data: { type: ETransactionType.CONTRACT_INTERACTION },
          });
          await restored.addConnectedSite({
            networkIds: [networkId],
            addresses: [realAddress],
            url: 'https://fixture.invalid',
          });
        }
        const archiveDb = db.getIndexedByBucketName(archive);
        for (const { store, ids, next } of archives) {
          await expect(archiveDb.getAllKeys(store)).resolves.toEqual(
            [...ids, String(next), String(next + 1)].toSorted(),
          );
          for (const id of ids)
            await expect(archiveDb.get(store, id)).resolves.toEqual({
              id,
              createdAt: Number(id),
            });
        }
      } finally {
        closeBuckets(db);
        (await storage.indexed).close();
      }
    });
  },
  COLD_START_TEST_TIMEOUT_MS,
);

it.each([false, true])(
  'fences a second connection after both password writes fail and resumes on boot (protected: %s)',
  async (protectedBackup) => {
    const prepared = await boot();
    closeBuckets(prepared);
    await addToBucket(backupAccount, Account, backupRecord);
    if (protectedBackup) {
      await addToBucket(backupAccount, Context, {
        ...new LocalDbIndexed().buildInitialContext(),
        verifyString: 'fixture-protected-wallet',
      });
    }
    await addToBucket(address, Address, addressRecord);
    const prefs = createStandaloneGlobalStates();
    await prefs.setItem(
      passwordKey,
      JSON.stringify({ isPasswordSet: !protectedBackup }),
      undefined,
    );
    (await prefs.indexed).close();

    await jest.isolateModulesAsync(async () => {
      const { default: env } = await import('@onekeyhq/shared/src/platformEnv');
      env.isDesktop = true;
      const { storageHub } =
        await import('@onekeyhq/shared/src/storage/appStorage');
      const { buildAppStorageFactory } =
        await import('@onekeyhq/shared/src/storage/appStorageBuildFactory');
      const storage = createStandaloneGlobalStates();
      storageHub.$webStorageGlobalStates = buildAppStorageFactory(storage);
      const { desktopBackupRestorePendingAtom, passwordAtom } =
        await import('../../../states/jotai/atoms');
      jest
        .spyOn(desktopBackupRestorePendingAtom, 'set')
        .mockResolvedValue(undefined);
      jest.spyOn(passwordAtom, 'set').mockResolvedValue(undefined);
      const { LocalDbIndexed: FreshLocalDb } = await import('./LocalDbIndexed');
      const { default: ServiceDBBackup } =
        await import('../../../services/ServiceDBBackup/ServiceDBBackup');
      const localDb = new FreshLocalDb();
      const ready = (await localDb.readyDb) as IndexedDBAgent;
      const primary = ready.getIndexedByBucketName(mainBucket);
      const secondConnection = (await new FreshLocalDb()
        .readyDb) as IndexedDBAgent;
      const writeError = new DOMException('fixture', 'QuotaExceededError');
      const patch = jest
        .spyOn(storage, 'patchObjectItem')
        .mockRejectedValueOnce(writeError)
        .mockRejectedValueOnce(writeError);
      const restartApp = jest.fn();
      const isOnboardingDone = jest.fn();
      const service = new ServiceDBBackup({
        backgroundApi: {
          localDb,
          serviceApp: { restartApp },
          serviceOnboarding: { isOnboardingDone },
        },
      });
      try {
        await expect(service.forceRestoreFromLocalBackup()).rejects.toBe(
          writeError,
        );
        expect(patch).toHaveBeenCalledTimes(2);
        expect(restartApp).toHaveBeenCalledTimes(protectedBackup ? 0 : 1);
        expect(isOnboardingDone).toHaveBeenCalledTimes(protectedBackup ? 0 : 1);
        const write = jest.fn(async () => undefined);
        await expect(
          secondConnection.withTransaction(mainBucket, write),
        ).rejects.toMatchObject({
          name: 'InvalidStateError',
        });
        expect(write).not.toHaveBeenCalled();
        jest.spyOn(localDb, 'timeNow').mockResolvedValue(200);
        const archiveDb = ready.getIndexedByBucketName(archive);
        const base = {
          networkId: 'evm--1',
          address: 'fixture',
          title: 'fixture',
        };
        const writes = [
          () =>
            localDb.addSignedMessage({
              ...base,
              contentType: 'text',
              message: 'fixture',
            }),
          () =>
            localDb.addSignedTransaction({
              ...base,
              hash: 'fixture',
              data: { type: ETransactionType.CONTRACT_INTERACTION },
            }),
          () =>
            localDb.addConnectedSite({
              networkIds: [base.networkId],
              addresses: [base.address],
              url: 'https://pending.invalid',
            }),
        ];
        for (const add of writes) {
          await expect(add()).rejects.toMatchObject({
            name: 'InvalidStateError',
          });
        }
        for (const store of [
          ELocalDBStoreNames.SignedMessage,
          ELocalDBStoreNames.SignedTransaction,
          ELocalDBStoreNames.ConnectedSite,
        ] as const) {
          await expect(archiveDb.count(store)).resolves.toBe(0);
        }
        await expect(primary.get(Account, backupRecord.id)).resolves.toEqual(
          backupRecord,
        );
        await expect(
          primary.get(Context, DB_MAIN_CONTEXT_ID),
        ).resolves.toHaveProperty('desktopBackupRestoreReceipt');
        await expect(
          ready.getIndexedByBucketName(address).count(Address),
        ).resolves.toBe(0);
      } finally {
        closeBuckets(ready);
      }

      const recovered = (await new FreshLocalDb().readyDb) as IndexedDBAgent;
      try {
        const accountBucket = recovered.getIndexedByBucketName(mainBucket);
        await expect(accountBucket.getAll(Account)).resolves.toEqual([
          backupRecord,
        ]);
        await expect(
          accountBucket.get(Context, DB_MAIN_CONTEXT_ID),
        ).resolves.not.toHaveProperty('desktopBackupRestoreReceipt');
        await expect(storage.getItem(passwordKey, undefined)).resolves.toBe(
          JSON.stringify({ isPasswordSet: protectedBackup }),
        );
        expect(patch).toHaveBeenCalledTimes(3);
        await secondConnection.withTransaction(mainBucket, async (tx) => {
          const context = await tx.stores?.Context.get(DB_MAIN_CONTEXT_ID);
          if (!context) throw new OneKeyLocalError('Missing fixture context');
          await tx.stores?.Context.put({ ...context, nextHD: 2 });
        });
        await expect(
          accountBucket.get(Context, DB_MAIN_CONTEXT_ID),
        ).resolves.toMatchObject({ nextHD: 2 });
      } finally {
        closeBuckets(secondConnection);
        closeBuckets(recovered);
        (await storage.indexed).close();
      }
    });
  },
  COLD_START_TEST_TIMEOUT_MS,
);
