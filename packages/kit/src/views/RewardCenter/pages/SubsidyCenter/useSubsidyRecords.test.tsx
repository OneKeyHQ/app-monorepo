/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/views/RewardCenter/pages/SubsidyCenter/useSubsidyRecords.test.tsx
*/
import { act, renderHook, waitFor } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import {
  SUBSIDY_PENDING_POLL_INTERVAL,
  clearSubsidyRecordsCache,
  refreshSubsidyRecords,
  useBufferedSubsidyHistory,
  useSubsidyHistoryPage,
  useSubsidyIdentity,
  useSubsidyRecentHistory,
  useSubsidyRecordsRefresh,
  useSubsidySummary,
} from './useSubsidyRecords';

const mockFetchSubsidyHistory: jest.Mock<
  Promise<unknown>,
  unknown[]
> = jest.fn();
const mockFetchSubsidySummary: jest.Mock<
  Promise<unknown>,
  unknown[]
> = jest.fn();
const mockGetAccountNameFromAddress = jest.fn<
  Promise<{ walletName: string; accountName: string }[]>,
  [{ networkId: string; address: string }]
>();
const mockUseOneKeyAuth: jest.Mock<
  { isLoggedIn: boolean; user: { onekeyUserId?: string } },
  []
> = jest.fn();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountNameFromAddress: (params: {
        networkId: string;
        address: string;
      }) => mockGetAccountNameFromAddress(params),
    },
    serviceGas: {
      fetchSubsidyHistory: (...args: unknown[]) =>
        mockFetchSubsidyHistory(...args),
      fetchSubsidySummary: (...args: unknown[]) =>
        mockFetchSubsidySummary(...args),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => mockUseOneKeyAuth(),
}));

// The display currency of the user. The server converts the amounts to it, so
// a change of it asks every query again.
let mockCurrencyId = 'usd';
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [
    { currencyInfo: { id: mockCurrencyId, symbol: mockCurrencyId } },
  ],
}));

// Every subsidy diagnostics line: (method, payload).
const mockSubsidyLog: jest.Mock<void, [string, Record<string, unknown>]> =
  jest.fn();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    reward: {
      subsidy: {
        recordsQuery: (params: Record<string, unknown>) =>
          mockSubsidyLog('recordsQuery', params),
        historyPageLoaded: (params: Record<string, unknown>) =>
          mockSubsidyLog('historyPageLoaded', params),
      },
    },
  },
}));

const tronRecord = {
  id: 'tron_energy:attempt-1',
  kind: 'tron_energy',
  operation: 'free_claim',
  networkId: 'tron--0x2b6653dc',
  address: 'TAddress',
  createdAt: '2026-11-09T01:41:00.000Z',
  resolvedAt: null,
  state: 'supplier_accepted',
  transaction: null,
};

// A sponsored transaction whose settlement is still in the server's queue.
const pendingGaRecord = {
  id: 'ga_sponsorship:intent-1',
  kind: 'ga_sponsorship',
  operation: 'sponsored_transaction',
  networkId: 'evm--56',
  address: '0xabc',
  createdAt: '2026-12-04T06:17:00.000Z',
  resolvedAt: null,
  state: 'settling',
  transaction: { hash: '0xhash', blockNumber: 1 },
  ga: {
    settlementStage: null,
    amountStatus: 'pending',
    userTxFee: null,
    fundingTxFee: null,
    sponsorCostUsd: null,
    netSubsidy: null,
  },
};

const settledGaRecord = {
  ...pendingGaRecord,
  resolvedAt: '2026-12-04T06:21:00.000Z',
  state: 'settled',
  ga: {
    ...pendingGaRecord.ga,
    settlementStage: 'final',
    amountStatus: 'evidenced',
    sponsorCostUsd: { value: '0.08', basis: 'reconcile_time_valuation' },
  },
};

function summaryResponse(sponsorCostUsd: string | null) {
  return {
    contractVersion: 1,
    subjectScope: 'canonical',
    asOf: '2026-12-04T06:17:00.000Z',
    ga: {
      operations: 1,
      sponsoredCount: sponsorCostUsd === null ? 0 : 1,
      evidencedOperations: sponsorCostUsd === null ? 0 : 1,
      feeTotals: [],
      sponsorCostUsd:
        sponsorCostUsd === null
          ? null
          : {
              value: sponsorCostUsd,
              basis: 'reconcile_time_valuation',
              coveredCount: 1,
            },
    },
    tron: { attempts: 0, byState: {} },
  };
}

function historyResponse(overrides: Record<string, unknown> = {}) {
  return {
    contractVersion: 1,
    subjectScope: 'canonical',
    items: [tronRecord],
    nextCursor: null,
    complete: true,
    sources: [],
    total: 1,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetAccountNameFromAddress.mockResolvedValue([]);
  mockCurrencyId = 'usd';
  clearSubsidyRecordsCache();
});

// What the server answers for the settled record in a given display currency.
function convertedGaRecord(currency: string, value: string) {
  return {
    ...settledGaRecord,
    ga: {
      ...settledGaRecord.ga,
      sponsorCostFiat: {
        value,
        currency,
        rate: '7.125',
        rateUpdatedAt: '2026-12-08T09:00:00.000Z',
        basis: 'reconcile_time_usd_at_current_rate',
      },
    },
  };
}

describe('useSubsidyIdentity', () => {
  it('is undefined while signed out', () => {
    mockUseOneKeyAuth.mockReturnValue({ isLoggedIn: false, user: {} });
    expect(renderHook(() => useSubsidyIdentity()).result.current).toBe(
      undefined,
    );
  });

  it('is the OneKey ID of the signed-in user', () => {
    mockUseOneKeyAuth.mockReturnValue({
      isLoggedIn: true,
      user: { onekeyUserId: 'user-a' },
    });
    expect(renderHook(() => useSubsidyIdentity()).result.current).toBe(
      'user-a',
    );
  });
});

