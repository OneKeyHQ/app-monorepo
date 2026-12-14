import { createContext, useContext } from 'react';

export type IMarketTwoColumnContext = {
  // The detail sits beside the market list and can take the whole width.
  canFullscreen: boolean;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  setChartFullscreen: (value: boolean) => void;
};

const noop = () => {};

export const MarketTwoColumnContext = createContext<IMarketTwoColumnContext>({
  canFullscreen: false,
  isFullscreen: false,
  toggleFullscreen: noop,
  setChartFullscreen: noop,
});

export const useMarketTwoColumn = () => useContext(MarketTwoColumnContext);

// True inside the compact market list beside a detail: opening a token there
// replaces the detail instead of stacking another one.
export const MarketSideListContext = createContext(false);

export const useIsInMarketSideList = () => useContext(MarketSideListContext);
