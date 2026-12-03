import {
  EARN_PAY_WITH_PICKER_ACROSS_WIDTH,
  EARN_PAY_WITH_PICKER_SIZE,
  getEarnPayWithRiskModalSize,
} from './earnRouterModalSize';

describe('Earn Pay with risk reminder size', () => {
  it('keeps the wide desktop picker width and the supplied height', () => {
    expect(
      getEarnPayWithRiskModalSize({
        isDesktop: true,
        wideDesktopPicker: true,
        modalHeight: 760,
      }),
    ).toEqual({
      modalContentMaxWidth: EARN_PAY_WITH_PICKER_ACROSS_WIDTH,
      modalContentMaxHeight: 760,
    });
  });

  it.each([
    { isDesktop: true, wideDesktopPicker: false },
    { isDesktop: true, wideDesktopPicker: undefined },
    { isDesktop: false, wideDesktopPicker: true },
    { isDesktop: false, wideDesktopPicker: false },
  ])('keeps the standard size for $isDesktop / $wideDesktopPicker', (args) => {
    expect(getEarnPayWithRiskModalSize(args)).toEqual({
      modalContentMaxWidth: EARN_PAY_WITH_PICKER_SIZE.width,
      modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
    });
  });
});
