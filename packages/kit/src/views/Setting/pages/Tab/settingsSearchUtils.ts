export const SETTINGS_SEARCH_KEYS = [
  { name: 'title', weight: 3 },
  { name: 'mobileTitle', weight: 3 },
  { name: 'keywords', weight: 1 },
] as const;

// Universal search leaves this item out of its settings results when it pins
// its own support result above them.
export const SETTINGS_CONTACT_US_ITEM_ID = 'contact-us';

export function normalizeSettingsSearchQuery(query: string): string {
  return query.trim();
}
