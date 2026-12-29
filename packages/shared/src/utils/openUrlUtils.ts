import {
  canOpenURL as linkingCanOpenURL,
  openSettings as linkingOpenSettings,
  openURL as linkingOpenURL,
} from 'expo-linking';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EModalRoutes,
  EModalWebViewRoutes,
  ERootRoutes,
  ETabRoutes,
} from '@onekeyhq/shared/src/routes';

import appGlobals from '../appGlobals';
import {
  ANDROID_PACKAGE_NAME,
  APP_STORE_APP_ID,
  APP_STORE_DOWNLOAD_LINK,
  APP_STORE_DOWNLOAD_WEB_LINK,
  MAC_APP_STORE_DOWNLOAD_LINK,
  PLAY_STORE_LINK,
} from '../config/appConfig';
import { EAppEventBusNames, appEventBus } from '../eventBus/appEventBus';
import { ETranslations } from '../locale';

import { parseUrl } from './uriUtils';

import type { IPrefType } from '../../types/desktop';
import type { EWebEmbedRoutePath } from '../consts/webEmbedConsts';

// ========== Discovery Browser ==========

export interface IOpenUrlInDiscoveryParams {
  url: string;
  title?: string;
}

/**
 * Pending URL to be opened in Discovery browser
 * This is checked by the Discovery component on mount/focus
 */
let pendingDiscoveryUrl: { url: string; title?: string } | null = null;

/**
 * Get and clear the pending Discovery URL
 * Used internally by Discovery component
 */
export function getPendingDiscoveryUrl(): {
  url: string;
  title?: string;
} | null {
  const pending = pendingDiscoveryUrl;
  pendingDiscoveryUrl = null;
  return pending;
}

/**
 * Set a pending Discovery URL to be opened
 * Used internally by openUrlInDiscovery
 */
export function setPendingDiscoveryUrl(url: string, title?: string): void {
  pendingDiscoveryUrl = { url, title };
}

export function clearPendingDiscoveryUrl(): void {
  pendingDiscoveryUrl = null;
}

const openUrlByWebview = (
  url: string,
  title?: string,
  options?: IOpenUrlInAppOptions,
) => {
  const rootRoutes = (
    appGlobals.$navigationRef.current as
      | {
          getRootState?: () => { routes?: Array<{ name?: string }> };
        }
      | undefined
  )?.getRootState?.()?.routes;
  const topRootRoute = rootRoutes?.[rootRoutes.length - 1]?.name;
  const targetRootRoute =
    topRootRoute === ERootRoutes.iOSFullScreen
      ? ERootRoutes.iOSFullScreen
      : ERootRoutes.Modal;
  appGlobals.$navigationRef.current?.navigate(targetRootRoute, {
    screen: EModalRoutes.WebViewModal,
    params: {
      screen: EModalWebViewRoutes.WebView,
      params: {
        url,
        title,
        enableDappBridge: options?.enableDappBridge,
        redirectExternalNavigation: options?.redirectExternalNavigation,
        hideHeaderRight: options?.hideHeaderRight,
        disableBridge: options?.disableBridge,
      },
    },
  });
};

function openUrlByWebviewPro({
  url,
  title,
  isWebEmbed,
  hashRoutePath,
  hashRouteQueryParams,
}: {
  url: string;
  title: string;
  isWebEmbed?: boolean;
  hashRoutePath?: EWebEmbedRoutePath;
  hashRouteQueryParams?: Record<string, string>;
}) {
  appGlobals.$navigationRef.current?.navigate(ERootRoutes.Modal, {
    screen: EModalRoutes.WebViewModal,
    params: {
      screen: EModalWebViewRoutes.WebView,
      params: {
        url,
        title,
        isWebEmbed,
        hashRoutePath,
        hashRouteQueryParams,
      },
    },
  });
}

const BLOCKED_EXTERNAL_SCHEMES = new Set([
  'javascript',
  'data',
  'vbscript',
  'file',
  'blob',
  'about',
  'chrome',
  'chrome-extension',
  'intent',
]);

export const isBlockedExternalScheme = (url: string): boolean => {
  try {
    return BLOCKED_EXTERNAL_SCHEMES.has(
      new URL(url.trim()).protocol.slice(0, -1),
    );
  } catch {
    return false;
  }
};

const openUrlOutsideNative = (url: string): void => {
  const trimmedUrl = url.trim();
  let protocol: string;
  try {
    protocol = new URL(trimmedUrl).protocol;
  } catch {
    return;
  }
  if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'mailto:') {
    return;
  }
  if (platformEnv.isExtension) {
    void chrome.tabs.create({
      url: trimmedUrl,
    });
  } else {
    window.open(trimmedUrl, '_blank');
  }
};

