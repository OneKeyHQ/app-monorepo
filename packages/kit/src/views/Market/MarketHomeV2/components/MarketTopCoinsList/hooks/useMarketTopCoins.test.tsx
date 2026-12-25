/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { travelModeManager } from '@onekeyhq/shared/src/travelMode';
import type {
  IMarketAssetDetailData,
  IMarketAssetListItem,
} from '@onekeyhq/shared/types/market';

import { useMarketTopCoins } from './useMarketTopCoins';

const mockToMarketDetailPage = jest.fn();
const mockUseToDetailPage = jest.fn(
  (_options?: unknown) => mockToMarketDetailPage,
);

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceMarket: {
      fetchMarketAssetDetail: jest.fn(),
      fetchMarketAssetList: jest.fn(),
    },
    serviceToken: {
      fetchTokenInfoOnly: jest.fn(),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: jest.fn(() => ({ result: [], isLoading: false })),
}));

jest.mock('../../MarketTokenList/hooks/useToMarketDetailPage', () => ({
  useToDetailPage: (options: unknown) => mockUseToDetailPage(options),
}));

const bitcoin: IMarketAssetListItem = {
  assetId: 'btc',
  price: '100000',
  volume24h: '1000000',
  marketCap: '2000000',
  symbol: 'BTC',
  logoUrl: 'https://example.com/btc.png',
  priceChange24hPercent: '1',
  priceChange7dPercent: '2',
  sparkline24h: [],
};

