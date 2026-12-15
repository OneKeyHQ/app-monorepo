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
const mockGesture: { current: IMockPan | undefined } = { current: undefined };
// The track's animated style, read lazily so it reflects the latest shared
// values the way Reanimated would on the next frame.
const mockTrackStyle: { current: (() => number) | undefined } = {
  current: undefined,
};
const mockAccessibilityAction: {
  current:
    | ((event: { nativeEvent: { actionName: string } }) => void)
    | undefined;
} = { current: undefined };
const mockIsRTL = { current: false };
// When set, runOnJS calls wait here (as they would behind a busy JS thread).
const mockDeferredRunOnJS: { current: (() => void)[] | undefined } = {
  current: undefined,
};

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const View = React.forwardRef(
    (
      {
        children,
        testID,
        style,
        onLayout,
        onAccessibilityAction,
        accessible: _accessible,
        accessibilityActions: _accessibilityActions,
        accessibilityRole,
        ...domProps
      }: {
        children?: ReactNode;
        testID?: string;
        style?: unknown;
        onLayout?: (event: {
          nativeEvent: { layout: { width: number } };
        }) => void;
        onAccessibilityAction?: (typeof mockAccessibilityAction)['current'];
        accessible?: boolean;
        accessibilityActions?: unknown;
        accessibilityRole?: string;
        [key: string]: unknown;
      },
      ref: React.Ref<HTMLDivElement>,
    ) => {
      React.useEffect(() => {
        onLayout?.({ nativeEvent: { layout: { width: PAGE_WIDTH } } });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      const flat = Object.assign(
        {},
        ...(Array.isArray(style) ? style : [style]).filter(Boolean),
      ) as { left?: number; direction?: string };
      if (onAccessibilityAction) {
        mockAccessibilityAction.current = onAccessibilityAction;
      }
      return React.createElement(
        'div',
        {
          ...domProps,
          ref,
          'data-testid': testID,
          'data-left': flat.left,
          'data-direction': flat.direction,
          'data-accessibility-role': accessibilityRole,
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
        return mockIsRTL.current;
      },
    },
    StyleSheet: {
      create: <T,>(styles: T) => styles,
      absoluteFillObject: {},
    },
  };
});

jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const AnimatedView = ({
    children,
    style,
    'aria-hidden': ariaHidden,
  }: {
    children?: ReactNode;
    style?: unknown[];
    'aria-hidden'?: boolean;
  }) => {
    const animated = (style ?? []).find(
      (item) => typeof item === 'function',
    ) as (() => { transform: [{ translateX: number }] }) | undefined;
    mockTrackStyle.current = () => animated?.().transform[0].translateX ?? 0;
    return React.createElement(
      'div',
      { 'data-testid': 'track', 'aria-hidden': ariaHidden },
      children,
    );
  };
  return {
    __esModule: true,
    default: { View: AnimatedView },
    Easing: { out: (fn: unknown) => fn, cubic: () => 0 },
    cancelAnimation: () => undefined,
    runOnJS:
      (fn: (...args: unknown[]) => void) =>
      (...args: unknown[]) => {
        if (mockDeferredRunOnJS.current) {
          mockDeferredRunOnJS.current.push(() => fn(...args));
        } else {
          fn(...args);
        }
      },
    useAnimatedReaction: () => undefined,
    useAnimatedStyle: (factory: () => unknown) => factory,
    useSharedValue: <T,>(initial: T) =>
      React.useRef({ value: initial }).current,
    withTiming: <T,>(value: T) => value,
  };
});

jest.mock('react-native-gesture-handler', () => {
  const createPan = () => {
    const handlers: Partial<IMockPan> = { isEnabled: true };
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
  };
  return {
    Gesture: { Pan: createPan },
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
  };
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: true },
}));

const mockPlatformEnv = jest.requireMock<{
  default: { isNative: boolean };
}>('@onekeyhq/shared/src/platformEnv').default;

const PAGES = Array.from({ length: 12 }, (_, i) => `page-${i}`);
const SINGLE_PAGE = ['only'];