export interface IOpenUrlInAppOptions {
  hideHeaderRight?: boolean;
  disableBridge?: boolean;
  /**
   * The page is expected to talk to the wallet (connect, sign). Adds the
   * account/network change notifications a dApp session needs; see
   * WebViewWithFeatures.
   */
  enableDappBridge?: boolean;
  /**
   * Hand any cross-origin navigation to the Discovery browser, which runs its
   * URL risk checks, so the modal only ever shows the entry site.
   */
  redirectExternalNavigation?: boolean;
}

export const openUrlInApp = (
  url: string,
  title?: string,
  options?: IOpenUrlInAppOptions,
) => {
  if (platformEnv.isNative || platformEnv.isDesktop) {
    openUrlByWebview(url.trim(), title, options);
  } else {
    openUrlOutsideNative(url.trim());
  }
};

export interface IOpenUrlExternalOptions {
  /**
   * Skip the in-app browser and hand the URL to the OS. Use for OAuth
   * redirects, WebUSB tool pages, store links, and explicit
   * "open in external browser" user actions.
   */
  useSystemBrowser?: boolean;
  onNativeSystemBrowserOpened?: () => void;
}

// Store/social links must reach the native app via universal links;
// in-app browsers never trigger universal-link handoff. Server-driven
// URLs (banners, notifications) may carry these, so enforce centrally.
const STORE_HOSTS = new Set([
  'apps.apple.com',
  'itunes.apple.com',
  'testflight.apple.com',
  'play.google.com',
]);
const SOCIAL_APP_HOSTS = new Set([
  'twitter.com',
  'mobile.twitter.com',
  'x.com',
  't.me',
  'telegram.me',
  'discord.com',
  'discordapp.com',
  'discord.gg',
]);
// The hardware web tools need WebUSB, which in-app browsers cannot provide.
const WEBUSB_TOOL_HOSTS = new Set(['firmware.onekey.so']);

// Dev-settings kill switch, pushed in from kit (shared cannot import kit-bg).
let forceSystemBrowserForDebug = false;
export const setForceSystemBrowserForDebug = (value: boolean) => {
  forceSystemBrowserForDebug = value;
};

const isSystemBrowserOnlyHost = (hostname: string): boolean => {
  const host = hostname.toLowerCase().replace(/^www\./, '');
  return (
    STORE_HOSTS.has(host) ||
    SOCIAL_APP_HOSTS.has(host) ||
    WEBUSB_TOOL_HOSTS.has(host)
  );
};

const trackOpenUrl = (
  parsedUrl: ReturnType<typeof parseUrl>,
  method: 'inApp' | 'system',
) => {
  // Host-level only: never report the full URL or its query params.
  const host = parsedUrl?.hostname || parsedUrl?.urlSchema || 'unknown';
  appGlobals.$defaultLogger?.app.page.openExternalUrl({ host, method });
};

// Result typed structurally ({ type: string }) because the precise enum
// lives in expo-web-browser, which must stay behind the lazy import.
const openUrlInAppBrowserNative = async (
  url: string,
): Promise<{ type: string }> => {
  // Lazy import: must never load on the native background JS runtime,
  // and web/ext/desktop bundles don't need it.
  const webBrowser = await import('expo-web-browser');
  // createTask:false keeps the Custom Tab inside OneKey's Android task
  // (BACK returns to the app; singleTask MainActivity clears it on
  // deep-link re-entry). iOS presents SFSafariViewController full screen,
  // dismissed via the X button (no swipe-down); OVER_FULL_SCREEN keeps the
  // RN view hierarchy mounted underneath, unlike FULL_SCREEN. The promise
  // only resolves once the browser is dismissed. presentationStyle/
  // dismissButtonStyle are iOS-only, enableBarCollapsing applies to both
  // platforms.
  return webBrowser.openBrowserAsync(url, {
    createTask: false,
    presentationStyle: webBrowser.WebBrowserPresentationStyle.OVER_FULL_SCREEN,
    dismissButtonStyle: 'close',
    enableBarCollapsing: true,
  });
};

function openViaSystemBrowser(
  url: string,
  parsedUrl: ReturnType<typeof parseUrl>,
) {
  trackOpenUrl(parsedUrl, 'system');
  return linkingOpenURL(url);
}

