import appStorage from '@onekeyhq/shared/src/storage/appStorage';
import { EAppSyncStorageKeys } from '@onekeyhq/shared/src/storage/syncStorage';
import type { ITradingViewNativeLayoutNamespace } from '@onekeyhq/shared/types/tradingViewNative';

import { TRADING_VIEW_NATIVE_MULTI_CHART_PANEL_IDS } from '../multiChart/multiChartLayout';

import {
  DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL,
  getTradingViewNativeKLineInterval,
} from './tradingViewNativeIntervals';

import type { ITradingViewNativeChartInterval } from './tradingViewNativeIntervals';
import type {
  ITradingViewNativeSource,
  ITradingViewNativeStorageNamespace,
} from '../types';

type ITradingViewNativeBaseIntervalStorageNamespace =
  | 'asset'
  | 'market-hyperliquid'
  | 'perps'
  | 'native'
  | 'stock'
  | 'swap'
  | 'token';

// A split-view panel remembers its own interval beside the base namespace's.
export type ITradingViewNativeIntervalStorageNamespace =
  | ITradingViewNativeBaseIntervalStorageNamespace
  | `${ITradingViewNativeBaseIntervalStorageNamespace}:panel:${string}`;

interface IStoredTradingViewNativeInterval {
  interval: string;
  timestamp: number;
  version: 1;
}

export function normalizeTradingViewStoredInterval(interval: string) {
  const hourMatch = interval.match(/^(\d+)H$/);
  const value = hourMatch ? String(Number(hourMatch[1]) * 60) : interval;
  return (
    getTradingViewNativeKLineInterval(value)?.value ??
    (['3', '120', '480', '720', '3D'].includes(value) ? value : undefined)
  );
}

function getStorageKey(namespace: ITradingViewNativeIntervalStorageNamespace) {
  if (namespace === 'perps' || namespace.startsWith('perps:panel:')) {
    return EAppSyncStorageKeys.onekey_perps_trading_view_native_active_intervals_v1;
  }
  return namespace === 'swap' || namespace.startsWith('swap:panel:')
    ? EAppSyncStorageKeys.onekey_swap_trading_view_native_active_intervals_v1
    : EAppSyncStorageKeys.onekey_trading_view_native_active_intervals_v1;
}

// The intervals of a chart namespace sit under one storage key, e.g. every
// Market source kind and split-view panel.
function getLayoutStorageKey(namespace: ITradingViewNativeLayoutNamespace) {
  return getStorageKey(namespace === 'perps' ? 'perps' : 'token');
}

const PANEL_SEPARATOR = ':panel:';

/**
 * Whether layouts keep the interval: a page chart's or a split-view panel's.
 * A chart with a panel of its own outside the split view, e.g. the one in
 * the Perps floating window, keeps its interval apart from the page's
 * layouts.
 */
function isLayoutIntervalNamespace(namespace: string) {
  const separator = namespace.indexOf(PANEL_SEPARATOR);
  return (
    separator === -1 ||
    TRADING_VIEW_NATIVE_MULTI_CHART_PANEL_IDS.includes(
      namespace.slice(separator + PANEL_SEPARATOR.length),
    )
  );
}

const intervalChangeListeners = new Set<
  (namespace: ITradingViewNativeIntervalStorageNamespace) => void
>();

/** Runs after an interval is saved, e.g. one the user picked. */
export function subscribeTradingViewNativeIntervalChanges(
  listener: (namespace: ITradingViewNativeIntervalStorageNamespace) => void,
) {
  intervalChangeListeners.add(listener);
  return () => {
    intervalChangeListeners.delete(listener);
  };
}

export function isTradingViewNativeLayoutIntervalNamespace(
  layoutNamespace: ITradingViewNativeLayoutNamespace,
  namespace: ITradingViewNativeIntervalStorageNamespace,
) {
  return (
    getStorageKey(namespace) === getLayoutStorageKey(layoutNamespace) &&
    isLayoutIntervalNamespace(namespace)
  );
}

/** Every interval the layouts of a chart namespace keep, by namespace. */
export function readTradingViewNativeIntervalSnapshot(
  layoutNamespace: ITradingViewNativeLayoutNamespace,
): Record<string, string> {
  const intervals: Record<string, string> = {};
  try {
    const storedIntervals = appStorage.syncStorage.getObject<
      Record<string, unknown>
    >(getLayoutStorageKey(layoutNamespace));
    for (const [namespace, stored] of Object.entries(storedIntervals ?? {})) {
      const interval =
        stored && typeof stored === 'object'
          ? (stored as { interval?: unknown }).interval
          : undefined;
      const normalized =
        typeof interval === 'string'
          ? normalizeTradingViewStoredInterval(interval)
          : undefined;
      if (normalized && isLayoutIntervalNamespace(namespace)) {
        intervals[namespace] = normalized;
      }
    }
  } catch {
    // An unreadable preference store saves no intervals with the layout.
  }
  return intervals;
}

/**
 * Replaces every interval the layouts of a chart namespace keep, e.g. with an
 * opened layout's. A namespace the layout has none for starts from the
 * default interval; intervals the layouts do not keep stay as they are.
 */
