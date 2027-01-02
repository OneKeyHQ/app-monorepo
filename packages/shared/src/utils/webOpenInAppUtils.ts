import {
  APP_STORE_APP_ID,
  APP_STORE_PROVIDER_TOKEN,
  PLAY_STORE_LINK,
} from '../config/appConfig';

import type { IWebOpenAttribution } from './webOpenInAppLinkCore';

export {
  buildWebOpenInAppDeepLink,
  getWebOpenInAppTargetUrl,
  getWebOpenInAppUtmParams,
} from './webOpenInAppLinkCore';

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
 * fields, source, then IDs alone. The handoff IDs always travel together.
 */
export function buildPlayInstallReferrer(
  utmParams: Record<string, string>,
  attribution?: Required<IWebOpenAttribution>,
): string {
  const candidates = [
    utmParams,
    pickUtmParams(utmParams, PLAY_REFERRER_CORE_KEYS),
    pickUtmParams(utmParams, ['utm_source']),
    {},
  ];
  for (const candidate of candidates) {
    const referrer = joinReferrer({ ...candidate, ...attribution });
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
  attribution?: Required<IWebOpenAttribution>,
): string {
  const referrer = buildPlayInstallReferrer(utmParams, attribution);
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
