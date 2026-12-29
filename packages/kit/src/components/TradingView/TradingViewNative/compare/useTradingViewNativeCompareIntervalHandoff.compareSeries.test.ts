/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { getTradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

import {
  TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT,
  useTradingViewNativeCompareIntervalHandoff,
} from './useTradingViewNativeCompareIntervalHandoff';
import { useTradingViewNativeCompareSeries } from './useTradingViewNativeCompareSeries';

import type { ITradingViewNativeCompareSymbol } from './types';
import type { ITradingViewNativeDataProvider } from '../data/providers/types';
import type { ITradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

const mockProvider: { current: ITradingViewNativeDataProvider | null } = {
  current: null,
};
const mockLogWarn = jest.fn<void, [{ info: string }]>();

jest.mock('../data/providers/createTradingViewNativeDataProvider', () => ({
  createTradingViewNativeDataProvider: () => mockProvider.current,
}));
// Jest maps every components path to one stub module; the compare series hook
// has to read the real visibility here.
jest.mock('@onekeyhq/components/src/hooks/useVisibilityChange', () =>
  jest.requireActual<typeof import('@onekeyhq/shared/src/utils/appVisibility')>(
    '@onekeyhq/shared/src/utils/appVisibility',
  ),
);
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

// The latest candles of an interval.
function latestCandles(interval: ITradingViewNativeKLineInterval) {
  const latest =
    Math.floor(Date.now() / 1000 / interval.seconds) * interval.seconds;
  return [candle(latest - interval.seconds, 1), candle(latest, 1)];
}

function comparedSymbol(
  coin: string,
  mode: ITradingViewNativeCompareSymbol['mode'],
): ITradingViewNativeCompareSymbol {
  return {
    color: '#3179F5',
    key: `hyperliquid:mainnet:${coin}`,
    mode,
    source: { coin, environment: 'mainnet', kind: 'hyperliquid' },
    symbol: coin,
  };
}

const ETH = comparedSymbol('ETH', 'percent');
const BTC_ON_NEW_PANE = comparedSymbol('BTC', 'pane');

interface IChart {
  interval: ITradingViewNativeKLineInterval;
  symbols: readonly ITradingViewNativeCompareSymbol[];
}

interface IFrame {
  interval: string;
  /** Compared symbols drawn without candles. */
  empty: string[];
}

describe('TradingViewNative compare interval handoff with the compare series hook', () => {
  // The chart's own candles, as its cache of recent intervals has them.
  let mainCandles: Record<string, ReturnType<typeof latestCandles>>;
  // The history requests of compared symbols, answered by the test.
  let requests: { answer: () => void; interval: string }[];
  // Every picture of the chart.
  let frames: IFrame[];

  /**
   * The chart's container in small. The chart's own candles of `interval`
   * are there in the render that picks it, as those of a perps interval
   * shown a moment ago are; compared symbols load theirs through the hook
   * and the loaders the container uses.
   */
  function useChart({ interval, symbols }: IChart) {
    const points = mainCandles[interval.value];
    const compareSeriesData = useTradingViewNativeCompareSeries({
      activeInterval: interval,
      displayedInterval: interval,
      mainPoints: points,
      symbols,
    });
    const shown = useTradingViewNativeCompareIntervalHandoff({
      seriesKey: MAIN_SERIES,
      symbols,
      view: {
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
        points,
        viewportRequest: null,
      },
    });
    frames.push({
      empty: symbols
        .filter(
          (symbol) => !shown.compareSeriesData.get(symbol.key)?.points.length,
        )
        .map((symbol) => symbol.symbol),
      interval: shown.displayedInterval.value,
    });
    return shown;
  }

  function renderChart(chart: IChart) {
    return renderHook((current: IChart) => useChart(current), {
      initialProps: chart,
    });
  }

  /** Compared symbols' candles of `interval` come in. */
  async function answer(interval: ITradingViewNativeKLineInterval) {
    await act(async () => {
      requests
        .filter((request) => request.interval === interval.value)
        .forEach((request) => request.answer());
      await Promise.resolve();
    });
  }

  beforeEach(() => {
    mockLogWarn.mockClear();
    frames = [];
    requests = [];
    mainCandles = {
      [HOUR.value]: latestCandles(HOUR),
      [FOUR_HOURS.value]: latestCandles(FOUR_HOURS),
      [DAY.value]: latestCandles(DAY),
    };
    mockProvider.current = {
      fetchHistory: jest.fn(
        ({ interval }: { interval: ITradingViewNativeKLineInterval }) =>
          new Promise((resolve) => {
            requests.push({
              answer: () =>
                resolve({ points: latestCandles(interval), total: 2 }),
              interval: interval.value,
            });
          }),
      ),
      getHistoryRequestCandleCount: () => 100,
      getInitialHistoryRequestCandleCount: () => 10,
      hasMoreHistory: () => false,
      isReady: true,
      key: 'test',
      subscribeRealtime: jest.fn(async () => null),
      supportsRealtime: false,
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    { name: 'restored from storage', before: [], after: [ETH] },
    {
      name: 'added on a new pane',
      before: [ETH],
      after: [ETH, BTC_ON_NEW_PANE],
    },
  ])(
    'keeps the interval before for a symbol $name a render earlier, when the chart has the new interval cached',
    async ({ before, after }) => {
      const { rerender, result } = renderChart({
        interval: HOUR,
        symbols: before,
      });
      await answer(HOUR);
      rerender({ interval: HOUR, symbols: after });
      // The symbol has asked for nothing of 4H yet; the chart has it all.
      rerender({ interval: FOUR_HOURS, symbols: after });
      expect(result.current.displayedInterval).toBe(HOUR);
      expect(result.current.isSwitchingInterval).toBe(true);

      await answer(FOUR_HOURS);
      expect(result.current.displayedInterval).toBe(FOUR_HOURS);
      expect(result.current.isSwitchingInterval).toBe(false);
      // No picture of 4H had a compared symbol without its candles.
      expect(
        frames
          .filter(({ interval }) => interval === FOUR_HOURS.value)
          .flatMap(({ empty }) => empty),
      ).toEqual([]);
      expect(mockLogWarn).not.toHaveBeenCalled();
    },
  );

  it('goes to the interval picked last, past one whose compared candles never came', async () => {
    const { rerender, result } = renderChart({
      interval: HOUR,
      symbols: [ETH],
    });
    await answer(HOUR);
    rerender({ interval: FOUR_HOURS, symbols: [ETH] });
    rerender({ interval: DAY, symbols: [ETH] });
    expect(result.current.displayedInterval).toBe(HOUR);

    await answer(DAY);
    expect(result.current.displayedInterval).toBe(DAY);
    expect(frames.map(({ interval }) => interval)).not.toContain(
      FOUR_HOURS.value,
    );
    expect(frames[frames.length - 1]).toEqual({
      empty: [],
      interval: DAY.value,
    });
  });

  it('shows the cached interval after a second and logs how many compared symbols were not ready', async () => {
    jest.useFakeTimers();
    const symbols = [ETH, BTC_ON_NEW_PANE];
    const { rerender, result } = renderChart({ interval: HOUR, symbols });
    await answer(HOUR);
    rerender({ interval: FOUR_HOURS, symbols });
    act(() => {
      jest.advanceTimersByTime(
        TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT - 1,
      );
    });
    expect(result.current.displayedInterval).toBe(HOUR);
    expect(mockLogWarn).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.displayedInterval).toBe(FOUR_HOURS);
    expect(frames[frames.length - 1]).toEqual({
      empty: ['ETH', 'BTC'],
      interval: FOUR_HOURS.value,
    });
    expect(mockLogWarn.mock.calls).toEqual([
      [
        {
          info: '[TradingViewNativeCompare] interval handoff timed out: {"interval":"240","notReadyCount":2,"skipped":0}',
        },
      ],
    ]);
  });

  it.each([ETH, BTC_ON_NEW_PANE])(
    'does not keep the interval before for hidden $symbol, also once it is shown again',
    async (symbol) => {
      const hidden = [{ ...symbol, hidden: true }];
      const { rerender, result } = renderChart({
        interval: HOUR,
        symbols: hidden,
      });
      await answer(HOUR);
      rerender({ interval: FOUR_HOURS, symbols: hidden });
      expect(result.current.displayedInterval).toBe(FOUR_HOURS);

      // Shown before its candles came: the chart does not go back for it.
      rerender({ interval: FOUR_HOURS, symbols: [symbol] });
      expect(result.current.displayedInterval).toBe(FOUR_HOURS);
      await answer(FOUR_HOURS);
      expect(frames[frames.length - 1]).toEqual({
        empty: [],
        interval: FOUR_HOURS.value,
      });
    },
  );

  it('waits for a symbol shown again during the wait too, within the same second', async () => {
    jest.useFakeTimers();
    const before = [ETH, { ...BTC_ON_NEW_PANE, hidden: true }];
    const { rerender, result } = renderChart({
      interval: HOUR,
      symbols: before,
    });
    await answer(HOUR);
    rerender({ interval: FOUR_HOURS, symbols: before });
    act(() => {
      jest.advanceTimersByTime(
        TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT - 1,
      );
    });
    rerender({ interval: FOUR_HOURS, symbols: [ETH, BTC_ON_NEW_PANE] });
    // Drawn at once, from the candles it has of the interval before.
    expect(frames[frames.length - 1]).toEqual({
      empty: [],
      interval: HOUR.value,
    });
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.displayedInterval).toBe(FOUR_HOURS);
    expect(mockLogWarn.mock.calls[0][0].info).toContain('"notReadyCount":2');
  });

  it('does not keep the interval before for a symbol that joins the chart in the render that changes the interval', async () => {
    const { rerender, result } = renderChart({ interval: HOUR, symbols: [] });
    // The symbol was not on the chart the frame before: behind either
    // interval its line is empty until its candles come.
    rerender({ interval: FOUR_HOURS, symbols: [ETH] });
    expect(result.current.displayedInterval).toBe(FOUR_HOURS);
    expect(frames[frames.length - 1]).toEqual({
      empty: ['ETH'],
      interval: FOUR_HOURS.value,
    });

    await answer(FOUR_HOURS);
    expect(frames[frames.length - 1]).toEqual({
      empty: [],
      interval: FOUR_HOURS.value,
    });
  });
});
