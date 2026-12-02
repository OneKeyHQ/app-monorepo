import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { Stack, Toast } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { generateUUID } from '@onekeyhq/shared/src/utils/miscUtils';
import { createTradingViewNativeMultiChartLayout } from '@onekeyhq/shared/types/tradingViewNative';
import type {
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayouts,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import { TradingViewChartLoadingMask } from '../../TradingViewChartLoadingMask';
import { observeChartLocalStorageWrites } from '../chartLocalStorage';
import { normalizeTradingViewNativeChartSettings } from '../chartSettingsAdapter';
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
  getTradingViewNativeSourceLabel,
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
import { confirmTradingViewNativeLayoutUnsavedChanges } from './tradingViewNativeLayoutDialogs';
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
  snapshot: ITradingViewNativeLayoutSnapshot | undefined;
};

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
  const [storedLayouts, setStoredLayouts] =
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
  const busyRef = useRef(false);
  const [isDirty, setIsDirty] = useState(false);
  // The open layout's snapshot from its last save, once read.
  const savedRef = useRef<ISavedSnapshot | null>(null);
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

  const placeholderChangeRef = useRef(onPlaceholderChange);
  placeholderChangeRef.current = onPlaceholderChange;
  const setBusy = useCallback((busy: boolean) => {
    busyRef.current = busy;
    if (mountedRef.current) {
      setIsBusy(busy);
      placeholderChangeRef.current(busy ? BUSY_PLACEHOLDER : null);
    }
  }, []);

  const captureSnapshot =
    useCallback(async (): Promise<ITradingViewNativeLayoutSnapshot> => {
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
        indicatorPanes:
          await readTradingViewNativeLayoutIndicatorPanes(namespace),
        source: current.source,
        ...(current.multiChart
          ? {
              multiChart: getTradingViewNativeLayoutMultiChart(
                current.multiChart.layout,
              ),
            }
          : {}),
      };
    }, [namespace]);

  const getSignature = useCallback(
    (snapshot: ITradingViewNativeLayoutSnapshot) =>
      getTradingViewNativeLayoutSnapshotSignature(snapshot, {
        includeSource: Boolean(latest.current.onSourceChange),
      }),
    [],
  );

  const readSavedSnapshot = useCallback(
    async (layoutId: string) => {
      if (savedRef.current?.layoutId === layoutId) {
        return savedRef.current.snapshot;
      }
      const snapshot = await readTradingViewNativeLayoutSnapshot(
        namespace,
        layoutId,
      );
      savedRef.current = { layoutId, snapshot };
      return snapshot;
    },
    [namespace],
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

  // Persisted atom setters may settle once bg has the value; waiting for that
  // keeps each step of a flow ordered after the one before.
  const updateLayouts = useCallback(
    async (
      update: (current: ITradingViewNativeLayouts) => ITradingViewNativeLayouts,
    ) => {
      await Promise.resolve(
        setStoredLayouts((current) =>
          update(normalizeTradingViewNativeLayouts(current)),
        ),
      );
    },
    [setStoredLayouts],
  );

  const saveSnapshot = useCallback(
    async (layoutId: string, snapshot: ITradingViewNativeLayoutSnapshot) => {
      await writeTradingViewNativeLayoutSnapshot(namespace, layoutId, snapshot);
      savedRef.current = { layoutId, snapshot };
      drawingsChangedRef.current = false;
      const { interval, symbols } = await getSummary(snapshot);
      await updateLayouts((current) =>
        updateTradingViewNativeLayout(current, layoutId, {
          updatedAt: Date.now(),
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
        const snapshot = await captureSnapshot();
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
    const snapshot = await captureSnapshot();
    if (state.autoSave) {
      await saveSnapshot(layout.id, snapshot);
      return true;
    }
    if (!(await hasUnsavedChanges(layout.id, snapshot))) return true;
    const choice = await confirmTradingViewNativeLayoutUnsavedChanges({
      intl,
      name: latest.current.getLayoutName(layout),
    });
    if (choice === 'cancel') return false;
    if (choice === 'save') {
      await saveSnapshot(layout.id, snapshot);
      await clearTradingViewNativeLayoutDrawingChanges(namespace, layout.id);
    } else {
      await discardTradingViewNativeLayoutDrawingChanges(namespace, layout.id);
    }
    return true;
  }, [captureSnapshot, hasUnsavedChanges, intl, namespace, saveSnapshot]);

  /** Writes a layout's snapshot back as the chart state and opens it. */
  const applyLayout = useCallback(
    async (layoutId: string, snapshot: ITradingViewNativeLayoutSnapshot) => {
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
      if (
        current.onSourceChange &&
        snapshot.source &&
        getTradingViewNativeSourceKey(snapshot.source) !==
          getTradingViewNativeSourceKey(current.source)
      ) {
        // A symbol that cannot be shown any more, e.g. a delisted pair,
        // leaves the page on its own.
        await current.onSourceChange(snapshot.source).catch(() => false);
      }
      savedRef.current = { layoutId, snapshot };
      drawingsChangedRef.current = false;
      await updateLayouts((state) =>
        openTradingViewNativeLayout(state, layoutId, Date.now()),
      );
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
          await applyLayout(id, snapshot);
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
          // The copy takes the chart as it is, unsaved changes included.
          const snapshot = await captureSnapshot();
          const isDirtyCopy =
            !state.autoSave && (await hasUnsavedChanges(fromId, snapshot));
          await writeTradingViewNativeLayoutSnapshot(namespace, id, snapshot);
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
          const summary = await getSummary(snapshot);
          await updateLayouts((current) =>
            openTradingViewNativeLayout(
              addTradingViewNativeLayout(current, {
                id,
                name: normalizeTradingViewNativeLayoutName(name),
                createdAt: now,
                updatedAt: now,
                ...summary,
              }),
              id,
              now,
            ),
          );
          savedRef.current = { layoutId: id, snapshot };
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
        await saveSnapshot(layoutId, await captureSnapshot());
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
          await saveSnapshot(layoutId, await captureSnapshot());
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
        await updateLayouts((state) =>
          deleteTradingViewNativeLayout(state, id),
        );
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
