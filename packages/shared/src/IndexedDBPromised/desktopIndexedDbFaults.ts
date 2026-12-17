import platformEnv from '../platformEnv';
import resetUtils from '../utils/resetUtils';

const walletStores = [
  'Context',
  'Credential',
  'Wallet',
  'Account',
  'AccountDerivation',
  'IndexedAccount',
  'Device',
  'CloudSyncItem',
];
const archiveStores = [
  'SignedMessage',
  'SignedTransaction',
  'ConnectedSite',
  'HardwareHomeScreen',
];
const storesByDatabase = new Map<string, readonly string[]>([
  ['desktop-profile', []],
  ['OneKeyV5', [...walletStores, ...archiveStores, 'Address']],
  ['OneKeyV5-account', [...walletStores, 'LegacyBucketMigration']],
  ['OneKeyV5-backup-account', walletStores],
  ['OneKeyV5-address', ['Address', 'LegacyBucketMigration']],
  ['OneKeyV5-archive', [...archiveStores, 'LegacyBucketMigration']],
  ['OneKeyStorage', ['keyvaluepairs']],
  ['onekey-app-reset-control', ['control']],
  ['OneKeyAppStorage', ['keyvaluepairs']],
  ['OneKeySimpleDB', ['keyvaluepairs']],
  ['OneKeyGlobalStates', ['keyvaluepairs']],
  ['OneKeyLocalSecretEnvelopeCryptoKey', ['CryptoKey']],
  ['onekey-map-transfer-recipients-cache-v1', ['entries']],
  ['onekey-map-trading-view-native-layouts-v1', ['entries']],
  ['onekey-table-store-browser_history-v1', ['browser_history']],
  [
    'onekey-table-store-trading_view_native_layouts-v1',
    ['trading_view_native_layouts'],
  ],
  ['onekey-ui-snapshot', ['records']],
]);

function getErrorDetails(error: unknown) {
  const value = error as { name?: unknown; message?: unknown } | null;
  return {
    name: value?.name,
    message: typeof value?.message === 'string' ? value.message : undefined,
  };
}

export function isIndexedDbMissingRecordFile(error: unknown): boolean {
  const { name, message } = getErrorDetails(error);
  return (
    name === 'NotReadableError' &&
    message ===
      'Data lost due to missing file. Affected record should be considered irrecoverable'
  );
}

export function isIndexedDbUnreadableValue(error: unknown): boolean {
  const { name, message } = getErrorDetails(error);
  return (
    name === 'NotReadableError' ||
    (name === 'UnknownError' &&
      !!message?.includes('Failed to read large IndexedDB value'))
  );
}

const backupReceiptFailures = new WeakMap<
  object,
  'backup-receipt-authorization' | 'backup-receipt-fingerprint'
>();

export function createDesktopBackupReceiptError(
  reason: 'backup-receipt-authorization' | 'backup-receipt-fingerprint',
) {
  const error = new DOMException(
    'Desktop backup restore receipt does not match the wallet database',
    'InvalidStateError',
  );
  backupReceiptFailures.set(error, reason);
  return error;
}

function asErrorObject(error: unknown) {
  return typeof error === 'object' && error !== null ? error : undefined;
}

export function classifyStorageError(error: unknown) {
  const errorObject = asErrorObject(error);
  const receiptFailure = errorObject && backupReceiptFailures.get(errorObject);
  if (receiptFailure) return receiptFailure;
  const { name, message } = getErrorDetails(error);
  if (isIndexedDbMissingRecordFile(error)) return 'missing-record-file';
  if (isIndexedDbUnreadableValue(error)) return 'unreadable';
  if (
    name === 'QuotaExceededError' ||
    message?.includes('Encountered disk full') ||
    message?.includes('Encountered full disk')
  ) {
    return 'quota-or-disk-full';
  }
  if (name === 'SecurityError' || name === 'NotAllowedError') {
    return 'access-denied';
  }
  if (
    name === 'UnknownError' &&
    message === 'Internal error opening backing store for indexedDB.open.'
  ) {
    return 'backing-store-open';
  }
  if (name === 'VersionError') return 'version';
  if (name === 'TimeoutError') return 'timeout';
  if (name === 'InvalidWalletPasswordVerification')
    return 'wallet-password-verification';
  if (name === 'InvalidPersistedPasswordState') return 'password-state-invalid';
  if (name === 'WalletPasswordStateMismatch') return 'password-state-mismatch';
  if (name === 'WalletBucketMissing') return 'wallet-bucket-missing';
  if (name === 'WalletBackupConfirmationRequired') return 'backup-confirmation';
  if (name === 'LegacyMigrationStateUnknown')
    return 'legacy-migration-ambiguous';
  if (name === 'LegacyMigrationMarkerInvalid')
    return 'legacy-migration-marker-invalid';
  if (name === 'LegacyMigrationSourceMissing')
    return 'legacy-migration-source-missing';
  if (name === 'AbortError' || name === 'InvalidStateError')
    return 'aborted-or-invalid-state';
  return 'unknown';
}

