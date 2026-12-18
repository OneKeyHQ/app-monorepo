/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { ControlledPager } from '.';

import { act, render, screen } from '@testing-library/react';

import type { SharedValue } from 'react-native-reanimated';

type IPanEvent = { translationX: number; velocityX: number };
type IMockPan = {
  isEnabled: boolean;
  start: () => void;
  update: (event: IPanEvent) => void;
  end: (event: IPanEvent, success: boolean) => void;
};

const PAGE_WIDTH = 400;
const mockSnap = jest.fn();
const mockGesture: { current?: IMockPan } = {};
// The track's animated translateX, read the way Reanimated would next frame.
const mockTrackX: { current?: () => number } = {};
const mockTrackFrame: { current?: () => void } = {};
// When set, runOnJS calls wait here, as behind a busy JS thread.
const mockDeferred: { current?: (() => void)[] } = {};
const mockI18nManager = { isRTL: false };

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const View = React.forwardRef(
    (
      {
        children,
        testID,
        style,
        onLayout,
        pointerEvents,
        ...rest
      }: {
        children?: ReactNode;
        testID?: string;
        style?: unknown;
        onLayout?: (e: { nativeEvent: { layout: { width: number } } }) => void;
        [key: string]: unknown;
      },
      ref: React.Ref<HTMLDivElement>,
    ) => {
      React.useEffect(() => {
        onLayout?.({ nativeEvent: { layout: { width: PAGE_WIDTH } } });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      const flat = Object.assign({}, ...[style].flat().filter(Boolean)) as {
        direction?: string;
        position?: string;
        display?: string;
      };
      return React.createElement(
        'div',
        {
          ...rest,
          ref,
          'data-testid': testID,
          'data-direction': flat.direction,
          'data-position': flat.position,
          'data-display': flat.display,
          'data-pointer-events': pointerEvents,
        },
        children,
      );
    },
  );
  View.displayName = 'MockView';
  return {
    View,
    I18nManager: {
      get isRTL() {
        return mockI18nManager.isRTL;
      },
    },
    StyleSheet: { create: <T,>(styles: T) => styles },
  };
});

jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const AnimatedView = ({
    children,
    style,
  }: {
    children?: ReactNode;
    style: unknown[];
  }) => {
    const animated = style.find((item) => typeof item === 'function') as
      | (() => { transform: [{ translateX: number }] })
      | undefined;
    mockTrackX.current = () => animated?.().transform[0].translateX ?? NaN;
    return React.createElement('div', null, children);
  };
  return {
    __esModule: true,
    default: { View: AnimatedView },
    Easing: { out: (fn: unknown) => fn, cubic: () => 0 },
    cancelAnimation: () => undefined,
    runOnJS:
      (fn: (...args: unknown[]) => void) =>
      (...args: unknown[]) =>
        mockDeferred.current
          ? mockDeferred.current.push(() => fn(...args))
          : fn(...args),
    useAnimatedReaction: (
      read: () => number[],
      react: (range: number[]) => void,
    ) => {
      mockTrackFrame.current = () => react(read());
    },
    useAnimatedStyle: (factory: () => unknown) => factory,
    useSharedValue: <T,>(initial: T) =>
      React.useRef({ value: initial }).current,
    withSpring: (value: number, config: unknown) => {
      mockSnap(value, config);
      return value;
    },
    withTiming: <T,>(value: T) => value,
  };
});

jest.mock('react-native-gesture-handler', () => ({
  Gesture: {
    Pan: () => {
      const handlers: Partial<IMockPan> = {};
      const builder = {
        activeOffsetX: () => builder,
        failOffsetY: () => builder,
        enabled: (value: boolean) => {
          handlers.isEnabled = value;
          return builder;
        },
        onStart: (fn: IMockPan['start']) => {
          handlers.start = fn;
          return builder;
        },
        onUpdate: (fn: IMockPan['update']) => {
          handlers.update = fn;
          return builder;
        },
        onEnd: (fn: IMockPan['end']) => {
          handlers.end = fn;
          return builder;
        },
        handlers,
      };
      return builder;
    },
  },
  GestureDetector: ({
    gesture,
    children,
  }: {
    gesture: { handlers: IMockPan };
    children: ReactNode;
  }) => {
    mockGesture.current = gesture.handlers;
    return children;
  },
}));

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));
const mockPlatformEnv = jest.requireMock<{ default: { isNative: boolean } }>(
  '@onekeyhq/shared/src/platformEnv',
).default;

