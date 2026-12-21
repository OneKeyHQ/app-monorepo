/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { cleanup, render, screen } from '@testing-library/react';

import type { ISwapToken } from '@onekeyhq/shared/types/swap/types';

import { MarketStockTradeTarget } from './MarketStockTradeTarget';

const mockUseMedia = jest.fn(() => ({ gtLg: true }));
const mockPlatformEnv = { isNative: false };

jest.mock('@onekeyhq/components', () => ({
  XStack: ({ children, testID }: { children?: ReactNode; testID?: string }) => (
    <div data-testid={testID}>{children}</div>
  ),
  useMedia: () => mockUseMedia(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  get default() {
    return mockPlatformEnv;
  },
}));
jest.mock('@onekeyhq/kit/src/views/Market/components/MarketTokenPrice', () => ({
  BaseMarketTokenPrice: ({ price }: { price: string }) => (
    <span data-testid="stock-target-price">{price}</span>
  ),
}));
jest.mock('../../components/TokenSelector/StockTokenVariantSelector', () => ({
  StockTokenVariantSelector: () => <div data-testid="variant-selector" />,
}));
jest.mock('../../components/StockTokenInfo/StockTokenInfoPopover', () => ({
  StockTokenInfoPopover: ({ label }: { label?: ReactNode }) => (
    <div
      data-testid="stock-token-info-popover"
      data-has-label={String(label !== undefined && label !== null)}
    >
      {label}
    </div>
  ),
}));

const stockToken = {
  name: 'Apple Ondo',
  symbol: 'AAPLon',
  price: '210.50',
} as ISwapToken;

beforeEach(() => {
  mockUseMedia.mockReturnValue({ gtLg: true });
  mockPlatformEnv.isNative = false;
});

afterEach(() => {
  cleanup();
});

describe('MarketStockTradeTarget', () => {
  it('keeps StockTokenInfoPopover reachable as an icon-only trigger on wide desktop Market', () => {
    render(<MarketStockTradeTarget token={stockToken} />);

    const popover = screen.getByTestId('stock-token-info-popover');
    expect(popover.getAttribute('data-has-label')).toBe('false');
    expect(screen.queryByTestId('stock-target-price')).toBeNull();
  });

  it('passes the price label to StockTokenInfoPopover on compact web and native', () => {
    mockUseMedia.mockReturnValue({ gtLg: false });
    const { rerender } = render(<MarketStockTradeTarget token={stockToken} />);

    expect(
      screen
        .getByTestId('stock-token-info-popover')
        .getAttribute('data-has-label'),
    ).toBe('true');
    expect(screen.getByTestId('stock-target-price').textContent).toBe('210.50');

    mockUseMedia.mockReturnValue({ gtLg: true });
    mockPlatformEnv.isNative = true;
    rerender(<MarketStockTradeTarget token={stockToken} />);

    expect(
      screen
        .getByTestId('stock-token-info-popover')
        .getAttribute('data-has-label'),
    ).toBe('true');
    expect(screen.getByTestId('stock-target-price').textContent).toBe('210.50');
  });
});
