import { useContext, useEffect, useLayoutEffect, useState } from 'react';

import { TradingViewNativeLayoutsContext } from './TradingViewNativeLayoutsContext';

/**
 * Tells the page that manages chart layouts whether this chart has drawn; see
 * `ITradingViewNativeChartSettle`. A chart on a page without layouts tells
 * no one.
 */
export function useTradingViewNativeChartSettled(isSettled: boolean) {
  const chartSettle = useContext(TradingViewNativeLayoutsContext)?.chartSettle;
  const [chart] = useState(() => ({}));
  // Counted from the commit that mounts it, so the page never takes charts
  // that have yet to report for a page without charts.
  useLayoutEffect(() => {
    if (!chartSettle) return;
    chartSettle.report(chart, false);
    return () => chartSettle.leave(chart);
  }, [chart, chartSettle]);
  useEffect(() => {
    chartSettle?.report(chart, isSettled);
  }, [chart, chartSettle, isSettled]);
}
