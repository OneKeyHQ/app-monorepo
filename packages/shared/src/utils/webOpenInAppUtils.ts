import {
  APP_STORE_APP_ID,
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

// Google Play rejects install referrers longer than this once URL-encoded.
const PLAY_REFERRER_MAX_LENGTH = 512;
// Apple campaign tokens (`ct`) allow up to 30 characters.
const APP_STORE_CAMPAIGN_TOKEN_MAX_LENGTH = 30;
const PLAY_REFERRER_CORE_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];

function joinReferrer(utmParams: Record<string, string>) {
  return Object.entries(utmParams)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&');
}

function pickUtmParams(utmParams: Record<string, string>, keys: string[]) {
  return Object.fromEntries(
    Object.entries(utmParams).filter(([key]) => keys.includes(key)),
  );
}

/**
 * The Play install referrer for the visit's utm_* params, trimmed to the core
 * fields (then to utm_source) when the full set is too long for Play.
 */
export function buildPlayInstallReferrer(
  utmParams: Record<string, string>,
): string {
  const candidates = [
    utmParams,
    pickUtmParams(utmParams, PLAY_REFERRER_CORE_KEYS),
    pickUtmParams(utmParams, ['utm_source']),
  ];
  for (const candidate of candidates) {
    const referrer = joinReferrer(candidate);
    if (encodeURIComponent(referrer).length <= PLAY_REFERRER_MAX_LENGTH) {
      return referrer;
    }
  }
  return '';
}

/**
 * Play Store link whose install referrer carries the visit's utm_* params.
 * The App reports them on first launch (reportGooglePlayInstallAttribution).
 */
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
 * App Store campaign token for a utm_source: lowercase [a-z0-9_], at most 30
 * characters. Matches the onekey.so site's channel ids so both land on the
 * same App Store Connect campaigns.
 */
export function getAppStoreCampaignToken(
  utmSource: string | undefined,
): string {
  return (utmSource ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, APP_STORE_CAMPAIGN_TOKEN_MAX_LENGTH);
}

/**
 * App Store Campaign Link for the visit's utm_source, in Apple's documented
 * form (`/app/apple-store/id<APP_ID>?pt&ct&mt=8`). Apple only reports these as
 * aggregate counts in App Store Connect; the App never sees them. Returns
 * undefined without a usable utm_source, so callers keep their plain link.
 */
export function buildAppStoreCampaignLink(
  utmParams: Record<string, string>,
  {
    scheme = 'https',
    providerToken = APP_STORE_PROVIDER_TOKEN,
  }: { scheme?: 'https' | 'itms-apps'; providerToken?: string } = {},
): string | undefined {
  const campaignToken = getAppStoreCampaignToken(utmParams.utm_source);
  if (!providerToken || !campaignToken) {
    return undefined;
  }
  const query = new URLSearchParams({
    pt: providerToken,
    ct: campaignToken,
    mt: '8',
  });
  return `${scheme}://apps.apple.com/app/apple-store/id${APP_STORE_APP_ID}?${query.toString()}`;
}
