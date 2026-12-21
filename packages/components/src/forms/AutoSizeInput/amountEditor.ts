import BigNumber from 'bignumber.js';

import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { LOCALE_SEPARATORS } from '@onekeyhq/shared/src/utils/numberUtils';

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

export type IAmountKeypadAction = IAmountKeypadKey | 'clear';

export const AMOUNT_KEYPAD_ROWS: readonly (readonly IAmountKeypadKey[])[] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'backspace'],
];

// For the input that the in-app keys type into. The caret stays and paste still
// works; the system keyboard doesn't come up, nor iPadOS's shortcut bar, which
// it reports as a keyboard the keys would have to clear.
export const AMOUNT_KEYPAD_INPUT_PROPS = {
  showSoftInputOnFocus: false,
  disableKeyboardShortcuts: true,
} as const;

const AMOUNT_KEYPAD_KEYS = new Set<string>(AMOUNT_KEYPAD_ROWS.flat());

export function isAmountKeypadKey(key: string): key is IAmountKeypadKey {
  return AMOUNT_KEYPAD_KEYS.has(key);
}

export type IAmountSelection = { start: number; end: number };

export type IAmountKeyResult =
  | { status: 'accepted'; value: string }
  // The amount can't take the key: one decimal too many, or a decimal point
  // where only whole numbers are allowed
  | { status: 'rejected' }
  // A replacement can move the caret without changing the amount.
  | { status: 'unchanged'; caret?: number };

// An amount with more decimals than the keypad takes was set for the sender,
// not typed (a switch to fiat, or Max in fiat, keeps every digit): a key
// other than backspace starts a new amount instead of being refused
export function keyStartsNewAmount(
  value: string,
  maxDecimals: number | undefined,
): boolean {
  const fraction = value.split('.')[1];
  return (
    maxDecimals !== undefined &&
    fraction !== undefined &&
    fraction.length > maxDecimals
  );
}

// System text events carry the whole value. A full-precision Max can exceed
// the typing limit, but users must still be able to delete a digit or range.
export function exceedsEditPrecision(
  previous: string,
  next: string,
  maxDecimals: number | undefined,
): boolean {
  if (!keyStartsNewAmount(next, maxDecimals)) return false;
  if (
    next.length >= previous.length ||
    !keyStartsNewAmount(previous, maxDecimals)
  )
    return true;
  let start = 0;
  while (start < next.length && previous[start] === next[start]) start += 1;
  return !previous.endsWith(next.slice(start));
}

