import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import type { ITradingViewNativeCompareSeriesSnapshot } from './compareSeriesLoader';
import type { ITradingViewNativeCompareSymbol } from './types';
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
  | 'candleTimeMode'
  | 'chartPictureVersion'
  | 'chartType'
  | 'displayedInterval'
  | 'handleViewportRequestApplied'
  | 'handleVisiblePointRangeChange'
  | 'isShowingRecentChartData'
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

/**
 * Whether a chart that opens has yet to get the candles of symbols compared on
 * it. It does not wait for a hidden one, which has only a value in the legend,
 * nor for one whose request failed, even while that is sent again.
 */
export function isTradingViewNativeCompareLoading({
  seriesData,
  symbols,
}: {
  seriesData: ReadonlyMap<string, ITradingViewNativeCompareSeriesSnapshot>;
  symbols: readonly Pick<ITradingViewNativeCompareSymbol, 'hidden' | 'key'>[];
}) {
  return symbols.some(({ hidden, key }) => {
    const snapshot = seriesData.get(key);
    return (
      !hidden &&
      (!snapshot ||
        (snapshot.status !== 'retrying' && !hasCandlesToShow(snapshot)))
    );
  });
}

function ignoreReport() {}

// A chart whose compared symbols keep coming late says so this often.
const TIMEOUT_LOG_INTERVAL = 60_000;

interface ITimeoutLog {
  loggedAt: number;
  // Timeouts since the line logged last.
  skipped: number;
}

// The chart went on without some compared symbols' candles. The line carries
// the interval and how many symbols were not ready, not which ones.
function logTimeout(log: ITimeoutLog, interval: string, notReadyCount: number) {
  const now = Date.now();
  const sinceLogged = now - log.loggedAt;
  if (sinceLogged >= 0 && sinceLogged < TIMEOUT_LOG_INTERVAL) {
    log.skipped += 1;
    return;
  }
  defaultLogger.networkDoctor.log.warn({
    info: `[TradingViewNativeCompare] interval handoff timed out: ${stringUtils.stableStringify(
      { interval, notReadyCount, skipped: log.skipped },
    )}`,
  });
  log.loggedAt = now;
  log.skipped = 0;
}

/**
 * Moves the chart to a new interval in one step. Once its own candles of the
 * interval are in, the chart goes on showing the interval before, as it did
 * while they loaded, until every shown compared symbol has the new interval's
 * candles too, for at most `TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT`.
 * Shown at once, a compared symbol's line and pane would be drawn empty, then
 * filled when its candles come.
 *
 * While it waits, what the chart reports about its view belongs to the
 * interval before and not to the data loaded now, so it is dropped.
 */
export function useTradingViewNativeCompareIntervalHandoff({
  seriesKey,
  symbols,
  view,
}: {
  /** The chart's own symbol; a new one is shown at once. */
  seriesKey: string;
  symbols: readonly Pick<ITradingViewNativeCompareSymbol, 'hidden' | 'key'>[];
  /** The latest interval the chart's own candles are in for. */
  view: ITradingViewNativeCompareIntervalView;
}): ITradingViewNativeCompareIntervalView {
  const loadedInterval = view.displayedInterval.value;
  const [shown, setShown] = useState({ interval: loadedInterval, seriesKey });
  // Counted among the symbols the compare hook has a snapshot for. A symbol
  // that joins the chart in this very render has none yet and is not waited
  // for: the chart did not draw it before, and its line is empty on either
  // interval until its candles come. Nor is a hidden symbol: it has no line or
  // pane to draw empty, only a value in the legend.
  const notReadyCount = useMemo(
    () =>
      [...view.compareSeriesData].filter(
        ([key, snapshot]) =>
          !hasCandlesToShow(snapshot) &&
          !symbols.some((symbol) => symbol.key === key && symbol.hidden),
      ).length,
    [symbols, view.compareSeriesData],
  );
  const notReadyCountRef = useRef(notReadyCount);
  const canShowLoaded = notReadyCount === 0;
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
  // The refs change after a commit only: React can discard a render, and a
  // later wait would then show a frame the chart never drew.
  const shownViewRef = useRef(view);
  useLayoutEffect(() => {
    notReadyCountRef.current = notReadyCount;
    if (!isWaiting) {
      shownViewRef.current = view;
    }
  });
  const shownView = isWaiting ? shownViewRef.current : view;

  const timeoutLogRef = useRef<ITimeoutLog>({
    loggedAt: Number.NEGATIVE_INFINITY,
    skipped: 0,
  });
  useEffect(() => {
    if (!isWaiting) {
      return undefined;
    }
    const timer = setTimeout(() => {
      logTimeout(
        timeoutLogRef.current,
        loadedInterval,
        notReadyCountRef.current,
      );
      setShown({ interval: loadedInterval, seriesKey });
    }, TRADING_VIEW_NATIVE_COMPARE_INTERVAL_HANDOFF_TIMEOUT);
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
