import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

export const DESKTOP_INSTALL_ATTRIBUTION_FILE = 'install-attribution-v1.json';
export const DESKTOP_MAX_INSTALL_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const DESKTOP_MAX_CLOCK_SKEW_MS = 60 * 60 * 1000;

export type IDesktopDirectInstallChannel = 'win' | 'macosARM' | 'macosX86';

export type IDesktopPendingInstallAttribution = {
  channel: IDesktopDirectInstallChannel;
  installedAt: number;
  insertId: string;
};

type IDesktopInstallAttributionPendingRecord = {
  schemaVersion: 1;
  status: 'pending';
  channel: IDesktopDirectInstallChannel;
  installedAt: number;
  insertId: string;
};

type IDesktopInstallAttributionSettledRecord = {
  schemaVersion: 1;
  status: 'reported' | 'skipped';
};

export type IDesktopInstallAttributionRecord =
  | IDesktopInstallAttributionPendingRecord
  | IDesktopInstallAttributionSettledRecord;

// Strict allowlist of benign OS / Electron pre-boot entries that can exist in
// a genuinely empty userData directory before OneKey's store.ts, logger.ts,
// or Chromium profile initializes. Any other file or directory (such as
// OneKey.json, OneKey-runtime-state.json, mmkv-*.json, IndexedDB, WebStorage,
// Local Storage, Preferences, Local State, Cookies, onekey-bundle, logs,
// sentry, etc.) proves an existing installation and settles as skipped.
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

const VALID_DESKTOP_CHANNELS = new Set<IDesktopDirectInstallChannel>([
  'win',
  'macosARM',
  'macosX86',
]);

type IDesktopProcessInfo = {
  platform?: NodeJS.Platform;
  arch?: string;
  mas?: boolean;
  windowsStore?: boolean;
  env?: Record<string, string | undefined>;
};

function isValidDesktopChannel(
  value: unknown,
): value is IDesktopDirectInstallChannel {
  return (
    typeof value === 'string' &&
    VALID_DESKTOP_CHANNELS.has(value as IDesktopDirectInstallChannel)
  );
}

function isValidInstalledAt(installedAt: number, now: number): boolean {
  if (!Number.isFinite(installedAt) || installedAt <= 0) {
    return false;
  }
  if (now - installedAt > DESKTOP_MAX_INSTALL_AGE_MS) {
    return false;
  }
  if (installedAt - now > DESKTOP_MAX_CLOCK_SKEW_MS) {
    return false;
  }
  return true;
}

export function resolveDesktopDirectChannel(
  proc: IDesktopProcessInfo = {
    platform: process.platform,
    arch: process.arch,
    mas: Boolean((process as { mas?: boolean }).mas),
    windowsStore: Boolean((process as { windowsStore?: boolean }).windowsStore),
    env: process.env,
  },
): IDesktopDirectInstallChannel | undefined {
  const env: Record<string, string | undefined> = proc.env ?? {};
  if (env.DESKTOP_E2E_MODE === 'true') {
    return undefined;
  }
  if (proc.platform === 'win32') {
    if (proc.windowsStore || env.DESK_CHANNEL === 'ms-store') {
      return undefined;
    }
    return 'win';
  }
  if (proc.platform === 'darwin') {
    if (proc.mas) {
      return undefined;
    }
    return proc.arch === 'arm64' ? 'macosARM' : 'macosX86';
  }
  return undefined;
}

function parseRecord(
  raw: string,
): IDesktopInstallAttributionRecord | 'invalid' {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'invalid';
  }
  if (!parsed || typeof parsed !== 'object') {
    return 'invalid';
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return 'invalid';
  }
  if (obj.status === 'reported' || obj.status === 'skipped') {
    return {
      schemaVersion: 1,
      status: obj.status,
    };
  }
  if (
    obj.status === 'pending' &&
    isValidDesktopChannel(obj.channel) &&
    typeof obj.installedAt === 'number' &&
    Number.isFinite(obj.installedAt) &&
    obj.installedAt > 0 &&
    typeof obj.insertId === 'string' &&
    obj.insertId.length > 0 &&
    obj.insertId.length <= 128
  ) {
    return {
      schemaVersion: 1,
      status: 'pending',
      channel: obj.channel,
      installedAt: obj.installedAt,
      insertId: obj.insertId,
    };
  }
  return 'invalid';
}

