/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { I18nManager } from 'react-native';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useListPageSlide } from './useListPageSlide';

import type { SharedValue } from 'react-native-reanimated';

type IFrame = { timeSincePreviousFrame: number | null };

let mockReducedMotion = false;
// Where the page is on screen. Null until its view is there.
let mockPageOnScreen: { pageX: number; width: number } | null = null;
// One for the way in, one for the way out.
const mockFrames: { run: (frame: IFrame) => void; isRunning: boolean }[] = [];
// What the release of a swipe animates to, run by hand.
let mockFinishTiming: (() => void) | undefined;

type ISwipe = { translationX: number; velocityX?: number };
type ISwipeHandlers = {
  onStart?: () => void;
  onUpdate?: (event: ISwipe) => void;
  onEnd?: (event: ISwipe, isSuccess: boolean) => void;
  isEnabled?: boolean;
  hitSlop?: object;
};

jest.mock('react-native-gesture-handler', () => ({
  Gesture: {
    Pan: () => {
      const handlers: ISwipeHandlers = {};
      const pan = {
        handlers,
        enabled: (isEnabled: boolean) => {
          handlers.isEnabled = isEnabled;
          return pan;
        },
        hitSlop: (hitSlop: object) => {
          handlers.hitSlop = hitSlop;
          return pan;
        },
        activeOffsetX: () => pan,
        failOffsetY: () => pan,
        onStart: (handler: ISwipeHandlers['onStart']) => {
          handlers.onStart = handler;
          return pan;
        },
        onUpdate: (handler: ISwipeHandlers['onUpdate']) => {
          handlers.onUpdate = handler;
          return pan;
        },
        onEnd: (handler: ISwipeHandlers['onEnd']) => {
          handlers.onEnd = handler;
          return pan;
        },
      };
      return pan;
    },
  },
}));
jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  I18nManager: { isRTL: false },
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return {
    Easing: {
      bezierFn: () => (progress: number) => progress,
      cubic: 'cubic',
      out: () => undefined,
    },
    measure: () => mockPageOnScreen,
    runOnJS: (callback: (...args: unknown[]) => void) => callback,
    useAnimatedRef: () => ({ current: null }),
    useAnimatedStyle: (style: () => unknown) => style,
    useFrameCallback: (callback: (frame: IFrame) => void) => {
      const ref = useRef<(typeof mockFrames)[number] | undefined>(undefined);
      if (!ref.current) {
        ref.current = { run: callback, isRunning: false };
        mockFrames.push(ref.current);
      }
      const frame = ref.current;
      frame.run = callback;
      return {
        setActive: (isActive: boolean) => {
          frame.isRunning = isActive;
        },
      };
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

const WIDTH = 400;
const WINDOW_WIDTH = 800;

function setup({ isCovered = false } = {}) {
  const onLeavingChange = jest.fn();
  const onClose = jest.fn();
  // Shared with the detail beside the page.
  const left = { value: 0 } as SharedValue<number>;
  const hook = renderHook(() =>
    useListPageSlide({
      width: WIDTH,
      windowWidth: WINDOW_WIDTH,
      left,
      isCovered,
      onLeavingChange,
      onClose,
    }),
  );
  return {
    ...hook,
    left,
    onLeavingChange,
    onClose,
    getSwipe: () =>
      (hook.result.current.edgeSwipe as unknown as { handlers: ISwipeHandlers })
        .handlers,
    runToEnd: () =>
      act(() => {
        for (let i = 0; i < 100; i += 1) {
          mockFrames
            .filter(({ isRunning }) => isRunning)
            .forEach(({ run }) => run({ timeSincePreviousFrame: 16 }));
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
  mockFrames.length = 0;
  mockFinishTiming = undefined;
  mockPageOnScreen = null;
  I18nManager.isRTL = false;
});

describe('useListPageSlide', () => {
  it('slides the page in over the list, with the detail staying', () => {
    const { left, runToEnd, getOffset } = setup();
    expect(getOffset()).toBe(WIDTH);
    runToEnd();
    expect(getOffset()).toBe(0);
    expect(left.value).toBe(0);
  });

  it('slides the page and the detail off the window before it is closed, once', () => {
    const {
      result,
      getSwipe,
      left,
      onLeavingChange,
      onClose,
      runToEnd,
      getOffset,
    } = setup();
    runToEnd();
    expect(onLeavingChange).not.toHaveBeenCalled();
    act(() => result.current.closePage());
    act(() => result.current.closePage());
    expect(result.current.isClosing).toBe(true);
    expect(getSwipe().isEnabled).toBe(false);
    expect(onLeavingChange.mock.calls).toEqual([[true]]);
    expect(onClose).not.toHaveBeenCalled();
    runToEnd();
    expect(left.value).toBe(1);
    expect(getOffset()).toBe(WINDOW_WIDTH);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("leaves the edge to Android's own back gesture", () => {
    const restore = jest.replaceProperty(platformEnv, 'isNativeAndroid', true);
    const { getSwipe } = setup();
    restore.restore();
    expect(getSwipe().isEnabled).toBe(false);
  });

  it('follows the finger of an edge swipe', () => {
    const { getSwipe, left, onLeavingChange, runToEnd, getOffset } = setup();
    runToEnd();
    act(() => getSwipe().onStart?.());
    expect(onLeavingChange.mock.calls).toEqual([[true]]);
    getSwipe().onUpdate?.({ translationX: 100 });
    expect(getOffset()).toBe(100);
    expect(left.value).toBe(100 / WINDOW_WIDTH);
    getSwipe().onUpdate?.({ translationX: -30 });
    expect(getOffset()).toBe(0);
  });

  it.each([
    { name: 'past the middle of the page', x: 250, velocityX: 0 },
    { name: 'with a flick', x: 60, velocityX: 900 },
  ])('closes the page when it is let go $name', ({ x, velocityX }) => {
    const { result, getSwipe, onClose, runToEnd, getOffset } = setup();
    runToEnd();
    act(() => getSwipe().onStart?.());
    getSwipe().onUpdate?.({ translationX: x });
    act(() => getSwipe().onEnd?.({ translationX: x, velocityX }, true));
    expect(result.current.isClosing).toBe(true);
    expect(getOffset()).toBe(WINDOW_WIDTH);
    act(() => mockFinishTiming?.());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: 'let go before its middle', x: 120, velocityX: 0 },
    { name: 'flicked back', x: 250, velocityX: -900 },
    {
      name: 'taken over by the system past its middle',
      x: 250,
      velocityX: 0,
      isSuccess: false,
    },
    {
      name: 'taken over by the system in a flick',
      x: 60,
      velocityX: 900,
      isSuccess: false,
    },
  ])('puts the page back when $name', ({ x, velocityX, isSuccess = true }) => {
    const { result, getSwipe, onLeavingChange, onClose, runToEnd, getOffset } =
      setup();
    runToEnd();
    act(() => getSwipe().onStart?.());
    getSwipe().onUpdate?.({ translationX: x });
    act(() => getSwipe().onEnd?.({ translationX: x, velocityX }, isSuccess));
    expect(onLeavingChange).toHaveBeenLastCalledWith(true);
    act(() => mockFinishTiming?.());
    expect(onLeavingChange).toHaveBeenLastCalledWith(false);
    expect(getOffset()).toBe(0);
    expect(result.current.isClosing).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    // The back button still works after that.
    act(() => result.current.closePage());
    runToEnd();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('where the columns are mirrored', () => {
    beforeEach(() => {
      I18nManager.isRTL = true;
    });

    it('slides in from the left and leaves the same way', () => {
      const { result, left, onClose, runToEnd, getOffset } = setup();
      expect(getOffset()).toBe(-WIDTH);
      runToEnd();
      expect(getOffset()).toBeCloseTo(0);
      act(() => result.current.closePage());
      // Drawn in place: in the right half of the window.
      mockPageOnScreen = { pageX: WINDOW_WIDTH - WIDTH, width: WIDTH };
      act(() =>
        mockFrames
          .filter(({ isRunning }) => isRunning)
          .forEach(({ run }) => run({ timeSincePreviousFrame: 16 })),
      );
      expect(left.value).toBeGreaterThan(0);
      mockPageOnScreen = null;
      runToEnd();
      expect(getOffset()).toBe(-WINDOW_WIDTH);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('is swiped out from its right edge', () => {
      const { result, getSwipe, runToEnd, getOffset } = setup();
      runToEnd();
      expect(getSwipe().hitSlop).toMatchObject({ right: 0 });
      act(() => getSwipe().onStart?.());
      getSwipe().onUpdate?.({ translationX: -100 });
      expect(getOffset()).toBe(-100);
      act(() =>
        getSwipe().onEnd?.({ translationX: -100, velocityX: -900 }, true),
      );
      expect(result.current.isClosing).toBe(true);
    });
  });

  it('stays in place while the page over it leaves', () => {
    const { left, runToEnd, getOffset } = setup({ isCovered: true });
    runToEnd();
    left.value = 0.5;
    expect(getOffset()).toBe(0);
  });

  it('opens and closes at once with reduced motion', () => {
    mockReducedMotion = true;
    const { result, onClose, getOffset } = setup();
    expect(getOffset()).toBe(0);
    act(() => result.current.closePage());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
