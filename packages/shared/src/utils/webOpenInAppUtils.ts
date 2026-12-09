import {
  APP_STORE_PROVIDER_TOKEN,
  PLAY_STORE_LINK,
} from '../config/appConfig';
import {
  EOneKeyDeepLinkPath,
  ONEKEY_APP_DEEP_LINK,
} from '../consts/deeplinkConsts';
import { getLoggerUtmParamsFromUrl } from '../logger/utmParams';

// The App drops deep links longer than this (see processDeepLinkUrl).
const MAX_DEEP_LINK_LENGTH = 4096;

function buildLink(pageUrl: string, utmParams: Record<string, string>) {
  const query = [`url=${encodeURIComponent(pageUrl)}`];
  Object.entries(utmParams).forEach(([key, value]) => {
    query.push(`${key}=${encodeURIComponent(value)}`);
  });
  return `${ONEKEY_APP_DEEP_LINK}${EOneKeyDeepLinkPath.web_open}?${query.join('&')}`;
}

/**
 * Deep link that web "open in App" entries hand to the installed App, e.g.
 * `onekey-wallet://web_open?url=<page>&utm_source=x`.
 *
 * The utm_* params are repeated on the outer link because the App reports UTM
 * from the link it receives before routing it, so App builds that predate the
 * `web_open` route still attribute the visit.
 *
 * Keep in sync with the Smart App Banner script in
 * packages/shared/src/web/index.html.ejs, which cannot import this module.
 */
export function buildWebOpenInAppDeepLink(
  pageUrl: string,
  {
    landingUtmParams,
  }: {
    /**
     * UTM of the page the visit landed on. Client-side navigation drops the
     * query, so it stands in when the current page has no utm_* params.
     */
    landingUtmParams?: Record<string, string>;
  } = {},
): string {
  const pageUtmParams = getLoggerUtmParamsFromUrl(pageUrl);
  const utmParams =
    Object.keys(pageUtmParams).length > 0
      ? pageUtmParams
      : (landingUtmParams ?? {});
  const link = buildLink(pageUrl, utmParams);
  if (link.length <= MAX_DEEP_LINK_LENGTH) {
    return link;
  }
  // Keep the attribution and drop the page's own (oversized) query.
  try {
    const { origin, pathname } = new URL(pageUrl);
    const shortLink = buildLink(`${origin}${pathname}`, utmParams);
    if (shortLink.length <= MAX_DEEP_LINK_LENGTH) {
      return shortLink;
    }
  } catch {
    // Fall through to the bare link.
  }
  return `${ONEKEY_APP_DEEP_LINK}${EOneKeyDeepLinkPath.web_open}`;
}

// App Store Connect caps campaign tokens (`ct`) at 40 characters.
const APP_STORE_CAMPAIGN_TOKEN_MAX_LENGTH = 40;

/**
 * Play Store link whose install referrer carries the visit's utm_* params.
 * The App reports them on first launch (reportGooglePlayInstallAttribution).
 */
export function buildPlayInstallReferrer(
  utmParams: Record<string, string>,
): string {
  return Object.entries(utmParams)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
}

export function buildPlayStoreLinkWithUtm(
  utmParams: Record<string, string>,
): string {
  const referrer = buildPlayInstallReferrer(utmParams);
  if (!referrer) {
    return PLAY_STORE_LINK;
  }
  return `${PLAY_STORE_LINK}&referrer=${encodeURIComponent(referrer)}`;
}

/**
 * App Store link tagged as an App Store Connect campaign, named after the
 * visit's utm_source (and utm_campaign). Apple only reports these as
 * aggregate counts in App Analytics; the App never sees them.
 */
export function buildAppStoreLinkWithUtm(
  storeLink: string,
  utmParams: Record<string, string>,
  providerToken: string = APP_STORE_PROVIDER_TOKEN,
): string {
  const campaignToken = [utmParams.utm_source, utmParams.utm_campaign]
    .filter(Boolean)
    .join('_')
    .slice(0, APP_STORE_CAMPAIGN_TOKEN_MAX_LENGTH);
  if (!providerToken || !utmParams.utm_source || !campaignToken) {
    return storeLink;
  }
  const separator = storeLink.includes('?') ? '&' : '?';
  return `${storeLink}${separator}pt=${encodeURIComponent(
    providerToken,
  )}&ct=${encodeURIComponent(campaignToken)}&mt=8`;
}
