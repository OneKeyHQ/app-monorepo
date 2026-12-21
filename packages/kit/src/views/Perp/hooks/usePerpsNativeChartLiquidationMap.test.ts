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
// The developer setting that offers the map.
let mockIsMapDevSettingOn: boolean | undefined = true;
let mockShowLiquidationMap: boolean | undefined;
let mockSettings: IPerpsLiquidationMapSettings | undefined;
let mockPublishableKey: string | undefined;
let mockIsLiveDataSupported = true;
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
      liquidationMapPublishableKey: mockPublishableKey,
      liquidationMapSettings: mockSettings,
      showLiquidationMap: mockShowLiquidationMap,
    },
  ],
}));

jest.mock('./usePerpLiquidationMapLiveData', () => ({
  usePerpLiquidationMapLiveData: (params: unknown) => {
    mockLiveParams(params);
    return mockLive;
  },
}));

jest.mock('../utils/perpLiquidationMapClient', () => ({
  getPerpLiquidationMapLiveKey: (key: string | undefined) =>
    mockIsLiveDataSupported ? key : undefined,
}));

jest.mock('@onekeyhq/components', () => ({
  useThemeName: () => mockThemeName,
  useTheme: () => ({ text: { val: '#111111' } }),
}));

// Labels read their copy from the English catalog.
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
// Two minutes into a snapshot.
const NOW = Date.UTC(2026, 11, 1, 6, 50);
// The ways the map stops being offered and is offered again.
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

// Longs end right below the price the map was taken at, shorts start right
// above it.
function expectMapAround(result: IRenderedMap, price: number) {
  expect(result.current.chartComponents).toHaveLength(1);
  const buckets =
    findMap(result.current.chartComponents)?.props.groups[0]?.buckets ?? [];
  const highestLong = Math.max(
    ...buckets.flatMap((bucket) =>
      bucket.side === 'long' ? [bucket.priceHigh] : [],
    ),
  );
  const lowestShort = Math.min(
    ...buckets.flatMap((bucket) =>
      bucket.side === 'short' ? [bucket.priceLow] : [],
    ),
  );
  expect(highestLong).toBeLessThanOrEqual(price);
  expect(highestLong).toBeGreaterThan(price * 0.99);
  expect(lowestShort).toBeGreaterThanOrEqual(price);
  expect(lowestShort).toBeLessThan(price * 1.01);
}

