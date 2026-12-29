/** @jest-environment jsdom */

import { useMarketBannerDetail } from '.';

import { render, renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IMarketStockPublicItem,
  IMarketTokenListItem,
} from '@onekeyhq/shared/types/marketV2';

import { getStockPeRatioValue } from '../../MarketHomeV2/components/MarketTokenList/utils/tokenListHelpers';

const mockNetworkList = [
  {
    networkId: 'evm--143',
    index: 1,
    name: 'Monad',
    logoUrl: 'https://example.com/monad.png',
    explorerUrl: 'https://example.com',
    chainId: '143',
  },
];
const mockFetchStocks = jest.fn<Promise<IMarketStockPublicItem[]>, []>();
const mockFetchSpot = jest.fn<Promise<IMarketTokenListItem[]>, []>();
const mockFetchStockBatch = jest.fn<
  Promise<IMarketStockPublicItem[]>,
  [{ stockIds: string[] }]
>();
let mockRequest: () => Promise<unknown>;
let mockTickerResult: IMarketTokenListItem[] = [
  {
    address: '0xmonad',
    name: 'Monad Token',
    symbol: 'MON',
    decimals: 18,
    networkId: 'evm--143',
  },
];
const mockBannerSort = {
  sortBy: undefined,
  sortType: undefined,
};
const mockSetBannerSort = jest.fn();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarketV2: {
      fetchMarketBannerTokenList: () => mockFetchSpot(),
      fetchMarketBannerStockTokenList: (...args: []) =>
        mockFetchStocks(...args),
      fetchMarketStockBatch: (...args: [{ stockIds: string[] }]) =>
        mockFetchStockBatch(...args),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (request: () => Promise<unknown>) => {
    mockRequest = request;
    return { result: mockTickerResult, isLoading: false };
  },
}));

