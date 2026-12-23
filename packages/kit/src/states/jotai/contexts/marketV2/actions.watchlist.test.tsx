/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';
import { createStore } from 'jotai';

import type { IMarketWatchListItemV2 } from '@onekeyhq/shared/types/market';

import { useWatchListV2Actions } from './actions';
import {
  ProviderJotaiContextMarketV2,
  marketWatchListV2Atom,
  useMarketWatchListV2Atom,
  useMarketWatchListV2MountedAtom,
} from './atoms';

const mockGetWatchList = jest.fn<
  Promise<{ data: IMarketWatchListItemV2[] }>,
  []
>();
const mockAddWatchList = jest.fn<Promise<void>, [unknown]>();
const mockRemoveWatchList = jest.fn<Promise<void>, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      getMarketWatchListV2: () => mockGetWatchList(),
      addMarketWatchListV2: (params: unknown) => mockAddWatchList(params),
      removeMarketWatchListV2: (params: unknown) => mockRemoveWatchList(params),
      syncToPerpsAtom: jest.fn(async () => undefined),
    },
    serviceRookieGuide: {
      recordTaskCompleted: jest.fn(async () => undefined),
    },
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createWrapper() {
  const store = createStore();

  function Wrapper({ children }: { children?: ReactNode }) {
    return (
      <ProviderJotaiContextMarketV2 store={store}>
        {children}
      </ProviderJotaiContextMarketV2>
    );
  }

  return { store, Wrapper };
}

function useWatchListTestHook() {
  const actions = useWatchListV2Actions().current;
  const [watchList] = useMarketWatchListV2Atom();
  return { actions, watchList };
}

const btc: IMarketWatchListItemV2 = {
  chainId: 'btc--0',
  contractAddress: '',
};
const eth: IMarketWatchListItemV2 = {
  chainId: 'evm--1',
  contractAddress: '0x1',
};

