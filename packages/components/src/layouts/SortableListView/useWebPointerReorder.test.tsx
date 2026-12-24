/** @jest-environment jsdom */

import { useRef } from 'react';

import { act, fireEvent, render } from '@testing-library/react';

import { useWebPointerReorder } from './useWebPointerReorder';

function ReorderList({
  onDragEnd,
  axis = 'vertical',
  isGroup,
}: {
  onDragEnd: (move: { from: number; to: number }) => void;
  axis?: 'horizontal' | 'vertical';
  isGroup?: boolean;
}) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const { getItemProps } = useWebPointerReorder({
    axis,
    itemCount: 3,
    isGroup,
    scrollContainerRef,
    onDragEnd,
  });
  return (
    <div ref={scrollContainerRef} data-testid="list">
      {['A', 'B', 'C'].map((name, index) => (
        <div key={name} data-testid={name} {...getItemProps(index)}>
          {name}
        </div>
      ))}
    </div>
  );
}

function rect(y: number, height: number) {
  return {
    x: 0,
    y,
    width: 180,
    height,
    top: y,
    bottom: y + height,
    left: 0,
    right: 180,
    toJSON: () => ({}),
  };
}

function pointer(
  target: EventTarget,
  type: string,
  { x = 90, y, buttons }: { x?: number; y: number; buttons: number },
) {
  const event = Object.assign(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
    }),
    { pointerId: 1, isPrimary: true, pointerType: 'mouse' },
  );
  act(() => {
    target.dispatchEvent(event);
  });
}

function setup() {
  const onDragEnd = jest.fn();
  const { getByTestId } = render(<ReorderList onDragEnd={onDragEnd} />);
  const list = getByTestId('list');
  const first = getByTestId('A');
  Object.defineProperties(list, {
    clientHeight: { value: 150 },
    scrollHeight: { value: 150 },
  });
  jest.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 150));
  ['A', 'B', 'C'].forEach((name, index) => {
    jest
      .spyOn(getByTestId(name), 'getBoundingClientRect')
      .mockReturnValue(rect(index * 50, 50));
  });
  return { first, onDragEnd };
}

it('commits a drop inside the list once and cancels a drop outside it', () => {
  const { first, onDragEnd } = setup();
  pointer(first, 'pointerdown', { y: 25, buttons: 1 });
  pointer(document, 'pointermove', { y: 115, buttons: 1 });
  pointer(document, 'pointerup', { x: 200, y: 115, buttons: 0 });
  expect(onDragEnd).not.toHaveBeenCalled();

  pointer(first, 'pointerdown', { y: 25, buttons: 1 });
  pointer(document, 'pointerup', { y: 115, buttons: 0 });
  expect(onDragEnd).not.toHaveBeenCalled();

  pointer(first, 'pointerdown', { y: 25, buttons: 1 });
  pointer(document, 'pointermove', { y: 90, buttons: 1 });
  pointer(document, 'pointerup', { y: 135, buttons: 0 });
  pointer(document, 'pointerup', { y: 135, buttons: 0 });
  expect(onDragEnd).toHaveBeenCalledTimes(1);
  expect(onDragEnd).toHaveBeenCalledWith({ from: 0, to: 2 });
});

it('reaches the last slot with a wide row grabbed near its trailing edge', () => {
  const onDragEnd = jest.fn();
  const { getByTestId } = render(
    <ReorderList onDragEnd={onDragEnd} axis="horizontal" />,
  );
  const list = getByTestId('list');
  Object.defineProperties(list, {
    clientWidth: { value: 180 },
    scrollWidth: { value: 320 },
  });
  jest.spyOn(list, 'getBoundingClientRect').mockReturnValue(rect(0, 50));
  (
    [
      ['A', 0, 130],
      ['B', 130, 150],
      ['C', 280, 40],
    ] as const
  ).forEach(([name, left, width]) => {
    jest.spyOn(getByTestId(name), 'getBoundingClientRect').mockReturnValue({
      ...rect(0, 50),
      x: left,
      left,
      right: left + width,
      width,
    });
  });
  const drag = () => {
    list.scrollLeft = 0;
    pointer(getByTestId('A'), 'pointerdown', { x: 125, y: 25, buttons: 1 });
    pointer(document, 'pointermove', { x: 175, y: 25, buttons: 1 });
    list.scrollLeft = 140;
  };
  drag();
  pointer(document, 'pointerup', { x: 181, y: 25, buttons: 0 });
  expect(onDragEnd).not.toHaveBeenCalled();

  drag();
  pointer(document, 'pointerup', { x: 178, y: 25, buttons: 0 });
  expect(onDragEnd).toHaveBeenCalledWith({ from: 0, to: 2 });
});

