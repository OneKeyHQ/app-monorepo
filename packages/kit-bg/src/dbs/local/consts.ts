import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ELocalDBStoreNames } from './localDBStoreNames';
import { EIndexedDBBucketNames } from './types';

export const IS_DB_BUCKET_SUPPORT = Boolean(
  platformEnv.isRuntimeBrowser &&
  (globalThis?.navigator as INavigator)?.storageBuckets,
);

const LOCAL_DB_NAME = 'OneKeyV5';
// Shared schema history: 21 is the current IndexedDB and Realm schema.
const LOCAL_DB_VERSION: number = 21;

// ----------------------------------------------

export const INDEXED_DB_NAME = (bucketName: EIndexedDBBucketNames) =>
  `${LOCAL_DB_NAME}-${bucketName.split('_')[0]}`;
export const LEGACY_INDEXED_DB_NAME = LOCAL_DB_NAME;
export const INDEXED_DB_VERSION = LOCAL_DB_VERSION;
// 22 is reserved for desktop primary buckets and their migration receipt.
// The next shared schema upgrade must start at 23.
export const DESKTOP_INDEXED_DB_BUCKET_VERSION = 22;
export const DESKTOP_COMPATIBLE_INDEXED_DB_VERSION = 21;
export function getDesktopWalletBucketSchema(
  capability:
    | {
        supportsWalletBucketVersion22?: boolean;
        maxWalletBucketVersion?: number;
      }
    | undefined,
  sharedVersion = INDEXED_DB_VERSION,
) {
  const installedMax =
    capability?.maxWalletBucketVersion ??
    (capability?.supportsWalletBucketVersion22 === true
      ? DESKTOP_INDEXED_DB_BUCKET_VERSION
      : DESKTOP_COMPATIBLE_INDEXED_DB_VERSION);
  const primaryVersion = Math.max(
    sharedVersion,
    DESKTOP_INDEXED_DB_BUCKET_VERSION,
  );
  const migrationStore = installedMax >= primaryVersion;
  return {
    primaryVersion: migrationStore
      ? primaryVersion
      : DESKTOP_COMPATIBLE_INDEXED_DB_VERSION,
    migrationStore,
    compatible:
      sharedVersion !== DESKTOP_INDEXED_DB_BUCKET_VERSION &&
      (migrationStore ||
        sharedVersion === DESKTOP_COMPATIBLE_INDEXED_DB_VERSION),
  };
}

export const DESKTOP_LEGACY_MIGRATION_STORE = 'LegacyBucketMigration';
export const REALM_DB_NAME = LOCAL_DB_NAME;
export const REALM_DB_VERSION = LOCAL_DB_VERSION;
export const ENABLE_INDEXEDDB_BUCKET = true;

// ---------------------------------------------- const

export const ALL_LOCAL_DB_STORE_NAMES: ELocalDBStoreNames[] =
  Object.values(ELocalDBStoreNames);

export const storeNameSupportCreatedAt = [
  ELocalDBStoreNames.SignedMessage,
  ELocalDBStoreNames.SignedTransaction,
  ELocalDBStoreNames.ConnectedSite,
];

export const INDEXED_DB_BUCKET_PRESET_STORE_NAMES = {
  [EIndexedDBBucketNames.account]: [
    ELocalDBStoreNames.Account,
    ELocalDBStoreNames.CloudSyncItem,
    ELocalDBStoreNames.Context,
    ELocalDBStoreNames.Credential,
    ELocalDBStoreNames.Device,
    ELocalDBStoreNames.IndexedAccount,
    ELocalDBStoreNames.Wallet,
  ],
  [EIndexedDBBucketNames.address]: [ELocalDBStoreNames.Address],
  [EIndexedDBBucketNames.archive]: [
    ELocalDBStoreNames.SignedMessage,
    ELocalDBStoreNames.SignedTransaction,
    ELocalDBStoreNames.ConnectedSite,
    ELocalDBStoreNames.HardwareHomeScreen,
  ],
};
export const desktopPrimaryWalletStores = [
  ...INDEXED_DB_BUCKET_PRESET_STORE_NAMES[EIndexedDBBucketNames.account],
  ELocalDBStoreNames.AccountDerivation,
];

// ---------------------------------------------- enums
export enum EDBAccountType {
  SIMPLE = 'simple',
  UTXO = 'utxo',
  VARIANT = 'variant',
  // used for allNetworks
  FAKE = 'FAKE',
}
export enum EDBCredentialType {
  SOFTWARE = 'software',
  HARDWARE = 'hardware',
  PRIVATE_KEY = 'private_key',
  WATCHING = 'watching',
}
