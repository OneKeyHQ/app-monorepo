import { APP_STORE_APP_ID } from '@onekeyhq/shared/src/config/appConfig';

import { isAppClipBannerMetaContent } from '../../views/Home/utils/deepLinkLaunchUtils';

const DISMISSED_AT_STORAGE_KEY = 'onekey_web_open_in_app_banner_dismissed_at';
// "Prompt once": a dismissed banner stays hidden in this browser for a while.
export const WEB_OPEN_IN_APP_BANNER_DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

export function isWebOpenInAppBannerDismissed(now = Date.now()): boolean {
  try {
    const dismissedAt = Number(
      globalThis.localStorage?.getItem(DISMISSED_AT_STORAGE_KEY),
    );
    return (
      Number.isFinite(dismissedAt) &&
      dismissedAt > 0 &&
      now - dismissedAt < WEB_OPEN_IN_APP_BANNER_DISMISS_MS
    );
  } catch {
    return false;
  }
}

export function markWebOpenInAppBannerDismissed(now = Date.now()) {
  try {
    globalThis.localStorage?.setItem(DISMISSED_AT_STORAGE_KEY, String(now));
  } catch {
    // Storage may be blocked (private mode); the banner is just hidden for
    // this page view.
  }
}

/**
 * Referral invite pages (/r/...) have their own App Clip card and open-App
 * flow, so the banner stays off them.
 */
export function isWebOpenInAppBannerExcludedPath(pathname: string): boolean {
  return pathname === '/r' || pathname.startsWith('/r/');
}

/**
 * iOS Safari shows the system Smart App Banner, so the page draws its own
 * banner only on Android and on other iOS browsers and in-app web views.
 */
export function shouldShowWebOpenInAppBanner({
  isWebMobileAndroid,
  isWebMobileIOS,
  isIOSSafari,
}: {
  isWebMobileAndroid: boolean;
  isWebMobileIOS: boolean;
  isIOSSafari: boolean;
}): boolean {
  if (isWebMobileAndroid) {
    return true;
  }
  return isWebMobileIOS && !isIOSSafari;
}

/**
 * The web head script sets the Smart App Banner's app-argument for the page
 * the document was loaded on. Client-side navigation changes the page, so the
 * argument is rewritten to keep the App landing on the current one.
 */
export function syncSmartAppBannerArgument(deepLink: string) {
  const metas = globalThis.document?.head?.querySelectorAll<HTMLMetaElement>(
    'meta[name="apple-itunes-app"]',
  );
  Array.from(metas ?? []).forEach((meta) => {
    if (isAppClipBannerMetaContent(meta.content)) {
      return;
    }
    meta.content = `app-id=${APP_STORE_APP_ID}, app-argument=${deepLink}`;
  });
}
