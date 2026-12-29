/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type { IPerpsUniverse } from '@onekeyhq/shared/types/hyperliquid';

import { usePerpsFavorites } from './usePerpsFavorites';

let mockFavorites: string[] = [];
let mockOrder: string[] = [];
let mockUniverse: IPerpsUniverse[][] = [];
let mockPerpCache: IPerpsUniverse[][] | undefined;
const spotBtc = {
  name: '@1',
  baseName: 'BTC',
  quoteName: 'USDC',
  assetId: 10_001,
};
let mockSpotUniverse = [spotBtc];
let mockSpotPairs: Record<string, string> = {};
let mockReachable = true;

jest.mock('@onekeyhq/components', () => ({
  ...jest.requireActual<
    typeof import('../../../../../components/src/hooks/useDeferredPromise')
  >('../../../../../components/src/hooks/useDeferredPromise'),
  getCurrentVisibilityState: () => true,
  onVisibilityStateChange: () => () => {},
  useNetInfo: () => ({ isRawInternetReachable: mockReachable }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocusedWhenEnabled: () => true,
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid', () => ({
  useActiveTradeInstrumentAtom: () => [{ mode: 'perp' }],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/hyperliquid/atoms', () => ({
  usePerpsTokenSelectorUniverseAtom: () => [mockUniverse],
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpTokenFavoritesPersistAtom: () => [{ favorites: mockFavorites }],
  useSpotTokenFavoritesPersistAtom: () => [{ favorites: mockFavorites }],
  useSpotPairDisplayNameMapAtom: () => [mockSpotPairs],
  usePerpsFavoritesOrderPersistAtom: () => [
    { sequence: mockOrder.map((coinName) => ({ mode: 'perp', coinName })) },
  ],
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getTradingUniverse: jest.fn(async () => ({
        universesByDex: mockPerpCache ?? mockUniverse,
        marginTablesMapByDex: [],
      })),
      refreshTradingMeta: jest.fn(),
      getSpotMeta: jest.fn(async () => ({
        universes: mockSpotUniverse,
      })),
      refreshSpotMeta: jest.fn(),
    },
  },
}));

