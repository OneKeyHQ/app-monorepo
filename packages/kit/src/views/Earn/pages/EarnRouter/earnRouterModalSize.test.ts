import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  EARN_DESKTOP_OFFERS_MODAL_WIDTH,
  EARN_OFFERS_MODAL_WIDTH,
  EARN_PAY_WITH_PICKER_ACROSS_WIDTH,
  EARN_PAY_WITH_PICKER_SIZE,
  EARN_ROUTER_MODAL_HEIGHT,
  getEarnLoanModalSize,
  getEarnPayWithRiskModalSize,
  isEarnDoneWindowFrame,
  isEarnFixedManageWindow,
} from './earnRouterModalSize';

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNative: false },
}));

beforeEach(() => {
  platformEnv.isNative = false;
});

describe('Earn Pay with risk reminder size', () => {
  // Web and the extension follow the desktop design: the reminder over the
  // wide picker keeps its width on every non-native platform, and the
  // picker's one height (SIMP-3: no caller passed another)
  it('keeps the wide picker width with the standard height off native', () => {
    expect(getEarnPayWithRiskModalSize({ wideDesktopPicker: true })).toEqual({
      modalContentMaxWidth: EARN_PAY_WITH_PICKER_ACROSS_WIDTH,
      modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
    });
  });

  it.each([false, undefined])(
    'keeps the standard size when wideDesktopPicker is %p',
    (wideDesktopPicker) => {
      expect(getEarnPayWithRiskModalSize({ wideDesktopPicker })).toEqual({
        modalContentMaxWidth: EARN_PAY_WITH_PICKER_SIZE.width,
        modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
      });
    },
  );

  it('keeps the standard size on native', () => {
    platformEnv.isNative = true;
    expect(getEarnPayWithRiskModalSize({ wideDesktopPicker: true })).toEqual({
      modalContentMaxWidth: EARN_PAY_WITH_PICKER_SIZE.width,
      modalContentMaxHeight: EARN_PAY_WITH_PICKER_SIZE.height,
    });
  });
});

// 12-06 Q2 rule 1: the fixed window's done view (non-native, 768 px and up)
// has no title bar and is centred; native and narrower windows keep the
// title bar with the content at the top
describe('Earn done view frame', () => {
  it('centres the done view without a title bar in the fixed window', () => {
    expect(
      isEarnDoneWindowFrame({ isDone: true, isEarnDesktopDesign: true }),
    ).toBe(true);
  });

  it('keeps the title bar and the top alignment below 768 px and on native', () => {
    expect(
      isEarnDoneWindowFrame({ isDone: true, isEarnDesktopDesign: false }),
    ).toBe(false);
  });

  it('leaves the form as it is', () => {
    expect(
      isEarnDoneWindowFrame({ isDone: false, isEarnDesktopDesign: true }),
    ).toBe(false);
  });
});

describe('Loans window size', () => {
  it.each([undefined, {}, { wide: true }])(
    'takes the Earn window frame for %p',
    (params) => {
      expect(getEarnLoanModalSize(params)).toEqual({
        modalContentMaxWidth: EARN_DESKTOP_OFFERS_MODAL_WIDTH,
        modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
      });
    },
  );

  it('keeps the usual width at the same fixed height for one column', () => {
    expect(getEarnLoanModalSize({ wide: false })).toEqual({
      modalContentMaxWidth: undefined,
      modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
    });
  });

  it('keeps the usual offers width on native', () => {
    platformEnv.isNative = true;
    expect(getEarnLoanModalSize({ wide: true })).toEqual({
      modalContentMaxWidth: EARN_OFFERS_MODAL_WIDTH,
      modalContentMaxHeight: EARN_ROUTER_MODAL_HEIGHT,
    });
  });
});

describe('isEarnFixedManageWindow', () => {
  it('uses the fixed desktop window frame only on wide non-native screens (>= 768 px)', () => {
    expect(isEarnFixedManageWindow({ tab: 'withdraw' })).toBe(true);

    const originalMatchMedia = globalThis.matchMedia;
    globalThis.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 767px)',
      media: query,
    }));
    try {
      expect(isEarnFixedManageWindow({ tab: 'withdraw' })).toBe(false);
    } finally {
      globalThis.matchMedia = originalMatchMedia;
    }

    platformEnv.isNative = true;
    expect(isEarnFixedManageWindow({ tab: 'withdraw' })).toBe(false);
  });
});
