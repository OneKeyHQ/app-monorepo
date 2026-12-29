import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  LOCALE_KEYS,
  loadLocaleMessages,
} from '@onekeyhq/shared/src/locale/localeLoaders';

import { isCustomerSupportSearchQuery } from './customerSupportSearch';

async function loadSupportLabel(locale: (typeof LOCALE_KEYS)[number]) {
  const messages = await loadLocaleMessages(locale);
  return messages[ETranslations.global_contact_us];
}

describe('isCustomerSupportSearchQuery', () => {
  // The label comes from the locale files, so a changed translation or a new
  // app language fails here until the keyword list follows it.
  describe.each(LOCALE_KEYS)('the %s support label', (locale) => {
    it('matches in every app language', async () => {
      const query = await loadSupportLabel(locale);
      expect(query).toBeTruthy();
      for (const appLocale of LOCALE_KEYS) {
        const supportTitle = await loadSupportLabel(appLocale);
        expect({
          appLocale,
          matches: isCustomerSupportSearchQuery(query, supportTitle),
        }).toEqual({ appLocale, matches: true });
      }
    });

    it('matches without the app language naming it', async () => {
      const query = await loadSupportLabel(locale);
      expect(isCustomerSupportSearchQuery(query, 'Unrelated')).toBe(true);
    });

    it('does not match as a part of a longer query', async () => {
      const label = await loadSupportLabel(locale);
      for (const appLocale of LOCALE_KEYS) {
        const supportTitle = await loadSupportLabel(appLocale);
        expect(
          isCustomerSupportSearchQuery(`${label} Doge`, supportTitle),
        ).toBe(false);
        expect(isCustomerSupportSearchQuery(`My${label}`, supportTitle)).toBe(
          false,
        );
      }
    });
  });

  it.each([
    [' 客服 ', 'Support'],
    ['support', '客服'],
    [' SUPPORT ', '客服'],
    ['ho tro', '客服'],
    ['HỖ TRỢ', '客服'],
    ['unterstutzung', '客服'],
    ['поддержка', '客服'],
  ])(
    'ignores case, accents and outer spaces: %p with the label %p',
    (query, supportTitle) => {
      expect(isCustomerSupportSearchQuery(query, supportTitle)).toBe(true);
    },
  );

  it('matches the label it is given even when the list lacks it', () => {
    expect(isCustomerSupportSearchQuery(' help desk ', 'Help Desk')).toBe(true);
    expect(isCustomerSupportSearchQuery('help desk', 'Support')).toBe(false);
  });

  it.each([
    '',
    '  ',
    '客',
    '客服小何',
    '联系客服',
    'sup',
    'supported',
    'SupportDoge',
  ])('does not match %p', (query) => {
    expect(isCustomerSupportSearchQuery(query, 'Support')).toBe(false);
    expect(isCustomerSupportSearchQuery(query, '客服')).toBe(false);
  });
});
