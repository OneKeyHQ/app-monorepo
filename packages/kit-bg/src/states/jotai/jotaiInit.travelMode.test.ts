import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { createMMKV } from 'react-native-mmkv';

import { ELockDuration } from '@onekeyhq/shared/src/consts/appAutoLockConsts';
import { DEFAULT_VERIFY_STRING } from '@onekeyhq/shared/src/consts/dbConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { classifyStorageError } from '@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { RuntimeEnvironment } from '@onekeyhq/shared/src/travelMode/runtimeEnvironment';
import { getTravelModeRuntimeProfile } from '@onekeyhq/shared/src/travelMode/runtimeProfile';

const mmkvInstance = createMMKV({ id: 'onekey-jotai-states-travel-test' });
const mockSyncNativeStorageMMKV = jest.fn(async () => undefined);
const mockReadDustSweepThreshold = jest.fn(() => Promise.resolve(undefined));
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
  getNativeStorageMigrationLedger: jest.fn(async () => null),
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
    isNativeAndroid: true,
    isNativeBackgroundThread: true,
    isNativeIOS: false,
    isNativeMainThread: false,
    isWeb: false,
    isWebDappMode: false,
  },
}));
const mockClearWalletSession = jest.fn(async () => undefined);
const mockLockMainSession = jest.fn(async (_unlocked: boolean) => undefined);
const mockWalletContext = jest.fn<Promise<{ verifyString: unknown }>, []>();
const mockGlobalStateEntries = jest.fn<Promise<Map<string, unknown>>, []>();
jest.mock('../../dbs/local/localDb', () => ({
  __esModule: true,
  default: {
    getContext: mockWalletContext,
    clearHyperLiquidAgentSecretSession: mockClearWalletSession,
    getAllWallets: jest.fn(async () => []),
    getAllDevices: jest.fn(async () => []),
    getAllIndexedAccounts: jest.fn(async () => []),
    getAllAccounts: jest.fn(async () => []),
  },
}));
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  storageHub: {
    $webStorageGlobalStates: undefined,
    appStorage: {
      getAllEntries: mockGlobalStateEntries,
      getRawItems: jest.fn(async () => []),
      getItem: jest.fn(),
      removeItem: jest.fn(),
      patchObjectItem: jest.fn(),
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
jest.mock(
  '@onekeyhq/shared/src/modules3rdParty/react-native-file-logger',
  () => ({
    LogLevel: { Error: 3, Info: 0 },
    NativeLogger: { write: jest.fn() },
  }),
);

describe('Travel Mode Jotai startup', () => {
  it('hydrates only passcode, lock controls, preferences, and currency reference data', async () => {
    const passwordKey = 'g_states_v5:passwordPersistAtom';
    const manualLockKey = 'g_states_v5:passwordPersistManualLockStateAtom';
    const settingsKey = 'g_states_v5:settingsPersistAtom';
    const currencyKey = 'g_states_v5:currencyPersistAtom';
    const businessKey = 'g_states_v5:addressBookPersistAtom';
    const persistedPasswordState = {
      appLockDuration: 15,
      enablePasswordErrorProtection: true,
      enableSystemIdleLock: false,
      isPasscodeModeFixed: true,
      isPasswordSet: true,
      passwordErrorAttempts: 2,
      passwordErrorProtectionTime: 100,
      passwordMode: 'passcode',
      webAuthCredentialId: 'private-web-auth-id',
    };
    mmkvInstance.set(passwordKey, JSON.stringify(persistedPasswordState));
    mmkvInstance.set(manualLockKey, JSON.stringify({ manualLocking: true }));
    mmkvInstance.set(
      settingsKey,
      JSON.stringify({
        currencyInfo: { id: 'eur', symbol: '€' },
        hapticFeedbackEnabled: false,
        instanceId: 'private-instance-id',
        locale: 'zh-CN',
        sensitiveEncodeKey: 'private-encode-key',
        theme: 'dark',
      }),
    );
    const currencyReferenceState = {
      currencyMap: {
        eur: { id: 'eur', name: 'Euro', type: ['fiat'], unit: '€' },
      },
    };
    mmkvInstance.set(currencyKey, JSON.stringify(currencyReferenceState));
    mmkvInstance.set(businessKey, JSON.stringify({ privateData: true }));

    const originalGetString = mmkvInstance.getString.bind(mmkvInstance);
    const originalSet = mmkvInstance.set.bind(mmkvInstance);
    const physicalReadKeys: string[] = [];
    const physicalWriteKeys: string[] = [];
    jest.spyOn(mmkvInstance, 'getString').mockImplementation((key) => {
      physicalReadKeys.push(key);
      if (
        ![passwordKey, manualLockKey, settingsKey, currencyKey].includes(key)
      ) {
        throw new OneKeyLocalError(
          `Travel Mode read a non-control Jotai key: ${key}`,
        );
      }
      return originalGetString(key);
    });
    jest.spyOn(mmkvInstance, 'set').mockImplementation((key, value) => {
      physicalWriteKeys.push(key);
      if (![passwordKey, manualLockKey, settingsKey].includes(key)) {
        throw new OneKeyLocalError(
          `Travel Mode wrote a non-control Jotai key: ${key}`,
        );
      }
      return originalSet(key, value);
    });
    const getAllKeysSpy = jest
      .spyOn(mmkvInstance, 'getAllKeys')
      .mockImplementation(() => {
        throw new OneKeyLocalError(
          'Travel Mode enumerated the business Jotai namespace',
        );
      });
    const clearAllSpy = jest
      .spyOn(mmkvInstance, 'clearAll')
      .mockImplementation(() => {
        throw new OneKeyLocalError(
          'Travel Mode cleared the business Jotai namespace',
        );
      });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { travelModeManager } =
      require('@onekeyhq/shared/src/travelMode') as typeof import('@onekeyhq/shared/src/travelMode');
    const maskedEnvironment = RuntimeEnvironment.create(
      getTravelModeRuntimeProfile(true),
    );
    jest
      .spyOn(travelModeManager, 'getRuntimeProfile')
      .mockResolvedValue(getTravelModeRuntimeProfile(true));
    jest
      .spyOn(travelModeManager, 'getRuntimeEnvironment')
      .mockResolvedValue(maskedEnvironment);
    jest
      .spyOn(travelModeManager, 'getRuntimeEnvironmentSync')
      .mockReturnValue(maskedEnvironment);

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { jotaiInit } =
      require('./jotaiInit') as typeof import('./jotaiInit');
    const atoms = await jotaiInit();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const {
      appIsLocked,
      passwordAtom,
      passwordPersistAtom,
      passwordPersistManualLockStateAtom,
      settingsPersistAtom,
    } = require('./atoms') as typeof import('./atoms');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { jotaiDefaultStore } =
      require('./utils/jotaiDefaultStore') as typeof import('./utils/jotaiDefaultStore');

    await expect(atoms.passwordPersistAtom.get()).resolves.toEqual({
      appLockDuration: 15,
      enablePasswordErrorProtection: false,
      enableSystemIdleLock: false,
      isPasscodeModeFixed: true,
      isPasswordSet: true,
      passwordErrorAttempts: 2,
      passwordErrorProtectionTime: 100,
      passwordMode: 'passcode',
      webAuthCredentialId: '',
    });
    await expect(atoms.passwordAtom.get()).resolves.toEqual(
      expect.objectContaining({ unLock: false }),
    );
    await expect(
      atoms.passwordPersistManualLockStateAtom.get(),
    ).resolves.toEqual({ manualLocking: true });
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);

    await Promise.resolve(
      jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
        manualLocking: false,
      }),
    );
    await Promise.resolve(
      jotaiDefaultStore.set(passwordPersistAtom.atom(), (value) => ({
        ...value,
        appLockDuration: Number(ELockDuration.Never),
      })),
    );
    await Promise.resolve(
      jotaiDefaultStore.set(passwordAtom.atom(), (value) => ({
        ...value,
        unLock: false,
      })),
    );
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);

    await Promise.resolve(
      jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
        manualLocking: true,
      }),
    );
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);

    await Promise.resolve(
      jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
        manualLocking: false,
      }),
    );
    await Promise.resolve(
      jotaiDefaultStore.set(passwordPersistAtom.atom(), (value) => ({
        ...value,
        appLockDuration: 15,
      })),
    );
    expect(jotaiDefaultStore.get(appIsLocked.atom())).toBe(false);

    await Promise.resolve(
      jotaiDefaultStore.set(passwordPersistManualLockStateAtom.atom(), {
        manualLocking: true,
      }),
    );
    await expect(atoms.settingsPersistAtom.get()).resolves.toEqual(
      expect.objectContaining({
        currencyInfo: { id: 'eur', symbol: '€' },
        hapticFeedbackEnabled: false,
        locale: 'zh-CN',
        theme: 'dark',
      }),
    );
    const settingsState = (await atoms.settingsPersistAtom.get()) as {
      instanceId: string;
      sensitiveEncodeKey: string;
    };
    expect(settingsState.instanceId).not.toBe('private-instance-id');
    expect(settingsState.sensitiveEncodeKey).not.toBe('private-encode-key');
    await Promise.resolve(
      jotaiDefaultStore.set(settingsPersistAtom.atom(), (value) => ({
        ...value,
        selectedBrowserTab: ETranslations.global_market,
      })),
    );
    expect(
      jotaiDefaultStore.get(settingsPersistAtom.atom()).selectedBrowserTab,
    ).toBe(ETranslations.global_market);
    await expect(atoms.currencyPersistAtom.get()).resolves.toEqual(
      currencyReferenceState,
    );
    expect(new Set(physicalReadKeys)).toEqual(
      new Set([passwordKey, manualLockKey, settingsKey, currencyKey]),
    );
    expect(physicalWriteKeys).toEqual([]);
    expect(getAllKeysSpy).not.toHaveBeenCalled();
    expect(clearAllSpy).not.toHaveBeenCalled();
    expect(legacyStorage.multiGet).not.toHaveBeenCalled();
    expect(legacyStorage.getAllKeys).not.toHaveBeenCalled();
    expect(originalGetString(businessKey)).toBe(
      JSON.stringify({ privateData: true }),
    );
    expect(JSON.parse(originalGetString(settingsKey) ?? '')).toEqual({
      currencyInfo: { id: 'eur', symbol: '€' },
      hapticFeedbackEnabled: false,
      instanceId: 'private-instance-id',
      locale: 'zh-CN',
      sensitiveEncodeKey: 'private-encode-key',
      theme: 'dark',
    });
    expect(JSON.parse(originalGetString(passwordKey) ?? '')).toEqual(
      persistedPasswordState,
    );
    expect(JSON.parse(originalGetString(manualLockKey) ?? '')).toEqual({
      manualLocking: true,
    });
    expect(mockSyncNativeStorageMMKV).not.toHaveBeenCalled();
    expect(mockReadDustSweepThreshold).not.toHaveBeenCalled();
  });
});

