/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockIntl = { formatMessage: ({ id }: { id: string }) => id };
jest.mock('react-intl', () => ({ useIntl: () => mockIntl }));

const mockLabelFn = (label: string) => `label:${label}`;
jest.mock('../../../Staking/hooks/useEarnTxLabel', () => ({
  useEarnTxLabel: () => mockLabelFn,
}));

type IMockCall = { method: () => Promise<unknown>; deps: unknown[] };
const mockCalls: IMockCall[] = [];
const mockResults: { main?: unknown; mainKey?: string; address?: unknown } = {};
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (method: () => Promise<unknown>, deps: unknown[]) => {
    mockCalls.push({ method, deps });
    // The vault's address read is the only one with three deps; a list read
    // answers under its key, the last dep, unless a test names another
    return {
      result:
        deps.length === 3
          ? mockResults.address
          : mockResults.main && {
              key: mockResults.mainKey ?? deps.at(-1),
              data: mockResults.main,
            },
      isLoading: false,
      run: jest.fn(),
    };
  },
}));

const mockGetBorrowHistory = jest.fn();
const mockGetStakeHistory = jest.fn();
const mockFetchLocalStakingHistory = jest.fn();
const mockFetchAccountHistory = jest.fn();
const mockGetAccountAddressForApi = jest.fn();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getBorrowHistory: (...args: unknown[]): unknown =>
        mockGetBorrowHistory(...args),
      getStakeHistory: (...args: unknown[]): unknown =>
        mockGetStakeHistory(...args),
      fetchLocalStakingHistory: (...args: unknown[]): unknown =>
        mockFetchLocalStakingHistory(...args),
    },
    serviceHistory: {
      fetchAccountHistory: (...args: unknown[]): unknown =>
        mockFetchAccountHistory(...args),
    },
    serviceAccount: {
      getAccountAddressForApi: (...args: unknown[]): unknown =>
        mockGetAccountAddressForApi(...args),
    },
  },
}));

const mockWorkflowDiagnostic = jest.fn();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    staking: {
      page: {
        workflowDiagnostic: (...args: unknown[]): unknown =>
          mockWorkflowDiagnostic(...args),
      },
    },
  },
}));

const mockBuildLending = jest.fn((_params: unknown) => ({
  sections: [],
  filterItems: [],
}));
const mockBuildVault = jest.fn((_params: unknown) => ({
  sections: [],
  filterItems: [],
}));
jest.mock('./earnHistoryData', () => ({
  buildLendingHistoryData: (params: unknown) => mockBuildLending(params),
  buildVaultHistoryData: (params: unknown) => mockBuildVault(params),
}));

import { act, renderHook } from '@testing-library/react';

import { useLendingHistory, useVaultHistory } from './useEarnHistory';

const lastCall = (depsLength?: number) => {
  const calls = depsLength
    ? mockCalls.filter((call) => call.deps.length === depsLength)
    : mockCalls;
  const call = calls.at(-1);
  expect(call).toBeDefined();
  return call as IMockCall;
};

beforeEach(() => {
  mockCalls.length = 0;
  mockResults.main = undefined;
  mockResults.mainKey = undefined;
  mockResults.address = undefined;
  jest.clearAllMocks();
});

describe('useLendingHistory', () => {
  const params = {
    accountId: 'acc-1',
    networkId: 'evm--1',
    provider: 'aave',
    marketAddress: '0xmarket',
  };

  it('reads nothing without a market', async () => {
    renderHook(() => useLendingHistory({ ...params, marketAddress: '' }));
    await expect(lastCall().method()).resolves.toEqual({
      key: expect.any(String),
      data: { sections: [], filterItems: [] },
    });
    expect(mockGetBorrowHistory).not.toHaveBeenCalled();
    expect(mockFetchAccountHistory).not.toHaveBeenCalled();
  });

  it("reads the market's records under the filter and the wallet's own transactions", async () => {
    mockGetBorrowHistory.mockResolvedValue({ list: [] });
    mockFetchAccountHistory.mockResolvedValue({ txs: [{ id: 'tx' }] });
    const { result } = renderHook(() => useLendingHistory(params));
    expect(result.current.filterType).toBe('all');
    expect(result.current.hideFilter).toBe(false);

    await lastCall().method();
    expect(mockGetBorrowHistory).toHaveBeenCalledWith({
      ...params,
      type: 'all',
    });
    expect(mockFetchAccountHistory).toHaveBeenCalledWith({
      accountId: 'acc-1',
      networkId: 'evm--1',
    });
    expect(mockBuildLending).toHaveBeenCalledWith(
      expect.objectContaining({
        historyResp: { list: [] },
        localTxs: [{ id: 'tx' }],
        provider: 'aave',
        marketAddress: '0xmarket',
        filterType: 'all',
        intl: mockIntl,
      }),
    );
  });

  it("still lists the market's records when the wallet's own can't be read", async () => {
    const error = new Error('db');
    mockGetBorrowHistory.mockResolvedValue({ list: [] });
    mockFetchAccountHistory.mockRejectedValue(error);
    renderHook(() => useLendingHistory(params));
    await lastCall().method();
    expect(mockWorkflowDiagnostic).toHaveBeenCalledWith(
      { flow: 'borrow', step: 'readLocalHistory', networkId: 'evm--1' },
      error,
    );
    expect(mockBuildLending).toHaveBeenCalledWith(
      expect.objectContaining({ localTxs: [] }),
    );
  });

  it('opened on one kind of transaction, reads that kind and hides the filter', async () => {
    mockGetBorrowHistory.mockResolvedValue({ list: [] });
    mockFetchAccountHistory.mockResolvedValue({ txs: [] });
    const { result } = renderHook(() =>
      useLendingHistory({ ...params, type: 'platformBonus' }),
    );
    expect(result.current.filterType).toBe('platformBonus');
    expect(result.current.hideFilter).toBe(true);
    await lastCall().method();
    expect(mockGetBorrowHistory).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'platformBonus' }),
    );
  });
});

