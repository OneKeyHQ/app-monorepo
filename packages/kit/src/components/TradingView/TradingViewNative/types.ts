import type { ReactElement, ReactNode } from 'react';

import type { IIconButtonProps } from '@onekeyhq/components';
import type { ITradingViewNativeStorageNamespace } from '@onekeyhq/shared/src/routes/market';
import type {
  ITradingViewNativeChartLineStyle,
  ITradingViewNativeChartType,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import type { ITradingViewNativeCompareSymbolProvider } from './compare/types';
import type { ITradingViewNativeChartInterval } from './data/tradingViewNativeIntervals';
import type { ITradingViewNativeIndicatorQuickBarState } from '../TradingViewChartControls/indicatorSelector/nativeIndicatorQuickBarState';
import type { ITradingViewIntervalSegmentsProps } from '../TradingViewChartControls/types';

type IChartButtonAppearance = Pick<
  IIconButtonProps,
  | 'width'
  | 'height'
  | 'p'
  | 'hitSlop'
  | 'bg'
  | 'borderWidth'
  | 'borderColor'
  | 'borderRadius'
  | 'pressStyle'
  | 'iconSize'
  | 'left'
>;

export interface ITradingViewMobileControlsAppearance {
  renderIntervals?: (props: ITradingViewIntervalSegmentsProps) => ReactElement;
  settingsButton?: IChartButtonAppearance;
  fullscreenButton?: IChartButtonAppearance;
  denseIndicators: boolean;
}

export type {
  ITradingViewNativeChartType,
  ITradingViewNativeHyperliquidEnvironment,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

export type ITradingViewNativeChartDisplayMode =
  | 'default'
  | 'compact'
  | 'marketDetail';
export type { ITradingViewNativeStorageNamespace };
export type ITradingViewNativePriceScaleMode = 'linear' | 'logarithmic';
export type ITradingViewNativeCandleTimeMode = 'calendar' | 'fixed';

/** Row names of the panel of the candle under the crosshair. */
export interface ITradingViewNativeDataPanelLabels {
  amplitude: string;
  change: string;
  changePercent: string;
  close: string;
  high: string;
  low: string;
  open: string;
  /** The close of a chart type that draws closes only, e.g. a line. */
  price: string;
  time: string;
  volume: string;
}

export interface ITradingViewNativeCandleLabels {
  close: string;
  high: string;
  low: string;
  open: string;
  /**
   * The chart shows the candle under its crosshair in a panel in a top corner
   * of the plot. Without these names it draws none.
   */
  dataPanel?: ITradingViewNativeDataPanelLabels;
}

export type ITradingViewNativeDataStatus =
  | 'idle'
  | 'loading'
  | 'live'
  | 'stale'
  | 'reconnecting'
  | 'error';

export interface ITradingViewNativeDataState {
  status: ITradingViewNativeDataStatus;
  error?: unknown;
  lastUpdatedAt?: number;
}

export interface ITradingViewNativePriceUpdateData {
  price: number;
  receivedAt: number;
  source: 'history' | 'realtime';
  timestamp: number;
}

export interface ITradingViewNativeIntervalChangeData {
  fromInterval: ITradingViewNativeChartInterval;
  toInterval: ITradingViewNativeChartInterval;
}

export type ITradingViewNativeInitialRightOffset = {
  // Keep padding and pan limits stable when a sidebar changes the visible width.
  referenceWidth?: number;
} & (
  | {
      type: 'chartWidthPercentage';
      value: number;
    }
  | {
      type: 'pointCount';
      value: number;
    }
);

export interface ITradingViewNativePriceChartAnchor {
  type: 'price';
  price: number;
}

export interface ITradingViewNativeReferenceLineComponent {
  id: string;
  type: 'referenceLine';
  props: {
    anchor: ITradingViewNativePriceChartAnchor;
    color: string;
    interactive: boolean;
    cancelable?: boolean;
    draggable?: boolean;
    pending?: ITradingViewNativeReferenceLineAction['type'];
    style: ITradingViewNativeChartLineStyle | 'dotted';
    title: string;
    /** Opt into an outlined label with an optional quantity segment. */
    label?: {
      variant?: 'order';
      priceBadgeBackgroundColor?: string;
      /** Offset from the chart's left edge; numbers are pixels. */
      offset: number | { type: 'chartWidthPercentage'; value: number };
      backgroundColor: string;
      color: string;
      quantity?: {
        text: string;
        backgroundColor: string;
        color: string;
      };
    };
  };
}

export interface ITradingViewNativeChartComponentGroup {
  id: string;
  type: 'group';
  children: readonly ITradingViewNativeChartComponentNode[];
}

export type ITradingViewNativeReferenceLineAction = {
  id: string;
  originalPrice: number;
} & ({ type: 'cancel' } | { type: 'priceChange'; price: number });

export interface ITradingViewNativeTradeMark {
  id: string;
  label: 'B' | 'S';
  text: string;
  time: number;
}

export interface ITradingViewNativeTradeMarksComponent {
  id: string;
  type: 'tradeMarks';
  props: {
    marks: readonly ITradingViewNativeTradeMark[];
  };
}

export type ITradingViewNativeChartLeafComponent =
  | ITradingViewNativeReferenceLineComponent
  | ITradingViewNativeTradeMarksComponent;

export type ITradingViewNativeChartComponentNode =
  | ITradingViewNativeChartComponentGroup
  | ITradingViewNativeChartLeafComponent;

export interface ITradingViewNativeAccountMarksContext {
  accountAddress?: string;
  networkId: string;
  tokenAddress: string;
}

/**
 * The drawing tools column's collapse state, kept by the chart's host instead
 * of the preference the charts share.
 */
export interface ITradingViewNativeDrawingToolsCollapse {
  isCollapsed: boolean;
  onCollapsedChange: (isCollapsed: boolean) => void;
}

export interface ITradingViewNativeProps {
  testID?: string;
  /** Pause live updates while retaining the chart's viewport and data. */
  active?: boolean;
  /** Embed a default solid background without changing saved chart settings. */
  defaultBackgroundColor?: string;
  source: ITradingViewNativeSource;
  priceDecimalPlaces?: number;
  isPricePrecisionLoading?: boolean;
  onPriceSelect?: (selection: ITradingViewNativePriceSelection) => void;
  priceSelectionLabel?: string;
  onInteractionChange?: (isInteracting: boolean) => void;
  useFullscreenOverlay?: boolean;
  storageNamespace?: ITradingViewNativeStorageNamespace;
  /** Opt-in for drawing tools on full Market charts across all platforms. */
  enableDrawings?: boolean;
  /**
   * Web: the drawing tools column's collapse state, e.g. a floating window's
   * own. The chart keeps the shared preference without it.
   */
  drawingToolsCollapse?: ITradingViewNativeDrawingToolsCollapse;
  /** Let the enclosing page claim vertical drags on an embedded native chart. */
  prioritizePageScroll?: boolean;
  holdToInspect?: boolean;
  forcedChartType?: ITradingViewNativeChartType;
  chartComponents?: readonly ITradingViewNativeChartComponentNode[];
  onReferenceLineAction?: (
    action: ITradingViewNativeReferenceLineAction,
  ) => Promise<void>;
  accountMarksContext?: ITradingViewNativeAccountMarksContext;
  /**
   * Opt-in for stock detail charts, which can anchor the Prev close line on the
   * stock's previous session close. It shows the chart setting and lets the
   * line draw from `previousClose`; every other chart hides both.
   */
  enablePreviousClose?: boolean;
  /** Previous session close anchoring the Prev close reference line. */
  previousClose?: number;
  enableNativeChartSettings?: boolean;
  /**
   * Turns on TradingView's Compare in the desktop controls row: the symbols
   * this host offers, to draw beside the chart's own. Desktop layouts only.
   */
  compareSymbolProvider?: ITradingViewNativeCompareSymbolProvider;
  /**
   * The chart's own symbol on its price label while others are compared.
   * Without one the label shows the source's ID. An empty string leaves the
   * name off, e.g. while the host is still loading it.
   */
  compareMainSymbolLabel?: string;
  nativeChartSettingsInToolbar?: boolean;
  /** Extra controls rendered in the mobile toolbar, to the left of settings. */
  mobileToolbarExtra?: ReactNode;
  mobileControlsAppearance?: ITradingViewMobileControlsAppearance;
  initialRightOffset?: ITradingViewNativeInitialRightOffset;
  initialZoomScale?: number;
  defaultPriceRangeScale?: number;
  compactPriceLabels?: boolean;
  extendTimeAxisBorderToCanvasEdge?: boolean;
  timeAxisBorderWidth?: number;
  nativeChartDisplayMode?: ITradingViewNativeChartDisplayMode;
  /**
   * Draws the namespace's saved main-chart overlays (MA, EMA, BOLL, ...) on a
   * compact chart. Its legend has the indicator rows the full chart shows,
   * such as MA's and EMA's, as many as fit, and no candle price row.
   * Sub-indicator panes stay hidden there.
   */
  showCompactMainIndicators?: boolean;
  /** Limits new selections without hiding sub-indicators that are already active. */
  maxSelectableSubIndicatorCount?: number;
  nativeControlsLayoutMode?: 'mobile' | 'desktop';
  mobileControlsPaddingHorizontal?: number;
  /**
   * Drops the desktop controls row's own horizontal inset so its first control
   * lines up with the leading edge of the plot below it. For assemblies that
   * embed the widget flush in their own layout; off by default.
   */
  nativeControlsFlushHorizontalInset?: boolean;
  /**
   * Extra control at the start of the desktop controls row, before the
   * intervals; a split-view panel names its token here.
   */
  nativeControlsLeading?: ReactNode;
  /** Extra control at the end of the desktop controls row. */
  nativeControlsTrailing?: ReactNode;
  showNativeChartCloseControl?: boolean;
  showNativeIndicatorQuickBar?: boolean;
  /**
   * The parent grows the chart container by one pane height per visible
   * sub-indicator, so the main price chart keeps its height.
   */
  nativeChartGrowsWithSubIndicators?: boolean;
  isNativeChartFullscreen?: boolean;
  nativeChartFullscreenHeader?: ReactNode;
  isChartSwitchDisabled?: boolean;
  onChartSwitch?: () => void;
  onDataStateChange?: (state: ITradingViewNativeDataState) => void;
  onIntervalChange?: (data: ITradingViewNativeIntervalChangeData) => void;
  // Only an interval the user picks in the chart controls, never a synced,
  // restored or calendar-driven change.
  onIntervalSelect?: (interval: ITradingViewNativeChartInterval) => void;
  onNativeChartClose?: () => void;
  onNativeSubIndicatorCountChange?: (count: number | null) => void;
  onNativeIndicatorQuickBarChange?: (
    state: ITradingViewNativeIndicatorQuickBarState,
  ) => void;
  onNativeChartFullscreenChange?: (isFullscreen: boolean) => void;
  onPriceUpdate?: (data: ITradingViewNativePriceUpdateData) => void;
}

export interface ITradingViewNativePriceSelection {
  price: number;
  screenX: number;
  screenY: number;
  onClose?: () => void;
}
