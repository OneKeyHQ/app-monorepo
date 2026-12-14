import { isInPageTwoColumnWindow } from './useInPageTwoColumn';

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
