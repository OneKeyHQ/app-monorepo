import { createMMKV } from 'react-native-mmkv';

import { ELockDuration } from '@onekeyhq/shared/src/consts/appAutoLockConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  JOTAI_MIGRATION_REPORT_KEY,
  MMKV_MIGRATION_COMPLETE_KEY,
} from './jotaiStorageConsts';

const mmkvInstance = createMMKV({
  id: 'onekey-jotai-states-lock-recovery-test',
});
const mockSyncNativeStorageMMKV = jest.fn(async () => undefined);
const mockReadDustSweepThreshold = jest.fn(() => Promise.resolve(undefined));
const mockLocalDbIsPasswordSet = jest.fn(async () => false);
const legacyStorage = {
  getAllKeys: jest.fn(async () => [] as string[]),
  multiGet: jest.fn(async () => [] as [string, string | null][]),
  multiRemove: jest.fn(async () => undefined),
};

jest.mock(
  '@onekeyhq/shared/src/storage/instance/jotaiMMKVStorageInstance',
  () => ({ __esModule: true, default: mmkvInstance }),
);
jest.mock('@onekeyhq/shared/src/storage/legacyAsyncStorageMigration', () => ({
  getLegacyAsyncStorageForMigration: () => legacyStorage,
}));
jest.mock('@onekeyhq/shared/src/storage/nativeStorageMigrationModule', () => ({
  NATIVE_STORAGE_MIGRATION_LEDGER_COMPLETE: 'complete-v1',
  NATIVE_STORAGE_MIGRATION_LEDGER_MIGRATING: 'migrating-v1',
  NATIVE_STORAGE_MIGRATION_LEDGER_RESETTING: 'resetting-v1',
  getNativeStorageMigrationLedger: jest.fn(async () => 'complete-v1'),
  setNativeStorageMigrationLedger: jest.fn(async () => undefined),
  setNativeStorageMigrationLedgerComplete: jest.fn(async () => undefined),
  syncNativeStorageMMKV: mockSyncNativeStorageMMKV,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isDesktop: false,
    isExtension: false,
    isExtensionUi: false,
    isNative: true,
    isNativeAndroid: false,
    isNativeBackgroundThread: true,
    isNativeIOS: true,
    isNativeMainThread: false,
    isWeb: false,
    isWebDappMode: false,
  },
}));
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  storageHub: {
    $webStorageGlobalStates: undefined,
    appStorage: {
      getItem: jest.fn(),
      removeItem: jest.fn(),
      setItem: jest.fn(),
    },
    _mockStorage: {},
  },
}));
jest.mock('@onekeyhq/shared/src/storage/appStorageUtils', () => ({
  __esModule: true,
  default: { canSaveAsObject: () => false },
}));
jest.mock('../../services/ServiceSwap/dustSweepThresholdStorage', () => ({
  readDustSweepThreshold: () => mockReadDustSweepThreshold(),
}));
jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    readyDb: Promise.resolve(),
    isPasswordSet: () => mockLocalDbIsPasswordSet(),
  },
}));
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger',
  () => ({
    LogLevel: { Error: 3, Info: 0 },
    NativeLogger: { write: jest.fn() },
  }),
);

const PASSWORD_KEY = 'g_states_v5:passwordPersistAtom';
const MANUAL_LOCK_KEY = 'g_states_v5:passwordPersistManualLockStateAtom';

async function runNativeJotaiInit() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { jotaiInit } = require('./jotaiInit') as typeof import('./jotaiInit');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const {
    appIsLocked,
    passwordPersistAtom,
    passwordPersistManualLockStateAtom,
  } = require('./atoms/passwordLock') as typeof import('./atoms/passwordLock');

  await jotaiInit();
  return {
    appIsLocked,
    passwordPersistAtom,
    passwordPersistManualLockStateAtom,
  };
}

