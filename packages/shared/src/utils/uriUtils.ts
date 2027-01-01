import { toASCII, toUnicode } from 'punycode/';
import isIP from 'validator/lib/isIP';
import isURL from 'validator/lib/isURL';

import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';
import type { IUrlValue } from '@onekeyhq/shared/types/uri';

import { ONEKEY_API_HOST, ONEKEY_TEST_API_HOST } from '../config/appConfig';
import { ONEKEY_APP_DEEP_LINK_NAME } from '../consts/deeplinkConsts';
import {
  PROTOCOLS_SUPPORTED_TO_OPEN,
  VALID_DEEP_LINK,
} from '../consts/urlProtocolConsts';
import platformEnv from '../platformEnv';

import type {
  EOneKeyDeepLinkPath,
  IEOneKeyDeepLinkParams,
} from '../consts/deeplinkConsts';
import type { WalletKitTypes } from '@reown/walletkit';
import type { Verify } from '@walletconnect/types';

const DOMAIN_REGEXP =
  /(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]/;

// Match patterns like: onekey.so/invite/ABC123, www.example.com, etc.
const URL_WITHOUT_PROTOCOL_REGEXP =
  /^(?:www\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z]{2,})+(?:\/[^\s]*)?$/;

const LOCALHOST_URL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);
const URL_SCHEME_REGEXP = /^[a-zA-Z][a-zA-Z0-9+.-]*:/u;
const URL_PROTOCOL_PREFIX_REGEXP = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//u;
const URL_HOSTNAME_DOT_SEPARATOR_REGEXP = /[\u3002\uFF0E\uFF61]/gu;

type ILocalhostUrlOptions = {
  allowLocalhostUrl?: boolean;
};

function parseIpv4Address(ipAddress: string): number[] | null {
  if (!isIP(ipAddress, 4)) {
    return null;
  }

  return ipAddress.split('.').map((part) => Number(part));
}

function ipv4PartsToAddress(parts: number[]) {
  return parts.join('.');
}

function isPublicIpv4Address(ipAddress: string): boolean {
  const parts = parseIpv4Address(ipAddress);
  if (!parts) {
    return false;
  }

  const [first, second, third, fourth] = parts;
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined
  ) {
    return false;
  }

  return !(
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 0 && third === 0) ||
    (first === 192 && second === 0 && third === 2) ||
    (first === 192 && second === 88 && third === 99) ||
    (first === 192 && second === 168) ||
    (first === 198 && (second === 18 || second === 19)) ||
    (first === 198 && second === 51 && third === 100) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
}

function parseIpv6Address(ipAddress: string): number[] | null {
  if (!isIP(ipAddress, 6)) {
    return null;
  }

  const lowerIpAddress = ipAddress.toLowerCase();
  const lastColonIndex = lowerIpAddress.lastIndexOf(':');
  const tail = lowerIpAddress.slice(lastColonIndex + 1);
  let normalizedIpAddress = lowerIpAddress;

  if (tail.includes('.')) {
    const ipv4Parts = parseIpv4Address(tail);
    if (!ipv4Parts || lastColonIndex < 0) {
      return null;
    }
    const [first, second, third, fourth] = ipv4Parts;
    if (
      first === undefined ||
      second === undefined ||
      third === undefined ||
      fourth === undefined
    ) {
      return null;
    }
    const high = (first << 8) + second;
    const low = (third << 8) + fourth;
    normalizedIpAddress = `${lowerIpAddress.slice(
      0,
      lastColonIndex,
    )}:${high.toString(16)}:${low.toString(16)}`;
  }

  const compressedParts = normalizedIpAddress.split('::');
  if (compressedParts.length > 2) {
    return null;
  }

  const headParts = compressedParts[0]
    ? compressedParts[0].split(':').filter(Boolean)
    : [];
  const tailParts = compressedParts[1]
    ? compressedParts[1].split(':').filter(Boolean)
    : [];
  const missingPartsCount = 8 - headParts.length - tailParts.length;
  if (
    missingPartsCount < 0 ||
    (compressedParts.length === 1 && missingPartsCount !== 0)
  ) {
    return null;
  }

  const parts = [
    ...headParts,
    ...Array.from({ length: missingPartsCount }, () => '0'),
    ...tailParts,
  ].map((part) => Number.parseInt(part, 16));

  if (
    parts.length !== 8 ||
    parts.some((part) => Number.isNaN(part) || part < 0 || part > 0xff_ff)
  ) {
    return null;
  }

  return parts;
}

