import { createContext } from 'react';

import type {
  ITradingViewNativeLayoutNamespace,
  ITradingViewNativeLayoutSummary,
  ITradingViewNativeLayouts,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

/**
 * Where the page's charts tell whether they have drawn. After a layout opens,
 * the page keeps the picture of the charts it left on screen until those of
 * the opened layout are settled, so the switch shows in one step.
 */
export interface ITradingViewNativeChartSettle {
  /**
   * `chart` is on the page. It is settled once it shows what it will go on
   * showing: its candles with the saved panes, or that it has none.
   */
  report: (chart: object, isSettled: boolean) => void;
  /** `chart` left the page. */
  leave: (chart: object) => void;
}

export interface ITradingViewNativeLayoutsController {
  namespace: ITradingViewNativeLayoutNamespace;
  layouts: ITradingViewNativeLayouts;
  activeLayout: ITradingViewNativeLayoutSummary;
  /** The default layout's name, in the app language. */
  defaultLayoutName: string;
  /** Names a layout in the list, the default one in the app language. */
  getLayoutName: (layout: ITradingViewNativeLayoutSummary) => string;
  /** Names a symbol as the page shows it, e.g. in an exported file's name. */
  getSourceLabel: (source: ITradingViewNativeSource) => Promise<string>;
  /** The open layout differs from what it saved last; only without autosave. */
  isDirty: boolean;
  /** A layout is being saved, opened or copied. */
  isBusy: boolean;
  save: () => Promise<void>;
  setAutoSave: (autoSave: boolean) => Promise<void>;
  /** Asks what to do with unsaved changes first, unless autosave is on. */
  openLayout: (id: string) => Promise<void>;
  /** Opens a new layout with the default chart and the symbol on screen. */
  createLayout: (name: string) => Promise<void>;
  /** Opens a new layout with the chart as it is, drawings included. */
  copyLayout: (name: string) => Promise<void>;
  renameLayout: (id: string, name: string) => Promise<void>;
  /** The open layout cannot be deleted. */
  deleteLayout: (id: string) => Promise<void>;
  /** The same one for as long as the page is mounted. */
  chartSettle: ITradingViewNativeChartSettle;
}

// Set by a page that manages chart layouts, around its charts. A chart inside
// shows the layouts menu in its desktop controls row.
export const TradingViewNativeLayoutsContext =
  createContext<ITradingViewNativeLayoutsController | null>(null);
