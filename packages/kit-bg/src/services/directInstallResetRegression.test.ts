import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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

import {
  DESKTOP_INSTALL_ATTRIBUTION_FILE,
  DesktopInstallAttributionManager,
} from '@onekeyhq/desktop/app/libs/installAttribution';

import {
  APP_RESET_CONTROL_NAME,
  hasInstallAttributionResetSuppression,
  markInstallAttributionSuppressedAfterReset,
  unblockWalletMigrationAfterReset,
  writeAppResetMarker,
} from './appResetState';

const mockReportDirectInstallAttribution = jest.fn(async () => {});

jest.mock('electron', () => ({
  app: {
    isPackaged: true,
    getPath: jest.fn(() => ''),
  },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceApp: {
      hasInstallAttributionResetSuppression: () =>
        hasInstallAttributionResetSuppression(),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    appChannel: 'macosARM',
    isDesktopMac: true,
    isDesktopMacArm64: true,
    isDesktopStore: false,
    isDesktopWin: false,
    isDesktopWinMsStore: false,
    isE2E: false,
    isMas: false,
  },
}));

jest.mock('@onekeyhq/shared/src/analytics', () => ({
  analytics: {
    whenInitialized: jest.fn(async () => {}),
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: {
      install: {
        reportDirectInstallAttribution: (...args: unknown[]) =>
          mockReportDirectInstallAttribution(...(args as [])),
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/travelMode', () => ({
  travelModeManager: {
    isMaskingDataSync: jest.fn(() => false),
    getRuntimeEnvironmentSync: jest.fn(() => ({
      persistence: {
        runSync: ({ operation }: { operation: () => unknown }) => operation(),
      },
    })),
  },
}));

const { reportInstallAttribution } = jest.requireActual<
  typeof import('@onekeyhq/kit/src/components/LastActivityTracker/installAttribution.desktop')
>(
  '@onekeyhq/kit/src/components/LastActivityTracker/installAttribution.desktop',
);

function bindManagerToIpc(manager: DesktopInstallAttributionManager): void {
  globalThis.desktopApiProxy = {
    installAttribution: {
      getPendingAttribution: async () => manager.getPendingAttribution(),
      markAttributionDelivered: async (insertId: string) =>
        manager.markAttributionDelivered(insertId),
      markReset: async () => manager.markReset(),
    },
  } as unknown as typeof globalThis.desktopApiProxy;
}

describe('direct install Desktop Main-process and Reset App integration regression', () => {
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
  const originalDesktopApiProxy = globalThis.desktopApiProxy;
  const dirsToClean: string[] = [];

  function createDir(): string {
    const dir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'onekey-desktop-reset-regression-'),
    );
    dirsToClean.push(dir);
    return dir;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    Object.assign(globalThis, {
      ...idbGlobals,
      indexedDB: new IDBFactory(),
    });
  });

  afterEach(() => {
    globalThis.desktopApiProxy = originalDesktopApiProxy;
    while (dirsToClean.length > 0) {
      fs.rmSync(dirsToClean.pop()!, { recursive: true, force: true });
    }
    for (const key of Object.keys(idbGlobals)) {
      if (savedDescriptors[key]) {
        Object.defineProperty(globalThis, key, savedDescriptors[key]);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  it('suppresses attribution after pre-feature Desktop Reset App via Main userData evidence and historical reset control', async () => {
    const oldOperationId = 'pre-feature-reset-op-12345';
    await writeAppResetMarker(
      { operationId: oldOperationId, preserveBackupRecovery: false },
      true,
    );
    await unblockWalletMigrationAfterReset(oldOperationId);
    await writeAppResetMarker();

    const db = await openDB(APP_RESET_CONTROL_NAME, 1);
    const keys = await db.getAllKeys('control');
    db.close();
    expect(keys).toEqual(['wallet-connect-reset-generation']);
    await expect(hasInstallAttributionResetSuppression()).resolves.toBe(true);

    const userDataDir = createDir();
    // Pre-feature Reset App leaves cleared electron-store and Chromium IndexedDB on disk.
    fs.writeFileSync(path.join(userDataDir, 'OneKey.json'), '{}');
    fs.mkdirSync(path.join(userDataDir, 'IndexedDB'));

    const manager = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => 1_760_000_000_000,
    });
    manager.initializeAtPreBoot();
    bindManagerToIpc(manager);

    await reportInstallAttribution();

    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    const raw = fs.readFileSync(
      path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
      'utf8',
    );
    expect(raw).not.toContain(oldOperationId);
    expect(JSON.parse(raw)).toEqual({
      schemaVersion: 1,
      status: 'skipped',
    });
  });

  it('never transmits a stale pending insertId across restart when Main reset disk write failed, and heals Main via durable IndexedDB suppression', async () => {
    const userDataDir = createDir();
    const markerPath = path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE);

    const boot1 = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => 1_760_000_000_000,
      generateId: () => 'pending-before-failed-reset',
    });
    boot1.initializeAtPreBoot();
    expect(boot1.getPendingAttribution()?.insertId).toBe(
      'direct_install:pending-before-failed-reset',
    );

    // Reset App writes durable boolean suppression in IndexedDB, while Main's
    // disk overwrite fails transiently (leaving the old pending file on disk).
    await markInstallAttributionSuppressedAfterReset();
    const renameSpy = jest.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('transient disk error'), { code: 'EIO' });
    });
    try {
      expect(boot1.markReset()).toBe(false);
    } finally {
      renameSpy.mockRestore();
    }
    expect(boot1.getPendingAttribution()).toBeNull();

    // Next cold boot re-reads the unhealed pending file from disk, but
    // renderer checks verified IndexedDB suppression, blocks transmission, and
    // heals Main's file to skipped.
    const boot2 = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => 1_760_000_005_000,
    });
    boot2.initializeAtPreBoot();
    bindManagerToIpc(boot2);

    await reportInstallAttribution();

    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
    expect(boot2.getPendingAttribution()).toBeNull();
    const healedRaw = fs.readFileSync(markerPath, 'utf8');
    expect(healedRaw).not.toContain('pending-before-failed-reset');
    expect(JSON.parse(healedRaw)).toEqual({
      schemaVersion: 1,
      status: 'skipped',
    });
  });

  it('fails closed when IndexedDB reset control is unavailable instead of transmitting', async () => {
    Reflect.deleteProperty(globalThis, 'indexedDB');
    await expect(hasInstallAttributionResetSuppression()).rejects.toThrow(
      'Reset control storage is unavailable',
    );

    const userDataDir = createDir();
    const manager = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => 1_760_000_000_000,
      generateId: () => 'idb-unavailable-id',
    });
    manager.initializeAtPreBoot();
    bindManagerToIpc(manager);

    await reportInstallAttribution();

    expect(mockReportDirectInstallAttribution).not.toHaveBeenCalled();
  });

  it('reports once for a genuine clean Desktop fresh install and strips identifiers on settlement', async () => {
    const userDataDir = createDir();
    const manager = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => 1_760_000_000_000,
      generateId: () => 'clean-fresh-id',
    });
    manager.initializeAtPreBoot();
    bindManagerToIpc(manager);

    await reportInstallAttribution();

    expect(mockReportDirectInstallAttribution).toHaveBeenCalledTimes(1);
    expect(mockReportDirectInstallAttribution).toHaveBeenCalledWith({
      utmSource: 'official_website',
      utmMedium: 'direct_download',
      attributionSource: 'direct_install_inferred',
      installChannel: 'macosARM',
      $insertId: 'direct_install:clean-fresh-id',
      $timestamp: 1_760_000_000_000,
    });
    const settledRaw = fs.readFileSync(
      path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
      'utf8',
    );
    expect(settledRaw).not.toContain('clean-fresh-id');
    expect(JSON.parse(settledRaw)).toEqual({
      schemaVersion: 1,
      status: 'reported',
    });
  });
});
