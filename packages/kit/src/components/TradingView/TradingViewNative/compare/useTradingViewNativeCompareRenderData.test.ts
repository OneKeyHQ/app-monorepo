/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import { TRADING_VIEW_NATIVE_THEME_COLORS } from '@onekeyhq/shared/types/tradingViewNative';

import { useTradingViewNativeCompareRenderData } from './useTradingViewNativeCompareRenderData';

import type { ITradingViewNativeCompareSeriesSnapshot } from './compareSeriesLoader';
import type {
  ITradingViewNativeCompareMode,
  ITradingViewNativeCompareSymbol,
} from './types';
import type { ITradingViewSettingsThemeColorMap } from '../../TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';

const HOUR = 3600;
const START = 1_700_000_000;

const themeColors = {
  [TRADING_VIEW_NATIVE_THEME_COLORS.background]: '#010101',
  [TRADING_VIEW_NATIVE_THEME_COLORS.backgroundSubdued]: '#020202',
  [TRADING_VIEW_NATIVE_THEME_COLORS.band]: '#030303',
  [TRADING_VIEW_NATIVE_THEME_COLORS.brand]: '#040404',
  [TRADING_VIEW_NATIVE_THEME_COLORS.crosshair]: '#050505',
  [TRADING_VIEW_NATIVE_THEME_COLORS.grid]: '#060606',
  [TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimary]: '#070707',
  [TRADING_VIEW_NATIVE_THEME_COLORS.indicatorPrimarySubdued]: '#071107',
  [TRADING_VIEW_NATIVE_THEME_COLORS.indicatorSecondary]: '#080808',
  [TRADING_VIEW_NATIVE_THEME_COLORS.indicatorTertiary]: '#090909',
  [TRADING_VIEW_NATIVE_THEME_COLORS.negative]: '#101010',
  [TRADING_VIEW_NATIVE_THEME_COLORS.negativeSubdued]: '#111111',
  [TRADING_VIEW_NATIVE_THEME_COLORS.positive]: '#121212',
  [TRADING_VIEW_NATIVE_THEME_COLORS.positiveSubdued]: '#131313',
  [TRADING_VIEW_NATIVE_THEME_COLORS.quaternary]: '#141414',
  [TRADING_VIEW_NATIVE_THEME_COLORS.quinary]: '#151515',
  [TRADING_VIEW_NATIVE_THEME_COLORS.referenceLine]: '#161616',
  [TRADING_VIEW_NATIVE_THEME_COLORS.warning]: '#171717',
} satisfies ITradingViewSettingsThemeColorMap;

function candles(closes: number[]): IMarketTokenKLineDataPoint[] {
  return closes.map((c, index) => ({
    c,
    h: c,
    l: c,
    o: c,
    t: START + index * HOUR,
    v: 1,
  }));
}

// `priceDecimalPlaces` as the Perps chart gives them: 6 - szDecimals for a
// perp, 8 - szDecimals for a spot pair.
function compareSymbol(
  coin: string,
  priceDecimalPlaces: number,
  mode: ITradingViewNativeCompareMode = 'pane',
): ITradingViewNativeCompareSymbol {
  return {
    color: '#3179F5',
    key: `hyperliquid:mainnet:${coin}`,
    mode,
    priceDecimalPlaces,
    source: { kind: 'hyperliquid', coin, environment: 'mainnet' },
    symbol: coin,
  };
}

function snapshot(closes: number[]): ITradingViewNativeCompareSeriesSnapshot {
  return { points: candles(closes), status: 'ready', unloadedRanges: [] };
}

const mainPoints = candles([100, 101, 102]);

function render(
  symbols: ITradingViewNativeCompareSymbol[],
  closesByCoin: Record<string, number[]>,
) {
  const toSeriesData = (closes: Record<string, number[]>) =>
    new Map(
      Object.entries(closes).map(([coin, list]) => [
        `hyperliquid:mainnet:${coin}`,
        snapshot(list),
      ]),
    );
  return renderHook(
    ({ closes }: { closes: Record<string, number[]> }) =>
      useTradingViewNativeCompareRenderData({
        candleIntervalSeconds: HOUR,
        chartHeight: 600,
        mainPoints,
        seriesData: toSeriesData(closes),
        symbols,
        themeColors,
      }),
    { initialProps: { closes: closesByCoin } },
  );
}

describe('useTradingViewNativeCompareRenderData', () => {
  it('gives a pane the decimals its symbol has on a chart of its own', () => {
    const { result } = render(
      [
        compareSymbol('@107', 6),
        compareSymbol('@142', 3),
        compareSymbol('@367', 6),
        compareSymbol('ETH', 2),
        compareSymbol('kPEPE', 6),
        compareSymbol('xyz:NVDA', 3),
      ],
      {
        '@107': [60.5, 61.2, 60.972],
        '@142': [47_000, 47_300, 47_395],
        '@367': [0.000_57, 0.000_572, 0.000_568],
        ETH: [1450.2, 1460, 1483.1],
        kPEPE: [0.0036, 0.003_659, 0.003_64],
        'xyz:NVDA': [128.16, 128.9, 128.55],
      },
    );
    expect(
      result.current.panes.map((pane) => [
        pane.compareKey,
        // The legend's decimals, then the axis's.
        pane.priceDecimalPlaces,
        pane.format.precision,
      ]),
    ).toEqual([
      // Spot pairs and prices below 1 keep every decimal on the axis.
      ['hyperliquid:mainnet:@107', 6, 6],
      ['hyperliquid:mainnet:@142', 3, 3],
      ['hyperliquid:mainnet:@367', 6, 6],
      // A perp priced at 1 or more shows five significant figures at most.
      ['hyperliquid:mainnet:ETH', 2, 1],
      ['hyperliquid:mainnet:kPEPE', 6, 6],
      ['hyperliquid:mainnet:xyz:NVDA', 3, 2],
    ]);
  });

  it('gives a price scale of its own the same decimals', () => {
    const { result } = render(
      [
        compareSymbol('ETH', 2, 'priceScale'),
        compareSymbol('@107', 6, 'percent'),
      ],
      { ETH: [1450.2, 1483.1], '@107': [60.5, 60.972] },
    );
    expect(
      result.current.series.map((series) => [
        series.key,
        series.priceDecimalPlaces,
        series.priceAxisDecimalPlaces,
      ]),
    ).toEqual([
      ['hyperliquid:mainnet:ETH', 2, 1],
      ['hyperliquid:mainnet:@107', 6, 6],
    ]);
  });

  it('follows the latest close as the price changes magnitude', () => {
    const symbols = [compareSymbol('HYPE', 4)];
    const { rerender, result } = render(symbols, { HYPE: [9.91, 9.9876] });
    expect(result.current.panes[0]?.format.precision).toBe(4);

    rerender({ closes: { HYPE: [9.91, 9.9876, 10.012] } });
    expect(result.current.panes[0]?.format.precision).toBe(3);
    // The legend keeps the instrument's decimals, as the price row does.
    expect(result.current.panes[0]?.priceDecimalPlaces).toBe(4);

    // The same after an interval switch brought other candles.
    rerender({ closes: { HYPE: [8.4, 101.25] } });
    expect(result.current.panes[0]?.format.precision).toBe(2);
  });

  it('keeps the symbol decimals until its candles arrive', () => {
    const { result } = render([compareSymbol('ETH', 2)], {});
    expect(result.current.panes[0]?.format).toEqual({
      precision: 2,
      type: 'price',
    });
  });
});
