import type { ITradingViewNativeChartType } from '@onekeyhq/shared/types/tradingViewNative';

export interface ITradingViewIntervalOption {
  label: string;
  value: string;
  disabled?: boolean;
}

export interface ITradingViewIntervalSegmentsProps {
  options: ITradingViewIntervalOption[];
  activeInterval: string;
  moreLabel?: string;
  moreActive: boolean;
  onMorePress: () => void;
  onSelect: (value: string) => void;
}

export interface ITradingViewIntervalConfigData {
  intervals: ITradingViewIntervalOption[];
  activeInterval: string;
  timestamp?: number;
}

export interface ITradingViewIndicatorOption {
  label: string;
  value: string;
  active?: boolean;
  /**
   * Panes an active sub-indicator takes when the chart shows it more than
   * once. Without it the indicator counts as one pane.
   */
  paneCount?: number;
}

export interface ITradingViewNativeIndicatorSelection {
  activeIndicatorValues: ReadonlySet<string>;
  replaceMainIndicators: boolean;
  replaceSubIndicators: boolean;
}

export interface ITradingViewChartTypeOption {
  id?: ITradingViewNativeChartType;
  label: string;
  value: number;
}

export type ITradingViewPriceMarketCapMode = 'price' | 'marketcap';

export interface ITradingViewPriceMarketCapOption {
  label: string;
  value: ITradingViewPriceMarketCapMode;
}

export type ITradingViewPriceScaleMode = 'auto' | 'log' | 'percentage';

export interface ITradingViewPriceScaleOption {
  label: string;
  value: ITradingViewPriceScaleMode;
}

export interface ITradingViewNativeChartControlsConfigData {
  intervals?: ITradingViewIntervalOption[];
  activeInterval?: string;
  indicatorsEnabled?: boolean;
  indicators: ITradingViewIndicatorOption[];
  chartTypesEnabled?: boolean;
  chartTypes: ITradingViewChartTypeOption[];
  activeChartType: number;
  resetLayout?: {
    enabled: boolean;
    label: string;
  };
  priceMarketCap?: {
    enabled: boolean;
    label: string;
    options: ITradingViewPriceMarketCapOption[];
    activeMode: ITradingViewPriceMarketCapMode;
  };
  priceScale?: {
    enabled: boolean;
    label: string;
    options: ITradingViewPriceScaleOption[];
    activeMode: ITradingViewPriceScaleMode;
  };
  timestamp?: number;
}

export type IChartSettingsSegmentValue = number | string;
export type ITradingViewNativeChartTypeControlMode = 'toggle' | 'select';
export type ITradingViewNativeIntervalControlMode = 'dialog' | 'popover';
export type ITradingViewNativeIndicatorControlMode = 'dialog' | 'popover';
export type ITradingViewNativePriceMarketCapControlMode = 'settings' | 'select';
export type ITradingViewNativeControlsLayoutMode = 'mobile' | 'desktop';
