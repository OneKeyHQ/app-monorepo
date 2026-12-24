/* eslint-disable import/first */

import { act, renderHook } from '@testing-library/react-native';

import type { IUserFunding } from '@onekeyhq/shared/types/hyperliquid';

const mockRun = jest.fn();
const mockGetUserFundingHistory = jest.fn<
  Promise<IUserFunding[]>,
  [{ accountAddress: string }]
>();
type IMockFundingHistoryResult = {
  accountAddress: string | undefined;
  records: IUserFunding[];
  isError?: boolean;
};
type IMockPromiseResultReturn = {
  result: IMockFundingHistoryResult;
  isLoading: boolean;
  run: typeof mockRun;
  setResult: jest.Mock;
  setStopPolling: jest.Mock;
};
const mockUsePromiseResult = jest.fn<IMockPromiseResultReturn, unknown[]>();
let mockCurrentAccount: { accountAddress?: string } = {
  accountAddress: '0xAbC',
};
const mockLoadTradesHistory = jest.fn<undefined, unknown[]>();
let mockIsPairOverOtherTab = false;
let mockQueryLoading = false;
let mockQueryResult: IMockFundingHistoryResult = {
  accountAddress: '0xabc',
  records: [],
};

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (...args: unknown[]) => mockUsePromiseResult(...args),
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp' }],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsActiveAccountAtom: () => [mockCurrentAccount],
  usePerpsTradesHistoryDataAtom: () => [undefined],
  usePerpsTradesHistoryRefreshHookAtom: () => [{ refreshHook: 0 }],
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
  openUrlInApp: jest.fn(),
}));

jest.mock('../../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getUserFundingHistory: (args: { accountAddress: string }) =>
        mockGetUserFundingHistory(args),
      loadTradesHistory: (...args: unknown[]) => mockLoadTradesHistory(...args),
    },
    serviceHyperliquidSubscription: {
      refreshSubscriptionForUserFills: jest.fn(),
    },
  },
}));

jest.mock('../../../hooks/useListenTabFocusState', () => jest.fn());
jest.mock('../PerpTabLayout/perpTabLayoutState', () => ({
  getIsPerpPairOverOtherTab: () => mockIsPairOverOtherTab,
}));

import useListenTabFocusState from '../../../hooks/useListenTabFocusState';

import {
  usePerpTradesHistory,
  usePerpUserFundingHistory,
} from './usePerpOrderInfoPanel';

const fundingRecord: IUserFunding = {
  time: 1,
  hash: `0x${'1'.repeat(64)}`,
  delta: {
    type: 'funding',
    coin: 'BTC',
    usdc: '1',
    szi: '2',
    fundingRate: '0.0001',
    nSamples: null,
  },
};

describe('usePerpTradesHistory', () => {
  afterEach(() => jest.useRealTimers());

  it.each([
    ['the Perps tab in front', true, false, true],
    ['a pair over another tab', false, true, true],
    ['another tab in front', false, false, false],
  ])('reloads after a fill with %s', async (...args) => {
    const [, isTabInFront, isPairOverOtherTab, isReloaded] = args;
    jest.useFakeTimers();
    mockLoadTradesHistory.mockClear();
    mockIsPairOverOtherTab = isPairOverOtherTab;
    jest
      .mocked(useListenTabFocusState)
      .mockImplementation((_tab, callback) =>
        callback(isTabInFront, false, undefined),
      );
    renderHook(() => usePerpTradesHistory());
    await act(() => jest.advanceTimersByTimeAsync(300));
    const reload = [mockCurrentAccount.accountAddress, { force: true }];
    expect(mockLoadTradesHistory.mock.calls.slice(1)).toEqual(
      isReloaded ? [reload] : [],
    );
  });
});

