/** @jest-environment jsdom */
import { colorTokens } from '@tamagui/themes';
import { act, renderHook } from '@testing-library/react';

import type {
  ITradingViewNativeChartComponentNode,
  ITradingViewNativeLiquidationMapComponent,
  ITradingViewNativeReferenceLineComponent,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';

import { getPerpLiquidationMapBucketGroups } from '../utils/perpLiquidationMap';

import { usePerpsNativeChartLiquidationMap } from './usePerpsNativeChartLiquidationMap';

import type { IPerpLiquidationMapLiveData } from './usePerpLiquidationMapLiveData';
import type { IPerpsChartInstrument } from './usePerpsChartInstrument';
import type { IHydromancerLiquidationMap } from '../utils/perpLiquidationMap';

let mockThemeName: 'light' | 'dark' = 'light';
// Off for everyone but developers.
const DEV_MODE_OFF = { enabled: false };
let mockDevSettings: { enabled: boolean; settings?: object } = DEV_MODE_OFF;
let mockShowLiquidationMap: boolean | undefined;
let mockSettings: IPerpsLiquidationMapSettings | undefined;
let mockEndpoint = 'https://utility.onekey-test.test';
let mockLive: IPerpLiquidationMapLiveData = { status: 'idle' };
const mockLiveParams = jest.fn();
const mockFetchCandles = jest.fn();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  ...jest.requireActual<object>(
    '@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings',
  ),
  useDevSettingsPersistAtom: () => [mockDevSettings],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [
    {
      liquidationMapSettings: mockSettings,
      showLiquidationMap: mockShowLiquidationMap,
    },
  ],
}));

jest.mock('../utils/fetchPerpOiHistory', () => ({
  getPerpOiSource: () => ({ endpoint: mockEndpoint, cacheScope: 'prod' }),
}));

jest.mock('./usePerpLiquidationMapLiveData', () => ({
  usePerpLiquidationMapLiveData: (params: unknown) => {
    mockLiveParams(params);
    return mockLive;
  },
}));

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewNative/data/providers/hyperliquid/tradingViewNativeHyperliquidGateway',
  () => ({
    tradingViewNativeHyperliquidGateway: {
      fetchCandles: (params: unknown) => mockFetchCandles(params) as unknown,
    },
  }),
);

jest.mock('@onekeyhq/components', () => ({
  useThemeName: () => mockThemeName,
  useTheme: () => ({ text: { val: '#111111' }, textSubdued: { val: '#777' } }),
}));

jest.mock('react-intl', () => {
  const actual: typeof import('react-intl') = jest.requireActual('react-intl');
  const intl = actual.createIntl({
    locale: 'en',
    messages: jest.requireActual('@onekeyhq/shared/src/locale/json/en_US.json'),
  });
  return { ...actual, useIntl: () => intl };
});

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors',
  () => {
    const mockThemeColors = {
      '$bgApp': '#ffffff',
      '$blue9': '#0000ff',
      '$neutral9': '#888888',
      '$red9': '#ff0000',
      '$green9': '#00ff00',
    };
    return { useTradingViewSettingsThemeColors: () => mockThemeColors };
  },
);

jest.mock('./usePerpsChartInstrument', () => ({
  useActivePerpsChartInstrument: () => ({ mode: 'perp', coin: 'BTC' }),
}));

const BTC: IPerpsChartInstrument = { mode: 'perp', coin: 'BTC' };
const ETH: IPerpsChartInstrument = { mode: 'perp', coin: 'ETH' };
const SPOT: IPerpsChartInstrument = { mode: 'spot', coin: '@107' };
const SNAPSHOT_INTERVAL_MS = 12 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 1, 6, 50);
const MARK = 60_000;

const side = (levels: number[], notional: string[]) => ({
  k: levels,
  t0: notional,
  count: levels.map(() => 3),
  iso: levels.map(() => '0'),
  max: notional,
});

function makeMap(
  market: string,
  revision: string,
  longNotional: string[] = ['1000', '2000'],
  markPrice = MARK,
): IHydromancerLiquidationMap {
  // Levels around 60,000 on 0.05% grid: 1.0005 ** 22_011 ≈ 59,989
  return {
    market,
    revision,
    grid: { levelWidth: '0.0005', groupSizes: [1, 2, 5, 10] },
    szDecimals: 5,
    collateral: 'USDC',
    markAtSnapshot: String(markPrice),
    tiers: ['0'],
    groups: {
      '1': {
        long: side([22_009, 22_010], longNotional),
        short: side([22_013, 22_014], ['3000', '4000']),
      },
      '2': {
        long: side([22_008], ['3000']),
        short: side([22_014], ['7000']),
      },
      '5': {
        long: side([22_005], ['3000']),
        short: side([22_015], ['7000']),
      },
      '10': {
        long: side([22_000], ['3000']),
        short: side([22_020], ['7000']),
      },
    },
  };
}

