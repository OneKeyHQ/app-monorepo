import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import {
  MAX_DIRECT_INSTALL_AGE_MS,
  MAX_DIRECT_INSTALL_CLOCK_SKEW_MS,
  VALID_DESKTOP_DIRECT_CHANNELS,
  createPendingDirectInstallRecord,
  isWithinDirectInstallWindow,
  parseDirectInstallRecord,
} from '@onekeyhq/shared/src/modules/InstallAttribution/directInstallState';
import type {
  IDesktopDirectInstallChannel,
  IDirectInstallAttributionRecord,
} from '@onekeyhq/shared/src/modules/InstallAttribution/directInstallState';

export const DESKTOP_INSTALL_ATTRIBUTION_FILE = 'install-attribution-v1.json';
export const DESKTOP_MAX_INSTALL_AGE_MS = MAX_DIRECT_INSTALL_AGE_MS;
export const DESKTOP_MAX_CLOCK_SKEW_MS = MAX_DIRECT_INSTALL_CLOCK_SKEW_MS;

export type { IDesktopDirectInstallChannel };

export type IDesktopPendingInstallAttribution = {
  channel: IDesktopDirectInstallChannel;
  installedAt: number;
  insertId: string;
};

export type IDesktopInstallAttributionRecord =
  IDirectInstallAttributionRecord<IDesktopDirectInstallChannel>;

// Benign OS/Electron entries that can exist in a clean userData dir before
// store.ts, logger.ts, or Chromium initializes profile artifacts. Any other
// entry proves an existing installation and settles as skipped.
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

type IDesktopProcessInfo = {
  platform?: NodeJS.Platform;
  arch?: string;
  mas?: boolean;
  windowsStore?: boolean;
  deskChannel?: string;
  desktopE2eMode?: string;
};

export function resolveDesktopDirectChannel(
  proc: IDesktopProcessInfo = {
    platform: process.platform,
    arch: process.arch,
    mas: Boolean((process as { mas?: boolean }).mas),
    windowsStore: Boolean((process as { windowsStore?: boolean }).windowsStore),
    // Use literal `process.env.*` accesses so esbuild `define` substitutes
    // build-time values (e.g. `process.env.DESK_CHANNEL` on MS Store builds).
    deskChannel: process.env.DESK_CHANNEL,
    desktopE2eMode: process.env.DESKTOP_E2E_MODE,
  },
): IDesktopDirectInstallChannel | undefined {
  if (proc.desktopE2eMode === 'true') {
    return undefined;
  }
  if (proc.platform === 'win32') {
    return proc.windowsStore || proc.deskChannel === 'ms-store'
      ? undefined
      : 'win';
  }
  if (proc.platform === 'darwin') {
    if (proc.mas) {
      return undefined;
    }
    return proc.arch === 'arm64' ? 'macosARM' : 'macosX86';
  }
  return undefined;
}

function writeAndSyncFile(filePath: string, payload: string): void {
  const fd = fs.openSync(filePath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function writeRecordFile(
  filePath: string,
  record: IDesktopInstallAttributionRecord,
  exclusive: boolean,
): 'written' | 'exists' {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = `${JSON.stringify(record)}\n`;
  if (exclusive) {
    try {
      writeAndSyncFile(filePath, payload);
      return 'written';
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') {
        return 'exists';
      }
      fs.rmSync(filePath, { force: true });
      throw error;
    }
  }
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    writeAndSyncFile(tempPath, payload);
    fs.renameSync(tempPath, filePath);
    return 'written';
  } catch (error) {
    fs.rmSync(tempPath, { force: true });
    throw error;
  }
}

export type IDesktopInstallAttributionManagerOptions = {
  userDataDir: string;
  channel: IDesktopDirectInstallChannel | undefined;
  isPackaged?: boolean;
  now?: () => number;
  generateId?: () => string;
};

type IManagerState =
  | 'uninitialized'
  | 'disabled'
  | 'failed_closed'
  | IDesktopInstallAttributionRecord;

export class DesktopInstallAttributionManager {
  private readonly userDataDir: string;

  private readonly filePath: string;

  private readonly channel: IDesktopDirectInstallChannel | undefined;

  private readonly isPackaged: boolean;

  private readonly now: () => number;

  private readonly generateId: () => string;

  private state: IManagerState = 'uninitialized';

  constructor(options: IDesktopInstallAttributionManagerOptions) {
    this.userDataDir = options.userDataDir;
    this.filePath = path.join(
      options.userDataDir,
      DESKTOP_INSTALL_ATTRIBUTION_FILE,
    );
    this.channel = options.channel;
    this.isPackaged = options.isPackaged ?? true;
    this.now = options.now ?? Date.now;
    this.generateId = options.generateId ?? (() => crypto.randomUUID());
  }

  private persistRecord(record: IDesktopInstallAttributionRecord): boolean {
    try {
      writeRecordFile(this.filePath, record, false);
      this.state = record;
      return true;
    } catch {
      this.state = 'failed_closed';
      return false;
    }
  }

