/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import type {
  ITradingViewNativeChartComponentNode,
  ITradingViewNativeLiquidationMapComponent,
  ITradingViewNativeReferenceLineComponent,
} from '@onekeyhq/kit/src/components/TradingView/TradingViewNative';
import type { IPerpsLiquidationMapSettings } from '@onekeyhq/kit-bg/src/states/jotai/atoms';

import { usePerpsNativeChartLiquidationMap } from './usePerpsNativeChartLiquidationMap';

import type { IPerpsChartInstrument } from './usePerpsChartInstrument';

let mockDevModeEnabled = true;
let mockShowLiquidationMap: boolean | undefined;
let mockSettings: IPerpsLiquidationMapSettings | undefined;

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: mockDevModeEnabled }],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [
    {
      liquidationMapSettings: mockSettings,
      showLiquidationMap: mockShowLiquidationMap,
    },
  ],
}));

jest.mock('@onekeyhq/components', () => ({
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
      '$orange9': '#ff8800',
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
  mockShowLiquidationMap = true;
  mockSettings = undefined;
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
    const { groups } = result.current.card;

    reportPrice(result, 57_000);
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(result.current.card.groups).toBe(groups);

    act(() => {
      jest.advanceTimersByTime(SNAPSHOT_INTERVAL_MS);
    });
    expectMapAround(result, 57_000);
  });

  it('counts down to the next snapshot', () => {
    const { result } = renderMap(BTC);
    expect(result.current.card.snapshotLabel).toBe(
      'Updates every 12 min · next in ~10 min',
    );

    act(() => {
      jest.advanceTimersByTime(3 * 60_000);
    });
    expect(result.current.card.snapshotLabel).toBe(
      'Updates every 12 min · next in ~7 min',
    );
  });

  it('hands the hovered range to the card', () => {
    const { result } = renderMap(BTC);
    const setHover = jest.fn();
    result.current.card.ref.current = { setHover };

    result.current.onLiquidationMapHover(null);

    expect(setHover).toHaveBeenCalledWith(null);
  });

  it('draws the standard preset until set up otherwise', () => {
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);

    expect(findMap(result.current.chartComponents)?.props).toMatchObject({
      backgroundColor: '#ffffff',
      cumulative: { longLabel: 'Longs', shortLabel: 'Shorts', style: 'line' },
      groupIndex: undefined,
      guideColor: '#111111',
      layout: 'dock',
      longColor: '#ff0000',
      maxWidthRatio: 0.28,
      shortColor: '#00ff00',
      showChanges: false,
      side: 'right',
      whatIf: undefined,
    });
    expect(result.current.card.isEnabled).toBe(true);
  });

  it('follows its settings', () => {
    mockSettings = {
      changes: true,
      cumulative: false,
      grouping: 10,
      layout: 'rail',
      palette: 'colorBlind',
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
      // Orange longs and blue shorts.
      longColor: '#ff8800',
      maxWidthRatio: 0.4,
      shortColor: '#0000ff',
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

    expect(
      findMap(result.current.chartComponents)?.props.tradedPriceRange,
    ).toEqual({ high: 60_300, low: 59_400 });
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

  it('shows no what-if line while it is off', () => {
    const { result } = renderMap(BTC);
    reportPrice(result, 60_000);

    expect(findWhatIfLine(result.current.chartComponents)).toBeUndefined();
    expect(result.current.whatIfLineId).toBeUndefined();
  });
});
