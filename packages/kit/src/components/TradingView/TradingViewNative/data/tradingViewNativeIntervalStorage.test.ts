import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorage';

import {
  getTradingViewNativeIntervalStorageNamespace,
  isTradingViewNativeLayoutIntervalNamespace,
  readStoredTradingViewActiveInterval,
  readTradingViewNativeActiveInterval,
  readTradingViewNativeIntervalSnapshot,
  saveTradingViewActiveInterval,
  saveTradingViewNativeActiveInterval,
  writeTradingViewNativeIntervalSnapshot,
} from './tradingViewNativeIntervalStorage';

jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: jest.fn(),
      setObject: jest.fn(),
    },
  },
}));

const mockSyncStorage = jest.requireMock<{
  default: {
    syncStorage: {
      getObject: jest.Mock;
      setObject: jest.Mock;
    };
  };
}>('@onekeyhq/shared/src/storage/appStorage').default.syncStorage;

describe('TradingViewNative active interval storage', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('leaves the interval of a chart outside the split view out of layouts', async () => {
    // The chart in the Perps floating window keeps an interval of its own.
    const floating = { interval: '1D', timestamp: 1, version: 1 };
    mockSyncStorage.getObject.mockReturnValue({
      perps: { interval: '240', timestamp: 1, version: 1 },
      'perps:panel:panel-2': { interval: '15', timestamp: 1, version: 1 },
      'perps:panel:floating': floating,
    });
    expect(readTradingViewNativeIntervalSnapshot('perps')).toEqual({
      perps: '240',
      'perps:panel:panel-2': '15',
    });
    expect(isTradingViewNativeLayoutIntervalNamespace('perps', 'perps')).toBe(
      true,
    );
    expect(
      isTradingViewNativeLayoutIntervalNamespace(
        'perps',
        'perps:panel:panel-2',
      ),
    ).toBe(true);
    expect(
      isTradingViewNativeLayoutIntervalNamespace(
        'perps',
        'perps:panel:floating',
      ),
    ).toBe(false);

    // An opened layout replaces the page's intervals only.
    await writeTradingViewNativeIntervalSnapshot('perps', {
      perps: '60',
      'perps:panel:floating': '5',
    });
    expect(mockSyncStorage.setObject).toHaveBeenCalledWith(
      EAppSyncStorageKeys.onekey_perps_trading_view_native_active_intervals_v1,
      {
        'perps:panel:floating': floating,
        perps: { interval: '60', timestamp: expect.any(Number), version: 1 },
      },
    );
  });

  it('uses separate V2-compatible namespaces for each source type', () => {
    expect(
      getTradingViewNativeIntervalStorageNamespace({
        kind: 'market',
        isNative: true,
        networkId: 'evm--1',
        realtime: 'disabled',
        symbol: 'ETH',
        tokenAddress: '0xeeee',
      }),
    ).toBe('native');
    expect(
      getTradingViewNativeIntervalStorageNamespace({
        kind: 'market',
        networkId: 'evm--1',
        realtime: 'disabled',
        symbol: 'TOKEN',
        tokenAddress: '0xabc',
      }),
    ).toBe('token');
    expect(
      getTradingViewNativeIntervalStorageNamespace({
        coin: 'BTC',
        environment: 'mainnet',
        kind: 'hyperliquid',
      }),
    ).toBe('market-hyperliquid');
    expect(
      getTradingViewNativeIntervalStorageNamespace({
        kind: 'stock',
        stockId: 'AAPL',
      }),
    ).toBe('stock');
    expect(
      getTradingViewNativeIntervalStorageNamespace({
        kind: 'asset',
        assetId: 'doge',
      }),
    ).toBe('asset');
  });

  it('restores only supported saved intervals', () => {
    mockSyncStorage.getObject.mockReturnValue({
      token: {
        interval: '15',
        timestamp: 100,
        version: 1,
      },
    });
    expect(readTradingViewNativeActiveInterval('token')).toBe('15');

    mockSyncStorage.getObject.mockReturnValue({
      token: {
        interval: 'unsupported',
        timestamp: 100,
        version: 1,
      },
    });
    expect(readTradingViewNativeActiveInterval('token')).toBe('60');
  });

  it('keeps Swap preferences separate when the same data source is used elsewhere', async () => {
    const marketKey =
      EAppSyncStorageKeys.onekey_trading_view_native_active_intervals_v1;
    const swapKey =
      EAppSyncStorageKeys.onekey_swap_trading_view_native_active_intervals_v1;
    const storage = new Map<string, unknown>([
      [marketKey, { 'market-hyperliquid': { interval: '240' } }],
    ]);
    mockSyncStorage.getObject.mockImplementation((key: string) =>
      storage.get(key),
    );
    mockSyncStorage.setObject.mockImplementation(
      (key: string, value: unknown) => {
        storage.set(key, value);
      },
    );
    const source = {
      kind: 'hyperliquid',
      coin: 'ETH',
      environment: 'mainnet',
    } as const;
    const namespace = getTradingViewNativeIntervalStorageNamespace(
      source,
      'swap',
    );

    expect(readTradingViewNativeActiveInterval(namespace)).toBe('60');
    await saveTradingViewNativeActiveInterval({ interval: '15', namespace });
    expect(storage.has(swapKey)).toBe(true);
    expect(readTradingViewNativeActiveInterval(namespace)).toBe('15');
    expect(
      readTradingViewNativeActiveInterval(
        getTradingViewNativeIntervalStorageNamespace(source),
      ),
    ).toBe('240');

    await saveTradingViewNativeActiveInterval({
      interval: '1D',
      namespace: 'market-hyperliquid',
    });
    expect(readTradingViewNativeActiveInterval(namespace)).toBe('15');
  });

  it('merges a successfully displayed interval into existing namespaces', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(200);
    mockSyncStorage.getObject.mockReturnValue({
      native: {
        interval: '240',
        timestamp: 100,
        version: 1,
      },
    });

    await saveTradingViewNativeActiveInterval({
      interval: '15',
      namespace: 'token',
    });

    expect(mockSyncStorage.setObject).toHaveBeenCalledWith(
      EAppSyncStorageKeys.onekey_trading_view_native_active_intervals_v1,
      {
        native: {
          interval: '240',
          timestamp: 100,
          version: 1,
        },
        token: {
          interval: '15',
          timestamp: 200,
          version: 1,
        },
      },
    );
  });

  it('keeps TradingView-only intervals safe for Original and accepts its next selection', async () => {
    const storage = new Map<string, unknown>();
    mockSyncStorage.getObject.mockImplementation((key: string) =>
      storage.get(key),
    );
    mockSyncStorage.setObject.mockImplementation(
      (key: string, value: unknown) => storage.set(key, value),
    );
    await saveTradingViewActiveInterval({ interval: '2H', namespace: 'perps' });
    expect(readStoredTradingViewActiveInterval('perps')).toBe('120');
    expect(readTradingViewNativeActiveInterval('perps')).toBe('60');
    await saveTradingViewNativeActiveInterval({
      interval: '240',
      namespace: 'perps',
    });
    expect(readStoredTradingViewActiveInterval('perps')).toBe('240');
    await saveTradingViewActiveInterval({
      interval: 'unsupported',
      namespace: 'perps',
    });
    expect(readStoredTradingViewActiveInterval('perps')).toBe('240');
  });

  it.each(['token', 'perps', 'swap'] as const)(
    'ignores legacy panel intervals when restoring the %s chart',
    (namespace) => {
      const legacyPanelIntervals = {
        [`${namespace}:panel:panel-2`]: { interval: '240' },
      };
      mockSyncStorage.getObject.mockReturnValue(legacyPanelIntervals);
      expect(readTradingViewNativeActiveInterval(namespace)).toBe('60');

      mockSyncStorage.getObject.mockReturnValue({
        ...legacyPanelIntervals,
        [namespace]: { interval: '15' },
      });
      expect(readTradingViewNativeActiveInterval(namespace)).toBe('15');
    },
  );
});
