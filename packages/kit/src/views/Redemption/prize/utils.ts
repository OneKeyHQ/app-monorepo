export function normalizePrizeCode(code: string): string {
  return code.replace(/[\s-]/g, '').toUpperCase();
}

/** New prize codes carry the `OKG` prefix (OK + type letter G). */
export function isPrizeCode(code: string): boolean {
  return /^OKG[0-9A-Z]{10}$/.test(normalizePrizeCode(code));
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
