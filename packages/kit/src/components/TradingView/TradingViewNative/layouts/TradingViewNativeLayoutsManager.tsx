import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Stack, Toast } from '@onekeyhq/components';
import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { createTradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayouts,
  ITradingViewNativeLayoutsChanges,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import { TradingViewChartLoadingMask } from '../../TradingViewChartLoadingMask';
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
  getTradingViewNativeLayoutsChanges,
  normalizeTradingViewNativeLayoutName,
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
  clearTradingViewNativeLayoutDrawingChanges,
  copyTradingViewNativeLayoutDrawings,
  deleteTradingViewNativeLayoutStorage,
  discardTradingViewNativeLayoutDrawingChanges,
  hasTradingViewNativeLayoutDrawingChanges,
  isTradingViewNativeLayoutDrawingKey,
  isTradingViewNativeLayoutIndicatorPaneKey,
  readTradingViewNativeLayoutIndicatorPanes,
  readTradingViewNativeLayoutSnapshot,
  writeTradingViewNativeLayoutIndicatorPanes,
  writeTradingViewNativeLayoutSnapshot,
} from './layoutStorage';
import { useTradingViewNativeLayouts } from './useTradingViewNativeLayouts';

import type { ITradingViewNativeLayoutSnapshot } from './layoutSnapshot';
import type { ITradingViewNativeLayoutsController } from './TradingViewNativeLayoutsContext';
import type { ITradingViewNativeLayoutsProviderProps } from './TradingViewNativeLayoutsProvider';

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
   * Receives what the page shows in place of its charts while a layout is
   * written back, or null to show them again.
   */
  onPlaceholderChange: (placeholder: ReactNode) => void;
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

function getLayoutUpdatedAt(layouts: ITradingViewNativeLayouts, id: string) {
  return getTradingViewNativeLayoutList(layouts).find(
    (layout) => layout.id === id,
  )?.updatedAt;
}

// The charts leave while a layout's state is written back, so none of them
// saves its old state over it; they remount on the new one.
const BUSY_PLACEHOLDER = (
  <Stack
    flex={1}
    width="100%"
    height="100%"
    minHeight={0}
    position="relative"
    testID="trading-view-native-layout-loading"
  >
    <TradingViewChartLoadingMask />
  </Stack>
);

/**
 * The flows of TradingViewNativeLayoutsProvider: what each layout saves,
 * opening, copying and deleting them. It renders nothing; the provider shows
 * the page's charts and hands them the controller.
 */
