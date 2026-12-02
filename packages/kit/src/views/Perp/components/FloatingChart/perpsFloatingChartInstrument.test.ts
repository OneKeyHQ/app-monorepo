import {
  buildPerpsFloatingChartInstrument,
  getPerpsFloatingChartInterval,
} from './perpsFloatingChartInstrument';

let mockStoredInterval: string | undefined;

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/tradingViewNativeIntervalStorage',
  () => ({
    readStoredTradingViewActiveInterval: (namespace: string) =>
      namespace === 'perps' ? mockStoredInterval : undefined,
  }),
);

describe('perps floating chart instrument', () => {
  beforeEach(() => {
    mockStoredInterval = undefined;
  });

  it.each([
    ['1', '1m', '1m', 60],
    ['3', '3m', '3m', 180],
    ['5', '5m', '5m', 300],
    ['15', '15m', '15m', 900],
    ['30', '30m', '30m', 1800],
    ['60', '1H', '1h', 3600],
    ['120', '2H', '2h', 7200],
    ['240', '4H', '4h', 14_400],
    ['480', '8H', '8h', 28_800],
    ['720', '12H', '12h', 43_200],
    ['1D', '1D', '1d', 86_400],
    ['3D', '3D', '3d', 259_200],
  ])('requests the stored interval %s', (stored, label, source, seconds) => {
    expect(getPerpsFloatingChartInterval(stored)).toEqual({
      label,
      source,
      sourceSeconds: seconds,
    });
  });

  it.each([
    ['1W', 'week'],
    ['1M', 'month'],
  ])('builds %s candles from days', (stored, calendar) => {
    expect(getPerpsFloatingChartInterval(stored)).toEqual({
      label: stored,
      source: '1d',
      sourceSeconds: 86_400,
      calendar,
    });
  });

  it.each([undefined, '7', 'unknown'])('falls back from %s', (stored) => {
    expect(getPerpsFloatingChartInterval(stored).label).toBe('1H');
  });

  it('names the pair as the trade page does, on the chart interval', () => {
    mockStoredInterval = '240';
    expect(
      buildPerpsFloatingChartInstrument({
        coin: 'BTC',
        displayName: 'BTC',
        badge: 'Perp',
        isSpot: false,
      }),
    ).toEqual({
      coin: 'BTC',
      title: 'BTCUSDC',
      badge: 'Perp',
      interval: { label: '4H', source: '4h', sourceSeconds: 14_400 },
      historyBoundary: undefined,
    });
    expect(
      buildPerpsFloatingChartInstrument({
        coin: '@107',
        displayName: 'HYPE/USDC',
        badge: 'Spot',
        isSpot: true,
      }),
    ).toMatchObject({ coin: '@107', title: 'HYPE/USDC', badge: 'Spot' });
  });

  it('starts where the exchange chart starts the instrument', () => {
    // The spot pair's earlier trades are left out of every Hyperliquid chart.
    expect(
      buildPerpsFloatingChartInstrument({
        coin: '@142',
        displayName: 'UBTC/USDC',
        badge: 'Spot',
        isSpot: true,
      }).historyBoundary,
    ).toEqual({ startTime: 1_739_556_000_000, openingPriceCap: 98_998 });
  });
});
