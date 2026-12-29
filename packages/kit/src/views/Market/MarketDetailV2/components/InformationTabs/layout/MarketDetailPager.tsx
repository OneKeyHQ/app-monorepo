import { useMemo } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { AppPager } from '@onekeyhq/kit/src/components/AppPager';
import type {
  IAppPagerChange,
  IAppPagerProps,
  IAppPagerTabBarProps,
} from '@onekeyhq/kit/src/components/AppPager/types';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

export type IMarketDetailPagerProps = {
  children: ReactElement<{ name: string; children: ReactNode }>[];
  initialTabName?: string;
  renderHeader: () => ReactElement | null;
  renderTabBar: (props: IAppPagerTabBarProps) => ReactElement;
  onTabChange: (event: IAppPagerChange) => void;
  scrollEnabled?: boolean;
  initialHeaderHeight?: number;
  initialStickyHeaderHeight?: number;
  getStickyHeaderHeight?: (tabKey: string) => number;
  nativeTabBar?: IAppPagerProps['nativeTabBar'];
};

export function MarketDetailPager({
  children,
  initialTabName,
  renderHeader,
  renderTabBar,
  onTabChange,
  scrollEnabled,
  initialHeaderHeight,
  initialStickyHeaderHeight,
  getStickyHeaderHeight,
  nativeTabBar,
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
      testID={
        platformEnv.isNative
          ? 'market-detail-native-pager'
          : 'market-detail-information-pager'
      }
      pages={pages}
      initialTabName={initialTabName}
      renderHeader={renderHeader}
      renderTabBar={renderTabBar}
      nativeTabBar={nativeTabBar}
      onTabChange={onTabChange}
      initialHeaderHeight={initialHeaderHeight}
      initialStickyHeaderHeight={initialStickyHeaderHeight}
      getStickyHeaderHeight={getStickyHeaderHeight}
      disableScroll={scrollEnabled === false}
      disableVerticalScroll={scrollEnabled === false}
    />
  );
}
