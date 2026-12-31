// Keep this file free of imports: the web build inlines it (types stripped)
// into index.html.ejs for the Smart App Banner, so the banner's initial
// app-argument and the in-page "open in App" link share one serializer.

export type IWebUtmParams = Record<string, string>;

export type IWebOpenAttribution = {
  click_id: string;
  // Safari may consume the head meta before the Web settings are available.
  web_instance_id?: string;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export function getWebOpenAttribution(
  clickId: unknown,
  webInstanceId?: unknown,
): IWebOpenAttribution | undefined {
  if (typeof clickId !== 'string' || !UUID_PATTERN.test(clickId)) {
    return undefined;
  }
  if (webInstanceId === undefined) {
    return { click_id: clickId };
  }
  if (typeof webInstanceId !== 'string' || !UUID_PATTERN.test(webInstanceId)) {
    return undefined;
  }
  return { click_id: clickId, web_instance_id: webInstanceId };
}

// Must match ONEKEY_APP_DEEP_LINK + EOneKeyDeepLinkPath.web_open.
export const WEB_OPEN_IN_APP_DEEP_LINK = 'onekey-wallet://web_open';
// The App drops deep links longer than this (see processDeepLinkUrl).
export const WEB_OPEN_IN_APP_MAX_LINK_LENGTH = 4096;

const MAX_UTM_VALUE_LENGTH = 128;
const MAX_UTM_KEY_LENGTH = 64;
const MAX_UTM_PARAM_COUNT = 8;
const MAX_EARN_VAULT_LENGTH = 256;
const URL_PROTOCOL_PREFIX_REGEXP = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//u;
const DUMMY_URL_ORIGIN = 'https://onekey.local';
const UTM_KEY_REGEXP = /^utm_[a-z0-9_]+$/u;
const CORE_UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign'];

function isControlCharacter(value: string): boolean {
  const charCode = value.charCodeAt(0);
  return charCode <= 31 || charCode === 127;
}

// Truncates by whole characters so a surrogate pair is never split (a lone
// surrogate makes encodeURIComponent throw).
function truncateCodeUnits(value: string, maxLength: number): string {
  let result = '';
  for (const char of value) {
    if (result.length + char.length > maxLength) {
      break;
    }
    result += char;
  }
  return result;
}

function parseUrlLike(value: string): URL | undefined {
  const trimmedValue = value.trim();
  if (!trimmedValue) {
    return undefined;
  }
  try {
    if (
      URL_PROTOCOL_PREFIX_REGEXP.test(trimmedValue) ||
      trimmedValue.startsWith('/')
    ) {
      return new URL(trimmedValue, DUMMY_URL_ORIGIN);
    }
    return new URL(`https://${trimmedValue}`);
  } catch {
    return undefined;
  }
}

function normalizeUtmKey(key: string): string | undefined {
  const normalizedKey = key.trim().toLowerCase();
  if (
    normalizedKey.length > MAX_UTM_KEY_LENGTH ||
    !UTM_KEY_REGEXP.test(normalizedKey)
  ) {
    return undefined;
  }
  return normalizedKey;
}

export function normalizeUtmValue(
  value: string | string[] | undefined | null,
): string | undefined {
  const rawValue = Array.isArray(value) ? value[0] : value;
  const trimmedValue = rawValue?.trim();
  if (!trimmedValue) {
    return undefined;
  }
  const normalizedValue = truncateCodeUnits(
    Array.from(trimmedValue)
      .filter((char) => !isControlCharacter(char))
      .join(''),
    MAX_UTM_VALUE_LENGTH,
  );
  return normalizedValue || undefined;
}

function collectUtmParams(
  searchParams: URLSearchParams,
  params: IWebUtmParams,
): IWebUtmParams {
  let paramCount = Object.keys(params).length;
  searchParams.forEach((value, key) => {
    const normalizedKey = normalizeUtmKey(key);
    const normalizedValue = normalizeUtmValue(value);
    if (normalizedKey && normalizedValue) {
      if (!Object.prototype.hasOwnProperty.call(params, normalizedKey)) {
        if (paramCount >= MAX_UTM_PARAM_COUNT) {
          return;
        }
        paramCount += 1;
      }
      params[normalizedKey] = normalizedValue;
    }
  });
  return params;
}

/** The utm_* params of a URL, including a hash route's own query. */
export function getUtmParamsFromUrl(
  url: string | undefined | null,
): IWebUtmParams {
  if (!url) {
    return {};
  }
  const parsedUrl = parseUrlLike(url);
  if (!parsedUrl) {
    return {};
  }
  const params = collectUtmParams(parsedUrl.searchParams, {});
  const hash = parsedUrl.hash;
  const hashQueryIndex = hash.indexOf('?');
  if (hashQueryIndex >= 0) {
    // Hash routes can carry campaign params independently from the outer URL.
    collectUtmParams(
      new URLSearchParams(hash.slice(hashQueryIndex + 1)),
      params,
    );
  }
  return params;
}

/**
 * UTM for a visit: the current page's, or the landing page's once
 * client-side navigation has dropped the query.
 */
export function getWebOpenInAppUtmParams(
  pageUrl: string,
  landingUtmParams?: IWebUtmParams,
): IWebUtmParams {
  const pageUtmParams = getUtmParamsFromUrl(pageUrl);
  return Object.keys(pageUtmParams).length > 0
    ? pageUtmParams
    : (landingUtmParams ?? {});
}

function pickUtmParams(utmParams: IWebUtmParams, keys: string[]) {
  const picked: IWebUtmParams = {};
  keys.forEach((key) => {
    if (utmParams[key]) {
      picked[key] = utmParams[key];
    }
  });
  return picked;
}

/**
 * The page rebuilt as one of the App's supported web routes (see
 * parseOneKeyAppLinkTarget) with only the params that route needs. Any other
 * page returns undefined and the App just launches: a page's own query (such
 * as a Prime redemption code) must never travel through the custom scheme.
 */
export function getWebOpenInAppTargetUrl(
  pageUrl: string,
  utmParams: IWebUtmParams = {},
): string | undefined {
  let url: URL;
  try {
    url = new URL(pageUrl);
  } catch {
    return undefined;
  }
  const segments = url.pathname.replace(/^\/+|\/+$/gu, '').split('/');
  const route = segments.length === 1 ? segments[0].toLowerCase() : '';
  const target = new URL(url.origin);
  if (route === 'market' || route === 'perps') {
    target.pathname = `/${route}`;
  } else if (
    route === 'swap' &&
    url.searchParams.get('tab')?.toLowerCase() === 'stock'
  ) {
    target.pathname = '/swap';
    target.searchParams.set('tab', 'stock');
  } else if (
    segments.length === 4 &&
    segments[0].toLowerCase() === 'earn' &&
    segments.every(Boolean)
  ) {
    // Earn detail keeps its casing: the server matches symbol/provider/vault
    // case-sensitively. It reads its own utm_* from this URL.
    target.pathname = `/${segments.join('/')}`;
    const vault = url.searchParams.get('vault');
    if (vault && vault.length <= MAX_EARN_VAULT_LENGTH) {
      target.searchParams.set('vault', vault);
    }
    CORE_UTM_KEYS.forEach((key) => {
      if (utmParams[key]) {
        target.searchParams.set(key, utmParams[key]);
      }
    });
  } else {
    return undefined;
  }
  return target.toString();
}

function buildLink(
  targetUrl: string | undefined,
  utmParams: IWebUtmParams,
  attribution?: IWebOpenAttribution,
): string {
  const query: string[] = [];
  if (targetUrl) {
    query.push(`url=${encodeURIComponent(targetUrl)}`);
  }
  if (attribution) {
    query.push(`click_id=${encodeURIComponent(attribution.click_id)}`);
    if (attribution.web_instance_id) {
      query.push(
        `web_instance_id=${encodeURIComponent(attribution.web_instance_id)}`,
      );
    }
  }
  Object.keys(utmParams).forEach((key) => {
    query.push(`${key}=${encodeURIComponent(utmParams[key])}`);
  });
  return query.length > 0
    ? `${WEB_OPEN_IN_APP_DEEP_LINK}?${query.join('&')}`
    : WEB_OPEN_IN_APP_DEEP_LINK;
}

/**
 * Deep link that web "open in App" entries hand to the installed App, e.g.
 * `onekey-wallet://web_open?url=<supported page>&utm_source=x`.
 *
 * The utm_* params sit on the outer link because the App reports UTM from
 * the link it receives before routing it, so App builds that predate the
 * `web_open` route still attribute the visit. When the link is too long, UTM
 * is trimmed to the core fields, then to utm_source, then dropped; the target
 * page is always kept.
 */
export function buildWebOpenInAppDeepLink(
  pageUrl: string,
  {
    landingUtmParams,
    attribution,
  }: {
    attribution?: IWebOpenAttribution;
    /** UTM of the landing page; see getWebOpenInAppUtmParams. */
    landingUtmParams?: IWebUtmParams;
  } = {},
): string {
  const utmParams = getWebOpenInAppUtmParams(pageUrl, landingUtmParams);
  const candidates = [
    utmParams,
    pickUtmParams(utmParams, CORE_UTM_KEYS),
    pickUtmParams(utmParams, ['utm_source']),
    {},
  ];
  for (const candidate of candidates) {
    const link = buildLink(
      getWebOpenInAppTargetUrl(pageUrl, candidate),
      candidate,
      attribution,
    );
    if (link.length <= WEB_OPEN_IN_APP_MAX_LINK_LENGTH) {
      return link;
    }
  }
  return WEB_OPEN_IN_APP_DEEP_LINK;
}
