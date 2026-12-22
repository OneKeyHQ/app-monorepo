import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { app } from 'electron';

import {
  DESKTOP_INSTALL_ATTRIBUTION_FILE,
  DESKTOP_MAX_CLOCK_SKEW_MS,
  DESKTOP_MAX_INSTALL_AGE_MS,
  DesktopInstallAttributionManager,
  getDesktopPendingInstallAttribution,
  initDesktopInstallAttribution,
  markDesktopInstallAttributionReset,
  resetDesktopInstallAttributionSingletonForTest,
  resolveDesktopDirectChannel,
} from './installAttribution';

jest.mock('electron', () => ({
  app: {
    isPackaged: true,
    getPath: jest.fn(() => ''),
  },
}));

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-desktop-install-attr-'));
}

describe('resolveDesktopDirectChannel', () => {
  it('resolves non-store Windows and macOS channels', () => {
    expect(
      resolveDesktopDirectChannel({
        platform: 'win32',
        arch: 'x64',
        env: {},
      }),
    ).toBe('win');
    expect(
      resolveDesktopDirectChannel({
        platform: 'darwin',
        arch: 'arm64',
        mas: false,
        env: {},
      }),
    ).toBe('macosARM');
    expect(
      resolveDesktopDirectChannel({
        platform: 'darwin',
        arch: 'x64',
        mas: false,
        env: {},
      }),
    ).toBe('macosX86');
  });

  it('excludes MAS, MS Store, Linux, and E2E', () => {
    expect(
      resolveDesktopDirectChannel({
        platform: 'darwin',
        arch: 'arm64',
        mas: true,
        env: {},
      }),
    ).toBeUndefined();
    expect(
      resolveDesktopDirectChannel({
        platform: 'win32',
        arch: 'x64',
        windowsStore: true,
        env: {},
      }),
    ).toBeUndefined();
    expect(
      resolveDesktopDirectChannel({
        platform: 'win32',
        arch: 'x64',
        env: { DESK_CHANNEL: 'ms-store' },
      }),
    ).toBeUndefined();
    expect(
      resolveDesktopDirectChannel({
        platform: 'linux',
        arch: 'x64',
        env: {},
      }),
    ).toBeUndefined();
    expect(
      resolveDesktopDirectChannel({
        platform: 'darwin',
        arch: 'arm64',
        env: { DESKTOP_E2E_MODE: 'true' },
      }),
    ).toBeUndefined();
  });
});

