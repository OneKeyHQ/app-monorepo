/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { render, screen } from '@testing-library/react';

import { TradingFormKeypad } from './TradingFormKeypad.native';

import type { ITradingKeypad } from './tradingKeypad';

const mockPlatform = { isNativeAndroid: false };

jest.mock('react-native', () => ({
  BackHandler: { addEventListener: () => ({ remove: jest.fn() }) },
  StyleSheet: { absoluteFill: {}, create: (styles: unknown) => styles },
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useWindowDimensions: () => ({ width: 402, height: 874 }),
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => (
    <div data-testid="keypad-gesture-root">{children}</div>
  ),
}));
jest.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: { insets: { top: 62, right: 0, bottom: 34, left: 0 } },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: PropsWithChildren) => <div>{children}</div> },
  Easing: { bezier: () => undefined },
  useAnimatedStyle: () => ({}),
  useReducedMotion: () => true,
  useSharedValue: (value: unknown) => ({ value }),
  withTiming: (value: unknown) => value,
}));
jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
// Jest maps every path under the package to this one mock
jest.mock('@onekeyhq/components', () => ({
  ImperativeOverlayMountBody: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
  YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useKeyboardHeight: () => 0,
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  AmountKeypadKeys: () => <div data-testid="keys" />,
  AmountKeypadPanel: ({ children }: PropsWithChildren) => <div>{children}</div>,
  AmountKeypadShortcut: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => true,
}));
// Read as the keypad renders: the component under test is imported before this file's own values are set
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    isNative: true,
    get isNativeAndroid() {
      return mockPlatform.isNativeAndroid;
    },
    get isNativeIOS() {
      return !mockPlatform.isNativeAndroid;
    },
    isNativeIOSPad: false,
  },
}));

const field = {
  id: 'size',
  showDecimal: true,
  hasDecimal: false,
  isEmpty: true,
  onKeyPress: jest.fn(),
  onClear: jest.fn(),
};
const keypad = {
  subscribe: () => () => undefined,
  getField: () => field,
  dismiss: jest.fn(),
  reveal: jest.fn(),
} as unknown as ITradingKeypad;

// OK-69771: on Android the page's keypad is mounted in an overlay outside the app's root view, where the keys'
// gesture-handler taps never fire without a gesture handler root of their own (as Swap's keypad, OK-69391).
test.each([
  ['Android', true],
  ['iOS', false],
])('gives the page keypad its own gesture root: %s', (_, isAndroid) => {
  mockPlatform.isNativeAndroid = isAndroid;
  render(<TradingFormKeypad keypad={keypad} />);
  const root = screen.queryByTestId('keypad-gesture-root');
  expect(Boolean(root?.contains(screen.getByTestId('keys')))).toBe(isAndroid);
});

// A dialog's keypad sits in the dialog, which brings its own root.
test('leaves a dialog keypad in its dialog root', () => {
  mockPlatform.isNativeAndroid = true;
  render(<TradingFormKeypad keypad={keypad} inline />);
  expect(screen.getByTestId('keys')).toBeTruthy();
  expect(screen.queryByTestId('keypad-gesture-root')).toBeNull();
});
