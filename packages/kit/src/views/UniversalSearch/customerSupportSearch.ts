import { normalizeSearchText } from '@onekeyhq/shared/src/locale/normalizeSearchText';

// The support entry's label (global.contact_us) in every app language. Each
// one is matched whatever language the app is in, so the list has to follow
// the locale files; the test compares the two.
const CUSTOMER_SUPPORT_SEARCH_KEYWORDS = [
  '客服',
  'Support',
  'サポート',
  '지원',
  'সমর্থন',
  'Unterstützung',
  'Soporte',
  'Assistance',
  'सहायता',
  'Dukungan',
  'Supporto',
  'Apoio',
  'Suporte',
  'Поддержка',
  'สนับสนุน',
  'Підтримка',
  'Hỗ trợ',
] as const;

/**
 * Whether a search asks for customer support by name: the support entry's
 * label in any app language. Only the whole query counts, so a search for a
 * token whose name merely contains a label is not answered with support.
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
