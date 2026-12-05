/**
 * @jest-environment jsdom
 */

import { renderHook } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { usePerpsChartCompareSymbolProvider } from './usePerpsChartCompareSymbolProvider';

const mockGetPerpChartTokenItems = jest.fn<unknown, unknown[]>();
const mockLoadPerpChartTokenUniverse = jest.fn(async (_options: unknown) => ({
  perpsByDex: [],
  spot: [],
  spotAssetCtxs: {},
}));

jest.mock('../components/TokenSelector/PerpChartTokenSelector', () => ({
  getPerpChartTokenItems: (...args: unknown[]) =>
    mockGetPerpChartTokenItems(...args),
  loadPerpChartTokenUniverse: (options: unknown) =>
    mockLoadPerpChartTokenUniverse(options),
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

it('labels saved market and HIP-3 comparisons from their source before the picker loads', () => {
  const { result } = renderHook(() => usePerpsChartCompareSymbolProvider(true));
  const labels = (coin: string) =>
    result.current?.getLegendLabels?.({
      kind: 'hyperliquid',
      coin,
      environment: 'mainnet',
    });
  expect(labels('BTC')).toEqual([ETranslations.perp_label_perp]);
  expect(labels('xyz:ANT')).toEqual([ETranslations.perp_label_perp, 'xyz']);
  for (const coin of ['@142', 'BTC/USDC']) {
    expect(labels(coin)).toEqual([ETranslations.dexmarket_spot]);
  }
});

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

it('lists spot pairs by volumes at most a minute old as the dialog opens', async () => {
  mockGetPerpChartTokenItems.mockReturnValue([]);
  const { result } = renderHook(() => usePerpsChartCompareSymbolProvider(true));
  await result.current?.getDefaultSymbols('spot');
  expect(mockLoadPerpChartTokenUniverse).toHaveBeenLastCalledWith({
    spotVolumeMaxAgeMs: 60_000,
  });
});
