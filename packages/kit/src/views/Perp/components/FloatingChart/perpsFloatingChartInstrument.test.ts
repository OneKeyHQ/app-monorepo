import {
  buildPerpsFloatingChartInstrument,
  getPerpsFloatingChartInterval,
  startPerpsFloatingChartOnInterval,
} from './perpsFloatingChartInstrument';

let mockStoredInterval: string | undefined;
let mockPanelInterval: string | undefined;
const mockSetObject = jest.fn<
  Promise<void>,
  [string, Record<string, { interval: string }>]
>(async () => undefined);

// The interval both chart modes remember for Perps, and one a split view's
// extra panel remembers.
jest.mock('@onekeyhq/shared/src/storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getObject: () => ({
        ...(mockStoredInterval
          ? {
              perps: { interval: mockStoredInterval, timestamp: 0, version: 1 },
            }
          : {}),
        ...(mockPanelInterval
          ? {
              'perps:panel:panel-2': {
                interval: mockPanelInterval,
                timestamp: 0,
                version: 1,
              },
            }
          : {}),
      }),
      setObject: (...args: Parameters<typeof mockSetObject>) =>
        mockSetObject(...args),
    },
  },
}));

describe('perps floating chart instrument', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStoredInterval = undefined;
    mockPanelInterval = undefined;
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

  it('keeps the interval of a window that moves to the instrument', () => {
    mockStoredInterval = '240';
    const interval = { label: '1D', source: '1d', sourceSeconds: 86_400 };
    expect(
      buildPerpsFloatingChartInstrument({
        chartMode: 'native',
        coin: 'ETH',
        displayName: 'ETH',
        badge: 'Perp',
        isSpot: false,
        interval,
      }).interval,
    ).toBe(interval);
  });

  it('names the pair as the trade page does, on the chart interval', () => {
    mockStoredInterval = '240';
    expect(
      buildPerpsFloatingChartInstrument({
        chartMode: 'native',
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
        chartMode: 'native',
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
        chartMode: 'native',
        coin: '@142',
        displayName: 'UBTC/USDC',
        badge: 'Spot',
        isSpot: true,
      }).historyBoundary,
    ).toEqual({ startTime: 1_739_556_000_000, openingPriceCap: 98_998 });
  });

  it('shows the interval the chart mode shows', () => {
    const build = (chartMode: 'native' | 'tradingView') =>
      buildPerpsFloatingChartInstrument({
        chartMode,
        coin: 'BTC',
        displayName: 'BTC',
        badge: 'Perp',
        isSpot: false,
      }).interval.label;
    // Left on 3m in TradingView: the Original chart shows 1H meanwhile.
    mockStoredInterval = '3';
    expect(build('tradingView')).toBe('3m');
    expect(build('native')).toBe('1H');

    mockStoredInterval = '15';
    expect(build('tradingView')).toBe('15m');
    expect(build('native')).toBe('15m');
  });

  it('starts the chart of the web window on the interval of the chart it opens from', () => {
    const savedIntervals = () =>
      mockSetObject.mock.calls.map(
        ([, intervals]) => intervals['perps:panel:floating']?.interval,
      );
    mockStoredInterval = '15';
    mockPanelInterval = '240';
    startPerpsFloatingChartOnInterval({ chartMode: 'native', coin: 'BTC' });
    startPerpsFloatingChartOnInterval({
      chartMode: 'native',
      coin: 'BTC',
      panelId: 'panel-2',
    });
    // The page's own intervals stay as they are.
    expect(mockSetObject.mock.calls[0][1]).toMatchObject({
      perps: { interval: '15' },
      'perps:panel:panel-2': { interval: '240' },
    });
    expect(savedIntervals()).toEqual(['15', '240']);

    // Left on 3m in TradingView, which the window opens on too.
    mockSetObject.mockClear();
    mockStoredInterval = '3';
    startPerpsFloatingChartOnInterval({
      chartMode: 'tradingView',
      coin: 'BTC',
    });
    expect(savedIntervals()).toEqual(['3']);
    // The Original chart shows its default meanwhile.
    mockSetObject.mockClear();
    startPerpsFloatingChartOnInterval({ chartMode: 'native', coin: 'BTC' });
    expect(savedIntervals()).toEqual(['60']);
  });

  it('shows the interval of the split view panel it is in', () => {
    mockStoredInterval = '15';
    mockPanelInterval = '240';
    const build = (panelId?: string) =>
      buildPerpsFloatingChartInstrument({
        chartMode: 'native',
        coin: 'ETH',
        displayName: 'ETH',
        badge: 'Perp',
        isSpot: false,
        panelId,
      }).interval.label;
    expect(build()).toBe('15m');
    expect(build('panel-2')).toBe('4H');
    // A panel that has not picked one yet shows the chart's default.
    expect(build('panel-3')).toBe('1H');
  });
});
