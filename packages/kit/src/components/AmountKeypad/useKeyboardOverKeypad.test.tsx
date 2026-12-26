/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { renderHook } from '@testing-library/react';
import { withTiming } from 'react-native-reanimated';

import {
  useKeyboardHandler,
  usePageFooterSafeAreaBottom,
} from '@onekeyhq/components';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useKeyboardOverKeypad } from './useKeyboardOverKeypad';

import type { IAmountKeypadSize } from './AmountKeypadKey.types';

type IKeyboardEvent = { height: number; progress: number };
type IKeyboardFrame = { screenY: number; height: number };

const mockRemoveListener = jest.fn();
const mockAddListener = jest.fn<
  { remove: () => void },
  [string, (event: { endCoordinates: IKeyboardFrame }) => void]
>(() => ({ remove: mockRemoveListener }));

jest.mock('react-native', () => ({
  AccessibilityInfo: {},
  Dimensions: { get: () => ({ height: 874 }) },
  Keyboard: {
    addListener: (...args: Parameters<typeof mockAddListener>) =>
      mockAddListener(...args),
  },
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    Haptics: {},
    ImpactFeedbackStyle: {},
    Button: Box,
    XStack: Box,
    YStack: Box,
    useKeyboardHandler: jest.fn(),
    usePageFooterSafeAreaBottom: jest.fn(),
  };
});
jest.mock('./AmountKeypadKey', () => ({ AmountKeypadKey: () => null }));
// Shared values outlive a render, and styles are worked out on each one. An
// animation is where it ends.
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    __esModule: true,
    default: { View: Box },
    LayoutAnimationConfig: Box,
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: (value: number, [from, to]: number[], [a, b]: number[]) =>
      a + (b - a) * Math.min(Math.max((value - from) / (to - from), 0), 1),
    useSharedValue: (value: number) => useRef({ value }).current,
    useAnimatedStyle: (style: () => unknown) => style(),
    withTiming: jest.fn((value: number) => value),
  };
});
jest.mock('@onekeyhq/kit/src/utils/motionTokens', () => ({
  MOTION_MICRO_ENTERING: {},
  MOTION_MICRO_EXITING: {},
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({ ETranslations: {} }));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: false, isNativeIOS: true },
}));

