import { createContext } from 'react';

import type {
  useTradingViewNativeChartSettings,
  useTradingViewNativeIndicatorSettings,
} from './useTradingViewNativeSettings';

export interface ITradingViewNativeSettingsScope {
  chartSettingsState: ReturnType<typeof useTradingViewNativeChartSettings>;
  indicatorSettingsState: ReturnType<
    typeof useTradingViewNativeIndicatorSettings
  >;
  /** Scopes the chart's interval and pane preferences, as a panel's does. */
  panelId?: string;
}

// Set around a chart whose host supplies its settings, e.g. a window that
// runs without the app's stored state. The chart then reads and writes these
// instead of the storage namespace's settings.
export const TradingViewNativeSettingsScopeContext =
  createContext<ITradingViewNativeSettingsScope | null>(null);
