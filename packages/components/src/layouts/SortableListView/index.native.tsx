import { forwardRef, useCallback } from 'react';
import type { ForwardedRef, ReactElement } from 'react';

import { noop } from 'lodash';
import { FlatList } from 'react-native';

import {
  usePropsAndStyle,
  useStyle,
} from '@onekeyhq/components/src/shared/tamagui';

import type { ISortableListViewProps, ISortableListViewRef } from './types';
import type {
  FlatListProps,
  ListRenderItem,
  StyleProp,
  ViewStyle,
} from 'react-native';

function BaseSortableListView<T>(
  {
    data,
    keyExtractor,
    renderItem,
    enabled: _enabled,
    tabIntegrated: _tabIntegrated,
    useFlashList: _useFlashList,
    containerStyle: _containerStyle,
    contentContainerStyle = {},
    columnWrapperStyle,
    ListHeaderComponentStyle = {},
    ListFooterComponentStyle = {},
    onDragBegin: _onDragBegin,
    onDragEnd: _onDragEnd,
    onScrollOffsetChange: _onScrollOffsetChange,
    renderPlaceholder: _renderPlaceholder,
    getItemDragDisabled: _getItemDragDisabled,
    ...props
  }: ISortableListViewProps<T>,
  ref: ForwardedRef<ISortableListViewRef<T>> | undefined,
) {
  const [restProps, style] = usePropsAndStyle(props, {
    resolveValues: 'auto',
  });
  const rawContentContainerStyle = useStyle(
    contentContainerStyle as Record<string, unknown>,
    { resolveValues: 'auto' },
  );
  const columnStyle = useStyle(
    (columnWrapperStyle || {}) as Record<string, unknown>,
    { resolveValues: 'auto' },
  );
  const listHeaderStyle = useStyle(
    ListHeaderComponentStyle as Record<string, unknown>,
    { resolveValues: 'auto' },
  );
  const listFooterStyle = useStyle(
    ListFooterComponentStyle as Record<string, unknown>,
    { resolveValues: 'auto' },
  );

  const handleRenderItem = useCallback<ListRenderItem<T>>(
    ({ item, index }) =>
      renderItem({
        item,
        index,
        getIndex: () => index,
        drag: noop,
        isActive: false,
        dragProps: undefined,
      }) as ReactElement | null,
    [renderItem],
  );

  return (
    <FlatList<T>
      ref={ref}
      style={style as StyleProp<ViewStyle>}
      columnWrapperStyle={columnWrapperStyle ? columnStyle : undefined}
      ListHeaderComponentStyle={listHeaderStyle}
      ListFooterComponentStyle={listFooterStyle}
      contentContainerStyle={rawContentContainerStyle}
      data={data}
      keyExtractor={keyExtractor}
      renderItem={handleRenderItem}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      {...(restProps as Partial<FlatListProps<T>>)}
    />
  );
}

/** @deprecated Use NativeList from @onekeyfe/react-native-native-list for supported content reordering. */
export const SortableListView = forwardRef(BaseSortableListView) as <T>(
  props: ISortableListViewProps<T> & {
    ref?: ForwardedRef<ISortableListViewRef<T>>;
  },
) => ReactElement | null;

export * from './types';
