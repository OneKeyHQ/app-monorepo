import type {
  IPrizeAddressValue,
  IPrizeAnswers,
  IPrizeClaimField,
  IPrizePhoneValue,
  IPrizeSubmitAnswerValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';

export function normalizePrizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/**
 * Codes shaped `OK` + type letter + 10 characters (prize `OKG`, Prime `OKP`,
 * types added later) are typed by the server's code/resolve. Older 8- and
 * 16-character codes keep the BTC-then-rebate flow.
 */
export function isTypedRedemptionCode(code: string): boolean {
  return /^OK[A-Z][0-9A-Z]{10}$/.test(normalizePrizeCode(code));
}

function toSubmitAddress(a: IPrizeAddressValue): IPrizeAddressValue {
  const out: IPrizeAddressValue = {
    country: a.country,
    city: a.city.trim(),
    line1: a.line1.trim(),
  };
  const optional = ['region', 'line2', 'postalCode'] as const;
  optional.forEach((key) => {
    const value = a[key]?.trim();
    if (value) out[key] = value;
  });
  return out;
}

/** E.164: dial code plus the local number without its trunk zeros. */
function toE164(phone: IPrizePhoneValue): string {
  return `${phone.dialCode}${phone.number.replace(/\D/g, '').replace(/^0+/, '')}`;
}

function toSubmitValue(
  field: IPrizeClaimField,
  value: IPrizeAnswers[string],
): IPrizeSubmitAnswerValue | undefined {
  if (value === undefined) return undefined;
  if (field.type === 'checkbox') return value === true;
  if (field.type === 'phone') {
    const phone = value as IPrizePhoneValue;
    return phone.number.trim() ? toE164(phone) : undefined;
  }
  if (field.type === 'address') {
    const address = value as IPrizeAddressValue;
    return address.line1.trim() ? toSubmitAddress(address) : undefined;
  }
  return String(value).trim() || undefined;
}

/** Answers in the shape the submit endpoint takes; empty optionals left out. */
export function toSubmitAnswers(
  fields: IPrizeClaimField[],
  answers: IPrizeAnswers,
): Record<string, IPrizeSubmitAnswerValue> {
  const out: Record<string, IPrizeSubmitAnswerValue> = {};
  fields.forEach((field) => {
    const value = toSubmitValue(field, answers[field.key]);
    if (value !== undefined) out[field.key] = value;
  });
  return out;
}

/** 13 characters become `OKG-XXXXX-XXXXX`; other shapes are shown as given. */
export function formatPrizeCode(code: string): string {
  const c = normalizePrizeCode(code);
  if (c.length !== 13) return code;
  return `${c.slice(0, 3)}-${c.slice(3, 8)}-${c.slice(8)}`;
}

// Countries that write addresses from country down to street. Everywhere else
// the street comes first and city, state and postal code follow.
const LARGE_TO_SMALL_ADDRESS_COUNTRIES = new Set([
  'CN',
  'HK',
  'MO',
  'TW',
  'JP',
  'KR',
]);

export function isLargeToSmallAddress(country: string): boolean {
  return LARGE_TO_SMALL_ADDRESS_COUNTRIES.has(country);
}

// City-states and SARs have no city line of their own.
const CITY_OPTIONAL_COUNTRIES = new Set(['HK', 'MO', 'SG']);

export function isCityOptional(country: string): boolean {
  return CITY_OPTIONAL_COUNTRIES.has(country);
}
