import { createContext } from 'react';
import type { ReactNode, RefObject } from 'react';

import type { useTradingViewNativeIndicatorSettings } from '../useTradingViewNativeSettings';

export interface ITradingViewNativeMultiChartPanelScope {
  /** Scopes the chart's interval and pane preferences to this panel. */
  panelId: string;
  indicatorSettingsState: ReturnType<
    typeof useTradingViewNativeIndicatorSettings
  >;
}

// Set around every extra split-view panel. A chart mounted inside keeps its own
// interval, indicators and pane heights instead of the namespace-wide ones.
export const TradingViewNativeMultiChartPanelContext =
  createContext<ITradingViewNativeMultiChartPanelScope | null>(null);

export interface ITradingViewNativeMultiChartDrawingTools {
  /**
   * Where the chart's tools go: one column at the left of the grid, the
   * selected panel's. Null for the other panels, which show none.
   */
  container: HTMLElement | null;
  /** One collapse state for the column, whichever chart's tools it shows. */
  isCollapsed: boolean;
  onCollapsedChange: (isCollapsed: boolean) => void;
  /** Whether the column's toggle stands on this panel's chart. */
  isToggleOver: boolean;
  /**
   * The width the panel's chart gains when the column collapses: what its
   * tracks take of the column, and nothing while they are held at the minimum
   * panel width. Its price scale counts it in, as a single chart counts its
   * own tools in, so the candles that collapsing reveals never rescale it.
   */
  getCollapseGain: () => number;
}

export interface ITradingViewNativeMultiChartMaximize {
  /** The panel fills the grid and the other panels are out of sight. */
  isMaximized: boolean;
  /**
   * Fills the grid with the panel, selecting it as a press on it would, or
   * brings the other panels back.
   */
  toggle: () => void;
}

/** The pointer over a divider, null once it left the divider or drags it. */
export type ITradingViewNativeDividerPointerListener = (
  pointer: { clientX: number; clientY: number } | null,
) => void;

export interface ITradingViewNativeMultiChartControlsSlot {
  /**
   * Places the chart's controls row. The grid shows one row above all panels,
   * the selected panel's, so the other panels leave theirs out.
   */
  renderControls: (controls: ReactNode) => ReactNode;
  /**
   * Places the chart's own interval picker where the host put the panel's
   * `intervalControl`, e.g. in its header, so every panel shows and picks its
   * interval, the selected one or not. Nothing while the host shows none.
   */
  renderIntervalControl: (control: ReactNode) => ReactNode;
  drawingTools: ITradingViewNativeMultiChartDrawingTools;
  /**
   * Called as the pointer moves over a divider. It takes the pointer from the
   * edges of the charts beside it, which can still show what is under it.
   */
  dividerPointerListeners?: Set<ITradingViewNativeDividerPointerListener>;
  /**
   * Maximizing the panel, from the chart's corner button or a double click on
   * its plot. Absent while the grid shows a single chart.
   */
  maximize?: ITradingViewNativeMultiChartMaximize;
}

// Set around every split-view panel, the first one included.
export const TradingViewNativeMultiChartControlsContext =
  createContext<ITradingViewNativeMultiChartControlsSlot | null>(null);

// A control the host lays over the right edge of its charts, on whichever
// panel is there. A chart measures it as it draws: what it docks there gives way.
export const TradingViewNativeEdgeControlContext =
  createContext<RefObject<HTMLElement | null> | null>(null);
