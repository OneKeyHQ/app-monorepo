import { useEffect, useLayoutEffect, useRef } from 'react';
import type {
  CSSProperties,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
  RefObject,
} from 'react';

import { mapValues } from 'lodash';

import { useWebPointerReorder } from '@onekeyhq/components/src/layouts/SortableListView/useWebPointerReorder';

import type { ViewInstance } from 'react-native';

const ROW_SELECTOR = '[data-native-list-group-member-key]';

interface IHiddenWalletReorderProps {
  containerRef: RefObject<ViewInstance | null>;
  walletIds: string[];
  onDragStart: () => void;
  onReorder: (event: { key: string; toIndex: number }) => void;
}

// The hook takes the pressed row from currentTarget. The rows belong to the
// list, so the listener is on the container and the row is added here.
const toRowEvent = <T,>(event: Event, currentTarget: HTMLElement) =>
  new Proxy(event, {
    get: (_, key): unknown =>
      key === 'currentTarget' ? currentTarget : Reflect.get(event, key, event),
  }) as unknown as T;

const addStyle = (
  node: HTMLElement | null | undefined,
  style: CSSProperties,
) => {
  if (node) Object.assign(node.style, style);
  return () =>
    node &&
    Object.assign(
      node.style,
      mapValues(style, () => ''),
    );
};

/**
 * The list moves a hardware wallet as one item, also when the drag starts on
 * one of its hidden wallets. This takes those drags over and sorts the hidden
 * wallets inside their hardware wallet.
 */
export function HiddenWalletReorder({
  containerRef,
  walletIds,
  onDragStart,
  onReorder,
}: IHiddenWalletReorderProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const { draggingIndex, getItemProps } = useWebPointerReorder({
    axis: 'vertical',
    itemCount: walletIds.length,
    isGroup: true,
    scrollContainerRef: viewportRef,
    onDragStart,
    onDragEnd: ({ from, to }) =>
      onReorder({ key: walletIds[from], toIndex: to }),
  });

  // The list creates and drops rows while it scrolls, so look them up again.
  const bindRows = () => {
    const rows = Array.from(
      viewportRef.current?.querySelectorAll<HTMLElement>(ROW_SELECTOR) ?? [],
    );
    return walletIds.map((id, index) => {
      const row = rows.find(
        ({ dataset }) => dataset.nativeListGroupMemberKey === id,
      );
      getItemProps(index).ref(row ?? null);
      return row;
    });
  };

  const handleStart = (event: PointerEvent | TouchEvent) => {
    const row = (event.target as Element).closest<HTMLElement>(ROW_SELECTOR);
    const key = row?.dataset.nativeListGroupMemberKey ?? '';
    if (!row || !walletIds.includes(key)) return;
    const item = getItemProps(walletIds.indexOf(key));
    if (!('onPointerDown' in item)) return;
    const viewport = row.closest<HTMLDivElement>('.ok-native-list-viewport');
    viewportRef.current = viewport;
    bindRows();
    if ('touches' in event) {
      item.onTouchStartCapture(
        toRowEvent<ReactTouchEvent<HTMLElement>>(event, row),
      );
      return;
    }
    // The list is ready to drag the whole hardware wallet with this pointer.
    const { pointerId } = event;
    viewport?.dispatchEvent(new PointerEvent('pointercancel', { pointerId }));
    item.onPointerDown(toRowEvent<ReactPointerEvent<HTMLElement>>(event, row));
  };
  const handleStartRef = useRef(handleStart);
  handleStartRef.current = handleStart;
  useEffect(() => {
    const container = containerRef.current as unknown as HTMLElement | null;
    const start = (event: PointerEvent | TouchEvent) =>
      handleStartRef.current(event);
    container?.addEventListener('pointerdown', start);
    container?.addEventListener('touchstart', start, { passive: true });
    return () => {
      container?.removeEventListener('pointerdown', start);
      container?.removeEventListener('touchstart', start);
    };
  }, [containerRef]);

  // On every render, because the list resets the style of a row it redraws.
  useLayoutEffect(() => {
    if (draggingIndex === null) return;
    const resets = bindRows().map((row, index) =>
      addStyle(row, {
        ...getItemProps(index).style,
        // The row itself is see-through, and it covers the others.
        ...(index === draggingIndex && { backgroundColor: 'var(--bgSubdued)' }),
      }),
    );
    // No wallet below the pointer lights up during the drag.
    const content = viewportRef.current?.firstElementChild;
    resets.push(addStyle(content as HTMLElement, { pointerEvents: 'none' }));
    return () => resets.forEach((reset) => reset());
  });

  return null;
}
