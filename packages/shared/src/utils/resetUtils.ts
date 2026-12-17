import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import timerUtils from '@onekeyhq/shared/src/utils/timerUtils';

export const APP_RESET_CONTROL_NAME = 'onekey-app-reset-control';
export const APP_RESET_CONTROL_STORE = 'control';
export const APP_RESET_PENDING_KEY = 'pending';
export const WALLET_CONNECT_RESET_GENERATION_KEY =
  'wallet-connect-reset-generation';

let isResetting = false;
let snapshotWritesSuspended = false;

const startResetting = () => {
  isResetting = true;
  timerUtils.disableSetInterval();
};

const endResetting = () => {
  isResetting = false;
  snapshotWritesSuspended = false;
  timerUtils.enableSetInterval();
};

const getIsResetting = () => isResetting;

const suspendSnapshotWrites = () => {
  snapshotWritesSuspended = true;
};

const isSnapshotWriteSuspended = () => isResetting || snapshotWritesSuspended;

const RESETTING_ERROR_MESSAGE = 'Cannot perform operation while resetting';

const checkNotInResetting = () => {
  if (isResetting) {
    throw new OneKeyLocalError(RESETTING_ERROR_MESSAGE);
  }
};

const isResettingError = (error: unknown) =>
  isResetting &&
  error instanceof OneKeyLocalError &&
  error.message === RESETTING_ERROR_MESSAGE;

const SIMPLE_DB_CREDENTIAL_LOCK = 'onekey-simple-db-credentials';
const credentialWrites = new Set<Promise<unknown>>();
const simpleDbCredentialEntities: readonly string[] = [
  'lightning',
  'privacyChainKeys',
  'dappConnection',
];
type ICredentialResetState = { pending: boolean; generation?: string };
let credentialResetState:
  | { read: () => Promise<ICredentialResetState>; generation?: string }
  | undefined;

const setCredentialResetState = (state?: typeof credentialResetState) => {
  credentialResetState = state;
};

const getCredentialLocks = () =>
  platformEnv.isDesktop || (platformEnv.isWeb && !platformEnv.isJest)
    ? globalThis.navigator?.locks
    : undefined;

const runSimpleDbCredentialWrite = async <T>(
  write: (canCommit: () => Promise<boolean>) => Promise<T>,
  onBlocked?: () => T,
  readFallback?: () => Promise<ICredentialResetState>,
): Promise<T> => {
  if (platformEnv.isNative) return write(async () => true);
  const blocked = () => {
    if (onBlocked) return onBlocked();
    throw new OneKeyLocalError(RESETTING_ERROR_MESSAGE);
  };
  if (isResetting) return blocked();
  const locks = getCredentialLocks();
  const admit = async () => {
    if (isResetting) return blocked();
    const configured = credentialResetState;
    const read = configured?.read ?? readFallback;
    const initial = read ? await read() : undefined;
    const generation = configured ? configured.generation : initial?.generation;
    if (isResetting || initial?.pending || initial?.generation !== generation) {
      return blocked();
    }
    const canCommit = async () => {
      if (isResetting) return false;
      const current = await read?.();
      return (
        !isResetting && !current?.pending && current?.generation === generation
      );
    };
    return write(canCommit);
  };
  const pending = locks
    ? locks.request(
        SIMPLE_DB_CREDENTIAL_LOCK,
        { mode: 'shared', ifAvailable: true },
        (lock) => (lock ? admit() : blocked()),
      )
    : admit();
  credentialWrites.add(pending);
  try {
    return await pending;
  } finally {
    credentialWrites.delete(pending);
  }
};

const drainSimpleDbCredentialWrites = async () => {
  await Promise.allSettled(credentialWrites);
};

const withSimpleDbCredentialResetLock = <T>(
  task: () => Promise<T>,
  deadline: number,
) => {
  const locks = getCredentialLocks();
  return locks
    ? locks.request(
        SIMPLE_DB_CREDENTIAL_LOCK,
        { signal: AbortSignal.timeout(Math.max(0, deadline - Date.now())) },
        task,
      )
    : task();
};

export default {
  startResetting,
  endResetting,
  getIsResetting,
  checkNotInResetting,
  isResettingError,
  suspendSnapshotWrites,
  isSnapshotWriteSuspended,
  simpleDbCredentialEntities,
  setCredentialResetState,
  hasSimpleDbCredentialLock: () => Boolean(getCredentialLocks()),
  runSimpleDbCredentialWrite,
  drainSimpleDbCredentialWrites,
  withSimpleDbCredentialResetLock,
};