describe('marketV2 watchlist actions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetWatchList.mockResolvedValue({ data: [] });
  });

  it('refreshes only after all queued optimistic mutations finish', async () => {
    const firstRequest = deferred<void>();
    const secondRequest = deferred<void>();
    mockAddWatchList
      .mockImplementationOnce(() => firstRequest.promise)
      .mockImplementationOnce(() => secondRequest.promise);

    const { Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));
    mockGetWatchList.mockResolvedValueOnce({ data: [btc, eth] });

    let firstMutation!: Promise<void>;
    let secondMutation!: Promise<void>;
    act(() => {
      firstMutation = result.current.actions.addIntoWatchListV2(btc);
      secondMutation = result.current.actions.addIntoWatchListV2(eth);
    });

    expect(result.current.watchList.data).toEqual([
      expect.objectContaining(btc),
      expect.objectContaining(eth),
    ]);
    await act(async () => {
      firstRequest.resolve();
      await firstMutation;
    });

    expect(mockGetWatchList).toHaveBeenCalledTimes(1);
    expect(result.current.watchList.data).toEqual([
      expect.objectContaining(btc),
      expect.objectContaining(eth),
    ]);

    await act(async () => {
      secondRequest.resolve();
      await secondMutation;
    });
    expect(mockGetWatchList).toHaveBeenCalledTimes(2);
  });

  it('rolls back a failed add after a refresh replaces the optimistic object', async () => {
    const request = deferred<void>();
    const refreshedBtc = { ...btc };
    mockAddWatchList.mockImplementationOnce(() => request.promise);

    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));
    let mutation!: Promise<void>;
    act(() => {
      mutation = result.current.actions.addIntoWatchListV2(btc);
    });
    act(() => {
      store.set(marketWatchListV2Atom(), { data: [refreshedBtc] });
    });
    expect(result.current.watchList.data[0]).toBe(refreshedBtc);

    const error = new Error('add failed');
    await act(async () => {
      request.reject(error);
      await expect(mutation).rejects.toBe(error);
    });
    expect(result.current.watchList.data).toEqual([]);
  });

  it('deduplicates same-token mutations while one is pending', async () => {
    const addRequest = deferred<void>();
    const removeRequest = deferred<void>();
    mockAddWatchList.mockImplementationOnce(() => addRequest.promise);
    mockRemoveWatchList.mockImplementationOnce(() => removeRequest.promise);

    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));

    let add!: Promise<void>;
    let duplicateAdd!: Promise<void>;
    act(() => {
      add = result.current.actions.addIntoWatchListV2(btc);
      duplicateAdd = result.current.actions.addIntoWatchListV2(btc);
    });
    await waitFor(() => expect(mockAddWatchList).toHaveBeenCalledTimes(1));
    const addError = new Error('add failed');
    await act(async () => {
      addRequest.reject(addError);
      await expect(add).rejects.toBe(addError);
      await expect(duplicateAdd).rejects.toBe(addError);
    });
    expect(result.current.watchList.data).toEqual([]);

    act(() => {
      store.set(marketWatchListV2Atom(), { data: [btc] });
    });
    let remove!: Promise<void>;
    let duplicateRemove!: Promise<void>;
    act(() => {
      remove = result.current.actions.removeFromWatchListV2(
        btc.chainId,
        btc.contractAddress,
      );
      duplicateRemove = result.current.actions.removeFromWatchListV2(
        btc.chainId,
        btc.contractAddress,
      );
    });
    await waitFor(() => expect(mockRemoveWatchList).toHaveBeenCalledTimes(1));
    const removeError = new Error('remove failed');
    await act(async () => {
      removeRequest.reject(removeError);
      await expect(remove).rejects.toBe(removeError);
      await expect(duplicateRemove).rejects.toBe(removeError);
    });
    expect(result.current.watchList.data).toEqual([btc]);
  });

  it('queues a remove behind an in-flight add for the same token', async () => {
    const addRequest = deferred<void>();
    const removeRequest = deferred<void>();
    mockAddWatchList.mockImplementationOnce(() => addRequest.promise);
    mockRemoveWatchList.mockImplementationOnce(() => removeRequest.promise);

    const { Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, { wrapper: Wrapper });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));

    let add!: Promise<void>;
    let remove!: Promise<void>;
    act(() => {
      add = result.current.actions.addIntoWatchListV2(btc);
      remove = result.current.actions.removeFromWatchListV2(
        btc.chainId,
        btc.contractAddress,
      );
    });
    await waitFor(() => expect(mockAddWatchList).toHaveBeenCalledTimes(1));
    expect(mockRemoveWatchList).not.toHaveBeenCalled();

    await act(async () => {
      addRequest.resolve();
      await add;
    });
    await waitFor(() => expect(mockRemoveWatchList).toHaveBeenCalledTimes(1));
    expect(result.current.watchList.data).toEqual([]);

    await act(async () => {
      removeRequest.resolve();
      await remove;
    });
  });

  it('queues an add behind an in-flight remove for the same token', async () => {
    const removeRequest = deferred<void>();
    const addRequest = deferred<void>();
    mockRemoveWatchList.mockImplementationOnce(() => removeRequest.promise);
    mockAddWatchList.mockImplementationOnce(() => addRequest.promise);
    mockGetWatchList.mockResolvedValue({ data: [btc] });

    const { store, Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, { wrapper: Wrapper });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));
    act(() => {
      store.set(marketWatchListV2Atom(), { data: [btc] });
    });

    let remove!: Promise<void>;
    let add!: Promise<void>;
    act(() => {
      remove = result.current.actions.removeFromWatchListV2(
        btc.chainId,
        btc.contractAddress,
      );
      add = result.current.actions.addIntoWatchListV2(btc);
    });
    await waitFor(() => expect(mockRemoveWatchList).toHaveBeenCalledTimes(1));
    expect(mockAddWatchList).not.toHaveBeenCalled();

    await act(async () => {
      removeRequest.resolve();
      await remove;
    });
    await waitFor(() => expect(mockAddWatchList).toHaveBeenCalledTimes(1));
    expect(result.current.watchList.data).toEqual([btc]);

    await act(async () => {
      addRequest.resolve();
      await add;
    });
  });
  it('ignores a refresh started before a completed mutation even if its tail refresh fails', async () => {
    const staleRefresh = deferred<{ data: IMarketWatchListItemV2[] }>();
    const { Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, { wrapper: Wrapper });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));
    mockGetWatchList.mockImplementationOnce(() => staleRefresh.promise);
    let refresh!: Promise<unknown>;
    act(() => {
      refresh = result.current.actions.refreshWatchListV2();
    });
    mockAddWatchList.mockResolvedValueOnce(undefined);
    mockGetWatchList.mockRejectedValueOnce(new Error('refresh failed'));
    await act(async () => {
      await result.current.actions.addIntoWatchListV2(btc);
    });
    expect(result.current.watchList.data).toEqual([btc]);
    await act(async () => {
      staleRefresh.resolve({ data: [] });
      await refresh;
    });
    expect(result.current.watchList.data).toEqual([btc]);
  });

  it('does not fetch an authoritative snapshot while a mutation is pending', async () => {
    const request = deferred<void>();
    const { Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, { wrapper: Wrapper });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));
    mockAddWatchList.mockImplementationOnce(() => request.promise);
    let mutation!: Promise<void>;
    act(() => {
      mutation = result.current.actions.addIntoWatchListV2(btc);
    });
    await act(async () => {
      await result.current.actions.refreshWatchListV2();
    });
    expect(mockGetWatchList).toHaveBeenCalledTimes(1);
    await act(async () => {
      request.reject(new Error('write failed'));
      await expect(mutation).rejects.toThrow('write failed');
    });
    expect(result.current.watchList.data).toEqual([]);
  });

  it('adds a perps favorite above the existing favorites', async () => {
    const existing = [
      { ...btc, sortIndex: 5 },
      { ...eth, sortIndex: 6 },
    ];
    mockGetWatchList.mockResolvedValue({ data: existing });
    mockAddWatchList.mockResolvedValue(undefined);
    const { Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, { wrapper: Wrapper });
    await waitFor(() =>
      expect(result.current.watchList.data).toEqual(existing),
    );

    let mutation!: Promise<void>;
    act(() => {
      mutation = result.current.actions.addPerpsIntoWatchListV2('SOL');
    });

    expect(result.current.watchList.data[0]).toEqual(
      expect.objectContaining({ perpsCoin: 'SOL', sortIndex: 4 }),
    );
    expect(mockAddWatchList).toHaveBeenCalledWith(
      expect.objectContaining({
        watchList: [
          expect.objectContaining({ perpsCoin: 'SOL', sortIndex: 4 }),
        ],
      }),
    );
    await act(async () => {
      await mutation;
    });
  });

  it('keeps the watchlist atom reference stable when refresh returns an unchanged snapshot', async () => {
    mockGetWatchList.mockResolvedValue({ data: [] });
    const { Wrapper } = createWrapper();
    const { result } = renderHook(useWatchListTestHook, { wrapper: Wrapper });
    await waitFor(() => expect(result.current.watchList.isMounted).toBe(true));

    const initialEmptyRef = result.current.watchList.data;
    mockGetWatchList.mockResolvedValueOnce({ data: [] });
    await act(async () => {
      await result.current.actions.refreshWatchListV2();
    });
    expect(result.current.watchList.data).toBe(initialEmptyRef);

    mockGetWatchList.mockResolvedValueOnce({ data: [btc] });
    await act(async () => {
      await result.current.actions.refreshWatchListV2();
    });
    const populatedRef = result.current.watchList.data;
    expect(populatedRef).toEqual([btc]);

    mockGetWatchList.mockResolvedValueOnce({ data: [{ ...btc }] });
    await act(async () => {
      await result.current.actions.refreshWatchListV2();
    });
    expect(result.current.watchList.data).toBe(populatedRef);

    mockGetWatchList.mockResolvedValueOnce({ data: [{ ...btc }, eth] });
    await act(async () => {
      await result.current.actions.refreshWatchListV2();
    });
    expect(result.current.watchList.data).not.toBe(populatedRef);
    expect(result.current.watchList.data).toEqual([btc, eth]);

    const zeroAddrWithoutFlag: IMarketWatchListItemV2 = {
      chainId: 'evm--1',
      contractAddress: '0x0000000000000000000000000000000000000000',
      sortIndex: 0,
    };
    const zeroAddrNonNative: IMarketWatchListItemV2 = {
      ...zeroAddrWithoutFlag,
      isNative: false,
    };
    mockGetWatchList.mockResolvedValueOnce({ data: [zeroAddrWithoutFlag] });
    await act(async () => {
      await result.current.actions.refreshWatchListV2();
    });
    const missingFlagRef = result.current.watchList.data;
    expect(missingFlagRef).toEqual([zeroAddrWithoutFlag]);

    mockGetWatchList.mockResolvedValueOnce({ data: [zeroAddrNonNative] });
    await act(async () => {
      await result.current.actions.refreshWatchListV2();
    });
    expect(result.current.watchList.data).not.toBe(missingFlagRef);
    expect(result.current.watchList.data).toEqual([zeroAddrNonNative]);
  });

  it('hydrates once via useMarketWatchListV2MountedAtom without duplicate read on consumer mount or rerenders on data edits', async () => {
    const initialRead = deferred<{ data: IMarketWatchListItemV2[] }>();
    mockGetWatchList.mockImplementationOnce(() => initialRead.promise);

    const { Wrapper } = createWrapper();
    let mountedRenderCount = 0;
    const mountedOnly = renderHook(
      () => {
        mountedRenderCount += 1;
        return useMarketWatchListV2MountedAtom()[0];
      },
      { wrapper: Wrapper },
    );
    expect(mountedOnly.result.current).toBe(false);
    expect(mockGetWatchList).toHaveBeenCalledTimes(1);

    await act(async () => {
      initialRead.resolve({ data: [btc] });
      await Promise.resolve();
    });
    expect(mountedOnly.result.current).toBe(true);
    const rendersAfterHydration = mountedRenderCount;

    const subscribed = renderHook(
      () => ({
        watchList: useMarketWatchListV2Atom()[0],
        actions: useWatchListV2Actions().current,
      }),
      { wrapper: Wrapper },
    );
    expect(subscribed.result.current.watchList.isMounted).toBe(true);
    expect(subscribed.result.current.watchList.data).toEqual([btc]);
    expect(mockGetWatchList).toHaveBeenCalledTimes(1);

    mockGetWatchList.mockResolvedValueOnce({ data: [btc, eth] });
    await act(async () => {
      await subscribed.result.current.actions.refreshWatchListV2();
    });
    expect(subscribed.result.current.watchList.data).toEqual([btc, eth]);
    expect(mountedRenderCount).toBe(rendersAfterHydration);
  });

  it('starts a fresh read when a change-triggered refresh arrives during initial hydration without allowing stale overwrites', async () => {
    const initialRead = deferred<{ data: IMarketWatchListItemV2[] }>();
    const changeRead = deferred<{ data: IMarketWatchListItemV2[] }>();
    mockGetWatchList
      .mockImplementationOnce(() => initialRead.promise)
      .mockImplementationOnce(() => changeRead.promise);

    const { Wrapper } = createWrapper();
    const { result } = renderHook(
      () => ({
        watchList: useMarketWatchListV2Atom()[0],
        actions: useWatchListV2Actions().current,
      }),
      { wrapper: Wrapper },
    );
    expect(result.current.watchList.isMounted).toBe(false);
    expect(mockGetWatchList).toHaveBeenCalledTimes(1);

    let changeRefresh!: Promise<void>;
    act(() => {
      changeRefresh = result.current.actions.refreshWatchListV2();
    });
    expect(mockGetWatchList).toHaveBeenCalledTimes(2);

    // If the newer change-triggered read finishes first, stale INIT must not overwrite it.
    await act(async () => {
      changeRead.resolve({ data: [btc, eth] });
      await changeRefresh;
    });
    expect(result.current.watchList.isMounted).toBe(true);
    expect(result.current.watchList.data).toEqual([btc, eth]);

    await act(async () => {
      initialRead.resolve({ data: [btc] });
      await Promise.resolve();
    });
    expect(result.current.watchList.isMounted).toBe(true);
    expect(result.current.watchList.data).toEqual([btc, eth]);
  });

  it.each(['init-first', 'refresh-fails-first'] as const)(
    'retains the initial mount snapshot when a superseding refresh fails (%s)',
    async (order) => {
      const initialRead = deferred<{ data: IMarketWatchListItemV2[] }>();
      const changeRead = deferred<{ data: IMarketWatchListItemV2[] }>();
      mockGetWatchList
        .mockImplementationOnce(() => initialRead.promise)
        .mockImplementationOnce(() => changeRead.promise);

      const { Wrapper } = createWrapper();
      const { result } = renderHook(
        () => ({
          watchList: useMarketWatchListV2Atom()[0],
          actions: useWatchListV2Actions().current,
        }),
        { wrapper: Wrapper },
      );

      let changeRefresh!: Promise<void>;
      act(() => {
        changeRefresh = result.current.actions.refreshWatchListV2();
      });

      if (order === 'init-first') {
        await act(async () => {
          initialRead.resolve({ data: [btc] });
          await Promise.resolve();
        });
        expect(result.current.watchList.isMounted).toBe(true);
        expect(result.current.watchList.data).toEqual([btc]);

        await act(async () => {
          changeRead.reject(new Error('transient refresh failure'));
          await changeRefresh.catch(() => undefined);
        });
      } else {
        await act(async () => {
          changeRead.reject(new Error('transient refresh failure'));
          await changeRefresh.catch(() => undefined);
        });
        expect(result.current.watchList.isMounted).toBe(false);

        await act(async () => {
          initialRead.resolve({ data: [btc] });
          await Promise.resolve();
        });
      }

      expect(result.current.watchList.isMounted).toBe(true);
      expect(result.current.watchList.data).toEqual([btc]);
    },
  );

  it('completes initial hydration when a superseding refresh is skipped by another store failing write', async () => {
    const saveWrite = deferred<void>();
    const newStoreInitRead = deferred<{ data: IMarketWatchListItemV2[] }>();
    const newStoreChangeRead = deferred<{ data: IMarketWatchListItemV2[] }>();
    mockAddWatchList.mockImplementationOnce(() => saveWrite.promise);
    mockGetWatchList
      .mockResolvedValueOnce({ data: [btc] })
      .mockImplementationOnce(() => newStoreInitRead.promise)
      .mockImplementationOnce(() => newStoreChangeRead.promise);

    const oldContext = createWrapper();
    const oldHook = renderHook(
      () => ({
        watchList: useMarketWatchListV2Atom()[0],
        actions: useWatchListV2Actions().current,
      }),
      { wrapper: oldContext.Wrapper },
    );
    await waitFor(() => {
      expect(oldHook.result.current.watchList.isMounted).toBe(true);
    });

    const newContext = createWrapper();
    const newHook = renderHook(
      () => ({
        watchList: useMarketWatchListV2Atom()[0],
        actions: useWatchListV2Actions().current,
      }),
      { wrapper: newContext.Wrapper },
    );
    expect(newHook.result.current.watchList.isMounted).toBe(false);

    // Start a superseding refresh in the new store before the other store writes.
    let changeRefresh!: Promise<void>;
    act(() => {
      changeRefresh = newHook.result.current.actions.refreshWatchListV2();
    });

    // Another store begins a write that populates shared watchOps and later fails.
    let failingWrite!: Promise<void>;
    act(() => {
      failingWrite = oldHook.result.current.actions.addIntoWatchListV2(eth);
    });
    await waitFor(() => {
      expect(mockAddWatchList).toHaveBeenCalledTimes(1);
    });

    // Superseding refresh resolves while watchOps is non-empty and returns early.
    await act(async () => {
      newStoreChangeRead.resolve({ data: [btc, eth] });
      await changeRefresh;
    });

    // Other store's write fails without emitting a change event.
    await act(async () => {
      saveWrite.reject(new Error('write failed'));
      await failingWrite.catch(() => undefined);
    });

    // Initial INIT still completes hydration so the new store never hangs unready.
    await act(async () => {
      newStoreInitRead.resolve({ data: [btc] });
      await Promise.resolve();
    });
    expect(newHook.result.current.watchList.isMounted).toBe(true);
    expect(newHook.result.current.watchList.data).toEqual([btc]);
  });

  it('resyncs watchlist data when subscribers unmount and remount on a retained store', async () => {
    mockGetWatchList
      .mockResolvedValueOnce({ data: [btc] })
      .mockResolvedValueOnce({ data: [btc, eth] });

    const { Wrapper } = createWrapper();
    const firstMount = renderHook(() => useMarketWatchListV2Atom(), {
      wrapper: Wrapper,
    });
    await waitFor(() => {
      expect(firstMount.result.current[0].isMounted).toBe(true);
      expect(firstMount.result.current[0].data).toEqual([btc]);
    });
    expect(mockGetWatchList).toHaveBeenCalledTimes(1);

    firstMount.unmount();

    const remount = renderHook(() => useMarketWatchListV2Atom(), {
      wrapper: Wrapper,
    });
    // Keeps ready state across remounts while silently resyncing from storage.
    expect(remount.result.current[0].isMounted).toBe(true);
    await waitFor(() => {
      expect(remount.result.current[0].data).toEqual([btc, eth]);
    });
    expect(mockGetWatchList).toHaveBeenCalledTimes(2);
  });

  it('hydrates a recreated store via useMarketWatchListV2MountedAtom even while a previous store write is pending', async () => {
    const saveWrite = deferred<void>();
    mockAddWatchList.mockImplementationOnce(() => saveWrite.promise);
    mockGetWatchList
      .mockResolvedValueOnce({ data: [btc] })
      .mockResolvedValueOnce({ data: [btc] })
      .mockResolvedValueOnce({ data: [btc, eth] });

    const oldContext = createWrapper();
    const oldHook = renderHook(
      () => ({
        watchList: useMarketWatchListV2Atom()[0],
        actions: useWatchListV2Actions().current,
      }),
      { wrapper: oldContext.Wrapper },
    );
    await waitFor(() => {
      expect(oldHook.result.current.watchList.isMounted).toBe(true);
    });

    let pendingWrite!: Promise<void>;
    act(() => {
      pendingWrite = oldHook.result.current.actions.addIntoWatchListV2(eth);
    });
    await waitFor(() => {
      expect(mockAddWatchList).toHaveBeenCalledTimes(1);
    });

    const newContext = createWrapper();
    const newMounted = renderHook(() => useMarketWatchListV2MountedAtom()[0], {
      wrapper: newContext.Wrapper,
    });
    await waitFor(() => {
      expect(newMounted.result.current).toBe(true);
    });

    await act(async () => {
      saveWrite.resolve();
      await pendingWrite;
    });
  });

  it('marks watchlist storage ready when initial mount read fails so UI does not hang', async () => {
    const consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    try {
      mockGetWatchList.mockRejectedValueOnce(new Error('storage failure'));

      const { Wrapper } = createWrapper();
      const mounted = renderHook(() => useMarketWatchListV2MountedAtom()[0], {
        wrapper: Wrapper,
      });
      await waitFor(() => {
        expect(mounted.result.current).toBe(true);
      });
      expect(consoleErrorSpy).toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
