/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { I18nManager } from 'react-native';

import { useColumnPush } from './useColumnPush';

import type { LayoutChangeEvent } from 'react-native';

type IFrame = { timeSincePreviousFrame: number | null };

const mockShared: { value: unknown }[] = [];
let mockReducedMotion = false;
let mockFrame: (frame: IFrame) => void = () => undefined;
let mockIsRunning = false;
// Where the columns are on screen. Null until their view is there.
let mockColumnsOnScreen: { pageX: number } | null = null;

jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  I18nManager: { isRTL: false },
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const setActive = (isActive: boolean) => {
    mockIsRunning = isActive;
  };
  return {
    Easing: { bezierFn: () => (progress: number) => progress },
    measure: () => mockColumnsOnScreen,
    runOnJS: (callback: (...args: unknown[]) => void) => callback,
    useAnimatedRef: () => ({ current: null }),
    useAnimatedStyle: (style: () => unknown) => style(),
    useDerivedValue: (derive: () => unknown) => ({
      get value() {
        return derive();
      },
    }),
    useFrameCallback: (callback: (frame: IFrame) => void) => {
      mockFrame = callback;
      return { setActive };
    },
    useReducedMotion: () => mockReducedMotion,
    useSharedValue: (initial: unknown) => {
      const ref = useRef<{ value: unknown } | undefined>(undefined);
      if (!ref.current) {
        ref.current = { value: initial };
        mockShared.push(ref.current);
      }
      return ref.current;
    },
  };
});

const WINDOW_WIDTH = 1200;

const split = {
  isTwoColumn: true,
  isFullscreen: false,
  isWindowCovered: false,
  leftWidth: 600,
  windowWidth: WINDOW_WIDTH,
};
const fullscreen = { ...split, isFullscreen: true };

function setup(initialProps = split) {
  const hook = renderHook((props: typeof split) => useColumnPush(props), {
    initialProps,
  });
  // The first shared value is how far the left column is pushed.
  const pushed = mockShared[0] as { value: number };
  const runFrame = (timeSincePreviousFrame: number | null) =>
    act(() => {
      if (mockIsRunning) mockFrame({ timeSincePreviousFrame });
    });
  return {
    ...hook,
    pushed,
    runFrame,
    runToEnd: () => {
      for (let i = 0; i < 100; i += 1) runFrame(16);
    },
    layOutRight: (width: number) =>
      act(() =>
        hook.result.current.handleRightLayout({
          nativeEvent: { layout: { x: 0, y: 0, width, height: 800 } },
        } as LayoutChangeEvent),
      ),
  };
}

beforeEach(() => {
  mockShared.length = 0;
  mockReducedMotion = false;
  mockIsRunning = false;
  mockColumnsOnScreen = null;
  I18nManager.isRTL = false;
});

