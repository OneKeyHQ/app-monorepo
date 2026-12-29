/**
 * @jest-environment jsdom
 */

import { renderHook } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { usePerpsChartCompareSymbolProvider } from './usePerpsChartCompareSymbolProvider';

import type { IPerpChartTokenUniverse } from '../components/TokenSelector/PerpChartTokenSelector';

const mockGetPerpChartTokenItems = jest.fn<unknown, unknown[]>();
const mockLoadPerpChartTokenUniverse = jest.fn(
  async (_options: unknown): Promise<IPerpChartTokenUniverse> => ({
    perpsByDex: [],
    spot: [],
    spotAssetCtxs: {},
  }),
);

jest.mock('../components/TokenSelector/PerpChartTokenSelector', () => ({
  // `PerpChartTokenSelector.spotVolumes.test.tsx` checks the real one.
  SPOT_VOLUME_MAX_AGE_MS: 60_000,
  getPerpChartTokenItems: (...args: unknown[]) =>
    mockGetPerpChartTokenItems(...args),
  // The lists here are those of All and Spot, which wait for the whole load.
  // `PerpChartTokenSelector.test.tsx` covers the Perp tab with the real one.
  startPerpChartTokenUniverseLoad: (options: unknown) => {
    const universe = mockLoadPerpChartTokenUniverse(options);
    return { perps: universe, universe };
  },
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
const mockLogError = jest.fn<void, [string]>();
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { error: { log: (message: string) => mockLogError(message) } },
  },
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

it.each([
  ['fetched again', '330000'],
  // A failed or slow fetch leaves what the page last received, here what the
  // token selector's subscription brought in.
  ['cached', '327000'],
])(
  'lists a search typed while the dialog opens by the volumes it loads: %s',
  async (_source, xrpVolume) => {
    const withXrpVolume = (dayNtlVlm: string): IPerpChartTokenUniverse => ({
      perpsByDex: [],
      spot: [],
      spotAssetCtxs: { '@267': { markPx: '2', dayNtlVlm } },
    });
    mockGetPerpChartTokenItems.mockReturnValue([]);
    mockLogError.mockClear();
    const { result } = renderHook(() =>
      usePerpsChartCompareSymbolProvider(true),
    );
    // XRP/USDC as the page's first fetch had it, trading nothing.
    const lastOpening = withXrpVolume('0');
    mockLoadPerpChartTokenUniverse.mockResolvedValueOnce(lastOpening);
    await result.current?.getDefaultSymbols();
    // Opened again a minute on, a name is pasted before the volumes come in.
    const load = Promise.withResolvers<IPerpChartTokenUniverse>();
    mockLoadPerpChartTokenUniverse
      .mockClear()
      .mockReturnValueOnce(load.promise);
    mockGetPerpChartTokenItems.mockClear();
    const opening = result.current?.getDefaultSymbols();
    const search = result.current?.searchSymbols('xrp');
    const loaded = withXrpVolume(xrpVolume);
    load.resolve(loaded);
    await Promise.all([opening, search]);
    expect(mockLoadPerpChartTokenUniverse).toHaveBeenCalledTimes(1);
    expect(mockGetPerpChartTokenItems).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'xrp', universe: loaded }),
    );
    expect(mockGetPerpChartTokenItems).not.toHaveBeenCalledWith(
      expect.objectContaining({ universe: lastOpening }),
    );
    // The service logs its own timeout and resolves with the cache.
    expect(mockLogError).not.toHaveBeenCalled();
  },
);

it('logs a failed load once and loads again for the next search', async () => {
  mockGetPerpChartTokenItems.mockReturnValue([]);
  const { result } = renderHook(() => usePerpsChartCompareSymbolProvider(true));
  mockLogError.mockClear();
  mockLoadPerpChartTokenUniverse
    .mockClear()
    .mockRejectedValueOnce(new OneKeyLocalError('Catalog unavailable'));
  // A query typed as the dialog opens waits on the same load, and the dialog
  // lists nothing for either.
  const opening = result.current?.getDefaultSymbols();
  const search = result.current?.searchSymbols('xr');
  await expect(opening).rejects.toThrow('Catalog unavailable');
  await expect(search).rejects.toThrow('Catalog unavailable');
  expect(mockLogError).toHaveBeenCalledTimes(1);
  expect(mockLogError).toHaveBeenCalledWith(
    'Compare catalog failed to load: {"className":"OneKeyLocalError","code":-99999,"name":"OneKeyLocalError"}',
  );
  // The query is edited without being cleared once the backend is back.
  const loaded: IPerpChartTokenUniverse = {
    perpsByDex: [],
    spot: [],
    spotAssetCtxs: {},
  };
  mockLoadPerpChartTokenUniverse.mockResolvedValueOnce(loaded);
  await result.current?.searchSymbols('xrp');
  expect(mockLoadPerpChartTokenUniverse).toHaveBeenCalledTimes(2);
  expect(mockGetPerpChartTokenItems).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: 'xrp', universe: loaded }),
  );
  expect(mockLogError).toHaveBeenCalledTimes(1);
});

it('keeps a later load when an earlier one fails', async () => {
  mockGetPerpChartTokenItems.mockReturnValue([]);
  const { result } = renderHook(() => usePerpsChartCompareSymbolProvider(true));
  const failing = Promise.withResolvers<IPerpChartTokenUniverse>();
  const loaded: IPerpChartTokenUniverse = {
    perpsByDex: [],
    spot: [],
    spotAssetCtxs: {},
  };
  mockLoadPerpChartTokenUniverse
    .mockClear()
    .mockReturnValueOnce(failing.promise)
    .mockResolvedValueOnce(loaded);
  const opening = result.current?.getDefaultSymbols();
  // A tab picked while the dialog opens loads again.
  await result.current?.getDefaultSymbols('spot');
  failing.reject(new OneKeyLocalError('Catalog unavailable'));
  await expect(opening).rejects.toThrow('Catalog unavailable');
  await result.current?.searchSymbols('xrp');
  expect(mockLoadPerpChartTokenUniverse).toHaveBeenCalledTimes(2);
  expect(mockGetPerpChartTokenItems).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: 'xrp', universe: loaded }),
  );
});
