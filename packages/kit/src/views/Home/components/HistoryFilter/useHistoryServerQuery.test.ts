import { act, renderHook, waitFor } from '@testing-library/react-native';

import type { ICurrencyItem } from '@onekeyhq/shared/types/currency';
import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import { useHistoryServerQuery } from './useHistoryServerQuery';

type IPage = {
  txs: IAccountHistoryTx[];
  hasMoreOnChainHistory: boolean;
  next: string | undefined;
};

const mockFetch = jest.fn<Promise<IPage>, [unknown]>();
const mockMergeFetch = jest.fn<Promise<IPage>, [unknown]>();
const mockFilterQueryFailed = jest.fn<void, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      fetchAccountHistory: (params: unknown) => mockFetch(params),
      fetchAccountHistoryForMergeDerive: (params: unknown) =>
        mockMergeFetch(params),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    transaction: {
      history: {
        filterQueryFailed: (params: unknown) => mockFilterQueryFailed(params),
      },
    },
  },
}));

// The real module pulls in the app's history and token helpers.
jest.mock('./historyFilterUtils', () => ({
  getHistoryTxTime: (item: { decodedTx: { updatedAt?: number } }) =>
    item.decodedTx.updatedAt ?? 0,
  historyErrorKind: (error: unknown) =>
    error instanceof Error ? error.name : typeof error,
}));

const CURRENCY_MAP: Record<string, ICurrencyItem> = {
  usd: { id: 'usd', unit: '$', name: 'US Dollar', type: ['fiat'], value: '1' },
  eur: { id: 'eur', unit: '€', name: 'Euro', type: ['fiat'], value: '0.9' },
};

function tx(id: string, updatedAt: number) {
  return { id, decodedTx: { updatedAt } } as unknown as IAccountHistoryTx;
}

