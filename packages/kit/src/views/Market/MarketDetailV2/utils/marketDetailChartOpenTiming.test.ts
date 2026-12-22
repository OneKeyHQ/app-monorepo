/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import {
  abandonMarketDetailChartOpen,
  clearMarketDetailChartOpenTiming,
  finishMarketDetailChartOpen,
  startMarketDetailChartOpen,
  useMarketDetailChartOpenVisit,
} from './marketDetailChartOpenTiming';

const mockLog = jest.fn();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    market: {
      chart: {
        detailChartShown: (params: unknown) => {
          mockLog(params);
        },
      },
    },
  },
}));

const token = { networkId: 'evm--1', tokenAddress: '0xAbC' };
const NOW = 1_797_000_000_000;

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  mockLog.mockReset();
  clearMarketDetailChartOpenTiming();
});
afterEach(() => {
  jest.useRealTimers();
});

function open(durationMs: number) {
  startMarketDetailChartOpen({
    ...token,
    isRequestedEarly: true,
    openedAt: Date.now(),
  });
  jest.advanceTimersByTime(durationMs);
}

it('logs the time from the tap and tells a first open from the next one', () => {
  open(420);
  // The store can hold the address in another case than the list row.
  finishMarketDetailChartOpen({
    networkId: 'evm--1',
    tokenAddress: '0xabc',
    chart: 'candles',
    isKeptData: false,
    shownAt: Date.now(),
  });
  open(90);
  const shownAt = Date.now();
  // The report can wait for a busy JS thread; the frame was on screen before.
  jest.advanceTimersByTime(400);
  finishMarketDetailChartOpen({
    ...token,
    chart: 'candles',
    isKeptData: true,
    shownAt,
  });
  expect(mockLog.mock.calls).toEqual([
    [
      {
        chart: 'candles',
        durationMs: 420,
        isFirstOpen: true,
        isKeptData: false,
        isRequestedEarly: true,
      },
    ],
    [
      {
        chart: 'candles',
        durationMs: 90,
        isFirstOpen: false,
        isKeptData: true,
        isRequestedEarly: true,
      },
    ],
  ]);
});

it('logs one open once and never the chart of another token', () => {
  open(300);
  const shown = {
    chart: 'line' as const,
    isKeptData: false,
    shownAt: Date.now(),
  };
  finishMarketDetailChartOpen({ ...token, ...shown, tokenAddress: '0xdef' });
  expect(mockLog).not.toHaveBeenCalled();
  finishMarketDetailChartOpen({ ...token, ...shown });
  finishMarketDetailChartOpen({ ...token, ...shown });
  expect(mockLog).toHaveBeenCalledTimes(1);
});

describe('an open the user gives up before the chart shows', () => {
  const visit = (page: typeof token & { isFocused: boolean }) =>
    renderHook((props) => useMarketDetailChartOpenVisit(props), {
      initialProps: page,
    });
  const showChart = (shown = token) =>
    finishMarketDetailChartOpen({
      ...shown,
      chart: 'line',
      isKeptData: false,
      shownAt: Date.now(),
    });

  it.each(['going back', 'opening another page on top'])(
    'is not logged by a later chart of the token after %s',
    (way) => {
      open(200);
      const page = visit({ ...token, isFocused: true });
      if (way === 'going back') {
        page.unmount();
      } else {
        page.rerender({ ...token, isFocused: false });
        page.rerender({ ...token, isFocused: true });
      }
      jest.advanceTimersByTime(30_000);
      showChart();
      expect(mockLog).not.toHaveBeenCalled();
    },
  );

  it('is not logged after another chart is picked', () => {
    open(200);
    abandonMarketDetailChartOpen();
    showChart();
    expect(mockLog).not.toHaveBeenCalled();
  });

  it('keeps the timing of the token whose page replaces this one', () => {
    const page = visit({ ...token, isFocused: true });
    const next = { networkId: 'evm--1', tokenAddress: '0xdef' };
    startMarketDetailChartOpen({
      ...next,
      isRequestedEarly: true,
      openedAt: Date.now(),
    });
    page.unmount();
    showChart(next);
    expect(mockLog).toHaveBeenCalledTimes(1);
  });
});