describe('DesktopInstallAttributionManager', () => {
  const dirsToClean: string[] = [];

  function createDir(): string {
    const dir = makeTempDir();
    dirsToClean.push(dir);
    return dir;
  }

  afterEach(() => {
    resetDesktopInstallAttributionSingletonForTest();
    while (dirsToClean.length > 0) {
      const dir = dirsToClean.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('creates durable pending state for clean userData, keeps stable insertId across restarts, and strips identifiers on settlement', () => {
    const userDataDir = createDir();
    // Benign OS/Electron pre-boot entries must not misclassify a clean install.
    fs.writeFileSync(path.join(userDataDir, '.DS_Store'), '');
    fs.writeFileSync(path.join(userDataDir, 'DevToolsActivePort'), '9222');

    const installedAt = 1_760_000_000_000;
    const manager1 = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => installedAt,
      generateId: () => 'fresh-uuid-1',
    });
    manager1.initializeAtPreBoot();

    expect(manager1.getPendingAttribution()).toEqual({
      channel: 'macosARM',
      installedAt,
      insertId: 'direct_install:fresh-uuid-1',
    });

    // Simulate Chromium/store files appearing after Launch #1, then process restart.
    fs.writeFileSync(path.join(userDataDir, 'OneKey.json'), '{}');
    fs.mkdirSync(path.join(userDataDir, 'Local Storage'));

    const manager2 = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => installedAt + 60_000,
      generateId: () => 'unused-uuid-2',
    });
    manager2.initializeAtPreBoot();

    // Stable retry insertId and installedAt preserved across restarts.
    expect(manager2.getPendingAttribution()).toEqual({
      channel: 'macosARM',
      installedAt,
      insertId: 'direct_install:fresh-uuid-1',
    });

    // Wrong insertId does not settle delivery.
    expect(manager2.markAttributionDelivered('direct_install:wrong')).toBe(
      false,
    );
    expect(manager2.getPendingAttribution()?.insertId).toBe(
      'direct_install:fresh-uuid-1',
    );

    // Matching insertId settles atomically and removes insertId/installedAt.
    expect(
      manager2.markAttributionDelivered('direct_install:fresh-uuid-1'),
    ).toBe(true);
    expect(manager2.getPendingAttribution()).toBeNull();

    const persistedRaw = fs.readFileSync(
      path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
      'utf8',
    );
    expect(persistedRaw).not.toContain('fresh-uuid-1');
    expect(persistedRaw).not.toContain(String(installedAt));
    expect(JSON.parse(persistedRaw)).toEqual({
      schemaVersion: 1,
      status: 'reported',
    });

    // Subsequent restart stays silent.
    const manager3 = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => installedAt + 120_000,
    });
    manager3.initializeAtPreBoot();
    expect(manager3.getPendingAttribution()).toBeNull();
  });

  it.each([
    ['OneKey.json (electron-store, even cleared)', 'OneKey.json', 'file'],
    ['OneKey-runtime-state.json', 'OneKey-runtime-state.json', 'file'],
    ['mmkv-onekey-app-setting.json', 'mmkv-onekey-app-setting.json', 'file'],
    ['IndexedDB (e.g. post pre-feature Reset App)', 'IndexedDB', 'dir'],
    ['WebStorage (Storage Buckets)', 'WebStorage', 'dir'],
    ['Local Storage', 'Local Storage', 'dir'],
    ['onekey-bundle (older Desktop OTA)', 'onekey-bundle', 'dir'],
    ['Preferences (Chromium profile)', 'Preferences', 'file'],
    ['Local State (Chromium profile)', 'Local State', 'file'],
    ['Cookies', 'Cookies', 'file'],
  ])(
    'classifies pre-existing userData artifact (%s) as existing install and settles skipped',
    (_label, entryName, kind) => {
      const userDataDir = createDir();
      const target = path.join(userDataDir, entryName);
      if (kind === 'dir') {
        fs.mkdirSync(target, { recursive: true });
      } else {
        fs.writeFileSync(target, '{}');
      }

      const manager = new DesktopInstallAttributionManager({
        userDataDir,
        channel: 'win',
        now: () => 1_760_000_000_000,
      });
      manager.initializeAtPreBoot();

      expect(manager.getPendingAttribution()).toBeNull();
      const persisted = JSON.parse(
        fs.readFileSync(
          path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
          'utf8',
        ),
      ) as Record<string, unknown>;
      expect(persisted).toEqual({
        schemaVersion: 1,
        status: 'skipped',
      });
    },
  );

  it('clears pending insertId on markReset and persists only non-identifying skipped state across restarts', () => {
    const userDataDir = createDir();
    const manager1 = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosX86',
      now: () => 1_760_000_000_000,
      generateId: () => 'pending-before-reset',
    });
    manager1.initializeAtPreBoot();
    expect(manager1.getPendingAttribution()?.insertId).toBe(
      'direct_install:pending-before-reset',
    );

    manager1.markReset();
    expect(manager1.getPendingAttribution()).toBeNull();

    const rawAfterReset = fs.readFileSync(
      path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
      'utf8',
    );
    expect(rawAfterReset).not.toContain('pending-before-reset');
    expect(JSON.parse(rawAfterReset)).toEqual({
      schemaVersion: 1,
      status: 'skipped',
    });

    // Even if renderer cleared everything else, Main state stays skipped.
    const manager2 = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosX86',
      now: () => 1_760_000_005_000,
    });
    manager2.initializeAtPreBoot();
    expect(manager2.getPendingAttribution()).toBeNull();
  });

  it('fails closed on unreadable userData, corrupted or future-schema marker, expiry, and uninitialized singleton', () => {
    // Uninitialized singleton never lazily marks fresh.
    expect(getDesktopPendingInstallAttribution()).toBeNull();

    // Unreadable userData path (file instead of directory -> ENOTDIR) fails closed.
    const tmpBase = createDir();
    const notADir = path.join(tmpBase, 'not-a-dir');
    fs.writeFileSync(notADir, 'x');
    const uncertainManager = new DesktopInstallAttributionManager({
      userDataDir: notADir,
      channel: 'macosARM',
    });
    uncertainManager.initializeAtPreBoot();
    expect(uncertainManager.getPendingAttribution()).toBeNull();

    // Future schema marker fails closed without overwriting.
    const futureDir = createDir();
    const futureMarkerPath = path.join(
      futureDir,
      DESKTOP_INSTALL_ATTRIBUTION_FILE,
    );
    const futurePayload = JSON.stringify({
      schemaVersion: 2,
      status: 'pending',
    });
    fs.writeFileSync(futureMarkerPath, futurePayload);
    const futureManager = new DesktopInstallAttributionManager({
      userDataDir: futureDir,
      channel: 'macosARM',
    });
    futureManager.initializeAtPreBoot();
    expect(futureManager.getPendingAttribution()).toBeNull();
    expect(fs.readFileSync(futureMarkerPath, 'utf8')).toBe(futurePayload);

    // Expired pending (>7d) and future-skewed pending (>1h) settle to skipped.
    const expiredDir = createDir();
    fs.writeFileSync(
      path.join(expiredDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
      JSON.stringify({
        schemaVersion: 1,
        status: 'pending',
        channel: 'win',
        installedAt: 1_760_000_000_000 - DESKTOP_MAX_INSTALL_AGE_MS - 1000,
        insertId: 'direct_install:old',
      }),
    );
    const expiredManager = new DesktopInstallAttributionManager({
      userDataDir: expiredDir,
      channel: 'win',
      now: () => 1_760_000_000_000,
    });
    expiredManager.initializeAtPreBoot();
    expect(expiredManager.getPendingAttribution()).toBeNull();
    expect(
      JSON.parse(
        fs.readFileSync(
          path.join(expiredDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
          'utf8',
        ),
      ),
    ).toEqual({ schemaVersion: 1, status: 'skipped' });

    const skewedDir = createDir();
    fs.writeFileSync(
      path.join(skewedDir, DESKTOP_INSTALL_ATTRIBUTION_FILE),
      JSON.stringify({
        schemaVersion: 1,
        status: 'pending',
        channel: 'win',
        installedAt: 1_760_000_000_000 + DESKTOP_MAX_CLOCK_SKEW_MS + 1000,
        insertId: 'direct_install:future',
      }),
    );
    const skewedManager = new DesktopInstallAttributionManager({
      userDataDir: skewedDir,
      channel: 'win',
      now: () => 1_760_000_000_000,
    });
    skewedManager.initializeAtPreBoot();
    expect(skewedManager.getPendingAttribution()).toBeNull();
  });

  it('does not read or write userData in unpackaged dev launches', () => {
    const userDataDir = createDir();
    const markerPath = path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE);

    const devManager = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      isPackaged: false,
      now: () => 1_760_000_000_000,
    });
    devManager.initializeAtPreBoot();
    expect(devManager.getPendingAttribution()).toBeNull();
    expect(devManager.markReset()).toBe(false);
    expect(fs.existsSync(markerPath)).toBe(false);
    expect(fs.readdirSync(userDataDir)).toEqual([]);

    // Singleton entrypoints also respect app.isPackaged === false.
    const mockedApp = app as unknown as {
      isPackaged: boolean;
      getPath: jest.Mock;
    };
    const prevPackaged = mockedApp.isPackaged;
    mockedApp.isPackaged = false;
    mockedApp.getPath.mockReturnValue(userDataDir);
    try {
      initDesktopInstallAttribution();
      expect(getDesktopPendingInstallAttribution()).toBeNull();
      expect(markDesktopInstallAttributionReset()).toBe(false);
      expect(fs.existsSync(markerPath)).toBe(false);
    } finally {
      mockedApp.isPackaged = prevPackaged;
      mockedApp.getPath.mockReturnValue('');
    }
  });

  it('atomically claims initial state across two racing cold processes without overwriting insertId', () => {
    const userDataDir = createDir();
    const markerPath = path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE);

    // Sibling temp file from another cold process must not be misclassified as existing userData.
    fs.writeFileSync(
      path.join(
        userDataDir,
        `${DESKTOP_INSTALL_ATTRIBUTION_FILE}.9999.abc123.tmp`,
      ),
      '{"schemaVersion":1,"status":"pending"}\n',
    );

    const installedAtWinner = 1_760_000_000_100;
    const installedAtLoser = 1_760_000_000_200;

    const managerWinner = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => installedAtWinner,
      generateId: () => 'winner-uuid',
    });
    const managerLoser = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => installedAtLoser,
      generateId: () => 'loser-uuid',
    });

    // Simulate exact pre-single-instance-lock race: managerLoser completes its
    // directory scan while userData is still clean, and right before it links
    // its temp file into place, managerWinner finishes its atomic claim first.
    const realLinkSync = fs.linkSync.bind(fs);
    let racedOnce = false;
    const linkSpy = jest
      .spyOn(fs, 'linkSync')
      .mockImplementation((existingPath, newPath) => {
        if (!racedOnce && String(newPath) === markerPath) {
          racedOnce = true;
          managerWinner.initializeAtPreBoot();
        }
        return realLinkSync(existingPath, newPath);
      });

    try {
      managerLoser.initializeAtPreBoot();
    } finally {
      linkSpy.mockRestore();
    }

    // Both processes MUST observe the exact same single winning insertId and timestamp.
    expect(managerWinner.getPendingAttribution()).toEqual({
      channel: 'macosARM',
      installedAt: installedAtWinner,
      insertId: 'direct_install:winner-uuid',
    });
    expect(managerLoser.getPendingAttribution()).toEqual({
      channel: 'macosARM',
      installedAt: installedAtWinner,
      insertId: 'direct_install:winner-uuid',
    });

    const persisted = JSON.parse(fs.readFileSync(markerPath, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(persisted.insertId).toBe('direct_install:winner-uuid');
    expect(persisted.installedAt).toBe(installedAtWinner);

    // No leftover temp file from managerLoser.
    const leftoverTempFiles = fs
      .readdirSync(userDataDir)
      .filter(
        (entry) => entry.includes(`.${process.pid}.`) && entry.endsWith('.tmp'),
      );
    expect(leftoverTempFiles).toEqual([]);
  });

  it('falls back to O_CREAT|O_EXCL when hard links are unsupported and still adopts winning record on EEXIST', () => {
    const userDataDir = createDir();
    const enotsupError = Object.assign(new Error('not supported'), {
      code: 'ENOTSUP',
    });
    const linkSpy = jest.spyOn(fs, 'linkSync').mockImplementation(() => {
      throw enotsupError;
    });

    try {
      const m1 = new DesktopInstallAttributionManager({
        userDataDir,
        channel: 'win',
        now: () => 1_760_000_000_000,
        generateId: () => 'wx-winner',
      });
      m1.initializeAtPreBoot();
      expect(m1.getPendingAttribution()?.insertId).toBe(
        'direct_install:wx-winner',
      );

      // A racing second manager that somehow missed initial read still hits EEXIST on openSync('wx').
      const m2 = new DesktopInstallAttributionManager({
        userDataDir,
        channel: 'win',
        now: () => 1_760_000_001_000,
        generateId: () => 'wx-loser',
      });
      const realReadFileSync = fs.readFileSync.bind(fs);
      let fakedInitialMiss = false;
      const readSpy = jest
        .spyOn(fs, 'readFileSync')
        .mockImplementation((filePath, options) => {
          if (
            !fakedInitialMiss &&
            String(filePath).endsWith(DESKTOP_INSTALL_ATTRIBUTION_FILE)
          ) {
            fakedInitialMiss = true;
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
          }
          return realReadFileSync(filePath, options as BufferEncoding);
        });
      try {
        m2.initializeAtPreBoot();
      } finally {
        readSpy.mockRestore();
      }

      expect(m2.getPendingAttribution()?.insertId).toBe(
        'direct_install:wx-winner',
      );
    } finally {
      linkSpy.mockRestore();
    }
  });

  it('falls back to in-place overwrite when atomic rename fails during markReset and strips pending insertId', () => {
    const userDataDir = createDir();
    const markerPath = path.join(userDataDir, DESKTOP_INSTALL_ATTRIBUTION_FILE);
    const manager = new DesktopInstallAttributionManager({
      userDataDir,
      channel: 'macosARM',
      now: () => 1_760_000_000_000,
      generateId: () => 'pending-before-rename-fail',
    });
    manager.initializeAtPreBoot();
    expect(manager.getPendingAttribution()?.insertId).toBe(
      'direct_install:pending-before-rename-fail',
    );

    const renameSpy = jest.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('rename blocked'), { code: 'EACCES' });
    });
    try {
      expect(manager.markReset()).toBe(true);
    } finally {
      renameSpy.mockRestore();
    }

    expect(manager.getPendingAttribution()).toBeNull();
    const raw = fs.readFileSync(markerPath, 'utf8');
    expect(raw).not.toContain('pending-before-rename-fail');
    expect(JSON.parse(raw)).toEqual({
      schemaVersion: 1,
      status: 'skipped',
    });
  });

  it('unlinks stale pending marker when writes fail alongside existing userData, and fails closed without throwing if all disk ops fail', () => {
    // Case 1: Existing userData present + both renameSync and in-place open fail -> unlinks stale pending file.
    const existingDir = createDir();
    const existingMarkerPath = path.join(
      existingDir,
      DESKTOP_INSTALL_ATTRIBUTION_FILE,
    );
    const m1 = new DesktopInstallAttributionManager({
      userDataDir: existingDir,
      channel: 'win',
      now: () => 1_760_000_000_000,
      generateId: () => 'stale-pending-id',
    });
    m1.initializeAtPreBoot();
    // Normal app runtime files exist by the time Reset App runs.
    fs.writeFileSync(path.join(existingDir, 'OneKey.json'), '{}');

    const realOpenSync = fs.openSync.bind(fs);
    const renameSpy = jest.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    });
    const openSpy = jest
      .spyOn(fs, 'openSync')
      .mockImplementation((filePath, flags, mode) => {
        if (String(filePath) === existingMarkerPath) {
          throw Object.assign(new Error('write denied'), { code: 'EACCES' });
        }
        return realOpenSync(filePath, flags, mode);
      });
    try {
      expect(m1.markReset()).toBe(true);
    } finally {
      renameSpy.mockRestore();
      openSpy.mockRestore();
    }

    expect(m1.getPendingAttribution()).toBeNull();
    expect(fs.existsSync(existingMarkerPath)).toBe(false);

    // Next boot sees OneKey.json -> settles as skipped without ever seeing stale-pending-id.
    const m1NextBoot = new DesktopInstallAttributionManager({
      userDataDir: existingDir,
      channel: 'win',
      now: () => 1_760_000_005_000,
    });
    m1NextBoot.initializeAtPreBoot();
    expect(m1NextBoot.getPendingAttribution()).toBeNull();
    expect(JSON.parse(fs.readFileSync(existingMarkerPath, 'utf8'))).toEqual({
      schemaVersion: 1,
      status: 'skipped',
    });

    // Case 2: Total I/O failure on clean dir -> never throws, immediately clears in-memory pending state.
    const cleanDir = createDir();
    const cleanMarkerPath = path.join(
      cleanDir,
      DESKTOP_INSTALL_ATTRIBUTION_FILE,
    );
    const m2 = new DesktopInstallAttributionManager({
      userDataDir: cleanDir,
      channel: 'macosARM',
      now: () => 1_760_000_000_000,
      generateId: () => 'never-retransmit-in-memory',
    });
    m2.initializeAtPreBoot();
    expect(m2.getPendingAttribution()?.insertId).toBe(
      'direct_install:never-retransmit-in-memory',
    );

    const renameSpy2 = jest.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('rofs'), { code: 'EROFS' });
    });
    const openSpy2 = jest.spyOn(fs, 'openSync').mockImplementation(() => {
      throw Object.assign(new Error('rofs'), { code: 'EROFS' });
    });
    try {
      expect(m2.markReset()).toBe(false);
    } finally {
      renameSpy2.mockRestore();
      openSpy2.mockRestore();
    }

    // Current process MUST NOT retain or return the old pending insertId.
    expect(m2.getPendingAttribution()).toBeNull();
    // Did not unlink on clean userData (avoids turning failed reset into a brand-new install).
    expect(fs.existsSync(cleanMarkerPath)).toBe(true);
  });
});
