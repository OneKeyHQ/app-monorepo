import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';

import { sha512ProSync } from '@onekeyhq/core/src/secret/hash';
import { HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX } from '@onekeyhq/shared/src/consts/hardwareCloudSyncConsts';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import {
  LocalDbOpenError,
  OneKeyLocalError,
} from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  getPublicAccountSnapshotId,
  publicAccountSnapshotToAccount,
} from '../../services/ServicePrimeCloudSync/publicAccountSnapshot';
import { publicAccountTestSnapshot } from '../../services/ServicePrimeCloudSync/publicAccountSnapshot.test-utils';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_NAME,
  INDEXED_DB_VERSION,
  REALM_DB_VERSION,
} from './consts';
import { IndexedDBAgent } from './indexed/IndexedDBAgent';
import { LocalDbIndexed } from './indexed/LocalDbIndexed';
import { ELocalDBStoreNames } from './localDBStoreNames';
import { EIndexedDBBucketNames } from './types';

import type { IDBCloudSyncItem, IDBWallet } from './types';

let mockSharedVersion: number | undefined;
jest.mock('./consts', () => {
  const actual = jest.requireActual<typeof import('./consts')>('./consts');
  return {
    ...actual,
    get INDEXED_DB_VERSION() {
      return mockSharedVersion ?? actual.INDEXED_DB_VERSION;
    },
    getDesktopWalletBucketSchema: (
      capability: Parameters<typeof actual.getDesktopWalletBucketSchema>[0],
    ) => actual.getDesktopWalletBucketSchema(capability, mockSharedVersion),
  };
});
const desktopApiDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'desktopApi',
);

function setDesktopCapability(enabled: boolean) {
  Object.defineProperty(globalThis, 'desktopApi', {
    configurable: true,
    value: enabled ? { supportsWalletBucketVersion22: true } : {},
  });
}

const accountDbName = INDEXED_DB_NAME(EIndexedDBBucketNames.account);
const canonical = { id: 'synthetic-account-row', data: 'canonical-fixture' };
const historical = { id: 'synthetic-history-row', data: 'historical-fixture' };