  private adoptExistingRecord(): void {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch {
      this.state = 'failed_closed';
      return;
    }
    const parsed = parseDirectInstallRecord(raw, {
      allowedChannels: VALID_DESKTOP_DIRECT_CHANNELS,
    });
    if (parsed === 'invalid') {
      // Fail closed on corrupted, incomplete, or future-schema records.
      this.state = 'failed_closed';
      return;
    }
    if (
      parsed.status === 'pending' &&
      !isWithinDirectInstallWindow(parsed.installedAt, this.now())
    ) {
      this.persistRecord({ schemaVersion: 1, status: 'skipped' });
      return;
    }
    this.state = parsed;
  }

  private detectExistingUserData(): 'clean' | 'existing' | 'uncertain' {
    let entries: string[];
    try {
      entries = fs.readdirSync(this.userDataDir);
    } catch (error) {
      return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
        ? 'clean'
        : 'uncertain';
    }
    const tempPrefix = `${DESKTOP_INSTALL_ATTRIBUTION_FILE}.`;
    for (const entry of entries) {
      const ignored =
        entry === DESKTOP_INSTALL_ATTRIBUTION_FILE ||
        entry.startsWith(tempPrefix);
      if (!ignored && !PRE_BOOT_BENIGN_USERDATA_ENTRIES.has(entry)) {
        return 'existing';
      }
    }
    return 'clean';
  }

  /**
   * Runs synchronously during early Main bootstrap before store.ts, logger.ts,
   * or Chromium creates or modifies userData artifacts.
   */
  public initializeAtPreBoot(): void {
    if (this.state !== 'uninitialized') {
      return;
    }
    if (!this.isPackaged || !this.channel || !this.userDataDir) {
      this.state = 'disabled';
      return;
    }
    if (fs.existsSync(this.filePath)) {
      this.adoptExistingRecord();
      return;
    }

    const migrationEvidence = this.detectExistingUserData();
    if (migrationEvidence === 'uncertain') {
      this.state = 'failed_closed';
      return;
    }

    const installedAt = this.now();
    const initialRecord: IDesktopInstallAttributionRecord =
      migrationEvidence === 'existing'
        ? { schemaVersion: 1, status: 'skipped' }
        : createPendingDirectInstallRecord({
            channel: this.channel,
            installedAt,
            id: this.generateId(),
          });

    if (
      initialRecord.status === 'pending' &&
      !isWithinDirectInstallWindow(installedAt, installedAt)
    ) {
      this.state = 'failed_closed';
      return;
    }

    try {
      const outcome = writeRecordFile(this.filePath, initialRecord, true);
      if (outcome === 'written') {
        this.state = initialRecord;
      } else {
        this.adoptExistingRecord();
      }
    } catch {
      this.state = 'failed_closed';
    }
  }

  public getPendingAttribution(): IDesktopPendingInstallAttribution | null {
    if (typeof this.state === 'string' || this.state.status !== 'pending') {
      return null;
    }
    if (!isWithinDirectInstallWindow(this.state.installedAt, this.now())) {
      this.persistRecord({ schemaVersion: 1, status: 'skipped' });
      return null;
    }
    return {
      channel: this.state.channel,
      installedAt: this.state.installedAt,
      insertId: this.state.insertId,
    };
  }

  public markAttributionDelivered(insertId: string): boolean {
    if (typeof this.state === 'string' || !insertId || insertId.length > 128) {
      return false;
    }
    if (this.state.status === 'reported') {
      return true;
    }
    if (this.state.status !== 'pending' || this.state.insertId !== insertId) {
      return false;
    }
    return this.persistRecord({ schemaVersion: 1, status: 'reported' });
  }

  /**
   * Immediately clears in-memory pending state before I/O so no prior insertId
   * can be retained or sent, persists non-identifying `skipped` without
   * throwing (preserving wallet reset semantics), and relies on verified reset
   * suppression in renderer storage if disk persistence fails across restart.
   */
  public markReset(): boolean {
    if (
      this.state === 'disabled' ||
      !this.isPackaged ||
      !this.channel ||
      !this.userDataDir
    ) {
      this.state = 'disabled';
      return false;
    }
    this.state = 'failed_closed';
    return this.persistRecord({ schemaVersion: 1, status: 'skipped' });
  }
}

let singleton: DesktopInstallAttributionManager | undefined;

function getRuntimeManagerOptions(): IDesktopInstallAttributionManagerOptions {
  let userDataDir = '';
  try {
    userDataDir = app?.getPath?.('userData') || '';
  } catch {
    userDataDir = '';
  }
  return {
    userDataDir,
    channel: resolveDesktopDirectChannel(),
    isPackaged: Boolean(app?.isPackaged),
  };
}

export function initDesktopInstallAttribution(): void {
  if (singleton) {
    return;
  }
  singleton = new DesktopInstallAttributionManager(getRuntimeManagerOptions());
  singleton.initializeAtPreBoot();
}

export function getDesktopPendingInstallAttribution(): IDesktopPendingInstallAttribution | null {
  return singleton?.getPendingAttribution() ?? null;
}

export function markDesktopInstallAttributionDelivered(
  insertId: string,
): boolean {
  return singleton?.markAttributionDelivered(insertId) ?? false;
}

export function markDesktopInstallAttributionReset(): boolean {
  if (!singleton) {
    const options = getRuntimeManagerOptions();
    if (!options.isPackaged || !options.channel || !options.userDataDir) {
      return false;
    }
    singleton = new DesktopInstallAttributionManager(options);
  }
  return singleton.markReset();
}

export function resetDesktopInstallAttributionSingletonForTest(): void {
  singleton = undefined;
}