function isPublicIpv6Address(ipAddress: string): boolean {
  const parts = parseIpv6Address(ipAddress);
  if (!parts) {
    return false;
  }

  const [first, second, third, fourth, fifth, sixth, seventh, eighth] = parts;
  const isAllZero = parts.every((part) => part === 0);
  const isLoopback =
    parts.slice(0, 7).every((part) => part === 0) && eighth === 1;

  if (
    isAllZero ||
    isLoopback ||
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined ||
    fifth === undefined ||
    sixth === undefined ||
    seventh === undefined ||
    eighth === undefined
  ) {
    return false;
  }

  if (
    first === 0 &&
    second === 0 &&
    third === 0 &&
    fourth === 0 &&
    fifth === 0
  ) {
    if (sixth === 0xff_ff) {
      return isPublicIpv4Address(
        ipv4PartsToAddress([
          seventh >> 8,
          seventh & 0xff,
          eighth >> 8,
          eighth & 0xff,
        ]),
      );
    }
    return false;
  }

  return !(
    (first & 0xfe_00) === 0xfc_00 ||
    (first & 0xff_c0) === 0xfe_80 ||
    (first & 0xff_00) === 0xff_00 ||
    first === 0x01_00 ||
    (first === 0x00_64 && (second === 0xff_9b || second === 0xff_9b + 1)) ||
    (first === 0x20_01 && second === 0x00_00) ||
    (first === 0x20_01 && second === 0x00_02) ||
    (first === 0x20_01 && second >= 0x00_10 && second <= 0x00_1f) ||
    (first === 0x20_01 && second === 0x0d_b8) ||
    first === 0x20_02
  );
}

function isPublicIpAddress(ipAddress: string): boolean {
  return isPublicIpv4Address(ipAddress) || isPublicIpv6Address(ipAddress);
}

function isPublicIpAddressParsedUrl(parsedUrl: URL | null) {
  const hostname = getNormalizedParsedHostname(parsedUrl);
  const result = Boolean(hostname && isPublicIpAddress(hostname));
  return result;
}

function isLocalhostOrPrivateIpParsedUrl(parsedUrl: URL | null) {
  const hostname = getNormalizedParsedHostname(parsedUrl);
  const result = Boolean(
    hostname &&
    (LOCALHOST_URL_HOSTNAMES.has(hostname) ||
      (isIP(hostname) && !isPublicIpAddress(hostname))),
  );
  return result;
}

function getNormalizedParsedHostname(parsedUrl: URL | null) {
  const result = parsedUrl?.hostname
    .replace(/^\[|\]$/gu, '')
    .replace(URL_HOSTNAME_DOT_SEPARATOR_REGEXP, '.')
    .toLowerCase();
  return result;
}

