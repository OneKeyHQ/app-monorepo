import { createContext } from 'react';
import type { ReactNode } from 'react';

// Tools a host page adds to the desktop row's chart tools, after the
// indicators.
export const TradingViewDesktopChartToolsContext =
  createContext<ReactNode>(null);
