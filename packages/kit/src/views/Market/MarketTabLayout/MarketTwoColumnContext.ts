import { createContext, useContext } from 'react';

import type { SharedValue } from 'react-native-reanimated';

export type IMarketDetailMotion = {
  // 0: laid out beside the list. 1: across the window.
  progress: SharedValue<number>;
  besideListWidth: number;
  fullWidth: number;
};

export type IMarketTwoColumnContext = {
  // The detail sits beside the market list and can take the whole width.
  canFullscreen: boolean;
  // The detail sits at half width beside the list. False while the detail or
  // its chart covers the window, and until the list has slid back in.
  isListShown: boolean;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  setChartFullscreen: (value: boolean) => void;
  // Set while the detail can go full screen: lets its footer move with it.
  detailMotion?: IMarketDetailMotion;
  // Set while going back leads to the market home: slides the page out, then
  // has `leave` close it.
  closePage?: (leave: () => void) => void;
};

const noop = () => {};

export const MarketTwoColumnContext = createContext<IMarketTwoColumnContext>({
  canFullscreen: false,
  isListShown: false,
  isFullscreen: false,
  toggleFullscreen: noop,
  setChartFullscreen: noop,
});

export const useMarketTwoColumn = () => useContext(MarketTwoColumnContext);

export type IMarketSideListContext = {
  // Call before opening a page over the detail beside the list.
  coverDetail: () => void;
};

// Set inside the compact market list beside a detail: opening a token there
// replaces the detail instead of stacking another one.
export const MarketSideListContext = createContext<
  IMarketSideListContext | undefined
>(undefined);

export const useMarketSideList = () => useContext(MarketSideListContext);

export const useIsInMarketSideList = () => Boolean(useMarketSideList());
