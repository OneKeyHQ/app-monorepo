import { isNil } from 'lodash';

import { EXT_ONEKEY_ID_AUTH_FLOW_PARAM } from '@onekeyhq/shared/src/consts/authConsts';
import {
  PRIME_CARD_CHECKOUT_EXT_HANDOFF_QUERY,
  PRIME_SUBSCRIPTION_EXT_HANDOFF_QUERY,
} from '@onekeyhq/shared/src/consts/deeplinkConsts';
import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { sidePanelState } from '@onekeyhq/shared/src/utils/sidePanelUtils';

import { EAppEventBusNames, appEventBus } from '../eventBus/appEventBus';
import { defaultLogger } from '../logger/logger';

import { openApprovalWindow } from './extensionApproval';
import {
  findTradingExpandTabId,
  getExpandTabHashPath,
  isExpandTabId,
  isExpandTabTradingPath,
  isExpandedWalletTab,
} from './extensionExpandTabLookup';
import {
  getEarnExpandTabRequest,
  getWalletExpandTabIdentity,
  isWalletExpandTabTarget,
} from './extensionExpandTabTargets';
import { generateUUID } from './miscUtils';
import { buildModalRouteParams } from './routeUtils';

import type { IWalletExpandTabReservation } from './extensionExpandTabLookup';

/**
 * ext get html function
 */
export const EXT_HTML_FILES = {
  background: 'background.html',
  uiPopup: 'ui-popup.html',
  uiExpandTab: 'ui-expand-tab.html',
  uiPassKey: 'ui-passkey.html',
  uiSidePanel: 'ui-side-panel.html',
  uiStandAloneWindow: 'ui-standalone-window.html',
};

// Chrome extension popups can have a maximum height of 600px and maximum width of 800px
export const UI_HTML_DEFAULT_MIN_WIDTH = 375;
export const UI_HTML_DEFAULT_MIN_HEIGHT = 670;
const EXTENSION_EXPAND_TAB_POPUP_CLOSE_DELAY_MS = 100;

export type IOpenUrlRouteInfo = {
  routes?: string | string[];
  path?: string;
  params?: any;
  modalParams?: {
    screen: any;
    params: any;
  };
};

function buildExtRouteUrl(
  htmlFile: string,
  { routes, params = {}, path }: IOpenUrlRouteInfo,
) {
  /*
  http://localhost:3001/#/modal/DappConnectionModal/ConnectionModal?id=0&origin=https%3A%2F%2Fmetamask.github.io&scope=ethereum&data=%7B%22method%22%3A%22eth_requestAccounts%22%2C%22jsonrpc%22%3A%222.0%22%7D
   */
  const pathStr = routes
    ? `/${([] as string[]).concat(routes).join('/')}`
    : path || '/';

  const paramsStr = new URLSearchParams(params).toString();

  let hash = '';
  if (pathStr || paramsStr) {
    hash = `#${pathStr || ''}`;
    if (paramsStr) {
      hash = `${hash}?${paramsStr || ''}`;
    }
  }

  return chrome.runtime.getURL(`/${htmlFile}${hash}`);
}

function getTabById(
  tabId: number,
  onUnexpectedError?: () => void,
): Promise<chrome.tabs.Tab | undefined> {
  return new Promise((resolve) => {
    chrome.tabs.get(tabId, (tab) => {
      const lastError = chrome.runtime.lastError;
      if (lastError && !lastError.message?.startsWith('No tab with id:')) {
        onUnexpectedError?.();
      }
      resolve(lastError ? undefined : tab);
    });
  });
}

async function openUrlInTab(
  url: string,
  options: { tabId?: number } = {},
): Promise<chrome.tabs.Tab | undefined> {
  let existingTab: chrome.tabs.Tab | undefined;
  if (!isNil(options.tabId)) {
    existingTab = await getTabById(options.tabId);
  }

  return new Promise((resolve) => {
    if (isExpandTabId(existingTab?.id)) {
      // TODO close tab or update tab
      chrome.tabs.update(
        existingTab.id,
        {
          url,
          active: true, // focus this tab
        },
        resolve,
      );
      return;
    }

    chrome.tabs.create(
      {
        url,
      },
      resolve,
    );
  });
}

