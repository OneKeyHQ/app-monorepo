import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import type { RefObject } from 'react';

import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import {
  TradingViewNativeLayoutSwitchCover,
  copyTradingViewNativeChartsPicture,
} from './TradingViewNativeLayoutSwitchCover';

import type { ITradingViewNativeChartSettle } from './TradingViewNativeLayoutsContext';
import type { ITradingViewNativeLayoutChartsView } from './TradingViewNativeLayoutsProvider';
import type { ITradingViewNativeChartsPicture } from './TradingViewNativeLayoutSwitchCover';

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
  // back under the cover and drawing.
  | {
      phase: 'away' | 'settling';
      /**
       * The charts the page left, for as long as the cover shows them; the
       * cover is its loading state without.
       */
      picture: ITradingViewNativeChartsPicture | null;
      /** The symbol the page was on when the picture was taken. */
      sourceKey: string;
      /**
       * The page can lay a cover over its charts: it took a picture of them.
       * Where it cannot, e.g. in the apps, the cover only stands in for
       * charts that are away.
       */
      covers: boolean;
      /** When the charts left. */
      leftAt: number;
    };

/**
 * What the page shows in the place of its charts while a layout opens.
 *
 * The charts leave while the layout's state is written back and remount on
 * it, each loading on its own. Shown as it happens, that is the charts, an
 * empty page, charts that load and then the charts: the page instead keeps a
 * picture of the charts it left until the ones it opened are settled, and
 * swaps them in one step.
 *
 * The picture shows the symbol the page was on. Once the page is on another
 * one, e.g. the opened layout's, its candles and prices would pass for that
 * symbol's beside the page's quote and order form: the cover then drops the
 * picture for its loading state.
 */
export function useTradingViewNativeLayoutSwitchView({
  chartsRef,
  onChartsViewChange,
  sourceKey,
}: {
  /** The element that holds the page's charts, where it has one. */
  chartsRef: RefObject<HTMLElement | null>;
  onChartsViewChange: (view: ITradingViewNativeLayoutChartsView) => void;
  /** The symbol the page is on. */
  sourceKey: string;
}) {
  const latest = useRef({ chartsRef, onChartsViewChange, sourceKey });
  // Written by the commit, before the effect below reads it. React can render
  // the page's next symbol and commit it later, or not at all: a picture
  // taken meanwhile is still of the symbol on screen.
  useLayoutEffect(() => {
    latest.current = { chartsRef, onChartsViewChange, sourceKey };
  });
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

  // The wait ends before every chart is settled: they show as they are. Only
  // the line logged here tells that from a switch whose charts drew in time.
  const showChartsUnsettled = useCallback(() => {
    const state = stateRef.current;
    if (state.phase === 'shown') return;
    const charts = [...chartsStateRef.current.values()];
    defaultLogger.app.error.log(
      `[TradingViewNativeLayouts] charts not settled in time: ${stringUtils.stableStringify(
        {
          elapsedMs: Date.now() - state.leftAt,
          notSettledCount: charts.filter((isSettled) => !isSettled).length,
        },
      )}`,
    );
    showCharts();
  }, [showCharts]);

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
        picture,
        sourceKey: latest.current.sourceKey,
        covers: Boolean(picture),
        leftAt: Date.now(),
      };
    } else {
      // A layout opened while the one before was still drawing keeps what is
      // on screen, now for this one.
      state = { ...state, phase: 'away' };
    }
    stateRef.current = state;
    latest.current.onChartsViewChange({
      hasCharts: false,
      cover: <TradingViewNativeLayoutSwitchCover picture={state.picture} />,
    });
  }, [stopWaiting]);

  /** The charts are back, on the opened layout's state. */
  const returnCharts = useCallback(() => {
    const state = stateRef.current;
    if (state.phase !== 'away') return;
    // Nothing can cover them: they show as they load.
    if (!state.covers) {
      showCharts();
      return;
    }
    stateRef.current = { ...state, phase: 'settling' };
    latest.current.onChartsViewChange({
      hasCharts: true,
      // Checked from the commit that mounts the charts, for a page that
      // mounts none.
      cover: (
        <TradingViewNativeLayoutSwitchCover
          picture={state.picture}
          onChartsBack={showChartsOnceSettled}
        />
      ),
    });
  }, [showCharts, showChartsOnceSettled]);

  // Before the page paints its new symbol, so no frame shows the picture of
  // the symbol before beside it.
  useLayoutEffect(() => {
    const state = stateRef.current;
    if (
      state.phase === 'shown' ||
      !state.picture ||
      state.sourceKey === sourceKey
    ) {
      return;
    }
    stateRef.current = { ...state, picture: null };
    const isSettling = state.phase === 'settling';
    latest.current.onChartsViewChange({
      hasCharts: isSettling,
      cover: (
        <TradingViewNativeLayoutSwitchCover
          picture={null}
          onChartsBack={isSettling ? showChartsOnceSettled : undefined}
        />
      ),
    });
  }, [showChartsOnceSettled, sourceKey]);

  const chartSettle = useMemo<ITradingViewNativeChartSettle>(
    () => ({
      report: (chart, isSettled) => {
        chartsStateRef.current.set(chart, isSettled);
        if (stateRef.current.phase !== 'settling') return;
        // Counted from the first chart back on the page: the page can take
        // long to mount them, e.g. while it switches symbols.
        timerRef.current ??= setTimeout(showChartsUnsettled, SETTLE_TIMEOUT_MS);
        if (isSettled) showChartsOnceSettled();
      },
      leave: (chart) => {
        chartsStateRef.current.delete(chart);
        showChartsOnceSettled();
      },
    }),
    [showChartsOnceSettled, showChartsUnsettled],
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
