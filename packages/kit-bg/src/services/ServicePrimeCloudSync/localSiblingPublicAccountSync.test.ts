import { EDeviceType } from '@onekeyfe/hd-shared';
import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { DEV_UNKNOWN_AVATAR_DEVICE_ID } from '@onekeyhq/shared/src/consts/dbConsts';
import { EPrimeCloudSyncDataType } from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import type { ICloudSyncCredential } from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';

import { EDBAccountType } from '../../dbs/local/consts';
import { LocalDbIndexed } from '../../dbs/local/indexed/LocalDbIndexed';
import localDb from '../../dbs/local/localDb';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import { vaultFactory } from '../../vaults/factory';
import ServiceAccount from '../ServiceAccount/ServiceAccount';

import { CloudSyncFlowManagerAccount } from './CloudSyncFlowManager/CloudSyncFlowManagerAccount';
import { CloudSyncFlowManagerIndexedAccount } from './CloudSyncFlowManager/CloudSyncFlowManagerIndexedAccount';
import { syncCreatedPublicAccountsToLocalSiblings } from './localSiblingPublicAccountSync';
import { withPublicAccountCreationContext } from './publicAccountCreationContext';
import { PUBLIC_ACCOUNT_TEST_XFP } from './publicAccountSnapshot.test-utils';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';
import type { IDBAccount, IDBDevice, IDBWallet } from '../../dbs/local/types';
import type { VaultBase } from '../../vaults/base/VaultBase';

jest.mock('../../vaults/factory', () => ({
  vaultFactory: { getWalletOnlyVault: jest.fn() },
}));

const OTHER_XFP =
  '99887766--xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8';
const EVM_TEMPLATE = "m/44'/60'/0'/0/$$INDEX$$";

const syncCredential: ICloudSyncCredential = {
  masterPasswordUUID: '',
  primeAccountSalt: '',
  securityPasswordR1: '',
  keylessCredential: {
    keylessWalletId: 'sibling-replay-test-space',
    pwdHash: 'sibling-replay-test-pwd-hash',
    signingPrivateKey: '11'.repeat(32),
    signingPublicKey: '02'.repeat(33),
    encryptionKey: '22'.repeat(32),
  },
};

function makeDevice({
  id,
  deviceId = id,
  vendor = EHardwareVendor.onekey,
  deviceType = EDeviceType.Pro,
}: {
  id: string;
  deviceId?: string;
  vendor?: EHardwareVendor;
  deviceType?: EDeviceType;
}): IDBDevice {
  return {
    id,
    name: `Device ${id}`,
    connectId: `connect-${id}`,
    uuid: `uuid-${id}`,
    deviceId,
    deviceType,
    features: '{}',
    settingsRaw: JSON.stringify({ vendor }),
    createdAt: 0,
    updatedAt: 0,
  };
}

function makeWallet({
  id,
  type,
  xfp = PUBLIC_ACCOUNT_TEST_XFP,
  associatedDevice,
  passphraseState,
  walletNo = 1,
}: {
  id: string;
  type: IDBWallet['type'];
  xfp?: string;
  associatedDevice?: string;
  passphraseState?: string;
  walletNo?: number;
}): IDBWallet {
  return {
    id,
    name: `Wallet ${id}`,
    type,
    xfp,
    associatedDevice,
    passphraseState,
    accounts: [],
    nextIds: {},
    walletNo,
    backuped: true,
  };
}

function buildEvmAccount({
  walletId,
  pathIndex = 0,
  address = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf',
  pub = '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
  name = `EVM #${pathIndex + 1}`,
}: {
  walletId: string;
  pathIndex?: number;
  address?: string;
  pub?: string;
  name?: string;
}): IDBAccount {
  const path = accountUtils.buildPathFromTemplate({
    template: EVM_TEMPLATE,
    index: pathIndex,
  });
  return {
    id: accountUtils.buildHDAccountId({
      walletId,
      path,
      isUtxo: false,
    }),
    name,
    type: EDBAccountType.SIMPLE,
    path,
    pathIndex,
    template: EVM_TEMPLATE,
    coinType: '60',
    impl: 'evm',
    createAtNetwork: 'evm--1',
    indexedAccountId: accountUtils.buildIndexedAccountId({
      walletId,
      index: pathIndex,
    }),
    pub,
    address,
  };
}

