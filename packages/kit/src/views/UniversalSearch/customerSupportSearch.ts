import { normalizeSearchText } from '@onekeyhq/shared/src/locale/normalizeSearchText';

// Matched in every app language, not only where it is the support label.
const CUSTOMER_SUPPORT_SEARCH_KEYWORDS = ['客服'] as const;

/**
 * Whether a search asks for customer support by name: the support entry's
 * label in the app language, or a keyword matched in every language. Only
 * the whole query counts, so a search for a token whose name merely contains
 * the keyword is not answered with support.
 */
export function isCustomerSupportSearchQuery(
  query: string,
  supportTitle: string,
): boolean {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return false;
  }
  return [supportTitle, ...CUSTOMER_SUPPORT_SEARCH_KEYWORDS].some(
    (keyword) => normalizeSearchText(keyword) === normalizedQuery,
  );
}
