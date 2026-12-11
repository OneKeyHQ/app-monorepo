/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { getTradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

import { useTradingViewNativeCompareSeries } from './useTradingViewNativeCompareSeries';

import type { ITradingViewNativeCompareSymbol } from './types';
import type { ITradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

let mockAppVisible = true;
const mockAppListeners = new Set<(visible: boolean) => void>();
const mockLoaders: {
  setRealtimeInterval: jest.Mock;
  refreshLatest: jest.Mock;
}[] = [];

jest.mock('@onekeyhq/components/src/hooks/useVisibilityChange', () => ({
  getCurrentVisibilityState: () => mockAppVisible,
  onVisibilityStateChange: (listener: (visible: boolean) => void) => {
    mockAppListeners.add(listener);
    return () => mockAppListeners.delete(listener);
  },
}));
jest.mock('./compareSeriesLoader', () => ({
  getTradingViewNativeCompareTimeBlocks: () => [],
  TradingViewNativeCompareSeriesLoader: class {
    setRealtimeInterval = jest.fn();

    refreshLatest = jest.fn();

    constructor() {
      mockLoaders.push(this);
    }

    subscribe() {
      return () => undefined;
    }

    sync() {}

    heal() {}

    dispose() {}

    getSnapshot() {
      return undefined;
    }
  },
}));

const interval = getTradingViewNativeKLineInterval(
  '60',
) as ITradingViewNativeKLineInterval;
const symbols = [
  {
    key: 'hyperliquid:mainnet:ETH',
    symbol: 'ETHUSDC',
    color: '#3179F5',
    mode: 'percent',
    source: { kind: 'hyperliquid', coin: 'ETH', environment: 'mainnet' },
  },
] as ITradingViewNativeCompareSymbol[];

// The document of another window of the page, e.g. a floating chart's.
function createHostDocument() {
  const listeners = new Set<() => void>();
  const hostDocument = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_type: string, listener: () => void) =>
      listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) =>
      listeners.delete(listener),
  };
  const setVisible = (visible: boolean) => {
    hostDocument.visibilityState = visible ? 'visible' : 'hidden';
    act(() => listeners.forEach((listener) => listener()));
  };
  return { hostDocument: hostDocument as unknown as Document, setVisible };
}

function setAppVisible(visible: boolean) {
  mockAppVisible = visible;
  act(() => mockAppListeners.forEach((listener) => listener(visible)));
}

const lastRealtimeInterval = () =>
  mockLoaders[0]?.setRealtimeInterval.mock.calls.at(-1)?.[0] as
    | ITradingViewNativeKLineInterval
    | null
    | undefined;

beforeEach(() => {
  mockAppVisible = true;
  mockAppListeners.clear();
  mockLoaders.length = 0;
});

it('keeps compared symbols live while the window showing the chart is, whatever the app does', () => {
  const { hostDocument, setVisible } = createHostDocument();
  renderHook(() =>
    useTradingViewNativeCompareSeries({
      activeInterval: interval,
      displayedInterval: interval,
      hostDocument,
      mainPoints: [],
      symbols,
    }),
  );
  expect(lastRealtimeInterval()).toBe(interval);

  // The app's page goes to the background; the floating chart stays.
  setAppVisible(false);
  expect(lastRealtimeInterval()).toBe(interval);

  setVisible(false);
  expect(lastRealtimeInterval()).toBeNull();
  setVisible(true);
  expect(lastRealtimeInterval()).toBe(interval);
  expect(mockLoaders[0].refreshLatest).toHaveBeenCalledTimes(1);
});

it('follows the app on its own page', () => {
  renderHook(() =>
    useTradingViewNativeCompareSeries({
      activeInterval: interval,
      displayedInterval: interval,
      mainPoints: [],
      symbols,
    }),
  );
  expect(lastRealtimeInterval()).toBe(interval);
  setAppVisible(false);
  expect(lastRealtimeInterval()).toBeNull();
  setAppVisible(true);
  expect(lastRealtimeInterval()).toBe(interval);
});
