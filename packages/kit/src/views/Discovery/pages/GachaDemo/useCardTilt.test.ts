/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { PointerType, State } from 'react-native-gesture-handler';
import { cancelAnimation, withRepeat } from 'react-native-reanimated';

import { useCardTilt } from './useCardTilt';

jest.mock('react-native-gesture-handler', () => ({
  PointerType: jest.requireActual<{ PointerType: typeof PointerType }>(
    'react-native-gesture-handler/lib/commonjs/PointerType',
  ).PointerType,
  State: jest.requireActual<{ State: typeof State }>(
    'react-native-gesture-handler/lib/commonjs/State',
  ).State,
  Gesture: jest.requireActual(
    'react-native-gesture-handler/lib/commonjs/handlers/gestures/gestureObjects',
  ).GestureObjects,
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return {
    useSharedValue: (value: unknown) => useRef({ value }).current,
    Easing: { inOut: jest.fn(), sin: jest.fn() },
    withTiming: (target: unknown) => target,
    withRepeat: jest.fn((target: unknown) => target),
    withSequence: (...poses: unknown[]) => poses.at(-1),
    withSpring: (target: unknown) => target,
    cancelAnimation: jest.fn(),
  };
});

it('starts rocking only at the result, yields to a drag, and resumes on release', () => {
  jest.mocked(withRepeat).mockClear();
  const { result, rerender, unmount } = renderHook(
    ({ inspect }) => useCardTilt(200, 300, inspect),
    { initialProps: { inspect: false } },
  );
  expect(withRepeat).not.toHaveBeenCalled();
  rerender({ inspect: true });
  expect(withRepeat).toHaveBeenCalledTimes(1);
  const { tilt, pan } = result.current;
  const start = {
    handlerTag: pan.handlerTag,
    numberOfPointers: 1,
    pointerType: PointerType.TOUCH,
    oldState: State.BEGAN,
    state: State.ACTIVE,
    x: 0,
    y: 0,
    absoluteX: 0,
    absoluteY: 0,
    translationX: 0,
    translationY: 0,
    velocityX: 0,
    velocityY: 0,
  };
  pan.handlers.onStart?.(start);
  expect(cancelAnimation).toHaveBeenCalledWith(tilt);
  const moved = {
    ...start,
    x: 30,
    y: 40,
    absoluteX: 30,
    absoluteY: 40,
    translationX: 30,
    translationY: 40,
  };
  pan.handlers.onUpdate?.(moved);
  expect(tilt.value.y).toBeGreaterThan(0);
  pan.handlers.onFinalize?.(
    { ...moved, oldState: State.ACTIVE, state: State.END },
    true,
  );
  expect(withRepeat).toHaveBeenCalledTimes(2);
  expect(Math.abs(tilt.value.y)).toBeGreaterThan(0);
  expect(Math.abs(tilt.value.y)).toBeLessThan(Math.abs(tilt.value.x));
  unmount();
});
