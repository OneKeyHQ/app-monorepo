import { LRUCache } from '@onekeyhq/shared/src/utils/cacheUtils';
import type { IMarketTokenChart } from '@onekeyhq/shared/types/market';

export type IStockSimpleChartSeries = {
  key: string;
  data: IMarketTokenChart;
  loadedAt: number;
  seq: number;
};

// Reuse public series on native Market entries and keyed Swap tab remounts in
// the UI runtime; no storage writes or background-runtime ownership are needed.
const STOCK_SIMPLE_CHART_CACHE_TTL_MS = 5 * 60 * 1000;
export const stockSimpleChartSeriesCache = new LRUCache<
  string,
  { requestedSeq: number; series?: IStockSimpleChartSeries }
>({ max: 20, ttl: STOCK_SIMPLE_CHART_CACHE_TTL_MS });

export function buildStockSimpleChartSeriesCacheKey({
  isNative,
  scopeKey,
}: {
  isNative: boolean;
  scopeKey: string;
}) {
  return JSON.stringify([scopeKey, isNative]);
}

export function getFreshStockSimpleChartSeries(
  series?: IStockSimpleChartSeries,
) {
  if (!series) return undefined;
  const age = Date.now() - series.loadedAt;
  return age >= 0 && age < STOCK_SIMPLE_CHART_CACHE_TTL_MS ? series : undefined;
}