export async function openUrlInSystemBrowser(url: string) {
  const trimmedUrl = url.trim();
  const parsedUrl = parseUrl(trimmedUrl);
  if (parsedUrl?.urlSchema !== 'http' && parsedUrl?.urlSchema !== 'https') {
    return false;
  }
  return openViaSystemBrowser(trimmedUrl, parsedUrl);
}

// Await the system handoff. Opening a store does not confirm installation.
export async function openStoreUrl(url: string): Promise<boolean | undefined> {
  const parsed = parseUrl(url);
  if (parsed?.urlSchema !== 'https') return false;
  if (platformEnv.isNative) return openViaSystemBrowser(url, parsed);
  if (platformEnv.isExtension) {
    await chrome.tabs.create({ url });
    return true;
  }
  const opened = window.open(url, '_blank');
  // Electron denies window creation after requesting an external handoff.
  if (platformEnv.isDesktop && !opened) return undefined;
  return !!opened;
}

export const openUrlExternal = (
  url: string,
  options?: IOpenUrlExternalOptions,
) => {
  const trimmedUrl = url.trim();
  if (!trimmedUrl || isBlockedExternalScheme(trimmedUrl)) {
    return;
  }
  const parsedUrl = parseUrl(trimmedUrl);
  const isHttpUrl =
    parsedUrl?.urlSchema === 'http' || parsedUrl?.urlSchema === 'https';
  if (!platformEnv.isNative) {
    openUrlOutsideNative(trimmedUrl);
    return;
  }
  const openNativeSystemBrowser = () => {
    const opening = openViaSystemBrowser(trimmedUrl, parsedUrl);
    if (options?.onNativeSystemBrowserOpened) {
      void opening.then(options.onNativeSystemBrowserOpened, () => undefined);
    }
  };
  if (
    !parsedUrl ||
    !isHttpUrl ||
    options?.useSystemBrowser ||
    forceSystemBrowserForDebug ||
    // The background JS runtime cannot present a native view controller.
    platformEnv.isNativeBackgroundThread
  ) {
    openNativeSystemBrowser();
    return;
  }
  if (isSystemBrowserOnlyHost(parsedUrl.hostname)) {
    openNativeSystemBrowser();
    return;
  }
  openUrlInAppBrowserNative(trimmedUrl)
    .then((result) => {
      // 'locked' (iOS) means a browser was already presenting and nothing
      // new opened, so it doesn't count. Real opens resolve at launch on
      // Android but only at dismissal on iOS, so the report may lag the tap.
      if (result.type !== 'locked') {
        trackOpenUrl(parsedUrl, 'inApp');
      }
    })
    .catch(() => {
      // e.g. Android NoMatchingActivityException when no installed browser
      // supports Custom Tabs — fall back to the system browser.
      openNativeSystemBrowser();
    });
};