function page(txs: IAccountHistoryTx[]): IPage {
  return { txs, hasMoreOnChainHistory: false, next: undefined };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type IProps = {
  tokenIdOnNetwork?: string;
  refreshKey: string;
  rangeStart?: number;
  mergeDeriveIndexedAccountId?: string;
};

function renderQuery(initialProps: IProps) {
  return renderHook(
    (props: IProps) =>
      useHistoryServerQuery({
        enabled: true,
        accountId: 'account',
        networkId: 'evm--1',
        mergeDeriveIndexedAccountId: props.mergeDeriveIndexedAccountId,
        tokenIdOnNetwork: props.tokenIdOnNetwork,
        rangeStart: props.rangeStart,
        rangeEnd: undefined,
        filterScam: true,
        filterLowValue: true,
        sourceCurrency: 'eur',
        currencyMap: CURRENCY_MAP,
        refreshKey: props.refreshKey,
      }),
    { initialProps },
  );
}

describe('useHistoryServerQuery', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockMergeFetch.mockReset();
    mockFilterQueryFailed.mockReset();
  });

  it('keeps paging when only the first page holds older saved rows', async () => {
    // The first page mixes in locally saved transactions of any age.
    mockFetch.mockResolvedValueOnce({
      txs: [tx('saved-old', 10), tx('in-range', 300)],
      hasMoreOnChainHistory: true,
      next: 'c1',
    });
    mockFetch.mockResolvedValueOnce(page([tx('page-2', 200)]));
    const { result } = renderQuery({ refreshKey: 'r1', rangeStart: 100 });
    await waitFor(() => expect(result.current.txs).toHaveLength(3));
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        page: 2,
        cursor: 'c1',
        minTimestampMs: 100,
        currencyMap: CURRENCY_MAP,
      }),
    );
  });

  it('follows the merged answer past a derive type that went out of range', async () => {
    mockMergeFetch.mockResolvedValueOnce({
      txs: [tx('in-range', 300)],
      hasMoreOnChainHistory: true,
      next: 'm1',
    });
    // Page 2: one derive type reached an older row, another still has more.
    mockMergeFetch.mockResolvedValueOnce({
      txs: [tx('older', 50), tx('in-range-2', 250)],
      hasMoreOnChainHistory: true,
      next: 'm2',
    });
    mockMergeFetch.mockResolvedValueOnce(page([tx('in-range-3', 150)]));
    const { result } = renderQuery({
      refreshKey: 'r1',
      rangeStart: 100,
      mergeDeriveIndexedAccountId: 'indexed-1',
    });
    await waitFor(() => expect(mockMergeFetch).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(result.current.txs).toHaveLength(4));
    expect(mockMergeFetch.mock.calls[2]?.[0]).toEqual(
      expect.objectContaining({ page: 3, cursor: 'm2' }),
    );
  });

  it('asks the merged history of every derive type when the list merges them', async () => {
    mockMergeFetch.mockResolvedValueOnce(page([tx('legacy', 5)]));
    const { result } = renderQuery({
      refreshKey: 'r1',
      rangeStart: 1,
      mergeDeriveIndexedAccountId: 'indexed-1',
    });
    await waitFor(() => expect(result.current.txs).toHaveLength(1));
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockMergeFetch).toHaveBeenCalledWith(
      expect.objectContaining({
        indexedAccountId: 'indexed-1',
        networkId: 'evm--1',
        minTimestampMs: 1,
      }),
    );
  });

  it('keeps the last answer up while a refresh loads and when it fails', async () => {
    mockFetch.mockResolvedValueOnce(page([tx('a', 2)]));
    const { result, rerender } = renderQuery({
      tokenIdOnNetwork: 'usdc',
      refreshKey: 'r1',
    });
    await waitFor(() => expect(result.current.txs).toHaveLength(1));

    const refresh = deferred<IPage>();
    mockFetch.mockReturnValueOnce(refresh.promise);
    rerender({ tokenIdOnNetwork: 'usdc', refreshKey: 'r2' });
    expect(result.current.loading).toBe(false);
    expect(result.current.txs.map((t) => t.id)).toEqual(['a']);

    await act(async () => {
      refresh.reject(new Error('timeout'));
      await refresh.promise.catch(() => undefined);
    });
    expect(result.current.failed).toBe(false);
    expect(result.current.txs.map((t) => t.id)).toEqual(['a']);
    expect(mockFilterQueryFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'refresh',
        page: 1,
        error: 'Error',
        fallback: 'lastAnswer',
      }),
    );
  });

  it('reports a first request that fails, with no rows', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('offline'));
    const { result } = renderQuery({
      tokenIdOnNetwork: 'usdc',
      refreshKey: 'r1',
    });
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current.txs).toHaveLength(0);
    expect(result.current.loading).toBe(false);
    expect(mockFilterQueryFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: 'initial',
        error: 'TypeError',
        fallback: 'loadedPages',
      }),
    );
  });

  it('asks again after a failure when Load more is pressed', async () => {
    mockFetch.mockRejectedValueOnce(new Error('timeout'));
    const { result } = renderQuery({
      tokenIdOnNetwork: 'usdc',
      refreshKey: 'r1',
    });
    await waitFor(() => expect(result.current.failed).toBe(true));

    mockFetch.mockResolvedValueOnce(page([tx('a', 2)]));
    act(() => result.current.more());
    expect(result.current.loadingMore).toBe(true);
    await waitFor(() => expect(result.current.failed).toBe(false));
    expect(result.current.txs.map((t) => t.id)).toEqual(['a']);
    expect(result.current.loadingMore).toBe(false);
    expect(mockFetch.mock.calls[1]?.[0]).not.toHaveProperty('page');
  });

  it('goes on past the page budget when Load more is pressed', async () => {
    // Every page has one row and points at the next, up to page 9.
    mockFetch.mockImplementation(async (params) => {
      const n = (params as { page?: number }).page ?? 1;
      return {
        txs: [tx(`p${n}`, 1000 - n)],
        hasMoreOnChainHistory: n < 9,
        next: n < 9 ? `c${n}` : undefined,
      };
    });
    const { result } = renderQuery({
      tokenIdOnNetwork: 'usdc',
      refreshKey: 'r1',
    });
    await waitFor(() => expect(result.current.txs).toHaveLength(8));
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.more());
    await waitFor(() => expect(result.current.txs).toHaveLength(9));
    expect(result.current.hasMore).toBe(false);
    expect(mockFetch.mock.calls[8]?.[0]).toEqual(
      expect.objectContaining({ page: 9, cursor: 'c8' }),
    );
  });

  it('asks again as deep as Load more went when the list refreshes', async () => {
    let incoming: IAccountHistoryTx[] = [];
    // Every page has one row and points at the next, up to page 10.
    mockFetch.mockImplementation(async (params) => {
      const n = (params as { page?: number }).page ?? 1;
      return {
        txs: [...(n === 1 ? incoming : []), tx(`p${n}`, 1000 - n)],
        hasMoreOnChainHistory: n < 10,
        next: n < 10 ? `c${n}` : undefined,
      };
    });
    const { result, rerender } = renderQuery({
      tokenIdOnNetwork: 'usdc',
      refreshKey: 'r1',
    });
    await waitFor(() => expect(result.current.txs).toHaveLength(8));
    act(() => result.current.more());
    await waitFor(() => expect(result.current.txs).toHaveLength(10));

    // A new transaction comes in and the list refreshes.
    incoming = [tx('new', 2000)];
    mockFetch.mockClear();
    rerender({ tokenIdOnNetwork: 'usdc', refreshKey: 'r2' });
    await waitFor(() => expect(result.current.txs).toHaveLength(11));
    expect(result.current.txs.map((t) => t.id)).toEqual([
      'new',
      ...Array.from({ length: 10 }, (_, i) => `p${i + 1}`),
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(10);
  });

  it('ignores an answer that arrives after the question changed', async () => {
    const stale = deferred<IPage>();
    mockFetch.mockReturnValueOnce(stale.promise);
    const { result, rerender } = renderQuery({
      tokenIdOnNetwork: 'usdc',
      refreshKey: 'r1',
    });

    mockFetch.mockResolvedValueOnce(page([tx('eth', 5)]));
    rerender({ tokenIdOnNetwork: '', refreshKey: 'r1' });
    await waitFor(() =>
      expect(result.current.txs.map((t) => t.id)).toEqual(['eth']),
    );

    await act(async () => {
      stale.resolve(page([tx('usdc', 9)]));
      await stale.promise;
    });
    expect(result.current.txs.map((t) => t.id)).toEqual(['eth']);
  });
});
