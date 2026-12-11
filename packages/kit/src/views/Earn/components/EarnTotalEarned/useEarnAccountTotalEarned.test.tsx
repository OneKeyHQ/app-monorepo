/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';

import { useEarnAccountTotalEarned } from './useEarnAccountTotalEarned';

const mockUsePortfolioEarnings = jest.fn();
jest.mock('../../hooks/usePortfolioEarnings', () => ({
  usePortfolioEarnings: (params: unknown): unknown =>
    mockUsePortfolioEarnings(params),
}));

type IActiveAccount = Parameters<typeof useEarnAccountTotalEarned>[0];
const activeAccount = (value: {
  account?: { id: string; indexedAccountId?: string };
  indexedAccount?: { id: string };
}) => value as unknown as IActiveAccount;

const refresh = jest.fn();
const totalEarned = { value: '1.5', ratePerDay: '0', asOf: 1 };

beforeEach(() => {
  mockUsePortfolioEarnings.mockReset();
  mockUsePortfolioEarnings.mockReturnValue({ account: totalEarned, refresh });
});

describe('useEarnAccountTotalEarned', () => {
  it('reads every network of the account the portfolio reads', () => {
    const { result } = renderHook(() =>
      useEarnAccountTotalEarned(
        activeAccount({
          account: { id: 'hd-1--m/44/60/0', indexedAccountId: 'hd-1--0' },
          indexedAccount: { id: 'hd-1--0' },
        }),
      ),
    );
    expect(mockUsePortfolioEarnings).toHaveBeenLastCalledWith({
      accountId: 'hd-1--m/44/60/0',
      networkId: getNetworkIdsMap().onekeyall,
      indexedAccountId: 'hd-1--0',
      // The figures are cached per account, never shared with another
      accountScope: expect.any(String),
    });
    expect(result.current.totalEarned).toBe(totalEarned);
    expect(result.current.refreshTotalEarned).toBe(refresh);
  });

  it('takes the indexed account when there is no network account, and none for an imported one', () => {
    renderHook(() =>
      useEarnAccountTotalEarned(
        activeAccount({ indexedAccount: { id: 'hd-1--0' } }),
      ),
    );
    expect(mockUsePortfolioEarnings).toHaveBeenLastCalledWith({
      accountId: undefined,
      networkId: getNetworkIdsMap().onekeyall,
      indexedAccountId: 'hd-1--0',
      accountScope: expect.any(String),
    });

    renderHook(() =>
      useEarnAccountTotalEarned(
        activeAccount({ account: { id: 'imported--60--0xabc' } }),
      ),
    );
    expect(mockUsePortfolioEarnings).toHaveBeenLastCalledWith({
      accountId: 'imported--60--0xabc',
      networkId: getNetworkIdsMap().onekeyall,
      indexedAccountId: undefined,
      accountScope: expect.any(String),
    });
  });

  it('gives no figures until the server counts every position', () => {
    mockUsePortfolioEarnings.mockReturnValue({ account: undefined, refresh });
    const { result } = renderHook(() =>
      useEarnAccountTotalEarned(
        activeAccount({ account: { id: 'hd-1--m/44/60/0' } }),
      ),
    );
    expect(result.current.totalEarned).toBeUndefined();
  });
});
