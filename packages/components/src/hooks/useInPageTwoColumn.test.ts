import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  getIsInPageTwoColumn,
  isInPageTwoColumnWindow,
} from './useInPageTwoColumn';

let mockWindow = { width: 0, height: 0 };
jest.mock('react-native', () => ({
  Dimensions: { get: () => mockWindow },
  useWindowDimensions: () => mockWindow,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOSPad: false },
}));

describe('isInPageTwoColumnWindow', () => {
  it.each([
    [{ isIPad: true, width: 1158, height: 756 }, true], // iPad mini landscape
    [{ isIPad: true, width: 756, height: 1158 }, false], // iPad mini portrait
    [{ isIPad: true, width: 1032, height: 1376 }, false], // 13" iPad Pro portrait
    [{ isIPad: true, width: 1000, height: 700 }, true],
    [{ isIPad: true, width: 999, height: 700 }, false], // narrow Stage Manager window
    [{ isIPad: false, width: 1200, height: 800 }, false], // Android tablet / foldable
  ])('%o → %s', (args, expected) => {
    expect(isInPageTwoColumnWindow(args)).toBe(expected);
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
});
