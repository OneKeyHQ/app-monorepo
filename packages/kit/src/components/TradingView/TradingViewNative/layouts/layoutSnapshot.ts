import { stableStringify } from '@onekeyhq/shared/src/utils/stringUtils';
import {
  createPerpsTradingViewNativeIndicatorSettings,
  createTradingViewNativeChartSettings,
  createTradingViewNativeIndicatorSettings,
} from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeChartSettings,
  ITradingViewNativeIndicatorSettings,
  ITradingViewNativeLayoutNamespace,
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeMultiChartLayout,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import { normalizeTradingViewNativeChartSettings } from '../chartSettingsAdapter';
import {
  DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL,
  getTradingViewNativeKLineInterval,
} from '../data/tradingViewNativeIntervals';
import { getTradingViewNativeIntervalStorageNamespace } from '../data/tradingViewNativeIntervalStorage';
import { parseIndicatorPanePreferences } from '../indicatorPanes/model';
import { normalizeTradingViewNativeIndicatorSettings } from '../indicatorSettingsAdapter';
import {
  getTradingViewNativeMultiChartPanelIds,
  getTradingViewNativeMultiChartSourceOwnerPanelId,
  getTradingViewNativeMultiChartSync,
  normalizeTradingViewNativeMultiChartLayout,
  normalizeTradingViewNativeSource,
} from '../multiChart/multiChartLayout';

import type { IIndicatorPanePreferences } from '../indicatorPanes/model';

