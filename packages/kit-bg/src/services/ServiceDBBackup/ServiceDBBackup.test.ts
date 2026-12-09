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
  settingsPersistAtom: {
    get: jest.fn(),
  },
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    getRuntimeEnvironment: jest.fn(async () => ({
      profile: { kind: 'standard' },
    })),
  },
}));

jest.mock(
  '../../migrations/indexedToBucketsMigration/indexedToBucketsMigration',
  () => ({
    __esModule: true,
    default: {
      checkCurrentDBIsMigrated: jest.fn(),
      migrateBackupedDataToBucket: jest.fn(),
    },
  }),
);

jest.mock('../appResetState', () => ({
  clearWalletMigrationBlock: jest.fn(async () => undefined),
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

import { DEFAULT_VERIFY_STRING } from '@onekeyhq/shared/src/consts/dbConsts';
import { EAppRestartMode } from '@onekeyhq/shared/src/modules3rdParty/appRestart/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ELocalDBStoreNames } from '../../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../../dbs/local/types';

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
        () => Promise<{ profile: { kind: string } }>
      >;
    };
  }
).travelModeManager;

const mockedIndexedToBucketsMigration = (
  jest.requireMock(
    '../../migrations/indexedToBucketsMigration/indexedToBucketsMigration',
  ) as {
    default: {
      checkCurrentDBIsMigrated: jest.MockedFunction<
        (params: { buckets: unknown }) => Promise<{
          isMigrated: boolean;
          accountBucket: unknown;
          backupAccountBucket: unknown;
        }>
      >;
      migrateBackupedDataToBucket: jest.MockedFunction<
        (params: unknown) => Promise<void>
      >;
    };
  }
).default;

