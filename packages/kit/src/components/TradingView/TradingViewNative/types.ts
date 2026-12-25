import type { ReactElement, ReactNode, Ref } from 'react';

import type { IIconButtonProps } from '@onekeyhq/components';
import type { ITradingViewNativeStorageNamespace } from '@onekeyhq/shared/src/routes/market';
import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import type {
  ITradingViewNativeChartLineStyle,
  ITradingViewNativeChartType,
  ITradingViewNativeSource,
} from '@onekeyhq/shared/types/tradingViewNative';

import type { ITradingViewNativeCompareSymbolProvider } from './compare/types';
import type { ITradingViewNativeChartInterval } from './data/tradingViewNativeIntervals';
import type { ITradingViewChartSettingsExtraSection } from '../TradingViewChartControls/chartSettings/TradingViewChartSettings';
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
  | 'empty'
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
    /**
     * Keeps the line's price on the axis in its place and in sight: the
     * labels of compared symbols stack clear of it, as of the main series'.
     */
    reservesPriceLabel?: boolean;
    /** Opt into an outlined label with an optional quantity segment. */
    label?: {
      variant?: 'order';
      priceBadgeBackgroundColor?: string;
      /** Offset from the chart's left edge; numbers are pixels. */
      offset: number | { type: 'chartWidthPercentage'; value: number };
      /**
       * What `title` shrinks to in a label too narrow for it, longest first.
       * The first text that fits whole is shown and no label where none
       * does, so no text is cut short.
       */
      shorterTitles?: readonly string[];
      /** What changes in a chart whose price axis is hidden. */
      withoutPriceAxis?: {
        /** Pixels at the chart's right edge that are covered by a rail. */
        endInset: number;
        /** Goes before the shorter titles, first. */
        prefix: string;
      };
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

export interface ITradingViewNativeLiquidationMapBucket {
  priceLow: number;
  priceHigh: number;
  /** Positions liquidated in this price range: longs sit below the price, shorts above. */
  side: 'long' | 'short';
  notionalUsd: number;
  /** Open positions liquidated in the range. */
  positionCount?: number;
  /** The part of `notionalUsd` held on isolated margin. */
  isolatedUsd?: number;
  /**
   * `notionalUsd` by position size, smallest positions first. The bar stacks
   * them from its docked edge, darker for larger positions.
   */
  tierNotionalUsd?: readonly number[];
  /**
   * Notional of the same range in the previous snapshot, 0 for a range that
   * appeared since. Drawn as a change mark when the map shows changes.
   */
  previousNotionalUsd?: number;
}

/**
 * Where a liquidation map draws its levels: bars over the plot, a strip of
 * their own beside it, inside the price axis, or a thin ribbon.
 */
export type ITradingViewNativeLiquidationMapLayout =
  | 'dock'
  | 'rail'
  | 'axis'
  | 'ribbons';

/**
 * One grouping of the same map: each bucket is a cell of one price grid, or
 * the part of a cell one side holds when both sides share it.
 */
export interface ITradingViewNativeLiquidationMapBucketGroup {
  buckets: readonly ITradingViewNativeLiquidationMapBucket[];
  /**
   * `priceHigh / priceLow` of a whole cell on a geometric grid through
   * price 1. The chart uses this ratio to size the grouping.
   */
  priceRatio?: number;
}

/** The visible bar under the pointer. */
export interface ITradingViewNativeLiquidationMapHover {
  componentId: string;
  /** Index, in the component's `groups`, of the grouping the chart draws. */
  groupIndex: number;
  priceLow: number;
  priceHigh: number;
  /** Price pane bounds and latest price, in viewport coordinates on web. */
  pane?: {
    top: number;
    bottom: number;
    left: number;
    right: number;
    priceY?: number;
  };
  /** The whole chart above its time axis, in the same coordinates. */
  chart?: { top: number; bottom: number; left: number; right: number };
  /** The bucket drawn in the range. */
  bucket?: ITradingViewNativeLiquidationMapBucket;
  /** The chart's latest price, which distances are measured from. */
  referencePrice?: number;
  /**
   * The inner edge of the map at the hovered price. In viewport
   * coordinates when reported by `onLiquidationMapHover`.
   */
  anchor: { x: number; y: number };
  /**
   * The edge the map sits on. A card opens away from it, so it covers the
   * chart rather than the map.
   */
  side: 'left' | 'right';
}

/**
 * Bars beside the candles: how much open interest would be liquidated at each
 * price level.
 */
export interface ITradingViewNativeLiquidationMapComponent {
  id: string;
  type: 'liquidationMap';
  props: {
    /**
     * The map at each bucket width its source provides, finest first. The chart
     * draws the finest one whose bars are tall enough to tell apart.
     */
    groups: readonly ITradingViewNativeLiquidationMapBucketGroup[];
    longColor: string;
    shortColor: string;
    /** Defaults to bars over the plot. */
    layout?: ITradingViewNativeLiquidationMapLayout;
    /**
     * The edge of the chart the levels sit on; right by default, next to the
     * price axis. The axis layout is always on the right.
     */
    side?: 'left' | 'right';
    /** Index in `groups` to draw at every zoom instead of fitting the zoom. */
    groupIndex?: number;
    /** How far the bars of the dock layout reach, as a share of the plot width. */
    maxWidthRatio?: number;
    /**
     * The running total of liquidations away from the price, as a step line
     * or the area under it, with each side's total at its end of the pane.
     */
    cumulative?: {
      style: 'line' | 'area';
      areaColors?: { long: string; short: string };
      /** Words before each total, e.g. `Longs`. A rail shows the amount alone. */
      longLabel: string;
      shortLabel: string;
    };
    /**
     * The lowest and highest price since the snapshot. Ranges the price went
     * all the way through are faded: their positions are already liquidated.
     */
    tradedPriceRange?: { low: number; high: number };
    /** Shades the prices between the latest price and a what-if price. */
    whatIf?: { color: string; price: number };
    /** Chart text color, for the guides under the pointer and the totals. */
    guideColor?: string;
    /** Chart background color, behind the totals and a rail. */
    backgroundColor?: string;
    /** Marks ranges that grew, shrank or appeared since the previous snapshot. */
    showChanges?: boolean;
    /** Said on the map's side of the plot while `groups` has nothing to draw. */
    emptyNote?: { text: string; color: string; backgroundColor: string };
  };
}

export type ITradingViewNativeChartLeafComponent =
  | ITradingViewNativeReferenceLineComponent
  | ITradingViewNativeTradeMarksComponent
  | ITradingViewNativeLiquidationMapComponent;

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
  /**
   * Web only. Called as the pointer moves over a liquidation map among
   * `chartComponents`, and with null when no bar is selected.
   */
  onLiquidationMapHover?: (
    hover: ITradingViewNativeLiquidationMapHover | null,
  ) => void;
  /** Web only: the prices in view and the candles' interval, on every draw. */
  onPriceRangeDrawn?: (
    range: { maxPrice: number; minPrice: number; priceChartHeight: number },
    candleIntervalSeconds: number,
  ) => void;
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
  /**
   * The chart's own sections of the desktop chart settings dialog, after the
   * dialog's.
   */
  nativeChartSettingsExtraSections?: readonly ITradingViewChartSettingsExtraSection[];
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
  /**
   * Native only: once the first frame with candles is drawn, at `shownAt`.
   * `isKeptData`: they are the ones kept from an earlier open, shown until this
   * open's history arrives.
   */
  onChartShown?: (chart: { isKeptData: boolean; shownAt: number }) => void;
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
  /** Keeps the chart's candles, oldest first, for a host that reads them. */
  candlesRef?: Ref<readonly IMarketTokenKLineDataPoint[]>;
}

export interface ITradingViewNativePriceSelection {
  price: number;
  screenX: number;
  screenY: number;
  onClose?: () => void;
}
