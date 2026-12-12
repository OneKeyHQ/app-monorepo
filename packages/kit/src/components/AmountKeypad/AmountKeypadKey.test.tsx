/** @jest-environment jsdom */

import { createElement } from 'react';
import type { PropsWithChildren } from 'react';

import { fireEvent, render } from '@testing-library/react';

it('types a release-activated key on lift, not when the press is cancelled', () => {
  // Drive the native gesture phases through DOM events in the web Jest preset
  type IGesture = {
    handlers?: {
      onBegin?: () => void;
      onEnd?: (event: unknown, success: boolean) => void;
      onFinalize?: () => void;
    };
  };
  const box = ({ children }: PropsWithChildren) =>
    createElement('div', null, children);
  jest.dontMock('react-native');
  jest.doMock('@onekeyhq/components', () => ({
    Stack: box,
    SizableText: box,
    Icon: () => null,
    useTheme: () => ({ text: { val: 'black' }, bgStrong: { val: 'grey' } }),
  }));
  jest.doMock('react-native-reanimated', () => ({
    __esModule: true,
    default: { View: box },
    Easing: { out: () => () => 0, quad: () => 0 },
    useSharedValue: () => ({ value: 0 }),
    useAnimatedStyle: () => ({}),
    runOnJS: (fn: unknown) => fn,
    withTiming: () => 0,
  }));
  jest.doMock('react-native-gesture-handler', () => ({
    Gesture: jest.requireActual(
      'react-native-gesture-handler/lib/commonjs/handlers/gestures/gestureObjects',
    ).GestureObjects,
    GestureDetector: ({
      gesture,
      children,
    }: PropsWithChildren<{ gesture: IGesture }>) =>
      createElement(
        'div',
        {
          onPointerDown: gesture.handlers?.onBegin,
          onPointerUp: () => {
            gesture.handlers?.onEnd?.(undefined, true);
            gesture.handlers?.onFinalize?.();
          },
          onPointerCancel: () => {
            gesture.handlers?.onEnd?.(undefined, false);
            gesture.handlers?.onFinalize?.();
          },
        },
        children,
      ),
  }));
  const { AmountKeypadKey } = jest.requireActual<
    typeof import('./AmountKeypadKey.native')
  >('./AmountKeypadKey.native');
  const onPress = jest.fn();
  const view = render(
    createElement(AmountKeypadKey, {
      value: '7',
      label: '7',
      clearLabel: 'Clear',
      separator: '.',
      size: 'default',
      activation: 'release',
      disabled: false,
      dimmed: false,
      onPress,
      onClear: jest.fn(),
    }),
  );
  const digit = view.getByText('7');
  fireEvent.pointerDown(digit);
  fireEvent.pointerCancel(digit);
  expect(onPress).not.toHaveBeenCalled();
  fireEvent.pointerDown(digit);
  fireEvent.pointerUp(digit);
  expect(onPress).toHaveBeenCalledWith('7');
});
