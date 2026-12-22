/** @jest-environment jsdom */

import { SUI_TYPE_ARG } from '@mysten/sui/utils';
import { renderHook } from '@testing-library/react';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import type {
  IMarketTokenDetail,
  IMarketTokenDetailPreview,
} from '@onekeyhq/shared/types/marketV2';

import {
  preserveMarketDetailPreviewImage,
  useMarketDetailDisplayData,
} from './useMarketDetailDisplayData';

const mockTokenDetailData: {
  tokenDetail: IMarketTokenDetail | undefined;
  tokenDetailPreview: IMarketTokenDetailPreview | undefined;
  isLoading: boolean;
  tokenAddress: string;
  networkId: string;
  isNative: boolean;
  websocketConfig: undefined;
  perpsInfo: undefined;
  isReady: boolean;
  isStockToken: boolean;
} = {
  tokenDetail: undefined,
  tokenDetailPreview: undefined,
  isLoading: false,
  tokenAddress: '',
  networkId: '',
  isNative: false,
  websocketConfig: undefined,
  perpsInfo: undefined,
  isReady: false,
  isStockToken: true,
};
let mockStockPreview:
  | {
      stockId: string;
      symbol: string;
      name: string;
      logoUrl: string;
    }
  | undefined;

jest.mock('./useTokenDetail', () => ({
  useTokenDetail: () => mockTokenDetailData,
}));

jest.mock('./StockDetailContext', () => ({
  useStockDetail: () => ({ stockPreview: mockStockPreview }),
}));

