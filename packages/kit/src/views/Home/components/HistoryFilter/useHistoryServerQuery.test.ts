import { act, renderHook, waitFor } from '@testing-library/react-native';

import type { IAccountHistoryTx } from '@onekeyhq/shared/types/history';

import { useHistoryServerQuery } from './useHistoryServerQuery';

type IPage = {
  txs: IAccountHistoryTx[];
  hasMoreOnChainHistory: boolean;
  next: string | undefined;
};

const mockFetch = jest.fn<Promise<IPage>, [unknown]>();
const mockFilterQueryFailed = jest.fn<void, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHistory: {
      fetchAccountHistory: (params: unknown) => mockFetch(params),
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

type IProps = { tokenIdOnNetwork?: string; refreshKey: string };

function renderQuery(initialProps: IProps) {
  return renderHook(
    (props: IProps) =>
      useHistoryServerQuery({
        enabled: true,
        accountId: 'account',
        networkId: 'evm--1',
        tokenIdOnNetwork: props.tokenIdOnNetwork,
        rangeStart: undefined,
        rangeEnd: undefined,
        filterScam: true,
        filterLowValue: true,
        sourceCurrency: 'usd',
        refreshKey: props.refreshKey,
      }),
    { initialProps },
  );
}

describe('useHistoryServerQuery', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFilterQueryFailed.mockReset();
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
