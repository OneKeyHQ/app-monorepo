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

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const View = React.forwardRef(
    (
      {
        children,
        testID,
        style,
        onLayout,
      }: {
        children?: ReactNode;
        testID?: string;
        style?: unknown;
        onLayout?: (event: {
          nativeEvent: { layout: { width: number } };
        }) => void;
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
      ) as { left?: number };
      return React.createElement(
        'div',
        { ref, 'data-testid': testID, 'data-left': flat.left },
        children,
      );
    },
  );
  View.displayName = 'MockView';
  return {
    View,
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
  }: {
    children?: ReactNode;
    style?: unknown[];
  }) => {
    const animated = (style ?? []).find(
      (item) => typeof item === 'function',
    ) as (() => { transform: [{ translateX: number }] }) | undefined;
    mockTrackStyle.current = () => animated?.().transform[0].translateX ?? 0;
    return React.createElement('div', { 'data-testid': 'track' }, children);
  };
  return {
    __esModule: true,
    default: { View: AnimatedView },
    Easing: { out: (fn: unknown) => fn, cubic: () => 0 },
    cancelAnimation: () => undefined,
    runOnJS:
      (fn: (...args: unknown[]) => void) =>
      (...args: unknown[]) =>
        fn(...args),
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

const PAGES = Array.from({ length: 12 }, (_, i) => `page-${i}`);
const SINGLE_PAGE = ['only'];

function keyExtractor(item: string) {
  return item;
}

function renderPage({ item, isActive }: { item: string; isActive: boolean }) {
  return <span data-testid={item} data-active={String(isActive)} />;
}

function renderPager(index: number, onIndexChange = jest.fn()) {
  const element = (value: number) => (
    <ControlledPager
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
  });
});