describe('useBufferedSubsidyHistory', () => {
  it('follows advancing cursors across empty batches, pausing automatic requests after three', async () => {
    for (const nextCursor of ['a', 'b', 'c']) {
      mockFetchSubsidyHistory.mockResolvedValueOnce(
        historyResponse({ items: [], nextCursor, complete: false }),
      );
    }
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    for (const cursor of ['a', 'b', 'c']) {
      await waitFor(() => expect(result.current.data?.nextCursor).toBe(cursor));
      expect(result.current.data?.hasMore).toBe(true);
      expect(result.current.needsManualLoad).toBe(cursor === 'c');
      act(() => result.current.loadMore());
    }
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe(tronRecord.id),
    );
    expect(result.current.needsManualLoad).toBe(false);
    expect(
      mockFetchSubsidyHistory.mock.calls.slice(1).map(([request]) => request),
    ).toEqual(
      ['a', 'b', 'c'].map((cursor) => ({
        onekeyUserId: 'user-a',
        limit: 50,
        cursor,
      })),
    );
  });

  it('keeps a new cursor after a duplicate-only batch and stops on a repeated cursor', async () => {
    for (const nextCursor of ['a', 'b', 'b']) {
      mockFetchSubsidyHistory.mockResolvedValueOnce(
        historyResponse({ nextCursor }),
      );
    }
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    for (const cursor of ['a', 'b']) {
      await waitFor(() => expect(result.current.data?.nextCursor).toBe(cursor));
      expect(result.current.data?.hasMore).toBe(true);
      act(() => result.current.loadMore());
    }
    await waitFor(() => expect(result.current.data?.hasMore).toBe(false));
    expect(result.current.data?.items).toHaveLength(1);
    expect(result.current.data?.isPartial).toBe(true);
  });

  it('extends the buffer on demand and retries a failed continuation without losing records', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ nextCursor: 'next', total: 2 }),
    );
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await waitFor(() => expect(result.current.data?.hasMore).toBe(true));
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
    mockFetchSubsidyHistory.mockRejectedValueOnce(new Error('offline'));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.isRefreshError).toBe(true));
    expect(result.current.data?.items).toHaveLength(1);
    const second = { ...tronRecord, id: 'second' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [tronRecord, second] }),
    );
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.data?.hasMore).toBe(false));
    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 50,
      cursor: 'next',
    });
    expect(result.current.data?.items.map((item) => item.id)).toEqual([
      tronRecord.id,
      'second',
    ]);
    expect(result.current.data?.total).toBe(2);
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    act(() => result.current.restart());
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1));
    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 50,
      page: undefined,
    });
  });
});

describe('display currency', () => {
  it('asks again when the display currency changes and shows nothing of the other currency meanwhile', async () => {
    const converted = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [settledGaRecord] }),
    );
    mockFetchSubsidyHistory.mockReturnValueOnce(converted.promise);

    const { result, rerender } = renderHook(() =>
      useSubsidyRecentHistory('user-a'),
    );
    await waitFor(() =>
      expect(result.current.data?.items[0].amount).toEqual({
        value: '0.08',
        currency: 'usd',
      }),
    );

    mockCurrencyId = 'cny';
    rerender();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(result.current.data).toBeUndefined();
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      converted.resolve(
        historyResponse({ items: [convertedGaRecord('cny', '0.57')] }),
      );
      await converted.promise;
    });
    await waitFor(() =>
      expect(result.current.data?.items[0].amount).toEqual({
        value: '0.57',
        currency: 'cny',
      }),
    );
  });

  it('paints on reopen only the result cached for the current display currency', async () => {
    mockFetchSubsidySummary.mockResolvedValue(summaryResponse('0.08'));
    const first = renderHook(() => useSubsidySummary('user-a'));
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.unmount();

    // Reopened after a change of currency: the USD totals are not the answer.
    mockCurrencyId = 'cny';
    const second = renderHook(() => useSubsidySummary('user-a'));
    expect(second.result.current.data).toBeUndefined();
    expect(second.result.current.isLoading).toBe(true);
    await waitFor(() => expect(second.result.current.data).toBeDefined());
    second.unmount();

    // Back to the first currency: its result is still there to paint.
    mockCurrencyId = 'usd';
    const third = renderHook(() => useSubsidySummary('user-a'));
    expect(third.result.current.isLoading).toBe(false);
    expect(third.result.current.data?.sponsorCost).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    third.unmount();
  });

  it('starts the desktop list over in the new currency instead of continuing its buffer', async () => {
    const second = { ...settledGaRecord, id: 'second' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [settledGaRecord], nextCursor: 'next' }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [second] }),
    );
    const { result, rerender } = renderHook(() =>
      useBufferedSubsidyHistory('user-a'),
    );
    await waitFor(() => expect(result.current.data?.hasMore).toBe(true));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.data?.items).toHaveLength(2));

    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [convertedGaRecord('cny', '0.57')] }),
    );
    mockCurrencyId = 'cny';
    rerender();
    await waitFor(() =>
      expect(result.current.data?.items.map((item) => item.amount)).toEqual([
        { value: '0.57', currency: 'cny' },
      ]),
    );
    // The first batch again, not the one after the buffered records.
    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 50,
      page: undefined,
    });
  });
});