type IIndexedDbPhase =
  | 'bucket'
  | 'open'
  | 'blocked'
  | 'read'
  | 'request'
  | 'commit'
  | 'repair'
  | 'legacy-enumeration'
  | 'migration-marker'
  | 'migration-copy'
  | 'boot-success-marker'
  | 'backup-address-cleanup'
  | 'backup-migration-block-cleanup-retry'
  | 'backup-migration-block-cleanup'
  | 'backup-password-sync-retry'
  | 'backup-password-sync'
  | 'backup-receipt-validation'
  | 'backup-receipt-cleanup'
  | 'backup-restore-request'
  | 'reload';
export type IDesktopIndexedDbFault = {
  database: string;
  store: string;
  phase: IIndexedDbPhase;
  category:
    | ReturnType<typeof classifyStorageError>
    | 'backup-receipt-transaction-aborted'
    | 'blocked';
  channel: 'mas' | 'ms-store' | 'snap' | 'flatpak' | 'appImage' | 'other';
};

function getChannel(): IDesktopIndexedDbFault['channel'] {
  const api = globalThis.desktopApi;
  if (api?.isMas) return 'mas';
  if (api?.deskChannel === 'ms-store') return 'ms-store';
  if (
    api?.channel === 'snap' ||
    api?.channel === 'flatpak' ||
    api?.channel === 'appImage'
  ) {
    return api.channel;
  }
  return 'other';
}

const reported = new Map<string, IDesktopIndexedDbFault>();
let reporter: ((fault: IDesktopIndexedDbFault) => void) | undefined;
let recoveryFault: IDesktopIndexedDbFault | undefined;
let startupFault: IDesktopIndexedDbFault | undefined;
let startupFaultIsProvisional = false;
const firstStartupFaults = new WeakMap<object, IDesktopIndexedDbFault>();
const dismissedRuntimeFaults = new Set<string>();
const listeners = new Set<() => void>();

export function getDesktopIndexedDbRecoveryFault() {
  return startupFault ?? recoveryFault;
}

export function getDesktopIndexedDbStartupFault() {
  return startupFault;
}

export function inheritDesktopIndexedDbStartupFault(
  wrapper: Error,
  cause: unknown,
) {
  const causeObject = asErrorObject(cause);
  const fault = causeObject && firstStartupFaults.get(causeObject);
  if (fault) firstStartupFaults.set(wrapper, fault);
}

export function reportDesktopIndexedDbStartupFault(
  database: string,
  phase:
    | 'open'
    | 'read'
    | 'migration-marker'
    | 'migration-copy'
    | 'backup-address-cleanup'
    | 'backup-password-sync'
    | 'backup-migration-block-cleanup'
    | 'backup-receipt-validation'
    | 'backup-receipt-cleanup'
    | 'reload',
  error: unknown,
  store?: string,
  {
    terminal = false,
    provisional = false,
  }: { terminal?: boolean; provisional?: boolean } = {},
) {
  if (!platformEnv.isDesktop || (!terminal && resetUtils.getIsResetting())) {
    return;
  }
  const errorObject = asErrorObject(error);
  const previous = errorObject && firstStartupFaults.get(errorObject);
  const fault = previous ?? normalizeFault(database, phase, error, store);
  if (!previous) {
    if (errorObject) firstStartupFaults.set(errorObject, fault);
    recordFault(fault);
  }
  if (
    startupFault &&
    !terminal &&
    (!startupFaultIsProvisional || provisional)
  ) {
    return;
  }
  const previousStartupFault = startupFault;
  startupFaultIsProvisional = provisional;
  startupFault =
    (fault.phase === 'open' || fault.phase === 'read') &&
    fault.category === 'unknown' &&
    recoveryFault?.database === fault.database &&
    recoveryFault.phase !== 'blocked'
      ? recoveryFault
      : fault;
  if (startupFault !== previousStartupFault) {
    listeners.forEach((listener) => listener());
  }
  return startupFault;
}

export function clearDesktopIndexedDbStartupFault(
  expectedFault?: IDesktopIndexedDbFault,
) {
  if (startupFault && (!expectedFault || startupFault === expectedFault)) {
    startupFault = undefined;
    startupFaultIsProvisional = false;
    listeners.forEach((listener) => listener());
  }
}