const PAGES = Array.from({ length: 12 }, (_, i) => `page-${i}`);
const keyExtractor = (item: string) => item;
const renderPage = ({
  item,
  isActive,
}: {
  item: string;
  isActive: boolean;
}) => <span data-testid={item} data-active={String(isActive)} />;

function renderPager(
  index: number,
  onIndexChange = jest.fn(),
  data = PAGES,
  fitContent = false,
  onSwipeStart?: () => void,
  indexDecimal?: SharedValue<number>,
) {
  const element = (value: number) => (
    <ControlledPager
      testID="pager"
      fitContent={fitContent}
      onSwipeStart={onSwipeStart}
      indexDecimal={indexDecimal}
      data={data}
      index={value}
      onIndexChange={onIndexChange}
      keyExtractor={keyExtractor}
      renderItem={renderPage}
    />
  );
  const view = render(element(index));
  return {
    onIndexChange,
    rerender: (value: number) => view.rerender(element(value)),
  };
}

const trackX = () => mockTrackX.current?.() ?? NaN;
const mountedPages = () => PAGES.filter((page) => screen.queryByTestId(page));
const activePage = () =>
  PAGES.find(
    (page) =>
      screen.queryByTestId(page)?.getAttribute('data-active') === 'true',
  );

function drag(translationX: number, velocityX = 0, success = true) {
  const pan = mockGesture.current as IMockPan;
  act(() => {
    pan.start();
    pan.update({ translationX, velocityX });
    pan.end({ translationX, velocityX }, success);
  });
}