function setup(size: IAmountKeypadSize = 'default') {
  const view = renderHook(() => useKeyboardOverKeypad(size));
  const send = (
    step: 'onStart' | 'onMove' | 'onEnd',
    event: IKeyboardEvent,
  ) => {
    const handler = jest.mocked(useKeyboardHandler).mock.lastCall?.[0];
    (handler?.[step] as (e: IKeyboardEvent) => void)(event);
    view.rerender();
  };
  return {
    ...view,
    send,
    raise: (height: number) => {
      send('onStart', { height, progress: 1 });
      send('onEnd', { height, progress: 1 });
    },
    // Where iOS says the keyboard is once it has stopped moving
    settle: (endCoordinates: IKeyboardFrame) => {
      const [name, listener] = mockAddListener.mock.lastCall ?? [];
      expect(name).toBe('keyboardDidShow');
      listener?.({ endCoordinates });
      view.rerender();
    },
    // The stub hands back the styles themselves
    lift: () => {
      const { liftStyle } = view.result.current as unknown as {
        liftStyle: { transform: [{ translateY: number }] };
      };
      return liftStyle.transform[0].translateY;
    },
    opacity: () => {
      const { keysStyle } = view.result.current as unknown as {
        keysStyle: { opacity: number };
      };
      return keysStyle.opacity;
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(usePageFooterSafeAreaBottom).mockReturnValue(34);
});

// An iPhone 17 Pro: the keys are four 64pt rows less the 16pt they reach into
// the slot, 274pt with the safe area, and its keyboard is 335pt.
describe('useKeyboardOverKeypad', () => {
  it('leaves the footer and the keys alone with no system keyboard', () => {
    const { lift, opacity } = setup();
    expect(lift()).toBeCloseTo(0);
    expect(opacity()).toBe(1);
  });

  it('puts the system keyboard in place of the keys, not under them (OK-70176)', () => {
    const { lift, opacity, raise } = setup();
    raise(335);
    expect(lift()).toBeCloseTo(-61);
    expect(opacity()).toBe(0);
  });

  it('moves with the keyboard, up and down', () => {
    const { lift, opacity, send } = setup();
    send('onStart', { height: 335, progress: 1 });
    expect(lift()).toBeCloseTo(0);
    expect(opacity()).toBe(1);
    send('onMove', { height: 167.5, progress: 0.5 });
    expect(lift()).toBeCloseTo(-30.5);
    expect(opacity()).toBeGreaterThan(0);
    expect(opacity()).toBeLessThan(1);
    send('onEnd', { height: 335, progress: 1 });
    // On its way out it starts with the height it's going to
    send('onStart', { height: 0, progress: 0 });
    expect(lift()).toBeCloseTo(-61);
    send('onMove', { height: 167.5, progress: 0.5 });
    expect(lift()).toBeCloseTo(-30.5);
    send('onEnd', { height: 0, progress: 0 });
    expect(lift()).toBeCloseTo(0);
    expect(opacity()).toBe(1);
  });

  it('rises by more over the shorter rows of a small phone', () => {
    jest.mocked(usePageFooterSafeAreaBottom).mockReturnValue(0);
    const { lift, opacity, raise } = setup('compact');
    raise(260);
    expect(lift()).toBeCloseTo(-84);
    expect(opacity()).toBe(0);
  });

  it('eases to the new height of a keyboard that changes while it is up', () => {
    const { lift, raise } = setup();
    raise(335);
    expect(withTiming).not.toHaveBeenCalled();
    raise(308);
    expect(withTiming).toHaveBeenCalledWith(308, expect.anything());
    expect(lift()).toBeCloseTo(-34);
  });

  it("keeps the keys with iPadOS's bar for a hardware keyboard", () => {
    const { lift, opacity, raise } = setup();
    raise(139.5);
    expect(lift()).toBeCloseTo(0);
    expect(opacity()).toBe(1);
  });

  describe('on Android', () => {
    beforeEach(() => {
      Object.assign(platformEnv, { isNativeAndroid: true, isNativeIOS: false });
    });
    afterEach(() => {
      Object.assign(platformEnv, { isNativeAndroid: false, isNativeIOS: true });
    });

    it('puts a keyboard shorter than the keys in their place too', () => {
      const { lift, opacity, raise } = setup();
      raise(210);
      expect(lift()).toBeCloseTo(0);
      expect(opacity()).toBe(0);
    });

    it('brings the keys back once the keyboard floats', () => {
      const { lift, opacity, raise, send } = setup();
      raise(335);
      expect(opacity()).toBe(0);
      raise(0);
      expect(lift()).toBeCloseTo(0);
      expect(opacity()).toBe(1);
      // Opened again, it still floats
      send('onStart', { height: 0, progress: 0 });
      send('onEnd', { height: 0, progress: 0 });
      raise(0);
      expect(opacity()).toBe(1);
    });

    it('keeps the keys with the strip of a hardware keyboard', () => {
      const { lift, opacity, raise } = setup();
      raise(56);
      expect(lift()).toBeCloseTo(0);
      expect(opacity()).toBe(1);
    });
  });

  it('brings the keys back when iOS shows the keyboard below the screen', () => {
    const { lift, opacity, raise, settle } = setup();
    raise(335);
    settle({ screenY: 539, height: 335 });
    expect(opacity()).toBe(0);
    // A hardware keyboard took over, and no hide follows
    settle({ screenY: 874, height: 311 });
    expect(lift()).toBeCloseTo(0);
    expect(opacity()).toBe(1);
  });

  it('stops listening once the page is gone', () => {
    const { unmount } = setup();
    unmount();
    expect(mockRemoveListener).toHaveBeenCalledTimes(1);
  });
});
