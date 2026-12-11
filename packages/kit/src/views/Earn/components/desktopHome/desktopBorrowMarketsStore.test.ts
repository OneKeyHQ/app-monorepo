import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import type { IBorrowMarketItem } from '@onekeyhq/shared/types/staking';

import { createDesktopBorrowMarketsStore } from './desktopBorrowMarketsStore';

const market: IBorrowMarketItem = {
  provider: 'aave',
  networkId: 'evm--1',
  marketAddress: '0xabc',
  name: 'Aave',
  logoURI: '',
  network: { networkId: 'evm--1', name: 'Ethereum', logoURI: '' },
};
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function visibility(initial = true) {
  let current = initial;
  const listeners = new Set<(visible: boolean) => void>();
  return {
    getCurrent: () => current,
    subscribe: (listener: (visible: boolean) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (visible: boolean) => {
      current = visible;
      listeners.forEach((listener) => listener(visible));
    },
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('desktop borrow markets store', () => {
  it('shares in-flight reads and stops polling after the last active consumer leaves', async () => {
    const first = deferred<IBorrowMarketItem[]>();
    const fetchMarkets = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue([market]);
    const store = createDesktopBorrowMarketsStore(
      fetchMarkets,
      1000,
      visibility(),
    );
    const leaveA = store.activate();
    const leaveB = store.activate();
    await Promise.resolve();
    expect(fetchMarkets).toHaveBeenCalledTimes(1);
    leaveA();
    first.resolve([market]);
    await first.promise;
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(1000);
    expect(fetchMarkets).toHaveBeenCalledTimes(2);
    leaveB();
    await jest.advanceTimersByTimeAsync(3000);
    expect(fetchMarkets).toHaveBeenCalledTimes(2);
  });

  it('accepts only the latest retry and never lets a superseded result replace it', async () => {
    const first = deferred<IBorrowMarketItem[]>();
    const second = deferred<IBorrowMarketItem[]>();
    const fetchMarkets = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const store = createDesktopBorrowMarketsStore(
      fetchMarkets,
      1000,
      visibility(),
    );
    const leave = store.activate();
    await Promise.resolve();
    const retry = store.retry();
    await Promise.resolve();
    second.resolve([]);
    expect(await retry).toBe(true);
    expect(store.getSnapshot()).toEqual({
      status: 'ready',
      markets: [],
      generation: 1,
      lastAttemptFailed: false,
    });
    first.resolve([market]);
    await first.promise;
    await Promise.resolve();
    expect(store.getSnapshot()).toEqual({
      status: 'ready',
      markets: [],
      generation: 1,
      lastAttemptFailed: false,
    });
    leave();
  });

  it('does not accept an older success when a newer retry fails', async () => {
    const first = deferred<IBorrowMarketItem[]>();
    const second = deferred<IBorrowMarketItem[]>();
    const fetchMarkets = jest
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const store = createDesktopBorrowMarketsStore(
      fetchMarkets,
      1000,
      visibility(),
    );
    const oldRequest = store.retry();
    const newRequest = store.retry();
    first.resolve([market]);
    expect(await oldRequest).toBe(false);
    second.reject(new Error('offline'));
    expect(await newRequest).toBe(false);
    expect(store.getSnapshot()).toEqual({
      status: 'error',
      markets: [],
      generation: 0,
      lastAttemptFailed: true,
    });
  });

  it('does not report an accepted retry after a subscriber starts a newer one', async () => {
    const second = deferred<IBorrowMarketItem[]>();
    const fetchMarkets = jest
      .fn()
      .mockResolvedValueOnce([market])
      .mockReturnValueOnce(second.promise);
    const store = createDesktopBorrowMarketsStore(
      fetchMarkets,
      1000,
      visibility(),
    );
    let newer: Promise<boolean> | undefined;
    const unsubscribe = store.subscribe(() => {
      if (store.getSnapshot().status === 'ready' && !newer) {
        newer = store.retry();
      }
    });
    expect(await store.retry()).toBe(false);
    expect(store.getSnapshot().status).toBe('loading');
    second.resolve([]);
    expect(await newer).toBe(true);
    unsubscribe();
  });

  it('retains previous markets as incomplete on failure and increments the generation on recovery', async () => {
    const fetchMarkets = jest
      .fn()
      .mockResolvedValueOnce([market])
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([market]);
    const store = createDesktopBorrowMarketsStore(
      fetchMarkets,
      1000,
      visibility(),
    );
    expect(await store.retry()).toBe(true);
    const saved = store.getSnapshot().markets;
    expect(await store.retry()).toBe(false);
    expect(store.getSnapshot()).toEqual({
      status: 'error',
      markets: saved,
      generation: 1,
      lastAttemptFailed: true,
    });
    expect(await store.retry()).toBe(true);
    expect(store.getSnapshot().generation).toBe(2);
  });

  it('loads the initial snapshot when activated while hidden, pauses automatic polling, and resumes when visible', async () => {
    const vis = visibility(false);
    const fetchMarkets = jest.fn().mockResolvedValue([market]);
    const store = createDesktopBorrowMarketsStore(fetchMarkets, 1000, vis);
    const leave = store.activate();
    await jest.advanceTimersByTimeAsync(0);
    expect(fetchMarkets).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toEqual({
      status: 'ready',
      markets: [market],
      generation: 1,
      lastAttemptFailed: false,
    });
    // Automatic polling stays paused while hidden even past multiple intervals.
    await jest.advanceTimersByTimeAsync(3000);
    expect(fetchMarkets).toHaveBeenCalledTimes(1);
    expect(await store.retry()).toBe(true);
    await jest.advanceTimersByTimeAsync(3000);
    expect(fetchMarkets).toHaveBeenCalledTimes(2);
    vis.set(true);
    await jest.advanceTimersByTimeAsync(0);
    expect(fetchMarkets).toHaveBeenCalledTimes(3);
    expect(store.getSnapshot().generation).toBe(2);
    vis.set(false);
    await jest.advanceTimersByTimeAsync(3000);
    expect(fetchMarkets).toHaveBeenCalledTimes(3);
    leave();
  });

  it('keeps a generation for equal automatic answers and advances it when market data changes', async () => {
    const changed = { ...market, marketAddress: '0xdef' };
    const changedPairs = {
      ...changed,
      loanPairs: [
        {
          collateralReserveAddress: '0x123',
          borrowReserveAddress: '0x456',
          netApy: '1.5',
          maxLtv: '0.6',
        },
      ],
    };
    const fetchMarkets = jest
      .fn()
      .mockResolvedValueOnce([market])
      .mockResolvedValueOnce([{ ...market, network: { ...market.network } }])
      .mockResolvedValueOnce([changed])
      .mockResolvedValueOnce([changedPairs])
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([changedPairs]);
    const store = createDesktopBorrowMarketsStore(
      fetchMarkets,
      1000,
      visibility(),
    );
    const leave = store.activate();
    await jest.advanceTimersByTimeAsync(0);
    const initial = store.getSnapshot();

    await jest.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().generation).toBe(initial.generation);
    expect(store.getSnapshot().markets).toBe(initial.markets);

    await jest.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().generation).toBe(initial.generation + 1);
    expect(store.getSnapshot().markets).toEqual([changed]);

    await jest.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().generation).toBe(initial.generation + 2);
    expect(store.getSnapshot().markets).toEqual([changedPairs]);

    await jest.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().lastAttemptFailed).toBe(true);
    await jest.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().generation).toBe(initial.generation + 3);
    expect(store.getSnapshot().lastAttemptFailed).toBe(false);
    leave();
  });

  it('reuses an in-flight read after StrictMode-style reconnect and handles synchronous failures', async () => {
    const pending = deferred<IBorrowMarketItem[]>();
    const fetchMarkets = jest
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockImplementationOnce(() => {
        throw new OneKeyLocalError('offline');
      });
    const store = createDesktopBorrowMarketsStore(
      fetchMarkets,
      1000,
      visibility(),
    );
    const leave = store.activate();
    leave();
    const leaveAgain = store.activate();
    await Promise.resolve();
    expect(fetchMarkets).toHaveBeenCalledTimes(1);
    pending.resolve([market]);
    await pending.promise;
    await Promise.resolve();
    expect(await store.retry()).toBe(false);
    expect(store.getSnapshot().status).toBe('error');
    leaveAgain();
  });
});
