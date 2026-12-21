/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { fetchStockSimpleChartPoints } from '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

import { useTwapPairRateChart } from './useTwapPairRateChart';

jest.mock('@onekeyhq/components', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useDeferredPromise: jest.requireActual<
    typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise')
    .useDeferredPromise,
  useNetInfo: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/MarketDetailV2/components/StockSimpleChart/stockSimpleChartData',
  () => ({
    fetchStockSimpleChartPoints: jest.fn(),
    resolveStockSimpleChartBucketSeconds: () => 60,
    resolveStockSimpleChartDisplayPoints: ({
      points,
    }: {
      points: IMarketTokenChart;
    }) => points,
    resolveStockSimpleChartMinRefreshMs: () => 60_000,
  }),
);

const request = jest.mocked(fetchStockSimpleChartPoints);
const fromToken = {
  networkId: 'evm--1',
  contractAddress: '0xabc',
  symbol: 'WETH',
};
const toToken = {
  networkId: 'evm--1',
  contractAddress: '0xdef',
  symbol: 'USDC',
};
const initial: Parameters<typeof useTwapPairRateChart>[0] = {
  fromToken,
  toToken,
  range: '1D',
};
const prices = (value: number): IMarketTokenChart => [
  [100, value],
  [160, value * 2],
];

beforeEach(() => {
  request.mockReset();
});

it('loads a new range after React reconnects the chart effects', async () => {
  request.mockImplementation(async ({ tokenAddress, range }) => {
    if (tokenAddress === toToken.contractAddress) return prices(1);
    return prices(range === '1H' ? 2400 : 2300);
  });
  const { result, rerender } = renderHook(useTwapPairRateChart, {
    initialProps: initial,
    reactStrictMode: true,
  });
  await waitFor(() => expect(result.current.points?.[0][1]).toBe(2300));
  expect(request.mock.calls.every(([params]) => params.silentTokenErrors)).toBe(
    true,
  );
  rerender({ ...initial, range: '1H' });
  await waitFor(() => expect(result.current.points?.[0][1]).toBe(2400));
});

it('discards late responses after a network, token or range switch without refetching for object churn', async () => {
  let complete: (data: IMarketTokenChart) => void = () => undefined;
  const late = new Promise<IMarketTokenChart>((resolve) => {
    complete = resolve;
  });
  request
    .mockReturnValueOnce(late)
    .mockResolvedValueOnce(prices(1))
    .mockResolvedValueOnce(prices(2400))
    .mockResolvedValueOnce(prices(2));
  const { result, rerender } = renderHook(useTwapPairRateChart, {
    initialProps: initial,
  });
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  const next = {
    fromToken: {
      ...fromToken,
      contractAddress: '0xaaa',
      networkId: 'evm--8453',
    },
    toToken: { ...toToken, networkId: 'evm--8453' },
    range: '1W' as const,
  };
  rerender(next);
  expect(result.current.points).toBeUndefined();
  await waitFor(() =>
    expect(result.current.points).toEqual([
      [100, 1200],
      [160, 1200],
    ]),
  );
  await act(async () => {
    complete(prices(3000));
    await late;
  });
  rerender({ ...next, fromToken: { ...next.fromToken } });
  expect(result.current.points?.[0][1]).toBe(1200);
  expect(request).toHaveBeenCalledTimes(4);
  request.mockResolvedValueOnce(prices(2600)).mockResolvedValueOnce(prices(2));
  rerender({ ...next, range: '1M' });
  expect(result.current.points).toBeUndefined();
  await waitFor(() => expect(result.current.points?.[0][1]).toBe(1300));
});

it('keeps the last chart through a failed refresh only for the same pair and range', async () => {
  request
    .mockResolvedValueOnce(prices(2))
    .mockResolvedValueOnce(prices(1))
    .mockRejectedValue(new Error('offline'));
  const { result, rerender } = renderHook(useTwapPairRateChart, {
    initialProps: initial,
  });
  await waitFor(() => expect(result.current.points).toHaveLength(2));
  const history = result.current.points;
  await act(async () => {
    await result.current.retry();
  });
  expect(result.current.points).toBe(history);
  expect(result.current.failed).toBe(false);
  rerender({ ...initial, range: '1W' });
  await waitFor(() => expect(result.current.failed).toBe(true));
  expect(result.current.points).toBeUndefined();
});

it('handles a failed leg, retry and missing pair without publishing stale points', async () => {
  request
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(prices(1));
  const { result, rerender } = renderHook(useTwapPairRateChart, {
    initialProps: initial,
  });
  await waitFor(() => expect(result.current.failed).toBe(true));
  request.mockResolvedValueOnce(prices(2)).mockResolvedValueOnce(prices(1));
  await act(async () => {
    await result.current.retry();
  });
  expect(result.current.points).toEqual([
    [100, 2],
    [160, 2],
  ]);
  rerender({ ...initial, toToken: undefined });
  expect(result.current.points).toBeUndefined();
  expect(result.current.pending).toBe(false);
  expect(request).toHaveBeenCalledTimes(4);
});
