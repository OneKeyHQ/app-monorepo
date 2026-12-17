import type {
  IPrizeAddressValue,
  IPrizeAnswers,
  IPrizeClaimConfig,
  IPrizeClaimField,
  IPrizeCountry,
  IPrizePhoneValue,
  IPrizeSubmitAnswerValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

export function normalizePrizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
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

// Countries whose international number keeps the leading 0 (Italy and the
// states inside it, Ivory Coast, Republic of the Congo). Elsewhere a
// leading 0 is the domestic trunk prefix and is dropped after the dial code.
const LEADING_ZERO_KEPT_COUNTRIES = new Set(['IT', 'SM', 'VA', 'CI', 'CG']);

/**
 * The digits that follow the dial code in E.164. Validation, the confirm
 * dialog and the submitted value all use this, so what the user checks is
 * what is sent.
 */
export function phoneNationalDigits(phone: IPrizePhoneValue): string {
  const digits = phone.number.replace(/\D/g, '');
  return LEADING_ZERO_KEPT_COUNTRIES.has(phone.country)
    ? digits
    : digits.replace(/^0/, '');
}

function toE164(phone: IPrizePhoneValue): string {
  return `${phone.dialCode}${phoneNationalDigits(phone)}`;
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

// Keys the shipping field presets use. Their answers read as one parcel
// label; forms with other keys show every answer as a labelled row.
const SHIPPING_LABEL_KEYS = {
  name: 'recipientName',
  phone: 'phone',
  address: 'address',
} as const;

export function splitShippingLabel<T extends { key: string }>(
  items: T[],
): { name?: T; phone?: T; address?: T; rest: T[] } {
  const find = (key: string) => items.find((item) => item.key === key);
  const address = find(SHIPPING_LABEL_KEYS.address);
  if (!address) return { rest: items };
  const name = find(SHIPPING_LABEL_KEYS.name);
  const phone = find(SHIPPING_LABEL_KEYS.phone);
  return {
    name,
    phone,
    address,
    rest: items.filter(
      (item) => item !== address && item !== name && item !== phone,
    ),
  };
}

/** The country matching the app language, else the first one offered. */
export function pickDefaultCountry(
  countries: IPrizeCountry[],
  locale: string,
): IPrizeCountry | undefined {
  const region = locale.split('-')[1]?.toUpperCase();
  const guess = region ?? (locale.startsWith('zh') ? 'CN' : 'US');
  return countries.find((c) => c.code === guess) ?? countries[0];
}

/**
 * After the campaign's form changed, an answer is kept only where it still
 * means the same: the field itself is unchanged (wording, options, rules)
 * and its country is still offered. Anything else starts empty, so a
 * reworded checkbox has to be ticked again.
 */
export function carryOverAnswer(
  previous: IPrizeClaimField | undefined,
  next: IPrizeClaimField,
  value: IPrizeAnswers[string],
  nextConfig: IPrizeClaimConfig,
): IPrizeAnswers[string] | undefined {
  if (value === undefined || !previous) return undefined;
  if (
    stringUtils.stableStringify(previous) !== stringUtils.stableStringify(next)
  ) {
    return undefined;
  }
  if (next.type !== 'phone' && next.type !== 'address') return value;
  const located = value as IPrizePhoneValue | IPrizeAddressValue;
  const country = nextConfig.countries?.find((c) => c.code === located.country);
  if (!country) return undefined;
  return next.type === 'phone'
    ? { ...(value as IPrizePhoneValue), dialCode: country.dialCode }
    : value;
}
