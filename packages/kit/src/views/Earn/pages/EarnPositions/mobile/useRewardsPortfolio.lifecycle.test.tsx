/* eslint-disable import/first */
import { StrictMode } from 'react';

import { act, renderHook, waitFor } from '@testing-library/react-native';

import type { IEarnRewardsPortfolioResponse } from '@onekeyhq/shared/types/staking';

const mockGetRewards = jest.fn<Promise<IEarnRewardsPortfolioResponse>, []>();
let mockIsFocused = true;
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceStaking: { getRewardsPortfolio: () => mockGetRewards() } },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: { account: { id: 'account' } } }),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
  useRouteIsFocusedWhenEnabled: () => mockIsFocused,
}));
jest.mock('@onekeyhq/components', () => {
  const deferred = require('../../../../../../../components/src/hooks/useDeferredPromise');
  const network = require('../../../../../../../components/src/hooks/useNetInfo');
  return {
    getCurrentVisibilityState: () => true,
    onVisibilityStateChange: () => () => {},
    useDeferredPromise: deferred.useDeferredPromise,
    useNetInfo: network.useNetInfo,
  };
});

import { useRewardsPortfolio } from './useRewardsPortfolio';

const networkIds: string[] = [];
const empty = {
  asOf: 1,
  stage: 'claimable' as const,
  totals: { claimable: '0', pending: '0', rewards: '0' },
  groups: [],
};

beforeEach(() => {
  mockGetRewards.mockReset();
  mockIsFocused = true;
});

it('reads the first rewards page once when a covering modal closes', async () => {
  mockGetRewards.mockResolvedValue(empty);
  const view = renderHook(
    ({ active }: { active: boolean }) =>
      useRewardsPortfolio({
        stage: 'claimable',
        networkIds,
        isActive: active,
      }),
    { initialProps: { active: true } },
  );
  await waitFor(() => expect(view.result.current.rewards).toEqual(empty));
  mockIsFocused = false;
  view.rerender({ active: false });
  mockIsFocused = true;
  view.rerender({ active: true });
  await waitFor(() => expect(mockGetRewards).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  expect(mockGetRewards).toHaveBeenCalledTimes(2);
});

it('recovers a failed first ledger read after StrictMode effects reconnect', async () => {
  mockGetRewards.mockRejectedValue(new Error('offline'));
  const { result } = renderHook(
    () =>
      useRewardsPortfolio({ stage: 'claimable', networkIds, isActive: true }),
    { wrapper: StrictMode },
  );
  await waitFor(() => expect(result.current.hasError).toBe(true));
  expect(result.current.rewards).toBeUndefined();
  mockGetRewards.mockResolvedValue(empty);
  await act(async () => result.current.refresh());
  await waitFor(() => expect(result.current.hasError).toBe(false));
  expect(result.current.rewards?.groups).toEqual([]);
});
