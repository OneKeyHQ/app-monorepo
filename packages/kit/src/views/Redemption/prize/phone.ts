import {
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js/min';

import type { IPrizePhoneValue } from '@onekeyhq/shared/src/referralCode/prizeClaim';

import type { PhoneNumber } from 'libphonenumber-js/min';

/**
 * Reads the number the way the chosen country dials it at home, so domestic
 * prefixes come off correctly (0 in the UK, 06 in Hungary, 8 in Russia) and
 * stay where they belong to the number (Italy). Validation, the confirm
 * dialog and the submitted E.164 value all go through this.
 */
export function parsePrizePhone(
  phone: IPrizePhoneValue,
): PhoneNumber | undefined {
  const digits = phone.number.replace(/\D/g, '');
  if (!digits) return undefined;
  return isSupportedCountry(phone.country)
    ? parsePhoneNumberFromString(digits, phone.country)
    : parsePhoneNumberFromString(`${phone.dialCode}${digits}`);
}