function isHardLinkUnsupportedError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException)?.code;
  return (
    code === 'EPERM' ||
    code === 'ENOTSUP' ||
    code === 'EXDEV' ||
    code === 'EINVAL'
  );
}

/**
 * Atomically claims `filePath` only if it does not already exist.
 * Uses temp-file + fsync + hard-link (`fs.linkSync`) so two concurrent cold
 * Electron processes racing before `app.requestSingleInstanceLock()` cannot
 * overwrite each other's initial pending record or insertId.
 * Falls back to `O_CREAT | O_EXCL` (`wx`) only on filesystems without hard links.
 */
function claimInitialRecordAtomically(
  filePath: string,
  record: IDesktopInstallAttributionRecord,
): 'created' | 'exists' {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const payload = `${JSON.stringify(record)}\n`;
  let fd: number | undefined;
  let linkUnsupported = false;
  try {
    fd = fs.openSync(tempPath, 'wx', 0o600);
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    try {
      fs.linkSync(tempPath, filePath);
      return 'created';
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === 'EEXIST') {
        return 'exists';
      }
      if (!isHardLinkUnsupportedError(error)) {
        throw error;
      }
      linkUnsupported = true;
    }
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error on cleanup
      }
    }
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch {
      // ignore temp cleanup error
    }
  }

  if (!linkUnsupported) {
    return 'exists';
  }

  let directFd: number | undefined;
  let createdDirect = false;
  try {
    directFd = fs.openSync(filePath, 'wx', 0o600);
    createdDirect = true;
    fs.writeFileSync(directFd, payload, 'utf8');
    fs.fsyncSync(directFd);
    fs.closeSync(directFd);
    directFd = undefined;
    return 'created';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (directFd !== undefined) {
      try {
        fs.closeSync(directFd);
      } catch {
        // ignore close error on cleanup
      }
    }
    if (!createdDirect && code === 'EEXIST') {
      return 'exists';
    }
    if (createdDirect) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore partial direct file cleanup error
      }
    }
    throw error;
  }
}

function writeRecordAtomically(
  filePath: string,
  record: IDesktopInstallAttributionRecord,
): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const payload = `${JSON.stringify(record)}\n`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(tempPath, 'wx', 0o600);
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error on cleanup
      }
    }
    try {
      if (fs.existsSync(tempPath)) {
        fs.unlinkSync(tempPath);
      }
    } catch {
      // ignore temp cleanup error
    }
    throw error;
  }
}

function overwriteRecordInPlace(
  filePath: string,
  record: IDesktopInstallAttributionRecord,
): void {
  const payload = `${JSON.stringify(record)}\n`;
  const bytes = Buffer.from(payload, 'utf8');
  let fd: number | undefined;
  try {
    try {
      fd = fs.openSync(filePath, 'r+');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === 'EACCES' || code === 'EPERM') {
        fs.chmodSync(filePath, 0o600);
        fd = fs.openSync(filePath, 'r+');
      } else if (code === 'ENOENT') {
        fd = fs.openSync(filePath, 'w', 0o600);
      } else {
        throw error;
      }
    }
    fs.writeSync(fd, bytes, 0, bytes.length, 0);
    fs.ftruncateSync(fd, bytes.length);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error on cleanup
      }
    }
  }
}

export type IDesktopInstallAttributionManagerOptions = {
  userDataDir: string;
  channel: IDesktopDirectInstallChannel | undefined;
  isPackaged?: boolean;
  now?: () => number;
  generateId?: () => string;
};

type IInternalState =
  | { kind: 'uninitialized' }
  | { kind: 'disabled' }
  | { kind: 'failed_closed' }
  | { kind: 'ready'; record: IDesktopInstallAttributionRecord };

export class DesktopInstallAttributionManager {
  private readonly userDataDir: string;

  private readonly filePath: string;

  private readonly channel: IDesktopDirectInstallChannel | undefined;

  private readonly isPackaged: boolean;

  private readonly now: () => number;

  private readonly generateId: () => string;