function setupEvmVaultMock() {
  jest.mocked(vaultFactory.getWalletOnlyVault).mockResolvedValue({
    getVaultSettings: jest.fn(async () => ({
      impl: 'evm',
      qrAccountEnabled: true,
      accountDeriveInfo: {
        default: {
          template: EVM_TEMPLATE,
          coinType: '60',
        },
      },
    })),
    getCoreApiNetworkInfo: jest.fn(async () => ({
      networkId: 'evm--1',
      networkImpl: 'evm',
      networkChainCode: 'eth',
      chainId: '1',
      curve: 'secp256k1',
    })),
    validateAddress: jest.fn(async (addr: string) => ({
      isValid: true,
      normalizedAddress: addr.toLowerCase(),
      displayAddress: addr,
    })),
  } as unknown as VaultBase);
}

async function createHarness({
  wallets,
  devices,
}: {
  wallets: IDBWallet[];
  devices: IDBDevice[];
}) {
  const db = new LocalDbIndexed();
  const importLock = jest.fn(
    async <T>(operation: () => Promise<T>): Promise<T> => operation(),
  );
  const syncManagers: {
    account?: CloudSyncFlowManagerAccount;
    indexedAccount?: CloudSyncFlowManagerIndexedAccount;
  } = {};

  const backgroundApi = {
    localDb: db,
    serviceKeylessCloudSync: {
      hydrateKeylessSyncCredentialFromStorageIfNeeded: jest.fn(
        async () => undefined,
      ),
      getLocalMutationSyncCredential: jest.fn(async () => syncCredential),
      getCloudAccountImportGeneration: jest.fn(() => 1),
      runWithCloudSyncKeyLock: async <T>(fn: () => Promise<T>) => fn(),
      runWithCloudAccountImportLock: importLock,
    },
    servicePrimeCloudSync: {
      syncManagers,
      isCloudSyncIsAvailable: jest.fn(async () => true),
      getSyncCredentialSafe: jest.fn(async () => syncCredential),
      getCloudSyncDataTime: jest.fn(async () => 5000),
      getPublicAccountSnapshotImportGeneration: jest.fn(() => 1),
      startServerSyncFlowForItems: jest.fn(async () => undefined),
      startServerSyncFlowSilently: jest.fn(async () => undefined),
      apiUploadItems: jest.fn(async () => undefined),
    },
  } as unknown as IBackgroundApi;

  syncManagers.account = new CloudSyncFlowManagerAccount({ backgroundApi });
  syncManagers.indexedAccount = new CloudSyncFlowManagerIndexedAccount({
    backgroundApi,
  });
  db.setBackgroundApi(backgroundApi);
  jest.replaceProperty(
    appGlobals,
    '$backgroundApiProxy',
    backgroundApi as unknown as typeof appGlobals.$backgroundApiProxy,
  );

  await db.withTransaction(
    EIndexedDBBucketNames.account,
    async (tx) => {
      if (devices.length) {
        await db.txAddRecords({
          tx,
          name: ELocalDBStoreNames.Device,
          records: devices,
        });
      }
      if (wallets.length) {
        await db.txAddRecords({
          tx,
          name: ELocalDBStoreNames.Wallet,
          records: wallets,
        });
      }
    },
    { skipCloudCredentialWarmup: true },
  );

  const getAllAccounts = async () =>
    db.withTransaction(
      EIndexedDBBucketNames.account,
      async (tx) => {
        const { records } = await db.txGetAllRecords({
          tx,
          name: ELocalDBStoreNames.Account,
        });
        return records;
      },
      { readOnly: true, skipCloudCredentialWarmup: true },
    );

  const getAllIndexedAccounts = async () =>
    db.withTransaction(
      EIndexedDBBucketNames.account,
      async (tx) => {
        const { records } = await db.txGetAllRecords({
          tx,
          name: ELocalDBStoreNames.IndexedAccount,
        });
        return records;
      },
      { readOnly: true, skipCloudCredentialWarmup: true },
    );

  return {
    db,
    backgroundApi,
    importLock,
    getAllAccounts,
    getAllIndexedAccounts,
  };
}

