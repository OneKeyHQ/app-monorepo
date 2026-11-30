import { useMemo } from 'react';

import { AppPager } from '@onekeyhq/kit/src/components/AppPager';

import type { IMarketDetailPagerProps } from './MarketDetailPager';

export function MarketDetailPager({
  children,
  scrollEnabled,
  ...props
}: IMarketDetailPagerProps) {
  const pages = useMemo(
    () =>
      children.map((tab) => ({
        key: String(tab.key),
        name: tab.props.name,
        children: tab.props.children,
        nativeOwnsScroll: true,
      })),
    [children],
  );
  return (
    <AppPager
      {...props}
      pages={pages}
      disableScroll={scrollEnabled === false}
      disableVerticalScroll={scrollEnabled === false}
      testID="market-detail-native-pager"
    />
  );
}