const getWindowPosition = async () => {
  let left = 0;
  let top = 0;
  try {
    /* eslint-disable */
    const lastFocused = await browser.windows.getLastFocused();
    // Position window in top right corner of lastFocused window.
    if (
      lastFocused &&
      lastFocused.top &&
      lastFocused.left &&
      lastFocused.width
    ) {
      top = lastFocused.top;
      left = lastFocused.left + (lastFocused.width - UI_HTML_DEFAULT_MIN_WIDTH);
    }
    /* eslint-enable */
  } catch (_) {
    // The following properties are more than likely 0, due to being
    // opened from the background chrome process for the extension that
    // has no physical dimensions
    const { screenX, screenY, outerWidth } = globalThis;
    top = Math.max(screenY, 0);
    left = Math.max(screenX + (outerWidth - UI_HTML_DEFAULT_MIN_WIDTH), 0);
  }
  return {
    top,
    left,
  };
};

export interface IStandaloneApprovalRouteInfo {
  routes?: string | string[];
  params: { query: string };
}

async function openStandaloneWindow(
  routeInfo: IStandaloneApprovalRouteInfo,
  options?: { onWindowCreated?: (windowId: number) => void },
) {
  const query: unknown = routeInfo.params?.query;
  if (typeof query !== 'string' || !query)
    throw new OneKeyLocalError('Missing approval request');
  const { top, left } = await getWindowPosition();
  return openApprovalWindow(
    query,
    (approvalId) =>
      chrome.windows.create({
        focused: true,
        type: 'popup',
        // init size same to ext ui-popup.html
        height: UI_HTML_DEFAULT_MIN_HEIGHT + 50, // height including title bar, so should add 50px more
        width: UI_HTML_DEFAULT_MIN_WIDTH,
        // check useAutoRedirectToRoute()
        url: buildExtRouteUrl(EXT_HTML_FILES.uiStandAloneWindow, {
          routes: routeInfo.routes,
          params: { approvalId },
        }),
        top,
        left,
      }),
    options,
  );
}

export enum EPassKeyWindowType {
  unlock = 'unlock',
  create = 'create',
  // Dev-only: open the passkey page in an idle mode (no create/unlock op, no
  // auto-close) so its SES runtime-check message handler stays registered and
  // the window keeps responding to ext-passkey runtime checks.
  devSesCheck = 'devSesCheck',
}
export enum EPassKeyWindowFrom {
  popup = 'popup',
  sidebar = 'sidebar',
}
async function openPassKeyWindow(type: EPassKeyWindowType) {
  const url = buildExtRouteUrl(EXT_HTML_FILES.uiPassKey, {
    params: {
      type,
      from: platformEnv.isExtensionUiPopup
        ? EPassKeyWindowFrom.popup
        : EPassKeyWindowFrom.sidebar,
    },
  });
  const { top, left } = await getWindowPosition();
  return chrome.windows.create({
    focused: true,
    type: 'popup',
    // init size same to ext ui-popup.html
    height: 1, // height including title bar, so should add 50px more
    width: 1,
    // check useAutoRedirectToRoute()
    url,
    top,
    left,
  });
}

// Dev-only helper: open the passkey page in idle mode for the SES runtime
// check. It uses a dedicated EPassKeyWindowType.devSesCheck so the renderer
// does NOT run create/unlock and does NOT auto-close, while the SES
// runtime-check message handler (installed on page load in ui-passkey.tsx)
// stays registered and reachable. The window is opened at a small but visible
// size so the user can see and close it manually.
async function openPassKeyWindowForDevCheck() {
  const url = buildExtRouteUrl(EXT_HTML_FILES.uiPassKey, {
    params: {
      type: EPassKeyWindowType.devSesCheck,
      // Use `popup` so closeWindow() (which only closes on `sidebar`) never
      // auto-closes this idle dev window.
      from: EPassKeyWindowFrom.popup,
    },
  });
  const { top, left } = await getWindowPosition();
  return chrome.windows.create({
    focused: true,
    type: 'popup',
    // Small but visible size so the user can see and close it manually
    // (the real passkey window is intentionally 1x1 px).
    height: 200,
    width: 360,
    url,
    top,
    left,
  });
}

