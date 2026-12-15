/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type {
  IEarnAccountPeriod,
  IEarnEarningsPeriod,
  IEarnEarningsResponse,
  IEarnFiat,
  IEarnPositionEarnings,
  IEarnPositionPeriod,
  IEarnTokenFigure,
} from '@onekeyhq/shared/types/earn/portfolioEarnings';

import {
  buildEarnTotalEarnedAccountData,
  getEarnTotalEarnedExcludedProtocols,
} from '../components/EarnTotalEarned/earnTotalEarned.utils';

import {
  getEarnAccountTotalEarned,
  getEarnPositionTotalEarned,
  usePortfolioEarnings,
} from './usePortfolioEarnings';

const mockGetPortfolioEarnings = jest.fn();
const mockCurrency = { id: 'usd', symbol: '$' };

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getPortfolioEarnings: (params: unknown): unknown =>
        mockGetPortfolioEarnings(params),
    },
  },
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: mockCurrency }],
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<Record<string, unknown>>(
    '../../../../../components/src/hooks/useDeferredPromise',
  ),
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
  useNetInfo: () => ({ isRawInternetReachable: true }),
}));

const AS_OF = 1_765_000_000_000;
const AAVE_CORE = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

const fiat = (value: string): IEarnFiat => ({
  fiatValue: value,
  fiatValueUsd: value,
});
const figure = (amount: string): IEarnTokenFigure => ({
  amount,
  ...fiat(amount),
});
const accountPeriod = (value: string): IEarnAccountPeriod => ({
  total: fiat(value),
  yield: fiat(value),
  rewards: fiat('0'),
  loanInterest: fiat('0'),
});
const positionPeriod = (value: string): IEarnPositionPeriod => ({
  total: figure(value),
  yield: figure(value),
  rewards: { ...figure('0'), byToken: [] },
  loanInterest: figure('0'),
});
function periods<T>(
  make: (value: string) => T,
): Record<IEarnEarningsPeriod, T> {
  return {
    '7d': make('0.1'),
    '30d': make('0.5'),
    '365d': make('3'),
    all: make('3.5'),
  };
}

const token = { symbol: 'USDC', address: USDC.toLowerCase(), decimals: 6 };
const supply: IEarnPositionEarnings = {
  networkId: 'evm--1',
  accountAddress: '0xabc',
  provider: 'aave',
  symbol: 'USDC',
  vault: AAVE_CORE.toLowerCase(),
  reserveAddress: USDC.toLowerCase(),
  category: 'lending',
  token,
  status: 'active',
  sources: ['yield'],
  periods: periods(positionPeriod),
};
const vault: IEarnPositionEarnings = {
  networkId: 'evm--1',
  accountAddress: '0xabc',
  provider: 'morpho',
  symbol: 'USDC',
  vault: '0xvault',
  category: 'yield',
  groupIds: ['morpho-usdc'],
  token,
  status: 'syncing',
  sources: ['yield', 'rewards'],
  periods: periods(positionPeriod),
};

function response(
  overrides: Partial<IEarnEarningsResponse> = {},
): IEarnEarningsResponse {
  return {
    methodVersion: 1,
    asOf: AS_OF,
    currency: 'usd',
    fxMethod: 'daily',
    account: {
      periods: periods(accountPeriod),
      sources: ['yield'],
      ratePerDay: fiat('0.01'),
      complete: true,
    },
    positions: [supply, vault],
    coverage: [
      { networkId: 'evm--1', provider: 'Aave', status: 'ok', asOf: AS_OF },
      { networkId: 'evm--1', provider: 'morpho', status: 'stale', asOf: AS_OF },
      {
        networkId: 'evm--1',
        provider: 'pendle',
        status: 'excluded',
        asOf: AS_OF,
        reason: 'fixedRate',
      },
    ],
    errors: [],
    ...overrides,
  };
}

