/* eslint-disable @typescript-eslint/unbound-method -- Jest spies do not use this binding. */
/* eslint-disable import/first */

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

jest.mock('../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    reset: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../dbs/simple/simpleDb', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../dbs/simple/base/nativeEarnStorage', () => ({
  resetNativeEarnStorageForAppReset: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../dbs/simple/tableStore/createTableStore', () => ({
  clearAllTableStoresForAppReset: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../dbs/simple/mapStore/createMapStore', () => ({
  clearAllMapStoresForAppReset: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../dbs/local/localSecretEnvelope', () => ({
  DEFAULT_SECURE_STORAGE_LSE_GLOBAL_KEY_REF: 'onekey_lse_secure_storage_v1',
  deleteMmkvProfileKeyForLocalSecretEnvelope: jest.fn(),
  localSecretEnvelopeService: {
    clearCapabilityCache: jest.fn(),
  },
}));

jest.mock('../states/jotai/jotaiStorage', () => ({
  clearNativeJotaiStorageForReset: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../migrations/v4ToV5Migration/v4appStorage', () => ({
  v4appStorage: {
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/intercom/visitorStorage',
  () => ({
    resetIntercomVisitorStorage: jest.fn(async () => {}),
  }),
);

jest.mock('@onekeyhq/shared/src/storage/instance/syncStorageInstance', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/storage/instance/syncStorageInstance')
  >('@onekeyhq/shared/src/storage/instance/syncStorageInstance');
  return {
    ...actual,
    coldStartCacheStorage: {
      clearAll: jest.fn().mockResolvedValue(undefined),
    },
  };
});

jest.mock(
  '@onekeyhq/shared/src/storage/instance/secureStorageInstance',
  () => ({
    __esModule: true,
    default: {
      removeSecureItem: jest.fn(),
      getSecureItem: jest.fn(),
      setSecureItem: jest.fn(),
      isPersistenceAvailable: jest.fn(),
    },
  }),
);

jest.mock('@onekeyhq/shared/src/storage/SnapshotCache', () => ({
  clearAllSnapshotCaches: jest.fn().mockResolvedValue(undefined),
}));

const mockResetRevoke = jest
  .fn<Promise<string>, [AbortSignal, { simulateTimeout?: boolean }?]>()
  .mockResolvedValue('skipped');
const mockResetAuthErase = jest
  .fn<Promise<void>, []>()
  .mockResolvedValue(undefined);

jest.mock('./recoveryTestFaults', () => ({
  takeRecoveryTestFault: jest.fn().mockResolvedValue(false),
}));

jest.mock('./ServicePrime/primeAuthSessionAccess', () => ({
  beginSupabaseAuthAppReset: () => ({
    revoke: mockResetRevoke,
    erase: mockResetAuthErase,
  }),
}));

import {
  IDBCursor,
  IDBDatabase,
  IDBFactory,
  IDBIndex,
  IDBObjectStore,
  IDBRequest,
  IDBTransaction,
} from 'fake-indexeddb';
import { openDB } from 'idb';

import { ECloudBackupProviderType } from '@onekeyhq/shared/src/cloudBackup/cloudBackupTypes';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { IndexedDBPromised } from '@onekeyhq/shared/src/IndexedDBPromised';
import { EAppRestartMode } from '@onekeyhq/shared/src/modules3rdParty/appRestart/types';
import { resetIntercomVisitorStorage } from '@onekeyhq/shared/src/modules3rdParty/intercom/visitorStorage';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { INDEXED_DB_CRYPTO_KEY_DB_NAME } from '@onekeyhq/shared/src/storage/indexedDbCryptoKeyStore';
import secureStorage from '@onekeyhq/shared/src/storage/instance/secureStorageInstance';
import { clearAllSnapshotCaches } from '@onekeyhq/shared/src/storage/SnapshotCache';
import resetUtils from '@onekeyhq/shared/src/utils/resetUtils';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

import {
  DESKTOP_LEGACY_MIGRATION_STORE,
  INDEXED_DB_NAME,
  LEGACY_INDEXED_DB_NAME,
} from '../dbs/local/consts';
import localDb from '../dbs/local/localDb';
import { ELocalDBStoreNames } from '../dbs/local/localDBStoreNames';
import { EIndexedDBBucketNames } from '../dbs/local/types';
import { resetNativeEarnStorageForAppReset } from '../dbs/simple/base/nativeEarnStorage';

import {
  beginAppResetSummary,
  completeDesktopWalletLayout,
  getAppResetSummaryLog,
  isWalletMigrationBlockedByReset,
  prepareDesktopWalletBucketErasure,
  readAppResetMarker,
  readAppResetPrivacyCleanup,
  readCancelledDesktopWalletErasure,
  readDesktopWalletLayoutCompleted,
  recordDesktopWalletErasure,
  runWithDesktopWalletErasureLock,
  saveAppResetSummary,
  unblockWalletMigrationAfterReset,
  writeAppResetMarker,
} from './appResetState';
import { takeRecoveryTestFault } from './recoveryTestFaults';
import ServiceApp from './ServiceApp';
import { LocalBackupPasswordCache } from './ServiceCloudBackupV2/localBackupPasswordCache';
import { RecoveryCacheErasureError } from './ServiceCloudBackupV2/RecoveryCacheErasureError';
import ServiceCloudBackupV2 from './ServiceCloudBackupV2/ServiceCloudBackupV2';
import { resetIdentityRecoveryStateForTest } from './ServiceIdentityExit/identityLifecycleMutex';
import { biologyAuthUtils } from './ServicePassword/biologyAuthUtils';
import { walletConnectStorageResetFence } from './ServiceWalletConnect/walletConnectStorageReset';

afterEach(() => {
  resetUtils.endResetting();
  resetIdentityRecoveryStateForTest('ready');
  jest.useRealTimers();
  mockResetRevoke.mockReset().mockResolvedValue('skipped');
  mockResetAuthErase.mockReset().mockResolvedValue(undefined);
  jest.mocked(takeRecoveryTestFault).mockReset().mockResolvedValue(false);
});

const mockedLocalSecretEnvelopeModule = jest.requireMock(
  '../dbs/local/localSecretEnvelope',
) as {
  deleteMmkvProfileKeyForLocalSecretEnvelope: jest.MockedFunction<
    () => Promise<void>
  >;
  localSecretEnvelopeService: {
    clearCapabilityCache: jest.MockedFunction<() => void>;
  };
};
const mockDeleteMmkvProfileKeyForLocalSecretEnvelope =
  mockedLocalSecretEnvelopeModule.deleteMmkvProfileKeyForLocalSecretEnvelope;
const mockClearLocalSecretEnvelopeCapabilityCache =
  mockedLocalSecretEnvelopeModule.localSecretEnvelopeService
    .clearCapabilityCache;
const mockRemoveSecureItem = (
  jest.requireMock(
    '@onekeyhq/shared/src/storage/instance/secureStorageInstance',
  ) as {
    default: {
      removeSecureItem: jest.MockedFunction<(key: string) => Promise<void>>;
    };
  }
).default.removeSecureItem;

describe('ServiceApp.resetApp', () => {
  const originalIsNative = platformEnv.isNative;

  beforeEach(() => {
    platformEnv.isNative = originalIsNative;
    jest.clearAllMocks();
  });

  afterEach(() => {
    platformEnv.isNative = originalIsNative;
    jest.restoreAllMocks();
  });

  test.each([undefined, false, true])(
    'passes explicit recovery policy %s before wallet cleanup',
    async (preserveBackupRecovery) => {
      const originalIOS = platformEnv.isNativeIOS;
      platformEnv.isNativeIOS = true;
      try {
        const prepareLocalRecoveryForReset = jest
          .fn()
          .mockResolvedValue(undefined);
        const service = new ServiceApp({
          backgroundApi: {
            serviceLiveActivity: { stopForPrivacyTransition: jest.fn() },
            serviceCloudBackupV2: {
              prepareLocalRecoveryForReset,
              finishLocalRecoveryReset: jest.fn(),
            },
            serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
            serviceNotification: { unregisterClient: jest.fn() },
          },
        });
        const resetData = jest
          .spyOn(
            service as unknown as { resetData: () => Promise<void> },
            'resetData',
          )
          .mockResolvedValue(undefined);
        jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);
        jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
        await service.resetApp({ preserveBackupRecovery });
        expect(prepareLocalRecoveryForReset).toHaveBeenCalledWith({
          preserve: preserveBackupRecovery ?? false,
        });
        expect(
          prepareLocalRecoveryForReset.mock.invocationCallOrder[0],
        ).toBeLessThan(resetData.mock.invocationCallOrder[0]);
      } finally {
        platformEnv.isNativeIOS = originalIOS;
      }
    },
  );

  test('still wipes wallet data but reports a failed recovery erasure and does not restart', async () => {
    const originalIOS = platformEnv.isNativeIOS;
    platformEnv.isNativeIOS = true;
    try {
      const service = new ServiceApp({
        backgroundApi: {
          serviceLiveActivity: { stopForPrivacyTransition: jest.fn() },
          serviceCloudBackupV2: {
            finishLocalRecoveryReset: jest.fn(),
            prepareLocalRecoveryForReset: jest
              .fn()
              .mockRejectedValue(new RecoveryCacheErasureError()),
          },
          serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
          serviceNotification: { unregisterClient: jest.fn() },
        },
      });
      const resetData = jest
        .spyOn(
          service as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockResolvedValue(undefined);
      const restart = jest
        .spyOn(service, 'restartApp')
        .mockResolvedValue(undefined);
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      await expect(service.resetApp()).rejects.toThrow(
        'Recovery cache erasure failed',
      );
      expect(resetData).toHaveBeenCalled();
      expect(restart).not.toHaveBeenCalled();
    } finally {
      platformEnv.isNativeIOS = originalIOS;
    }
  });

  test('still wipes wallet data when Live Activity cleanup fails', async () => {
    const originalIOS = platformEnv.isNativeIOS;
    platformEnv.isNativeIOS = true;
    try {
      const stop = jest.fn().mockRejectedValue(new Error('unavailable'));
      const service = new ServiceApp({
        backgroundApi: {
          serviceLiveActivity: { stopForPrivacyTransition: stop },
          serviceCloudBackupV2: {
            finishLocalRecoveryReset: jest.fn(),
            prepareLocalRecoveryForReset: jest.fn(),
          },
          serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
          serviceNotification: { unregisterClient: jest.fn() },
        },
      });
      const resetData = jest
        .spyOn(
          service as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockResolvedValue(undefined);
      const restart = jest
        .spyOn(service, 'restartApp')
        .mockResolvedValue(undefined);
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      await expect(service.resetApp()).rejects.toThrow(
        'Live Activity cleanup failed',
      );
      expect(stop.mock.invocationCallOrder[0]).toBeLessThan(
        resetData.mock.invocationCallOrder[0],
      );
      expect(restart).toHaveBeenCalledWith({
        mode: EAppRestartMode.All,
        reason: 'auth.resetData',
      });
      expect(resetData.mock.invocationCallOrder[0]).toBeLessThan(
        restart.mock.invocationCallOrder[0],
      );
    } finally {
      platformEnv.isNativeIOS = originalIOS;
    }
  });

  test('still wipes wallet data when Live Activity cleanup never completes', async () => {
    const originalIOS = platformEnv.isNativeIOS;
    platformEnv.isNativeIOS = true;
    jest.useFakeTimers();
    try {
      const stop = jest.fn(() => new Promise<void>(() => {}));
      const service = new ServiceApp({
        backgroundApi: {
          serviceLiveActivity: { stopForPrivacyTransition: stop },
          serviceCloudBackupV2: {
            finishLocalRecoveryReset: jest.fn(),
            prepareLocalRecoveryForReset: jest.fn(),
          },
          serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
          serviceNotification: { unregisterClient: jest.fn() },
        },
      });
      const resetData = jest
        .spyOn(
          service as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockResolvedValue(undefined);
      const restart = jest
        .spyOn(service, 'restartApp')
        .mockResolvedValue(undefined);
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      const reset = service.resetApp();
      const resetResult = reset.then(
        () => undefined,
        (error: unknown) => error,
      );
      await jest.advanceTimersByTimeAsync(2999);
      expect(stop).toHaveBeenCalledTimes(1);
      expect(resetData).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await expect(resetResult).resolves.toEqual(
        expect.objectContaining({ message: 'Live Activity cleanup failed' }),
      );
      expect(resetData).toHaveBeenCalledTimes(1);
      expect(restart).toHaveBeenCalledWith({
        mode: EAppRestartMode.All,
        reason: 'auth.resetData',
      });
      expect(resetData.mock.invocationCallOrder[0]).toBeLessThan(
        restart.mock.invocationCallOrder[0],
      );
    } finally {
      jest.useRealTimers();
      platformEnv.isNativeIOS = originalIOS;
    }
  });

  test.each(['recovery', 'wallet', 'restart'])(
    'keeps the reset barrier closed after a %s failure',
    async (stage) => {
      const order: string[] = [];
      const prepare = jest.fn(async () => {
        order.push('prepare');
        if (stage === 'recovery') throw new OneKeyLocalError('unavailable');
      });
      const finish = jest.fn(async () => {
        order.push('release');
      });
      const service = new ServiceApp({
        backgroundApi: {
          serviceCloudBackupV2: {
            prepareLocalRecoveryForReset: prepare,
            finishLocalRecoveryReset: finish,
          },
          serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
          serviceNotification: { unregisterClient: jest.fn() },
        },
      });
      const resetData = jest
        .spyOn(
          service as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockImplementation(async () => {
          order.push('wallet-wipe');
          if (stage === 'wallet')
            throw new OneKeyLocalError('wallet unavailable');
        });
      const restart = jest
        .spyOn(service, 'restartApp')
        .mockImplementation(async () => {
          order.push('restart');
          if (stage === 'restart') throw new OneKeyLocalError('restart failed');
        });
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      await expect(service.resetApp()).rejects.toThrow();
      expect(finish).not.toHaveBeenCalled();
      expect(resetUtils.getIsResetting()).toBe(true);
      expect(resetData).toHaveBeenCalledTimes(stage === 'recovery' ? 0 : 1);
      expect(restart).toHaveBeenCalledTimes(stage === 'restart' ? 1 : 0);
    },
  );

  test('coalesces overlapping resets and keeps a failed lifecycle isolated', async () => {
    let release: (() => void) | undefined;
    let announce: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      announce = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prepare = jest.fn();
    const finish = jest.fn();
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: {
          prepareLocalRecoveryForReset: prepare,
          finishLocalRecoveryReset: finish,
        },
        serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
        serviceNotification: { unregisterClient: jest.fn() },
      },
    });
    jest
      .spyOn(
        service as unknown as { resetData: () => Promise<void> },
        'resetData',
      )
      .mockImplementation(async () => {
        announce?.();
        await pending;
        throw new OneKeyLocalError('wipe failed');
      });
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const first = service.resetApp();
    await started;
    const second = service.resetApp();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
    const results = Promise.allSettled([first, second]);
    release?.();
    expect((await results).map((result) => result.status)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
    expect(resetUtils.getIsResetting()).toBe(true);
  });

  test('waits for real cloud-service import barrier before ServiceApp wipes wallets', async () => {
    const order: string[] = [];
    let announce: (() => void) | undefined;
    let release: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      announce = resolve;
    });
    const writing = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transfer = {
      isImportTaskActive: jest.fn(async () => true),
      getSelectedTransferData: jest.fn(async () => ({
        wallets: [],
        importedAccounts: [],
        watchingAccounts: [],
      })),
      initImportProgress: jest.fn(),
      resetImportProgress: jest.fn(),
      completeImportProgress: jest.fn(),
      startImport: jest.fn(async () => {
        announce?.();
        await writing;
        order.push('last-wallet-write');
        return { success: true, taskUUID: 'synthetic-task', errorsInfo: [] };
      }),
    };
    jest
      .spyOn(ServiceCloudBackupV2.prototype, 'init')
      .mockResolvedValue(undefined);
    const cloud = new ServiceCloudBackupV2({
      backgroundApi: { servicePrimeTransfer: transfer },
    });
    jest.spyOn(cloud, 'restorePreparePrivateData').mockResolvedValue({
      credentials: {},
      decryptedCredentials: {},
      importedAccounts: {},
      watchingAccounts: {},
      wallets: {},
    });
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: cloud,
        serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
        serviceNotification: { unregisterClient: jest.fn() },
      },
    });
    const resetData = jest
      .spyOn(
        service as unknown as { resetData: () => Promise<void> },
        'resetData',
      )
      .mockImplementation(async () => {
        order.push('wallet-wipe');
      });
    jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    const restoring = cloud.restore({
      taskUUID: 'synthetic-task',
      password: 'synthetic-password',
      payload: {
        privateDataEncrypted: 'synthetic-encrypted-data',
        publicData: {
          dataTime: 1,
          totalWalletsCount: 0,
          totalAccountsCount: 0,
          walletDetails: [],
        },
        appVersion: 'test',
        isEmptyData: false,
        isWatchingOnly: true,
      },
    });
    await started;
    const resetting = service.resetApp();
    expect(resetData).not.toHaveBeenCalled();
    release?.();
    await Promise.all([restoring, resetting]);
    expect(order).toEqual(['last-wallet-write', 'wallet-wipe']);
    expect(transfer.completeImportProgress).not.toHaveBeenCalled();
  });

  test('destroys both native LSE keys during App Reset', async () => {
    platformEnv.isNative = true;
    mockDeleteMmkvProfileKeyForLocalSecretEnvelope.mockResolvedValue(undefined);
    mockRemoveSecureItem.mockResolvedValue(undefined);
    const service = new ServiceApp({ backgroundApi: {} as never });

    await (
      service as unknown as {
        resetNativeLocalSecretEnvelopeKeys: () => Promise<void>;
      }
    ).resetNativeLocalSecretEnvelopeKeys();

    expect(
      mockDeleteMmkvProfileKeyForLocalSecretEnvelope,
    ).toHaveBeenCalledTimes(1);
    expect(mockRemoveSecureItem).toHaveBeenCalledWith(
      'onekey_lse_secure_storage_v1',
    );
    expect(mockClearLocalSecretEnvelopeCapabilityCache).toHaveBeenCalledTimes(
      1,
    );
  });

  test('attempts secure-storage erasure when MMKV erasure fails', async () => {
    platformEnv.isNative = true;
    mockDeleteMmkvProfileKeyForLocalSecretEnvelope.mockRejectedValue(
      new Error('MMKV unavailable'),
    );
    mockRemoveSecureItem.mockResolvedValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const service = new ServiceApp({ backgroundApi: {} as never });

    await expect(
      (
        service as unknown as {
          resetNativeLocalSecretEnvelopeKeys: () => Promise<void>;
        }
      ).resetNativeLocalSecretEnvelopeKeys(),
    ).rejects.toThrow('Native wallet encryption key erasure failed');

    expect(mockRemoveSecureItem).toHaveBeenCalledTimes(1);
    expect(mockClearLocalSecretEnvelopeCapabilityCache).toHaveBeenCalledTimes(
      1,
    );
  });

  test('cleans locally before the logout deadline and restarts at the deadline', async () => {
    jest.useFakeTimers();
    mockResetRevoke.mockImplementation(() => new Promise(() => {}));
    const unregisterClient = jest.fn(() => new Promise(() => {}));
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: { prepareLocalRecoveryForReset: jest.fn() },
        serviceNotification: { unregisterClient },
      },
    });
    const resetData = jest
      .spyOn(
        service as unknown as { resetData: () => Promise<void> },
        'resetData',
      )
      .mockResolvedValue(undefined);
    const restartApp = jest
      .spyOn(service, 'restartApp')
      .mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);

    const reset = service.resetApp();
    await jest.advanceTimersByTimeAsync(0);

    expect(mockResetAuthErase).toHaveBeenCalledTimes(1);
    expect(resetData).toHaveBeenCalledTimes(1);
    expect(restartApp).not.toHaveBeenCalled();
    const [signal] = mockResetRevoke.mock.calls[0];
    expect(unregisterClient).toHaveBeenCalledWith({ signal });
    expect(signal.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(signal.aborted).toBe(true);
    await reset;
    expect(restartApp).toHaveBeenCalledWith({
      mode: EAppRestartMode.All,
      reason: 'auth.resetData',
    });
  });

  test('shows a developer-only fault marker and continues local reset when the simulation is armed', async () => {
    jest.useFakeTimers();
    const takeFault = jest
      .mocked(takeRecoveryTestFault)
      .mockResolvedValueOnce(true);
    mockResetRevoke.mockImplementation(
      (signal, options) =>
        new Promise<string>((resolve) => {
          expect(options).toEqual({ simulateTimeout: true });
          signal.addEventListener('abort', () => resolve('skipped'), {
            once: true,
          });
        }),
    );
    const emit = jest.spyOn(appEventBus, 'emit');
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: { prepareLocalRecoveryForReset: jest.fn() },
        serviceNotification: { unregisterClient: jest.fn() },
      },
    });
    const resetData = jest
      .spyOn(
        service as unknown as { resetData: () => Promise<void> },
        'resetData',
      )
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);

    const reset = service.resetApp();
    await jest.advanceTimersByTimeAsync(0);
    expect(takeFault).toHaveBeenCalledWith('resetRemoteTimeout');
    expect(emit).toHaveBeenCalledWith(
      EAppEventBusNames.ShowToast,
      expect.objectContaining({
        method: 'error',
        title: '开发者模拟：远程撤销请求挂起',
      }),
    );
    expect(resetData).toHaveBeenCalledTimes(1);
    const [signal] = mockResetRevoke.mock.calls[0];
    expect(signal.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(signal.aborted).toBe(true);
    await reset;
  });

  test('stops after an unresolved local drain and joins it on retry', async () => {
    jest.useFakeTimers();
    let releaseDrain: (() => void) | undefined;
    const prepareLocalRecoveryForReset = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseDrain = resolve;
        }),
    );
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: { prepareLocalRecoveryForReset },
        serviceNotification: { unregisterClient: jest.fn() },
      },
    });
    const resetData = jest
      .spyOn(
        service as unknown as { resetData: () => Promise<void> },
        'resetData',
      )
      .mockResolvedValue(undefined);
    jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);

    await Promise.all([
      expect(service.resetApp()).rejects.toThrow('drain recovery'),
      jest.advanceTimersByTimeAsync(30_000),
    ]);
    expect(resetData).not.toHaveBeenCalled();
    expect(resetUtils.getIsResetting()).toBe(true);

    const retry = service.resetApp();
    await jest.advanceTimersByTimeAsync(0);
    expect(prepareLocalRecoveryForReset).toHaveBeenCalledTimes(1);
    releaseDrain?.();
    await retry;
    expect(resetData).toHaveBeenCalledTimes(1);
  });

  test('resumes an interrupted cleanup from its durable marker before normal startup', async () => {
    const globals = {
      indexedDB: new IDBFactory(),
      IDBRequest,
      IDBDatabase,
      IDBObjectStore,
      IDBTransaction,
      IDBIndex,
      IDBCursor,
    };
    const descriptors = Object.getOwnPropertyDescriptors(globalThis);
    Object.assign(globalThis, globals);
    try {
      const prepare = jest.fn();
      const makeService = () =>
        new ServiceApp({
          backgroundApi: {
            serviceCloudBackupV2: { prepareLocalRecoveryForReset: prepare },
            serviceNotification: { unregisterClient: jest.fn() },
          },
        });
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      const interrupted = makeService();
      jest
        .spyOn(
          interrupted as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockRejectedValue(new Error('synthetic interruption'));
      await expect(
        interrupted.resetApp({ preserveBackupRecovery: true }),
      ).rejects.toThrow('synthetic interruption');
      await expect(readAppResetMarker()).resolves.toMatchObject({
        preserveBackupRecovery: true,
      });

      const cold = makeService();
      const clean = jest
        .spyOn(
          cold as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockResolvedValue(undefined);
      const restart = jest
        .spyOn(cold, 'restartApp')
        .mockResolvedValue(undefined);
      const startup = cold.waitForAppResetDecision();
      const operationId = await cold.getInterruptedAppResetId();
      expect(operationId).toBeDefined();
      expect(clean).not.toHaveBeenCalled();
      await expect(
        cold.resumeInterruptedAppReset(operationId ?? ''),
      ).resolves.toBe(true);
      await expect(startup).resolves.toBe(true);
      expect(prepare).toHaveBeenLastCalledWith({ preserve: true });
      expect(clean).toHaveBeenCalledTimes(1);
      expect(restart).toHaveBeenCalledTimes(1);
      expect(mockResetRevoke).toHaveBeenCalledTimes(1);
      await expect(readAppResetMarker()).resolves.toBeUndefined();
    } finally {
      for (const key of Object.keys(globals)) {
        if (descriptors[key]) {
          Object.defineProperty(globalThis, key, descriptors[key]);
        } else {
          Reflect.deleteProperty(globalThis, key);
        }
      }
    }
  });

  test('clears renderer-owned IndexedDBs after Desktop reload even with a held connection', async () => {
    const globals = {
      indexedDB: new IDBFactory(),
      IDBRequest,
      IDBDatabase,
      IDBObjectStore,
      IDBTransaction,
      IDBIndex,
      IDBCursor,
    };
    const descriptors = Object.getOwnPropertyDescriptors(globalThis);
    const wasDesktop = platformEnv.isDesktop;
    Object.assign(globalThis, globals);
    platformEnv.isDesktop = true;
    const databaseName = 'desktop-held-third-party';
    const store = 'records';
    const openRequest = indexedDB.open(databaseName);
    openRequest.onupgradeneeded = () => {
      openRequest.result.createObjectStore(store).put('before-reset', 'key');
    };
    const heldConnection = await new Promise<IDBDatabase>((resolve, reject) => {
      openRequest.onsuccess = () => resolve(openRequest.result);
      openRequest.onerror = () => reject(openRequest.error);
    });
    try {
      const backgroundApi = {
        serviceCloudBackupV2: { prepareLocalRecoveryForReset: jest.fn() },
        serviceNotification: { unregisterClient: jest.fn() },
      };
      const old = new ServiceApp({ backgroundApi });
      const resetData = jest
        .spyOn(
          old as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockResolvedValue(undefined);
      const restart = jest
        .spyOn(old, 'restartApp')
        .mockResolvedValue(undefined);
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);

      await old.resetApp();
      expect(resetData).toHaveBeenCalledTimes(1);
      expect(restart).toHaveBeenCalledTimes(1);
      await expect(readAppResetMarker()).resolves.toMatchObject({
        desktopIndexedDBCleanup: true,
      });
      expect((await indexedDB.databases()).map(({ name }) => name)).toContain(
        databaseName,
      );

      // A sibling renderer might still hold the database after reload.
      resetUtils.endResetting();
      const fresh = new ServiceApp({ backgroundApi });
      const restartFresh = jest
        .spyOn(fresh, 'restartApp')
        .mockResolvedValue(undefined);
      await expect(
        fresh.resumeInterruptedAppReset(
          (await readAppResetMarker())?.operationId ?? '',
        ),
      ).resolves.toBe(false);
      expect(restartFresh).not.toHaveBeenCalled();
      expect(
        backgroundApi.serviceCloudBackupV2.prepareLocalRecoveryForReset,
      ).toHaveBeenCalledTimes(1);
      const count = heldConnection
        .transaction(store)
        .objectStore(store)
        .count();
      await expect(
        new Promise<number>((resolve, reject) => {
          count.onsuccess = () => resolve(count.result);
          count.onerror = () => reject(count.error);
        }),
      ).resolves.toBe(0);
      await expect(readAppResetMarker()).resolves.toBeUndefined();
    } finally {
      heldConnection.close();
      platformEnv.isDesktop = wasDesktop;
      for (const key of Object.keys(globals)) {
        if (descriptors[key]) {
          Object.defineProperty(globalThis, key, descriptors[key]);
        } else {
          Reflect.deleteProperty(globalThis, key);
        }
      }
    }
  });

  test.each(['sentry-offline', 'future-sdk'])(
    'clears %s without waiting for a held connection or blocking new opens',
    async (name) => {
      const indexedDB = new IDBFactory();
      const descriptor = Object.getOwnPropertyDescriptor(
        globalThis,
        'indexedDB',
      );
      const wasDesktop = platformEnv.isDesktop;
      const store = 'keyvaluestorage';
      const open = indexedDB.open(name);
      open.onupgradeneeded = () => {
        open.result.createObjectStore(store).put('test-session', 'session');
      };
      const held = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      Object.assign(globalThis, { indexedDB });
      platformEnv.isDesktop = false;

      try {
        const deletion = jest.spyOn(indexedDB, 'deleteDatabase');
        const log = jest.fn();
        const makeService = () =>
          new ServiceApp({ backgroundApi: {} }) as unknown as {
            clearRemainingBrowserData: (logger: typeof log) => Promise<void>;
          };
        await makeService().clearRemainingBrowserData(log);

        expect(log).toHaveBeenCalledWith(expect.any(String), 'cleared', {
          detail: name,
        });
        expect(deletion).not.toHaveBeenCalled();
        const reopened = indexedDB.open(name);
        const second = await new Promise<IDBDatabase>((resolve, reject) => {
          reopened.onsuccess = () => resolve(reopened.result);
          reopened.onerror = () => reject(reopened.error);
        });
        try {
          const count = second.transaction(store).objectStore(store).count();
          await expect(
            new Promise<number>((resolve, reject) => {
              count.onsuccess = () => resolve(count.result);
              count.onerror = () => reject(count.error);
            }),
          ).resolves.toBe(0);
        } finally {
          second.close();
        }

        const clearStore = IDBObjectStore.prototype.clear;
        const clear = jest.spyOn(IDBObjectStore.prototype, 'clear');
        clear.mockImplementationOnce(function (this: IDBObjectStore) {
          const clearRequest = clearStore.call(this);
          this.transaction.abort();
          return clearRequest;
        });
        try {
          const cleanup = makeService().clearRemainingBrowserData(log);
          await expect(cleanup).resolves.toBeUndefined();
          expect(log).toHaveBeenCalledWith(
            `optionalIndexedDB:${name}`,
            'failed',
            expect.objectContaining({ detail: `${name} clear aborted` }),
          );
          expect(deletion).not.toHaveBeenCalled();
        } finally {
          clear.mockRestore();
        }
      } finally {
        held.close();
        platformEnv.isDesktop = wasDesktop;
        if (descriptor) {
          Object.defineProperty(globalThis, 'indexedDB', descriptor);
        } else {
          Reflect.deleteProperty(globalThis, 'indexedDB');
        }
      }
    },
  );

  test.each([
    [INDEXED_DB_CRYPTO_KEY_DB_NAME, 'cryptoKeyIndexedDB', 'CryptoKey'],
    [
      'WALLET_CONNECT_V2_INDEXED_DB',
      'walletConnectIndexedDB',
      'keyvaluestorage',
    ],
  ])(
    'requires confirmed erasure of %s independently of enumeration and rejects on clear failure',
    async (name, stage, store) => {
      const indexedDB = new IDBFactory();
      const descriptor = Object.getOwnPropertyDescriptor(
        globalThis,
        'indexedDB',
      );
      const wasDesktop = platformEnv.isDesktop;
      const open = indexedDB.open(name);
      open.onupgradeneeded = () => {
        open.result.createObjectStore(store).put('secret-credential', 'key');
      };
      const held = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      Object.assign(globalThis, { indexedDB });
      platformEnv.isDesktop = false;

      try {
        // Enumeration failing must not prevent clearing known credential stores.
        jest
          .spyOn(indexedDB, 'databases')
          .mockRejectedValue(new OneKeyLocalError('Listing unavailable'));
        const deletion = jest.spyOn(indexedDB, 'deleteDatabase');
        const log = jest.fn();
        const makeService = () =>
          new ServiceApp({ backgroundApi: {} }) as unknown as {
            clearRemainingBrowserData: (logger: typeof log) => Promise<void>;
          };
        await makeService().clearRemainingBrowserData(log);

        expect(log).toHaveBeenCalledWith(stage, 'cleared', { detail: name });
        expect(log).toHaveBeenCalledWith(
          stage,
          'completed',
          expect.any(Object),
        );
        expect(log).not.toHaveBeenCalledWith(
          `optionalIndexedDB:${name}`,
          expect.anything(),
          expect.anything(),
        );
        expect(deletion).not.toHaveBeenCalled();

        const reopened = indexedDB.open(name);
        const second = await new Promise<IDBDatabase>((resolve, reject) => {
          reopened.onsuccess = () => resolve(reopened.result);
          reopened.onerror = () => reject(reopened.error);
        });
        try {
          const count = second.transaction(store).objectStore(store).count();
          await expect(
            new Promise<number>((resolve, reject) => {
              count.onsuccess = () => resolve(count.result);
              count.onerror = () => reject(count.error);
            }),
          ).resolves.toBe(0);
        } finally {
          second.close();
        }

        const clearStore = IDBObjectStore.prototype.clear;
        const clear = jest.spyOn(IDBObjectStore.prototype, 'clear');
        clear.mockImplementationOnce(function (this: IDBObjectStore) {
          const clearRequest = clearStore.call(this);
          this.transaction.abort();
          return clearRequest;
        });
        try {
          await expect(
            makeService().clearRemainingBrowserData(log),
          ).rejects.toThrow(`${stage}: ${name} clear aborted`);
          expect(log).toHaveBeenCalledWith(
            stage,
            'failed',
            expect.objectContaining({ detail: `${name} clear aborted` }),
          );
          expect(deletion).not.toHaveBeenCalled();
        } finally {
          clear.mockRestore();
        }
      } finally {
        held.close();
        platformEnv.isDesktop = wasDesktop;
        if (descriptor) {
          Object.defineProperty(globalThis, 'indexedDB', descriptor);
        } else {
          Reflect.deleteProperty(globalThis, 'indexedDB');
        }
      }
    },
  );

  test('does not restart after a storage reset failure', async () => {
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: {
          prepareLocalRecoveryForReset: jest.fn(),
          finishLocalRecoveryReset: jest.fn(),
        },
        serviceIdentityExit: {
          prepareIdentityAuthForAppReset: jest
            .fn()
            .mockResolvedValue(undefined),
        },
        serviceNotification: {
          unregisterClient: jest.fn().mockResolvedValue(undefined),
        },
      },
    });
    jest
      .spyOn(
        service as unknown as {
          resetData: () => Promise<void>;
        },
        'resetData',
      )
      .mockRejectedValue(new Error('jotai reset failed'));
    const restartApp = jest
      .spyOn(service, 'restartApp')
      .mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);

    await expect(service.resetApp()).rejects.toThrow('jotai reset failed');

    expect(resetUtils.getIsResetting()).toBe(true);
    expect(restartApp).not.toHaveBeenCalled();
  });

  test('continues wallet erasure when support Keychain cleanup fails', async () => {
    platformEnv.isNative = true;
    const service = new ServiceApp({
      backgroundApi: {
        serviceLogger: { stopPersistenceForReset: jest.fn(async () => {}) },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn(async () => []),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });
    jest
      .mocked(resetIntercomVisitorStorage)
      .mockRejectedValueOnce(new OneKeyLocalError('Keychain unavailable'));
    mockDeleteMmkvProfileKeyForLocalSecretEnvelope.mockResolvedValue(undefined);
    const clear = jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const resetLocalDb = jest.spyOn(localDb, 'reset');

    await expect(
      (service as unknown as { resetData: () => Promise<void> }).resetData(),
    ).resolves.toBeUndefined();
    expect(resetIntercomVisitorStorage).toHaveBeenCalledTimes(1);
    expect(
      jest.mocked(resetIntercomVisitorStorage).mock.invocationCallOrder[0],
    ).toBeLessThan(clear.mock.invocationCallOrder[0]);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(resetLocalDb).toHaveBeenCalledTimes(1);
  });

  test.each(['appStorage', 'biometricStorage', 'earnStorage'] as const)(
    'continues later cleanup and skips the deleted Realm on retry after %s fails',
    async (stage) => {
      platformEnv.isNative = true;
      let walletDatabaseDeleted = false;
      const resetLocalDb = jest
        .spyOn(localDb, 'reset')
        .mockImplementation(async () => {
          walletDatabaseDeleted = true;
        });
      const eraseKeylessStorageForAppReset = jest.fn(async () => {
        if (walletDatabaseDeleted) {
          throw new OneKeyLocalError('Realm is closed');
        }
      });
      const checkIfV4DbExist = jest.fn().mockResolvedValue(false);
      const stopPersistenceForReset = jest.fn().mockResolvedValue(undefined);
      const service = new ServiceApp({
        backgroundApi: {
          serviceCloudBackupV2: { prepareLocalRecoveryForReset: jest.fn() },
          servicePrivacyChain: {
            dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
          },
          serviceBinanceDeposit: {
            eraseForReset: jest.fn().mockResolvedValue(undefined),
          },
          serviceKeylessWallet: { eraseKeylessStorageForAppReset },
          serviceV4Migration: { checkIfV4DbExist },
          serviceLogger: { stopPersistenceForReset },
          serviceNotification: { unregisterClient: jest.fn() },
        },
      });
      mockDeleteMmkvProfileKeyForLocalSecretEnvelope.mockResolvedValue(
        undefined,
      );
      const clear = jest
        .spyOn(appStorage, 'clear')
        .mockResolvedValue(undefined);
      const clearSyncStorage = jest
        .spyOn(appStorage.syncStorage, 'clearAll')
        .mockResolvedValue(undefined);
      const deletePassword = jest
        .spyOn(biologyAuthUtils, 'deletePassword')
        .mockResolvedValue(undefined);
      const failingCleanup = {
        appStorage: clear,
        biometricStorage: deletePassword,
        earnStorage: jest.mocked(resetNativeEarnStorageForAppReset),
      }[stage];
      jest.mocked(resetNativeEarnStorageForAppReset).mockClear();
      failingCleanup.mockRejectedValueOnce(new Error('Storage unavailable'));
      const restartApp = jest
        .spyOn(service, 'restartApp')
        .mockResolvedValue(undefined);

      await expect(service.resetApp()).rejects.toThrow(stage);
      expect(resetUtils.getIsResetting()).toBe(true);
      expect(checkIfV4DbExist).toHaveBeenCalledTimes(1);
      expect(resetLocalDb).toHaveBeenCalledTimes(1);
      expect(restartApp).not.toHaveBeenCalled();
      if (stage === 'earnStorage') {
        expect(clear).not.toHaveBeenCalled();
      }

      await expect(service.resetApp()).resolves.toBeUndefined();

      expect(failingCleanup).toHaveBeenCalledTimes(2);
      expect(eraseKeylessStorageForAppReset).toHaveBeenCalledTimes(1);
      expect(checkIfV4DbExist).toHaveBeenCalledTimes(1);
      expect(clearSyncStorage).toHaveBeenCalledTimes(1);
      expect(
        mockDeleteMmkvProfileKeyForLocalSecretEnvelope,
      ).toHaveBeenCalledTimes(1);
      expect(resetLocalDb).toHaveBeenCalledTimes(1);
      expect(stopPersistenceForReset).toHaveBeenCalledTimes(1);
      expect(restartApp).toHaveBeenCalledTimes(1);
    },
  );

  test('continues independent cleanup and preserves the wallet list if Keyless erasure fails', async () => {
    platformEnv.isNative = true;
    const eraseKeylessStorageForAppReset = jest
      .fn()
      .mockRejectedValueOnce(new Error('Secure storage unavailable'))
      .mockResolvedValue(undefined);
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: { prepareLocalRecoveryForReset: jest.fn() },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceKeylessWallet: { eraseKeylessStorageForAppReset },
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceNotification: { unregisterClient: jest.fn() },
      },
    });
    mockDeleteMmkvProfileKeyForLocalSecretEnvelope.mockResolvedValue(undefined);
    jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    const deletePassword = jest
      .spyOn(biologyAuthUtils, 'deletePassword')
      .mockResolvedValue(undefined);
    const restartApp = jest
      .spyOn(service, 'restartApp')
      .mockResolvedValue(undefined);

    await expect(service.resetApp()).rejects.toThrow('keylessStorage');
    expect(deletePassword).toHaveBeenCalledTimes(1);
    expect(localDb.reset).not.toHaveBeenCalled();
    expect(clearAllSnapshotCaches).toHaveBeenCalledTimes(1);
    expect(restartApp).not.toHaveBeenCalled();

    await expect(service.resetApp()).resolves.toBeUndefined();
    expect(eraseKeylessStorageForAppReset).toHaveBeenCalledTimes(2);
    expect(deletePassword).toHaveBeenCalledTimes(1);
    expect(localDb.reset).toHaveBeenCalledTimes(1);
    expect(clearAllSnapshotCaches).toHaveBeenCalledTimes(2);
    expect(restartApp).toHaveBeenCalledTimes(1);
  });
});

