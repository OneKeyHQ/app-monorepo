import {
  ANDROID_PACKAGE_NAME,
  APP_STORE_DOWNLOAD_LINK,
  APP_STORE_DOWNLOAD_WEB_LINK,
  DOWNLOAD_URL,
} from '@onekeyhq/shared/src/config/appConfig';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IWebOpenAttribution } from '@onekeyhq/shared/src/utils/webOpenInAppLinkCore';
import {
  buildAppStoreCampaignLink,
  buildPlayInstallReferrer,
  buildPlayStoreLinkWithUtm,
} from '@onekeyhq/shared/src/utils/webOpenInAppUtils';

const IOS_STORE_WEB_FALLBACK_DELAY_MS = 300;
const IOS_STORE_ELAPSED_THRESHOLD_MS = 1500;

export const DEEP_LINK_DOWNLOAD_HINT_DELAY_MS = 5000;

// Other iOS browsers and in-app web views share Safari's WebKit user agent
// but never show Smart App Banners or App Clip cards.
const IOS_NON_SAFARI_USER_AGENT =
  /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|DuckDuckGo|YaBrowser|MicroMessenger|QQ\/|Weibo|Line\/|FBAN|FBAV|Instagram|Twitter|Telegram|Snapchat/i;

/**
 * Whether the user agent is Safari itself on iPhone/iPad, the only iOS browser
 * that shows the App Clip card from the `apple-itunes-app` meta. In-app web
 * views omit the `Safari/` token; other browsers add their own token. An iPad
 * in desktop mode sends Mac Safari's user agent, so callers must also check
 * for a touch device (see `isIOSSafariBrowser`).
 */
export function isIOSSafariUserAgent(userAgent: string): boolean {
  const isAppleMobile =
    /iPhone|iPad|iPod/.test(userAgent) ||
    // iPadOS requests the desktop site with a Mac user agent by default.
    userAgent.includes('Macintosh');
  return (
    isAppleMobile &&
    /Version\/[\d.]+.*Safari\//.test(userAgent) &&
    !IOS_NON_SAFARI_USER_AGENT.test(userAgent)
  );
}

export function isIOSSafariBrowser(): boolean {
  return (
    !!platformEnv.isWebMobileIOS &&
    isIOSSafariUserAgent(globalThis.navigator?.userAgent ?? '')
  );
}

export function isAppClipBannerMetaContent(
  content: string | null | undefined,
): boolean {
  return !!content && content.includes('app-clip-bundle-id=');
}

/**
 * Safari reads the App Clip card meta only when it parses the original
 * document, which the web head script inserts on /r/ paths. A client-side
 * navigation into a referral page therefore has no card to point at.
 */
export function hasAppClipBannerMeta(): boolean {
  const metas = globalThis.document?.head?.querySelectorAll<HTMLMetaElement>(
    'meta[name="apple-itunes-app"]',
  );
  return Array.from(metas ?? []).some((meta) =>
    isAppClipBannerMetaContent(meta.content),
  );
}

/**
 * `marketReferrer` becomes the Play install referrer when Chrome falls back
 * to the Play Store because the App is not installed.
 */
export function buildAndroidIntentUrl(
  deepLinkUrl: string,
  { marketReferrer }: { marketReferrer?: string } = {},
): string {
  const schemeEnd = deepLinkUrl.indexOf('://');
  if (schemeEnd === -1) {
    return deepLinkUrl;
  }
  const scheme = deepLinkUrl.slice(0, schemeEnd);
  const rest = deepLinkUrl.slice(schemeEnd + 3);
  const referrerExtra = marketReferrer
    ? `S.market_referrer=${encodeURIComponent(marketReferrer)};`
    : '';
  return `intent://${rest}#Intent;scheme=${scheme};package=${ANDROID_PACKAGE_NAME};${referrerExtra}end`;
}

type IStoreAttribution = {
  utmParams?: Record<string, string>;
  attribution?: Required<IWebOpenAttribution>;
};

