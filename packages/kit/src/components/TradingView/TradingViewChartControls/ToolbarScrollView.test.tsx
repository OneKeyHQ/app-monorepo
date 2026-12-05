/** @jest-environment jsdom */

import { forwardRef, useImperativeHandle, useRef } from 'react';
import type { ReactNode, UIEventHandler } from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import { ToolbarScrollView } from './ToolbarScrollView';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const ScrollView = forwardRef(function MockScrollView(
    {
      children,
      onScroll,
    }: { children?: ReactNode; onScroll?: UIEventHandler<HTMLDivElement> },
    ref,
  ) {
    const nodeRef = useRef<HTMLDivElement>(null);
    useImperativeHandle(ref, () => ({
      getScrollableNode: () => nodeRef.current,
    }));
    return (
      <div ref={nodeRef} data-testid="scroller" onScroll={onScroll}>
        <div>{children}</div>
      </div>
    );
  });
  return {
    IconButton: ({
      onPress,
      testID,
      title,
    }: {
      onPress: () => void;
      testID: string;
      title: string;
    }) => (
      <button type="button" data-testid={testID} onClick={onPress}>
        {title}
      </button>
    ),
    ScrollView,
    Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  };
});

let mockResize: (() => void) | undefined;

class MockResizeObserver {
  constructor(callback: () => void) {
    mockResize = callback;
  }

  observe() {}

  disconnect() {}
}

// A scroller `clientWidth` wide over `scrollWidth` of controls.
function setScroller(
  node: HTMLElement,
  sizes: { clientWidth: number; scrollWidth: number; scrollLeft: number },
) {
  Object.entries(sizes).forEach(([key, value]) =>
    Object.defineProperty(node, key, { configurable: true, value }),
  );
}

describe('toolbar row that scrolls', () => {
  const { ResizeObserver } = globalThis;

  beforeEach(() => {
    mockResize = undefined;
    globalThis.ResizeObserver =
      MockResizeObserver as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    cleanup();
    globalThis.ResizeObserver = ResizeObserver;
  });

  it('offers a button at each end with controls out of view', () => {
    render(
      <ToolbarScrollView>
        <span>controls</span>
      </ToolbarScrollView>,
    );
    const scroller = screen.getByTestId('scroller');
    const end = () => screen.queryByTestId('trading-view-toolbar-scroll-end');
    const start = () =>
      screen.queryByTestId('trading-view-toolbar-scroll-start');
    // Everything fits.
    expect(end()).toBeNull();
    expect(start()).toBeNull();

    // The window gets narrower than the controls.
    setScroller(scroller, {
      clientWidth: 300,
      scrollWidth: 460,
      scrollLeft: 0,
    });
    act(() => mockResize?.());
    expect(end()?.textContent).toBe('chart_scroll_right__action');
    expect(start()).toBeNull();

    const scrollBy = jest.fn();
    scroller.scrollBy = scrollBy;
    fireEvent.click(end() as HTMLElement);
    expect(scrollBy).toHaveBeenCalledWith({ left: 240, behavior: 'smooth' });

    // Scrolled to the end: only the way back.
    setScroller(scroller, {
      clientWidth: 300,
      scrollWidth: 460,
      scrollLeft: 160,
    });
    fireEvent.scroll(scroller);
    expect(end()).toBeNull();
    fireEvent.click(start() as HTMLElement);
    expect(scrollBy).toHaveBeenLastCalledWith({
      left: -240,
      behavior: 'smooth',
    });

    // Wide again.
    setScroller(scroller, {
      clientWidth: 600,
      scrollWidth: 600,
      scrollLeft: 0,
    });
    act(() => mockResize?.());
    expect(end()).toBeNull();
    expect(start()).toBeNull();
  });
});
