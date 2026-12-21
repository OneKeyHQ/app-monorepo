import type {
  IPrizeAddressValue,
  IPrizeAnswers,
  IPrizeClaimConfig,
  IPrizeClaimField,
  IPrizeCountry,
  IPrizePhoneValue,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

export function normalizePrizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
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

// The region part sits right after the language (and optional script):
// zh-Hans-CN, pt_BR; extension keys such as de-u-ca-gregory are not one.
function regionOf(languageTag: string): string | undefined {
  return languageTag
    .match(/^[a-z]{2,3}(?:[-_][a-z]{4})?[-_]([a-z]{2})(?:[-_]|$)/i)?.[1]
    .toUpperCase();
}

/**
 * The country of the app language when it names one (zh-CN, pt-BR), else
 * the device's region (an app in `de` on a phone set to de-AT gives AT),
 * else the first one offered.
 */
export function pickDefaultCountry(
  countries: IPrizeCountry[],
  locale: string,
  systemLocale = '',
): IPrizeCountry | undefined {
  const guess =
    regionOf(locale) ??
    regionOf(systemLocale) ??
    (locale.startsWith('zh') ? 'CN' : 'US');
  return countries.find((c) => c.code === guess) ?? countries[0];
}

/**
 * After the campaign's form changed, an answer is kept only where it still
 * means the same: the field itself is unchanged (wording, options, rules)
 * and its country is still offered. Anything else starts empty, so a
 * reworded checkbox has to be ticked again. A checkbox is also cleared when
 * the privacy notice changed, since agreeing to it may mean something else.
 */
export function carryOverAnswer(
  previous: IPrizeClaimField | undefined,
  next: IPrizeClaimField,
  value: IPrizeAnswers[string],
  previousConfig: IPrizeClaimConfig,
  nextConfig: IPrizeClaimConfig,
): IPrizeAnswers[string] | undefined {
  if (value === undefined || !previous) return undefined;
  if (
    stringUtils.stableStringify(previous) !== stringUtils.stableStringify(next)
  ) {
    return undefined;
  }
  if (next.type === 'checkbox') {
    return previousConfig.privacyNotice === nextConfig.privacyNotice
      ? value
      : undefined;
  }
  if (next.type !== 'phone' && next.type !== 'address') return value;
  const located = value as IPrizePhoneValue | IPrizeAddressValue;
  const country = nextConfig.countries?.find((c) => c.code === located.country);
  if (!country) return undefined;
  return next.type === 'phone'
    ? { ...(value as IPrizePhoneValue), dialCode: country.dialCode }
    : value;
}
