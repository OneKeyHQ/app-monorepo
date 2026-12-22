import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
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

const showToast = jest
  .spyOn(errorToastUtils, 'showToastOfError')
  .mockImplementation(() => undefined);

beforeEach(() => {
  mockFetch.mockReset();
  showToast.mockClear();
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

it.each([
  ['an EVM address', 'evm--1', '0xAbC', '0xabc'],
  ['a Move address', 'sui--mainnet', '0xAbC::pool::USD', '0xabc::pool::USD'],
  [
    'an address in a Move type argument',
    'sui--mainnet',
    '0x42::pool::LP<0xAB::usdc::USDC>',
    '0x42::pool::LP<0xab::usdc::USDC>',
  ],
])(
  'matches %s in another case',
  async (_name, networkId, tapped, tokenAddress) => {
    mockFetch.mockResolvedValue(response(1));
    sendMarketKLineRequestEarly({
      ...request,
      networkId,
      tokenAddress: tapped,
    });
    await fetchMarketTokenKLine({ ...request, networkId, tokenAddress });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  },
);

it.each([
  ['a base58 address', 'sol--101', 'TokenA', 'tokena'],
  ['a Move type', 'sui--mainnet', '0x42::pool::USD', '0x42::pool::Usd'],
])(
  'keeps the tokens apart when %s differs only in case',
  async (_name, networkId, tapped, tokenAddress) => {
    mockFetch.mockResolvedValueOnce(response(1)).mockResolvedValue(response(2));
    const other = { ...request, networkId, tokenAddress };
    sendMarketKLineRequestEarly({ ...other, tokenAddress: tapped });
    await expect(fetchMarketTokenKLine(other)).resolves.toEqual(response(2));
    // A tap on the other token sends its own request.
    sendMarketKLineRequestEarly(other);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  },
);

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

it.each([
  ['an API error without candles', undefined, 2],
  ['a token without candles', { points: [], total: 0 }, 1],
])(
  'answers the chart or lets it ask again after %s',
  async (_name, data, requestCount) => {
    mockFetch
      .mockResolvedValueOnce(data as IMarketTokenKLineResponse)
      .mockResolvedValue(response(2));
    sendMarketKLineRequestEarly(request);
    await Promise.resolve();
    await Promise.resolve();
    await fetchMarketTokenKLine(requestAfter(1));
    expect(mockFetch).toHaveBeenCalledTimes(requestCount);
  },
);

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

// What the background service rejects with when it was asked for no toast.
const createSilentError = (httpStatusCode: number) =>
  new OneKeyServerApiError({
    autoToast: false,
    code: httpStatusCode,
    httpStatusCode,
    message: 'failed',
  });

it.each([
  ['shows the 403 toast of a request the chart waits for', 403, {}, 1],
  [
    'leaves out the toast the chart asked not to show',
    403,
    { autoToast: false },
    0,
  ],
  ['shows no toast for a failure that raises none', 500, {}, 0],
])('%s', async (_name, httpStatusCode, chartOptions, toastCount) => {
  const error = createSilentError(httpStatusCode);
  let fail: () => void = () => undefined;
  mockFetch.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = () => reject(error);
    }),
  );
  sendMarketKLineRequestEarly(request);
  const chartResponse = fetchMarketTokenKLine({
    ...requestAfter(1),
    autoHandleError: false,
    ...chartOptions,
  });
  fail();
  await expect(chartResponse).rejects.toBe(error);
  expect(showToast).toHaveBeenCalledTimes(toastCount);
  // `showToastOfError` shows nothing for an error without it.
  expect(error.autoToast).toBe(toastCount > 0);
});

it('shows no toast for an early request that fails before the chart asks', async () => {
  mockFetch
    .mockRejectedValueOnce(createSilentError(403))
    .mockResolvedValue(response(2));
  sendMarketKLineRequestEarly(request);
  await Promise.resolve();
  await Promise.resolve();
  await fetchMarketTokenKLine(requestAfter(1));
  expect(showToast).not.toHaveBeenCalled();
});