export function getExtensionIndexHtml() {
  if (platformEnv.isExtensionBackgroundHtml) {
    return EXT_HTML_FILES.background;
  }
  if (platformEnv.isExtensionUiPopup) {
    return EXT_HTML_FILES.uiPopup;
  }
  if (platformEnv.isExtensionUiExpandTab) {
    return EXT_HTML_FILES.uiExpandTab;
  }
  if (platformEnv.isExtensionUiStandaloneWindow) {
    return EXT_HTML_FILES.uiStandAloneWindow;
  }
  if (platformEnv.isExtensionUiSidePanel) {
    return EXT_HTML_FILES.uiSidePanel;
  }
  return EXT_HTML_FILES.uiExpandTab;
}

const WALLET_EXPAND_TAB_STORAGE_KEY = 'onekeyWalletExpandTabId';
let expandTabId: number | undefined;
let walletExpandTabId: number | undefined;
let expandTabQueue = Promise.resolve();

async function readWalletExpandTabId(): Promise<IWalletExpandTabReservation> {
  if (walletExpandTabId === undefined && platformEnv.isExtensionBackground) {
    try {
      const stored = await chrome.storage?.session?.get(
        WALLET_EXPAND_TAB_STORAGE_KEY,
      );
      const id: unknown = stored?.[WALLET_EXPAND_TAB_STORAGE_KEY];
      if (isExpandTabId(id)) walletExpandTabId = id;
    } catch {
      defaultLogger.app.router.extensionExpandTabFallback({
        step: 'wallet-reservation',
        reason: 'session-read-failed',
      });
      return 'unavailable';
    }
  }
  return walletExpandTabId;
}

async function rememberWalletExpandTab(id: number) {
  walletExpandTabId = id;
  if (platformEnv.isExtensionBackground) {
    try {
      await chrome.storage?.session?.set({
        [WALLET_EXPAND_TAB_STORAGE_KEY]: id,
      });
    } catch {
      defaultLogger.app.router.extensionExpandTabFallback({
        step: 'wallet-reservation',
        reason: 'session-write-failed',
      });
    }
  }
}

async function openExpandedTabUrl(
  url: string,
  { tabId, activateOnly }: { tabId?: number; activateOnly?: boolean },
) {
  if (tabId !== undefined) {
    let updateFailure: 'tab-closed' | 'update-failed' = 'update-failed';
    const tab = await new Promise<chrome.tabs.Tab | undefined>((resolve) => {
      const update = activateOnly ? { active: true } : { url, active: true };
      chrome.tabs.update(tabId, update, (updatedTab) => {
        const lastError = chrome.runtime.lastError;
        if (lastError?.message?.startsWith('No tab with id:')) {
          updateFailure = 'tab-closed';
        }
        resolve(lastError ? undefined : updatedTab);
      });
    }).catch(() => undefined);
    if (tab) {
      await focusWindow(tab.windowId);
      return { tab, reused: true };
    }
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'activate',
      reason: updateFailure,
    });
  }

  let tab: chrome.tabs.Tab | undefined;
  try {
    tab = await new Promise<chrome.tabs.Tab | undefined>((resolve) => {
      chrome.tabs.create({ url }, (createdTab) => {
        resolve(chrome.runtime.lastError ? undefined : createdTab);
      });
    });
  } catch {
    throw new OneKeyLocalError('Failed to create extension expand tab');
  } finally {
    if (!tab) {
      defaultLogger.app.router.extensionExpandTabFallback({
        step: 'create',
        reason: 'tab-create-failed',
      });
    }
  }
  return tab ? { tab, reused: false } : undefined;
}

