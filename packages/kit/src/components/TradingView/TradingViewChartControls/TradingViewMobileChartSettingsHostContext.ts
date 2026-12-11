import { createContext } from 'react';
import type { ReactNode } from 'react';

// Settings a host page adds to the mobile chart settings. Both render outside
// the host's tree, so they cannot use its providers.
export type ITradingViewMobileChartSettingsHostContent = {
  // Groups of the settings page, after the color preferences.
  pageGroups: ReactNode;
  // Rows of the TradingView chart's quick settings dialog.
  dialogRows: ReactNode;
};

export const TradingViewMobileChartSettingsHostContext =
  createContext<ITradingViewMobileChartSettingsHostContent | null>(null);
