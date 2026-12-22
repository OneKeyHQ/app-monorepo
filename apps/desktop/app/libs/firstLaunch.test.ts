import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { app } from 'electron';

import {
  DESKTOP_FIRST_LAUNCH_DIR,
  DESKTOP_FIRST_LAUNCH_FILE,
  evaluateDesktopFirstLaunch,
  initDesktopFirstLaunch,
  isDesktopFirstLaunch,
  resetDesktopFirstLaunchForTest,
} from './firstLaunch';

jest.mock('electron', () => ({
  app: {
    isPackaged: true,
    getPath: jest.fn(() => ''),
  },
}));

describe('Desktop firstLaunch', () => {
  const dirs: string[] = [];

  function createTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onekey-first-launch-'));
    dirs.push(dir);
    return dir;
  }

  function markerPathFor(userDataDir: string): string {
    return path.join(
      userDataDir,
      DESKTOP_FIRST_LAUNCH_DIR,
      DESKTOP_FIRST_LAUNCH_FILE,
    );
  }

  beforeEach(() => {
    resetDesktopFirstLaunchForTest();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('returns true once for a fresh install regardless of unrelated OS/Electron files, then false on subsequent launches', () => {
    const userDataDir = createTempDir();
    fs.writeFileSync(path.join(userDataDir, '.DS_Store'), '');
    fs.mkdirSync(path.join(userDataDir, 'Crashpad'));
    fs.mkdirSync(path.join(userDataDir, 'DawnCache'));

    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(true);
    const markerPath = markerPathFor(userDataDir);
    expect(fs.readFileSync(markerPath, 'utf8')).toBe('1');

    // Subsequent launch (and post-Reset launches, since Reset never deletes the marker)
    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
  });

  it('returns false when OneKey legacy storage exists (upgrade or pre-feature Reset App) and persists the marker', () => {
    for (const marker of ['OneKey.json', 'IndexedDB', 'Local Storage']) {
      const userDataDir = createTempDir();
      fs.writeFileSync(path.join(userDataDir, marker), '');

      expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
      expect(fs.existsSync(markerPathFor(userDataDir))).toBe(true);
    }
  });

  it('returns true when userData directory does not exist yet (fresh OS install / clean reinstall)', () => {
    const parent = createTempDir();
    const userDataDir = path.join(parent, 'brand-new-userdata');

    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(true);
    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
  });

  it('skips unpackaged dev and E2E launches without touching disk', () => {
    const userDataDir = createTempDir();

    expect(evaluateDesktopFirstLaunch({ userDataDir, isPackaged: false })).toBe(
      false,
    );
    expect(evaluateDesktopFirstLaunch({ userDataDir, isE2E: true })).toBe(
      false,
    );
    expect(fs.existsSync(markerPathFor(userDataDir))).toBe(false);
  });

  it('fails closed when atomic marker creation fails', () => {
    const userDataDir = createTempDir();
    jest.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
    });

    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
  });

  it('initializes singleton once from Electron app state', () => {
    const userDataDir = createTempDir();
    expect(isDesktopFirstLaunch()).toBe(false);

    (app.getPath as jest.Mock).mockReturnValue(userDataDir);
    initDesktopFirstLaunch();
    expect(isDesktopFirstLaunch()).toBe(true);

    initDesktopFirstLaunch();
    expect(isDesktopFirstLaunch()).toBe(true);
  });
});