describe('useVaultHistory', () => {
  const params = {
    accountId: 'acc-1',
    networkId: 'evm--1',
    symbol: 'USDC',
    provider: 'spark',
    protocolVault: '0xvault',
  };

  it("reads the vault's records, then the wallet's own after refreshing them", async () => {
    const order: string[] = [];
    mockGetStakeHistory.mockResolvedValue({ list: [] });
    mockFetchAccountHistory.mockImplementation(async () => {
      order.push('refresh');
    });
    mockFetchLocalStakingHistory.mockImplementation(async () => {
      order.push('local');
      return [{ decodedTx: { txid: '0xnew' } }];
    });
    const { result } = renderHook(() =>
      useVaultHistory({ ...params, stakeTag: 'spark-usdc' }),
    );
    expect(result.current.hideFilter).toBe(false);
    expect(result.current.rebate).toBeUndefined();

    await lastCall(10).method();
    expect(mockGetStakeHistory).toHaveBeenCalledWith({
      accountId: 'acc-1',
      networkId: 'evm--1',
      symbol: 'USDC',
      provider: 'spark',
      protocolVault: '0xvault',
      type: 'all',
    });
    expect(order).toEqual(['refresh', 'local']);
    expect(mockFetchLocalStakingHistory).toHaveBeenCalledWith({
      accountId: 'acc-1',
      networkId: 'evm--1',
      stakeTag: 'spark-usdc',
    });
    expect(mockBuildVault).toHaveBeenCalledWith(
      expect.objectContaining({
        localItems: [{ decodedTx: { txid: '0xnew' } }],
        filterType: 'all',
        labelFn: mockLabelFn,
        intl: mockIntl,
      }),
    );
  });

  it("reads no local transactions without the vault's tag", async () => {
    mockGetStakeHistory.mockResolvedValue({ list: [] });
    renderHook(() => useVaultHistory(params));
    await lastCall(10).method();
    expect(mockFetchAccountHistory).not.toHaveBeenCalled();
    expect(mockFetchLocalStakingHistory).not.toHaveBeenCalled();
    expect(mockBuildVault).toHaveBeenCalledWith(
      expect.objectContaining({ localItems: undefined }),
    );
    // The address is read for rebates alone
    await expect(lastCall(3).method()).resolves.toBe('');
    expect(mockGetAccountAddressForApi).not.toHaveBeenCalled();
  });

  it("opened on rebates, reads no local transactions and names the account's address", async () => {
    mockGetStakeHistory.mockResolvedValue({ list: [] });
    mockGetAccountAddressForApi.mockResolvedValue('0xabc');
    mockResults.main = { sections: [], filterItems: [], networkId: 'evm--1' };
    mockResults.address = '0xabc';
    const { result } = renderHook(() =>
      useVaultHistory({
        ...params,
        stakeTag: 'spark-usdc',
        filterType: 'rebate',
      }),
    );
    expect(result.current.filterType).toBe('rebate');
    expect(result.current.rebate).toEqual({
      address: '0xabc',
      networkId: 'evm--1',
    });

    await lastCall(10).method();
    expect(mockGetStakeHistory).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'rebate' }),
    );
    expect(mockFetchLocalStakingHistory).not.toHaveBeenCalled();

    await expect(lastCall(3).method()).resolves.toBe('0xabc');
    expect(mockGetAccountAddressForApi).toHaveBeenCalledWith({
      networkId: 'evm--1',
      accountId: 'acc-1',
    });
  });

  it('names the address only under the Rebate filter, once it is read', () => {
    mockResults.main = { sections: [], filterItems: [], networkId: 'evm--1' };
    mockResults.address = '';
    const { result, rerender } = renderHook(() =>
      useVaultHistory({ ...params, filterType: 'rebate' }),
    );
    // Nothing to open before the address is read
    expect(result.current.rebate).toBeUndefined();
    mockResults.address = '0xabc';
    rerender();
    expect(result.current.rebate).toEqual({
      address: '0xabc',
      networkId: 'evm--1',
    });
    // Another filter's rows are not rebates
    act(() => result.current.onFilterTypeChange('stake'));
    expect(result.current.rebate).toBeUndefined();
  });

  it('names the address once the page switches to the Rebate filter', () => {
    mockResults.main = { sections: [], filterItems: [], networkId: 'evm--1' };
    mockResults.address = '0xabc';
    const { result } = renderHook(() => useVaultHistory(params));
    expect(result.current.rebate).toBeUndefined();
    act(() => result.current.onFilterTypeChange('rebate'));
    expect(result.current.rebate).toEqual({
      address: '0xabc',
      networkId: 'evm--1',
    });
  });

  it("shows no list read under another filter's key", () => {
    mockResults.main = { sections: [], filterItems: [], networkId: 'evm--1' };
    mockResults.mainKey = 'another filter';
    const { result } = renderHook(() => useVaultHistory(params));
    expect(result.current.result).toBeUndefined();
  });
});
