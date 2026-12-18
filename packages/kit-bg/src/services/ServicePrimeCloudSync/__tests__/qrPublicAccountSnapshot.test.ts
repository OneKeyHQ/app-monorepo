import { secp256k1 } from '@noble/curves/secp256k1';
import { EDeviceType } from '@onekeyfe/hd-shared';
import { payments } from 'bitcoinjs-lib';
import bs58 from 'bs58';

import {
  convertBtcForkXpub,
  getBip32FromBase58,
  getBtcForkNetwork,
} from '@onekeyhq/core/src/chains/btc/sdkBtc';
import coreChainApi from '@onekeyhq/core/src/instance/coreChainApi';
import { EAddressEncodings } from '@onekeyhq/core/src/types';
import { getPresetNetworks } from '@onekeyhq/shared/src/config/presetNetworks';
import { DEV_UNKNOWN_AVATAR_DEVICE_ID } from '@onekeyhq/shared/src/consts/dbConsts';
import {
  EPrimeCloudSyncDataType,
  PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
} from '@onekeyhq/shared/src/consts/primeConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import { checkIsDefined } from '@onekeyhq/shared/src/utils/assertUtils';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IQrWalletAirGapAccount } from '@onekeyhq/shared/types/account';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';
import type {
  ICloudSyncCredential,
  ICloudSyncTargetAccount,
} from '@onekeyhq/shared/types/prime/primeCloudSyncTypes';
import type { ICloudPublicAccountSnapshot } from '@onekeyhq/shared/types/prime/publicAccountSnapshot';

import { EDBAccountType } from '../../../dbs/local/consts';
import { vaultFactory } from '../../../vaults/factory';
import {
  getVaultSettings,
  getVaultSettingsNetworkInfo,
} from '../../../vaults/settings';
import { CloudSyncFlowManagerAccount } from '../CloudSyncFlowManager/CloudSyncFlowManagerAccount';
import { CloudSyncFlowManagerAccount as V1Reader } from '../CloudSyncFlowManager/CloudSyncFlowManagerAccount.v1.test-utils';
import cloudSyncItemBuilder from '../cloudSyncItemBuilder';
import {
  PUBLIC_ACCOUNT_QR_IMPLS,
  PublicAccountSnapshotUnsupportedError,
  buildPublicAccountSnapshot,
  getLocalPublicAccountWalletMatchKey,
  getPublicAccountSnapshotId,
  getPublicAccountSnapshotTaprootDescriptor,
  isEligibleQrPublicAccountWallet,
  normalizePublicAccountSnapshot,
  publicAccountIdentityEqual,
} from '../publicAccountSnapshot';
import { publicAccountAllChainFixtures } from '../publicAccountSnapshot.allChains.test-utils';
import { PUBLIC_ACCOUNT_TEST_XFP } from '../publicAccountSnapshot.test-utils';
import { importPublicAccountSnapshots } from '../publicAccountSnapshotImport';
import {
  PublicAccountSnapshotUnsupportedError as V1PublicAccountSnapshotUnsupportedError,
  normalizePublicAccountSnapshot as normalizeV1Only,
} from '../publicAccountSnapshotV1.test-utils';
import { normalizePublicAccountSnapshotV2 } from '../publicAccountSnapshotV2';
import ServicePrimeCloudSync from '../ServicePrimeCloudSync';

import type { IBackgroundApi } from '../../../apis/IBackgroundApi';
import type { LocalDbBase } from '../../../dbs/local/LocalDbBase';
import type {
  IDBAccount,
  IDBCloudSyncItem,
  IDBDevice,
  IDBWallet,
} from '../../../dbs/local/types';
import type { VaultBase } from '../../../vaults/base/VaultBase';

let mockPersistState: Record<string, unknown> = {};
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
jest.mock('../../../states/jotai/atoms', () => ({
  primeCloudSyncPersistAtom: {
    set: jest.fn(
      async (
        updater: (value: Record<string, unknown>) => Record<string, unknown>,
      ) => {
        mockPersistState = updater(mockPersistState);
      },
    ),
  },
}));

// Synthetic test-only encryption material, never used with any real Cloud space.
const TEST_CREDENTIAL: ICloudSyncCredential = {
  primeAccountSalt: '',
  securityPasswordR1: '',
  masterPasswordUUID: '',
  keylessCredential: {
    keylessWalletId: 'qr-public-snapshot-test',
    signingPrivateKey: '11'.repeat(32),
    signingPublicKey: '02'.repeat(33),
    encryptionKey: '22'.repeat(32),
    pwdHash: 'keyless-qr-public-snapshot-test',
  },
};

function makeQrDevice(overrides: Partial<IDBDevice> = {}): IDBDevice {
  return {
    id: 'db-device-qr-1',
    connectId: 'qr-connect-1',
    name: 'OneKey Pro',
    uuid: 'qr-uuid-1',
    deviceId: 'K8123456789',
    deviceType: EDeviceType.Pro,
    features: '{}',
    settingsRaw: '{}',
    createdAt: 1_750_000_000_000,
    updatedAt: 1_750_000_000_000,
    vendor: EHardwareVendor.onekey,
    ...overrides,
  };
}

function makeQrWallet(overrides: Partial<IDBWallet> = {}): IDBWallet {
  return {
    id: 'qr-wallet-1',
    type: 'qr',
    name: 'Pro QR',
    xfp: PUBLIC_ACCOUNT_TEST_XFP,
    associatedDevice: 'db-device-qr-1',
    accounts: [],
    nextIds: {},
    walletNo: 1,
    backuped: true,
    ...overrides,
  };
}

function makeWallet(kind: 'hd' | 'hardware' | 'qr'): IDBWallet {
  if (kind === 'qr') return makeQrWallet();
  return {
    id: kind === 'hardware' ? 'hw-wallet-1' : 'hd-wallet-1',
    type: kind === 'hardware' ? 'hw' : 'hd',
    name: `${kind} wallet`,
    xfp: PUBLIC_ACCOUNT_TEST_XFP,
    associatedDevice: kind === 'hardware' ? 'db-device-hw-1' : undefined,
    accounts: [],
    nextIds: {},
    walletNo: 1,
    backuped: true,
  };
}

function rebindAccountToWallet(
  account: IDBAccount,
  walletId: string,
): IDBAccount {
  const { idSuffix } = accountUtils.parseAccountId({ accountId: account.id });
  const id = accountUtils.buildHDAccountId({
    walletId,
    path: account.path,
    idSuffix,
    isUtxo: account.type === EDBAccountType.UTXO,
  });
  return {
    ...account,
    id,
    indexedAccountId: accountUtils.buildIndexedAccountId({
      walletId,
      index: account.pathIndex ?? 0,
    }),
  };
}