describe('useSubsidyRecentHistory', () => {
  it('sends nothing while signed out', async () => {
    const { result } = renderHook(() => useSubsidyRecentHistory(undefined));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mockFetchSubsidyHistory).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();
    expect(result.current.isError).toBe(false);
  });

  it('loads the first page once and maps each record to a row', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(historyResponse());

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
    // The member the result is for travels with the request, so the service
    // can refuse to answer it as anyone else.
    expect(mockFetchSubsidyHistory).toHaveBeenCalledWith({
      onekeyUserId: 'user-a',
      limit: 6,
      page: undefined,
    });
    expect(result.current.data).toEqual({
      items: [
        expect.objectContaining({
          id: 'tron_energy:attempt-1',
          titleId: ETranslations.subsidy_free_claim__title,
          statusId: ETranslations.subsidy_claimed__title,
          networkId: 'tron--0x2b6653dc',
        }),
      ],
      isPartial: false,
      hasMore: false,
      total: 1,
    });
  });

  it('labels records by their own network and address, including repeated and missing addresses', async () => {
    const address = '0x1234567890abcdef1234567890abcdef12345678';
    const records = ['evm--1', 'evm--8453', 'evm--1', 'tron--0x2b6653dc'].map(
      (networkId, i) => ({
        ...tronRecord,
        id: String(i),
        networkId,
        address: i === 3 ? null : address,
      }),
    );
    mockFetchSubsidyHistory.mockResolvedValue(
      historyResponse({ items: records }),
    );
    mockGetAccountNameFromAddress.mockImplementation(async ({ networkId }) =>
      networkId === 'evm--1'
        ? [{ walletName: 'Vault', accountName: 'Savings' }]
        : [],
    );

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(
      result.current.data?.items.map(({ accountLabel }) => accountLabel),
    ).toEqual([
      'Vault · Savings',
      '0x123456...345678',
      'Vault · Savings',
      undefined,
    ]);
    expect(mockGetAccountNameFromAddress.mock.calls).toEqual([
      [{ networkId: 'evm--1', address }],
      [{ networkId: 'evm--8453', address }],
    ]);
  });

  it('shows the first named account in wallet priority order when multiple wallets match', async () => {
    const address = '0x1234567890abcdef1234567890abcdef12345678';
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [{ ...tronRecord, address }] }),
    );
    mockGetAccountNameFromAddress.mockResolvedValueOnce([
      { walletName: 'Hardware', accountName: '' },
      { walletName: 'HD', accountName: 'Savings' },
      { walletName: 'Imported', accountName: 'Account 1' },
    ]);
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() =>
      expect(result.current.data?.items[0].accountLabel).toBe('HD · Savings'),
    );
  });

  it('keeps a record when its local display metadata cannot be loaded', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(historyResponse());
    mockGetAccountNameFromAddress.mockRejectedValueOnce(
      new Error('Lookup failed'),
    );
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() =>
      expect(result.current.data?.items[0]).toMatchObject({
        id: tronRecord.id,
        accountLabel: tronRecord.address,
      }),
    );
  });

  it('reports a partial result and a further page separately from empty', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(
      historyResponse({ items: [], complete: false, nextCursor: 'cursor-1' }),
    );

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual({
      items: [],
      isPartial: true,
      hasMore: true,
      nextCursor: 'cursor-1',
      total: 1,
    });
    // A partial page looks like an empty one on screen; the log tells them
    // apart.
    expect(mockSubsidyLog).toHaveBeenCalledWith('historyPageLoaded', {
      page: 1,
      limit: expect.any(Number),
      count: 0,
      total: 1,
      isPartial: true,
      hasMore: true,
    });
  });

  it.each([
    ['null', null],
    ['missing', undefined],
  ])('reports an unknown total when the count is %s', async (_name, total) => {
    mockFetchSubsidyHistory.mockResolvedValue(historyResponse({ total }));

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));

    await waitFor(() => expect(result.current.data).toBeDefined());
    // Unknown is not zero: the caller hides the count instead of showing 0.
    expect(result.current.data?.total).toBeNull();
  });

  it('turns a failed query into an error state that a reload clears', async () => {
    mockFetchSubsidyHistory.mockRejectedValueOnce(new Error('90801'));
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();

    act(() => result.current.reload());

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.isError).toBe(false);
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
  });

  it('keeps the list on screen while a reload is in flight, then replaces it', async () => {
    const refreshed = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    mockFetchSubsidyHistory.mockReturnValueOnce(refreshed.promise);

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(result.current.data).toBeDefined());

    act(() => result.current.reload());

    // No skeleton flash: the first page stays visible during the refresh.
    expect(result.current.isLoading).toBe(false);
    expect(result.current.data?.items).toHaveLength(1);

    await act(async () => {
      refreshed.resolve(
        historyResponse({
          items: [{ ...tronRecord, id: 'tron_energy:attempt-2' }, tronRecord],
        }),
      );
      await refreshed.promise;
    });

    await waitFor(() => expect(result.current.data?.items).toHaveLength(2));
    expect(result.current.data?.items[0].id).toBe('tron_energy:attempt-2');
  });

  it('keeps the list when a reload fails and reports it as not refreshed', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    mockFetchSubsidyHistory.mockRejectedValueOnce(new Error('90804'));

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.isRefreshError).toBe(false);

    await act(async () => {
      result.current.reload();
    });

    await waitFor(() => expect(result.current.isRefreshError).toBe(true));
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(result.current.isError).toBe(false);
    expect(result.current.isFetching).toBe(false);
    expect(result.current.data?.items).toHaveLength(1);
    // The list still shows records, so the failed refresh is only in the log.
    expect(mockSubsidyLog).toHaveBeenCalledWith(
      'recordsQuery',
      expect.objectContaining({
        scope: 'history-recent',
        phase: 'failed',
        isReload: true,
      }),
    );
    // The scope names the query, never the member it was made for.
    expect(
      JSON.stringify(
        mockSubsidyLog.mock.calls.map(
          ([method, { error: _error, ...rest }]) => [method, rest],
        ),
      ),
    ).not.toContain('user-a');
  });

  // The case that matters: an empty history, a successful claim, and a
  // refresh that fails. The empty result must not read as "no records".
  it('reports a failed refresh after an issuance and clears it once a retry succeeds', async () => {
    const retried = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [], total: 0 }),
    );
    mockFetchSubsidyHistory.mockRejectedValueOnce(new Error('90804'));
    mockFetchSubsidyHistory.mockReturnValueOnce(retried.promise);

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(result.current.data).toBeDefined());

    await act(async () => {
      refreshSubsidyRecords('user-a');
    });
    await waitFor(() => expect(result.current.isRefreshError).toBe(true));
    expect(result.current.data?.items).toHaveLength(0);

    act(() => result.current.reload());
    // The retry stays on screen, as loading, until its response arrives.
    expect(result.current.isRefreshError).toBe(true);
    expect(result.current.isFetching).toBe(true);

    await act(async () => {
      retried.resolve(historyResponse());
      await retried.promise;
    });
    await waitFor(() => expect(result.current.isRefreshError).toBe(false));
    expect(result.current.data?.items).toHaveLength(1);
  });

  it('reports a cached result whose refresh failed on reopen', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    mockFetchSubsidyHistory.mockRejectedValueOnce(new Error('90804'));

    const first = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.unmount();

    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    expect(result.current.data?.items).toHaveLength(1);
    expect(result.current.isRefreshError).toBe(false);
    await waitFor(() => expect(result.current.isRefreshError).toBe(true));
    expect(result.current.isError).toBe(false);
    expect(result.current.data?.items).toHaveLength(1);
  });

  it('paints the last result at once on reopen and refreshes behind it', async () => {
    const refreshed = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    mockFetchSubsidyHistory.mockReturnValueOnce(refreshed.promise);

    const first = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.unmount();

    // Reopening the page: no placeholder frame, so nothing reflows.
    const second = renderHook(() => useSubsidyRecentHistory('user-a'));
    expect(second.result.current.isLoading).toBe(false);
    expect(second.result.current.data?.items).toHaveLength(1);
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);

    await act(async () => {
      refreshed.resolve(historyResponse({ items: [] }));
      await refreshed.promise;
    });
    await waitFor(() =>
      expect(second.result.current.data?.items).toHaveLength(0),
    );
  });

  it('never paints the cached records of another user', async () => {
    const pending = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    mockFetchSubsidyHistory.mockReturnValueOnce(pending.promise);

    const first = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.unmount();

    const second = renderHook(() => useSubsidyRecentHistory('user-b'));
    expect(second.result.current.data).toBeUndefined();
    expect(second.result.current.isLoading).toBe(true);
    second.unmount();
  });

  it('caches nothing for a session without a OneKey ID', async () => {
    mockUseOneKeyAuth.mockReturnValue({ isLoggedIn: true, user: {} });
    const identity = renderHook(() => useSubsidyIdentity()).result.current;
    mockFetchSubsidyHistory.mockResolvedValue(historyResponse());

    const first = renderHook(() => useSubsidyRecentHistory(identity));
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    expect(mockFetchSubsidyHistory).toHaveBeenCalledWith(
      expect.objectContaining({ onekeyUserId: undefined }),
    );
    first.unmount();

    const second = renderHook(() => useSubsidyRecentHistory(identity));
    expect(second.result.current.data).toBeUndefined();
    expect(second.result.current.isLoading).toBe(true);
    second.unmount();
  });

  it('shows nothing of the previous user in any render after an account switch', async () => {
    const forUserB = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    mockFetchSubsidyHistory.mockReturnValueOnce(forUserB.promise);
    // Every render, including the one between the identity change and the
    // effect that reacts to it.
    const renders: { identity: string; hasData: boolean; loading: boolean }[] =
      [];

    const { result, rerender } = renderHook(
      ({ identity }: { identity: string }) => {
        const query = useSubsidyRecentHistory(identity);
        renders.push({
          identity,
          hasData: query.data !== undefined,
          loading: query.isLoading,
        });
        return query;
      },
      { initialProps: { identity: 'user-a' } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());

    rerender({ identity: 'user-b' });

    const rendersForUserB = renders.filter((r) => r.identity === 'user-b');
    expect(rendersForUserB.length).toBeGreaterThan(0);
    expect(rendersForUserB.every((r) => !r.hasData && r.loading)).toBe(true);

    await act(async () => {
      forUserB.resolve(historyResponse({ items: [] }));
      await forUserB.promise;
    });
    await waitFor(() => expect(result.current.data?.items).toEqual([]));
  });

  it('drops the records of the previous user after an account switch', async () => {
    const first = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockReturnValueOnce(first.promise);
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [] }),
    );

    const { result, rerender } = renderHook(
      ({ identity }: { identity: string | undefined }) =>
        useSubsidyRecentHistory(identity),
      { initialProps: { identity: 'user-a' } },
    );
    rerender({ identity: 'user-b' });
    await waitFor(() => expect(result.current.data).toBeDefined());

    // The slower response of the first user arrives last and must be ignored.
    await act(async () => {
      first.resolve(historyResponse());
      await first.promise;
    });

    expect(result.current.data?.items).toEqual([]);
  });

  it('clears the records on sign-out', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(historyResponse());

    const { result, rerender } = renderHook(
      ({ identity }: { identity: string | undefined }) =>
        useSubsidyRecentHistory(identity),
      { initialProps: { identity: 'user-a' as string | undefined } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());

    rerender({ identity: undefined });

    // Gone in the same render, not one effect later.
    expect(result.current.data).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
  });

  it('loads again when an issuance is reported', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [], total: 0 }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await waitFor(() => expect(result.current.data?.total).toBe(0));

    act(() => refreshSubsidyRecords('user-a'));

    // The current list stays up while the new one loads.
    expect(result.current.data?.total).toBe(0);
    expect(result.current.isFetching).toBe(true);
    await waitFor(() => expect(result.current.data?.total).toBe(1));
    expect(result.current.isFetching).toBe(false);
  });

  it('ignores an issuance reported for another member', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(historyResponse());
    const { result } = renderHook(() => useSubsidyRecentHistory('user-b'));
    await waitFor(() => expect(result.current.data).toBeDefined());

    // A claim the previous member started before signing out completes now.
    act(() => refreshSubsidyRecords('user-a'));

    expect(result.current.isFetching).toBe(false);
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
  });

  it('starts nothing for a page that was closed before the issuance finished', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(historyResponse());
    const { result, unmount } = renderHook(() =>
      useSubsidyRecentHistory('user-a'),
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    const { reload } = result.current;
    unmount();
    // Whoever is signed in by now would answer a request sent this late.
    mockFetchSubsidyHistory.mockResolvedValue(
      historyResponse({ items: [], total: 0 }),
    );

    act(() => {
      refreshSubsidyRecords('user-a');
      reload();
    });

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
    // The first user's cache still holds the first user's records.
    mockFetchSubsidyHistory.mockReturnValue(new Promise(() => {}));
    const reopened = renderHook(() => useSubsidyRecentHistory('user-a'));
    expect(reopened.result.current.data?.total).toBe(1);
    reopened.unmount();
  });
});