  private state: IInternalState = { kind: 'uninitialized' };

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
      writeRecordAtomically(this.filePath, record);
      this.state = { kind: 'ready', record };
      return true;
    } catch {
      this.state = { kind: 'failed_closed' };
      return false;
    }
  }

  private loadExistingRecordFromDisk(): void {
    let rawExisting: string;
    try {
      rawExisting = fs.readFileSync(this.filePath, 'utf8');
    } catch {
      this.state = { kind: 'failed_closed' };
      return;
    }
    const parsed = parseRecord(rawExisting);
    if (parsed === 'invalid') {
      // Fail closed on corrupted or future-schema state without overwriting.
      this.state = { kind: 'failed_closed' };
      return;
    }
    if (
      parsed.status === 'pending' &&
      !isValidInstalledAt(parsed.installedAt, this.now())
    ) {
      this.persistRecord({ schemaVersion: 1, status: 'skipped' });
      return;
    }
    this.state = { kind: 'ready', record: parsed };
  }

  private claimOrAdoptInitialRecord(
    record: IDesktopInstallAttributionRecord,
  ): void {
    let outcome: 'created' | 'exists';
    try {
      outcome = claimInitialRecordAtomically(this.filePath, record);
    } catch {
      this.state = { kind: 'failed_closed' };
      return;
    }
    if (outcome === 'created') {
      this.state = { kind: 'ready', record };
      return;
    }
    // Another cold process won the atomic initial claim; adopt its exact record.
    this.loadExistingRecordFromDisk();
  }

  private detectExistingUserData(): 'clean' | 'existing' | 'uncertain' {
    let entries: string[];
    try {
      entries = fs.readdirSync(this.userDataDir);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') {
        return 'clean';
      }
      return 'uncertain';
    }
    const tempPrefix = `${DESKTOP_INSTALL_ATTRIBUTION_FILE}.`;
    for (const entry of entries) {
      const isAttributionFile =
        entry === DESKTOP_INSTALL_ATTRIBUTION_FILE ||
        entry.startsWith(tempPrefix);
      if (!isAttributionFile && !PRE_BOOT_BENIGN_USERDATA_ENTRIES.has(entry)) {
        return 'existing';
      }
    }
    return 'clean';
  }

  /**
   * Must run synchronously during early Main bootstrap BEFORE store.ts,
   * logger.ts, or Chromium creates or modifies any files in userData.
   */
  public initializeAtPreBoot(): void {
    if (this.state.kind !== 'uninitialized') {
      return;
    }
    if (!this.isPackaged || !this.channel || !this.userDataDir) {
      this.state = { kind: 'disabled' };
      return;
    }

    let rawExisting: string | undefined;
    try {
      rawExisting = fs.readFileSync(this.filePath, 'utf8');
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') {
        this.state = { kind: 'failed_closed' };
        return;
      }
    }

    if (rawExisting !== undefined) {
      const parsed = parseRecord(rawExisting);
      if (parsed === 'invalid') {
        // Fail closed on corrupted or future-schema state without overwriting.
        this.state = { kind: 'failed_closed' };
        return;
      }
      if (
        parsed.status === 'pending' &&
        !isValidInstalledAt(parsed.installedAt, this.now())
      ) {
        this.persistRecord({ schemaVersion: 1, status: 'skipped' });
        return;
      }
      this.state = { kind: 'ready', record: parsed };
      return;
    }

    const migrationEvidence = this.detectExistingUserData();
    if (migrationEvidence === 'uncertain') {
      this.state = { kind: 'failed_closed' };
      return;
    }
    if (migrationEvidence === 'existing') {
      this.claimOrAdoptInitialRecord({ schemaVersion: 1, status: 'skipped' });
      return;
    }

    const installedAt = this.now();
    if (!isValidInstalledAt(installedAt, installedAt)) {
      this.state = { kind: 'failed_closed' };
      return;
    }
    this.claimOrAdoptInitialRecord({
      schemaVersion: 1,
      status: 'pending',
      channel: this.channel,
      installedAt,
      insertId: `direct_install:${this.generateId()}`,
    });
  }

  public getPendingAttribution(): IDesktopPendingInstallAttribution | null {
    if (this.state.kind !== 'ready') {
      return null;
    }
    const { record } = this.state;
    if (record.status !== 'pending') {
      return null;
    }
    if (!isValidInstalledAt(record.installedAt, this.now())) {
      this.persistRecord({ schemaVersion: 1, status: 'skipped' });
      return null;
    }
    return {
      channel: record.channel,
      installedAt: record.installedAt,
      insertId: record.insertId,
    };
  }

  public markAttributionDelivered(insertId: string): boolean {
    if (
      typeof insertId !== 'string' ||
      insertId.length === 0 ||
      insertId.length > 128
    ) {
      return false;
    }
    if (this.state.kind !== 'ready') {
      return false;
    }
    const { record } = this.state;
    if (record.status === 'reported') {
      return true;
    }
    if (record.status !== 'pending' || record.insertId !== insertId) {
      return false;
    }
    return this.persistRecord({ schemaVersion: 1, status: 'reported' });
  }

  /**
   * Clears any pending insertId/installedAt and persists only non-identifying
   * `{ schemaVersion: 1, status: 'skipped' }` so Reset App is never counted as
   * a fresh install while retaining zero identifiers across resets.
   *
   * Never retains a prior pending insertId in memory if disk writes fail, and
   * never throws so wallet reset semantics are preserved.
   */
  public markReset(): boolean {
    if (this.state.kind === 'disabled') {
      return false;
    }
    if (!this.isPackaged || !this.channel || !this.userDataDir) {
      this.state = { kind: 'disabled' };
      return false;
    }
    // Fail closed in memory immediately before any I/O so this process can
    // never retain or later transmit a prior pending insertId.
    this.state = { kind: 'failed_closed' };

    const skippedRecord: IDesktopInstallAttributionSettledRecord = {
      schemaVersion: 1,
      status: 'skipped',
    };
    if (this.persistRecord(skippedRecord)) {
      return true;
    }

    // Fallback 1: in-place overwrite with the smaller skipped payload (works
    // even when temp-file creation in userData fails due to dir perms/quota).
    try {
      overwriteRecordInPlace(this.filePath, skippedRecord);
      this.state = { kind: 'ready', record: skippedRecord };
      return true;
    } catch {
      // continue to conditional unlink fallback
    }

    // Fallback 2: if other existing userData files are present (normal during
    // Reset App), removing the stale pending file prevents the old insertId
    // from being re-read on next boot while next boot still classifies as
    // existing ('skipped'). Never unlink when userData appears clean.
    if (this.detectExistingUserData() === 'existing') {
      try {
        fs.unlinkSync(this.filePath);
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
          return true;
        }
      }
    }

    this.state = { kind: 'failed_closed' };
    return false;
  }
}

