/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { render, screen } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type {
  IMarketTokenDetail,
  IMarketTokenSecurityData,
} from '@onekeyhq/shared/types/marketV2';

import { InformationPanel } from './InformationPanel';

let mockSecurityData: IMarketTokenSecurityData | null = null;
let mockDetail: IMarketTokenDetail;
let mockMissingDetail = false;
let mockIsPreviewTokenDetail = false;
let mockIsLoading = false;
let mockStockRoute = false;
let mockCurrency = { id: 'usd', symbol: '$' };
let mockRoute = { tokenAddress: '', isNative: false };
const mockUseTokenSecurity = jest.fn();

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const View = ({
    children,
    testID,
    flexShrink,
  }: PropsWithChildren<{ testID?: string; flexShrink?: number }>) => (
    <div data-testid={testID} data-shrink={flexShrink}>
      {children}
    </div>
  );
  return {
    XStack: View,
    YStack: View,
    Stack: View,
    Skeleton: () => null,
    SizableText: View,
    NumberSizeableText: View,
  };
});
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => mockCurrency,
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/MarketTokenPrice', () => ({
  BaseMarketTokenPrice: ({ price }: { price: string }) => (
    <span data-testid="preview-price">{price}</span>
  ),
  MarketTokenPrice: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Market/components/PriceChangePercentage',
  () => ({
    PriceChangePercentage: ({ children }: { children: string }) =>
      `percent:${children}`,
  }),
);
jest.mock('../../../components/PerpsBadges', () => ({
  StockMarketStatusBadge: () => null,
}));
jest.mock('../../../components/TokenTagsPopover', () => ({
  TokenTagsPopover: () => null,
}));
jest.mock('../../hooks/BtcMetadataContext', () => ({
  useBtcMetadataContext: () => null,
}));
jest.mock('../../hooks/useMarketDetailDisplayData', () => ({
  useMarketDetailDisplayData: () => ({
    tokenDetail: mockMissingDetail ? undefined : mockDetail,
    networkId: mockDetail?.networkId,
    ...mockRoute,
    isPreviewTokenDetail: mockIsPreviewTokenDetail,
    isLoading: mockIsLoading,
    isStockToken: mockStockRoute || Boolean(mockDetail?.stock),
  }),
}));
jest.mock('../TokenSecurityAlert/hooks', () => ({
  useTokenSecurity: (params: unknown) => {
    mockUseTokenSecurity(params);
    return { securityData: mockSecurityData };
  },
}));
jest.mock('../TokenSecurityAlert', () => ({
  TokenSecurityAlert: () => <span>risk result</span>,
}));
jest.mock('./StockMobilePriceHeader', () => ({
  StockMobilePriceHeader: () => <span>stock price header</span>,
}));

beforeEach(() => {
  jest.replaceProperty(platformEnv, 'isNative', true);
  mockSecurityData = null;
  mockStockRoute = false;
  mockMissingDetail = false;
  mockIsPreviewTokenDetail = false;
  mockIsLoading = false;
  mockCurrency = { id: 'usd', symbol: '$' };
  mockRoute = { tokenAddress: '', isNative: false };
  mockUseTokenSecurity.mockClear();
  mockDetail = {
    address: '0xabc',
    networkId: 'evm--1',
    name: 'Test',
    symbol: 'TEST',
    decimals: 18,
    logoUrl: '',
    price: '1',
  };
});

it('keeps the native converted price row through loading, preview, detail and token switches', () => {
  mockCurrency = { id: 'cny', symbol: '¥' };
  mockMissingDetail = true;
  const { rerender } = render(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.getByTestId('market-detail-converted-price')).toBeTruthy();

  mockMissingDetail = false;
  rerender(<InformationPanel mobileDetailKind="trending" />);
  const convertedPrice = screen.getByTestId('market-detail-converted-price');
  expect(convertedPrice.textContent).toBe('--');

  mockDetail = { ...mockDetail, priceConverted: '7.1' };
  rerender(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.getByTestId('market-detail-converted-price')).toBe(
    convertedPrice,
  );
  expect(convertedPrice.textContent).toBe('7.1');

  rerender(
    <InformationPanel
      mobileDetailKind="topCoin"
      pendingMarketAsset={{ symbol: 'ETH', price: 3000, change24h: 1 }}
    />,
  );
  expect(screen.getByTestId('market-detail-converted-price')).toBe(
    convertedPrice,
  );
  expect(convertedPrice.textContent).toBe('--');
});