describe('useSubsidyHistoryPage', () => {
  const pageOf = (id: string, overrides: Record<string, unknown> = {}) =>
    historyResponse({ items: [{ ...tronRecord, id }], ...overrides });

  it('sends nothing until the list has been measured', async () => {
    const { result, rerender } = renderHook(
      ({ pageSize }: { pageSize: number | undefined }) =>
        useSubsidyHistoryPage('user-a', { page: 1, pageSize }),
      { initialProps: { pageSize: undefined as number | undefined } },
    );

    expect(result.current.isLoading).toBe(true);
    expect(mockFetchSubsidyHistory).not.toHaveBeenCalled();

    mockFetchSubsidyHistory.mockResolvedValue(pageOf('tron_energy:1'));
    rerender({ pageSize: 7 });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
  });

  it('asks for the plain first page, which carries the total', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(
      pageOf('tron_energy:1', { total: 15 }),
    );

    const { result } = renderHook(() =>
      useSubsidyHistoryPage('user-a', { page: 1, pageSize: 7 }),
    );

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(mockFetchSubsidyHistory).toHaveBeenCalledWith({
      onekeyUserId: 'user-a',
      limit: 7,
      page: undefined,
    });
    expect(result.current.data?.total).toBe(15);
  });

  it('jumps to a page by number and leaves its total undefined', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(
      pageOf('tron_energy:15', { total: undefined }),
    );

    const { result } = renderHook(() =>
      useSubsidyHistoryPage('user-a', { page: 3, pageSize: 7 }),
    );

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(mockFetchSubsidyHistory).toHaveBeenCalledWith({
      onekeyUserId: 'user-a',
      limit: 7,
      page: 3,
    });
    // Later pages omit the total; the first page's value stands.
    expect(result.current.data?.total).toBeUndefined();
  });

  it('keeps the previous page on screen while the next one loads', async () => {
    const next = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockResolvedValueOnce(pageOf('tron_energy:1'));
    mockFetchSubsidyHistory.mockReturnValueOnce(next.promise);

    const { result, rerender } = renderHook(
      ({ page }: { page: number }) =>
        useSubsidyHistoryPage('user-a', { page, pageSize: 7 }),
      { initialProps: { page: 1 } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.isPreviousData).toBe(false);

    rerender({ page: 2 });

    // No blank list between pages; the rows are flagged as the old page.
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isPreviousData).toBe(true);
    expect(result.current.data?.items[0].id).toBe('tron_energy:1');

    await act(async () => {
      next.resolve(pageOf('tron_energy:8', { total: undefined }));
      await next.promise;
    });

    await waitFor(() => expect(result.current.isPreviousData).toBe(false));
    expect(result.current.data?.items[0].id).toBe('tron_energy:8');
  });

  it('shows a retry instead of the previous page when the next page fails', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pageOf('tron_energy:1'));
    mockFetchSubsidyHistory.mockRejectedValueOnce(new Error('90801'));

    const { result, rerender } = renderHook(
      ({ page }: { page: number }) =>
        useSubsidyHistoryPage('user-a', { page, pageSize: 7 }),
      { initialProps: { page: 1 } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());

    rerender({ page: 2 });

    // Page 1's rows under "page 2" would be mislabelled.
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });

  it('returns to a visited page from the cache and refreshes it', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pageOf('tron_energy:1'));
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      pageOf('tron_energy:8', { total: undefined }),
    );
    const refreshed = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockReturnValueOnce(refreshed.promise);

    const { result, rerender } = renderHook(
      ({ page }: { page: number }) =>
        useSubsidyHistoryPage('user-a', { page, pageSize: 7 }),
      { initialProps: { page: 1 } },
    );
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:1'),
    );
    rerender({ page: 2 });
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:8'),
    );

    rerender({ page: 1 });

    expect(result.current.isPreviousData).toBe(false);
    expect(result.current.data?.items[0].id).toBe('tron_energy:1');
    // Painted from the cache, but not settled: the list must not act on it
    // (an empty cached page is not proof that the page is past the end).
    expect(result.current.isFetching).toBe(true);
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
    await act(async () => {
      refreshed.resolve(pageOf('tron_energy:0'));
      await refreshed.promise;
    });
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:0'),
    );
    expect(result.current.isFetching).toBe(false);
  });

  it('forgets cached pages after an issuance and leaves the reload to the list', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pageOf('tron_energy:1'));
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      pageOf('tron_energy:8', { total: undefined }),
    );
    const { result, rerender } = renderHook(
      ({ page }: { page: number }) =>
        useSubsidyHistoryPage('user-a', { page, pageSize: 7 }),
      { initialProps: { page: 1 } },
    );
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:1'),
    );
    rerender({ page: 2 });
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:8'),
    );

    act(() => refreshSubsidyRecords('user-a'));

    // The list decides which page to load (it returns to page 1), so the
    // hook sends nothing by itself.
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    const fresh = deferred<ReturnType<typeof historyResponse>>();
    mockFetchSubsidyHistory.mockReturnValueOnce(fresh.promise);
    rerender({ page: 1 });
    // Page 1 was cached before the issuance; that copy is gone, so page 2
    // stays up (dimmed) instead of a first page that misses the new record.
    expect(result.current.isPreviousData).toBe(true);
    await act(async () => {
      fresh.resolve(pageOf('tron_energy:0'));
      await fresh.promise;
    });
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:0'),
    );
  });

  it('keeps the cached pages of a member when another member is issued a subsidy', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pageOf('tron_energy:1'));
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      pageOf('tron_energy:8', { total: undefined }),
    );
    const { result, rerender } = renderHook(
      ({ page }: { page: number }) =>
        useSubsidyHistoryPage('user-b', { page, pageSize: 7 }),
      { initialProps: { page: 1 } },
    );
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:1'),
    );
    rerender({ page: 2 });
    await waitFor(() =>
      expect(result.current.data?.items[0].id).toBe('tron_energy:8'),
    );

    act(() => refreshSubsidyRecords('user-a'));

    mockFetchSubsidyHistory.mockReturnValueOnce(new Promise(() => {}));
    rerender({ page: 1 });
    // This member's pages did not move: page 1 is painted from the cache.
    expect(result.current.isPreviousData).toBe(false);
    expect(result.current.data?.items[0].id).toBe('tron_energy:1');
  });

  it('starts over when the page size changes', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pageOf('tron_energy:1'));

    const { result, rerender } = renderHook(
      ({ pageSize }: { pageSize: number }) =>
        useSubsidyHistoryPage('user-a', { page: 1, pageSize }),
      { initialProps: { pageSize: 7 } },
    );
    await waitFor(() => expect(result.current.data).toBeDefined());

    rerender({ pageSize: 6 });

    await waitFor(() =>
      expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
        onekeyUserId: 'user-a',
        limit: 6,
        page: undefined,
      }),
    );
  });
});

