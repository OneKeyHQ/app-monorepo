import { createContext, useContext } from 'react';

import type { IMarketListPage } from './marketTabLayoutState';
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
  // A page opened from the market home has its place in the left column. It
  // hides the tab bar, and leaves together with the detail.
  isListPageOpen: boolean;
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  setChartFullscreen: (value: boolean) => void;
  // Set while the detail can go full screen: lets its footer move with it.
  detailMotion?: IMarketDetailMotion;
  // Set while going back leads to a list page: slides the detail out, then has
  // `leave` close it.
  closePage?: (leave: () => void) => void;
};

const noop = () => {};

export const MarketTwoColumnContext = createContext<IMarketTwoColumnContext>({
  canFullscreen: false,
  isListShown: false,
  isListPageOpen: false,
  isFullscreen: false,
  toggleFullscreen: noop,
  setChartFullscreen: noop,
});

export const useMarketTwoColumn = () => useContext(MarketTwoColumnContext);

export type IMarketSideListContext = {
  // Opens a page over the list, with the detail staying beside it.
  openListPage: (page: IMarketListPage) => void;
};

// Set inside the list page beside a detail: opening a token there replaces the
// detail instead of stacking another one.
export const MarketSideListContext = createContext<
  IMarketSideListContext | undefined
>(undefined);

export const useMarketSideList = () => useContext(MarketSideListContext);

export const useIsInMarketSideList = () => Boolean(useMarketSideList());
