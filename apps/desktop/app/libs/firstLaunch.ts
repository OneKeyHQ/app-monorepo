import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

// Aligned with native iOS/Android DeviceUtilsFirstLaunch (`1k_first_launch/launched`).
// Unlike mobile's resettable state, Desktop never deletes this marker on Reset App.
export const DESKTOP_FIRST_LAUNCH_DIR = '1k_first_launch';
export const DESKTOP_FIRST_LAUNCH_FILE = 'launched';

// Minimal legacy-install markers created by prior Desktop versions before
// `1k_first_launch/launched` existed. Evaluated only before `./app` loads
// `store.ts` or Chromium initializes profile storage.
const LEGACY_INSTALL_MARKERS = ['OneKey.json', 'IndexedDB'] as const;

export function evaluateDesktopFirstLaunch({
  userDataDir,
  isPackaged = true,
  isE2E = false,
}: {
  userDataDir: string;
  isPackaged?: boolean;
  isE2E?: boolean;
}): boolean {
  try {
    if (!isPackaged || isE2E || !userDataDir) {
      return false;
    }

    const storeDir = path.join(userDataDir, DESKTOP_FIRST_LAUNCH_DIR);
    const launchedPath = path.join(storeDir, DESKTOP_FIRST_LAUNCH_FILE);
    if (fs.existsSync(launchedPath)) {
      return false;
    }

    const isLegacyInstall = LEGACY_INSTALL_MARKERS.some((name) =>
      fs.existsSync(path.join(userDataDir, name)),
    );

    fs.mkdirSync(storeDir, { recursive: true });
    fs.writeFileSync(launchedPath, '1', { flag: 'wx', mode: 0o600 });
    return !isLegacyInstall;
  } catch {
    return false;
  }
}

let initialized = false;
let firstLaunch = false;

export function initDesktopFirstLaunch(): void {
  if (initialized) {
    return;
  }
  initialized = true;
  try {
    const userDataDir = app?.getPath?.('userData') || '';
    firstLaunch = evaluateDesktopFirstLaunch({
      userDataDir,
      isPackaged: Boolean(app?.isPackaged),
      isE2E: process.env.DESKTOP_E2E_MODE === 'true',
    });
  } catch {
    firstLaunch = false;
  }
}

export function isDesktopFirstLaunch(): boolean {
  return firstLaunch;
}

export function clearDesktopFirstLaunchInMemory(): void {
  firstLaunch = false;
}

export function resetDesktopFirstLaunchForTest(): void {
  initialized = false;
  firstLaunch = false;
}