describe('usePerpsFavorites', () => {
  const service = jest.mocked(backgroundApiProxy.serviceHyperliquid);

  beforeEach(() => {
    mockFavorites = [];
    mockOrder = [];
    mockUniverse = [];
    mockPerpCache = undefined;
    mockSpotUniverse = [spotBtc];
    mockReachable = true;
    mockSpotPairs = {};
    jest.clearAllMocks();
    service.refreshTradingMeta.mockReset();
    service.refreshSpotMeta.mockReset();
  });

  it.each(['spot', 'perp'] as const)(
    'marks empty %s favorites ready without loading metadata',
    async (mode) => {
      const { result } = renderHook(() => usePerpsFavorites({ mode }));
      await waitFor(() =>
        expect(result.current).toEqual({ favoriteItems: [], isReady: true }),
      );
      for (const method of Object.values(
        backgroundApiProxy.serviceHyperliquid,
      )) {
        expect(method).not.toHaveBeenCalled();
      }
    },
  );

  it.each([false, true])(
    'resolves a newly starred perp without remounting and keeps its order (late catalog: %s)',
    async (lateCatalog) => {
      const btc = {
        name: 'BTC',
        assetId: 0,
        szDecimals: 3,
        maxLeverage: 40,
        marginTableId: 1,
      };
      const fresh = { ...btc, name: 'io:FRESH', assetId: 200_000 };
      mockUniverse = [[btc]];
      mockFavorites = ['BTC'];
      const { result, rerender } = renderHook(() =>
        usePerpsFavorites({ mode: 'perp' }),
      );
      const coins = () =>
        result.current.favoriteItems.map((item) => item.coinName);
      await waitFor(() => expect(coins()).toEqual(['BTC']));
      const latest = [[btc], [], [], [fresh]];
      if (!lateCatalog) mockUniverse = latest;
      mockFavorites = ['BTC', fresh.name];
      mockOrder = [fresh.name, 'BTC'];
      await act(async () => rerender());
      if (lateCatalog) {
        expect(coins()).toEqual(['BTC']);
        mockUniverse = latest;
        rerender();
      }
      await waitFor(() => expect(coins()).toEqual([fresh.name, 'BTC']));
      expect(result.current.favoriteItems[0]).toMatchObject({
        dexIndex: 3,
        assetId: fresh.assetId,
      });
      mockFavorites = ['BTC'];
      await act(async () => rerender());
      expect(coins()).toEqual(['BTC']);
    },
  );

  it.each([false, true])(
    'resolves a missing listing in a populated cache without opening the selector (restart=%s)',
    async (restart) => {
      const asset = {
        name: 'BTC',
        assetId: 0,
        szDecimals: 3,
        maxLeverage: 40,
        marginTableId: 1,
      };
      const listing = { ...asset, name: 'io:KRAK', assetId: 200_001 };
      const slots = ['BTC', 'xyz:A', 'para:B', 'io:C'].map((name) => [
        { ...asset, name },
      ]);
      const fresh = slots.map((items, i) =>
        i === 3 ? [...items, listing] : items,
      );
      mockPerpCache = slots;
      service.refreshTradingMeta.mockImplementationOnce(async () => {
        mockPerpCache = fresh;
      });
      mockFavorites = restart ? ['BTC', listing.name] : ['BTC'];
      mockOrder = [listing.name, 'BTC'];
      const { result, rerender } = renderHook(() =>
        usePerpsFavorites({ mode: 'perp' }),
      );
      if (!restart) {
        await waitFor(() =>
          expect(result.current.favoriteItems).toHaveLength(1),
        );
        expect(service.refreshTradingMeta.mock.calls).toHaveLength(0);
        mockFavorites = ['BTC', listing.name];
        rerender();
      }
      await waitFor(() =>
        expect(
          result.current.favoriteItems.map((item) => item.coinName),
        ).toEqual(mockOrder),
      );
      expect(result.current.favoriteItems[0]).toMatchObject({
        assetId: listing.assetId,
        dexIndex: 3,
      });
      rerender();
      expect(service.refreshTradingMeta.mock.calls).toHaveLength(1);
    },
  );

  it.each([true, false])(
    'shows cached markets while offline and reacts to a later listing (still saved: %s)',
    async (stillSaved) => {
      const btc = {
        name: 'BTC',
        assetId: 0,
        szDecimals: 3,
        maxLeverage: 40,
        marginTableId: 1,
      };
      const listing = { ...btc, name: 'io:KRAK', assetId: 200_001 };
      const slots = ['BTC', 'xyz:A', 'para:B', 'io:C'].map((name) => [
        { ...btc, name },
      ]);
      mockPerpCache = slots;
      mockFavorites = ['BTC', listing.name];
      mockOrder = [listing.name, 'BTC'];
      const network = Promise.withResolvers<void>();
      service.refreshTradingMeta.mockReturnValueOnce(network.promise);
      const { result, rerender } = renderHook(() =>
        usePerpsFavorites({ mode: 'perp' }),
      );
      const names = () =>
        result.current.favoriteItems.map((item) => item.coinName);
      await waitFor(() =>
        expect(service.refreshTradingMeta.mock.calls).toHaveLength(1),
      );
      expect(names()).toEqual(['BTC']);
      await act(async () => network.reject(new Error('offline')));
      if (!stillSaved) {
        mockFavorites = ['BTC'];
        await act(async () => rerender());
      }
      mockPerpCache = slots.map((items, i) =>
        i === 3 ? [...items, listing] : items,
      );
      await act(async () => {
        appEventBus.emit(
          EAppEventBusNames.PerpsTradingUniverseUpdated,
          undefined,
        );
      });
      await waitFor(() =>
        expect(names()).toEqual(stillSaved ? [listing.name, 'BTC'] : ['BTC']),
      );
      expect(service.refreshTradingMeta.mock.calls).toHaveLength(1);
    },
  );

  it('keeps the loading state when the only favorite is still being looked up', async () => {
    mockFavorites = ['@2'];
    const network = Promise.withResolvers<void>();
    service.refreshSpotMeta.mockReturnValueOnce(network.promise);
    const { result } = renderHook(() => usePerpsFavorites({ mode: 'spot' }));
    await waitFor(() =>
      expect(service.refreshSpotMeta.mock.calls).toHaveLength(1),
    );
    expect(result.current).toEqual({ isReady: false, favoriteItems: [] });
    mockSpotUniverse = [spotBtc, { ...spotBtc, name: '@2', assetId: 10_002 }];
    await act(async () => network.resolve());
    await waitFor(() =>
      expect(result.current).toMatchObject({
        isReady: true,
        favoriteItems: [{ coinName: '@2' }],
      }),
    );
  });

  it('refreshes a populated spot catalog once and retains known favorites on failure', async () => {
    mockFavorites = ['@1'];
    const { result, rerender } = renderHook(() =>
      usePerpsFavorites({ mode: 'spot' }),
    );
    const names = () =>
      result.current.favoriteItems.map((item) => item.coinName);
    await waitFor(() => expect(names()).toEqual(['@1']));
    expect(service.refreshSpotMeta.mock.calls).toHaveLength(0);
    service.refreshSpotMeta.mockImplementationOnce(async () => {
      mockSpotUniverse = [
        ...mockSpotUniverse,
        { ...spotBtc, name: '@2', baseName: 'ETH', assetId: 10_002 },
      ];
    });
    mockFavorites = ['@1', '@2'];
    rerender();
    await waitFor(() => expect(names()).toEqual(['@1', '@2']));
    expect(service.refreshSpotMeta.mock.calls).toHaveLength(1);
    service.refreshSpotMeta.mockRejectedValueOnce(new Error('offline'));
    mockFavorites = ['@1', '@2', '@3'];
    await act(async () => rerender());
    expect(names()).toEqual(['@1', '@2']);
    expect(service.refreshSpotMeta.mock.calls).toHaveLength(2);
    rerender();
    expect(service.refreshSpotMeta.mock.calls).toHaveLength(2);
  });

  it.each(['catalog', 'reconnect'])(
    'restores a missing listing after a failed refresh on %s without reopening',
    async (event) => {
      mockFavorites = ['@1', '@2'];
      mockSpotPairs = { '@1': 'BTC/USDC' };
      mockReachable = event !== 'reconnect';
      service.refreshSpotMeta.mockRejectedValueOnce(new Error('offline'));
      const { result, rerender } = renderHook(() =>
        usePerpsFavorites({ mode: 'spot' }),
      );
      const names = () =>
        result.current.favoriteItems.map((item) => item.coinName);
      await waitFor(() => expect(names()).toEqual(['@1']));
      mockSpotUniverse = [
        spotBtc,
        { ...spotBtc, name: '@2', baseName: 'ETH', assetId: 10_002 },
      ];
      if (event === 'catalog')
        mockSpotPairs = { ...mockSpotPairs, '@2': 'ETH/USDC' };
      mockReachable = true;
      await act(async () => rerender());
      await waitFor(() => expect(names()).toEqual(['@1', '@2']));
      mockSpotPairs = { ...mockSpotPairs, '@3': 'SOL/USDC' };
      await act(async () => rerender());
      expect(service.refreshSpotMeta.mock.calls).toHaveLength(1);
      expect(service.getSpotMeta.mock.calls).toHaveLength(2);
    },
  );

  it('retries an interrupted perp metadata read when the initial cache is empty', async () => {
    const asset = {
      name: 'BTC',
      assetId: 0,
      szDecimals: 3,
      maxLeverage: 40,
      marginTableId: 1,
    };
    const populated = { universesByDex: [[asset]], marginTablesMapByDex: [] };
    const getUniverse = jest
      .spyOn(backgroundApiProxy.serviceHyperliquid, 'getTradingUniverse')
      .mockResolvedValueOnce({ universesByDex: [], marginTablesMapByDex: [] })
      .mockRejectedValueOnce(new DOMException('Read interrupted', 'AbortError'))
      .mockResolvedValueOnce(populated)
      .mockResolvedValueOnce(populated);
    const { result, rerender } = renderHook(() =>
      usePerpsFavorites({ mode: 'perp' }),
    );
    await waitFor(() => expect(result.current.isReady).toBe(true));
    mockFavorites = ['BTC'];
    rerender();
    await waitFor(() =>
      expect(result.current.favoriteItems[0]?.coinName).toBe('BTC'),
    );
    expect(getUniverse.mock.calls.length).toBeGreaterThan(2);
    mockFavorites = [];
    rerender();
    expect(result.current).toEqual({ favoriteItems: [], isReady: true });
  });

  it.each([false, true])(
    'loads the first spot favorite after a transient read failure: %s',
    async (abortFirstRead) => {
      const getSpotMeta = jest.spyOn(
        backgroundApiProxy.serviceHyperliquid,
        'getSpotMeta',
      );
      const { result, rerender } = renderHook(() =>
        usePerpsFavorites({ mode: 'spot' }),
      );
      await waitFor(() => expect(result.current.isReady).toBe(true));

      if (abortFirstRead) {
        getSpotMeta.mockRejectedValueOnce(
          new DOMException('Read interrupted', 'AbortError'),
        );
      }
      mockFavorites = ['@1'];
      rerender();
      expect(result.current.isReady).toBe(false);
      await waitFor(() =>
        expect(result.current).toMatchObject({
          favoriteItems: [{ mode: 'spot', coinName: '@1', assetId: 10_001 }],
          isReady: true,
        }),
      );
      expect(getSpotMeta).toHaveBeenCalledTimes(abortFirstRead ? 2 : 1);

      mockFavorites = [];
      rerender();
      expect(result.current).toEqual({ favoriteItems: [], isReady: true });
    },
  );
});