const bitcoinDetail: IMarketAssetDetailData = {
  about: '',
  asset: {
    assetId: 'btc',
    name: 'Bitcoin',
    symbol: 'BTC',
    logoUrl: 'https://example.com/btc.png',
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

describe('useMarketTopCoins', () => {
  const serviceMarket = backgroundApiProxy.serviceMarket as jest.Mocked<
    typeof backgroundApiProxy.serviceMarket
  >;
  const serviceToken = backgroundApiProxy.serviceToken as jest.Mocked<
    typeof backgroundApiProxy.serviceToken
  >;

  beforeEach(() => {
    jest.clearAllMocks();
    serviceMarket.fetchMarketAssetDetail.mockRejectedValue(
      new Error('utility unavailable'),
    );
    serviceToken.fetchTokenInfoOnly.mockResolvedValue({
      info: { decimals: 8 },
    } as Awaited<ReturnType<typeof serviceToken.fetchTokenInfoOnly>>);
    mockToMarketDetailPage.mockResolvedValue(undefined);
  });

  it('opens native detail without starting asset or token metadata requests', async () => {
    const originalIsNative = platformEnv.isNative;
    platformEnv.isNative = true;
    try {
      const { result } = renderHook(() => useMarketTopCoins());

      await act(async () => {
        await result.current.handleItemPress(bitcoin);
      });

      expect(mockToMarketDetailPage).toHaveBeenCalledWith(
        expect.objectContaining({ assetId: 'btc', symbol: 'BTC' }),
      );
      expect(serviceMarket.fetchMarketAssetDetail.mock.calls).toHaveLength(0);
      expect(serviceToken.fetchTokenInfoOnly.mock.calls).toHaveLength(0);
    } finally {
      platformEnv.isNative = originalIsNative;
    }
  });

  it('navigates with the default variant returned by the Asset detail API', async () => {
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce(bitcoinDetail);
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
    });

    expect(serviceMarket.fetchMarketAssetDetail.mock.calls).toContainEqual([
      {
        assetId: 'btc',
        currency: 'usd',
        autoHandleError: false,
      },
    ]);
    expect(serviceToken.fetchTokenInfoOnly.mock.calls).toContainEqual([
      {
        networkId: 'evm--1',
        tokenAddress: '0xbtc',
        autoHandleError: false,
      },
    ]);
    expect(mockToMarketDetailPage).toHaveBeenCalledWith({
      address: '0xbtc',
      change24h: 1,
      decimals: 8,
      isNative: false,
      marketCap: 2_000_000,
      marketTokenId: 'btc',
      marketVariantId: 'btc-evm--1-0xbtc',
      name: 'Bitcoin',
      networkId: 'evm--1',
      price: 100_000,
      symbol: 'BTC',
      tokenAddress: '0xbtc',
      tokenImageUri: 'https://example.com/btc.png',
      turnover: 1_000_000,
    });
  });

  it('keeps navigation available when token metadata is temporarily unavailable', async () => {
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce(bitcoinDetail);
    serviceToken.fetchTokenInfoOnly.mockRejectedValueOnce(
      new Error('metadata unavailable'),
    );
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
    });

    expect(mockToMarketDetailPage).toHaveBeenCalledWith(
      expect.objectContaining({
        decimals: undefined,
        marketTokenId: 'btc',
        marketVariantId: 'btc-evm--1-0xbtc',
      }),
    );
    expect(Toast.error).not.toHaveBeenCalled();
  });

  it('reports a detail lookup failure without opening a CoinGecko route', async () => {
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
      await result.current.handleItemPress(bitcoin);
    });

    expect(serviceMarket.fetchMarketAssetDetail.mock.calls).toHaveLength(2);
    expect(mockToMarketDetailPage).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledTimes(2);
  });

  it.each([
    {
      name: 'a non-native variant without a token address',
      selectedVariant: {
        ...bitcoinDetail.selectedVariant,
        tokenAddress: '',
      },
    },
    {
      name: 'a variant with an unknown network',
      selectedVariant: {
        ...bitcoinDetail.selectedVariant,
        networkId: 'unknown--network',
      },
    },
  ])('rejects $name', async ({ selectedVariant }) => {
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce({
      ...bitcoinDetail,
      selectedVariant,
    });
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
    });

    expect(mockToMarketDetailPage).not.toHaveBeenCalled();
    expect(Toast.error).toHaveBeenCalledWith({
      title: ETranslations.global_an_error_occurred,
    });
  });

  it('does not open a Top Coin while travel mode is active', async () => {
    const runtimeSpy = jest
      .spyOn(travelModeManager, 'getRuntimeEnvironmentSync')
      .mockReturnValue({
        profile: { kind: 'travel-mode' },
      } as ReturnType<typeof travelModeManager.getRuntimeEnvironmentSync>);
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce(bitcoinDetail);
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
    });

    expect(serviceMarket.fetchMarketAssetDetail.mock.calls).toHaveLength(0);
    expect(mockToMarketDetailPage).not.toHaveBeenCalled();
    runtimeSpy.mockRestore();
  });

  it('forwards detail replacement mode to the detail navigation owner', () => {
    renderHook(() => useMarketTopCoins({ replaceCurrentDetail: true }));

    expect(mockUseToDetailPage).toHaveBeenCalledWith({
      marketTokenCategory: 'top_coins',
      replaceCurrentDetail: true,
      from: 'DetailSwitch',
    });
  });

  it('reports a navigation failure and releases the navigation guard', async () => {
    serviceMarket.fetchMarketAssetDetail.mockResolvedValue(bitcoinDetail);
    mockToMarketDetailPage
      .mockRejectedValueOnce(new Error('navigation unavailable'))
      .mockResolvedValueOnce(undefined);
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
      await result.current.handleItemPress(bitcoin);
    });

    expect(Toast.error).toHaveBeenCalledWith({
      title: ETranslations.global_an_error_occurred,
    });
    expect(mockToMarketDetailPage).toHaveBeenCalledTimes(2);
  });

  it('falls back to the Top Coins row logo when the asset detail omits logoUrl', async () => {
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce({
      ...bitcoinDetail,
      asset: {
        ...bitcoinDetail.asset,
        logoUrl: '',
      },
    });
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
    });

    expect(mockToMarketDetailPage).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenImageUri: bitcoin.logoUrl,
      }),
    );
  });

  it('keeps a populated detail logo first and carries the row logo as fallback', async () => {
    const detailLogoUrl = 'https://cdn.example.com/btc-detail.png';
    serviceMarket.fetchMarketAssetDetail.mockResolvedValueOnce({
      ...bitcoinDetail,
      asset: {
        ...bitcoinDetail.asset,
        logoUrl: detailLogoUrl,
      },
    });
    const { result } = renderHook(() => useMarketTopCoins());

    await act(async () => {
      await result.current.handleItemPress(bitcoin);
    });

    expect(mockToMarketDetailPage).toHaveBeenCalledWith(
      expect.objectContaining({
        tokenImageUri: detailLogoUrl,
        tokenImageUris: [detailLogoUrl, bitcoin.logoUrl],
      }),
    );
  });
});
