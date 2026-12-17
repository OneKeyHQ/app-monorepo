/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useInPageBackHandler } from './useInPageBackHandler';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeAndroid: true },
}));
let mockIsFocused = true;
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ isFocused: () => mockIsFocused }),
}));
let mockPressBack: (() => boolean) | undefined;
jest.mock('@onekeyhq/components', () => ({
  useBackHandler: (callback: () => boolean, isEnabled: boolean) => {
    mockPressBack = isEnabled ? callback : undefined;
  },
}));

describe('useInPageBackHandler', () => {
  beforeEach(() => {
    platformEnv.isNativeAndroid = true;
    mockIsFocused = true;
  });

  it('closes the page as its own button does', () => {
    const goBack = jest.fn();
    renderHook(() => useInPageBackHandler(goBack));
    expect(mockPressBack?.()).toBe(true);
    expect(goBack).toHaveBeenCalledTimes(1);
  });

  it('leaves the key to a page or modal over this one', () => {
    const goBack = jest.fn();
    renderHook(() => useInPageBackHandler(goBack));
    mockIsFocused = false;
    expect(mockPressBack?.()).toBe(false);
    expect(goBack).not.toHaveBeenCalled();
  });

  it('listens only while there is something to close', () => {
    renderHook(() => useInPageBackHandler(undefined));
    expect(mockPressBack).toBeUndefined();
  });

  // On desktop and web the same hook would listen to Esc.
  it('listens on Android only', () => {
    platformEnv.isNativeAndroid = false;
    renderHook(() => useInPageBackHandler(jest.fn()));
    expect(mockPressBack).toBeUndefined();
  });
});