beforeEach(() => {
  mockDevModeEnabled = true;
  mockIsMapDevSettingOn = true;
  mockShowLiquidationMap = true;
  mockSettings = undefined;
  mockPublishableKey = undefined;
  mockIsLiveDataSupported = true;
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
    const { result } = renderMap(BTC);

    expect(result.current.onPriceUpdate).toBeUndefined();
    expect(result.current.chartComponents).toEqual([]);
    expect(result.current.card.groups).toEqual([]);
  });

  it('draws nothing in dev mode until its developer setting is on', () => {
    // Switched on in the chart settings, with its what-if line.
    mockIsMapDevSettingOn = undefined;
    mockSettings = { whatIf: true };
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);
    act(() => {
      jest.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
    });

    expect(result.current.onPriceUpdate).toBeUndefined();
    expect(result.current.chartComponents).toEqual([]);
    expect(result.current.card.groups).toEqual([]);
    expect(result.current.card.snapshot).toBeUndefined();
    expect(result.current.whatIfLineId).toBeUndefined();
  });

  it('shows the map the chart settings switched on once its developer setting is turned on', () => {
    mockIsMapDevSettingOn = false;
    const { result, rerender } = renderMap(BTC);
    expect(result.current.chartComponents).toEqual([]);

    mockIsMapDevSettingOn = true;
    rerender(BTC);
    reportPrice(result, 60_000);

    expectMapAround(result, 60_000);
  });

  it('draws nothing in the spot market', () => {
    const { result } = renderMap(SPOT);

    expect(result.current.onPriceUpdate).toBeUndefined();
    expect(result.current.chartComponents).toEqual([]);
  });

  it('is off until switched on', () => {
    mockShowLiquidationMap = undefined;
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);

    expect(result.current.chartComponents).toEqual([]);
  });

  it('shows at once when switched on, without waiting for a new price', () => {
    mockShowLiquidationMap = false;
    const { result, rerender } = renderMap(BTC);
    reportPrice(result, 59_000);
    reportPrice(result, 60_000);

    mockShowLiquidationMap = true;
    rerender(BTC);

    expectMapAround(result, 60_000);
  });

  it('shows with the first price when switched on before there was one', () => {
    const { result } = renderMap();
    expect(result.current.chartComponents).toEqual([]);

    for (const price of [NaN, 0, -1]) reportPrice(result, price);
    expect(result.current.chartComponents).toEqual([]);

    reportPrice(result, 60_000);
    expectMapAround(result, 60_000);
  });

  it('follows the coin of the chart', () => {
    const { result, rerender } = renderMap(BTC);
    reportPrice(result, 60_000);

    // Never the map of one coin on the chart of another.
    rerender(ETH);
    expect(result.current.chartComponents).toEqual([]);

    reportPrice(result, 1700);
    expectMapAround(result, 1700);
    expect(findMap(result.current.chartComponents)?.id).toBe(
      'perp-liquidation-map-ETH',
    );
  });

  it('keeps a snapshot on its price until the next one is due', () => {
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);
    const { groups, snapshot } = result.current.card;
    expect(snapshot?.nextAtEstimate).toBeGreaterThan(Date.now());

    reportPrice(result, 57_000);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(result.current.card.groups).toBe(groups);

    act(() => {
      jest.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
    });
    expect(result.current.card.snapshot?.snapshotId).not.toBe(
      snapshot?.snapshotId,
    );
    expectMapAround(result, 57_000);
  });

  // No price reaches the map while it is not offered, and the chart does not
  // repeat its price when it is offered again.
  it.each(AWAY_AND_BACK)(
    'starts over with the next price when offered again after $away',
    ({ leave, back }) => {
      const { result, rerender } = renderMap(BTC);
      const tradedPriceRange = () =>
        findMap(result.current.chartComponents)?.props.tradedPriceRange;
      reportPrice(result, 60_000);
      reportPrice(result, 59_400);
      expect(tradedPriceRange()).toEqual({ high: 60_000, low: 59_400 });

      // Back within the snapshot: measured from the next price only.
      rerender(leave());
      expect(result.current.onPriceUpdate).toBeUndefined();
      rerender(back());
      expect(result.current.chartComponents).toEqual([]);
      reportPrice(result, 63_000);
      expectMapAround(result, 63_000);
      reportPrice(result, 63_100);
      expect(tradedPriceRange()).toEqual({ high: 63_100, low: 63_000 });

      // Back after the next snapshot was due.
      rerender(leave());
      act(() => {
        jest.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
      });
      rerender(back());
      expect(result.current.chartComponents).toEqual([]);
      reportPrice(result, 66_000);
      expectMapAround(result, 66_000);
    },
  );

  it('hands the hovered range to the card', () => {
    const { result } = renderMap(BTC);
    const setHover = jest.fn();
    result.current.card.ref.current = { setHover };

    result.current.onLiquidationMapHover(null);

    expect(setHover).toHaveBeenCalledWith(null);
  });

  it('draws the cumulative area by default when enabled', () => {
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);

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
  });

  it('respects a saved cumulative line style', () => {
    mockSettings = { cumulativeStyle: 'line' };
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);
    expect(
      findMap(result.current.chartComponents)?.props.cumulative?.style,
    ).toBe('line');
  });

  it('uses the order book depth colors when the area chart changes theme', () => {
    const { result, rerender } = renderMap(BTC);
    reportPrice(result, 60_000);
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
  });

  it('follows its settings', () => {
    mockSettings = {
      changes: true,
      cumulative: false,
      grouping: 10,
      layout: 'rail',
      side: 'left',
      tooltip: false,
      widthPercent: 40,
    };
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);

    const map = findMap(result.current.chartComponents);
    expect(map?.props).toMatchObject({
      cumulative: undefined,
      layout: 'rail',
      longColor: '#ff0000',
      maxWidthRatio: 0.4,
      shortColor: '#00ff00',
      showChanges: true,
      side: 'left',
    });
    // 10 grid steps per bar is the fourth grouping: 1, 2, 5, 10.
    expect(map?.props.groupIndex).toBe(3);
    expect(map?.props.groups[3]).toMatchObject({ groupSize: 10 });
    // Compared with the snapshot before.
    expect(
      map?.props.groups[0]?.buckets.every(
        (bucket) => bucket.previousNotionalUsd !== undefined,
      ),
    ).toBe(true);
    expect(result.current.card.isEnabled).toBe(false);
  });

  it('fades what the price went through since the snapshot', () => {
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);
    expect(
      findMap(result.current.chartComponents)?.props.tradedPriceRange,
    ).toBeUndefined();

    reportPrice(result, 59_400);
    reportPrice(result, 60_300);
    reportPrice(result, 60_100);

    const tradedPriceRange = findMap(result.current.chartComponents)?.props
      .tradedPriceRange;
    expect(tradedPriceRange).toEqual({ high: 60_300, low: 59_400 });
    // The card counts with the same range.
    expect(result.current.card.tradedPriceRange).toBe(tradedPriceRange);
  });

  it('leaves what the price went through out of the what-if total', () => {
    mockSettings = { whatIf: true };
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);
    const title = () =>
      findWhatIfLine(result.current.chartComponents)?.props.title ?? '';
    expect(title()).toMatch(/^60,600 \(\+1\.0%\) → \$[\d.]+[KM]? shorts/);
    expect(title()).not.toContain('→ $0 ');

    // Up through the line's price and back: those shorts are gone.
    reportPrice(result, 61_000);
    reportPrice(result, 60_000);

    expect(title()).toBe('60,600 (+1.0%) → $0 shorts liquidated · 0 positions');
  });

  it('puts a what-if line 1% above the price that the trader can drag', async () => {
    mockSettings = { whatIf: true };
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);

    const line = findWhatIfLine(result.current.chartComponents);
    expect(line?.id).toBe(result.current.whatIfLineId);
    expect(line?.props).toMatchObject({
      anchor: { price: 60_600, type: 'price' },
      color: '#0000ff',
      draggable: true,
      interactive: true,
      style: 'dashed',
    });
    expect(line?.props.title).toMatch(
      /^60,600 \(\+1\.0%\) → \$[\d.]+[KM]? shorts liquidated · \d+ positions?$/,
    );
    expect(findMap(result.current.chartComponents)?.props.whatIf).toEqual({
      color: '#0000ff',
      price: 60_600,
    });

    await act(async () => {
      await result.current.onWhatIfLineAction({
        id: line?.id ?? '',
        originalPrice: 60_600,
        price: 59_400,
        type: 'priceChange',
      });
    });

    const moved = findWhatIfLine(result.current.chartComponents);
    expect(moved?.props.anchor.price).toBe(59_400);
    expect(moved?.props.title).toMatch(
      /^59,400 \(-1\.0%\) → .* longs liquidated/,
    );
  });

  it('starts the what-if label past a rail on the left', () => {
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

  it('measures the what-if line from the latest price whenever it is turned on', () => {
    mockSettings = { whatIf: false };
    const { result, rerender } = renderMap(BTC);
    const title = () =>
      findWhatIfLine(result.current.chartComponents)?.props.title ?? '';
    // The snapshot is taken at 60,000; the price rises 2% with the line off.
    reportPrice(result, 60_000);
    reportPrice(result, 61_200);

    mockSettings = { whatIf: true };
    rerender(BTC);
    // 1% above the snapshot's price is under the latest one.
    expect(title()).toMatch(/^60,600 \(-1\.0%\) → .* longs liquidated/);

    // Off, down to 59,400, and on again.
    mockSettings = { whatIf: false };
    rerender(BTC);
    reportPrice(result, 59_400);
    mockSettings = { whatIf: true };
    rerender(BTC);
    expect(title()).toMatch(/^60,600 \(\+2\.0%\) → .* shorts liquidated/);
  });

  it('shows no what-if line while it is off', () => {
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);

    expect(findWhatIfLine(result.current.chartComponents)).toBeUndefined();
    expect(result.current.whatIfLineId).toBeUndefined();
  });

  describe('with a publishable key', () => {
    // A fixture in the form of the provider's key; it is not a key.
    const KEY = 'pk_TEST_FIXTURE';
    const MARK = 60_000;
    // Grid levels right below and above the mark: 1.0005 ** 22_011 is 59,989.
    const side = (levels: number[], notional: string[]) => ({
      k: levels,
      t0: notional,
      count: levels.map(() => 3),
      iso: levels.map(() => '0'),
      max: notional,
    });
    const makeMap = (
      revision: string,
      longNotional: string[],
    ): IHydromancerLiquidationMap => ({
      market: 'BTC',
      revision,
      grid: { levelWidth: '0.0005', groupSizes: [1] },
      szDecimals: 5,
      collateral: 'USDC',
      markAtSnapshot: String(MARK),
      tiers: ['0'],
      groups: {
        '1': {
          long: side([22_009, 22_010], longNotional),
          short: side([22_013, 22_014], ['3000', '4000']),
        },
      },
    });
    const MAP = makeMap('revision-1', ['1000', '2000']);
    const PREVIOUS_MAP = makeMap('revision-0', ['500', '2000']);
    const SNAPSHOT = {
      snapshotId: 'snapshot-1',
      // Two minutes into a snapshot, as NOW is.
      asOf: NOW - 2 * 60_000,
      nextAtEstimate: NOW - 2 * 60_000 + SNAPSHOT_INTERVAL_MS,
    };
    const READY: IPerpLiquidationMapLiveData = {
      status: 'ready',
      coin: 'BTC',
      snapshot: SNAPSHOT,
      map: MAP,
    };

    beforeEach(() => {
      mockPublishableKey = KEY;
    });

    it("draws the provider's map, without waiting for a price", () => {
      mockLive = READY;
      const { result } = renderMap(BTC);

      expect(mockLiveParams).toHaveBeenLastCalledWith({
        coin: 'BTC',
        isEnabled: true,
        publishableKey: KEY,
        withPrevious: false,
      });
      expect(findMap(result.current.chartComponents)?.props.groups).toEqual(
        getPerpLiquidationMapBucketGroups(MAP),
      );
      expect(result.current.card.snapshot).toEqual(SNAPSHOT);
      expect(result.current.card.groups).toEqual(
        getPerpLiquidationMapBucketGroups(MAP),
      );
    });

    it.each([
      ['loading', { status: 'loading', coin: 'BTC' }],
      ['refused', { status: 'error', errorReason: 'unknownKey', coin: 'BTC' }],
      ['no map', { status: 'noMarket', coin: 'BTC', snapshot: SNAPSHOT }],
      ['another coin', { ...READY, coin: 'ETH' }],
    ] as const)('never draws sample data in its place: %s', (_, live) => {
      mockLive = live;
      const { result } = renderMap(BTC);
      // A price is what brings the sample map up.
      reportPrice(result, MARK);

      expect(result.current.chartComponents).toEqual([]);
      expect(result.current.card.groups).toEqual([]);
      expect(result.current.card.snapshot).toBeUndefined();
    });

    it('asks for the snapshot before only for change marks', () => {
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

    it('fades what the price went through since the snapshot was taken', () => {
      mockLive = READY;
      const { result } = renderMap(BTC);
      reportPrice(result, MARK * 1.002);

      expect(
        findMap(result.current.chartComponents)?.props.tradedPriceRange,
      ).toEqual({ low: MARK, high: MARK * 1.002 });
    });

    it('counts where the price was when the snapshot arrived', () => {
      mockLive = { status: 'loading', coin: 'BTC' };
      const { result, rerender } = renderMap(BTC);
      reportPrice(result, MARK * 1.003);
      mockLive = READY;
      rerender(BTC);
      // Back at the mark of the snapshot with the next price.
      reportPrice(result, MARK);

      expect(
        findMap(result.current.chartComponents)?.props.tradedPriceRange,
      ).toEqual({ low: MARK, high: MARK * 1.003 });
    });

    it('keeps what the price went through when offered again within the snapshot', () => {
      mockLive = READY;
      const { result, rerender } = renderMap(BTC);
      reportPrice(result, MARK);
      reportPrice(result, MARK * 0.99);

      mockIsMapDevSettingOn = false;
      mockLive = { status: 'idle' };
      rerender(BTC);
      // The provider's snapshot again.
      mockIsMapDevSettingOn = true;
      mockLive = { ...READY };
      rerender(BTC);
      reportPrice(result, MARK * 1.002);

      expect(
        findMap(result.current.chartComponents)?.props.tradedPriceRange,
      ).toEqual({ low: MARK * 0.99, high: MARK * 1.002 });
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
        // The same snapshot, with the price back right after it arrived.
        mockLive = { ...READY };
        rerender(BTC);
        reportPrice(result, MARK);

        expect(
          findMap(result.current.chartComponents)?.props.tradedPriceRange,
        ).toEqual({ low: MARK * 0.99, high: MARK * 1.01 });
      },
    );

    it('starts the what-if line 1% above the price of the snapshot', () => {
      mockSettings = { whatIf: true };
      mockLive = READY;
      const { result } = renderMap(BTC);

      expect(
        findMap(result.current.chartComponents)?.props.whatIf?.price,
      ).toBeCloseTo(MARK * 1.01, 6);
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

    it('stays off the provider until its developer setting is on', () => {
      mockIsMapDevSettingOn = undefined;
      mockLive = READY;
      const { result } = renderMap(BTC);

      expect(mockLiveParams).toHaveBeenLastCalledWith(
        expect.objectContaining({ isEnabled: false }),
      );
      expect(result.current.chartComponents).toEqual([]);
      expect(result.current.card.groups).toEqual([]);
    });

    it('stays off the provider while the map is off', () => {
      mockShowLiquidationMap = false;
      mockLive = READY;
      const { result } = renderMap(BTC);

      expect(mockLiveParams).toHaveBeenLastCalledWith(
        expect.objectContaining({ isEnabled: false }),
      );
      expect(result.current.chartComponents).toEqual([]);
    });

    it('draws sample data where live data is not supported', () => {
      mockIsLiveDataSupported = false;
      mockLive = READY;
      const { result } = renderMap(BTC);
      expect(mockLiveParams).toHaveBeenLastCalledWith(
        expect.objectContaining({
          isEnabled: false,
          publishableKey: undefined,
        }),
      );

      reportPrice(result, 50_000);
      expectMapAround(result, 50_000);
    });
  });
});