// Amounts always use '.' as their decimal point; the keypad only shows the
// app language's separator on its key.
export function applyAmountKey(
  value: string,
  key: IAmountKeypadAction,
  {
    maxDecimals,
    selection,
  }: { maxDecimals?: number; selection?: IAmountSelection } = {},
): IAmountKeyResult {
  if (key === 'clear') {
    return value ? { status: 'accepted', value: '' } : { status: 'unchanged' };
  }
  // A full-precision Max can exceed the keypad limit. Replacing selected
  // text with itself must preserve that value before a new key starts over.
  if (selection && key !== 'backspace' && selection.start !== selection.end) {
    const replacement = key === '.' && selection.start === 0 ? '0.' : key;
    if (value.slice(selection.start, selection.end) === replacement) {
      return { status: 'unchanged', caret: selection.end };
    }
  }
  const base =
    key !== 'backspace' && keyStartsNewAmount(value, maxDecimals) ? '' : value;
  const start = Math.min(selection?.start ?? base.length, base.length);
  const end = Math.min(selection?.end ?? base.length, base.length);
  const before = base.slice(0, start);
  const after = base.slice(end);
  let next: string;
  if (key === 'backspace') {
    if (start === end && !start) return { status: 'unchanged' };
    next = (start === end ? before.slice(0, -1) : before) + after;
  } else if (key === '.') {
    if (before.includes('.') || after.includes('.'))
      return { status: 'unchanged' };
    if (maxDecimals === 0) return { status: 'rejected' };
    next = `${before || '0'}.${after}`;
  } else {
    next = (before === '0' ? key : before + key) + after;
  }
  if (after) {
    // Deleting the point or the first digit can expose leading zeros.
    next = next.replace(/^0+(?=\d)/, '');
    if (next.startsWith('.')) next = `0${next}`;
  }
  if (next === value) {
    // Removing the leading zero before a decimal can restore it.
    return start === end
      ? { status: 'unchanged' }
      : { status: 'unchanged', caret: end };
  }
  const fraction = next.split('.')[1];
  // Deleting only ever shortens the amount, so an amount set longer than
  // the limit still deletes digit by digit
  if (
    key !== 'backspace' &&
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

// The space-like group separators the app's locales use (and a plain space
// typed for them)
const SPACE_GROUP_SEPARATORS = new Set([' ', '\u00A0', '\u202F']);
// Signs a pasted negative can carry: the hyphen-minus, hyphens and dashes,
// the minus sign, and the small and full-width hyphen-minus
const MINUS_SIGN = /[-\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/;
// Accounting writes a negative in parentheses: (1 234,50 €)
const PARENTHESIZED_NUMBER = /[(\uFF08][^)\uFF09]*\d[^(\uFF08]*[)\uFF09]/;

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The number's digits with its groups and decimal separator taken out, if it
// reads as one number with this group separator
function readGroupedNumber(
  numberText: string,
  {
    decimalSeparator,
    groupSeparator,
    indianGrouping,
  }: {
    decimalSeparator: string;
    groupSeparator: string;
    indianGrouping: boolean;
  },
): string | undefined {
  const text = SPACE_GROUP_SEPARATORS.has(groupSeparator)
    ? numberText.replace(/[ \u00A0\u202F]/g, groupSeparator)
    : numberText;
  const group = escapeRegExp(groupSeparator);
  const decimal = escapeRegExp(decimalSeparator);
  const integerParts = [`\\d{1,3}(?:${group}\\d{3})+`, '\\d+'];
  // 1,23,456: threes at the end, then twos
  if (indianGrouping)
    integerParts.push(`\\d{1,2}(?:${group}\\d{2})*${group}\\d{3}`);
  const readsAsNumber = new RegExp(
    `^(?:${integerParts.join('|')})?(?:${decimal}\\d*)?$`,
  ).test(text);
  if (!readsAsNumber) return undefined;
  return text.split(groupSeparator).join('').replace(decimalSeparator, '.');
}

// Reads pasted text as one amount in the app's number format, or returns
// undefined. Exactly one number is taken, so "1,5" in English can't become
// 15 and "0.5 SOL (≈ $33)" can't merge into 0.533. A negative is refused in
// any form rather than read as positive: a minus sign or dash anywhere in
// the text (-₹1,234, $-5, 5-) or the number in parentheses. Groups are the
// app language's own (a space in French, Indian grouping in Hindi) or the
// other of "." and "," from the decimal separator, in threes; extra
// decimals are dropped (rounded down).
export function parseAmountText(
  text: string,
  {
    maxDecimals,
    decimalSeparator,
  }: { maxDecimals?: number; decimalSeparator?: string } = {},
): string | undefined {
  const digits = readAmountDigits(text, { decimalSeparator });
  if (digits === undefined) return undefined;
  const amount = new BigNumber(digits);
  if (amount.isNaN()) return undefined;
  if (
    maxDecimals !== undefined &&
    (amount.decimalPlaces() ?? 0) > maxDecimals
  ) {
    return amount.toFixed(maxDecimals, BigNumber.ROUND_FLOOR);
  }
  return amount.toFixed();
}

function extractAmountFragment(text: string) {
  if (MINUS_SIGN.test(text) || PARENTHESIZED_NUMBER.test(text))
    return undefined;
  // Ignore standalone punctuation in labels (e.g. "Env. 5.125 USDC。").
  // Keep everything between digit-bearing tokens so readGroupedNumber
  // can validate space grouping and reject multiple amounts.
  const tokens = Array.from(text.matchAll(/[\d.,。，]+/g)).filter(([part]) =>
    /\d/.test(part),
  );
  const first = tokens[0];
  const last = tokens.at(-1);
  if (!first || !last) return undefined;
  let numberText = text.slice(first.index, last.index + last[0].length);
  if (
    /^[。，]/.test(numberText) &&
    /\p{L}$/u.test(text.slice(0, first.index))
  ) {
    // "Amount，50" could mean 50 or .50. Only a comma between digits
    // ("金额，1,234") can disambiguate it. A trailing prose comma cannot.
    if (!/\d,\d/.test(numberText)) return undefined;
    numberText = numberText.slice(1);
  }
  // A second mark after the fractional digits is punctuation ("5.25。").
  // A lone trailing mark ("5。") still inserts the decimal key.
  if (/[.,。，]\d/.test(numberText)) {
    numberText = numberText.replace(/(\d)[。，]+$/, '$1');
  }
  return numberText;
}

function readAmountDigits(
  text: string,
  { decimalSeparator, keypad }: { decimalSeparator?: string; keypad?: boolean },
) {
  // An explicit decimal separator brings only its counterpart as the group
  const locale =
    decimalSeparator === undefined
      ? LOCALE_SEPARATORS[appLocale.intl.locale]
      : undefined;
  const decimal = decimalSeparator ?? getAppDecimalSeparator();
  const counterpart = decimal === ',' ? '.' : ',';
  const localeGroup = locale?.grouping ?? counterpart;
  const numberText = extractAmountFragment(text);
  if (!numberText) return undefined;
  // An empty or zero integer part cannot start a thousands group.
  // Preserve the fragment until it is joined to the surrounding digits.
  if (/^0*,\d+$/.test(numberText)) return numberText.replace(',', '.');
  if (/^0+,\d/.test(numberText)) return undefined;
  const normalized = numberText.replace(/[。，]/g, '.');
  const fullWidth = normalized !== numberText;
  const comma = numberText.indexOf(',');
  // A full-width decimal is explicit on both paste paths. In comma locales
  // one comma is ambiguous, but multiple validated groups cannot be decimals.
  if (fullWidth || (keypad && comma < 0 && numberText.includes('.'))) {
    if (decimal === ',' && comma >= 0 && comma === numberText.lastIndexOf(','))
      return undefined;
    const digits = readGroupedNumber(normalized, {
      decimalSeparator: '.',
      groupSeparator: ',',
      indianGrouping: false,
    });
    // Only ordinary dots may also be locale grouping (e.g. 1.234.567).
    if (digits !== undefined || fullWidth) return digits;
  }
  const digits =
    readGroupedNumber(numberText, {
      decimalSeparator: decimal,
      groupSeparator: localeGroup,
      indianGrouping: Boolean(locale?.indianGrouping),
    }) ??
    (localeGroup === counterpart
      ? undefined
      : readGroupedNumber(numberText, {
          decimalSeparator: decimal,
          groupSeparator: counterpart,
          indianGrouping: false,
        }));
  return digits;
}

// These keypads display ungrouped dot decimals in every language.
// A copied 5.125 must never be read as 5125 in a comma-decimal locale.
export function parseKeypadAmount(text: string) {
  // Paste edits a fragment. Keep its leading dot and all zeros until the
  // fragment has been joined to the unselected digits on both sides.
  return readAmountDigits(text, { keypad: true });
}

export type IAmountEditOptions = {
  maxDecimals?: number;
  trimExcessZeros?: boolean;
};

export type IAmountEdit = { key: IAmountKeypadAction } | { paste: string };
type IAmountEditResult =
  | { status: 'accepted'; value: string; caret: number }
  | { status: 'unchanged'; caret?: number }
  | { status: 'rejected' };

// Both adapters calculate an edit from the same text and selection. The caller
// validates the candidate before changing either the amount or the caret.
export function editAmount(
  text: string,
  selection: IAmountSelection | undefined,
  edit: IAmountEdit,
  { maxDecimals, trimExcessZeros }: IAmountEditOptions = {},
): IAmountEditResult {
  if ('key' in edit) {
    const { key } = edit;
    const result = applyAmountKey(text, key, { maxDecimals, selection });
    if (result.status !== 'accepted') return result;
    const resetAmount =
      key !== 'backspace' && keyStartsNewAmount(text, maxDecimals);
    const suffixLength =
      selection && !resetAmount ? text.length - selection.end : 0;
    return {
      ...result,
      caret: Math.max(0, result.value.length - suffixLength),
    };
  }
  const start = selection?.start ?? text.length;
  const end = selection?.end ?? text.length;
  const fragment = parseKeypadAmount(edit.paste);
  if (fragment === undefined) return { status: 'rejected' };
  const suffix = text.slice(end);
  const joined = (text.slice(0, start) + fragment + suffix)
    .replace(/^\./, '0.')
    .replace(/^0+(?=\d)/, '');
  if (!/^\d+(?:\.\d*)?$/.test(joined)) return { status: 'rejected' };
  let next = joined;
  if (maxDecimals !== undefined && keyStartsNewAmount(joined, maxDecimals)) {
    // Only trailing zeros of the complete amount are redundant. Zeros
    // inside a pasted fragment can change the value of the suffix.
    const point = joined.indexOf('.');
    const limit = point + 1 + maxDecimals;
    if (!trimExcessZeros || !/^0+$/.test(joined.slice(limit)))
      return { status: 'rejected' };
    next = joined.slice(0, maxDecimals === 0 ? point : limit);
  }
  const caret = Math.min(
    next.length,
    Math.max(0, joined.length - suffix.length),
  );

  return text === next
    ? { status: 'unchanged', caret }
    : { status: 'accepted', value: next, caret };
}
