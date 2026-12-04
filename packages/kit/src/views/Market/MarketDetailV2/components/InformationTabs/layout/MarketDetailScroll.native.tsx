import { useCallback } from 'react';
import type { ReactNode } from 'react';

import { FlatList } from 'react-native';
import { NativeScroller } from 'react-native-pager-view';

import { Tabs } from '@onekeyhq/components';
import { useAppPager } from '@onekeyhq/kit/src/components/AppPager/context';
import { useAppPagerPage } from '@onekeyhq/kit/src/components/AppPager/useAppPagerPage';

import type { FlatListProps, ScrollViewProps } from 'react-native';

export function MarketDetailHeaderGesture({
  children,
}: {
  children: ReactNode;
}) {
  // The pager owns header gestures on native, including nested scroll views.
  return children;
}

export function MarketDetailList<T>(props: FlatListProps<T>) {
  const { key } = useAppPagerPage();
  const renderScrollComponent = useCallback(
    (scrollProps: ScrollViewProps) => (
      <NativeScroller {...scrollProps} pagerScrollKey={key} />
    ),
    [key],
  );
  if (!key) {
    return <Tabs.FlatList<T> {...props} />;
  }
  return (
    <FlatList<T>
      {...props}
      testID={props.testID ?? `market-detail-list-${key}`}
      style={[{ flex: 1 }, props.style]}
      renderScrollComponent={renderScrollComponent}
    />
  );
}

export function useMarketDetailFocusedTab() {
  return useAppPager().focusedName;
}

export function useMarketDetailIsFocusedTab() {
  return useAppPagerPage().isFocused;
}
