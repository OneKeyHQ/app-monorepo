import { createContext } from 'react';

import { Easing } from 'react-native-reanimated';

import { CONFIRM_WIDE_BUTTON } from '../ConfirmSheet/ConfirmModalSize';

// The card a finding turns the footer into: it floats over the page's foot, 8 in from the sides, and grows out of the
// checking button. Its content keeps the footer's own padding (20), so the card's surface reaches 12 past it all round.

// The page's footer: its button lies across it on a small screen, and at its right in the modal.
const FOOTER_PAD = 20;
const FOOTER_WIDE_PAD_TOP = 16;
const NARROW_BUTTON_H = 56;

export const SIGN_GUARD_CARD_PAD = 12;
// In the modal, the modal's own 24 less the 8 around the card; on a small screen, the corners of the button it grows out
// of, which lies along its foot.
export const SIGN_GUARD_CARD_RADIUS = { wide: 16, narrow: 28 } as const;

// The button the card grows out of.
export const SIGN_GUARD_CARD_FROM = {
  wide: { h: CONFIRM_WIDE_BUTTON.h, w: CONFIRM_WIDE_BUTTON.minWidth },
  narrow: { h: NARROW_BUTTON_H },
} as const;

// From the footer's top edge to the card's.
export function getSignGuardCardTop(isWide: boolean) {
  return (isWide ? FOOTER_WIDE_PAD_TOP : FOOTER_PAD) - SIGN_GUARD_CARD_PAD;
}

// The footer as it is without a card: how far it reaches above its content, and how tall it is.
export function getSignGuardPlainFooter(isWide: boolean) {
  const padTop = isWide ? FOOTER_WIDE_PAD_TOP : FOOTER_PAD;
  return {
    pad: FOOTER_PAD,
    padTop,
    height:
      padTop + (isWide ? CONFIRM_WIDE_BUTTON.h : NARROW_BUTTON_H) + FOOTER_PAD,
  };
}

// One curve and one length for everything that moves: it starts slowly, so the eye catches it at the button, then runs
// and settles. The words wait until the card has reached them, so its edge never cuts through them.
const CURVE = [0.4, 0.1, 0.1, 1] as const;
export const SIGN_GUARD_GROW = {
  ms: 280,
  curve: CURVE,
  easing: Easing.bezier(...CURVE),
  // The button's grey thins out into the card's own surface.
  skinMs: 210,
  // The footer's own background goes, behind the card.
  bandMs: 175,
  partDelayMs: 175,
  partMs: 140,
  partShift: 6,
  reducedMs: 160,
  // Everything is in place by then.
  doneMs: 400,
} as const;

// Whether the footer's button stands still at full strength. A slot fading in is a layer of its own, and on the web a
// blur set up under such a layer goes on reading what was under it then, long after the layer is gone: the card's glass
// blurs only once its slot has come all the way in, so it reads the page (OK-69390). Settled outside a slot.
export const SignGuardFooterSettledContext = createContext(true);
