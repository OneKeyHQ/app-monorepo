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

function isContiguousDeletion(previous: string, next: string) {
  if (next.length >= previous.length) return false;
  let start = 0;
  while (start < next.length && previous[start] === next[start]) start += 1;
  return previous.endsWith(next.slice(start));
}

function trimLeadingZeros(text: string) {
  return text.replace(/^0+(?=\d)/, '');
}

// Native system edits only carry the resulting text. Compare the displayed
// strings before stripping grouping marks so a paste like "0,02" cannot
// look like deleting the first digit of "1002".
export function normalizeSystemDeletion(previous: string, text: string) {
  return /^0\d/.test(text) &&
    isContiguousDeletion(formatAmountInput(previous), text)
    ? trimLeadingZeros(text)
    : text;
}

// A full-precision Max can exceed the typing limit, but users must still
// be able to delete a digit or range.
export function exceedsEditPrecision(
  previous: string,
  next: string,
  maxDecimals: number | undefined,
): boolean {
  return (
    keyStartsNewAmount(next, maxDecimals) &&
    !(
      keyStartsNewAmount(previous, maxDecimals) &&
      isContiguousDeletion(previous, next)
    )
  );
}

// The in-app keypad emits logical keys. Only the field and key labels
// use the localized decimal. The model always stores a dot.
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
    next = trimLeadingZeros(next);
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

function amountSeparators() {
  return LOCALE_SEPARATORS[appLocale.intl.locale] ?? LOCALE_SEPARATORS['en-US'];
}

export function getAppDecimalSeparator(): string {
  return amountSeparators().decimal;
}

// Never group editable text. Replacing one code unit keeps the selection
// offsets identical in the rendered field and the canonical amount.
export function formatAmountInput(value: string): string {
  return value.replace('.', getAppDecimalSeparator());
}

// Match Hyperliquid's trade inputs (tested on spot and perpetuals).
// Strip ONLY the active locale's grouping character, including irregular
// groups. In German "5.12" means 512 and "5,12" means 5.12. Never guess
// the source locale from the number of digits, currency or asset precision.
// Reject all other characters, including labels, signs and punctuation.
// This boundary accepts localized input ONCE. Never feed model values back
// through it: parsing a canonical decimal again can multiply a payment.
export function parseKeypadAmount(text: string): string | undefined {
  const { decimal, grouping } = amountSeparators();
  const digits = text.replaceAll(grouping, '');
  if (decimal !== '.' && digits.includes('.')) return undefined;
  const normalized = digits.replace(decimal, '.');
  return /^\d*(?:\.\d*)?$/.test(normalized) ? normalized : undefined;
}

// A number pad is for whole quantities. Check the original input before
// locale parsing can turn an invalid quantity such as "1,5" into "15".
// Empty text is a deletion. Decimal fields retain their locale rules.
export function acceptsAmountText(text: string, keyboardType?: string) {
  return keyboardType !== 'number-pad' || !/\D/.test(text);
}

// A physical keyboard may use a different region from the app. Only
// explicit key events get this mapping. Paste keeps its locale grammar.
export function isTypedDecimal(text: string) {
  return text === '.' || text === ',';
}

export function isAmountDecimalKey(text: string) {
  return text === getAppDecimalSeparator();
}

// Validate leading zeros only on the complete number. "05" is a valid
// fragment inside "1|2", but "0,125" in English must not silently become 125.
function completeAmount(digits: string) {
  if (/^0\d/.test(digits)) return undefined;
  return digits.startsWith('.') ? `0${digits}` : digits;
}

export function parseEditedAmount(text: string): string | undefined {
  const digits = parseKeypadAmount(text);
  return digits === undefined ? undefined : completeAmount(digits);
}

export function parseAmountText(
  text: string,
  { maxDecimals }: { maxDecimals?: number } = {},
): string | undefined {
  const digits = parseEditedAmount(text);
  if (!digits || !/\d/.test(text)) return undefined;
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

export type IAmountEditOptions = {
  maxDecimals?: number;
  trimExcessZeros?: boolean;
  // An explicit numeric paste can replace a preset even when its digits match.
  commitIdenticalPaste?: boolean;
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
  {
    maxDecimals,
    trimExcessZeros,
    commitIdenticalPaste,
  }: IAmountEditOptions = {},
): IAmountEditResult {
  if ('key' in edit || isAmountDecimalKey(edit.paste)) {
    const key = 'key' in edit ? edit.key : '.';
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
  if (!edit.paste || fragment === undefined) return { status: 'rejected' };
  const suffix = text.slice(end);
  const joined = completeAmount(text.slice(0, start) + fragment + suffix);
  if (joined === undefined || !/^\d*(?:\.\d*)?$/.test(joined))
    return { status: 'rejected' };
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

  return text === next && !(commitIdenticalPaste && /\d/.test(fragment))
    ? { status: 'unchanged', caret }
    : { status: 'accepted', value: next, caret };
}