const SNAPSHOT = {
  snapshotId: 'snapshot-1',
  asOf: NOW - 2 * 60_000,
  nextAtEstimate: NOW - 2 * 60_000 + SNAPSHOT_INTERVAL_MS,
};
const MAP = makeMap('BTC', 'revision-1');
const PREVIOUS_MAP = makeMap('BTC', 'revision-0', ['500', '2000']);
const READY: IPerpLiquidationMapLiveData = {
  status: 'ready',
  coin: 'BTC',
  snapshot: SNAPSHOT,
  map: MAP,
};

function renderMap(target?: IPerpsChartInstrument) {
  return renderHook(
    (instrument: IPerpsChartInstrument | undefined) =>
      usePerpsNativeChartLiquidationMap(instrument),
    { initialProps: target },
  );
}

type IRenderedMap = ReturnType<typeof renderMap>['result'];

function findMap(components: readonly ITradingViewNativeChartComponentNode[]) {
  return components.find(
    (component): component is ITradingViewNativeLiquidationMapComponent =>
      component.type === 'liquidationMap',
  );
}

function findWhatIfLine(
  components: readonly ITradingViewNativeChartComponentNode[],
) {
  return components.find(
    (component): component is ITradingViewNativeReferenceLineComponent =>
      component.type === 'referenceLine',
  );
}

function reportPrice(
  result: IRenderedMap,
  price: number,
  source: 'history' | 'realtime' = 'realtime',
) {
  act(() => {
    result.current.onPriceUpdate?.({
      price,
      receivedAt: Date.now(),
      source,
      timestamp: Date.now(),
    });
  });
}

