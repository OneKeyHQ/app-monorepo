import { readEarnAssetProtocols } from './readEarnAssetProtocols';

const mockFull = jest.fn<Promise<unknown>, unknown[]>();
const mockSymbols = jest.fn<Promise<unknown>, unknown[]>();
const mockList = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceStaking: {
    getAllProtocolList: (...args: unknown[]) => mockFull(...args),
    getAvailableAssets: (...args: unknown[]) => mockSymbols(...args),
    getProtocolList: (...args: unknown[]) => mockList(...args),
  },
}));
beforeEach(() => {
  mockFull.mockReset();
  mockSymbols.mockReset();
  mockList.mockReset();
});
it('uses one complete response without a per-symbol fan-out', async () => {
  const items = [{ symbol: 'ETH' }];
  mockFull.mockResolvedValue(items);
  await expect(readEarnAssetProtocols(['ETH'])).resolves.toEqual({
    items,
    hasError: false,
  });
  expect(mockList).not.toHaveBeenCalled();
  expect(mockSymbols).not.toHaveBeenCalled();
});
it('accepts a confirmed empty catalog and reports a cold asset list error for retry', async () => {
  mockFull.mockResolvedValue([]);
  mockSymbols.mockRejectedValueOnce('offline').mockResolvedValueOnce([]);
  await expect(readEarnAssetProtocols([])).resolves.toEqual({
    items: [],
    hasError: true,
  });
  await expect(readEarnAssetProtocols([])).resolves.toEqual({
    items: [],
    hasError: false,
  });
});
it('retains valid fallback rows while independently reporting the failed read', async () => {
  mockFull.mockResolvedValue([]);
  mockSymbols.mockResolvedValue([{ symbol: 'ETH' }, { symbol: 'USDC' }]);
  mockList
    .mockResolvedValueOnce([{ provider: { name: 'example' } }])
    .mockRejectedValueOnce('offline');
  await expect(
    readEarnAssetProtocols([], 'account', 'evm--1'),
  ).resolves.toEqual({
    items: [{ symbol: 'ETH', provider: { name: 'example' } }],
    hasError: true,
  });
  expect(mockList.mock.calls).toEqual(
    ['ETH', 'USDC'].map((symbol) => [
      {
        symbol,
        accountId: 'account',
        networkId: 'evm--1',
        throwOnReadError: true,
      },
    ]),
  );
});
