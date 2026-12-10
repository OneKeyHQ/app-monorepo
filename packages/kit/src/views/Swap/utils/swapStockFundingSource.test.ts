import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import {
  peekStockFundingSource,
  refreshStockFundingSource,
  resetStockFundingSourcesForTest,
  resolveStockFundingSource,
} from './swapStockFundingSource';

const mockFetch = jest.fn<Promise<ISwapToken | undefined>, [unknown]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundingFromToken: (params: unknown) => mockFetch(params),
    },
  },
}));

const account = { accountKey: 'wallet|account', indexedAccountId: 'account' };
const toToken: ISwapToken = {
  symbol: 'USDC',
  networkId: 'evm--56',
  contractAddress: '0xusdc',
  decimals: 18,
};
const source: ISwapToken = {
  ...toToken,
  networkId: 'evm--1',
  contractAddress: '0xsource',
};
const query = { account, toToken };

beforeEach(() => {
  jest.useFakeTimers();
  resetStockFundingSourcesForTest();
  mockFetch.mockReset().mockResolvedValue(source);
});
afterEach(() => {
  jest.useRealTimers();
});

it('remembers the last answer per account and pay token', async () => {
  expect(peekStockFundingSource(query)).toBeUndefined();
  await expect(refreshStockFundingSource(query)).resolves.toEqual(source);
  expect(mockFetch).toHaveBeenCalledWith({ stockFunding: account, toToken });
  expect(peekStockFundingSource(query)?.token).toEqual(source);
  expect(
    peekStockFundingSource({
      account: { ...account, accountKey: 'other' },
      toToken,
    }),
  ).toBeUndefined();
  expect(
    peekStockFundingSource({
      account,
      toToken: { ...toToken, contractAddress: '0xusdt' },
    }),
  ).toBeUndefined();
});

it('remembers that nothing can fund the pay token', async () => {
  mockFetch.mockResolvedValue(undefined);
  await refreshStockFundingSource(query);
  expect(peekStockFundingSource(query)).toEqual({
    token: undefined,
    updatedAt: Date.now(),
  });
});

it('shares one request between concurrent callers', async () => {
  await Promise.all([
    refreshStockFundingSource(query),
    refreshStockFundingSource(query),
  ]);
  expect(mockFetch).toHaveBeenCalledTimes(1);
  await refreshStockFundingSource(query);
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it('keeps the last answer when a refresh fails', async () => {
  await refreshStockFundingSource(query);
  mockFetch.mockRejectedValue(new Error('offline'));
  await expect(refreshStockFundingSource(query)).rejects.toThrow('offline');
  expect(peekStockFundingSource(query)?.token).toEqual(source);
});

it('starts the funding swap on a source remembered within three minutes', async () => {
  await refreshStockFundingSource(query);
  mockFetch.mockReturnValue(new Promise(() => undefined));
  jest.advanceTimersByTime(3 * 60 * 1000);
  await expect(resolveStockFundingSource(query)).resolves.toEqual(source);
  expect(mockFetch).toHaveBeenCalledTimes(1);
});

it('asks again for an older source, an unknown one, or a remembered nothing', async () => {
  await expect(resolveStockFundingSource(query)).resolves.toEqual(source);
  expect(mockFetch).toHaveBeenCalledTimes(1);

  jest.advanceTimersByTime(3 * 60 * 1000 + 1);
  const newer = { ...source, contractAddress: '0xnewer' };
  mockFetch.mockResolvedValue(newer);
  await expect(resolveStockFundingSource(query)).resolves.toEqual(newer);
  expect(mockFetch).toHaveBeenCalledTimes(2);

  mockFetch.mockResolvedValue(undefined);
  await refreshStockFundingSource(query);
  mockFetch.mockResolvedValue(source);
  await expect(resolveStockFundingSource(query)).resolves.toEqual(source);
  expect(mockFetch).toHaveBeenCalledTimes(4);
});

it('forgets the least recently answered entries beyond twenty', async () => {
  await refreshStockFundingSource(query);
  for (let index = 0; index < 20; index += 1) {
    // eslint-disable-next-line no-await-in-loop
    await refreshStockFundingSource({
      account: { ...account, accountKey: `other-${index}` },
      toToken,
    });
  }
  expect(peekStockFundingSource(query)).toBeUndefined();
});
