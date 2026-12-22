import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

export const DESKTOP_FIRST_LAUNCH_MARKER_FILE = '.onekey-first-launch';

// Benign OS/Electron entries that can exist in a clean userData dir before
// store.ts, logger.ts, or Chromium initializes profile artifacts. Any other
// entry proves an existing installation.
export const PRE_BOOT_BENIGN_USERDATA_ENTRIES = new Set<string>([
  '.DS_Store',
  'desktop.ini',
  'SingletonLock',
  'SingletonCookie',
  'SingletonSocket',
  'lockfile',
  'DevToolsActivePort',
  'Crashpad',
  'GPUPersistentCache',
]);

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

  const markerPath = path.join(userDataDir, DESKTOP_FIRST_LAUNCH_MARKER_FILE);
  if (fs.existsSync(markerPath)) {
    return false;
  }

  let isCleanUserData = true;
  try {
    const entries = fs.readdirSync(userDataDir);
    isCleanUserData = entries.every((entry) =>
      PRE_BOOT_BENIGN_USERDATA_ENTRIES.has(entry),
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      return false;
    }
  }

  // Persist a non-identifying empty marker atomically (never cleared by Reset
  // App) so subsequent launches and post-reset boots always return false.
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(markerPath, '', { flag: 'wx', mode: 0o600 });
    return isCleanUserData;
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