it.each([true, false])(
  'does not reserve an unavailable USD price row on native %p',
  (isNative) => {
    jest.replaceProperty(platformEnv, 'isNative', isNative);
    const { rerender } = render(
      <InformationPanel mobileDetailKind="trending" />,
    );
    expect(screen.queryByTestId('market-detail-converted-price')).toBeNull();
    mockMissingDetail = true;
    rerender(<InformationPanel mobileDetailKind="trending" />);
    expect(screen.queryByTestId('market-detail-converted-price')).toBeNull();
  },
);

it('requests the security report by the route address until the detail lands', () => {
  const lastRequest = () => mockUseTokenSecurity.mock.lastCall?.[0] as unknown;
  mockMissingDetail = true;
  // A native coin has no contract to audit, whatever its route address is.
  mockRoute = { tokenAddress: '0xroute', isNative: true };
  const { rerender } = render(<InformationPanel mobileDetailKind="trending" />);
  expect(lastRequest()).toMatchObject({ tokenAddress: '' });

  mockRoute = { tokenAddress: '0xroute', isNative: false };
  rerender(<InformationPanel mobileDetailKind="trending" />);
  expect(lastRequest()).toMatchObject({
    tokenAddress: '0xroute',
    isDetailReady: false,
  });

  mockMissingDetail = false;
  rerender(<InformationPanel mobileDetailKind="trending" />);
  expect(lastRequest()).toMatchObject({
    tokenAddress: '0xabc',
    isDetailReady: true,
  });
});

it('preserves the non-native converted price visibility', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  mockCurrency = { id: 'cny', symbol: '¥' };
  const { rerender } = render(<InformationPanel />);
  expect(screen.queryByText('7.1')).toBeNull();
  mockDetail = { ...mockDetail, priceConverted: '7.1' };
  rerender(<InformationPanel />);
  expect(screen.getByText('7.1')).toBeTruthy();
});

it('shows audit in the native trending price header once security data arrives', () => {
  const { rerender } = render(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.queryByText(ETranslations.dexmarket_audit)).toBeNull();
  expect(screen.queryByText(ETranslations.global_market_cap)).toBeNull();
  mockSecurityData = {
    check: { value: true, content: 'Test', riskType: 'caution' },
  };
  rerender(<InformationPanel mobileDetailKind="trending" />);
  expect(
    screen.getByTestId('market-detail-security-row').textContent,
  ).toContain('risk result');
  expect(screen.queryByText(ETranslations.global_market_cap)).toBeNull();
});

it('lets a long price change give way to the audit badge, not push it off a narrow column', () => {
  mockDetail = { ...mockDetail, priceChange24hPercent: '3357.06' };
  mockSecurityData = {
    check: { value: true, content: 'Test', riskType: 'caution' },
  };
  render(<InformationPanel mobileDetailKind="trending" />);
  const priceColumn = screen
    .getByTestId('market-mobile-price-change-value')
    .closest('[data-shrink="1"]');
  expect(priceColumn).toBeTruthy();
  expect(
    priceColumn?.contains(screen.getByTestId('market-detail-security-row')),
  ).toBe(false);
});

it('hides audit on the native stock header even with security data', () => {
  mockDetail = {
    ...mockDetail,
    stock: {
      subtitle: 'Apple',
      sourceLogoUri: '',
    },
  };
  mockSecurityData = {
    check: { value: true, content: 'Test', riskType: 'caution' },
  };
  render(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.queryByText(ETranslations.dexmarket_audit)).toBeNull();
  expect(screen.queryByText('risk result')).toBeNull();
});

