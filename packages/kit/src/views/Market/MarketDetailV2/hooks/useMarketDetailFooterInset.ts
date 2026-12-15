import {
  usePageFooterSafeAreaBottom,
  usePageFooterTabBarHeight,
  useSafeAreaInsets,
} from '@onekeyhq/components';
import { useInPageTabBarSpace } from '@onekeyhq/kit/src/components/InPageTwoColumn/useInPageTabBarSpace';
import { getIPadActionBarWidthProps } from '@onekeyhq/kit/src/utils/iPadActionBarWidth';

import { useMarketTwoColumn } from '../../MarketTabLayout/MarketTwoColumnContext';

// Keeps the trade buttons from touching the tab bar that floats under them.
const TAB_BAR_GAP = 12;

// On iPad the tab bar stays under a detail that sits beside the market list,
// and is hidden while the detail is full screen.
export function useMarketDetailTabBarSpace() {
  const { isListShown } = useMarketTwoColumn();
  return useInPageTabBarSpace(isListShown);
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

// Beside the market list the footer fills its half of the window. A detail as
// wide as the iPad keeps the position line and the buttons together instead.
export function useMarketDetailFooterWidthProps() {
  const { isListShown } = useMarketTwoColumn();
  return isListShown ? undefined : getIPadActionBarWidthProps();
}
