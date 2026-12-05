import { buildWebOpenInAppDeepLink } from './webOpenInAppUtils';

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
