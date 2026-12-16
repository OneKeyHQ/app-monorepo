/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { ControlledPager } from '.';

import { act, render, screen } from '@testing-library/react';

type IPanEvent = { translationX: number; velocityX: number };
type IMockPan = {
  isEnabled: boolean;
  start: () => void;
  update: (event: IPanEvent) => void;
  end: (event: IPanEvent, success: boolean) => void;
};

const PAGE_WIDTH = 400;
const mockGesture: { current?: IMockPan } = {};
// The track's animated translateX, read the way Reanimated would next frame.
const mockTrackX: { current?: () => number } = {};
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
      };
      return React.createElement(
        'div',
        {
          ...rest,
          ref,
          'data-testid': testID,
          'data-direction': flat.direction,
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
    useAnimatedReaction: () => undefined,
    useAnimatedStyle: (factory: () => unknown) => factory,
    useSharedValue: <T,>(initial: T) =>
      React.useRef({ value: initial }).current,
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

function renderPager(index: number, onIndexChange = jest.fn(), data = PAGES) {
  const element = (value: number) => (
    <ControlledPager
      testID="pager"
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