describe.each([true, false])(
  'preserved recovery failures with preserve=%s',
  (preserve) => {
    const originalNative = platformEnv.isNative;
    const originalIOS = platformEnv.isNativeIOS;
    const manifestKey = 'com.onekey.backup_v2.biometric_password.manifest';
    const erasureKey = 'com.onekey.backup_v2.biometric_password.erasure';
    const keyRef = `com.onekey.backup_v2.biometric_password.key.${'a'.repeat(64)}`;
    const validManifest = JSON.stringify({
      entries: { scope: { keyRef, ciphertext: 'synthetic-ciphertext' } },
    });
    const secure = jest.mocked(secureStorage);
    let storage: Map<string, string>;
    let cache: LocalBackupPasswordCache;
    let service: ServiceApp;
    let restart: jest.SpyInstance;
    let wipe: jest.SpyInstance;

    beforeEach(() => {
      jest.clearAllMocks();
      platformEnv.isNative = true;
      platformEnv.isNativeIOS = true;
      storage = new Map([
        [manifestKey, validManifest],
        [keyRef, 'synthetic-protected-key'],
      ]);
      secure.isPersistenceAvailable?.mockReturnValue(true);
      secure.getSecureItem.mockImplementation(
        async (key) => storage.get(key) ?? null,
      );
      secure.setSecureItem.mockImplementation(async (key, value) => {
        storage.set(key, value);
      });
      secure.removeSecureItem.mockImplementation(async (key) => {
        storage.delete(key);
      });
      cache = new LocalBackupPasswordCache();
      service = new ServiceApp({
        backgroundApi: {
          serviceLiveActivity: { stopForPrivacyTransition: jest.fn() },
          serviceCloudBackupV2: {
            prepareLocalRecoveryForReset: (options: { preserve: boolean }) =>
              cache.prepareForReset(options),
            finishLocalRecoveryReset: async () => {
              cache.finishReset();
            },
          },
          serviceIdentityExit: { prepareIdentityAuthForAppReset: jest.fn() },
          serviceNotification: { unregisterClient: jest.fn() },
        },
      });
      wipe = jest
        .spyOn(
          service as unknown as { resetData: () => Promise<void> },
          'resetData',
        )
        .mockResolvedValue(undefined);
      restart = jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
      platformEnv.isNative = originalNative;
      platformEnv.isNativeIOS = originalIOS;
      jest.restoreAllMocks();
    });

    test.each([
      'corrupt JSON',
      'invalid schema',
      'native manifest read',
      'native reads',
    ])(
      'handles %s without changing ordinary preservation into erasure',
      async (failure) => {
        if (failure === 'corrupt JSON') storage.set(manifestKey, '{broken');
        if (failure === 'invalid schema')
          storage.set(
            manifestKey,
            JSON.stringify({
              entries: {
                scope: { keyRef, ciphertext: 'still-retained' },
                bad: {},
              },
            }),
          );
        if (failure.startsWith('native'))
          secure.getSecureItem.mockImplementation(async (key) => {
            if (key === manifestKey || failure === 'native reads')
              throw new OneKeyLocalError('temporarily unavailable');
            return storage.get(key) ?? null;
          });
        const before = [...storage];
        const resetting = service.resetApp({
          preserveBackupRecovery: preserve,
        });
        if (preserve) {
          await expect(resetting).resolves.toBeUndefined();
          expect(restart).toHaveBeenCalledTimes(1);
          expect([...storage]).toEqual(before);
          expect(secure.setSecureItem).not.toHaveBeenCalled();
          expect(secure.removeSecureItem).not.toHaveBeenCalled();
        } else {
          await expect(resetting).rejects.toThrow(
            'Recovery cache erasure failed',
          );
          expect(restart).not.toHaveBeenCalled();
          expect(storage.get(erasureKey)).toBe('1');
          expect(storage.get(manifestKey)).toBe(before[0][1]);
        }
        expect(wipe).toHaveBeenCalledTimes(1);
      },
    );

    test.each([
      'marker with corrupt JSON',
      'marker with invalid schema',
      'marker with read failure',
      'tombstone with invalid schema',
      'tombstone with marker read failure',
    ])(
      'does not restart after known pending erase fails: %s',
      async (pending) => {
        if (pending.startsWith('marker')) storage.set(erasureKey, '1');
        if (pending.includes('corrupt JSON'))
          storage.set(manifestKey, '{broken');
        if (pending.includes('invalid schema'))
          storage.set(
            manifestKey,
            JSON.stringify({
              erasing: pending.startsWith('tombstone'),
              entries: { bad: {} },
            }),
          );
        if (pending === 'marker with read failure')
          secure.getSecureItem.mockImplementation(async (key) => {
            if (key === manifestKey) throw new OneKeyLocalError('read failed');
            return storage.get(key) ?? null;
          });
        if (pending === 'tombstone with marker read failure') {
          storage.set(
            manifestKey,
            JSON.stringify({ erasing: true, entries: { scope: { keyRef } } }),
          );
          secure.getSecureItem.mockImplementation(async (key) => {
            if (key === erasureKey) throw new OneKeyLocalError('read failed');
            return storage.get(key) ?? null;
          });
        }
        await expect(
          service.resetApp({ preserveBackupRecovery: preserve }),
        ).rejects.toThrow('Recovery cache erasure failed');
        expect(wipe).toHaveBeenCalledTimes(1);
        expect(restart).not.toHaveBeenCalled();
        expect(storage.get(erasureKey)).toBe('1');
        expect(storage.has(manifestKey)).toBe(true);
      },
    );

    test('does not forget erasure observed by an earlier cache read when storage later becomes unreadable', async () => {
      storage.set(erasureKey, '1');
      expect(
        await cache.get({
          providerType: ECloudBackupProviderType.iCloud,
          accountId: 'synthetic-account',
          recordId: 'synthetic-record',
        }),
      ).toBeUndefined();
      secure.getSecureItem.mockRejectedValue(
        new OneKeyLocalError('temporarily unavailable'),
      );
      await expect(
        service.resetApp({ preserveBackupRecovery: preserve }),
      ).rejects.toThrow('Recovery cache erasure failed');
      expect(wipe).toHaveBeenCalledTimes(1);
      expect(restart).not.toHaveBeenCalled();
      expect(storage.get(erasureKey)).toBe('1');
    });

    test('preserves unknown intent during a transient read failure and honors it on the next cold reset', async () => {
      storage.set(erasureKey, '1');
      const before = [...storage];
      secure.getSecureItem.mockRejectedValue(
        new OneKeyLocalError('temporarily unavailable'),
      );
      if (preserve) {
        await service.resetApp({ preserveBackupRecovery: true });
        expect(restart).toHaveBeenCalledTimes(1);
        expect([...storage]).toEqual(before);
        expect(secure.setSecureItem).not.toHaveBeenCalled();
        expect(secure.removeSecureItem).not.toHaveBeenCalled();
      } else {
        await expect(service.resetApp()).rejects.toThrow(
          'Recovery cache erasure failed',
        );
        expect(restart).not.toHaveBeenCalled();
      }
      cache = new LocalBackupPasswordCache();
      secure.getSecureItem.mockImplementation(
        async (key) => storage.get(key) ?? null,
      );
      await service.resetApp({ preserveBackupRecovery: preserve });
      expect(storage.size).toBe(0);
      expect(restart).toHaveBeenCalledTimes(preserve ? 2 : 1);
    });

    test.each(['marker', 'tombstone'])(
      'completes readable pending %s before restart',
      async (pending) => {
        if (pending === 'marker') storage.set(erasureKey, '1');
        else
          storage.set(
            manifestKey,
            JSON.stringify({ erasing: true, entries: { scope: { keyRef } } }),
          );
        await service.resetApp({ preserveBackupRecovery: preserve });
        expect(storage.size).toBe(0);
        expect(wipe).toHaveBeenCalledTimes(1);
        expect(restart).toHaveBeenCalledTimes(1);
        expect(wipe.mock.invocationCallOrder[0]).toBeLessThan(
          restart.mock.invocationCallOrder[0],
        );
      },
    );
  },
);
describe('ServiceApp privacy database reset ordering', () => {
  const globals = {
    indexedDB: new IDBFactory(),
    IDBRequest,
    IDBDatabase,
    IDBObjectStore,
    IDBTransaction,
    IDBIndex,
    IDBCursor,
  };
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);

  beforeEach(() => {
    Object.assign(globalThis, { ...globals, indexedDB: new IDBFactory() });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const key of Object.keys(globals)) {
      if (descriptors[key]) {
        Object.defineProperty(globalThis, key, descriptors[key]);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  it.each([
    ['throws before identifying failed networks', null],
    ['identifies failed networks', ['xmr--0']],
  ])(
    'keeps the privacy cleanup marker if the sweep %s',
    async (_label, networkIds) => {
      const clear = jest
        .spyOn(appStorage, 'clear')
        .mockImplementation(async () => {
          await expect(readAppResetPrivacyCleanup()).resolves.toMatchObject({
            networkIds,
          });
        });
      jest
        .spyOn(appStorage.syncStorage, 'clearAll')
        .mockResolvedValue(undefined);
      jest
        .spyOn(biologyAuthUtils, 'deletePassword')
        .mockResolvedValue(undefined);
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const dropAllLocalWalletData = jest.fn();
      if (networkIds) {
        dropAllLocalWalletData.mockResolvedValue(networkIds);
      } else {
        dropAllLocalWalletData.mockRejectedValue(
          new Error('privacy database erase failed'),
        );
      }
      const service = new ServiceApp({
        backgroundApi: {
          serviceLogger: {
            stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
          },
          servicePrivacyChain: { dropAllLocalWalletData },
          serviceBinanceDeposit: {
            eraseForReset: jest.fn().mockResolvedValue(undefined),
          },
        },
      });

      resetUtils.startResetting();
      await (
        service as unknown as { resetData: () => Promise<void> }
      ).resetData();

      expect(dropAllLocalWalletData).toHaveBeenCalledTimes(1);
      expect(clear).toHaveBeenCalledTimes(1);
      await expect(readAppResetPrivacyCleanup()).resolves.toMatchObject({
        networkIds,
      });
    },
  );

  it('retains host storage if the failed wipe cannot be journaled', async () => {
    const clear = jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(globalThis.indexedDB, 'open').mockImplementationOnce(() => {
      throw new OneKeyLocalError('Reset control storage unavailable');
    });
    const service = new ServiceApp({
      backgroundApi: {
        serviceLogger: { stopPersistenceForReset: jest.fn() },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue(['xmr--0']),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });

    await expect(
      (service as unknown as { resetData: () => Promise<void> }).resetData(),
    ).rejects.toThrow('privacyChainRetry');
    expect(clear).not.toHaveBeenCalled();
  });

  it('clears workbox-expiration records and static-assets cache without blocking on a held Service Worker connection', async () => {
    const indexedDB = new IDBFactory();
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const cachesDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'caches',
    );
    const deleteCache = jest.fn().mockResolvedValue(true);
    const keys = jest.fn().mockResolvedValue(['static-assets', 'runtime-v2']);
    const wasDesktop = platformEnv.isDesktop;
    const name = 'workbox-expiration';
    const store = 'cache-entries';
    const open = indexedDB.open(name);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(store).put({ timestamp: 1 }, 'asset-url');
    };
    const held = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    Object.assign(globalThis, {
      indexedDB,
      caches: { keys, delete: deleteCache },
    });
    platformEnv.isDesktop = false;

    try {
      const deletion = jest.spyOn(indexedDB, 'deleteDatabase');
      const log = jest.fn();
      const service = new ServiceApp({ backgroundApi: {} });
      await (
        service as unknown as {
          clearRemainingBrowserData: (logger: typeof log) => Promise<void>;
        }
      ).clearRemainingBrowserData(log);

      expect(keys).toHaveBeenCalledTimes(1);
      expect(deleteCache).toHaveBeenCalledWith('static-assets');
      expect(deleteCache).toHaveBeenCalledWith('runtime-v2');
      expect(log).toHaveBeenCalledWith(
        'workboxExpirationIndexedDB',
        'cleared',
        {
          detail: name,
        },
      );
      expect(deletion).not.toHaveBeenCalled();
      const count = held.transaction(store).objectStore(store).count();
      await expect(
        new Promise<number>((resolve, reject) => {
          count.onsuccess = () => resolve(count.result);
          count.onerror = () => reject(count.error);
        }),
      ).resolves.toBe(0);
    } finally {
      held.close();
      platformEnv.isDesktop = wasDesktop;
      if (descriptor) {
        Object.defineProperty(globalThis, 'indexedDB', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'indexedDB');
      }
      if (cachesDescriptor) {
        Object.defineProperty(globalThis, 'caches', cachesDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'caches');
      }
    }
  });

  it('clears all Cache Storage even without a Workbox database', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'caches');
    const keys = jest.fn().mockResolvedValue(['future-cache', 'another-cache']);
    const deleteCache = jest.fn().mockResolvedValue(true);
    Object.assign(globalThis, { caches: { keys, delete: deleteCache } });

    try {
      const log = jest.fn();
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        clearRemainingBrowserData: (logger: typeof log) => Promise<void>;
      };
      await service.clearRemainingBrowserData(log);
      expect(deleteCache.mock.calls).toEqual([
        ['future-cache'],
        ['another-cache'],
      ]);
      expect(log).toHaveBeenCalledWith(
        'cacheStorage',
        'completed',
        expect.any(Object),
      );

      deleteCache.mockReset();
      deleteCache
        .mockRejectedValueOnce(new Error('blocked'))
        .mockResolvedValueOnce(true);
      await expect(
        service.clearRemainingBrowserData(log),
      ).resolves.toBeUndefined();
      expect(deleteCache).toHaveBeenCalledTimes(2);
      expect(log).toHaveBeenCalledWith(
        'cacheStorage',
        'failed',
        expect.objectContaining({ detail: 'future-cache: blocked' }),
      );
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'caches', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'caches');
      }
    }
  });

  it('clears Web bootstrap caches along with all other caches', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'caches');
    const wasWeb = platformEnv.isWeb;
    const deleteCache = jest.fn().mockResolvedValue(true);
    platformEnv.isWeb = true;
    Object.assign(globalThis, {
      caches: {
        keys: jest
          .fn()
          .mockResolvedValue([
            'onekey-web-version-state',
            'onekey-web-html:v1',
            'onekey-web-critical:v1',
            'workbox-precache-v2',
            'static-resources',
            'onekey-web-critical-temp:v2',
            'static-assets',
            'runtime-cache',
          ]),
        delete: deleteCache,
      },
    });
    try {
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        clearBrowserCacheStorage: (logger: () => void) => Promise<void>;
      };
      await service.clearBrowserCacheStorage(() => {});
      expect(deleteCache.mock.calls).toEqual([
        ['onekey-web-version-state'],
        ['onekey-web-html:v1'],
        ['onekey-web-critical:v1'],
        ['workbox-precache-v2'],
        ['static-resources'],
        ['onekey-web-critical-temp:v2'],
        ['static-assets'],
        ['runtime-cache'],
      ]);
    } finally {
      platformEnv.isWeb = wasWeb;
      if (descriptor) {
        Object.defineProperty(globalThis, 'caches', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'caches');
      }
    }
  });

  it('queues the database deletion fallback once without waiting for it', async () => {
    const indexedDB = globalThis.indexedDB;
    const name = 'held-reset-fallback';
    const held = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('records').put('before reset', 1);
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const deletion = jest.spyOn(indexedDB, 'deleteDatabase');
    const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
      clearRemainingBrowserData: (logger: () => void) => Promise<void>;
      finishAppReset: (logger: () => void) => Promise<void>;
    };
    try {
      await service.clearRemainingBrowserData(() => {});
      expect(deletion).not.toHaveBeenCalled();

      await expect(service.finishAppReset(() => {})).resolves.toBeUndefined();
      expect(deletion.mock.calls).toEqual([[name]]);
      await expect(service.finishAppReset(() => {})).resolves.toBeUndefined();
      expect(deletion.mock.calls).toEqual([[name]]);
    } finally {
      held.close();
    }
  });

  it('keeps only the latest bounded browser reset summary after completion', async () => {
    const isWeb = platformEnv.isWeb;
    const isDesktop = platformEnv.isDesktop;
    platformEnv.isWeb = true;
    platformEnv.isDesktop = false;
    try {
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        finishAppReset: (logger: () => void) => Promise<void>;
        restartAfterAppReset: (logger: typeof record) => Promise<void>;
        restartApp: ServiceApp['restartApp'];
      };
      const previous = beginAppResetSummary();
      previous('optionalIndexedDB:old-db', 'completed', 1);
      await saveAppResetSummary();
      expect(await getAppResetSummaryLog()).toContain('old-db');

      const record = beginAppResetSummary();
      record('walletDatabase:account', 'cleared', 4);
      record('optionalIndexedDB:held-db', 'timeout', 5000);
      record('optionalIndexedDB:held-db', 'failed', 5000);
      record('deleteIndexedDB:queued-db', 'start');
      record('keylessStorage', 'failed');
      record('optionalIndexedDB:user@example.com', 'failed');
      record('cacheStorage', 'clear_failed');
      record('remoteNotification', 'skipped');
      for (let i = 0; i < 100; i += 1) {
        record(`optionalIndexedDB:test-db-${i}`, 'completed');
      }
      await service.finishAppReset(() => {});
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);
      await service.restartAfterAppReset(record);

      const summary = await getAppResetSummaryLog();
      expect(summary).toContain('[Last Reset App summary]');
      expect(summary).toContain('"result":"timeout"');
      expect(summary).toContain('"elapsedMs":5000');
      expect(summary).toContain('"result":"started-result-unknown"');
      expect(summary).toContain('walletDatabase:account');
      expect(summary).toContain('keylessStorage');
      expect(summary).toContain('"stage":"cacheStorage","result":"failed"');
      expect(summary).toContain(
        '"stage":"remoteNotification","result":"skipped"',
      );
      expect(summary).toContain(
        '"stage":"restart","result":"started-result-unknown"',
      );
      expect(summary).not.toContain('user@example.com');
      expect(summary).toContain('"truncated":true');
      expect(summary).not.toContain('old-db');
      expect(summary.match(/"stage":/g)).toHaveLength(64);
    } finally {
      platformEnv.isWeb = isWeb;
      platformEnv.isDesktop = isDesktop;
    }
  });

  it('logs final delete success, failure, and timeout without awaiting them', async () => {
    jest.useFakeTimers();
    const indexedDB = globalThis.indexedDB;
    jest
      .spyOn(indexedDB, 'databases')
      .mockResolvedValue([
        { name: 'deleted-db' },
        { name: 'failed-db' },
        { name: 'queued-db' },
      ]);
    jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockResolvedValue(undefined);
    const requests = new Map<string, Partial<IDBOpenDBRequest>>();
    jest.spyOn(indexedDB, 'deleteDatabase').mockImplementation((name) => {
      const request: Partial<IDBOpenDBRequest> = {};
      requests.set(name, request);
      return request as IDBOpenDBRequest;
    });
    const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
      clearRemainingBrowserData: (logger: () => void) => Promise<void>;
      finishAppReset: (logger: () => void) => Promise<void>;
    };
    try {
      const log = jest.fn();
      await service.clearRemainingBrowserData(log);
      // Finish writes the control marker via fake-indexeddb's timers.
      const finish = service.finishAppReset(log);
      await jest.advanceTimersByTimeAsync(100);
      await finish;
      const deleted = requests.get('deleted-db') as IDBOpenDBRequest;
      deleted.onsuccess?.(new Event('success'));
      const failed = requests.get('failed-db') as IDBOpenDBRequest;
      failed.onerror?.(new Event('error'));
      await jest.advanceTimersByTimeAsync(3000);
      expect(log).toHaveBeenCalledWith('deleteIndexedDB:deleted-db', 'cleared');
      expect(log).toHaveBeenCalledWith('deleteIndexedDB:failed-db', 'failed');
      expect(log).toHaveBeenCalledWith('deleteIndexedDB:queued-db', 'timeout', {
        deadlineMs: 3000,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('continues reset when an unrecognized database cannot be cleared', async () => {
    const indexedDB = globalThis.indexedDB;
    const originalOpen = indexedDB.open.bind(indexedDB);
    jest
      .spyOn(indexedDB, 'databases')
      .mockResolvedValue([{ name: 'unknown-sdk-db' }]);
    jest.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
      if (name === 'unknown-sdk-db') {
        throw new OneKeyLocalError('SDK storage busy');
      }
      return originalOpen(name, version);
    });
    const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
      clearRemainingBrowserData: (logger: () => void) => Promise<void>;
    };
    const log = jest.fn();
    await expect(
      service.clearRemainingBrowserData(log),
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith(
      'optionalIndexedDB:unknown-sdk-db',
      'failed',
      expect.objectContaining({ detail: 'SDK storage busy' }),
    );
  });

  it('clears the diagnostic history and restores metadata with a held connection', async () => {
    const indexedDB = globalThis.indexedDB;
    const held = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('OneKeyDiagnosticLogs');
      request.onupgradeneeded = () => {
        request.result.createObjectStore('chunks').put('old message', 1);
        request.result.createObjectStore('meta').put({ nextId: 2 }, 'state');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    const deletion = jest.spyOn(indexedDB, 'deleteDatabase');
    try {
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        clearRemainingBrowserData: (logger: () => void) => Promise<void>;
      };
      await service.clearRemainingBrowserData(() => {});
      const transaction = held.transaction(['chunks', 'meta']);
      const count = transaction.objectStore('chunks').count();
      const state = transaction.objectStore('meta').get('state');
      await expect(
        new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error);
        }),
      ).resolves.toBeUndefined();
      expect(count.result).toBe(0);
      expect(state.result).toEqual({ nextId: 1, bytes: 0, count: 0 });
      expect(deletion).not.toHaveBeenCalled();
    } finally {
      held.close();
    }
  });

  it('starts a fresh optional database cleanup on retry', async () => {
    jest.useFakeTimers();
    try {
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        runOptionalResetCleanup: (
          logger: () => void,
          stage: string,
          task: (canContinue: () => boolean) => unknown,
          options: { rejoinPending: boolean },
        ) => Promise<void>;
      };
      const task = jest
        .fn()
        .mockReturnValueOnce(new Promise<void>(() => {}))
        .mockImplementationOnce((canContinue: () => boolean) => {
          expect(canContinue()).toBe(true);
        });
      const first = service.runOptionalResetCleanup(
        () => {},
        'optionalIndexedDB:sentry-offline',
        task,
        { rejoinPending: false },
      );
      await jest.advanceTimersByTimeAsync(1000);
      await first;
      await service.runOptionalResetCleanup(
        () => {},
        'optionalIndexedDB:sentry-offline',
        task,
        { rejoinPending: false },
      );
      expect(task).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not wait for a stalled cache sweep or delete after a late enumeration', async () => {
    jest.useFakeTimers();
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'caches');
    let resolveNames: (names: string[]) => void = () => {};
    const keys = jest.fn(
      () =>
        new Promise<string[]>((resolve) => {
          resolveNames = resolve;
        }),
    );
    const deleteCache = jest.fn(() => new Promise<boolean>(() => {}));
    Object.assign(globalThis, { caches: { keys, delete: deleteCache } });

    try {
      const log = jest.fn();
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        clearBrowserCacheStorage: (logger: typeof log) => Promise<void>;
      };
      const stalledEnumeration = service.clearBrowserCacheStorage(log);
      await jest.advanceTimersByTimeAsync(1000);
      await expect(stalledEnumeration).resolves.toBeUndefined();
      resolveNames(['new-cache']);
      await jest.advanceTimersByTimeAsync(0);
      expect(deleteCache).not.toHaveBeenCalled();

      keys.mockResolvedValueOnce(['old-cache']);
      const stalledDeletion = service.clearBrowserCacheStorage(log);
      await jest.advanceTimersByTimeAsync(1000);
      await expect(stalledDeletion).resolves.toBeUndefined();
      expect(deleteCache).toHaveBeenCalledWith('old-cache');
      expect(log).toHaveBeenCalledWith(
        'cacheStorage',
        'timeout',
        expect.objectContaining({ deadlineMs: 1000 }),
      );
    } finally {
      jest.useRealTimers();
      if (descriptor) {
        Object.defineProperty(globalThis, 'caches', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'caches');
      }
    }
  });

  it('does not block on listing optional databases or clear a late result', async () => {
    jest.useFakeTimers();
    let resolveNames: (databases: IDBDatabaseInfo[]) => void = () => {};
    jest.spyOn(globalThis.indexedDB, 'databases').mockImplementationOnce(
      () =>
        new Promise<IDBDatabaseInfo[]>((resolve) => {
          resolveNames = resolve;
        }),
    );
    const open = jest.spyOn(globalThis.indexedDB, 'open');
    const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
      clearRemainingBrowserData: (logger: () => void) => Promise<void>;
    };
    try {
      const log = jest.fn();
      const cleanup = service.clearRemainingBrowserData(log);
      await jest.advanceTimersByTimeAsync(5000);
      await expect(cleanup).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledWith(
        'listIndexedDBs',
        'timeout',
        expect.objectContaining({ deadlineMs: 5000 }),
      );
      resolveNames([{ name: 'late-sdk-db' }]);
      await jest.advanceTimersByTimeAsync(0);
      expect(open).toHaveBeenCalledWith(INDEXED_DB_CRYPTO_KEY_DB_NAME);
      expect(open).toHaveBeenCalledWith('WALLET_CONNECT_V2_INDEXED_DB');
      expect(open).not.toHaveBeenCalledWith('late-sdk-db');
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not clear an unknown database that opens after its reset deadline', async () => {
    jest.useFakeTimers();
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const db = { close: jest.fn(), transaction: jest.fn() };
    const request = {
      result: db,
      addEventListener: jest.fn(),
      onsuccess: () => {},
    };
    const open = jest.fn((name: string) => {
      if (name === 'held-sdk-db') return request;
      const emptyRequest = {
        result: { close: jest.fn(), objectStoreNames: [] },
        addEventListener: jest.fn(),
        onsuccess: () => {},
      };
      queueMicrotask(() => emptyRequest.onsuccess());
      return emptyRequest;
    });
    Object.assign(globalThis, {
      indexedDB: {
        databases: jest.fn().mockResolvedValue([{ name: 'held-sdk-db' }]),
        open,
      },
    });

    try {
      const log = jest.fn();
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        clearRemainingBrowserData: (logger: typeof log) => Promise<void>;
      };
      const cleanup = service.clearRemainingBrowserData(log);
      await jest.advanceTimersByTimeAsync(5000);
      await expect(cleanup).resolves.toBeUndefined();
      expect(open).toHaveBeenCalledWith('held-sdk-db');
      expect(log).toHaveBeenCalledWith(
        'optionalIndexedDB:held-sdk-db',
        'timeout',
        expect.objectContaining({ deadlineMs: 5000 }),
      );
      request.onsuccess();
      await jest.advanceTimersByTimeAsync(0);
      expect(db.close).toHaveBeenCalledTimes(1);
      expect(db.transaction).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalledWith('otherIndexedDBs', 'cleared', {
        detail: 'held-sdk-db',
      });
    } finally {
      jest.useRealTimers();
      if (descriptor) {
        Object.defineProperty(globalThis, 'indexedDB', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'indexedDB');
      }
    }
  });

  it('shares a five-second budget between listing and clearing databases', async () => {
    jest.useFakeTimers();
    jest.spyOn(globalThis.indexedDB, 'databases').mockImplementationOnce(
      () =>
        new Promise<IDBDatabaseInfo[]>((resolve) => {
          setTimeout(() => {
            resolve([{ name: 'stalled-sdk-db' }, { name: 'working-sdk-db' }]);
          }, 4000);
        }),
    );
    const clear = jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockImplementation((_factory, name) =>
        name === 'stalled-sdk-db'
          ? new Promise<void>(() => {})
          : Promise.resolve(),
      );
    const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
      clearRemainingBrowserData: (logger: () => void) => Promise<void>;
    };
    try {
      const log = jest.fn();
      const cleanup = service.clearRemainingBrowserData(log);
      await jest.advanceTimersByTimeAsync(4000);
      expect(clear.mock.calls.map(([, name]) => name)).toEqual([
        INDEXED_DB_CRYPTO_KEY_DB_NAME,
        'WALLET_CONNECT_V2_INDEXED_DB',
        'stalled-sdk-db',
        'working-sdk-db',
      ]);
      expect(log).toHaveBeenCalledWith('otherIndexedDBs', 'cleared', {
        detail: 'working-sdk-db',
      });
      await jest.advanceTimersByTimeAsync(1000);
      await expect(cleanup).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledWith(
        'optionalIndexedDB:stalled-sdk-db',
        'timeout',
        expect.objectContaining({ deadlineMs: 1000 }),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('reports databases listed at the deadline as timed out without opening them', async () => {
    jest.useFakeTimers();
    const names = [{ name: 'unknown-sdk-db' }, { name: 'workbox-expiration' }];
    jest
      .spyOn(globalThis.indexedDB, 'databases')
      .mockReturnValueOnce(
        new Promise((resolve) => setTimeout(() => resolve(names), 5000)),
      );
    const open = jest.spyOn(globalThis.indexedDB, 'open');
    const log = jest.fn();
    const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
      clearRemainingBrowserData: (logger: typeof log) => Promise<void>;
    };
    const cleanup = service.clearRemainingBrowserData(log);
    await jest.advanceTimersByTimeAsync(5000);
    await cleanup;

    expect(open).toHaveBeenCalledWith(INDEXED_DB_CRYPTO_KEY_DB_NAME);
    expect(open).toHaveBeenCalledWith('WALLET_CONNECT_V2_INDEXED_DB');
    for (const { name } of names) {
      expect(open).not.toHaveBeenCalledWith(name);
      expect(log).toHaveBeenCalledWith(
        `optionalIndexedDB:${name}`,
        'timeout',
        expect.objectContaining({ deadlineMs: 0 }),
      );
      expect(log).not.toHaveBeenCalledWith(
        `optionalIndexedDB:${name}`,
        'completed',
        expect.anything(),
      );
    }
  });

  it('tries the SimpleDB bucket before enumeration finishes without blocking reset', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.replaceProperty(platformEnv, 'isExtensionBackground', true);
    jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockResolvedValue(undefined);
    jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
    const listed = Promise.withResolvers<string[]>();
    const keys = jest.fn().mockReturnValue(listed.promise);
    const attempted = Promise.withResolvers<void>();
    const deleteBucket = jest.fn(() => {
      attempted.resolve();
      return Promise.reject(new Error('Bucket locked'));
    });
    const navigator = globalThis.navigator;
    const descriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'storageBuckets',
    );
    Object.defineProperty(navigator, 'storageBuckets', {
      configurable: true,
      value: { keys, delete: deleteBucket },
    });
    try {
      const log = jest.fn();
      const service = new ServiceApp({
        backgroundApi: {
          serviceLogger: { stopPersistenceForReset: jest.fn() },
          servicePrivacyChain: {
            dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
          },
          serviceBinanceDeposit: {
            eraseForReset: jest.fn().mockResolvedValue(undefined),
          },
        },
      }) as unknown as { resetData: (logger: typeof log) => Promise<void> };
      const outcome = service.resetData(log).catch((error: unknown) => error);
      await attempted.promise;
      expect(keys).toHaveBeenCalledTimes(1);
      expect(deleteBucket.mock.calls).toEqual([['simple-db_onekey-bucket']]);

      await jest.advanceTimersByTimeAsync(5000);
      expect(await outcome).toBeUndefined();
      expect(log).toHaveBeenCalledWith(
        'optionalBucket:simple-db_onekey-bucket',
        'failed',
        expect.anything(),
      );
      expect(log).toHaveBeenCalledWith(
        'listStorageBuckets',
        'timeout',
        expect.objectContaining({ deadlineMs: 5000 }),
      );
      listed.resolve(['simple-db_onekey-bucket', 'other-bucket']);
      await jest.advanceTimersByTimeAsync(0);
      expect(deleteBucket).toHaveBeenCalledTimes(1);
    } finally {
      listed.resolve([]);
      jest.useRealTimers();
      if (descriptor)
        Object.defineProperty(navigator, 'storageBuckets', descriptor);
      else Reflect.deleteProperty(navigator, 'storageBuckets');
    }
  });

  it('retains a blocked optional database event alongside its final outcome', async () => {
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.replaceProperty(platformEnv, 'isDesktop', false);
    jest
      .spyOn(globalThis.indexedDB, 'databases')
      .mockResolvedValueOnce([{ name: 'unknown-sdk-db' }]);
    jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockImplementation(async (_factory, name, onBlocked) => {
        if (name === 'unknown-sdk-db') {
          onBlocked?.();
        }
      });
    const recordSummary = beginAppResetSummary();
    const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
      clearRemainingBrowserData: (log: typeof recordSummary) => Promise<void>;
    };
    await service.clearRemainingBrowserData((stage, event) =>
      recordSummary(stage, event),
    );
    await saveAppResetSummary();

    expect(await getAppResetSummaryLog()).toContain(
      '"stage":"optionalIndexedDB:unknown-sdk-db","result":"completed","blocked":true',
    );
  });

  it('marks ServiceLogger reset failure when resetApp fails and resets flag on retry', async () => {
    const beginResetAttempt = jest.fn();
    const markResetFailed = jest.fn();
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: {
          prepareLocalRecoveryForReset: jest
            .fn()
            .mockRejectedValueOnce(new Error('storage busy'))
            .mockResolvedValueOnce(undefined),
        },
        serviceNotification: { unregisterClient: jest.fn() },
        serviceLogger: {
          beginResetAttempt,
          markResetFailed,
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });
    jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);

    await expect(service.resetApp()).rejects.toThrow('storage busy');
    expect(beginResetAttempt).toHaveBeenCalledTimes(1);
    expect(markResetFailed).toHaveBeenCalledTimes(1);
  });

  it('logs an incomplete legacy V5 wallet credential clear', async () => {
    jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    const log = jest.fn();
    const originalClear = IndexedDBPromised.clearDatabaseForReset;
    const clear = jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockImplementation((factory, name, ...args) => {
        if (name === 'OneKeyV5') {
          return Promise.reject(new OneKeyLocalError('Wallet database busy'));
        }
        return originalClear.call(IndexedDBPromised, factory, name, ...args);
      });
    const service = new ServiceApp({
      backgroundApi: {
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });

    await expect(
      (
        service as unknown as {
          resetData: (logger: typeof log) => Promise<void>;
        }
      ).resetData(log),
    ).rejects.toThrow('legacyV5WalletDatabase:OneKeyV5');
    expect(log).toHaveBeenCalledWith(
      'walletDatabase',
      'completed',
      expect.any(Object),
    );
    expect(log).toHaveBeenCalledWith(
      'legacyV5WalletDatabase:OneKeyV5',
      'failed',
      expect.objectContaining({ detail: 'Wallet database busy' }),
    );
    expect(clear).toHaveBeenCalledWith(
      globalThis.indexedDB,
      'OneKeyV5',
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('reports a legacy browser wallet credential open error', async () => {
    jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    const checkIfV4DbExist = jest.fn().mockResolvedValue(false);
    const indexedDB = globalThis.indexedDB;
    const open = indexedDB.open.bind(indexedDB);
    jest.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
      if (name === 'OneKey') {
        throw new OneKeyLocalError('Legacy database unavailable');
      }
      return open(name, version);
    });
    const service = new ServiceApp({
      backgroundApi: {
        serviceV4Migration: { checkIfV4DbExist },
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });

    const log = jest.fn();
    await expect(
      (
        service as unknown as {
          resetData: (logger: typeof log) => Promise<void>;
        }
      ).resetData(log),
    ).rejects.toThrow('legacyWalletDatabase');
    expect(log).toHaveBeenCalledWith(
      'legacyWalletDatabase',
      'failed',
      expect.objectContaining({ detail: 'Legacy database unavailable' }),
    );
    expect(checkIfV4DbExist).not.toHaveBeenCalled();
  });

  it('reports wallet credential cleanup timeout at the five-second deadline', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.replaceProperty(platformEnv, 'isDesktop', false);
    jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockResolvedValue(undefined);
    const entered = Promise.withResolvers<void>();
    const erase = Promise.withResolvers<void>();
    jest.mocked(localDb.reset).mockImplementationOnce(() => {
      entered.resolve();
      return erase.promise;
    });
    const service = new ServiceApp({
      backgroundApi: {
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });
    try {
      const log = jest.fn();
      const reset = (
        service as unknown as {
          resetData: (logger: typeof log) => Promise<void>;
        }
      ).resetData(log);
      const outcome = reset.catch((error: unknown) => error);
      await entered.promise;
      await jest.advanceTimersByTimeAsync(4999);
      expect(log).not.toHaveBeenCalledWith(
        'walletDatabase',
        'timeout',
        expect.anything(),
      );
      await jest.advanceTimersByTimeAsync(1);
      expect(await outcome).toMatchObject({
        message: expect.stringContaining('walletDatabase'),
      });
      expect(log).toHaveBeenCalledWith(
        'walletDatabase',
        'timeout',
        expect.objectContaining({ deadlineMs: 5000 }),
      );
    } finally {
      erase.resolve();
      jest.useRealTimers();
    }
  });

  it('finishes browser reset and preserves timeout diagnostics when wallet erasure stalls', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.replaceProperty(platformEnv, 'isDesktop', false);
    jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockResolvedValue(undefined);
    const entered = Promise.withResolvers<void>();
    const erase = Promise.withResolvers<void>();
    const walletReset = jest.mocked(localDb.reset);
    walletReset.mockClear().mockImplementationOnce(async (options) => {
      options?.onBucketStage('OneKeyV5-account', 'start', { elapsedMs: 0 });
      entered.resolve();
      await erase.promise;
      options?.onBucketStage('OneKeyV5-account', 'cleared', {
        elapsedMs: 5001,
      });
    });
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: {
          prepareLocalRecoveryForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceNotification: { unregisterClient: jest.fn() },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });
    const restart = jest
      .spyOn(service, 'restartApp')
      .mockResolvedValue(undefined);
    const outcome = service.resetApp().catch((error: unknown) => error);
    await entered.promise;
    await jest.advanceTimersByTimeAsync(5000);
    expect(await outcome).toEqual(
      expect.objectContaining({
        message: expect.stringContaining('walletDatabase'),
      }),
    );
    expect(walletReset).toHaveBeenCalledTimes(1);
    expect(await getAppResetSummaryLog()).toContain(
      '"stage":"walletDatabase","result":"timeout"',
    );
    await expect(readAppResetMarker()).resolves.toMatchObject({
      operationId: expect.any(String),
    });
    expect(restart).not.toHaveBeenCalled();
    erase.resolve();
  });

  it('reports required reset failures without including optional database failures', async () => {
    jest.replaceProperty(platformEnv, 'isExtensionBackground', true);
    jest
      .spyOn(appStorage, 'clear')
      .mockRejectedValueOnce(new Error('Storage locked.'));
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const snapshotErr = new Error('Internal error.');
    snapshotErr.name = 'UnknownError';
    jest.mocked(clearAllSnapshotCaches).mockRejectedValueOnce(snapshotErr);
    jest
      .mocked(localDb.reset)
      .mockRejectedValueOnce(new Error('Database locked.'));
    jest
      .spyOn(globalThis.indexedDB, 'databases')
      .mockResolvedValueOnce([
        { name: 'OneKey' },
        { name: 'OneKeyV5' },
        { name: 'OneKeyV5-account' },
        { name: 'unknown-sdk-db' },
      ]);
    const clear = jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockImplementation(async (_factory, name) => {
        if (name === 'unknown-sdk-db') {
          throw new OneKeyLocalError('SDK storage busy');
        }
      });

    const service = new ServiceApp({
      backgroundApi: {
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });

    const error = await (
      service as unknown as { resetData: () => Promise<void> }
    )
      .resetData()
      .catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      message: expect.stringMatching(
        /appStorage.*Storage locked.*walletDatabase/,
      ),
    });
    expect(String(error)).not.toContain('unknown-sdk-db');
    expect(clear.mock.calls.map(([, name]) => name)).toEqual(
      expect.arrayContaining([
        'OneKey',
        INDEXED_DB_CRYPTO_KEY_DB_NAME,
        'OneKeyV5',
        'OneKeySimpleDB',
        'OneKeyStorage',
        'WALLET_CONNECT_V2_INDEXED_DB',
        'unknown-sdk-db',
      ]),
    );
  });

  it('keeps uncleared migration sources disabled across reset completion', async () => {
    const marker = { operationId: 'reset-1', preserveBackupRecovery: false };
    await writeAppResetMarker(marker, true);
    await writeAppResetMarker();

    await expect(readAppResetMarker()).resolves.toBeUndefined();
    await unblockWalletMigrationAfterReset('another-reset');
    await expect(isWalletMigrationBlockedByReset()).resolves.toBe(true);
    await unblockWalletMigrationAfterReset(marker.operationId);
    await expect(isWalletMigrationBlockedByReset()).resolves.toBe(false);
  });

  it('restarts a hung WalletConnect runtime and resumes erasure from the marker', async () => {
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.replaceProperty(platformEnv, 'isDesktop', false);
    jest.replaceProperty(platformEnv, 'isNative', false);
    jest.replaceProperty(platformEnv, 'isRuntimeBrowser', true);
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    mockResetRevoke.mockImplementationOnce(
      () => Promise.withResolvers<string>().promise,
    );
    const drainStarted = Promise.withResolvers<void>();
    const drain = jest
      .spyOn(walletConnectStorageResetFence, 'drain')
      .mockImplementationOnce(() => {
        drainStarted.resolve();
        return Promise.withResolvers<void>().promise;
      })
      .mockResolvedValue(undefined);
    const buildService = () =>
      new ServiceApp({
        backgroundApi: {
          serviceCloudBackupV2: {
            prepareLocalRecoveryForReset: jest.fn(),
          },
        },
      });
    const service = buildService();
    const restart = jest
      .spyOn(service, 'restartApp')
      .mockResolvedValue(undefined);
    const request = service.resetApp();
    await drainStarted.promise;
    expect(mockResetRevoke).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(5000);
    expect(restart).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(5000);
    await request;
    expect(restart).toHaveBeenCalledTimes(1);
    await expect(readAppResetMarker()).resolves.toMatchObject({
      walletConnectRuntimeRestarted: true,
    });

    const fresh = buildService();
    const cleanup = jest
      .spyOn(
        fresh as unknown as { resetData: () => Promise<void> },
        'resetData',
      )
      .mockResolvedValue(undefined);
    jest.spyOn(fresh, 'restartApp').mockResolvedValue(undefined);
    await expect(
      fresh.resumeInterruptedAppReset(
        (await readAppResetMarker())?.operationId ?? '',
      ),
    ).resolves.toBe(true);
    expect(drain).toHaveBeenCalledTimes(2);
    expect(mockResetRevoke).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(1);
    await expect(readAppResetMarker()).resolves.toBeUndefined();
  });

  it.each([
    [INDEXED_DB_CRYPTO_KEY_DB_NAME, 'cryptoKeyIndexedDB'],
    ['WALLET_CONNECT_V2_INDEXED_DB', 'walletConnectIndexedDB'],
  ])(
    'keeps pending reset marker when %s clear fails during web resetApp',
    async (dbName, stage) => {
      jest.replaceProperty(platformEnv, 'isWeb', true);
      jest.replaceProperty(platformEnv, 'isDesktop', false);
      jest.replaceProperty(platformEnv, 'isRuntimeBrowser', true);
      const sessionStorageDescriptor = Object.getOwnPropertyDescriptor(
        globalThis,
        'sessionStorage',
      );
      Object.defineProperty(globalThis, 'sessionStorage', {
        configurable: true,
        value: { clear: jest.fn() },
      });
      jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
      jest
        .spyOn(appStorage.syncStorage, 'clearAll')
        .mockResolvedValue(undefined);
      jest
        .spyOn(biologyAuthUtils, 'deletePassword')
        .mockResolvedValue(undefined);
      jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
      jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
      const originalClear = IndexedDBPromised.clearDatabaseForReset;
      const clear = jest
        .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
        .mockImplementation((factory, name, ...args) => {
          if (name === dbName) {
            return Promise.reject(
              new OneKeyLocalError('Credential store locked'),
            );
          }
          return originalClear.call(IndexedDBPromised, factory, name, ...args);
        });
      try {
        const service = new ServiceApp({
          backgroundApi: {
            serviceCloudBackupV2: {
              prepareLocalRecoveryForReset: jest
                .fn()
                .mockResolvedValue(undefined),
            },
            serviceLogger: {
              stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
            },
            serviceNotification: { unregisterClient: jest.fn() },
            servicePrivacyChain: {
              dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
            },
            serviceBinanceDeposit: {
              eraseForReset: jest.fn().mockResolvedValue(undefined),
            },
          },
        });
        const restart = jest
          .spyOn(service, 'restartApp')
          .mockResolvedValue(undefined);

        await expect(service.resetApp()).rejects.toThrow(
          `${stage}: Credential store locked`,
        );
        await expect(readAppResetMarker()).resolves.toMatchObject({
          operationId: expect.any(String),
        });
        expect(restart).not.toHaveBeenCalled();
        const summary = await getAppResetSummaryLog();
        expect(summary).toContain('"outcome":"reset-failed"');
        expect(summary).toContain(`"stage":"${stage}","result":"failed"`);

        clear.mockRestore();
        await expect(service.resetApp()).resolves.toBeUndefined();
        await expect(readAppResetMarker()).resolves.toBeUndefined();
        expect(restart).toHaveBeenCalledTimes(1);
      } finally {
        if (sessionStorageDescriptor) {
          Object.defineProperty(
            globalThis,
            'sessionStorage',
            sessionStorageDescriptor,
          );
        } else {
          Reflect.deleteProperty(globalThis, 'sessionStorage');
        }
      }
    },
  );

  it('drains another renderer before clearing source and destination SimpleDB credentials', async () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    const acquired = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const lockManager = globalThis.navigator.locks;
    const writer = lockManager.request(
      'onekey-simple-db-credentials',
      { mode: 'shared' },
      () => {
        acquired.resolve();
        return release.promise;
      },
    );
    const failures = new Map<string, unknown>();
    let cleanup: Promise<void> | undefined;
    const clear = jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockResolvedValue(undefined);
    try {
      await acquired.promise;
      const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
        clearSimpleDbCredentials: (
          log: () => void,
          failedStages: Map<string, unknown>,
          deadline: number,
        ) => Promise<void>;
      };
      cleanup = service.clearSimpleDbCredentials(
        () => {},
        failures,
        Date.now() + 5000,
      );
      const waiting = await lockManager.query();
      expect(waiting.pending).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'onekey-simple-db-credentials',
            mode: 'exclusive',
          }),
        ]),
      );
      expect(clear).not.toHaveBeenCalled();
      release.resolve();
      await Promise.all([writer, cleanup]);
      expect(failures.size).toBe(0);
      expect(clear.mock.calls.map(([, name]) => name)).toEqual([
        'OneKeySimpleDB',
        'OneKeyStorage',
      ]);
    } finally {
      release.resolve();
      await Promise.allSettled([writer, cleanup]);
    }
  });

  it.each(['OneKeySimpleDB', 'OneKeyStorage'])(
    'clears only credential records from %s in the required SimpleDB stage',
    async (name) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name);
        request.onupgradeneeded = () => {
          const store = request.result.createObjectStore('keyvaluepairs');
          store.put('fixture', 'simple_db_v5:lightning');
          store.put('fixture', 'simple_db_v5:privacyChainKeys');
          store.put('fixture', 'simple_db_v5:dappConnection');
          store.put('keep', 'simple_db_v5:appStatus');
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

      try {
        const service = new ServiceApp({ backgroundApi: {} }) as unknown as {
          clearSimpleDbCredentials: (
            log: () => void,
            failedStages: Map<string, unknown>,
            deadline: number,
          ) => Promise<void>;
        };
        const failures = new Map<string, unknown>();
        await service.clearSimpleDbCredentials(
          () => {},
          failures,
          Date.now() + 5000,
        );
        expect(failures.size).toBe(0);
        const store = db
          .transaction('keyvaluepairs')
          .objectStore('keyvaluepairs');
        await expect(
          new Promise<IDBValidKey[]>((resolve, reject) => {
            const request = store.getAllKeys();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          }),
        ).resolves.toEqual(['simple_db_v5:appStatus']);
      } finally {
        db.close();
      }
    },
  );

  it('cancels recovery without retrying local cleanup on the next startup', async () => {
    const service = new ServiceApp({ backgroundApi: {} });
    const restart = jest
      .spyOn(service, 'restartApp')
      .mockResolvedValue(undefined);
    await writeAppResetMarker(
      {
        operationId: 'cancel-reset',
        preserveBackupRecovery: false,
      },
      true,
    );

    const startup = service.waitForAppResetDecision();
    await expect(service.getInterruptedAppResetId()).resolves.toBe(
      'cancel-reset',
    );
    await expect(service.cancelInterruptedAppReset('stale')).resolves.toBe(
      false,
    );
    await expect(
      service.cancelInterruptedAppReset('cancel-reset'),
    ).resolves.toBe(true);
    await expect(startup).resolves.toBe(true);
    expect(restart).toHaveBeenCalledTimes(1);
    await expect(readAppResetMarker()).resolves.toBeUndefined();
    await expect(isWalletMigrationBlockedByReset()).resolves.toBe(false);
    const fresh = new ServiceApp({ backgroundApi: {} });
    await expect(fresh.resumeInterruptedAppReset('cancel-reset')).resolves.toBe(
      false,
    );
    await expect(fresh.waitForAppResetDecision()).resolves.toBe(false);
  });

  it('unblocks wallet migration after required credential stores clear even when a non-credential bucket fails', async () => {
    jest.replaceProperty(platformEnv, 'isWeb', true);
    jest.replaceProperty(platformEnv, 'isDesktop', false);
    jest.replaceProperty(platformEnv, 'isNative', false);
    jest.replaceProperty(platformEnv, 'isRuntimeBrowser', true);
    const sessionStorageDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'sessionStorage',
    );
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: { clear: jest.fn() },
    });
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockResolvedValue(undefined);
    jest.mocked(localDb.reset).mockImplementationOnce(async (options) => {
      if (typeof options === 'object' && options) {
        options.onBucketStage(
          INDEXED_DB_NAME(EIndexedDBBucketNames.account),
          'cleared',
          { elapsedMs: 0 },
        );
        options.onBucketStage(
          INDEXED_DB_NAME(EIndexedDBBucketNames.backupAccount),
          'cleared',
          { elapsedMs: 0 },
        );
      }
      throw new OneKeyLocalError('Non-credential bucket timed out');
    });

    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: {
          beginLocalRecoveryReset: jest.fn(),
          prepareLocalRecoveryForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceNotification: {
          unregisterClient: jest.fn().mockResolvedValue('completed'),
        },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceBinanceDeposit: {
          eraseForReset: jest.fn().mockResolvedValue(undefined),
        },
      },
    });
    jest.spyOn(service, 'restartApp').mockResolvedValue(undefined);

    try {
      await service.resetApp();

      await expect(readAppResetMarker()).resolves.toBeUndefined();
      await expect(isWalletMigrationBlockedByReset()).resolves.toBe(false);
    } finally {
      if (sessionStorageDescriptor) {
        Object.defineProperty(
          globalThis,
          'sessionStorage',
          sessionStorageDescriptor,
        );
      } else {
        delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
      }
    }
  });

  it('clears Desktop credential stores before a planned restart', async () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    const clear = jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: {
          prepareLocalRecoveryForReset: jest.fn().mockResolvedValue(undefined),
        },
        serviceNotification: { unregisterClient: jest.fn() },
      },
    });
    jest
      .spyOn(
        service as unknown as { resetData: () => Promise<void> },
        'resetData',
      )
      .mockResolvedValue(undefined);
    const restart = jest
      .spyOn(service, 'restartApp')
      .mockImplementation(async () => {
        expect(clear.mock.calls.map(([, name]) => name)).toEqual([
          INDEXED_DB_CRYPTO_KEY_DB_NAME,
          'WALLET_CONNECT_V2_INDEXED_DB',
        ]);
        await expect(readAppResetMarker()).resolves.toMatchObject({
          desktopIndexedDBCleanup: true,
        });
      });
    await service.resetApp();
    expect(restart).toHaveBeenCalledTimes(1);
  });

  it.each([
    [INDEXED_DB_CRYPTO_KEY_DB_NAME, 'cryptoKeyIndexedDB'],
    ['WALLET_CONNECT_V2_INDEXED_DB', 'walletConnectIndexedDB'],
    ['OneKeyV5', 'legacyV5WalletDatabase:OneKeyV5'],
    ['OneKeyStorage', 'simpleDbCredentials:OneKeyStorage'],
  ])(
    'keeps pending desktop reset marker when %s clear fails during post-restart sweep',
    async (dbName, stage) => {
      jest.replaceProperty(platformEnv, 'isDesktop', true);
      jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
      const originalClear = IndexedDBPromised.clearDatabaseForReset;
      const clear = jest
        .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
        .mockImplementation((factory, name, ...args) => {
          if (name === dbName) {
            return Promise.reject(
              new OneKeyLocalError('Desktop credential store busy'),
            );
          }
          return originalClear.call(IndexedDBPromised, factory, name, ...args);
        });
      await writeAppResetMarker({
        operationId: 'desktop-sweep-op',
        preserveBackupRecovery: false,
        desktopIndexedDBCleanup: true,
      });

      const service = new ServiceApp({ backgroundApi: {} });
      await expect(
        service.resumeInterruptedAppReset('desktop-sweep-op'),
      ).rejects.toThrow(stage);
      await expect(readAppResetMarker()).resolves.toMatchObject({
        operationId: 'desktop-sweep-op',
        desktopIndexedDBCleanup: true,
      });

      clear.mockRestore();
      await expect(
        service.resumeInterruptedAppReset('desktop-sweep-op'),
      ).resolves.toBe(false);
      await expect(readAppResetMarker()).resolves.toBeUndefined();
    },
  );

  it('preserves the desktop layout receipt when cancelling and clears it after a completed sweep', async () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
    await completeDesktopWalletLayout();
    await writeAppResetMarker(
      { operationId: 'cancel-layout-reset', preserveBackupRecovery: false },
      true,
    );

    const cancelling = new ServiceApp({ backgroundApi: {} });
    jest.spyOn(cancelling, 'restartApp').mockResolvedValue(undefined);
    // The renderer can request the operation ID before bootstrap has started.
    const promptId = cancelling.getInterruptedAppResetId();
    const decision = cancelling.waitForAppResetDecision();
    await expect(promptId).resolves.toBe('cancel-layout-reset');
    await expect(
      cancelling.cancelInterruptedAppReset('cancel-layout-reset'),
    ).resolves.toBe(true);
    await expect(decision).resolves.toBe(true);
    await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(true);
    await expect(isWalletMigrationBlockedByReset()).resolves.toBe(false);

    resetUtils.endResetting();
    await writeAppResetMarker(
      {
        operationId: 'complete-layout-reset',
        preserveBackupRecovery: false,
        desktopIndexedDBCleanup: true,
      },
      true,
    );
    const continuing = new ServiceApp({ backgroundApi: {} });
    await expect(continuing.waitForAppResetDecision()).resolves.toBe(false);
    await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(false);
    await expect(isWalletMigrationBlockedByReset()).resolves.toBe(false);
  });

  it.each([21, 22])(
    'reconciles a v%s bucket erased before completion was recorded across a failed cold cleanup and cancellation',
    async (version) => {
      jest.replaceProperty(platformEnv, 'isDesktop', true);
      const operationId = 'partially-erased-desktop-reset';
      await completeDesktopWalletLayout();
      await writeAppResetMarker(
        {
          operationId,
          preserveBackupRecovery: false,
          desktopIndexedDBCleanup: true,
        },
        true,
      );
      const addressDbName = INDEXED_DB_NAME(EIndexedDBBucketNames.address);
      const addressDb = await openDB(addressDbName, version, {
        upgrade(db) {
          db.createObjectStore(
            version === 22
              ? DESKTOP_LEGACY_MIGRATION_STORE
              : ELocalDBStoreNames.Address,
            { keyPath: 'id' },
          );
        },
      });
      if (version === 22) {
        await addressDb.put(DESKTOP_LEGACY_MIGRATION_STORE, {
          id: LEGACY_INDEXED_DB_NAME,
          state: 'copied',
        });
      } else {
        await addressDb.put(ELocalDBStoreNames.Address, {
          id: 'fixture-address',
        });
      }
      addressDb.close();
      await expect(
        prepareDesktopWalletBucketErasure(
          operationId,
          EIndexedDBBucketNames.address,
          undefined,
        ),
      ).resolves.toBe(true);
      // The prior process exited after the wallet transaction committed.
      await IndexedDBPromised.clearDatabaseForReset(
        globalThis.indexedDB,
        addressDbName,
      );
      const originalClear = IndexedDBPromised.clearDatabaseForReset;
      jest
        .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
        .mockImplementation((factory, name, ...args) => {
          if (name === INDEXED_DB_CRYPTO_KEY_DB_NAME) {
            return Promise.reject(
              new OneKeyLocalError('fixture incomplete credential cleanup'),
            );
          }
          return originalClear.call(IndexedDBPromised, factory, name, ...args);
        });
      const service = new ServiceApp({ backgroundApi: {} });
      const restart = jest
        .spyOn(service, 'restartApp')
        .mockResolvedValue(undefined);
      const pendingDecision = service.waitForAppResetDecision();
      await expect(service.getInterruptedAppResetId()).resolves.toBe(
        operationId,
      );
      await expect(readAppResetMarker()).resolves.toMatchObject({
        desktopAutoCleanupAttempted: true,
        desktopWalletErasure: {
          [version === 22 ? 'preparedBuckets' : 'unmarkedBuckets']: [
            addressDbName,
          ],
          clearedBuckets: [],
        },
      });
      await expect(
        service.cancelInterruptedAppReset('stale-operation'),
      ).resolves.toBe(false);
      await runWithDesktopWalletErasureLock(async () => {
        // An erase can outlive the deadline of the outer reset operation.
        await expect(
          service.cancelInterruptedAppReset(operationId),
        ).rejects.toThrow('Wallet database cleanup is still running');
        await expect(readAppResetMarker()).resolves.toMatchObject({
          operationId,
        });
      });
      await expect(
        service.cancelInterruptedAppReset(operationId),
      ).resolves.toBe(true);
      await expect(
        service.cancelInterruptedAppReset(operationId),
      ).resolves.toBe(false);
      await expect(pendingDecision).resolves.toBe(true);
      expect(restart).toHaveBeenCalledTimes(1);
      await expect(readDesktopWalletLayoutCompleted()).resolves.toBe(true);
      await expect(readCancelledDesktopWalletErasure()).resolves.toEqual({
        clearedBuckets: [addressDbName],
      });
      await expect(
        recordDesktopWalletErasure(
          operationId,
          INDEXED_DB_NAME(EIndexedDBBucketNames.account),
        ),
      ).resolves.toBe(false);
    },
  );

  it('keeps the reset lock across automatic cleanup and rejects concurrent continuation', async () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
    await writeAppResetMarker({
      operationId: 'concurrent-desktop-sweep',
      preserveBackupRecovery: false,
      desktopIndexedDBCleanup: true,
    });
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const originalClear = IndexedDBPromised.clearDatabaseForReset;
    const clear = jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockImplementation(async (factory, name, ...args) => {
        if (name === INDEXED_DB_CRYPTO_KEY_DB_NAME) {
          started.resolve();
          await release.promise;
        }
        await originalClear.call(IndexedDBPromised, factory, name, ...args);
      });
    const service = new ServiceApp({ backgroundApi: {} });
    const startup = service.waitForAppResetDecision();
    await started.promise;
    try {
      await expect(
        service.resumeInterruptedAppReset('concurrent-desktop-sweep'),
      ).rejects.toThrow(/reset is .*running/i);
      expect(
        clear.mock.calls.filter(
          ([, name]) => name === INDEXED_DB_CRYPTO_KEY_DB_NAME,
        ),
      ).toHaveLength(1);
    } finally {
      release.resolve();
    }
    await expect(startup).resolves.toBe(false);
    expect(resetUtils.getIsResetting()).toBe(false);
  });

  it.each([false, true])(
    'keeps the reset lock until both sweeps settle after journal initialization fails (automatic: %s)',
    async (automatic) => {
      jest.replaceProperty(platformEnv, 'isDesktop', true);
      jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
      const operationId = 'fixture-sweep-quota';
      await writeAppResetMarker({
        operationId,
        preserveBackupRecovery: false,
        desktopIndexedDBCleanup: true,
      });
      const put = IDBObjectStore.prototype.put;
      const journalFailed = Promise.withResolvers<void>();
      jest.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        value: unknown,
        key,
      ) {
        if (
          this.name === 'control' &&
          key === 'pending' &&
          value &&
          Object.hasOwn(value as object, 'desktopWalletErasure')
        ) {
          journalFailed.resolve();
          throw new DOMException(
            'fixture reset control full',
            'QuotaExceededError',
          );
        }
        return put.call(this, value, key);
      });

      const simple = Promise.withResolvers<void>();
      const browser = Promise.withResolvers<void>();
      const original = IndexedDBPromised.clearDatabaseForReset;
      jest
        .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
        .mockImplementation(async (factory, name, ...args) => {
          if (name === 'OneKeySimpleDB') await simple.promise;
          if (name === INDEXED_DB_CRYPTO_KEY_DB_NAME) await browser.promise;
          await original.call(IndexedDBPromised, factory, name, ...args);
        });
      const service = new ServiceApp({ backgroundApi: {} });
      const reset = jest.mocked(localDb.reset);
      reset.mockClear();
      const restart = jest
        .spyOn(service, 'restartApp')
        .mockResolvedValue(undefined);
      const startup = automatic ? service.waitForAppResetDecision() : undefined;
      const continuation = automatic
        ? undefined
        : service
            .resumeInterruptedAppReset(operationId)
            .catch((error: unknown) => error);
      await journalFailed.promise;
      try {
        await expect(
          service.cancelInterruptedAppReset(operationId),
        ).rejects.toThrow(/reset is .*running/i);
        simple.resolve();
        await expect(
          service.cancelInterruptedAppReset(operationId),
        ).rejects.toThrow(/reset is .*running/i);
        expect(reset).not.toHaveBeenCalled();
        expect(restart).not.toHaveBeenCalled();
      } finally {
        simple.resolve();
        browser.resolve();
      }
      if (automatic)
        await expect(service.getInterruptedAppResetId()).resolves.toBe(
          operationId,
        );
      else
        await expect(continuation).resolves.toHaveProperty(
          'message',
          expect.stringContaining('QuotaExceededError'),
        );
      await expect(readAppResetMarker()).resolves.toMatchObject({
        operationId,
      });
      await expect(
        service.cancelInterruptedAppReset(operationId),
      ).resolves.toBe(true);
      if (startup) await expect(startup).resolves.toBe(true);
    },
  );

  it('auto-runs the planned Desktop sweep once on cold start without prompting', async () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
    await writeAppResetMarker({
      operationId: 'desktop-auto-sweep-ok',
      preserveBackupRecovery: false,
      desktopIndexedDBCleanup: true,
    });

    const service = new ServiceApp({ backgroundApi: {} });
    const restart = jest
      .spyOn(service, 'restartApp')
      .mockResolvedValue(undefined);

    const [decision, interruptedId] = await Promise.all([
      service.waitForAppResetDecision(),
      service.getInterruptedAppResetId(),
    ]);
    expect(decision).toBe(false);
    expect(interruptedId).toBeUndefined();
    expect(restart).not.toHaveBeenCalled();
    await expect(readAppResetMarker()).resolves.toBeUndefined();
  });

  it('falls back to manual continuation without looping when the automatic Desktop sweep fails', async () => {
    jest.replaceProperty(platformEnv, 'isDesktop', true);
    jest.spyOn(globalThis.indexedDB, 'databases').mockResolvedValue([]);
    const originalClear = IndexedDBPromised.clearDatabaseForReset;
    const clear = jest
      .spyOn(IndexedDBPromised, 'clearDatabaseForReset')
      .mockImplementation((factory, name, ...args) => {
        if (name === INDEXED_DB_CRYPTO_KEY_DB_NAME) {
          return Promise.reject(
            new OneKeyLocalError('Desktop credential store busy'),
          );
        }
        return originalClear.call(IndexedDBPromised, factory, name, ...args);
      });
    await writeAppResetMarker({
      operationId: 'desktop-auto-sweep-fail',
      preserveBackupRecovery: false,
      desktopIndexedDBCleanup: true,
    });

    const firstBoot = new ServiceApp({ backgroundApi: {} });
    const firstRestart = jest
      .spyOn(firstBoot, 'restartApp')
      .mockResolvedValue(undefined);
    const firstDecision = firstBoot.waitForAppResetDecision();

    // First boot attempts once, persists the attempted flag, does not restart,
    // and exposes the operationId for the manual Continue / Cancel prompt.
    await expect(firstBoot.getInterruptedAppResetId()).resolves.toBe(
      'desktop-auto-sweep-fail',
    );
    expect(firstRestart).not.toHaveBeenCalled();
    await expect(readAppResetMarker()).resolves.toMatchObject({
      operationId: 'desktop-auto-sweep-fail',
      desktopIndexedDBCleanup: true,
      desktopAutoCleanupAttempted: true,
    });

    // A subsequent restart does NOT auto-run again (no retry loop).
    clear.mockClear();
    const secondBoot = new ServiceApp({ backgroundApi: {} });
    const secondRestart = jest
      .spyOn(secondBoot, 'restartApp')
      .mockResolvedValue(undefined);
    const secondDecision = secondBoot.waitForAppResetDecision();
    await expect(secondBoot.getInterruptedAppResetId()).resolves.toBe(
      'desktop-auto-sweep-fail',
    );
    expect(clear).not.toHaveBeenCalled();
    expect(secondRestart).not.toHaveBeenCalled();

    // Manual Continue completes cleanup and unblocks startup.
    clear.mockRestore();
    await expect(
      secondBoot.resumeInterruptedAppReset('desktop-auto-sweep-fail'),
    ).resolves.toBe(false);
    await expect(secondDecision).resolves.toBe(false);
    await expect(readAppResetMarker()).resolves.toBeUndefined();
    void firstDecision;
  });

  it('formats recoveryDrain failure without double-wrapping the stage message', async () => {
    const service = new ServiceApp({
      backgroundApi: {
        serviceCloudBackupV2: {
          prepareLocalRecoveryForReset: jest
            .fn()
            .mockRejectedValue(new Error('backup lock busy.')),
        },
        serviceNotification: { unregisterClient: jest.fn() },
      },
    });
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(service.resetApp()).rejects.toThrow(
      'App reset could not drain recovery tasks: backup lock busy. Retry Reset App.',
    );
  });
});