function normalizeUrlHostnameSeparators(url: string) {
  const protocolMatch = url.match(URL_PROTOCOL_PREFIX_REGEXP);
  const hostStartIndex = protocolMatch ? protocolMatch[0].length : 0;
  const urlPrefix = url.slice(0, hostStartIndex);
  const hostAndPath = url.slice(hostStartIndex);
  const hostEndIndex = hostAndPath.search(/[/?#]/u);
  const hostWithPortAndAuth =
    hostEndIndex >= 0 ? hostAndPath.slice(0, hostEndIndex) : hostAndPath;
  const rest = hostEndIndex >= 0 ? hostAndPath.slice(hostEndIndex) : '';
  const authEndIndex = hostWithPortAndAuth.lastIndexOf('@');
  const authPrefix =
    authEndIndex >= 0 ? hostWithPortAndAuth.slice(0, authEndIndex + 1) : '';
  const hostWithPort =
    authEndIndex >= 0
      ? hostWithPortAndAuth.slice(authEndIndex + 1)
      : hostWithPortAndAuth;

  if (hostWithPort.startsWith('[')) {
    const closingBracketIndex = hostWithPort.indexOf(']');
    if (closingBracketIndex > 0) {
      const hostname = hostWithPort
        .slice(1, closingBracketIndex)
        .replace(URL_HOSTNAME_DOT_SEPARATOR_REGEXP, '.');
      const suffix = hostWithPort.slice(closingBracketIndex + 1);
      return `${urlPrefix}${authPrefix}[${hostname}]${suffix}${rest}`;
    }
  }

  const portStartIndex = hostWithPort.indexOf(':');
  const hostname =
    portStartIndex >= 0 ? hostWithPort.slice(0, portStartIndex) : hostWithPort;
  const suffix = portStartIndex >= 0 ? hostWithPort.slice(portStartIndex) : '';
  return `${urlPrefix}${authPrefix}${hostname.replace(
    URL_HOSTNAME_DOT_SEPARATOR_REGEXP,
    '.',
  )}${suffix}${rest}`;
}

function normalizeLocalhostOrIpUrlSeparators(url: string) {
  const result =
    isLocalhostUrl(url) || isIpAddressUrl(url)
      ? normalizeUrlHostnameSeparators(url)
      : url;
  return result;
}

function getHostnameFromUrlLikeText(text: string): string {
  const normalizedText = text.replace(URL_HOSTNAME_DOT_SEPARATOR_REGEXP, '.');
  const protocolMatch = normalizedText.match(URL_PROTOCOL_PREFIX_REGEXP);
  const hostAndPath = protocolMatch
    ? normalizedText.slice(protocolMatch[0].length)
    : normalizedText;
  const hostWithPortAndAuth = hostAndPath.split(/[/?#]/u)[0] ?? '';
  const hostWithPort = hostWithPortAndAuth.split('@').pop() ?? '';

  if (hostWithPort.startsWith('[')) {
    const closingBracketIndex = hostWithPort.indexOf(']');
    return closingBracketIndex > 0
      ? hostWithPort.slice(1, closingBracketIndex).toLowerCase()
      : '';
  }

  return hostWithPort.split(':')[0].toLowerCase();
}

export function isLocalhostUrl(url: string): boolean {
  const text = url.trim();
  if (!text) return false;

  const hostname = getHostnameFromUrlLikeText(text);
  const result = LOCALHOST_URL_HOSTNAMES.has(hostname);
  return result;
}

export function isIpAddressUrl(url: string): boolean {
  const text = url.trim();
  if (!text) return false;

  const hostname = getHostnameFromUrlLikeText(text);
  const result = Boolean(hostname && isIP(hostname));
  return result;
}

export function isPublicIpAddressUrl(url: string): boolean {
  const text = url.trim();
  if (!text) return false;

  const hostname = getHostnameFromUrlLikeText(text);
  const result = Boolean(hostname && isPublicIpAddress(hostname));
  return result;
}

export function isLocalhostOrPrivateIpUrl(url: string): boolean {
  const text = url.trim();
  if (!text) return false;

  const hostname = getHostnameFromUrlLikeText(text);
  const result = Boolean(
    hostname &&
    (LOCALHOST_URL_HOSTNAMES.has(hostname) ||
      (isIP(hostname) && !isPublicIpAddress(hostname))),
  );
  return result;
}

function normalizeHttpLocalUrl(url: string): string | null {
  const text = url.trim();
  if (!isLocalhostOrPrivateIpUrl(text)) {
    return null;
  }

  const normalizedUrl = ensureHttpPrefix(text);
  const parsedUrl = safeParseURL(normalizedUrl);
  if (
    parsedUrl?.protocol === 'http:' &&
    isLocalhostOrPrivateIpParsedUrl(parsedUrl)
  ) {
    return normalizedUrl;
  }
  return null;
}

export function isUrlWithoutProtocol(text: string): boolean {
  return URL_WITHOUT_PROTOCOL_REGEXP.test(text);
}

export function ensureHttpsPrefix(url: string): string {
  if (!url) return url;
  // Already has protocol
  if (/^https?:\/\//i.test(url)) {
    return url;
  }
  // Looks like a URL without protocol, add https://
  if (isUrlWithoutProtocol(url)) {
    return `https://${url}`;
  }
  return url;
}

export function ensureHttpPrefix(url: string): string {
  if (!url) return url;
  const normalizedUrl = normalizeLocalhostOrIpUrlSeparators(url);
  if (
    (isLocalhostUrl(normalizedUrl) || isIpAddressUrl(normalizedUrl)) &&
    !URL_PROTOCOL_PREFIX_REGEXP.test(normalizedUrl)
  ) {
    const result = `http://${normalizedUrl}`;
    return result;
  }
  if (URL_SCHEME_REGEXP.test(normalizedUrl)) {
    return normalizedUrl;
  }
  const result = `http://${url}`;
  return result;
}

export function buildGoogleSearchUrl(keyword: string): string {
  return `https://www.google.com/search?q=${encodeURIComponent(keyword)}`;
}

function getHostNameFromUrl({ url }: { url: string }): string {
  try {
    const urlInfo = new URL(url);
    const { hostname } = urlInfo;
    return hostname || '';
  } catch (error) {
    console.error(error);
  }
  return '';
}

function getOriginFromUrl({ url }: { url: string }): string {
  if (url === 'null') {
    return url;
  }
  try {
    const urlInfo = new URL(url);
    const { origin } = urlInfo;
    return origin || '';
  } catch (error) {
    console.error(error);
  }
  return '';
}

function safeParseURL(url: string): URL | null {
  try {
    return new URL(url);
  } catch (_e) {
    return null;
  }
}

export function appendUtmSourceToUrl({
  url,
  utmSource,
}: {
  url: string;
  utmSource: string;
}) {
  const parsedUrl = safeParseURL(url);
  if (!parsedUrl) {
    return url;
  }
  parsedUrl.searchParams.set('utm_source', utmSource);
  return parsedUrl.toString();
}

function isProtocolSupportedOpenInApp(dappUrl: string) {
  return PROTOCOLS_SUPPORTED_TO_OPEN.some((protocol) =>
    dappUrl.toLowerCase().startsWith(protocol.toLowerCase()),
  );
}

enum EDAppOpenActionEnum {
  ALLOW = 'allow',
  DENY = 'deny',
}

function parseDappRedirect(
  url: string,
  allowedUrls: string[],
  options?: ILocalhostUrlOptions & { isTopFrame?: boolean },
): { action: EDAppOpenActionEnum } {
  // allow iframe ad
  const isTopFrame = options?.isTopFrame ?? true;
  const protocolMatch = url.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:/);
  const protocol = protocolMatch ? protocolMatch[0].toLowerCase() : '';
  if (isTopFrame === false && protocol === 'data:') {
    return { action: EDAppOpenActionEnum.ALLOW };
  }

  // eslint-disable-next-line no-script-url
  if (protocol === 'javascript:') {
    return { action: EDAppOpenActionEnum.DENY };
  }

  const parsedUrl = safeParseURL(url);
  const isHttpLocalUrl = Boolean(
    parsedUrl &&
    ['http:', 'https:'].includes(parsedUrl.protocol) &&
    isLocalhostOrPrivateIpParsedUrl(parsedUrl),
  );
  if (isHttpLocalUrl && !options?.allowLocalhostUrl) {
    return { action: EDAppOpenActionEnum.DENY };
  }
  if (isHttpLocalUrl && options?.allowLocalhostUrl && parsedUrl) {
    return { action: EDAppOpenActionEnum.ALLOW };
  }
  const isHttpPublicIpUrl =
    parsedUrl?.protocol === 'http:' && isPublicIpAddressParsedUrl(parsedUrl);
  if (isHttpPublicIpUrl) {
    return { action: EDAppOpenActionEnum.ALLOW };
  }
  if (
    !parsedUrl ||
    (!isProtocolSupportedOpenInApp(parsedUrl.toString()) &&
      !allowedUrls.includes(parsedUrl.origin))
  ) {
    return { action: EDAppOpenActionEnum.DENY };
  }
  return { action: EDAppOpenActionEnum.ALLOW };
}

export function checkOneKeyCardGoogleOauthUrl({
  url,
}: {
  url: string;
}): boolean {
  const origin = getOriginFromUrl({ url });
  return [
    'https://card.onekey.so',
    'https://card.onekeytest.com',
    'https://precard-762def0c-eacd-49b3-ad89-0bf807b37f57.onekeycn.com',
    'https://accounts.google.com',
  ].includes(origin);
}

export function needEraseElectronFeatureUrl({ url }: { url: string }): boolean {
  const origin = getOriginFromUrl({ url });
  return ['https://remix.ethereum.org'].includes(origin);
}

export function parseUrl(url: string): IUrlValue | null {
  try {
    let formatUrl = url;
    if (url.includes('&')) {
      const parts = url.split('&');
      if (!parts?.[0].includes('?')) {
        formatUrl = `${parts[0]}?${parts
          .slice(1)
          .join('&')
          .replace(/\?/, '&')}`;
      }
    }
    const urlObject = new URL(formatUrl);
    let { hostname, pathname } = urlObject;
    let { origin } = urlObject;
    // Normalize for non-standard protocols where hostname may be empty.
    // Hermes URL parser returns hostname='' and pathname='//host/path'
    // for custom schemes like onekey-wallet://host/path, whereas V8
    // correctly parses hostname='host' and pathname='/path'.
    if (!hostname && pathname.startsWith('//')) {
      const pathWithoutPrefix = pathname.slice(2);
      const slashIndex = pathWithoutPrefix.indexOf('/');
      if (slashIndex >= 0) {
        hostname = pathWithoutPrefix.slice(0, slashIndex);
        pathname = pathWithoutPrefix.slice(slashIndex);
      } else {
        hostname = pathWithoutPrefix;
        pathname = '/';
      }
    }
    // Normalize origin for non-http schemes. V8 returns the string 'null'
    // for opaque origins, Hermes may return the scheme + authority.
    if (origin && !origin.startsWith('http') && origin !== 'null') {
      origin = 'null';
    }
    return {
      url,
      hostname,
      origin,
      pathname,
      urlSchema: urlObject.protocol.replace(/(:)$/, ''),
      urlPathList: `${hostname}${pathname}`
        .replace(/^\/\//, '')
        .split('/')
        .filter((x) => x?.length > 0),
      urlParamList: Array.from(urlObject.searchParams.entries()).reduce<{
        [key: string]: any;
      }>((paramList, [paramKey, paramValue]) => {
        if (paramKey in paramList) {
          if (!Array.isArray(paramList[paramKey])) {
            paramList[paramKey] = [paramList[paramKey]];
          }
          (paramList[paramKey] as Array<any>).push(paramValue);
        } else {
          paramList[paramKey] = paramValue;
        }
        return paramList;
      }, {}),
    };
  } catch (_e) {
    return null;
  }
}

export const checkIsDomain = (domain: string) => DOMAIN_REGEXP.test(domain);

// oxlint-disable-next-line @cspell/spellchecker
// check the ens format 元宇宙.bnb / diamondgs198.x
// No name service allows white space in a name.
export const addressIsEnsFormat = (address: string) => {
  const parts = address.split('.');
  return parts.length > 1 && parts.every((o) => Boolean(o) && !/\s/.test(o));
};

export function isValidDeepLink(url: string) {
  return VALID_DEEP_LINK.some((protocol) =>
    url.toLowerCase().startsWith(`${protocol.toLowerCase()}//`),
  );
}

// The URL that browser input stands for, or undefined when the input is not a
// URL and can only be searched for.
const resolveUrlInput = (
  url: string,
  options?: ILocalhostUrlOptions,
): string | undefined => {
  if (options?.allowLocalhostUrl) {
    const localUrl = normalizeHttpLocalUrl(url);
    if (localUrl) {
      return localUrl;
    }
  }

  // Extract host/path part from URL if it has a protocol
  let urlWithoutProtocol = url;
  if (url.includes('://')) {
    try {
      const parsedUrl = new URL(url);
      // Normalize pathname: strip root-only "/" so the reconstructed URL
      // doesn't contain a bare slash after host.
      let pathname = parsedUrl.pathname === '/' ? '' : parsedUrl.pathname;
      // Hermes URL parser may append a trailing "/" that V8 does not.
      // Only strip on native to avoid changing semantics on web/desktop
      // where trailing slashes can be meaningful (e.g. directory URLs).
      if (
        platformEnv.isNative &&
        pathname.length > 1 &&
        pathname.endsWith('/')
      ) {
        pathname = pathname.slice(0, -1);
      }
      urlWithoutProtocol =
        parsedUrl.host + pathname + parsedUrl.search + parsedUrl.hash;
    } catch {
      // If URL parsing fails, use the original URL
    }
  }

  const originalParsedUrl = safeParseURL(url);
  const isPublicIpAddressUrlInput = isPublicIpAddressUrl(urlWithoutProtocol);
  if (isPublicIpAddressUrlInput && originalParsedUrl?.protocol !== 'https:') {
    const normalizedPublicIpAddressUrl =
      normalizeUrlHostnameSeparators(urlWithoutProtocol);
    const httpUrl = URL_PROTOCOL_PREFIX_REGEXP.test(
      normalizedPublicIpAddressUrl,
    )
      ? normalizedPublicIpAddressUrl
      : `http://${normalizedPublicIpAddressUrl}`;
    if (isURL(httpUrl, { protocols: ['http'], validate_length: false })) {
      return httpUrl;
    }
  }

  // Try to validate with HTTPS protocol. Skip validator's 2084-char cap:
  // long URLs (e.g. Google searches for long non-ASCII queries) are valid and
  // would otherwise be wrapped into a search for the URL itself.
  const httpsUrl = `https://${urlWithoutProtocol}`;
  if (isURL(httpsUrl, { protocols: ['https'], validate_length: false })) {
    return httpsUrl;
  }

  return undefined;
};

// Whether `validateUrl` turns this input into a web search.
export const isWebSearchInput = (
  url: string,
  options?: ILocalhostUrlOptions,
): boolean => resolveUrlInput(url, options) === undefined;

export const validateUrl = (
  url: string,
  options?: ILocalhostUrlOptions,
): string => resolveUrlInput(url, options) ?? buildGoogleSearchUrl(url);

export const containsPunycode = (url: string) => {
  const validatedUrl = validateUrl(url);
  if (!validatedUrl) return false;
  const { hostname } = new URL(validatedUrl);
  // V8 normalizes IDN to punycode (xn--), Hermes may keep unicode.
  // Compare both directions to detect non-ASCII hostnames on either engine.
  return hostname !== toUnicode(hostname) || hostname !== toASCII(hostname);
};

function buildUrl({
  protocol = '',
  hostname = '',
  path = '',
  query = {},
}: {
  protocol?: string;
  hostname?: string;
  path?: string;
  // URLSearchParams coerces `undefined` to the string "undefined"; filter those out.
  query?: Record<string, string | number | boolean | null | undefined>;
}) {
  // eslint-disable-next-line no-param-reassign
  protocol = protocol.replace(/:+$/, '');
  // eslint-disable-next-line no-param-reassign
  protocol = protocol.replace(/^\/+/, '');
  // eslint-disable-next-line no-param-reassign
  protocol = protocol.replace(/\/+$/, '');

  // eslint-disable-next-line no-param-reassign
  hostname = hostname.replace(/^\/+/, '');
  // eslint-disable-next-line no-param-reassign
  hostname = hostname.replace(/\/+$/, '');

  // eslint-disable-next-line no-param-reassign
  path = path.replace(/^\/+/, '');
  // eslint-disable-next-line no-param-reassign
  path = path.replace(/\/+$/, '');

  let search = '';
  if (query) {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value === undefined || value === null) {
        return;
      }
      params.set(key, String(value));
    });
    search = params.toString();
  }

  if (path && !protocol && !hostname) {
    return `/${path}${search ? `?${search}` : ''}`;
  }
  const url = new URL(
    `${protocol}://${[hostname, path].filter(Boolean).join('/')}`,
  );
  if (search) {
    url.search = search;
  }
  return url.toString();
}

function buildDeepLinkUrl<T extends EOneKeyDeepLinkPath>({
  path,
  query,
}: {
  path: T;
  query?: IEOneKeyDeepLinkParams[T];
}) {
  return buildUrl({
    protocol: ONEKEY_APP_DEEP_LINK_NAME,
    path,
    query,
  });
}

const NameToUrlMapForInvalidDapp: Record<string, string> = {
  'Algorand Governance--Governance platform for Algorand':
    'https://governance.algorand.foundation',
};
function safeGetWalletConnectOrigin(proposal: WalletKitTypes.SessionProposal) {
  try {
    const { origin } = new URL(proposal.params.proposer.metadata.url);
    return origin;
  } catch (_err) {
    try {
      const key = `${proposal.params.proposer.metadata.name}--${proposal.params.proposer.metadata.description}`;
      const nameToUrl = NameToUrlMapForInvalidDapp[key];
      if (nameToUrl) {
        const { origin } = new URL(nameToUrl);
        return origin;
      }
    } catch {
      return null;
    }
    return null;
  }
}

function safeGetWalletConnectVerifiedOrigin({
  verifyContext,
  claimedOrigin,
}: {
  verifyContext?: Verify.Context;
  claimedOrigin?: string | null;
}) {
  const verified = verifyContext?.verified;
  // UNKNOWN may contain metadata.url copied by the SDK, not an attested origin.
  if (verified?.validation !== 'VALID' && verified?.validation !== 'INVALID') {
    return null;
  }
  try {
    const url = new URL(verified.origin);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return null;
    }
    // INVALID with the claimed origin still present does not establish a
    // different source (for example, a failed link-mode validation).
    if (
      verified.validation === 'INVALID' &&
      (!claimedOrigin || url.origin === new URL(claimedOrigin).origin)
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

const OPAQUE_URL_SCHEME_REGEXP =
  /^(?:data|javascript|vbscript|mailto|tel|about|blob):/i;

const SCHEME_LESS_URL_FOR_TELEMETRY_REGEXP =
  /^(?:[^\s/@]+@)?(?:localhost(?::\d+)?|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}(?::\d+)?)(?:[/?#][^\s]*)?$/;

/**
 * Sanitizes a URL for telemetry/logging by stripping userinfo credentials,
 * query strings, and fragments — preserving only host (domain) and subpath.
 */
function sanitizeUrlForTelemetry(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }

  // Redact opaque schemes before scheme-less host matching so inline payloads
  // containing `@` and `/` (e.g. `data:text/plain,foo@example.com/secret`)
  // never get mistaken for `user:pass@host/path`.
  const opaqueSchemeMatch = OPAQUE_URL_SCHEME_REGEXP.exec(trimmed);
  if (opaqueSchemeMatch) {
    return opaqueSchemeMatch[0].toLowerCase();
  }

  if (URL_PROTOCOL_PREFIX_REGEXP.test(trimmed)) {
    const parsed = safeParseURL(trimmed);
    if (parsed) {
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const normalizedPath = parsed.pathname === '/' ? '' : parsed.pathname;
        return `${parsed.host}${normalizedPath}`;
      }
      if (parsed.host) {
        const normalizedPath = parsed.pathname === '/' ? '' : parsed.pathname;
        return `${parsed.protocol}//${parsed.host}${normalizedPath}`;
      }
      return parsed.protocol;
    }
  }

  // Handle scheme-less URLs (including `user:pass@host:port?q` and
  // `localhost:3000?q`) before `new URL()`, which would otherwise treat
  // `user:` or `localhost:` as custom URL schemes.
  if (SCHEME_LESS_URL_FOR_TELEMETRY_REGEXP.test(trimmed)) {
    const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0] ?? '';
    const slashIndex = withoutQueryOrHash.indexOf('/');
    const authority =
      slashIndex >= 0
        ? withoutQueryOrHash.slice(0, slashIndex)
        : withoutQueryOrHash;
    const subpath = slashIndex >= 0 ? withoutQueryOrHash.slice(slashIndex) : '';
    const atIndex = authority.lastIndexOf('@');
    const host = atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
    const normalizedPath = subpath === '/' ? '' : subpath;
    return `${host}${normalizedPath}`;
  }

  const parsedOpaque = safeParseURL(trimmed);
  if (parsedOpaque) {
    return parsedOpaque.protocol;
  }

  const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0] ?? '';
  const slashIndex = withoutQueryOrHash.indexOf('/');
  const authority =
    slashIndex >= 0
      ? withoutQueryOrHash.slice(0, slashIndex)
      : withoutQueryOrHash;
  const subpath = slashIndex >= 0 ? withoutQueryOrHash.slice(slashIndex) : '';
  const atIndex = authority.lastIndexOf('@');
  const host = atIndex >= 0 ? authority.slice(atIndex + 1) : authority;
  const normalizedPath = subpath === '/' ? '' : subpath;
  return `${host}${normalizedPath}`;
}

