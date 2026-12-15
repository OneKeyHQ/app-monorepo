import { createMMKV } from 'react-native-mmkv';

import type {
  IAppRecoveryTestFault,
  IAppResetMarker,
  IAppResetPrivacyCleanup,
} from './appResetState';
import type { EIndexedDBBucketNames } from '../dbs/local/types';

export const APP_RESET_CONTROL_NAME = 'onekey-app-reset-control';
const KEY = 'pending';
const PRIVACY_CLEANUP_KEY = 'privacy-chain-cleanup';

let store: ReturnType<typeof createMMKV> | undefined;

function getStore() {
  store ??= createMMKV({ id: APP_RESET_CONTROL_NAME });
  return store;
}

export async function readDesktopBackupRestoreId(): Promise<undefined> {
  return undefined;
}

export async function authorizeDesktopBackupRestore(
  _id: string,
): Promise<void> {}

export async function hasExistingAppResetMarker(): Promise<boolean> {
  return Boolean(await readAppResetMarker());
}

export async function readAppResetMarker(): Promise<
  IAppResetMarker | undefined
> {
  const marker = getStore().getString(KEY);
  return marker ? (JSON.parse(marker) as IAppResetMarker) : undefined;
}

export async function writeAppResetMarker(
  marker?: IAppResetMarker,
  _blockWalletMigration?: boolean,
): Promise<void> {
  if (marker) {
    getStore().set(KEY, JSON.stringify(marker));
  } else {
    getStore().remove(KEY);
  }
}

export async function finishAppResetMarker(
  _operationId: string,
  _outcome: 'completed' | 'cancelled',
): Promise<void> {
  await writeAppResetMarker();
}

export async function readDesktopWalletLayoutCompleted(): Promise<boolean> {
  return false;
}

export async function completeDesktopWalletLayout(): Promise<void> {}

export async function recordDesktopWalletErasure(
  _operationId: string,
  _clearedBucket?: string,
): Promise<boolean> {
  return false;
}

export async function prepareDesktopWalletBucketErasure(
  _operationId: string,
  _bucket: EIndexedDBBucketNames,
  _storageBuckets: IStorageBucketManager | undefined,
  _allowUnreadableMarker?: boolean,
): Promise<boolean> {
  return false;
}

export function runWithDesktopWalletErasureLock<T>(
  task: () => Promise<T>,
): Promise<T> {
  return task();
}

export async function readCancelledDesktopWalletErasure(): Promise<undefined> {
  return undefined;
}

export async function acknowledgeCancelledDesktopWalletErasure(): Promise<void> {}

export function ownsDesktopAppResetLock() {
  return false;
}

export async function readWalletConnectResetState() {
  return { pending: false, generation: undefined };
}

export async function isWalletMigrationBlockedByReset(): Promise<boolean> {
  return false;
}

export async function unblockWalletMigrationAfterReset(_operationId: string) {}

export async function clearWalletMigrationBlock(): Promise<void> {}

export async function writeWalletMigrationBlock(
  _value: string,
): Promise<void> {}

export async function readAppResetPrivacyCleanup(): Promise<
  IAppResetPrivacyCleanup | undefined
> {
  const value = getStore().getString(PRIVACY_CLEANUP_KEY);
  return value ? (JSON.parse(value) as IAppResetPrivacyCleanup) : undefined;
}

export async function writeAppResetPrivacyCleanup(
  cleanup: IAppResetPrivacyCleanup,
): Promise<void> {
  getStore().set(PRIVACY_CLEANUP_KEY, JSON.stringify(cleanup));
}

export async function clearAppResetPrivacyCleanup(id: string): Promise<void> {
  const control = getStore();
  const value = control.getString(PRIVACY_CLEANUP_KEY);
  if (value && (JSON.parse(value) as IAppResetPrivacyCleanup).id === id) {
    control.remove(PRIVACY_CLEANUP_KEY);
  }
}

export async function armAppRecoveryTestFaults(
  faults: IAppRecoveryTestFault[],
): Promise<void> {
  const control = getStore();
  for (const fault of faults) control.set(fault, true);
}

export async function consumeAppRecoveryTestFault(
  fault: IAppRecoveryTestFault,
): Promise<boolean> {
  const control = getStore();
  if (control.getBoolean(fault) !== true) return false;
  control.remove(fault);
  return true;
}

// Native reset diagnostics use the existing file logger.
export function getAppResetSummaryRecorder() {
  return (_stage: string, _event: string, _elapsedMs?: number) => {};
}

export const beginAppResetSummary = getAppResetSummaryRecorder;

export function saveAppResetSummary(
  _outcome?: 'cleanup-completed' | 'reset-failed',
): Promise<void> {
  return Promise.resolve();
}

export function getAppResetSummaryLog(): Promise<string> {
  return Promise.resolve('');
}

export function listenForAppReset(_onIsolate: () => void) {}

export function broadcastAppReset(
  _stage: 'isolating' | 'completed' | 'cancelled',
) {}

export function runWithAppResetLock<T>(task: () => Promise<T>): Promise<T> {
  return task();
}
