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
  // The detail sits at half width beside the list. False while the detail or
  // its chart covers the window, and until the list has slid back in.
  isListShown: boolean;
  // A page opened from the market home has its place in the left column. It
  // hides the tab bar, and leaves together with the detail.
  isListPageOpen: boolean;
  setChartFullscreen: (value: boolean) => void;
  // Set for a detail beside the list, also while it is full screen: lets its
  // footer move with the column.
  detailMotion?: IMarketDetailMotion;
  // Set while going back leads to a list page: slides the detail out, then has
  // `leave` close it.
  closePage?: (leave: () => void) => void;
};

const noop = () => {};

export const MarketTwoColumnContext = createContext<IMarketTwoColumnContext>({
  isListShown: false,
  isListPageOpen: false,
  setChartFullscreen: noop,
});

export const useMarketTwoColumn = () => useContext(MarketTwoColumnContext);

// The tab bar stays under a detail beside the market home.
export function useIsMarketDetailAboveTabBar() {
  const { isListShown, isListPageOpen } = useMarketTwoColumn();
  return isListShown && !isListPageOpen;
}

export type IMarketSideListContext = {
  // The row of the detail beside the list.
  selectedRowKey: string | undefined;
  // Opens a page over the list, and closes the detail beside it.
  openListPage: (page: IMarketListPage) => void;
};

// Set inside the list page beside a detail.
export const MarketSideListContext = createContext<
  IMarketSideListContext | undefined
>(undefined);

export const useMarketSideList = () => useContext(MarketSideListContext);

// Opening a token in the list beside a detail replaces that detail instead of
// stacking another one.
export function useMarketSideListOptions<T extends object>(options?: T) {
  const isInSideList = Boolean(useMarketSideList());
  return isInSideList ? { ...options, replaceCurrentDetail: true } : options;
}