const ONEKEY_API_SERVICES = new Set<string>(
  Object.values(EServiceEndpointEnum),
);

/**
 * Whether `hostname` is a service of the OneKey API, such as
 * `wallet.onekeycn.com` (see buildServiceEndpoint). The API domains also serve
 * pages, such as the test web app: those are not the API.
 */
function isOneKeyApiHost(hostname: string): boolean {
  return (
    (hostname.endsWith(`.${ONEKEY_API_HOST}`) ||
      hostname.endsWith(`.${ONEKEY_TEST_API_HOST}`)) &&
    ONEKEY_API_SERVICES.has(hostname.split('.')[0])
  );
}

/**
 * The first three parts of a path. On the OneKey API these are the service, its
 * version and a resource, and what a request fills in comes after them.
 */
function getRouteParts(pathname: string): string[] {
  return pathname.split('/').filter(Boolean).slice(0, 3);
}

// What a request log line holds in place of a URL it cannot name.
const REQUEST_LOG_URL_PLACEHOLDER = '<redacted-url>';

// Schemes whose host a line holds.
const REQUEST_LOG_HOST_SCHEMES = new Set(['http:', 'https:', 'ws:', 'wss:']);

// Local resources: the line holds the scheme alone, never what follows it.
const REQUEST_LOG_LOCAL_SCHEMES = new Set([
  'data:',
  'blob:',
  'file:',
  'chrome-extension:',
  'moz-extension:',
]);

