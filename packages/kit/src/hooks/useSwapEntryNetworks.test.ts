/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { ISwapNetwork } from '@onekeyhq/shared/types/swap/types';

import { useSwapEntryNetworks } from './useSwapEntryNetworks';

const mockFetchSwapNetworks = jest.fn<Promise<ISwapNetwork[]>, []>();
let mockCachedNetworks: ISwapNetwork[] | undefined;
let mockIsReachable: boolean | null = true;
const mockUseNetInfo = jest.fn((_enabled?: boolean) => ({
  isRawInternetReachable: mockIsReachable,
}));

jest.mock('@onekeyhq/components', () => ({
  useNetInfo: (enabled?: boolean) => mockUseNetInfo(enabled),
}));

jest.mock('../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: { fetchSwapNetworks: () => mockFetchSwapNetworks() },
    simpleDb: {
      swapNetworksSort: {
        getRawData: async () =>
          mockCachedNetworks ? { data: mockCachedNetworks } : undefined,
      },
    },
  },
}));
jest.mock('./usePromiseResult', () => {
  const { useEffect, useRef, useState } =
    jest.requireActual<typeof import('react')>('react');
  return {
    // Runs the method once on mount, which is all these cases need.
    usePromiseResult: <T>(method: () => Promise<T>) => {
      const [result, setResult] = useState<T>();
      const methodRef = useRef(method);
      useEffect(() => {
        void methodRef.current().then(setResult);
      }, []);
      return { result };
    },
  };
});

const ethereum: ISwapNetwork = {
  networkId: 'evm--1',
  name: 'Ethereum',
  symbol: 'ETH',
  logoURI: '',
  supportSingleSwap: true,
};
const algorand: ISwapNetwork = {
  ...ethereum,
  networkId: 'algo--4160',
  name: 'Algorand',
  symbol: 'ALGO',
};

const flush = () => act(async () => {});
const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

describe('useSwapEntryNetworks', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockFetchSwapNetworks.mockReset();
    mockUseNetInfo.mockClear();
    mockCachedNetworks = undefined;
    mockIsReachable = true;
  });
  afterEach(() => {
    // Outlive the 30-second share of a successful request.
    jest.advanceTimersByTime(31_000);
    jest.useRealTimers();
  });

  it('tries a failed recheck of the cached catalog again until one succeeds', async () => {
    mockCachedNetworks = [ethereum];
    mockFetchSwapNetworks
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([ethereum, algorand]);
    const { result } = renderHook(() => useSwapEntryNetworks());
    await flush();
    expect(result.current.swapNetworks).toEqual([ethereum]);

    // Entries asking at once share one attempt.
    await act(async () => {
      await Promise.all([
        result.current.refreshSwapNetworks(),
        result.current.refreshSwapNetworks(),
      ]);
    });
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(1);

    await advance(15_000);
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(2);
    expect(result.current.swapNetworks).toEqual([ethereum]);

    await advance(59_000);
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(2);
    await advance(1000);
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(3);
    expect(result.current.swapNetworks).toEqual([ethereum, algorand]);

    // A success ends the retries.
    await advance(600_000);
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(3);
  });

  it('retries at once when the connection comes back', async () => {
    mockCachedNetworks = [ethereum];
    mockFetchSwapNetworks
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue([ethereum, algorand]);
    const { result, rerender } = renderHook(() => useSwapEntryNetworks());
    await flush();
    // Connectivity is not watched until a retry is owed.
    expect(mockUseNetInfo).toHaveBeenLastCalledWith(false);

    mockIsReachable = false;
    await act(async () => {
      await result.current.refreshSwapNetworks();
    });
    expect(mockUseNetInfo).toHaveBeenLastCalledWith(true);

    mockIsReachable = true;
    rerender();
    await flush();
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(2);
    expect(result.current.swapNetworks).toEqual([ethereum, algorand]);
  });

  it('adopts the catalog Swap has just stored', async () => {
    mockCachedNetworks = [ethereum];
    mockFetchSwapNetworks.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useSwapEntryNetworks());
    await flush();
    await act(async () => {
      await result.current.refreshSwapNetworks();
    });
    expect(result.current.swapNetworks).toEqual([ethereum]);

    mockCachedNetworks = [ethereum, algorand];
    await act(async () => {
      appEventBus.emit(EAppEventBusNames.SwapNetworksCatalogUpdated, undefined);
    });
    expect(result.current.swapNetworks).toEqual([ethereum, algorand]);

    // The stored catalog settles the recheck, so no retry is owed.
    await advance(600_000);
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(1);
  });

  it('does not retry a failed check while there is no catalog to rule entries out', async () => {
    mockFetchSwapNetworks.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() =>
      useSwapEntryNetworks({ fetchWhenMissing: false }),
    );
    await flush();

    await act(async () => {
      expect(await result.current.refreshSwapNetworks()).toBeUndefined();
    });
    await advance(600_000);
    expect(mockFetchSwapNetworks).toHaveBeenCalledTimes(1);
  });
});
