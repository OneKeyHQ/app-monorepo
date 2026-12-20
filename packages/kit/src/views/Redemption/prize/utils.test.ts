import type { IPrizeCountry } from '@onekeyhq/shared/src/referralCode/prizeClaim';

import { pickDefaultCountry } from './utils';

const COUNTRIES: IPrizeCountry[] = [
  { code: 'US', name: 'United States', dialCode: '+1' },
  { code: 'CN', name: 'China', dialCode: '+86' },
  { code: 'TW', name: 'Taiwan', dialCode: '+886' },
  { code: 'DE', name: 'Germany', dialCode: '+49' },
  { code: 'AT', name: 'Austria', dialCode: '+43' },
  { code: 'BR', name: 'Brazil', dialCode: '+55' },
];

describe('pickDefaultCountry', () => {
  it.each([
    ['the app language region first', 'pt-BR', 'de-AT', 'BR'],
    ['the device region for a region-less app language', 'de', 'de-AT', 'AT'],
    ['a device tag with a script part', 'zh', 'zh-Hant-TW', 'TW'],
    ['the region, not a Unicode extension key', 'de', 'de-u-ca-gregory', 'US'],
    ['China for Chinese without any region', 'zh', 'zh', 'CN'],
    ['US when nothing names a region', 'de', 'de', 'US'],
  ])('uses %s', (_name, locale, systemLocale, code) => {
    expect(pickDefaultCountry(COUNTRIES, locale, systemLocale)?.code).toBe(
      code,
    );
  });

  it('falls back to the first country offered', () => {
    expect(pickDefaultCountry(COUNTRIES.slice(3), 'ja-JP', 'ja-JP')?.code).toBe(
      'DE',
    );
  });
});
