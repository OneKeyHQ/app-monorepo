import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { app } from 'electron';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  DESKTOP_FIRST_LAUNCH_DIR,
  DESKTOP_FIRST_LAUNCH_FILE,
  clearDesktopFirstLaunchInMemory,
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

  it('returns true once when marker does not exist yet, then false on subsequent launches (marker survives resets)', () => {
    const userDataDir = createTempDir();

    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(true);
    expect(fs.readFileSync(markerPathFor(userDataDir), 'utf8')).toBe('1');
    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
  });

  it('returns false for existing installs with OneKey.json or IndexedDB and writes the marker', () => {
    for (const marker of ['OneKey.json', 'IndexedDB']) {
      const userDataDir = createTempDir();
      fs.writeFileSync(path.join(userDataDir, marker), '');

      expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
      expect(fs.existsSync(markerPathFor(userDataDir))).toBe(true);
    }
  });

  it('creates missing userData directories on fresh install / clean reinstall', () => {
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

  it('fails closed without throwing on fs errors or app.getPath errors', () => {
    const userDataDir = createTempDir();
    jest.spyOn(fs, 'existsSync').mockImplementationOnce(() => {
      throw new OneKeyLocalError('EACCES');
    });
    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);

    jest.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
      throw Object.assign(new OneKeyLocalError('EEXIST'), { code: 'EEXIST' });
    });
    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);

    (app.getPath as jest.Mock).mockImplementationOnce(() => {
      throw new OneKeyLocalError('userData unavailable');
    });
    expect(() => initDesktopFirstLaunch()).not.toThrow();
    expect(isDesktopFirstLaunch()).toBe(false);
  });

  it('initializes singleton once from Electron app state', () => {
    const userDataDir = createTempDir();
    expect(isDesktopFirstLaunch()).toBe(false);

    (app.getPath as jest.Mock).mockReturnValue(userDataDir);
    initDesktopFirstLaunch();
    expect(isDesktopFirstLaunch()).toBe(true);

    initDesktopFirstLaunch();
    expect(isDesktopFirstLaunch()).toBe(true);

    // Clearing in-memory state on Reset App prevents same-process reload from re-reporting
    clearDesktopFirstLaunchInMemory();
    expect(isDesktopFirstLaunch()).toBe(false);
  });
});