it.each(['blur', 'page hide', 'released button'])(
  'drops a stale session on %s',
  (cause) => {
    const view = document.defaultView ?? globalThis;
    const originalListener = Object.getOwnPropertyDescriptor(
      view,
      'addEventListener',
    );
    // The shared Jest setup stubs the window's listener registration.
    Object.defineProperty(view, 'addEventListener', {
      configurable: true,
      value: EventTarget.prototype.addEventListener.bind(view),
    });
    const { first, onDragEnd } = setup();
    pointer(first, 'pointerdown', { y: 25, buttons: 1 });
    pointer(document, 'pointermove', { y: 90, buttons: 1 });
    if (cause === 'blur') {
      act(() => {
        view.dispatchEvent(new Event('blur'));
      });
    } else if (cause === 'page hide') {
      const hidden = jest
        .spyOn(document, 'hidden', 'get')
        .mockReturnValue(true);
      fireEvent(document, new Event('visibilitychange'));
      hidden.mockRestore();
    } else {
      pointer(document, 'pointermove', { y: 105, buttons: 0 });
    }
    pointer(document, 'pointerup', { y: 135, buttons: 0 });
    if (originalListener) {
      Object.defineProperty(view, 'addEventListener', originalListener);
    } else {
      Reflect.deleteProperty(view, 'addEventListener');
    }
    expect(onDragEnd).not.toHaveBeenCalled();
  },
);

it('supports keyboard lift, move, cancellation and drop', () => {
  const { first, onDragEnd } = setup();
  fireEvent.keyDown(first, { key: ' ' });
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  fireEvent.keyDown(first, { key: 'Escape' });
  expect(onDragEnd).not.toHaveBeenCalled();

  fireEvent.keyDown(first, { key: 'Enter' });
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  fireEvent.keyDown(first, { key: 'Enter' });
  expect(onDragEnd).toHaveBeenCalledWith({ from: 0, to: 1 });
});

it.each([
  ['the whole list', false, 100, 85, 440],
  ['the end of its group', true, 100, 85, 70],
  // The top of the last row has left the list when the row gets its place.
  ['the end of its group in a low list', true, 60, 35, 115],
])(
  'scrolls to %s while a row is held at the edge',
  (_, isGroup, visibleHeight, y, expectedScroll) => {
    jest.useFakeTimers();
    const onDragEnd = jest.fn();
    const { getByTestId } = render(
      <ReorderList onDragEnd={onDragEnd} isGroup={isGroup} />,
    );
    const list = getByTestId('list');
    // Three rows of 50 at the start of a longer list.
    Object.defineProperties(list, {
      clientHeight: { value: visibleHeight },
      scrollHeight: { value: 540 },
    });
    jest
      .spyOn(list, 'getBoundingClientRect')
      .mockReturnValue(rect(0, visibleHeight));
    ['A', 'B', 'C'].forEach((name, index) => {
      jest
        .spyOn(getByTestId(name), 'getBoundingClientRect')
        .mockImplementation(() => rect(index * 50 - list.scrollTop, 50));
    });
    // Lifted near its lower end, so the row itself stays above the pointer.
    pointer(getByTestId('A'), 'pointerdown', { y: 45, buttons: 1 });
    pointer(document, 'pointermove', { y, buttons: 1 });
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(list.scrollTop).toBeGreaterThanOrEqual(expectedScroll - 10);
    expect(list.scrollTop).toBeLessThanOrEqual(expectedScroll);

    // Next to the list, where only a group accepts the drop.
    pointer(document, 'pointerup', { x: 300, y, buttons: 0 });
    expect(onDragEnd.mock.calls).toEqual(isGroup ? [[{ from: 0, to: 2 }]] : []);
    jest.useRealTimers();
  },
);
