import type { RefObject } from 'react';

import type { IMarketTokenKLineDataPoint } from '@onekeyhq/shared/types/marketV2';
import type { ITradingViewNativeChartSettings } from '@onekeyhq/shared/types/tradingViewNative';

import type {
  ITradingViewNativeCompareLegendAction,
  ITradingViewNativeCompareSymbol,
} from './compare/types';
import type { IDrawingHistoryLoader } from './drawings/drawingHistory';
import type { IIndicatorPanePreferencesCache } from './indicatorPanes/model';
import type { ITradingViewNativeChartRuntime } from './native/chartRuntime';
import type {
  ITradingViewNativeCandleLabels,
  ITradingViewNativeCandleTimeMode,
  ITradingViewNativeChartLeafComponent,
  ITradingViewNativeChartType,
  ITradingViewNativeInitialRightOffset,
  ITradingViewNativePriceSelection,
  ITradingViewNativeReferenceLineAction,
} from './types';
import type { ITradingViewNativeCompareRenderSeries } from './utils/chartCompare';
import type {
  ITradingViewNativeIndicatorSeries,
  ITradingViewNativeSubIndicator,
} from './utils/chartIndicators';
import type {
  ITradingViewNativeViewportRequest,
  ITradingViewNativeVisiblePointRangeChange,
} from './utils/chartViewport';
import type { ITradingViewNativeSubIndicatorRenderPane } from './utils/subIndicatorRender';
import type { SharedValue } from 'react-native-reanimated';

export interface ITradingViewNativeChartProps {
  drawingStorageKey?: string;
  /**
   * Where the indicator panes' order and heights are kept. They arrange the
   * chart's indicators rather than one token's data, so the key should not
   * change with the token. Falls back to `drawingStorageKey`.
   */
  indicatorPanesStorageKey?: string;
  /**
   * The panes' order and heights as the chart last read or saved them, kept
   * by the owner across the chart's remounts, e.g. the one web does on every
   * interval change. The new chart's first frame then keeps the user's pane
   * heights instead of the defaults it shows until storage answers.
   */
  indicatorPanesCache?: IIndicatorPanePreferencesCache;
  loadDrawingHistory?: IDrawingHistoryLoader;
  enableDrawings?: boolean;
  enableNavigationControls?: boolean;
  prioritizePageScroll?: boolean;
  /** Owned by the data controller so native presentation changes retain the viewport. */
  runtimeRef?: RefObject<{
    runtime: SharedValue<ITradingViewNativeChartRuntime>;
    decayOffset: SharedValue<number>;
  } | null>;
  candleIntervalSeconds: number;
  candleTimeMode?: ITradingViewNativeCandleTimeMode;
  chartComponents: readonly ITradingViewNativeChartLeafComponent[];
  onReferenceLineAction?: (
    action: ITradingViewNativeReferenceLineAction,
  ) => Promise<void>;
  chartSettings: ITradingViewNativeChartSettings;
  chartType: ITradingViewNativeChartType;
  chartPictureVersion: number;
  /** Symbols compared on the main chart. Desktop layouts only. */
  compareSeries?: readonly ITradingViewNativeCompareRenderSeries[];
  /** The main series' name on its price label while symbols are compared. */
  compareMainSeriesLabel?: string;
  /** Every compared symbol, also those in panes of their own. */
  compareSymbols?: readonly ITradingViewNativeCompareSymbol[];
  /** Hover actions of a compared symbol's legend row. */
  onCompareLegendAction?: (
    action: ITradingViewNativeCompareLegendAction,
  ) => void;
  currentPriceLabel: string;
  priceAxisDecimalPlaces?: number;
  priceDecimalPlaces?: number;
  onPriceSelect?: (selection: ITradingViewNativePriceSelection) => void;
  priceSelectionLabel?: string;
  onInteractionChange?: (isInteracting: boolean) => void;
  extendTimeAxisBorderToCanvasEdge?: boolean;
  hasVolume: boolean;
  indicatorSeries: ITradingViewNativeIndicatorSeries[];
  indicatorSeriesSettingsKey: string;
  initialRightOffset?: ITradingViewNativeInitialRightOffset;
  initialZoomScale?: number;
  defaultPriceRangeScale?: number;
  isSwitchingInterval: boolean;
  isMobileLayout?: boolean;
  resizesWithSubIndicatorPanes?: boolean;
  locale: string;
  priceAxisFontSize?: number;
  priceAxisTickCount?: number;
  marketDetailLayout?: boolean;
  showLegend?: boolean;
  /**
   * Draws the candle's price row of the legend. Without it the legend keeps
   * only the main indicators' rows; on by default.
   */
  showPriceLegend?: boolean;
  timeAxisFontSize?: number;
  timeAxisHeight?: number;
  timeAxisBorderWidth?: number;
  onChartWidthChange?: (width: number) => void;
  onChartUnavailable?: () => void;
  onSubIndicatorSettingsPress: (
    indicator: ITradingViewNativeSubIndicator,
  ) => void;
  onViewportRequestApplied?: (requestId: number) => void;
  onVisiblePointRangeChange?: (
    range: ITradingViewNativeVisiblePointRangeChange,
  ) => void;
  candleLabels: ITradingViewNativeCandleLabels;
  points: IMarketTokenKLineDataPoint[];
  subIndicatorPanes?: readonly ITradingViewNativeSubIndicatorRenderPane[];
  testID?: string;
  viewportRequest?: ITradingViewNativeViewportRequest | null;
}
