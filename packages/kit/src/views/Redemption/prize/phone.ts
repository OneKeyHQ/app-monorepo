import {
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js/min';

import type { IPrizePhoneValue } from '@onekeyhq/shared/src/referralCode/prizeClaim';

import type { PhoneNumber } from 'libphonenumber-js/min';

// A trailing extension: `ext. 9`, `extension 9`, `x9`, `#9`, `;ext=9`, `,9`.
const EXTENSION = /\s*(?:;\s*ext=|ext(?:ension)?\.?|x|#|,)\s*\d+\s*$/i;

/**
 * Digits, keeping a `+` when the number starts with one, so a pasted
 * international number stays one. A trailing extension is dropped rather
 * than merged into the number, and other characters (`tel:`, labels,
 * separators) are ignored; the field then shows the number that is sent.
 */
export function cleanPhoneInput(text: string): string {
  const main = text.replace(EXTENSION, '');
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