/**
 * A URL as the local request log and Sentry breadcrumbs hold it. Users export
 * that log, and a path, a query, a fragment or a login can hold user data.
 * - http(s) and ws(s): scheme, host and port. A URL of the OneKey API also
 *   keeps the first three parts of its path (see getRouteParts). The rule goes
 *   by position only: it never judges a part by how it looks.
 * - A local resource: the scheme alone.
 * - Anything else (no parse, no host, another scheme): a fixed placeholder. A
 *   relative path is one of these, so callers pass the full URL.
 */
function sanitizeUrlForRequestLog(rawUrl: string): string {
  const parsed = safeParseURL(rawUrl);
  if (!parsed) {
    return REQUEST_LOG_URL_PLACEHOLDER;
  }
  const { protocol, host, hostname, pathname } = parsed;
  if (REQUEST_LOG_HOST_SCHEMES.has(protocol)) {
    const route = isOneKeyApiHost(hostname) ? getRouteParts(pathname) : [];
    return [`${protocol}//${host}`, ...route].join('/');
  }
  // `user:password@host` parses with the user name as its scheme, so only a
  // known scheme is logged.
  return REQUEST_LOG_LOCAL_SCHEMES.has(protocol)
    ? protocol
    : REQUEST_LOG_URL_PLACEHOLDER;
}