export function subscribeDesktopIndexedDbRecovery(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissDesktopIndexedDbRuntimeFault(
  fault: IDesktopIndexedDbFault,
) {
  if (startupFault || recoveryFault !== fault) return;
  dismissedRuntimeFaults.add(JSON.stringify(fault));
  recoveryFault = undefined;
  listeners.forEach((listener) => listener());
}

export function clearDesktopIndexedDbBlockedFault(database: string) {
  dismissedRuntimeFaults.delete(
    JSON.stringify(normalizeFault(database, 'blocked', undefined)),
  );
  if (
    recoveryFault?.phase === 'blocked' &&
    recoveryFault.database === database
  ) {
    recoveryFault = undefined;
    listeners.forEach((listener) => listener());
  }
}

export function setDesktopIndexedDbFaultReporter(send: typeof reporter) {
  reporter = send;
  reported.forEach(sendFault);
}

function normalizeFault(
  databaseName: string,
  phase: IIndexedDbPhase,
  error: unknown,
  storeName?: string,
): IDesktopIndexedDbFault {
  const knownStores = storesByDatabase.get(databaseName);
  let category: IDesktopIndexedDbFault['category'] =
    phase === 'blocked' ? 'blocked' : classifyStorageError(error);
  if (
    (phase === 'backup-receipt-validation' ||
      phase === 'backup-receipt-cleanup') &&
    getErrorDetails(error).name === 'AbortError'
  ) {
    category = 'backup-receipt-transaction-aborted';
  }
  return {
    database: knownStores ? databaseName : 'other',
    store: storeName && knownStores?.includes(storeName) ? storeName : 'other',
    phase,
    category,
    channel: getChannel(),
  };
}

export function reportDesktopIndexedDbFault(
  databaseName: string,
  phase: IIndexedDbPhase,
  error: unknown,
  storeName?: string,
) {
  if (!platformEnv.isDesktop) return;
  if (
    resetUtils.getIsResetting() &&
    phase !== 'boot-success-marker' &&
    phase !== 'reload'
  )
    return;
  const fault = normalizeFault(databaseName, phase, error, storeName);
  const { category } = fault;

  if (
    (!recoveryFault ||
      (recoveryFault.phase === 'blocked' && phase !== 'blocked')) &&
    !dismissedRuntimeFaults.has(JSON.stringify(fault)) &&
    fault.database !== 'other' &&
    databaseName !== 'onekey-ui-snapshot' &&
    category !== 'quota-or-disk-full' &&
    // The wallet open path reports downgrades to the startup recovery surface.
    !(databaseName.startsWith('OneKeyV5') && category === 'version') &&
    (phase === 'bucket' ||
      phase === 'open' ||
      phase === 'blocked' ||
      phase === 'read')
  ) {
    recoveryFault = fault;
    listeners.forEach((listener) => listener());
  }

  recordFault(fault);
}

function recordFault(fault: IDesktopIndexedDbFault) {
  const key = JSON.stringify(fault);
  if (reported.has(key) || reported.size >= 64) return;
  reported.set(key, fault);
  sendFault(fault);
}

function sendFault(fault: IDesktopIndexedDbFault) {
  try {
    reporter?.(fault);
  } catch {
    // Diagnostics must not change the result of the IndexedDB request.
  }
}

export function observeDesktopIndexedDbRequests(db: IDBDatabase) {
  if (!platformEnv.isDesktop) return;
  db.addEventListener('abort', (event) => {
    const tx = event.target;
    if (!(tx instanceof IDBTransaction) || tx.mode === 'readonly') return;
    const category = classifyStorageError(tx.error);
    if (category === 'quota-or-disk-full' || category === 'access-denied') {
      reportDesktopIndexedDbFault(
        db.name,
        'commit',
        tx.error,
        tx.objectStoreNames.length === 1 ? tx.objectStoreNames[0] : undefined,
      );
    }
  });
  db.addEventListener('error', (event) => {
    if (!(event.target instanceof IDBRequest)) return;
    const { error, source } = event.target;
    const storeSource = source instanceof IDBCursor ? source.source : source;
    let store: string | undefined;
    if (storeSource instanceof IDBIndex) {
      store = storeSource.objectStore.name;
    } else if (storeSource instanceof IDBObjectStore) {
      store = storeSource.name;
    }
    const category = classifyStorageError(error);
    if (category === 'missing-record-file' || category === 'unreadable') {
      reportDesktopIndexedDbFault(db.name, 'read', error, store);
    } else if (
      category === 'quota-or-disk-full' ||
      category === 'access-denied'
    ) {
      reportDesktopIndexedDbFault(db.name, 'request', error, store);
    }
  });
}
