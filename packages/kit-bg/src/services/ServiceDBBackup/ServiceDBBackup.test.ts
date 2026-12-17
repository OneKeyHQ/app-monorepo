/* eslint-disable import/first */

jest.mock('@onekeyhq/shared/src/background/backgroundDecorators', () => ({
  backgroundClass: () => (target: unknown) => target,
  backgroundMethod:
    () =>
    (_target: unknown, _propertyKey: string, descriptor: PropertyDescriptor) =>
      descriptor,
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      error: {
        log: jest.fn(),
      },
    },
  },
}));

jest.mock('../../states/jotai/jotaiStorage', () => ({
  syncDesktopRestoredPasswordState: jest.fn(),
  preflightDesktopBackupPasswordState: jest.fn(),
  publishDesktopRestoredPasswordState: jest.fn(),
  invalidateDesktopUnlockSession: jest.fn(async () =>
    globalThis.desktopApiProxy.security.setAppSessionUnlocked(false),
  ),
}));

jest.mock('../ServiceBase', () => ({
  __esModule: true,
  default: class ServiceBaseMock {
    backgroundApi: unknown;

    constructor({ backgroundApi }: { backgroundApi: unknown }) {
      this.backgroundApi = backgroundApi;
    }
  },
}));

jest.mock('../../states/jotai/atoms', () => ({
  passwordAtom: {
    get: jest.fn(),
    set: jest.fn(),
  },
  desktopBackupRestorePendingAtom: { set: jest.fn() },
  settingsPersistAtom: {
    get: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironment: jest.fn(async () => ({
      profile: { kind: 'standard' },
      commands: { isBlocked: false },
    })),
  },
}));

let mockRestoreAuthorization: string | undefined;
jest.mock('../appResetState', () => ({
  authorizeDesktopBackupRestore: jest.fn(async (id: string) => {
    mockRestoreAuthorization = id;
  }),
  readDesktopBackupRestoreId: jest.fn(async () => mockRestoreAuthorization),
  clearWalletMigrationBlock: jest.fn(async () => undefined),
  readAppResetMarker: jest.fn(async () => undefined),
  runWithAppResetLock: jest.fn(async <T>(task: () => Promise<T>) => task()),
}));