it('does not reserve a risk row for a native stock without a risk result', () => {
  mockDetail = {
    ...mockDetail,
    stock: {
      subtitle: 'Apple',
      sourceLogoUri: '',
    },
  };
  render(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.queryByText(ETranslations.dexmarket_audit)).toBeNull();
  expect(screen.queryByText('risk result')).toBeNull();
});

it('does not reserve a risk row for native coins without a contract address', () => {
  mockDetail = {
    ...mockDetail,
    networkId: 'btc--0',
    address: '',
    isNative: true,
  };
  render(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.queryByText(ETranslations.dexmarket_audit)).toBeNull();
});

it('preserves the existing non-native layout while security data is pending', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  render(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.queryByText(ETranslations.dexmarket_audit)).toBeNull();
});

it('hides contract audit for top coins and updates visibility when detail kind changes', () => {
  mockSecurityData = {
    check: { value: true, content: 'Test', riskType: 'caution' },
  };
  const { rerender } = render(<InformationPanel mobileDetailKind="topCoin" />);
  expect(screen.queryByTestId('market-detail-security-row')).toBeNull();
  rerender(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.getByTestId('market-detail-security-row')).toBeTruthy();
  rerender(<InformationPanel mobileDetailKind="topCoin" />);
  expect(screen.queryByText('risk result')).toBeNull();
});

it('preserves the non-native audit result layout', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  mockSecurityData = {
    check: { value: true, content: 'Test', riskType: 'caution' },
  };
  render(<InformationPanel />);
  expect(screen.getByText('risk result')).toBeTruthy();
  expect(screen.getByText(ETranslations.global_market_cap)).toBeTruthy();
});

it('uses the redesigned price and audit layout on narrow web', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  mockDetail = { ...mockDetail, price: '110', priceChange24hPercent: '10' };
  mockSecurityData = {
    check: { value: true, content: 'Test', riskType: 'caution' },
  };
  render(<InformationPanel mobileDetailKind="trending" />);
  expect(screen.getByTestId('market-detail-security-row')).toBeTruthy();
  expect(screen.getByTestId('market-mobile-price-change-value')).toBeTruthy();
  expect(screen.queryByText(ETranslations.global_market_cap)).toBeNull();
});

it('retains the audit entry for top-coin contracts on narrow web', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  mockSecurityData = {
    check: { value: true, content: 'Test', riskType: 'caution' },
  };
  render(<InformationPanel mobileDetailKind="topCoin" />);
  expect(screen.getByTestId('market-detail-security-row')).toBeTruthy();
  expect(screen.getByText('risk result')).toBeTruthy();
  expect(screen.queryByText(ETranslations.global_market_cap)).toBeNull();
});

it('does not add an audit entry to narrow web when no security report exists', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  render(<InformationPanel mobileDetailKind="topCoin" />);
  expect(screen.queryByTestId('market-detail-security-row')).toBeNull();
});

it('uses the stock price header on narrow web while token detail is pending', () => {
  jest.replaceProperty(platformEnv, 'isNative', false);
  mockStockRoute = true;
  mockMissingDetail = true;
  render(<InformationPanel mobileDetailKind="stock" />);
  expect(screen.getByText('stock price header')).toBeTruthy();
});

it.each([
  [NaN, NaN, '--'],
  [Infinity, -Infinity, '--'],
  [0, 0, '0'],
])(
  'renders the pending quote with price %s and change %s',
  (price, change24h, expected) => {
    mockMissingDetail = true;
    render(
      <InformationPanel
        mobileDetailKind="topCoin"
        pendingMarketAsset={{ symbol: 'BNB', price, change24h }}
      />,
    );

    expect(screen.getByTestId('preview-price').textContent).toBe(expected);
    expect(screen.getByText(`percent:${expected}`)).toBeTruthy();
  },
);

