import { useCallback } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { FlatList } from 'react-native';
import { NativeScroller } from 'react-native-pager-view';
import { useSharedValue } from 'react-native-reanimated';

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

export function MarketDetailScrollView(
  props: Omit<
    ComponentProps<typeof NativeScroller>,
    'ref' | 'keyboardShouldPersistTaps'
  > &
    Pick<ScrollViewProps, 'keyboardShouldPersistTaps'>,
) {
  const page = useAppPagerPage();
  if (!page.key) {
    let keyboardShouldPersistTaps = props.keyboardShouldPersistTaps;
    if (typeof keyboardShouldPersistTaps === 'boolean') {
      keyboardShouldPersistTaps = keyboardShouldPersistTaps
        ? 'always'
        : 'never';
    }
    return (
      <Tabs.ScrollView
        {...props}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      />
    );
  }
  return (
    <NativeScroller
      {...props}
      testID={props.testID ?? `market-detail-scroll-${page.key}`}
      pagerScrollKey={page.key}
      style={[{ flex: 1 }, props.style]}
    />
  );
}

export function MarketDetailList<T>(props: FlatListProps<T>) {
  const page = useAppPagerPage();
  const renderScrollComponent = useCallback(
    (scrollProps: ScrollViewProps) => (
      <NativeScroller
        {...scrollProps}
        pagerScrollKey={page.key}
        // FlatList retains virtualization and owns its content/viewport events.
        onScroll={(event) => {
          if (page.scrollY)
            page.scrollY.value = event.nativeEvent.contentOffset.y;
          scrollProps.onScroll?.(event);
        }}
      />
    ),
    [page],
  );
  if (!page.key) {
    return <Tabs.FlatList<T> {...props} />;
  }
  return (
    <FlatList<T>
      {...props}
      testID={props.testID ?? `market-detail-list-${page.key}`}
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

export function useMarketDetailScrollY() {
  const { scrollY } = useAppPagerPage();
  const fallback = useSharedValue(0);
  return scrollY ?? fallback;
}
