import vm from 'vm';

import {
  EOneKeyDeepLinkPath,
  ONEKEY_APP_DEEP_LINK,
} from '../consts/deeplinkConsts';

import {
  WEB_OPEN_IN_APP_DEEP_LINK,
  WEB_OPEN_IN_APP_MAX_LINK_LENGTH,
  buildWebOpenInAppDeepLink,
  getUtmParamsFromUrl,
  normalizeUtmValue,
} from './webOpenInAppLinkCore';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { readWebOpenInAppLinkCode } =
  require('../../../../development/webOpenInAppLinkCode') as {
    readWebOpenInAppLinkCode: () => string;
  };

function getWrappedUrl(link: string) {
  return new URLSearchParams(link.split('?')[1] ?? '').get('url');
}

describe('buildWebOpenInAppDeepLink', () => {
  it('matches the deep link constants', () => {
    expect(WEB_OPEN_IN_APP_DEEP_LINK).toBe(
      `${ONEKEY_APP_DEEP_LINK}${EOneKeyDeepLinkPath.web_open}`,
    );
  });

  it.each([
    [
      'https://app.onekey.so/market/?utm_source=tg',
      'https://app.onekey.so/market',
    ],
    ['https://app.onekey.so/Perps', 'https://app.onekey.so/perps'],
    [
      'https://app.onekey.so/swap?tab=STOCK&from=x',
      'https://app.onekey.so/swap?tab=stock',
    ],
  ])('wraps only the supported route of %s', (pageUrl, targetUrl) => {
    expect(getWrappedUrl(buildWebOpenInAppDeepLink(pageUrl))).toBe(targetUrl);
  });

  it('never wraps an unsupported page or its query', () => {
    expect(
      buildWebOpenInAppDeepLink(
        'https://app.onekey.so/prime/redeem?code=SECRET&utm_source=mail#code=SECRET',
      ),
    ).toBe('onekey-wallet://web_open?utm_source=mail');
    expect(buildWebOpenInAppDeepLink('https://app.onekey.so/swap')).toBe(
      WEB_OPEN_IN_APP_DEEP_LINK,
    );
  });

  it('keeps earn casing, vault and campaign', () => {
    expect(
      getWrappedUrl(
        buildWebOpenInAppDeepLink(
          'https://app.onekey.so/earn/evm--1/USDC/Aave?vault=0xAbC&utm_source=x&utm_term=t&foo=1',
        ),
      ),
    ).toBe(
      'https://app.onekey.so/earn/evm--1/USDC/Aave?vault=0xAbC&utm_source=x',
    );
  });

  it('reads campaigns from a hash route query', () => {
    expect(
      buildWebOpenInAppDeepLink('https://app.onekey.so/market#/x?utm_source=h'),
    ).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2Fmarket&utm_source=h',
    );
  });

  it('falls back to the landing page UTM after client-side navigation', () => {
    expect(
      buildWebOpenInAppDeepLink('https://app.onekey.so/perps', {
        landingUtmParams: { utm_source: 'landing' },
      }),
    ).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2Fperps&utm_source=landing',
    );
  });

  it('does not throw on an emoji at the value length limit', () => {
    const pageUrl = `https://app.onekey.so/market?utm_campaign=${'a'.repeat(127)}${encodeURIComponent('🚀')}`;
    expect(() => buildWebOpenInAppDeepLink(pageUrl)).not.toThrow();
    expect(getUtmParamsFromUrl(pageUrl).utm_campaign).toBe('a'.repeat(127));
    expect(normalizeUtmValue(`${'a'.repeat(126)}🚀`)).toBe(
      `${'a'.repeat(126)}🚀`,
    );
  });

  it('only uses supplied IDs on the outer link, even when UTM needs trimming', () => {
    const attribution = {
      web_instance_id: 'ebd03a38-1888-492b-8027-9e6c4994d74e',
      click_id: '4275114e-e6af-47b2-b379-a6d63d1a3414',
    };
    const long = '中'.repeat(128);
    const page = `https://app.onekey.so/market?web_instance_id=spoof&click_id=spoof&utm_source=tg&utm_a=${long}&utm_b=${long}&utm_c=${long}&utm_d=${long}`;
    const link = buildWebOpenInAppDeepLink(page, { attribution });
    expect(link.length).toBeLessThanOrEqual(WEB_OPEN_IN_APP_MAX_LINK_LENGTH);
    expect(Object.fromEntries(new URL(link).searchParams)).toEqual({
      ...attribution,
      url: 'https://app.onekey.so/market',
      utm_source: 'tg',
    });
    expect(buildWebOpenInAppDeepLink(page)).not.toContain('spoof');
    expect(getUtmParamsFromUrl(link)).toEqual({ utm_source: 'tg' });
  });

  it('trims UTM tier by tier and keeps the target page when too long', () => {
    const long = '中'.repeat(128);
    const query = [
      'utm_source=s',
      'utm_medium=m',
      'utm_campaign=c',
      ...['a', 'b', 'c', 'd', 'e'].map(
        (key) => `utm_${key}x=${encodeURIComponent(long)}`,
      ),
    ].join('&');
    const link = buildWebOpenInAppDeepLink(
      `https://app.onekey.so/swap?tab=stock&${query}`,
    );
    expect(link.length).toBeLessThanOrEqual(WEB_OPEN_IN_APP_MAX_LINK_LENGTH);
    expect(link).toBe(
      'onekey-wallet://web_open?url=https%3A%2F%2Fapp.onekey.so%2Fswap%3Ftab%3Dstock&utm_source=s&utm_medium=m&utm_campaign=c',
    );
  });
});

describe('index.html.ejs inline copy', () => {
  it('builds the same links as the app code', () => {
    const context: Record<string, unknown> = { URL, URLSearchParams };
    context.globalThis = context;
    vm.runInNewContext(readWebOpenInAppLinkCode(), context);
    const inline = context.__onekeyWebOpenInAppLink as {
      buildWebOpenInAppDeepLink: typeof buildWebOpenInAppDeepLink;
    };
    [
      'https://app.onekey.so/market?utm_source=tg&utm_campaign=x',
      'https://app.onekey.so/prime/redeem?code=SECRET&utm_source=mail',
      'https://app.onekey.so/earn/evm--1/USDC/Aave?vault=0xAbC&utm_source=x',
      'https://app.onekey.so/market#/x?utm_source=h',
      `https://app.onekey.so/market?utm_campaign=${'a'.repeat(127)}${encodeURIComponent('🚀')}`,
    ].forEach((pageUrl) => {
      expect(inline.buildWebOpenInAppDeepLink(pageUrl)).toBe(
        buildWebOpenInAppDeepLink(pageUrl),
      );
    });
  });
});