function createQrSyncHarness(
  initialWallets: IDBWallet[],
  initialDevices: IDBDevice[],
) {
  const wallets = [...initialWallets];
  const devices = new Map<string, IDBDevice>(
    initialDevices.map((device) => [device.id, device]),
  );
  const storedAccounts = new Map<string, IDBAccount>();
  const syncPool = new Map<string, IDBCloudSyncItem>();
  let clock = 1_750_000_000_000;

  const forbidden = jest.fn(() => {
    throw new OneKeyLocalError(
      'Secrets and hardware sessions must not be accessed',
    );
  });

  const importPublicCloudAccounts = jest.fn(
    async ({
      walletId,
      expectedWallet,
      accounts,
      sourceItemsByAccountId,
      isCurrent,
    }: Parameters<LocalDbBase['importPublicCloudAccounts']>[0]) => {
      if (!isCurrent()) {
        return {
          added: 0,
          updated: 0,
          indexedAccountsChanged: false,
          deleted: 0,
          unchanged: 0,
          pending: accounts.length,
          conflicts: 0,
          cancelled: true,
          appliedAccountIds: [],
          issueByAccountId: {},
        };
      }
      const targetWallet = wallets.find((item) => item.id === walletId);
      if (
        !targetWallet ||
        targetWallet.isMocked ||
        targetWallet.isTemp ||
        Boolean(targetWallet.passphraseState) !== expectedWallet.hidden ||
        (expectedWallet.kind === 'qr' &&
          !accountUtils.isQrWallet({ walletId: targetWallet.id }))
      ) {
        return {
          added: 0,
          updated: 0,
          indexedAccountsChanged: false,
          deleted: 0,
          unchanged: 0,
          pending: 0,
          conflicts: 0,
          cancelled: false,
          appliedAccountIds: [],
          issueByAccountId: {},
        };
      }
      let added = 0;
      let updated = 0;
      let unchanged = 0;
      let conflicts = 0;
      const appliedAccountIds: string[] = [];
      const issueByAccountId: Record<string, 'pending' | 'conflicts'> = {};
      for (const account of accounts) {
        const existing = storedAccounts.get(account.id);
        if (!existing) {
          storedAccounts.set(account.id, account);
          added += 1;
          appliedAccountIds.push(account.id);
        } else if (publicAccountIdentityEqual(existing, account)) {
          const source = sourceItemsByAccountId?.get(account.id);
          if (existing.name !== account.name && source) {
            storedAccounts.set(account.id, account);
            updated += 1;
          } else {
            unchanged += 1;
          }
          appliedAccountIds.push(account.id);
        } else {
          conflicts += 1;
          issueByAccountId[account.id] = 'conflicts';
        }
      }
      return {
        added,
        updated,
        indexedAccountsChanged: added > 0,
        deleted: 0,
        unchanged,
        pending: 0,
        conflicts,
        cancelled: false,
        appliedAccountIds,
        issueByAccountId,
      };
    },
  );

  const deletePublicCloudAccounts = jest.fn(
    async ({
      accounts,
      isCurrent,
    }: Parameters<LocalDbBase['deletePublicCloudAccounts']>[0]) => {
      if (!isCurrent()) {
        return {
          added: 0,
          updated: 0,
          indexedAccountsChanged: false,
          deleted: 0,
          unchanged: 0,
          pending: accounts.length,
          conflicts: 0,
          cancelled: true,
          appliedAccountIds: [],
          issueByAccountId: {},
        };
      }
      let deleted = 0;
      let unchanged = 0;
      let conflicts = 0;
      const appliedAccountIds: string[] = [];
      const issueByAccountId: Record<string, 'pending' | 'conflicts'> = {};
      for (const account of accounts) {
        const existing = storedAccounts.get(account.id);
        if (existing && !publicAccountIdentityEqual(existing, account)) {
          conflicts += 1;
          issueByAccountId[account.id] = 'conflicts';
        } else {
          if (existing) {
            storedAccounts.delete(account.id);
            deleted += 1;
          } else {
            unchanged += 1;
          }
          appliedAccountIds.push(account.id);
        }
      }
      return {
        added: 0,
        updated: 0,
        indexedAccountsChanged: deleted > 0,
        deleted,
        unchanged,
        pending: 0,
        conflicts,
        cancelled: false,
        appliedAccountIds,
        issueByAccountId,
      };
    },
  );

  const publishPublicAccountSnapshotStatus = jest.fn(async () => undefined);
  const updateSyncItem = jest.fn(
    async ({
      ids,
      updater,
    }: Parameters<IBackgroundApi['localDb']['updateSyncItem']>[0]) => {
      for (const id of ids) {
        const existing = syncPool.get(id);
        if (existing) {
          syncPool.set(id, await updater({ ...existing }));
        }
      }
    },
  );

  const backgroundApi = {
    localDb: {
      getAllWallets: jest.fn(async () => ({ wallets: [...wallets] })),
      getAllAccounts: jest.fn(async () => ({
        accounts: Array.from(storedAccounts.values()),
      })),
      getWalletSafe: jest.fn(async ({ walletId }: { walletId: string }) =>
        wallets.find((item) => item.id === walletId),
      ),
      getDeviceSafe: jest.fn(async (id: string) => devices.get(id)),
      getDeviceByQuery: jest.fn(
        async ({ featuresDeviceId }: { featuresDeviceId?: string }) =>
          Array.from(devices.values()).find(
            (device) => device.deviceId === featuresDeviceId,
          ),
      ),
      applyCloudSyncQrWalletItem: jest.fn(
        async ({
          payload,
        }: Parameters<LocalDbBase['applyCloudSyncQrWalletItem']>[0]) => {
          const dbDevice = makeQrDevice({
            id: `db-device-${payload.qrDevice.deviceId}`,
            deviceId: payload.qrDevice.deviceId,
            deviceType: payload.qrDevice.deviceType ?? EDeviceType.Pro,
            name: payload.qrDevice.name || 'OneKey Pro',
          });
          devices.set(dbDevice.id, dbDevice);
          const createdWallet = makeQrWallet({
            id: 'qr-wallet-1',
            name: payload.wallet.name,
            xfp: payload.wallet.xfp,
            passphraseState: payload.wallet.passphraseState,
            associatedDevice: dbDevice.id,
            airGapAccountsInfo: { accounts: payload.wallet.airGapAccounts },
            airGapAccountsInfoRaw: JSON.stringify({
              accounts: payload.wallet.airGapAccounts,
            }),
          });
          wallets.push(createdWallet);
          return {
            changed: true,
            materializedWalletIds: [createdWallet.id],
            removedWalletIds: [],
          };
        },
      ),
      getCredentialSafe: forbidden,
      getAccountSafe: jest.fn(async ({ accountId }: { accountId: string }) =>
        storedAccounts.get(accountId),
      ),
      getAllIndexedAccounts: jest.fn(async () => ({
        indexedAccounts: Array.from(storedAccounts.values())
          .map((item) => item.indexedAccountId)
          .filter((id): id is string => Boolean(id))
          .map((id) => ({ id })),
      })),
      getRecordsByIds: jest.fn(async ({ ids }: { ids: string[] }) => ({
        records: ids.map((id) => storedAccounts.get(id) ?? syncPool.get(id)),
      })),
      getSyncItemSafe: jest.fn(async ({ id }: { id: string }) => {
        const item = syncPool.get(id);
        return item ? { ...item } : undefined;
      }),
      updateSyncItem,
      importPublicCloudAccounts,
      deletePublicCloudAccounts,
      createAccounts: forbidden,
    },
    simpleDb: {
      customNetwork: { getAllCustomNetworks: async () => [] },
      serverNetwork: { getAllServerNetworks: async () => ({ networks: [] }) },
    },
    serviceHardware: { getSDKInstance: forbidden },
    servicePassword: { getCachedPassword: forbidden },
    serviceAccount: {
      setAccountName: jest.fn(async () => undefined),
      setAccountNameFromCloud: jest.fn(async () => undefined),
    },
    serviceKeylessCloudSync: {
      getCloudAccountImportGeneration: () => 0,
      getLocalMutationSyncCredential: jest.fn(async () => TEST_CREDENTIAL),
      runWithCloudAccountImportLock: async <T>(operation: () => Promise<T>) =>
        operation(),
    },
    servicePrimeCloudSync: {
      getSyncCredentialSafe: jest.fn(async () => TEST_CREDENTIAL),
      getPublicAccountSnapshotImportGeneration: () => 0,
      getAllLocalSyncItems: jest.fn(async () => ({
        items: Array.from(syncPool.values()).map((item) => ({ ...item })),
      })),
      getCloudSyncDataTime: jest.fn(
        async (
          params?: Parameters<
            IBackgroundApi['servicePrimeCloudSync']['getCloudSyncDataTime']
          >[0],
        ) => {
          if (
            params?.allowHistoricalTime &&
            params.explicitHistoricalTime !== undefined
          ) {
            return params.explicitHistoricalTime;
          }
          clock = Math.max(
            clock + 1000,
            (params?.existingDataTime ?? 0) + 1000,
          );
          return clock;
        },
      ),
      publishPublicAccountSnapshotStatus,
      syncManagers: {},
    },
  } as unknown as IBackgroundApi;

  const vaultSpy = jest
    .spyOn(vaultFactory, 'getWalletOnlyVault')
    .mockImplementation(async ({ networkId }) => {
      const network = getPresetNetworks().find((item) => item.id === networkId);
      const info = await getVaultSettingsNetworkInfo({ networkId });
      return {
        backgroundApi,
        getVaultSettings: () => getVaultSettings({ networkId }),
        getCoreApiNetworkInfo: async () => ({
          ...info,
          networkId,
          networkImpl: networkUtils.getNetworkImpl({ networkId }),
          networkChainCode: network?.code,
          chainId: networkUtils.getNetworkChainId({ networkId }),
          isTestnet: network?.isTestnet,
        }),
        validateAddress: async (address: string) => ({
          isValid: Boolean(address),
          normalizedAddress:
            networkUtils.getNetworkImpl({ networkId }) === 'evm'
              ? address.toLowerCase()
              : address,
        }),
        validateXpub: async () => ({ isValid: true }),
        keyring: { prepareAccounts: forbidden },
      } as unknown as VaultBase;
    });

  return {
    backgroundApi,
    wallets,
    devices,
    storedAccounts,
    syncPool,
    importPublicCloudAccounts,
    deletePublicCloudAccounts,
    publishPublicAccountSnapshotStatus,
    updateSyncItem,
    forbidden,
    vaultSpy,
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('QR public account snapshot v3 & CloudSyncFlowManagerAccount CRUD', () => {
  test('emits v3 snapshots exclusively for qr wallets while preserving v1/v2 for hd and hardware', async () => {
    const fixtures = await publicAccountAllChainFixtures();
    const evmFixture = checkIsDefined(
      fixtures.find((item) => item.impl === 'evm'),
    );
    const tronFixture = checkIsDefined(
      fixtures.find((item) => item.impl === 'tron'),
    );

    const qrStandard = makeQrWallet({ id: 'qr-std' });
    const qrHidden = makeQrWallet({
      id: 'qr-hidden',
      passphraseState: 'passphrase-state-1',
    });
    const hdWallet = makeWallet('hd');
    const hwWallet = makeWallet('hardware');

    const qrEvmSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: qrStandard,
        account: rebindAccountToWallet(evmFixture.account, qrStandard.id),
      }),
    );
    expect(qrEvmSnapshot.version).toBe(3);
    expect(qrEvmSnapshot.capabilities).toEqual(['account-copy-v3']);
    expect(qrEvmSnapshot.wallet).toEqual({
      kind: 'qr',
      xfp: PUBLIC_ACCOUNT_TEST_XFP,
      hidden: false,
    });
    expect(getPublicAccountSnapshotId(qrEvmSnapshot)).toMatch(
      /^cloud-public-account:v3:[0-9a-f]{64}$/,
    );

    const qrHiddenSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: qrHidden,
        account: rebindAccountToWallet(tronFixture.account, qrHidden.id),
      }),
    );
    expect(qrHiddenSnapshot.version).toBe(3);
    expect(qrHiddenSnapshot.wallet.hidden).toBe(true);
    expect(getPublicAccountSnapshotId(qrHiddenSnapshot)).toMatch(
      /^cloud-public-account:v3:[0-9a-f]{64}$/,
    );

    const hdEvmSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: hdWallet,
        account: rebindAccountToWallet(evmFixture.account, hdWallet.id),
      }),
    );
    expect(hdEvmSnapshot.version).toBe(1);
    expect(getPublicAccountSnapshotId(hdEvmSnapshot)).toMatch(
      /^cloud-public-account:v1:[0-9a-f]{64}$/,
    );

    const hwTronSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: hwWallet,
        account: rebindAccountToWallet(tronFixture.account, hwWallet.id),
      }),
    );
    expect(hwTronSnapshot.version).toBe(2);
    expect(getPublicAccountSnapshotId(hwTronSnapshot)).toMatch(
      /^cloud-public-account:v2:[0-9a-f]{64}$/,
    );

    expect(getLocalPublicAccountWalletMatchKey(qrStandard)).toBe(
      `qr__${PUBLIC_ACCOUNT_TEST_XFP}__false`,
    );
    expect(getLocalPublicAccountWalletMatchKey(qrHidden)).toBe(
      `qr__${PUBLIC_ACCOUNT_TEST_XFP}__true`,
    );

    // v1 and v2 readers reject qr wallet kind if forced into v1/v2 envelopes.
    expect(() =>
      normalizeV1Only({
        ...qrEvmSnapshot,
        version: 1,
        capabilities: ['account-copy-v1'],
      }),
    ).toThrow(OneKeyLocalError);
    expect(() =>
      normalizePublicAccountSnapshotV2({
        ...qrEvmSnapshot,
        version: 2,
        capabilities: ['account-copy-v2'],
      }),
    ).toThrow(OneKeyLocalError);
    // v3 rejects hd and hardware wallet kinds.
    expect(() =>
      normalizePublicAccountSnapshot({
        ...qrEvmSnapshot,
        wallet: { ...qrEvmSnapshot.wallet, kind: 'hardware' },
      }),
    ).toThrow(OneKeyLocalError);
    expect(() =>
      normalizePublicAccountSnapshot({
        ...qrEvmSnapshot,
        wallet: { ...qrEvmSnapshot.wallet, kind: 'hd' },
      }),
    ).toThrow(OneKeyLocalError);
  });

  test('older v1/v2 clients classify v3 snapshots and tombstones as needsUpdate while retaining ciphertext', async () => {
    const fixtures = await publicAccountAllChainFixtures();
    const evmFixture = checkIsDefined(
      fixtures.find((item) => item.impl === 'evm'),
    );
    const qrWallet = makeQrWallet();
    const activeSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: qrWallet,
        account: rebindAccountToWallet(evmFixture.account, qrWallet.id),
      }),
    );
    const deletedSnapshot: ICloudPublicAccountSnapshot = {
      ...activeSnapshot,
      account: {
        ...activeSnapshot.account,
        path: "m/44'/60'/0'/0/1",
        pathIndex: 1,
        name: 'Deleted QR Account',
      },
    };

    expect(() => normalizeV1Only(activeSnapshot)).toThrow(
      V1PublicAccountSnapshotUnsupportedError,
    );
    expect(() =>
      normalizePublicAccountSnapshot({
        ...activeSnapshot,
        capabilities: ['account-copy-v3', 'future-capability'],
      }),
    ).toThrow(PublicAccountSnapshotUnsupportedError);
    expect(() =>
      normalizePublicAccountSnapshot({
        ...activeSnapshot,
        account: { ...activeSnapshot.account, impl: 'sui' },
      }),
    ).toThrow(PublicAccountSnapshotUnsupportedError);

    const pool = new Map<string, IDBCloudSyncItem>();
    const updateSyncItem = jest.fn();
    const publishPublicAccountSnapshotStatus = jest.fn(async () => undefined);
    const legacyBg = {
      localDb: {
        getWalletSafe: jest.fn(async () => undefined),
        getDeviceSafe: jest.fn(async () => undefined),
        getAllWallets: jest.fn(async () => ({ wallets: [] })),
        getAllIndexedAccounts: jest.fn(async () => ({ indexedAccounts: [] })),
        getSyncItemSafe: jest.fn(async ({ id }: { id: string }) =>
          pool.get(id),
        ),
        getAccountSafe: jest.fn(async () => undefined),
        updateSyncItem,
      },
      serviceKeylessCloudSync: {
        getCloudAccountImportGeneration: () => 0,
        runWithCloudAccountImportLock: async <T>(operation: () => Promise<T>) =>
          operation(),
      },
      servicePrimeCloudSync: {
        getSyncCredentialSafe: async () => TEST_CREDENTIAL,
        getPublicAccountSnapshotImportGeneration: () => 0,
        getAllLocalSyncItems: async () => ({
          items: Array.from(pool.values()).map((item) => ({ ...item })),
        }),
        getCloudSyncDataTime: async () => 1_750_000_000_000,
        publishPublicAccountSnapshotStatus,
      },
    } as unknown as IBackgroundApi;

    const legacyReader = new V1Reader({ backgroundApi: legacyBg });
    for (const [idx, snapshot] of [activeSnapshot, deletedSnapshot].entries()) {
      const accountId = getPublicAccountSnapshotId(snapshot);
      const rawKey = `Account >> ${accountId}`;
      const item = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
        key: legacyReader.rawKeyToHashKey(rawKey),
        dataTime: 1_750_000_000_000 + idx,
        syncCredential: TEST_CREDENTIAL,
        rawDataJson: {
          dataType: EPrimeCloudSyncDataType.Account,
          rawKey,
          payload: {
            accountId,
            name: snapshot.account.name,
            publicAccountSnapshot: snapshot,
          },
        },
      });
      item.rawData = '';
      item.isDeleted = idx === 1;
      pool.set(item.id, item);
    }

    const snapshotBefore = Array.from(pool.values()).map((item) => ({
      ...item,
    }));
    await legacyReader.syncToScene({
      syncCredential: TEST_CREDENTIAL,
      items: Array.from(pool.values()).map((item) => ({ ...item })),
    });

    expect(updateSyncItem).not.toHaveBeenCalled();
    expect(Array.from(pool.values())).toEqual(snapshotBefore);
    expect(publishPublicAccountSnapshotStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        counts: expect.objectContaining({
          needsUpdate: 2,
          rejected: 0,
        }),
      }),
    );
  });

  test('validates and imports all 4 QR chains (btc P2PKH/P2SH/P2WPKH/P2TR, evm Standard/LedgerLive/LedgerLegacy, sol Base58/hex, tron) and rejects tampered keys', async () => {
    expect(PUBLIC_ACCOUNT_QR_IMPLS).toEqual(['btc', 'evm', 'sol', 'tron']);
    const fixtures = await publicAccountAllChainFixtures();
    const btcBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'btc'),
    );
    const evmBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'evm'),
    );
    const solBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'sol'),
    );
    const tronBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'tron'),
    );

    const qrWallet = makeQrWallet();
    const qrDevice = makeQrDevice();
    const btcNetwork = getBtcForkNetwork('btc');
    const baseBtcXpub = checkIsDefined(
      'xpub' in btcBase.account ? btcBase.account.xpub : undefined,
    );

    const buildBtcQrAccount = (
      purpose: 44 | 49 | 84 | 86,
      encoding: EAddressEncodings,
      useQualifiedTaproot = false,
    ): IDBAccount => {
      const convertedXpub = convertBtcForkXpub({
        btcForkNetwork: btcNetwork,
        addressEncoding: encoding,
        xpub: baseBtcXpub,
      });
      const child = getBip32FromBase58({
        network: btcNetwork,
        key: convertedXpub,
      }).derivePath('0/0');
      let address = '';
      if (purpose === 44) {
        address = checkIsDefined(
          payments.p2pkh({ network: btcNetwork, pubkey: child.publicKey })
            .address,
        );
      } else if (purpose === 49) {
        address = checkIsDefined(
          payments.p2sh({
            network: btcNetwork,
            redeem: payments.p2wpkh({
              network: btcNetwork,
              pubkey: child.publicKey,
            }),
          }).address,
        );
      } else if (purpose === 84) {
        address = checkIsDefined(
          payments.p2wpkh({ network: btcNetwork, pubkey: child.publicKey })
            .address,
        );
      } else {
        // Derive actual Taproot output address via coreChainApi in async block below
        address = '';
      }
      const path = `m/${purpose}'/0'/0'`;
      const template = `m/${purpose}'/0'/$$INDEX$$'/0/0`;
      let xpubSegwit: string | undefined;
      if (purpose === 86) {
        xpubSegwit = useQualifiedTaproot
          ? getPublicAccountSnapshotTaprootDescriptor({
              walletXfp: qrWallet.xfp ?? '',
              path,
              xpub: convertedXpub,
            })
          : `tr(${convertedXpub})`;
      }
      return {
        id: accountUtils.buildHDAccountId({
          walletId: qrWallet.id,
          path,
          isUtxo: true,
        }),
        indexedAccountId: accountUtils.buildIndexedAccountId({
          walletId: qrWallet.id,
          index: 0,
        }),
        name: `BTC ${purpose}`,
        impl: 'btc',
        type: EDBAccountType.UTXO,
        coinType: '0',
        path,
        pathIndex: 0,
        template,
        relPath: '0/0',
        pub: child.publicKey.toString('hex'),
        xpub: convertedXpub,
        xpubSegwit,
        address,
        addresses: { '0/0': address },
        createAtNetwork: 'btc--0',
        networks: ['btc--0'],
      };
    };

    const btc44 = buildBtcQrAccount(44, EAddressEncodings.P2PKH);
    const btc49 = buildBtcQrAccount(49, EAddressEncodings.P2SH_P2WPKH);
    const btc84 = buildBtcQrAccount(84, EAddressEncodings.P2WPKH);

    const taprootXpub = convertBtcForkXpub({
      btcForkNetwork: btcNetwork,
      addressEncoding: EAddressEncodings.P2TR,
      xpub: baseBtcXpub,
    });
    const taprootDerived = await coreChainApi.btc.hd.getAddressFromXpub({
      network: btcNetwork,
      xpub: taprootXpub,
      relativePaths: ['0/0'],
      addressEncoding: EAddressEncodings.P2TR,
    });
    const taprootAddress = checkIsDefined(taprootDerived.addresses['0/0']);
    const btc86Bare: IDBAccount = {
      ...buildBtcQrAccount(86, EAddressEncodings.P2TR, false),
      address: taprootAddress,
      pub: taprootDerived.publicKeys['0/0'],
      addresses: { '0/0': taprootAddress },
    };
    const btc86Qualified: IDBAccount = {
      ...buildBtcQrAccount(86, EAddressEncodings.P2TR, true),
      address: taprootAddress,
      pub: taprootDerived.publicKeys['0/0'],
      addresses: { '0/0': taprootAddress },
    };

    // EVM Standard, LedgerLive, LedgerLegacy
    const evmStandard = rebindAccountToWallet(evmBase.account, qrWallet.id);
    const evmLedgerLive: IDBAccount = rebindAccountToWallet(
      {
        ...evmBase.account,
        id: accountUtils.buildHDAccountId({
          walletId: qrWallet.id,
          path: "m/44'/60'/0'/0/0",
          idSuffix: 'LedgerLive',
        }),
        path: "m/44'/60'/0'/0/0",
        pathIndex: 0,
        template: "m/44'/60'/$$INDEX$$'/0/0",
      },
      qrWallet.id,
    );
    const evmLedgerLegacy: IDBAccount = rebindAccountToWallet(
      {
        ...evmBase.account,
        id: accountUtils.buildHDAccountId({
          walletId: qrWallet.id,
          path: "m/44'/60'/0'/0",
          idSuffix: 'LedgerLegacy',
        }),
        path: "m/44'/60'/0'/0",
        pathIndex: 0,
        template: "m/44'/60'/0'/$$INDEX$$",
      },
      qrWallet.id,
    );

    // Solana Base58 pubkey (KeyringQr output) and 64-char hex pubkey + alternate template
    const solBase58 = rebindAccountToWallet(solBase.account, qrWallet.id);
    const solHexPub = Buffer.from(
      bs58.decode(checkIsDefined(solBase.account.pub)),
    ).toString('hex');
    const solHexAccount: IDBAccount = rebindAccountToWallet(
      {
        ...solBase.account,
        id: accountUtils.buildHDAccountId({
          walletId: qrWallet.id,
          path: "m/44'/501'/0'",
        }),
        path: "m/44'/501'/0'",
        template: "m/44'/501'/$$INDEX$$'",
        pub: solHexPub,
      },
      qrWallet.id,
    );

    // TRON
    const tronAccount = rebindAccountToWallet(tronBase.account, qrWallet.id);

    const allValidAccounts = [
      btc44,
      btc49,
      btc84,
      btc86Bare,
      btc86Qualified,
      evmStandard,
      evmLedgerLive,
      evmLedgerLegacy,
      solBase58,
      solHexAccount,
      tronAccount,
    ];

    const validSnapshots = allValidAccounts.map((account) =>
      checkIsDefined(buildPublicAccountSnapshot({ wallet: qrWallet, account })),
    );
    expect(validSnapshots.every((item) => item.version === 3)).toBe(true);

    // Importing btc86Bare + remaining non-duplicate accounts into receiver wallet
    const snapshotsToImport = [
      validSnapshots[0],
      validSnapshots[1],
      validSnapshots[2],
      validSnapshots[3],
      validSnapshots[5],
      validSnapshots[6],
      validSnapshots[7],
      validSnapshots[8],
      validSnapshots[9],
      validSnapshots[10],
    ];
    const harness = createQrSyncHarness([qrWallet], [qrDevice]);
    const imported = await importPublicAccountSnapshots({
      backgroundApi: harness.backgroundApi,
      snapshots: snapshotsToImport,
      isCurrent: () => true,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(imported.added).toBe(snapshotsToImport.length);
    expect(imported.rejected).toBe(0);
    expect(imported.conflicts).toBe(0);
    expect(harness.forbidden).not.toHaveBeenCalled();

    // Qualified Taproot descriptor also validates cleanly on a fresh receiver
    const taprootHarness = createQrSyncHarness([qrWallet], [qrDevice]);
    const taprootQualifiedResult = await importPublicAccountSnapshots({
      backgroundApi: taprootHarness.backgroundApi,
      snapshots: [validSnapshots[4]],
      isCurrent: () => true,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(taprootQualifiedResult.added).toBe(1);
    expect(taprootQualifiedResult.rejected).toBe(0);

    // Empty pubkey is forbidden for evm/sol/tron in v3
    for (const baseSnapshot of [
      validSnapshots[5],
      validSnapshots[8],
      validSnapshots[10],
    ]) {
      expect(() =>
        normalizePublicAccountSnapshot({
          ...baseSnapshot,
          account: { ...baseSnapshot.account, pub: '' },
        }),
      ).toThrow(OneKeyLocalError);
    }

    // Tampered address mismatching pubkey is rejected during cryptographic validation
    const tamperedEvm: ICloudPublicAccountSnapshot = {
      ...validSnapshots[5],
      account: {
        ...validSnapshots[5].account,
        address: '0x2222222222222222222222222222222222222222',
      },
    };
    const rejectHarness = createQrSyncHarness([qrWallet], [qrDevice]);
    const tamperedResult = await importPublicAccountSnapshots({
      backgroundApi: rejectHarness.backgroundApi,
      snapshots: [tamperedEvm],
      isCurrent: () => true,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(tamperedResult.added).toBe(0);
    expect(tamperedResult.rejected).toBe(1);
  });

  test('excludes mocked, temp, DEV_UNKNOWN_AVATAR_DEVICE_ID, third-party vendor, and non-QR chains', async () => {
    const fixtures = await publicAccountAllChainFixtures();
    const evmBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'evm'),
    );
    const dogeBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'doge'),
    );
    const ltcBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'ltc'),
    );

    const validDevice = makeQrDevice();
    const qaDevice = makeQrDevice({
      id: 'db-device-qa',
      deviceId: DEV_UNKNOWN_AVATAR_DEVICE_ID,
    });
    const thirdPartyDevice = makeQrDevice({
      id: 'db-device-other',
      vendor: 'ledger' as EHardwareVendor,
    });

    const normalQr = makeQrWallet();
    const mockedQr = makeQrWallet({ id: 'qr-mocked', isMocked: true });
    const tempQr = makeQrWallet({ id: 'qr-temp', isTemp: true });
    const qaQr = makeQrWallet({
      id: 'qr-qa-fixture',
      associatedDevice: qaDevice.id,
    });
    const thirdPartyQr = makeQrWallet({
      id: 'qr-third-party',
      associatedDevice: thirdPartyDevice.id,
    });

    expect(isEligibleQrPublicAccountWallet(normalQr, validDevice)).toBe(true);
    expect(isEligibleQrPublicAccountWallet(mockedQr, validDevice)).toBe(false);
    expect(isEligibleQrPublicAccountWallet(tempQr, validDevice)).toBe(false);
    expect(isEligibleQrPublicAccountWallet(qaQr, qaDevice)).toBe(false);
    expect(
      isEligibleQrPublicAccountWallet(thirdPartyQr, thirdPartyDevice),
    ).toBe(false);

    // Unsupported QR chains return undefined from buildPublicAccountSnapshot
    expect(
      buildPublicAccountSnapshot({
        wallet: normalQr,
        account: rebindAccountToWallet(dogeBase.account, normalQr.id),
      }),
    ).toBeUndefined();
    expect(
      buildPublicAccountSnapshot({
        wallet: normalQr,
        account: rebindAccountToWallet(ltcBase.account, normalQr.id),
      }),
    ).toBeUndefined();
    expect(
      buildPublicAccountSnapshot({
        wallet: mockedQr,
        account: rebindAccountToWallet(evmBase.account, mockedQr.id),
      }),
    ).toBeUndefined();
    expect(
      buildPublicAccountSnapshot({
        wallet: tempQr,
        account: rebindAccountToWallet(evmBase.account, tempQr.id),
      }),
    ).toBeUndefined();

    const harness = createQrSyncHarness(
      [mockedQr, tempQr, qaQr, thirdPartyQr, normalQr],
      [validDevice, qaDevice, thirdPartyDevice],
    );
    const manager = new CloudSyncFlowManagerAccount({
      backgroundApi: harness.backgroundApi,
    });

    for (const blockedWallet of [mockedQr, tempQr, qaQr, thirdPartyQr]) {
      const target: ICloudSyncTargetAccount = {
        dataType: EPrimeCloudSyncDataType.Account,
        targetId: rebindAccountToWallet(evmBase.account, blockedWallet.id).id,
        account: rebindAccountToWallet(evmBase.account, blockedWallet.id),
        wallet: blockedWallet,
      };
      expect(await manager.isSupportSync(target)).toBe(false);
    }

    const validTarget: ICloudSyncTargetAccount = {
      dataType: EPrimeCloudSyncDataType.Account,
      targetId: rebindAccountToWallet(evmBase.account, normalQr.id).id,
      account: rebindAccountToWallet(evmBase.account, normalQr.id),
      wallet: normalQr,
    };
    expect(await manager.isSupportSync(validTarget)).toBe(true);

    // When both a QA fixture wallet and a real QR wallet share XFP locally,
    // import skips the QA fixture wallet and imports cleanly into the real QR wallet.
    const snapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: normalQr,
        account: rebindAccountToWallet(evmBase.account, normalQr.id),
      }),
    );
    const qaAndRealHarness = createQrSyncHarness(
      [qaQr, normalQr],
      [qaDevice, validDevice],
    );
    const applied = await importPublicAccountSnapshots({
      backgroundApi: qaAndRealHarness.backgroundApi,
      snapshots: [snapshot],
      isCurrent: () => true,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(applied.added).toBe(1);
    expect(
      qaAndRealHarness.storedAccounts.has(
        rebindAccountToWallet(evmBase.account, normalQr.id).id,
      ),
    ).toBe(true);
    expect(
      qaAndRealHarness.storedAccounts.has(
        rebindAccountToWallet(evmBase.account, qaQr.id).id,
      ),
    ).toBe(false);
  });

  test('keeps out-of-order QR account snapshots unacknowledged when local QR wallet is missing, then replays through ServicePrimeCloudSync._syncToSceneWithLocalSyncItems when QrWallet materializes', async () => {
    const fixtures = await publicAccountAllChainFixtures();
    const solBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'sol'),
    );
    const qrWallet = makeQrWallet();
    const qrDevice = makeQrDevice();
    const qrSolAccount = rebindAccountToWallet(solBase.account, qrWallet.id);
    const snapshot = checkIsDefined(
      buildPublicAccountSnapshot({ wallet: qrWallet, account: qrSolAccount }),
    );

    // Start with NO local QR wallet (Account sync item arrives before QrWallet item)
    const harness = createQrSyncHarness([], []);
    const service = new ServicePrimeCloudSync({
      backgroundApi: harness.backgroundApi,
    });
    try {
      (
        harness.backgroundApi as unknown as {
          servicePrimeCloudSync: ServicePrimeCloudSync;
        }
      ).servicePrimeCloudSync = service;
      jest
        .spyOn(service, 'getSyncCredentialSafe')
        .mockResolvedValue(TEST_CREDENTIAL);
      jest
        .spyOn(service, 'getAllLocalSyncItems')
        .mockImplementation(async () => ({
          items: Array.from(harness.syncPool.values()).map((item) => ({
            ...item,
          })),
        }));
      const publishSpy = jest
        .spyOn(service, 'publishPublicAccountSnapshotStatus')
        .mockResolvedValue(undefined);

      const snapshotId = getPublicAccountSnapshotId(snapshot);
      const rawKey = `Account >> ${snapshotId}`;
      const incoming = await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
        key: service.syncManagers.account.rawKeyToHashKey(rawKey),
        dataTime: 1_750_000_005_000,
        syncCredential: TEST_CREDENTIAL,
        rawDataJson: {
          dataType: EPrimeCloudSyncDataType.Account,
          rawKey,
          payload: {
            accountId: snapshotId,
            name: snapshot.account.name,
            publicAccountSnapshot: snapshot,
          },
        },
      });
      incoming.rawData = '';
      incoming.localSceneUpdated = false;
      incoming.serverUploaded = true;
      harness.syncPool.set(incoming.id, incoming);

      await service._syncToSceneWithLocalSyncItems({
        syncCredential: TEST_CREDENTIAL,
        items: [{ ...incoming }],
      });

      // Must remain unacknowledged (localSceneUpdated: false) and NOT marked rejected
      expect(harness.storedAccounts.size).toBe(0);
      expect(harness.syncPool.get(incoming.id)?.localSceneUpdated).toBe(false);
      expect(publishSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          counts: expect.objectContaining({
            added: 0,
            rejected: 0,
            needsUpdate: 0,
          }),
        }),
      );

      // Batch 2: QrWallet cross-device wallet creation sync is retired (OK-69412).
      // Sending an incoming QrWallet item does not materialize a wallet; once the
      // user adds the QR wallet locally, pending Account items replay cleanly.
      const qrKeyInfo = cloudSyncItemBuilder.buildQrWalletSyncKey({
        deviceType: qrDevice.deviceType,
        rawDeviceId: qrDevice.deviceId,
        passphraseState: qrWallet.passphraseState,
      });
      const incomingQrWallet =
        await cloudSyncItemBuilder.buildSyncItemFromRawDataJson({
          key: qrKeyInfo.key,
          dataTime: 1_750_000_006_000,
          syncCredential: TEST_CREDENTIAL,
          rawDataJson: {
            dataType: EPrimeCloudSyncDataType.QrWallet,
            rawKey: qrKeyInfo.rawKey,
            payload: {
              qrDevice: {
                deviceId: qrDevice.deviceId,
                deviceType: qrDevice.deviceType,
                name: qrDevice.name,
              },
              wallet: {
                name: qrWallet.name,
                xfp: checkIsDefined(qrWallet.xfp),
                airGapAccounts: [],
              },
            },
          },
        });
      incomingQrWallet.rawData = '';
      incomingQrWallet.localSceneUpdated = false;
      incomingQrWallet.serverUploaded = true;
      harness.syncPool.set(incomingQrWallet.id, incomingQrWallet);

      await service._syncToSceneWithLocalSyncItems({
        syncCredential: TEST_CREDENTIAL,
        items: [{ ...incomingQrWallet }],
      });
      expect(harness.storedAccounts.get(qrSolAccount.id)).toBeUndefined();

      // Now the user pairs/imports the QR wallet locally and replays pending items.
      harness.wallets.push(qrWallet);
      harness.devices.set(qrDevice.id, qrDevice);
      await service._syncToSceneWithLocalSyncItems({
        syncCredential: TEST_CREDENTIAL,
        items: [{ ...incoming }],
      });

      expect(harness.storedAccounts.get(qrSolAccount.id)?.address).toBe(
        qrSolAccount.address,
      );
      expect(harness.syncPool.get(incoming.id)?.localSceneUpdated).toBe(true);
      expect(publishSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          counts: expect.objectContaining({
            added: 1,
            rejected: 0,
            needsUpdate: 0,
          }),
        }),
      );
    } finally {
      service._startServerSyncFlowForItemsDebounced?.cancel?.();
    }
  });

  test('supports full QR Account CRUD in CloudSyncFlowManagerAccount: create, rename update, sticky tombstone delete, and explicit re-creation revival', async () => {
    const fixtures = await publicAccountAllChainFixtures();
    const tronBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'tron'),
    );

    const senderDevice = makeQrDevice({ id: 'db-device-sender' });
    const senderWallet = makeQrWallet({
      id: 'qr-sender',
      associatedDevice: senderDevice.id,
    });
    const senderAccount = rebindAccountToWallet(
      { ...tronBase.account, name: 'TRON Vault 0' },
      senderWallet.id,
    );

    const receiverDevice = makeQrDevice({ id: 'db-device-receiver' });
    const receiverWallet = makeQrWallet({
      id: 'qr-receiver',
      associatedDevice: receiverDevice.id,
    });
    const expectedReceiverAccountId = rebindAccountToWallet(
      senderAccount,
      receiverWallet.id,
    ).id;

    const senderHarness = createQrSyncHarness([senderWallet], [senderDevice]);
    senderHarness.storedAccounts.set(senderAccount.id, senderAccount);
    const senderManager = new CloudSyncFlowManagerAccount({
      backgroundApi: senderHarness.backgroundApi,
    });

    const receiverHarness = createQrSyncHarness(
      [receiverWallet],
      [receiverDevice],
    );
    const receiverManager = new CloudSyncFlowManagerAccount({
      backgroundApi: receiverHarness.backgroundApi,
    });

    // 1. CREATE: build initial sync item on sender and replay on receiver
    const initItems = await senderManager.buildInitSyncDBItems({
      dbRecords: [senderAccount],
      allDevices: [senderDevice],
      initDataTime: PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(initItems).toHaveLength(1);
    const createdItem = { ...initItems[0], serverUploaded: true };
    senderHarness.syncPool.set(createdItem.id, createdItem);

    const receiverCreateItem = { ...createdItem, localSceneUpdated: false };
    receiverHarness.syncPool.set(receiverCreateItem.id, receiverCreateItem);
    await receiverManager.syncToScene({
      syncCredential: TEST_CREDENTIAL,
      items: [{ ...receiverCreateItem }],
    });
    expect(
      receiverHarness.storedAccounts.get(expectedReceiverAccountId)?.name,
    ).toBe('TRON Vault 0');
    expect(
      receiverHarness.syncPool.get(receiverCreateItem.id)?.localSceneUpdated,
    ).toBe(true);

    // 2. UPDATE: rename account on sender -> apply on receiver
    const renamedAccount: IDBAccount = {
      ...senderAccount,
      name: 'TRON Cold Treasury',
    };
    senderHarness.storedAccounts.set(renamedAccount.id, renamedAccount);
    const updatedBuilt = checkIsDefined(
      await senderManager.buildSyncItem({
        target: {
          dataType: EPrimeCloudSyncDataType.Account,
          targetId: renamedAccount.id,
          account: renamedAccount,
          wallet: senderWallet,
          dbDevice: senderDevice,
        },
        syncCredential: TEST_CREDENTIAL,
        dataTime: undefined,
        isDeleted: false,
      }),
    );
    const updatedItem = { ...updatedBuilt, serverUploaded: true };
    senderHarness.syncPool.set(updatedItem.id, updatedItem);

    const receiverUpdateItem = { ...updatedItem, localSceneUpdated: false };
    receiverHarness.syncPool.set(receiverUpdateItem.id, receiverUpdateItem);
    await receiverManager.syncToScene({
      syncCredential: TEST_CREDENTIAL,
      items: [{ ...receiverUpdateItem }],
    });
    expect(
      receiverHarness.storedAccounts.get(expectedReceiverAccountId)?.name,
    ).toBe('TRON Cold Treasury');

    // 3. DELETE: delete account on sender -> sticky tombstone removes on receiver and blocks init resurrection
    const tombstoneBuilt = checkIsDefined(
      await senderManager.buildSyncItem({
        target: {
          dataType: EPrimeCloudSyncDataType.Account,
          targetId: renamedAccount.id,
          account: renamedAccount,
          wallet: senderWallet,
          dbDevice: senderDevice,
        },
        syncCredential: TEST_CREDENTIAL,
        dataTime: undefined,
        isDeleted: true,
      }),
    );
    // Under wallet-accounts-v4, the outer aggregate record stays live while
    // the deleted account is represented as an internal minimal tombstone.
    expect(tombstoneBuilt.isDeleted).toBe(false);
    const tombstoneItem = { ...tombstoneBuilt, serverUploaded: true };
    senderHarness.syncPool.set(tombstoneItem.id, tombstoneItem);

    const receiverTombstone = { ...tombstoneItem, localSceneUpdated: false };
    receiverHarness.syncPool.set(receiverTombstone.id, receiverTombstone);
    await receiverManager.syncToScene({
      syncCredential: TEST_CREDENTIAL,
      items: [{ ...receiverTombstone }],
    });
    expect(receiverHarness.storedAccounts.has(expectedReceiverAccountId)).toBe(
      false,
    );
    expect(
      receiverHarness.syncPool.get(receiverTombstone.id)?.localSceneUpdated,
    ).toBe(true);

    // Full scan skips wallets that already have a wallet-accounts-v4 item for this space.
    const rescanItems = await senderManager.buildInitSyncDBItems({
      dbRecords: [renamedAccount],
      allDevices: [senderDevice],
      initDataTime: PRIME_CLOUD_SYNC_CREATE_GENESIS_TIME,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(rescanItems).toHaveLength(0);

    // 4. EXPLICIT RE-CREATION REVIVAL: user re-adds the deleted QR account into wallet-accounts-v4
    const revivedItem = checkIsDefined(
      await senderManager.buildSyncItem({
        target: {
          dataType: EPrimeCloudSyncDataType.Account,
          targetId: renamedAccount.id,
          account: renamedAccount,
          wallet: senderWallet,
          dbDevice: senderDevice,
        },
        syncCredential: TEST_CREDENTIAL,
        dataTime: undefined,
        isDeleted: false,
      }),
    );
    const revived = { item: revivedItem, name: renamedAccount.name };
    expect(revived.item.isDeleted).toBe(false);
    expect(checkIsDefined(revived.item.dataTime)).toBeGreaterThan(
      checkIsDefined(tombstoneItem.dataTime),
    );

    const receiverRevived = {
      ...revived.item,
      serverUploaded: true,
      localSceneUpdated: false,
    };
    receiverHarness.syncPool.set(receiverRevived.id, receiverRevived);
    await receiverManager.syncToScene({
      syncCredential: TEST_CREDENTIAL,
      items: [{ ...receiverRevived }],
    });
    expect(
      receiverHarness.storedAccounts.get(expectedReceiverAccountId)?.name,
    ).toBe('TRON Cold Treasury');
  });

  test('exports mobile Realm-persisted QR accounts (SIMPLE addresses: {}, BTC xpubSegwit: "", relPath: null) while keeping incoming v3 validation strict', async () => {
    const fixtures = await publicAccountAllChainFixtures();
    const btcBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'btc'),
    );
    const evmBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'evm'),
    );
    const solBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'sol'),
    );
    const tronBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'tron'),
    );

    const qrWallet = makeQrWallet();
    const btcNetwork = getBtcForkNetwork('btc');
    const baseBtcXpub = checkIsDefined(
      'xpub' in btcBase.account ? btcBase.account.xpub : undefined,
    );
    const segwitXpub84 = convertBtcForkXpub({
      btcForkNetwork: btcNetwork,
      addressEncoding: EAddressEncodings.P2WPKH,
      xpub: baseBtcXpub,
    });
    const child84 = getBip32FromBase58({
      network: btcNetwork,
      key: segwitXpub84,
    }).derivePath('0/0');
    const address84 = checkIsDefined(
      payments.p2wpkh({ network: btcNetwork, pubkey: child84.publicKey })
        .address,
    );

    // Simulate RealmSchemaAccount.record outputs on iOS/Android
    const realmEvm = {
      ...rebindAccountToWallet(evmBase.account, qrWallet.id),
      addresses: {},
      relPath: null as unknown as undefined,
      createAtNetwork: null as unknown as undefined,
    } satisfies IDBAccount;
    const realmSol = {
      ...rebindAccountToWallet(solBase.account, qrWallet.id),
      addresses: {},
      relPath: null as unknown as undefined,
    } satisfies IDBAccount;
    const realmTron = {
      ...rebindAccountToWallet(tronBase.account, qrWallet.id),
      addresses: {},
      relPath: null as unknown as undefined,
    } satisfies IDBAccount;
    const realmBtc84: IDBAccount = {
      id: accountUtils.buildHDAccountId({
        walletId: qrWallet.id,
        path: "m/84'/0'/0'",
        isUtxo: true,
      }),
      indexedAccountId: accountUtils.buildIndexedAccountId({
        walletId: qrWallet.id,
        index: 0,
      }),
      name: 'BTC 84 Realm',
      impl: 'btc',
      type: EDBAccountType.UTXO,
      coinType: '0',
      path: "m/84'/0'/0'",
      pathIndex: 0,
      template: "m/84'/0'/$$INDEX$$'/0/0",
      relPath: '0/0',
      pub: child84.publicKey.toString('hex'),
      xpub: segwitXpub84,
      xpubSegwit: '',
      address: address84,
      addresses: { '0/0': address84 },
      customAddresses: {},
      findAddresses: {},
      createAtNetwork: 'btc--0',
      networks: ['btc--0'],
    };

    const exportedEvm = checkIsDefined(
      buildPublicAccountSnapshot({ wallet: qrWallet, account: realmEvm }),
    );
    const exportedSol = checkIsDefined(
      buildPublicAccountSnapshot({ wallet: qrWallet, account: realmSol }),
    );
    const exportedTron = checkIsDefined(
      buildPublicAccountSnapshot({ wallet: qrWallet, account: realmTron }),
    );
    const exportedBtc84 = checkIsDefined(
      buildPublicAccountSnapshot({ wallet: qrWallet, account: realmBtc84 }),
    );

    expect(exportedEvm.account.addresses).toBeUndefined();
    expect(exportedSol.account.addresses).toBeUndefined();
    expect(exportedTron.account.addresses).toBeUndefined();
    expect(exportedBtc84.account.xpubSegwit).toBeUndefined();
    expect(exportedBtc84.account.addresses).toEqual({ '0/0': address84 });

    // Incoming wire decoder must STILL reject raw SIMPLE `addresses: {}` and empty `xpubSegwit: ""`
    expect(() =>
      normalizePublicAccountSnapshot({
        ...exportedEvm,
        account: { ...exportedEvm.account, addresses: {} },
      }),
    ).toThrow(OneKeyLocalError);
    expect(() =>
      normalizePublicAccountSnapshot({
        ...exportedBtc84,
        account: { ...exportedBtc84.account, xpubSegwit: '' },
      }),
    ).toThrow(OneKeyLocalError);
  });

  test('verifies QR snapshots against local wallet airGapAccountsInfo trust anchors while allowing uncovered paths', async () => {
    const fixtures = await publicAccountAllChainFixtures();
    const btcBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'btc'),
    );
    const solBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'sol'),
    );
    const tronBase = checkIsDefined(
      fixtures.find((item) => item.impl === 'tron'),
    );

    const btcNetwork = getBtcForkNetwork('btc');
    const baseBtcXpub = checkIsDefined(
      'xpub' in btcBase.account ? btcBase.account.xpub : undefined,
    );
    const standardBtcXpub = convertBtcForkXpub({
      btcForkNetwork: btcNetwork,
      addressEncoding: EAddressEncodings.P2PKH,
      xpub: baseBtcXpub,
    });
    const segwitXpub = convertBtcForkXpub({
      btcForkNetwork: btcNetwork,
      addressEncoding: EAddressEncodings.P2WPKH,
      xpub: baseBtcXpub,
    });
    const btcChild0 = getBip32FromBase58({
      network: btcNetwork,
      key: segwitXpub,
    }).derivePath('0/0');
    const btcAddress0 = checkIsDefined(
      payments.p2wpkh({ network: btcNetwork, pubkey: btcChild0.publicKey })
        .address,
    );

    // Use standardBtcXpub as an EVM account-level xpub at m/44'/60'/0' to test child derivation 0/2
    const evmParentXpub = standardBtcXpub;
    const evmChild2 = getBip32FromBase58({
      network: btcNetwork,
      key: evmParentXpub,
    }).derivePath('0/2');
    const evmChild2PubHex = Buffer.from(evmChild2.publicKey).toString('hex');
    const evmNetworkInfo = {
      ...(await getVaultSettingsNetworkInfo({ networkId: 'evm--1' })),
      networkId: 'evm--1',
      networkImpl: 'evm',
      networkChainCode: 'eth',
      chainId: '1',
      isTestnet: false,
    };
    const evmDerived2 = await coreChainApi.evm.hd.getAddressFromPublic({
      networkInfo: evmNetworkInfo,
      publicKey: evmChild2PubHex,
    });

    const localAirGapAccounts: IQrWalletAirGapAccount[] = [
      {
        chain: 'BTC',
        note: 'Native SegWit',
        path: "m/84'/0'/0'",
        publicKey: Buffer.from(
          getBip32FromBase58({ network: btcNetwork, key: standardBtcXpub })
            .publicKey,
        ).toString('hex'),
        // Device exports standard xpub prefix while snapshot carries SLIP-132 SegWit xpub
        extendedPublicKey: standardBtcXpub,
        xfp: '12345678',
        chainCode: '',
        extra: { okx: { chainId: 0 } },
      },
      {
        chain: 'ETH',
        note: 'Standard',
        path: "m/44'/60'/0'",
        publicKey: Buffer.from(
          getBip32FromBase58({ network: btcNetwork, key: evmParentXpub })
            .publicKey,
        ).toString('hex'),
        extendedPublicKey: evmParentXpub,
        xfp: '12345678',
        chainCode: '',
        extra: { okx: { chainId: 0 } },
      },
      {
        chain: 'SOL',
        note: 'BIP44Root',
        path: "m/44'/501'/0'/0'",
        publicKey: checkIsDefined(solBase.account.pub),
        xfp: '12345678',
        chainCode: '',
        extra: { okx: { chainId: 0 } },
      },
    ];

    const qrDevice = makeQrDevice();
    const anchoredWallet = makeQrWallet({
      airGapAccountsInfoRaw: JSON.stringify({ accounts: localAirGapAccounts }),
    });

    const matchingBtcSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: anchoredWallet,
        account: {
          id: accountUtils.buildHDAccountId({
            walletId: anchoredWallet.id,
            path: "m/84'/0'/0'",
            isUtxo: true,
          }),
          indexedAccountId: accountUtils.buildIndexedAccountId({
            walletId: anchoredWallet.id,
            index: 0,
          }),
          name: 'BTC Anchored',
          impl: 'btc',
          type: EDBAccountType.UTXO,
          coinType: '0',
          path: "m/84'/0'/0'",
          pathIndex: 0,
          template: "m/84'/0'/$$INDEX$$'/0/0",
          relPath: '0/0',
          pub: btcChild0.publicKey.toString('hex'),
          xpub: segwitXpub,
          address: btcAddress0,
          addresses: { '0/0': btcAddress0 },
          createAtNetwork: 'btc--0',
          networks: ['btc--0'],
        },
      }),
    );

    const matchingEvmChild2Snapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: anchoredWallet,
        account: {
          id: accountUtils.buildHDAccountId({
            walletId: anchoredWallet.id,
            path: "m/44'/60'/0'/0/2",
          }),
          indexedAccountId: accountUtils.buildIndexedAccountId({
            walletId: anchoredWallet.id,
            index: 2,
          }),
          name: 'EVM #3',
          impl: 'evm',
          type: EDBAccountType.SIMPLE,
          coinType: '60',
          path: "m/44'/60'/0'/0/2",
          pathIndex: 2,
          template: "m/44'/60'/0'/0/$$INDEX$$",
          pub: evmChild2PubHex,
          address: evmDerived2.address,
          createAtNetwork: 'evm--1',
          networks: ['evm--1'],
        },
      }),
    );

    const matchingSolSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: anchoredWallet,
        account: rebindAccountToWallet(solBase.account, anchoredWallet.id),
      }),
    );

    // Uncovered path (TRON is not in localAirGapAccounts yet) must continue to import cleanly
    const uncoveredTronSnapshot = checkIsDefined(
      buildPublicAccountSnapshot({
        wallet: anchoredWallet,
        account: rebindAccountToWallet(tronBase.account, anchoredWallet.id),
      }),
    );

    const positiveHarness = createQrSyncHarness([anchoredWallet], [qrDevice]);
    const positiveResult = await importPublicAccountSnapshots({
      backgroundApi: positiveHarness.backgroundApi,
      snapshots: [
        matchingBtcSnapshot,
        matchingEvmChild2Snapshot,
        matchingSolSnapshot,
        uncoveredTronSnapshot,
      ],
      isCurrent: () => true,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(positiveResult.added).toBe(4);
    expect(positiveResult.rejected).toBe(0);

    // Build self-consistent attacker key pairs (valid pubkey -> address match,
    // but NOT derived from the local hardware wallet's airGapAccountsInfo!)
    const attackerSecpPubHex = Buffer.from(
      secp256k1.getPublicKey('22'.repeat(32), true),
    ).toString('hex');
    const attackerEvmDerived = await coreChainApi.evm.hd.getAddressFromPublic({
      networkInfo: evmNetworkInfo,
      publicKey: attackerSecpPubHex,
    });
    const forgedEvmChild2Snapshot: ICloudPublicAccountSnapshot =
      normalizePublicAccountSnapshot({
        ...matchingEvmChild2Snapshot,
        account: {
          ...matchingEvmChild2Snapshot.account,
          pub: attackerSecpPubHex,
          address: attackerEvmDerived.address,
        },
      });

    // Different valid BIP32 depth-3 index-0 xpub (PUBLIC_ACCOUNT_TEST_XFP suffix)
    const attackerXpub = PUBLIC_ACCOUNT_TEST_XFP.split('--')[1];
    const attackerSegwitXpub = convertBtcForkXpub({
      btcForkNetwork: btcNetwork,
      addressEncoding: EAddressEncodings.P2WPKH,
      xpub: attackerXpub,
    });
    const attackerBtcChild0 = getBip32FromBase58({
      network: btcNetwork,
      key: attackerSegwitXpub,
    }).derivePath('0/0');
    const attackerBtcAddress0 = checkIsDefined(
      payments.p2wpkh({
        network: btcNetwork,
        pubkey: attackerBtcChild0.publicKey,
      }).address,
    );
    const forgedBtcSnapshot: ICloudPublicAccountSnapshot =
      normalizePublicAccountSnapshot({
        ...matchingBtcSnapshot,
        account: {
          ...matchingBtcSnapshot.account,
          xpub: attackerSegwitXpub,
          pub: attackerBtcChild0.publicKey.toString('hex'),
          address: attackerBtcAddress0,
          addresses: { '0/0': attackerBtcAddress0 },
        },
      });

    // Different valid Ed25519 Solana key pair (RFC8032 public vector)
    const attackerSolPubHex =
      '3b6a27bcceb6a42d62a3a8d02a6f0d73653215771de243a63ac048a18b59da29';
    const attackerSolAddress = bs58.encode(
      Buffer.from(attackerSolPubHex, 'hex'),
    );
    const forgedSolSnapshot: ICloudPublicAccountSnapshot =
      normalizePublicAccountSnapshot({
        ...matchingSolSnapshot,
        account: {
          ...matchingSolSnapshot.account,
          pub: attackerSolAddress,
          address: attackerSolAddress,
        },
      });

    const negativeHarness = createQrSyncHarness([anchoredWallet], [qrDevice]);
    const negativeResult = await importPublicAccountSnapshots({
      backgroundApi: negativeHarness.backgroundApi,
      snapshots: [
        forgedEvmChild2Snapshot,
        forgedBtcSnapshot,
        forgedSolSnapshot,
      ],
      isCurrent: () => true,
      syncCredential: TEST_CREDENTIAL,
    });
    expect(negativeResult.added).toBe(0);
    expect(negativeResult.rejected).toBe(3);
  });
});
