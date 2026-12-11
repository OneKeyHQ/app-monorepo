import { EDeviceType, EFirmwareType } from '@onekeyfe/hd-shared';
import { cloneDeep } from 'lodash';

import { sha512ProSync } from '@onekeyhq/core/src/secret/hash';
import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
  DEV_UNKNOWN_AVATAR_DEVICE_ID,
  WALLET_TYPE_HW,
  WALLET_TYPE_QR,
} from '@onekeyhq/shared/src/consts/dbConsts';
import { HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX } from '@onekeyhq/shared/src/consts/hardwareCloudSyncConsts';
import {
  EPrimeCloudSyncDataType,
  PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
} from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IQrWalletAirGapAccount } from '@onekeyhq/shared/types/account';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import type {
  ICloudSyncCredential,
  ICloudSyncPayloadQrWallet,
  ICloudSyncRawDataJson,
  ICloudSyncTargetQrWallet,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import {
  EDBAccountType,
  INDEXED_DB_VERSION,
  REALM_DB_VERSION,
} from '../../../dbs/local/consts';
import { LocalDbBase } from '../../../dbs/local/LocalDbBase';
import { ELocalDBStoreNames } from '../../../dbs/local/localDBStoreNames';
import {
  buildOnlyCheckLocalDataTypes,
  isInactiveHardwareWalletAccount,
  isSupportedCloudSyncDataType,
} from '../cloudSyncCheckUtils';
import {
  isCustomQrWalletAvatar,
  mergeQrWalletAirGapAccounts,
  parseQrWalletAirGapAccountsRaw,
} from '../CloudSyncFlowManager/CloudSyncFlowManagerQrWallet';
import cloudSyncItemBuilder from '../cloudSyncItemBuilder';
import { readReconciliationFullSummary } from '../cloudSyncReconciliation';
import { withPublicAccountCreationContext } from '../publicAccountCreationContext';
import { publicAccountAllChainFixtures } from '../publicAccountSnapshot.allChains.test-utils';
import ServicePrimeCloudSync from '../ServicePrimeCloudSync';

import type { IBackgroundApi } from '../../../apis/IBackgroundApi';
import type {
  EIndexedDBBucketNames,
  IDBAccount,
  IDBBaseObject,
  IDBCloudSyncItem,
  IDBContext,
  IDBCreateQRWalletParams,
  IDBDevice,
  IDBSetAccountNameParams,
  IDBSetWalletNameAndAvatarParams,
  IDBWallet,
  ILocalDBGetAllRecordsParams,
  ILocalDBGetAllRecordsResult,
  ILocalDBGetRecordByIdParams,
  ILocalDBGetRecordsByIdsParams,
  ILocalDBGetRecordsByIdsResult,
  ILocalDBRecord,
  ILocalDBRecordPair,
  ILocalDBTransaction,
  ILocalDBTxAddRecordsParams,
  ILocalDBTxAddRecordsResult,
  ILocalDBTxGetAllRecordsParams,
  ILocalDBTxGetAllRecordsResult,
  ILocalDBTxGetRecordByIdParams,
  ILocalDBTxGetRecordByIdResult,
  ILocalDBTxGetRecordsByIdsParams,
  ILocalDBTxGetRecordsByIdsResult,
  ILocalDBTxRemoveRecordsParams,
  ILocalDBTxUpdateRecordsParams,
  ILocalDBWithTransactionOptions,
} from '../../../dbs/local/types';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => {
  const passthroughDecorator =
    () =>
    (...args: unknown[]) =>
      args.length === 1 ? args[0] : args[2];

  return {
    backgroundClass: passthroughDecorator,
    backgroundMethod: passthroughDecorator,
    backgroundMethodForDev: passthroughDecorator,
    toastIfError: passthroughDecorator,
  };
});

jest.mock('../../ServiceBase', () => {
  function ServiceBaseMock(
    this: {
      backgroundApi: unknown;
      showDialogLoading: jest.Mock;
      hideDialogLoading: jest.Mock;
    },
    { backgroundApi }: { backgroundApi: unknown },
  ) {
    this.backgroundApi = backgroundApi;
    this.showDialogLoading = jest.fn(async () => undefined);
    this.hideDialogLoading = jest.fn(async () => undefined);
  }
  return {
    __esModule: true,
    default: ServiceBaseMock,
  };
});

const TEST_SYNC_CREDENTIAL: ICloudSyncCredential = {
  primeAccountSalt: '',
  securityPasswordR1: '',
  masterPasswordUUID: '',
  keylessCredential: {
    keylessWalletId: 'qr-wallet-sync-test',
    signingPrivateKey: '11'.repeat(32),
    signingPublicKey: '02'.repeat(33),
    encryptionKey: '22'.repeat(32),
    pwdHash: 'keyless-qr-wallet-sync-test',
  },
};

const FULL_XFP_STANDARD =
  'd5b86988--xpub6CatWdiZiodmUeTDp8LT5or8nmbKNcuyvz7WyksVFkKB4RHwCD3XYuvPEbvqAQY3rAPshWcMLoP2fMFMKHPJ4ZeZXYVUhLv1VMrjPC7PW6V';
const FULL_XFP_HIDDEN =
  '9f1c2d3e--xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';

type IQrDeviceInput = IDBCreateQRWalletParams['qrDevice'];

function makeQrDeviceInput(
  overrides: Pick<IQrDeviceInput, 'name' | 'deviceId' | 'xfp'> &
    Partial<IQrDeviceInput>,
): IQrDeviceInput {
  return {
    deviceType: EDeviceType.Pro,
    version: '4.10.0',
    buildBy: 'multiAccounts',
    ...overrides,
  };
}

const EMPTY_AIRGAP_EXTRA = { okx: { chainId: 0 } };

const SAMPLE_BTC_AIRGAP: IQrWalletAirGapAccount = {
  chain: 'BTC',
  note: 'Native SegWit',
  path: "m/84'/0'/0'",
  publicKey:
    '03aa11223344556677889900aabbccddeeff00112233445566778899aabbccddee',
  extendedPublicKey:
    'xpub6CatWdiZiodmUeTDp8LT5or8nmbKNcuyvz7WyksVFkKB4RHwCD3XYuvPEbvqAQY3rAPshWcMLoP2fMFMKHPJ4ZeZXYVUhLv1VMrjPC7PW6V',
  xfp: 'd5b86988',
  chainCode: '11'.repeat(32),
  extra: EMPTY_AIRGAP_EXTRA,
};

const SAMPLE_EVM_AIRGAP: IQrWalletAirGapAccount = {
  chain: 'ETH',
  note: 'Standard',
  path: "m/44'/60'/0'",
  publicKey:
    '02bb11223344556677889900aabbccddeeff00112233445566778899aabbccddee',
  extendedPublicKey:
    'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj',
  xfp: 'd5b86988',
  chainCode: '33'.repeat(32),
  extra: EMPTY_AIRGAP_EXTRA,
};

const SAMPLE_SOL_AIRGAP: IQrWalletAirGapAccount = {
  chain: 'SOL',
  note: 'BIP44Root',
  path: "m/44'/501'/0'",
  publicKey: '44'.repeat(32),
  xfp: 'd5b86988',
  chainCode: '',
  extra: EMPTY_AIRGAP_EXTRA,
};

const SAMPLE_TRON_AIRGAP: IQrWalletAirGapAccount = {
  chain: 'TRX',
  note: 'LedgerLive',
  path: "m/44'/195'/0'",
  publicKey:
    '02cc11223344556677889900aabbccddeeff00112233445566778899aabbccddee',
  extendedPublicKey:
    'xpub6D4BDPcP2GT577Vvch3R8wDkScZWzQzMMUm3PWbmWvVJrZwQY4VUNgqFJPMM3No2dFDFGTsxxpG5uJh7n7epu4trkrX7x7DogT5Uv6fcLW5',
  xfp: 'd5b86988',
  chainCode: '',
  extra: EMPTY_AIRGAP_EXTRA,
};

function buildEvmDbAccount(walletId: string, index = 0): IDBAccount {
  return {
    id: `${walletId}--m/44'/60'/0'/0/${index}`,
    indexedAccountId: `${walletId}--${index}`,
    name: `Account #${index + 1}`,
    type: EDBAccountType.SIMPLE,
    impl: 'evm',
    coinType: '60',
    path: `m/44'/60'/0'/0/${index}`,
    pathIndex: index,
    template: "m/44'/60'/0'/0/$$INDEX$$",
    address: '0x1111111111111111111111111111111111111111',
    pub: '02bb11223344556677889900aabbccddeeff00112233445566778899aabbccddee',
  };
}

class InMemoryQrCloudSyncDb extends LocalDbBase {
  override readyDb = Promise.resolve(this);

  stores = new Map<ELocalDBStoreNames, Map<string, IDBBaseObject>>();

  credentialLocked = false;

  currentClock = 1_760_000_000_000;

  retainedNames: Array<{ walletId: string; name: string }> = [];

  removedDappWalletIds: string[] = [];

  uploadedItems: IDBCloudSyncItem[] = [];

  constructor() {
    super();
    this.put<IDBContext>(ELocalDBStoreNames.Context, {
      id: DB_MAIN_CONTEXT_ID,
      nextHD: 1,
      nextWalletNo: 1,
      verifyString: DEFAULT_VERIFY_STRING,
      backupUUID: 'test-backup-uuid',
      nextSignatureMessageId: 1,
      nextSignatureTransactionId: 1,
      nextConnectedSiteId: 1,
    });
  }

  put<TRecord extends IDBBaseObject>(
    name: ELocalDBStoreNames,
    record: TRecord,
  ) {
    if (!this.stores.has(name)) {
      this.stores.set(name, new Map());
    }
    const normalizedRecord =
      name === ELocalDBStoreNames.CloudSyncItem
        ? ({
            ...cloneDeep(record),
            dataTime: cloudSyncItemBuilder.normalizeDataTime(
              (record as unknown as IDBCloudSyncItem).dataTime,
            ),
          } as unknown as TRecord)
        : cloneDeep(record);
    this.stores.get(name)?.set(record.id, normalizedRecord);
  }

  read<T extends IDBBaseObject>(
    name: ELocalDBStoreNames,
    id: string,
  ): T | undefined {
    const raw = this.stores.get(name)?.get(id);
    return raw ? (cloneDeep(raw) as T) : undefined;
  }

  override async reset() {
    this.stores.clear();
  }

  override async timeNow(): Promise<number> {
    this.currentClock += 1;
    return this.currentClock;
  }

  inActiveTransaction = false;

  override async withTransaction<T>(
    _bucket: EIndexedDBBucketNames,
    fn: (tx: ILocalDBTransaction) => Promise<T>,
    _options?: ILocalDBWithTransactionOptions,
  ): Promise<T> {
    const snapshot = cloneDeep(this.stores);
    const prevInTx = this.inActiveTransaction;
    this.inActiveTransaction = true;
    try {
      const result = await fn({} as ILocalDBTransaction);
      this.dbAllRecordsCache.clear();
      return result;
    } catch (error) {
      this.stores = snapshot;
      this.dbAllRecordsCache.clear();
      throw error;
    } finally {
      this.inActiveTransaction = prevInTx;
    }
  }

  override async getSyncItemSafe({ id }: { id: string }) {
    return this.read<IDBCloudSyncItem>(ELocalDBStoreNames.CloudSyncItem, id);
  }

  override async getRecordById<T extends ELocalDBStoreNames>({
    name,
    id,
  }: ILocalDBGetRecordByIdParams<T>): Promise<ILocalDBRecord<T> | undefined> {
    return this.read(name, id) as ILocalDBRecord<T> | undefined;
  }

  override async getRecordsByIds<T extends ELocalDBStoreNames>(
    params: ILocalDBGetRecordsByIdsParams<T>,
  ): Promise<ILocalDBGetRecordsByIdsResult<T>> {
    return this.txGetRecordsByIds({
      ...params,
      tx: {} as ILocalDBTransaction,
    });
  }

  override async getAllRecords<T extends ELocalDBStoreNames>({
    name,
  }: ILocalDBGetAllRecordsParams<T>): Promise<ILocalDBGetAllRecordsResult<T>> {
    return this.txGetAllRecords({
      name,
      tx: {} as ILocalDBTransaction,
    });
  }