jest.mock('@onekeyhq/kit/src/views/Market/hooks', () => ({
  useMarketBasicConfig: () => ({ networkList: mockNetworkList }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useMarketBannerListSortAtom: () => [mockBannerSort, mockSetBannerSort],
}));

it.each([true, false])(
  'keeps banner detail tokens supported by Web=%s',
  async (isWeb) => {
    const platform = jest.replaceProperty(platformEnv, 'isWeb', isWeb);
    const monero = {
      address: '',
      name: 'Monero',
      symbol: 'XMR',
      decimals: 12,
      chainId: 'xmr--0',
    };
    const monad = mockTickerResult[0];
    mockFetchSpot.mockResolvedValue([monero, monad]);
    try {
      renderHook(() =>
        useMarketBannerDetail({ tokenListId: 'spot', isPerps: false }),
      );
      await expect(mockRequest()).resolves.toEqual(
        isWeb ? [monad] : [monero, monad],
      );
    } finally {
      platform.restore();
    }
  },
);

describe('useMarketBannerDetail network logos', () => {
  it('uses dynamic Market config logos for banner rows', () => {
    let latestNetworkLogoUri: string | undefined;
    let latestStockItems: IMarketStockPublicItem[] | undefined;

    function Probe() {
      const { mobileData, stockItems } = useMarketBannerDetail({
        tokenListId: 'dynamic-network-list',
        isPerps: false,
      });
      latestNetworkLogoUri = mobileData[0]?.networkLogoUri;
      latestStockItems = stockItems;
      return null;
    }

    render(<Probe />);

    expect(latestNetworkLogoUri).toBe('https://example.com/monad.png');
    expect(latestStockItems).toEqual([]);
  });
});

it.each(['27.46', '0', '-3.5', undefined])(
  'preserves stock identity and P/E (%s) through API mapping',
  async (peRatio) => {
    mockFetchStocks.mockResolvedValue([
      {
        stockId: 'AAPL',
        name: 'Apple',
        symbol: 'AAPL',
        logoUrl: '',
        price: '100',
        priceChange24hPercent: '1',
        assetType: 'stock',
        currency: 'USD',
        peRatio,
      },
    ]);
    const { result, rerender } = renderHook(() =>
      useMarketBannerDetail({
        tokenListId: 'stocks',
        isPerps: false,
        isStock: true,
      }),
    );
    const response = await mockRequest();
    expect(response).toEqual([
      expect.objectContaining({ address: '', stockId: 'AAPL' }),
    ]);
    mockTickerResult = response as typeof mockTickerResult;
    rerender();
    expect(result.current.mobileData[0].address).toBe('');
    expect(result.current.mobileData[0].stock?.stockId).toBe('AAPL');
    expect(getStockPeRatioValue(result.current.listResult.data[0])).toBe(
      peRatio,
    );
    expect(result.current.stockItems).toHaveLength(1);
  },
);

it('returns raw stock rows for the desktop stock table', async () => {
  const stock: IMarketStockPublicItem = {
    stockId: 'TSLA',
    name: 'Tesla',
    symbol: 'TSLA',
    logoUrl: '',
    price: '250',
    priceChange24hPercent: '-1.2',
    marketCap: '800000000000',
    volume24h: '9000000000',
    assetType: 'stock',
    currency: 'USD',
    sparkline: [249, 250],
  };
  mockFetchStocks.mockResolvedValue([stock]);
  const { result, rerender } = renderHook(() =>
    useMarketBannerDetail({
      tokenListId: 'stocks',
      isPerps: false,
      isStock: true,
    }),
  );
  const response = await mockRequest();
  mockTickerResult = response as typeof mockTickerResult;
  rerender();
  expect(result.current.stockItems).toEqual([stock]);
  // The desktop table must receive the untouched API row, not a mapped copy.
  expect(result.current.stockItems[0]).toBe(stock);
  expect(result.current.mobileData[0].stock?.stockId).toBe('TSLA');
});

beforeEach(() => {
  mockFetchStockBatch.mockReset();
  mockFetchStockBatch.mockResolvedValue([]);
});

const bannerStockA: IMarketStockPublicItem = {
  stockId: 'A',
  name: 'Agilent',
  symbol: 'A',
  logoUrl: '',
  assetType: 'stock',
  currency: 'USD',
};
const bannerStockAapl: IMarketStockPublicItem = {
  stockId: 'AAPL',
  name: 'Apple',
  symbol: 'AAPL',
  logoUrl: '',
  price: '100',
  assetType: 'stock',
  currency: 'USD',
};

it('merges the batch rows over the banner rows in banner order', async () => {
  const batchVariants = [{ tokenId: 'spot_token:xstock:1', issuer: 'xstock' }];
  mockFetchStocks.mockResolvedValue([bannerStockA, bannerStockAapl]);
  mockFetchStockBatch.mockResolvedValue([
    { ...bannerStockAapl, price: '101', variants: batchVariants },
    { ...bannerStockA, price: '50' },
  ]);
  const { result, rerender } = renderHook(() =>
    useMarketBannerDetail({
      tokenListId: 'stocks',
      isPerps: false,
      isStock: true,
    }),
  );
  const response = await mockRequest();
  mockTickerResult = response as typeof mockTickerResult;
  rerender();
  expect(mockFetchStockBatch).toHaveBeenCalledWith({
    stockIds: ['A', 'AAPL'],
  });
  expect(result.current.stockItems.map((item) => item.stockId)).toEqual([
    'A',
    'AAPL',
  ]);
  expect(result.current.stockItems[0].price).toBe('50');
  expect(result.current.stockItems[1].variants).toEqual(batchVariants);
});

it('keeps the banner rows when the batch request fails', async () => {
  mockFetchStocks.mockResolvedValue([bannerStockAapl]);
  mockFetchStockBatch.mockRejectedValue(new Error('batch unavailable'));
  const { result, rerender } = renderHook(() =>
    useMarketBannerDetail({
      tokenListId: 'stocks',
      isPerps: false,
      isStock: true,
    }),
  );
  const response = await mockRequest();
  mockTickerResult = response as typeof mockTickerResult;
  rerender();
  expect(result.current.stockItems).toHaveLength(1);
  expect(result.current.stockItems[0]).toBe(bannerStockAapl);
});