let singleton: DesktopInstallAttributionManager | undefined;

export function initDesktopInstallAttribution(): void {
  if (singleton) {
    return;
  }
  const isPackaged = Boolean(app?.isPackaged);
  const channel = resolveDesktopDirectChannel();
  let userDataDir = '';
  try {
    userDataDir = app?.getPath?.('userData') || '';
  } catch {
    userDataDir = '';
  }
  singleton = new DesktopInstallAttributionManager({
    userDataDir,
    channel,
    isPackaged,
  });
  singleton.initializeAtPreBoot();
}

export function getDesktopPendingInstallAttribution(): IDesktopPendingInstallAttribution | null {
  // Never lazily classify an absent marker as fresh after Main boot has
  // already initialized store.ts / Chromium userData.
  if (!singleton) {
    return null;
  }
  return singleton.getPendingAttribution();
}

export function markDesktopInstallAttributionDelivered(
  insertId: string,
): boolean {
  if (!singleton) {
    return false;
  }
  return singleton.markAttributionDelivered(insertId);
}

export function markDesktopInstallAttributionReset(): boolean {
  if (!singleton) {
    const isPackaged = Boolean(app?.isPackaged);
    const channel = resolveDesktopDirectChannel();
    let userDataDir = '';
    try {
      userDataDir = app?.getPath?.('userData') || '';
    } catch {
      userDataDir = '';
    }
    if (!isPackaged || !channel || !userDataDir) {
      return false;
    }
    singleton = new DesktopInstallAttributionManager({
      userDataDir,
      channel,
      isPackaged,
    });
  }
  return singleton.markReset();
}

export function resetDesktopInstallAttributionSingletonForTest(): void {
  singleton = undefined;
}
