/** @jest-environment jsdom */

import { Suspense, createElement, useLayoutEffect } from 'react';

import { act, render, renderHook } from '@testing-library/react';

import { getTradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

import {
  TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT,
  useTradingViewNativeCompareIntervalHandoff,
} from './useTradingViewNativeCompareIntervalHandoff';

import type { ITradingViewNativeCompareSeriesSnapshot } from './compareSeriesLoader';
import type { ITradingViewNativeCompareSymbol } from './types';
import type { ITradingViewNativeCompareIntervalView } from './useTradingViewNativeCompareIntervalHandoff';
import type { ITradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

const mockLogWarn = jest.fn<void, [{ info: string }]>();

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    networkDoctor: {
      log: { warn: (params: { info: string }) => mockLogWarn(params) },
    },
  },
}));

const HOUR = getTradingViewNativeKLineInterval(
  '60',
) as ITradingViewNativeKLineInterval;
const FOUR_HOURS = getTradingViewNativeKLineInterval(
  '240',
) as ITradingViewNativeKLineInterval;
const DAY = getTradingViewNativeKLineInterval(
  '1D',
) as ITradingViewNativeKLineInterval;
const MAIN_SERIES = 'hyperliquid:mainnet:SOL';

function candle(t: number, c: number) {
  return { c, h: c, l: c, o: c, t, v: 1 };
}

function compared(
  status: ITradingViewNativeCompareSeriesSnapshot['status'],
  points = status === 'ready' ? [candle(0, 1)] : [],
) {
  return new Map<string, ITradingViewNativeCompareSeriesSnapshot>([
    ['hyperliquid:mainnet:ETH', { points, status, unloadedRanges: [] }],
  ]);
}

function comparedSymbols(
  statuses: Record<string, ITradingViewNativeCompareSeriesSnapshot['status']>,
) {
  return new Map<string, ITradingViewNativeCompareSeriesSnapshot>(
    Object.entries(statuses).map(([coin, status]) => [
      `hyperliquid:mainnet:${coin}`,
      {
        points: status === 'ready' ? [candle(0, 1)] : [],
        status,
        unloadedRanges: [],
      },
    ]),
  );
}

function chartView(
  interval: ITradingViewNativeKLineInterval,
  compareSeriesData: ITradingViewNativeCompareIntervalView['compareSeriesData'],
): ITradingViewNativeCompareIntervalView {
  return {
    candleIntervalSeconds: interval.seconds,
    candleTimeMode: 'calendar',
    chartPictureVersion: 0,
    chartType: 'candlestick',
    compareSeriesData,
    displayedInterval: interval,
    handleViewportRequestApplied: jest.fn(),
    handleVisiblePointRangeChange: jest.fn(),
    isShowingRecentChartData: false,
    isSwitchingInterval: false,
    loadDrawingHistory: jest.fn(),
    points: [candle(interval.seconds, 1)],
    viewportRequest: null,
  };
}

function renderHandoff(
  view: ITradingViewNativeCompareIntervalView,
  symbols: Pick<ITradingViewNativeCompareSymbol, 'hidden' | 'key'>[] = [],
) {
  return renderHook(
    ({
      seriesKey,
      view: currentView,
    }: {
      seriesKey: string;
      view: ITradingViewNativeCompareIntervalView;
    }) =>
      useTradingViewNativeCompareIntervalHandoff({
        seriesKey,
        symbols,
        view: currentView,
      }),
    { initialProps: { seriesKey: MAIN_SERIES, view } },
  );
}