describe('useSubsidyRecordsRefresh', () => {
  it('answers only the issuances of the member it is mounted for', () => {
    const listener = jest.fn();
    const { rerender, unmount } = renderHook(
      ({ identity }: { identity: string | undefined }) =>
        useSubsidyRecordsRefresh(identity, listener),
      { initialProps: { identity: 'user-b' as string | undefined } },
    );

    refreshSubsidyRecords('user-a');
    expect(listener).not.toHaveBeenCalled();
    refreshSubsidyRecords('user-b');
    expect(listener).toHaveBeenCalledTimes(1);

    // The page stays mounted across an account switch.
    rerender({ identity: 'user-a' });
    refreshSubsidyRecords('user-b');
    expect(listener).toHaveBeenCalledTimes(1);
    refreshSubsidyRecords('user-a');
    expect(listener).toHaveBeenCalledTimes(2);

    // Signed out: an issuance without a member reaches nobody.
    rerender({ identity: undefined });
    refreshSubsidyRecords(undefined);
    refreshSubsidyRecords('user-a');
    expect(listener).toHaveBeenCalledTimes(2);

    rerender({ identity: 'user-a' });
    unmount();
    refreshSubsidyRecords('user-a');
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('useSubsidySummary', () => {
  it('maps the totals of the signed-in user', async () => {
    mockFetchSubsidySummary.mockResolvedValue({
      contractVersion: 1,
      subjectScope: 'canonical',
      asOf: '2026-11-18T00:00:00.000Z',
      ga: {
        operations: 2,
        sponsoredCount: 2,
        evidencedOperations: 1,
        feeTotals: [],
        sponsorCostUsd: {
          value: '0.2',
          basis: 'reconcile_time_valuation',
          coveredCount: 1,
        },
      },
      tron: { attempts: 1, byState: { supplier_accepted: 1 } },
    });

    const { result } = renderHook(() => useSubsidySummary('user-a'));

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data).toEqual({
      sponsorCost: { value: '0.2', currency: 'usd' },
      gaSettledCount: 2,
      tronAcceptedCount: 1,
    });
  });

  it('reports a failed summary so the totals are not shown as zero', async () => {
    mockFetchSubsidySummary.mockRejectedValue(new Error('90802'));

    const { result } = renderHook(() => useSubsidySummary('user-a'));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.data).toBeUndefined();
  });
});

// The server settles a record without telling the App, so a list that shows
// a pending one asks again once a minute until none is left.
describe('pending record poll', () => {
  const pendingHistory = () =>
    historyResponse({ items: [pendingGaRecord], total: 1 });
  const settledHistory = () =>
    historyResponse({ items: [settledGaRecord], total: 1 });

  // Lets the responses that are already resolved reach the hooks.
  const flush = () => act(() => jest.advanceTimersByTimeAsync(0));
  const waitOnePoll = () =>
    act(() => jest.advanceTimersByTimeAsync(SUBSIDY_PENDING_POLL_INTERVAL));

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks again every minute until the settlement shows its amount', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(settledHistory());
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();
    expect(result.current.data?.items[0].statusId).toBe(
      ETranslations.subsidy_settling__title,
    );

    // Nothing before the minute is over.
    await act(() =>
      jest.advanceTimersByTimeAsync(SUBSIDY_PENDING_POLL_INTERVAL - 1),
    );
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);

    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(result.current.data?.items[0].statusId).toBe(
      ETranslations.subsidy_settling__title,
    );

    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(result.current.data?.items[0].statusId).toBeUndefined();

    // Settled: the poll is over.
    await waitOnePoll();
    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
  });

  it('never polls a list without a pending record', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(settledHistory());
    mockFetchSubsidySummary.mockResolvedValue(summaryResponse('0.08'));
    renderHook(() => {
      useSubsidyRecentHistory('user-a');
      useSubsidySummary('user-a');
    });
    await flush();

    await waitOnePoll();
    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(1);
  });

  it('shows no loading state while a poll is in flight', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    const poll = deferred<unknown>();
    mockFetchSubsidyHistory.mockReturnValueOnce(poll.promise);
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();

    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(result.current.isFetching).toBe(false);
    expect(result.current.isLoading).toBe(false);
    await act(async () => {
      poll.resolve(settledHistory());
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
  });

  it('changes nothing when a poll fails and asks again a minute later', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockRejectedValueOnce(new Error('rate limited'));
    mockFetchSubsidyHistory.mockResolvedValueOnce(settledHistory());
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();
    const before = result.current.data;

    await waitOnePoll();

    // Nobody asked for this request: no retry notice, no error state.
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(result.current.data).toBe(before);
    expect(result.current.isRefreshError).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(mockSubsidyLog).toHaveBeenCalledWith(
      'recordsQuery',
      expect.objectContaining({ phase: 'failed', isPoll: true }),
    );

    await waitOnePoll();
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
  });

  it('refreshes the totals together with the records', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(settledHistory());
    mockFetchSubsidySummary.mockResolvedValueOnce(summaryResponse(null));
    mockFetchSubsidySummary.mockResolvedValueOnce(summaryResponse('0.08'));
    const { result } = renderHook(() => ({
      history: useSubsidyRecentHistory('user-a'),
      summary: useSubsidySummary('user-a'),
    }));
    await flush();
    expect(result.current.summary.data?.sponsorCost).toEqual({ value: '0' });

    await waitOnePoll();

    expect(result.current.summary.data).toEqual(
      expect.objectContaining({
        sponsorCost: { value: '0.08', currency: 'usd' },
        gaSettledCount: 1,
      }),
    );
    expect(result.current.summary.isFetching).toBe(false);
  });

  it('leaves totals that failed to load to their own retry', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    mockFetchSubsidySummary.mockRejectedValue(new Error('90802'));
    const { result } = renderHook(() => ({
      history: useSubsidyRecentHistory('user-a'),
      summary: useSubsidySummary('user-a'),
    }));
    await flush();
    expect(result.current.summary.isError).toBe(true);

    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(1);
    expect(result.current.summary.isError).toBe(true);
  });

  it('polls once a minute when the overview and the full list are both open', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    renderHook(() => {
      useSubsidyRecentHistory('user-a');
      useSubsidyHistoryPage('user-a', { page: 1, pageSize: 8 });
    });
    await flush();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);

    await waitOnePoll();

    // One request per list, not one per list and per timer.
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(4);
  });

  it('keeps the page of the full list in place', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    const { result } = renderHook(() =>
      useSubsidyHistoryPage('user-a', { page: 2, pageSize: 8 }),
    );
    await flush();

    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 8,
      page: 2,
    });
    expect(result.current.isPreviousData).toBe(false);
  });

  it('does not take the place of a reload that is in flight', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    const reload = deferred<unknown>();
    mockFetchSubsidyHistory.mockReturnValueOnce(reload.promise);
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();
    act(() => result.current.reload());

    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    await act(async () => {
      reload.resolve(settledHistory());
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(result.current.isFetching).toBe(false);
  });

  it('polls only the records of the member who has a pending one', async () => {
    mockFetchSubsidyHistory.mockImplementation(async (params) =>
      (params as { onekeyUserId?: string }).onekeyUserId === 'user-a'
        ? pendingHistory()
        : settledHistory(),
    );
    renderHook(() => {
      useSubsidyRecentHistory('user-a');
    });
    renderHook(() => {
      useSubsidyRecentHistory('user-b');
    });
    await flush();

    await waitOnePoll();

    const polledFor = mockFetchSubsidyHistory.mock.calls
      .slice(2)
      .map(([params]) => (params as { onekeyUserId?: string }).onekeyUserId);
    expect(polledFor).toEqual(['user-a']);
  });

  it('keeps the complete rows and keeps asking when a poll answers with a partial list', async () => {
    // The source of the pending record fails for one poll.
    const partialHistory = () =>
      historyResponse({ items: [], complete: false, total: null });
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(partialHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(settledHistory());
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();
    const before = result.current.data;

    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(result.current.data).toBe(before);
    expect(result.current.data?.isPartial).toBe(false);
    expect(mockSubsidyLog).toHaveBeenCalledWith(
      'recordsQuery',
      expect.objectContaining({ phase: 'skipped', isPoll: true }),
    );

    await waitOnePoll();
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });

    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
  });

  it('does not cache the partial list of a poll', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValue(
      historyResponse({ items: [], complete: false, total: null }),
    );
    const first = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();
    await waitOnePoll();
    first.unmount();

    const reopened = renderHook(() => useSubsidyRecentHistory('user-a'));

    expect(reopened.result.current.data?.isPartial).toBe(false);
    expect(reopened.result.current.data?.items).toHaveLength(1);
  });

  it('still shows the partial list of a retry', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [], complete: false, total: null }),
    );
    const { result } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();

    act(() => result.current.reload());
    await flush();

    expect(result.current.data?.isPartial).toBe(true);
  });

  it('keeps asking for the totals when their poll fails as the last record settles', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValue(settledHistory());
    mockFetchSubsidySummary.mockResolvedValueOnce(summaryResponse(null));
    mockFetchSubsidySummary.mockRejectedValueOnce(new Error('rate limited'));
    mockFetchSubsidySummary.mockResolvedValueOnce(summaryResponse('0.08'));
    const { result } = renderHook(() => ({
      history: useSubsidyRecentHistory('user-a'),
      summary: useSubsidySummary('user-a'),
    }));
    await flush();

    await waitOnePoll();

    // The record shows its amount, the totals do not count it yet: silent,
    // but not final.
    expect(result.current.history.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(result.current.summary.data?.sponsorCost).toEqual({ value: '0' });
    expect(result.current.summary.isRefreshError).toBe(false);

    await waitOnePoll();
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(3);
    expect(result.current.summary.data?.sponsorCost).toEqual({
      value: '0.08',
      currency: 'usd',
    });

    // Everything agrees again: the poll is over.
    const historyCalls = mockFetchSubsidyHistory.mock.calls.length;
    await waitOnePoll();
    await waitOnePoll();
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(3);
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(historyCalls);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('starts no poll for recent records that are not on screen', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    mockFetchSubsidySummary.mockResolvedValue(summaryResponse(null));
    const { result } = renderHook(() => ({
      history: useSubsidyRecentHistory('user-a', { isShown: false }),
      summary: useSubsidySummary('user-a'),
    }));
    await flush();
    // The total of the hidden records is still loaded.
    expect(result.current.history.data?.total).toBe(1);

    await waitOnePoll();
    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('starts the poll once the recent records come on screen', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    const { rerender } = renderHook(
      ({ isShown }: { isShown: boolean }) =>
        useSubsidyRecentHistory('user-a', { isShown }),
      { initialProps: { isShown: false } },
    );
    await flush();

    rerender({ isShown: true });
    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
  });

  it('refreshes recent records that are not on screen with the poll of a list that is', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    renderHook(() => {
      useSubsidyRecentHistory('user-a', { isShown: false });
      useSubsidyHistoryPage('user-a', { page: 1, pageSize: 8 });
    });
    await flush();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);

    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(4);
  });

  // The wide page: the recent records are loaded for their count only, so
  // their pending record starts no poll. It settles before the member opens
  // the full list.
  it('refreshes the totals once when a list loads a settlement the hidden records missed', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValue(settledHistory());
    mockFetchSubsidySummary.mockResolvedValueOnce(summaryResponse(null));
    mockFetchSubsidySummary.mockResolvedValue(summaryResponse('0.08'));
    const overview = renderHook(() => ({
      history: useSubsidyRecentHistory('user-a', { isShown: false }),
      summary: useSubsidySummary('user-a'),
    }));
    await flush();
    expect(overview.result.current.summary.data?.sponsorCost).toEqual({
      value: '0',
    });

    const list = renderHook(() =>
      useSubsidyHistoryPage('user-a', { page: 1, pageSize: 8 }),
    );
    await flush();

    expect(list.result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(overview.result.current.summary.data?.sponsorCost).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(overview.result.current.history.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    // The recent records twice, the list once: it is not asked again for
    // what it just loaded.
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(2);

    // Everything agrees: no poll follows.
    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('asks nothing again when a list loads no settlement', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValue(historyResponse());
    mockFetchSubsidySummary.mockResolvedValue(summaryResponse(null));
    renderHook(() => {
      useSubsidyRecentHistory('user-a', { isShown: false });
      useSubsidySummary('user-a');
    });
    await flush();

    // A later page: the pending record is not on it.
    renderHook(() => useSubsidyHistoryPage('user-a', { page: 2, pageSize: 8 }));
    await flush();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('leaves the records of another member alone when a list loads a settlement', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValue(settledHistory());
    mockFetchSubsidySummary.mockResolvedValue(summaryResponse(null));
    renderHook(() => {
      useSubsidyRecentHistory('user-a', { isShown: false });
      useSubsidyRecentHistory('user-b', { isShown: false });
      useSubsidySummary('user-b');
    });
    await flush();

    renderHook(() => useSubsidyHistoryPage('user-a', { page: 1, pageSize: 8 }));
    await flush();

    const lastCalls = mockFetchSubsidyHistory.mock.calls.slice(2);
    expect(lastCalls).toHaveLength(2);
    lastCalls.forEach(([params]) =>
      expect(params).toEqual(
        expect.objectContaining({ onekeyUserId: 'user-a' }),
      ),
    );
    expect(mockFetchSubsidySummary).toHaveBeenCalledTimes(1);
  });

  it('keeps asking for the totals when their refresh after a loaded settlement fails', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValue(settledHistory());
    mockFetchSubsidySummary.mockResolvedValueOnce(summaryResponse(null));
    mockFetchSubsidySummary.mockRejectedValueOnce(new Error('90802'));
    mockFetchSubsidySummary.mockResolvedValue(summaryResponse('0.08'));
    const overview = renderHook(() => ({
      history: useSubsidyRecentHistory('user-a', { isShown: false }),
      summary: useSubsidySummary('user-a'),
    }));
    await flush();

    renderHook(() => useSubsidyHistoryPage('user-a', { page: 1, pageSize: 8 }));
    await flush();
    // Nobody asked for this refresh: its failure shows nothing.
    expect(overview.result.current.summary.data?.sponsorCost).toEqual({
      value: '0',
    });
    expect(overview.result.current.summary.isRefreshError).toBe(false);

    await waitOnePoll();

    expect(overview.result.current.summary.data?.sponsorCost).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    await waitOnePoll();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('polls the desktop list while it shows a pending record', async () => {
    mockFetchSubsidyHistory.mockResolvedValueOnce(pendingHistory());
    mockFetchSubsidyHistory.mockResolvedValueOnce(settledHistory());
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await flush();
    expect(result.current.data?.items[0].statusId).toBe(
      ETranslations.subsidy_settling__title,
    );
    act(() => result.current.setPageRows(result.current.data?.items));

    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 50,
      page: undefined,
    });
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(result.current.isFetching).toBe(false);

    // Settled: the poll is over.
    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
  });

  it('refreshes the newest batch of the desktop list and keeps the batches loaded after it', async () => {
    const older = { ...tronRecord, id: 'older' };
    const newer = { ...tronRecord, id: 'newer' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({
        items: [pendingGaRecord],
        nextCursor: 'next',
        total: 2,
      }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [older] }),
    );
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await flush();
    act(() => result.current.loadMore());
    await flush();
    expect(result.current.data?.items.map((item) => item.id)).toEqual([
      pendingGaRecord.id,
      'older',
    ]);
    act(() => result.current.setPageRows(result.current.data?.items));

    // A record was issued meanwhile, so the newest batch ends earlier now.
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({
        items: [newer, settledGaRecord],
        nextCursor: 'moved',
        total: 3,
      }),
    );
    await waitOnePoll();

    // The newest batch, not the continuation the list loaded last.
    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 50,
      page: undefined,
    });
    expect(result.current.data?.items.map((item) => item.id)).toEqual([
      'newer',
      settledGaRecord.id,
      'older',
    ]);
    expect(result.current.data?.items[1].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(result.current.data?.total).toBe(3);
    // The end of the buffer is still where the list had reached.
    expect(result.current.data?.hasMore).toBe(false);
    expect(result.current.data?.isPartial).toBe(false);

    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
  });

  it('keeps the desktop rows and keeps asking when the newest batch of a poll is partial', async () => {
    const older = { ...tronRecord, id: 'older' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [pendingGaRecord], nextCursor: 'next' }),
    );
    // A later batch that misses records leaves the buffer partial.
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [older], complete: false }),
    );
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await flush();
    act(() => result.current.loadMore());
    await flush();
    const before = result.current.data;
    expect(before?.isPartial).toBe(true);
    act(() => result.current.setPageRows(result.current.data?.items));

    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [], complete: false, total: null }),
    );
    await waitOnePoll();

    expect(result.current.data).toBe(before);
    expect(mockSubsidyLog).toHaveBeenCalledWith(
      'recordsQuery',
      expect.objectContaining({ phase: 'skipped', isPoll: true }),
    );

    // A complete newest batch is shown although the buffer stays partial.
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [settledGaRecord], nextCursor: 'next' }),
    );
    await waitOnePoll();

    expect(result.current.data?.items.map((item) => item.id)).toEqual([
      settledGaRecord.id,
      'older',
    ]);
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(result.current.data?.isPartial).toBe(true);

    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(4);
  });

  it('continues the desktop list from the rows a poll refreshed', async () => {
    const older = { ...tronRecord, id: 'older' };
    const oldest = { ...tronRecord, id: 'oldest' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [pendingGaRecord], nextCursor: 'a' }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [older], nextCursor: 'b' }),
    );
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await flush();
    act(() => result.current.loadMore());
    await flush();
    act(() => result.current.setPageRows(result.current.data?.items));

    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [settledGaRecord], nextCursor: 'a' }),
    );
    await waitOnePoll();
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [oldest] }),
    );
    act(() => result.current.loadMore());
    await flush();

    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 50,
      cursor: 'b',
    });
    expect(result.current.data?.items.map((item) => item.id)).toEqual([
      settledGaRecord.id,
      'older',
      'oldest',
    ]);
    expect(result.current.data?.items[0].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
  });

  it('starts no poll for a pending desktop record on another local page', async () => {
    const settled = { ...tronRecord, id: 'settled' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [settled, pendingGaRecord], total: 2 }),
    );
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await flush();
    // Nothing is on screen until the panel has been laid out.
    expect(jest.getTimerCount()).toBe(0);

    act(() =>
      result.current.setPageRows(result.current.data?.items.slice(0, 1)),
    );
    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);

    // The user turns to the local page that shows the pending record.
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [settled, settledGaRecord], total: 2 }),
    );
    act(() => result.current.setPageRows(result.current.data?.items.slice(1)));
    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(result.current.data?.items[1].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });

    // Settled: the poll is over.
    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('refreshes the later desktop batch that holds a pending record on screen', async () => {
    const olderPending = { ...pendingGaRecord, id: 'older-pending' };
    const olderSettled = { ...settledGaRecord, id: 'older-pending' };
    const oldest = { ...tronRecord, id: 'oldest' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ nextCursor: 'a', total: 3 }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [olderPending], nextCursor: 'b' }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [oldest] }),
    );
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await flush();
    act(() => result.current.loadMore());
    await flush();
    act(() => result.current.loadMore());
    await flush();
    expect(result.current.data?.items.map((item) => item.id)).toEqual([
      tronRecord.id,
      'older-pending',
      'oldest',
    ]);
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);

    // The local page on screen shows the pending record of the second batch.
    act(() => result.current.setPageRows(result.current.data?.items.slice(1)));
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ nextCursor: 'a', total: 3 }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [olderSettled], nextCursor: 'b' }),
    );
    await waitOnePoll();

    // The newest batch and the batch of the pending record, not the third.
    expect(
      mockFetchSubsidyHistory.mock.calls.slice(3).map(([request]) => request),
    ).toEqual([
      { onekeyUserId: 'user-a', limit: 50, page: undefined },
      { onekeyUserId: 'user-a', limit: 50, cursor: 'a' },
    ]);
    // The row is replaced where it is.
    expect(result.current.data?.items.map((item) => item.id)).toEqual([
      tronRecord.id,
      'older-pending',
      'oldest',
    ]);
    expect(result.current.data?.items[1].amount).toEqual({
      value: '0.08',
      currency: 'usd',
    });
    expect(result.current.data?.hasMore).toBe(false);

    // Settled: the poll is over.
    await waitOnePoll();
    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(5);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('asks only for the newest desktop batch while the pending record of a later one is off screen', async () => {
    const olderPending = { ...pendingGaRecord, id: 'older-pending' };
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [pendingGaRecord], nextCursor: 'a', total: 2 }),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [olderPending] }),
    );
    const { result } = renderHook(() => useBufferedSubsidyHistory('user-a'));
    await flush();
    act(() => result.current.loadMore());
    await flush();

    act(() =>
      result.current.setPageRows(result.current.data?.items.slice(0, 1)),
    );
    mockFetchSubsidyHistory.mockResolvedValueOnce(
      historyResponse({ items: [pendingGaRecord], nextCursor: 'a', total: 2 }),
    );
    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(3);
    expect(mockFetchSubsidyHistory).toHaveBeenLastCalledWith({
      onekeyUserId: 'user-a',
      limit: 50,
      page: undefined,
    });
  });

  it('stops when the page is closed', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    const { unmount } = renderHook(() => useSubsidyRecentHistory('user-a'));
    await flush();
    unmount();

    await waitOnePoll();
    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stops on sign-out', async () => {
    mockFetchSubsidyHistory.mockResolvedValue(pendingHistory());
    const { rerender } = renderHook(
      ({ identity }: { identity: string | undefined }) =>
        useSubsidyRecentHistory(identity),
      { initialProps: { identity: 'user-a' as string | undefined } },
    );
    await flush();

    rerender({ identity: undefined });
    await waitOnePoll();

    expect(mockFetchSubsidyHistory).toHaveBeenCalledTimes(1);
  });
});
