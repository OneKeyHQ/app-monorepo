import {
  clearMarketDetailChartOpenTiming,
  finishMarketDetailChartOpen,
  startMarketDetailChartOpen,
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
  });
  open(90);
  finishMarketDetailChartOpen({ ...token, chart: 'candles', isKeptData: true });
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
  const shown = { chart: 'line' as const, isKeptData: false };
  finishMarketDetailChartOpen({ ...token, ...shown, tokenAddress: '0xdef' });
  expect(mockLog).not.toHaveBeenCalled();
  finishMarketDetailChartOpen({ ...token, ...shown });
  finishMarketDetailChartOpen({ ...token, ...shown });
  expect(mockLog).toHaveBeenCalledTimes(1);
});