describe('useColumnPush', () => {
  it('starts with both columns side by side', () => {
    const { result, pushed } = setup();
    expect(result.current.isRightWide).toBe(false);
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
  });

  it('pushes the left column off once the right one has its full width', () => {
    const { result, rerender, pushed, layOutRight, runToEnd } = setup();
    layOutRight(600);
    rerender(fullscreen);
    expect(result.current.isRightWide).toBe(true);
    expect(mockIsRunning).toBe(false);
    layOutRight(WINDOW_WIDTH);
    runToEnd();
    expect(pushed.value).toBe(1);
    expect(mockIsRunning).toBe(false);
  });

  it('never skips ahead after a frame that took long', () => {
    const { rerender, pushed, layOutRight, runFrame } = setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    runFrame(null);
    expect(pushed.value).toBe(0);
    runFrame(16);
    const oneFrame = pushed.value;
    expect(oneFrame).toBeGreaterThan(0);
    runFrame(300);
    expect(pushed.value - oneFrame).toBeLessThan(oneFrame * 1.5);
  });

  it('waits for the columns to be drawn where they were sent', () => {
    const { rerender, pushed, layOutRight, runFrame } = setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    for (let i = 0; i < 5; i += 1) runFrame(16);
    const sent = pushed.value;
    mockColumnsOnScreen = { pageX: 0 };
    for (let i = 0; i < 5; i += 1) runFrame(16);
    expect(pushed.value).toBe(sent);
    mockColumnsOnScreen = { pageX: -sent * split.leftWidth };
    runFrame(16);
    expect(pushed.value).toBeGreaterThan(sent);
  });

  it('pushes the other way where the columns are mirrored', () => {
    I18nManager.isRTL = true;
    const { result, rerender, pushed, layOutRight, runFrame, runToEnd } =
      setup();
    const getOffset = () =>
      (
        result.current.pushStyle as unknown as {
          transform: { translateX: number }[];
        }
      ).transform[0].translateX;
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    for (let i = 0; i < 5; i += 1) runFrame(16);
    const sent = pushed.value;
    mockColumnsOnScreen = { pageX: sent * split.leftWidth };
    runFrame(16);
    expect(pushed.value).toBeGreaterThan(sent);
    mockColumnsOnScreen = null;
    runToEnd();
    rerender({ ...fullscreen });
    expect(getOffset()).toBe(split.leftWidth);
  });

  it('keeps the right column at full width until the left one is nearly back', () => {
    const { result, rerender, pushed, layOutRight, runFrame, runToEnd } =
      setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    runToEnd();
    rerender(split);
    while (pushed.value > 0.2) runFrame(16);
    expect(result.current.isRightWide).toBe(true);
    runToEnd();
    expect(result.current.isRightWide).toBe(false);
    expect(pushed.value).toBe(0);
  });

  it('has the right column contents back in place by the time it narrows', () => {
    const { result, rerender, pushed, layOutRight, runFrame, runToEnd } =
      setup();
    expect(result.current.rightProgress.value).toBe(0);
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    runToEnd();
    expect(result.current.rightProgress.value).toBe(1);
    rerender(split);
    while (pushed.value > 0.5) runFrame(16);
    expect(result.current.rightProgress.value).toBeGreaterThan(0);
    expect(result.current.rightProgress.value).toBeLessThan(0.5);
    while (result.current.isRightWide) runFrame(16);
    expect(pushed.value).toBeGreaterThan(0);
    expect(result.current.rightProgress.value).toBe(0);
  });

  it('goes straight back when full screen is left before the push began', () => {
    const { result, rerender, pushed } = setup();
    rerender(fullscreen);
    rerender(split);
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
    expect(result.current.isRightWide).toBe(false);
  });

  it('narrows the right column again when full screen is left as the push begins', () => {
    const { result, rerender, pushed, layOutRight, runFrame, runToEnd } =
      setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    runFrame(null);
    runFrame(16);
    expect(pushed.value).toBeLessThan(0.1);
    rerender(split);
    runToEnd();
    expect(pushed.value).toBe(0);
    expect(result.current.isRightWide).toBe(false);
  });

  it('turns around when full screen is asked for again on the way back', () => {
    const { result, rerender, pushed, layOutRight, runFrame, runToEnd } =
      setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    runToEnd();
    rerender(split);
    while (pushed.value > 0.5) runFrame(16);
    const turningPoint = pushed.value;
    // The right column is still at full width, so no new layout is reported.
    rerender(fullscreen);
    runFrame(16);
    expect(pushed.value).toBeGreaterThanOrEqual(turningPoint);
    runToEnd();
    expect(pushed.value).toBe(1);
    expect(result.current.isRightWide).toBe(true);
  });

  it('gives the chart full screen the window without moving the columns', () => {
    const { result, rerender, pushed } = setup();
    rerender({ ...split, isWindowCovered: true });
    expect(result.current.isRightWide).toBe(true);
    expect(pushed.value).toBe(1);
    rerender(split);
    expect(result.current.isRightWide).toBe(false);
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
  });

  it('stays pushed when the chart leaves full screen over a wide column', () => {
    const { result, rerender, pushed, layOutRight, runToEnd } = setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    runToEnd();
    rerender({ ...fullscreen, isWindowCovered: true });
    rerender(fullscreen);
    expect(result.current.isRightWide).toBe(true);
    expect(pushed.value).toBe(1);
  });

  it('resets at once when the columns go away', () => {
    const { result, rerender, pushed, layOutRight, runFrame } = setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    runFrame(16);
    rerender({ ...split, isTwoColumn: false });
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
    rerender(split);
    expect(result.current.isRightWide).toBe(false);
  });

  it('switches without moving when the system asks for less motion', () => {
    mockReducedMotion = true;
    const { result, rerender, pushed, layOutRight } = setup();
    rerender(fullscreen);
    layOutRight(WINDOW_WIDTH);
    expect(pushed.value).toBe(1);
    rerender(split);
    expect(pushed.value).toBe(0);
    expect(result.current.isRightWide).toBe(false);
  });
});