export async function writeTradingViewNativeIntervalSnapshot(
  layoutNamespace: ITradingViewNativeLayoutNamespace,
  intervals: Record<string, string>,
) {
  const storageKey = getLayoutStorageKey(layoutNamespace);
  const timestamp = Date.now();
  const storedIntervals: Record<string, unknown> = {};
  try {
    const current =
      appStorage.syncStorage.getObject<Record<string, unknown>>(storageKey);
    for (const [namespace, stored] of Object.entries(current ?? {})) {
      if (!isLayoutIntervalNamespace(namespace)) {
        storedIntervals[namespace] = stored;
      }
    }
  } catch {
    // An unreadable store has none to keep.
  }
  for (const [namespace, interval] of Object.entries(intervals)) {
    const normalized = normalizeTradingViewStoredInterval(interval);
    if (normalized && isLayoutIntervalNamespace(namespace)) {
      const storedInterval: IStoredTradingViewNativeInterval = {
        interval: normalized,
        timestamp,
        version: 1,
      };
      storedIntervals[namespace] = storedInterval;
    }
  }
  try {
    await appStorage.syncStorage.setObject(storageKey, storedIntervals);
  } catch {
    // The charts keep the intervals they read when the store is unavailable.
  }
}

export function getTradingViewNativeIntervalStorageNamespace(
  source: ITradingViewNativeSource,
  storageNamespace?: ITradingViewNativeStorageNamespace,
  panelId?: string,
): ITradingViewNativeIntervalStorageNamespace {
  const namespace = getBaseIntervalStorageNamespace(source, storageNamespace);
  return panelId ? `${namespace}:panel:${panelId}` : namespace;
}

function getBaseIntervalStorageNamespace(
  source: ITradingViewNativeSource,
  storageNamespace?: ITradingViewNativeStorageNamespace,
): ITradingViewNativeBaseIntervalStorageNamespace {
  if (storageNamespace === 'swap') {
    return 'swap';
  }
  if (storageNamespace === 'perps') {
    return 'perps';
  }
  if (source.kind === 'hyperliquid') {
    return 'market-hyperliquid';
  }
  if (source.kind === 'stock') {
    return 'stock';
  }
  if (source.kind === 'asset') {
    return 'asset';
  }
  return source.isNative || !source.tokenAddress.trim() ? 'native' : 'token';
}

export function readStoredTradingViewActiveInterval(
  namespace: ITradingViewNativeIntervalStorageNamespace,
): string | undefined {
  try {
    const storedIntervals = appStorage.syncStorage.getObject<
      Record<string, unknown>
    >(getStorageKey(namespace));
    const storedInterval = storedIntervals?.[namespace];
    if (!storedInterval || typeof storedInterval !== 'object') {
      return undefined;
    }
    const interval = (storedInterval as { interval?: unknown }).interval;
    if (typeof interval !== 'string') {
      return undefined;
    }
    return normalizeTradingViewStoredInterval(interval);
  } catch {
    return undefined;
  }
}

export function readStoredTradingViewNativeActiveInterval(
  namespace: ITradingViewNativeIntervalStorageNamespace,
): ITradingViewNativeChartInterval | undefined {
  const interval = readStoredTradingViewActiveInterval(namespace);
  return interval
    ? getTradingViewNativeKLineInterval(interval)?.value
    : undefined;
}

export function readTradingViewNativeActiveInterval(
  namespace: ITradingViewNativeIntervalStorageNamespace,
): ITradingViewNativeChartInterval {
  return (
    readStoredTradingViewNativeActiveInterval(namespace) ??
    DEFAULT_TRADING_VIEW_NATIVE_KLINE_INTERVAL
  );
}

export async function saveTradingViewNativeActiveInterval({
  interval,
  namespace,
}: {
  interval: ITradingViewNativeChartInterval;
  namespace: ITradingViewNativeIntervalStorageNamespace;
}) {
  const supportedInterval = getTradingViewNativeKLineInterval(interval);
  if (!supportedInterval) {
    return;
  }

  return saveTradingViewActiveInterval({
    interval: supportedInterval.value,
    namespace,
  });
}

export async function saveTradingViewActiveInterval({
  interval,
  namespace,
}: {
  interval: string;
  namespace: ITradingViewNativeIntervalStorageNamespace;
}) {
  const supportedInterval = normalizeTradingViewStoredInterval(interval);
  if (!supportedInterval) {
    return;
  }

  try {
    const storageKey = getStorageKey(namespace);
    const storedIntervals =
      appStorage.syncStorage.getObject<Record<string, unknown>>(storageKey) ??
      {};
    const storedInterval: IStoredTradingViewNativeInterval = {
      interval: supportedInterval,
      timestamp: Date.now(),
      version: 1,
    };
    await appStorage.syncStorage.setObject(storageKey, {
      ...storedIntervals,
      [namespace]: storedInterval,
    });
  } catch {
    // Keep the active in-memory interval when preference storage is unavailable.
    return;
  }
  for (const listener of intervalChangeListeners) listener(namespace);
}