// Store deep links can't load in the DApp browser, which shows its "not
// private" block page for them. OneKey's own listing is handed to the OS
// instead (OK-64036). Matched with regexes because Hermes and V8 split
// custom-scheme URLs differently; a miss keeps the block page.
const APPLE_STORE_DEEP_LINK_REGEXP =
  /^(?:macappstores?|itms-appss?):\/\/(?:apps|itunes)\.apple\.com\/(?:[^?#]*\/)?id(\d+)(?:[/?#]|$)/i;
const PLAY_STORE_DEEP_LINK_REGEXP =
  /^market:\/\/details\?(?:[^#]*&)?id=([^&#]+)/i;

/**
 * Returns the canonical link to hand to the OS when `url` is a store deep
 * link for OneKey's own listing. The page-supplied URL is never forwarded.
 */
export const getOneKeyStoreHandoffUrl = (url: string): string | undefined => {
  const trimmedUrl = url.trim();
  const appleAppId = trimmedUrl.match(APPLE_STORE_DEEP_LINK_REGEXP)?.[1];
  if (appleAppId === APP_STORE_APP_ID) {
    if (platformEnv.isDesktopMac) {
      return MAC_APP_STORE_DOWNLOAD_LINK;
    }
    if (platformEnv.isNativeIOS) {
      return APP_STORE_DOWNLOAD_LINK;
    }
    return APP_STORE_DOWNLOAD_WEB_LINK;
  }
  const playPackageName = trimmedUrl.match(PLAY_STORE_DEEP_LINK_REGEXP)?.[1];
  if (playPackageName === ANDROID_PACKAGE_NAME) {
    return PLAY_STORE_LINK;
  }
  return undefined;
};

/**
 * Handles a store deep link for OneKey's own listing. From the top frame the
 * OS opens the store; from an embedded frame the navigation is only dropped,
 * so a frame can neither launch the store nor block the whole tab. Returns
 * whether `url` was such a link.
 */
export const handleOneKeyStoreLink = (
  url: string,
  { isTopFrame = true }: { isTopFrame?: boolean } = {},
): boolean => {
  const handoffUrl = getOneKeyStoreHandoffUrl(url);
  if (!handoffUrl) {
    return false;
  }
  if (isTopFrame) {
    if (
      platformEnv.isDesktopMac &&
      handoffUrl === MAC_APP_STORE_DOWNLOAD_LINK
    ) {
      window.open(MAC_APP_STORE_DOWNLOAD_LINK, '_blank');
    } else {
      openUrlExternal(handoffUrl, { useSystemBrowser: true });
    }
  }
  return true;
};

export const dismissNativeInAppBrowser = () => {
  // iOS-only API; Android Custom Tabs are cleared by singleTask re-entry.
  if (!platformEnv.isNativeIOS) {
    return;
  }
  void import('expo-web-browser')
    .then((webBrowser) => webBrowser.dismissBrowser())
    .catch(() => {});
};

export const openSettings = (prefType: IPrefType) => {
  if (platformEnv.isNative) {
    // android notification settings
    // Notifications.openSettingsAsync();
    void linkingOpenSettings();
  } else {
    void globalThis.desktopApiProxy.system.openPreferences(prefType);
  }
};

/**
 * Navigate to the Discovery tab
 * Useful when you want to direct users to the Discovery browser without opening a specific URL
 *
 * @example
 * ```ts
 * import openUrlUtils from '@onekeyhq/shared/src/utils/openUrlUtils';
 *
 * openUrlUtils.gotoDiscoveryTab();
 * ```
 */
export function gotoDiscoveryTab(): void {
  appGlobals.$navigationRef.current?.navigate(
    ERootRoutes.Main,
    {
      screen: ETabRoutes.Discovery,
    },
    {
      pop: true,
    },
  );
  if (platformEnv.isNative) {
    setTimeout(() => {
      appEventBus.emit(EAppEventBusNames.SwitchDiscoveryTabInNative, {
        tab: ETranslations.global_browser,
        openUrl: true,
      });
    }, 50);
  }
}

/**
 * Open a URL in the Discovery browser from anywhere in the app
 * Navigates to Discovery tab and opens the URL in a new browser tab
 *
 * @example
 * ```ts
 * import openUrlUtils from '@onekeyhq/shared/src/utils/openUrlUtils';
 *
 * // Open in Discovery browser (creates new tab in Discovery)
 * openUrlUtils.openUrlInDiscovery({
 *   url: 'https://uniswap.org',
 *   title: 'Uniswap'
 * });
 * ```
 */
export function openUrlInDiscovery(params: IOpenUrlInDiscoveryParams): void {
  const { url, title } = params;

  // Store URL and navigate to Discovery tab
  setPendingDiscoveryUrl(url, title);
  gotoDiscoveryTab();
}

/**
 * Open a fiat crypto (Onramper) URL in a WebView Modal on desktop/native,
 * with cross-domain navigation redirected to the Discovery browser.
 * On web/extension, falls back to opening externally.
 */
export function openFiatCryptoUrl(url: string, title?: string): void {
  if (platformEnv.isDesktop || platformEnv.isNative) {
    appGlobals.$navigationRef.current?.navigate(ERootRoutes.Modal, {
      screen: EModalRoutes.WebViewModal,
      params: {
        screen: EModalWebViewRoutes.WebView,
        params: {
          url,
          title: title ?? '',
          redirectExternalNavigation: true,
          // The widget URL is signed for a single load (Onramper Signature
          // V2): reloading it shows "Invalid Link". Keep both user-facing
          // reload entries (header menu, pull-to-refresh) off.
          hideHeaderRight: true,
          pullToRefreshEnabled: false,
        },
      },
    });
  } else {
    openUrlExternal(url);
  }
}

const openUrlUtils = {
  openUrlByWebviewPro,
  openUrlInApp,
  openUrlExternal,
  dismissNativeInAppBrowser,
  openUrlInDiscovery,
  openFiatCryptoUrl,
  gotoDiscoveryTab,
  getPendingDiscoveryUrl,
  setPendingDiscoveryUrl,
  clearPendingDiscoveryUrl,
  openSettings,
  linkingCanOpenURL,
  linkingOpenURL,
};

export default openUrlUtils;