describe('syncCreatedPublicAccountsToLocalSiblings', () => {
  const backgroundBeforeTests = globalThis.$onekeyIsInBackground;

  beforeEach(() => {
    globalThis.$onekeyIsInBackground = true;
    globalThis.indexedDB = new IDBFactory();
    jest.clearAllMocks();
    setupEvmVaultMock();
  });

  afterEach(() => {
    globalThis.$onekeyIsInBackground = backgroundBeforeTests;
    jest.restoreAllMocks();
  });

  it('replays newly created hardware accounts to same-seed sibling devices via importPublicAccountSnapshots', async () => {
    const devA = makeDevice({ id: 'dev-a' });
    const devB = makeDevice({ id: 'dev-b' });
    const walletA = makeWallet({
      id: 'hw-a',
      type: 'hw',
      associatedDevice: devA.id,
      walletNo: 1,
    });
    const walletB = makeWallet({
      id: 'hw-b',
      type: 'hw',
      associatedDevice: devB.id,
      walletNo: 2,
    });
    const {
      db,
      backgroundApi,
      importLock,
      getAllAccounts,
      getAllIndexedAccounts,
    } = await createHarness({
      devices: [devA, devB],
      wallets: [walletA, walletB],
    });

    const emitSpy = jest.spyOn(appEventBus, 'emit');
    const evm0 = buildEvmAccount({
      walletId: walletA.id,
      pathIndex: 0,
      name: 'Account #1',
    });
    const evm1 = buildEvmAccount({
      walletId: walletA.id,
      pathIndex: 1,
      address: '0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF',
      pub: '02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5',
      name: 'Account #2',
    });

    await db.addAccountsToWallet({
      walletId: walletA.id,
      accounts: [evm0, evm1],
    });
    await syncCreatedPublicAccountsToLocalSiblings({
      backgroundApi,
      walletId: walletA.id,
      accounts: [evm0, evm1],
    });

    expect(importLock).toHaveBeenCalledTimes(1);

    const allAccounts = await getAllAccounts();
    const walletBAccounts = allAccounts.filter((item) =>
      item.id.startsWith(`${walletB.id}--`),
    );
    expect(walletBAccounts).toHaveLength(2);
    expect(walletBAccounts.map((item) => item.address).toSorted()).toEqual(
      [evm0.address, evm1.address].toSorted(),
    );

    const allIndexed = await getAllIndexedAccounts();
    expect(
      allIndexed.filter((item) => item.walletId === walletB.id),
    ).toHaveLength(2);

    const refreshedWalletB = await db.getWallet({ walletId: walletB.id });
    expect(refreshedWalletB.firstEvmAddress).toBe(evm0.address.toLowerCase());
    expect(refreshedWalletB.nextIds.accountHdIndex).toBe(2);

    const { syncItems } = await db.getAllSyncItems();
    const accountSyncItems = syncItems.filter(
      (item) => item.dataType === EPrimeCloudSyncDataType.Account,
    );
    expect(accountSyncItems).toHaveLength(1);
    expect(accountSyncItems[0].rawKey).toContain('wallet-accounts-v4 >>');

    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.AccountUpdate,
      undefined,
    );
  });

  it('fast-exits without acquiring locks or instantiating vaults when there is no matching sibling wallet', async () => {
    const devA = makeDevice({ id: 'dev-single' });
    const devHidden = makeDevice({ id: 'dev-hidden' });
    const devOther = makeDevice({ id: 'dev-other' });
    const walletA = makeWallet({
      id: 'hw-single',
      type: 'hw',
      associatedDevice: devA.id,
      walletNo: 1,
    });
    const walletHidden = makeWallet({
      id: 'hw-hidden',
      type: 'hw',
      associatedDevice: devHidden.id,
      passphraseState: 'hidden-pass',
      walletNo: 2,
    });
    const walletOtherXfp = makeWallet({
      id: 'hw-other',
      type: 'hw',
      xfp: OTHER_XFP,
      associatedDevice: devOther.id,
      walletNo: 3,
    });
    const walletHd = makeWallet({
      id: 'hd-1',
      type: 'hd',
      walletNo: 4,
    });

    const { db, backgroundApi, importLock, getAllAccounts } =
      await createHarness({
        devices: [devA, devHidden, devOther],
        wallets: [walletA, walletHidden, walletOtherXfp, walletHd],
      });

    const evm0 = buildEvmAccount({ walletId: walletA.id, pathIndex: 0 });
    await db.addAccountsToWallet({
      walletId: walletA.id,
      accounts: [evm0],
    });
    await syncCreatedPublicAccountsToLocalSiblings({
      backgroundApi,
      walletId: walletA.id,
      accounts: [evm0],
    });

    expect(importLock).not.toHaveBeenCalled();
    expect(vaultFactory.getWalletOnlyVault).not.toHaveBeenCalled();
    expect((await getAllAccounts()).map((item) => item.id)).toEqual([evm0.id]);
  });

  it('syncs matching QR sibling devices while excluding QA fixture and third-party devices', async () => {
    const devQrA = makeDevice({ id: 'dev-qr-a', deviceId: 'QR_A' });
    const devQrB = makeDevice({ id: 'dev-qr-b', deviceId: 'QR_B' });
    const devQrQa = makeDevice({
      id: 'dev-qr-qa',
      deviceId: DEV_UNKNOWN_AVATAR_DEVICE_ID,
    });
    const devHwA = makeDevice({ id: 'dev-hw-ok' });
    const devHwLedger = makeDevice({
      id: 'dev-hw-ledger',
      vendor: EHardwareVendor.ledger,
    });

    const qrA = makeWallet({
      id: 'qr-a',
      type: 'qr',
      associatedDevice: devQrA.id,
      walletNo: 1,
    });
    const qrB = makeWallet({
      id: 'qr-b',
      type: 'qr',
      associatedDevice: devQrB.id,
      walletNo: 2,
    });
    const qrQa = makeWallet({
      id: 'qr-qa',
      type: 'qr',
      associatedDevice: devQrQa.id,
      walletNo: 3,
    });
    const hwOk = makeWallet({
      id: 'hw-ok',
      type: 'hw',
      associatedDevice: devHwA.id,
      walletNo: 4,
    });
    const hwLedger = makeWallet({
      id: 'hw-ledger',
      type: 'hw',
      associatedDevice: devHwLedger.id,
      walletNo: 5,
    });

    const { db, backgroundApi, getAllAccounts } = await createHarness({
      devices: [devQrA, devQrB, devQrQa, devHwA, devHwLedger],
      wallets: [qrA, qrB, qrQa, hwOk, hwLedger],
    });

    const qrAcc = buildEvmAccount({ walletId: qrA.id, pathIndex: 0 });
    await db.addAccountsToWallet({ walletId: qrA.id, accounts: [qrAcc] });
    await syncCreatedPublicAccountsToLocalSiblings({
      backgroundApi,
      walletId: qrA.id,
      accounts: [qrAcc],
    });

    const hwAcc = buildEvmAccount({ walletId: hwOk.id, pathIndex: 0 });
    await db.addAccountsToWallet({ walletId: hwOk.id, accounts: [hwAcc] });
    await syncCreatedPublicAccountsToLocalSiblings({
      backgroundApi,
      walletId: hwOk.id,
      accounts: [hwAcc],
    });

    const allAccounts = await getAllAccounts();
    expect(
      allAccounts.filter((item) => item.id.startsWith(`${qrB.id}--`)),
    ).toHaveLength(1);
    expect(
      allAccounts.filter((item) => item.id.startsWith(`${qrQa.id}--`)),
    ).toHaveLength(0);
    expect(
      allAccounts.filter((item) => item.id.startsWith(`${hwLedger.id}--`)),
    ).toHaveLength(0);
  });

  it('never throws or disrupts callers even if sibling replay fails internally', async () => {
    const devA = makeDevice({ id: 'dev-err-a' });
    const devB = makeDevice({ id: 'dev-err-b' });
    const walletA = makeWallet({
      id: 'hw-err-a',
      type: 'hw',
      associatedDevice: devA.id,
      walletNo: 1,
    });
    const walletB = makeWallet({
      id: 'hw-err-b',
      type: 'hw',
      associatedDevice: devB.id,
      walletNo: 2,
    });
    const { db, backgroundApi } = await createHarness({
      devices: [devA, devB],
      wallets: [walletA, walletB],
    });

    jest
      .mocked(vaultFactory.getWalletOnlyVault)
      .mockRejectedValueOnce(new OneKeyLocalError('Synthetic vault error'));
    const evm0 = buildEvmAccount({ walletId: walletA.id, pathIndex: 0 });
    await db.addAccountsToWallet({ walletId: walletA.id, accounts: [evm0] });

    await expect(
      syncCreatedPublicAccountsToLocalSiblings({
        backgroundApi,
        walletId: walletA.id,
        accounts: [evm0],
      }),
    ).resolves.toBeUndefined();

    jest
      .spyOn(db, 'getAllWallets')
      .mockRejectedValueOnce(new OneKeyLocalError('Synthetic DB error'));

    await expect(
      syncCreatedPublicAccountsToLocalSiblings({
        backgroundApi,
        walletId: walletA.id,
        accounts: [evm0],
      }),
    ).resolves.toBeUndefined();
  });

  it('end-to-end: ServiceAccount.addBatchCreatedHdOrHwAccount triggers LocalDbIndexed -> syncCreatedPublicAccountsToLocalSiblings -> importPublicAccountSnapshots', async () => {
    const devA = makeDevice({ id: 'dev-e2e-a' });
    const devB = makeDevice({ id: 'dev-e2e-b' });
    const walletA = makeWallet({
      id: 'hw-e2e-a',
      type: 'hw',
      associatedDevice: devA.id,
      walletNo: 1,
    });
    const walletB = makeWallet({
      id: 'hw-e2e-b',
      type: 'hw',
      associatedDevice: devB.id,
      walletNo: 2,
    });
    const {
      db,
      backgroundApi,
      importLock,
      getAllAccounts,
      getAllIndexedAccounts,
    } = await createHarness({
      devices: [devA, devB],
      wallets: [walletA, walletB],
    });

    jest
      .spyOn(localDb, 'addAccountsToWallet')
      .mockImplementation((...args) => db.addAccountsToWallet(...args));

    const serviceAccount = Object.create(
      ServiceAccount.prototype,
    ) as ServiceAccount;
    serviceAccount.backgroundApi = backgroundApi;

    const emitSpy = jest.spyOn(appEventBus, 'emit');
    const evm1 = buildEvmAccount({
      walletId: walletA.id,
      pathIndex: 1,
      address: '0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF',
      pub: '02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5',
      name: 'Account #2',
    });

    await withPublicAccountCreationContext((publicAccountCreationContext) =>
      serviceAccount.addBatchCreatedHdOrHwAccount({
        walletId: walletA.id,
        networkId: 'evm--1',
        account: {
          ...evm1,
          displayAddress: evm1.address,
          existsInDb: false,
          addressDetail: {
            isValid: true,
            allowEmptyAddress: false,
            networkId: 'evm--1',
            address: evm1.address,
            normalizedAddress: evm1.address.toLowerCase(),
            displayAddress: evm1.address,
            baseAddress: evm1.address,
          },
        },
        publicAccountCreationContext,
      }),
    );

    expect(importLock).toHaveBeenCalledTimes(1);

    const allAccounts = await getAllAccounts();
    const walletBAccounts = allAccounts.filter((item) =>
      item.id.startsWith(`${walletB.id}--`),
    );
    expect(walletBAccounts).toHaveLength(1);
    expect(walletBAccounts[0].address).toBe(evm1.address);
    expect(walletBAccounts[0].indexedAccountId).toBe(
      accountUtils.buildIndexedAccountId({ walletId: walletB.id, index: 1 }),
    );

    const walletBIndexes = (await getAllIndexedAccounts()).filter(
      (item) => item.walletId === walletB.id,
    );
    expect(walletBIndexes).toHaveLength(1);
    expect(walletBIndexes[0].index).toBe(1);

    const refreshedWalletB = await db.getWallet({ walletId: walletB.id });
    expect(refreshedWalletB.nextIds.accountHdIndex).toBe(2);

    expect(emitSpy).toHaveBeenCalledWith(
      EAppEventBusNames.AccountUpdate,
      undefined,
    );
  });

  it('syncs creation and indexed-account removal via ServiceAccount even when cloud sync is disabled and credentials/network fail', async () => {
    const devA = makeDevice({ id: 'dev-offline-a' });
    const devB = makeDevice({ id: 'dev-offline-b' });
    const walletA = makeWallet({
      id: 'hw-offline-a',
      type: 'hw',
      associatedDevice: devA.id,
      walletNo: 1,
    });
    const walletB = makeWallet({
      id: 'hw-offline-b',
      type: 'hw',
      associatedDevice: devB.id,
      walletNo: 2,
    });
    const { db, backgroundApi, getAllAccounts, getAllIndexedAccounts } =
      await createHarness({
        devices: [devA, devB],
        wallets: [walletA, walletB],
      });

    // Simulate cloud sync disabled + broken credentials/network
    backgroundApi.servicePrimeCloudSync.isCloudSyncIsAvailable = jest.fn(
      async () => false,
    );
    backgroundApi.servicePrimeCloudSync.getSyncCredentialSafe = jest.fn(
      async () => undefined,
    );
    backgroundApi.serviceKeylessCloudSync.getLocalMutationSyncCredential =
      jest.fn(async () => {
        throw new OneKeyLocalError('Cloud credential/network unavailable');
      });
    backgroundApi.serviceKeylessCloudSync.captureLocalAccountDeleteScope =
      () => ({
        isCurrent: () => true,
        release: jest.fn(),
      });
    backgroundApi.serviceDApp = {
      removeDappConnectionAfterAccountRemove: jest.fn(async () => undefined),
    } as unknown as IBackgroundApi['serviceDApp'];
    backgroundApi.serviceDBBackup = {
      removeBackupImportedAccount: jest.fn(async () => undefined),
    } as unknown as IBackgroundApi['serviceDBBackup'];

    jest
      .spyOn(localDb, 'addAccountsToWallet')
      .mockImplementation((...args) => db.addAccountsToWallet(...args));
    jest
      .spyOn(localDb, 'removeAccount')
      .mockImplementation((...args) => db.removeAccount(...args));
    jest
      .spyOn(localDb, 'removeIndexedAccount')
      .mockImplementation((...args) => db.removeIndexedAccount(...args));

    const serviceAccount = Object.create(
      ServiceAccount.prototype,
    ) as ServiceAccount;
    serviceAccount.backgroundApi = backgroundApi;
    serviceAccount.cleanupOrphanedHyperLiquidAgentCredentials = jest.fn(
      async () => undefined,
    );

    const evm1 = buildEvmAccount({
      walletId: walletA.id,
      pathIndex: 1,
      address: '0x2B5AD5c4795c026514f8317c7a215E218DcCD6cF',
      pub: '02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5',
      name: 'Account #2',
    });

    await withPublicAccountCreationContext((publicAccountCreationContext) =>
      serviceAccount.addBatchCreatedHdOrHwAccount({
        walletId: walletA.id,
        networkId: 'evm--1',
        account: {
          ...evm1,
          displayAddress: evm1.address,
          existsInDb: false,
          addressDetail: {
            isValid: true,
            allowEmptyAddress: false,
            networkId: 'evm--1',
            address: evm1.address,
            normalizedAddress: evm1.address.toLowerCase(),
            displayAddress: evm1.address,
            baseAddress: evm1.address,
          },
        },
        publicAccountCreationContext,
      }),
    );

    // Sibling wallet B receives Account #2 even with cloud sync disabled & broken
    expect(
      (await getAllAccounts()).filter((item) =>
        item.id.startsWith(`${walletB.id}--`),
      ),
    ).toHaveLength(1);
    expect(
      (await getAllIndexedAccounts()).filter(
        (item) => item.walletId === walletB.id,
      ),
    ).toHaveLength(1);

    const indexedA1 = (await getAllIndexedAccounts()).find(
      (item) => item.walletId === walletA.id && item.index === 1,
    );
    expect(indexedA1).toBeDefined();

    // Seed a Bitcoin UTXO account with claimed addresses on sibling wallet B under index 1
    const siblingBtcAccount: IDBAccount = {
      id: `${walletB.id}--m/84'/0'/1'`,
      name: 'Account #2',
      type: EDBAccountType.UTXO,
      path: "m/84'/0'/1'",
      pathIndex: 1,
      template: "m/84'/0'/$$INDEX$$'",
      coinType: '0',
      impl: 'btc',
      createAtNetwork: 'btc--0',
      indexedAccountId: accountUtils.buildIndexedAccountId({
        walletId: walletB.id,
        index: 1,
      }),
      address: 'bc1qclaimed000000000000000000000000000000000',
      addresses: {
        '0/0': 'bc1qclaimed000000000000000000000000000000000',
        '0/1': 'bc1qclaimed111111111111111111111111111111111',
      },
      findAddresses: {
        '0/100': 'bc1qclaimed100000000000000000000000000000000',
      },
      xpub: 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs',
      relPath: '0/0',
    };
    await db.withTransaction(
      EIndexedDBBucketNames.account,
      (tx) =>
        db.txAddRecords({
          tx,
          name: ELocalDBStoreNames.Account,
          records: [siblingBtcAccount],
        }),
      { skipCloudCredentialWarmup: true },
    );

    const spaceFreeingSpy = jest.spyOn(db, 'withSpaceFreeingTransaction');

    await serviceAccount.removeAccount({ indexedAccount: indexedA1 });

    // Sibling wallet B's IndexedAccount #2 is removed via space-freeing transaction,
    // while child Account rows (including claimed Bitcoin UTXO addresses) are preserved
    // to match LocalDbBase.removeIndexedAccount.
    expect(spaceFreeingSpy).toHaveBeenCalled();
    expect(
      (await getAllIndexedAccounts()).filter(
        (item) => item.walletId === walletB.id,
      ),
    ).toHaveLength(0);
    const preservedBtc = (await getAllAccounts()).find(
      (item) => item.id === siblingBtcAccount.id,
    ) as (IDBAccount & { findAddresses?: Record<string, string> }) | undefined;
    expect(preservedBtc?.addresses).toEqual(siblingBtcAccount.addresses);
    expect(preservedBtc?.findAddresses).toEqual(
      siblingBtcAccount.findAddresses,
    );

    // Re-adding the same Bitcoin account on wallet B must carry forward findAddresses.
    const { findAddresses: _omitted, ...reAddedBtcAccount } = siblingBtcAccount;
    await db.addAccountsToWallet({
      walletId: walletB.id,
      allAccountsBelongToNetworkId: 'btc--0',
      accounts: [reAddedBtcAccount],
    });
    const reAddedStoredBtc = (await getAllAccounts()).find(
      (item) => item.id === siblingBtcAccount.id,
    ) as (IDBAccount & { findAddresses?: Record<string, string> }) | undefined;
    expect(reAddedStoredBtc?.findAddresses).toEqual(
      siblingBtcAccount.findAddresses,
    );
  });

  it('syncs single-account removal while preserving sibling IndexedAccount when other child accounts remain', async () => {
    const devA = makeDevice({ id: 'dev-rm-a' });
    const devB = makeDevice({ id: 'dev-rm-b' });
    const walletA = makeWallet({
      id: 'hw-rm-a',
      type: 'hw',
      associatedDevice: devA.id,
      walletNo: 1,
    });
    const walletB = makeWallet({
      id: 'hw-rm-b',
      type: 'hw',
      associatedDevice: devB.id,
      walletNo: 2,
    });
    const { db, backgroundApi, getAllAccounts, getAllIndexedAccounts } =
      await createHarness({
        devices: [devA, devB],
        wallets: [walletA, walletB],
      });

    backgroundApi.serviceKeylessCloudSync.captureLocalAccountDeleteScope =
      () => ({
        isCurrent: () => true,
        release: jest.fn(),
      });
    backgroundApi.serviceDApp = {
      removeDappConnectionAfterAccountRemove: jest.fn(async () => undefined),
    } as unknown as IBackgroundApi['serviceDApp'];
    backgroundApi.serviceDBBackup = {
      removeBackupImportedAccount: jest.fn(async () => undefined),
    } as unknown as IBackgroundApi['serviceDBBackup'];

    jest
      .spyOn(localDb, 'addAccountsToWallet')
      .mockImplementation((...args) => db.addAccountsToWallet(...args));
    jest
      .spyOn(localDb, 'removeAccount')
      .mockImplementation((...args) => db.removeAccount(...args));

    const serviceAccount = Object.create(
      ServiceAccount.prototype,
    ) as ServiceAccount;
    serviceAccount.backgroundApi = backgroundApi;
    serviceAccount.cleanupOrphanedHyperLiquidAgentCredentials = jest.fn(
      async () => undefined,
    );

    const evm0 = buildEvmAccount({
      walletId: walletA.id,
      pathIndex: 0,
      name: 'Account #1',
    });
    await withPublicAccountCreationContext((publicAccountCreationContext) =>
      serviceAccount.addBatchCreatedHdOrHwAccount({
        walletId: walletA.id,
        networkId: 'evm--1',
        account: {
          ...evm0,
          displayAddress: evm0.address,
          existsInDb: false,
          addressDetail: {
            isValid: true,
            allowEmptyAddress: false,
            networkId: 'evm--1',
            address: evm0.address,
            normalizedAddress: evm0.address.toLowerCase(),
            displayAddress: evm0.address,
            baseAddress: evm0.address,
          },
        },
        publicAccountCreationContext,
      }),
    );

    // Add an extra non-EVM child account under wallet B's index 0
    const extraSiblingChild: IDBAccount = {
      id: `${walletB.id}--m/44'/501'/0'/0'`,
      name: 'Account #1',
      type: EDBAccountType.SIMPLE,
      path: "m/44'/501'/0'/0'",
      pathIndex: 0,
      template: "m/44'/501'/$$INDEX$$'/0'",
      coinType: '501',
      impl: 'sol',
      createAtNetwork: 'sol--101',
      indexedAccountId: accountUtils.buildIndexedAccountId({
        walletId: walletB.id,
        index: 0,
      }),
      pub: '11'.repeat(32),
      address: '11111111111111111111111111111111',
    };
    await db.withTransaction(
      EIndexedDBBucketNames.account,
      (tx) =>
        db.txAddRecords({
          tx,
          name: ELocalDBStoreNames.Account,
          records: [extraSiblingChild],
        }),
      { skipCloudCredentialWarmup: true },
    );

    await serviceAccount.removeAccount({ account: evm0 });

    const remainingBAccounts = (await getAllAccounts()).filter((item) =>
      item.id.startsWith(`${walletB.id}--`),
    );
    expect(remainingBAccounts.map((item) => item.id)).toEqual([
      extraSiblingChild.id,
    ]);
    expect(
      (await getAllIndexedAccounts()).filter(
        (item) => item.walletId === walletB.id && item.index === 0,
      ),
    ).toHaveLength(1);
  });

  it('preserves sibling IndexedAccount when removing the only child account via single-account removeAccount', async () => {
    const devA = makeDevice({ id: 'dev-only-a' });
    const devB = makeDevice({ id: 'dev-only-b' });
    const walletA = makeWallet({
      id: 'hw-only-a',
      type: 'hw',
      associatedDevice: devA.id,
      walletNo: 1,
    });
    const walletB = makeWallet({
      id: 'hw-only-b',
      type: 'hw',
      associatedDevice: devB.id,
      walletNo: 2,
    });
    const { db, backgroundApi, getAllAccounts, getAllIndexedAccounts } =
      await createHarness({
        devices: [devA, devB],
        wallets: [walletA, walletB],
      });

    backgroundApi.serviceKeylessCloudSync.captureLocalAccountDeleteScope =
      () => ({
        isCurrent: () => true,
        release: jest.fn(),
      });
    backgroundApi.serviceDApp = {
      removeDappConnectionAfterAccountRemove: jest.fn(async () => undefined),
    } as unknown as IBackgroundApi['serviceDApp'];
    backgroundApi.serviceDBBackup = {
      removeBackupImportedAccount: jest.fn(async () => undefined),
    } as unknown as IBackgroundApi['serviceDBBackup'];

    jest
      .spyOn(localDb, 'addAccountsToWallet')
      .mockImplementation((...args) => db.addAccountsToWallet(...args));
    jest
      .spyOn(localDb, 'removeAccount')
      .mockImplementation((...args) => db.removeAccount(...args));

    const serviceAccount = Object.create(
      ServiceAccount.prototype,
    ) as ServiceAccount;
    serviceAccount.backgroundApi = backgroundApi;
    serviceAccount.cleanupOrphanedHyperLiquidAgentCredentials = jest.fn(
      async () => undefined,
    );

    const evm0 = buildEvmAccount({
      walletId: walletA.id,
      pathIndex: 0,
      name: 'Account #1',
    });
    await withPublicAccountCreationContext((publicAccountCreationContext) =>
      serviceAccount.addBatchCreatedHdOrHwAccount({
        walletId: walletA.id,
        networkId: 'evm--1',
        account: {
          ...evm0,
          displayAddress: evm0.address,
          existsInDb: false,
          addressDetail: {
            isValid: true,
            allowEmptyAddress: false,
            networkId: 'evm--1',
            address: evm0.address,
            normalizedAddress: evm0.address.toLowerCase(),
            displayAddress: evm0.address,
            baseAddress: evm0.address,
          },
        },
        publicAccountCreationContext,
      }),
    );

    await serviceAccount.removeAccount({ account: evm0 });

    expect(
      (await getAllAccounts()).filter((item) =>
        item.id.startsWith(`${walletB.id}--`),
      ),
    ).toHaveLength(0);
    expect(
      (await getAllIndexedAccounts()).filter(
        (item) => item.walletId === walletB.id && item.index === 0,
      ),
    ).toHaveLength(1);
  });
});
