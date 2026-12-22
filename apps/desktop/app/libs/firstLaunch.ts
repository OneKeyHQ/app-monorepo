import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

// Aligned with native iOS/Android DeviceUtilsFirstLaunch (`1k_first_launch/launched`).
// Unlike mobile's resettable state, Desktop never deletes this marker on Reset App.
export const DESKTOP_FIRST_LAUNCH_DIR = '1k_first_launch';
export const DESKTOP_FIRST_LAUNCH_FILE = 'launched';

// Positive legacy-install markers created by OneKey itself (matching iOS/Android
// host checks for Realm/MMKV/recovery files), evaluated only before `launched` exists.
const LEGACY_INSTALL_MARKERS = [
  'OneKey.json',
  'OneKey-update-state.json',
  'OneKey-runtime-state.json',
  'IndexedDB',
  'Local Storage',
] as const;

function hasLegacyInstallState(userDataDir: string): boolean {
  return LEGACY_INSTALL_MARKERS.some((name) =>
    fs.existsSync(path.join(userDataDir, name)),
  );
}

export function evaluateDesktopFirstLaunch({
  userDataDir,
  isPackaged = true,
  isE2E = false,
}: {
  userDataDir: string;
  isPackaged?: boolean;
  isE2E?: boolean;
}): boolean {
  if (!isPackaged || isE2E || !userDataDir) {
    return false;
  }

  const storeDir = path.join(userDataDir, DESKTOP_FIRST_LAUNCH_DIR);
  const launchedPath = path.join(storeDir, DESKTOP_FIRST_LAUNCH_FILE);
  if (fs.existsSync(launchedPath)) {
    return false;
  }

  const isLegacyInstall = hasLegacyInstallState(userDataDir);
  try {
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
  let userDataDir = '';
  try {
    userDataDir = app?.getPath?.('userData') || '';
  } catch {
    userDataDir = '';
  }
  firstLaunch = evaluateDesktopFirstLaunch({
    userDataDir,
    isPackaged: Boolean(app?.isPackaged),
    isE2E: process.env.DESKTOP_E2E_MODE === 'true',
  });
}

export function isDesktopFirstLaunch(): boolean {
  return firstLaunch;
}

export function resetDesktopFirstLaunchForTest(): void {
  initialized = false;
  firstLaunch = false;
}
