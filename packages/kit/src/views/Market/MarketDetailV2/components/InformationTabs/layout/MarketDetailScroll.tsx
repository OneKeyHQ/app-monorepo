import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CSSProperties, PropsWithChildren } from 'react';

import { useSharedValue } from 'react-native-reanimated';

import { useScrollContentRegistration } from '@onekeyhq/components/src/composite/ScrollContentRegistration';
import type { IHeaderScrollGestureWrapperProps } from '@onekeyhq/components/src/composite/Tabs/HeaderScrollGestureWrapper';
import { ScrollContainerList } from '@onekeyhq/components/src/composite/Tabs/List';
import type { IListViewport } from '@onekeyhq/components/src/composite/Tabs/List';
import { useAppPager } from '@onekeyhq/kit/src/components/AppPager/context';
import { useAppPagerPage } from '@onekeyhq/kit/src/components/AppPager/useAppPagerPage';

import type { FlatListProps } from 'react-native';

export function MarketDetailList<T>(
  props: FlatListProps<T> &
    Pick<
      Parameters<typeof ScrollContainerList<T>>[0],
      | 'getWebRowHeight'
      | 'webOverscanRowCount'
      | 'onMouseEnter'
      | 'onMouseLeave'
    >,
) {
  const page = useAppPagerPage();
  const registerContent = useScrollContentRegistration();
  const [element, setElement] = useState<HTMLElement | null>(null);
  const registerChild = useCallback(
    (child?: Element | null) =>
      setElement(child instanceof HTMLElement ? child : null),
    [],
  );
  useEffect(() => {
    if (element && page.isFocused) return registerContent?.(element);
  }, [element, page.isFocused, registerContent]);
  const viewport = useMemo<IListViewport>(
    () => ({
      width: page.width,
      height: page.height,
      scrollTop: page.scrollTop,
      scrollLeft: 0,
      isScrolling: false,
      onChildScroll: () => {},
      registerChild,
    }),
    [page.width, page.height, page.scrollTop, registerChild],
  );
  const data = useMemo(
    () => (props.data ? Array.from(props.data) : []),
    [props.data],
  );
  const { renderItem } = props;
  const renderRow = useCallback<
    NonNullable<Parameters<typeof ScrollContainerList<T>>[0]['renderItem']>
  >(
    ({ item, index }) => (
      <>
        {renderItem?.({
          item,
          index,
          separators: {
            highlight: () => {},
            unhighlight: () => {},
            updateProps: () => {},
          },
        })}
      </>
    ),
    [renderItem],
  );
  return (
    <ScrollContainerList
      data={data}
      extraData={props.extraData}
      keyExtractor={props.keyExtractor}
      ListHeaderComponent={props.ListHeaderComponent}
      ListFooterComponent={props.ListFooterComponent}
      ListEmptyComponent={props.ListEmptyComponent}
      contentContainerStyle={props.contentContainerStyle as CSSProperties}
      onEndReached={props.onEndReached}
      onEndReachedThreshold={props.onEndReachedThreshold}
      onMouseEnter={props.onMouseEnter}
      onMouseLeave={props.onMouseLeave}
      getWebRowHeight={props.getWebRowHeight}
      webOverscanRowCount={props.webOverscanRowCount}
      renderItem={renderRow}
      viewport={viewport}
      isVisible={page.isFocused}
    />
  );
}

export function MarketDetailHeaderGesture({
  children,
}: PropsWithChildren<IHeaderScrollGestureWrapperProps>) {
  return children;
}

export function useMarketDetailFocusedTab() {
  return useAppPager().focusedName;
}

export function useMarketDetailIsFocusedTab() {
  return useAppPagerPage().isFocused;
}

export function useMarketDetailScrollY() {
  const { scrollTop } = useAppPagerPage();
  const scrollY = useSharedValue(scrollTop);
  useEffect(() => {
    scrollY.value = scrollTop;
  }, [scrollTop, scrollY]);
  return scrollY;
}
