/**
 * @jest-environment jsdom
 */
import {
  WEB_OPEN_IN_APP_BANNER_DISMISS_MS,
  isWebOpenInAppBannerDismissed,
  isWebOpenInAppBannerExcludedPath,
  markWebOpenInAppBannerDismissed,
  shouldShowWebOpenInAppBanner,
  syncSmartAppBannerArgument,
} from './webOpenInAppBannerUtils';

describe('webOpenInAppBannerUtils', () => {
  beforeEach(() => {
    globalThis.localStorage?.clear();
    document.head.innerHTML = '';
  });

  it('shows on Android and non-Safari iOS browsers only', () => {
    const base = {
      isWebMobileAndroid: false,
      isWebMobileIOS: false,
      isIOSSafari: false,
    };
    expect(
      shouldShowWebOpenInAppBanner({ ...base, isWebMobileAndroid: true }),
    ).toBe(true);
    expect(
      shouldShowWebOpenInAppBanner({ ...base, isWebMobileIOS: true }),
    ).toBe(true);
    expect(
      shouldShowWebOpenInAppBanner({
        ...base,
        isWebMobileIOS: true,
        isIOSSafari: true,
      }),
    ).toBe(false);
    expect(shouldShowWebOpenInAppBanner(base)).toBe(false);
  });

  it('stays hidden for the dismiss window after a dismiss', () => {
    const now = 1_000_000_000_000;
    expect(isWebOpenInAppBannerDismissed(now)).toBe(false);
    markWebOpenInAppBannerDismissed(now);
    expect(isWebOpenInAppBannerDismissed(now + 1000)).toBe(true);
    expect(
      isWebOpenInAppBannerDismissed(now + WEB_OPEN_IN_APP_BANNER_DISMISS_MS),
    ).toBe(false);
  });

  it('excludes referral invite pages', () => {
    expect(isWebOpenInAppBannerExcludedPath('/r/ABC123/app')).toBe(true);
    expect(isWebOpenInAppBannerExcludedPath('/market')).toBe(false);
    expect(isWebOpenInAppBannerExcludedPath('/rewards')).toBe(false);
  });

  it('rewrites the Smart App Banner argument but leaves the App Clip card', () => {
    const banner = document.createElement('meta');
    banner.name = 'apple-itunes-app';
    banner.content = 'app-id=1609559473, app-argument=onekey-wallet://old';
    const clip = document.createElement('meta');
    clip.name = 'apple-itunes-app';
    clip.content =
      'app-id=1609559473, app-clip-bundle-id=so.onekey.wallet.Clip, app-clip-display=card';
    document.head.append(banner, clip);

    syncSmartAppBannerArgument('onekey-wallet://web_open?url=x');

    expect(banner.content).toBe(
      'app-id=1609559473, app-argument=onekey-wallet://web_open?url=x',
    );
    expect(clip.content).toContain('app-clip-bundle-id=');
  });
});
