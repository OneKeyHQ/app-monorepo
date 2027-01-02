/* eslint-disable import/first */

import 'fake-indexeddb/auto';

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  backgroundMethodForDev:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
  toastIfError:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/core/src/secret', () => {
  const actual = jest.requireActual<typeof import('@onekeyhq/core/src/secret')>(
    '@onekeyhq/core/src/secret',
  );
  return {
    ...actual,
    decryptRevealableSeed: jest.fn(),
    encryptRevealableSeed: jest.fn(),
    ensureSensitiveTextEncoded: jest.fn(),
    mnemonicFromEntropy: jest.fn(),
    mnemonicToRevealableSeed: jest.fn(),
    revealEntropyToMnemonic: jest.fn(),
    validateMnemonic: jest.fn(() => true),
  };
});

const mockNonDbKdfParams = {
  kdfBackend: 'webcrypto' as const,
  enablePbkdf2Cache: true,
};

jest.mock('@onekeyhq/shared/src/appCrypto/modules/pbkdf2', () => ({
  getPbkdf2KdfParamsForNonDbTx: jest.fn(() => mockNonDbKdfParams),
  getPbkdf2KdfParamsForNonDbTxNoCache: jest.fn(),
  getPbkdf2InvocationByProbeId: jest.fn(),
  clearPbkdf2InvocationByProbeId: jest.fn(),
  getPbkdf2BackendForCurrentPlatform: jest.fn(),
  isWebCryptoPbkdf2Supported: jest.fn(),
}));

jest.mock('@onekeyhq/shared/src/utils/timerUtils', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/utils/timerUtils')
  >('@onekeyhq/shared/src/utils/timerUtils');
  return {
    __esModule: true,
    default: {
      ...actual.default,
      wait: jest.fn(async () => undefined),
    },
  };
});

jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    addAccountsToWallet: jest.fn(),
    clearStoreCachedData: jest.fn(),
    createHDWallet: jest.fn(),
    getAllWallets: jest.fn(),
    getCredentialInner: jest.fn(),
    getWalletSafe: jest.fn(),
    removeWallet: jest.fn(),
    updateWalletsHashAndXfp: jest.fn(),
  },
}));

jest.mock('../../dbs/simple/simpleDb', () => ({
  __esModule: true,
  default: {
    botWallet: {
      getBotWalletsForParent: jest.fn(),
      removeMetadata: jest.fn(),
    },
  },
}));

jest.mock('../../states/jotai/atoms', () => {
  const actual = jest.requireActual<typeof import('../../states/jotai/atoms')>(
    '../../states/jotai/atoms',
  );
  return {
    ...actual,
    devSettingsPersistAtom: {
      get: jest.fn(async () => ({ enabled: false, settings: {} })),
      set: jest.fn(),
    },
  };
});

jest.mock('../ServiceKeylessWallet/utils/keylessSyncCredentialStorage', () => ({
  __esModule: true,
  default: {
    saveCredential: jest.fn(),
    getCredential: jest.fn(),
    removeAllCredentials: jest.fn(),
  },
}));

jest.mock('../ServicePrimeCloudSync/keylessCloudSyncUtils', () => ({
  __esModule: true,
  default: {
    deriveKeylessCredential: jest.fn(),
  },
}));

import {
  decryptRevealableSeed,
  encryptRevealableSeed,
  mnemonicFromEntropy,
  mnemonicToRevealableSeed,
  revealEntropyToMnemonic,
} from '@onekeyhq/core/src/secret';
import appGlobals from '@onekeyhq/shared/src/appGlobals';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { WALLET_TYPE_EXTERNAL } from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { withKeylessWebLoginGuard } from '@onekeyhq/shared/src/keylessWallet/keylessWebUtils';
import { ECoreApiExportedSecretKeyType } from '@onekeyhq/shared/src/types/coreEnums';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';
import type { IExternalConnectWalletResult } from '@onekeyhq/shared/types/externalWallet.types';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import { LocalDbIndexed } from '../../dbs/local/indexed/LocalDbIndexed';
import localDb from '../../dbs/local/localDb';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import simpleDb from '../../dbs/simple/simpleDb';
import {
  identityLifecycleMutex,
  resetIdentityRecoveryStateForTest,
} from '../ServiceIdentityExit/identityLifecycleMutex';
import keylessSyncCredentialStorage from '../ServiceKeylessWallet/utils/keylessSyncCredentialStorage';
import keylessCloudSyncUtils from '../ServicePrimeCloudSync/keylessCloudSyncUtils';

import { createKeylessWalletRemovalCapability } from './keylessWalletRemovalCapability';
import ServiceAccount from './ServiceAccount';

import type { IDBWallet } from '../../dbs/local/types';

const expectedIdentity = {
  walletId: 'hd-keyless-1',
  keylessOwnerId: 'owner-1',
  keylessProvider: EOAuthSocialLoginProvider.Google,
  socialUserIdHash: 'social-hash-1',
};

