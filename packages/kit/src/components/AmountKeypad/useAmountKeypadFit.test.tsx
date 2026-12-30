/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { useAmountKeypadFit } from './AmountKeypad';

import type { LayoutChangeEvent } from 'react-native';

let mockWindow = { width: 402, height: 874 };

jest.mock('react-native', () => ({
  AccessibilityInfo: {},
  useWindowDimensions: () => mockWindow,
}));
jest.mock('@onekeyhq/components', () => ({}));
jest.mock('./AmountKeypadKey', () => ({ AmountKeypadKey: () => null }));
jest.mock('react-intl', () => ({ useIntl: jest.fn() }));
jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: { intl: { locale: 'en-US' }, onLocaleChange: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: false, isNativeIOS: true },
}));

const areaOf = (height: number) =>
  ({ nativeEvent: { layout: { height } } }) as LayoutChangeEvent;

beforeEach(() => {
  jest.useFakeTimers();
  mockWindow = { width: 402, height: 874 };
});
afterEach(() => jest.useRealTimers());

const renderFit = () =>
  renderHook(() => useAmountKeypadFit({ minAmountRoom: 240 }));

it('fits the rows to the room the page leaves as it opens', () => {
  const { result } = renderFit();
  expect(result.current.keypadSize).toBe(64);
  // Before the footer is in, then with it: 24pt short over four rows
  act(() => result.current.onAmountAreaLayout(areaOf(560)));
  expect(result.current.keypadSize).toBe(64);
  act(() => result.current.onAmountAreaLayout(areaOf(216)));
  expect(result.current.keypadSize).toBe(58);
});

// Send: turning private send on where it isn't available puts a notice over
// the amount, which shrank the keys from 64pt to 48pt
it('keeps the rows when a notice takes some of the room later', () => {
  const { result } = renderFit();
  act(() => result.current.onAmountAreaLayout(areaOf(299)));
  act(() => jest.runAllTimers());

  act(() => result.current.onAmountAreaLayout(areaOf(174)));
  expect(result.current.keypadSize).toBe(64);
  act(() => result.current.onAmountAreaLayout(areaOf(299)));
  expect(result.current.keypadSize).toBe(64);
});

it('fits the rows again when the window changes size', () => {
  const { result, rerender } = renderFit();
  act(() => result.current.onAmountAreaLayout(areaOf(299)));
  act(() => jest.runAllTimers());

  mockWindow = { width: 874, height: 402 };
  rerender();
  act(() => result.current.onAmountAreaLayout(areaOf(100)));
  expect(result.current.keypadSize).toBe(48);
});

// Buy measures the amount only on its input step
it('fits the rows to a window that changed size while the keypad was away', () => {
  const { result, rerender } = renderHook(
    ({ isKeypadShown }) =>
      useAmountKeypadFit({ minAmountRoom: 220, isKeypadShown }),
    { initialProps: { isKeypadShown: true } },
  );
  act(() => result.current.onAmountAreaLayout(areaOf(300)));
  act(() => jest.runAllTimers());
  expect(result.current.keypadSize).toBe(64);

  rerender({ isKeypadShown: false });
  mockWindow = { width: 402, height: 700 };
  rerender({ isKeypadShown: false });
  act(() => jest.runAllTimers());

  rerender({ isKeypadShown: true });
  act(() => result.current.onAmountAreaLayout(areaOf(180)));
  expect(result.current.keypadSize).toBe(54);
  act(() => jest.runAllTimers());
  expect(result.current.keypadSize).toBe(54);
});