function open(
  fixture: IDBFactory,
  version: number,
  initialize?: (db: IDBDatabase) => void,
  name = accountDbName,
) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = fixture.open(name, version);
    request.onupgradeneeded = () => initialize?.(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function read(
  db: IDBDatabase,
  storeName: string,
  id: string,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(storeName, 'readonly')
      .objectStore(storeName)
      .get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

afterEach(() => {
  mockSharedVersion = undefined;
  jest.restoreAllMocks();
  if (desktopApiDescriptor) {
    Object.defineProperty(globalThis, 'desktopApi', desktopApiDescriptor);
  } else {
    Reflect.deleteProperty(globalThis, 'desktopApi');
  }
});

it.each([
  { platform: 'old Desktop', desktop: true, mas: false, supported: false },
  { platform: 'new Desktop', desktop: true, mas: false, supported: true },
  { platform: 'old Desktop MAS', desktop: true, mas: true, supported: false },
  { platform: 'new Desktop MAS', desktop: true, mas: true, supported: true },
  { platform: 'Web', desktop: false, mas: undefined, supported: false },
  { platform: 'Extension', desktop: false, mas: undefined, supported: false },
])(
  'matches the bucket schema to the built-in renderer on $platform',
  async ({ desktop, mas, supported, platform }) => {
    jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
    jest.replaceProperty(platformEnv, 'isDesktop', desktop);
    jest.replaceProperty(platformEnv, 'isExtension', platform === 'Extension');
    jest.replaceProperty(platformEnv, 'isDev', false);
    jest.replaceProperty(platformEnv, 'isMas', mas);
    setDesktopCapability(supported);
    expect(INDEXED_DB_VERSION).toBe(21);
    expect(REALM_DB_VERSION).toBe(21);
    const agent = await new LocalDbIndexed().readyDb;
    if (!(agent instanceof IndexedDBAgent))
      throw new OneKeyLocalError('Expected IndexedDB agent');
    for (const bucket of Object.values(EIndexedDBBucketNames)) {
      const db = await agent.getIndexedByBucketName(bucket).open();
      const upgraded =
        supported && bucket !== EIndexedDBBucketNames.backupAccount;
      expect(db.version).toBe(upgraded ? 22 : 21);
      expect(db.objectStoreNames.contains(DESKTOP_LEGACY_MIGRATION_STORE)).toBe(
        upgraded,
      );
      expect(db.objectStoreNames.contains('CloudSyncAccountArchive')).toBe(
        false,
      );
    }
  },
);

it('lets an older built-in renderer reopen all buckets and a new installation upgrade them', async () => {
  const fixture = new IDBFactory();
  jest.replaceProperty(globalThis, 'indexedDB', fixture);
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  setDesktopCapability(false);
  const old = await open(fixture, 21, (db) => {
    db.createObjectStore(ELocalDBStoreNames.Account, { keyPath: 'id' }).add(
      canonical,
    );
    // A v21 bucket created by the installed renderer has all account stores.
    for (const name of Object.values(ELocalDBStoreNames)) {
      if (name !== ELocalDBStoreNames.Account)
        db.createObjectStore(name, { keyPath: 'id' });
    }
  });
  old.close();

  const compatibilityAgent = await new LocalDbIndexed().readyDb;
  if (!(compatibilityAgent instanceof IndexedDBAgent))
    throw new OneKeyLocalError('Expected IndexedDB agent');
  for (const bucket of Object.values(EIndexedDBBucketNames)) {
    const reopened = await open(
      fixture,
      21,
      undefined,
      INDEXED_DB_NAME(bucket),
    );
    expect(reopened.version).toBe(21);
    expect(
      reopened.objectStoreNames.contains(DESKTOP_LEGACY_MIGRATION_STORE),
    ).toBe(false);
    if (bucket === EIndexedDBBucketNames.account) {
      await expect(
        read(reopened, ELocalDBStoreNames.Account, canonical.id),
      ).resolves.toEqual(canonical);
    }
    reopened.close();
    compatibilityAgent.getIndexedByBucketName(bucket).close();
  }

  setDesktopCapability(true);
  const upgradedAgent = await new LocalDbIndexed().readyDb;
  if (!(upgradedAgent instanceof IndexedDBAgent))
    throw new OneKeyLocalError('Expected IndexedDB agent');
  const account = upgradedAgent.getIndexedByBucketName(
    EIndexedDBBucketNames.account,
  );
  await expect(
    account.get(ELocalDBStoreNames.Account, canonical.id),
  ).resolves.toEqual(canonical);
  for (const bucket of Object.values(EIndexedDBBucketNames)) {
    const db = await upgradedAgent.getIndexedByBucketName(bucket).open();
    const primary = bucket !== EIndexedDBBucketNames.backupAccount;
    expect(db.version).toBe(primary ? 22 : 21);
    expect(db.objectStoreNames.contains(DESKTOP_LEGACY_MIGRATION_STORE)).toBe(
      primary,
    );
  }
});

it('opens a previous ordinary bucket at 21 and preserves its existing rows', async () => {
  const fixture = new IDBFactory();
  jest.replaceProperty(globalThis, 'indexedDB', fixture);
  const old = await open(fixture, 20, (db) => {
    db.createObjectStore(ELocalDBStoreNames.CloudSyncItem, {
      keyPath: 'id',
    }).add(canonical);
  });
  old.close();

  const agent = await new LocalDbIndexed().readyDb;
  if (!(agent instanceof IndexedDBAgent))
    throw new OneKeyLocalError('Expected IndexedDB agent');
  const now = await agent
    .getIndexedByBucketName(EIndexedDBBucketNames.account)
    .open();
  expect(now.version).toBe(21);
  expect(
    await read(now, ELocalDBStoreNames.CloudSyncItem, canonical.id),
  ).toEqual(canonical);
  expect(now.objectStoreNames.contains('CloudSyncAccountArchive')).toBe(false);
});

it('recognizes a copied V4 verifier after reopening without replacing a different verifier', async () => {
  jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
  const db = new LocalDbIndexed();
  const legacyVerifier = 'test-v4-verifier';
  await expect(db.adoptV4PasswordVerifier(legacyVerifier)).resolves.toBe(
    'adopted',
  );

  const reopened = new LocalDbIndexed();
  await expect(reopened.adoptV4PasswordVerifier(legacyVerifier)).resolves.toBe(
    'resumed',
  );
  await expect(
    reopened.adoptV4PasswordVerifier('test-different-verifier'),
  ).resolves.toBe('unchanged');
  await expect(reopened.getContext()).resolves.toMatchObject({
    verifyString: legacyVerifier,
  });
});

it('refuses to open a higher existing account DB and does not erase canonical or historical rows', async () => {
  const fixture = new IDBFactory();
  jest.replaceProperty(globalThis, 'indexedDB', fixture);
  const existing = await open(fixture, 22, (db) => {
    db.createObjectStore(ELocalDBStoreNames.CloudSyncItem, {
      keyPath: 'id',
    }).add(canonical);
    db.createObjectStore('CloudSyncAccountArchive', {
      keyPath: 'id',
    }).add(historical);
  });
  existing.close();
  const deleteDatabase = jest.spyOn(fixture, 'deleteDatabase');
  await expect(new LocalDbIndexed().readyDb).rejects.toThrow(LocalDbOpenError);
  expect(deleteDatabase).not.toHaveBeenCalled();
  const unchanged = await open(fixture, 22);
  try {
    expect(unchanged.version).toBe(22);
    expect(
      await read(unchanged, ELocalDBStoreNames.CloudSyncItem, canonical.id),
    ).toEqual(canonical);
    expect(
      await read(unchanged, 'CloudSyncAccountArchive', historical.id),
    ).toEqual(historical);
  } finally {
    unchanged.close();
  }
});

it('can reopen a verified newer live Account cache on v21 without changing the local account', async () => {
  const fixture = new IDBFactory();
  jest.replaceProperty(globalThis, 'indexedDB', fixture);
  const localDb = new LocalDbIndexed();
  const agent = await localDb.readyDb;
  if (!(agent instanceof IndexedDBAgent))
    throw new OneKeyLocalError('Expected IndexedDB agent');
  const database = await agent
    .getIndexedByBucketName(EIndexedDBBucketNames.account)
    .open();
  const snapshot = publicAccountTestSnapshot(9);
  const wallet: IDBWallet = {
    id: 'hw-1',
    type: 'hw',
    name: 'Existing wallet',
    xfp: snapshot.wallet.xfp,
    associatedDevice: 'verified-device',
    accounts: [],
    nextIds: { accountHdIndex: 10 },
    walletNo: 1,
    backuped: true,
  };
  const incomingAccount = publicAccountSnapshotToAccount(snapshot, wallet.id);
  const localAccount = {
    ...incomingAccount,
    name: 'Local name not overwritten',
  };
  const rawKey = `Account >> ${getPublicAccountSnapshotId(snapshot)}`;
  const older = {
    id: sha512ProSync({ data: rawKey }),
    rawKey,
    rawData: '',
    dataType: EPrimeCloudSyncDataType.Account,
    data: 'ab'.repeat(48),
    dataTime: 10,
    pwdHash: `${HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX}${'a'.repeat(64)}`,
    isDeleted: false,
    localSceneUpdated: true,
    serverUploaded: true,
  } satisfies IDBCloudSyncItem;
  const incoming = {
    ...older,
    data: 'verified-newer-server-cache-fixture',
    dataTime: 11,
    pwdHash: `${HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX}current-fixture`,
    localSceneUpdated: false,
  };
  const independent = { ...older, id: 'independent-fixture' };
  const rows = {
    [ELocalDBStoreNames.Wallet]: [wallet],
    [ELocalDBStoreNames.Account]: [localAccount],
    [ELocalDBStoreNames.IndexedAccount]: [
      {
        id: incomingAccount.indexedAccountId,
        walletId: wallet.id,
        index: 9,
        name: 'Local index name not overwritten',
      },
    ],
    [ELocalDBStoreNames.Device]: [
      { id: wallet.associatedDevice, settingsRaw: '{"vendor":"onekey"}' },
    ],
    [ELocalDBStoreNames.CloudSyncItem]: [older, independent],
  };
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(Object.keys(rows), 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    for (const [name, records] of Object.entries(rows)) {
      for (const record of records) tx.objectStore(name).put(record);
    }
  });
  expect(
    await localDb.importPublicCloudAccounts({
      walletId: wallet.id,
      expectedWallet: {
        ...snapshot.wallet,
        associatedDevice: wallet.associatedDevice,
      },
      accounts: [incomingAccount],
      sourceItemsByAccountId: new Map([[incomingAccount.id, incoming]]),
      foreignAccountsByWireId: new Map([[older.id, older]]),
      isCurrent: () => true,
    }),
  ).toMatchObject({ unchanged: 1, pending: 0, added: 0 });

  database.close();
  const reopened = await open(fixture, 21);
  try {
    expect(reopened.objectStoreNames.contains('CloudSyncAccountArchive')).toBe(
      false,
    );
    expect(
      await read(reopened, ELocalDBStoreNames.CloudSyncItem, older.id),
    ).toMatchObject({
      ...incoming,
      localSceneUpdated: true,
    });
    expect(
      await read(reopened, ELocalDBStoreNames.CloudSyncItem, independent.id),
    ).toEqual(independent);
    expect(
      await read(reopened, ELocalDBStoreNames.Account, localAccount.id),
    ).toEqual(localAccount);
  } finally {
    reopened.close();
  }
});

it('upgrades desktop buckets on the next shared schema and gates older preloads before opening', async () => {
  const fixture = new IDBFactory();
  jest.replaceProperty(globalThis, 'indexedDB', fixture);
  jest.replaceProperty(platformEnv, 'isDesktop', true);
  setDesktopCapability(true);
  const v22 = await new LocalDbIndexed().readyDb;
  if (!(v22 instanceof IndexedDBAgent))
    throw new OneKeyLocalError('Expected IndexedDB agent');
  const account = v22.getIndexedByBucketName(EIndexedDBBucketNames.account);
  await account.put(ELocalDBStoreNames.Account, canonical as never);
  const rawDb = await account.open();
  // Make an old-layout fixture with a store absent, so the next open proves
  // that the versionchange handler runs.
  const realOpen = fixture.open.bind(fixture);
  const openFactory = jest.spyOn(fixture, 'open');
  const absentStore = ELocalDBStoreNames.ConnectedSite;
  const fixtureV22 = await open(
    fixture,
    22,
    (db) => {
      db.createObjectStore(ELocalDBStoreNames.SignedMessage, {
        keyPath: 'id',
      }).add(historical);
      db.createObjectStore(DESKTOP_LEGACY_MIGRATION_STORE, {
        keyPath: 'id',
      }).add({ id: 'OneKeyV5', state: 'kept' });
    },
    'fixture-schema-v22',
  );
  expect(fixtureV22.objectStoreNames.contains(absentStore)).toBe(false);
  fixtureV22.close();
  expect(rawDb.version).toBe(22);
  for (const name of Object.values(EIndexedDBBucketNames)) {
    v22.getIndexedByBucketName(name).close();
  }
  openFactory.mockClear();
  mockSharedVersion = 23;
  await expect(new LocalDbIndexed().readyDb).rejects.toMatchObject({
    name: 'VersionError',
  });
  expect(openFactory).not.toHaveBeenCalled();
  Object.defineProperty(globalThis, 'desktopApi', {
    configurable: true,
    value: { maxWalletBucketVersion: 23 },
  });
  openFactory.mockImplementation((name, version) =>
    realOpen(
      name === INDEXED_DB_NAME(EIndexedDBBucketNames.archive)
        ? 'fixture-schema-v22'
        : name,
      version,
    ),
  );
  const db = await new LocalDbIndexed().readyDb;
  if (!(db instanceof IndexedDBAgent))
    throw new OneKeyLocalError('Expected IndexedDB agent');
  const archived = await db
    .getIndexedByBucketName(EIndexedDBBucketNames.archive)
    .open();
  expect(archived.version).toBe(23);
  expect(archived.objectStoreNames.contains(absentStore)).toBe(true);
  await expect(
    read(archived, ELocalDBStoreNames.SignedMessage, historical.id),
  ).resolves.toEqual(historical);
  await expect(
    db
      .getIndexedByBucketName(EIndexedDBBucketNames.account)
      .get(ELocalDBStoreNames.Account, canonical.id),
  ).resolves.toEqual(canonical);
});