function isDedicatedRootHandoff(hash: string) {
  if (!hash.startsWith('#/?')) return false;
  const params = new URLSearchParams(hash.slice(3));
  return (
    params.has(EXT_ONEKEY_ID_AUTH_FLOW_PARAM) ||
    params.has(PRIME_SUBSCRIPTION_EXT_HANDOFF_QUERY) ||
    params.has(PRIME_CARD_CHECKOUT_EXT_HANDOFF_QUERY)
  );
}

async function getWalletExpandTabReuse(
  tabId: number | undefined,
  url: string,
  expandPageUrl: string,
) {
  if (tabId === undefined) return {};
  const reportWalletQueryFailure = () => {
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'lookup',
      reason: 'wallet-tab-query-failed',
    });
  };
  const tab = await getTabById(tabId, reportWalletQueryFailure).catch(() => {
    reportWalletQueryFailure();
    return undefined;
  });
  if (tab?.id !== tabId) return {};
  if (tab.url && tab.url.split(/[?#]/, 1)[0] !== expandPageUrl) return {};
  if (tab.pendingUrl === url) return { tabId, activateOnly: true };
  if (tab.pendingUrl || !tab.url) return {};
  const currentHash = tab.url.slice(expandPageUrl.length);
  if (isExpandTabTradingPath(getExpandTabHashPath(currentHash))) return {};

  // These handoffs have their own hashchange consumers and parameter checks.
  const hash = url.slice(expandPageUrl.length);
  if (isDedicatedRootHandoff(hash)) return { tabId };
  const marketDetailHash = /^#\/market\/(token|stock)\/[^/?]+/;
  if (marketDetailHash.test(hash) && marketDetailHash.test(currentHash)) {
    return { tabId };
  }

  const path = getExpandTabHashPath(hash);
  const walletTarget = path.slice(1);
  if (isWalletExpandTabTarget(walletTarget)) {
    const query = new URLSearchParams(hash.slice(path.length + 1));
    const identity = getWalletExpandTabIdentity(query);
    return identity !== undefined &&
      (await isExpandedWalletTab(tabId, walletTarget, identity))
      ? { tabId, activateOnly: true }
      : {};
  }

  const earn = getEarnExpandTabRequest(hash.slice(1));
  if (earn) {
    if (
      isDedicatedRootHandoff(currentHash) ||
      marketDetailHash.test(currentHash)
    ) {
      return {};
    }
    return (await isExpandedWalletTab(tabId, 'earn', earn.identity))
      ? { tabId, activateOnly: tab.url === url }
      : {};
  }

  if (
    (hash !== '#/' && tab.url === url) ||
    (hash === '#/' &&
      (tab.url === expandPageUrl || tab.url === `${expandPageUrl}#/`) &&
      (await isExpandedWalletTab(tabId, 'idle')))
  ) {
    return { tabId, activateOnly: true };
  }
  return {};
}

async function openExpandTabOnce(routeInfo: IOpenUrlRouteInfo) {
  const url = buildExtRouteUrl(EXT_HTML_FILES.uiExpandTab, routeInfo);
  const expandPageUrl = chrome.runtime.getURL(`/${EXT_HTML_FILES.uiExpandTab}`);
  const reservedTabId = await readWalletExpandTabId();
  const hash = url.slice(expandPageUrl.length);
  if (isExpandTabTradingPath(getExpandTabHashPath(hash))) {
    const tabId = await findTradingExpandTabId(expandPageUrl, reservedTabId);
    const result = await openExpandedTabUrl(url, { tabId });
    if (result?.reused && expandTabId === tabId) expandTabId = undefined;
    return result?.tab;
  }

  const reservation =
    reservedTabId === 'unavailable' ? undefined : reservedTabId;
  const targeted = hash !== '#/';
  const walletTabId = targeted
    ? (reservation ?? expandTabId)
    : (expandTabId ?? reservation);
  const reuse = await getWalletExpandTabReuse(walletTabId, url, expandPageUrl);
  const tab = (await openExpandedTabUrl(url, reuse))?.tab;
  if (isExpandTabId(tab?.id)) {
    expandTabId = tab.id;
    if (targeted) await rememberWalletExpandTab(tab.id);
  }
  return tab;
}

function openExpandTab(routeInfo: IOpenUrlRouteInfo) {
  // Keep discovery and ownership updates ordered across concurrent handoffs.
  const request = expandTabQueue.then(() => openExpandTabOnce(routeInfo));
  expandTabQueue = request.then(
    () => undefined,
    () => undefined,
  );
  return request;
}

const BROWSER_SESSION_ID_STORAGE_KEY = 'onekeyBrowserSessionId';
let browserSessionIdRequest: Promise<string | undefined> | undefined;

async function readOrCreateBrowserSessionId(
  sessionStorage: chrome.storage.SessionStorageArea,
): Promise<string | undefined> {
  const stored = await sessionStorage.get(BROWSER_SESSION_ID_STORAGE_KEY);
  const storedId: unknown = stored?.[BROWSER_SESSION_ID_STORAGE_KEY];
  if (typeof storedId === 'string' && storedId) {
    return storedId;
  }
  const createdId = generateUUID();
  await sessionStorage.set({ [BROWSER_SESSION_ID_STORAGE_KEY]: createdId });
  return createdId;
}

// An id for the current browser session, shared by the extension background
// and its pages. chrome.storage.session is cleared when the browser exits, so
// a new id marks persisted tab / window ids as stale.
async function getBrowserSessionId(): Promise<string | undefined> {
  // All UI callers go through ServiceApp, so the background owns creation
  // even when Web Locks are unavailable. UI-local promises cannot coordinate
  // separate extension runtimes.
  if (!platformEnv.isExtensionBackground) {
    return undefined;
  }
  if (browserSessionIdRequest) {
    return browserSessionIdRequest;
  }
  const request = (async () => {
    const sessionStorage = globalThis.chrome?.storage?.session;
    if (!sessionStorage) {
      return undefined;
    }
    try {
      const locks = globalThis.navigator?.locks;
      if (locks) {
        return await locks.request(BROWSER_SESSION_ID_STORAGE_KEY, () =>
          readOrCreateBrowserSessionId(sessionStorage),
        );
      }
      return await readOrCreateBrowserSessionId(sessionStorage);
    } catch {
      return undefined;
    }
  })();
  browserSessionIdRequest = request;
  try {
    return await request;
  } finally {
    browserSessionIdRequest = undefined;
  }
}

export function closeExtensionPopupAfterExpandTabOpen() {
  if (platformEnv.isExtensionUiPopup) {
    setTimeout(globalThis.close, EXTENSION_EXPAND_TAB_POPUP_CLOSE_DELAY_MS);
  }
}

async function resetSidePanelPath() {
  if (typeof chrome !== 'undefined' && chrome.sidePanel) {
    const url = buildExtRouteUrl(EXT_HTML_FILES.uiSidePanel, {});
    await chrome.sidePanel.setOptions({
      path: url,
      enabled: true,
    });
  }
}

async function openSidePanel(
  routeInfo: IOpenUrlRouteInfo,
): Promise<chrome.tabs.Tab | undefined> {
  if (typeof chrome !== 'undefined' && chrome.sidePanel) {
    if (platformEnv.isExtensionBackground) {
      if (sidePanelState.isOpen) {
        const modalParams =
          routeInfo?.modalParams ??
          buildModalRouteParams({
            screens: routeInfo.routes as string[],
            routeParams: routeInfo.params,
          });
        appEventBus.emit(EAppEventBusNames.SidePanel_BgToUI, {
          type: 'pushModal',
          payload: {
            modalParams,
          },
        });
      } else {
        throw new OneKeyLocalError(
          'The sidePanel cannot be opened in the bg thread.',
        );
      }
      return;
    }
    const url = buildExtRouteUrl(EXT_HTML_FILES.uiSidePanel, routeInfo);
    const window = await chrome.windows.getCurrent({ populate: true });
    const windowId = window.id;
    if (windowId) {
      await chrome.sidePanel.open({ windowId });
      await chrome.sidePanel.setOptions({
        path: url,
        enabled: true,
      });
      return;
    }
  }
  return openExpandTab(routeInfo);
}

async function openExpandTabOrSidePanel(routeInfo: IOpenUrlRouteInfo) {
  if (sidePanelState.isOpen) {
    return openSidePanel(routeInfo);
  }
  return openExpandTab(routeInfo);
}

async function openPanelOnActionClick(enableSidePanel: boolean) {
  await chrome.sidePanel.setPanelBehavior({
    openPanelOnActionClick: enableSidePanel,
  });
}

async function tryFocusWindow(windowId: number | undefined | null) {
  if (!isExpandTabId(windowId)) return 'window-query-failed' as const;

  let win: chrome.windows.Window | undefined;
  try {
    win = await new Promise<chrome.windows.Window | undefined>((resolve) => {
      chrome.windows.get(windowId, (result) => {
        resolve(chrome.runtime.lastError ? undefined : result);
      });
    });
  } catch {
    return 'window-query-failed' as const;
  }
  if (!win) return 'window-query-failed' as const;

  try {
    const focused = await chrome.windows.update(windowId, {
      focused: true,
      // focused:true alone does not restore a minimized window
      state: win.state === 'minimized' ? 'normal' : undefined,
    });
    if (!focused) return 'window-update-failed' as const;
  } catch {
    return 'window-update-failed' as const;
  }
  return undefined;
}

async function focusWindow(windowId: number | undefined | null) {
  const reason = await tryFocusWindow(windowId);
  if (reason) {
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'focus',
      reason,
    });
  }
}

