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
  },
);

it('loads again for the next search after a load fails', async () => {
  mockGetPerpChartTokenItems.mockReturnValue([]);
  const { result } = renderHook(() => usePerpsChartCompareSymbolProvider(true));
  mockLoadPerpChartTokenUniverse
    .mockClear()
    .mockRejectedValueOnce(new OneKeyLocalError('Catalog unavailable'));
  // The dialog lists nothing for it.
  await expect(result.current?.searchSymbols('xr')).rejects.toThrow(
    'Catalog unavailable',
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