describe('useMarketDetailDisplayData', () => {
  beforeEach(() => {
    mockTokenDetailData.tokenDetail = undefined;
    mockTokenDetailData.tokenDetailPreview = undefined;
    mockTokenDetailData.tokenAddress = '';
    mockTokenDetailData.networkId = '';
    mockTokenDetailData.isNative = false;
    mockStockPreview = undefined;
  });

  it('uses a stock route preview before token detail is available', () => {
    mockTokenDetailData.tokenAddress = '0xaapl';
    mockTokenDetailData.networkId = 'evm--1';
    mockStockPreview = {
      stockId: 'AAPL',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: 'https://example.com/aapl.png',
    };

    const { result } = renderHook(() => useMarketDetailDisplayData());

    expect(result.current.tokenDetail).toMatchObject({
      address: '0xaapl',
      networkId: 'evm--1',
      symbol: 'AAPL',
      name: 'Apple Inc.',
      logoUrl: 'https://example.com/aapl.png',
      decimalsResolved: false,
      logoUrls: ['https://example.com/aapl.png'],
    });
    expect(result.current.isPreviewTokenDetail).toBe(true);
    expect(result.current.isStockToken).toBe(true);
  });

  it.each([
    { source: 'preview', networkId: 'btc--0', decimals: 8 },
    { source: 'cached detail', networkId: 'btc--0', decimals: 8 },
    { source: 'preview', networkId: 'evm--1', decimals: 18 },
    { source: 'preview', networkId: 'sol--101', decimals: 9 },
  ])(
    'uses native decimals for $networkId before $source metadata refreshes',
    ({ source, networkId, decimals }) => {
      mockTokenDetailData.networkId = networkId;
      mockTokenDetailData.isNative = true;
      const token = {
        address: '',
        networkId,
        isNative: true,
        name: 'Native asset',
        symbol: 'NATIVE',
        logoUrl: '',
        decimals: 0,
      };
      if (source === 'preview') {
        mockTokenDetailData.tokenDetailPreview = { ...token, selectedAt: 1 };
      } else {
        mockTokenDetailData.tokenDetail = { ...token, decimalsResolved: true };
      }

      const { result } = renderHook(useMarketDetailDisplayData);

      expect(result.current.tokenDetail).toMatchObject({
        networkId,
        decimals,
        decimalsResolved: true,
      });
      expect(result.current.isPreviewTokenDetail).toBe(source === 'preview');
    },
  );

  it('keeps zero decimals for a non-native token on a native-capable network', () => {
    const tokenAddress = '0x0000000000000000000000000000000000000001';
    mockTokenDetailData.networkId = 'evm--1';
    mockTokenDetailData.tokenAddress = tokenAddress;
    mockTokenDetailData.tokenDetail = {
      address: tokenAddress,
      networkId: 'evm--1',
      isNative: false,
      name: 'Indivisible token',
      symbol: 'TOKEN',
      logoUrl: '',
      decimals: 0,
      decimalsResolved: true,
    };

    const { result } = renderHook(useMarketDetailDisplayData);

    expect(result.current.tokenDetail).toBe(mockTokenDetailData.tokenDetail);
    expect(result.current.tokenDetail?.decimals).toBe(0);
  });

  it.each([
    { address: '0x2::sui::SUI', hasPreview: false },
    { address: '0x2::sui::SUI', hasPreview: true },
    { address: SUI_TYPE_ARG, hasPreview: false },
    { address: SUI_TYPE_ARG, hasPreview: true },
  ])(
    'shows full SUI details on an addressless native route (address: $address, preview: $hasPreview)',
    ({ address, hasPreview }) => {
      const networkId = getNetworkIdsMap().sui;
      mockTokenDetailData.tokenAddress = '';
      mockTokenDetailData.networkId = networkId;
      mockTokenDetailData.isNative = true;
      mockTokenDetailData.tokenDetail = {
        address,
        networkId,
        symbol: 'SUI',
        name: 'Sui',
        decimals: 9,
        logoUrl: 'https://example.com/sui.png',
        price: '2.5',
      };
      if (hasPreview) {
        mockTokenDetailData.tokenDetailPreview = {
          address: '',
          networkId,
          isNative: true,
          symbol: 'SUI',
          name: 'Sui',
          decimals: 9,
          selectedAt: 1,
        };
      }

      const { result } = renderHook(() => useMarketDetailDisplayData());
      expect(result.current.tokenDetail).toEqual({
        ...mockTokenDetailData.tokenDetail,
        logoUrls: ['https://example.com/sui.png'],
      });
      expect(result.current.isPreviewTokenDetail).toBe(false);
    },
  );

  it('hides the previous native token while the next token loads or fails', () => {
    mockTokenDetailData.tokenAddress = '';
    mockTokenDetailData.networkId = 'sol--101';
    mockTokenDetailData.isNative = true;
    mockTokenDetailData.isLoading = true;
    mockTokenDetailData.tokenDetail = {
      address: '',
      networkId: 'evm--1',
      isNative: true,
      symbol: 'ETH',
      name: 'Ethereum',
      decimals: 18,
      logoUrl: 'https://example.com/eth.png',
    };
    const { result, rerender } = renderHook(() => useMarketDetailDisplayData());
    expect(result.current.tokenDetail).toBeUndefined();

    mockTokenDetailData.isLoading = false;
    rerender();
    expect(result.current.tokenDetail).toBeUndefined();

    mockTokenDetailData.tokenDetail = {
      ...mockTokenDetailData.tokenDetail,
      networkId: 'sol--101',
      symbol: 'SOL',
      name: 'Solana',
      decimals: 9,
      logoUrl: 'https://example.com/sol.png',
    };
    rerender();
    expect(result.current.tokenDetail?.symbol).toBe('SOL');
    expect(result.current.isPreviewTokenDetail).toBe(false);
  });

  it('hides a previous contract token on the same network without a preview', () => {
    mockTokenDetailData.tokenAddress =
      '0x0000000000000000000000000000000000000002';
    mockTokenDetailData.networkId = 'evm--1';
    mockTokenDetailData.tokenDetail = {
      address: '0x0000000000000000000000000000000000000001',
      networkId: 'evm--1',
      symbol: 'OLD',
      name: 'Old Token',
      decimals: 18,
      logoUrl: '',
    };
    const { result } = renderHook(() => useMarketDetailDisplayData());
    expect(result.current.tokenDetail).toBeUndefined();
  });

  it('prefers a new preview over a stale full token detail', () => {
    mockTokenDetailData.tokenAddress =
      '0x0000000000000000000000000000000000000002';
    mockTokenDetailData.networkId = 'evm--1';
    mockTokenDetailData.tokenDetail = {
      address: '0x0000000000000000000000000000000000000001',
      networkId: 'evm--1',
      symbol: 'OLD',
      name: 'Old Token',
      decimals: 18,
      logoUrl: 'https://example.com/old.png',
    } as IMarketTokenDetail;
    mockTokenDetailData.tokenDetailPreview = {
      address: '0x0000000000000000000000000000000000000002',
      networkId: 'evm--1',
      symbol: 'NEW',
      name: 'New Token',
      decimals: 18,
      tokenImageUri: 'https://example.com/new.png',
      selectedAt: 1,
    };

    const { result } = renderHook(() => useMarketDetailDisplayData());

    expect(result.current.tokenDetail).toMatchObject({
      address: '0x0000000000000000000000000000000000000002',
      symbol: 'NEW',
      logoUrl: 'https://example.com/new.png',
    });
    expect(result.current.isPreviewTokenDetail).toBe(true);
  });

  it('keeps the preview image mode after the detail response clears the preview', () => {
    const address = '0x0000000000000000000000000000000000000001';
    const logoUrl = 'https://example.com/token.png';
    mockTokenDetailData.tokenAddress = address;
    mockTokenDetailData.networkId = 'evm--1';
    mockTokenDetailData.tokenDetailPreview = {
      address,
      networkId: 'evm--1',
      name: 'Token',
      symbol: 'TOKEN',
      decimals: 18,
      tokenImageUri: logoUrl,
      price: 1,
      selectedAt: 1,
    };
    const { result, rerender } = renderHook(useMarketDetailDisplayData);
    expect(result.current.tokenDetail?.logoUrls).toEqual([logoUrl]);

    mockTokenDetailData.tokenDetail = {
      address,
      networkId: 'evm--1',
      name: 'Token',
      symbol: 'TOKEN',
      decimals: 18,
      logoUrl,
      logoUrls: [logoUrl, 'https://example.com/fallback.png'],
      price: '2',
    };
    mockTokenDetailData.tokenDetailPreview = undefined;
    rerender();
    expect(result.current.tokenDetail).toMatchObject({ logoUrl, price: '2' });
    expect(result.current.tokenDetail?.logoUrls).toEqual([
      logoUrl,
      'https://example.com/fallback.png',
    ]);
    expect(result.current.isPreviewTokenDetail).toBe(false);

    mockTokenDetailData.tokenDetail = {
      ...mockTokenDetailData.tokenDetail,
      price: '3',
    };
    rerender();
    expect(result.current.tokenDetail?.logoUrls).toEqual([
      logoUrl,
      'https://example.com/fallback.png',
    ]);
    expect(result.current.tokenDetail?.price).toBe('3');

    mockTokenDetailData.tokenDetail = {
      ...mockTokenDetailData.tokenDetail,
      logoUrls: undefined,
    };
    rerender();
    expect(result.current.tokenDetail?.logoUrls).toEqual([logoUrl]);

    // Losing the detail must not resurrect preview quotes or trading metadata.
    mockTokenDetailData.tokenDetail = undefined;
    rerender();
    expect(result.current.tokenDetail).toBeUndefined();

    // Switching away also discards the retained image for a later return.
    mockTokenDetailData.tokenAddress =
      '0x0000000000000000000000000000000000000002';
    rerender();
    mockTokenDetailData.tokenAddress = address;
    mockTokenDetailData.tokenDetail = {
      address,
      networkId: 'evm--1',
      name: 'Token',
      symbol: 'TOKEN',
      decimals: 18,
      logoUrl,
      logoUrls: [logoUrl],
    };
    rerender();
    expect(result.current.tokenDetail).toBe(mockTokenDetailData.tokenDetail);
  });
});

