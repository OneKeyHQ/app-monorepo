import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { readWalletConnectResetState } from '../appResetState';

const STORAGE_LOCK_NAME = 'onekey-wallet-connect-storage';

function getBrowserLocks() {
  return platformEnv.isWeb && !platformEnv.isDesktop && !platformEnv.isJest
    ? globalThis.navigator?.locks
    : undefined;
}

// The lock also covers SDK migration during first use of the storage.
export function clearWalletConnectStorageForReset(task: () => Promise<void>) {
  const locks = getBrowserLocks();
  return locks
    ? locks.request(
        STORAGE_LOCK_NAME,
        { signal: AbortSignal.timeout(5000) },
        task,
      )
    : task();
}

// Kept separate from the SDK so reset isolation does not load WalletConnect.
export function createWalletConnectStorageResetFence(
  readState?: typeof readWalletConnectResetState,
) {
  let resetting = false;
  let session: { generation: string | undefined } | undefined;
  const pendingOperations = new Set<Promise<unknown>>();

  return {
    isolate() {
      resetting = true;
    },
    async drain() {
      await Promise.allSettled(pendingOperations);
    },
    run<T>(task: () => Promise<T>, duringReset: T): Promise<T> {
      if (resetting) return Promise.resolve(duringReset);
      const run = async () => {
        if (readState) {
          if (resetting) return duringReset;
          const state = await readState();
          if (
            resetting ||
            state.pending ||
            (session && session.generation !== state.generation)
          ) {
            return duringReset;
          }
          session ??= { generation: state.generation };
        }
        return task();
      };
      const locks = readState ? getBrowserLocks() : undefined;
      const pending = locks
        ? locks.request(
            STORAGE_LOCK_NAME,
            { mode: 'shared', ifAvailable: true },
            (lock) => (lock ? run() : duringReset),
          )
        : Promise.resolve().then(run);
      pendingOperations.add(pending);
      const settle = () => pendingOperations.delete(pending);
      void pending.then(settle, settle);
      return pending;
    },
  };
}

export const walletConnectStorageResetFence =
  createWalletConnectStorageResetFence(
    platformEnv.isWeb && !platformEnv.isDesktop && !platformEnv.isJest
      ? readWalletConnectResetState
      : undefined,
  );
