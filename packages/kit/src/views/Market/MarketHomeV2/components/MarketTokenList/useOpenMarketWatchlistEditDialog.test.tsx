import { buildWatchlistEditRow } from './useOpenMarketWatchlistEditDialog';

import type { IMarketToken } from './MarketTokenData';

// Only the pure row builder is under test; the dialog's UI and state modules
// pull in native-only packages that Jest cannot load.
jest.mock('@onekeyfe/react-native-native-list', () => ({
  NativeList: () => null,
}));
jest.mock('@onekeyhq/components', () => ({}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/marketV2', () => ({}));
jest.mock(
  '@onekeyhq/kit/src/views/Home/hooks/useHomeNativeListTheme',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/components/NativePerpsMarketList', () => ({}));
jest.mock('./hooks/useMarketWatchlistTokenList', () => ({}));

const baseToken: IMarketToken = {
  id: 'stock:AAPL',
  name: 'Apple',
  symbol: 'AAPL',
  address: '',
  price: 200,
  change24h: 1,
  marketCap: 0,
  liquidity: 0,
  transactions: 0,
  uniqueTraders: 0,
  holders: 0,
  turnover: 67_690_000,
  tokenImageUri: '',
  networkLogoUri: '',
  networkId: '',
  chainId: '',
  stockId: 'AAPL',
};

function buildRow(item: IMarketToken) {
  return buildWatchlistEditRow({
    item,
    removeAccessibilityLabel: 'Remove',
    verifiedTintColor: '#0f0',
    fallbackTintColor: '#999',
    fallbackBackground: '#eee',
    badgeColor: '#00f',
  });
}

describe('buildWatchlistEditRow', () => {
  it('leads a stock listing with its company, the ticker before the volume', () => {
    const row = buildRow(baseToken);

    expect(row.title).toBe('Apple');
    expect(row.subtitle).toBe('AAPL $67.69M');
  });

  it('keeps the ticker as the title of a stock listing without a name', () => {
    const row = buildRow({ ...baseToken, name: ' ' });

    expect(row.title).toBe('AAPL');
    expect(row.subtitle).toBe('$67.69M');
  });

  it('keeps spot tokens symbol-first', () => {
    const row = buildRow({
      ...baseToken,
      id: 'evm--1:0xabc',
      stockId: undefined,
      symbol: 'USDC',
      name: 'USD Coin',
      address: '0xabc',
      networkId: 'evm--1',
    });

    expect(row.title).toBe('USDC');
    expect(row.subtitle).toBe('$67.69M');
  });
});
