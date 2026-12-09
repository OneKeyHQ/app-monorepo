import { INTERNAL_METHOD_PREFIX } from '@onekeyhq/shared/src/background/backgroundDecorators';
import { TRADING_VIEW_LOCALHOST_ORIGIN } from '@onekeyhq/shared/src/config/appConfig';
import {
  EWebEmbedPrivateRequestMethod,
  IOS_WEB_EMBED_ORIGIN,
  WEB_EMBED_ANDROID_LOCAL_ORIGIN,
} from '@onekeyhq/shared/src/consts/webEmbedConsts';
import { KEYLESS_WEB_TAB_WHITE_LIST_ORIGIN } from '@onekeyhq/shared/src/keylessWallet/keylessWebTabUrlPatternsConstants';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { hasWebEmbedChannelMark } from '@onekeyhq/shared/src/utils/webEmbedChannelUtils';

import { EAtomNames } from '../states/jotai/atomNames';

import type {
  IJsBridgeMessagePayload,
  IJsonRpcRequest,
} from '@onekeyfe/cross-inpage-provider-types';

// These values are authoritative in bg and must never accept the generic
// UI-to-bg Jotai synchronization write path.
const BACKGROUND_OWNED_ATOM_NAMES = new Set<EAtomNames>([
  EAtomNames.dustSweepPreferencesAtom,
  EAtomNames.inscriptionProtectionControlPersistAtom,
  EAtomNames.perpsUnifoldActiveRecipientAtom,
]);

export function isBackgroundApiAtomWritable(atomName: EAtomNames) {
  return !BACKGROUND_OWNED_ATOM_NAMES.has(atomName);
}

export const WEB_EMBED_API_WHITE_LIST_ORIGIN = [
  // iOS/Android origin in PRD for web-embed (local storage file).
  //    url like file:///.../index.html
  // - native:   new URL().origin return    "null"
  // - web:      new URL().origin return    "file://"
  'null',
  'file://',

  // Android loads the same local page over a virtual https origin instead.
  ...(platformEnv.isNativeAndroid ? [WEB_EMBED_ANDROID_LOCAL_ORIGIN] : []),
  ...(platformEnv.isNativeIOS ? [IOS_WEB_EMBED_ORIGIN] : []),

  ...(platformEnv.isDev
    ? [
        // iOS simulator DEV localhost for web-embed (localhost)
        'http://localhost:3008',
        'http://localhost:8081',
        'http://127.0.0.1:8081',

        // real iOS Device web-embed origin allowed in DEV (LAN ip)
        'http://192.168.6.37:3008',
        'http://192.168.6.37',
        'http://192.168.31.215:3008',
        'http://192.168.31.204:3008',
        'http://192.168.31.205:3008',
        'http://192.168.31.96:3008',
        'http://192.168.50.36:3008',
        'http://192.168.124.2:3008',
        'http://192.168.0.104:3008',
        'http://10.44.35.136:3008',
      ]
    : []),
].filter(Boolean);

export const PROVIDER_API_PRIVATE_WHITE_LIST_ORIGIN = [
  'https://1key.so',
  'https://onekey.so',
  'https://onekeytest.com',
  ...(platformEnv.isDev ? [TRADING_VIEW_LOCALHOST_ORIGIN] : []),
  ...KEYLESS_WEB_TAB_WHITE_LIST_ORIGIN,
  ...WEB_EMBED_API_WHITE_LIST_ORIGIN,
].filter(Boolean);

export const PROVIDER_API_PRIVATE_WHITE_LIST_METHOD = [
  'wallet_connectToWalletConnect',
  'wallet_getConnectWalletInfo',
  'wallet_sendSiteMetadata',
  'wallet_scanQrcode',
  'wallet_isShowFloatingButton',
  'wallet_saveFloatingIconSettings',
  'wallet_disableFloatingButton',
  'wallet_hideFloatingButtonOnSite',
  'wallet_detectRiskLevel',
  'wallet_lastFocusUrl',
  'wallet_closeCurrentBrowserTab',
  'wallet_addBrowserUrlToRiskWhiteList',
  'wallet_requestClipboardPermission',
  // Answered by the web-embed modal's WebView host; the background has no
  // handler for them. The Prime purchase page sends them unmarked from the
  // opaque origin on iOS.
  ...Object.values(EWebEmbedPrivateRequestMethod),
];

export const PROVIDER_API_PRIVATE_KEYLESS_METHOD = [
  'wallet_keylessGetStatus',
  'wallet_keylessOpenSidePanel',
  'wallet_keylessStartLogin',
  'wallet_keylessConfirmPin',
  'wallet_keylessSelectAccount',
  'wallet_keylessDisconnectSite',
];

// First-party web landings only (app.onekey.so / app.onekeytest.com / 1key.so).
// Do not add these to PROVIDER_API_PRIVATE_WHITE_LIST_METHOD — those methods
// are callable from any origin.
const PROVIDER_API_PRIVATE_FIRST_PARTY_WEB_METHOD = new Set([
  'wallet_openPrimeSubscription',
  'wallet_primeWebCheckoutReturn',
]);

// white list method which can be called from any origin
//      so these method should NOT return sensitive data
export function isProviderApiPrivateAllowedMethod(method?: string) {
  return !!method && PROVIDER_API_PRIVATE_WHITE_LIST_METHOD.includes(method);
}

export function isProviderApiPrivateKeylessMethod(method?: string) {
  return method && PROVIDER_API_PRIVATE_KEYLESS_METHOD.includes(method || '');
}