describe('Desktop standard Jotai startup', () => {
  const password = 'g_states_v5:passwordPersistAtom';
  const manualLock = 'g_states_v5:passwordPersistManualLockStateAtom';
  const prefs = 'g_states_v5:settingsPersistAtom';

  async function desktopStartup({
    verifyString = 'fixture-protected-wallet',
    entries = [],
    test,
  }: {
    verifyString?: unknown;
    entries?: [string, unknown][];
    test: (modules: {
      init: typeof import('./jotaiInit');
      storage: typeof import('./jotaiStorage');
    }) => Promise<void>;
  }) {
    await jest.isolateModulesAsync(async () => {
      const { default: platformEnv } =
        await import('@onekeyhq/shared/src/platformEnv');
      jest.replaceProperty(platformEnv, 'isDesktop', true);
      jest.replaceProperty(platformEnv, 'isNative', false);
      jest.replaceProperty(platformEnv, 'isNativeBackgroundThread', false);
      const { travelModeManager } =
        await import('@onekeyhq/shared/src/travelMode');
      jest
        .spyOn(travelModeManager, 'getRuntimeProfile')
        .mockResolvedValue(getTravelModeRuntimeProfile(false));
      jest
        .spyOn(travelModeManager, 'getRuntimeEnvironment')
        .mockResolvedValue(
          RuntimeEnvironment.create(getTravelModeRuntimeProfile(false)),
        );
      const proxy = Object.getOwnPropertyDescriptor(
        globalThis,
        'desktopApiProxy',
      );
      mockClearWalletSession.mockClear();
      mockLockMainSession.mockClear();
      Object.defineProperty(globalThis, 'desktopApiProxy', {
        configurable: true,
        value: { security: { setAppSessionUnlocked: mockLockMainSession } },
      });
      mockWalletContext.mockResolvedValue({ verifyString });
      mockGlobalStateEntries.mockResolvedValue(
        new Map([[prefs, '{"locale":"ja-JP"}'], ...entries]),
      );
      try {
        await test({
          init: await import('./jotaiInit'),
          storage: await import('./jotaiStorage'),
        });
      } finally {
        if (proxy) Object.defineProperty(globalThis, 'desktopApiProxy', proxy);
        else Reflect.deleteProperty(globalThis, 'desktopApiProxy');
        jest.restoreAllMocks();
      }
    });
  }

  it('does not publish an aborted password snapshot and retries initialization', async () =>
    desktopStartup({
      test: async ({ init, storage }) => {
        const error = new DOMException('fixture snapshot abort', 'AbortError');
        mockGlobalStateEntries.mockRejectedValueOnce(error);
        await expect(init.jotaiInit()).rejects.toBe(error);
        expect(storage.globalJotaiStorageReadyHandler.isReady).toBe(false);
        expect(mockLockMainSession).not.toHaveBeenCalled();
        expect(mockClearWalletSession).not.toHaveBeenCalled();

        const atoms = await init.jotaiInit();
        expect(storage.globalJotaiStorageReadyHandler.isReady).toBe(true);
        await expect(atoms.passwordAtom.get()).resolves.toMatchObject({
          unLock: false,
        });
        expect(mockLockMainSession).toHaveBeenCalledWith(false);
      },
    }));

  it.each([undefined, { isPasswordSet: false, passwordErrorAttempts: 2 }])(
    'repairs the password marker while keeping the wallet locked (%j)',
    async (value) =>
      desktopStartup({
        entries: [
          [password, value],
          [manualLock, '{"manualLocking":false}'],
          ['g_states_v5:currencyPersistAtom', '{fixture-invalid'],
        ],
        test: async ({ init, storage }) => {
          const atoms = await init.jotaiInit();
          await expect(atoms.passwordPersistAtom.get()).resolves.toMatchObject({
            ...value,
            isPasswordSet: true,
          });
          await expect(
            atoms.passwordPersistManualLockStateAtom.get(),
          ).resolves.toMatchObject({ manualLocking: false });
          expect(mockLockMainSession).toHaveBeenCalledWith(false);
          expect(mockClearWalletSession).toHaveBeenCalledTimes(1);
          await expect(
            init.getDesktopStartupPasswordState(),
          ).resolves.toMatchObject({
            allowSessionUnlock: false,
          });
          await expect(atoms.passwordAtom.get()).resolves.toMatchObject({
            unLock: false,
          });
          expect(storage.globalJotaiStorageReadyHandler.isReady).toBe(true);
        },
      }),
  );

  it.each([
    '{"isPasswordSet":false,"passwordErrorAttempts":2}',
    { isPasswordSet: false, passwordErrorAttempts: 2 },
  ])(
    'syncs only the persisted password flag before Jotai is ready (%j)',
    async (persisted) =>
      desktopStartup({
        test: async ({ storage }) => {
          const { storageHub } =
            await import('@onekeyhq/shared/src/storage/appStorage');
          jest
            .mocked(storageHub.appStorage.getRawItems!)
            .mockResolvedValueOnce([persisted, { manualLocking: false }]);
          await storage.syncDesktopRestoredPasswordState(true);
          expect(
            storageHub.appStorage.patchObjectItem,
          ).toHaveBeenLastCalledWith(
            password,
            { isPasswordSet: true },
            expect.objectContaining({ durability: 'strict' }),
          );
          expect(storage.globalJotaiStorageReadyHandler.isReady).toBe(false);
        },
      }),
  );

  it.each([
    ['password', null, undefined],
    ['missing password flag', { passwordErrorAttempts: 2 }, undefined],
    ['manual lock', undefined, '{malformed'],
  ] as const)(
    'rejects a malformed %s record before restore writes',
    async (_name, rawPassword, rawLock) =>
      desktopStartup({
        test: async ({ storage }) => {
          const { storageHub } =
            await import('@onekeyhq/shared/src/storage/appStorage');
          const { getRawItems, patchObjectItem } = storageHub.appStorage;
          if (!getRawItems || !patchObjectItem)
            throw new OneKeyLocalError('Missing fixture storage');
          jest.mocked(patchObjectItem).mockClear();
          jest
            .mocked(getRawItems)
            .mockResolvedValueOnce([rawPassword, rawLock]);
          await expect(
            storage.preflightDesktopBackupPasswordState(),
          ).rejects.toMatchObject({
            name: 'InvalidPersistedPasswordState',
          });
          expect(storageHub.appStorage.patchObjectItem).not.toHaveBeenCalled();
        },
      }),
  );

  it('skips legacy preferences while a reset is pending and reads them without migrating afterward', async () =>
    desktopStartup({
      test: async ({ storage }) => {
        const { storageHub } =
          await import('@onekeyhq/shared/src/storage/appStorage');
        storageHub.readExistingGlobalStatesItem = jest.requireActual<
          typeof import('@onekeyhq/shared/src/storage/appStorage')
        >(
          '@onekeyhq/shared/src/storage/appStorage',
        ).storageHub.readExistingGlobalStatesItem;
        const factory = new IDBFactory();
        const descriptor = Object.getOwnPropertyDescriptor(
          globalThis,
          'indexedDB',
        );
        Object.defineProperty(globalThis, 'indexedDB', {
          configurable: true,
          value: factory,
        });
        const { writeAppResetMarker } =
          await import('../../services/appResetState');
        try {
          const legacy = await openDB('OneKeyStorage', 1, {
            upgrade(db) {
              db.createObjectStore('keyvaluepairs');
            },
          });
          await legacy.put('keyvaluepairs', '{"locale":"fr-FR"}', prefs);
          legacy.close();
          await writeAppResetMarker({
            operationId: 'fixture-locale-reset',
            preserveBackupRecovery: false,
          });
          await expect(
            storage.getDesktopStartupLocalePreference(),
          ).resolves.toBeUndefined();
          await writeAppResetMarker();
          await expect(
            storage.getDesktopStartupLocalePreference(),
          ).resolves.toBe('fr-FR');
          expect(
            (await factory.databases()).map(({ name }) => name),
          ).not.toContain('OneKeyGlobalStates');
        } finally {
          if (descriptor)
            Object.defineProperty(globalThis, 'indexedDB', descriptor);
          else Reflect.deleteProperty(globalThis, 'indexedDB');
        }
      },
    }));

  it.each(['released', 'queued abort', 'read abort', 'reset'] as const)(
    'honors the locale deadline across the desktop startup lock (%s)',
    async (scenario) =>
      desktopStartup({
        test: async ({ storage }) => {
          const { storageHub } =
            await import('@onekeyhq/shared/src/storage/appStorage');
          const { APP_RESET_CONTROL_NAME, writeAppResetMarker } =
            await import('../../services/appResetState');
          const factory = new IDBFactory();
          const factoryDescriptor = Object.getOwnPropertyDescriptor(
            globalThis,
            'indexedDB',
          );
          Object.defineProperty(globalThis, 'indexedDB', {
            configurable: true,
            value: factory,
          });
          const locks = globalThis.navigator.locks;
          const release = Promise.withResolvers<void>();
          const held = Promise.withResolvers<void>();
          const readStarted = Promise.withResolvers<void>();
          const readValue = Promise.withResolvers<string>();
          storageHub.readExistingGlobalStatesItem = jest.fn(() => {
            readStarted.resolve();
            return readValue.promise;
          });
          const controller = new AbortController();
          const exclusive = locks.request(APP_RESET_CONTROL_NAME, () => {
            held.resolve();
            return release.promise;
          });
          try {
            await held.promise;
            const result = storage.getDesktopStartupLocalePreference(
              controller.signal,
            );
            // Queue a shared request while the startup lock is held.
            const settled = jest.fn();
            void result.then(settled);
            let queued = false;
            for (
              let attempt = 0;
              attempt < 100 && !settled.mock.calls.length;
              attempt += 1
            ) {
              queued =
                (await locks.query()).pending?.some(
                  ({ name }) => name === APP_RESET_CONTROL_NAME,
                ) ?? false;
              if (queued) break;
              await new Promise<void>((resolve) => setImmediate(resolve));
            }
            expect(queued).toBe(true);
            if (scenario === 'queued abort') controller.abort();
            if (scenario === 'reset')
              await writeAppResetMarker({
                operationId: 'fixture-locale',
                preserveBackupRecovery: false,
              });
            release.resolve();
            if (scenario === 'read abort') {
              await readStarted.promise;
              controller.abort();
            } else if (scenario === 'released') {
              readValue.resolve('{"locale":"fr-FR"}');
            }
            await expect(result).resolves.toBe(
              scenario === 'released' ? 'fr-FR' : undefined,
            );
            await locks.request(APP_RESET_CONTROL_NAME, () => undefined);
            if (scenario === 'queued abort' || scenario === 'reset') {
              expect(
                storageHub.readExistingGlobalStatesItem,
              ).not.toHaveBeenCalled();
            }
          } finally {
            release.resolve();
            controller.abort();
            readValue.resolve('{"locale":"fr-FR"}');
            await exclusive;
            if (factoryDescriptor)
              Object.defineProperty(globalThis, 'indexedDB', factoryDescriptor);
            else Reflect.deleteProperty(globalThis, 'indexedDB');
          }
        },
      }),
  );

  it.each([
    [
      'NotReadableError',
      'Data lost due to missing file. Affected record should be considered irrecoverable',
      'missing-record-file',
    ],
    ['NotReadableError', 'Fixture unreadable', 'unreadable'],
    ['AbortError', 'Fixture abort', 'aborted-or-invalid-state'],
    ['SecurityError', 'Fixture access denial', 'access-denied'],
  ])(
    'preserves an erased wallet password read error (%s, %s)',
    async (name, message, category) =>
      desktopStartup({
        test: async ({ storage }) => {
          const { storageHub } =
            await import('@onekeyhq/shared/src/storage/appStorage');
          const failure = new DOMException(message, name);
          jest
            .mocked(storageHub.appStorage.getItem)
            .mockRejectedValueOnce(failure);
          await expect(
            storage.syncDesktopErasedWalletPasswordState(),
          ).rejects.toBe(failure);
          expect(classifyStorageError(failure)).toBe(category);
          expect(storageHub.appStorage.patchObjectItem).not.toHaveBeenCalled();
        },
      }),
  );

  it.each([
    '{malformed',
    '{"isPasswordSet":"true"}',
    null,
    '{"isPasswordSet":true}',
  ])(
    'only repairs a valid persisted password flag after erasure (%j)',
    async (persisted) =>
      desktopStartup({
        test: async ({ storage }) => {
          const { storageHub } =
            await import('@onekeyhq/shared/src/storage/appStorage');
          jest
            .mocked(storageHub.appStorage.getItem)
            .mockResolvedValueOnce(persisted);
          const sync = storage.syncDesktopErasedWalletPasswordState();
          if (persisted === null || persisted === '{"isPasswordSet":true}') {
            await expect(sync).resolves.toBeUndefined();
          } else {
            await expect(sync).rejects.toMatchObject({
              name: 'InvalidPersistedPasswordState',
            });
          }
          if (persisted === '{"isPasswordSet":true}') {
            expect(storageHub.appStorage.patchObjectItem).toHaveBeenCalledWith(
              password,
              { isPasswordSet: false },
              expect.objectContaining({ durability: 'strict' }),
            );
          } else {
            expect(
              storageHub.appStorage.patchObjectItem,
            ).not.toHaveBeenCalled();
          }
        },
      }),
  );

  it.each(['none', 'main', 'wallet'] as const)(
    'invalidates both saved sessions once for a consistent manual lock (%s)',
    async (failure) =>
      desktopStartup({
        entries: [
          [
            password,
            {
              isPasswordSet: true,
              appLockDuration: Number(ELockDuration.Never),
            },
          ],
          [manualLock, { manualLocking: true }],
        ],
        test: async ({ init, storage }) => {
          const error = new DOMException(
            'fixture invalidation failed',
            'InvalidStateError',
          );
          if (failure === 'main')
            mockLockMainSession.mockRejectedValueOnce(error);
          if (failure === 'wallet')
            mockClearWalletSession.mockRejectedValueOnce(error);
          const startup = init.getDesktopStartupPasswordState();
          const jotai = init.jotaiInit();
          try {
            if (failure === 'none') {
              await expect(startup).resolves.toMatchObject({
                allowSessionUnlock: false,
              });
              await jotai;
            } else {
              await Promise.all([
                expect(startup).rejects.toBe(error),
                expect(jotai).rejects.toBe(error),
              ]);
              expect(storage.globalJotaiStorageReadyHandler.isReady).toBe(
                false,
              );
            }
            expect(mockLockMainSession).toHaveBeenCalledTimes(1);
            expect(mockClearWalletSession).toHaveBeenCalledTimes(1);
            if (failure !== 'none') {
              const atoms = await init.jotaiInit();
              await expect(atoms.passwordAtom.get()).resolves.toMatchObject({
                unLock: false,
              });
              expect(mockLockMainSession).toHaveBeenCalledTimes(2);
              expect(mockClearWalletSession).toHaveBeenCalledTimes(2);
            }
          } finally {
            await Promise.allSettled([startup, jotai]);
          }
        },
      }),
  );

  it.each([mockLockMainSession, mockClearWalletSession])(
    'does not publish password state when either session invalidation fails (%#)',
    async (failure) =>
      desktopStartup({
        test: async ({ init, storage }) => {
          failure.mockRejectedValueOnce(
            new DOMException('fixture session failure', 'InvalidStateError'),
          );
          await expect(init.jotaiInit()).rejects.toMatchObject({
            name: 'InvalidStateError',
          });
          expect(mockLockMainSession).toHaveBeenCalledWith(false);
          expect(mockClearWalletSession).toHaveBeenCalledTimes(1);
          expect(storage.globalJotaiStorageReadyHandler.isReady).toBe(false);
        },
      }),
  );

  it.each([
    {
      entries: [[password, '{"isPasswordSet":true}']],
      verifyString: DEFAULT_VERIFY_STRING,
      category: 'password-state-mismatch',
    },
    {
      entries: [[password, { isPasswordSet: 'true' }]],
      category: 'password-state-invalid',
    },
    { entries: [[password, null]], category: 'password-state-invalid' },
    { entries: [[manualLock, null]], category: 'password-state-invalid' },
    {
      entries: [[manualLock, { manualLocking: 'fixture-invalid' }]],
      category: 'password-state-invalid',
    },
    {
      entries: [[password, '{fixture-invalid']],
      category: 'password-state-invalid',
    },
    {
      entries: [[manualLock, '{fixture-invalid']],
      category: 'password-state-invalid',
    },
    { entries: [], verifyString: '', category: 'wallet-password-verification' },
    {
      entries: [],
      verifyString: null,
      category: 'wallet-password-verification',
    },
  ])(
    'rejects inconsistent state as $category ($entries, $verifyString)',
    async ({ entries, verifyString, category }) =>
      desktopStartup({
        entries: entries as [string, unknown][],
        verifyString,
        test: async ({ init, storage }) => {
          const faults =
            await import('@onekeyhq/shared/src/IndexedDBPromised/desktopIndexedDbFaults');
          const reporter = jest.fn();
          faults.setDesktopIndexedDbFaultReporter(reporter);
          await expect(init.jotaiInit()).rejects.toBeInstanceOf(DOMException);
          expect(storage.globalJotaiStorageReadyHandler.isReady).toBe(false);
          expect(faults.getDesktopIndexedDbStartupFault()).toMatchObject({
            category,
          });
          expect(JSON.stringify(reporter.mock.calls)).not.toContain(
            'fixture-invalid',
          );
        },
      }),
  );
});