  override async txGetRecordById<T extends ELocalDBStoreNames>({
    name,
    id,
  }: ILocalDBTxGetRecordByIdParams<T>): Promise<
    ILocalDBTxGetRecordByIdResult<T>
  > {
    const record = this.read(name, id) as ILocalDBRecord<T> | undefined;
    if (!record) {
      throw new OneKeyLocalError(`Record not found: ${name}/${id}`);
    }
    return [record, null] as ILocalDBTxGetRecordByIdResult<T>;
  }

  override async txGetRecordsByIds<T extends ELocalDBStoreNames>({
    name,
    ids,
  }: ILocalDBTxGetRecordsByIdsParams<T>): Promise<
    ILocalDBTxGetRecordsByIdsResult<T>
  > {
    const records = ids.map(
      (id) => this.read(name, id) as ILocalDBRecord<T> | undefined,
    );
    return {
      records,
      recordPairs: records.map((record) =>
        record ? ([record, null] as ILocalDBRecordPair<T>) : undefined,
      ),
    };
  }

  override async txGetAllRecords<T extends ELocalDBStoreNames>({
    name,
  }: ILocalDBTxGetAllRecordsParams<T>): Promise<
    ILocalDBTxGetAllRecordsResult<T>
  > {
    const records = Array.from(this.stores.get(name)?.values() ?? []).map(
      (item) => cloneDeep(item) as ILocalDBRecord<T>,
    );
    return {
      records,
      recordPairs: records.map(
        (record) => [record, null] as ILocalDBRecordPair<T>,
      ),
    };
  }

  override async txAddRecords<T extends ELocalDBStoreNames>({
    name,
    records,
    skipIfExists,
  }: ILocalDBTxAddRecordsParams<T>): Promise<ILocalDBTxAddRecordsResult> {
    const addedIds: string[] = [];
    for (const record of records) {
      const exists = Boolean(this.read(name, record.id));
      if (exists && !skipIfExists) {
        throw new OneKeyLocalError(`Duplicate record: ${name}/${record.id}`);
      }
      if (!exists) {
        this.put(name, record);
        addedIds.push(record.id);
      }
    }
    return {
      addedIds,
      added: addedIds.length,
      skipped: records.length - addedIds.length,
    };
  }

  override async txRemoveRecords<T extends ELocalDBStoreNames>({
    name,
    ids,
    recordPairs,
  }: ILocalDBTxRemoveRecordsParams<T>): Promise<void> {
    const recordIds =
      ids ??
      recordPairs?.flatMap((pair) => (pair?.[0] ? [pair[0].id] : [])) ??
      [];
    for (const id of recordIds) {
      this.stores.get(name)?.delete(id);
    }
  }

  override async txUpdateRecords<T extends ELocalDBStoreNames>({
    name,
    ids,
    updater,
  }: ILocalDBTxUpdateRecordsParams<T>): Promise<void> {
    for (const id of ids ?? []) {
      const record = this.read(name, id) as ILocalDBRecord<T> | undefined;
      if (record) {
        this.put(name, await updater(record));
      }
    }
  }
}

const createdDbs: InMemoryQrCloudSyncDb[] = [];
const createdServices: ServicePrimeCloudSync[] = [];

function createHarness() {
  const db = new InMemoryQrCloudSyncDb();
  createdDbs.push(db);

  const getActiveCredential = async (): Promise<
    ICloudSyncCredential | undefined
  > => (db.credentialLocked ? undefined : TEST_SYNC_CREDENTIAL);

  const nextTimestamp = ({
    existingDataTime,
    allowHistoricalTime,
    explicitHistoricalTime,
  }: {
    syncItemKey?: string;
    existingDataTime?: number;
    allowHistoricalTime?: boolean;
    explicitHistoricalTime?: number;
  } = {}) => {
    if (allowHistoricalTime && explicitHistoricalTime !== undefined) {
      return explicitHistoricalTime;
    }
    db.currentClock += 10;
    return Math.max(db.currentClock, (existingDataTime ?? 0) + 1);
  };

  const backgroundApiStub: Partial<IBackgroundApi> = {
    localDb: db,
    simpleDb: {
      changeHistory: {
        retainWalletName: async (params: {
          walletId: string;
          name: string;
        }) => {
          db.retainedNames.push(params);
        },
        pruneEntityChangeHistory: async () => undefined,
      },
    } as unknown as IBackgroundApi['simpleDb'],
    serviceDApp: {
      removeDappConnectionAfterWalletRemove: async ({
        walletId,
      }: {
        walletId: string;
      }) => {
        db.removedDappWalletIds.push(walletId);
      },
    } as IBackgroundApi['serviceDApp'],
    serviceKeylessCloudSync: {
      isKeylessCloudSyncEnabled: async () => true,
      isExplicitWalletMetadataSyncOff: async () => false,
      getActiveSyncCredential: getActiveCredential,
      getLocalMutationSyncCredential: getActiveCredential,
      getCurrentCloudSyncKeylessWalletId: async () => 'qr-wallet-sync-test',
      getCloudAccountImportGeneration: () => 0,
      getKeylessCloudSyncCredential: async () =>
        db.credentialLocked
          ? null
          : (TEST_SYNC_CREDENTIAL.keylessCredential ?? null),
      captureLocalAccountDeleteScope: () => undefined,
      runWithCloudSyncKeyLock: async <T>(op: () => Promise<T>) => op(),
    } as unknown as IBackgroundApi['serviceKeylessCloudSync'],
  };

  const backgroundApi = backgroundApiStub as IBackgroundApi;
  const servicePrimeCloudSync = new ServicePrimeCloudSync({ backgroundApi });
  createdServices.push(servicePrimeCloudSync);

  jest
    .spyOn(servicePrimeCloudSync, 'getSyncCredentialSafe')
    .mockImplementation(getActiveCredential);
  jest
    .spyOn(servicePrimeCloudSync, 'getActiveOneKeyIdSyncPwdHash')
    .mockResolvedValue(undefined);
  jest
    .spyOn(
      servicePrimeCloudSync as unknown as {
        publishPublicAccountSnapshotStatus: () => Promise<void>;
      },
      'publishPublicAccountSnapshotStatus',
    )
    .mockResolvedValue(undefined);
  jest
    .spyOn(servicePrimeCloudSync, 'isCloudSyncIsAvailable')
    .mockResolvedValue(true);
  jest
    .spyOn(servicePrimeCloudSync, 'getCloudSyncDataTime')
    .mockImplementation(async (params) => nextTimestamp(params));
  jest
    .spyOn(servicePrimeCloudSync, 'startServerSyncFlowForItems')
    .mockImplementation(async ({ localItems }) => {
      db.uploadedItems.push(...localItems.map((i) => cloneDeep(i)));
    });
  jest
    .spyOn(servicePrimeCloudSync, 'startServerSyncFlowSilently')
    .mockResolvedValue(undefined);
  jest
    .spyOn(servicePrimeCloudSync, 'apiUploadItems')
    .mockImplementation(async ({ localItems }) => {
      db.uploadedItems.push(...localItems.map((i) => cloneDeep(i)));
    });
  jest
    .spyOn(servicePrimeCloudSync, 'getAllLocalSyncItems')
    .mockImplementation(
      async ({ includeUnsupportedDataTypes = false } = {}) => {
        const { syncItems } = await db.getAllSyncItems();
        return {
          items: includeUnsupportedDataTypes
            ? syncItems
            : syncItems.filter((item) =>
                isSupportedCloudSyncDataType(item.dataType),
              ),
        };
      },
    );
  jest
    .spyOn(servicePrimeCloudSync, 'writeCloudSyncPoolInBatches')
    .mockImplementation(
      async ({ items, skipUploadToServer, skipUpdate, preserveExisting }) => {
        await db.addAndUpdateSyncItems({
          items,
          skipUploadToServer,
          skipUpdate,
          preserveExisting,
        });
      },
    );

  backgroundApiStub.servicePrimeCloudSync = servicePrimeCloudSync;
  backgroundApiStub.serviceAccount = {
    setWalletNameAndAvatarFromCloud: async (
      params: IDBSetWalletNameAndAvatarParams,
      isCurrent?: () => boolean,
      onCloudWalletWriteFailure?: () => void,
    ) =>
      db.setWalletNameAndAvatar(params, {
        isCurrent,
        onCloudWalletWriteFailure,
      }),
    setAccountNameFromCloud: async (
      params: IDBSetAccountNameParams,
      isCurrent?: () => boolean,
    ) => db.setAccountName(params, { isCurrent }),
    setUniversalIndexedAccountName: async (params: {
      index: number;
      walletXfp?: string;
      name: string;
      cloudSyncSource?: IDBCloudSyncItem;
      skipSaveLocalSyncItem?: boolean;
      skipEventEmit?: boolean;
    }) => {
      const { wallets } = await db.getAllWallets();
      const matched = wallets.filter(
        (w) => !w.isMocked && w.xfp && w.xfp === params.walletXfp,
      );
      for (const w of matched) {
        await db.setAccountName({
          indexedAccountId: accountUtils.buildIndexedAccountId({
            walletId: w.id,
            index: params.index,
          }),
          name: params.name,
          cloudSyncSource: params.cloudSyncSource,
          skipSaveLocalSyncItem: params.skipSaveLocalSyncItem,
          skipEventEmit: params.skipEventEmit,
        });
      }
    },
    cleanupOrphanedHyperLiquidAgentCredentials: async () => undefined,
    autoCreateNextIndexedAccountIfNeeded: async () => undefined,
  } as unknown as IBackgroundApi['serviceAccount'];

  db.setBackgroundApi(backgroundApi);

  return {
    db,
    backgroundApi,
    servicePrimeCloudSync,
    qrWalletManager: servicePrimeCloudSync.syncManagers.qrWallet,
    walletManager: servicePrimeCloudSync.syncManagers.wallet,
    accountManager: servicePrimeCloudSync.syncManagers.account,
    indexedAccountManager: servicePrimeCloudSync.syncManagers.indexedAccount,
  };
}

async function deliverRemoteItemToDb(
  targetDb: InMemoryQrCloudSyncDb,
  sourceItem: IDBCloudSyncItem,
  credential: ICloudSyncCredential = TEST_SYNC_CREDENTIAL,
): Promise<IDBCloudSyncItem> {
  const wireItem: IDBCloudSyncItem = {
    ...cloneDeep(sourceItem),
    rawData: '',
    localSceneUpdated: false,
    serverUploaded: true,
    pendingPublicAccountDeletionAt: undefined,
    pendingPublicAccountDeletionHash: undefined,
  };
  const decrypted = await cloudSyncItemBuilder.decryptSyncItem({
    item: wireItem,
    syncCredential: credential,
  });
  const stored = decrypted.dbItem ?? wireItem;
  targetDb.put(ELocalDBStoreNames.CloudSyncItem, stored);
  return stored;
}

