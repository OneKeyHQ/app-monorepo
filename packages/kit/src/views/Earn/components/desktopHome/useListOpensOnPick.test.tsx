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

function List({ picked }: { picked: number }) {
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
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockImplementation(function rect(this: HTMLElement) {
      const { row } = this.dataset;
      const top = row ? Number(row) * ROW_HEIGHT - list.scrollTop : 0;
      return { top, height: row ? ROW_HEIGHT : list.height } as DOMRect;
    });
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
