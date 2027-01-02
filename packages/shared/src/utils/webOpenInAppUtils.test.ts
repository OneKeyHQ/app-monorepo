import {
  buildAppStoreCampaignLink,
  buildPlayInstallReferrer,
  buildPlayStoreLinkWithUtm,
} from './webOpenInAppUtils';

describe('buildPlayStoreLinkWithUtm', () => {
  it('puts the utm params in the install referrer', () => {
    expect(
      buildPlayStoreLinkWithUtm({
        utm_source: 'tg',
        utm_campaign: 'dec perps',
      }),
    ).toBe(
      'https://play.google.com/store/apps/details?id=so.onekey.app.wallet&referrer=utm_source%3Dtg%26utm_campaign%3Ddec%2520perps',
    );
  });

  it('keeps the plain link without utm params', () => {
    expect(buildPlayStoreLinkWithUtm({})).toBe(
      'https://play.google.com/store/apps/details?id=so.onekey.app.wallet',
    );
  });
});

describe('buildPlayInstallReferrer', () => {
  it('preserves the complete ID pair within the Play budget even when source alone is too long', () => {
    const ids = {
      web_instance_id: 'ebd03a38-1888-492b-8027-9e6c4994d74e',
      click_id: '4275114e-e6af-47b2-b379-a6d63d1a3414',
    };
    const referrer = buildPlayInstallReferrer(
      { utm_source: '中'.repeat(128) },
      ids,
    );
    expect(encodeURIComponent(referrer).length).toBeLessThanOrEqual(512);
    expect(Object.fromEntries(new URLSearchParams(referrer))).toEqual(ids);
  });

  it('falls back to the core utm fields when the full set is too long', () => {
    expect(
      buildPlayInstallReferrer({
        utm_source: 'tg',
        utm_campaign: 'dec',
        utm_content: 'c'.repeat(600),
      }),
    ).toBe('utm_source=tg&utm_campaign=dec');
  });
});

describe('buildAppStoreCampaignLink', () => {
  it('builds the same campaign link as the onekey.so site', () => {
    expect(buildAppStoreCampaignLink({ utm_source: 'twitter' })).toBe(
      'https://apps.apple.com/app/apple-store/id1609559473?pt=124062335&ct=twitter&mt=8',
    );
  });

  it('cleans the channel to lowercase [a-z0-9_] within 30 characters', () => {
    expect(
      buildAppStoreCampaignLink(
        { utm_source: `Brand-! ${'a'.repeat(40)}`, utm_campaign: 'dec' },
        { scheme: 'itms-apps' },
      ),
    ).toBe(
      `itms-apps://apps.apple.com/app/apple-store/id1609559473?pt=124062335&ct=brand${'a'.repeat(25)}&mt=8`,
    );
  });

  it('has no campaign link without a usable utm_source or token', () => {
    expect(buildAppStoreCampaignLink({ utm_campaign: 'dec' })).toBeUndefined();
    expect(buildAppStoreCampaignLink({ utm_source: '---' })).toBeUndefined();
    expect(
      buildAppStoreCampaignLink({ utm_source: 'tg' }, { providerToken: '' }),
    ).toBeUndefined();
  });
});
