/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import {
  buildReserveEarningsPosition,
  useReserveTotalEarned,
} from './useReserveTotalEarned';

const mockGetPosition = jest.fn<unknown, [Record<string, unknown>]>();
const mockUsePortfolioEarnings = jest.fn<
  { getPosition: typeof mockGetPosition },
  [Record<string, unknown>]
>();
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/usePortfolioEarnings', () => ({
  usePortfolioEarnings: (params: Record<string, unknown>) =>
    mockUsePortfolioEarnings(params),
}));

const scope = {
  networkId: 'evm--1',
  accountAddress: '0xAccount',
  provider: 'aave',
  marketAddress: '0xMarket',
  reserveAddress: '0xReserve',
  symbol: 'USDC',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUsePortfolioEarnings.mockReturnValue({ getPosition: mockGetPosition });
});

describe('buildReserveEarningsPosition', () => {
  it('names an Aave supply by its market and its reserve', () => {
    expect(buildReserveEarningsPosition(scope)).toEqual({
      networkId: 'evm--1',
      accountAddress: '0xAccount',
      provider: 'aave',
      symbol: 'USDC',
      vault: '0xMarket',
      reserveAddress: '0xReserve',
      category: 'lending',
    });
  });

  it('names a Morpho market by its id alone', () => {
    expect(
      buildReserveEarningsPosition({ ...scope, provider: 'morpho' }),
    ).not.toHaveProperty('reserveAddress');
  });

  it('names nothing without the account address the server joins on', () => {
    expect(
      buildReserveEarningsPosition({ ...scope, accountAddress: undefined }),
    ).toBeUndefined();
  });
});

describe('useReserveTotalEarned', () => {
  it("asks for the supply's own figure and reads it back by the same key", () => {
    const figure = { value: '0.0214', syncing: false };
    mockGetPosition.mockReturnValue(figure);
    const { result } = renderHook(() =>
      useReserveTotalEarned({
        ...scope,
        accountId: 'account',
        indexedAccountId: 'indexed',
        enabled: true,
      }),
    );

    expect(mockUsePortfolioEarnings).toHaveBeenLastCalledWith({
      accountId: 'account',
      networkId: 'evm--1',
      indexedAccountId: 'indexed',
      positions: [buildReserveEarningsPosition(scope)],
      enabled: true,
    });
    expect(mockGetPosition).toHaveBeenLastCalledWith({
      networkId: 'evm--1',
      provider: 'aave',
      vault: '0xMarket',
      reserveAddress: '0xReserve',
      symbol: 'USDC',
      category: 'lending',
    });
    expect(result.current).toBe(figure);
  });

  it('asks nothing and keeps the 24h estimate while disabled', () => {
    const { result } = renderHook(() =>
      useReserveTotalEarned({
        ...scope,
        accountId: 'account',
        enabled: false,
      }),
    );

    expect(mockUsePortfolioEarnings).toHaveBeenLastCalledWith(
      expect.objectContaining({ positions: [], enabled: false }),
    );
    expect(mockGetPosition).not.toHaveBeenCalled();
    expect(result.current).toBeUndefined();
  });
});
