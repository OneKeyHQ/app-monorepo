import type { ReactNode, Ref } from 'react';

import type { CollapsiblePagerViewProps } from 'react-native-pager-view';
import type { SharedValue } from 'react-native-reanimated';

export type IAppPagerIdentity = { key: string; name: string };
export type IAppPagerPage = IAppPagerIdentity & {
  children: ReactNode;
  nativeOwnsScroll?: boolean;
};
export type IAppPagerChange = {
  prevIndex: number;
  index: number;
  prevTabName: string;
  tabName: string;
};
export interface IAppPagerRef {
  jumpToTab: (name: string) => void;
  setIndex: (index: number) => void;
  getFocusedTab: () => string;
  getCurrentIndex: () => number;
  syncCurrentPage: () => void;
  restoreScrollPosition?: () => boolean;
}
export type IAppPagerTabBarProps = {
  focusedTab: SharedValue<string>;
  tabNames: string[];
  onTabPress: (name: string, animated?: boolean) => void;
  indexDecimal?: SharedValue<number>;
};
export type IAppPagerCommands = {
  setPage: (index: number) => void;
  setPageWithoutAnimation: (index: number) => void;
};

export type IAppPagerProps = {
  ref?: Ref<IAppPagerRef>;
  pages: readonly IAppPagerPage[];
  renderHeader?: () => ReactNode;
  renderTabBar?: (props: IAppPagerTabBarProps) => ReactNode;
  renderSubHeader?: () => ReactNode;
  initialTabName?: string;
  onTabChange?: (event: IAppPagerChange) => void;
  onIndexChange?: (index: number) => void;
  disableScroll?: boolean;
  disableVerticalScroll?: boolean;
  externalScrollHost?: HTMLElement | null;
  webHeaderHeight?: number;
  initialHeaderHeight?: number;
  initialStickyHeaderHeight?: number;
  getStickyHeaderHeight?: (pageKey: string) => number;
  // Horizontal page transition. Off on web, where a page change is instant.
  // The pager always animates a swipe, so turning this off also turns off
  // swiping between pages.
  animationEnabled?: boolean;
  isRouteFocused?: boolean;
  // Web only: each page keeps its own header offset, so switching to a page
  // that was never scrolled shows the header expanded. By default all pages
  // share one header offset, as on native.
  webPerPageHeaderOffset?: boolean;
  testID?: string;
  // The pager's own tab bar (a DOM tab bar on web). It renders above the
  // `renderTabBar` output inside the same sticky slot.
  // On native, omit selectedKey and onNativeTabPress on a controlled bar to follow the pager's
  // page keys and let its controller handle presses and selection.
  nativeTabBar?: CollapsiblePagerViewProps['nativeTabBar'];
  onNativeTabPress?: CollapsiblePagerViewProps['onNativeTabPress'];
  onNativeToolbarPress?: CollapsiblePagerViewProps['onNativeToolbarPress'];
};