describe('jotaiInit native background lock-state recovery', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.restoreAllMocks();
    mmkvInstance.clearAll();
    mmkvInstance.set(MMKV_MIGRATION_COMPLETE_KEY, '1');
    mockLocalDbIsPasswordSet.mockReset();
    mockLocalDbIsPasswordSet.mockResolvedValue(false);
  });

  it.each([
    ['corrupt JSON', () => mmkvInstance.set(MANUAL_LOCK_KEY, '{broken')],
    ['null payload', () => mmkvInstance.set(MANUAL_LOCK_KEY, 'null')],
    [
      'object missing boolean manualLocking',
      () => mmkvInstance.set(MANUAL_LOCK_KEY, '{}'),
    ],
    [
      'MMKV read error',
      () => {
        let shouldThrow = true;
        const originalGetString = mmkvInstance.getString.bind(mmkvInstance);
        const originalSet = mmkvInstance.set.bind(mmkvInstance);
        jest.spyOn(mmkvInstance, 'getString').mockImplementation((key) => {
          if (key === MANUAL_LOCK_KEY && shouldThrow) {
            throw new OneKeyLocalError('MMKV read error');
          }
          return originalGetString(key);
        });
        jest.spyOn(mmkvInstance, 'set').mockImplementation((key, value) => {
          if (key === MANUAL_LOCK_KEY) {
            shouldThrow = false;
          }
          return originalSet(key, value);
        });
      },
    ],
  ])(
    'keeps app locked when auto-lock is Never and manual lock record has %s',
    async (_label, corruptManualLock) => {
      mmkvInstance.set(
        PASSWORD_KEY,
        JSON.stringify({
          isPasswordSet: true,
          appLockDuration: Number(ELockDuration.Never),
        }),
      );
      corruptManualLock();

      const { appIsLocked, passwordPersistManualLockStateAtom } =
        await runNativeJotaiInit();

      await expect(passwordPersistManualLockStateAtom.get()).resolves.toEqual({
        manualLocking: true,
      });
      await expect(appIsLocked.get()).resolves.toBe(true);
      expect(mmkvInstance.getString(MANUAL_LOCK_KEY)).toBe(
        JSON.stringify({ manualLocking: true }),
      );
    },
  );

  it('does not lock out a user without a password when manual lock record is corrupt', async () => {
    mmkvInstance.set(
      PASSWORD_KEY,
      JSON.stringify({
        isPasswordSet: false,
        appLockDuration: Number(ELockDuration.Never),
      }),
    );
    mmkvInstance.set(MANUAL_LOCK_KEY, '{broken');

    const { appIsLocked, passwordPersistManualLockStateAtom } =
      await runNativeJotaiInit();

    await expect(passwordPersistManualLockStateAtom.get()).resolves.toEqual({
      manualLocking: false,
    });
    await expect(appIsLocked.get()).resolves.toBe(false);
  });

  it('fails closed when passwordPersistAtom is corrupt and localDb confirms a password is set', async () => {
    mmkvInstance.set(PASSWORD_KEY, '{broken');
    mockLocalDbIsPasswordSet.mockResolvedValue(true);

    const { appIsLocked, passwordPersistAtom } = await runNativeJotaiInit();

    await expect(passwordPersistAtom.get()).resolves.toMatchObject({
      isPasswordSet: true,
      appLockDuration: Number(ELockDuration.Always),
    });
    await expect(appIsLocked.get()).resolves.toBe(true);
  });

  it('fails closed when passwordPersistAtom is corrupt and localDb check throws', async () => {
    mmkvInstance.set(PASSWORD_KEY, '{broken');
    mockLocalDbIsPasswordSet.mockRejectedValue(
      new OneKeyLocalError('localDb unavailable'),
    );

    const { appIsLocked, passwordPersistAtom } = await runNativeJotaiInit();

    await expect(passwordPersistAtom.get()).resolves.toMatchObject({
      isPasswordSet: true,
      appLockDuration: Number(ELockDuration.Always),
    });
    await expect(appIsLocked.get()).resolves.toBe(true);
  });

  it('stays unlocked when passwordPersistAtom is corrupt and localDb confirms no password is set', async () => {
    mmkvInstance.set(PASSWORD_KEY, '{broken');
    mockLocalDbIsPasswordSet.mockResolvedValue(false);

    const { appIsLocked, passwordPersistAtom } = await runNativeJotaiInit();

    await expect(passwordPersistAtom.get()).resolves.toMatchObject({
      isPasswordSet: false,
    });
    await expect(appIsLocked.get()).resolves.toBe(false);
  });

  it('fails closed when migration is degraded and manual lock key is missing', async () => {
    mmkvInstance.set(
      JOTAI_MIGRATION_REPORT_KEY,
      JSON.stringify({ status: 'degraded', failures: [] }),
    );
    mmkvInstance.set(
      PASSWORD_KEY,
      JSON.stringify({
        isPasswordSet: true,
        appLockDuration: Number(ELockDuration.Never),
      }),
    );

    const { appIsLocked, passwordPersistManualLockStateAtom } =
      await runNativeJotaiInit();

    await expect(passwordPersistManualLockStateAtom.get()).resolves.toEqual({
      manualLocking: true,
    });
    await expect(appIsLocked.get()).resolves.toBe(true);
  });

  it('fails closed when migration is degraded and passwordPersistAtom is missing while localDb has a password', async () => {
    mmkvInstance.set(
      JOTAI_MIGRATION_REPORT_KEY,
      JSON.stringify({ status: 'degraded', failures: [] }),
    );
    mockLocalDbIsPasswordSet.mockResolvedValue(true);

    const { appIsLocked, passwordPersistAtom } = await runNativeJotaiInit();

    await expect(passwordPersistAtom.get()).resolves.toMatchObject({
      isPasswordSet: true,
      appLockDuration: Number(ELockDuration.Always),
    });
    await expect(appIsLocked.get()).resolves.toBe(true);
  });
});
