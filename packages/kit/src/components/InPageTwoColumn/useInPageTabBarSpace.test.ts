/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import { useInPageTabBarSpace } from './useInPageTabBarSpace';

let mockMeasuredHeight = 0;
jest.mock('@onekeyhq/components', () => ({
  useSafeAreaInsets: () => ({ bottom: 20 }),
  useScrollContentTabBarOffset: () => mockMeasuredHeight,
}));

const readSpace = (isTabBarShown: boolean) =>
  renderHook(() => useInPageTabBarSpace(isTabBarShown)).result.current;

it('knows the height of a tab bar that was hidden before the page opened', () => {
  // Never measured yet: the safe area is what is left.
  expect(readSpace(true)).toBe(20);
  mockMeasuredHeight = 77;
  expect(readSpace(true)).toBe(77);
  mockMeasuredHeight = 0;
  expect(readSpace(true)).toBe(77);
  expect(readSpace(false)).toBe(0);
});
