// cspell:words heikin ashi MACD
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import type { ITradingViewNativeIndicatorSeries } from '../utils/chartIndicators/types';
import type { ITradingViewNativeSubIndicatorRenderPane } from '../utils/subIndicatorRender';

export interface ITradingViewNativeChartData {
  /** The candles as drawn, e.g. Heikin Ashi ones; times in seconds. */
  points: readonly IMarketTokenKLineDataPoint[];
  /** Main-chart indicators, one value per candle. */
  indicatorSeries: readonly ITradingViewNativeIndicatorSeries[];
  /** Indicator panes below the chart, one value per candle and plot. */
  subIndicatorPanes: readonly ITradingViewNativeSubIndicatorRenderPane[];
  /**
   * The panes' names in the indicator settings by instance id, e.g. `MACD 2`.
   * The panes of one indicator share its short title, so their columns take
   * these names to stay apart.
   */
  subIndicatorPaneLabels?: Readonly<Record<string, string>>;
}

type ICell = number | string | null | undefined;

interface IColumn {
  title: string;
  value: (index: number) => ICell;
}

function formatCell(value: ICell) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number')
    return Number.isFinite(value) ? String(value) : '';
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * The chart's data as CSV, as TradingView exports it: one row per candle with
 * its time, prices and volume, then a column per indicator plot on screen.
 * Headers are data, not UI copy, so they stay in English like TradingView's.
 */
export function buildTradingViewNativeChartDataCsv({
  indicatorSeries,
  points,
  subIndicatorPaneLabels,
  subIndicatorPanes,
}: ITradingViewNativeChartData) {
  if (!points.length) return '';
  const columns: IColumn[] = [
    {
      title: 'time',
      value: (index) => new Date(points[index].t * 1000).toISOString(),
    },
    { title: 'open', value: (index) => points[index].o },
    { title: 'high', value: (index) => points[index].h },
    { title: 'low', value: (index) => points[index].l },
    { title: 'close', value: (index) => points[index].c },
    { title: 'volume', value: (index) => points[index].v },
    ...indicatorSeries
      .filter((series) => series.visible !== false)
      .map<IColumn>((series) => ({
        title: series.legendLabel ?? series.key,
        value: (index) => series.values[index],
      })),
    ...subIndicatorPanes
      .filter((pane) => pane.isVisible)
      .flatMap((pane) => {
        const paneLabel =
          subIndicatorPaneLabels?.[pane.instanceId] ?? pane.shortTitle;
        return pane.series.map<IColumn>((series) => ({
          title:
            series.title === pane.shortTitle
              ? paneLabel
              : `${paneLabel} ${series.title}`,
          value: (index) => series.values[index],
        }));
      }),
  ];
  const rows = [columns.map((column) => formatCell(column.title)).join(',')];
  for (let index = 0; index < points.length; index += 1) {
    rows.push(
      columns.map((column) => formatCell(column.value(index))).join(','),
    );
  }
  return rows.join('\n');
}

/**
 * Hands the CSV to the platform: a download on web, extension and desktop,
 * the share sheet on iOS and Android. Resolves whether it did. The exporter
 * loads on the first export, so charts never carry the file system modules.
 */
export async function saveTradingViewNativeChartDataCsv(
  csv: string,
  fileName: string,
) {
  const { default: csvExporterUtils } =
    await import('@onekeyhq/shared/src/utils/csvExporterUtils');
  return csvExporterUtils.exportCSV(csv, fileName, true);
}

/** A file name from the symbol, interval and export time, safe on every OS. */
export function getTradingViewNativeChartDataFileName({
  exportedAt,
  interval,
  symbol,
}: {
  exportedAt: string;
  interval: string;
  symbol: string;
}) {
  const safe = (value: string) =>
    value.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'chart';
  return `${safe(symbol)}_${safe(interval)}_${exportedAt}.csv`;
}
