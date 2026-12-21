import type {
  IPrizeClaimConfig,
  IPrizeClaimField,
  IPrizeCountry,
} from '@onekeyhq/shared/src/referralCode/prizeClaim';

import { carryOverAnswer, pickDefaultCountry } from './utils';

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

describe('carryOverAnswer', () => {
  const config: IPrizeClaimConfig = {
    campaignId: 'c1',
    configVersion: 1,
    title: 'Campaign',
    prize: { prizeId: 'p1', kind: 'physical' },
    fields: [],
    privacyNotice: 'Used only to ship this prize.',
    successTitle: 'Submitted',
    endAt: '2027-01-01T00:00:00.000Z',
    countries: COUNTRIES,
  };
  const field = (patch: Partial<IPrizeClaimField>): IPrizeClaimField => ({
    key: 'k',
    type: 'text',
    label: 'Label',
    required: true,
    ...patch,
  });

  it('keeps an answer when the field and notice are unchanged', () => {
    // A reload always brings fresh objects and a new version.
    const nextConfig = { ...config, configVersion: 2 };
    const name = field({ key: 'recipientName' });
    expect(carryOverAnswer(name, { ...name }, 'Ann', config, nextConfig)).toBe(
      'Ann',
    );
    const agree = field({ type: 'checkbox' });
    expect(carryOverAnswer(agree, { ...agree }, true, config, nextConfig)).toBe(
      true,
    );
  });

  it('drops an answer when its field changed', () => {
    expect(
      carryOverAnswer(
        field({ label: 'Name' }),
        field({ label: 'Full name' }),
        'Ann',
        config,
        config,
      ),
    ).toBeUndefined();
  });

  it('clears a tick when the privacy notice changed', () => {
    const agree = field({ type: 'checkbox' });
    const next = { ...config, privacyNotice: 'Also used for marketing.' };
    expect(carryOverAnswer(agree, agree, true, config, next)).toBeUndefined();
    const name = field({ key: 'recipientName' });
    expect(carryOverAnswer(name, name, 'Ann', config, next)).toBe('Ann');
  });

  it('drops a phone whose country is no longer offered and refreshes its dial code', () => {
    const phone = field({ type: 'phone' });
    const value = { country: 'DE', dialCode: '+49', number: '030 12345678' };
    const withoutDE = {
      ...config,
      countries: COUNTRIES.filter((c) => c.code !== 'DE'),
    };
    expect(
      carryOverAnswer(phone, phone, value, config, withoutDE),
    ).toBeUndefined();
    const renumbered = {
      ...config,
      countries: COUNTRIES.map((c) =>
        c.code === 'DE' ? { ...c, dialCode: '+049' } : c,
      ),
    };
    expect(carryOverAnswer(phone, phone, value, config, renumbered)).toEqual({
      ...value,
      dialCode: '+049',
    });
  });
});
