import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  readChartLocalStorage,
  updateChartLocalStorage,
} from '../chartLocalStorage';

import type {
  ITradingViewNativeCompareMode,
  ITradingViewNativeCompareSymbol,
  ITradingViewNativeCompareSymbolCandidate,
} from './types';
import type { ITradingViewNativeStorageNamespace } from '../types';

// TradingView's compare colors, in the order it gives them out. The same in
// both themes, as there.
export const TRADING_VIEW_NATIVE_COMPARE_COLORS = [
  '#3179F5',
  '#00C853',
  '#FF9800',
  '#26C6DA',
  '#C51162',
  '#FBC02D',
] as const;

export const TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS =
  TRADING_VIEW_NATIVE_COMPARE_COLORS.length;

const COMPARE_MODES = new Set<string>(['percent', 'priceScale', 'pane']);
const SOURCE_KINDS = new Set(['asset', 'hyperliquid', 'market', 'stock']);
const EMPTY_SYMBOLS: ITradingViewNativeCompareSymbol[] = [];

export function getTradingViewNativeCompareStorageKey({
  namespace = 'market',
  panelId,
}: {
  namespace?: ITradingViewNativeStorageNamespace;
  panelId?: string;
}) {
  return `trading-view-native-compare:v1:${namespace}${
    panelId ? `:panel:${panelId}` : ''
  }`;
}

function isCompareSymbol(
  value: unknown,
): value is ITradingViewNativeCompareSymbol {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const symbol = value as Partial<ITradingViewNativeCompareSymbol>;
  return (
    typeof symbol.key === 'string' &&
    typeof symbol.symbol === 'string' &&
    typeof symbol.color === 'string' &&
    COMPARE_MODES.has(symbol.mode ?? '') &&
    Boolean(symbol.source) &&
    typeof symbol.source === 'object' &&
    SOURCE_KINDS.has(symbol.source.kind)
  );
}

export function parseTradingViewNativeCompareSymbols(
  serialized: string | null | undefined,
): ITradingViewNativeCompareSymbol[] {
  if (!serialized) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const seen = new Set<string>();
    return parsed
      .filter((item): item is ITradingViewNativeCompareSymbol => {
        if (!isCompareSymbol(item) || seen.has(item.key)) {
          return false;
        }
        seen.add(item.key);
        return true;
      })
      .slice(0, TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS);
  } catch {
    return [];
  }
}

/** The first color no compared symbol has yet. */
export function getTradingViewNativeNextCompareColor(
  symbols: readonly Pick<ITradingViewNativeCompareSymbol, 'color'>[],
) {
  const used = new Set(symbols.map((symbol) => symbol.color));
  return (
    TRADING_VIEW_NATIVE_COMPARE_COLORS.find((color) => !used.has(color)) ??
    TRADING_VIEW_NATIVE_COMPARE_COLORS[
      symbols.length % TRADING_VIEW_NATIVE_COMPARE_COLORS.length
    ]
  );
}

export function addTradingViewNativeCompareSymbol(
  symbols: readonly ITradingViewNativeCompareSymbol[],
  candidate: ITradingViewNativeCompareSymbolCandidate,
  mode: ITradingViewNativeCompareMode,
): readonly ITradingViewNativeCompareSymbol[] {
  const existing = symbols.find((symbol) => symbol.key === candidate.key);
  if (existing) {
    return existing.mode === mode && !existing.hidden
      ? symbols
      : symbols.map((symbol) =>
          symbol.key === candidate.key
            ? { ...symbol, hidden: false, mode }
            : symbol,
        );
  }
  if (symbols.length >= TRADING_VIEW_NATIVE_MAX_COMPARE_SYMBOLS) {
    return symbols;
  }
  return [
    ...symbols,
    {
      color: getTradingViewNativeNextCompareColor(symbols),
      key: candidate.key,
      mode,
      source: candidate.source,
      symbol: candidate.symbol,
      ...(candidate.name ? { name: candidate.name } : {}),
      ...(candidate.logoUris?.length ? { logoUris: candidate.logoUris } : {}),
      ...(candidate.priceDecimalPlaces === undefined
        ? {}
        : { priceDecimalPlaces: candidate.priceDecimalPlaces }),
    },
  ];
}