describe('ServiceApp Binance deposit reset', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function createService(eraseForReset: jest.Mock) {
    return new ServiceApp({
      backgroundApi: {
        serviceLogger: {
          stopPersistenceForReset: jest.fn().mockResolvedValue(undefined),
        },
        servicePrivacyChain: {
          dropAllLocalWalletData: jest.fn().mockResolvedValue([]),
        },
        serviceBinanceDeposit: { eraseForReset },
      },
    });
  }

  function mockStorageClears() {
    const clear = jest.spyOn(appStorage, 'clear').mockResolvedValue(undefined);
    jest.spyOn(appStorage.syncStorage, 'clearAll').mockResolvedValue(undefined);
    jest.spyOn(biologyAuthUtils, 'deletePassword').mockResolvedValue(undefined);
    jest.spyOn(timerUtils, 'wait').mockResolvedValue(undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    return clear;
  }

  const resetData = (service: ServiceApp) =>
    (service as unknown as { resetData: () => Promise<void> }).resetData();

  it('erases the deposit session key before app storage is cleared', async () => {
    const clear = mockStorageClears();
    const eraseForReset = jest.fn().mockResolvedValue(undefined);
    const service = createService(eraseForReset);

    await resetData(service).catch(() => undefined);

    expect(eraseForReset).toHaveBeenCalledTimes(1);
    expect(eraseForReset.mock.invocationCallOrder[0]).toBeLessThan(
      clear.mock.invocationCallOrder[0],
    );
  });

  it('still clears app storage when the erasure fails, and does not pass the reset', async () => {
    const clear = mockStorageClears();
    const eraseForReset = jest
      .fn()
      .mockRejectedValue(
        new Error('Binance deposit session key erasure failed'),
      );
    const service = createService(eraseForReset);

    // Wallet erasure goes on; the reset is reported as failed so that it is
    // run again.
    await expect(resetData(service)).rejects.toThrow(
      'Binance deposit session key erasure failed',
    );

    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('erases again on a retry, and not once it has passed', async () => {
    mockStorageClears();
    const eraseForReset = jest
      .fn()
      .mockRejectedValueOnce(
        new Error('Binance deposit session key erasure failed'),
      )
      .mockResolvedValue(undefined);
    const service = createService(eraseForReset);

    await resetData(service).catch(() => undefined);
    await resetData(service).catch(() => undefined);
    await resetData(service).catch(() => undefined);

    // Failed, retried and passed: a stage that passed is not run again.
    expect(eraseForReset).toHaveBeenCalledTimes(2);
  });
});