jest.mock('../../migrations/indexedToBucketsMigration/legacyIndexedDb', () => ({
  __esModule: true,
  default: {
    getAll: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock(
  '../../migrations/indexedToBucketsMigration/migrateRecordsFn',
  () => ({
    migrateAccountBucketRecords: jest.fn(),
  }),
);

jest.mock('./dbBackupTools', () => ({
  __esModule: true,
  default: {
    backupInstanceMeta: jest.fn(),
  },
}));

import {
  DB_MAIN_CONTEXT_ID,
  DEFAULT_VERIFY_STRING,
} from '@onekeyhq/shared/src/consts/dbConsts';
import {
  clearDesktopIndexedDbStartupFault,
  setDesktopIndexedDbFaultReporter,
} from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { EAppRestartMode } from '@onekeyhq/shared/src/modules3rdParty/appRestart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { runWithDesktopArchiveLock } from '../../dbs/local/desktopArchiveLock';
import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';
import {
  preflightDesktopBackupPasswordState,
  publishDesktopRestoredPasswordState,
  syncDesktopRestoredPasswordState,
} from '../../states/jotai/jotaiStorage';

import ServiceDBBackup from './ServiceDBBackup';

type ICredentialRow = { id: string };
type IAppStatusData = { lastDBBackupTime?: number };

const mockedLoggerAppErrorLog = (
  jest.requireMock('@onekeyhq/shared/src/logger/logger') as {
    defaultLogger: {
      app: {
        error: {
          log: jest.MockedFunction<(message: string) => void>;
        };
      };
    };
  }
).defaultLogger.app.error.log;

const mockedAtoms = jest.requireMock('../../states/jotai/atoms') as {
  desktopBackupRestorePendingAtom: {
    set: jest.MockedFunction<(value: boolean) => Promise<void>>;
  };
  passwordAtom: {
    get: jest.MockedFunction<() => Promise<{ unLock: boolean }>>;
    set: jest.MockedFunction<
      (
        updater: (prev: { unLock: boolean }) => { unLock: boolean },
      ) => Promise<void>
    >;
  };
  settingsPersistAtom: {
    get: jest.MockedFunction<
      () => Promise<{
        instanceId: string;
        sensitiveEncodeKey: string;
        instanceIdBackup?: string;
      }>
    >;
  };
};

const mockedTravelModeManager = (
  jest.requireMock('@onekeyhq/shared/src/travelMode') as {
    travelModeManager: {
      getRuntimeEnvironment: jest.MockedFunction<
        () => Promise<{
          profile: { kind: string };
          commands: { isBlocked: boolean };
        }>
      >;
    };
  }
).travelModeManager;

const mockedAppResetState = jest.requireMock('../appResetState') as {
  clearWalletMigrationBlock: jest.MockedFunction<() => Promise<void>>;
  readAppResetMarker: jest.MockedFunction<
    () => Promise<{ operationId: string } | undefined>
  >;
  runWithAppResetLock: jest.MockedFunction<
    <T>(task: () => Promise<T>) => Promise<T>
  >;
};

const mockedLegacyIndexedDb = (
  jest.requireMock(
    '../../migrations/indexedToBucketsMigration/legacyIndexedDb',
  ) as {
    default: {
      getAll: jest.MockedFunction<
        (name: ELocalDBStoreNames) => Promise<ICredentialRow[]>
      >;
      delete: jest.MockedFunction<
        (name: ELocalDBStoreNames, id: string) => Promise<void>
      >;
    };
  }
).default;

const mockedMigrateAccountBucketRecords = (
  jest.requireMock(
    '../../migrations/indexedToBucketsMigration/migrateRecordsFn',
  ) as {
    migrateAccountBucketRecords: jest.MockedFunction<
      (params: { tx: unknown; records: unknown }) => Promise<void>
    >;
  }
).migrateAccountBucketRecords;

const mockedDbBackupTools = (
  jest.requireMock('./dbBackupTools') as {
    default: {
      backupInstanceMeta: jest.MockedFunction<(meta: unknown) => Promise<void>>;
    };
  }
).default;

const HL_AGENT_CREDENTIAL_ID =
  'hyperliquid-agent--0x1111111111111111111111111111111111111111--agent_one';
const REGULAR_CREDENTIAL_ID = 'hd-1';

function createService({
  startupRecovery = false,
  backupCredentials = [],
  primaryCounts = {},
  primaryTxCounts,
  primaryContext,
  primaryTxContext,
  backupCounts = {},
  backupContext,
}: {
  startupRecovery?: boolean;
  backupCredentials?: ICredentialRow[];
  primaryCounts?: Partial<Record<ELocalDBStoreNames, number>>;
  primaryTxCounts?: Partial<Record<ELocalDBStoreNames, number>>;
  primaryContext?: {
    verifyString?: string;
    nextHD?: number;
    nextWalletNo?: number;
  };
  primaryTxContext?: {
    verifyString?: string;
    nextHD?: number;
    nextWalletNo?: number;
  };
  backupCounts?: Partial<Record<ELocalDBStoreNames, number>>;
  backupContext?: {
    verifyString?: string;
    nextHD?: number;
    nextWalletNo?: number;
  };
} = {}) {
  const bucketCredentialDelete = jest.fn(
    async (_id: string): Promise<void> => undefined,
  );
  const getBackupStoreRows = (name: ELocalDBStoreNames): unknown[] => {
    if (name === ELocalDBStoreNames.Credential) {
      if (backupCredentials.length > 0) {
        return backupCredentials;
      }
      return Array.from(
        { length: backupCounts[ELocalDBStoreNames.Credential] ?? 0 },
        (_, idx) => ({ id: `cred-${idx}` }),
      );
    }
    if (name === ELocalDBStoreNames.Context) {
      return backupContext
        ? [{ id: DB_MAIN_CONTEXT_ID, ...backupContext }]
        : [];
    }
    return Array.from({ length: backupCounts[name] ?? 0 }, (_, idx) => ({
      id: `${name}-${idx}`,
    }));
  };
  const backupBucketTx = {
    objectStore: jest.fn((name: ELocalDBStoreNames) => ({
      delete: bucketCredentialDelete,
      getAll: jest.fn(async () => getBackupStoreRows(name)),
    })),
    done: Promise.resolve(),
  };
  const backupBucketDb = {
    close: jest.fn(),
    getAll: jest.fn(async (name: ELocalDBStoreNames) =>
      getBackupStoreRows(name),
    ),
    count: jest.fn(
      async (name: ELocalDBStoreNames): Promise<number> =>
        backupCounts[name] ?? 0,
    ),
    get: jest.fn(async () => backupContext),
    transactionAsync: jest.fn(async () => backupBucketTx),
  };
  const effectivePrimaryTxCounts = primaryTxCounts ?? primaryCounts;
  const effectivePrimaryTxContext = primaryTxContext ?? primaryContext;
  let restoredContext: { id: string; verifyString?: string } | undefined;
  const primaryBucketTx = {
    objectStore: jest.fn((name: ELocalDBStoreNames) => ({
      count: jest.fn(async () => effectivePrimaryTxCounts[name] ?? 0),
      get: jest.fn(async () => restoredContext ?? effectivePrimaryTxContext),
      add: jest.fn(async (row: NonNullable<typeof restoredContext>) => {
        restoredContext = row;
      }),
      put: jest.fn(async (row: NonNullable<typeof restoredContext>) => {
        restoredContext = row;
      }),
      getAll: jest.fn(async () =>
        name === ELocalDBStoreNames.Context
          ? [restoredContext ?? effectivePrimaryTxContext].filter(Boolean)
          : [],
      ),
    })),
    abort: jest.fn(),
    done: Promise.resolve(),
  };
  mockedMigrateAccountBucketRecords.mockImplementation(async () => {
    if (backupContext)
      restoredContext = { id: DB_MAIN_CONTEXT_ID, ...backupContext };
  });
  const primaryBucketDb = {
    close: jest.fn(),
    objectStoreNames: { contains: jest.fn(() => false) },
    getAll: jest.fn(
      async (_name: ELocalDBStoreNames): Promise<ICredentialRow[]> => [],
    ),
    count: jest.fn(
      async (name: ELocalDBStoreNames): Promise<number> =>
        primaryCounts[name] ?? 0,
    ),
    get: jest.fn(async () => restoredContext ?? primaryContext),
    transactionAsync: jest.fn(async () => primaryBucketTx),
  };
  const addressDone = jest.fn(() => Promise.resolve());
  const addressBucketDb = {
    close: jest.fn(),
    transactionAsync: jest.fn(async () => ({
      objectStore: () => ({ clear: jest.fn() }),
      done: addressDone(),
    })),
  };
  const archiveKeys = jest.fn(async (): Promise<string[]> => []);
  const archiveBucketDb = {
    close: jest.fn(),
    transactionAsync: jest.fn(async () => ({
      objectStore: () => ({ getAllKeys: archiveKeys }),
      done: Promise.resolve(),
    })),
  };
  const buckets = {
    [EIndexedDBBucketNames.address]: addressBucketDb,
    [EIndexedDBBucketNames.archive]: archiveBucketDb,
    [EIndexedDBBucketNames.account]: primaryBucketDb,
    [EIndexedDBBucketNames.backupAccount]: backupBucketDb,
  };
  const nativeDb = {
    buckets,
    getIndexedByBucketName: jest.fn((bucketName: EIndexedDBBucketNames) =>
      bucketName === EIndexedDBBucketNames.backupAccount
        ? backupBucketDb
        : primaryBucketDb,
    ),
  };
  const appStatus = {
    getRawData: jest.fn(
      async (): Promise<IAppStatusData | undefined> => undefined,
    ),
    setRawData: jest.fn(
      async (
        _updater: (prev: IAppStatusData | undefined) => IAppStatusData,
      ): Promise<void> => undefined,
    ),
  };
  const servicePassword = {
    hasCachedPassword: jest.fn(async (): Promise<boolean> => true),
    checkPasswordSet: jest.fn(async (): Promise<boolean> => true),
  };
  const serviceOnboarding = {
    isOnboardingDone: jest.fn(async () => ({ isOnboardingDone: true })),
  };
  const serviceApp = {
    restartApp: jest.fn(async () => undefined),
  };
  const openDesktopBackupRestoreBuckets = jest.fn(async () => buckets);
  const readyDb = jest.fn(() => {
    if (startupRecovery)
      throw new DOMException(
        'Startup wallet database already rejected',
        'InvalidStateError',
      );
    return nativeDb;
  });
  const service = new ServiceDBBackup({
    backgroundApi: {
      localDb: {
        get readyDb() {
          return readyDb();
        },
        needsDesktopBackupConfirmation: startupRecovery,
        buildInitialContext: () => ({
          id: DB_MAIN_CONTEXT_ID,
          verifyString: backupContext?.verifyString ?? DEFAULT_VERIFY_STRING,
        }),
        openDesktopBackupRestoreBuckets,
        hasDesktopWalletData: async (
          count: (store: ELocalDBStoreNames) => Promise<number>,
          getAll: (store: ELocalDBStoreNames) => Promise<unknown[]>,
        ) =>
          (await count(ELocalDBStoreNames.Wallet)) > 3 ||
          (await count(ELocalDBStoreNames.Credential)) > 0 ||
          (await count(ELocalDBStoreNames.Account)) > 0 ||
          (await getAll(ELocalDBStoreNames.Context)).length > 0 ||
          (await getAll(ELocalDBStoreNames.Wallet)).length > 0,
      },
      simpleDb: { appStatus },
      servicePassword,
      serviceOnboarding,
      serviceApp,
    },
  });
  return {
    service,
    openDesktopBackupRestoreBuckets,
    readyDb,
    nativeDb,
    buckets,
    primaryBucketDb,
    primaryBucketTx,
    backupBucketDb,
    backupBucketTx,
    addressDone,
    archiveKeys,
    bucketCredentialDelete,
    appStatus,
    servicePassword,
    serviceOnboarding,
    serviceApp,
  };
}

describe('ServiceDBBackup', () => {
  const originalPlatformFlags = {
    isExtension: platformEnv.isExtension,
    isDesktop: platformEnv.isDesktop,
    isWeb: platformEnv.isWeb,
    isWebDappMode: platformEnv.isWebDappMode,
  };
  const originalDesktopApiProxy = globalThis.desktopApiProxy;
  let setAppSessionUnlockedMock: jest.MockedFunction<
    (unlocked: boolean) => Promise<void>
  >;

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(syncDesktopRestoredPasswordState)
      .mockReset()
      .mockResolvedValue(undefined);
    platformEnv.isExtension = false;
    platformEnv.isDesktop = true;
    platformEnv.isWeb = false;
    platformEnv.isWebDappMode = false;
    setAppSessionUnlockedMock = jest.fn(
      async (_unlocked: boolean): Promise<void> => undefined,
    );
    globalThis.desktopApiProxy = {
      security: {
        setAppSessionUnlocked: setAppSessionUnlockedMock,
      },
    } as unknown as typeof globalThis.desktopApiProxy;
    mockedTravelModeManager.getRuntimeEnvironment.mockResolvedValue({
      profile: { kind: 'standard' },
      commands: { isBlocked: false },
    });
    mockedAppResetState.clearWalletMigrationBlock.mockResolvedValue(undefined);
    mockedAppResetState.readAppResetMarker.mockResolvedValue(undefined);
    mockedAppResetState.runWithAppResetLock.mockImplementation(async (task) =>
      task(),
    );
    mockedAtoms.passwordAtom.set.mockResolvedValue(undefined);
    mockedLegacyIndexedDb.getAll.mockResolvedValue([]);
    mockedLegacyIndexedDb.delete.mockResolvedValue(undefined);
    mockedAtoms.passwordAtom.get.mockResolvedValue({ unLock: true });
    mockedAtoms.settingsPersistAtom.get.mockResolvedValue({
      instanceId: 'instance-id',
      sensitiveEncodeKey: 'sensitive-encode-key',
      instanceIdBackup: 'instance-id-backup',
    });
    mockedMigrateAccountBucketRecords.mockResolvedValue(undefined);
    mockedDbBackupTools.backupInstanceMeta.mockResolvedValue(undefined);
  });

  afterEach(() => {
    clearDesktopIndexedDbStartupFault();
    setDesktopIndexedDbFaultReporter(undefined);
    platformEnv.isExtension = originalPlatformFlags.isExtension;
    platformEnv.isDesktop = originalPlatformFlags.isDesktop;
    platformEnv.isWeb = originalPlatformFlags.isWeb;
    platformEnv.isWebDappMode = originalPlatformFlags.isWebDappMode;
    globalThis.desktopApiProxy = originalDesktopApiProxy;
    jest.restoreAllMocks();
  });

  describe('removeBackupHyperLiquidAgentCredentials', () => {
    it('returns true and removes only agent credentials when both branches succeed', async () => {
      const { service, backupBucketDb, bucketCredentialDelete } = createService(
        {
          backupCredentials: [
            { id: HL_AGENT_CREDENTIAL_ID },
            { id: REGULAR_CREDENTIAL_ID },
          ],
        },
      );
      mockedLegacyIndexedDb.getAll.mockResolvedValue([
        { id: HL_AGENT_CREDENTIAL_ID },
        { id: REGULAR_CREDENTIAL_ID },
      ]);

      await expect(
        service.removeBackupHyperLiquidAgentCredentials(),
      ).resolves.toBe(true);

      // The scrub frees space, so it must stay allowed while the disk-full
      // guard is raised.
      expect(backupBucketDb.transactionAsync).toHaveBeenCalledTimes(1);
      expect(backupBucketDb.transactionAsync).toHaveBeenCalledWith(
        expect.anything(),
        'readwrite',
        { allowWhenStorageFull: true },
      );
      expect(bucketCredentialDelete).toHaveBeenCalledTimes(1);
      expect(bucketCredentialDelete).toHaveBeenCalledWith(
        HL_AGENT_CREDENTIAL_ID,
      );
      expect(mockedLegacyIndexedDb.delete).toHaveBeenCalledTimes(1);
      expect(mockedLegacyIndexedDb.delete).toHaveBeenCalledWith(
        ELocalDBStoreNames.Credential,
        HL_AGENT_CREDENTIAL_ID,
      );
      expect(mockedLoggerAppErrorLog).not.toHaveBeenCalled();
    });

    it('returns true when no matching records exist', async () => {
      const { service, backupBucketDb, bucketCredentialDelete } = createService(
        {
          backupCredentials: [{ id: REGULAR_CREDENTIAL_ID }],
        },
      );
      mockedLegacyIndexedDb.getAll.mockResolvedValue([
        { id: REGULAR_CREDENTIAL_ID },
      ]);

      await expect(
        service.removeBackupHyperLiquidAgentCredentials(),
      ).resolves.toBe(true);

      expect(backupBucketDb.transactionAsync).not.toHaveBeenCalled();
      expect(bucketCredentialDelete).not.toHaveBeenCalled();
      expect(mockedLegacyIndexedDb.delete).not.toHaveBeenCalled();
      expect(mockedLoggerAppErrorLog).not.toHaveBeenCalled();
    });

    it('returns false when the bucket backup deletion throws', async () => {
      const { service, bucketCredentialDelete } = createService({
        backupCredentials: [{ id: HL_AGENT_CREDENTIAL_ID }],
      });
      bucketCredentialDelete.mockRejectedValue(new Error('bucket tx failed'));

      await expect(
        service.removeBackupHyperLiquidAgentCredentials(),
      ).resolves.toBe(false);

      expect(mockedLoggerAppErrorLog).toHaveBeenCalledWith(
        'Bucket backup HyperLiquid credential cleanup failed',
      );
      // The legacy branch is still attempted even after the bucket branch fails.
      expect(mockedLegacyIndexedDb.getAll).toHaveBeenCalledWith(
        ELocalDBStoreNames.Credential,
      );
    });

    it('returns false when the legacy DB cleanup throws', async () => {
      const { service } = createService({});
      mockedLegacyIndexedDb.getAll.mockRejectedValue(
        new Error('legacy db failed'),
      );

      await expect(
        service.removeBackupHyperLiquidAgentCredentials(),
      ).resolves.toBe(false);

      expect(mockedLoggerAppErrorLog).toHaveBeenCalledWith(
        'Legacy backup HyperLiquid credential cleanup failed',
      );
    });

    it('returns true without touching databases when backup is unsupported', async () => {
      platformEnv.isDesktop = false;
      const { service, backupBucketDb } = createService({});

      await expect(
        service.removeBackupHyperLiquidAgentCredentials(),
      ).resolves.toBe(true);

      expect(backupBucketDb.getAll).not.toHaveBeenCalled();
      expect(mockedLegacyIndexedDb.getAll).not.toHaveBeenCalled();
    });
  });

  describe('_backupDatabaseDaily', () => {
    it('scrubs stale agent rows inside the snapshot transaction', async () => {
      const {
        service,
        backupBucketDb,
        backupBucketTx,
        bucketCredentialDelete,
      } = createService({
        backupCredentials: [
          { id: HL_AGENT_CREDENTIAL_ID },
          { id: REGULAR_CREDENTIAL_ID },
        ],
      });

      await service._backupDatabaseDaily();

      // Snapshot write and agent-row deletes share the single transaction.
      expect(backupBucketDb.transactionAsync).toHaveBeenCalledTimes(1);
      expect(backupBucketTx.objectStore).toHaveBeenCalledWith(
        ELocalDBStoreNames.Credential,
      );
      expect(bucketCredentialDelete).toHaveBeenCalledTimes(1);
      expect(bucketCredentialDelete).toHaveBeenCalledWith(
        HL_AGENT_CREDENTIAL_ID,
      );
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledTimes(1);
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledWith(
        expect.objectContaining({ tx: backupBucketTx }),
      );
    });

    it('does not invoke removeBackupHyperLiquidAgentCredentials and advances lastDBBackupTime on success', async () => {
      const { service, appStatus } = createService({});
      const cleanupSpy = jest.spyOn(
        service,
        'removeBackupHyperLiquidAgentCredentials',
      );

      await service._backupDatabaseDaily();

      expect(cleanupSpy).not.toHaveBeenCalled();
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledTimes(1);
      expect(appStatus.setRawData).toHaveBeenCalledTimes(1);
      const updater = appStatus.setRawData.mock.calls[0][0];
      expect(updater(undefined)).toEqual(
        expect.objectContaining({ lastDBBackupTime: expect.any(Number) }),
      );
    });

    it('still advances lastDBBackupTime when the backup-bucket read throws', async () => {
      const { service, appStatus, backupBucketDb } = createService({});
      backupBucketDb.getAll.mockRejectedValue(
        new Error('backup bucket read failed'),
      );
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      await service._backupDatabaseDaily();

      // A scrub/snapshot failure must never leave the backup feature
      // permanently dead: the finally block still consumes the 24h window.
      expect(mockedMigrateAccountBucketRecords).not.toHaveBeenCalled();
      expect(backupBucketDb.transactionAsync).not.toHaveBeenCalled();
      expect(appStatus.setRawData).toHaveBeenCalledTimes(1);
      const updater = appStatus.setRawData.mock.calls[0][0];
      expect(updater(undefined)).toEqual(
        expect.objectContaining({ lastDBBackupTime: expect.any(Number) }),
      );
    });
  });

  describe('canRestoreFromLocalBackup', () => {
    it('excludes a desktop primary containing only account derivations', async () => {
      const { service } = createService({
        primaryCounts: { [ELocalDBStoreNames.AccountDerivation]: 1 },
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });

    it('returns true when primary account bucket is empty and backupAccount has wallet data', async () => {
      const { service } = createService({
        primaryContext: {
          verifyString: DEFAULT_VERIFY_STRING,
          nextHD: 1,
          nextWalletNo: 1,
        },
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(true);
    });

    it('returns false when backupAccount is completely empty (context undefined)', async () => {
      const { service } = createService({
        backupCounts: { [ELocalDBStoreNames.Wallet]: 3 },
        backupContext: undefined,
      });

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });

    it('returns false when backupAccount only has default context', async () => {
      const { service } = createService({
        backupContext: {
          verifyString: DEFAULT_VERIFY_STRING,
          nextHD: 1,
          nextWalletNo: 1,
        },
      });

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });

    it('returns false when primary account bucket has indexed accounts or wallets', async () => {
      const { service: withIndexed } = createService({
        primaryCounts: { [ELocalDBStoreNames.IndexedAccount]: 1 },
        backupCounts: { [ELocalDBStoreNames.Account]: 2 },
      });
      await expect(withIndexed.canRestoreFromLocalBackup()).resolves.toBe(
        false,
      );

      const { service: withWallet } = createService({
        primaryCounts: { [ELocalDBStoreNames.Wallet]: 4 },
        backupCounts: { [ELocalDBStoreNames.Account]: 2 },
      });
      await expect(withWallet.canRestoreFromLocalBackup()).resolves.toBe(false);
    });

    it('returns false on unsupported platforms, webDappMode, or travel mode', async () => {
      const { service } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });

      platformEnv.isDesktop = false;
      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);

      platformEnv.isDesktop = true;
      platformEnv.isWebDappMode = true;
      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);

      platformEnv.isWebDappMode = false;
      mockedTravelModeManager.getRuntimeEnvironment.mockResolvedValue({
        profile: { kind: 'travel-mode' },
        commands: { isBlocked: true },
      });
      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });

    it('returns false while a pending app reset marker exists', async () => {
      const { service } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      mockedAppResetState.readAppResetMarker.mockResolvedValue({
        operationId: 'reset-1',
      });

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });
  });

  describe('forceRestoreFromLocalBackup', () => {
    it.each(['ready_buckets', 'reset_lock', 'precheck'] as const)(
      'records a single sanitized failure during %s before any commit',
      async (stage) => {
        const { service, readyDb, primaryBucketDb, serviceApp } = createService(
          {},
        );
        const error = new DOMException(
          'private fixture content',
          'NotAllowedError',
        );
        if (stage === 'ready_buckets') {
          readyDb.mockImplementationOnce(() => {
            throw error;
          });
        } else if (stage === 'reset_lock') {
          mockedAppResetState.runWithAppResetLock.mockRejectedValueOnce(error);
        } else {
          mockedAppResetState.readAppResetMarker.mockRejectedValueOnce(error);
        }
        await expect(service.forceRestoreFromLocalBackup()).rejects.toBe(error);
        expect(primaryBucketDb.transactionAsync).not.toHaveBeenCalled();
        expect(serviceApp.restartApp).not.toHaveBeenCalled();
        expect(mockedLoggerAppErrorLog).toHaveBeenCalledTimes(1);
        expect(mockedLoggerAppErrorLog).toHaveBeenCalledWith(
          expect.stringContaining(
            JSON.stringify({
              stage,
              committed: false,
              category: 'access-denied',
            }),
          ),
        );
        expect(
          JSON.stringify(mockedLoggerAppErrorLog.mock.calls),
        ).not.toContain(error.message);
      },
    );

    it.each(['unreadable', 'exhausted'] as const)(
      'leaves primary and addresses intact if the archive is %s',
      async (failure) => {
        const {
          service,
          archiveKeys,
          addressDone,
          primaryBucketDb,
          serviceApp,
        } = createService({
          backupCounts: { [ELocalDBStoreNames.Account]: 1 },
        });
        if (failure === 'exhausted') {
          archiveKeys.mockResolvedValueOnce([String(Number.MAX_SAFE_INTEGER)]);
        } else {
          archiveKeys.mockRejectedValueOnce(
            new DOMException('fixture', 'NotReadableError'),
          );
        }
        await expect(
          service.forceRestoreFromLocalBackup(),
        ).rejects.toMatchObject({
          name:
            failure === 'exhausted' ? 'InvalidStateError' : 'NotReadableError',
        });
        expect(addressDone).not.toHaveBeenCalled();
        expect(primaryBucketDb.transactionAsync).not.toHaveBeenCalled();
        expect(serviceApp.restartApp).not.toHaveBeenCalled();
      },
    );

    it('drains archive writers before sampling IDs and holds new writes until primary commit', async () => {
      const { service, archiveKeys, primaryBucketDb } = createService({
        startupRecovery: true,
        backupContext: { verifyString: 'fixture-verifier' },
      });
      const release = Promise.withResolvers<void>();
      const pending = runWithDesktopArchiveLock(() => release.promise);
      let nextWriter: Promise<unknown> | undefined;
      archiveKeys.mockImplementationOnce(async () => {
        nextWriter = runWithDesktopArchiveLock(async () =>
          primaryBucketDb.get(),
        );
        return ['41'];
      });
      const restore = service.forceRestoreFromLocalBackup();
      await new Promise<void>((resolve) => setImmediate(resolve));
      const beforeRelease = archiveKeys.mock.calls.length;
      release.resolve();
      await pending;
      await expect(restore).resolves.toBe(true);
      expect(beforeRelease).toBe(0);
      await expect(nextWriter).resolves.toMatchObject({
        nextSignatureMessageId: 42,
        desktopBackupRestoreReceipt: expect.anything(),
      });
    });

    it('keeps the committed restore pending after address cleanup aborts and resumes it', async () => {
      const { service, addressDone, primaryBucketDb, serviceApp } =
        createService({
          startupRecovery: true,
          backupContext: { verifyString: 'fixture-verifier' },
        });
      const abort = new DOMException('fixture auxiliary error', 'AbortError');
      addressDone.mockImplementationOnce(async () => {
        throw abort;
      });
      await expect(service.forceRestoreFromLocalBackup()).rejects.toBe(abort);
      await expect(primaryBucketDb.get()).resolves.toHaveProperty(
        'desktopBackupRestoreReceipt',
      );
      expect(serviceApp.restartApp).not.toHaveBeenCalled();

      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);
      expect(addressDone).toHaveBeenCalledTimes(2);
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledTimes(1);
      expect(serviceApp.restartApp).toHaveBeenCalledTimes(1);
    });

    it('restores a protected startup backup without the rejected wallet DB or Jotai', async () => {
      const {
        service,
        readyDb,
        openDesktopBackupRestoreBuckets,
        primaryBucketDb,
        backupBucketDb,
        servicePassword,
        serviceOnboarding,
        serviceApp,
      } = createService({
        startupRecovery: true,
        backupCredentials: [
          { id: HL_AGENT_CREDENTIAL_ID },
          { id: REGULAR_CREDENTIAL_ID },
        ],
        backupContext: { verifyString: 'fixture-verifier' },
      });
      const order: string[] = [];
      setAppSessionUnlockedMock.mockImplementation(async () => {
        order.push('lock-session');
      });
      mockedMigrateAccountBucketRecords.mockImplementation(async () => {
        order.push('commit-primary');
      });
      jest
        .mocked(syncDesktopRestoredPasswordState)
        .mockImplementation(async () => {
          order.push('sync-password');
        });
      serviceApp.restartApp.mockImplementation(async () => {
        order.push('restart');
      });

      await expect(
        Promise.all([
          service.forceRestoreFromLocalBackup(),
          service.forceRestoreFromLocalBackup(),
        ]),
      ).resolves.toEqual([true, true]);
      expect(order).toEqual([
        'lock-session',
        'commit-primary',
        'sync-password',
        'restart',
      ]);
      expect(readyDb).not.toHaveBeenCalled();
      expect(openDesktopBackupRestoreBuckets).toHaveBeenCalledTimes(1);
      expect(primaryBucketDb.close).toHaveBeenCalledTimes(1);
      expect(backupBucketDb.close).toHaveBeenCalledTimes(1);
      expect(backupBucketDb.transactionAsync).toHaveBeenCalledWith(
        expect.any(Array),
        'readonly',
      );
      expect(primaryBucketDb.transactionAsync).toHaveBeenCalledWith(
        expect.any(Array),
        'readwrite',
        { durability: 'strict' },
      );
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledWith(
        expect.objectContaining({
          strict: true,
          records: expect.objectContaining({
            credential: [{ id: REGULAR_CREDENTIAL_ID }],
          }),
        }),
      );
      expect(syncDesktopRestoredPasswordState).toHaveBeenCalledWith(true);
      expect(mockedAtoms.passwordAtom.set).not.toHaveBeenCalled();
      expect(servicePassword.checkPasswordSet).not.toHaveBeenCalled();
      expect(serviceOnboarding.isOnboardingDone).not.toHaveBeenCalled();
    });

    it.each(['password', 'manual lock'])(
      'does not write the primary database when preflight rejects the %s record',
      async () => {
        const { service, serviceApp, primaryBucketDb } = createService({
          startupRecovery: true,
          backupCounts: { [ELocalDBStoreNames.Wallet]: 1 },
        });
        jest
          .mocked(preflightDesktopBackupPasswordState)
          .mockRejectedValueOnce(
            new DOMException(
              'Invalid lock controls',
              'InvalidPersistedPasswordState',
            ),
          );
        await expect(
          service.forceRestoreFromLocalBackup(),
        ).rejects.toMatchObject({
          name: 'InvalidPersistedPasswordState',
        });
        expect(primaryBucketDb.transactionAsync).not.toHaveBeenCalled();
        expect(mockedMigrateAccountBucketRecords).not.toHaveBeenCalled();
        expect(serviceApp.restartApp).not.toHaveBeenCalled();
      },
    );

    it('resumes the same restore after both password writes fail', async () => {
      const { service, serviceApp, backupBucketDb } = createService({
        startupRecovery: true,
        backupContext: { verifyString: 'fixture-verifier' },
      });
      const sync = jest.mocked(syncDesktopRestoredPasswordState);
      const report = jest.fn();
      setDesktopIndexedDbFaultReporter(report);
      report.mockClear();
      const lastError = new DOMException(
        'fixture private timeout',
        'TimeoutError',
      );
      sync
        .mockRejectedValueOnce(
          new DOMException('fixture private abort', 'AbortError'),
        )
        .mockRejectedValueOnce(lastError);
      await expect(service.forceRestoreFromLocalBackup()).rejects.toBe(
        lastError,
      );
      expect(report).toHaveBeenCalledWith({
        database: 'OneKeyGlobalStates',
        store: 'other',
        phase: 'backup-password-sync-retry',
        category: 'aborted-or-invalid-state',
        channel: 'other',
      });
      expect(mockedLoggerAppErrorLog).toHaveBeenCalledWith(
        'ServiceDBBackup forceRestoreFromLocalBackup failed: {"stage":"post_commit_cleanup","committed":true,"category":"timeout"}',
      );
      expect(serviceApp.restartApp).not.toHaveBeenCalled();
      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);
      expect(sync).toHaveBeenCalledTimes(3);
      expect(backupBucketDb.transactionAsync).toHaveBeenCalledTimes(1);
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledTimes(1);
      expect(serviceApp.restartApp).toHaveBeenCalledTimes(1);
    });

    it('reports the first password sync error when startup recovery retries successfully', async () => {
      const { service, serviceApp } = createService({
        startupRecovery: true,
        backupContext: { verifyString: 'fixture-verifier' },
      });
      const report = jest.fn();
      setDesktopIndexedDbFaultReporter(report);
      report.mockClear();
      jest
        .mocked(syncDesktopRestoredPasswordState)
        .mockRejectedValueOnce(
          new DOMException('fixture private read error', 'NotReadableError'),
        );
      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);
      expect(report.mock.calls).toEqual([
        [
          {
            database: 'OneKeyGlobalStates',
            store: 'other',
            phase: 'backup-password-sync-retry',
            category: 'unreadable',
            channel: 'other',
          },
        ],
      ]);
      expect(serviceApp.restartApp).toHaveBeenCalledTimes(1);
    });

    it('restores a user wallet from a sparse backup even without the default records', async () => {
      const { service, serviceApp } = createService({
        startupRecovery: true,
        backupCounts: { [ELocalDBStoreNames.Wallet]: 1 },
      });
      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledWith(
        expect.objectContaining({
          records: expect.objectContaining({ wallet: [{ id: 'Wallet-0' }] }),
        }),
      );
      expect(syncDesktopRestoredPasswordState).toHaveBeenCalledWith(false);
      expect(serviceApp.restartApp).toHaveBeenCalledTimes(1);
    });

    it.each([
      'travel-mode',
      'pending-reset',
      'other-window',
      'session',
      'primary-write',
      'password-sync',
    ] as const)('keeps startup recovery locked on %s', async (condition) => {
      const error = new Error('fixture recovery failure');
      const {
        service,
        serviceApp,
        openDesktopBackupRestoreBuckets,
        primaryBucketDb,
        primaryBucketTx,
      } = createService({
        startupRecovery: true,
        primaryTxCounts:
          condition === 'primary-write'
            ? { [ELocalDBStoreNames.Wallet]: 4 }
            : {},
        backupContext: { verifyString: 'fixture-verifier' },
      });
      if (condition === 'travel-mode') {
        mockedTravelModeManager.getRuntimeEnvironment.mockResolvedValue({
          profile: { kind: 'travel-mode' },
          commands: { isBlocked: true },
        });
      } else if (condition === 'pending-reset') {
        mockedAppResetState.readAppResetMarker.mockResolvedValue({
          operationId: 'fixture-operation',
        });
      } else if (condition === 'other-window') {
        mockedAppResetState.runWithAppResetLock.mockRejectedValueOnce(error);
      } else if (condition === 'session') {
        setAppSessionUnlockedMock.mockRejectedValueOnce(error);
      } else if (condition === 'password-sync') {
        jest.mocked(syncDesktopRestoredPasswordState).mockRejectedValue(error);
      }
      await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow();
      expect(serviceApp.restartApp).not.toHaveBeenCalled();
      expect(mockedAtoms.passwordAtom.set).not.toHaveBeenCalled();
      if (
        condition === 'travel-mode' ||
        condition === 'pending-reset' ||
        condition === 'other-window'
      ) {
        expect(openDesktopBackupRestoreBuckets).not.toHaveBeenCalled();
      } else {
        expect(primaryBucketDb.close).toHaveBeenCalledTimes(1);
      }
      if (condition === 'primary-write')
        expect(primaryBucketTx.abort).toHaveBeenCalledTimes(1);
      if (condition === 'password-sync')
        expect(syncDesktopRestoredPasswordState).toHaveBeenCalledTimes(2);
      else expect(mockedMigrateAccountBucketRecords).not.toHaveBeenCalled();
    });

    it('migrates backup data atomically, invalidates desktop unlock, filters HyperLiquid agent credentials, clears block, syncs state, and restarts', async () => {
      const { service, primaryBucketTx, serviceOnboarding, serviceApp } =
        createService({
          backupCredentials: [
            { id: HL_AGENT_CREDENTIAL_ID },
            { id: REGULAR_CREDENTIAL_ID },
          ],
          backupContext: { verifyString: 'encrypted-verify-string' },
        });

      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);

      expect(mockedAppResetState.runWithAppResetLock).toHaveBeenCalledTimes(1);
      expect(setAppSessionUnlockedMock).toHaveBeenCalledWith(false);
      expect(mockedLoggerAppErrorLog).not.toHaveBeenCalled();
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledTimes(1);
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledWith(
        expect.objectContaining({
          tx: primaryBucketTx,
          records: expect.objectContaining({
            credential: [{ id: REGULAR_CREDENTIAL_ID }],
          }),
        }),
      );
      expect(primaryBucketTx.abort).not.toHaveBeenCalled();
      expect(
        mockedAppResetState.clearWalletMigrationBlock,
      ).toHaveBeenCalledTimes(1);
      expect(syncDesktopRestoredPasswordState).toHaveBeenCalledWith(true);
      expect(
        mockedAtoms.desktopBackupRestorePendingAtom.set.mock.calls,
      ).toEqual([[true]]);
      expect(publishDesktopRestoredPasswordState).toHaveBeenCalledWith(true);
      expect(mockedAtoms.passwordAtom.set).toHaveBeenCalledTimes(2);
      const passwordUpdater = mockedAtoms.passwordAtom.set.mock.calls[0][0];
      expect(passwordUpdater({ unLock: true })).toEqual({ unLock: false });
      expect(serviceOnboarding.isOnboardingDone).toHaveBeenCalledTimes(1);
      expect(serviceApp.restartApp).toHaveBeenCalledWith({
        mode: EAppRestartMode.All,
        reason: 'serviceDBBackup.forceRestoreFromLocalBackup',
      });
    });

    it('refuses to overwrite a non-empty primary database before opening write transaction', async () => {
      const { service, primaryBucketDb, serviceApp } = createService({
        primaryCounts: { [ELocalDBStoreNames.Account]: 1 },
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });

      await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow(
        'Primary wallet database is not empty',
      );
      expect(primaryBucketDb.transactionAsync).not.toHaveBeenCalled();
      expect(mockedMigrateAccountBucketRecords).not.toHaveBeenCalled();
      expect(
        mockedAppResetState.clearWalletMigrationBlock,
      ).not.toHaveBeenCalled();
      expect(serviceApp.restartApp).not.toHaveBeenCalled();
    });

    it.each([ELocalDBStoreNames.Wallet, ELocalDBStoreNames.AccountDerivation])(
      'aborts before clearing addresses if another tab writes %s',
      async (store) => {
        const { service, primaryBucketTx, serviceApp, addressDone } =
          createService({
            primaryCounts: {},
            primaryTxCounts: {
              [store]: store === ELocalDBStoreNames.Wallet ? 4 : 1,
            },
            backupCounts: { [ELocalDBStoreNames.Account]: 1 },
          });

        await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow(
          'Primary wallet database is not empty',
        );
        expect(primaryBucketTx.abort).toHaveBeenCalledTimes(1);
        expect(addressDone).not.toHaveBeenCalled();
        expect(
          mockedAtoms.desktopBackupRestorePendingAtom.set.mock.calls,
        ).toEqual([[true], [false]]);
        expect(mockedMigrateAccountBucketRecords).not.toHaveBeenCalled();
        expect(
          mockedAppResetState.clearWalletMigrationBlock,
        ).not.toHaveBeenCalled();
        expect(serviceApp.restartApp).not.toHaveBeenCalled();
      },
    );

    it('refuses to restore while an app reset marker is still pending', async () => {
      const { service, primaryBucketDb, serviceApp } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      mockedAppResetState.readAppResetMarker.mockResolvedValue({
        operationId: 'reset-pending',
      });

      await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow(
        'app reset is still pending',
      );
      expect(primaryBucketDb.transactionAsync).not.toHaveBeenCalled();
      expect(mockedMigrateAccountBucketRecords).not.toHaveBeenCalled();
      expect(
        mockedAppResetState.clearWalletMigrationBlock,
      ).not.toHaveBeenCalled();
      expect(serviceApp.restartApp).not.toHaveBeenCalled();
    });

    it('aborts before activating backup if invalidating desktop unlock session fails', async () => {
      const { service, primaryBucketDb, serviceApp } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      setAppSessionUnlockedMock.mockRejectedValue(
        new Error('desktop ipc failed'),
      );

      await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow(
        'desktop ipc failed',
      );
      expect(primaryBucketDb.transactionAsync).not.toHaveBeenCalled();
      expect(mockedMigrateAccountBucketRecords).not.toHaveBeenCalled();
      expect(
        mockedAppResetState.clearWalletMigrationBlock,
      ).not.toHaveBeenCalled();
      expect(serviceApp.restartApp).not.toHaveBeenCalled();
    });

    it('deduplicates concurrent restore calls', async () => {
      const { service } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });

      const [r1, r2] = await Promise.all([
        service.forceRestoreFromLocalBackup(),
        service.forceRestoreFromLocalBackup(),
      ]);

      expect(r1).toBe(true);
      expect(r2).toBe(true);
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledTimes(1);
    });

    it('locks passwordAtom before commit and still restarts app if post-commit password sync fails', async () => {
      const { service, serviceApp } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      const callOrder: string[] = [];
      setAppSessionUnlockedMock.mockImplementation(async () => {
        callOrder.push('desktopLock');
      });
      mockedAtoms.passwordAtom.set.mockImplementation(async () => {
        callOrder.push('passwordAtomLock');
      });
      mockedMigrateAccountBucketRecords.mockImplementation(async () => {
        callOrder.push('commitPrimary');
      });
      jest
        .mocked(syncDesktopRestoredPasswordState)
        .mockRejectedValue(new Error('sync password failed'));

      await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow(
        'sync password failed',
      );
      expect(callOrder.slice(0, 3)).toEqual([
        'desktopLock',
        'passwordAtomLock',
        'commitPrimary',
      ]);
      expect(serviceApp.restartApp).toHaveBeenCalledTimes(1);
    });

    it('retains the receipt and runtime lock when the reload rejects', async () => {
      const { service, serviceApp, primaryBucketDb } = createService({
        backupContext: { verifyString: 'fixture-verifier' },
      });
      const error = new DOMException(
        'fixture reload rejection',
        'InvalidStateError',
      );
      serviceApp.restartApp.mockRejectedValueOnce(error);
      await expect(service.forceRestoreFromLocalBackup()).rejects.toBe(error);
      await expect(primaryBucketDb.get()).resolves.toHaveProperty(
        'desktopBackupRestoreReceipt',
      );
      expect(
        mockedAtoms.desktopBackupRestorePendingAtom.set.mock.calls,
      ).toEqual([[true]]);
      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);
      expect(mockedMigrateAccountBucketRecords).toHaveBeenCalledTimes(1);
    });

    it.each(['success', 'AbortError', 'QuotaExceededError'])(
      'attributes migration block cleanup retry and outcome to the control store (%s)',
      async (outcome) => {
        const { service, serviceApp, primaryBucketDb } = createService({
          backupCounts: { [ELocalDBStoreNames.Account]: 1 },
        });
        const report = jest.fn();
        setDesktopIndexedDbFaultReporter(report);
        const previousReports = report.mock.calls.length;
        const first = new DOMException('fixture details', 'AbortError');
        const final = new DOMException('fixture details', outcome);
        mockedAppResetState.clearWalletMigrationBlock.mockRejectedValueOnce(
          first,
        );
        if (outcome !== 'success') {
          mockedAppResetState.clearWalletMigrationBlock.mockRejectedValueOnce(
            final,
          );
          await expect(service.forceRestoreFromLocalBackup()).rejects.toBe(
            final,
          );
          expect(report).toHaveBeenCalledWith(
            expect.objectContaining({
              database: 'onekey-app-reset-control',
              store: 'control',
              phase: 'backup-migration-block-cleanup',
              category:
                outcome === 'AbortError'
                  ? 'aborted-or-invalid-state'
                  : 'quota-or-disk-full',
            }),
          );
        } else {
          await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(
            true,
          );
        }
        await expect(primaryBucketDb.get()).resolves.toHaveProperty(
          'desktopBackupRestoreReceipt',
        );
        expect(report).toHaveBeenCalledWith(
          expect.objectContaining({
            database: 'onekey-app-reset-control',
            store: 'control',
            phase: 'backup-migration-block-cleanup-retry',
            category: 'aborted-or-invalid-state',
          }),
        );
        const newReports = report.mock.calls.slice(previousReports);
        expect(newReports).toHaveLength(1);
        expect(newReports[0][0]).toMatchObject({
          phase:
            outcome === 'success'
              ? 'backup-migration-block-cleanup-retry'
              : 'backup-migration-block-cleanup',
        });
        expect(JSON.stringify(report.mock.calls)).not.toContain(
          'fixture details',
        );
        expect(serviceApp.restartApp).toHaveBeenCalledTimes(
          outcome === 'success' ? 1 : 0,
        );
        expect(
          mockedAppResetState.clearWalletMigrationBlock,
        ).toHaveBeenCalledTimes(2);
      },
    );

    it('retries clearWalletMigrationBlock once after commit when the first clear fails', async () => {
      const { service, serviceApp } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      mockedAppResetState.clearWalletMigrationBlock
        .mockRejectedValueOnce(new Error('transient storage error'))
        .mockResolvedValueOnce(undefined);

      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);
      expect(
        mockedAppResetState.clearWalletMigrationBlock,
      ).toHaveBeenCalledTimes(2);
      expect(serviceApp.restartApp).toHaveBeenCalledTimes(1);
    });

    it('blocks restart if password sync fails after retry for a password-protected backup', async () => {
      const { service, serviceApp } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
        backupContext: { verifyString: 'encrypted-verifier' },
      });
      jest
        .mocked(syncDesktopRestoredPasswordState)
        .mockRejectedValue(new Error('password verifier read failed'));

      await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow(
        'password verifier read failed',
      );
      expect(syncDesktopRestoredPasswordState).toHaveBeenCalledTimes(2);
      expect(
        mockedAtoms.desktopBackupRestorePendingAtom.set.mock.calls,
      ).toEqual([[true]]);
      expect(serviceApp.restartApp).not.toHaveBeenCalled();
    });
  });
});