/**
 * The symbols compared on a chart, kept per storage namespace and split-view
 * panel, so they stay as the chart's own token changes, as TradingView keeps
 * them with the layout.
 */
export function useTradingViewNativeCompareSymbols({
  enabled,
  storageKey,
}: {
  enabled: boolean;
  storageKey: string;
}) {
  const [state, setState] = useState<{
    key: string | null;
    symbols: readonly ITradingViewNativeCompareSymbol[];
  }>({ key: null, symbols: EMPTY_SYMBOLS });
  const stateRef = useRef(state);
  stateRef.current = state;
  const pendingSaveCountRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let active = true;
    void readChartLocalStorage(storageKey)
      .then((saved) => {
        if (active) {
          setState({
            key: storageKey,
            symbols: parseTradingViewNativeCompareSymbols(saved),
          });
        }
      })
      .catch(() => {
        if (active) {
          setState({ key: storageKey, symbols: EMPTY_SYMBOLS });
        }
      });
    return () => {
      active = false;
    };
  }, [enabled, storageKey]);

  const update = useCallback(
    (
      updater: (
        symbols: readonly ITradingViewNativeCompareSymbol[],
      ) => readonly ITradingViewNativeCompareSymbol[],
    ) => {
      const current = stateRef.current;
      // Nothing to change before the saved symbols are back.
      if (current.key !== storageKey) {
        return;
      }
      const next = updater(current.symbols);
      if (next === current.symbols) {
        return;
      }
      const nextState = { key: storageKey, symbols: next };
      stateRef.current = nextState;
      setState(nextState);
      // The change is saved over the symbols saved last, not over this
      // chart's copy, which another tab may have changed since; the chart
      // then shows what was saved, once its changes are all in.
      pendingSaveCountRef.current += 1;
      void updateChartLocalStorage(storageKey, (saved) => {
        const savedSymbols = parseTradingViewNativeCompareSymbols(saved);
        const updated = updater(savedSymbols);
        return updated === savedSymbols ? null : JSON.stringify(updated);
      })
        .then((saved) => {
          pendingSaveCountRef.current -= 1;
          const latest = stateRef.current;
          if (
            pendingSaveCountRef.current > 0 ||
            latest.key !== storageKey ||
            saved === JSON.stringify(latest.symbols)
          ) {
            return;
          }
          const savedState = {
            key: storageKey,
            symbols: parseTradingViewNativeCompareSymbols(saved),
          };
          stateRef.current = savedState;
          setState(savedState);
        })
        .catch(() => {
          pendingSaveCountRef.current -= 1;
        });
    },
    [storageKey],
  );

  const add = useCallback(
    (
      candidate: ITradingViewNativeCompareSymbolCandidate,
      mode: ITradingViewNativeCompareMode,
    ) =>
      update((symbols) =>
        addTradingViewNativeCompareSymbol(symbols, candidate, mode),
      ),
    [update],
  );
  const remove = useCallback(
    (key: string) =>
      update((symbols) =>
        symbols.some((symbol) => symbol.key === key)
          ? symbols.filter((symbol) => symbol.key !== key)
          : symbols,
      ),
    [update],
  );
  const setHidden = useCallback(
    (key: string, hidden: boolean) =>
      update((symbols) =>
        symbols.some(
          (symbol) => symbol.key === key && Boolean(symbol.hidden) !== hidden,
        )
          ? symbols.map((symbol) =>
              symbol.key === key ? { ...symbol, hidden } : symbol,
            )
          : symbols,
      ),
    [update],
  );
  const setMode = useCallback(
    (key: string, mode: ITradingViewNativeCompareMode) =>
      update((symbols) =>
        symbols.some((symbol) => symbol.key === key && symbol.mode !== mode)
          ? symbols.map((symbol) =>
              symbol.key === key ? { ...symbol, mode } : symbol,
            )
          : symbols,
      ),
    [update],
  );

  const symbols =
    enabled && state.key === storageKey ? state.symbols : EMPTY_SYMBOLS;
  return useMemo(
    () => ({
      add,
      isReady: state.key === storageKey,
      remove,
      setHidden,
      setMode,
      symbols,
    }),
    [add, remove, setHidden, setMode, state.key, storageKey, symbols],
  );
}
