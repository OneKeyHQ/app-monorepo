import { fitSwapAmountKeypad } from './swapAmountKeypadFit';

// iPhone 17 Pro: an 874pt window with a 34pt home indicator, and the 64pt
// the quick amounts' slot reaches over the keys
const PHONE = { windowHeight: 874, slotRoom: 64, bottomInset: 34 };

describe('fitSwapAmountKeypad', () => {
  test('keeps full rows until the button has been measured', () => {
    expect(
      fitSwapAmountKeypad({
        ...PHONE,
        actionBottom: undefined,
        windowOffsetY: 0,
      }),
    ).toEqual({ rowHeight: 64, coversAction: false });
  });

  test('keeps full rows while the button stays clear of them', () => {
    // The Trade tab: its button ends 454pt down the window
    expect(
      fitSwapAmountKeypad({ ...PHONE, actionBottom: 454, windowOffsetY: 0 }),
    ).toEqual({ rowHeight: 64, coversAction: false });
  });

  test('adds a sheet window offset back before fitting the rows', () => {
    // A Swap sheet: its button ends 472pt down the sheet, 71pt down the
    // window, so 543pt on the window, where full rows would cover it
    expect(
      fitSwapAmountKeypad({ ...PHONE, actionBottom: 472, windowOffsetY: 71 }),
    ).toEqual({ rowHeight: 56, coversAction: false });
  });

  test('still fits 48pt rows right at the limit', () => {
    // 192pt left for four rows
    expect(
      fitSwapAmountKeypad({ ...PHONE, actionBottom: 576, windowOffsetY: 0 }),
    ).toEqual({ rowHeight: 48, coversAction: false });
  });

  test('stops at 48pt rows and reports covering past them', () => {
    expect(
      fitSwapAmountKeypad({ ...PHONE, actionBottom: 640, windowOffsetY: 0 }),
    ).toEqual({ rowHeight: 48, coversAction: true });
  });

  test('only moves the action after the phone has used its available form room', () => {
    const fit = (actionBottom: number) =>
      fitSwapAmountKeypad({
        ...PHONE,
        actionBottom,
        windowOffsetY: 0,
        compressibleRoom: 82,
      });
    expect(fit(658)).toEqual({ rowHeight: 48, coversAction: false });
    expect(fit(659)).toEqual({ rowHeight: 48, coversAction: true });
  });

  // iPad mini in landscape: a 756pt window with its 20pt home indicator. The
  // keys span the window, so shorter rows still leave wide keys, and the
  // button stays in the form.
  const IPAD_LANDSCAPE = { windowHeight: 756, slotRoom: 64, bottomInset: 20 };

  test('lets an iPad shorten rows past 48pt so the button stays put', () => {
    // 186pt left for four rows
    expect(
      fitSwapAmountKeypad({
        ...IPAD_LANDSCAPE,
        actionBottom: 478,
        windowOffsetY: 0,
        minRowHeight: 40,
      }),
    ).toEqual({ rowHeight: 46, coversAction: false });
  });

  test('keeps 48pt rows once even 40pt rows would cover the button', () => {
    // TWAP's taller form: its button ends 601pt down the window, so it moves
    // over the keys and shorter rows would gain nothing
    expect(
      fitSwapAmountKeypad({
        ...IPAD_LANDSCAPE,
        actionBottom: 601,
        windowOffsetY: 0,
        minRowHeight: 40,
      }),
    ).toEqual({ rowHeight: 48, coversAction: true });
  });
});