function keyExtractor(item: string) {
  return item;
}

function renderPage({ item, isActive }: { item: string; isActive: boolean }) {
  return <span data-testid={item} data-active={String(isActive)} />;
}

function pageTitle(item: string) {
  return `Title ${item}`;
}

function accessibilityAction(actionName: string) {
  const handler = mockAccessibilityAction.current;
  expect(handler).toBeDefined();
  act(() => {
    handler?.({ nativeEvent: { actionName } });
  });
}

function renderPager(index: number, onIndexChange = jest.fn()) {
  const element = (value: number) => (
    <ControlledPager
      testID="pager"
      accessibilityLabel="Features"
      getPageAccessibilityLabel={pageTitle}
      data={PAGES}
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

function trackX() {
  return mockTrackStyle.current?.() ?? Number.NaN;
}

function mountedPages() {
  return PAGES.filter((page) => screen.queryByTestId(page));
}

function activePage() {
  return PAGES.find(
    (page) =>
      screen.queryByTestId(page)?.getAttribute('data-active') === 'true',
  );
}

function flushRunOnJS() {
  const queued = mockDeferredRunOnJS.current ?? [];
  mockDeferredRunOnJS.current = undefined;
  act(() => {
    queued.forEach((call) => call());
  });
}

function swipe(translationX: number, velocityX = 0, success = true) {
  const pan = mockGesture.current as IMockPan;
  expect(pan).toBeDefined();
  act(() => {
    pan.start();
    pan.update({ translationX, velocityX });
    pan.end({ translationX, velocityX }, success);
  });
}

describe('ControlledPager', () => {
  beforeEach(() => {
    mockAccessibilityAction.current = undefined;
    mockDeferredRunOnJS.current = undefined;
  });

  it('opens on the initial page with its neighbours mounted', () => {
    renderPager(6);
    expect(mountedPages()).toEqual(['page-5', 'page-6', 'page-7']);
    expect(activePage()).toBe('page-6');
    expect(trackX()).toBe(-6 * PAGE_WIDTH);
  });

  it('follows the index prop without reporting it back', () => {
    const { onIndexChange, rerender } = renderPager(0);
    // Eight quick "next" presses: the caller moves its own index each time.
    for (let i = 1; i <= 8; i += 1) {
      rerender(i);
    }
    expect(activePage()).toBe('page-8');
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it('reports a swipe once and settles on the page the caller accepts', () => {
    const { onIndexChange, rerender } = renderPager(5);
    swipe(-PAGE_WIDTH * 0.5, -900);
    expect(onIndexChange).toHaveBeenCalledTimes(1);
    expect(onIndexChange).toHaveBeenLastCalledWith(6);
    rerender(6);
    expect(activePage()).toBe('page-6');
    expect(trackX()).toBe(-6 * PAGE_WIDTH);
  });

  it('goes back to the caller index when the caller declines a swipe', () => {
    const { onIndexChange } = renderPager(5);
    swipe(-PAGE_WIDTH * 0.5, -900);
    expect(onIndexChange).toHaveBeenCalledWith(6);
    // The caller kept index 5.
    expect(activePage()).toBe('page-5');
    expect(trackX()).toBe(-5 * PAGE_WIDTH);
  });

  it('does not report a short drag or a cancelled one', () => {
    const { onIndexChange } = renderPager(5);
    swipe(-PAGE_WIDTH * 0.1);
    swipe(-PAGE_WIDTH * 0.8, -2000, false);
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(trackX()).toBe(-5 * PAGE_WIDTH);
  });

  // OK-69492: three backward swipes from page 6 ended on page 0.
  it('walks back one page per swipe', () => {
    const visited: number[] = [];
    let index = 6;
    const onIndexChange = jest.fn((next: number) => {
      visited.push(next);
      index = next;
    });
    const { rerender } = renderPager(index, onIndexChange);
    for (let i = 0; i < 3; i += 1) {
      swipe(PAGE_WIDTH * 0.6, 900);
      rerender(index);
    }
    expect(visited).toEqual([5, 4, 3]);
    expect(activePage()).toBe('page-3');
  });

  it('drops a drag that the caller overtook mid-gesture', () => {
    const { onIndexChange, rerender } = renderPager(0);
    const pan = mockGesture.current as IMockPan;
    act(() => {
      pan.start();
    });
    // An indicator press while the finger is down.
    rerender(8);
    act(() => {
      pan.update({ translationX: -PAGE_WIDTH * 0.6, velocityX: -900 });
      pan.end({ translationX: -PAGE_WIDTH * 0.6, velocityX: -900 }, true);
    });
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
  });

  it('drops a swipe result that arrives after the caller moved on', () => {
    const { onIndexChange, rerender } = renderPager(0);
    mockDeferredRunOnJS.current = [];
    swipe(-PAGE_WIDTH * 0.6, -900);
    // The caller jumps to 8 before the swipe's result reaches JS.
    rerender(8);
    flushRunOnJS();
    expect(onIndexChange).not.toHaveBeenCalled();
    expect(activePage()).toBe('page-8');
    expect(trackX()).toBe(-8 * PAGE_WIDTH);
  });

  it('mounts every page a long jump slides past before it moves', () => {
    const { rerender } = renderPager(0);
    rerender(8);
    expect(mountedPages()).toEqual(PAGES.slice(0, 10));
  });

  it('lays pages out left to right in RTL, keeping RTL page content', () => {
    mockIsRTL.current = true;
    try {
      renderPager(0);
      expect(screen.getByTestId('pager').getAttribute('data-direction')).toBe(
        'ltr',
      );
      expect(
        screen
          .getByTestId('page-0')
          .parentElement?.getAttribute('data-direction'),
      ).toBe('rtl');
    } finally {
      mockIsRTL.current = false;
    }
  });

  it('disables swiping for a single page', () => {
    const onIndexChange = jest.fn();
    render(
      <ControlledPager
        data={SINGLE_PAGE}
        index={0}
        onIndexChange={onIndexChange}
        keyExtractor={keyExtractor}
        renderItem={renderPage}
      />,
    );
    expect(mockGesture.current?.isEnabled).toBe(false);
    // Nothing to adjust: no slider and no screen reader actions.
    expect(mockAccessibilityAction.current).toBeUndefined();
  });

  it('exposes the page position to screen readers', () => {
    const { rerender } = renderPager(6);
    const pager = screen.getByTestId('pager');
    // iOS sets the Adjustable trait only for accessibilityRole="adjustable".
    expect(pager.getAttribute('data-accessibility-role')).toBe('adjustable');
    expect(pager.getAttribute('role')).toBeNull();
    expect(pager.getAttribute('aria-label')).toBe('Features');
    expect(pager.getAttribute('aria-valuemin')).toBe('1');
    expect(pager.getAttribute('aria-valuemax')).toBe('12');
    expect(pager.getAttribute('aria-valuenow')).toBe('7');
    // The value names the page, so each step announces where it landed.
    expect(pager.getAttribute('aria-valuetext')).toBe('Title page-6, 7 / 12');
    rerender(7);
    expect(pager.getAttribute('aria-valuenow')).toBe('8');
    expect(pager.getAttribute('aria-valuetext')).toBe('Title page-7, 8 / 12');
  });

  it('keeps page content readable unless the caller hides it', () => {
    const element = (data: string[], hide?: boolean) => (
      <ControlledPager
        data={data}
        index={0}
        onIndexChange={jest.fn()}
        keyExtractor={keyExtractor}
        renderItem={renderPage}
        hidePagesFromAccessibility={hide}
      />
    );
    const view = render(element(PAGES));
    const track = () => screen.getByTestId('track');
    // Default: buttons or text a caller puts in a page stay reachable.
    expect(track().getAttribute('aria-hidden')).toBeNull();
    view.rerender(element(PAGES, true));
    expect(track().getAttribute('aria-hidden')).toBe('true');
    // A single page is not a slider, so its content is never hidden.
    view.rerender(element(SINGLE_PAGE, true));
    expect(track().getAttribute('aria-hidden')).not.toBe('true');
  });

  it('steps one page per screen reader increment / decrement', () => {
    let index = 6;
    const visited: number[] = [];
    const onIndexChange = jest.fn((next: number) => {
      visited.push(next);
      index = next;
    });
    const { rerender } = renderPager(index, onIndexChange);
    const act11y = (actionName: string) => {
      accessibilityAction(actionName);
      rerender(index);
    };
    act11y('decrement');
    act11y('decrement');
    act11y('decrement');
    act11y('increment');
    act11y('activate');
    expect(visited).toEqual([5, 4, 3, 4]);
    expect(activePage()).toBe('page-4');
  });

  it('does not report a step past either end', () => {
    const onIndexChange = jest.fn();
    const { rerender } = renderPager(0, onIndexChange);
    accessibilityAction('decrement');
    rerender(PAGES.length - 1);
    accessibilityAction('increment');
    expect(onIndexChange).not.toHaveBeenCalled();
  });

  describe('on web', () => {
    beforeEach(() => {
      mockPlatformEnv.isNative = false;
    });
    afterEach(() => {
      mockPlatformEnv.isNative = true;
    });

    it('is focusable and steps with the arrow keys', () => {
      let index = 6;
      const visited: number[] = [];
      const onIndexChange = jest.fn((next: number) => {
        visited.push(next);
        index = next;
      });
      const { rerender } = renderPager(index, onIndexChange);
      const pager = screen.getByTestId('pager');
      expect(pager.getAttribute('role')).toBe('slider');
      expect(pager.getAttribute('tabindex')).toBe('0');
      const press = (key: string, init: KeyboardEventInit = {}) => {
        act(() => {
          pager.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, ...init }),
          );
        });
        rerender(index);
      };
      press('ArrowLeft');
      press('ArrowLeft');
      press('ArrowRight');
      press('ArrowRight', { metaKey: true });
      press('Enter');
      // Up / Down are left to page scrolling.
      press('ArrowUp');
      press('ArrowDown');
      expect(visited).toEqual([5, 4, 5]);
      expect(activePage()).toBe('page-5');
    });

    it('ignores keys from inside a page and past either end', () => {
      const onIndexChange = jest.fn();
      const { rerender } = renderPager(0, onIndexChange);
      const pager = screen.getByTestId('pager');
      const press = (target: Element, key: string) => {
        act(() => {
          target.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true }),
          );
        });
      };
      press(screen.getByTestId('page-0'), 'ArrowRight');
      press(pager, 'ArrowLeft');
      rerender(PAGES.length - 1);
      press(pager, 'ArrowRight');
      expect(onIndexChange).not.toHaveBeenCalled();
    });

    it('turns one page per horizontal touchpad swipe', () => {
      jest.useFakeTimers();
      try {
        let index = 5;
        const visited: number[] = [];
        const onIndexChange = jest.fn((next: number) => {
          visited.push(next);
          index = next;
        });
        const { rerender } = renderPager(index, onIndexChange);
        const pager = screen.getByTestId('pager');
        const wheel = (init: WheelEventInit) => {
          const event = new WheelEvent('wheel', { cancelable: true, ...init });
          act(() => {
            pager.dispatchEvent(event);
          });
          rerender(index);
          return event;
        };
        // One swipe with its momentum tail: one page.
        const first = wheel({ deltaX: 25 });
        expect(first.defaultPrevented).toBe(true);
        [30, 60, 40, 20, 8, 3].forEach((deltaX) => wheel({ deltaX }));
        expect(visited).toEqual([6]);
        // Vertical scrolling and pinch zoom are left alone.
        expect(wheel({ deltaX: 2, deltaY: 50 }).defaultPrevented).toBe(false);
        expect(wheel({ deltaX: 80, ctrlKey: true }).defaultPrevented).toBe(
          false,
        );
        act(() => {
          jest.advanceTimersByTime(250);
        });
        // The next swipe, backwards.
        wheel({ deltaX: -50 });
        wheel({ deltaX: -50 });
        expect(visited).toEqual([6, 5]);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
