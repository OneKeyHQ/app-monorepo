/**
 * @jest-environment jsdom
 */

import { renderHook } from '@testing-library/react';

import { usePerpsChartCompareSymbolProvider } from './usePerpsChartCompareSymbolProvider';

const mockGetPerpChartTokenItems = jest.fn<unknown, unknown[]>();

jest.mock('../components/TokenSelector/PerpChartTokenSelector', () => ({
  getPerpChartTokenItems: (...args: unknown[]) =>
    mockGetPerpChartTokenItems(...args),
  loadPerpChartTokenUniverse: async () => ({
    perpsByDex: [],
    spot: [],
    spotAssetCtxs: {},
  }),
}));
jest.mock('@onekeyhq/kit/src/components/TradingView/TradingViewNative', () => ({
  getTradingViewNativeSourceKey: ({ coin }: { coin: string }) =>
    `hyperliquid:mainnet:${coin}`,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsAllAssetCtxsAtom: () => [{ assetCtxsByDex: [] }],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpTokenFavoritesPersistAtom: () => [{ favorites: [] }],
  usePerpsFavoritesOrderPersistAtom: () => [{ sequence: [] }],
  useSpotTokenFavoritesPersistAtom: () => [{ favorites: [] }],
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

it('gives each symbol its market price precision and searches one category', async () => {
  mockGetPerpChartTokenItems.mockReturnValue([
    {
      coin: 'HYPE',
      label: 'HYPEUSDC',
      mode: 'perp',
      szDecimals: 2,
      tokenImageUris: [],
    },
    {
      coin: '@107',
      label: 'HYPE/USDC',
      mode: 'spot',
      szDecimals: 2,
      tokenImageUris: [],
    },
    { coin: 'NEW', label: 'NEWUSDC', mode: 'perp', tokenImageUris: [] },
  ]);
  const { result } = renderHook(() => usePerpsChartCompareSymbolProvider(true));
  const items = await result.current?.searchSymbols('hype', 'spot');
  expect(mockGetPerpChartTokenItems).toHaveBeenLastCalledWith(
    expect.objectContaining({ onlyMode: 'spot', query: 'hype' }),
  );
  // Perps take 6 decimals less their size decimals, spot pairs 8.
  expect(items?.map((item) => item.priceDecimalPlaces)).toEqual([
    4,
    6,
    undefined,
  ]);
  await result.current?.searchSymbols('hype');
  expect(mockGetPerpChartTokenItems).toHaveBeenLastCalledWith(
    expect.objectContaining({ onlyMode: undefined, query: 'hype' }),
  );
});