it('renders the skeleton when a pending market asset carries no preview quote', () => {
  mockMissingDetail = true;
  const { rerender } = render(
    <InformationPanel
      mobileDetailKind="topCoin"
      pendingMarketAsset={{ symbol: 'ETH' }}
    />,
  );
  expect(
    screen.getByTestId('market-detail-information-panel-skeleton'),
  ).toBeTruthy();

  // Even when a previous token's detail is still in shared state, a pending
  // asset without a quote keeps the skeleton instead of showing stale data.
  mockMissingDetail = false;
  rerender(
    <InformationPanel
      mobileDetailKind="topCoin"
      pendingMarketAsset={{ symbol: 'ETH' }}
    />,
  );
  expect(
    screen.getByTestId('market-detail-information-panel-skeleton'),
  ).toBeTruthy();
});

it('keeps the skeleton for a quote-less preview while initial detail refresh is pending and falls back once settled', () => {
  mockIsPreviewTokenDetail = true;
  mockDetail = {
    address: '',
    networkId: 'evm--1',
    isNative: true,
    name: 'Ethereum',
    symbol: 'ETH',
    decimals: 18,
    logoUrl: '',
  };

  const { rerender } = render(
    <InformationPanel mobileDetailKind="topCoin" isTokenDetailRequestPending />,
  );
  expect(
    screen.getByTestId('market-detail-information-panel-skeleton'),
  ).toBeTruthy();

  mockIsLoading = true;
  rerender(<InformationPanel mobileDetailKind="topCoin" />);
  expect(
    screen.getByTestId('market-detail-information-panel-skeleton'),
  ).toBeTruthy();

  mockIsLoading = false;
  rerender(
    <InformationPanel
      mobileDetailKind="topCoin"
      isTokenDetailRequestPending={false}
    />,
  );
  expect(
    screen.queryByTestId('market-detail-information-panel-skeleton'),
  ).toBeNull();
  expect(screen.getByTestId('preview-price').textContent).toBe('--');

  // Subsequent polling retries must not flip the settled placeholder back to the skeleton.
  mockIsLoading = true;
  rerender(
    <InformationPanel
      mobileDetailKind="topCoin"
      isTokenDetailRequestPending={false}
    />,
  );
  expect(
    screen.queryByTestId('market-detail-information-panel-skeleton'),
  ).toBeNull();
  expect(screen.getByTestId('preview-price').textContent).toBe('--');
});

it.each(['trending', 'topCoin'] as const)(
  'shows the dollar move and percentage for %s',
  (mobileDetailKind) => {
    mockDetail = { ...mockDetail, price: '110', priceChange24hPercent: '10' };
    const { rerender } = render(
      <InformationPanel mobileDetailKind={mobileDetailKind} />,
    );
    expect(
      screen.getByTestId('market-mobile-price-change-value').textContent,
    ).toBe('10');
    // The move goes through the capped percentage formatter, in parentheses.
    expect(screen.getByText('percent:10')).toBeTruthy();
    expect(screen.getByText('(')).toBeTruthy();
    expect(screen.getByText(')')).toBeTruthy();
    mockDetail = { ...mockDetail, price: '90', priceChange24hPercent: '-10' };
    rerender(<InformationPanel mobileDetailKind={mobileDetailKind} />);
    expect(
      screen.getByTestId('market-mobile-price-change-value').textContent,
    ).toBe('-10');
  },
);

it('uses the stock price header before any token preview or detail is available', () => {
  mockStockRoute = true;
  mockMissingDetail = true;
  const { rerender } = render(<InformationPanel mobileDetailKind="stock" />);
  expect(screen.getByText('stock price header')).toBeTruthy();
  expect(
    screen.queryByTestId('market-detail-information-panel-skeleton'),
  ).toBeNull();

  mockMissingDetail = false;
  mockDetail = {
    address: '0xabc',
    networkId: 'evm--1',
    name: 'Apple',
    symbol: 'AAPL',
    decimals: 18,
    logoUrl: '',
  };
  rerender(<InformationPanel mobileDetailKind="stock" />);
  expect(screen.getByText('stock price header')).toBeTruthy();
  expect(
    screen.queryByTestId('market-detail-information-panel-skeleton'),
  ).toBeNull();
});
