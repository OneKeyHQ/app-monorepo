// Kept separate from the SDK so reset isolation does not load WalletConnect.
export function createWalletConnectStorageResetFence() {
  let resetting = false;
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
      const pending = Promise.resolve().then(task);
      pendingOperations.add(pending);
      const settle = () => pendingOperations.delete(pending);
      void pending.then(settle, settle);
      return pending;
    },
  };
}

export const walletConnectStorageResetFence =
  createWalletConnectStorageResetFence();
