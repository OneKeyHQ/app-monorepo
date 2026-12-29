import {
  useSafeAreaInsets,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';

// Kept for all pages: one opened while the bar is hidden cannot measure it.
let lastTabBarHeight = 0;

// What the tab bar takes off the bottom of a two-column page. The bar only
// starts to slide, and reports its height again, after the columns have
// changed. Its last height lets a page take its final size with them instead
// of once more on the way.
export function useInPageTabBarSpace(isTabBarShown: boolean) {
  const { bottom } = useSafeAreaInsets();
  const measuredHeight = useScrollContentTabBarOffset();
  if (measuredHeight) lastTabBarHeight = measuredHeight;
  return isTabBarShown ? lastTabBarHeight || bottom : 0;
}
