/** @jest-environment jsdom */
import { renderHook, waitFor } from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import type { IMarketAssetDetailData } from '@onekeyhq/shared/types/market';

import { usePendingMarketAsset } from './usePendingMarketAsset';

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

const baseAssetDetail: IMarketAssetDetailData = {
  about: '',
  asset: {
    assetId: 'btc',
    name: 'Bitcoin',
    symbol: 'BTC',
    logoUrl: 'https://cdn.example.com/btc-detail.png',
  },
  variants: [],
  selectedVariant: {
    variantId: 'btc-evm--1-0xbtc',
    networkId: 'evm--1',
    tokenAddress: '0xbtc',
    networkName: 'Ethereum',
    networkSymbol: 'ETH',
    networkLogoUrl: 'https://example.com/eth.png',
    isNative: false,
    isDefault: true,
  },
  market: {
    price: '100000',
    priceChange24h: '1000',
    priceChange24hPercent: '1',
    marketCap: '2000000',
    marketCapRank: 1,
    volume24h: '1000000',
    circulatingSupply: '20',
    fdv: '2100000',
    totalSupply: '21',
    maxSupply: '21',
  },
  performance: {
    priceChange7dPercent: '2',
    price7dAgo: '98000',
    priceChange30dPercent: '3',
    price30dAgo: '97000',
    priceChange3mPercent: '4',
    price3mAgo: '96000',
    priceChange1yPercent: '5',
    price1yAgo: '95000',
    allTimeHighChangePercent: '-10',
    allTimeHighPrice: '110000',
  },
};

describe('usePendingMarketAsset', () => {
  const serviceMarket = backgroundApiProxy.serviceMarket as jest.Mocked<
    typeof backgroundApiProxy.serviceMarket
  >;
  const serviceToken = backgroundApiProxy.serviceToken as jest.Mocked<
    typeof backgroundApiProxy.serviceToken
  >;

  beforeEach(() => {
    jest.clearAllMocks();
    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: { decimals: 8 },
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
  });

  it('preserves pendingMarketAsset.logoUrl as fallback when asset detail returns a different logo', async () => {
    const rowLogoUrl = 'https://list.example.com/btc-row.png';
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce(baseAssetDetail);
    const setParams = jest.fn();

    renderHook(() =>
      usePendingMarketAsset({
        params: {
          marketTokenId: 'btc',
          pendingMarketAsset: {
            symbol: 'BTC',
            name: 'Bitcoin',
            logoUrl: rowLogoUrl,
          },
        },
        setParams,
      }),
    );

    await waitFor(() => expect(setParams).toHaveBeenCalledTimes(1));

    expect(setParams).toHaveBeenCalledWith(
      expect.objectContaining({
        pendingMarketAsset: undefined,
        network: 'evm--1',
        tokenAddress: '0xbtc',
        legacyTokenPreview: expect.objectContaining({
          tokenImageUri: baseAssetDetail.asset.logoUrl,
          tokenImageUris: [baseAssetDetail.asset.logoUrl, rowLogoUrl],
        }),
      }),
    );
  });

  it('uses pendingMarketAsset.logoUrl when asset detail omits logoUrl', async () => {
    const rowLogoUrl = 'https://list.example.com/btc-row.png';
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce({
      ...baseAssetDetail,
      asset: {
        ...baseAssetDetail.asset,
        logoUrl: '',
      },
    });
    const setParams = jest.fn();

    renderHook(() =>
      usePendingMarketAsset({
        params: {
          marketTokenId: 'btc',
          pendingMarketAsset: {
            symbol: 'BTC',
            name: 'Bitcoin',
            logoUrl: rowLogoUrl,
          },
        },
        setParams,
      }),
    );

    await waitFor(() => expect(setParams).toHaveBeenCalledTimes(1));

    expect(setParams).toHaveBeenCalledWith(
      expect.objectContaining({
        pendingMarketAsset: undefined,
        legacyTokenPreview: expect.objectContaining({
          tokenImageUri: rowLogoUrl,
        }),
      }),
    );
  });
});
