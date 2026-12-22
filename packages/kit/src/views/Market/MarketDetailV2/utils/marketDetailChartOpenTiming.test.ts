/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import {
  abandonMarketDetailChartOpen,
  clearMarketDetailChartOpenTiming,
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

function tapToken(tapped = token) {
  startMarketDetailChartOpen({
    ...tapped,
    isRequestedEarly: true,
    openedAt: Date.now(),
  });
}

function openPage(opened = token) {
  return renderHook((props) => useMarketDetailChartOpenVisit(props), {
    initialProps: { ...opened, isFocused: true },
  });
}

type IPage = ReturnType<typeof openPage>;

function showChart(page: IPage, chart: 'candles' | 'line' = 'line') {
  page.result.current({ chart, isKeptData: false, shownAt: Date.now() });
}

it('logs the time from the tap and tells a first open from the next one', () => {
  tapToken();
  // The route can hold the address in another case than the list row.
  const first = openPage({ networkId: 'evm--1', tokenAddress: '0xabc' });
  jest.advanceTimersByTime(420);
  showChart(first, 'candles');
  first.unmount();
  tapToken();
  const second = openPage();
  jest.advanceTimersByTime(90);
  const shownAt = Date.now();
  // The report can wait for a busy JS thread; the frame was on screen before.
  jest.advanceTimersByTime(400);
  second.result.current({ chart: 'candles', isKeptData: true, shownAt });
  // The refreshed candles are not another open.
  showChart(second, 'candles');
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

it('counts a chart the user opened without a tap on a list', () => {
  const other = { networkId: 'evm--1', tokenAddress: '0xdef' };
  const page = openPage(other);
  showChart(page);
  // The token selector of the page.
  page.rerender({ ...token, isFocused: true });
  showChart(page);
  page.unmount();
  expect(mockLog).not.toHaveBeenCalled();
  tapToken();
  showChart(openPage());
  expect(mockLog).toHaveBeenLastCalledWith(
    expect.objectContaining({ isFirstOpen: false }),
  );
  tapToken();
  showChart(openPage(), 'candles');
  expect(mockLog).toHaveBeenLastCalledWith(
    expect.objectContaining({ isFirstOpen: true }),
  );
});

it('counts a late report for the token that drew the chart', () => {
  const next = { networkId: 'evm--1', tokenAddress: '0xdef' };
  const page = openPage();
  const reportPrevious = page.result.current;
  tapToken(next);
  // A page reused for the tapped token.
  page.rerender({ ...next, isFocused: true });
  reportPrevious({ chart: 'line', isKeptData: false, shownAt: Date.now() });
  expect(mockLog).not.toHaveBeenCalled();
  jest.advanceTimersByTime(300);
  showChart(page);
  expect(mockLog).toHaveBeenCalledTimes(1);
  expect(mockLog).toHaveBeenLastCalledWith(
    expect.objectContaining({ durationMs: 300, isFirstOpen: true }),
  );
  page.unmount();
  tapToken();
  showChart(openPage());
  expect(mockLog).toHaveBeenLastCalledWith(
    expect.objectContaining({ isFirstOpen: false }),
  );
});

it.each(['going back', 'opening another page on top'])(
  'does not log a chart that shows after %s',
  (way) => {
    tapToken();
    const page = openPage();
    if (way === 'going back') {
      page.unmount();
    } else {
      page.rerender({ ...token, isFocused: false });
      page.rerender({ ...token, isFocused: true });
    }
    jest.advanceTimersByTime(30_000);
    showChart(page);
    showChart(openPage());
    expect(mockLog).not.toHaveBeenCalled();
  },
);

it('does not log after another chart is picked', () => {
  tapToken();
  const page = openPage();
  abandonMarketDetailChartOpen();
  showChart(page);
  expect(mockLog).not.toHaveBeenCalled();
});

it.each([
  ['another token', { networkId: 'evm--1', tokenAddress: '0xdef' }],
  ['the same token', token],
])(
  'times the page of the last tap when it covers one still loading: %s',
  (_name, next) => {
    tapToken();
    const covered = openPage();
    tapToken(next);
    const page = openPage(next);
    covered.rerender({ ...token, isFocused: false });
    showChart(covered);
    expect(mockLog).not.toHaveBeenCalled();
    showChart(page);
    expect(mockLog).toHaveBeenCalledTimes(1);
  },
);

it('drops a tap whose page is not the one that gets the focus', () => {
  tapToken();
  openPage({ networkId: 'evm--1', tokenAddress: '0xdef' });
  showChart(openPage());
  expect(mockLog).not.toHaveBeenCalled();
});