describe('usePerpUserFundingHistory', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockQueryLoading = false;
    mockCurrentAccount = { accountAddress: '0xAbC' };
    mockQueryResult = {
      accountAddress: '0xabc',
      records: [fundingRecord],
    };
    mockUsePromiseResult.mockImplementation(() => ({
      result: mockQueryResult,
      isLoading: mockQueryLoading,
      run: mockRun,
      setResult: jest.fn(),
      setStopPolling: jest.fn(),
    }));
  });

  it('keeps the account-scoped result while the info-panel tab is inactive', () => {
    const { result, rerender } = renderHook<
      ReturnType<typeof usePerpUserFundingHistory>,
      { isActive: boolean }
    >(({ isActive }) => usePerpUserFundingHistory({ isActive }), {
      initialProps: { isActive: true },
    });

    expect(result.current.accountAddress).toBe('0xabc');
    expect(result.current.records).toEqual([fundingRecord]);
    expect(mockUsePromiseResult.mock.calls.at(-1)?.[1]).toEqual(['0xAbC']);

    rerender({ isActive: false });

    expect(result.current.accountAddress).toBe('0xabc');
    expect(result.current.records).toEqual([fundingRecord]);
    expect(mockUsePromiseResult.mock.calls.at(-1)?.[1]).toEqual(['0xAbC']);
    const inactiveOptions = mockUsePromiseResult.mock.calls.at(-1)?.[2] as {
      overrideIsFocused: (isFocused: boolean) => boolean;
    };
    expect(inactiveOptions.overrideIsFocused(true)).toBe(false);

    rerender({ isActive: true });

    const activeOptions = mockUsePromiseResult.mock.calls.at(-1)?.[2] as {
      overrideIsFocused: (isFocused: boolean) => boolean;
      revalidateOnFocus: boolean;
    };
    expect(activeOptions.overrideIsFocused(true)).toBe(true);
    expect(activeOptions.revalidateOnFocus).toBe(true);
    expect(result.current.records).toEqual([fundingRecord]);
  });

  it('requests the complete funding history for the active account', async () => {
    mockGetUserFundingHistory.mockResolvedValue([fundingRecord]);

    renderHook(() => usePerpUserFundingHistory());

    const queryFn = mockUsePromiseResult.mock.calls.at(-1)?.[0] as
      | (() => Promise<IMockFundingHistoryResult>)
      | undefined;

    expect(queryFn).toBeDefined();
    await expect(queryFn?.()).resolves.toEqual({
      accountAddress: '0xabc',
      records: [fundingRecord],
      isError: false,
    });
    expect(mockGetUserFundingHistory).toHaveBeenCalledWith({
      accountAddress: '0xAbC',
      force: false,
    });
  });

  it('bypasses cached results only for explicit refreshes', async () => {
    mockGetUserFundingHistory.mockResolvedValue([fundingRecord]);
    const { result } = renderHook(() => usePerpUserFundingHistory());
    const queryFn = mockUsePromiseResult.mock.calls.at(
      -1,
    )?.[0] as () => Promise<IMockFundingHistoryResult>;
    await result.current.refresh();
    await queryFn();
    expect(mockGetUserFundingHistory).toHaveBeenLastCalledWith({
      accountAddress: '0xAbC',
      force: true,
    });
    await queryFn();
    expect(mockGetUserFundingHistory).toHaveBeenLastCalledWith({
      accountAddress: '0xAbC',
      force: false,
    });
  });

  it('exposes request failures separately from empty history', async () => {
    mockGetUserFundingHistory.mockRejectedValue(
      new Error('funding history unavailable'),
    );

    renderHook(() => usePerpUserFundingHistory());

    const queryFn = mockUsePromiseResult.mock.calls.at(-1)?.[0] as
      | (() => Promise<IMockFundingHistoryResult>)
      | undefined;

    await expect(queryFn?.()).resolves.toEqual({
      accountAddress: '0xabc',
      records: [],
      isError: true,
    });

    mockQueryResult = {
      accountAddress: '0xabc',
      records: [],
      isError: true,
    };
    const { result } = renderHook(() => usePerpUserFundingHistory());

    expect(result.current.isError).toBe(true);
    expect(result.current.isLoading).toBe(false);
  });

  it('shows loading during retry and restores the error if retry fails', () => {
    mockQueryResult = { accountAddress: '0xabc', records: [], isError: true };
    const { result, rerender } = renderHook(() => usePerpUserFundingHistory());
    void result.current.refresh();
    expect(mockRun).toHaveBeenCalledTimes(1);
    mockQueryLoading = true;
    rerender({});
    expect(result.current.isLoading).toBe(true);
    expect(result.current.isError).toBe(false);
    mockQueryLoading = false;
    rerender({});
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(true);
    mockQueryResult = {
      accountAddress: '0xabc',
      records: [fundingRecord],
      isError: false,
    };
    rerender({});
    expect(result.current.isError).toBe(false);
    expect(result.current.records).toEqual([fundingRecord]);
  });

  it('keeps successful history visible during refresh', () => {
    mockQueryResult.isError = false;
    mockQueryLoading = true;
    const { result } = renderHook(() => usePerpUserFundingHistory());
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(false);
    expect(result.current.records).toEqual([fundingRecord]);
  });

  it('hides the previous account result when the account changes while inactive', () => {
    const { result, rerender } = renderHook<
      ReturnType<typeof usePerpUserFundingHistory>,
      { isActive: boolean }
    >(({ isActive }) => usePerpUserFundingHistory({ isActive }), {
      initialProps: { isActive: true },
    });

    expect(result.current.records).toEqual([fundingRecord]);

    mockCurrentAccount = { accountAddress: '0xDef' };
    rerender({ isActive: false });

    expect(result.current.accountAddress).toBe('0xdef');
    expect(result.current.records).toEqual([]);
    expect(result.current.isLoading).toBe(true);
    expect(mockUsePromiseResult.mock.calls.at(-1)?.[1]).toEqual(['0xDef']);
  });
});
