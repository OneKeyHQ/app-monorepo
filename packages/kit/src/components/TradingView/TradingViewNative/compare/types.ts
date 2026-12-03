import type { ITradingViewNativeSource } from '../types';
import type { ITradingViewNativeCompareMode } from '../utils/chartCompare';

export type { ITradingViewNativeCompareMode };

/** A symbol a host offers to compare with the chart's own. */
export interface ITradingViewNativeCompareSymbolCandidate {
  /** `getTradingViewNativeSourceKey(source)`. */
  key: string;
  source: ITradingViewNativeSource;
  /** Short name, e.g. `ETH`. */
  symbol: string;
  /** Full name under the symbol, e.g. `Ethereum`. */
  name?: string;
  marketLabel?: string;
  dexLabel?: string;
  logoUris?: string[];
  /** One of the provider's `categories`. */
  categoryId?: string;
  priceDecimalPlaces?: number;
}

export interface ITradingViewNativeCompareSymbolCategory {
  id: string;
  label: string;
}

/**
 * What a chart host offers to compare. Plain data and promises, so the dialog
 * that lists them needs none of the host's providers.
 */
export interface ITradingViewNativeCompareSymbolProvider {
  /** Full browse catalog, ordered by the host's suggested symbols first. */
  getDefaultSymbols: (
    categoryId?: string,
  ) => Promise<ITradingViewNativeCompareSymbolCandidate[]>;
  /**
   * What `query` matches, as the field holds it after each key. With a
   * `categoryId`, only that category's symbols, picked before any cap on how
   * many come back.
   */
  searchSymbols: (
    query: string,
    categoryId?: string,
  ) => Promise<ITradingViewNativeCompareSymbolCandidate[]>;
  /** Title for the shortlist above the full catalog, e.g. "Popular". */
  defaultListTitle?: string;
  /** Filters offered when browsing or searching; all of them when absent. */
  categories?: ITradingViewNativeCompareSymbolCategory[];
  /** The host's name for a chart's own symbol, e.g. a split-view panel's. */
  getSymbolLabel?: (source: ITradingViewNativeSource) => string | undefined;
  /** Labels shown after a compared symbol, such as its market type and DEX. */
  getLegendLabels?: (source: ITradingViewNativeSource) => readonly string[];
}

/** A compared symbol as the chart keeps it. */
export interface ITradingViewNativeCompareSymbol {
  key: string;
  source: ITradingViewNativeSource;
  symbol: string;
  name?: string;
  logoUris?: string[];
  priceDecimalPlaces?: number;
  /** A theme color token or a CSS color. */
  color: string;
  mode: ITradingViewNativeCompareMode;
  hidden?: boolean;
}

/** What a compared symbol's legend row offers on hover. */
export type ITradingViewNativeCompareLegendAction =
  | { type: 'toggleHidden'; key: string }
  | { type: 'remove'; key: string }
  | { type: 'mode'; key: string; mode: ITradingViewNativeCompareMode };
