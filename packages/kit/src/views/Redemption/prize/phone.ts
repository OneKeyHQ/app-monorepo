import {
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js/min';

import type { IPrizePhoneValue } from '@onekeyhq/shared/src/referralCode/prizeClaim';

import type { PhoneNumber } from 'libphonenumber-js/min';

// A trailing extension after the number: `ext. 9`, `extension 9`, `x9`,
// `;ext=9`, `ext: 9` (punctuation such as `, ext. 9` or `(ext. 9)` around
// it), or `#9` / `,9`. The number must come first, so a label such as
// `Tel/Fax 030…` is not read as one, and `#` or `,` only counts when it does
// not already separate digit groups earlier (`030,1234,5678`).
const WORD_EXTENSION =
  /^([\s\S]*\d)[\s,;/(-]*(?:ext(?:ension)?\.?(?:\s*[=:])?|x)\s*\d+(?:\s*\))?\s*$/i;
// A run of pause commas (`,,123`) counts as one marker.
const SYMBOL_EXTENSION = /^([\s\S]*\d)\s*(#+|,+)\s*\d+\s*$/;

// Any numeric character outside ASCII 0-9 (full-width, other scripts,
// circled or superscript digits) would be dropped by the ASCII-only cleanup
// and change the number.
const NON_ASCII_DIGIT = /(?![0-9])\p{N}/u;

function stripExtension(text: string): string {
  const word = WORD_EXTENSION.exec(text);
  if (word) return word[1];
  const symbol = SYMBOL_EXTENSION.exec(text);
  if (symbol && !symbol[1].includes(symbol[2][0])) return symbol[1];
  return text;
}

/**
 * The number as typed or pasted, reduced to digits: a trailing extension is
 * dropped rather than merged into the number, other text (`tel:`, labels,
 * separators) is ignored, and a `+` in front is kept so a pasted
 * international number stays one. The input keeps the raw text; this runs
 * when the number is read.
 */
export function cleanPhoneInput(text: string): string {
  const main = stripExtension(text);
  const digits = main.replace(/\D/g, '');
  return main[main.search(/[+\d]/)] === '+' ? `+${digits}` : digits;
}

/**
 * Reads the number the way the chosen country dials it at home, so domestic
 * prefixes come off correctly (0 in the UK, 06 in Hungary, 8 in Russia) and
 * stay where they belong to the number (Italy). Validation, the confirm
 * dialog and the submitted E.164 value all go through this.
 *
 * A number that lands in another calling code than the selected one (an
 * extra 00 read as an international prefix, a pasted foreign number) is
 * treated as not parsed, so it is never sent under a different country.
 */
export function parsePrizePhone(
  phone: IPrizePhoneValue,
): PhoneNumber | undefined {
  // Rejected rather than read with digits missing.
  if (NON_ASCII_DIGIT.test(phone.number)) return undefined;
  const input = cleanPhoneInput(phone.number);
  const dialDigits = phone.dialCode.replace(/\D/g, '');
  if (!input.replace('+', '') || !dialDigits) return undefined;
  let parsed: PhoneNumber | undefined;
  if (input.startsWith('+')) {
    parsed = parsePhoneNumberFromString(input);
  } else if (isSupportedCountry(phone.country)) {
    parsed = parsePhoneNumberFromString(input, phone.country);
  } else {
    parsed = parsePhoneNumberFromString(`+${dialDigits}${input}`);
  }
  if (parsed?.countryCallingCode !== dialDigits) return undefined;
  // All zeros has the right length for some plans but is no number.
  if (!/[1-9]/.test(parsed.nationalNumber)) return undefined;
  // E.164 allows at most 15 digits; some plans list longer possible lengths.
  return parsed.number.length <= 16 ? parsed : undefined;
}

// Fixed shape of every +1 number: area code and exchange both start with 2-9,
// and N11 (211, 911…) is reserved for services, never an area code.
const NORTH_AMERICAN_NUMBER = /^[2-9](?!11)\d{2}[2-9]\d{6}$/;

/**
 * Whether the number fits its country's numbering plan, not just its length.
 * For +1 the library also checks a list of assigned area codes, which goes
 * stale in released apps as new ones open; the fixed shape decides there, so
 * a real number is never turned away.
 */
export function isValidPrizePhone(phone: PhoneNumber): boolean {
  return (
    phone.isValid() ||
    (phone.countryCallingCode === '1' &&
      NORTH_AMERICAN_NUMBER.test(phone.nationalNumber))
  );
}
