import BigNumber from 'bignumber.js';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { LOCALE_SEPARATORS } from '@onekeyhq/shared/src/utils/numberUtils';

import { AMOUNT_KEYPAD_KEY_HEIGHT } from './AmountKeypadKey.types';

export type IAmountKeypadKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | 'backspace';

export const AMOUNT_KEYPAD_ROWS: readonly (readonly IAmountKeypadKey[])[] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'backspace'],
];

const AMOUNT_KEYPAD_KEYS = new Set<string>(AMOUNT_KEYPAD_ROWS.flat());

export function isAmountKeypadKey(key: string): key is IAmountKeypadKey {
  return AMOUNT_KEYPAD_KEYS.has(key);
}

export type IAmountKeyResult =
  | { status: 'accepted'; value: string }
  // The amount can't take the key: one decimal too many, or a decimal point
  // where only whole numbers are allowed
  | { status: 'rejected' }
  // The key changes nothing: a second decimal point, backspace on nothing
  | { status: 'unchanged' };

// Amounts always use '.' as their decimal point; the keypad only shows the
// app language's separator on its key.
export function applyAmountKey(
  value: string,
  key: IAmountKeypadKey,
  { maxDecimals }: { maxDecimals?: number } = {},
): IAmountKeyResult {
  let next: string;
  if (key === 'backspace') {
    next = value.slice(0, -1);
  } else if (key === '.') {
    if (value.includes('.')) return { status: 'unchanged' };
    if (maxDecimals === 0) return { status: 'rejected' };
    next = value ? `${value}.` : '0.';
  } else {
    // A leading zero gives way to the digit typed after it
    next = value === '0' ? key : `${value}${key}`;
  }
  if (next === value) return { status: 'unchanged' };
  const fraction = next.split('.')[1];
  if (
    maxDecimals !== undefined &&
    fraction !== undefined &&
    fraction.length > maxDecimals
  ) {
    return { status: 'rejected' };
  }
  return { status: 'accepted', value: next };
}

export function getAppDecimalSeparator(): string {
  return LOCALE_SEPARATORS[appLocale.intl.locale]?.decimal ?? '.';
}

// Reads pasted text as one amount in the app's number format, or returns
// undefined. Exactly one number is taken, so "1,5" in English can't become
// 15 and "0.5 SOL (≈ $33)" can't merge into 0.533. Group separators must
// come in threes; extra decimals are dropped (rounded down).
export function parseAmountText(
  text: string,
  {
    maxDecimals,
    decimalSeparator = getAppDecimalSeparator(),
  }: { maxDecimals?: number; decimalSeparator?: string } = {},
): string | undefined {
  const numbers = (text.match(/-?[\d.,]+/g) ?? []).filter((part) =>
    /\d/.test(part),
  );
  if (numbers.length !== 1 || numbers[0].startsWith('-')) return undefined;
  const [numberText] = numbers;
  const groupSeparator = decimalSeparator === ',' ? '.' : ',';
  const readsAsNumber = new RegExp(
    `^(?:\\d{1,3}(?:\\${groupSeparator}\\d{3})+|\\d+)?(?:\\${decimalSeparator}\\d*)?$`,
  ).test(numberText);
  if (!readsAsNumber) return undefined;
  const amount = new BigNumber(
    numberText.split(groupSeparator).join('').replace(decimalSeparator, '.'),
  );
  if (amount.isNaN()) return undefined;
  if (
    maxDecimals !== undefined &&
    (amount.decimalPlaces() ?? 0) > maxDecimals
  ) {
    return amount.toFixed(maxDecimals, BigNumber.ROUND_FLOOR);
  }
  return amount.toFixed();
}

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
