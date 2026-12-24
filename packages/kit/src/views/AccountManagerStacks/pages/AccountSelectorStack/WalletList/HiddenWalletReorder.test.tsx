/** @jest-environment jsdom */

import { useRef } from 'react';
import type { ReactNode, RefObject } from 'react';

import { NativeList } from '@onekeyfe/react-native-native-list';
import { act, cleanup, render, screen } from '@testing-library/react';

import { HiddenWalletReorder } from './HiddenWalletReorder';

import type {
  IdentityRow,
  NativeListSnapshot,
} from '@onekeyfe/react-native-native-list';
import type { ViewInstance } from 'react-native';

// The list and the drag are the real ones: this is about which of them reacts.
jest.mock('react-native', () => {
  const { forwardRef } = jest.requireActual<typeof import('react')>('react');
  return {
    View: forwardRef<HTMLDivElement, { children?: ReactNode }>(
      function MockView({ children }, ref) {
        return <div ref={ref}>{children}</div>;
      },
    ),
  };
});
jest.mock(
  '@onekeyhq/components/src/layouts/SortableListView/useWebPointerReorder',
  () =>
    jest.requireActual<object>(
      '../../../../../../../components/src/layouts/SortableListView/useWebPointerReorder',
    ),
);
jest.mock('@onekeyfe/react-native-image/icon/dom', () => ({
  createNamedIcon: () => document.createElement('span'),
}));

class MockPointerEvent extends MouseEvent {
  readonly pointerId: number;

  readonly pointerType: string;

  readonly isPrimary = true;

  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 0;
    this.pointerType = init.pointerType ?? '';
  }
}

const HIDDEN = ['h1', 'h2', 'h3'];
const MEMBERS = ['hw-1', ...HIDDEN, 'add-hidden:hw-1'];
// hd-1 is the first row, then the members of hw-1, one every 80 units.
const centerOf = (key: string) => 80 * (1 + MEMBERS.indexOf(key)) + 34;

const onListReorder = jest.fn();
const onRowAction = jest.fn();
const onHiddenDragStart = jest.fn();
const onHiddenReorder = jest.fn();

const toRow = (key: string, title = key): IdentityRow => ({
  type: 'identity',
  key,
  testID: key,
  presentation: 'walletSidebar',
  height: 68,
  title,
  leading: { kind: 'wallet' },
  draggable: !key.startsWith('add-hidden'),
});
const toSnapshot = (generation: number): NativeListSnapshot => ({
  schemaVersion: 1,
  generation,
  layout: { kind: 'linear', itemSpacing: 12 },
  rows: [
    toRow('hd-1'),
    {
      type: 'walletGroup',
      key: 'hw-1',
      parent: toRow('hw-1', `hw-1 ${generation}`),
      children: MEMBERS.slice(1).map((key) => toRow(key)),
      draggable: true,
    },
  ],
  // cspell:ignore reorderable
  capabilities: { reorderable: true },
});

function WalletList({ generation = 1, isListAlone = false }) {
  const containerRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={containerRef}>
      <NativeList
        snapshot={toSnapshot(generation)}
        onReorder={onListReorder}
        onRowAction={onRowAction}
      />
      {isListAlone ? null : (
        <HiddenWalletReorder
          containerRef={containerRef as unknown as RefObject<ViewInstance>}
          walletIds={HIDDEN}
          onDragStart={onHiddenDragStart}
          onReorder={onHiddenReorder}
        />
      )}
    </div>
  );
}

const row = (key: string) => screen.getByTestId(key);
const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));
const pointer = (target: EventTarget, type: string, y: number, x = 60) =>
  act(() => {
    target.dispatchEvent(
      new MockPointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        buttons: type === 'pointerup' ? 0 : 1,
        pointerId: 1,
        pointerType: 'mouse',
      }),
    );
  });
const touch = (type: string, key: string, clientY: number) =>
  act(() => {
    const point = { identifier: 1, clientX: 60, clientY };
    row(key).dispatchEvent(
      Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
        touches: type === 'touchend' ? [] : [point],
        changedTouches: [point],
      }),
    );
  });
// The list shows a copy of the hardware wallet below the pointer.
const isListDragging = () =>
  document.querySelector<HTMLElement>('.ok-native-list-reorder-preview')
    ?.hidden === false;
