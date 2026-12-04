import { useMemo } from 'react';

import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import { resolveTradingViewSettingsThemeColor } from '../../TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';
import { alignTradingViewNativeCompareCloses } from '../utils/chartCompare';
import { TRADING_VIEW_NATIVE_COMPARE_PANE_INDICATOR } from '../utils/subIndicatorRender/types';

import type { ITradingViewNativeCompareSeriesSnapshot } from './compareSeriesLoader';
import type {
  ITradingViewNativeCompareSymbol,
  ITradingViewNativeCompareSymbolProvider,
} from './types';
import type { ITradingViewSettingsThemeColorMap } from '../../TradingViewChartControls/chartSettings/TradingViewSettingsThemeColors';
import type { ITradingViewNativeCompareRenderSeries } from '../utils/chartCompare';
import type { ITradingViewNativeSubIndicatorRenderPane } from '../utils/subIndicatorRender';

const COMPARE_PANE_LINE_WIDTH = 2;

// Closes on the main bars per compared candles and main bars; both arrays are
// replaced, never changed, when their data moves.
const alignedValuesCache = new WeakMap<
  readonly IMarketTokenKLineDataPoint[],
  WeakMap<readonly IMarketTokenKLineDataPoint[], (number | null)[]>
>();

function getAlignedValues({
  candleIntervalSeconds,
  comparePoints,
  mainPoints,
}: {
  candleIntervalSeconds: number;
  comparePoints: readonly IMarketTokenKLineDataPoint[];
  mainPoints: readonly IMarketTokenKLineDataPoint[];
}) {
  let byMainPoints = alignedValuesCache.get(comparePoints);
  if (!byMainPoints) {
    byMainPoints = new WeakMap();
    alignedValuesCache.set(comparePoints, byMainPoints);
  }
  let values = byMainPoints.get(mainPoints);
  if (!values) {
    values = alignTradingViewNativeCompareCloses({
      candleIntervalSeconds,
      comparePoints,
      mainPoints,
    });
    byMainPoints.set(mainPoints, values);
  }
  return values;
}

/** A pane of its own for a symbol compared in a new pane, as an indicator's. */
export function buildTradingViewNativeComparePane({
  color,
  legendLabels,
  preferredHeight,
  symbol,
  title,
  values,
}: {
  color: string;
  legendLabels?: readonly string[];
  preferredHeight?: number;
  symbol: ITradingViewNativeCompareSymbol;
  title: string;
  values: (number | null)[];
}): ITradingViewNativeSubIndicatorRenderPane {
  return {
    ...(preferredHeight ? { preferredHeight } : {}),
    bands: [],
    compareKey: symbol.key,
    legendLabels,
    fills: [],
    format: {
      type: 'price',
      ...(symbol.priceDecimalPlaces === undefined
        ? {}
        : { precision: symbol.priceDecimalPlaces }),
    },
    indicator: TRADING_VIEW_NATIVE_COMPARE_PANE_INDICATOR,
    inputValues: {},
    instanceId: `compare:${symbol.key}`,
    isVisible: true,
    key: `compare:${symbol.key}`,
    scale: {
      includeValues: [],
      kind: 'auto',
      padding: { bottomRatio: 0.1, topRatio: 0.1 },
    },
    series: [
      {
        id: 'close',
        key: 'close',
        style: {
          baseline: 0,
          color,
          joinPoints: true,
          lineStyle: 'solid',
          lineWidth: COMPARE_PANE_LINE_WIDTH,
          transparency: 0,
          type: 'line',
          visible: !symbol.hidden,
        },
        title: '',
        values,
        zOrder: 0,
      },
    ],
    shortTitle: title,
    title,
  };
}

/**
 * The compared symbols as the chart draws them: lines on the main chart for
 * the same % scale and their own price scales, panes for the rest, each with
 * its closes on the main series' bars.
 */
export function useTradingViewNativeCompareRenderData({
  candleIntervalSeconds,
  chartHeight,
  getLegendLabels,
  mainPoints,
  seriesData,
  symbols,
  themeColors,
}: {
  candleIntervalSeconds: number;
  /** The chart's height; a new pane takes a third, as on TradingView. */
  chartHeight: number;
  getLegendLabels?: ITradingViewNativeCompareSymbolProvider['getLegendLabels'];
  mainPoints: readonly IMarketTokenKLineDataPoint[];
  seriesData: ReadonlyMap<string, ITradingViewNativeCompareSeriesSnapshot>;
  symbols: readonly ITradingViewNativeCompareSymbol[];
  themeColors: ITradingViewSettingsThemeColorMap;
}) {
  return useMemo(() => {
    const series: ITradingViewNativeCompareRenderSeries[] = [];
    const panes: ITradingViewNativeSubIndicatorRenderPane[] = [];
    for (const symbol of symbols) {
      const title = symbol.name
        ? `${symbol.symbol} · ${symbol.name}`
        : symbol.symbol;
      const legendLabels = getLegendLabels?.(symbol.source);
      const comparePoints = seriesData.get(symbol.key)?.points ?? [];
      const values = getAlignedValues({
        candleIntervalSeconds,
        comparePoints,
        mainPoints,
      });
      const color = resolveTradingViewSettingsThemeColor(
        symbol.color,
        themeColors,
      );
      if (symbol.mode === 'pane') {
        panes.push(
          buildTradingViewNativeComparePane({
            color,
            legendLabels,
            preferredHeight:
              chartHeight > 0 ? Math.round(chartHeight / 3) : undefined,
            symbol,
            title,
            values,
          }),
        );
      } else {
        series.push({
          color,
          hidden: Boolean(symbol.hidden),
          key: symbol.key,
          label: symbol.symbol,
          legendLabels,
          mode: symbol.mode,
          ...(symbol.priceDecimalPlaces === undefined
            ? {}
            : { priceDecimalPlaces: symbol.priceDecimalPlaces }),
          title,
          values,
        });
      }
    }
    return { panes, series };
  }, [
    candleIntervalSeconds,
    chartHeight,
    getLegendLabels,
    mainPoints,
    seriesData,
    symbols,
    themeColors,
  ]);
}