describe('getEarnAccountTotalEarned', () => {
  it("is the account's figures only when the server counts every position", () => {
    const full = response();
    expect(getEarnAccountTotalEarned(full, '$')).toEqual({
      data: buildEarnTotalEarnedAccountData(full.account!, '$'),
      value: '3.5',
      ratePerDay: '0.01',
      asOf: AS_OF,
    });
    const partial = response();
    partial.account = { ...partial.account!, complete: false };
    expect(getEarnAccountTotalEarned(partial, '$')).toBeUndefined();
    expect(
      getEarnAccountTotalEarned(response({ account: undefined }), '$'),
    ).toBeUndefined();
    expect(getEarnAccountTotalEarned(undefined, '$')).toBeUndefined();
  });
});

describe('getEarnPositionTotalEarned', () => {
  it("finds a portfolio row by the groupId the server's figure covers", () => {
    const found = getEarnPositionTotalEarned(response(), {
      networkId: 'evm--1',
      groupId: 'morpho-usdc',
    });
    expect(found?.earnings).toBe(vault);
    expect(found).toMatchObject({
      value: '3.5',
      syncing: true,
      coverage: 'stale',
    });
    expect(
      getEarnPositionTotalEarned(response(), {
        networkId: 'evm--1',
        groupId: 'aave-usdc',
      }),
    ).toBeUndefined();
  });

  it('finds a lending row by its market and reserve, whatever their case', () => {
    const query = {
      networkId: 'evm--1',
      provider: 'Aave',
      vault: AAVE_CORE,
      reserveAddress: USDC,
      category: 'lending' as const,
    };
    expect(getEarnPositionTotalEarned(response(), query)).toMatchObject({
      earnings: supply,
      syncing: false,
      coverage: 'ok',
    });
    expect(
      getEarnPositionTotalEarned(response(), { ...query, symbol: 'usdc' })
        ?.earnings,
    ).toBe(supply);
    expect(
      getEarnPositionTotalEarned(response(), { ...query, symbol: 'USDT' }),
    ).toBeUndefined();
    expect(
      getEarnPositionTotalEarned(response(), { ...query, category: 'borrow' }),
    ).toBeUndefined();
    expect(
      getEarnPositionTotalEarned(response(), {
        ...query,
        vault: '0x4e033931ad43597d96d6bcc25c280717730b58b1',
      }),
    ).toBeUndefined();
    expect(
      getEarnPositionTotalEarned(response(), { ...query, provider: undefined }),
    ).toBeUndefined();
  });

  it("keeps a row's estimate unless its coverage is ok or stale", () => {
    const query = { networkId: 'evm--1', groupId: 'morpho-usdc' };
    expect(
      getEarnPositionTotalEarned(
        response({
          coverage: [
            {
              networkId: 'evm--1',
              provider: 'morpho',
              status: 'partial',
              asOf: AS_OF,
              since: AS_OF,
            },
          ],
        }),
        query,
      ),
    ).toBeUndefined();
    expect(
      getEarnPositionTotalEarned(response({ coverage: [] }), query),
    ).toBeUndefined();
  });
});

