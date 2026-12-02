/** @jest-environment jsdom */
import { act, renderHook } from '@testing-library/react';

import { usePerpsNativeChartLiquidationMap } from './usePerpsNativeChartLiquidationMap';

import type { IPerpsChartInstrument } from './usePerpsChartInstrument';

let mockDevModeEnabled = true;
let mockShowLiquidationMap: boolean | undefined;

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/devSettings', () => ({
  useDevSettingsPersistAtom: () => [{ enabled: mockDevModeEnabled }],
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePerpsCustomSettingsAtom: () => [
    { showLiquidationMap: mockShowLiquidationMap },
  ],
}));

jest.mock(
  '@onekeyhq/kit/src/components/TradingView/TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors',
  () => {
    const mockThemeColors = {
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

function renderMap(target?: IPerpsChartInstrument) {
  return renderHook(
    (instrument: IPerpsChartInstrument | undefined) =>
      usePerpsNativeChartLiquidationMap(instrument),
    { initialProps: target },
  );
}

type IRenderedMap = ReturnType<typeof renderMap>['result'];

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
    result.current.chartComponents[0]?.props.groups[0]?.buckets ?? [];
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
    expect(result.current.chartComponents[0]?.id).toBe(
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
      'Snapshot every 12 min · next ~10 min',
    );

    act(() => {
      jest.advanceTimersByTime(3 * 60_000);
    });
    expect(result.current.card.snapshotLabel).toBe(
      'Snapshot every 12 min · next ~7 min',
    );
  });

  it('hands the hovered range to the card', () => {
    const { result } = renderMap(BTC);
    const setHover = jest.fn();
    result.current.card.ref.current = { setHover };

    result.current.onLiquidationMapHover(null);

    expect(setHover).toHaveBeenCalledWith(null);
  });
});
