import type { ComponentProps } from 'react';

import { NativeScroller } from 'react-native-pager-view';

import { useAppPagerPage } from '@onekeyhq/kit/src/components/AppPager/useAppPagerPage';

export function MarketDetailScrollView(
  props: Omit<ComponentProps<typeof NativeScroller>, 'ref'>,
) {
  const page = useAppPagerPage();
  return (
    <NativeScroller
      {...props}
      testID={props.testID ?? `market-detail-scroll-${page.key}`}
      pagerScrollKey={page.key}
      style={[{ flex: 1 }, props.style]}
    />
  );
}
