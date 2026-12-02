import { useEffect, useMemo } from 'react';

import { useTradingViewNativeLayouts } from '../useTradingViewNativeSettings';

import {
  getActiveTradingViewNativeLayout,
  normalizeTradingViewNativeLayouts,
} from './layoutModel';
import {
  getTradingViewNativeLayoutNamespace,
  setTradingViewNativeLayoutPolicy,
} from './layoutStorage';

import type { ITradingViewNativeStorageNamespace } from '../types';

export interface ITradingViewNativeLayoutScope {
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
  // Swap keeps no layouts. It reads Market's list without using it, so every
  // chart calls the same hooks.
  const [storedLayouts] = useTradingViewNativeLayouts(namespace ?? 'market');
  const layouts = useMemo(
    () => normalizeTradingViewNativeLayouts(storedLayouts),
    [storedLayouts],
  );
  const activeLayoutId = getActiveTradingViewNativeLayout(layouts).id;
  const { autoSave, revision } = layouts;
  useEffect(() => {
    if (namespace) {
      setTradingViewNativeLayoutPolicy(namespace, { activeLayoutId, autoSave });
    }
  }, [activeLayoutId, autoSave, namespace]);
  return useMemo(
    () =>
      namespace ? { layoutId: activeLayoutId, revision } : { revision: 0 },
    [activeLayoutId, namespace, revision],
  );
}
