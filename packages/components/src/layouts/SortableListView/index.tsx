import {
  forwardRef,
  isValidElement,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import type {
  CSSProperties,
  ForwardedRef,
  ReactElement,
  ReactNode,
  PointerEvent as ReactPointerEvent,
} from 'react';

import { noop } from 'lodash';

import { useStyle } from '@onekeyhq/components/src/shared/tamagui';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import sortableListViewUtils from './sortableListViewUtils';
import { useWebPointerReorder } from './useWebPointerReorder';

import type {
  IDragEndParams,
  ISortableListViewProps,
  ISortableListViewRef,
} from './types';

const EMPTY_CONTENT_CONTAINER_STYLE = {};
const DRAG_HANDLE_PROPS = { sortableDragHandle: 'true' };

function renderSlot(slot: unknown): ReactNode {
  if (!slot) return null;
  if (isValidElement(slot)) return slot;
  if (typeof slot === 'function') {
    const SlotComponent = slot as () => ReactNode;
    return <SlotComponent />;
  }
  return null;
}

function BaseSortableListView<T>(
  {
    data,
    renderItem,
    enabled = true,
    onDragBegin,
    onDragEnd,
    keyExtractor,
    getItemLayout,
    contentContainerStyle = EMPTY_CONTENT_CONTAINER_STYLE,
    ListHeaderComponent,
    ListFooterComponent,
    ListEmptyComponent,
    getItemDragDisabled,
    scrollEnabled = true,
    onScroll,
    onScrollOffsetChange,
    testID,
    ...restProps
  }: ISortableListViewProps<T>,
  ref: ForwardedRef<ISortableListViewRef<T>> | undefined,
) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const rawContentStyle = useStyle(
    contentContainerStyle as Record<string, unknown>,
    { resolveValues: 'auto' },
  ) as CSSProperties;

  const rawContainerStyle = useStyle(restProps as Record<string, unknown>, {
    resolveValues: 'auto',
  }) as CSSProperties;

  useImperativeHandle(
    ref,
    () =>
      ({
        scrollToOffset: ({
          offset,
          animated,
        }: {
          offset: number;
          animated?: boolean;
        }) => {
          scrollContainerRef.current?.scrollTo({
            top: offset,
            behavior: animated ? 'smooth' : 'auto',
          });
        },
        scrollToEnd: ({ animated } = { animated: true }) => {
          const el = scrollContainerRef.current;
          if (!el) return;
          el.scrollTo({
            top: el.scrollHeight,
            behavior: animated ? 'smooth' : 'auto',
          });
        },
        scrollToIndex: ({
          index,
          animated,
        }: {
          index: number;
          animated?: boolean;
        }) => {
          const el = scrollContainerRef.current;
          if (!el) return;
          const offset = getItemLayout ? getItemLayout(data, index).offset : 0;
          el.scrollTo({
            top: offset,
            behavior: animated ? 'smooth' : 'auto',
          });
        },
      }) as unknown as ISortableListViewRef<T>,
    [data, getItemLayout],
  );

  const handleDragStart = useCallback(
    (sourceIndex: number) => {
      appEventBus.emit(EAppEventBusNames.onDragBeginInListView, undefined);
      onDragBegin?.(sourceIndex);
    },
    [onDragBegin],
  );

  const handleDragCancel = useCallback(() => {
    appEventBus.emit(EAppEventBusNames.onDragEndInListView, undefined);
  }, []);

  const handleDragEnd = useCallback(
    ({ from, to }: { from: number; to: number }) => {
      appEventBus.emit(EAppEventBusNames.onDragEndInListView, undefined);
      if (from === to || from < 0 || to < 0 || from >= data.length) {
        return;
      }
      const reloadData = [...data];
      const [dragItem] = reloadData.splice(from, 1);
      if (dragItem === undefined) {
        return;
      }
      reloadData.splice(to, 0, dragItem);

      const params: IDragEndParams<T> = {
        data: reloadData,
        from,
        to,
      };
      const result =
        sortableListViewUtils.convertToDragEndParamsWithItem(params);
      onDragEnd?.(result);
    },
    [data, onDragEnd],
  );

  const isItemDisabled = useCallback(
    (index: number) => {
      const item = data[index];
      if (item === undefined) return true;
      return Boolean(getItemDragDisabled?.(item, index));
    },
    [data, getItemDragDisabled],
  );

  const { draggingIndex, setItemRef, handlePointerDown, getItemStyle } =
    useWebPointerReorder({
      axis: 'vertical',
      itemCount: data.length,
      enabled,
      scrollContainerRef,
      isItemDisabled,
      onDragStart: handleDragStart,
      onDragEnd: handleDragEnd,
      onDragCancel: handleDragCancel,
    });

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    onScrollOffsetChange?.(el.scrollTop);
    if (onScroll) {
      onScroll({
        nativeEvent: {
          contentOffset: { x: el.scrollLeft, y: el.scrollTop },
          contentSize: { width: el.scrollWidth, height: el.scrollHeight },
          layoutMeasurement: { width: el.clientWidth, height: el.clientHeight },
        },
      } as never);
    }
  }, [onScroll, onScrollOffsetChange]);

  const handleItemPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const indexStr = e.currentTarget.dataset.sortableItemIndex;
      if (indexStr === undefined) return;
      handlePointerDown(Number(indexStr), e);
    },
    [handlePointerDown],
  );

  const containerStyle = useMemo<CSSProperties>(
    () => ({
      display: 'flex',
      flexDirection: 'column',
      flex: 1,
      minHeight: 0,
      height: '100%',
      overflowY: scrollEnabled ? 'auto' : 'hidden',
      overflowX: 'hidden',
      ...rawContainerStyle,
    }),
    [rawContainerStyle, scrollEnabled],
  );

  const contentStyle = useMemo<CSSProperties>(
    () => ({
      display: 'flex',
      flexDirection: 'column',
      ...rawContentStyle,
    }),
    [rawContentStyle],
  );

  return (
    <div
      ref={scrollContainerRef}
      data-testid={testID}
      onScroll={onScroll || onScrollOffsetChange ? handleScroll : undefined}
      style={containerStyle}
    >
      <div style={contentStyle}>
        {renderSlot(ListHeaderComponent)}
        {data.length === 0
          ? renderSlot(ListEmptyComponent)
          : data.map((item, index) => {
              const id = keyExtractor(item, index);
              const itemKey = id ? String(id) : String(index);
              const isActive = draggingIndex === index;
              return (
                <div
                  key={itemKey}
                  ref={setItemRef(index)}
                  data-sortable-item-index={index}
                  onPointerDown={handleItemPointerDown}
                  style={getItemStyle(index)}
                >
                  {renderItem({
                    item,
                    index,
                    getIndex: () => index,
                    drag: noop,
                    isActive,
                    dragProps: enabled ? DRAG_HANDLE_PROPS : undefined,
                  })}
                </div>
              );
            })}
        {renderSlot(ListFooterComponent)}
      </div>
    </div>
  );
}

/** @deprecated Use NativeList from @onekeyfe/react-native-native-list for supported content reordering. */
export const SortableListView = forwardRef(BaseSortableListView) as <T>(
  props: ISortableListViewProps<T> & {
    ref?: ForwardedRef<ISortableListViewRef<T>>;
  },
) => ReactElement | null;

export * from './types';