const keylessWallet = {
  id: expectedIdentity.walletId,
  name: 'Keyless wallet',
  type: 'hd',
  backuped: true,
  accounts: [],
  nextIds: {},
  walletNo: 1,
  isKeyless: true,
  keylessDetailsInfo: {
    keylessOwnerId: expectedIdentity.keylessOwnerId,
    keylessProvider: expectedIdentity.keylessProvider,
    socialUserIdHash: expectedIdentity.socialUserIdHash,
  },
} as IDBWallet;

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

async function withIndexedDBCommitMode(
  mode: 'explicit' | 'automatic',
  run: () => Promise<void>,
) {
  const original = Object.getOwnPropertyDescriptor(
    IDBTransaction.prototype,
    'commit',
  );
  if (mode === 'explicit' || !original) return run();
  Object.defineProperty(IDBTransaction.prototype, 'commit', {
    configurable: true,
    value: undefined,
  });
  try {
    await run();
  } finally {
    Object.defineProperty(IDBTransaction.prototype, 'commit', original);
  }
}

describe('ServiceAccount public key export', () => {
  const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
  const { publicKey, xpub } = ECoreApiExportedSecretKeyType;
  const accountId = `${keylessWallet.id}--btc`;
  const networkId = 'btc--0';
  const exportParams = {
    networkId,
    accountName: undefined,
    exportType: 'publicKey',
    deriveType: 'default',
    accountId: undefined,
    indexedAccountId: `${keylessWallet.id}--0`,
  } as const;

  function setup(phase: EKeylessSunsetPhase, id = accountId) {
    const getConfig = jest.fn(async () => ({ phase }));
    const prompt = jest.fn(async () => ({}));
    const account = { id, pub: 'test-public', xpub: 'test-extended' };
    const resolveId = jest.fn(async () => id);
    const getAccount = jest.fn(async () => account);
    const service = Object.assign(
      Object.create(ServiceAccount.prototype) as ServiceAccount,
      {
        backgroundApi: {
          serviceSetting: { getEffectiveKeylessSunsetConfig: getConfig },
          servicePassword: { promptPasswordVerifyByAccount: prompt },
        },
        getDbAccountIdFromIndexedAccountId: resolveId,
        getDBAccountSafe: async () => account,
        getNetworkSupportedExportKeyTypes: async () => [xpub],
        getAccount,
      },
    );
    const exportKey = (keyType: ECoreApiExportedSecretKeyType) =>
      service.exportAccountPublicKey({ accountId: id, networkId, keyType });
    return { service, exportKey, getConfig, prompt, resolveId, getAccount };
  }

  it.each([RecoveryOnly, Retired])(
    'blocks direct and indexed exports before verification in %s',
    async (phase) => {
      const { service, exportKey, prompt, resolveId, getAccount } =
        setup(phase);
      await expect(
        service.exportAccountKeysByType(exportParams),
      ).resolves.toBeUndefined();
      await expect(exportKey(publicKey)).resolves.toBeUndefined();
      await expect(exportKey(xpub)).resolves.toBeUndefined();
      expect(resolveId).not.toHaveBeenCalled();
      expect(prompt).not.toHaveBeenCalled();
      expect(getAccount).not.toHaveBeenCalled();
    },
  );

  it('keeps indexed xpub export behind password verification while active', async () => {
    const { service, prompt } = setup(Active);
    await expect(service.exportAccountKeysByType(exportParams)).resolves.toBe(
      'test-extended',
    );
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it.each([
    [accountId, Active],
    ['hd-1--btc', RecoveryOnly],
    ['hd-1--btc', Retired],
    ['hd-bot--hd-keyless-1--0--btc', Retired],
  ] as const)(
    'keeps public key and xpub available for %s in %s',
    async (id, phase) => {
      const { exportKey, getConfig, prompt } = setup(phase, id);
      await expect(exportKey(publicKey)).resolves.toBe('test-public');
      await expect(exportKey(xpub)).resolves.toBe('test-extended');
      expect(prompt).toHaveBeenCalledTimes(2);
      if (id !== accountId) expect(getConfig).not.toHaveBeenCalled();
    },
  );

  it('withholds the result if sunset starts during verification', async () => {
    const { exportKey, getConfig, prompt } = setup(Active);
    prompt.mockImplementationOnce(async () => {
      getConfig.mockResolvedValue({ phase: Retired });
      return {};
    });
    await expect(exportKey(publicKey)).resolves.toBeUndefined();
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it('does not export if the effective phase cannot be read', async () => {
    const { exportKey, getConfig, prompt } = setup(Active);
    getConfig.mockRejectedValueOnce(new Error('unavailable'));
    await expect(exportKey(xpub)).resolves.toBeUndefined();
    expect(prompt).not.toHaveBeenCalled();
  });
});

describe('ServiceAccount web Keyless account persistence', () => {
  const { Active, RecoveryOnly, Retired } = EKeylessSunsetPhase;
  const { Wallet, Account } = ELocalDBStoreNames;
  const wallet = { name: Wallet, id: WALLET_TYPE_EXTERNAL } as const;
  const mockDb = jest.mocked(localDb);
  const connectResult: IExternalConnectWalletResult = {
    connectionInfo: { evmInjected: { global: 'ethereum', name: 'OneKey' } },
    accountInfo: {
      addresses: { 'evm--1': '0x1234' },
      createAtNetwork: 'evm--1',
      networkIds: ['evm--1'],
      impl: 'evm',
      name: 'OneKey',
    },
    notSupportedNetworkIds: undefined,
  };
  const accountId = accountUtils.buildExternalAccountId({
    connectionInfo: connectResult.connectionInfo,
    wcSessionTopic: undefined,
  });
  const account = { name: Account, id: accountId } as const;

  function setupIndexedDB(prepare?: () => Promise<void>) {
    jest.replaceProperty(globalThis, 'indexedDB', new IDBFactory());
    jest.replaceProperty(appGlobals, '$backgroundApiProxy', {
      serviceKeylessCloudSync: {
        hydrateKeylessSyncCredentialFromStorageIfNeeded: async () => undefined,
      },
    } as unknown as typeof appGlobals.$backgroundApiProxy);
    const db = new LocalDbIndexed();
    // The test background has no locale initializer for singleton wallet names.
    jest
      .spyOn(db, 'refillWalletInfo')
      .mockImplementation(async ({ wallet: record }) => record);
    const syncManager = {
      buildExistingSyncItemsInfo: async () => {
        await prepare?.();
        return { existingSyncItems: [], newSyncItems: [] };
      },
      txWithSyncFlowOfDBRecordCreating: async ({
        runDbTxFn,
      }: {
        runDbTxFn: () => Promise<unknown>;
      }) => runDbTxFn(),
    };
    Object.assign(db, {
      backgroundApi: {
        servicePrimeCloudSync: { syncManagers: { account: syncManager } },
      },
    });
    mockDb.addAccountsToWallet.mockImplementationOnce(
      db.addAccountsToWallet.bind(db),
    );
    return db;
  }

  function setup(phase: EKeylessSunsetPhase = Active) {
    const serviceSetting = {
      getEffectiveKeylessSunsetConfig: jest.fn(async () => ({ phase })),
      getEffectiveKeylessSunsetConfigSync: jest.fn(() => ({ phase })),
    };
    const clear = jest.fn(async () => undefined);
    const service = Object.assign(
      Object.create(ServiceAccount.prototype) as ServiceAccount,
      {
        backgroundApi: {
          serviceSetting,
          serviceDappSide: { clearExternalAccountsDisconnected: clear },
        },
      },
    );
    const save = (isCurrent = () => true) =>
      withKeylessWebLoginGuard(isCurrent, (webKeylessLoginId) =>
        service.addExternalAccount({ connectResult, webKeylessLoginId }),
      );
    const emit = jest.spyOn(appEventBus, 'emit');
    return { service, serviceSetting, save, clear, emit };
  }

  afterEach(() => {
    mockDb.addAccountsToWallet.mockReset();
    jest.restoreAllMocks();
  });

  it.each([Retired, RecoveryOnly])(
    'declines a Keyless login before database preparation in %s',
    async (phase) => {
      const { save, clear, emit } = setup(phase);
      await expect(save()).resolves.toBeUndefined();
      expect(mockDb.addAccountsToWallet.mock.calls).toHaveLength(0);
      expect(clear).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['retired during preparation', 'explicit'],
    ['retired after insert', 'explicit'],
    ['retired after insert', 'automatic'],
    ['cancelled after insert', 'explicit'],
  ] as const)(
    'leaves no account, wallet mutation or connection effects when %s (%s commit)',
    async (scenario, mode) => {
      const { save, serviceSetting, clear, emit } = setup();
      const preparing = createDeferred();
      const resume = createDeferred();
      const db = setupIndexedDB(() => {
        preparing.resolve();
        return resume.promise;
      });
      const before = await db.getRecordById(wallet);
      const retire = () =>
        serviceSetting.getEffectiveKeylessSunsetConfigSync.mockReturnValue({
          phase: Retired,
        });
      let current = true;
      const aborted = jest.fn();
      const insert = db.txAddRecords.bind(db);
      const write = jest
        .spyOn(db, 'txAddRecords')
        .mockImplementation(async (params) => {
          const result = await insert(params);
          if (params.name === Account) {
            params.tx.stores?.[Account].transaction.addEventListener(
              'abort',
              aborted,
            );
            if (scenario === 'retired after insert') retire();
            if (scenario === 'cancelled after insert') current = false;
          }
          return result;
        });
      await withIndexedDBCommitMode(mode, async () => {
        const saving = save(() => current);
        await preparing.promise;
        if (scenario === 'retired during preparation') retire();
        resume.resolve();
        await expect(saving).resolves.toBeUndefined();
      });
      const writes = scenario === 'retired during preparation' ? 0 : 1;
      expect(write).toHaveBeenCalledTimes(writes);
      expect(aborted).toHaveBeenCalledTimes(writes);
      expect(clear).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalledWith(
        EAppEventBusNames.AccountUpdate,
        undefined,
      );
      expect(emit).not.toHaveBeenCalledWith(
        EAppEventBusNames.AddDBAccountsToWallet,
        expect.anything(),
      );
      const reopened = new LocalDbIndexed();
      const { records } = await reopened.getRecordsByIds({
        name: Account,
        ids: [accountId],
      });
      expect(records[0]).toBeFalsy();
      await expect(reopened.getRecordById(wallet)).resolves.toEqual(before);
    },
  );

  it('propagates database errors without reporting a successful login', async () => {
    const { save, clear, emit } = setup();
    const error = new OneKeyLocalError('Database write failed');
    mockDb.addAccountsToWallet.mockRejectedValueOnce(error);
    await expect(save()).rejects.toBe(error);
    expect(clear).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it.each(['active Keyless', 'ordinary external during retirement'])(
    'keeps successful %s connections',
    async (scenario) => {
      const ordinary = scenario === 'ordinary external during retirement';
      const { service, serviceSetting, save, clear, emit } = setup(
        ordinary ? Retired : Active,
      );
      setupIndexedDB();
      const result = ordinary
        ? await service.addExternalAccount({ connectResult })
        : await save();
      expect(result?.accounts[0].id).toBe(accountId);
      const reopened = new LocalDbIndexed();
      await expect(reopened.getRecordById(account)).resolves.toMatchObject({
        id: accountId,
        connectedAddresses: connectResult.accountInfo.addresses,
      });
      await expect(reopened.getRecordById(wallet)).resolves.toMatchObject({
        accounts: [accountId],
      });
      expect(mockDb.addAccountsToWallet.mock.calls).toHaveLength(1);
      expect(clear).toHaveBeenCalledWith({ accountIds: [accountId] });
      expect(emit).toHaveBeenCalledWith(
        EAppEventBusNames.AccountUpdate,
        undefined,
      );
      if (ordinary) {
        expect(
          serviceSetting.getEffectiveKeylessSunsetConfig,
        ).not.toHaveBeenCalled();
        expect(
          serviceSetting.getEffectiveKeylessSunsetConfigSync,
        ).not.toHaveBeenCalled();
        expect(mockDb.addAccountsToWallet.mock.calls[0][0]).not.toHaveProperty(
          'assertCanCommit',
        );
      }
    },
  );
});

describe('ServiceAccount Keyless removal phase', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetIdentityRecoveryStateForTest('ready');
  });

  afterEach(() => {
    jest.mocked(localDb).removeWallet.mockReset();
    jest.restoreAllMocks();
  });

  test('encrypts a new HD seed with the non-transaction KDF backend before persistence', async () => {
    const callOrder: string[] = [];
    const revealableSeed = {
      entropyWithLangPrefixed: 'english:00010203',
      seed: 'seed-hex',
    };
    jest.mocked(mnemonicToRevealableSeed).mockReturnValue(revealableSeed);
    jest.mocked(revealEntropyToMnemonic).mockReturnValue('test mnemonic words');
    jest.mocked(encryptRevealableSeed).mockImplementation(async () => {
      callOrder.push('encrypt');
      return 'encrypted-revealable-seed';
    });

    const service = new ServiceAccount({
      backgroundApi: {
        servicePassword: {
          promptPasswordVerify: jest.fn(async () => ({
            password: 'encoded-password',
          })),
        },
      },
    });
    jest.spyOn(service, 'validateMnemonic').mockResolvedValue({
      mnemonic: 'test mnemonic words',
      mnemonicType: undefined as never,
    });
    jest
      .spyOn(service, 'generateAllHdAndQrWalletsHashAndXfp')
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'hdWalletHashAndXfpBuilder').mockResolvedValue({
      hash: 'wallet-hash',
      xfp: 'wallet-xfp',
    });
    jest.spyOn(service, 'createHDWalletWithRs').mockImplementation(async () => {
      callOrder.push('persist');
      return {
        wallet: keylessWallet,
        indexedAccount: undefined,
        isOverrideWallet: false,
      };
    });

    await service.createHDWallet({
      mnemonic: 'encoded-mnemonic',
      isKeylessWallet: true,
      keylessDetailsInfo: keylessWallet.keylessDetailsInfo,
    });

    expect(encryptRevealableSeed).toHaveBeenCalledWith({
      ...mockNonDbKdfParams,
      rs: revealableSeed,
      password: 'encoded-password',
    });
    expect(callOrder).toEqual(['encrypt', 'persist']);
  });

  test('encrypts a supplied revealable seed with the non-transaction KDF backend', async () => {
    const revealableSeed = {
      entropyWithLangPrefixed: 'english:00010203',
      seed: 'seed-hex',
    };
    jest.mocked(revealEntropyToMnemonic).mockReturnValue('test mnemonic words');
    jest
      .mocked(encryptRevealableSeed)
      .mockResolvedValue('encrypted-revealable-seed');

    const service = new ServiceAccount({ backgroundApi: {} });
    jest
      .spyOn(service, 'generateAllHdAndQrWalletsHashAndXfp')
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'hdWalletHashAndXfpBuilder').mockResolvedValue({
      hash: 'wallet-hash',
      xfp: 'wallet-xfp',
    });
    jest.spyOn(service, 'createHDWalletWithRs').mockResolvedValue({
      wallet: keylessWallet,
      indexedAccount: undefined,
      isOverrideWallet: false,
    });

    await service.createHDWalletWithRevealableSeed({
      revealableSeed,
      password: 'encoded-password',
    });

    expect(encryptRevealableSeed).toHaveBeenCalledWith({
      ...mockNonDbKdfParams,
      rs: revealableSeed,
      password: 'encoded-password',
    });
  });

  test('uses the non-transaction KDF backend when repairing missing wallet metadata', async () => {
    const wallet = {
      ...keylessWallet,
      id: 'hd-1',
      isKeyless: false,
      hash: undefined,
      xfp: undefined,
    };
    jest.mocked(localDb).getCredentialInner.mockResolvedValue({
      id: wallet.id,
      credential: 'encrypted-revealable-seed',
    });
    // oxlint-disable-next-line typescript/unbound-method -- This imported helper is stateless.
    jest.mocked(mnemonicFromEntropy).mockResolvedValue('test mnemonic words');
    const service = new ServiceAccount({ backgroundApi: {} });
    jest.spyOn(service, 'hdWalletHashAndXfpBuilder').mockResolvedValue({
      hash: 'wallet-hash',
      xfp: 'wallet-xfp',
    });

    await service.generateHDWalletMissingHashAndXfp({
      password: 'encoded-password',
      hdWallets: [wallet],
    });

    expect(mnemonicFromEntropy).toHaveBeenCalledWith(
      'encrypted-revealable-seed',
      'encoded-password',
      mockNonDbKdfParams,
    );
  });

  test('commits all authoritative Keyless creation resources inside the lifecycle critical section', async () => {
    jest.mocked(localDb).createHDWallet.mockResolvedValue({
      wallet: keylessWallet,
      indexedAccount: undefined,
    });
    jest.mocked(decryptRevealableSeed).mockResolvedValue({
      seed: '00',
    } as never);
    const credential = {
      keylessWalletId: keylessWallet.id,
      signingPrivateKey: 'signing-private-key',
      signingPublicKey: 'signing-public-key',
      encryptionKey: 'encryption-key',
      pwdHash: 'keyless-pwd-hash',
    };
    const credentialSaveStarted = createDeferred();
    const releaseCredentialSave = createDeferred();
    let isCredentialSaveCompleted = false;
    jest
      .mocked(keylessCloudSyncUtils.deriveKeylessCredential)
      .mockResolvedValue(credential);
    jest
      .mocked(keylessSyncCredentialStorage.saveCredential)
      .mockImplementation(async () => {
        credentialSaveStarted.resolve();
        await releaseCredentialSave.promise;
        isCredentialSaveCompleted = true;
      });

    const setKeylessSessionCommitId = jest.fn().mockResolvedValue(undefined);
    const bumpIdentityLifecycleRevision = jest.fn().mockResolvedValue(1);
    const setKeylessCloudSyncCredentialCache = jest.fn();
    const clearCachedSyncCredential = jest.fn().mockResolvedValue(undefined);
    const setPersistedCurrentCloudSyncKeylessWalletId = jest
      .fn()
      .mockResolvedValue(undefined);
    const syncNowKeyless = jest.fn().mockResolvedValue(undefined);
    const updateClientBasicAppInfoDebounced = jest
      .fn()
      .mockResolvedValue(undefined);
    const service = new ServiceAccount({
      backgroundApi: {
        simpleDb: {
          prime: {
            getAuthSessionCommitId: jest
              .fn()
              .mockResolvedValue('session-commit-1'),
            setKeylessSessionCommitId,
            bumpIdentityLifecycleRevision,
          },
        },
        serviceKeylessCloudSync: {
          setKeylessCloudSyncCredentialCache,
          persistNewKeylessCloudSyncCredential: jest.fn(
            async (syncCredential) => {
              await keylessSyncCredentialStorage.saveCredential(syncCredential);
              setKeylessCloudSyncCredentialCache(syncCredential);
            },
          ),
          setPersistedCurrentCloudSyncKeylessWalletId,
        },
        servicePrimeCloudSync: {
          clearCachedSyncCredential,
          syncNowKeyless,
        },
        serviceNotification: {
          updateClientBasicAppInfoDebounced,
        },
        servicePrimeTransfer: {
          isInTransferImportOrBackupRestoreFlow: jest
            .fn()
            .mockResolvedValue(true),
        },
        servicePrivacyChain: {
          onWalletCreated: jest.fn().mockResolvedValue(undefined),
        },
      },
    });
    jest.spyOn(service, 'getKeylessWallet').mockResolvedValue(undefined);

    const creation = service.createHDWalletWithRs({
      rs: 'encrypted-revealable-seed',
      password: 'encoded-password',
      walletHash: '',
      walletXfp: '',
      isKeylessWallet: true,
      keylessDetailsInfo: keylessWallet.keylessDetailsInfo,
    });
    await credentialSaveStarted.promise;

    const competingIdentityMutation = identityLifecycleMutex.runExclusive(
      async () => {
        expect(isCredentialSaveCompleted).toBe(true);
        expect(
          setPersistedCurrentCloudSyncKeylessWalletId,
        ).toHaveBeenCalledWith(keylessWallet.id);
        expect(bumpIdentityLifecycleRevision).toHaveBeenCalledTimes(1);
      },
    );
    releaseCredentialSave.resolve();
    await Promise.all([creation, competingIdentityMutation]);

    expect(setKeylessSessionCommitId).toHaveBeenCalledWith({
      walletId: keylessWallet.id,
      sessionCommitId: 'session-commit-1',
    });
    expect(setKeylessCloudSyncCredentialCache).toHaveBeenCalledWith(credential);
    expect(setPersistedCurrentCloudSyncKeylessWalletId).toHaveBeenCalledWith(
      keylessWallet.id,
    );
    expect(bumpIdentityLifecycleRevision).toHaveBeenCalledTimes(1);
    expect(syncNowKeyless).toHaveBeenCalledTimes(1);
    expect(updateClientBasicAppInfoDebounced).toHaveBeenCalledTimes(1);
    expect(decryptRevealableSeed).toHaveBeenCalledWith({
      ...mockNonDbKdfParams,
      rs: 'encrypted-revealable-seed',
      password: 'encoded-password',
    });
    expect(
      jest.mocked(localDb).createHDWallet.mock.invocationCallOrder[0],
    ).toBeLessThan(
      jest.mocked(decryptRevealableSeed).mock.invocationCallOrder[0],
    );
  });

  test('returns the saved wallet when the privacy-chain fanout fails', async () => {
    const hdWallet = { ...keylessWallet, id: 'hd-1', isKeylessWallet: false };
    jest.mocked(localDb).createHDWallet.mockResolvedValue({
      wallet: hdWallet,
      indexedAccount: undefined,
    });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const onWalletCreated = jest
      .fn()
      .mockRejectedValue(new Error('network list unavailable'));
    const service = new ServiceAccount({
      backgroundApi: {
        servicePrimeTransfer: {
          isInTransferImportOrBackupRestoreFlow: jest
            .fn()
            .mockResolvedValue(true),
        },
        servicePrivacyChain: { onWalletCreated },
      },
    });

    await expect(
      service.createHDWalletWithRs({
        rs: 'encrypted-revealable-seed',
        password: 'encoded-password',
        walletHash: '',
        walletXfp: '',
      }),
    ).resolves.toEqual({ wallet: hdWallet, indexedAccount: undefined });
    expect(onWalletCreated).toHaveBeenCalledTimes(1);
  });

  function setupRemoval(expectedKeylessRetired = false) {
    const phase = expectedKeylessRetired
      ? EKeylessSunsetPhase.Retired
      : EKeylessSunsetPhase.RecoveryOnly;
    const serviceSetting = {
      getEffectiveKeylessSunsetConfig: async () => ({ phase }),
      getEffectiveKeylessSunsetConfigSync: jest.fn(() => ({ phase })),
    };
    const service = Object.assign(
      Object.create(ServiceAccount.prototype) as ServiceAccount,
      { backgroundApi: { serviceSetting } },
    );
    jest.spyOn(service, 'getWalletSafe').mockResolvedValue(keylessWallet);
    const params = {
      expectedIdentity,
      operationId: 'operation-1',
      lifecycleRevision: 7,
    };
    const remove = () =>
      service.removeKeylessWalletWithCapability({
        ...params,
        expectedKeylessRetired,
        capability: createKeylessWalletRemovalCapability(params),
      });
    const removeWallet = jest.spyOn(localDb, 'removeWallet');
    return { service, serviceSetting, remove, removeWallet };
  }

  test('returns after child cascade and parent-row deletion without running post-delete side effects', async () => {
    const phaseOrder: string[] = [];
    jest
      .spyOn(simpleDb.botWallet, 'getBotWalletsForParent')
      .mockImplementationOnce(async () => {
        phaseOrder.push('children');
        return [];
      });
    const { service, remove, removeWallet } = setupRemoval();
    removeWallet.mockImplementationOnce(async ({ assertCanCommit }) => {
      assertCanCommit?.(true);
      phaseOrder.push('parent');
    });
    const finalizeRemovedKeylessWalletSideEffects = jest
      .spyOn(service, 'finalizeRemovedKeylessWalletSideEffects')
      .mockRejectedValue(new Error('Cloud cleanup failed'));

    await expect(remove()).resolves.toBe(true);

    expect(phaseOrder).toEqual(['parent', 'children']);
    expect(removeWallet).toHaveBeenCalledWith({
      walletId: expectedIdentity.walletId,
      assertCanCommit: expect.any(Function),
    });
    expect(finalizeRemovedKeylessWalletSideEffects).not.toHaveBeenCalled();
  });

  function setupAutoCommit(acknowledged = false) {
    const context = setupRemoval(acknowledged);
    jest
      .mocked(simpleDb.botWallet.getBotWalletsForParent)
      .mockResolvedValue([]);
    context.removeWallet.mockImplementationOnce(async ({ assertCanCommit }) =>
      assertCanCommit?.(false),
    );
    return context;
  }

  test('an irreversible acknowledgement needs no explicit IndexedDB commit', async () => {
    const { remove, removeWallet } = setupAutoCommit(true);
    await expect(remove()).resolves.toBe(true);
    expect(removeWallet.mock.calls).toEqual([[{ walletId: keylessWallet.id }]]);
  });

  test.each([EKeylessSunsetPhase.RecoveryOnly, EKeylessSunsetPhase.Retired])(
    'keeps the guard on a single IndexedDB auto-commit removal in %s',
    async (phase) => {
      const { remove, removeWallet, serviceSetting } = setupAutoCommit();
      serviceSetting.getEffectiveKeylessSunsetConfigSync.mockReturnValue({
        phase,
      });
      const allowed = phase !== EKeylessSunsetPhase.Retired;
      await expect(remove()).resolves.toBe(allowed);
      expect(removeWallet).toHaveBeenCalledTimes(1);
      expect(removeWallet).toHaveBeenCalledWith({
        walletId: keylessWallet.id,
        assertCanCommit: expect.any(Function),
      });
    },
  );

  test.each([
    { mode: 'explicit', retry: 'acknowledged' },
    { mode: 'automatic', retry: 'acknowledged' },
    { mode: 'automatic', retry: 'recovery_only' },
  ] as const)(
    'rolls back a late retirement before $mode commit and allows a $retry retry',
    async ({ mode, retry }) =>
      withIndexedDBCommitMode(mode, () =>
        checkLateRetirementRollback(retry === 'acknowledged'),
      ),
  );

  async function checkLateRetirementRollback(acknowledged: boolean) {
    const { remove, removeWallet, serviceSetting } = setupRemoval();
    const db = new LocalDbIndexed();
    const walletId = keylessWallet.id;
    const credential = { id: walletId, credential: 'test-record' };
    const { Wallet, Credential } = ELocalDBStoreNames;
    await db.withTransaction(
      EIndexedDBBucketNames.account,
      async (tx) => {
        await db.txAddRecords({ tx, name: Wallet, records: [keylessWallet] });
        await db.txAddRecords({ tx, name: Credential, records: [credential] });
      },
      { skipCloudCredentialWarmup: true },
    );
    const rolledBack = jest.fn();
    const txRemove = db.txRemoveRecords.bind(db);
    jest.spyOn(db, 'txRemoveRecords').mockImplementation(async (params) => {
      await txRemove(params);
      if (params.name === Wallet) {
        params.tx.stores?.[Wallet].transaction.addEventListener(
          'abort',
          rolledBack,
        );
        serviceSetting.getEffectiveKeylessSunsetConfigSync.mockReturnValue({
          phase: EKeylessSunsetPhase.Retired,
        });
      }
    });
    const emit = jest.spyOn(appEventBus, 'emit');
    removeWallet.mockImplementation(db.removeWallet.bind(db));
    await expect(remove()).resolves.toBe(false);
    expect(removeWallet).toHaveBeenCalledTimes(1);
    expect(rolledBack).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalledWith(EAppEventBusNames.WalletRemove, {
      walletId,
    });
    expect(simpleDb.botWallet.getBotWalletsForParent).not.toHaveBeenCalled();
    const reopened = new LocalDbIndexed();
    await expect(
      reopened.getRecordById({ name: Wallet, id: walletId }),
    ).resolves.toEqual(keylessWallet);
    await expect(
      reopened.getRecordById({ name: Credential, id: walletId }),
    ).resolves.toEqual(credential);

    // Retry either with a fresh irreversible acknowledgement or after the
    // effective phase has returned to recovery_only, still under the guard.
    const retry = setupRemoval(acknowledged);
    retry.removeWallet.mockImplementationOnce(
      reopened.removeWallet.bind(reopened),
    );
    jest
      .spyOn(simpleDb.botWallet, 'getBotWalletsForParent')
      .mockResolvedValueOnce([]);
    await expect(retry.remove()).resolves.toBe(true);
    if (!acknowledged) {
      expect(
        retry.serviceSetting.getEffectiveKeylessSunsetConfigSync,
      ).toHaveBeenCalled();
    }
    expect(emit).toHaveBeenCalledWith(EAppEventBusNames.WalletRemove, {
      walletId,
    });
    for (const name of [Wallet, Credential]) {
      const { records } = await reopened.getRecordsByIds({
        name,
        ids: [walletId],
      });
      expect(records[0]).toBeFalsy();
    }
  }

  test('propagates database failures even when a rollback cannot be confirmed', async () => {
    const { remove, removeWallet } = setupRemoval();
    const error = new OneKeyLocalError(
      'Local wallet transaction rollback could not be confirmed',
    );
    removeWallet.mockRejectedValueOnce(error);
    await expect(remove()).rejects.toBe(error);
    expect(simpleDb.botWallet.getBotWalletsForParent).not.toHaveBeenCalled();
  });

  test('continues independent post-delete side effects after earlier failures', async () => {
    jest.spyOn(localDb, 'getAllWallets').mockResolvedValue({ wallets: [] });
    const syncPersistedCurrentCloudSyncKeylessWalletIdWithWallets = jest
      .fn()
      .mockRejectedValue(new Error('Cloud sync failed'));
    const clearCachedSyncCredential = jest.fn().mockResolvedValue(undefined);
    const removeDappConnectionAfterWalletRemove = jest
      .fn()
      .mockRejectedValue(new Error('DApp cleanup failed'));
    const updateClientBasicAppInfoDebounced = jest
      .fn()
      .mockResolvedValue(undefined);
    const removeBackupHDWallet = jest.fn().mockResolvedValue(undefined);
    const service = new ServiceAccount({
      backgroundApi: {
        serviceKeylessCloudSync: {
          syncPersistedCurrentCloudSyncKeylessWalletIdWithWallets,
        },
        servicePrimeCloudSync: { clearCachedSyncCredential },
        serviceDApp: { removeDappConnectionAfterWalletRemove },
        serviceNotification: { updateClientBasicAppInfoDebounced },
        serviceDBBackup: { removeBackupHDWallet },
      },
    });
    jest
      .spyOn(service, 'cleanupOrphanedHyperLiquidAgentCredentials')
      .mockRejectedValue(new Error('HyperLiquid cleanup failed'));

    await expect(
      service.finalizeRemovedKeylessWalletSideEffects({
        walletId: expectedIdentity.walletId,
      }),
    ).resolves.toBeUndefined();

    expect(clearCachedSyncCredential).toHaveBeenCalledTimes(1);
    expect(removeDappConnectionAfterWalletRemove).toHaveBeenCalledWith({
      walletId: expectedIdentity.walletId,
    });
    expect(updateClientBasicAppInfoDebounced).toHaveBeenCalledTimes(1);
    expect(removeBackupHDWallet).toHaveBeenCalledWith({
      walletId: expectedIdentity.walletId,
    });
  });

  test('keeps child metadata retryable when the local wallet row cannot be removed', async () => {
    const child = {
      walletId: 'hd-bot-1',
      metadata: { parentWalletId: expectedIdentity.walletId },
    };
    jest
      .spyOn(simpleDb.botWallet, 'getBotWalletsForParent')
      .mockResolvedValue([child] as never);
    jest.spyOn(localDb, 'getWalletSafe').mockResolvedValue(child as never);
    jest
      .spyOn(localDb, 'removeWallet')
      .mockRejectedValue(new Error('Local wallet removal failed'));
    const removeMetadata = jest.spyOn(simpleDb.botWallet, 'removeMetadata');
    const service = new ServiceAccount({ backgroundApi: {} });
    jest
      .spyOn(
        service as unknown as {
          syncBotWalletSyncItem: (params: unknown) => Promise<void>;
        },
        'syncBotWalletSyncItem',
      )
      .mockRejectedValue(new Error('Cloud tombstone failed'));

    await expect(
      service.cleanupChildBotWalletsForRemovedKeylessParent({
        walletId: expectedIdentity.walletId,
      }),
    ).rejects.toThrow('Local wallet removal failed');

    expect(removeMetadata).not.toHaveBeenCalled();
  });

  test('fails the critical phase when child metadata cleanup fails', async () => {
    const child = {
      walletId: 'hd-bot-1',
      metadata: { parentWalletId: expectedIdentity.walletId },
    };
    jest
      .spyOn(simpleDb.botWallet, 'getBotWalletsForParent')
      .mockResolvedValue([child] as never);
    jest.spyOn(localDb, 'getWalletSafe').mockResolvedValue(child as never);
    jest.spyOn(localDb, 'removeWallet').mockResolvedValue(undefined);
    jest
      .spyOn(simpleDb.botWallet, 'removeMetadata')
      .mockRejectedValue(new Error('Bot metadata removal failed'));
    const service = new ServiceAccount({ backgroundApi: {} });
    jest
      .spyOn(
        service as unknown as {
          syncBotWalletSyncItem: (params: unknown) => Promise<void>;
        },
        'syncBotWalletSyncItem',
      )
      .mockResolvedValue(undefined);

    await expect(
      service.cleanupChildBotWalletsForRemovedKeylessParent({
        walletId: expectedIdentity.walletId,
      }),
    ).rejects.toThrow('Bot metadata removal failed');
  });

  test('finishes child metadata cleanup when recovery finds the wallet row already absent', async () => {
    const child = {
      walletId: 'hd-bot-1',
      metadata: { parentWalletId: expectedIdentity.walletId },
    };
    jest
      .spyOn(simpleDb.botWallet, 'getBotWalletsForParent')
      .mockResolvedValue([child] as never);
    jest.spyOn(localDb, 'getWalletSafe').mockResolvedValue(undefined);
    const removeWallet = jest.spyOn(localDb, 'removeWallet');
    const removeMetadata = jest
      .spyOn(simpleDb.botWallet, 'removeMetadata')
      .mockResolvedValue(undefined);
    const service = new ServiceAccount({ backgroundApi: {} });
    jest
      .spyOn(
        service as unknown as {
          syncBotWalletSyncItem: (params: unknown) => Promise<void>;
        },
        'syncBotWalletSyncItem',
      )
      .mockResolvedValue(undefined);

    await expect(
      service.cleanupChildBotWalletsForRemovedKeylessParent({
        walletId: expectedIdentity.walletId,
      }),
    ).resolves.toBeUndefined();

    expect(removeWallet).not.toHaveBeenCalled();
    expect(removeMetadata).toHaveBeenCalledWith(child.walletId);
  });
});