describe('QR Wallet Cloud Sync (Subdomain B)', () => {
  afterEach(() => {
    while (createdServices.length > 0) {
      const svc = createdServices.pop();
      svc?._startServerSyncFlowForItemsDebounced?.cancel?.();
    }
    while (createdDbs.length > 0) {
      const db = createdDbs.pop();
      (
        db as unknown as {
          startPublicAccountDeletionSyncDebounced?: { cancel?: () => void };
        }
      )?.startPublicAccountDeletionSyncDebounced?.cancel?.();
    }
  });

  test('keeps LOCAL_DB_VERSION unchanged at 21 and enforces CheckUtils / key invariants', async () => {
    expect(INDEXED_DB_VERSION).toBe(21);
    expect(REALM_DB_VERSION).toBe(21);
    expect(
      buildOnlyCheckLocalDataTypes({ isFullDBChecking: true }),
    ).not.toContain(EPrimeCloudSyncDataType.QrWallet);

    const proKey = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceType: EDeviceType.Pro,
      rawDeviceId: 'ONEKEY_PRO_RAW_001',
      passphraseState: '',
    });
    expect(proKey?.rawKeyBody).toBe('qr:ONEKEY_PRO_RAW_001:');
    expect(proKey?.rawKey).toBe('QrWallet >> qr:ONEKEY_PRO_RAW_001:');

    const proHiddenKey = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceType: EDeviceType.Pro,
      rawDeviceId: 'ONEKEY_PRO_RAW_001',
      passphraseState: 'deadbeef',
    });
    expect(proHiddenKey?.rawKey).toBe(
      'QrWallet >> qr:ONEKEY_PRO_RAW_001:deadbeef',
    );
    expect(proHiddenKey?.key).not.toBe(proKey?.key);

    // Same rawDeviceId with a different deviceType keeps the exact same stable sync key.
    const sameDevicePro2Key = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceName: 'OneKey Pro 2S',
      deviceType: EDeviceType.Pro2,
      rawDeviceId: 'ONEKEY_PRO_RAW_001',
      passphraseState: '',
    });
    expect(sameDevicePro2Key?.rawKey).toBe(proKey?.rawKey);
    expect(sameDevicePro2Key?.key).toBe(proKey?.key);

    const pro2Key = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceName: 'OneKey Pro 2S',
      deviceType: EDeviceType.Unknown,
      rawDeviceId: 'ONEKEY_PRO2S_RAW_002',
      passphraseState: '',
    });
    expect(pro2Key?.rawKey).toBe('QrWallet >> qr:ONEKEY_PRO2S_RAW_002:');
    expect(pro2Key?.key).not.toBe(proKey?.key);

    // QA fixture deviceId must never build a sync key.
    expect(() =>
      cloudSyncItemBuilder.buildQrWalletSyncKey({
        deviceType: EDeviceType.Pro,
        rawDeviceId: DEV_UNKNOWN_AVATAR_DEVICE_ID,
        passphraseState: '',
      }),
    ).toThrow(OneKeyLocalError);

    // Multi-hardware DEK isolation treats foreign-space QrWallet items as inactive hardware space.
    expect(
      isInactiveHardwareWalletAccount(
        {
          pwdHash: `${HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX}other-dek`,
          dataType: EPrimeCloudSyncDataType.QrWallet,
        },
        `${HARDWARE_CLOUD_SYNC_DEK_PWDHASH_PREFIX}active-dek`,
      ),
    ).toBe(true);

    const { qrWalletManager, walletManager } = createHarness();

    // Mocked placeholder QR wallet is excluded from QrWallet sync.
    const mockedDevice: IDBDevice = {
      id: 'dev-1',
      name: 'OneKey Pro',
      connectId: '',
      uuid: '',
      deviceId: 'ONEKEY_PRO_RAW_001',
      deviceType: EDeviceType.Pro,
      features: '',
      settingsRaw: '',
      createdAt: 1,
      updatedAt: 1,
    };
    const mockedTarget: ICloudSyncTargetQrWallet = {
      targetId: 'qr-dev-1',
      dataType: EPrimeCloudSyncDataType.QrWallet,
      wallet: {
        id: 'qr-dev-1',
        name: 'OneKey Pro',
        type: WALLET_TYPE_QR,
        backuped: true,
        associatedDevice: 'dev-1',
        isMocked: true,
        xfp: '',
        avatarInfo: { img: EDeviceType.Pro },
        accounts: [],
        nextIds: {},
        walletNo: 1,
      },
      dbDevice: mockedDevice,
    };
    await expect(qrWalletManager.isSupportSync(mockedTarget)).resolves.toBe(
      false,
    );
    await expect(
      walletManager.isSupportSync({
        ...mockedTarget,
        dataType: EPrimeCloudSyncDataType.Wallet,
      }),
    ).resolves.toBe(true);

    // Third-party Keystone wallet (hw + vendor=keystone) is excluded from QrWallet sync.
    await expect(
      qrWalletManager.isSupportSync({
        ...mockedTarget,
        targetId: 'hw-keystone-1',
        wallet: {
          ...mockedTarget.wallet,
          id: 'hw-keystone-1',
          type: WALLET_TYPE_HW,
          isMocked: false,
          xfp: FULL_XFP_STANDARD,
        },
        dbDevice: {
          ...mockedDevice,
          settingsRaw: JSON.stringify({ vendor: EHardwareVendor.keystone }),
        },
      }),
    ).resolves.toBe(false);
  });

  test('reconstructs standard QR wallet on Device B and reuses shared IDBDevice without clobbering USB/BLE fields', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    // Pre-populate Device B with a USB/BLE connected OneKey Pro sharing rawDeviceId.
    const sharedDbDeviceId = 'shared-pro-db-id';
    const existingHwDevice: IDBDevice = {
      id: sharedDbDeviceId,
      name: 'OneKey Pro',
      connectId: 'ble-connect-001',
      bleConnectId: 'ble-connect-001',
      usbConnectId: 'usb-connect-001',
      uuid: 'pro-uuid-999',
      deviceId: 'PRO_SHARED_RAW_ID',
      deviceType: EDeviceType.Pro,
      features: JSON.stringify({
        device_id: 'PRO_SHARED_RAW_ID',
        onekey_serial_no: 'PR2026000123',
        label: 'USB Label',
      }),
      deviceState: JSON.stringify({ version: 1 }),
      settingsRaw: JSON.stringify({ vendor: EHardwareVendor.onekey }),
      createdAt: 100,
      updatedAt: 200,
    };
    deviceB.db.put(ELocalDBStoreNames.Device, existingHwDevice);
    deviceB.db.put<IDBWallet>(ELocalDBStoreNames.Wallet, {
      id: `hw-${sharedDbDeviceId}`,
      name: 'My USB Pro',
      type: WALLET_TYPE_HW,
      backuped: true,
      associatedDevice: sharedDbDeviceId,
      xfp: FULL_XFP_STANDARD,
      accounts: [],
      nextIds: { accountHdIndex: 1 },
      walletNo: 1,
    });

    // Device A scans QR wallet via createQrWallet.
    const createdOnA = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-9988:PR2026000123:btc',
        deviceId: 'PRO_SHARED_RAW_ID',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP, SAMPLE_EVM_AIRGAP],
    });
    expect(createdOnA.wallet.type).toBe(WALLET_TYPE_QR);

    const { syncItems: aItems } = await deviceA.db.getAllSyncItems();
    const qrSyncItemOnA = aItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    );
    expect(qrSyncItemOnA).toBeDefined();
    expect(qrSyncItemOnA?.dataTime).toBe(PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME);
    expect(qrSyncItemOnA?.data).toBeTruthy();

    // Transfer encrypted QrWallet sync item to Device B and decrypt + apply.
    const deliveredOnB = await deliverRemoteItemToDb(
      deviceB.db,
      qrSyncItemOnA!,
    );

    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredOnB],
    });

    // Verify reconstructed QR wallet on Device B reuses sharedDbDeviceId!
    const expectedQrWalletIdOnB = `qr-${sharedDbDeviceId}`;
    const reconstructedWallet = await deviceB.db.getWallet({
      walletId: expectedQrWalletIdOnB,
    });
    expect(reconstructedWallet.isMocked).toBe(false);
    expect(reconstructedWallet.associatedDevice).toBe(sharedDbDeviceId);
    expect(reconstructedWallet.xfp).toBe(FULL_XFP_STANDARD);
    expect(reconstructedWallet.firmwareTypeAtCreated).toBe(
      EFirmwareType.BitcoinOnly,
    );

    const reconstructedAirGap = parseQrWalletAirGapAccountsRaw(
      reconstructedWallet.airGapAccountsInfoRaw,
    );
    expect(reconstructedAirGap).toHaveLength(2);
    expect(
      reconstructedAirGap.find((a) => a.chain === 'BTC')?.extendedPublicKey,
    ).toBe(SAMPLE_BTC_AIRGAP.extendedPublicKey);

    // Verify index=0 IndexedAccount was created automatically.
    const firstIndexed = await deviceB.db.getIndexedAccountSafe({
      id: `${expectedQrWalletIdOnB}--0`,
    });
    expect(firstIndexed?.index).toBe(0);

    // Verify USB/BLE fields on shared IDBDevice were NEVER clobbered.
    const preservedDevice = await deviceB.db.getDeviceSafe(sharedDbDeviceId);
    expect(preservedDevice?.connectId).toBe('ble-connect-001');
    expect(preservedDevice?.bleConnectId).toBe('ble-connect-001');
    expect(preservedDevice?.usbConnectId).toBe('usb-connect-001');
    expect(preservedDevice?.uuid).toBe('pro-uuid-999');
    expect(preservedDevice?.deviceState).toBe(existingHwDevice.deviceState);
    expect(preservedDevice?.settingsRaw).toBe(existingHwDevice.settingsRaw);
  });

  test('syncing hidden QR wallet first auto-creates mocked parent standard wallet and upgrades it when standard wallet arrives', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    // Create hidden QR wallet on Device A (auto-creates mocked parent locally on A).
    const hiddenCreated = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-1234-a1b2c3d4',
        deviceId: 'PRO_HIDDEN_FIRST_RAW',
        deviceType: EDeviceType.Pro,
        xfp: '9f1c2d3e',
      }),
      fullXfp: FULL_XFP_HIDDEN,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    expect(hiddenCreated.wallet.passphraseState).toBe('a1b2c3d4');

    const { syncItems: hiddenOnlyItems } = await deviceA.db.getAllSyncItems();
    const qrItemsAfterHidden = hiddenOnlyItems.filter(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    );
    // Mocked parent MUST NOT produce a QrWallet sync item; only the hidden wallet does.
    expect(qrItemsAfterHidden).toHaveLength(1);

    const deliveredHiddenOnB = await deliverRemoteItemToDb(
      deviceB.db,
      qrItemsAfterHidden[0],
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredHiddenOnB],
    });

    const { wallets: bWalletsAfterHidden } = await deviceB.db.getAllWallets();
    const bMockedParent = bWalletsAfterHidden.find(
      (w) => w.type === WALLET_TYPE_QR && !w.passphraseState,
    );
    const bHiddenWallet = bWalletsAfterHidden.find(
      (w) => w.type === WALLET_TYPE_QR && w.passphraseState === 'a1b2c3d4',
    );
    expect(bMockedParent).toBeDefined();
    expect(bMockedParent?.isMocked).toBe(true);
    expect(bHiddenWallet).toBeDefined();
    expect(bHiddenWallet?.isMocked).toBe(false);

    // Now Device A scans the real standard QR wallet for the same device and syncs it to B.
    await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-1234',
        deviceId: 'PRO_HIDDEN_FIRST_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP],
    });
    const { syncItems: allAItems } = await deviceA.db.getAllSyncItems();
    const standardItemOnA = allAItems.find(
      (i) =>
        i.dataType === EPrimeCloudSyncDataType.QrWallet &&
        i.rawKey.endsWith(':'),
    );
    expect(standardItemOnA).toBeDefined();

    const deliveredStandardOnB = await deliverRemoteItemToDb(
      deviceB.db,
      standardItemOnA!,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredStandardOnB],
    });

    const upgradedStandard = await deviceB.db.getWallet({
      walletId: bMockedParent!.id,
    });
    expect(upgradedStandard.isMocked).toBe(false);
    expect(upgradedStandard.xfp).toBe(FULL_XFP_STANDARD);
    expect(
      parseQrWalletAirGapAccountsRaw(upgradedStandard.airGapAccountsInfoRaw),
    ).toHaveLength(1);
  });

  test('orchestrates QrWallet before Account and replays previously pending IndexedAccount items upon materialization', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    const createdOnA = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-5555',
        deviceId: 'PRO_ORCHESTRATION_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const firstEvm = '0x1111111111111111111111111111111111111111';
    await deviceA.db.setWalletNameAndAvatar({
      walletId: createdOnA.wallet.id,
      firstEvmAddress: firstEvm,
    });
    const indexedIdOnA = `${createdOnA.wallet.id}--0`;
    await deviceA.db.setAccountName({
      indexedAccountId: indexedIdOnA,
      name: 'AirGap Main #1',
    });

    const { syncItems: aItems } = await deviceA.db.getAllSyncItems();
    const qrItemA = aItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    const indexedItemA = aItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.IndexedAccount,
    )!;
    expect(qrItemA).toBeDefined();
    expect(indexedItemA).toBeDefined();

    // Batch 1 on Device B: IndexedAccount arrives BEFORE QrWallet -> remains localSceneUpdated=false.
    const deliveredIndexedB = await deliverRemoteItemToDb(
      deviceB.db,
      indexedItemA,
    );
    await deviceB.servicePrimeCloudSync._syncToSceneWithLocalSyncItems({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredIndexedB],
    });

    const pendingIndexedAfterBatch1 = await deviceB.db.getSyncItemSafe({
      id: deliveredIndexedB.id,
    });
    expect(pendingIndexedAfterBatch1?.localSceneUpdated).toBe(false);

    // Batch 2 on Device B: Only QrWallet arrives -> materializes wallet AND automatically replays pending IndexedAccount!
    const deliveredQrB = await deliverRemoteItemToDb(deviceB.db, qrItemA);
    await deviceB.servicePrimeCloudSync._syncToSceneWithLocalSyncItems({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredQrB],
    });

    const { wallets: bWallets } = await deviceB.db.getAllWallets();
    expect(bWallets).toHaveLength(1);
    const bIndexed = await deviceB.db.getIndexedAccountSafe({
      id: `${bWallets[0].id}--0`,
    });
    expect(bIndexed?.name).toBe('AirGap Main #1');
    const replayedIndexedSyncItem = await deviceB.db.getSyncItemSafe({
      id: deliveredIndexedB.id,
    });
    expect(replayedIndexedSyncItem?.localSceneUpdated).toBe(true);
  });

  test('union-merges airGapAccounts across devices, preserves custom avatar across refillWalletInfo, retains overwritten names, and blocks stale legacy Wallet overwrite', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    // Device A creates QR wallet with BTC + EVM.
    const createdA = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-7777:PR2026999888',
        deviceId: 'PRO_MERGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP, SAMPLE_EVM_AIRGAP],
    });

    // Sync initial QrWallet to Device B.
    const qrInitA = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    const deliveredInitB = await deliverRemoteItemToDb(deviceB.db, qrInitA);
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredInitB],
    });

    const bWallet0 = (await deviceB.db.getAllWallets()).wallets[0];

    // Device B renames wallet & sets custom avatar ('fox' from HdWalletAvatarImages), and scans SOL + TRON.
    const customAvatar = { img: 'fox' as const, bgColor: '#ff8800' };
    expect(isCustomQrWalletAvatar(customAvatar)).toBe(true);

    await deviceB.db.setWalletNameAndAvatar({
      walletId: bWallet0.id,
      name: 'Custom Vault B',
      avatar: customAvatar,
      isExplicitWalletMetadataEdit: true,
    });
    await deviceB.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-7777:PR2026999888',
        deviceId: 'PRO_MERGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_SOL_AIRGAP, SAMPLE_TRON_AIRGAP],
    });

    // Meanwhile Device A had a local custom name 'Interim Vault A' before receiving B's update.
    await deviceA.db.setWalletNameAndAvatar({
      walletId: createdA.wallet.id,
      name: 'Interim Vault A',
      skipSaveLocalSyncItem: true,
    });

    const qrUpdatedB = (await deviceB.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    const deliveredUpdatedOnA = await deliverRemoteItemToDb(
      deviceA.db,
      qrUpdatedB,
    );
    await deviceA.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredUpdatedOnA],
    });

    // Verify union-merged 4 chains, custom name, retained history, and custom avatar surviving refillWalletInfo!
    const mergedWalletA = await deviceA.db.getWallet({
      walletId: createdA.wallet.id,
    });
    expect(mergedWalletA.name).toBe('Custom Vault B');
    expect(mergedWalletA.avatarInfo).toEqual(customAvatar);
    expect(deviceA.db.retainedNames).toContainEqual({
      walletId: createdA.wallet.id,
      name: 'Interim Vault A',
    });

    const mergedChains = parseQrWalletAirGapAccountsRaw(
      mergedWalletA.airGapAccountsInfoRaw,
    )
      .map((a) => a.chain)
      .toSorted();
    expect(mergedChains).toEqual(['BTC', 'ETH', 'SOL', 'TRX']);

    // Stale legacy Wallet sync item with older timestamp MUST NOT clobber newer QrWallet state.
    const staleWalletRawJson: ICloudSyncRawDataJson = {
      dataType: EPrimeCloudSyncDataType.Wallet,
      rawKey: 'Wallet >> qr:pro:PR2026999888',
      payload: {
        name: 'Stale Legacy Name',
        avatar: { img: EDeviceType.Pro },
        walletType: WALLET_TYPE_QR,
        walletHash: undefined,
        hwDeviceId: 'PRO_MERGE_RAW',
        passphraseState: '',
      },
    };
    const staleWalletItem =
      await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
        key: sha512ProSync({ data: staleWalletRawJson.rawKey }),
        rawDataJson: staleWalletRawJson,
        syncCredential: TEST_SYNC_CREDENTIAL,
        dataTime: (deliveredUpdatedOnA.dataTime ?? 1000) - 500,
      });
    staleWalletItem.serverUploaded = true;
    deviceA.db.put(ELocalDBStoreNames.CloudSyncItem, staleWalletItem);
    await deviceA.walletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [staleWalletItem],
    });

    const afterStaleLegacy = await deviceA.db.getWallet({
      walletId: createdA.wallet.id,
    });
    expect(afterStaleLegacy.name).toBe('Custom Vault B');
    expect(afterStaleLegacy.avatarInfo).toEqual(customAvatar);
  });

  test('propagates tombstone deletes (mocked downgrade when hidden exists, full cleanup otherwise, shared device preservation) and resolves offline locked deletions', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    // Create both standard and hidden QR wallets on Device A + add an EVM account to standard wallet.
    const stdA = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-3333',
        deviceId: 'PRO_DELETE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const evmAccA = buildEvmDbAccount(stdA.wallet.id, 0);
    await deviceA.db.addAccountsToWallet({
      walletId: stdA.wallet.id,
      accounts: [evmAccA],
    });

    const hidA = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-3333-cafebabe',
        deviceId: 'PRO_DELETE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: '9f1c2d3e',
      }),
      fullXfp: FULL_XFP_HIDDEN,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });

    // Replicate both QrWallet items to Device B, plus add an EVM account on B's standard QR wallet.
    for (const item of (await deviceA.db.getAllSyncItems()).syncItems.filter(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )) {
      const delivered = await deliverRemoteItemToDb(deviceB.db, item);
      await deviceB.qrWalletManager.syncToScene({
        syncCredential: TEST_SYNC_CREDENTIAL,
        items: [delivered],
      });
    }
    const bStdWallet = (await deviceB.db.getAllWallets()).wallets.find(
      (w) => w.type === WALLET_TYPE_QR && !w.passphraseState,
    )!;
    const bHidWallet = (await deviceB.db.getAllWallets()).wallets.find(
      (w) => w.type === WALLET_TYPE_QR && w.passphraseState === 'cafebabe',
    )!;
    deviceB.db.put(
      ELocalDBStoreNames.Account,
      buildEvmDbAccount(bStdWallet.id, 0),
    );

    // Device A removes standard QR wallet with isRemoveToMocked=true (because hidden wallet exists).
    await deviceA.db.removeWallet({
      walletId: stdA.wallet.id,
      isRemoveToMocked: true,
    });

    // Orphan IDBAccount on Device A was cleaned up, standard wallet is mocked, and QrWallet tombstone was emitted!
    expect(
      await deviceA.db.getAccountSafe({ accountId: evmAccA.id }),
    ).toBeUndefined();
    const stdTombstoneA = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) =>
        i.dataType === EPrimeCloudSyncDataType.QrWallet &&
        i.rawKey.endsWith(':'),
    )!;
    expect(stdTombstoneA.isDeleted).toBe(true);
    expect(stdTombstoneA.data).toBeTruthy();

    // Apply standard tombstone on Device B -> downgrades standard wallet to mocked, cleans accounts, keeps hidden wallet & device!
    const deliveredStdTombB = await deliverRemoteItemToDb(
      deviceB.db,
      stdTombstoneA,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredStdTombB],
    });

    const bStdAfterTomb = await deviceB.db.getWallet({
      walletId: bStdWallet.id,
    });
    expect(bStdAfterTomb.isMocked).toBe(true);
    expect(
      await deviceB.db.getAccountSafe({
        accountId: `${bStdWallet.id}--m/44'/60'/0'/0/0`,
      }),
    ).toBeUndefined();
    expect(
      await deviceB.db.getWalletSafe({ walletId: bHidWallet.id }),
    ).toBeDefined();
    expect(deviceB.db.removedDappWalletIds).toContain(bStdWallet.id);

    // Now lock Cloud key on Device A and delete the hidden QR wallet offline!
    deviceA.db.credentialLocked = true;
    await deviceA.db.removeWallet({ walletId: hidA.wallet.id });

    const pendingHidOnA = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) =>
        i.dataType === EPrimeCloudSyncDataType.QrWallet &&
        i.rawKey.endsWith(':cafebabe'),
    )!;
    expect(pendingHidOnA.pendingPublicAccountDeletionAt).toBeDefined();
    expect(pendingHidOnA.isDeleted).toBe(false);

    // Reconciliation summary must exclude pending offline deletions and unencrypted QrWallet rows.
    let reconciledItems: IDBCloudSyncItem[] = [];
    await readReconciliationFullSummary({
      signal: new AbortController().signal,
      isCurrent: () => true,
      spaceId: TEST_SYNC_CREDENTIAL.keylessCredential?.pwdHash ?? '',
      read: () => deviceA.servicePrimeCloudSync.getAllLocalSyncItems(),
      onItems: (items) => {
        reconciledItems = items;
      },
    });
    expect(reconciledItems.some((i) => i.id === pendingHidOnA.id)).toBe(false);

    // Unlock Cloud key on Device A and run fillingSyncItemsMissingDataFromRawData -> materializes encrypted tombstone!
    deviceA.db.credentialLocked = false;
    await deviceA.servicePrimeCloudSync.fillingSyncItemsMissingDataFromRawData({
      skipUploadToServer: true,
    });

    const resolvedHidTombA = await deviceA.db.getSyncItemSafe({
      id: pendingHidOnA.id,
    });
    expect(resolvedHidTombA?.isDeleted).toBe(true);
    expect(resolvedHidTombA?.pendingPublicAccountDeletionAt).toBeUndefined();
    expect(resolvedHidTombA?.data).toBeTruthy();

    // Apply hidden tombstone on Device B -> removes hidden wallet, orphan mocked parent wallet, AND unreferenced IDBDevice!
    const deliveredHidTombB = await deliverRemoteItemToDb(
      deviceB.db,
      resolvedHidTombA!,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredHidTombB],
    });

    expect((await deviceB.db.getAllWallets()).wallets).toHaveLength(0);
    expect(
      await deviceB.db.getDeviceSafe(bStdWallet.associatedDevice!),
    ).toBeUndefined();
  });

  test('revives tombstoned QrWallet and default Account items with newer dataTime upon explicit QR re-scan', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    // 1. Create QR wallet + EVM account on Device A.
    const firstScan = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-8888',
        deviceId: 'PRO_REVIVE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const evmAcc = buildEvmDbAccount(firstScan.wallet.id, 0);
    await deviceA.db.addAccountsToWallet({
      walletId: firstScan.wallet.id,
      accounts: [evmAcc],
    });

    // 2. Delete the QR wallet on Device A -> emits QrWallet tombstone (and Account tombstone if supported).
    await deviceA.db.removeWallet({ walletId: firstScan.wallet.id });

    const qrTombstone = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    expect(qrTombstone.isDeleted).toBe(true);
    const tombstoneTime = qrTombstone.dataTime ?? 0;
    expect(tombstoneTime).toBeGreaterThan(0);

    // Sync tombstone to Device B first so Device B also holds the sticky tombstone.
    const deliveredTombOnB = await deliverRemoteItemToDb(
      deviceB.db,
      qrTombstone,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredTombOnB],
    });

    // Also verify buildInitSyncDBItems never resurrects a sticky tombstone without explicit re-scan.
    const initItemsWhileDeleted =
      await deviceA.qrWalletManager.buildInitSyncDBItems({
        dbRecords: [firstScan.wallet],
        allDevices: firstScan.device ? [firstScan.device] : [],
        initDataTime: tombstoneTime + 100,
        syncCredential: TEST_SYNC_CREDENTIAL,
      });
    expect(initItemsWhileDeleted).toHaveLength(0);

    // 3. User explicitly re-scans the QR wallet on Device A -> revives with dataTime > tombstoneTime!
    const revivedScan = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-8888',
        deviceId: 'PRO_REVIVE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP, SAMPLE_EVM_AIRGAP],
    });
    await withPublicAccountCreationContext((publicAccountCreationContext) =>
      deviceA.db.addAccountsToWallet({
        walletId: revivedScan.wallet.id,
        accounts: [buildEvmDbAccount(revivedScan.wallet.id, 0)],
        publicAccountCreationContext,
      }),
    );

    const revivedQrItem = await deviceA.db.getSyncItemSafe({
      id: qrTombstone.id,
    });
    expect(revivedQrItem?.isDeleted).toBe(false);
    expect(revivedQrItem?.dataTime).toBeGreaterThan(tombstoneTime);

    // If Subdomain A's Account snapshot is enabled for QR wallets, verify Account tombstone also revived!
    const revivedAccountItems = (
      await deviceA.db.getAllSyncItems()
    ).syncItems.filter((i) => i.dataType === EPrimeCloudSyncDataType.Account);
    for (const accItem of revivedAccountItems) {
      expect(accItem.isDeleted).toBe(false);
    }

    // 4. Sync revived QrWallet item to Device B -> supersedes B's tombstone and reconstructs the QR wallet!
    const wireRevived: IDBCloudSyncItem = {
      ...cloneDeep(revivedQrItem!),
      rawData: '',
      localSceneUpdated: false,
      serverUploaded: true,
    };
    const decRevived = await cloudSyncItemBuilder.decryptSyncItem({
      item: wireRevived,
      syncCredential: TEST_SYNC_CREDENTIAL,
    });
    await deviceB.db.txAddAndUpdateSyncItems({
      tx: {} as ILocalDBTransaction,
      items: [decRevived.dbItem ?? wireRevived],
      skipUploadToServer: true,
    });
    const currentOnB = await deviceB.db.getSyncItemSafe({ id: qrTombstone.id });
    expect(currentOnB?.isDeleted).toBe(false);
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [currentOnB!],
    });

    const revivedWalletsOnB = (await deviceB.db.getAllWallets()).wallets;
    expect(revivedWalletsOnB).toHaveLength(1);
    expect(revivedWalletsOnB[0].isMocked).toBe(false);
    expect(
      parseQrWalletAirGapAccountsRaw(
        revivedWalletsOnB[0].airGapAccountsInfoRaw,
      ),
    ).toHaveLength(2);
  });

  test('mergeQrWalletAirGapAccounts deduplicates by chain:path and preserves richer public keys', () => {
    const partialBtc: IQrWalletAirGapAccount = {
      chain: 'BTC',
      path: "m/84'/0'/0'",
      publicKey: SAMPLE_BTC_AIRGAP.publicKey,
      chainCode: '',
      extra: EMPTY_AIRGAP_EXTRA,
    };
    const merged = mergeQrWalletAirGapAccounts(
      [partialBtc],
      [SAMPLE_BTC_AIRGAP],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0].extendedPublicKey).toBe(
      SAMPLE_BTC_AIRGAP.extendedPublicKey,
    );
    expect(merged[0].chainCode).toBe(SAMPLE_BTC_AIRGAP.chainCode);
  });

  test('LocalDbBase importPublicCloudAccounts, setAccountName, and deletePublicCloudAccounts support expectedWallet.kind === "qr" and reject QA fixtures', async () => {
    const harness = createHarness();
    const fixtures = await publicAccountAllChainFixtures();
    const evmFixture = fixtures.find((f) => f.impl === 'evm')!;
    expect(evmFixture).toBeDefined();

    const created = await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-4242',
        deviceId: 'PRO_PUBLIC_SNAPSHOT_CONTRACT',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const walletId = created.wallet.id;
    const qrAccount: IDBAccount = {
      ...evmFixture.account,
      id: accountUtils.buildHDAccountId({
        walletId,
        path: evmFixture.account.path,
        isUtxo: false,
      }),
      indexedAccountId: accountUtils.buildIndexedAccountId({
        walletId,
        index: evmFixture.account.pathIndex ?? 0,
      }),
    };

    // 1. importPublicCloudAccounts with kind='qr' and expectedCredential=undefined succeeds!
    const imported = await harness.db.importPublicCloudAccounts({
      walletId,
      expectedWallet: {
        kind: 'qr',
        xfp: FULL_XFP_STANDARD,
        hidden: false,
        associatedDevice: created.wallet.associatedDevice,
        passphraseState: '',
      },
      expectedCredential: undefined,
      accounts: [qrAccount],
      isCurrent: () => true,
    });
    expect(imported.added).toBe(1);
    expect(
      await harness.db.getAccountSafe({ accountId: qrAccount.id }),
    ).toMatchObject({
      id: qrAccount.id,
      address: qrAccount.address,
    });

    // 2. setAccountName on an eligible QR wallet account writes an encrypted v3 Account snapshot!
    await harness.db.setAccountName({
      accountId: qrAccount.id,
      name: 'Synced QR EVM Account',
    });
    expect(
      harness.db.read<IDBAccount>(ELocalDBStoreNames.Account, qrAccount.id)
        ?.name,
    ).toBe('Synced QR EVM Account');
    const accountSyncItems = (
      await harness.db.getAllSyncItems()
    ).syncItems.filter((i) => i.dataType === EPrimeCloudSyncDataType.Account);
    expect(accountSyncItems.length).toBeGreaterThanOrEqual(1);
    expect(accountSyncItems[0].rawKey).toContain('cloud-public-account:v3:');
    expect(accountSyncItems[0].data).toBeTruthy();

    // 3. deletePublicCloudAccounts with kind='qr' removes the QR account when backed by a valid tombstone source!
    const sourceTombstone: IDBCloudSyncItem = {
      ...accountSyncItems[0],
      isDeleted: true,
      serverUploaded: true,
      localSceneUpdated: false,
    };
    harness.db.put(ELocalDBStoreNames.CloudSyncItem, sourceTombstone);
    const deleted = await harness.db.deletePublicCloudAccounts({
      walletId,
      expectedWallet: {
        kind: 'qr',
        xfp: FULL_XFP_STANDARD,
        hidden: false,
        associatedDevice: created.wallet.associatedDevice,
        passphraseState: '',
      },
      expectedCredential: undefined,
      accounts: [qrAccount],
      sourceItemsByAccountId: new Map([[qrAccount.id, sourceTombstone]]),
      isCurrent: () => true,
    });
    expect(deleted.deleted).toBe(1);
    expect(
      await harness.db.getAccountSafe({ accountId: qrAccount.id }),
    ).toBeUndefined();

    // 4. QA fixture device (DEV_UNKNOWN_AVATAR_DEVICE_ID) is rejected by importPublicCloudAccounts!
    await harness.db.txUpdateRecords({
      tx: {} as ILocalDBTransaction,
      name: ELocalDBStoreNames.Device,
      ids: [created.wallet.associatedDevice!],
      updater: (dev) => {
        dev.deviceId = DEV_UNKNOWN_AVATAR_DEVICE_ID;
        return dev;
      },
    });
    const rejectedQaImport = await harness.db.importPublicCloudAccounts({
      walletId,
      expectedWallet: {
        kind: 'qr',
        xfp: FULL_XFP_STANDARD,
        hidden: false,
        associatedDevice: created.wallet.associatedDevice,
        passphraseState: '',
      },
      expectedCredential: undefined,
      accounts: [qrAccount],
      isCurrent: () => true,
    });
    expect(rejectedQaImport.added).toBe(0);
  });

  test('createQrWallet pre-builds firstIndexedAccountPrepared and performs zero non-IDB sync preparation inside active transactions (regression for IndexedDB TransactionInactiveError)', async () => {
    const harness = createHarness();
    const txAddSpy = jest.spyOn(harness.db, 'txAddHDNextIndexedAccount');
    const origIndexedBuild =
      harness.indexedAccountManager.buildExistingSyncItemsInfo.bind(
        harness.indexedAccountManager,
      );
    const indexedBuildDuringTx = jest.fn();
    jest
      .spyOn(harness.indexedAccountManager, 'buildExistingSyncItemsInfo')
      .mockImplementation(async (params) => {
        if (harness.db.inActiveTransaction) {
          indexedBuildDuringTx();
          throw new OneKeyLocalError(
            'TransactionInactiveError: buildExistingSyncItemsInfo called inside active IDBTransaction',
          );
        }
        return origIndexedBuild(params);
      });
    const origEncrypt =
      cloudSyncItemBuilder.encryptSyncItem.bind(cloudSyncItemBuilder);
    jest
      .spyOn(cloudSyncItemBuilder, 'encryptSyncItem')
      .mockImplementation(async (params) => {
        if (harness.db.inActiveTransaction) {
          throw new OneKeyLocalError(
            'TransactionInactiveError: encryptSyncItem WebCrypto called inside active IDBTransaction',
          );
        }
        return origEncrypt(params);
      });

    try {
      // 1. First-time createQrWallet with Cloud Sync active.
      const created = await harness.db.createQrWallet({
        qrDevice: makeQrDeviceInput({
          name: 'OneKey Pro-9090',
          deviceId: 'PRO_IDB_TX_SAFE_RAW',
          deviceType: EDeviceType.Pro,
          xfp: 'd5b86988',
        }),
        fullXfp: FULL_XFP_STANDARD,
        airGapAccounts: [SAMPLE_EVM_AIRGAP],
      });
      expect(created.wallet.id).toBeTruthy();
      expect(indexedBuildDuringTx).not.toHaveBeenCalled();
      expect(txAddSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          expectedIndex: 0,
          prepared: expect.objectContaining({
            indexedAccounts: expect.any(Array),
          }),
        }),
      );

      // 2. Re-scanning existing QR wallet to merge additional air-gap accounts (e.g. BTC/SOL).
      await harness.db.createQrWallet({
        qrDevice: makeQrDeviceInput({
          name: 'OneKey Pro-9090',
          deviceId: 'PRO_IDB_TX_SAFE_RAW',
          deviceType: EDeviceType.Pro,
          xfp: 'd5b86988',
        }),
        fullXfp: FULL_XFP_STANDARD,
        airGapAccounts: [SAMPLE_BTC_AIRGAP, SAMPLE_SOL_AIRGAP],
      });
      expect(indexedBuildDuringTx).not.toHaveBeenCalled();
      // Server sync dispatch was deferred until after transaction commit.
      expect(harness.db.uploadedItems.length).toBeGreaterThan(0);
    } finally {
      jest.restoreAllMocks();
    }
  });

  test('F2: rejects unauthenticated or timestamp-tampered server QrWallet deletion envelopes while accepting genuine unlocked and deferred tombstones', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    const createdA = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-F2',
        deviceId: 'PRO_F2_AUTH_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP, SAMPLE_EVM_AIRGAP],
    });
    expect(createdA.wallet.id).toBeTruthy();

    const liveQrItem = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    const deliveredLiveOnB = await deliverRemoteItemToDb(
      deviceB.db,
      liveQrItem,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredLiveOnB],
    });
    const bWallet = (await deviceB.db.getAllWallets()).wallets[0];
    expect(bWallet).toBeDefined();

    // Attack 1: Server flips outer isDeleted=true on genuine live ciphertext without key access.
    const forgedEnvelopeFromLive: IDBCloudSyncItem = {
      ...cloneDeep(liveQrItem),
      isDeleted: true,
      dataTime: (liveQrItem.dataTime ?? 1000) + 5000,
      rawData: '',
      localSceneUpdated: false,
      serverUploaded: true,
    };
    deviceB.db.put(ELocalDBStoreNames.CloudSyncItem, forgedEnvelopeFromLive);
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [forgedEnvelopeFromLive],
    });
    expect(
      await deviceB.db.getWalletSafe({ walletId: bWallet.id }),
    ).toBeDefined();
    expect(
      (await deviceB.db.getSyncItemSafe({ id: forgedEnvelopeFromLive.id }))
        ?.localSceneUpdated,
    ).toBe(false);

    // Genuine unlocked tombstone on Device A -> embeds authenticated isDeleted & deletedAt.
    await deviceA.db.removeWallet({ walletId: createdA.wallet.id });
    const genuineTombstone = await deviceA.db.getSyncItemSafe({
      id: liveQrItem.id,
    });
    expect(genuineTombstone?.isDeleted).toBe(true);
    const decryptedTombstone = await cloudSyncItemBuilder.decryptSyncItem({
      item: cloneDeep(genuineTombstone!),
      syncCredential: TEST_SYNC_CREDENTIAL,
    });
    expect(decryptedTombstone.rawDataJson?.payload).toMatchObject({
      isDeleted: true,
      deletedAt: genuineTombstone?.dataTime,
    });

    // Attack 2: Server mutates outer dataTime on genuine tombstone ciphertext.
    const tamperedTimeTombstone: IDBCloudSyncItem = {
      ...cloneDeep(genuineTombstone!),
      dataTime: (genuineTombstone!.dataTime ?? 1000) + 999,
      rawData: '',
      localSceneUpdated: false,
      serverUploaded: true,
    };
    deviceB.db.put(ELocalDBStoreNames.CloudSyncItem, tamperedTimeTombstone);
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [tamperedTimeTombstone],
    });
    expect(
      await deviceB.db.getWalletSafe({ walletId: bWallet.id }),
    ).toBeDefined();

    // Attack 3: Server flips outer isDeleted=false on tombstone ciphertext to revive deleted wallet on C.
    const deviceC = createHarness();
    const flippedLiveFromTombstone: IDBCloudSyncItem = {
      ...cloneDeep(genuineTombstone!),
      isDeleted: false,
      rawData: '',
      localSceneUpdated: false,
      serverUploaded: true,
    };
    deviceC.db.put(ELocalDBStoreNames.CloudSyncItem, flippedLiveFromTombstone);
    await deviceC.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [flippedLiveFromTombstone],
    });
    expect((await deviceC.db.getAllWallets()).wallets).toHaveLength(0);

    // Genuine unaltered tombstone succeeds on Device B.
    const validDeliveredTombB = await deliverRemoteItemToDb(
      deviceB.db,
      genuineTombstone!,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [validDeliveredTombB],
    });
    expect(
      await deviceB.db.getWalletSafe({ walletId: bWallet.id }),
    ).toBeUndefined();
  });

  test('F8: removing one of two same-seed sibling QR wallets preserves shared v3 Account snapshots until the last sibling is removed', async () => {
    const harness = createHarness();
    const fixtures = await publicAccountAllChainFixtures();
    const evmFixture = fixtures.find((f) => f.impl === 'evm')!;

    const dev1 = await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro Main',
        deviceId: 'PRO_SIBLING_SEED_1',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const dev2 = await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro Backup',
        deviceId: 'PRO_SIBLING_SEED_2',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    expect(dev1.wallet.id).not.toBe(dev2.wallet.id);

    const buildValidEvmAccount = (walletId: string): IDBAccount => ({
      ...evmFixture.account,
      id: accountUtils.buildHDAccountId({
        walletId,
        path: evmFixture.account.path,
        isUtxo: false,
      }),
      indexedAccountId: accountUtils.buildIndexedAccountId({
        walletId,
        index: evmFixture.account.pathIndex ?? 0,
      }),
    });

    const acc1 = buildValidEvmAccount(dev1.wallet.id);
    const acc2 = buildValidEvmAccount(dev2.wallet.id);
    await harness.db.addAccountsToWallet({
      walletId: dev1.wallet.id,
      accounts: [acc1],
    });
    await harness.db.addAccountsToWallet({
      walletId: dev2.wallet.id,
      accounts: [acc2],
    });
    await harness.db.setAccountName({
      accountId: acc1.id,
      name: 'Shared Seed EVM #1',
    });

    const accountItemBefore = (
      await harness.db.getAllSyncItems()
    ).syncItems.find((i) => i.dataType === EPrimeCloudSyncDataType.Account)!;
    expect(accountItemBefore).toBeDefined();
    expect(accountItemBefore.isDeleted).toBe(false);

    // Removing backup QR device 1 must tombstone dev1's QrWallet ONLY, leaving shared Account live!
    await harness.db.removeWallet({ walletId: dev1.wallet.id });

    const itemsAfterFirstRemove = (await harness.db.getAllSyncItems())
      .syncItems;
    const qrItemsAfterFirst = itemsAfterFirstRemove.filter(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    );
    expect(qrItemsAfterFirst.filter((i) => i.isDeleted)).toHaveLength(1);
    expect(qrItemsAfterFirst.filter((i) => !i.isDeleted)).toHaveLength(1);

    const accountItemAfterFirst = itemsAfterFirstRemove.find(
      (i) => i.id === accountItemBefore.id,
    )!;
    expect(accountItemAfterFirst.isDeleted).toBe(false);
    expect(
      accountItemAfterFirst.pendingPublicAccountDeletionAt,
    ).toBeUndefined();
    expect(
      await harness.db.getAccountSafe({ accountId: acc2.id }),
    ).toBeDefined();

    // Removing the last sibling QR device 2 now emits both QrWallet and shared v3 Account tombstones!
    await harness.db.removeWallet({ walletId: dev2.wallet.id });
    const accountItemAfterSecond = await harness.db.getSyncItemSafe({
      id: accountItemBefore.id,
    });
    expect(accountItemAfterSecond?.isDeleted).toBe(true);
  });

  test('R1: rescanning QR device when deviceType changes updates payload in place under the same stable sync key', async () => {
    const harness = createHarness();

    // Pre-existing device has Pro model and synced QrWallet item under stable key qr:<rawDeviceId>:.
    const initial = await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-1001',
        deviceId: 'QR_MODEL_CHANGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const initialKeyInfo = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceType: EDeviceType.Pro,
      rawDeviceId: 'QR_MODEL_CHANGE_RAW',
      passphraseState: '',
    });
    const initialItem = await harness.db.getSyncItemSafe({
      id: initialKeyInfo.key,
    });
    expect(initialItem?.isDeleted).toBe(false);

    // Rescan same rawDeviceId reporting EDeviceType.Pro2.
    await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro2-1001',
        deviceId: 'QR_MODEL_CHANGE_RAW',
        deviceType: EDeviceType.Pro2,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP, SAMPLE_EVM_AIRGAP],
    });

    const pro2KeyInfo = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceType: EDeviceType.Pro2,
      rawDeviceId: 'QR_MODEL_CHANGE_RAW',
      passphraseState: '',
    });
    expect(pro2KeyInfo.key).toBe(initialKeyInfo.key);

    const updatedDevice = await harness.db.getDeviceSafe(
      initial.wallet.associatedDevice!,
    );
    expect(updatedDevice?.deviceType).toBe(EDeviceType.Pro2);

    // Only one live QrWallet sync item exists; no tombstone or retired key is emitted.
    const allQrItems = (await harness.db.getAllSyncItems()).syncItems.filter(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    );
    expect(allQrItems).toHaveLength(1);
    expect(allQrItems[0].id).toBe(initialKeyInfo.key);
    expect(allQrItems[0].isDeleted).toBe(false);
    expect(allQrItems[0].data).toBeTruthy();

    const decrypted = await cloudSyncItemBuilder.decryptSyncItem({
      item: cloneDeep(allQrItems[0]),
      syncCredential: TEST_SYNC_CREDENTIAL,
    });
    expect(decrypted.rawDataJson?.payload).toMatchObject({
      qrDevice: {
        deviceType: EDeviceType.Pro2,
        deviceId: 'QR_MODEL_CHANGE_RAW',
      },
    });
  });

  test('F10: concurrent createQrWallet and applyCloudSyncQrWalletItem serialize cleanly without creating duplicate QR wallets or devices', async () => {
    const sourceHarness = createHarness();
    const targetHarness = createHarness();

    await sourceHarness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-Race',
        deviceId: 'PRO_CONCURRENT_RACE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const remoteItem = (
      await sourceHarness.db.getAllSyncItems()
    ).syncItems.find((i) => i.dataType === EPrimeCloudSyncDataType.QrWallet)!;
    const delivered = await deliverRemoteItemToDb(targetHarness.db, remoteItem);
    const decrypted = await cloudSyncItemBuilder.decryptSyncItem({
      item: cloneDeep(delivered),
      syncCredential: TEST_SYNC_CREDENTIAL,
    });
    const payload = decrypted.rawDataJson?.payload as ICloudSyncPayloadQrWallet;

    // Fire local QR scan and cloud QrWallet restore concurrently on an empty target DB.
    await Promise.all([
      targetHarness.db.applyCloudSyncQrWalletItem({
        item: delivered,
        payload,
      }),
      targetHarness.db.createQrWallet({
        qrDevice: makeQrDeviceInput({
          name: 'OneKey Pro-Race',
          deviceId: 'PRO_CONCURRENT_RACE_RAW',
          deviceType: EDeviceType.Pro,
          xfp: 'd5b86988',
        }),
        fullXfp: FULL_XFP_STANDARD,
        airGapAccounts: [SAMPLE_BTC_AIRGAP, SAMPLE_EVM_AIRGAP],
      }),
    ]);

    const { devices } = await targetHarness.db.getAllDevices();
    const { wallets } = await targetHarness.db.getAllWallets();
    expect(
      devices.filter((d) => d.deviceId === 'PRO_CONCURRENT_RACE_RAW'),
    ).toHaveLength(1);
    expect(wallets.filter((w) => w.type === WALLET_TYPE_QR)).toHaveLength(1);
    expect(
      parseQrWalletAirGapAccountsRaw(wallets[0].airGapAccountsInfoRaw),
    ).toHaveLength(2);
  });

  test('F11: concurrent derived airGapAccounts merged locally during scene replay are re-uploaded so a 3rd device restores all xpubs', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();
    const deviceC = createHarness();

    // Initial QR wallet has only EVM on both A and B.
    const createdA = await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-3Way',
        deviceId: 'PRO_3WAY_CONVERGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const initQrA = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    const initDeliveredB = await deliverRemoteItemToDb(deviceB.db, initQrA);
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [initDeliveredB],
    });

    // Offline / concurrently: Device A derives BTC (T1), Device B derives SOL (T2 > T1).
    await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-3Way',
        deviceId: 'PRO_3WAY_CONVERGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP],
    });
    deviceB.db.currentClock = deviceA.db.currentClock + 1000;
    await deviceB.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-3Way',
        deviceId: 'PRO_3WAY_CONVERGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_SOL_AIRGAP],
    });

    const bUpdateItem = (await deviceB.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;

    // Device A receives B's newer update (which only has EVM + SOL, lacking BTC).
    const deliveredBOnA = await deliverRemoteItemToDb(deviceA.db, bUpdateItem);
    await deviceA.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredBOnA],
    });

    // Verify Device A queued a new pending-upload QrWallet item with dataTime > B's item containing BTC + EVM + SOL!
    const mergedSyncItemOnA = await deviceA.db.getSyncItemSafe({
      id: deliveredBOnA.id,
    });
    expect(mergedSyncItemOnA?.serverUploaded).toBe(false);
    expect(mergedSyncItemOnA?.localSceneUpdated).toBe(true);
    expect(mergedSyncItemOnA?.dataTime).toBeGreaterThan(
      deliveredBOnA.dataTime ?? 0,
    );

    // Device C restores from the cloud using Device A's re-uploaded item -> gets BTC xpub, EVM, and SOL!
    const deliveredMergedOnC = await deliverRemoteItemToDb(
      deviceC.db,
      mergedSyncItemOnA!,
    );
    await deviceC.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredMergedOnC],
    });
    const cWallet = (await deviceC.db.getAllWallets()).wallets[0];
    expect(cWallet).toBeDefined();
    expect(createdA.wallet.xfp).toBe(cWallet.xfp);
    const cAirGap = parseQrWalletAirGapAccountsRaw(
      cWallet.airGapAccountsInfoRaw,
    );
    expect(cAirGap.map((a) => a.chain).toSorted()).toEqual([
      'BTC',
      'ETH',
      'SOL',
    ]);
    expect(
      cAirGap.find((a) => a.path === "m/84'/0'/0'")?.extendedPublicKey,
    ).toBe(SAMPLE_BTC_AIRGAP.extendedPublicKey);
  });

  test('F12: backfillHardwareAccountSnapshots idempotently backfills pre-upgrade QR wallets, accounts, and indexed accounts without reviving tombstones', async () => {
    const harness = createHarness();
    const fixtures = await publicAccountAllChainFixtures();
    const evmFixture = fixtures.find((f) => f.impl === 'evm')!;

    // 1. Pre-populate a pre-upgrade QR wallet directly in DB stores (simulating upgrade with empty CloudSyncItem pool).
    const preUpgradeDeviceId = 'pre-upgrade-qr-dev';
    const preUpgradeWalletId = `qr-${preUpgradeDeviceId}`;
    harness.db.put<IDBDevice>(ELocalDBStoreNames.Device, {
      id: preUpgradeDeviceId,
      name: 'OneKey Pro Legacy',
      connectId: '',
      uuid: '',
      deviceId: 'PRO_PRE_UPGRADE_RAW',
      deviceType: EDeviceType.Pro,
      features: '',
      settingsRaw: '',
      createdAt: 10,
      updatedAt: 10,
    });
    harness.db.put<IDBWallet>(ELocalDBStoreNames.Wallet, {
      id: preUpgradeWalletId,
      name: 'Pre-Upgrade QR Vault',
      type: WALLET_TYPE_QR,
      backuped: true,
      associatedDevice: preUpgradeDeviceId,
      isTemp: false,
      isMocked: false,
      passphraseState: '',
      xfp: FULL_XFP_STANDARD,
      firstEvmAddress: evmFixture.account.address.toLowerCase(),
      accounts: [],
      nextIds: { accountHdIndex: 1 },
      walletNo: 1,
      airGapAccountsInfoRaw: JSON.stringify({
        accounts: [SAMPLE_EVM_AIRGAP],
      }),
    });
    const indexedId = `${preUpgradeWalletId}--0`;
    harness.db.put(ELocalDBStoreNames.IndexedAccount, {
      id: indexedId,
      walletId: preUpgradeWalletId,
      index: 0,
      idHash: 'legacy-hash-0',
      name: 'Legacy AirGap #1',
    });
    harness.db.put<IDBAccount>(ELocalDBStoreNames.Account, {
      ...evmFixture.account,
      id: accountUtils.buildHDAccountId({
        walletId: preUpgradeWalletId,
        path: evmFixture.account.path,
        isUtxo: false,
      }),
      indexedAccountId: indexedId,
    });

    // 2. Also create and delete a second QR wallet so a tombstone sits in CloudSyncItem.
    const deletedQr = await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'Deleted Pro',
        deviceId: 'PRO_ALREADY_TOMBSTONED_RAW',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_HIDDEN.split('--')[0],
      }),
      fullXfp: FULL_XFP_HIDDEN,
      airGapAccounts: [SAMPLE_BTC_AIRGAP],
    });
    await harness.db.removeWallet({ walletId: deletedQr.wallet.id });
    const tombKey = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceType: EDeviceType.Pro,
      rawDeviceId: 'PRO_ALREADY_TOMBSTONED_RAW',
      passphraseState: '',
    });
    expect(
      (await harness.db.getSyncItemSafe({ id: tombKey.key }))?.isDeleted,
    ).toBe(true);

    // Put deletedQr's wallet row back locally to verify backfill STILL respects the sticky tombstone!
    harness.db.put(ELocalDBStoreNames.Device, deletedQr.device!);
    harness.db.put(ELocalDBStoreNames.Wallet, deletedQr.wallet);

    // 3. Trigger backfill (simulating runFullCloudReconciliation / Sync now).
    await (
      harness.servicePrimeCloudSync as unknown as {
        backfillHardwareAccountSnapshots: (params: {
          syncCredential: ICloudSyncCredential;
          isCurrent: () => boolean;
          onlyMissingQrWallets?: boolean;
        }) => Promise<void>;
      }
    ).backfillHardwareAccountSnapshots({
      syncCredential: TEST_SYNC_CREDENTIAL,
      isCurrent: () => true,
      onlyMissingQrWallets: false,
    });

    const preUpgradeKey = cloudSyncItemBuilder.buildQrWalletSyncKey({
      deviceType: EDeviceType.Pro,
      rawDeviceId: 'PRO_PRE_UPGRADE_RAW',
      passphraseState: '',
    });
    const backfilledQr = await harness.db.getSyncItemSafe({
      id: preUpgradeKey.key,
    });
    expect(backfilledQr).toBeDefined();
    expect(backfilledQr?.isDeleted).toBe(false);
    expect(backfilledQr?.dataTime).toBe(PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME);

    const allPool = (await harness.db.getAllSyncItems()).syncItems;
    expect(
      allPool.some(
        (i) => i.dataType === EPrimeCloudSyncDataType.Account && !i.isDeleted,
      ),
    ).toBe(true);
    expect(
      allPool.some(
        (i) =>
          i.dataType === EPrimeCloudSyncDataType.IndexedAccount && !i.isDeleted,
      ),
    ).toBe(true);

    // Tombstoned QR wallet remains tombstoned!
    expect(
      (await harness.db.getSyncItemSafe({ id: tombKey.key }))?.isDeleted,
    ).toBe(true);
  });

  test('F13: legacy OneKey ID QR wallet deletion writes or defers v3 Account tombstones without prompting when keyless credential is absent', async () => {
    const harness = createHarness();
    const fixtures = await publicAccountAllChainFixtures();
    const evmFixture = fixtures.find((f) => f.impl === 'evm')!;

    const oneKeyIdCredential: ICloudSyncCredential = {
      primeAccountSalt: 'aa'.repeat(16),
      securityPasswordR1: 'bb'.repeat(32),
      masterPasswordUUID: 'onekey-id-uuid-f13',
      keylessCredential: undefined,
    };

    // Switch harness to simulate legacy OneKey ID mode where getLocalMutationSyncCredential() returns undefined.
    let unlockedInMemory = true;
    jest
      .spyOn(
        harness.backgroundApi.serviceKeylessCloudSync,
        'getLocalMutationSyncCredential',
      )
      .mockResolvedValue(undefined);
    jest
      .spyOn(harness.servicePrimeCloudSync, 'getSyncCredentialSafe')
      .mockImplementation(async () =>
        unlockedInMemory ? oneKeyIdCredential : undefined,
      );
    jest
      .spyOn(
        harness.servicePrimeCloudSync,
        'getLocalMutationOneKeyIdSyncCredential',
      )
      .mockImplementation(async () =>
        unlockedInMemory ? oneKeyIdCredential : undefined,
      );
    jest
      .spyOn(harness.servicePrimeCloudSync, 'getActiveOneKeyIdSyncPwdHash')
      .mockResolvedValue(oneKeyIdCredential.masterPasswordUUID);

    // Case 1: Unlocked in-memory OneKey ID credential -> immediately writes encrypted v3 Account & QrWallet tombstones.
    const qr1 = await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro OneKeyID-1',
        deviceId: 'PRO_ONEKEYID_UNLOCKED',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const acc1: IDBAccount = {
      ...evmFixture.account,
      id: accountUtils.buildHDAccountId({
        walletId: qr1.wallet.id,
        path: evmFixture.account.path,
        isUtxo: false,
      }),
      indexedAccountId: accountUtils.buildIndexedAccountId({
        walletId: qr1.wallet.id,
        index: evmFixture.account.pathIndex ?? 0,
      }),
    };
    await harness.db.addAccountsToWallet({
      walletId: qr1.wallet.id,
      accounts: [acc1],
    });
    const builtAccItem = await harness.accountManager.buildSyncItemByDBQuery({
      dbRecord: acc1,
      isDeleted: false,
      dataTime: undefined,
      syncCredential: oneKeyIdCredential,
    });
    expect(builtAccItem?.data).toBeTruthy();
    harness.db.put(ELocalDBStoreNames.CloudSyncItem, builtAccItem!);

    await harness.db.removeWallet({ walletId: qr1.wallet.id });
    const tombAcc1 = await harness.db.getSyncItemSafe({
      id: builtAccItem!.id,
    });
    expect(tombAcc1?.isDeleted).toBe(true);

    // Case 2: Locked OneKey ID credential (no in-memory password) -> defers deletion via pendingPublicAccountDeletionAt, then resolves on unlock!
    const qr2 = await harness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro OneKeyID-2',
        deviceId: 'PRO_ONEKEYID_LOCKED',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_HIDDEN.split('--')[0],
      }),
      fullXfp: FULL_XFP_HIDDEN,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const acc2: IDBAccount = {
      ...evmFixture.account,
      id: accountUtils.buildHDAccountId({
        walletId: qr2.wallet.id,
        path: evmFixture.account.path,
        isUtxo: false,
      }),
      indexedAccountId: accountUtils.buildIndexedAccountId({
        walletId: qr2.wallet.id,
        index: evmFixture.account.pathIndex ?? 0,
      }),
    };
    await harness.db.addAccountsToWallet({
      walletId: qr2.wallet.id,
      accounts: [acc2],
    });
    const builtAccItem2 = await harness.accountManager.buildSyncItemByDBQuery({
      dbRecord: acc2,
      isDeleted: false,
      dataTime: undefined,
      syncCredential: oneKeyIdCredential,
    });
    harness.db.put(ELocalDBStoreNames.CloudSyncItem, builtAccItem2!);

    unlockedInMemory = false;
    await harness.db.removeWallet({ walletId: qr2.wallet.id });

    const deferredAcc2 = await harness.db.getSyncItemSafe({
      id: builtAccItem2!.id,
    });
    expect(deferredAcc2?.pendingPublicAccountDeletionAt).toBeDefined();
    expect(deferredAcc2?.pendingPublicAccountDeletionHash).toBeTruthy();

    unlockedInMemory = true;
    await harness.servicePrimeCloudSync.fillingSyncItemsMissingDataFromRawData({
      skipUploadToServer: true,
    });
    const resolvedAcc2 = await harness.db.getSyncItemSafe({
      id: builtAccItem2!.id,
    });
    expect(resolvedAcc2?.isDeleted).toBe(true);
    expect(resolvedAcc2?.pendingPublicAccountDeletionAt).toBeUndefined();
  });

  test('F14: disabling software Keyless Cloud Sync passes isCurrent to qrWallet.syncToScene and aborts in-flight QR deletion replay', async () => {
    const sourceHarness = createHarness();
    const targetHarness = createHarness();

    // Create 2 QR wallets on source, sync both to target, then delete both on source.
    const w1 = await sourceHarness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro Cancel-1',
        deviceId: 'PRO_SOFT_CANCEL_1',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const w2 = await sourceHarness.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro Cancel-2',
        deviceId: 'PRO_SOFT_CANCEL_2',
        deviceType: EDeviceType.Pro,
        xfp: '9f1c2d3e',
      }),
      fullXfp: FULL_XFP_HIDDEN,
      airGapAccounts: [SAMPLE_BTC_AIRGAP],
    });

    for (const item of (
      await sourceHarness.db.getAllSyncItems()
    ).syncItems.filter(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )) {
      const delivered = await deliverRemoteItemToDb(targetHarness.db, item);
      await targetHarness.qrWalletManager.syncToScene({
        syncCredential: TEST_SYNC_CREDENTIAL,
        items: [delivered],
      });
    }
    expect((await targetHarness.db.getAllWallets()).wallets).toHaveLength(2);

    await sourceHarness.db.removeWallet({ walletId: w1.wallet.id });
    await sourceHarness.db.removeWallet({ walletId: w2.wallet.id });

    const tombstonesOnTarget: IDBCloudSyncItem[] = [];
    for (const item of (
      await sourceHarness.db.getAllSyncItems()
    ).syncItems.filter(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet && i.isDeleted,
    )) {
      tombstonesOnTarget.push(
        await deliverRemoteItemToDb(targetHarness.db, item),
      );
    }
    expect(tombstonesOnTarget).toHaveLength(2);

    // Software Keyless credential (source is undefined, NOT hardware).
    expect(TEST_SYNC_CREDENTIAL.keylessCredential?.source).toBeUndefined();

    // Simulate user turning OFF software Keyless Cloud Sync as soon as qrWallet.syncToScene starts inspecting items.
    let active = true;
    const origApply = targetHarness.db.applyCloudSyncQrWalletItem.bind(
      targetHarness.db,
    );
    jest
      .spyOn(targetHarness.db, 'applyCloudSyncQrWalletItem')
      .mockImplementationOnce(async (params) => {
        active = false;
        return origApply(params);
      });

    await expect(
      targetHarness.servicePrimeCloudSync._syncToSceneWithLocalSyncItems({
        syncCredential: TEST_SYNC_CREDENTIAL,
        items: tombstonesOnTarget,
        isCurrent: () => active,
      }),
    ).rejects.toThrow('Cloud sync was cancelled');

    // Neither local QR wallet was deleted because isCurrent propagated into software Keyless qrWallet.syncToScene!
    expect((await targetHarness.db.getAllWallets()).wallets).toHaveLength(2);
  });

  test('R2: merged QR cache re-upload aborts atomically without overwriting a concurrent local deletion tombstone', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    // 1. Device A creates a QR wallet with EVM only.
    await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-R2',
        deviceId: 'PRO_R2_RACE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const itemA = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;

    // 2. Device B already has the same QR wallet locally with BTC only (so applying A's item triggers a merge re-upload).
    const createdB = await deviceB.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-R2',
        deviceId: 'PRO_R2_RACE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_BTC_AIRGAP],
    });

    const deliveredAOnB = await deliverRemoteItemToDb(deviceB.db, itemA);

    // 3. Intercept commitMergedQrWalletSyncItem to simulate the user deleting the wallet right before the merged write commits.
    const originalCommit = deviceB.db.commitMergedQrWalletSyncItem.bind(
      deviceB.db,
    );
    let intercepted = false;
    jest
      .spyOn(deviceB.db, 'commitMergedQrWalletSyncItem')
      .mockImplementation(async (params) => {
        if (!intercepted) {
          intercepted = true;
          await deviceB.db.removeWallet({ walletId: createdB.wallet.id });
        }
        return originalCommit(params);
      });

    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredAOnB],
    });

    expect(intercepted).toBe(true);
    const finalSyncItemOnB = await deviceB.db.getSyncItemSafe({
      id: deliveredAOnB.id,
    });
    // User's deletion tombstone must remain intact and NOT be overwritten by the stale merged live item.
    expect(finalSyncItemOnB?.isDeleted).toBe(true);
    expect(
      await deviceB.db.getWalletSafe({ walletId: createdB.wallet.id }),
    ).toBeUndefined();
  });

  test('R4: concurrent syncToScene calls on the singleton QR manager isolate callbacks and localOnly context', async () => {
    const sourceA = createHarness();
    const sourceB = createHarness();
    const target = createHarness();

    await sourceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-R4-A',
        deviceId: 'PRO_R4_DEVICE_A',
        deviceType: EDeviceType.Pro,
        xfp: 'd5b86988',
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    await sourceB.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-R4-B',
        deviceId: 'PRO_R4_DEVICE_B',
        deviceType: EDeviceType.Pro,
        xfp: '11223344',
      }),
      fullXfp: FULL_XFP_HIDDEN,
      airGapAccounts: [SAMPLE_BTC_AIRGAP],
    });

    const itemA = (await sourceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    const itemB = (await sourceB.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;

    const deliveredA = await deliverRemoteItemToDb(target.db, itemA);
    const deliveredB = await deliverRemoteItemToDb(target.db, itemB);

    let materializedCall1 = 0;
    let changedCall1 = 0;
    let materializedCall2 = 0;
    let changedCall2 = 0;

    await Promise.all([
      target.qrWalletManager.syncToScene({
        syncCredential: TEST_SYNC_CREDENTIAL,
        items: [deliveredA],
        localOnly: true,
        onQrWalletsMaterialized: () => {
          materializedCall1 += 1;
        },
        onQrWalletsChanged: () => {
          changedCall1 += 1;
        },
      }),
      target.qrWalletManager.syncToScene({
        syncCredential: TEST_SYNC_CREDENTIAL,
        items: [deliveredB],
        localOnly: false,
        onQrWalletsMaterialized: () => {
          materializedCall2 += 1;
        },
        onQrWalletsChanged: () => {
          changedCall2 += 1;
        },
      }),
    ]);

    expect(materializedCall1).toBe(1);
    expect(changedCall1).toBe(1);
    expect(materializedCall2).toBe(1);
    expect(changedCall2).toBe(1);
    expect((await target.db.getAllWallets()).wallets).toHaveLength(2);
  });

  test('N2: peers deriving QR accounts in opposite orders converge in one round without ping-pong re-uploads', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    // Canonical order check for mergeQrWalletAirGapAccounts regardless of input order.
    expect(
      mergeQrWalletAirGapAccounts(
        [SAMPLE_EVM_AIRGAP, SAMPLE_BTC_AIRGAP],
        [SAMPLE_SOL_AIRGAP],
      ),
    ).toEqual(
      mergeQrWalletAirGapAccounts(
        [SAMPLE_SOL_AIRGAP, SAMPLE_BTC_AIRGAP],
        [SAMPLE_EVM_AIRGAP],
      ),
    );

    // Device A has [EVM, BTC], Device B independently has [SOL, BTC, EVM] in reversed order with newer timestamp.
    await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-Converge',
        deviceId: 'PRO_CONVERGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP, SAMPLE_BTC_AIRGAP],
    });
    deviceB.db.currentClock = deviceA.db.currentClock + 1000;
    await deviceB.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-Converge',
        deviceId: 'PRO_CONVERGE_RAW',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_SOL_AIRGAP, SAMPLE_BTC_AIRGAP, SAMPLE_EVM_AIRGAP],
    });

    const itemB = (await deviceB.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;
    // Device A applies Device B's superset -> A has no extra entries, must NOT enqueue a re-upload.
    const deliveredBToA = await deliverRemoteItemToDb(deviceA.db, itemB);
    await deviceA.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredBToA],
    });
    const afterOnA = await deviceA.db.getSyncItemSafe({ id: itemB.id });
    expect(afterOnA?.serverUploaded).toBe(true);
    expect(afterOnA?.dataTime).toBe(itemB.dataTime);

    // Replaying the same item back on Device B also converges with zero re-uploads.
    const deliveredAToB = await deliverRemoteItemToDb(deviceB.db, afterOnA!);
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredAToB],
    });
    const afterOnB = await deviceB.db.getSyncItemSafe({ id: itemB.id });
    expect(afterOnB?.serverUploaded).toBe(true);
    expect(afterOnB?.dataTime).toBe(itemB.dataTime);
  });

  test('N3: newly materialized QR wallet inherits already-acknowledged IndexedAccount cloud name for index 0', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-NameSync',
        deviceId: 'PRO_NAME_SYNC_RAW',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const qrWalletA = (await deviceA.db.getAllWallets()).wallets.find(
      (w) => w.type === WALLET_TYPE_QR && !w.isMocked,
    )!;
    const qrWalletItem = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;

    // Simulate Device B already having acknowledged the same-xfp IndexedAccount
    // index 0 name (for example from a prior hardware/software wallet sync).
    const indexedItem = await deviceA.indexedAccountManager.buildSyncItem({
      target: {
        targetId: accountUtils.buildIndexedAccountId({
          walletId: qrWalletA.id,
          index: 0,
        }),
        dataType: EPrimeCloudSyncDataType.IndexedAccount,
        wallet: { ...qrWalletA, avatarInfo: qrWalletA.avatarInfo },
        indexedAccount: {
          id: accountUtils.buildIndexedAccountId({
            walletId: qrWalletA.id,
            index: 0,
          }),
          walletId: qrWalletA.id,
          index: 0,
          idHash: '',
          name: 'Cloud Vault #1',
        },
      },
      syncCredential: TEST_SYNC_CREDENTIAL,
      dataTime: deviceA.db.currentClock + 500,
    });
    expect(indexedItem).toBeDefined();
    const acknowledgedIndexedOnB = await deliverRemoteItemToDb(
      deviceB.db,
      indexedItem!,
    );
    acknowledgedIndexedOnB.localSceneUpdated = true;
    deviceB.db.put(ELocalDBStoreNames.CloudSyncItem, acknowledgedIndexedOnB);

    const deliveredQrOnB = await deliverRemoteItemToDb(
      deviceB.db,
      qrWalletItem,
    );
    await deviceB.servicePrimeCloudSync._syncToSceneWithLocalSyncItems({
      items: [deliveredQrOnB],
      syncCredential: TEST_SYNC_CREDENTIAL,
    });

    const qrWalletB = (await deviceB.db.getAllWallets()).wallets.find(
      (w) => w.type === WALLET_TYPE_QR && !w.isMocked,
    );
    expect(qrWalletB).toBeDefined();
    const firstIndexedB = await deviceB.db.getIndexedAccountSafe({
      id: accountUtils.buildIndexedAccountId({
        walletId: qrWalletB!.id,
        index: 0,
      }),
    });
    expect(firstIndexedB?.name).toBe('Cloud Vault #1');
  });

  test('N4: remote standard QR wallet deletion cleans up an orphaned mocked shell when no hidden QR wallets remain', async () => {
    const deviceA = createHarness();
    const deviceB = createHarness();

    await deviceA.db.createQrWallet({
      qrDevice: makeQrDeviceInput({
        name: 'OneKey Pro-MockCleanup',
        deviceId: 'PRO_MOCK_CLEANUP_RAW',
        deviceType: EDeviceType.Pro,
        xfp: FULL_XFP_STANDARD.split('--')[0],
      }),
      fullXfp: FULL_XFP_STANDARD,
      airGapAccounts: [SAMPLE_EVM_AIRGAP],
    });
    const qrWalletA = (await deviceA.db.getAllWallets()).wallets.find(
      (w) => w.type === WALLET_TYPE_QR && !w.isMocked,
    )!;
    const createItem = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet,
    )!;

    // Sync standard QR wallet onto Device B, then leave an orphaned mocked shell on B.
    const deliveredCreateOnB = await deliverRemoteItemToDb(
      deviceB.db,
      createItem,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredCreateOnB],
    });
    const qrWalletB = (await deviceB.db.getAllWallets()).wallets.find(
      (w) => w.type === WALLET_TYPE_QR && !w.isMocked,
    )!;
    await deviceB.db.removeWallet({
      walletId: qrWalletB.id,
      isRemoveToMocked: true,
    });
    const mockedShellBefore = await deviceB.db.getWalletSafe({
      walletId: qrWalletB.id,
    });
    expect(mockedShellBefore?.isMocked).toBe(true);

    // Device A removes the QR device completely and produces a newer tombstone.
    deviceA.db.currentClock =
      Math.max(deviceA.db.currentClock, deviceB.db.currentClock) + 1000;
    await deviceA.db.removeWallet({ walletId: qrWalletA.id });
    const deleteItem = (await deviceA.db.getAllSyncItems()).syncItems.find(
      (i) => i.dataType === EPrimeCloudSyncDataType.QrWallet && i.isDeleted,
    )!;
    expect(deleteItem).toBeDefined();

    const deliveredDeleteOnB = await deliverRemoteItemToDb(
      deviceB.db,
      deleteItem,
    );
    await deviceB.qrWalletManager.syncToScene({
      syncCredential: TEST_SYNC_CREDENTIAL,
      items: [deliveredDeleteOnB],
    });

    const remainingQrWalletsOnB = (
      await deviceB.db.getAllWallets()
    ).wallets.filter((w) => w.type === WALLET_TYPE_QR);
    expect(remainingQrWalletsOnB).toHaveLength(0);
    const remainingDevicesOnB = (
      await deviceB.db.getAllDevices()
    ).devices.filter((d) => d.deviceId === 'PRO_MOCK_CLEANUP_RAW');
    expect(remainingDevicesOnB).toHaveLength(0);
  });
});