describe('usePortfolioEarnings', () => {
  beforeEach(() => {
    mockGetPortfolioEarnings.mockReset();
  });

  it('asks the background for its scope and serves every state from one response', async () => {
    mockGetPortfolioEarnings.mockResolvedValue(response());
    const { result } = renderHook(() =>
      usePortfolioEarnings({
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        indexedAccountId: 'hd-1--0',
        networkIds: ['evm--1'],
      }),
    );
    await waitFor(() => expect(result.current.response).toBeDefined());
    expect(mockGetPortfolioEarnings).toHaveBeenCalledWith({
      accountId: 'hd-1--0',
      networkId: 'evm--1',
      indexedAccountId: 'hd-1--0',
      networkIds: ['evm--1'],
      positions: undefined,
      refresh: false,
    });
    expect(result.current.account?.value).toBe('3.5');
    expect(result.current.excludedProtocols).toEqual(
      getEarnTotalEarnedExcludedProtocols(response().coverage),
    );
    expect(
      result.current.getPosition({
        networkId: 'evm--1',
        groupId: 'morpho-usdc',
      })?.syncing,
    ).toBe(true);
  });

  it('asks nothing while disabled or without an account', async () => {
    const { result } = renderHook(() =>
      usePortfolioEarnings({ networkId: 'evm--1' }),
    );
    renderHook(() =>
      usePortfolioEarnings({
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        enabled: false,
      }),
    );
    await act(async () => undefined);
    expect(mockGetPortfolioEarnings).not.toHaveBeenCalled();
    expect(result.current.response).toBeUndefined();
    expect(result.current.excludedProtocols).toEqual([]);
  });

  it("asks again with refresh once the account's own order settles", async () => {
    mockGetPortfolioEarnings
      .mockResolvedValueOnce(response())
      .mockResolvedValueOnce(response({ asOf: AS_OF + 1000 }));
    const { result } = renderHook(() =>
      usePortfolioEarnings({ accountId: 'hd-1--0', networkId: 'evm--1' }),
    );
    await waitFor(() => expect(result.current.response?.asOf).toBe(AS_OF));
    act(() => {
      appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
        accountId: 'another--0',
        networkId: 'evm--1',
        provider: 'morpho',
        orderId: 'order-0',
        status: 'success',
      });
      appEventBus.emit(EAppEventBusNames.EarnServerOrderSettled, {
        accountId: 'hd-1--0',
        networkId: 'evm--1',
        provider: 'morpho',
        orderId: 'order-1',
        status: 'success',
      });
    });
    await waitFor(() =>
      expect(result.current.response?.asOf).toBe(AS_OF + 1000),
    );
    expect(mockGetPortfolioEarnings).toHaveBeenCalledTimes(2);
    expect(mockGetPortfolioEarnings).toHaveBeenLastCalledWith(
      expect.objectContaining({ refresh: true }),
    );
  });

  it("never shows another account's figures while the new ones load", async () => {
    let resolveNext: (value: IEarnEarningsResponse) => void = () => undefined;
    mockGetPortfolioEarnings
      .mockResolvedValueOnce(response())
      .mockImplementationOnce(
        () =>
          new Promise<IEarnEarningsResponse>((resolve) => {
            resolveNext = resolve;
          }),
      );
    const { result, rerender } = renderHook(
      ({ accountId }: { accountId: string }) =>
        usePortfolioEarnings({ accountId, networkId: 'evm--1' }),
      { initialProps: { accountId: 'hd-1--0' } },
    );
    await waitFor(() => expect(result.current.account).toBeDefined());
    rerender({ accountId: 'hd-1--1' });
    expect(result.current.response).toBeUndefined();
    expect(result.current.account).toBeUndefined();
    await act(async () => {
      resolveNext(response({ asOf: AS_OF + 5 }));
    });
    await waitFor(() => expect(result.current.response?.asOf).toBe(AS_OF + 5));
  });

  it('asks again when the server is still backfilling the history', async () => {
    jest.useFakeTimers();
    try {
      mockGetPortfolioEarnings.mockResolvedValue(
        response({
          coverage: [
            {
              networkId: 'evm--1',
              provider: 'morpho',
              status: 'unavailable',
              asOf: AS_OF,
              errorCode: 'BACKFILLING',
              retryAfterMs: 90_000,
            },
          ],
        }),
      );
      renderHook(() =>
        usePortfolioEarnings({ accountId: 'hd-1--0', networkId: 'evm--1' }),
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(mockGetPortfolioEarnings).toHaveBeenCalledTimes(1);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(89_000);
      });
      expect(mockGetPortfolioEarnings).toHaveBeenCalledTimes(1);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
      expect(mockGetPortfolioEarnings).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