/**
 * Sanitizes a free-text telemetry field (such as `dappName` / page title) when
 * it matches the original URL or contains a URL (including scheme-less hosts
 * followed immediately by `?`, `#`, `:`, or `/`). Non-URL titles are returned
 * unchanged.
 */
function sanitizeTextForTelemetry(rawText: string, rawUrl?: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return '';
  }
  if (rawUrl && trimmed === rawUrl.trim()) {
    return sanitizeUrlForTelemetry(rawUrl);
  }
  if (
    URL_SCHEME_REGEXP.test(trimmed) ||
    SCHEME_LESS_URL_FOR_TELEMETRY_REGEXP.test(trimmed)
  ) {
    return sanitizeUrlForTelemetry(trimmed);
  }
  return rawText;
}

// A Google results page, as opened for non-URL input or reopened from
// history and bookmarks, where Google can put other parameters before `q`.
function isGoogleSearchResultsUrl(url: string): boolean {
  const parsed = safeParseURL(url);
  return Boolean(
    parsed &&
    (parsed.hostname === 'www.google.com' ||
      parsed.hostname === 'google.com') &&
    parsed.pathname === '/search' &&
    parsed.searchParams.has('q'),
  );
}

/**
 * A web search results URL without its query string and fragment: the typed
 * text is in `q`, and other parameters can repeat it. Any other URL is
 * returned unchanged.
 */
