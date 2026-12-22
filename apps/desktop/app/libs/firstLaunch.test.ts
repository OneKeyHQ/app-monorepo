import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { app } from 'electron';

import {
  DESKTOP_FIRST_LAUNCH_MARKER_FILE,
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

  beforeEach(() => {
    resetDesktopFirstLaunchForTest();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it('returns true once for a clean userData dir and false on subsequent launches (marker survives resets)', () => {
    const userDataDir = createTempDir();
    fs.writeFileSync(path.join(userDataDir, '.DS_Store'), '');
    fs.mkdirSync(path.join(userDataDir, 'Crashpad'));

    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(true);
    const markerPath = path.join(userDataDir, DESKTOP_FIRST_LAUNCH_MARKER_FILE);
    expect(fs.existsSync(markerPath)).toBe(true);
    expect(fs.readFileSync(markerPath, 'utf8')).toBe('');

    // Subsequent launch (or restart after Reset App, which never removes the marker)
    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
  });

  it('returns false for existing installations or pre-feature Reset App userData and writes the marker', () => {
    const userDataDir = createTempDir();
    fs.writeFileSync(path.join(userDataDir, 'OneKey.json'), '{}');

    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);
    expect(
      fs.existsSync(path.join(userDataDir, DESKTOP_FIRST_LAUNCH_MARKER_FILE)),
    ).toBe(true);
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
    expect(
      fs.existsSync(path.join(userDataDir, DESKTOP_FIRST_LAUNCH_MARKER_FILE)),
    ).toBe(false);
  });

  it('fails closed on unreadable userData or write errors', () => {
    const userDataDir = createTempDir();
    jest.spyOn(fs, 'readdirSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    });
    expect(evaluateDesktopFirstLaunch({ userDataDir })).toBe(false);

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

    // Calling init again is a no-op within the same process
    initDesktopFirstLaunch();
    expect(isDesktopFirstLaunch()).toBe(true);
  });
});
