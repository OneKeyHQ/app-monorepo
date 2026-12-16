import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { getSwapKLineDialogLayout } from './swapKLineDialogLayout';

jest.mock('@onekeyhq/components/src/hooks/useOverlayWidthClass', () =>
  jest.requireActual(
    '../../../../../components/src/hooks/useOverlayWidthClass',
  ),
);

const mockPlatformEnv = platformEnv as { isNativeIOSPad?: boolean };
const originalIsPad = mockPlatformEnv.isNativeIOSPad;
beforeEach(() => {
  mockPlatformEnv.isNativeIOSPad = true;
});
afterEach(() => {
  mockPlatformEnv.isNativeIOSPad = originalIsPad;
});

describe('getSwapKLineDialogLayout', () => {
  it.each([
    ['iPad mini landscape', 1158, 756],
    ['iPad mini portrait', 756, 1158],
    ['13-inch landscape', 1376, 1032],
    ['the narrowest window with a large dialog', 640, 900],
  ])('opens the large dialog on %s', (_name, width, height) => {
    expect(getSwapKLineDialogLayout({ width, height })).toEqual({
      cardWidth: 880,
      contentHeight: 590,
    });
  });

  it('keeps the whole dialog within 90% of a short window', () => {
    expect(
      getSwapKLineDialogLayout({ width: 1158, height: 600 })?.contentHeight,
    ).toBe(470);
  });

  it('keeps the phone sheet in a window narrower than 640', () => {
    expect(
      getSwapKLineDialogLayout({ width: 639, height: 1158 }),
    ).toBeUndefined();
  });

  it('changes nothing on other devices', () => {
    mockPlatformEnv.isNativeIOSPad = false;
    expect(
      getSwapKLineDialogLayout({ width: 1158, height: 756 }),
    ).toBeUndefined();
  });
});
