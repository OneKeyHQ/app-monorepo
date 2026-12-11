import { useEffect, useMemo, useRef, useState } from 'react';

import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';

import {
  getChartVisibilityState,
  onChartVisibilityStateChange,
} from '../data/chartVisibility';

import {
  TradingViewNativeCompareSeriesLoader,
  getTradingViewNativeCompareTimeBlocks,
} from './compareSeriesLoader';

import type {
  ITradingViewNativeCompareSeriesSnapshot,
  ITradingViewNativeCompareTimeBlock,
} from './compareSeriesLoader';
import type { ITradingViewNativeCompareSymbol } from './types';
import type { ITradingViewNativeKLineInterval } from '../data/tradingViewNativeIntervals';

const SELF_HEAL_INTERVAL = 30_000;

/**
 * Candles of every shown compared symbol for the interval the main series
 * shows. Each symbol loads what the main series has loaded and stays live
 * while the chart is on screen, as the main series does; a symbol taken off
 * the chart stops at once.
 */
export function useTradingViewNativeCompareSeries({
  activeInterval,
  displayedInterval,
  hostDocument,
  mainPoints,
  symbols,
}: {
  /** The interval being switched to; its latest candles load alongside. */
  activeInterval: ITradingViewNativeKLineInterval | undefined;
  displayedInterval: ITradingViewNativeKLineInterval;
  /** The document that shows the chart, when it is not the app's own. */
  hostDocument?: Document;
  mainPoints: readonly IMarketTokenKLineDataPoint[];
  symbols: readonly ITradingViewNativeCompareSymbol[];
}) {
  const loadersRef = useRef(
    new Map<string, TradingViewNativeCompareSeriesLoader>(),
  );
  const [version, setVersion] = useState(0);
  const [isVisible, setIsVisible] = useState(() =>
    getChartVisibilityState(hostDocument),
  );
  const shownSymbols = useMemo(
    () => symbols.filter((symbol) => !symbol.hidden),
    [symbols],
  );
  const shownKeys = useMemo(
    () => shownSymbols.map((symbol) => symbol.key).join('\n'),
    [shownSymbols],
  );

  // One loader per shown symbol; a symbol taken off the chart loses its own.
  useEffect(() => {
    const loaders = loadersRef.current;
    const keys = new Set(shownSymbols.map((symbol) => symbol.key));
    loaders.forEach((loader, key) => {
      if (!keys.has(key)) {
        loader.dispose();
        loaders.delete(key);
      }
    });
    const unsubscribes = shownSymbols.map((symbol) => {
      let loader = loaders.get(symbol.key);
      if (!loader) {
        loader = new TradingViewNativeCompareSeriesLoader(
          symbol.source,
          symbol.key,
        );
        loaders.set(symbol.key, loader);
      }
      return loader.subscribe(() => setVersion((current) => current + 1));
    });
    setVersion((current) => current + 1);
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
    // The keys say everything about which loaders exist.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownKeys]);

  useEffect(
    () => () => {
      loadersRef.current.forEach((loader) => loader.dispose());
      loadersRef.current.clear();
    },
    [],
  );

  const blocks = useMemo<ITradingViewNativeCompareTimeBlock[]>(
    () =>
      getTradingViewNativeCompareTimeBlocks({
        candleIntervalSeconds: displayedInterval.seconds,
        points: mainPoints,
      }),
    [displayedInterval.seconds, mainPoints],
  );
  const blocksKey = useMemo(
    () => blocks.map(({ from, to }) => `${from}-${to}`).join(','),
    [blocks],
  );

  useEffect(() => {
    if (!blocks.length) {
      return;
    }
    loadersRef.current.forEach((loader) => {
      loader.sync({ blocks, interval: displayedInterval });
      if (activeInterval && activeInterval.value !== displayedInterval.value) {
        loader.sync({ blocks: [], interval: activeInterval });
      }
    });
    // Blocks are compared by value; a new array of the same blocks is no news.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeInterval, blocksKey, displayedInterval, shownKeys]);

  const isVisibleRef = useRef(isVisible);
  const hasSymbols = shownKeys.length > 0;
  useEffect(() => {
    // Charts that compare nothing, e.g. every mobile one, listen to nothing.
    if (!hasSymbols) {
      return undefined;
    }
    isVisibleRef.current = getChartVisibilityState(hostDocument);
    setIsVisible(isVisibleRef.current);
    return onChartVisibilityStateChange(hostDocument, (nextVisibility) => {
      const wasVisible = isVisibleRef.current;
      isVisibleRef.current = nextVisibility;
      setIsVisible(nextVisibility);
      if (!wasVisible && nextVisibility) {
        // What happened while hidden came over no live channel.
        loadersRef.current.forEach((loader) => loader.refreshLatest());
      }
    });
  }, [hasSymbols, hostDocument]);

  useEffect(() => {
    const loaders = loadersRef.current;
    loaders.forEach((loader) =>
      loader.setRealtimeInterval(isVisible ? displayedInterval : null),
    );
    if (!isVisible || !hasSymbols) {
      return undefined;
    }
    // History that failed and live candles that stopped come back on their
    // own, also when nothing else on the chart changes.
    const timer = setInterval(() => {
      loaders.forEach((loader) => loader.heal(displayedInterval));
    }, SELF_HEAL_INTERVAL);
    return () => clearInterval(timer);
  }, [displayedInterval, hasSymbols, isVisible, shownKeys]);

  return useMemo(() => {
    const snapshots = new Map<
      string,
      ITradingViewNativeCompareSeriesSnapshot
    >();
    shownSymbols.forEach((symbol) => {
      const loader = loadersRef.current.get(symbol.key);
      if (loader) {
        snapshots.set(symbol.key, loader.getSnapshot(displayedInterval.value));
      }
    });
    return snapshots;
    // `version` moves whenever a loader has news.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedInterval.value, shownSymbols, version]);
}