function isProviderApiPrivateFirstPartyWebMethod(method?: string) {
  return !!method && PROVIDER_API_PRIVATE_FIRST_PARTY_WEB_METHOD.has(method);
}

// Dev servers run on arbitrary ports (e.g. http://localhost:3000), but the
// strict allow-lists only contain "http://localhost" without a port. Loosen
// to a startsWith check in dev so the keyless RPCs are reachable locally.
function isDevLocalhostOrigin(origin?: string): boolean {
  return Boolean(
    platformEnv.isDev &&
    origin &&
    (origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1')),
  );
}

export function isProviderApiPrivateAllowedKeylessOrigin(origin?: string) {
  if (!origin) return false;
  if (KEYLESS_WEB_TAB_WHITE_LIST_ORIGIN.includes(origin)) return true;
  return isDevLocalhostOrigin(origin);
}

// The web-embed page's local-file origin is opaque: any sandboxed, srcdoc or
// data: frame of any page reports the same value, so it only counts as a
// privileged origin on a request the web-embed WebView host has marked.
// Only native hosts the web-embed page and clears page-sent marks; other
// hosts (e.g. extension content-script ports) pass page fields through.
const WEB_EMBED_CHANNEL_ONLY_ORIGINS = new Set([
  'null',
  'file://',
  IOS_WEB_EMBED_ORIGIN,
]);

export function isProviderApiPrivateAllowedOrigin(
  origin?: string,
  payload?: IJsBridgeMessagePayload,
) {
  if (origin && WEB_EMBED_CHANNEL_ONLY_ORIGINS.has(origin)) {
    return (
      Boolean(platformEnv.isNative) &&
      (origin !== IOS_WEB_EMBED_ORIGIN || Boolean(platformEnv.isNativeIOS)) &&
      hasWebEmbedChannelMark(payload)
    );
  }
  return (
    origin &&
    (origin?.endsWith('.onekey.so') ||
      origin?.endsWith('.onekeytest.com') ||
      isDevLocalhostOrigin(origin) ||
      PROVIDER_API_PRIVATE_WHITE_LIST_ORIGIN.includes(origin) ||
      isWebEmbedApiAllowedOrigin(origin))
  );
}

export function isProviderApiPrivateOriginDenied({
  method,
  origin,
  payload,
}: {
  method?: string;
  origin?: string;
  // The request itself, which carries the host's web-embed channel mark.
  payload?: IJsBridgeMessagePayload;
}) {
  if (
    isProviderApiPrivateKeylessMethod(method) ||
    isProviderApiPrivateFirstPartyWebMethod(method)
  ) {
    return !isProviderApiPrivateAllowedKeylessOrigin(origin);
  }
  return (
    !isProviderApiPrivateAllowedOrigin(origin, payload) &&
    !isProviderApiPrivateAllowedMethod(method)
  );
}

// Dev only: the Metro host loopback or Android emulator alias, on any session port.
const DEV_SESSION_WEB_EMBED_HOSTS = new Set([
  '127.0.0.1',
  'localhost',
  '10.0.2.2',
]);

function isDevSessionWebEmbedOrigin(origin: string): boolean {
  if (!platformEnv.isDev) return false;
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === 'http:' &&
      DEV_SESSION_WEB_EMBED_HOSTS.has(parsed.hostname) &&
      parsed.origin === origin
    );
  } catch {
    return false;
  }
}

export function isWebEmbedApiAllowedOrigin(origin?: string) {
  return (
    !!origin &&
    (WEB_EMBED_API_WHITE_LIST_ORIGIN.includes(origin) ||
      isDevSessionWebEmbedOrigin(origin))
  );
}

export function isWebEmbedChannelRequest(payload?: IJsBridgeMessagePayload) {
  return (
    hasWebEmbedChannelMark(payload) &&
    isWebEmbedApiAllowedOrigin(payload?.origin)
  );
}

// WalletConnectRequestProxy attaches the session context and calls
// handleProviderMethods directly. The page bridge only overwrites `origin`
// and `internal`, so these fields on a page request come from the page.
const WALLET_CONNECT_REQUEST_DATA_KEYS = new Set([
  'walletConnectTopic',
  'walletConnectDisplayOrigin',
  'walletConnectVerifyContext',
  'wcChainName',
]);

export function stripWalletConnectContextFromPageRequest(
  payload: IJsBridgeMessagePayload,
): IJsBridgeMessagePayload {
  const { isWalletConnectRequest: _isWalletConnectRequest, ...rest } = payload;
  const { data } = payload;
  const dataEntries =
    data && typeof data === 'object' && !Array.isArray(data)
      ? Object.entries(data)
      : [];
  if (!dataEntries.some(([key]) => WALLET_CONNECT_REQUEST_DATA_KEYS.has(key))) {
    return 'isWalletConnectRequest' in payload ? rest : payload;
  }
  return {
    ...rest,
    data: Object.fromEntries(
      dataEntries.filter(([key]) => !WALLET_CONNECT_REQUEST_DATA_KEYS.has(key)),
    ),
  };
}

export function isExtensionInternalCall(payload: IJsBridgeMessagePayload) {
  const { internal, origin } = payload;
  const request = payload.data as IJsonRpcRequest;

  const extensionUrl = chrome.runtime.getURL('');

  return (
    platformEnv.isExtension &&
    origin &&
    internal &&
    request?.method?.startsWith(INTERNAL_METHOD_PREFIX) &&
    extensionUrl.startsWith(origin)
  );
}
