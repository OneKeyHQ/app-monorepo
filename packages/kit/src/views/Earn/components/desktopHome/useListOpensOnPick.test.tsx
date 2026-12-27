/** @jest-environment jsdom */
import { useRef } from 'react';

import { act, render } from '@testing-library/react';

import type { IScrollViewRef } from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useListOpensOnPick } from './useListOpensOnPick';

const ROW_HEIGHT = 60;
const FRAME_MS = 16;
const initialIsRuntimeBrowser = platformEnv.isRuntimeBrowser;

// jsdom lays nothing out: rows of 60 in a list whose top is the page's, moved
// by its scroll, and a scroll that stops at the last row
const list = { height: 0, rows: 12, scrollTop: 0 };

function List({ picked }: { picked?: number }) {
  const scrollRef = useRef({
    getScrollableNode: () => document.querySelector('[data-list]'),
  } as unknown as IScrollViewRef);
  useListOpensOnPick(scrollRef, '[aria-checked="true"]');
  return (
    <div data-list>
      {Array.from({ length: list.rows }, (_, row) => (
        <i key={row} data-row={row} role="radio" aria-checked={row === picked}>
          {row}
        </i>
      ))}
    </div>
  );
}

const frames = (count: number) =>
  act(() => jest.advanceTimersByTime(count * FRAME_MS));

beforeEach(() => {
  jest.useFakeTimers();
  platformEnv.isRuntimeBrowser = true;
  Object.assign(list, { height: 300, scrollTop: 0 });
  jest
    .spyOn(HTMLElement.prototype, 'offsetTop', 'get')
    .mockImplementation(function top(this: HTMLElement) {
      return Number(this.dataset.row ?? 0) * ROW_HEIGHT;
    });
  jest
    .spyOn(HTMLElement.prototype, 'offsetHeight', 'get')
    .mockImplementation(() => ROW_HEIGHT);
  jest
    .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
    .mockImplementation(() => list.height);
  jest
    .spyOn(HTMLElement.prototype, 'scrollTop', 'get')
    .mockImplementation(() => list.scrollTop);
  jest
    .spyOn(HTMLElement.prototype, 'scrollTop', 'set')
    .mockImplementation((top) => {
      const end = Math.max(0, list.rows * ROW_HEIGHT - list.height);
      list.scrollTop = Math.min(end, Math.max(0, top));
    });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  platformEnv.isRuntimeBrowser = initialIsRuntimeBrowser;
});

describe('a list in a window', () => {
  it('opens with the pick in the middle, and at its top for one near it', () => {
    const view = render(<List picked={7} />);
    frames(1);
    expect(list.scrollTop).toBe(7 * ROW_HEIGHT - (300 - ROW_HEIGHT) / 2);
    view.unmount();
    list.scrollTop = 0;
    render(<List picked={1} />);
    frames(1);
    expect(list.scrollTop).toBe(0);
  });

  // OK-70240: the window had not taken its size when the rows were drawn, so
  // there was nothing to scroll, and the pick stayed under the list's end
  it('follows the window to its size', () => {
    list.height = 834;
    render(<List picked={9} />);
    frames(1);
    expect(list.scrollTop).toBe(0);
    list.height = 300;
    frames(1);
    expect(list.scrollTop).toBe(420);
  });

  // A market has its check only once every market's figures are in, seconds
  // after the rows on a slow connection
  it('waits for a pick that comes in after the rows', () => {
    const view = render(<List />);
    frames(250);
    expect(list.scrollTop).toBe(0);
    view.rerender(<List picked={9} />);
    frames(1);
    expect(list.scrollTop).toBe(420);
  });

  // The deposit window's list scrolls to its pick as it mounts, before the
  // window has its size
  it('goes on from where the list has brought its pick in by itself', () => {
    list.height = 360;
    render(<List picked={9} />);
    list.scrollTop = 300;
    frames(1);
    expect(list.scrollTop).toBe(300);
    list.height = 300;
    frames(1);
    expect(list.scrollTop).toBe(420);
  });

  it('leaves a list scrolled by hand before its pick came in', () => {
    const view = render(<List />);
    frames(20);
    list.scrollTop = 60;
    frames(1);
    view.rerender(<List picked={9} />);
    frames(4);
    expect(list.scrollTop).toBe(60);
  });

  // Five rows show: the fourth has one under it, the fifth ends at the edge
  it.each([
    { row: 3, top: 0, text: 'stays put for a pick well in view' },
    { row: 4, top: 120, text: "moves for one against the list's edge" },
  ])('$text', ({ row, top }) => {
    render(<List picked={row} />);
    frames(2);
    expect(list.scrollTop).toBe(top);
  });

  it('leaves the list where it is scrolled to by hand', () => {
    render(<List picked={7} />);
    frames(2);
    list.scrollTop = 0;
    frames(4);
    expect(list.scrollTop).toBe(0);
  });

  it('stays put when another row is picked', () => {
    const view = render(<List picked={7} />);
    frames(2);
    const opened = list.scrollTop;
    view.rerender(<List picked={9} />);
    frames(4);
    expect(list.scrollTop).toBe(opened);
  });

  it('stops after the first second', () => {
    render(<List picked={9} />);
    frames(70);
    list.height = 200;
    frames(4);
    expect(list.scrollTop).toBe(420);
  });
});