const lift = (key: string, toY: number) => {
  pointer(row(key), 'pointerdown', centerOf(key));
  pointer(row(key), 'pointermove', toY);
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  Object.assign(globalThis, { PointerEvent: MockPointerEvent });
  const element = HTMLElement.prototype;
  jest.spyOn(element, 'clientHeight', 'get').mockReturnValue(545);
  jest.spyOn(element, 'clientWidth', 'get').mockReturnValue(128);
  jest
    .spyOn(element, 'getBoundingClientRect')
    .mockImplementation(function getRect(this: HTMLElement) {
      const key = this.dataset.nativeListGroupMemberKey;
      const top = key ? centerOf(key) - 34 : 0;
      const height = key ? 68 : 545;
      return {
        top,
        bottom: top + height,
        height,
        left: 0,
        right: 128,
        width: 128,
      } as DOMRect;
    });
});
afterEach(() => {
  cleanup();
  // A drop swallows the click that follows it until the next task.
  jest.runOnlyPendingTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('is needed because the list moves the whole hardware wallet', () => {
  render(<WalletList isListAlone />);
  lift('h1', 10);
  expect(isListDragging()).toBe(true);
  pointer(row('h1'), 'pointerup', 10);
  expect(onListReorder).toHaveBeenCalledWith(
    expect.objectContaining({ key: 'hw-1', toIndex: 0 }),
  );
});

it('sorts a hidden wallet inside its hardware wallet', () => {
  render(<WalletList />);
  const getStyles = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>('.ok-native-list-viewport *'),
      ({ style }) => style.cssText,
    );
  const before = getStyles();
  lift('h1', centerOf('h2') + 10);
  expect(onHiddenDragStart).toHaveBeenCalledTimes(1);
  expect(row('h1').style.transform).toBe('translate3d(0, 90px, 0)');
  expect(row('h2').style.transform).toBe('translate3d(0, -80px, 0)');
  expect(row('h3').style.transform).toBe('');
  expect(isListDragging()).toBe(false);

  // The list is narrow, so the pointer may be next to it at the end.
  pointer(row('h1'), 'pointerup', centerOf('h2') + 10, 400);
  expect(onHiddenReorder).toHaveBeenCalledTimes(1);
  expect(onHiddenReorder).toHaveBeenCalledWith({ key: 'h1', toIndex: 1 });
  expect(onListReorder).not.toHaveBeenCalled();
  // Nothing of the drag stays behind, or the list could not be pressed again.
  expect(getStyles()).toEqual(before);
});

it('leaves everything else to the list', () => {
  render(<WalletList />);
  pointer(row('h2'), 'pointerdown', centerOf('h2'));
  pointer(row('h2'), 'pointerup', centerOf('h2'));
  act(() => row('h2').click());
  expect(onRowAction).toHaveBeenCalledWith(
    expect.objectContaining({ rowKey: 'h2', actionKey: 'press' }),
  );

  lift('hw-1', 10);
  pointer(row('hw-1'), 'pointerup', 10);
  expect(onListReorder).toHaveBeenCalledWith(
    expect.objectContaining({ key: 'hw-1', toIndex: 0 }),
  );
  expect(onHiddenDragStart).not.toHaveBeenCalled();
  expect(onHiddenReorder).not.toHaveBeenCalled();
});

it('goes on when the list redraws its rows during the drag', () => {
  const { rerender } = render(<WalletList />);
  lift('h3', centerOf('h1') - 1);
  rerender(<WalletList generation={2} />);
  expect(row('hw-1').textContent).toBe('hw-1 2');
  expect(row('h3').style.transform).toBe('translate3d(0, -160px, 0)');
  expect(row('h1').style.transform).toBe('translate3d(0, 80px, 0)');
  pointer(row('h3'), 'pointerup', centerOf('h1') - 1);
  expect(onHiddenReorder).toHaveBeenCalledWith({ key: 'h3', toIndex: 0 });
});

it('puts the wallet back on Escape', () => {
  render(<WalletList />);
  lift('h1', centerOf('h3'));
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  expect(row('h1').style.transform).toBe('');
  pointer(row('h1'), 'pointerup', centerOf('h3'));
  expect(onHiddenReorder).not.toHaveBeenCalled();
  expect(onListReorder).not.toHaveBeenCalled();
});

it('sorts with a finger after a short hold', () => {
  render(<WalletList />);
  act(() => {
    row('h1').dispatchEvent(
      new MockPointerEvent('pointerdown', {
        bubbles: true,
        clientX: 60,
        clientY: centerOf('h1'),
        pointerId: 2,
        pointerType: 'touch',
      }),
    );
  });
  touch('touchstart', 'h1', centerOf('h1'));
  advance(150);
  expect(isListDragging()).toBe(false);
  touch('touchmove', 'h1', centerOf('h3') + 1);
  touch('touchend', 'h1', centerOf('h3') + 1);
  expect(onHiddenReorder).toHaveBeenCalledWith({ key: 'h1', toIndex: 2 });
  expect(onListReorder).not.toHaveBeenCalled();
});
