import { useRef } from 'react';

import {
  usePageFooterSafeAreaBottom,
  usePageFooterTabBarHeight,
  useSafeAreaInsets,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';

import { useMarketTwoColumn } from '../../MarketTabLayout/MarketTwoColumnContext';

// Keeps the trade buttons from touching the tab bar that floats under them.
const TAB_BAR_GAP = 12;

// On iPad the tab bar stays under a detail that sits beside the market list,
// and is hidden while the detail is full screen. The bar only starts to slide,
// and reports its height again, after the columns have changed. Its last height
// lets the page take its final size with them instead of once more on the way.
export function useMarketDetailTabBarSpace() {
  const { isListShown } = useMarketTwoColumn();
  const { bottom } = useSafeAreaInsets();
  const measuredHeight = useScrollContentTabBarOffset();
  const lastHeightRef = useRef(0);
  if (measuredHeight) lastHeightRef.current = measuredHeight;
  return isListShown ? lastHeightRef.current || bottom : 0;
}

// The footer's placeholder can render before a one-column detail has hidden
// the tab bar, so it only makes room for one that stays.
export function useMarketDetailFooterSkeletonInset() {
  const tabBarSpace = useMarketDetailTabBarSpace();
  const { bottom } = useSafeAreaInsets();
  return tabBarSpace ? tabBarSpace + TAB_BAR_GAP : bottom;
}

// The detail's footer is a plain flex sibling, not a Page.Footer, so it claims
// the bottom inset itself. In one column the detail hides the tab bar, and the
// bar's height is the safety net for a missed HideTabBar request.
export function useMarketDetailFooterInset() {
  const { canFullscreen } = useMarketTwoColumn();
  const twoColumnInset = useMarketDetailFooterSkeletonInset();
  const safeAreaBottom = usePageFooterSafeAreaBottom();
  const tabBarHeight = usePageFooterTabBarHeight();
  return canFullscreen ? twoColumnInset : safeAreaBottom + tabBarHeight;
}
