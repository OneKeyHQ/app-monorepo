import { AMOUNT_KEYPAD_KEY_HEIGHT } from '@onekeyhq/kit/src/components/AmountKeypad/AmountKeypadKey.types';
import { AMOUNT_KEYPAD_ROWS } from '@onekeyhq/kit/src/components/AmountKeypad/amountKeypadRules';

// Room kept between the page's button and the keypad
const BUTTON_GAP = 8;

// Swap's keypad rows under the page's button. The keypad draws on the
// window, while a button measured in JS inside a native sheet (a Swap opened
// from a token) comes out relative to the sheet, so the sheet's window offset
// is added back first. Rows stay 64pt while the button is clear of them and
// shorten (to 48pt, or 40pt on a tablet) as they would cover it; past that
// the keys cover it at any height.
export function fitSwapAmountKeypad({
  windowHeight,
  actionBottom,
  windowOffsetY,
  slotRoom,
  bottomInset,
  minRowHeight = AMOUNT_KEYPAD_KEY_HEIGHT.compact,
  compressibleRoom = 0,
}: {
  windowHeight: number;
  // The button's bottom from measureInWindow; undefined until measured
  actionBottom: number | undefined;
  windowOffsetY: number;
  // How far the slot over the keys reaches
  slotRoom: number;
  bottomInset: number;
  // Shortest a row may get before the keys cover the button
  minRowHeight?: number;
  // Space the phone form can reclaim once the keys are at minimum height.
  compressibleRoom?: number;
}): { rowHeight: number; coversAction: boolean } {
  // Full height until the button has been measured
  if (actionBottom === undefined) {
    return { rowHeight: AMOUNT_KEYPAD_KEY_HEIGHT.default, coversAction: false };
  }
  const keysRoom =
    windowHeight -
    (actionBottom + windowOffsetY) -
    BUTTON_GAP -
    slotRoom -
    bottomInset;
  const rowsFit = Math.floor(keysRoom / AMOUNT_KEYPAD_ROWS.length);
  // Past the shortest rows the button moves over the keys, which then keep
  // the compact height: shorter ones would gain nothing
  if (rowsFit < minRowHeight) {
    const rowHeight = AMOUNT_KEYPAD_KEY_HEIGHT.compact;
    return {
      rowHeight,
      coversAction:
        keysRoom + compressibleRoom < rowHeight * AMOUNT_KEYPAD_ROWS.length,
    };
  }
  return {
    rowHeight: Math.min(AMOUNT_KEYPAD_KEY_HEIGHT.default, rowsFit),
    coversAction: false,
  };
}

// Whether the keypad, at the height it's drawn with, lies over the page's
// button. The height is settled as the keypad comes up, so a row that joins
// the page later can push the button under the keys.
export function isSwapActionUnderKeypad({
  windowHeight,
  actionBottom,
  windowOffsetY,
  rowHeight,
  slotRoom,
  bottomInset,
  compressibleRoom = 0,
}: {
  windowHeight: number;
  actionBottom: number | undefined;
  windowOffsetY: number;
  rowHeight: number;
  slotRoom: number;
  bottomInset: number;
  compressibleRoom?: number;
}): boolean {
  if (actionBottom === undefined) return false;
  const keypadTop =
    windowHeight -
    bottomInset -
    rowHeight * AMOUNT_KEYPAD_ROWS.length -
    slotRoom;
  return actionBottom + windowOffsetY - compressibleRoom > keypadTop;
}
