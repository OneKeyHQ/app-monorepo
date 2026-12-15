/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { Button } from '.';

import { act, fireEvent, render } from '@testing-library/react';

import { Haptics } from '../Haptics';

import { ButtonPressHapticProvider } from './PressHapticContext';

// The frame stands in for tamagui's: a <button> that, like it, fires no
// press while disabled
jest.mock('@onekeyhq/components/src/shared/tamagui', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const Frame = ({
    onPress,
    disabled,
    children,
  }: {
    onPress?: () => void;
    disabled?: boolean;
    children?: ReactNode;
  }) => React.createElement('button', { disabled, onClick: onPress }, children);
  return {
    styled: () =>
      Object.assign(Frame, {
        styleable: (renderButton: (props: object, ref: unknown) => ReactNode) =>
          React.forwardRef(renderButton),
      }),
    ThemeableStack: Frame,
    useProps: (props: object) => props,
    withStaticProperties: (component: object, statics: object) =>
      Object.assign(component, statics),
  };
});
jest.mock('../Haptics', () => ({
  Haptics: { impact: jest.fn() },
  ImpactFeedbackStyle: { Light: 'light' },
}));
jest.mock('../Icon', () => ({ Icon: () => null }));
jest.mock('../Spinner', () => ({ Spinner: () => null }));
jest.mock('../SizeableText', () => ({
  SizableText: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('./GlassHeaderContext', () => ({
  GLASS_HEADER_BAREIFY_RESET: {},
  useInGlassHeader: () => false,
}));

const LIGHT = 'light' as Parameters<typeof Haptics.impact>[0];

function press(element: HTMLElement) {
  fireEvent.click(element);
  // The press runs on a zero-wait debounce
  act(() => {
    jest.runOnlyPendingTimers();
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

it('plays the zone haptic before the press it answers', () => {
  const calls: string[] = [];
  jest.mocked(Haptics.impact).mockImplementation(() => calls.push('haptic'));
  const onPress = jest.fn(() => calls.push('press'));
  const view = render(
    <ButtonPressHapticProvider value={LIGHT}>
      <Button testID="review" onPress={onPress}>
        Review
      </Button>
    </ButtonPressHapticProvider>,
  );
  press(view.getByText('Review'));
  expect(Haptics.impact).toHaveBeenCalledWith(LIGHT);
  expect(calls).toEqual(['haptic', 'press']);
});

it('stays still outside a zone, and for a disabled button inside one', () => {
  const onPress = jest.fn();
  const view = render(
    <>
      <Button testID="outside" onPress={onPress}>
        Outside
      </Button>
      <ButtonPressHapticProvider value={LIGHT}>
        <Button testID="disabled" disabled onPress={onPress}>
          Disabled
        </Button>
      </ButtonPressHapticProvider>
    </>,
  );
  press(view.getByText('Outside'));
  expect(onPress).toHaveBeenCalledTimes(1);
  press(view.getByText('Disabled'));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(Haptics.impact).not.toHaveBeenCalled();
});