describe('TradingViewNative compare interval handoff', () => {
  beforeEach(() => {
    mockLogWarn.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows a new interval at once when every compared symbol has its candles', () => {
    const { rerender, result } = renderHandoff(
      chartView(HOUR, compared('ready')),
    );
    const fourHours = chartView(FOUR_HOURS, compared('ready'));
    rerender({ seriesKey: MAIN_SERIES, view: fourHours });
    expect(result.current).toBe(fourHours);
  });

  it('keeps the interval before until a compared symbol has the new one', () => {
    const hour = chartView(HOUR, compared('ready'));
    const { rerender, result } = renderHandoff(hour);

    // The chart's own candles of 4H are in; ETH's are still loading.
    const fourHours = {
      ...chartView(FOUR_HOURS, compared('loading')),
      viewportRequest: {
        interval: FOUR_HOURS.value,
        requestId: 1,
        seriesKey: MAIN_SERIES,
        target: { kind: 'timestamp' as const, timestamp: FOUR_HOURS.seconds },
      },
    };
    rerender({ seriesKey: MAIN_SERIES, view: fourHours });
    expect(result.current).toMatchObject({
      candleIntervalSeconds: HOUR.seconds,
      compareSeriesData: hour.compareSeriesData,
      displayedInterval: HOUR,
      isSwitchingInterval: true,
      points: hour.points,
      viewportRequest: null,
    });
    // What the chart reports about the hour candles is not about 4H's.
    result.current.handleVisiblePointRangeChange({
      endIndex: 1,
      startIndex: 0,
    });
    result.current.handleViewportRequestApplied(1);
    expect(fourHours.handleVisiblePointRangeChange).not.toHaveBeenCalled();
    expect(fourHours.handleViewportRequestApplied).not.toHaveBeenCalled();

    const loaded = { ...fourHours, compareSeriesData: compared('ready') };
    rerender({ seriesKey: MAIN_SERIES, view: loaded });
    expect(result.current).toBe(loaded);
    // Compared candles that come in time are nothing to log.
    expect(mockLogWarn).not.toHaveBeenCalled();
  });

  it('shows the new interval a second after its own candles came, without the compared ones', () => {
    jest.useFakeTimers();
    const { rerender, result } = renderHandoff(
      chartView(HOUR, compared('ready')),
    );
    const fourHours = chartView(FOUR_HOURS, compared('loading'));
    rerender({ seriesKey: MAIN_SERIES, view: fourHours });

    act(() => {
      jest.advanceTimersByTime(
        TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT - 1,
      );
    });
    expect(result.current.displayedInterval).toBe(HOUR);
    act(() => {
      jest.advanceTimersByTime(1);
    });
    // ETH's line fills in when its candles come.
    expect(result.current).toBe(fourHours);
  });

  it('logs the interval shown without compared candles and how many symbols were late, at most once a minute', () => {
    jest.useFakeTimers();
    const { rerender, result } = renderHandoff(
      chartView(HOUR, compared('ready')),
    );
    const showAfterTimeout = (view: ITradingViewNativeCompareIntervalView) => {
      rerender({ seriesKey: MAIN_SERIES, view });
      act(() => {
        jest.advanceTimersByTime(
          TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT,
        );
      });
      expect(result.current).toBe(view);
    };

    showAfterTimeout(
      chartView(
        FOUR_HOURS,
        comparedSymbols({ BTC: 'loading', ETH: 'loading', XRP: 'ready' }),
      ),
    );
    expect(mockLogWarn.mock.calls).toEqual([
      [
        {
          info: '[TradingViewNativeCompare] interval handoff timed out: {"interval":"240","notReadyCount":2,"skipped":0}',
        },
      ],
    ]);

    // A chart whose compared symbols are late on every switch says so once.
    showAfterTimeout(chartView(DAY, compared('loading')));
    showAfterTimeout(chartView(HOUR, compared('loading')));
    expect(mockLogWarn).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    showAfterTimeout(chartView(FOUR_HOURS, compared('loading')));
    expect(mockLogWarn).toHaveBeenLastCalledWith({
      info: '[TradingViewNativeCompare] interval handoff timed out: {"interval":"240","notReadyCount":1,"skipped":2}',
    });
    expect(mockLogWarn).toHaveBeenCalledTimes(2);
  });

  it('waits for shown compared symbols only and counts no hidden one as late', () => {
    jest.useFakeTimers();
    const { rerender, result } = renderHandoff(
      chartView(HOUR, comparedSymbols({ BTC: 'ready', ETH: 'ready' })),
      [
        { hidden: true, key: 'hyperliquid:mainnet:BTC' },
        { key: 'hyperliquid:mainnet:ETH' },
      ],
    );
    const bothLoading = comparedSymbols({ BTC: 'loading', ETH: 'loading' });
    rerender({
      seriesKey: MAIN_SERIES,
      view: chartView(FOUR_HOURS, bothLoading),
    });
    expect(result.current.displayedInterval).toBe(HOUR);
    const fourHours = chartView(
      FOUR_HOURS,
      comparedSymbols({ BTC: 'loading', ETH: 'ready' }),
    );
    rerender({ seriesKey: MAIN_SERIES, view: fourHours });
    expect(result.current).toBe(fourHours);

    rerender({ seriesKey: MAIN_SERIES, view: chartView(DAY, bothLoading) });
    act(() => {
      jest.advanceTimersByTime(
        TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT,
      );
    });
    expect(mockLogWarn.mock.calls).toEqual([
      [
        {
          info: '[TradingViewNativeCompare] interval handoff timed out: {"interval":"1D","notReadyCount":1,"skipped":0}',
        },
      ],
    ]);
  });

  it('waits a second from the latest interval when another is picked meanwhile', () => {
    jest.useFakeTimers();
    const { rerender, result } = renderHandoff(
      chartView(HOUR, compared('ready')),
    );
    rerender({
      seriesKey: MAIN_SERIES,
      view: chartView(FOUR_HOURS, compared('loading')),
    });
    act(() => {
      jest.advanceTimersByTime(
        TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT / 2,
      );
    });
    const day = chartView(DAY, compared('loading'));
    rerender({ seriesKey: MAIN_SERIES, view: day });
    act(() => {
      jest.advanceTimersByTime(
        TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT / 2,
      );
    });
    expect(result.current.displayedInterval).toBe(HOUR);
    act(() => {
      jest.advanceTimersByTime(
        TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT / 2,
      );
    });
    expect(result.current).toBe(day);
  });

  it('does not wait for a compared symbol whose candles failed or that it already has', () => {
    const { rerender, result } = renderHandoff(
      chartView(HOUR, compared('ready')),
    );
    const failed = chartView(FOUR_HOURS, compared('error'));
    rerender({ seriesKey: MAIN_SERIES, view: failed });
    expect(result.current).toBe(failed);

    // Candles kept from an earlier visit, while the latest ones reload.
    const refreshing = chartView(DAY, compared('loading', [candle(0, 1)]));
    rerender({ seriesKey: MAIN_SERIES, view: refreshing });
    expect(result.current).toBe(refreshing);
  });

  it('shows another symbol of the chart at once', () => {
    const { rerender, result } = renderHandoff(
      chartView(HOUR, compared('ready')),
    );
    const otherSymbol = chartView(FOUR_HOURS, compared('loading'));
    rerender({ seriesKey: 'hyperliquid:mainnet:BTC', view: otherSymbol });
    expect(result.current).toBe(otherSymbol);
  });

  it('keeps showing the frame it drew last when React discards a render', async () => {
    // A sibling that suspends makes React discard the render it is in.
    let resume: () => void = () => {};
    const suspended = new Promise<void>((resolve) => {
      resume = () => resolve();
    });
    function Sibling({ suspend }: { suspend: boolean }) {
      if (suspend) {
        throw suspended;
      }
      return null;
    }
    const drawnFrames: ITradingViewNativeCompareIntervalView[] = [];
    function Chart({ view }: { view: ITradingViewNativeCompareIntervalView }) {
      const frame = useTradingViewNativeCompareIntervalHandoff({
        seriesKey: MAIN_SERIES,
        symbols: [],
        view,
      });
      useLayoutEffect(() => {
        drawnFrames.push(frame);
      });
      return null;
    }
    const screen = (
      view: ITradingViewNativeCompareIntervalView,
      suspend = false,
    ) =>
      createElement(
        Suspense,
        { fallback: null },
        createElement(Chart, { view }),
        createElement(Sibling, { suspend }),
      );

    const hour = chartView(HOUR, compared('ready'));
    const { rerender } = render(screen(hour));
    // The chart's own candles of 4H are in; ETH's are still loading.
    rerender(screen(chartView(FOUR_HOURS, compared('loading'))));
    // ETH's 4H candles come in a render that React discards.
    rerender(screen(chartView(FOUR_HOURS, compared('ready')), true));
    // 1D is picked; its own candles are in and ETH's are loading.
    rerender(screen(chartView(DAY, compared('loading'))));
    await act(async () => {
      resume();
      await suspended;
    });

    // 4H was never drawn, so the wait for 1D goes on showing 1H.
    expect(
      drawnFrames.map((frame) => frame.displayedInterval.value),
    ).not.toContain(FOUR_HOURS.value);
    const lastFrame = drawnFrames[drawnFrames.length - 1];
    expect(lastFrame.displayedInterval).toBe(HOUR);
    expect(lastFrame.points).toBe(hour.points);
    expect(lastFrame.compareSeriesData).toBe(hour.compareSeriesData);
    expect(lastFrame.isSwitchingInterval).toBe(true);
  });
});
