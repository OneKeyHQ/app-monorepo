import {
  buildAppStoreCampaignLink,
  buildPlayInstallReferrer,
  buildPlayStoreLinkWithUtm,
  buildWebOpenInAppDeepLink,
} from './webOpenInAppUtils';

describe('buildWebOpenInAppDeepLink', () => {
  it('carries the page and repeats its utm params on the outer link', () => {
    expect(
      buildWebOpenInAppDeepLink(
        'https://app.onekey.so/earn?foo=1&UTM_Source=X%20Feed&utm_medium=social',
      ),
    ).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2Fearn%3Ffoo%3D1%26UTM_Source%3DX%2520Feed%26utm_medium%3Dsocial&utm_source=X%20Feed&utm_medium=social',
    );
  });

  it('has no utm params when the page has none', () => {
    expect(buildWebOpenInAppDeepLink('https://app.onekey.so/')).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2F',
    );
  });

  it('drops an oversized page query but keeps the attribution', () => {
    const link = buildWebOpenInAppDeepLink(
      `https://app.onekey.so/swap?blob=${'a'.repeat(5000)}&utm_source=big`,
    );
    expect(link).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2Fswap&utm_source=big',
    );
  });

  it('falls back to the landing page UTM after client-side navigation', () => {
    expect(
      buildWebOpenInAppDeepLink('https://app.onekey.so/perps', {
        landingUtmParams: { utm_source: 'x' },
      }),
    ).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2Fperps&utm_source=x',
    );
    expect(
      buildWebOpenInAppDeepLink('https://app.onekey.so/perps?utm_source=tg', {
        landingUtmParams: { utm_source: 'x' },
      }),
    ).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2Fperps%3Futm_source%3Dtg&utm_source=tg',
    );
  });
});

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
