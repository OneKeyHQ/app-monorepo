import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';

import { resolveMarketTopCoinNavigationTarget } from './resolveMarketTopCoinNavigationTarget';

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: {
      fetchMarketAssetDetail: jest.fn(),
    },
    serviceToken: {
      fetchTokenInfoOnly: jest.fn(),
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/networkUtils', () => ({
  __esModule: true,
  default: {
    getLocalNetworkInfo: jest.fn(),
  },
}));

describe('resolveMarketTopCoinNavigationTarget', () => {
  const fetchMarketAssetDetail = jest.spyOn(
    backgroundApiProxy.serviceMarket,
    'fetchMarketAssetDetail',
  );
  const fetchTokenInfoOnly = jest.spyOn(
    backgroundApiProxy.serviceToken,
    'fetchTokenInfoOnly',
  );
  const getLocalNetworkInfo = jest.spyOn(networkUtils, 'getLocalNetworkInfo');

  beforeEach(() => {
    jest.clearAllMocks();
    getLocalNetworkInfo.mockReturnValue({
      decimals: 18,
    } as ReturnType<typeof networkUtils.getLocalNetworkInfo>);
  });

  it('rejects empty, whitespace, null, and undefined quote fields instead of converting or throwing', async () => {
    fetchMarketAssetDetail.mockResolvedValue({
      asset: {
        assetId: 'eth',
        symbol: 'eth',
        name: 'Ethereum',
        logoUrl: 'https://example.com/eth.png',
      },
      market: {
        price: '',
        priceChange24hPercent: '   ',
        marketCap: null,
        volume24h: undefined,
      },
      selectedVariant: {
        variantId: 'eth-native',
        networkId: 'evm--1',
        tokenAddress: '',
        isNative: true,
      },
    } as unknown as IMarketAssetDetailData);

    const target = await resolveMarketTopCoinNavigationTarget({
      assetId: 'eth',
    });

    expect(target).toEqual(
      expect.objectContaining({
        price: undefined,
        change24h: undefined,
        marketCap: undefined,
        turnover: undefined,
        decimals: 18,
        symbol: 'ETH',
      }),
    );
  });

  it('loads contract decimals for non-native assets', async () => {
    fetchMarketAssetDetail.mockResolvedValue({
      asset: {
        assetId: 'usdc',
        symbol: 'usdc',
        name: 'USD Coin',
        logoUrl: 'https://example.com/usdc.png',
      },
      market: {
        price: '1.00',
        priceChange24hPercent: '0',
        marketCap: '50000000000',
        volume24h: '3000000000',
      },
      selectedVariant: {
        variantId: 'usdc-evm-1',
        networkId: 'evm--1',
        tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        isNative: false,
      },
    } as IMarketAssetDetailData);
    fetchTokenInfoOnly.mockResolvedValue({
      info: { decimals: 6 },
    } as Awaited<
      ReturnType<typeof backgroundApiProxy.serviceToken.fetchTokenInfoOnly>
    >);

    const target = await resolveMarketTopCoinNavigationTarget({
      assetId: 'usdc',
    });

    expect(fetchTokenInfoOnly).toHaveBeenCalledWith({
      networkId: 'evm--1',
      tokenAddress: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      autoHandleError: false,
    });
    expect(target?.decimals).toBe(6);
    expect(target?.change24h).toBe(0);
  });
});
