import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { pick } from 'lodash';
import { useIntl } from 'react-intl';

import { Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';
import { createTradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutNamespace,
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayouts,
  ITradingViewNativeLayoutsChanges,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import { observeChartLocalStorageWrites } from '../chartLocalStorage';
import { normalizeTradingViewNativeChartSettings } from '../chartSettingsAdapter';
import { getTradingViewNativeSourceLabel } from '../compare/compareSourceLabel';
import { getTradingViewNativeSourceKey } from '../data/getTradingViewNativeSource';
import {
  isTradingViewNativeLayoutIntervalNamespace,
  readTradingViewNativeIntervalSnapshot,
  subscribeTradingViewNativeIntervalChanges,
  writeTradingViewNativeIntervalSnapshot,
} from '../data/tradingViewNativeIntervalStorage';
import { normalizeTradingViewNativeIndicatorSettings } from '../indicatorSettingsAdapter';
import { getTradingViewNativeMultiChartSourceOwnerPanelId } from '../multiChart/multiChartLayout';
import {
  useTradingViewNativeChartSettings,
  useTradingViewNativeIndicatorSettings,
} from '../useTradingViewNativeSettings';

import {
  addTradingViewNativeLayout,
  canDeleteTradingViewNativeLayout,
  deleteTradingViewNativeLayout,
  getActiveTradingViewNativeLayout,
  getTradingViewNativeLayoutList,
  getTradingViewNativeLayoutName,
  getTradingViewNativeLayoutStoredName,
  getTradingViewNativeLayoutsChanges,
  migrateTradingViewNativeLayoutLegacyDefaultNames,
  normalizeTradingViewNativeLayouts,
  openTradingViewNativeLayout,
  updateTradingViewNativeLayout,
} from './layoutModel';
import {
  createTradingViewNativeLayoutSnapshot,
  getTradingViewNativeLayoutMultiChart,
  getTradingViewNativeLayoutSnapshotSignature,
  getTradingViewNativeLayoutSnapshotSummary,
} from './layoutSnapshot';
import {
  TRADING_VIEW_NATIVE_LAYOUT_DEFAULT_NAMES_MIGRATION_VERSION,
  clearTradingViewNativeLayoutDrawingChanges,
  copyTradingViewNativeLayoutDrawings,
  deleteTradingViewNativeLayoutStorage,
  discardTradingViewNativeLayoutDrawingChanges,
  hasTradingViewNativeLayoutDrawingChanges,
  isTradingViewNativeLayoutDrawingKey,
  isTradingViewNativeLayoutIndicatorPaneKey,
  isTradingViewNativeLayoutLegacyDefaultNamesMigrated,
  markTradingViewNativeLayoutLegacyDefaultNamesMigrated,
  readTradingViewNativeLayoutIndicatorPanes,
  readTradingViewNativeLayoutSnapshot,
  writeTradingViewNativeLayoutIndicatorPanes,
  writeTradingViewNativeLayoutSnapshot,
} from './layoutStorage';
import { useTradingViewNativeLayouts } from './useTradingViewNativeLayouts';
import { useTradingViewNativeLayoutSwitchView } from './useTradingViewNativeLayoutSwitchView';

import type { ITradingViewNativeLayoutSnapshot } from './layoutSnapshot';
import type { ITradingViewNativeLayoutUnsavedChoice } from './tradingViewNativeLayoutDialogs';
import type { ITradingViewNativeLayoutsController } from './TradingViewNativeLayoutsContext';
import type {
  ITradingViewNativeLayoutChartsView,
  ITradingViewNativeLayoutsProviderProps,
} from './TradingViewNativeLayoutsProvider';

// Saves after a burst of changes, e.g. a divider drag or several indicator
// toggles, rather than on each of them.
const EVALUATE_DELAY_MS = 600;

export interface ITradingViewNativeLayoutsManagerProps extends Omit<
  ITradingViewNativeLayoutsProviderProps,
  'children'
> {
  /** Receives the controller the page's charts read, as it changes. */
  onControllerChange: (controller: ITradingViewNativeLayoutsController) => void;
  /**
   * Receives what the page shows in the place of its charts: they leave
   * while a layout's state is written back.
   */
  onChartsViewChange: (view: ITradingViewNativeLayoutChartsView) => void;
  /** The element that holds the page's charts, where it has one. */
  chartsRef: RefObject<HTMLElement | null>;
}

type ISavedSnapshot = {
  layoutId: string;
  /** The layout's modified time this snapshot was saved with. */
  updatedAt: number | undefined;
  snapshot: ITradingViewNativeLayoutSnapshot | undefined;
};

/**
 * Whose symbol the open layout saves, on a page that switches symbols. The
 * page's own, once it opened the layout on it or switched symbols since;
 * until then the layout keeps the one saved last, also by another page since,
 * e.g. on a page another page opened the layout for, or whose switch to the
 * layout's symbol failed.
 */
type ISourceBinding = {
  /**
   * The layouts' revision it is for: another page opening a layout moves the
   * revision on, and the binding is worked out again.
   */
  revision: number;
} & (
  | { kind: 'page' }
  | {
      kind: 'kept';
      /** The page's symbol then; the page switching from it ends this. */
      pageSourceKey: string;
    }
);

/** A layout the page opened, before it switches to the layout's symbol. */
type IOpenedLayout = {
  revision: number;
  source: ITradingViewNativeSource | undefined;
  /** The page's symbol as the layout opened. */
  pageSourceKey: string;
};

function getLayoutUpdatedAt(layouts: ITradingViewNativeLayouts, id: string) {
  return getTradingViewNativeLayoutList(layouts).find(
    (layout) => layout.id === id,
  )?.updatedAt;
}

// Pages take turns at a namespace's chart state under a Web Lock, which also
// holds for the other web tabs, desktop windows and extension pages, and is
// given up when its page goes away.
function runTurn<T>(
  namespace: ITradingViewNativeLayoutNamespace,
  task: () => Promise<T>,
): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks
    ? locks.request(`onekey-trading-view-native-layout-turn:${namespace}`, task)
    : task();
}

/**
 * The flows of TradingViewNativeLayoutsProvider: what each layout saves,
 * opening, copying and deleting them. It renders nothing; the provider shows
 * the page's charts and hands them the controller.
 */
function TradingViewNativeLayoutsManagerView({
  chartsRef,
  getSourceLabel,
  multiChart,
  namespace,
  onChartsViewChange,
  onControllerChange,
  onSourceChange,
  source,
}: ITradingViewNativeLayoutsManagerProps) {
  const intl = useIntl();
  const { setStoredLayouts, storedLayouts } =
    useTradingViewNativeLayouts(namespace);
  const [chartSettings, setChartSettings] =
    useTradingViewNativeChartSettings(namespace);
  const [indicatorSettings, setIndicatorSettings] =
    useTradingViewNativeIndicatorSettings(namespace);
  const layouts = useMemo(
    () => normalizeTradingViewNativeLayouts(storedLayouts),
    [storedLayouts],
  );
  const activeLayout = useMemo(
    () => getActiveTradingViewNativeLayout(layouts),
    [layouts],
  );
  const defaultLayoutName = intl.formatMessage({
    id: ETranslations.global_default,
  });
  const getLayoutName = useCallback(
    (layout: ITradingViewNativeLayoutSummary) =>
      getTradingViewNativeLayoutName(layout, defaultLayoutName),
    [defaultLayoutName],
  );
  const sourceKey = getTradingViewNativeSourceKey(source);
  const multiChartLayout = multiChart?.layout;
  const getControllerSourceLabel = useCallback(
    async (item: ITradingViewNativeSource) => {
      try {
        return await (getSourceLabel ?? getTradingViewNativeSourceLabel)(item);
      } catch {
        return getTradingViewNativeSourceLabel(item);
      }
    },
    [getSourceLabel],
  );

  // What the async flows below read when they run, not when they started.
  const latest = useRef({
    chartSettings,
    indicatorSettings,
    getControllerSourceLabel,
    getLayoutName,
    layouts,
    multiChart,
    onSourceChange,
    source,
  });
  latest.current = {
    chartSettings,
    indicatorSettings,
    getControllerSourceLabel,
    getLayoutName,
    layouts,
    multiChart,
    onSourceChange,
    source,
  };

  const [isBusy, setIsBusy] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  // The open layout's snapshot from its last save, once read.
  const savedRef = useRef<ISavedSnapshot | null>(null);
  const sourceBindingRef = useRef<ISourceBinding | null>(null);
  // Drawing edits since the open layout last saved, for its modified time.
  const drawingsChangedRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  // The page's layout flows run one at a time, also while one of them waits
  // for the user's answer or the host's symbol switch.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const runExclusive = useCallback(<T,>(task: () => Promise<T>) => {
    const run = queueRef.current.then(task, task);
    queueRef.current = run.catch(() => undefined);
    return run;
  }, []);

  // The chart state is shared by every page showing the namespace, also in
  // other web tabs and desktop windows. A flow reads it into a layout, or
  // writes a layout's back, only in a turn: one at a time among all of them,
  // from the layouts as stored. A page that does not show the layout storage
  // has open gets none, e.g. while another tab's open is on its way here: its
  // chart state can be either layout's. Nor does one whose charts left while
  // the flow waited, e.g. for the Pro chart: what it read of the chart state
  // is as old as that. The flow then ends, undefined.
  const takeTurn = useCallback(
    <T,>(
      task: (state: ITradingViewNativeLayouts) => Promise<T>,
      revision = latest.current.layouts.revision,
    ): Promise<T | undefined> =>
      runTurn(namespace, async () => {
        const state = normalizeTradingViewNativeLayouts(
          await backgroundApiProxy.serviceTradingViewNativeLayouts.loadLayouts(
            namespace,
          ),
        );
        return mountedRef.current && state.revision === revision
          ? task(state)
          : undefined;
      }),
    [namespace],
  );

  // The charts leave while a layout's state is written back, so none of them
  // saves its old state over it; they remount on the new one.
  const { chartSettle, hideCharts, returnCharts } =
    useTradingViewNativeLayoutSwitchView({
      chartsRef,
      onChartsViewChange,
      sourceKey,
    });
  const setBusy = useCallback(
    (busy: boolean) => {
      if (mountedRef.current) {
        setIsBusy(busy);
        if (busy) hideCharts();
        else returnCharts();
      }
    },
    [hideCharts, returnCharts],
  );

  const getSignature = useCallback(
    (snapshot: ITradingViewNativeLayoutSnapshot) =>
      getTradingViewNativeLayoutSnapshotSignature(snapshot, {
        includeSource: Boolean(latest.current.onSourceChange),
      }),
    [],
  );

  // Read again once the layout was saved since, e.g. by another page.
  const readSavedSnapshot = useCallback(
    async ({ id, updatedAt }: ITradingViewNativeLayoutSummary) => {
      const cached = savedRef.current;
      if (cached?.layoutId === id && cached.updatedAt === updatedAt) {
        return cached.snapshot;
      }
      const snapshot = await readTradingViewNativeLayoutSnapshot(namespace, id);
      savedRef.current = { layoutId: id, updatedAt, snapshot };
      return snapshot;
    },
    [namespace],
  );

  /** The symbol the open layout saves: see ISourceBinding. */
  const getLayoutSource = useCallback(
    async (state: ITradingViewNativeLayouts) => {
      const current = latest.current;
      if (!current.onSourceChange) return current.source;
      const layout = getActiveTradingViewNativeLayout(state);
      const { revision } = state;
      const pageSourceKey = getTradingViewNativeSourceKey(current.source);
      let binding = sourceBindingRef.current;
      if (binding?.revision !== revision) {
        // Nothing known yet, e.g. on mounting, or another page opened a
        // layout since: the page's symbol is the layout's when it saved it.
        const saved = await readSavedSnapshot(layout);
        binding =
          saved?.source &&
          getTradingViewNativeSourceKey(saved.source) !== pageSourceKey
            ? { kind: 'kept', revision, pageSourceKey }
            : { kind: 'page', revision };
      } else if (
        binding.kind === 'kept' &&
        binding.pageSourceKey !== pageSourceKey
      ) {
        binding = { kind: 'page', revision };
      }
      sourceBindingRef.current = binding;
      if (binding.kind === 'page') return current.source;
      return (await readSavedSnapshot(layout))?.source ?? current.source;
    },
    [readSavedSnapshot],
  );

  /** The chart state as the open layout would save it. */
  const captureSnapshot = useCallback(
    async (
      state: ITradingViewNativeLayouts,
    ): Promise<ITradingViewNativeLayoutSnapshot> => {
      const layoutSource = await getLayoutSource(state);
      const indicatorPanes =
        await readTradingViewNativeLayoutIndicatorPanes(namespace);
      const current = latest.current;
      return {
        version: 1,
        chartSettings: normalizeTradingViewNativeChartSettings(
          current.chartSettings,
        ),
        indicatorSettings: normalizeTradingViewNativeIndicatorSettings(
          current.indicatorSettings,
        ),
        intervals: readTradingViewNativeIntervalSnapshot(namespace),
        indicatorPanes,
        source: layoutSource,
        ...(current.multiChart
          ? {
              multiChart: getTradingViewNativeLayoutMultiChart(
                current.multiChart.layout,
              ),
            }
          : {}),
      };
    },
    [getLayoutSource, namespace],
  );

  const getSummary = useCallback(
    (snapshot: ITradingViewNativeLayoutSnapshot) =>
      getTradingViewNativeLayoutSnapshotSummary({
        getSourceLabel: latest.current.getControllerSourceLabel,
        namespace,
        snapshot,
      }),
    [namespace],
  );

  // Atom setters may settle once bg has the value; waiting for that and the
  // store keeps each step of a flow ordered after the one before. Only what
  // the step changed is stored, so other pages' changes stay.
  const updateLayouts = useCallback(
    async (
      update: (current: ITradingViewNativeLayouts) => ITradingViewNativeLayouts,
    ) => {
      const step: { changes?: ITradingViewNativeLayoutsChanges } = {};
      const shown = setStoredLayouts((current) => {
        const previous = normalizeTradingViewNativeLayouts(current);
        const next = update(previous);
        step.changes = getTradingViewNativeLayoutsChanges(previous, next);
        return next;
      });
      // The service hears of the step as the atom takes it, so layouts it
      // reads back meanwhile, after another tab's save, keep the step.
      const stored = step.changes
        ? backgroundApiProxy.serviceTradingViewNativeLayouts.saveLayoutChanges(
            namespace,
            step.changes,
          )
        : undefined;
      await Promise.resolve(shown);
      // What storage holds after the step, which it can turn down in part.
      return stored;
    },
    [namespace, setStoredLayouts],
  );

  const saveSnapshot = useCallback(
    async (layoutId: string, snapshot: ITradingViewNativeLayoutSnapshot) => {
      const updatedAt = Date.now();
      await writeTradingViewNativeLayoutSnapshot(namespace, layoutId, snapshot);
      savedRef.current = { layoutId, updatedAt, snapshot };
      drawingsChangedRef.current = false;
      const { interval, symbols } = await getSummary(snapshot);
      await updateLayouts((current) =>
        updateTradingViewNativeLayout(current, layoutId, {
          updatedAt,
          symbols,
          interval,
        }),
      );
    },
    [getSummary, namespace, updateLayouts],
  );

  /**
   * Whether the open layout has changes it has not saved: its chart state
   * differs from its snapshot, or its drawings were edited since.
   */
  const hasUnsavedChanges = useCallback(
    async (
      layout: ITradingViewNativeLayoutSummary,
      snapshot: ITradingViewNativeLayoutSnapshot,
    ) => {
      const saved = await readSavedSnapshot(layout);
      if (!saved || getSignature(saved) !== getSignature(snapshot)) {
        return true;
      }
      return hasTradingViewNativeLayoutDrawingChanges(namespace, layout.id);
    },
    [getSignature, namespace, readSavedSnapshot],
  );

  /** Saves the open layout as it is on screen, its drawings included. */
  const saveOpenLayout = useCallback(
    async (state: ITradingViewNativeLayouts) => {
      const { id } = getActiveTradingViewNativeLayout(state);
      await saveSnapshot(id, await captureSnapshot(state));
      await clearTradingViewNativeLayoutDrawingChanges(namespace, id);
      if (mountedRef.current) setIsDirty(false);
    },
    [captureSnapshot, namespace, saveSnapshot],
  );

  // Saves the open layout as it changes, or works out whether it has unsaved
  // changes while autosave is off.
  const evaluate = useCallback(
    () =>
      runExclusive(() =>
        takeTurn(async (state) => {
          const layout = getActiveTradingViewNativeLayout(state);
          const snapshot = await captureSnapshot(state);
          const saved = await readSavedSnapshot(layout);
          const changed =
            !saved || getSignature(saved) !== getSignature(snapshot);
          if (state.autoSave || !saved) {
            // A layout with nothing saved yet, e.g. the default one the first
            // time, keeps what is on screen.
            if (changed || drawingsChangedRef.current) {
              await saveSnapshot(layout.id, snapshot);
            }
            if (mountedRef.current) setIsDirty(false);
            return;
          }
          const dirty =
            changed ||
            (await hasTradingViewNativeLayoutDrawingChanges(
              namespace,
              layout.id,
            ));
          if (mountedRef.current) setIsDirty(dirty);
        }),
      ),
    [
      captureSnapshot,
      getSignature,
      namespace,
      readSavedSnapshot,
      runExclusive,
      saveSnapshot,
      takeTurn,
    ],
  );

  const evaluateTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scheduleEvaluate = useCallback(() => {
    clearTimeout(evaluateTimerRef.current);
    evaluateTimerRef.current = setTimeout(() => {
      void evaluate();
    }, EVALUATE_DELAY_MS);
  }, [evaluate]);
  useEffect(() => () => clearTimeout(evaluateTimerRef.current), []);

  const activeLayoutId = activeLayout.id;
  const { autoSave, revision } = layouts;
  useEffect(() => {
    scheduleEvaluate();
  }, [
    activeLayoutId,
    autoSave,
    chartSettings,
    indicatorSettings,
    multiChartLayout,
    revision,
    scheduleEvaluate,
    sourceKey,
  ]);
  // A save of the open layout, e.g. by another page, is the baseline of its
  // unsaved changes. With autosave there are none, and evaluating would only
  // save this page's state over the other page's, which then saves its own.
  const savedAt = autoSave ? undefined : activeLayout.updatedAt;
  useEffect(() => {
    if (savedAt !== undefined) scheduleEvaluate();
  }, [savedAt, scheduleEvaluate]);
  useEffect(
    () =>
      subscribeTradingViewNativeIntervalChanges((intervalNamespace) => {
        if (
          isTradingViewNativeLayoutIntervalNamespace(
            namespace,
            intervalNamespace,
          )
        ) {
          scheduleEvaluate();
        }
      }),
    [namespace, scheduleEvaluate],
  );
  useEffect(
    () =>
      observeChartLocalStorageWrites({
        afterWrite: (key) => {
          if (isTradingViewNativeLayoutIndicatorPaneKey(key, namespace)) {
            scheduleEvaluate();
          } else if (
            isTradingViewNativeLayoutDrawingKey(
              key,
              namespace,
              getActiveTradingViewNativeLayout(latest.current.layouts).id,
            )
          ) {
            drawingsChangedRef.current = true;
            scheduleEvaluate();
          }
        },
      }),
    [namespace, scheduleEvaluate],
  );

  /**
   * Leaves the open layout before another one opens: saves it with autosave
   * or as the user answered, or drops its unsaved drawings. False while the
   * user has to be asked about its unsaved changes first.
   */
  const leaveOpenLayout = useCallback(
    async (
      state: ITradingViewNativeLayouts,
      answer?: Exclude<ITradingViewNativeLayoutUnsavedChoice, 'cancel'>,
    ) => {
      const layout = getActiveTradingViewNativeLayout(state);
      if (answer === 'discard') {
        await discardTradingViewNativeLayoutDrawingChanges(
          namespace,
          layout.id,
        );
        return true;
      }
      if (state.autoSave || answer) {
        await saveOpenLayout(state);
        return true;
      }
      return !(await hasUnsavedChanges(layout, await captureSnapshot(state)));
    },
    [captureSnapshot, hasUnsavedChanges, namespace, saveOpenLayout],
  );

  /** Writes a layout's snapshot back as the chart state and opens it. */
  const applyLayout = useCallback(
    async (
      layoutId: string,
      snapshot: ITradingViewNativeLayoutSnapshot,
      updatedAt: number | undefined,
    ): Promise<IOpenedLayout> => {
      setBusy(true);
      await Promise.resolve(setChartSettings(snapshot.chartSettings));
      await Promise.resolve(setIndicatorSettings(snapshot.indicatorSettings));
      await writeTradingViewNativeIntervalSnapshot(
        namespace,
        snapshot.intervals,
      );
      await writeTradingViewNativeLayoutIndicatorPanes(
        namespace,
        snapshot.indicatorPanes,
      );
      const current = latest.current;
      if (current.multiChart) {
        const nextMultiChart =
          snapshot.multiChart ?? createTradingViewNativeMultiChartLayout();
        await current.multiChart.replaceLayout(nextMultiChart);
        current.multiChart.onSelectedPanelIdChange?.(
          getTradingViewNativeMultiChartSourceOwnerPanelId(nextMultiChart),
        );
      }
      savedRef.current = { layoutId, updatedAt, snapshot };
      drawingsChangedRef.current = false;
      // The layout opens in the turn its state is written in: the pages and
      // tabs sharing the chart state hold it under the layout left until
      // then, and the next turn is theirs.
      let openedRevision = 0;
      await updateLayouts((state) => {
        const next = openTradingViewNativeLayout(state, layoutId, Date.now());
        openedRevision = next.revision;
        return next;
      });
      return {
        revision: openedRevision,
        source: snapshot.source,
        pageSourceKey: getTradingViewNativeSourceKey(current.source),
      };
    },
    [namespace, setBusy, setChartSettings, setIndicatorSettings, updateLayouts],
  );

  /**
   * Leaves the open layout for the one `enter` opens, then switches the page
   * to its symbol. The user is asked about unsaved changes between two turns,
   * and the second one starts over: a layout another page opened meanwhile is
   * not this flow's to leave, and `canEnter` is asked again before anything
   * is saved or dropped, e.g. for a layout another page deleted meanwhile.
   */
  const switchLayout = useCallback(
    (
      canEnter: (state: ITradingViewNativeLayouts) => boolean,
      enter: (state: ITradingViewNativeLayouts) => Promise<IOpenedLayout>,
    ) =>
      runExclusive(async () => {
        const startRevision = latest.current.layouts.revision;
        const turn = (
          answer?: Exclude<ITradingViewNativeLayoutUnsavedChoice, 'cancel'>,
        ) =>
          takeTurn(async (state) => {
            if (!canEnter(state)) return undefined;
            return (await leaveOpenLayout(state, answer))
              ? { opened: await enter(state) }
              : { unsaved: getActiveTradingViewNativeLayout(state) };
          }, startRevision);
        try {
          let result = await turn();
          if (result?.unsaved) {
            // Loads with the first prompt rather than with the charts.
            const { confirmTradingViewNativeLayoutUnsavedChanges } =
              await import('./tradingViewNativeLayoutDialogs');
            const answer = await confirmTradingViewNativeLayoutUnsavedChanges({
              intl,
              name: latest.current.getLayoutName(result.unsaved),
            });
            result = answer === 'cancel' ? undefined : await turn(answer);
          }
          const opened = result?.opened;
          if (!opened) return;
          // After the turn: the switch can take a request, and the layout is
          // open already for the pages and tabs sharing the chart state.
          const current = latest.current;
          if (current.onSourceChange && opened.source) {
            // Asked for the symbol on screen too: a switch still on its way,
            // e.g. one a panel of the replaced split view asked for, gives
            // way to it. A symbol that cannot be shown any more, e.g. a
            // delisted pair, leaves the page on its own.
            await current.onSourceChange(opened.source).catch(() => false);
          }
          // The layout keeps its symbol until the page moves from the one it
          // showed before: to this one, or to another the user picked since.
          // Without the switch, e.g. after a failed request, it stays.
          sourceBindingRef.current = opened.source
            ? {
                kind: 'kept',
                revision: opened.revision,
                pageSourceKey: opened.pageSourceKey,
              }
            : { kind: 'page', revision: opened.revision };
          if (mountedRef.current) setIsDirty(false);
        } finally {
          setBusy(false);
        }
      }),
    [intl, leaveOpenLayout, runExclusive, setBusy, takeTurn],
  );

  const openLayout = useCallback(
    (id: string) =>
      switchLayout(
        (state) =>
          getActiveTradingViewNativeLayout(state).id !== id &&
          getTradingViewNativeLayoutList(state).some(
            (layout) => layout.id === id,
          ),
        async (state) =>
          applyLayout(
            id,
            (await readTradingViewNativeLayoutSnapshot(namespace, id)) ??
              createTradingViewNativeLayoutSnapshot({
                hasMultiChart: Boolean(latest.current.multiChart),
                namespace,
                source: latest.current.source,
              }),
            getLayoutUpdatedAt(state, id),
          ),
      ),
    [applyLayout, namespace, switchLayout],
  );

  const createLayout = useCallback(
    (name: string) =>
      switchLayout(
        () => true,
        async () => {
          const id = generateUUID();
          const now = Date.now();
          const snapshot = createTradingViewNativeLayoutSnapshot({
            hasMultiChart: Boolean(latest.current.multiChart),
            namespace,
            source: latest.current.source,
          });
          await writeTradingViewNativeLayoutSnapshot(namespace, id, snapshot);
          const summary = await getSummary(snapshot);
          await updateLayouts((state) =>
            addTradingViewNativeLayout(state, {
              id,
              name: getTradingViewNativeLayoutStoredName({
                defaultName: defaultLayoutName,
                id,
                name,
              }),
              createdAt: now,
              updatedAt: now,
              ...summary,
            }),
          );
          return applyLayout(id, snapshot, now);
        },
      ),
    [
      applyLayout,
      defaultLayoutName,
      getSummary,
      namespace,
      switchLayout,
      updateLayouts,
    ],
  );

  const copyLayout = useCallback(
    (name: string) =>
      runExclusive(async () => {
        try {
          await takeTurn(async (state) => {
            const from = getActiveTradingViewNativeLayout(state);
            const id = generateUUID();
            const now = Date.now();
            setBusy(true);
            const snapshot = await captureSnapshot(state);
            const isDirtyCopy =
              !state.autoSave && (await hasUnsavedChanges(from, snapshot));
            // The copy takes the chart as it is, unsaved changes and the
            // symbol on screen included; the original keeps the symbol it
            // saved.
            const copy = { ...snapshot, source: latest.current.source };
            await writeTradingViewNativeLayoutSnapshot(namespace, id, copy);
            await copyTradingViewNativeLayoutDrawings({
              fromLayoutId: from.id,
              namespace,
              toLayoutId: id,
            });
            if (state.autoSave) {
              await saveSnapshot(from.id, snapshot);
            } else if (isDirtyCopy) {
              // The original goes back to what it saved last; its unsaved
              // drawings now belong to the copy.
              await discardTradingViewNativeLayoutDrawingChanges(
                namespace,
                from.id,
              );
            }
            const summary = await getSummary(copy);
            let openedRevision = 0;
            await updateLayouts((current) => {
              const next = openTradingViewNativeLayout(
                addTradingViewNativeLayout(current, {
                  id,
                  name: getTradingViewNativeLayoutStoredName({
                    defaultName: defaultLayoutName,
                    id,
                    name,
                  }),
                  createdAt: now,
                  updatedAt: now,
                  ...summary,
                }),
                id,
                now,
              );
              openedRevision = next.revision;
              return next;
            });
            sourceBindingRef.current = {
              kind: 'page',
              revision: openedRevision,
            };
            savedRef.current = { layoutId: id, updatedAt: now, snapshot: copy };
            drawingsChangedRef.current = false;
            if (mountedRef.current) setIsDirty(false);
          });
        } finally {
          setBusy(false);
        }
      }),
    [
      captureSnapshot,
      defaultLayoutName,
      getSummary,
      hasUnsavedChanges,
      namespace,
      runExclusive,
      saveSnapshot,
      setBusy,
      takeTurn,
      updateLayouts,
    ],
  );

  const save = useCallback(
    () =>
      runExclusive(() =>
        takeTurn(async (state) => {
          await saveOpenLayout(state);
          Toast.success({
            title: intl.formatMessage({
              id: ETranslations.feedback_change_saved,
            }),
          });
        }),
      ),
    [intl, runExclusive, saveOpenLayout, takeTurn],
  );

  const setAutoSave = useCallback(
    (enabled: boolean) =>
      runExclusive(() =>
        takeTurn(async (state) => {
          // Turned on, the layout saves what is on screen at once.
          if (enabled) await saveOpenLayout(state);
          await updateLayouts((current) => ({ ...current, autoSave: enabled }));
        }),
      ),
    [runExclusive, saveOpenLayout, takeTurn, updateLayouts],
  );

  // Changes no chart state, so it waits for no turn.
  const renameLayout = useCallback(
    (id: string, name: string) =>
      runExclusive(async () => {
        await updateLayouts((state) =>
          updateTradingViewNativeLayout(state, id, {
            name: getTradingViewNativeLayoutStoredName({
              defaultName: defaultLayoutName,
              id,
              name,
            }),
          }),
        );
      }),
    [defaultLayoutName, runExclusive, updateLayouts],
  );

  // Once per namespace: older builds stored default names as shown. In a
  // turn, so from the names as stored, and asked again there whether it is
  // done: a page that waited for another one's turn has nothing left to do,
  // and stores no name over one given since. It changes no chart state, so
  // unlike `takeTurn` it also runs when another page opened a layout meanwhile:
  // left to the next mount, it could migrate a name given here since.
  useEffect(() => {
    let stage: 'readMarker' | 'readList' | 'saveList' | 'writeMarker' =
      'readMarker';
    const isMigrated = () =>
      isTradingViewNativeLayoutLegacyDefaultNamesMigrated(namespace);
    void runExclusive(async () => {
      if (await isMigrated()) return;
      await runTurn(namespace, async () => {
        if (await isMigrated()) return;
        stage = 'readList';
        const state = normalizeTradingViewNativeLayouts(
          await backgroundApiProxy.serviceTradingViewNativeLayouts.loadLayouts(
            namespace,
          ),
        );
        if (migrateTradingViewNativeLayoutLegacyDefaultNames(state) !== state) {
          stage = 'saveList';
          await updateLayouts(migrateTradingViewNativeLayoutLegacyDefaultNames);
        }
        stage = 'writeMarker';
        await markTradingViewNativeLayoutLegacyDefaultNamesMigrated(namespace);
      });
    }).catch((error: unknown) => {
      // The page goes on as it is; the next one to mount tries again.
      defaultLogger.app.error.log(
        `[TradingViewNativeLayouts] default names migration failed: ${stringUtils.stableStringify(
          {
            version: TRADING_VIEW_NATIVE_LAYOUT_DEFAULT_NAMES_MIGRATION_VERSION,
            namespace,
            stage,
            error: pick(toPlainErrorObject(error), [
              'name',
              'className',
              'code',
            ]),
          },
        )}`,
      );
    });
  }, [namespace, runExclusive, updateLayouts]);

  const deleteLayout = useCallback(
    (id: string) =>
      runExclusive(() =>
        takeTurn(async (state) => {
          if (!canDeleteTradingViewNativeLayout(state, id)) return;
          const stored = await updateLayouts((current) =>
            deleteTradingViewNativeLayout(current, id),
          );
          // Without Web Locks turns can overlap: storage then keeps a layout
          // another page opened meanwhile, and with it its snapshot and
          // drawings.
          if (stored?.layouts.some((layout) => layout.id === id)) return;
          await deleteTradingViewNativeLayoutStorage(namespace, id);
        }),
      ),
    [namespace, runExclusive, takeTurn, updateLayouts],
  );

  const controller = useMemo<ITradingViewNativeLayoutsController>(
    () => ({
      namespace,
      layouts,
      activeLayout,
      defaultLayoutName,
      getLayoutName,
      getSourceLabel: getControllerSourceLabel,
      isDirty: !layouts.autoSave && isDirty,
      isBusy,
      save,
      setAutoSave,
      openLayout,
      createLayout,
      copyLayout,
      renameLayout,
      deleteLayout,
      chartSettle,
    }),
    [
      activeLayout,
      chartSettle,
      copyLayout,
      createLayout,
      defaultLayoutName,
      deleteLayout,
      getControllerSourceLabel,
      getLayoutName,
      isBusy,
      isDirty,
      layouts,
      namespace,
      openLayout,
      renameLayout,
      save,
      setAutoSave,
    ],
  );

  useEffect(() => {
    onControllerChange(controller);
  }, [controller, onControllerChange]);

  return null;
}

// The provider renders again for each controller it receives; the flows only
// for the page's own changes.
export const TradingViewNativeLayoutsManager = memo(
  TradingViewNativeLayoutsManagerView,
);
