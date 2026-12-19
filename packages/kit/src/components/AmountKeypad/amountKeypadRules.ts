import { AMOUNT_KEYPAD_ROWS } from '@onekeyhq/components/src/forms/AutoSizeInput/amountEditor';

import { AMOUNT_KEYPAD_KEY_HEIGHT } from './AmountKeypadKey.types';

export * from '@onekeyhq/components/src/forms/AutoSizeInput/amountEditor';

// The tallest key rows (64pt down to 48pt) that still leave the amount area
// minRoom, given the room it would have with 64pt rows. Whole points, so a
// page settles after one layout pass.
export function fitAmountKeypadRowHeight({
  roomAtFullHeight,
  minRoom,
}: {
  roomAtFullHeight: number;
  minRoom: number;
}): number {
  const full = AMOUNT_KEYPAD_KEY_HEIGHT.default;
  const shortfall = minRoom - roomAtFullHeight;
  if (shortfall <= 0) return full;
  return Math.max(
    AMOUNT_KEYPAD_KEY_HEIGHT.compact,
    full - Math.ceil(shortfall / AMOUNT_KEYPAD_ROWS.length),
  );
}
