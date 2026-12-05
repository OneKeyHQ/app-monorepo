import { useEffect, useMemo, useRef, useState } from 'react';

import type { ITradingViewNativeCompareSeriesSnapshot } from './compareSeriesLoader';
import type { useTradingViewNativeKLine } from '../data/useTradingViewNativeKLine';

/**
 * How long the chart waits for compared symbols once its own candles of a new
 * interval are in. A symbol still loading then fills in when its candles come.
 */
export const TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT = 1000;

/** What the chart draws of the interval it shows. */
export type ITradingViewNativeCompareIntervalView = Pick<
  ReturnType<typeof useTradingViewNativeKLine>,
  | 'candleIntervalSeconds'
  | 'chartPictureVersion'
  | 'chartType'
  | 'displayedInterval'
  | 'handleViewportRequestApplied'
  | 'handleVisiblePointRangeChange'
  | 'isSwitchingInterval'
  | 'loadDrawingHistory'
  | 'points'
  | 'viewportRequest'
> & {
  compareSeriesData: ReadonlyMap<
    string,
    ITradingViewNativeCompareSeriesSnapshot
  >;
};

// A symbol whose request failed has nothing to wait for either.
function hasCandlesToShow({
  points,
  status,
}: ITradingViewNativeCompareSeriesSnapshot) {
  return points.length > 0 || status === 'ready' || status === 'error';
}

function ignoreReport() {}

/**
 * Moves the chart to a new interval in one step. Once its own candles of the
 * interval are in, the chart goes on showing the interval before, as it did
 * while they loaded, until every compared symbol has the new interval's
 * candles too, for at most `TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT`.
 * Shown at once, a compared symbol's line and pane would be drawn empty, then
 * filled when its candles come.
 *
 * While it waits, what the chart reports about its view belongs to the
 * interval before and not to the data loaded now, so it is dropped.
 */
export function useTradingViewNativeCompareIntervalHandoff({
  seriesKey,
  view,
}: {
  /** The chart's own symbol; a new one is shown at once. */
  seriesKey: string;
  /** The latest interval the chart's own candles are in for. */
  view: ITradingViewNativeCompareIntervalView;
}): ITradingViewNativeCompareIntervalView {
  const loadedInterval = view.displayedInterval.value;
  const [shown, setShown] = useState({ interval: loadedInterval, seriesKey });
  const canShowLoaded = useMemo(
    () => [...view.compareSeriesData.values()].every(hasCandlesToShow),
    [view.compareSeriesData],
  );
  const isWaiting =
    shown.seriesKey === seriesKey &&
    shown.interval !== loadedInterval &&
    !canShowLoaded;
  if (
    !isWaiting &&
    (shown.seriesKey !== seriesKey || shown.interval !== loadedInterval)
  ) {
    setShown({ interval: loadedInterval, seriesKey });
  }
  const shownViewRef = useRef(view);
  if (!isWaiting) {
    shownViewRef.current = view;
  }
  const shownView = shownViewRef.current;

  useEffect(() => {
    if (!isWaiting) {
      return undefined;
    }
    const timer = setTimeout(
      () => setShown({ interval: loadedInterval, seriesKey }),
      TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT,
    );
    return () => clearTimeout(timer);
  }, [isWaiting, loadedInterval, seriesKey]);

  return useMemo(
    () =>
      isWaiting
        ? {
            ...shownView,
            handleViewportRequestApplied: ignoreReport,
            handleVisiblePointRangeChange: ignoreReport,
            isSwitchingInterval: true,
            viewportRequest: null,
          }
        : view,
    [isWaiting, shownView, view],
  );
}
