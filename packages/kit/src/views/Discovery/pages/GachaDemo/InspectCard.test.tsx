/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { Gesture, PointerType, State } from 'react-native-gesture-handler';
import { cancelAnimation, withRepeat } from 'react-native-reanimated';

import { InspectCard } from './InspectCard';
import { useCardTilt } from './useCardTilt';

type IPan = {
  onStart(): void;
  onUpdate(event: { translationX: number; translationY: number }): void;
  onFinalize(): void;
};
let mockPan: IPan;
let mockUniforms: { readonly value: { tilt: number[] } };

jest.mock('react-native', () => ({
  ...jest.requireActual<typeof import('react-native')>('react-native'),
  StyleSheet: { absoluteFill: {} },
  View: () => null,
}));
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
  GestureDetector: ({
    gesture,
    children,
  }: PropsWithChildren<{ gesture: { handlers: IPan } }>) => {
    mockPan = gesture.handlers;
    return children;
  },
}));
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  return {
    useSharedValue: (value: unknown) => useRef({ value }).current,
    useDerivedValue: (derive: () => unknown) => ({
      get value() {
        return derive();
      },
    }),
    Easing: { inOut: jest.fn(), sin: jest.fn() },
    withTiming: (target: unknown) => target,
    withRepeat: jest.fn((target: unknown) => target),
    withSequence: (...poses: unknown[]) => poses.at(-1),
    withSpring: (target: unknown) => target,
    cancelAnimation: jest.fn(),
  };
});
jest.mock('@shopify/react-native-skia', () => ({
  Skia: { RuntimeEffect: { Make: () => ({}) } },
  Canvas: ({ children }: PropsWithChildren) => children,
  Fill: ({ children }: PropsWithChildren) => children,
  Shader: ({ uniforms }: { uniforms: typeof mockUniforms }) => {
    mockUniforms = uniforms;
    return null;
  },
  ImageShader: () => null,
}));
jest.mock('./usePackTexture', () => ({
  usePackTexture: () => ({ width: () => 200, height: () => 300 }),
}));
jest.mock('@onekeyhq/components', () => ({
  Stack: ({
    onLayout,
    children,
  }: PropsWithChildren<{
    onLayout: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }>) => (
    <div>
      <button
        type="button"
        onClick={() => onLayout({ nativeEvent: { layout: { width: 360 } } })}
      >
        Layout
      </button>
      {children}
    </div>
  ),
  Spinner: () => null,
}));

it('drives both tilt axes from the drag, limits the angle and returns to neutral on finalize', () => {
  const card = {
    tokenId: '1',
    name: 'Card',
    tier: 'C',
    frontImageUrl: 'https://example.org/card.jpg',
    buybackBaseValueInUsd: '120',
  };
  render(<InspectCard card={card} scrollGesture={Gesture.Native()} />);
  fireEvent.click(screen.getByText('Layout'));
  expect(mockUniforms.value.tilt).toEqual([0, 0]);
  mockPan.onStart();
  mockPan.onUpdate({ translationX: 40, translationY: -60 });
  const [x, y] = mockUniforms.value.tilt;
  expect(x).toBeCloseTo(-y);
  expect(x).toBeGreaterThan(0);
  mockPan.onUpdate({ translationX: -1000, translationY: 1000 });
  expect(mockUniforms.value.tilt).toEqual([-1, 1]);
  mockPan.onFinalize();
  expect(mockUniforms.value.tilt).toEqual([0, 0]);
});

it('starts rocking only at the result, yields to a drag, and resumes on release', () => {
  jest.mocked(withRepeat).mockClear();
  const { result, rerender, unmount } = renderHook(
    ({ inspect }) => useCardTilt(200, 300, undefined, inspect),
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
