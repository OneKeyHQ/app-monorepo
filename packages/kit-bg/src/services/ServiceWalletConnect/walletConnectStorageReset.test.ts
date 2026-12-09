import { createWalletConnectStorageResetFence } from './walletConnectStorageReset';

describe('WalletConnect storage reset', () => {
  it('drains an accepted write before erasure and ignores later SDK writes', async () => {
    const fence = createWalletConnectStorageResetFence();
    const stored = new Map<string, string>();
    const inFlight = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const write = fence.run(async () => {
      entered.resolve();
      await inFlight.promise;
      stored.set('session', 'old');
    }, undefined);
    await entered.promise;

    fence.isolate();
    const erase = jest.fn(() => stored.clear());
    const cleanup = fence.drain().then(erase);
    const lateWrite = jest.fn(async () => {
      stored.set('session', 'late');
    });
    await fence.run(lateWrite, undefined);
    expect(erase).not.toHaveBeenCalled();

    inFlight.resolve();
    await write;
    await cleanup;
    await fence.run(lateWrite, undefined);
    expect(lateWrite).not.toHaveBeenCalled();
    expect(stored.size).toBe(0);
  });

  it('does not let an old tab write after the pending reset marker clears', async () => {
    const state: { generation: string | undefined; pending: boolean } = {
      generation: undefined,
      pending: false,
    };
    const readState = async () => state;
    const previousTab = createWalletConnectStorageResetFence(readState);
    const write = jest.fn(async () => 'written');
    await expect(previousTab.run(write, 'ignored')).resolves.toBe('written');

    state.generation = 'reset';
    state.pending = true;
    await expect(previousTab.run(write, 'ignored')).resolves.toBe('ignored');

    state.pending = false;
    const newTab = createWalletConnectStorageResetFence(readState);
    await expect(previousTab.run(write, 'ignored')).resolves.toBe('ignored');
    await expect(newTab.run(write, 'ignored')).resolves.toBe('written');
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('does not let a settled write failure stop erasure', async () => {
    const fence = createWalletConnectStorageResetFence();
    const write = fence.run(
      async () => Promise.reject(new Error('storage write failed')),
      undefined,
    );
    fence.isolate();
    await expect(write).rejects.toThrow('storage write failed');
    await expect(fence.drain()).resolves.toBeUndefined();
  });
});
