/** @jest-environment jsdom */
import { colorTokens } from '@tamagui/themes';
import { act, renderHook } from '@testing-library/react';

import type {
  ITradingViewNativeChartComponentNode,
  ITradingViewNativeLiquidationMapComponent,
  ITradingViewNativeReferenceLineComponent,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { getPerpLiquidationMapBucketGroups } from '../utils/perpLiquidationMap';

import { usePerpsNativeChartLiquidationMap } from './usePerpsNativeChartLiquidationMap';

import type { IPerpLiquidationMapLiveData } from './usePerpLiquidationMapLiveData';
import type { IPerpsChartInstrument } from './usePerpsChartInstrument';
import type { IHydromancerLiquidationMap } from '../utils/perpLiquidationMap';

let mockThemeName: 'light' | 'dark' = 'light';
let mockDevModeEnabled = true;
let mockIsMapDevSettingOn: boolean | undefined = true;
let mockShowLiquidationMap: boolean | undefined;
let mockSettings: IPerpsLiquidationMapSettings | undefined;
let mockEndpoint = 'https://utility.onekey-test.test';
let mockLive: IPerpLiquidationMapLiveData = { status: 'idle' };
const mockLiveParams = jest.fn();

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  getDevSettingsPerpsLiquidationMapEnabled: (devSettings: {
    enabled: boolean;
    settings?: { enablePerpsLiquidationMap?: boolean };
  }) =>
    devSettings.enabled &&
    devSettings.settings?.enablePerpsLiquidationMap === true,
  useDevSettingsPersistAtom: () => [
    {
      enabled: mockDevModeEnabled,
      settings: { enablePerpsLiquidationMap: mockIsMapDevSettingOn },
    },
  ],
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

jest.mock('@onekeyhq/components', () => ({
  useThemeName: () => mockThemeName,
  useTheme: () => ({
    text: { val: '#111111' },
    textSubdued: { val: '#777777' },
  }),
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

const AWAY_AND_BACK = [
  {
    away: 'its developer setting went off',
    leave: () => {
      mockIsMapDevSettingOn = false;
      return BTC;
    },
    back: () => {
      mockIsMapDevSettingOn = true;
      return BTC;
    },
  },
  {
    away: 'the chart showed a spot market',
    leave: () => SPOT,
    back: () => BTC,
  },
];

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

function reportPrice(result: IRenderedMap, price: number) {
  act(() => {
    result.current.onPriceUpdate?.({
      price,
      receivedAt: Date.now(),
      source: 'realtime',
      timestamp: Date.now(),
    });
  });
}

beforeEach(() => {
  mockThemeName = 'light';
  mockDevModeEnabled = true;
  mockIsMapDevSettingOn = true;
  mockShowLiquidationMap = true;
  mockSettings = undefined;
  mockEndpoint = 'https://utility.onekey-test.test';
  mockLive = { status: 'idle' };
  mockLiveParams.mockClear();
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('usePerpsNativeChartLiquidationMap', () => {
  it('draws nothing outside dev mode, even when switched on', () => {
    mockDevModeEnabled = false;
    mockLive = READY;
    const { result } = renderMap(BTC);

    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: false }),
    );
    expect(result.current.onPriceUpdate).toBeUndefined();
    expect(result.current.chartComponents).toEqual([]);
    expect(result.current.card.groups).toEqual([]);
  });

  it('draws nothing in dev mode until its developer setting is on', () => {
    mockIsMapDevSettingOn = undefined;
    mockSettings = { whatIf: true };
    mockLive = READY;
    const { result } = renderMap(BTC);

    expect(mockLiveParams).toHaveBeenLastCalledWith(
      expect.objectContaining({ isEnabled: false }),
    );
    expect(result.current.onPriceUpdate).toBeUndefined();
    expect(result.current.chartComponents).toEqual([]);
    expect(result.current.card.groups).toEqual([]);
    expect(result.current.card.snapshot).toBeUndefined();
    expect(result.current.whatIfLineId).toBeUndefined();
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
    mockSettings = { layout: 'rail', side: 'left', whatIf: true };
    mockLive = { status: 'loading', coin: 'BTC' };
    const { result, rerender } = renderMap(BTC);
    expect(result.current.chartComponents).toEqual([]);

    mockLive = live;
    rerender(BTC);
    expect(result.current.chartComponents).toHaveLength(1);
    expect(findMap(result.current.chartComponents)?.props).toMatchObject({
      emptyNote: { color: '#777777', text: 'No liquidation data available' },
      groups: [],
      layout: 'rail',
      side: 'left',
    });

    // Another market waits for an answer of its own.
    rerender(ETH);
    expect(result.current.chartComponents).toEqual([]);
    rerender(SPOT);
    expect(result.current.chartComponents).toEqual([]);
    mockShowLiquidationMap = false;
    rerender(BTC);
    expect(result.current.chartComponents).toEqual([]);

    mockShowLiquidationMap = true;
    mockLive = READY;
    rerender(BTC);
    const drawn = findMap(result.current.chartComponents)?.props;
    expect(drawn?.groups).toEqual(getPerpLiquidationMapBucketGroups(MAP));
    expect(drawn?.emptyNote).toBeUndefined();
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

  it('fades what the price went through since the snapshot and keeps range across offer toggles', () => {
    mockLive = READY;
    const { result, rerender } = renderMap(BTC);
    reportPrice(result, MARK);
    reportPrice(result, MARK * 0.99);

    expect(
      findMap(result.current.chartComponents)?.props.tradedPriceRange,
    ).toEqual({ low: MARK * 0.99, high: MARK });

    mockIsMapDevSettingOn = false;
    mockLive = { status: 'idle' };
    rerender(BTC);
    mockIsMapDevSettingOn = true;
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

  it.each(AWAY_AND_BACK)(
    'counts a price that came while its snapshot reloaded after $away',
    ({ leave, back }) => {
      mockLive = READY;
      const { result, rerender } = renderMap(BTC);
      reportPrice(result, MARK);
      reportPrice(result, MARK * 0.99);

      mockLive = { status: 'idle' };
      rerender(leave());
      mockLive = { status: 'loading', coin: 'BTC' };
      rerender(back());
      reportPrice(result, MARK * 1.01);
      mockLive = { ...READY };
      rerender(BTC);
      reportPrice(result, MARK);

      expect(
        findMap(result.current.chartComponents)?.props.tradedPriceRange,
      ).toEqual({ low: MARK * 0.99, high: MARK * 1.01 });
    },
  );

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

  it('starts the what-if label past a rail on the left', () => {
    mockLive = READY;
    const getInset = (settings: typeof mockSettings) => {
      mockSettings = { ...settings, whatIf: true };
      const { result } = renderMap(BTC);
      reportPrice(result, 60_000);
      return findWhatIfLine(result.current.chartComponents)?.props.label?.inset;
    };
    expect(getInset({ layout: 'rail', side: 'left' })).toBe(64);
    expect(getInset({ layout: 'rail', side: 'right' })).toBeUndefined();
    expect(getInset({ layout: 'dock', side: 'left' })).toBeUndefined();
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
});
