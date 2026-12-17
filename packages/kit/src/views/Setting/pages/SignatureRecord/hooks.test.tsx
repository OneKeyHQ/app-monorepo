/** @jest-environment jsdom */

import { useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react';

import type { ISignatureItemQueryParams } from '@onekeyhq/shared/types/signatureRecord';

import { SignatureContext } from './Context';
import { useGetSignatureSections } from './hooks';

let mockFocused = true;
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));

afterEach(() => {
  mockFocused = true;
});

function AllNetworks({ children }: PropsWithChildren) {
  const value = useMemo(() => ({ networkId: 'onekeyall--0' }), []);
  return (
    <SignatureContext.Provider value={value}>
      {children}
    </SignatureContext.Provider>
  );
}

function records(start: number, length: number) {
  return Array.from({ length }, (_, index) => ({
    createdAt: 1_700_000_000_000,
    id: String(start + index),
  }));
}

describe('useGetSignatureSections', () => {
  it('shows a retry state when the first page of a filter fails', async () => {
    const allNetworkId = 'onekeyall--0';
    const ethereumNetworkId = 'evm--1';
    const items = [{ createdAt: Date.now() }];
    let failEthereum = true;
    const method = jest.fn(({ networkId }: ISignatureItemQueryParams) => {
      if (networkId === ethereumNetworkId && failEthereum) {
        return Promise.reject(new Error('query failed'));
      }
      return Promise.resolve(items);
    });
    let setNetworkId: (networkId: string) => void = () => undefined;
    const Wrapper = ({ children }: PropsWithChildren) => {
      const [networkId, setSelectedNetworkId] = useState(allNetworkId);
      setNetworkId = setSelectedNetworkId;
      const value = useMemo(() => ({ networkId }), [networkId]);
      return (
        <SignatureContext.Provider value={value}>
          {children}
        </SignatureContext.Provider>
      );
    };
    const { result } = renderHook(() => useGetSignatureSections(method), {
      wrapper: Wrapper,
    });

    await waitFor(() =>
      expect(result.current.sections[0]?.data).toEqual(items),
    );
    act(() => setNetworkId(ethereumNetworkId));
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
      expect(result.current.hasError).toBe(true);
      expect(result.current.sections).toEqual([]);
    });

    failEthereum = false;
    act(() => result.current.onRetry());
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
      expect(result.current.hasError).toBe(false);
      expect(result.current.sections[0]?.data).toEqual(items);
    });
  });

  it('keeps a new filter loading until its records settle', async () => {
    const allNetworkId = 'onekeyall--0';
    const ethereumNetworkId = 'evm--1';
    const items = [{ createdAt: Date.now() }];
    let resolveEthereum: ((value: typeof items) => void) | undefined;
    const method = jest.fn(({ networkId }: ISignatureItemQueryParams) => {
      if (networkId === ethereumNetworkId) {
        return new Promise<typeof items>((resolve) => {
          resolveEthereum = resolve;
        });
      }
      return Promise.resolve(items);
    });
    let setNetworkId: (networkId: string) => void = () => undefined;
    const Wrapper = ({ children }: PropsWithChildren) => {
      const [networkId, setSelectedNetworkId] = useState(allNetworkId);
      setNetworkId = setSelectedNetworkId;
      const value = useMemo(() => ({ networkId }), [networkId]);
      return (
        <SignatureContext.Provider value={value}>
          {children}
        </SignatureContext.Provider>
      );
    };
    const { result } = renderHook(() => useGetSignatureSections(method), {
      wrapper: Wrapper,
    });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
      expect(result.current.sections[0]?.data).toEqual(items);
    });

    act(() => setNetworkId(ethereumNetworkId));
    expect(result.current.isLoading).toBe(true);
    expect(result.current.sections).toEqual([]);
    await waitFor(() => expect(resolveEthereum).toBeDefined());

    await act(async () => {
      resolveEthereum?.(items);
    });
    expect(result.current.isLoading).toBe(false);
    expect(result.current.sections[0]?.data).toEqual(items);
  });

  it.each(['success', 'failure'])(
    'ignores stale page %s after switching filters',
    async (outcome) => {
      const allNetworkId = 'onekeyall--0';
      const ethereumNetworkId = 'evm--1';
      const items = Array.from({ length: 10 }, (_, index) => ({
        createdAt: Date.now() - index,
      }));
      let resolveSecondPage: ((value: typeof items) => void) | undefined;
      let rejectSecondPage: ((error: Error) => void) | undefined;
      const method = jest.fn((params: ISignatureItemQueryParams) => {
        if (params.networkId === allNetworkId && params.offset === 10) {
          return new Promise<typeof items>((resolve, reject) => {
            resolveSecondPage = resolve;
            rejectSecondPage = reject;
          });
        }
        return Promise.resolve(items);
      });
      let setNetworkId: (networkId: string) => void = () => undefined;
      const Wrapper = ({ children }: PropsWithChildren) => {
        const [networkId, setSelectedNetworkId] = useState(allNetworkId);
        setNetworkId = setSelectedNetworkId;
        const value = useMemo(() => ({ networkId }), [networkId]);
        return (
          <SignatureContext.Provider value={value}>
            {children}
          </SignatureContext.Provider>
        );
      };
      const { result } = renderHook(() => useGetSignatureSections(method), {
        wrapper: Wrapper,
      });

      await waitFor(() => {
        expect(result.current.sections[0]?.data).toHaveLength(10);
      });
      act(() => {
        void result.current.onEndReached();
      });
      await waitFor(() => {
        expect(resolveSecondPage).toBeDefined();
      });

      const callsBeforeFiltering = method.mock.calls.length;
      act(() => setNetworkId(ethereumNetworkId));
      await waitFor(() => {
        expect(result.current.sections[0]?.data).toHaveLength(10);
      });
      expect(
        method.mock.calls
          .slice(callsBeforeFiltering)
          .filter(([params]) => params.networkId === ethereumNetworkId)
          .map(([params]) => params.offset),
      ).toEqual([0]);

      await act(async () => {
        if (outcome === 'success') resolveSecondPage?.([]);
        else rejectSecondPage?.(new Error('stale failure'));
      });
      expect(result.current.sections[0]?.data).toEqual(items);
      expect(result.current.pageFailures).toBe(0);
      expect(result.current.hasError).toBe(false);
      expect(result.current.hasMore).toBe(true);
    },
  );

  it.each([
    { networkId: 'evm--1' },
    { networkId: 'onekeyall--0', searchContent: '0xabc' },
  ])('pages matches without gaps for %j', async (filter) => {
    const items = records(0, 21);
    const method = jest.fn(
      ({ offset = 0, limit = 10 }: ISignatureItemQueryParams) =>
        Promise.resolve(items.slice(offset, offset + limit)),
    );
    const Wrapper = ({ children }: PropsWithChildren) => (
      <SignatureContext.Provider value={filter}>
        {children}
      </SignatureContext.Provider>
    );
    const { result } = renderHook(() => useGetSignatureSections(method), {
      wrapper: Wrapper,
    });

    await waitFor(() => {
      expect(result.current.sections[0]?.data).toEqual(items.slice(0, 10));
    });
    expect(result.current.hasMore).toBe(true);
    await act(() => result.current.onEndReached());
    expect(result.current.sections[0]?.data).toEqual(items.slice(0, 20));
    await act(() => result.current.onEndReached());
    expect(result.current.sections[0]?.data).toEqual(items);
    expect(result.current.hasMore).toBe(false);
    await act(() => result.current.onEndReached());
    expect(method.mock.calls).toEqual(
      [0, 10, 20].map((offset) => [
        {
          networkId: filter.networkId,
          address: filter.searchContent,
          ...(offset > 0 && { afterId: String(offset - 1) }),
          offset,
          limit: 10,
        },
      ]),
    );
  });

  it('deduplicates requests and resumes at the failed offset without gaps', async () => {
    let rejectPage: (error: Error) => void = () => undefined;
    const first = new Promise<ReturnType<typeof records>>(
      (_resolve, reject) => {
        rejectPage = reject;
      },
    );
    const method = jest
      .fn<Promise<ReturnType<typeof records>>, [ISignatureItemQueryParams]>()
      .mockResolvedValueOnce(records(0, 10))
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(records(10, 10))
      .mockResolvedValueOnce(records(20, 3));
    const { result } = renderHook(() => useGetSignatureSections(method), {
      wrapper: AllNetworks,
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.onEndReached();
      expect(result.current.onEndReached()).toBe(pending);
    });
    expect(result.current.isLoading).toBe(true);
    await act(async () => {
      rejectPage(new Error('offline'));
      await pending;
    });
    expect(result.current.pageFailures).toBe(1);
    expect(result.current.sections.flatMap(({ data }) => data)).toEqual(
      records(0, 10),
    );
    expect(result.current.hasError).toBe(false);
    await act(() => result.current.onEndReached());
    expect(result.current.pageFailures).toBe(0);
    await act(() => result.current.onEndReached());
    await act(() => result.current.onEndReached());
    expect(method.mock.calls.map(([params]) => params.offset)).toEqual([
      0, 10, 10, 20,
    ]);
    expect(result.current.sections.flatMap(({ data }) => data)).toEqual(
      records(0, 23),
    );
    expect(result.current.hasMore).toBe(false);
  });

  it('keeps the current offset and rows across consecutive failures', async () => {
    const method = jest.fn(({ offset }: ISignatureItemQueryParams) =>
      offset === 0
        ? Promise.resolve(records(0, 10))
        : Promise.reject(new Error('offline')),
    );
    const { result } = renderHook(() => useGetSignatureSections(method), {
      wrapper: AllNetworks,
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    await act(() => result.current.onEndReached());
    await act(() => result.current.onEndReached());
    expect(result.current.pageFailures).toBe(2);
    expect(result.current.sections.flatMap(({ data }) => data)).toEqual(
      records(0, 10),
    );
    expect(result.current.hasMore).toBe(true);
    expect(method.mock.calls.map(([params]) => params.offset)).toEqual([
      0, 10, 10,
    ]);
  });

  it('defers the first request until focused and blocks pagination while blurred', async () => {
    mockFocused = false;
    const method = jest.fn(() => Promise.resolve(records(0, 10)));
    const { result, rerender } = renderHook(
      () => useGetSignatureSections(method),
      { wrapper: AllNetworks },
    );
    expect(method).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(true);

    mockFocused = true;
    rerender();
    await waitFor(() => expect(result.current.hasMore).toBe(true));

    mockFocused = false;
    rerender();
    await act(() => result.current.onEndReached());
    expect(method).toHaveBeenCalledTimes(1);
  });
});
