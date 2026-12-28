import type { ComponentProps } from 'react';

import { NativeScroller } from 'react-native-pager-view';

import { useAppPagerPage } from '@onekeyhq/kit/src/components/AppPager/useAppPagerPage';

// Throttle native scroll events when the consumer does not observe onScroll,
// avoiding per-frame payload allocations and JS bridge dispatches on Android.
const IDLE_SCROLL_EVENT_THROTTLE_MS = 1000;

export function MarketDetailScrollView(
  props: Omit<ComponentProps<typeof NativeScroller>, 'ref'>,
) {
  const page = useAppPagerPage();
  const scrollEventThrottle =
    props.scrollEventThrottle ??
    (props.onScroll ? undefined : IDLE_SCROLL_EVENT_THROTTLE_MS);
  return (
    <NativeScroller
      {...props}
      scrollEventThrottle={scrollEventThrottle}
      testID={props.testID ?? `market-detail-scroll-${page.key}`}
      pagerScrollKey={page.key}
      style={[{ flex: 1 }, props.style]}
    />
  );
}
