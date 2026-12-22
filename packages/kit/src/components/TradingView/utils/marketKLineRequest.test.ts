import type { IMarketTokenKLineResponse } from '@onekeyhq/shared/types/marketV2';

import {
  clearMarketKLineEarlyRequest,
  fetchMarketTokenKLine,
  sendMarketKLineRequestEarly,
} from './marketKLineRequest';

const mockFetch = jest.fn<Promise<IMarketTokenKLineResponse>, [unknown]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketTokenKline: (params: unknown) => mockFetch(params),
    },
  },
}));

const NOW = 1_797_000_000;
const HOUR = 3600;
const request = {
  interval: '1H',
  networkId: 'sol--101',
  timeFrom: NOW - 2000 * HOUR,
  timeTo: NOW,
  tokenAddress: 'TokenA',
};
// The same request as the chart makes it, some seconds after the tap.
const requestAfter = (seconds: number) => ({
  ...request,
  timeFrom: request.timeFrom + seconds,
  timeTo: request.timeTo + seconds,
});
const response = (close: number): IMarketTokenKLineResponse => ({
  points: [{ o: close, h: close, l: close, c: close, v: 1, t: NOW - HOUR }],
  total: 1,
});

beforeEach(() => {
  mockFetch.mockReset();
  clearMarketKLineEarlyRequest();
});

it('hands the early response to the chart, once and without a second request', async () => {
  mockFetch.mockResolvedValueOnce(response(1)).mockResolvedValue(response(2));
  sendMarketKLineRequestEarly(request);
  expect(mockFetch.mock.calls).toEqual([
    [{ ...request, autoHandleError: false, autoToast: false }],
  ]);

  await expect(fetchMarketTokenKLine(requestAfter(1))).resolves.toEqual(
    response(1),
  );
  expect(mockFetch).toHaveBeenCalledTimes(1);

  // The chart's next refresh is a request of its own.
  await expect(fetchMarketTokenKLine(requestAfter(1))).resolves.toEqual(
    response(2),
  );
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it.each([
  ['another token', { ...request, tokenAddress: 'TokenB' }],
  ['another network', { ...request, networkId: 'evm--1' }],
  ['another interval', { ...request, interval: '4H' }],
  ['another time range', { ...request, timeFrom: NOW - 24 * HOUR }],
  ['an older time', requestAfter(-1)],
  ['a time too long after the tap', requestAfter(11)],
])('does not answer a request for %s', async (_name, chartRequest) => {
  mockFetch.mockResolvedValueOnce(response(1)).mockResolvedValue(response(2));
  sendMarketKLineRequestEarly(request);
  await expect(
    fetchMarketTokenKLine({ ...chartRequest, autoHandleError: false }),
  ).resolves.toEqual(response(2));
  expect(mockFetch).toHaveBeenLastCalledWith({
    ...chartRequest,
    autoHandleError: false,
  });
});

it('answers a range that starts at 0 for the longest interval', async () => {
  mockFetch.mockResolvedValue(response(1));
  sendMarketKLineRequestEarly({ ...request, interval: '1M', timeFrom: 0 });
  await fetchMarketTokenKLine({
    ...requestAfter(2),
    interval: '1M',
    timeFrom: 0,
  });
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('sends one request for two taps on the same token', () => {
  mockFetch.mockResolvedValue(response(1));
  sendMarketKLineRequestEarly(request);
  sendMarketKLineRequestEarly(requestAfter(1));
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('lets the chart send its own request when the early one already failed', async () => {
  mockFetch
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(response(2));
  sendMarketKLineRequestEarly(request);
  await Promise.resolve();
  await Promise.resolve();
  await expect(fetchMarketTokenKLine(requestAfter(1))).resolves.toEqual(
    response(2),
  );
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it('fails the chart request when the early one fails while the chart waits', async () => {
  let fail: (error: Error) => void = () => undefined;
  mockFetch.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    }),
  );
  sendMarketKLineRequestEarly(request);
  const chartResponse = fetchMarketTokenKLine(requestAfter(1));
  fail(new Error('timeout'));
  await expect(chartResponse).rejects.toThrow('timeout');
  // Not a second wait of the same length: the chart's own retry comes next.
  expect(mockFetch).toHaveBeenCalledTimes(1);
});
