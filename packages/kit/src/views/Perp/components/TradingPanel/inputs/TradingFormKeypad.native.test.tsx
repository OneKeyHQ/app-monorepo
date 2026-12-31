/** @jest-environment jsdom */

import type { PropsWithChildren } from 'react';

import { act, render, screen } from '@testing-library/react';

import { TradingFormKeypad } from './TradingFormKeypad.native';
import { createTradingKeypad } from './tradingKeypad';

import type { ITradingKeypad } from './tradingKeypad';

const mockPlatform = { isNativeAndroid: false };
const mockKey = jest.fn<
  void,
  [{ onPress: (key: string) => void; onClear: () => void }]
>();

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
  Haptics: { keyboardTap: jest.fn(), impact: jest.fn() },
  ImpactFeedbackStyle: { Medium: 'Medium' },
  XStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  ImperativeOverlayMountBody: ({ children }: PropsWithChildren) => (
    <>{children}</>
  ),
  YStack: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useKeyboardHeight: () => 0,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad/AmountKeypadKey', () => ({
  AmountKeypadKey: (
    props: Parameters<typeof mockKey>[0] & { value: string },
  ) => {
    if (props.value !== '2') return null;
    mockKey(props);
    return <div data-testid="keys" />;
  },
}));
jest.mock('@onekeyhq/kit/src/components/AmountKeypad', () => ({
  get AmountKeypadKeys() {
    return jest.requireActual<
      typeof import('@onekeyhq/kit/src/components/AmountKeypad/AmountKeypad')
    >('@onekeyhq/kit/src/components/AmountKeypad/AmountKeypad')
      .AmountKeypadKeys;
  },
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
const panel = { field, holding: false };
const keypad = {
  subscribe: () => () => undefined,
  getPanel: () => panel,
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

test.each([false, true])(
  'queued iOS keys and clears cannot target a refocused field (batched: %s)',
  (batched) => {
    mockPlatform.isNativeAndroid = false;
    const store = createTradingKeypad(
      { scrollBy: jest.fn() },
      { holdOnBlur: true },
    );
    const first = { ...field, blurInput: jest.fn() };
    const next = { ...first, onKeyPress: jest.fn(), onClear: jest.fn() };
    store.focus(first, null);
    render(<TradingFormKeypad keypad={store} inline />);
    const keys = screen.getByTestId('keys');
    const [queued] = mockKey.mock.calls[mockKey.mock.calls.length - 1];
    if (batched) {
      act(() => {
        store.blur(first.id);
        store.focus(next, null);
      });
    } else {
      act(() => store.blur(first.id));
      expect(screen.getByTestId('keys')).toBe(keys);
      act(() => store.focus(next, null));
    }
    queued.onPress('2');
    queued.onClear();
    expect(next.onKeyPress).not.toHaveBeenCalled();
    expect(next.onClear).not.toHaveBeenCalled();
    const [current] = mockKey.mock.calls[mockKey.mock.calls.length - 1];
    current.onPress('2');
    expect(next.onKeyPress).toHaveBeenCalledWith('2');
  },
);
