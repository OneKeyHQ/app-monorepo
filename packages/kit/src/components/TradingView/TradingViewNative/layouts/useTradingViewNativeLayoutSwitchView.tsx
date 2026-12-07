import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ReactNode, RefObject } from 'react';

import {
  TradingViewNativeLayoutSwitchCover,
  copyTradingViewNativeChartsPicture,
} from './TradingViewNativeLayoutSwitchCover';

import type { ITradingViewNativeChartSettle } from './TradingViewNativeLayoutsContext';
import type { ITradingViewNativeLayoutChartsView } from './TradingViewNativeLayoutsProvider';

// How long the charts of an opened layout get to draw under the picture of
// the ones before, from when they are back on the page. Past it they show as
// they are, e.g. still loading candles over a slow connection, and take
// presses again.
const SETTLE_TIMEOUT_MS = 2000;

const CHARTS_SHOWN: ITradingViewNativeLayoutChartsView = {
  hasCharts: true,
  cover: null,
};

type ISwitchState =
  // The charts are on screen.
  | { phase: 'shown' }
  // A layout's state is written back and the charts are away, or they are
  // back under the cover and drawing. The cover is the same all along, with
  // the picture of the charts the page left where it could take one.
  | { phase: 'away' | 'settling'; cover: ReactNode; hasPicture: boolean };

/**
 * What the page shows in the place of its charts while a layout opens.
 *
 * The charts leave while the layout's state is written back and remount on
 * it, each loading on its own. Shown as it happens, that is the charts, an
 * empty page, charts that load and then the charts: the page instead keeps a
 * picture of the charts it left until the ones it opened are settled, and
 * swaps them in one step.
 */
export function useTradingViewNativeLayoutSwitchView({
  chartsRef,
  onChartsViewChange,
}: {
  /** The element that holds the page's charts, where it has one. */
  chartsRef: RefObject<HTMLElement | null>;
  onChartsViewChange: (view: ITradingViewNativeLayoutChartsView) => void;
}) {
  const latest = useRef({ chartsRef, onChartsViewChange });
  latest.current = { chartsRef, onChartsViewChange };
  const stateRef = useRef<ISwitchState>({ phase: 'shown' });
  // Every chart on the page, and whether it is settled.
  const chartsStateRef = useRef(new Map<object, boolean>());
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const frameRef = useRef<number | undefined>(undefined);

  const stopWaiting = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = undefined;
    if (frameRef.current !== undefined) cancelAnimationFrame(frameRef.current);
    frameRef.current = undefined;
  }, []);

  const showCharts = useCallback(() => {
    stopWaiting();
    stateRef.current = { phase: 'shown' };
    latest.current.onChartsViewChange(CHARTS_SHOWN);
  }, [stopWaiting]);

  // Uncovers the charts once all of them are settled, or none is there. Two
  // frames later: a chart draws the state it reported in the frame after.
  const showChartsOnceSettled = useCallback(() => {
    const areSettled = () =>
      [...chartsStateRef.current.values()].every(Boolean);
    if (
      stateRef.current.phase !== 'settling' ||
      frameRef.current !== undefined ||
      !areSettled()
    ) {
      return;
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = undefined;
        // A chart that mounted or started loading meanwhile reports again.
        if (stateRef.current.phase === 'settling' && areSettled()) {
          showCharts();
        }
      });
    });
  }, [showCharts]);

  /** The charts leave: what stands in for them shows in the same step. */
  const hideCharts = useCallback(() => {
    stopWaiting();
    let state = stateRef.current;
    if (state.phase === 'shown') {
      const picture = copyTradingViewNativeChartsPicture(
        latest.current.chartsRef.current,
      );
      state = {
        phase: 'away',
        cover: <TradingViewNativeLayoutSwitchCover picture={picture} />,
        hasPicture: Boolean(picture),
      };
    } else {
      // A layout opened while the one before was still drawing keeps the
      // picture on screen, now for this one.
      state = { ...state, phase: 'away' };
    }
    stateRef.current = state;
    latest.current.onChartsViewChange({ hasCharts: false, cover: state.cover });
  }, [stopWaiting]);

  /** The charts are back, on the opened layout's state. */
  const returnCharts = useCallback(() => {
    const state = stateRef.current;
    if (state.phase !== 'away') return;
    // Without a picture nothing covers them: they show as they load.
    if (!state.hasPicture) {
      showCharts();
      return;
    }
    stateRef.current = { ...state, phase: 'settling' };
    latest.current.onChartsViewChange({ hasCharts: true, cover: state.cover });
    // For a page that mounts no chart.
    showChartsOnceSettled();
  }, [showCharts, showChartsOnceSettled]);

  const chartSettle = useMemo<ITradingViewNativeChartSettle>(
    () => ({
      report: (chart, isSettled) => {
        chartsStateRef.current.set(chart, isSettled);
        if (stateRef.current.phase !== 'settling') return;
        // Counted from the first chart back on the page: the page can take
        // long to mount them, e.g. while it switches symbols.
        timerRef.current ??= setTimeout(showCharts, SETTLE_TIMEOUT_MS);
        if (isSettled) showChartsOnceSettled();
      },
      leave: (chart) => {
        chartsStateRef.current.delete(chart);
        showChartsOnceSettled();
      },
    }),
    [showCharts, showChartsOnceSettled],
  );

  useEffect(
    () => () => {
      stopWaiting();
      // The page never stays on a cover whose flow is gone.
      if (stateRef.current.phase !== 'shown') {
        stateRef.current = { phase: 'shown' };
        latest.current.onChartsViewChange(CHARTS_SHOWN);
      }
    },
    [stopWaiting],
  );

  return { chartSettle, hideCharts, returnCharts };
}