function stripWebSearchQuery(url: string): string {
  const parsed = isGoogleSearchResultsUrl(url) ? safeParseURL(url) : null;
  return parsed ? `${parsed.protocol}//${parsed.host}${parsed.pathname}` : url;
}

/**
 * The telemetry domain and name for opening a website or dApp, taken from the
 * page the browser opens rather than the text it was given. Input that is not
 * a URL opens a web search; its query, and a title that repeats it, never
 * reach telemetry (the text can be a recovery phrase or a private key).
 *
 * `hostnameOnly` is for a typed address: its path can hold a token, and the
 * title of its row repeats it.
 */
function sanitizeWebsiteEntryForTelemetry({
  url,
  title,
  hostnameOnly,
}: {
  url: string;
  title: string;
  hostnameOnly?: boolean;
}): { dappDomain: string; dappName: string } {
  // The browser opens what `validateUrl` returns. A localhost URL is opened
  // (or blocked) as itself, never searched, so it is allowed here.
  const destination = validateUrl(url, { allowLocalhostUrl: true }) || url;
  if (hostnameOnly) {
    const hostname = getHostNameFromUrl({ url: destination });
    return { dappDomain: hostname, dappName: hostname };
  }
  const dappDomain = sanitizeUrlForTelemetry(destination);
  if (isGoogleSearchResultsUrl(destination)) {
    return { dappDomain, dappName: dappDomain };
  }
  return { dappDomain, dappName: sanitizeTextForTelemetry(title, url) };
}

export default {
  getOriginFromUrl,
  getHostNameFromUrl,
  parseDappRedirect,
  isValidDeepLink,
  EDAppOpenActionEnum,
  validateUrl,
  isWebSearchInput,
  containsPunycode,
  buildUrl,
  buildDeepLinkUrl,
  safeGetWalletConnectOrigin,
  safeGetWalletConnectVerifiedOrigin,
  parseUrl,
  isLocalhostUrl,
  isIpAddressUrl,
  isPublicIpAddressUrl,
  isLocalhostOrPrivateIpUrl,
  safeParseURL,
  appendUtmSourceToUrl,
  isUrlWithoutProtocol,
  ensureHttpsPrefix,
  ensureHttpPrefix,
  buildGoogleSearchUrl,
  sanitizeUrlForTelemetry,
  isOneKeyApiHost,
  getRouteParts,
  sanitizeUrlForRequestLog,
  sanitizeTextForTelemetry,
  sanitizeWebsiteEntryForTelemetry,
  stripWebSearchQuery,
};