/** Everything a layout keeps besides its drawings, which stay in storage. */
export type ITradingViewNativeLayoutSnapshot = {
  version: 1;
  chartSettings: ITradingViewNativeChartSettings;
  indicatorSettings: ITradingViewNativeIndicatorSettings;
  /** Saved intervals by interval storage namespace, e.g. `perps:panel:panel-2`. */
  intervals: Record<string, string>;
  /** Indicator pane order and heights by pane storage scope, e.g. `perps`. */
  indicatorPanes: Record<string, IIndicatorPanePreferences>;
  /** The symbol of the selected chart. */
  source?: ITradingViewNativeSource;
  /** The split view, for a page that has one. */
  multiChart?: ITradingViewNativeMultiChartLayout;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A split view as a layout keeps it. Write bookkeeping belongs to the saved
 * split view, not to the layout, and would make equal layouts differ.
 */
export function getTradingViewNativeLayoutMultiChart(
  value: unknown,
): ITradingViewNativeMultiChartLayout {
  const {
    revision: _revision,
    writeId: _writeId,
    ...layout
  } = normalizeTradingViewNativeMultiChartLayout(value);
  return layout;
}

function normalizeIntervals(value: unknown) {
  const intervals: Record<string, string> = {};
  if (isRecord(value)) {
    for (const [namespace, interval] of Object.entries(value)) {
      if (typeof interval === 'string' && interval.trim()) {
        intervals[namespace] = interval;
      }
    }
  }
  return intervals;
}

function normalizeIndicatorPanes(value: unknown) {
  const panes: Record<string, IIndicatorPanePreferences> = {};
  if (isRecord(value)) {
    for (const [scope, preferences] of Object.entries(value)) {
      if (isRecord(preferences)) {
        panes[scope] = parseIndicatorPanePreferences(
          JSON.stringify(preferences),
        );
      }
    }
  }
  return panes;
}

/** Saved layouts are untrusted: older builds and other runtimes write them. */
export function normalizeTradingViewNativeLayoutSnapshot(
  value: unknown,
): ITradingViewNativeLayoutSnapshot | undefined {
  if (!isRecord(value) || value.version !== 1) return undefined;
  const source = normalizeTradingViewNativeSource(value.source);
  return {
    version: 1,
    chartSettings: normalizeTradingViewNativeChartSettings(value.chartSettings),
    indicatorSettings: normalizeTradingViewNativeIndicatorSettings(
      value.indicatorSettings,
    ),
    intervals: normalizeIntervals(value.intervals),
    indicatorPanes: normalizeIndicatorPanes(value.indicatorPanes),
    ...(source ? { source } : {}),
    ...(isRecord(value.multiChart)
      ? { multiChart: getTradingViewNativeLayoutMultiChart(value.multiChart) }
      : {}),
  };
}

/**
 * What a new layout starts from: the default chart, settings and indicators,
 * one chart in a split view, and the symbol on screen.
 */
export function createTradingViewNativeLayoutSnapshot({
  hasMultiChart,
  namespace,
  source,
}: {
  hasMultiChart: boolean;
  namespace: ITradingViewNativeLayoutNamespace;
  source?: ITradingViewNativeSource;
}): ITradingViewNativeLayoutSnapshot {
  return {
    version: 1,
    chartSettings: createTradingViewNativeChartSettings(),
    indicatorSettings:
      namespace === 'perps'
        ? createPerpsTradingViewNativeIndicatorSettings()
        : createTradingViewNativeIndicatorSettings(),
    intervals: {},
    indicatorPanes: {},
    ...(source ? { source } : {}),
    ...(hasMultiChart ? { multiChart: { preset: '1', panels: {} } } : {}),
  };
}

/**
 * Equal for two snapshots of the same chart state, whatever their key order.
 * `includeSource` is off for a page that keeps its own symbol.
 */
export function getTradingViewNativeLayoutSnapshotSignature(
  snapshot: ITradingViewNativeLayoutSnapshot,
  { includeSource }: { includeSource: boolean },
) {
  const { source, intervals, ...rest } = snapshot;
  // A chart saves the default interval once it shows it, which a layout
  // without an interval shows too.
  const shownIntervals: Record<string, string> = {};
  for (const [namespace, interval] of Object.entries(intervals)) {
    if (interval !== DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL) {
      shownIntervals[namespace] = interval;
    }
  }
  return stableStringify({
    ...rest,
    intervals: shownIntervals,
    ...(includeSource && source ? { source } : {}),
  });
}

export function getTradingViewNativeSourceLabel(
  source: ITradingViewNativeSource,
) {
  switch (source.kind) {
    case 'hyperliquid':
      return source.coin;
    case 'stock':
      return source.stockId;
    case 'asset':
      return source.assetId;
    default:
      return source.symbol || source.tokenAddress;
  }
}

// Saved intervals include ones only the TradingView chart offers, e.g. `120`.
function getIntervalLabel(interval: string) {
  const option = getTradingViewNativeKLineInterval(interval);
  if (option) return option.label;
  const minutes = /^\d+$/.test(interval) ? Number(interval) : undefined;
  if (minutes === undefined) return interval;
  return minutes % 60 === 0 ? `${minutes / 60}H` : `${minutes}m`;
}

/** How the layout list describes a saved layout: its symbols and interval. */
export async function getTradingViewNativeLayoutSnapshotSummary({
  getSourceLabel = getTradingViewNativeSourceLabel,
  namespace,
  snapshot,
}: {
  getSourceLabel?: (
    source: ITradingViewNativeSource,
  ) => string | Promise<string>;
  namespace: ITradingViewNativeLayoutNamespace;
  snapshot: ITradingViewNativeLayoutSnapshot;
}): Promise<Pick<ITradingViewNativeLayoutSummary, 'symbols' | 'interval'>> {
  const { multiChart, source } = snapshot;
  const sources: ITradingViewNativeSource[] = [];
  if (
    multiChart &&
    !getTradingViewNativeMultiChartSync(multiChart).symbol &&
    getTradingViewNativeMultiChartPanelIds(multiChart.preset).length > 1
  ) {
    const ownerId =
      getTradingViewNativeMultiChartSourceOwnerPanelId(multiChart);
    for (const id of getTradingViewNativeMultiChartPanelIds(
      multiChart.preset,
    )) {
      const panelSource =
        id === ownerId ? source : multiChart.panels[id]?.source;
      if (panelSource) sources.push(panelSource);
    }
  } else if (source) {
    sources.push(source);
  }
  const labels = await Promise.all(
    sources.map(async (item) => {
      try {
        return await getSourceLabel(item);
      } catch {
        return getTradingViewNativeSourceLabel(item);
      }
    }),
  );
  const symbols = [...new Set(labels)].filter(Boolean);
  // A chart without a saved interval shows the default one.
  const interval = source
    ? (snapshot.intervals[
        getTradingViewNativeIntervalStorageNamespace(source, namespace)
      ] ?? DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL)
    : undefined;
  return {
    ...(symbols.length ? { symbols } : {}),
    ...(interval ? { interval: getIntervalLabel(interval) } : {}),
  };
}
