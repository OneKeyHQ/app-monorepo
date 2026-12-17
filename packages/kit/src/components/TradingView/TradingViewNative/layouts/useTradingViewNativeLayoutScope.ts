import { useEffect, useMemo } from 'react';

import {
  getActiveTradingViewNativeLayout,
  normalizeTradingViewNativeLayouts,
} from './layoutModel';
import {
  getTradingViewNativeLayoutNamespace,
  setTradingViewNativeLayoutPolicy,
} from './layoutStorage';
import { useTradingViewNativeLayouts } from './useTradingViewNativeLayouts';

import type { ITradingViewNativeStorageNamespace } from '../types';

export interface ITradingViewNativeLayoutScope {
  /**
   * False until the saved layouts are read: the chart waits, so it opens on
   * the open layout's drawings.
   */
  ready: boolean;
  /** The open layout, whose drawings the chart shows; unset without layouts. */
  layoutId?: string;
  /** Moves on when a layout is opened, on any page: charts remount on it. */
  revision: number;
}

/**
 * The layout a chart of the namespace belongs to. Every chart reads it, with
 * or without the layouts menu on its page, so all of them show the open
 * layout's drawings and pick up a layout another page opened.
 */
export function useTradingViewNativeLayoutScope(
  storageNamespace?: ITradingViewNativeStorageNamespace,
): ITradingViewNativeLayoutScope {
  const namespace = getTradingViewNativeLayoutNamespace(storageNamespace);
  // Swap keeps no layouts.
  const { loaded, storedLayouts } = useTradingViewNativeLayouts(namespace);
  const layouts = useMemo(
    () => normalizeTradingViewNativeLayouts(storedLayouts),
    [storedLayouts],
  );
  const activeLayoutId = getActiveTradingViewNativeLayout(layouts).id;
  const { autoSave, revision } = layouts;
  useEffect(() => {
    if (namespace && loaded) {
      setTradingViewNativeLayoutPolicy(namespace, { activeLayoutId, autoSave });
    }
  }, [activeLayoutId, autoSave, loaded, namespace]);
  return useMemo(
    () =>
      namespace
        ? { ready: loaded, layoutId: activeLayoutId, revision }
        : { ready: true, revision: 0 },
    [activeLayoutId, loaded, namespace, revision],
  );
}
