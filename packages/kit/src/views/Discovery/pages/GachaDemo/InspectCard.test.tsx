/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import { Gesture } from 'react-native-gesture-handler';

import { InspectCard } from './InspectCard';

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
