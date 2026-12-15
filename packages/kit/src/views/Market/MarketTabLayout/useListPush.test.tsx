/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { useListPush } from './useListPush';

import type { LayoutChangeEvent } from 'react-native';

type IFrame = { timeSincePreviousFrame: number | null };

const mockShared: { value: unknown }[] = [];
let mockReducedMotion = false;
let mockFrame: (frame: IFrame) => void = () => undefined;
let mockIsRunning = false;

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const setActive = (isActive: boolean) => {
    mockIsRunning = isActive;
  };
  return {
    Easing: { bezierFn: () => (progress: number) => progress },
    runOnJS: (callback: (...args: unknown[]) => void) => callback,
    useAnimatedStyle: (style: () => unknown) => style(),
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
  isTwoColumnDetail: true,
  isFullscreen: false,
  isChartFullscreen: false,
  listWidth: 600,
  windowWidth: WINDOW_WIDTH,
};
const fullscreen = { ...split, isFullscreen: true };

function setup(initialProps = split) {
  const hook = renderHook((props: typeof split) => useListPush(props), {
    initialProps,
  });
  // The first shared value is how far the list is pushed.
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
    layOutDetail: (width: number) =>
      act(() =>
        hook.result.current.handleDetailLayout({
          nativeEvent: { layout: { x: 0, y: 0, width, height: 800 } },
        } as LayoutChangeEvent),
      ),
  };
}

beforeEach(() => {
  mockShared.length = 0;
  mockReducedMotion = false;
  mockIsRunning = false;
});

describe('useListPush', () => {
  it('starts with the list beside a half-width detail', () => {
    const { result, pushed } = setup();
    expect(result.current.isDetailWide).toBe(false);
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
  });

  it('pushes the list off once the detail has its full width', () => {
    const { result, rerender, pushed, layOutDetail, runToEnd } = setup();
    layOutDetail(600);
    rerender(fullscreen);
    expect(result.current.isDetailWide).toBe(true);
    expect(mockIsRunning).toBe(false);
    layOutDetail(WINDOW_WIDTH);
    runToEnd();
    expect(pushed.value).toBe(1);
    expect(mockIsRunning).toBe(false);
  });

  it('never skips ahead after a frame that took long', () => {
    const { rerender, pushed, layOutDetail, runFrame } = setup();
    rerender(fullscreen);
    layOutDetail(WINDOW_WIDTH);
    runFrame(null);
    expect(pushed.value).toBe(0);
    runFrame(16);
    const oneFrame = pushed.value;
    expect(oneFrame).toBeGreaterThan(0);
    runFrame(300);
    expect(pushed.value - oneFrame).toBeLessThan(oneFrame * 1.5);
  });

  it('keeps the detail at full width until the list is nearly back', () => {
    const { result, rerender, pushed, layOutDetail, runFrame, runToEnd } =
      setup();
    rerender(fullscreen);
    layOutDetail(WINDOW_WIDTH);
    runToEnd();
    rerender(split);
    while (pushed.value > 0.2) runFrame(16);
    expect(result.current.isDetailWide).toBe(true);
    runToEnd();
    expect(result.current.isDetailWide).toBe(false);
    expect(pushed.value).toBe(0);
  });

  it('goes straight back when full screen is left before the push began', () => {
    const { result, rerender, pushed } = setup();
    rerender(fullscreen);
    rerender(split);
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
    expect(result.current.isDetailWide).toBe(false);
  });

  it('narrows the detail again when full screen is left as the push begins', () => {
    const { result, rerender, pushed, layOutDetail, runFrame, runToEnd } =
      setup();
    rerender(fullscreen);
    layOutDetail(WINDOW_WIDTH);
    runFrame(null);
    runFrame(16);
    expect(pushed.value).toBeLessThan(0.1);
    rerender(split);
    runToEnd();
    expect(pushed.value).toBe(0);
    expect(result.current.isDetailWide).toBe(false);
  });

  it('turns around when full screen is asked for again on the way back', () => {
    const { result, rerender, pushed, layOutDetail, runFrame, runToEnd } =
      setup();
    rerender(fullscreen);
    layOutDetail(WINDOW_WIDTH);
    runToEnd();
    rerender(split);
    while (pushed.value > 0.5) runFrame(16);
    const turningPoint = pushed.value;
    // The detail is still at full width, so no new layout is reported.
    rerender(fullscreen);
    runFrame(16);
    expect(pushed.value).toBeGreaterThanOrEqual(turningPoint);
    runToEnd();
    expect(pushed.value).toBe(1);
    expect(result.current.isDetailWide).toBe(true);
  });

  it('gives the chart full screen the window without moving the columns', () => {
    const { result, rerender, pushed } = setup();
    rerender({ ...split, isChartFullscreen: true });
    expect(result.current.isDetailWide).toBe(true);
    expect(pushed.value).toBe(1);
    rerender(split);
    expect(result.current.isDetailWide).toBe(false);
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
  });

  it('stays pushed when the chart leaves full screen over a wide detail', () => {
    const { result, rerender, pushed, layOutDetail, runToEnd } = setup();
    rerender(fullscreen);
    layOutDetail(WINDOW_WIDTH);
    runToEnd();
    rerender({ ...fullscreen, isChartFullscreen: true });
    rerender(fullscreen);
    expect(result.current.isDetailWide).toBe(true);
    expect(pushed.value).toBe(1);
  });

  it('resets at once when the columns go away', () => {
    const { result, rerender, pushed, layOutDetail, runFrame } = setup();
    rerender(fullscreen);
    layOutDetail(WINDOW_WIDTH);
    runFrame(16);
    rerender({ ...split, isTwoColumnDetail: false });
    expect(pushed.value).toBe(0);
    expect(mockIsRunning).toBe(false);
    rerender(split);
    expect(result.current.isDetailWide).toBe(false);
  });

  it('switches without moving when the system asks for less motion', () => {
    mockReducedMotion = true;
    const { result, rerender, pushed, layOutDetail } = setup();
    rerender(fullscreen);
    layOutDetail(WINDOW_WIDTH);
    expect(pushed.value).toBe(1);
    rerender(split);
    expect(pushed.value).toBe(0);
    expect(result.current.isDetailWide).toBe(false);
  });
});