function TradingViewNativeLayoutsManagerView({
  getSourceLabel,
  multiChart,
  namespace,
  onControllerChange,
  onPlaceholderChange,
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
    onPlaceholderChange,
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
    onPlaceholderChange,
    onSourceChange,
    source,
  };

  const [isBusy, setIsBusy] = useState(false);
  const busyRef = useRef(false);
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

  // Layout flows run one at a time: each starts from what the one before
  // left, e.g. a save never lands between reading and replacing a layout.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());
  const runExclusive = useCallback(<T,>(task: () => Promise<T>) => {
    const run = queueRef.current.then(task, task);
    queueRef.current = run.catch(() => undefined);
    return run;
  }, []);

  const setBusy = useCallback((busy: boolean) => {
    busyRef.current = busy;
    if (mountedRef.current) {
      setIsBusy(busy);
      latest.current.onPlaceholderChange(busy ? BUSY_PLACEHOLDER : null);
    }
  }, []);

  const getSignature = useCallback(
    (snapshot: ITradingViewNativeLayoutSnapshot) =>
      getTradingViewNativeLayoutSnapshotSignature(snapshot, {
        includeSource: Boolean(latest.current.onSourceChange),
      }),
    [],
  );

  // Read again once the layout was saved since, e.g. by another page.
  const readSavedSnapshot = useCallback(
    async (layoutId: string) => {
      const updatedAt = getLayoutUpdatedAt(latest.current.layouts, layoutId);
      const cached = savedRef.current;
      if (
        cached?.layoutId === layoutId &&
        updatedAt !== undefined &&
        cached.updatedAt === updatedAt
      ) {
        return cached.snapshot;
      }
      const snapshot = await readTradingViewNativeLayoutSnapshot(
        namespace,
        layoutId,
      );
      savedRef.current = { layoutId, updatedAt, snapshot };
      return snapshot;
    },
    [namespace],
  );

  /** The symbol the open layout saves: see ISourceBinding. */
  const getLayoutSource = useCallback(
    async (layoutId: string) => {
      const current = latest.current;
      if (!current.onSourceChange) return current.source;
      const { revision } = current.layouts;
      const pageSourceKey = getTradingViewNativeSourceKey(current.source);
      let binding = sourceBindingRef.current;
      if (binding?.revision !== revision) {
        // Nothing known yet, e.g. on mounting, or another page opened a
        // layout since: the page's symbol is the layout's when it saved it.
        const saved = await readSavedSnapshot(layoutId);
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
      return (await readSavedSnapshot(layoutId))?.source ?? current.source;
    },
    [readSavedSnapshot],
  );

  const captureSnapshot = useCallback(
    async (layoutId: string): Promise<ITradingViewNativeLayoutSnapshot> => {
      const layoutSource = await getLayoutSource(layoutId);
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
    async (layoutId: string, snapshot: ITradingViewNativeLayoutSnapshot) => {
      const saved = await readSavedSnapshot(layoutId);
      if (!saved || getSignature(saved) !== getSignature(snapshot)) {
        return true;
      }
      return hasTradingViewNativeLayoutDrawingChanges(namespace, layoutId);
    },
    [getSignature, namespace, readSavedSnapshot],
  );

  // Saves the open layout as it changes, or works out whether it has unsaved
  // changes while autosave is off.
  const evaluate = useCallback(
    () =>
      runExclusive(async () => {
        if (busyRef.current) return;
        const state = latest.current.layouts;
        const layoutId = getActiveTradingViewNativeLayout(state).id;
        const snapshot = await captureSnapshot(layoutId);
        const saved = await readSavedSnapshot(layoutId);
        if (
          busyRef.current ||
          getActiveTradingViewNativeLayout(latest.current.layouts).id !==
            layoutId
        ) {
          return;
        }
        const changed =
          !saved || getSignature(saved) !== getSignature(snapshot);
        if (state.autoSave || !saved) {
          // A layout with nothing saved yet, e.g. the default one the first
          // time, keeps what is on screen.
          if (changed || drawingsChangedRef.current) {
            await saveSnapshot(layoutId, snapshot);
          }
          if (mountedRef.current) setIsDirty(false);
          return;
        }
        const dirty =
          changed ||
          (await hasTradingViewNativeLayoutDrawingChanges(namespace, layoutId));
        if (mountedRef.current) setIsDirty(dirty);
      }),
    [
      captureSnapshot,
      getSignature,
      namespace,
      readSavedSnapshot,
      runExclusive,
      saveSnapshot,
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
   * Leaves the open layout for another one: saves it with autosave, or asks
   * what to do with its unsaved changes. False when the user stays.
   */
  const leaveActiveLayout = useCallback(async () => {
    const state = latest.current.layouts;
    const layout = getActiveTradingViewNativeLayout(state);
    const snapshot = await captureSnapshot(layout.id);
    if (state.autoSave) {
      await saveSnapshot(layout.id, snapshot);
      return true;
    }
    if (!(await hasUnsavedChanges(layout.id, snapshot))) return true;
    // Loads with the first prompt rather than with the charts.
    const { confirmTradingViewNativeLayoutUnsavedChanges } =
      await import('./tradingViewNativeLayoutDialogs');
    const choice = await confirmTradingViewNativeLayoutUnsavedChanges({
      intl,
      name: latest.current.getLayoutName(layout),
    });
    if (choice === 'cancel') return false;
    // The prompt can stay open for long. A layout another page opened
    // meanwhile is not this one to leave any more.
    const now = latest.current.layouts;
    if (
      getActiveTradingViewNativeLayout(now).id !== layout.id ||
      now.revision !== state.revision
    ) {
      return false;
    }
    if (choice === 'save') {
      // As it is now: the pages sharing the chart state may have changed it
      // while the prompt was open.
      await saveSnapshot(layout.id, await captureSnapshot(layout.id));
      await clearTradingViewNativeLayoutDrawingChanges(namespace, layout.id);
    } else {
      await discardTradingViewNativeLayoutDrawingChanges(namespace, layout.id);
    }
    return true;
  }, [captureSnapshot, hasUnsavedChanges, intl, namespace, saveSnapshot]);

  /** Writes a layout's snapshot back as the chart state and opens it. */
  const applyLayout = useCallback(
    async (
      layoutId: string,
      snapshot: ITradingViewNativeLayoutSnapshot,
      updatedAt = getLayoutUpdatedAt(latest.current.layouts, layoutId),
    ) => {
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
      const pageSourceKey = getTradingViewNativeSourceKey(current.source);
      savedRef.current = { layoutId, updatedAt, snapshot };
      drawingsChangedRef.current = false;
      // The layout opens as soon as its state is written, before the page
      // switches symbols, which can take a request. Until it is open, the
      // pages and tabs sharing the chart state hold it under the layout
      // left, and their autosave would save it there.
      let openedRevision = 0;
      await updateLayouts((state) => {
        const next = openTradingViewNativeLayout(state, layoutId, Date.now());
        openedRevision = next.revision;
        return next;
      });
      if (current.onSourceChange && snapshot.source) {
        // Asked for the symbol on screen too: a switch still on its way, e.g.
        // one a panel of the replaced split view asked for, gives way to it.
        // A symbol that cannot be shown any more, e.g. a delisted pair,
        // leaves the page on its own.
        await current.onSourceChange(snapshot.source).catch(() => false);
      }
      // The layout keeps its symbol until the page moves from the one it
      // showed before: to this one, or to another the user picked since.
      // Without the switch, e.g. after a failed request, it stays.
      sourceBindingRef.current = snapshot.source
        ? { kind: 'kept', revision: openedRevision, pageSourceKey }
        : { kind: 'page', revision: openedRevision };
      if (mountedRef.current) setIsDirty(false);
    },
    [namespace, setChartSettings, setIndicatorSettings, updateLayouts],
  );

  const openLayout = useCallback(
    (id: string) =>
      runExclusive(async () => {
        const state = latest.current.layouts;
        if (
          getActiveTradingViewNativeLayout(state).id === id ||
          !getTradingViewNativeLayoutList(state).some(
            (layout) => layout.id === id,
          )
        ) {
          return;
        }
        if (!(await leaveActiveLayout())) return;
        // Another page may have deleted it while this one asked what to do
        // with its unsaved changes.
        if (
          !getTradingViewNativeLayoutList(latest.current.layouts).some(
            (layout) => layout.id === id,
          )
        ) {
          return;
        }
        const snapshot =
          (await readTradingViewNativeLayoutSnapshot(namespace, id)) ??
          createTradingViewNativeLayoutSnapshot({
            hasMultiChart: Boolean(latest.current.multiChart),
            namespace,
            source: latest.current.source,
          });
        setBusy(true);
        try {
          await applyLayout(id, snapshot);
        } finally {
          setBusy(false);
        }
      }),
    [applyLayout, leaveActiveLayout, namespace, runExclusive, setBusy],
  );

  const createLayout = useCallback(
    (name: string) =>
      runExclusive(async () => {
        if (!(await leaveActiveLayout())) return;
        const id = generateUUID();
        const now = Date.now();
        const snapshot = createTradingViewNativeLayoutSnapshot({
          hasMultiChart: Boolean(latest.current.multiChart),
          namespace,
          source: latest.current.source,
        });
        setBusy(true);
        try {
          await writeTradingViewNativeLayoutSnapshot(namespace, id, snapshot);
          const summary = await getSummary(snapshot);
          await updateLayouts((state) =>
            addTradingViewNativeLayout(state, {
              id,
              name: normalizeTradingViewNativeLayoutName(name),
              createdAt: now,
              updatedAt: now,
              ...summary,
            }),
          );
          await applyLayout(id, snapshot, now);
        } finally {
          setBusy(false);
        }
      }),
    [
      applyLayout,
      getSummary,
      leaveActiveLayout,
      namespace,
      runExclusive,
      setBusy,
      updateLayouts,
    ],
  );

  const copyLayout = useCallback(
    (name: string) =>
      runExclusive(async () => {
        const state = latest.current.layouts;
        const fromId = getActiveTradingViewNativeLayout(state).id;
        const id = generateUUID();
        const now = Date.now();
        setBusy(true);
        try {
          const snapshot = await captureSnapshot(fromId);
          const isDirtyCopy =
            !state.autoSave && (await hasUnsavedChanges(fromId, snapshot));
          // The copy takes the chart as it is, unsaved changes and the symbol
          // on screen included; the original keeps the symbol it saved.
          const copy = { ...snapshot, source: latest.current.source };
          await writeTradingViewNativeLayoutSnapshot(namespace, id, copy);
          await copyTradingViewNativeLayoutDrawings({
            fromLayoutId: fromId,
            namespace,
            toLayoutId: id,
          });
          if (state.autoSave) {
            await saveSnapshot(fromId, snapshot);
          } else if (isDirtyCopy) {
            // The original goes back to what it saved last; its unsaved
            // drawings now belong to the copy.
            await discardTradingViewNativeLayoutDrawingChanges(
              namespace,
              fromId,
            );
          }
          const summary = await getSummary(copy);
          let openedRevision = 0;
          await updateLayouts((current) => {
            const next = openTradingViewNativeLayout(
              addTradingViewNativeLayout(current, {
                id,
                name: normalizeTradingViewNativeLayoutName(name),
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
          sourceBindingRef.current = { kind: 'page', revision: openedRevision };
          savedRef.current = { layoutId: id, updatedAt: now, snapshot: copy };
          drawingsChangedRef.current = false;
          if (mountedRef.current) setIsDirty(false);
        } finally {
          setBusy(false);
        }
      }),
    [
      captureSnapshot,
      getSummary,
      hasUnsavedChanges,
      namespace,
      runExclusive,
      saveSnapshot,
      setBusy,
      updateLayouts,
    ],
  );

  const save = useCallback(
    () =>
      runExclusive(async () => {
        const layoutId = getActiveTradingViewNativeLayout(
          latest.current.layouts,
        ).id;
        await saveSnapshot(layoutId, await captureSnapshot(layoutId));
        await clearTradingViewNativeLayoutDrawingChanges(namespace, layoutId);
        if (mountedRef.current) setIsDirty(false);
        Toast.success({
          title: intl.formatMessage({
            id: ETranslations.feedback_change_saved,
          }),
        });
      }),
    [captureSnapshot, intl, namespace, runExclusive, saveSnapshot],
  );

  const setAutoSave = useCallback(
    (enabled: boolean) =>
      runExclusive(async () => {
        if (enabled) {
          // Turned on, the layout saves what is on screen at once.
          const layoutId = getActiveTradingViewNativeLayout(
            latest.current.layouts,
          ).id;
          await saveSnapshot(layoutId, await captureSnapshot(layoutId));
          await clearTradingViewNativeLayoutDrawingChanges(namespace, layoutId);
          if (mountedRef.current) setIsDirty(false);
        }
        await updateLayouts((state) => ({ ...state, autoSave: enabled }));
      }),
    [captureSnapshot, namespace, runExclusive, saveSnapshot, updateLayouts],
  );

  const renameLayout = useCallback(
    (id: string, name: string) =>
      runExclusive(async () => {
        await updateLayouts((state) =>
          updateTradingViewNativeLayout(state, id, {
            name: normalizeTradingViewNativeLayoutName(name),
          }),
        );
      }),
    [runExclusive, updateLayouts],
  );

  const deleteLayout = useCallback(
    (id: string) =>
      runExclusive(async () => {
        if (!canDeleteTradingViewNativeLayout(latest.current.layouts, id)) {
          return;
        }
        const stored = await updateLayouts((state) =>
          deleteTradingViewNativeLayout(state, id),
        );
        // Storage keeps a layout another page opened meanwhile, and with it
        // its snapshot and drawings.
        if (stored?.layouts.some((layout) => layout.id === id)) return;
        await deleteTradingViewNativeLayoutStorage(namespace, id);
      }),
    [namespace, runExclusive, updateLayouts],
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
    }),
    [
      activeLayout,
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