describe('ControlledPager', () => {
  beforeEach(() => {
    delete mockDeferred.current;
  });

  it('opens on the initial page with its neighbors, laid out LTR', () => {
    renderPager(6);
    expect(mountedPages()).toEqual(['page-5', 'page-6', 'page-7']);
    expect(activePage()).toBe('page-6');
    expect(trackX()).toBe(-6 * PAGE_WIDTH);
    expect(screen.getByTestId('pager').getAttribute('data-direction')).toBe(
      'ltr',
    );
  });

  it('keeps independent scrollers mounted across distant selections when requested', () => {
    const pages = PAGES.slice(0, 3);
    const pager = (index: number) => (
      <ControlledPager
        data={pages}
        index={index}
        keepPagesMounted
        onIndexChange={jest.fn()}
        keyExtractor={keyExtractor}
        renderItem={renderPage}
      />
    );
    const view = render(pager(0));
    expect(mountedPages()).toEqual(pages);
    const first = screen.getByTestId('page-0');
    first.scrollTop = 125;
    view.rerender(pager(2));
    expect(mountedPages()).toEqual(pages);
    view.rerender(pager(0));
    expect(screen.getByTestId('page-0')).toBe(first);
    expect(first.scrollTop).toBe(125);
  });

  it('previews a neighboring list without activating it and hides it on cancellation', () => {
    const onSwipeStart = jest.fn();
    const { onIndexChange } = renderPager(
      0,
      jest.fn(),
      PAGES.slice(0, 3),
      true,
      onSwipeStart,
    );
    const next = screen.getByTestId('page-1').parentElement;
    expect(next?.dataset.display).toBe('none');
    const pan = mockGesture.current as IMockPan;
    const event = { translationX: -PAGE_WIDTH / 2, velocityX: 0 };
    act(() => {
      pan.start();
      expect(onSwipeStart).toHaveBeenCalledTimes(1);
      pan.update(event);
      mockTrackFrame.current?.();
    });
    expect(trackX()).toBe(-PAGE_WIDTH / 2);
    expect(next?.dataset.position).toBe('absolute');
    expect(next?.dataset.pointerEvents).toBe('none');
    expect(activePage()).toBe('page-0');
    act(() => {
      pan.end(event, false);
      mockTrackFrame.current?.();
    });
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(onSwipeStart).toHaveBeenCalledTimes(1);
    expect(next?.dataset.display).toBe('none');
    expect(activePage()).toBe('page-0');
  });

  it('shares the track position with the tab indicator during drags, snap-back and taps', () => {
    const progress = { value: 1 } as SharedValue<number>;
    const { rerender } = renderPager(
      1,
      jest.fn(),
      PAGES,
      true,
      undefined,
      progress,
    );
    const pan = mockGesture.current as IMockPan;
    const event = { translationX: -PAGE_WIDTH / 4, velocityX: 0 };
    act(() => {
      pan.start();
      pan.update(event);
    });
    expect(progress.value).toBe(1.25);
    expect(trackX()).toBe(-progress.value * PAGE_WIDTH);
    expect(activePage()).toBe('page-1');
    act(() => pan.end(event, false));
    expect(progress.value).toBe(1);
    expect(mockSnap).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ velocity: 0 }),
    );
    drag(PAGE_WIDTH / 10, 800);
    expect(mockSnap).toHaveBeenLastCalledWith(
      0,
      expect.objectContaining({
        velocity: -800 / PAGE_WIDTH,
        overshootClamping: true,
      }),
    );
    rerender(0);
    expect(progress.value).toBe(0);
    rerender(2);
    expect(progress.value).toBe(2);
  });

  it('lets only the selected list size an embedded pager and keeps its state across swipes', () => {
    const { onIndexChange, rerender } = renderPager(
      0,
      jest.fn(),
      PAGES.slice(0, 3),
      true,
    );
    const first = screen.getByTestId('page-0');
    expect(first.parentElement?.dataset.position).toBe('relative');
    drag(-PAGE_WIDTH / 2);
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
    rerender(1);
    expect(first.parentElement?.dataset.position).toBe('absolute');
    expect(screen.getByTestId('page-1').parentElement?.dataset.position).toBe(
      'relative',
    );
    drag(-PAGE_WIDTH / 2);
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    rerender(2);
    act(() => mockTrackFrame.current?.());
    expect(screen.getByTestId('page-0')).toBe(first);
    expect(first.parentElement?.dataset.display).toBe('none');
    expect(trackX()).toBe(-2 * PAGE_WIDTH);
  });

  // OK-69494: quick presses on the desktop arrow bounced the page back.
  it('follows the index prop without reporting it back', () => {
    const { onIndexChange, rerender } = renderPager(0);
    for (let i = 1; i <= 8; i += 1) {
      rerender(i);
    }
    expect(activePage()).toBe('page-8');
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it('reports a swipe once and goes back when the caller declines it', () => {
    const { onIndexChange } = renderPager(5);
    drag(-PAGE_WIDTH * 0.1); // too short
    drag(-PAGE_WIDTH * 0.8, -2000, false); // cancelled
    expect(onIndexChange).not.toHaveBeenCalled();
    drag(-PAGE_WIDTH * 0.5, -900);
    expect(onIndexChange).toHaveBeenCalledTimes(1);
    expect(onIndexChange).toHaveBeenLastCalledWith(6);
    expect(trackX()).toBe(-5 * PAGE_WIDTH);
  });

  // OK-69492: three backward swipes from page 6 ended on page 0.
  it('walks back one page per swipe', () => {
    let index = 6;
    const onIndexChange = jest.fn((next: number) => {
      index = next;
    });
    const { rerender } = renderPager(index, onIndexChange);
    for (let i = 0; i < 3; i += 1) {
      drag(PAGE_WIDTH * 0.6, 2400);
      rerender(index);
    }
    expect(onIndexChange.mock.calls).toEqual([[5], [4], [3]]);
    expect(activePage()).toBe('page-3');
  });

  it('drops a drag the caller overtook mid-gesture', () => {
    const { onIndexChange, rerender } = renderPager(0);
    const pan = mockGesture.current as IMockPan;
    act(() => pan.start());
    rerender(8); // an indicator press while the finger is down
    act(() => {
      pan.update({ translationX: -240, velocityX: -900 });
      pan.end({ translationX: -240, velocityX: -900 }, true);
    });
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
  });

  it('drops a swipe result that arrives after the caller moved on', () => {
    const { onIndexChange, rerender } = renderPager(0);
    mockDeferred.current = [];
    drag(-PAGE_WIDTH * 0.6, -900);
    rerender(8);
    const queued = mockDeferred.current;
    delete mockDeferred.current;
    act(() => queued.forEach((call) => call()));
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
  });

  it('drops a swipe result after the caller went away and came back', () => {
    const { onIndexChange, rerender } = renderPager(0);
    mockDeferred.current = [];
    drag(-PAGE_WIDTH * 0.6, -900);
    rerender(8);
    rerender(0);
    const queued = mockDeferred.current;
    delete mockDeferred.current;
    act(() => queued.forEach((call) => call()));
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(trackX()).toBeCloseTo(0);
  });

  it('keeps page content right-to-left in RTL locales', () => {
    mockI18nManager.isRTL = true;
    try {
      renderPager(0);
      expect(
        screen
          .getByTestId('page-0')
          .parentElement?.getAttribute('data-direction'),
      ).toBe('rtl');
    } finally {
      mockI18nManager.isRTL = false;
    }
  });

  it('mounts every page a long jump slides past before it moves', () => {
    const { rerender } = renderPager(0);
    rerender(8);
    expect(mountedPages()).toEqual(PAGES.slice(0, 10));
    // Reversed before the track reported a position: it is still out there.
    rerender(0);
    expect(mountedPages()).toEqual(PAGES.slice(0, 9));
  });

  it('leaves the caller animation alone during an overtaken drag', () => {
    const { onIndexChange, rerender } = renderPager(0);
    const pan = mockGesture.current as IMockPan;
    act(() => pan.start());
    rerender(8);
    act(() => pan.update({ translationX: -100, velocityX: 0 }));
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
    act(() => pan.end({ translationX: -100, velocityX: 0 }, true));
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
  });

  it('cannot be swiped with a single page', () => {
    renderPager(0, jest.fn(), ['only']);
    expect(mockGesture.current?.isEnabled).toBe(false);
  });

  it('web: turns one page per horizontal touchpad swipe', () => {
    mockPlatformEnv.isNative = false;
    jest.useFakeTimers();
    try {
      let index = 5;
      const onIndexChange = jest.fn((next: number) => {
        index = next;
      });
      const { rerender } = renderPager(index, onIndexChange);
      const wheel = (init: WheelEventInit) => {
        const event = new WheelEvent('wheel', { cancelable: true, ...init });
        act(() => {
          screen.getByTestId('pager').dispatchEvent(event);
        });
        rerender(index);
        return event.defaultPrevented;
      };
      const strip = document.createElement('div');
      strip.style.overflowX = 'auto';
      Object.defineProperty(strip, 'scrollWidth', { value: 500 });
      screen.getByTestId('pager').appendChild(strip);
      const event = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaX: 65,
      });
      act(() => {
        strip.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(false);
      expect(onIndexChange).not.toHaveBeenCalled();
      // One swipe with its momentum: one page.
      expect([25, 30, 60, 40, 8].map((deltaX) => wheel({ deltaX }))).toEqual([
        true,
        true,
        true,
        true,
        true,
      ]);
      expect(wheel({ deltaX: 2, deltaY: 50 })).toBe(false); // vertical scroll
      act(() => {
        jest.advanceTimersByTime(250);
      });
      wheel({ deltaX: -50 });
      expect(onIndexChange.mock.calls).toEqual([[6], [5]]);
    } finally {
      jest.useRealTimers();
      mockPlatformEnv.isNative = true;
    }
  });
});
