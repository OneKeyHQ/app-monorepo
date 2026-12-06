/**
 * @jest-environment jsdom
 */

import { renderHook } from '@testing-library/react';

import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { useTradingViewNativeCompareSeries } from './useTradingViewNativeCompareSeries';

import type { ITradingViewNativeCompareSymbol } from './types';
import type { ITradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

const mockPoint: IMarketTokenKLineDataPoint = {
  c: 2,
  h: 3,
  l: 1,
  o: 2,
  t: 1_700_000_000,
  v: 10,
};
const mockLoaders = new Map<string, { dispose: jest.Mock }>();

jest.mock('./compareSeriesLoader', () => ({
  TradingViewNativeCompareSeriesLoader: class {
    dispose = jest.fn();

    heal = jest.fn();

    refreshLatest = jest.fn();

    setRealtimeInterval = jest.fn();

    sync = jest.fn();

    constructor(_source: unknown, key: string) {
      mockLoaders.set(key, this);
    }

    getSnapshot() {
      return { points: [mockPoint], status: 'ready' };
    }

    subscribe() {
      return () => undefined;
    }
  },
  getTradingViewNativeCompareTimeBlocks: () => [{ from: 1, to: 2 }],
}));

jest.mock('@onekeyhq/shared/src/utils/appVisibility', () => ({
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => undefined,
}));

const displayedInterval: ITradingViewNativeKLineInterval = {
  hyperliquidValue: '1h',
  label: '1h',
  marketWsValue: '1h',
  seconds: 60 * 60,
  value: '60',
};
const mainPoints = [mockPoint];
const eth: ITradingViewNativeCompareSymbol = {
  color: '#3179F5',
  key: 'hyperliquid:mainnet:ETH',
  mode: 'percent',
  source: { coin: 'ETH', environment: 'mainnet', kind: 'hyperliquid' },
  symbol: 'ETHUSDC',
};

function renderSeries(symbols: ITradingViewNativeCompareSymbol[]) {
  return renderHook(
    (props: { symbols: ITradingViewNativeCompareSymbol[] }) =>
      useTradingViewNativeCompareSeries({
        activeInterval: undefined,
        displayedInterval,
        mainPoints,
        symbols: props.symbols,
      }),
    { initialProps: { symbols } },
  );
}

describe('TradingViewNative compare series', () => {
  beforeEach(() => {
    mockLoaders.clear();
  });

  it('keeps a hidden symbol loaded, so its legend row has a value', () => {
    const { rerender, result } = renderSeries([eth]);
    const loader = mockLoaders.get(eth.key);
    expect(result.current.get(eth.key)?.points).toEqual([mockPoint]);

    rerender({ symbols: [{ ...eth, hidden: true }] });
    expect(loader?.dispose).not.toHaveBeenCalled();
    expect(mockLoaders.get(eth.key)).toBe(loader);
    expect(result.current.get(eth.key)?.points).toEqual([mockPoint]);

    // Off the chart, it stops.
    rerender({ symbols: [] });
    expect(loader?.dispose).toHaveBeenCalledTimes(1);
    expect(result.current.size).toBe(0);
  });

  it('loads a symbol that is hidden when the chart opens', () => {
    const { result } = renderSeries([{ ...eth, hidden: true }]);
    expect(mockLoaders.has(eth.key)).toBe(true);
    expect(result.current.get(eth.key)?.points).toEqual([mockPoint]);
  });
});
