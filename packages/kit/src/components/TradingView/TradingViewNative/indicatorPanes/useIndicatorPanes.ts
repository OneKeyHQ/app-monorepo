import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import {
  readChartLocalStorage,
  writeChartLocalStorage,
} from '../chartLocalStorage';

import {
  arrangeIndicatorPanes,
  moveIndicatorPane,
  parseIndicatorPanePreferences,
  setIndicatorPaneHeights,
} from './model';

import type {
  IIndicatorPanePreferences,
  IIndicatorPanePreferencesCache,
} from './model';
import type { ITradingViewNativeSubIndicatorRenderPane } from '../utils/subIndicatorRender';

// A chart whose pane storage fails goes on with the panes it has; only this
// line shows it. It carries the step and the kind of error: an error's text
// may quote what was stored.
function logStorageFailure(step: 'read' | 'write', error: unknown) {
  const { name, className, code } = toPlainErrorObject(error);
  defaultLogger.app.error.log(
    `[TradingViewNativeIndicatorPanes] ${step} failed: ${stringUtils.stableStringify(
      { name, className, code },
    )}`,
  );
}

export function useIndicatorPanes(
  input: readonly ITradingViewNativeSubIndicatorRenderPane[],
  storageKey?: string,
  /** Measured chart height; saved pane heights scale with it. */
  chartHeight?: number,
  /** Kept by the chart's owner, so a remounted chart starts on them. */
  preferencesCache?: IIndicatorPanePreferencesCache,
) {
  const key = `trading-view-indicator-panes:v1:${storageKey ?? 'default'}`;
  const [preferences, setPreferences] = useState<IIndicatorPanePreferences>(
    () => preferencesCache?.get(key) ?? parseIndicatorPanePreferences(null),
  );
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const current = useRef(preferences);
  current.current = preferences;
  const latestChartHeight = useRef(chartHeight);
  latestChartHeight.current = chartHeight;
  useEffect(() => {
    let active = true;
    setReadyKey(null);
    void (async () => {
      const saved = parseIndicatorPanePreferences(
        await readChartLocalStorage(key),
      );
      if (active) {
        preferencesCache?.set(key, saved);
        setPreferences(saved);
        setReadyKey(key);
      }
    })().catch((error: unknown) => {
      logStorageFailure('read', error);
      if (active) {
        setPreferences(
          preferencesCache?.get(key) ?? parseIndicatorPanePreferences(null),
        );
        setReadyKey(key);
      }
    });
    return () => {
      active = false;
    };
  }, [key, preferencesCache]);
  const commit = useCallback(
    (next: IIndicatorPanePreferences) => {
      if (readyKey !== key) return;
      current.current = next;
      preferencesCache?.set(key, next);
      setPreferences(next);
      void writeChartLocalStorage(key, JSON.stringify(next)).catch(
        (error: unknown) => logStorageFailure('write', error),
      );
    },
    [key, preferencesCache, readyKey],
  );
  const panes = useMemo(
    () => arrangeIndicatorPanes(input, preferences, chartHeight),
    [chartHeight, input, preferences],
  );
  const resize = useCallback(
    (heights: Record<string, number>, finished: boolean) => {
      if (readyKey !== key) return;
      const next = setIndicatorPaneHeights(
        current.current,
        heights,
        latestChartHeight.current,
      );
      current.current = next;
      setPreferences(next);
      if (finished) commit(next);
    },
    [commit, key, readyKey],
  );
  /** The preferences before a drag, to put back if it is abandoned. */
  const snapshot = useCallback(() => current.current, []);
  const restore = useCallback((previous: IIndicatorPanePreferences) => {
    current.current = previous;
    setPreferences(previous);
  }, []);
  /** Back to the default pane heights. */
  const resetHeights = useCallback(() => {
    if (!Object.keys(current.current.heights).length) return;
    commit({ order: current.current.order, heights: {} });
  }, [commit]);
  const move = useCallback(
    (id: string, target: string) => {
      const order = moveIndicatorPane(
        panes.map((pane) => pane.instanceId),
        id,
        target,
      );
      commit({ ...current.current, order });
    },
    [commit, panes],
  );
  return {
    panes,
    resize,
    snapshot,
    restore,
    resetHeights,
    move,
    ready: readyKey === key,
  };
}
