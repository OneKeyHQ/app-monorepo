import { useRef } from 'react';

import {
  useSafeAreaInsets,
  useScrollContentTabBarOffset,
} from '@onekeyhq/components';

// What the tab bar takes off the bottom of a two-column page. The bar only
// starts to slide, and reports its height again, after the columns have
// changed. Its last height lets a page take its final size with them instead
// of once more on the way.
export function useInPageTabBarSpace(isTabBarShown: boolean) {
  const { bottom } = useSafeAreaInsets();
  const measuredHeight = useScrollContentTabBarOffset();
  const lastHeightRef = useRef(0);
  if (measuredHeight) lastHeightRef.current = measuredHeight;
  return isTabBarShown ? lastHeightRef.current || bottom : 0;
}
