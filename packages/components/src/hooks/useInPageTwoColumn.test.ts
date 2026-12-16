/** @jest-environment jsdom */

import { renderHook } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  getIsInPageTwoColumn,
  useIsInPageTwoColumn,
} from './useInPageTwoColumn';

let mockWindow = { width: 0, height: 0 };
jest.mock('react-native', () => ({
  Dimensions: {
    get: () => mockWindow,
    addEventListener: () => ({ remove: () => undefined }),
  },
  useWindowDimensions: () => mockWindow,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOSPad: false },
}));

type IWindow = { isIPad: boolean; width: number; height: number };
const setWindow = ({ isIPad, ...window }: IWindow) => {
  platformEnv.isNativeIOSPad = isIPad;
  mockWindow = window;
};

describe('useIsInPageTwoColumn', () => {
  it.each([
    [{ isIPad: true, width: 1158, height: 756 }, true], // iPad mini landscape
    [{ isIPad: true, width: 756, height: 1158 }, false], // iPad mini portrait
    [{ isIPad: true, width: 1032, height: 1376 }, false], // 13" iPad Pro portrait
    [{ isIPad: true, width: 1000, height: 700 }, true],
    [{ isIPad: true, width: 999, height: 700 }, false], // narrow Stage Manager window
    [{ isIPad: false, width: 1200, height: 800 }, false], // Android tablet / foldable
  ])('%o → %s', (args, expected) => {
    setWindow(args);
    expect(renderHook(() => useIsInPageTwoColumn()).result.current).toBe(
      expected,
    );
  });

  it.each([
    [{ isIPad: true, width: 1158, height: 756 }, true], // iPad mini landscape
    [{ isIPad: true, width: 756, height: 1158 }, true], // iPad mini portrait
    [{ isIPad: true, width: 744, height: 1133 }, true], // the narrowest iPad
    [{ isIPad: true, width: 743, height: 1133 }, false], // Split View / Stage Manager
    [{ isIPad: true, width: 743, height: 600 }, false],
    [{ isIPad: false, width: 800, height: 1200 }, false], // Android tablet
  ])('with phone-wide columns %o → %s', (args, expected) => {
    setWindow(args);
    const { result } = renderHook(() =>
      useIsInPageTwoColumn({ allowPhoneWideColumns: true }),
    );
    expect(result.current).toBe(expected);
  });
});

describe('getIsInPageTwoColumn', () => {
  it.each([
    [true, 1158, 756, true], // iPad mini landscape
    [true, 756, 1158, false], // iPad mini portrait
    [false, 1200, 800, false], // Android tablet
  ])(
    'isNativeIOSPad=%s window %ix%i → %s',
    (isNativeIOSPad, width, height, expected) => {
      platformEnv.isNativeIOSPad = isNativeIOSPad;
      mockWindow = { width, height };
      expect(getIsInPageTwoColumn()).toBe(expected);
    },
  );

  it('splits an upright iPad only for pages that fit phone-wide columns', () => {
    platformEnv.isNativeIOSPad = true;
    mockWindow = { width: 756, height: 1158 };
    expect(getIsInPageTwoColumn()).toBe(false);
    expect(getIsInPageTwoColumn({ allowPhoneWideColumns: true })).toBe(true);
  });
});
