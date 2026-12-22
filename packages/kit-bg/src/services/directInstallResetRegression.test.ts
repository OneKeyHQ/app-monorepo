import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  initFirstLaunch,
  isFirstLaunch,
  resetFirstLaunch,
} from '@onekeyfe/react-native-device-utils/first-launch';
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

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  DIRECT_INSTALL_STORAGE_KEY,
  evaluateDesktopDirectFreshInstall,
  reportDirectInstallAttribution,
} from '@onekeyhq/shared/src/modules/InstallAttribution/directInstall';
import appStorage from '@onekeyhq/shared/src/storage/appStorage';

import {
  APP_RESET_CONTROL_NAME,
  hasInstallAttributionResetSuppression,
  markInstallAttributionSuppressedAfterReset,
  unblockWalletMigrationAfterReset,
  writeAppResetMarker,
} from './appResetState';

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

const PRELOAD_HEAD_PATH = path.resolve(
  __dirname,
  '../../../../apps/ext/src/assets/preload-html-head.js',
);
const PRELOAD_HEAD_SOURCE = fs.readFileSync(PRELOAD_HEAD_PATH, 'utf8');

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

function runRealPreloadLegacyProbe(localStorage: Storage): boolean {
  const sandboxWindow: Record<string, unknown> = {
    localStorage,
    performance: { now: () => 0 },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const sandbox = {
    window: sandboxWindow,
    localStorage,
    document: {
      addEventListener: () => {},
      documentElement: { style: {} },
      querySelector: () => null,
    },
    Date,
    parseInt,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(PRELOAD_HEAD_SOURCE, sandbox);
  return Boolean(sandboxWindow.__ONEKEY_LEGACY_INSTALL__);
}

describe('direct install pre-feature Desktop Reset App regression', () => {
  const idbGlobals = {
    indexedDB: new IDBFactory(),
    IDBRequest,
    IDBDatabase,
    IDBObjectStore,
    IDBTransaction,
    IDBIndex,
    IDBCursor,
  };
  const savedDescriptors = Object.getOwnPropertyDescriptors(globalThis);
  const mockAppStorage = new Map<string, string>();
  let localStorageMock: Storage;

  beforeEach(() => {
    jest.clearAllMocks();
    mockAppStorage.clear();
    jest
      .mocked(appStorage.getItem)
      .mockImplementation(async (key) => mockAppStorage.get(key) ?? null);
    jest.mocked(appStorage.setItem).mockImplementation(async (key, value) => {
      mockAppStorage.set(key, value);
    });

    localStorageMock = createMemoryStorage();
    Object.assign(globalThis, {
      ...idbGlobals,
      indexedDB: new IDBFactory(),
      window: {
        localStorage: localStorageMock,
      },
      localStorage: localStorageMock,
    });
    resetFirstLaunch();
  });

  afterEach(() => {
    resetFirstLaunch();
    for (const key of [...Object.keys(idbGlobals), 'window', 'localStorage']) {
      if (savedDescriptors[key]) {
        Object.defineProperty(globalThis, key, savedDescriptors[key]);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  it('suppresses attribution after a pre-feature Desktop Reset App using real preload probe, firstLaunch.web SDK, and fake-indexeddb', async () => {
    // Reproduce exact pre-feature Desktop Reset App state:
    // 1. writeAppResetMarker(marker, true) writes pending, wallet-migration-block,
    //    and wallet-connect-reset-generation (without the new boolean key).
    // 2. unblockWalletMigrationAfterReset clears wallet-migration-block.
    // 3. writeAppResetMarker() clears pending.
    const oldOperationId = 'pre-feature-reset-op-12345';
    await writeAppResetMarker(
      { operationId: oldOperationId, preserveBackupRecovery: false },
      true,
    );
    await unblockWalletMigrationAfterReset(oldOperationId);
    await writeAppResetMarker();

    // Confirm the new boolean does NOT exist and only historical reset evidence remains.
    const db = await openDB(APP_RESET_CONTROL_NAME, 1);
    const keys = await db.getAllKeys('control');
    db.close();
    expect(keys).toEqual(['wallet-connect-reset-generation']);

    // Old reset wiped localStorage, appStorage, and launchTimes.
    localStorageMock.clear();
    const isLegacyInstall = runRealPreloadLegacyProbe(localStorageMock);
    expect(isLegacyInstall).toBe(false);

    initFirstLaunch({
      appVersion: '6.0.0',
      bundleVersion: '100',
      isLegacyInstall,
    });
    // Without historical reset detection, firstLaunch.web sees a first launch.
    expect(isFirstLaunch()).toBe(true);

    const sendReport = jest.fn(async () => {});
    await reportDirectInstallAttribution({
      channel: 'macosARM',
      evaluateFreshInstall: () =>
        evaluateDesktopDirectFreshInstall({
          isFirstLaunchFn: isFirstLaunch,
          getLaunchTimes: async () => 0,
        }),
      hasPostResetSuppression: hasInstallAttributionResetSuppression,
      isMasked: () => false,
      sendReport,
    });

    expect(sendReport).not.toHaveBeenCalled();
    const storedRaw = mockAppStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '';
    expect(storedRaw).not.toContain(oldOperationId);
    expect(JSON.parse(storedRaw)).toEqual({
      schemaVersion: 1,
      status: 'skipped',
      channel: 'macosARM',
    });
  });

  it('keeps reset suppression durable when appStorage fails before writing skipped', async () => {
    await markInstallAttributionSuppressedAfterReset();

    const isLegacyInstall = runRealPreloadLegacyProbe(localStorageMock);
    initFirstLaunch({
      appVersion: '6.0.0',
      bundleVersion: '100',
      isLegacyInstall,
    });
    expect(isFirstLaunch()).toBe(true);

    // Boot #1: writing skipped fails mid-boot.
    jest
      .mocked(appStorage.setItem)
      .mockRejectedValueOnce(new OneKeyLocalError('storage write failed'));
    const sendReport = jest.fn(async () => {});
    await expect(
      reportDirectInstallAttribution({
        channel: 'win',
        evaluateFreshInstall: () =>
          evaluateDesktopDirectFreshInstall({
            isFirstLaunchFn: isFirstLaunch,
            getLaunchTimes: async () => 0,
          }),
        hasPostResetSuppression: hasInstallAttributionResetSuppression,
        isMasked: () => false,
        sendReport,
      }),
    ).rejects.toThrow('storage write failed');
    expect(sendReport).not.toHaveBeenCalled();

    // Suppression flag is still present on Boot #2 and suppresses cleanly.
    await expect(hasInstallAttributionResetSuppression()).resolves.toBe(true);
    await reportDirectInstallAttribution({
      channel: 'win',
      evaluateFreshInstall: () =>
        evaluateDesktopDirectFreshInstall({
          isFirstLaunchFn: isFirstLaunch,
          getLaunchTimes: async () => 0,
        }),
      hasPostResetSuppression: hasInstallAttributionResetSuppression,
      isMasked: () => false,
      sendReport,
    });
    expect(sendReport).not.toHaveBeenCalled();
    expect(
      JSON.parse(mockAppStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'skipped',
      channel: 'win',
    });
  });

  it('fails closed when IndexedDB is unavailable instead of assuming no reset occurred', async () => {
    Reflect.deleteProperty(globalThis, 'indexedDB');
    await expect(hasInstallAttributionResetSuppression()).rejects.toThrow(
      'Reset control storage is unavailable',
    );

    const isLegacyInstall = runRealPreloadLegacyProbe(localStorageMock);
    initFirstLaunch({
      appVersion: '6.0.0',
      bundleVersion: '100',
      isLegacyInstall,
    });
    const sendReport = jest.fn(async () => {});
    await reportDirectInstallAttribution({
      channel: 'macosARM',
      evaluateFreshInstall: () =>
        evaluateDesktopDirectFreshInstall({
          isFirstLaunchFn: isFirstLaunch,
          getLaunchTimes: async () => 0,
        }),
      hasPostResetSuppression: hasInstallAttributionResetSuppression,
      isMasked: () => false,
      sendReport,
    });

    expect(sendReport).not.toHaveBeenCalled();
    expect(mockAppStorage.has(DIRECT_INSTALL_STORAGE_KEY)).toBe(false);
  });

  it('reports once for a genuine clean Desktop fresh install with no reset history', async () => {
    const isLegacyInstall = runRealPreloadLegacyProbe(localStorageMock);
    expect(isLegacyInstall).toBe(false);

    initFirstLaunch({
      appVersion: '6.0.0',
      bundleVersion: '100',
      isLegacyInstall,
    });
    expect(isFirstLaunch()).toBe(true);
    await expect(hasInstallAttributionResetSuppression()).resolves.toBe(false);

    const sendReport = jest.fn(async () => {});
    await reportDirectInstallAttribution({
      channel: 'macosARM',
      evaluateFreshInstall: () =>
        evaluateDesktopDirectFreshInstall({
          isFirstLaunchFn: isFirstLaunch,
          getLaunchTimes: async () => 0,
          now: () => 1_760_000_000_000,
        }),
      hasPostResetSuppression: hasInstallAttributionResetSuppression,
      now: () => 1_760_000_001_000,
      generateId: () => 'clean-fresh-id',
      isMasked: () => false,
      sendReport,
    });

    expect(sendReport).toHaveBeenCalledTimes(1);
    expect(sendReport).toHaveBeenCalledWith({
      utmSource: 'official_website',
      utmMedium: 'direct_download',
      attributionSource: 'direct_install_inferred',
      installChannel: 'macosARM',
      $insertId: 'direct_install:clean-fresh-id',
      $timestamp: 1_760_000_000_000,
    });
    expect(
      JSON.parse(mockAppStorage.get(DIRECT_INSTALL_STORAGE_KEY) ?? '{}'),
    ).toEqual({
      schemaVersion: 1,
      status: 'reported',
      channel: 'macosARM',
    });
  });
});
