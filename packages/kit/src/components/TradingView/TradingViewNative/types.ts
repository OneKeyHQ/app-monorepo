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
  renderIntervals: (props: ITradingViewIntervalSegmentsProps) => ReactElement;
  settingsButton: IChartButtonAppearance;
  fullscreenButton: IChartButtonAppearance;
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

export interface ITradingViewNativeCandleLabels {
  close: string;
  high: string;
  low: string;
  open: string;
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
}

/** One grouping of the same map: every bucket spans the same share of price. */
export interface ITradingViewNativeLiquidationMapBucketGroup {
  buckets: readonly ITradingViewNativeLiquidationMapBucket[];
  /**
   * `priceHigh / priceLow` of every bucket, when all of them sit on one
   * geometric grid through price 1. With it the chart can name a hovered range
   * that has no bucket.
   */
  priceRatio?: number;
}

/**
 * The price range of a liquidation map under the pointer, for a card that
 * describes it. The pointer counts anywhere in the map's column.
 */
export interface ITradingViewNativeLiquidationMapHover {
  componentId: string;
  /** Index, in the component's `groups`, of the grouping the chart draws. */
  groupIndex: number;
  priceLow: number;
  priceHigh: number;
  /** The bucket drawn in the range; none where nobody is liquidated. */
  bucket?: ITradingViewNativeLiquidationMapBucket;
  /** The chart's latest price, which distances are measured from. */
  referencePrice?: number;
  /**
   * Where the card can start without covering the range's bar: past the end
   * of the bar and the pointer, at the pointer's height. In viewport
   * coordinates when reported by `onLiquidationMapHover`.
   */
  anchor: { x: number; y: number };
}

/**
 * Bars along the plot's leading edge, behind the candles: how much open
 * interest would be liquidated at each price level.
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
    /** Length of the largest bar as a share of the plot width. */
    maxWidthRatio?: number;
    opacity?: number;
    /** Tints the price row under the pointer, across the map's column. */
    hoveredRowColor?: string;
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
  /** Let the enclosing page claim vertical drags on an embedded native chart. */
  prioritizePageScroll?: boolean;
  forcedChartType?: ITradingViewNativeChartType;
  chartComponents?: readonly ITradingViewNativeChartComponentNode[];
  onReferenceLineAction?: (
    action: ITradingViewNativeReferenceLineAction,
  ) => Promise<void>;
  /**
   * Web only. Called as the pointer moves over a liquidation map among
   * `chartComponents`, and with null once it leaves the map's column.
   */
  onLiquidationMapHover?: (
    hover: ITradingViewNativeLiquidationMapHover | null,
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
  /** The chart's own symbol on its price label while others are compared. */
  compareMainSymbolLabel?: string;
  nativeChartSettingsInToolbar?: boolean;
  /** Extra controls rendered in the mobile toolbar, to the left of settings. */
  mobileToolbarExtra?: ReactNode;
  mobileControlsAppearance?: ITradingViewMobileControlsAppearance;
  initialRightOffset?: ITradingViewNativeInitialRightOffset;
  initialZoomScale?: number;
  defaultPriceRangeScale?: number;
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
   * Extra control among the chart tools of the desktop controls row, after
   * the chart settings.
   */
  nativeControlsTools?: ReactNode;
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
