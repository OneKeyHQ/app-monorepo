/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { useListPageSlide } from './useListPageSlide';

type IFrame = { timeSincePreviousFrame: number | null };

let mockReducedMotion = false;
let mockFrame: (frame: IFrame) => void = () => undefined;
let mockIsRunning = false;
// What the release of a swipe animates to, run by hand.
let mockFinishTiming: (() => void) | undefined;

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const setActive = (isActive: boolean) => {
    mockIsRunning = isActive;
  };
  return {
    Easing: {
      bezierFn: () => (progress: number) => progress,
      cubic: 'cubic',
      out: () => undefined,
    },
    measure: () => null,
    runOnJS: (callback: (...args: unknown[]) => void) => callback,
    useAnimatedRef: () => ({ current: null }),
    useAnimatedStyle: (style: () => unknown) => style,
    useFrameCallback: (callback: (frame: IFrame) => void) => {
      mockFrame = callback;
      return { setActive };
    },
    useReducedMotion: () => mockReducedMotion,
    useSharedValue: (initial: unknown) => {
      const ref = useRef<{ value: unknown } | undefined>(undefined);
      if (!ref.current) ref.current = { value: initial };
      return ref.current;
    },
    withTiming: (
      to: number,
      _config: unknown,
      onFinish?: (isFinished: boolean) => void,
    ) => {
      mockFinishTiming = () => onFinish?.(true);
      return to;
    },
  };
});

const isRunning = () => mockIsRunning;
const WIDTH = 400;

function setup() {
  const onCloseStart = jest.fn();
  const onClose = jest.fn();
  const hook = renderHook(() =>
    useListPageSlide({ width: WIDTH, onCloseStart, onClose }),
  );
  return {
    ...hook,
    onCloseStart,
    onClose,
    runToEnd: () =>
      act(() => {
        for (let i = 0; i < 100 && isRunning(); i += 1) {
          mockFrame({ timeSincePreviousFrame: 16 });
        }
      }),
    getOffset: () =>
      (
        hook.result.current.pageStyle as unknown as () => {
          transform: { translateX: number }[];
        }
      )().transform[0].translateX,
  };
}

beforeEach(() => {
  mockReducedMotion = false;
  mockIsRunning = false;
  mockFinishTiming = undefined;
});

describe('useListPageSlide', () => {
  it('slides the page in over the list', () => {
    const { runToEnd, getOffset } = setup();
    expect(getOffset()).toBe(WIDTH);
    runToEnd();
    expect(getOffset()).toBe(0);
  });

  it('slides the page out before it is closed, once', () => {
    const { result, onCloseStart, onClose, runToEnd, getOffset } = setup();
    runToEnd();
    expect(onCloseStart).not.toHaveBeenCalled();
    act(() => result.current.closePage());
    act(() => result.current.closePage());
    expect(result.current.isClosing).toBe(true);
    expect(onCloseStart).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    runToEnd();
    expect(getOffset()).toBe(WIDTH);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('follows the finger of an edge swipe', () => {
    const { result, runToEnd, getOffset } = setup();
    runToEnd();
    result.current.handleSwipe(100);
    expect(getOffset()).toBe(100);
    result.current.handleSwipe(-30);
    expect(getOffset()).toBe(0);
  });

  it.each([
    { name: 'past the middle', x: 250, velocityX: 0 },
    { name: 'with a flick', x: 60, velocityX: 900 },
  ])('closes the page when it is let go $name', ({ x, velocityX }) => {
    const { result, onCloseStart, onClose, runToEnd, getOffset } = setup();
    runToEnd();
    result.current.handleSwipe(x);
    act(() => result.current.handleSwipeEnd(x, velocityX));
    expect(result.current.isClosing).toBe(true);
    expect(onCloseStart).toHaveBeenCalledTimes(1);
    expect(getOffset()).toBe(WIDTH);
    act(() => mockFinishTiming?.());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: 'before the middle', x: 120, velocityX: 0 },
    { name: 'flicked back', x: 250, velocityX: -900 },
  ])('puts the page back when it is let go $name', ({ x, velocityX }) => {
    const { result, onCloseStart, onClose, runToEnd, getOffset } = setup();
    runToEnd();
    result.current.handleSwipe(x);
    act(() => result.current.handleSwipeEnd(x, velocityX));
    act(() => mockFinishTiming?.());
    expect(getOffset()).toBe(0);
    expect(result.current.isClosing).toBe(false);
    expect(onCloseStart).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    // The back button still works after that.
    act(() => result.current.closePage());
    runToEnd();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens and closes at once with reduced motion', () => {
    mockReducedMotion = true;
    const { result, onClose, getOffset } = setup();
    expect(getOffset()).toBe(0);
    act(() => result.current.closePage());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