function focusExistWindow({
  windowId,
}: {
  windowId: number | undefined | null;
}) {
  void focusWindow(windowId);
}

// Brings an existing tab and its window to the front. Works without the
// `tabs` permission; resolves false when the tab no longer exists.
function focusTab(tabId: number): Promise<boolean> {
  return new Promise((resolve) => {
    chrome.tabs.update(tabId, { active: true }, (tab) => {
      // Reading lastError keeps Chrome from logging an unchecked error.
      if (chrome.runtime.lastError || !tab) {
        resolve(false);
        return;
      }
      focusExistWindow({ windowId: tab.windowId });
      resolve(true);
    });
  });
}

function removeTab(tabId: number): Promise<void> {
  return new Promise((resolve) => {
    chrome.tabs.remove(tabId, () => {
      // The user may have closed the tab already.
      void chrome.runtime.lastError;
      resolve();
    });
  });
}

async function openPermissionSettings() {
  // oxlint-disable-next-line @cspell/spellchecker
  // chrome://settings/content/siteDetails?site=chrome-extension://apmndckkdnmkjblccnclblclninghkfh

  // oxlint-disable-next-line @cspell/spellchecker
  // edge://settings/content/siteDetails?site=chrome-extension://apmndckkdnmkjblccnclblclninghkfh

  const extensionId: string = chrome.runtime.id;
  await chrome.tabs.create({
    url: `chrome://settings/content/siteDetails?site=chrome-extension%3A%2F%2F${extensionId}%2F`,
  });
}

export default {
  openUrlInTab,
  openPassKeyWindow,
  openPassKeyWindowForDevCheck,
  openExpandTabOrSidePanel,
  openStandaloneWindow,
  openExpandTab,
  openSidePanel,
  resetSidePanelPath,
  focusExistWindow,
  focusTab,
  removeTab,
  getBrowserSessionId,
  openPanelOnActionClick,
  openPermissionSettings,
};