const mockedAppResetState = jest.requireMock('../appResetState') as {
  clearWalletMigrationBlock: jest.MockedFunction<() => Promise<void>>;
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
  backupCredentials = [],
  primaryCounts = {},
  backupCounts = {},
  backupContext,
}: {
  backupCredentials?: ICredentialRow[];
  primaryCounts?: Partial<Record<ELocalDBStoreNames, number>>;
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
  const backupBucketTx = {
    objectStore: jest.fn(() => ({ delete: bucketCredentialDelete })),
  };
  const backupBucketDb = {
    getAll: jest.fn(
      async (_name: ELocalDBStoreNames): Promise<ICredentialRow[]> =>
        backupCredentials,
    ),
    count: jest.fn(
      async (name: ELocalDBStoreNames): Promise<number> =>
        backupCounts[name] ?? 0,
    ),
    get: jest.fn(async () => backupContext),
    transactionAsync: jest.fn(async () => backupBucketTx),
  };
  const primaryBucketDb = {
    getAll: jest.fn(
      async (_name: ELocalDBStoreNames): Promise<ICredentialRow[]> => [],
    ),
    count: jest.fn(
      async (name: ELocalDBStoreNames): Promise<number> =>
        primaryCounts[name] ?? 0,
    ),
  };
  const buckets = {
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
  const service = new ServiceDBBackup({
    backgroundApi: {
      localDb: { readyDb: nativeDb },
      simpleDb: { appStatus },
      servicePassword,
      serviceOnboarding,
      serviceApp,
    },
  });
  return {
    service,
    nativeDb,
    buckets,
    primaryBucketDb,
    backupBucketDb,
    backupBucketTx,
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

  beforeEach(() => {
    jest.clearAllMocks();
    platformEnv.isExtension = false;
    platformEnv.isDesktop = true;
    platformEnv.isWeb = false;
    platformEnv.isWebDappMode = false;
    mockedTravelModeManager.getRuntimeEnvironment.mockResolvedValue({
      profile: { kind: 'standard' },
    });
    mockedAppResetState.clearWalletMigrationBlock.mockResolvedValue(undefined);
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
    platformEnv.isExtension = originalPlatformFlags.isExtension;
    platformEnv.isDesktop = originalPlatformFlags.isDesktop;
    platformEnv.isWeb = originalPlatformFlags.isWeb;
    platformEnv.isWebDappMode = originalPlatformFlags.isWebDappMode;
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
      const { service } = createService();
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
      const { service, backupBucketDb } = createService();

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
      const { service, appStatus } = createService();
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
      const { service, appStatus, backupBucketDb } = createService();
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
    it('returns true when primary account bucket is empty and backupAccount has wallet data', async () => {
      const { service, primaryBucketDb, backupBucketDb } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        {
          isMigrated: false,
          accountBucket: primaryBucketDb,
          backupAccountBucket: backupBucketDb,
        },
      );

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(true);
    });

    it('returns false when backupAccount is completely empty (context undefined)', async () => {
      const { service, primaryBucketDb, backupBucketDb } = createService({
        backupCounts: { [ELocalDBStoreNames.Wallet]: 3 },
        backupContext: undefined,
      });
      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        {
          isMigrated: false,
          accountBucket: primaryBucketDb,
          backupAccountBucket: backupBucketDb,
        },
      );

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });

    it('returns false when backupAccount only has default context', async () => {
      const { service, primaryBucketDb, backupBucketDb } = createService({
        backupContext: {
          verifyString: DEFAULT_VERIFY_STRING,
          nextHD: 1,
          nextWalletNo: 1,
        },
      });
      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        {
          isMigrated: false,
          accountBucket: primaryBucketDb,
          backupAccountBucket: backupBucketDb,
        },
      );

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });

    it('returns false when primary account bucket is already migrated or has indexed accounts', async () => {
      const { service, primaryBucketDb, backupBucketDb } = createService({
        primaryCounts: { [ELocalDBStoreNames.IndexedAccount]: 1 },
        backupCounts: { [ELocalDBStoreNames.Account]: 2 },
      });
      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        {
          isMigrated: false,
          accountBucket: primaryBucketDb,
          backupAccountBucket: backupBucketDb,
        },
      );

      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);

      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        {
          isMigrated: true,
          accountBucket: primaryBucketDb,
          backupAccountBucket: backupBucketDb,
        },
      );
      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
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
      });
      await expect(service.canRestoreFromLocalBackup()).resolves.toBe(false);
    });
  });

  describe('forceRestoreFromLocalBackup', () => {
    it('migrates backup data, clears migration block, syncs password/onboarding state, and restarts app', async () => {
      const {
        service,
        primaryBucketDb,
        backupBucketDb,
        servicePassword,
        serviceOnboarding,
        serviceApp,
      } = createService({
        backupContext: { verifyString: 'encrypted-verify-string' },
      });
      const checkResult = {
        isMigrated: false,
        accountBucket: primaryBucketDb,
        backupAccountBucket: backupBucketDb,
      };
      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        checkResult,
      );
      mockedIndexedToBucketsMigration.migrateBackupedDataToBucket.mockResolvedValue(
        undefined,
      );

      await expect(service.forceRestoreFromLocalBackup()).resolves.toBe(true);

      expect(mockedAppResetState.runWithAppResetLock).toHaveBeenCalledTimes(1);
      expect(
        mockedIndexedToBucketsMigration.migrateBackupedDataToBucket,
      ).toHaveBeenCalledWith(checkResult);
      expect(
        mockedAppResetState.clearWalletMigrationBlock,
      ).toHaveBeenCalledTimes(1);
      expect(servicePassword.checkPasswordSet).toHaveBeenCalledTimes(1);
      expect(mockedAtoms.passwordAtom.set).toHaveBeenCalledTimes(1);
      const passwordUpdater = mockedAtoms.passwordAtom.set.mock.calls[0][0];
      expect(passwordUpdater({ unLock: true })).toEqual({ unLock: false });
      expect(serviceOnboarding.isOnboardingDone).toHaveBeenCalledTimes(1);
      expect(serviceApp.restartApp).toHaveBeenCalledWith({
        mode: EAppRestartMode.All,
        reason: 'serviceDBBackup.forceRestoreFromLocalBackup',
      });
    });

    it('refuses to overwrite a non-empty primary database', async () => {
      const { service, primaryBucketDb, backupBucketDb, serviceApp } =
        createService({
          backupCounts: { [ELocalDBStoreNames.Account]: 1 },
        });
      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        {
          isMigrated: true,
          accountBucket: primaryBucketDb,
          backupAccountBucket: backupBucketDb,
        },
      );

      await expect(service.forceRestoreFromLocalBackup()).rejects.toThrow(
        'Primary wallet database is not empty',
      );
      expect(
        mockedIndexedToBucketsMigration.migrateBackupedDataToBucket,
      ).not.toHaveBeenCalled();
      expect(
        mockedAppResetState.clearWalletMigrationBlock,
      ).not.toHaveBeenCalled();
      expect(serviceApp.restartApp).not.toHaveBeenCalled();
    });

    it('deduplicates concurrent restore calls', async () => {
      const { service, primaryBucketDb, backupBucketDb } = createService({
        backupCounts: { [ELocalDBStoreNames.Account]: 1 },
      });
      mockedIndexedToBucketsMigration.checkCurrentDBIsMigrated.mockResolvedValue(
        {
          isMigrated: false,
          accountBucket: primaryBucketDb,
          backupAccountBucket: backupBucketDb,
        },
      );
      mockedIndexedToBucketsMigration.migrateBackupedDataToBucket.mockResolvedValue(
        undefined,
      );

      const [r1, r2] = await Promise.all([
        service.forceRestoreFromLocalBackup(),
        service.forceRestoreFromLocalBackup(),
      ]);

      expect(r1).toBe(true);
      expect(r2).toBe(true);
      expect(
        mockedIndexedToBucketsMigration.migrateBackupedDataToBucket,
      ).toHaveBeenCalledTimes(1);
    });
  });
});
