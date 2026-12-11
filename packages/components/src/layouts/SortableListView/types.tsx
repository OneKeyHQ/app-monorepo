import type { StackStyle } from '@onekeyhq/components/src/shared/tamagui';

import type { IListSlotComponent } from '../ListView/types';
import type { FlatList, FlatListProps } from 'react-native';

export type IDragEndParams<T> = {
  data: T[];
  from: number;
  to: number;
};

export type IDragEndParamsWithItem<T> = IDragEndParams<T> & {
  dragItem: T;
  prevItem: T | undefined;
  nextItem: T | undefined;
};

export type ISortableListViewRef<T> = FlatList<T>;

export type IRenderItemParams<T> = {
  item: T;
  getIndex: () => number | undefined;
  drag: () => void;
  isActive: boolean;
  dragProps: Record<string, any> | undefined;
  index: number;
};

export type ISortableListViewProps<T> = Omit<
  FlatListProps<T>,
  | 'data'
  | 'renderItem'
  | 'CellRendererComponent'
  | 'keyExtractor'
  | 'getItemLayout'
  | 'contentContainerStyle'
  | 'columnWrapperStyle'
  | 'ListHeaderComponentStyle'
  | 'ListFooterComponentStyle'
  | 'ListHeaderComponent'
  | 'ListFooterComponent'
  | 'ListEmptyComponent'
> &
  StackStyle & {
    ref?: any;
    data: T[];
    keyExtractor: (item: T, index: number) => string;
    renderItem: (params: IRenderItemParams<T>) => React.ReactNode;
    /**
     * @deprecated
     * @description: Will be removed in FlashListV2
     */
    getItemLayout?: (
      item: ArrayLike<T> | undefined | null,
      index: number,
    ) => { length: number; offset: number; index: number };
    useFlashList?: boolean;
    enabled?: boolean;
    containerStyle?: StackStyle;
    contentContainerStyle?: StackStyle;
    columnWrapperStyle?: StackStyle;
    ListHeaderComponentStyle?: StackStyle;
    ListFooterComponentStyle?: StackStyle;
    ListHeaderComponent?: IListSlotComponent;
    ListFooterComponent?: IListSlotComponent;
    ListEmptyComponent?: IListSlotComponent;
    onDragBegin?: (index: number) => void;
    onDragEnd?: (params: IDragEndParamsWithItem<T>) => void;
    onScrollOffsetChange?: (scrollOffset: number) => void;
    renderPlaceholder?: (params: { item: T; index: number }) => React.ReactNode;
    getItemDragDisabled?: (item: T, index: number) => boolean;
    // Whether this list is integrated inside a collapsible tab container (native only)
    tabIntegrated?: boolean;
  };