describe('preserveMarketDetailPreviewImage', () => {
  const previewTokenDetail: IMarketTokenDetail = {
    address: '0xmarket',
    decimals: 18,
    isNative: false,
    logoUrl: 'https://example.com/preview.png',
    name: 'Market Token',
    networkId: 'evm--56',
    symbol: 'MARKET',
  };
  const tokenDetail: IMarketTokenDetail = {
    ...previewTokenDetail,
    logoUrl: previewTokenDetail.logoUrl,
    logoUrls: [previewTokenDetail.logoUrl],
    price: '1.23',
  };

  it('keeps the already-visible preview source when full detail arrives', () => {
    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail,
        tokenDetail,
      }),
    ).toEqual({
      ...tokenDetail,
      logoUrl: previewTokenDetail.logoUrl,
      logoUrls: undefined,
    });
  });

  it('treats an empty native address and a CoinGecko id as the same token', () => {
    const btcPreview: IMarketTokenDetail = {
      ...previewTokenDetail,
      address: 'bitcoin',
      networkId: 'btc--0',
      isNative: false,
    };
    const btcDetail: IMarketTokenDetail = {
      ...tokenDetail,
      address: '',
      networkId: 'btc--0',
      isNative: true,
    };

    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail: btcPreview,
        tokenDetail: btcDetail,
      }),
    ).toEqual({
      ...btcDetail,
      logoUrl: btcPreview.logoUrl,
      logoUrls: btcPreview.logoUrls,
    });
  });

  it('does not reuse a preview source for another token identity', () => {
    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail: {
          ...previewTokenDetail,
          address: '0xother',
        },
        tokenDetail,
      }),
    ).toBe(tokenDetail);
  });

  it.each([undefined, [previewTokenDetail.logoUrl]])(
    'preserves additional detail fallback sources when preview logoUrls is %p',
    (logoUrls) => {
      const fullDetail = {
        ...tokenDetail,
        logoUrls: [
          previewTokenDetail.logoUrl,
          'https://example.com/detail-fallback.png',
        ],
      };

      expect(
        preserveMarketDetailPreviewImage({
          previewTokenDetail: { ...previewTokenDetail, logoUrls },
          tokenDetail: fullDetail,
        }),
      ).toBe(fullDetail);
    },
  );

  it('uses full-detail images when the preview has no image source', () => {
    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail: {
          ...previewTokenDetail,
          logoUrl: '',
        },
        tokenDetail,
      }),
    ).toBe(tokenDetail);
  });

  it('keeps the preview image first and appends differing full-detail images as fallbacks', () => {
    const differentHostTokenDetail = {
      ...tokenDetail,
      logoUrl: 'https://static.oklink.com/shared-logo.png?v=123',
      logoUrls: ['https://static.oklink.com/shared-logo.png?v=123'],
    };

    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail,
        tokenDetail: differentHostTokenDetail,
      }),
    ).toEqual({
      ...differentHostTokenDetail,
      logoUrl: previewTokenDetail.logoUrl,
      logoUrls: [
        previewTokenDetail.logoUrl,
        'https://static.oklink.com/shared-logo.png?v=123',
      ],
    });
  });

  it('deduplicates preview and full-detail image sources while preserving order', () => {
    const multiSourceDetail = {
      ...tokenDetail,
      logoUrl: 'https://static.oklink.com/shared-logo.png?v=123',
      logoUrls: [
        'https://static.oklink.com/shared-logo.png?v=123',
        previewTokenDetail.logoUrl,
        'https://example.com/fallback.png',
      ],
    };

    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail: {
          ...previewTokenDetail,
          logoUrls: [previewTokenDetail.logoUrl],
        },
        tokenDetail: multiSourceDetail,
      }),
    ).toEqual({
      ...multiSourceDetail,
      logoUrl: previewTokenDetail.logoUrl,
      logoUrls: [
        previewTokenDetail.logoUrl,
        'https://static.oklink.com/shared-logo.png?v=123',
        'https://example.com/fallback.png',
      ],
    });
  });

  it('retains tokenDetail.logoUrl as a fallback when non-empty logoUrls omits it', () => {
    const primaryNotInArrayDetail = {
      ...tokenDetail,
      logoUrl: 'https://static.oklink.com/primary-logo.png',
      logoUrls: ['https://example.com/alternate-logo.png'],
    };

    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail,
        tokenDetail: primaryNotInArrayDetail,
      }),
    ).toEqual({
      ...primaryNotInArrayDetail,
      logoUrl: previewTokenDetail.logoUrl,
      logoUrls: [
        previewTokenDetail.logoUrl,
        'https://static.oklink.com/primary-logo.png',
        'https://example.com/alternate-logo.png',
      ],
    });
  });

  it('appends a matching detail URL when preview.logoUrls renders a different source than preview.logoUrl', () => {
    const renderedPreviewUrl = 'https://example.com/rendered-preview.png';
    const detailUrl = 'https://example.com/detail-primary.png';

    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail: {
          ...previewTokenDetail,
          logoUrl: detailUrl,
          logoUrls: [renderedPreviewUrl],
        },
        tokenDetail: {
          ...tokenDetail,
          logoUrl: detailUrl,
          logoUrls: [detailUrl],
        },
      }),
    ).toEqual({
      ...tokenDetail,
      logoUrl: renderedPreviewUrl,
      logoUrls: [renderedPreviewUrl, detailUrl],
    });
  });

  it('retains preview icon sources when full detail returns empty logos (OK-61878)', () => {
    const emptyLogoDetail: IMarketTokenDetail = {
      ...tokenDetail,
      logoUrl: '',
      logoUrls: [],
    };

    expect(
      preserveMarketDetailPreviewImage({
        previewTokenDetail,
        tokenDetail: emptyLogoDetail,
      }),
    ).toEqual({
      ...emptyLogoDetail,
      logoUrl: previewTokenDetail.logoUrl,
      logoUrls: undefined,
    });
  });

  it('keeps the list preview icon via useMarketDetailDisplayData when detail arrives without a logo', () => {
    const address = '0x06e64ed98daf37bf1c552baa77cecbcfe6c90d41';
    const previewLogoUrl = 'https://example.com/butthole-list.png';
    mockTokenDetailData.tokenAddress = address;
    mockTokenDetailData.networkId = 'evm--4663';
    mockTokenDetailData.tokenDetailPreview = {
      address,
      networkId: 'evm--4663',
      name: 'butthole',
      symbol: 'butthole',
      decimals: 18,
      tokenImageUri: previewLogoUrl,
      price: 0.001_029,
      selectedAt: 1,
    };

    const { result, rerender } = renderHook(useMarketDetailDisplayData);
    expect(result.current.tokenDetail?.logoUrl).toBe(previewLogoUrl);
    expect(result.current.tokenDetail?.logoUrls).toEqual([previewLogoUrl]);

    // Full detail clears the preview atom and omits logoUrl/logoUrls.
    mockTokenDetailData.tokenDetail = {
      address,
      networkId: 'evm--4663',
      name: 'butthole',
      symbol: 'butthole',
      decimals: 18,
      logoUrl: '',
      logoUrls: [],
      price: '0.0008604',
    };
    mockTokenDetailData.tokenDetailPreview = undefined;
    rerender();

    expect(result.current.isPreviewTokenDetail).toBe(false);
    expect(result.current.tokenDetail?.logoUrl).toBe(previewLogoUrl);
    expect(result.current.tokenDetail?.logoUrls).toEqual([previewLogoUrl]);
  });
});