beforeEach(() => {
  mockThemeName = 'light';
  mockDevSettings = DEV_MODE_OFF;
  mockShowLiquidationMap = true;
  mockSettings = undefined;
  mockEndpoint = 'https://utility.onekey-test.test';
  mockLive = { status: 'idle' };
  mockLiveParams.mockClear();
  // Never answers.
  mockFetchCandles.mockReset().mockReturnValue(new Promise(() => undefined));
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('usePerpsNativeChartLiquidationMap', () => {
  it.each([
    ['dev mode off', DEV_MODE_OFF],
    ['dev mode on', { enabled: true, settings: {} }],
    // What an install saved under the developer setting that offered the map.
    [
      'the former developer setting saved as on',
      { enabled: true, settings: { enablePerpsLiquidationMap: true } },
    ],
    [
      'the former developer setting saved as off',
      { enabled: true, settings: { enablePerpsLiquidationMap: false } },
    ],
  ])('follows only the switch in the chart settings: %s', (_, devSettings) => {
    mockDevSettings = devSettings;
    mockShowLiquidationMap = undefined;
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);
    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: false }),
    );
    expect(result.current.chartComponents).toEqual([]);

    mockShowLiquidationMap = true;
    rerender(BTC);
    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: true }),
    );
    expect(findMap(result.current.chartComponents)?.props.groups).toEqual(
      getPerpLiquidationMapBucketGroups(MAP),
    );
  });

  it('stays off while showLiquidationMap is off and shows once enabled', () => {
    mockShowLiquidationMap = false;
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);
    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: false }),
    );
    expect(result.current.chartComponents).toEqual([]);

    mockShowLiquidationMap = true;
    rerender(BTC);
    expect(mockLiveParams).toHaveBeenLastCalledWith({
      coin: 'BTC',
      endpoint: mockEndpoint,
      isEnabled: true,
      isVisible: true,
      withPrevious: false,
    });
    expect(findMap(result.current.chartComponents)?.props.groups).toEqual(
      getPerpLiquidationMapBucketGroups(MAP),
    );
  });

  it('draws nothing in the spot market', () => {
    mockLive = READY;
    const { result } = renderMap(SPOT);

    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: false }),
    );
    expect(result.current.onPriceUpdate).toBeUndefined();
    expect(result.current.chartComponents).toEqual([]);
  });

  it('follows the coin and Utility endpoint of the chart', () => {
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);
    expect(findMap(result.current.chartComponents)?.id).toBe(
      'perp-liquidation-map-BTC',
    );

    mockEndpoint = 'http://127.0.0.1:9010';
    mockLive = {
      status: 'ready',
      coin: 'ETH',
      snapshot: SNAPSHOT,
      map: makeMap('ETH', 'revision-eth'),
    };
    rerender(ETH);
    expect(mockLiveParams).toHaveBeenLastCalledWith({
      coin: 'ETH',
      endpoint: 'http://127.0.0.1:9010',
      isEnabled: true,
      isVisible: true,
      withPrevious: false,
    });
    expect(findMap(result.current.chartComponents)?.id).toBe(
      'perp-liquidation-map-ETH',
    );
  });

  it.each([
    ['loading', { status: 'loading', coin: 'BTC' }],
    ['error', { status: 'error', errorReason: 'network', coin: 'BTC' }],
    ['noMarket', { status: 'noMarket', coin: 'BTC', snapshot: SNAPSHOT }],
    ['another coin', { ...READY, coin: 'ETH' }],
  ] as const)('never draws mock data when backend is %s', (_, live) => {
    mockLive = live;
    const { result } = renderMap(BTC);
    reportPrice(result, MARK);

    const map = findMap(result.current.chartComponents);
    expect(map?.props.groups ?? []).toEqual([]);
    expect(result.current.card.groups).toEqual([]);
    expect(result.current.card.snapshot).toBeUndefined();
  });

  it.each<IPerpLiquidationMapLiveData>([
    { status: 'error', errorReason: 'network', coin: 'BTC' },
    { status: 'noMarket', coin: 'BTC', snapshot: SNAPSHOT },
    { ...READY, map: { ...MAP, groups: {} } },
  ])('says a read without a map has no data ($status)', (live) => {
    mockSettings = { whatIf: true };
    mockLive = { status: 'loading', coin: 'BTC' };
    const { result, rerender } = renderMap(BTC);
    expect(result.current.chartComponents).toEqual([]);
    // The strip of a rail is there before the map, so the candles do not move.
    mockSettings = { layout: 'rail', side: 'left', whatIf: true };
    rerender(BTC);
    const strip = { emptyNote: undefined, groups: [], layout: 'rail' };
    expect(result.current.chartComponents).toMatchObject([{ props: strip }]);

    mockLive = live;
    rerender(BTC);
    expect(result.current.chartComponents).toHaveLength(1);
    expect(findMap(result.current.chartComponents)?.props).toMatchObject({
      emptyNote: { color: '#777', text: 'No liquidation data available' },
      groups: [],
      layout: live.status === 'noMarket' ? undefined : 'rail',
      side: 'left',
    });

    // Another market waits for an answer of its own.
    rerender(ETH);
    expect(result.current.chartComponents).toMatchObject([{ props: strip }]);
    mockShowLiquidationMap = false;
    rerender(BTC);
    expect(result.current.chartComponents).toEqual([]);

    mockShowLiquidationMap = true;
    mockLive = READY;
    rerender(BTC);
    const drawn = findMap(result.current.chartComponents)?.props;
    expect(drawn?.groups).toEqual(getPerpLiquidationMapBucketGroups(MAP));
    expect(drawn?.emptyNote?.text).toBe('No liquidation levels in view');
  });

  it('asks for the previous snapshot only when change marks are on', () => {
    mockLive = { ...READY, previousMap: PREVIOUS_MAP };
    const { result, rerender } = renderMap(BTC);
    const buckets = () =>
      findMap(result.current.chartComponents)?.props.groups[0]?.buckets ?? [];
    expect(buckets()[0]?.previousNotionalUsd).toBeUndefined();

    mockSettings = { changes: true };
    rerender(BTC);
    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ withPrevious: true }),
    );
    expect(buckets().map((bucket) => bucket.previousNotionalUsd)).toEqual([
      500, 2000, 3000, 4000,
    ]);
  });

  it('hands the hovered range to the card', () => {
    const { result } = renderMap(BTC);
    const setHover = jest.fn();
    result.current.card.ref.current = { setHover };

    result.current.onLiquidationMapHover(null);

    expect(setHover).toHaveBeenCalledWith(null);
  });

  it('draws the cumulative area by default and follows saved settings & theme', () => {
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);

    expect(findMap(result.current.chartComponents)?.props).toMatchObject({
      backgroundColor: '#ffffff',
      cumulative: { longLabel: 'Longs', shortLabel: 'Shorts', style: 'area' },
      groupIndex: undefined,
      guideColor: '#111111',
      layout: 'dock',
      longColor: '#ff0000',
      maxWidthRatio: 0.3,
      shortColor: '#00ff00',
      showChanges: false,
      side: 'right',
      whatIf: undefined,
    });
    expect(result.current.card.isEnabled).toBe(true);

    for (const name of ['light', 'dark', 'light'] as const) {
      mockThemeName = name;
      rerender(BTC);
      expect(
        findMap(result.current.chartComponents)?.props.cumulative?.areaColors,
      ).toEqual({
        long: colorTokens[name].red.red3,
        short: colorTokens[name].green.green3,
      });
    }

    mockSettings = {
      changes: true,
      cumulative: false,
      grouping: 10,
      layout: 'rail',
      side: 'left',
      tooltip: false,
      widthPercent: 40,
    };
    mockLive = { ...READY, previousMap: PREVIOUS_MAP };
    rerender(BTC);
    const map = findMap(result.current.chartComponents);
    expect(map?.props).toMatchObject({
      cumulative: undefined,
      layout: 'rail',
      maxWidthRatio: 0.4,
      showChanges: true,
      side: 'left',
    });
    expect(map?.props.groupIndex).toBe(3);
    expect(map?.props.groups[3]).toMatchObject({ groupSize: 10 });
    expect(result.current.card.isEnabled).toBe(false);
  });

  it('fades what the price went through since the snapshot and keeps range across a spot market', () => {
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);
    reportPrice(result, MARK);
    reportPrice(result, MARK * 0.99);

    expect(
      findMap(result.current.chartComponents)?.props.tradedPriceRange,
    ).toEqual({ low: MARK * 0.99, high: MARK });

    mockLive = { status: 'idle' };
    rerender(SPOT);
    mockLive = { ...READY };
    rerender(BTC);
    reportPrice(result, MARK * 1.002);

    expect(
      findMap(result.current.chartComponents)?.props.tradedPriceRange,
    ).toEqual({ low: MARK * 0.99, high: MARK * 1.002 });
  });

  it('counts where the price was when the snapshot arrived', () => {
    mockLive = { status: 'loading', coin: 'BTC' };
    const { result, rerender } = renderMap(BTC);
    reportPrice(result, MARK * 1.003);
    mockLive = READY;
    rerender(BTC);
    reportPrice(result, MARK);

    expect(
      findMap(result.current.chartComponents)?.props.tradedPriceRange,
    ).toEqual({ low: MARK, high: MARK * 1.003 });
  });

  it('counts a price that came while its snapshot reloaded after a spot market', () => {
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);
    reportPrice(result, MARK);
    reportPrice(result, MARK * 0.99);

    mockLive = { status: 'idle' };
    rerender(SPOT);
    mockLive = { status: 'loading', coin: 'BTC' };
    rerender(BTC);
    reportPrice(result, MARK * 1.01);
    mockLive = { ...READY };
    rerender(BTC);
    reportPrice(result, MARK);

    expect(
      findMap(result.current.chartComponents)?.props.tradedPriceRange,
    ).toEqual({ low: MARK * 0.99, high: MARK * 1.01 });
  });

  it('puts a draggable what-if line 1% above the snapshot mark and updates totals on drag and price ticks', async () => {
    mockSettings = { whatIf: true };
    mockLive = READY;
    const { result } = renderMap(BTC);

    const line = findWhatIfLine(result.current.chartComponents);
    expect(line?.id).toBe(result.current.whatIfLineId);
    expect(line?.props).toMatchObject({
      anchor: { price: MARK * 1.01, type: 'price' },
      color: '#0000ff',
      draggable: true,
      interactive: true,
      reservesPriceLabel: true,
      style: 'dashed',
    });
    expect(findMap(result.current.chartComponents)?.props.whatIf).toEqual({
      color: '#0000ff',
      price: MARK * 1.01,
    });

    await act(async () => {
      await result.current.onWhatIfLineAction({
        id: line?.id ?? '',
        originalPrice: MARK * 1.01,
        price: 59_400,
        type: 'priceChange',
      });
    });

    const moved = findWhatIfLine(result.current.chartComponents);
    expect(moved?.props.anchor.price).toBe(59_400);
    expect(moved?.props.title).toMatch(/^59,400 \(-1\.0%\)/);

    // Crossing the line's price clears its shorts/longs total.
    await act(async () => {
      await result.current.onWhatIfLineAction({
        id: line?.id ?? '',
        originalPrice: 59_400,
        price: 60_600,
        type: 'priceChange',
      });
    });
    reportPrice(result, 61_000);
    reportPrice(result, 60_000);
    expect(findWhatIfLine(result.current.chartComponents)?.props.title).toBe(
      '60,600 (+1.0%) → $0 shorts liquidated · 0 positions',
    );
  });

  it('keeps the what-if label off a rail on the plot', () => {
    mockLive = READY;
    const getEndInset = (settings: typeof mockSettings) => {
      mockSettings = { ...settings, whatIf: true };
      const { result } = renderMap(BTC);
      reportPrice(result, 60_000);
      const label = findWhatIfLine(result.current.chartComponents)?.props.label;
      return label?.withoutPriceAxis?.endInset;
    };
    expect(getEndInset({ layout: 'rail', side: 'left' })).toBe(0);
    // Beside the price axis, and on the plot where the axis is hidden.
    expect(getEndInset({ layout: 'rail', side: 'right' })).toBe(64);
    expect(getEndInset({ layout: 'dock', side: 'left' })).toBe(0);
  });

  const whatIfTitle = (result: IRenderedMap) =>
    findWhatIfLine(result.current.chartComponents)?.props.title;
  const dragWhatIfLine = (result: IRenderedMap, price: number) =>
    act(() =>
      result.current.onWhatIfLineAction({
        id: result.current.whatIfLineId ?? '',
        originalPrice: MARK,
        price,
        type: 'priceChange',
      }),
    );

  it('measures the what-if line from the last price, however little it moved', async () => {
    mockSettings = { whatIf: true };
    mockLive = READY;
    const { result } = renderMap(BTC);
    // In the first short range, 60,099 to 60,129.
    reportPrice(result, 60_100);
    await dragWhatIfLine(result, 60_110);
    expect(whatIfTitle(result)).toBe(
      '60,110 (0.0%) → $3K shorts liquidated · 3 positions',
    );
    // OK-70082: what the label shrinks to in a chart too narrow for it.
    expect(
      findWhatIfLine(result.current.chartComponents)?.props.label,
    ).toMatchObject({
      withoutPriceAxis: { prefix: '60,110 → ' },
      shorterTitles: [
        '$3K shorts liquidated · 3 positions',
        '$3K shorts liquidated',
        '$3K',
      ],
    });

    // The price goes over the line, and back onto it.
    reportPrice(result, 60_115);
    expect(whatIfTitle(result)).toBe(
      '60,110 (0.0%) → $0 longs liquidated · 0 positions',
    );
    reportPrice(result, 60_110);
    expect(whatIfTitle(result)).toContain('→ $0 ');
    // The line goes under a price that barely moved.
    reportPrice(result, 60_115);
    await dragWhatIfLine(result, 60_112);
    expect(whatIfTitle(result)).toContain('→ $0 longs liquidated');
  });

  describe('where the what-if line starts', () => {
    const drawPrices = (
      result: IRenderedMap,
      [minPrice, maxPrice]: readonly [number, number],
      candleIntervalSeconds = 3600,
      priceChartHeight = 400,
    ) =>
      act(() =>
        result.current.onPriceRangeDrawn(
          { maxPrice, minPrice, priceChartHeight },
          candleIntervalSeconds,
        ),
      );
    // The line, and the map that shades up to it.
    const startOf = (result: IRenderedMap) => {
      const { chartComponents } = result.current;
      const price = findWhatIfLine(chartComponents)?.props.anchor.price;
      expect(findMap(chartComponents)?.props.whatIf?.price).toBe(price);
      return price;
    };

    beforeEach(() => {
      mockSettings = { whatIf: true };
      mockLive = READY;
    });

    it.each([
      ['1% above the price in view', 60_600, 400, [59_000, 61_000]],
      ['halfway up with 1% out of view', 60_200, 400, [59_800, 60_400]],
      // It takes 40px.
      ['halfway down without room above', 59_550, 400, [59_100, 60_099]],
      ['halfway up with just enough room', 60_050, 400, [59_100, 60_100]],
      ['halfway down in a low panel', 59_700, 120, [59_400, 60_200]],
      ['halfway up in one too low for it', 60_050, 60, [59_900, 60_100]],
      ['in the middle of prices above', 61_500, 400, [61_000, 62_000]],
      ['in the middle of prices below', 58_500, 400, [58_000, 59_000]],
      ['halfway to zero on an axis below it', 30_000, 400, [-90_000, 60_099]],
      ['1% above without a price in view', 60_600, 400, [-90_000, -10_000]],
    ] as const)('starts %s', (_, price, height, range) => {
      const { result } = renderMap(BTC);
      expect(startOf(result)).toBe(MARK * 1.01);
      drawPrices(result, range, undefined, height);
      expect(startOf(result)).toBe(price);
    });

    it('measures from the latest price once there is one', () => {
      const { result } = renderMap(BTC);
      reportPrice(result, 60_100);
      drawPrices(result, [59_800, 60_400]);
      expect(startOf(result)).toBe(60_250);
      // It stays while the price moves on.
      reportPrice(result, 60_300);
      expect(startOf(result)).toBe(60_250);
    });

    it.each([
      ['1% above the price', [59_000, 61_000], 60_600],
      ['halfway up', [59_800, 60_400], 60_200],
    ] as const)(
      'stays while the chart zooms and pans: %s',
      (_, range, price) => {
        const { result } = renderMap(BTC);
        drawPrices(result, range);
        for (const other of [
          [59_900, 60_100],
          [50_000, 70_000],
          [57_000, 58_000],
        ] as const) {
          drawPrices(result, other);
          expect(startOf(result)).toBe(price);
        }
      },
    );

    it('starts again for another interval, until somebody moves it', async () => {
      const { result } = renderMap(BTC);
      drawPrices(result, [59_800, 60_400], 300);
      drawPrices(result, [59_900, 60_100], 60);
      expect(startOf(result)).toBe(60_050);
      drawPrices(result, [59_000, 61_000], 3600);
      expect(startOf(result)).toBe(60_600);

      await dragWhatIfLine(result, 60_350);
      for (const interval of [60, 300]) {
        drawPrices(result, [59_900, 60_100], interval);
        expect(startOf(result)).toBe(60_350);
      }
    });

    it('starts again for another market', () => {
      const { result, rerender } = renderMap(BTC);
      drawPrices(result, [59_900, 60_100]);
      expect(startOf(result)).toBe(60_050);

      mockLive = { status: 'loading', coin: 'ETH' };
      rerender(ETH);
      expect(startOf(result)).toBeUndefined();
      drawPrices(result, [2990, 3010]);
      mockLive = {
        ...READY,
        coin: 'ETH',
        map: makeMap('ETH', 'revision-eth', undefined, 3000),
      };
      rerender(ETH);
      expect(startOf(result)).toBe(3005);
    });

    it('starts in view as it is switched on', () => {
      mockSettings = { whatIf: false };
      const { result, rerender } = renderMap(BTC);
      const setOn = (whatIf: boolean) => {
        mockSettings = { whatIf };
        rerender(BTC);
        return startOf(result);
      };
      drawPrices(result, [59_800, 60_400]);
      expect(startOf(result)).toBeUndefined();
      expect(setOn(true)).toBe(60_200);
      expect(setOn(false)).toBeUndefined();
      drawPrices(result, [59_900, 60_100]);
      expect(setOn(true)).toBe(60_050);
    });
  });

  it('counts what the candles show the price went through while the map was off', async () => {
    mockSettings = { whatIf: true };
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);
    const tradedPriceRange = () =>
      findMap(result.current.chartComponents)?.props.tradedPriceRange;
    // The hour candle the snapshot was taken in.
    const setCandleLow = (l: number) => {
      const t = Date.UTC(2026, 11, 1, 6) / 1000;
      const candle = { t, o: MARK, h: 60_500, l, c: MARK, v: 1 };
      act(() => result.current.candlesRef([candle]));
    };
    setCandleLow(59_900);
    reportPrice(result, MARK);
    // In a long range, 59,979 to 60,009.
    await dragWhatIfLine(result, 59_990);
    // The candle's high and low may be older than the snapshot.
    expect(tradedPriceRange()).toEqual({ low: MARK, high: MARK });
    expect(whatIfTitle(result)).toContain('→ $1K longs');

    mockShowLiquidationMap = false;
    mockLive = { status: 'idle' };
    rerender(BTC);
    setCandleLow(59_800);

    mockShowLiquidationMap = true;
    mockLive = { ...READY };
    rerender(BTC);
    expect(tradedPriceRange()).toEqual({ low: 59_800, high: MARK });
    expect(whatIfTitle(result)).toContain('→ $0 longs liquidated · 0 pos');

    // Left on, a new low counts with its candle, the last price unchanged.
    setCandleLow(59_700);
    expect(tradedPriceRange()).toEqual({ low: 59_700, high: MARK });
  });

  // OK-69779: the hour candle the snapshot was taken in already had a lower
  // low, or a higher high, so a crossing while the map is off sets no new one.
  const CROSSINGS = [
    {
      coin: 'HYPE',
      // Longs from 65.265 to 65.298.
      long: [8359],
      short: [],
      notional: '84900',
      candle: { h: 65.5, l: 65.24 },
      prices: [65.418, 65.257, 65.302, 65.311],
      whatIf: 65.27,
      leftOn: '→ $0 longs liquidated · 0 positions',
    },
    {
      coin: 'BTC',
      // Three short ranges under 50,500; the first one ends at 50,125.98.
      long: [],
      short: [21_649, 21_655, 21_660],
      notional: '30000',
      candle: { h: 50_155, l: 49_900 },
      prices: [50_000, 50_126, 50_000],
      whatIf: 50_500,
      leftOn: '→ $60K shorts liquidated · 6 positions',
    },
  ];
  const renderCrossing = async (crossing: (typeof CROSSINGS)[number]) => {
    const { candle, coin, long, notional, prices, short, whatIf } = crossing;
    const target: IPerpsChartInstrument = { mode: 'perp', coin };
    const live: IPerpLiquidationMapLiveData = {
      ...READY,
      coin,
      map: {
        ...makeMap(coin, 'revision-1', undefined, prices[0]),
        groups: {
          '1': {
            long: side(
              long,
              long.map(() => notional),
            ),
            short: side(
              short,
              short.map(() => notional),
            ),
          },
        },
      },
    };
    mockSettings = { whatIf: true };
    mockLive = live;
    const { result, rerender } = renderMap(target);
    const t = Date.UTC(2026, 11, 1, 6) / 1000;
    act(() => result.current.candlesRef([{ t, o: 0, c: 0, v: 1, ...candle }]));
    reportPrice(result, prices[0]);
    await dragWhatIfLine(result, whatIf);
    // Back on, the map can have another snapshot or its chart another market.
    const setMapOn = (
      isOn: boolean,
      snapshotId = 'snapshot-1',
      market = coin,
    ) => {
      mockShowLiquidationMap = isOn;
      mockLive = isOn
        ? {
            ...live,
            coin: market,
            map: live.map && { ...live.map, market },
            snapshot: { ...SNAPSHOT, snapshotId },
          }
        : { status: 'idle' };
      rerender({ mode: 'perp', coin: market });
    };
    const cross = () =>
      prices.slice(1).forEach((price) => reportPrice(result, price));
    return { cross, result, setMapOn };
  };

  it.each(CROSSINGS)(
    'counts the same after the map was off while the price went through a range: $coin',
    async (crossing) => {
      const leftOn = await renderCrossing(crossing);
      leftOn.cross();
      expect(whatIfTitle(leftOn.result)).toContain(crossing.leftOn);

      const switched = await renderCrossing(crossing);
      switched.setMapOn(false);
      const renders = mockLiveParams.mock.calls.length;
      switched.cross();
      // Off, the prices are kept without a render.
      expect(mockLiveParams).toHaveBeenCalledTimes(renders);
      switched.setMapOn(true);
      expect(whatIfTitle(switched.result)).toContain(crossing.leftOn);
    },
  );

  it.each([
    ['snapshot', 'snapshot-2', 'BTC'],
    ['market', 'snapshot-1', 'ETH'],
  ])(
    'leaves out what came while the map was off once it has another %s',
    async (_, snapshotId, market) => {
      const { cross, result, setMapOn } = await renderCrossing(CROSSINGS[1]);
      setMapOn(false);
      cross();
      setMapOn(true, snapshotId, market);
      reportPrice(result, 50_000);
      // Those prices are not that map's: all three short ranges still count.
      expect(whatIfTitle(result)).toContain('→ $90K shorts liquidated · 9 pos');
    },
  );

  it('leaves out a close the chart loaded from history while the map was off', async () => {
    const { result, setMapOn } = await renderCrossing(CROSSINGS[1]);
    setMapOn(false);
    // A date range far back: the last candle there closed above all three
    // short ranges. Then the live price again.
    reportPrice(result, 50_410, 'history');
    reportPrice(result, 50_000);
    setMapOn(true);
    expect(whatIfTitle(result)).toContain('→ $90K shorts liquidated · 9 pos');
  });

  it('keeps its map, and what the price went through, while its chart is hidden', async () => {
    mockSettings = { whatIf: true };
    mockLive = READY;
    const { result, rerender } = renderHook(
      (isVisible: boolean) => usePerpsNativeChartLiquidationMap(BTC, isVisible),
      { initialProps: true },
    );
    const tradedPriceRange = () =>
      findMap(result.current.chartComponents)?.props.tradedPriceRange;
    reportPrice(result, MARK);
    // In a long range, 59,979 to 60,009.
    await dragWhatIfLine(result, 59_990);
    expect(whatIfTitle(result)).toContain('→ $1K longs');

    // Only the refresh stops: the map stays switched on.
    rerender(false);
    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: true, isVisible: false }),
    );
    expect(whatIfTitle(result)).toContain('→ $1K longs');
    // The price goes through that range and comes back.
    reportPrice(result, 59_900);
    reportPrice(result, MARK);

    rerender(true);
    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: true, isVisible: true }),
    );
    expect(tradedPriceRange()).toEqual({ low: 59_900, high: MARK });
    expect(whatIfTitle(result)).toContain('→ $0 longs liquidated · 0 pos');
  });

  describe('prices between the snapshot and the opening of the chart', () => {
    // Taken 20 seconds into its minute.
    const MINUTE = (NOW - 5 * 60_000) / 1000;
    const LATE: IPerpLiquidationMapLiveData = {
      ...READY,
      snapshot: { ...SNAPSHOT, asOf: MINUTE * 1000 + 20_000 },
    };
    const candle = (t: number, h: number, l: number) => ({
      t,
      o: MARK,
      h,
      l,
      c: MARK,
      v: 1,
    });
    // Its high and low may be older than the snapshot.
    const HOUR = candle(Date.UTC(2026, 11, 1, 6) / 1000, 61_000, 59_000);
    const MISSED = [
      candle(MINUTE, 60_100, 59_900),
      candle(MINUTE + 60, 60_300, 59_950),
    ];
    const setCandles = (result: IRenderedMap, candles = [HOUR]) =>
      act(() => result.current.candlesRef(candles));
    const rangeOf = (result: IRenderedMap) =>
      findMap(result.current.chartComponents)?.props.tradedPriceRange;
    const openChart = (live = LATE, candles = [HOUR]) => {
      mockLive = live;
      const chart = renderMap(BTC);
      setCandles(chart.result, candles);
      reportPrice(chart.result, MARK);
      return chart;
    };
    // An answer of the exchange, for the test to send.
    const holdAnswer = () => {
      let send: (answer: { points: typeof MISSED }) => void = () => undefined;
      mockFetchCandles.mockReturnValueOnce(
        new Promise((resolve) => {
          send = resolve;
        }),
      );
      return () => act(async () => send({ points: MISSED }));
    };

    it('are asked for once and counted', async () => {
      const answer = holdAnswer();
      const { result, rerender } = openChart();
      expect(mockFetchCandles).toHaveBeenCalledWith({
        coin: 'BTC',
        environment: 'mainnet',
        interval: '1m',
        timeFrom: MINUTE,
        timeTo: NOW / 1000,
        waitOutRateLimit: false,
      });
      expect(rangeOf(result)).toEqual({ low: MARK, high: MARK });
      await answer();
      expect(rangeOf(result)).toEqual({ low: 59_900, high: 60_300 });

      for (const isOn of [false, true]) {
        mockShowLiquidationMap = isOn;
        mockLive = isOn ? { ...LATE } : { status: 'idle' };
        rerender(BTC);
        setCandles(result);
        reportPrice(result, MARK);
      }
      expect(rangeOf(result)).toEqual({ low: 59_900, high: 60_300 });
      expect(mockFetchCandles).toHaveBeenCalledTimes(1);
    });

    it('are asked for once the map is there, and for a later snapshot that is old too', () => {
      const { result, rerender } = openChart({
        status: 'loading',
        coin: 'BTC',
      });
      expect(mockFetchCandles).not.toHaveBeenCalled();
      mockLive = LATE;
      rerender(BTC);
      expect(mockFetchCandles).toHaveBeenCalledTimes(1);

      // The computer slept: the next snapshot is three minutes old.
      jest.setSystemTime(NOW + SNAPSHOT_INTERVAL_MS);
      const asOf = NOW + SNAPSHOT_INTERVAL_MS - 3 * 60_000;
      mockLive = {
        ...LATE,
        snapshot: { ...SNAPSHOT, asOf, snapshotId: 'snapshot-2' },
      };
      rerender(BTC);
      setCandles(result);
      expect(mockFetchCandles).toHaveBeenCalledTimes(2);
      expect(mockFetchCandles).toHaveBeenLastCalledWith(
        expect.objectContaining({ timeFrom: asOf / 1000 }),
      );
    });

    it('are not asked for while the chart stays open', () => {
      const live = {
        ...READY,
        snapshot: { ...SNAPSHOT, asOf: NOW - 45_000 },
      };
      const { result } = openChart(live);
      jest.setSystemTime(NOW + 5 * 60_000);
      setCandles(result);
      reportPrice(result, MARK);
      expect(mockFetchCandles).not.toHaveBeenCalled();
    });

    it('are not asked for where the candles of the chart tell them', () => {
      const { result } = openChart(LATE, [
        candle(MINUTE - 60, 61_000, 59_000),
        ...MISSED,
      ]);
      expect(rangeOf(result)).toEqual({ low: 59_900, high: 60_300 });
      expect(mockFetchCandles).not.toHaveBeenCalled();
    });

    it.each([
      ['snapshot', BTC, NOW - 45_000, 'snapshot-2'],
      ['market', ETH, LATE.snapshot?.asOf ?? 0, 'snapshot-1'],
    ])(
      'never reach another %s with a late answer',
      async (_, target, asOf, snapshotId) => {
        const answer = holdAnswer();
        const { result, rerender } = openChart();
        mockLive = {
          status: 'ready',
          coin: target.coin,
          map: makeMap(target.coin, 'revision-2'),
          snapshot: { ...SNAPSHOT, asOf, snapshotId },
        };
        rerender(target);
        reportPrice(result, MARK);
        await answer();
        reportPrice(result, MARK);
        expect(rangeOf(result)).toEqual({ low: MARK, high: MARK });
      },
    );

    it('are counted once the map is back on', async () => {
      const answer = holdAnswer();
      const { result, rerender } = openChart();
      mockShowLiquidationMap = false;
      mockLive = { status: 'idle' };
      rerender(BTC);
      await answer();

      mockShowLiquidationMap = true;
      mockLive = { ...LATE };
      rerender(BTC);
      expect(rangeOf(result)).toEqual({ low: 59_900, high: 60_300 });
    });

    it('leave the map as it is when the exchange refuses them', async () => {
      const log = jest.spyOn(defaultLogger.app.error, 'log');
      mockFetchCandles.mockRejectedValueOnce(new TypeError('refused'));
      const { result } = openChart();
      await act(async () => undefined);
      expect(log.mock.calls).toEqual([
        ['Perps liquidation map candles failed: TypeError'],
      ]);
      log.mockRestore();

      setCandles(result);
      reportPrice(result, 60_050);
      expect(rangeOf(result)).toEqual({ low: MARK, high: 60_050 });
      expect(mockFetchCandles).toHaveBeenCalledTimes(1);
    });
  });
});