/**
 * Opens the platform's store. `utmParams` tags the store link with the
 * visit's campaign (Play install referrer / App Store campaign token).
 */
export function redirectToStore({
  utmParams = {},
  attribution,
}: IStoreAttribution = {}) {
  if (platformEnv.isWebMobileIOS) {
    const storeStartTime = Date.now();
    globalThis.location.href =
      buildAppStoreCampaignLink(utmParams, { scheme: 'itms-apps' }) ??
      APP_STORE_DOWNLOAD_LINK;
    globalThis.setTimeout(() => {
      const elapsed = Date.now() - storeStartTime;
      const isVisible = globalThis.document?.visibilityState !== 'hidden';
      if (isVisible && elapsed <= IOS_STORE_ELAPSED_THRESHOLD_MS) {
        globalThis.location.href =
          buildAppStoreCampaignLink(utmParams) ?? APP_STORE_DOWNLOAD_WEB_LINK;
      }
    }, IOS_STORE_WEB_FALLBACK_DELAY_MS);
    return;
  }
  if (platformEnv.isWebMobileAndroid) {
    globalThis.location.href = buildPlayStoreLinkWithUtm(
      utmParams,
      attribution,
    );
    return;
  }
  globalThis.location.href = DOWNLOAD_URL;
}

export function openAppViaDeepLink(
  deepLinkUrl: string,
  { utmParams = {}, attribution }: IStoreAttribution = {},
) {
  if (!deepLinkUrl) return;
  if (platformEnv.isWebMobileAndroid) {
    globalThis.location.href = buildAndroidIntentUrl(deepLinkUrl, {
      marketReferrer: buildPlayInstallReferrer(utmParams, attribution),
    });
    return;
  }
  globalThis.location.href = deepLinkUrl;
}

export function scheduleDeepLinkFallbackHint({
  onFallback,
  delay = DEEP_LINK_DOWNLOAD_HINT_DELAY_MS,
}: {
  onFallback: () => void;
  delay?: number;
}): () => void {
  if (typeof globalThis.document === 'undefined') {
    return () => undefined;
  }

  let isCleanedUp = false;
  let didLeavePage = globalThis.document.visibilityState === 'hidden';
  let didBlur = false;
  let shouldFallbackOnFocus = false;

  const timerId = setTimeout(() => {
    if (didLeavePage || globalThis.document.visibilityState === 'hidden') {
      cleanup();
      return;
    }

    if (
      didBlur &&
      typeof globalThis.document.hasFocus === 'function' &&
      !globalThis.document.hasFocus()
    ) {
      shouldFallbackOnFocus = true;
      return;
    }

    cleanup();
    onFallback();
  }, delay);

  function cleanup() {
    if (isCleanedUp) return;
    isCleanedUp = true;
    clearTimeout(timerId);
    globalThis.document.removeEventListener(
      'visibilitychange',
      handleVisibilityChange,
    );
    globalThis.removeEventListener('pagehide', handlePageHide);
    globalThis.removeEventListener('blur', handleBlur);
    globalThis.removeEventListener('focus', handleFocus);
  }

  function handleVisibilityChange() {
    if (globalThis.document.visibilityState === 'hidden') {
      didLeavePage = true;
      cleanup();
    }
  }

  function handlePageHide() {
    didLeavePage = true;
    cleanup();
  }

  function handleBlur() {
    didBlur = true;
  }

  function handleFocus() {
    if (!shouldFallbackOnFocus) return;
    cleanup();
    if (globalThis.document.visibilityState !== 'hidden') {
      onFallback();
    }
  }

  globalThis.document.addEventListener(
    'visibilitychange',
    handleVisibilityChange,
  );
  globalThis.addEventListener('pagehide', handlePageHide);
  globalThis.addEventListener('blur', handleBlur);
  globalThis.addEventListener('focus', handleFocus);

  return cleanup;
}
