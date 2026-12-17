/** @jest-environment jsdom */

import { render, screen, waitFor } from '@testing-library/react';

import { WalletTokenDividend } from './WalletTokenDividend';

const mockMarket = {
  fetchMarketTokenDetailByTokenAddress: jest.fn(),
  fetchMarketStockTokenVariants: jest.fn(),
  searchMarketStocks: jest.fn(),
};
let mockFocused: boolean;
let mockReachable: boolean;

jest.mock('@onekeyhq/components', () => ({
  useDeferredPromise: jest.requireActual<
    typeof import('@onekeyhq/components/src/hooks/useDeferredPromise')
  >('../../../../../../components/src/hooks/useDeferredPromise')
    .useDeferredPromise,
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useNetInfo: (enabled: boolean) => ({
    isRawInternetReachable: enabled ? mockReachable : null,
  }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => mockFocused,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    get serviceMarketV2() {
      return mockMarket;
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/StockTokenDividend', () => ({
  WalletStockDividendPopover: ({
    token,
  }: {
    token: { symbol?: string; latestMultiplierChange?: { id?: string } };
  }) => (
    <div data-testid="wallet-stock-dividend-trigger">
      {[token.symbol, token.latestMultiplierChange?.id]
        .filter(Boolean)
        .join(':')}
    </div>
  ),
}));

const address = '0x1111111111111111111111111111111111111111';
const networkId = 'evm--56';
const tokenDetail = {
  code: 0,
  data: {
    token: {
      address,
      networkId,
      symbol: 'AAPLB',
      stock: { underlyingAssetTicker: 'AAPL' },
    },
  },
};
const tokenVariants = {
  stockId: 'AAPL',
  items: [
    {
      issuer: 'bstock',
      networkId,
      contractAddress: address,
      symbol: 'AAPLB',
      latestMultiplierChange: {
        id: 'change-1',
        kind: 'change',
        timePrecision: 'exact',
        effectiveAt: '2026-11-12T14:30:00Z',
      },
    },
  ],
};

beforeEach(() => {
  jest.resetAllMocks();
  mockFocused = true;
  mockReachable = true;
});

it.each([
  [networkId, 'AAPLB:change-1'],
  ['evm--1', null],
])(
  'uses the address lookup only for the matching network %s',
  async (variantNetwork, expected) => {
    mockMarket.fetchMarketTokenDetailByTokenAddress.mockResolvedValue({
      code: 0,
      data: {
        token: { ...tokenDetail.data.token, stock: { subtitle: 'Apple' } },
      },
    });
    mockMarket.searchMarketStocks.mockResolvedValue({
      items: [{ stockId: 'AAPL' }],
    });
    mockMarket.fetchMarketStockTokenVariants.mockResolvedValue({
      ...tokenVariants,
      items: [{ ...tokenVariants.items[0], networkId: variantNetwork }],
    });

    render(
      <WalletTokenDividend networkId={networkId} contractAddress={address} />,
    );
    await waitFor(() =>
      expect(mockMarket.fetchMarketStockTokenVariants).toHaveBeenCalledWith({
        stockId: 'AAPL',
      }),
    );
    expect(mockMarket.searchMarketStocks).toHaveBeenCalledWith({
      query: address,
      allowHex64Query: true,
    });
    expect(
      screen.queryByTestId('wallet-stock-dividend-trigger')?.textContent ??
        null,
    ).toBe(expected);
  },
);

it('restores the dividend entry when the network reconnects after the initial lookup fails', async () => {
  mockReachable = false;
  mockMarket.fetchMarketTokenDetailByTokenAddress
    .mockRejectedValueOnce(new Error('Network error'))
    .mockResolvedValue(tokenDetail);
  mockMarket.fetchMarketStockTokenVariants.mockResolvedValue(tokenVariants);
  const { rerender } = render(
    <WalletTokenDividend networkId={networkId} contractAddress={address} />,
  );
  await waitFor(() =>
    expect(
      mockMarket.fetchMarketTokenDetailByTokenAddress,
    ).toHaveBeenCalledTimes(1),
  );
  expect(screen.queryByTestId('wallet-stock-dividend-trigger')).toBeNull();

  mockReachable = true;
  rerender(
    <WalletTokenDividend networkId={networkId} contractAddress={address} />,
  );
  expect(
    (await screen.findByTestId('wallet-stock-dividend-trigger')).textContent,
  ).toBe('AAPLB:change-1');
});

it('keeps the confirmed entry on failed refresh and hides it for another contract', async () => {
  mockMarket.fetchMarketTokenDetailByTokenAddress
    .mockResolvedValueOnce(tokenDetail)
    .mockResolvedValue({ code: -1 });
  mockMarket.fetchMarketStockTokenVariants.mockResolvedValue(tokenVariants);
  const { rerender } = render(
    <WalletTokenDividend networkId={networkId} contractAddress={address} />,
  );
  expect(
    (await screen.findByTestId('wallet-stock-dividend-trigger')).textContent,
  ).toBe('AAPLB:change-1');

  mockFocused = false;
  rerender(
    <WalletTokenDividend networkId={networkId} contractAddress={address} />,
  );
  mockFocused = true;
  rerender(
    <WalletTokenDividend networkId={networkId} contractAddress={address} />,
  );
  await waitFor(() =>
    expect(
      mockMarket.fetchMarketTokenDetailByTokenAddress,
    ).toHaveBeenCalledTimes(2),
  );
  expect(screen.getByTestId('wallet-stock-dividend-trigger').textContent).toBe(
    'AAPLB:change-1',
  );

  rerender(
    <WalletTokenDividend
      networkId={networkId}
      contractAddress="0x2222222222222222222222222222222222222222"
    />,
  );
  expect(screen.queryByTestId('wallet-stock-dividend-trigger')).toBeNull();
});
