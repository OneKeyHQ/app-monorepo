import { isNil } from 'lodash';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { sidePanelState } from '@onekeyhq/shared/src/utils/sidePanelUtils';

import { EAppEventBusNames, appEventBus } from '../eventBus/appEventBus';
import { defaultLogger } from '../logger/logger';

import { generateUUID } from './miscUtils';
import { buildModalRouteParams } from './routeUtils';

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

async function getTabById(tabId: number): Promise<chrome.tabs.Tab> {
  return new Promise((resolve) => {
    chrome.tabs.get(tabId, resolve);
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
    if (existingTab && existingTab.id) {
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

async function openStandaloneWindow(routeInfo: IOpenUrlRouteInfo) {
  const url = buildExtRouteUrl('ui-standalone-window.html', routeInfo);
  const { top, left } = await getWindowPosition();
  return chrome.windows.create({
    focused: true,
    type: 'popup',
    // init size same to ext ui-popup.html
    height: UI_HTML_DEFAULT_MIN_HEIGHT + 50, // height including title bar, so should add 50px more
    width: UI_HTML_DEFAULT_MIN_WIDTH,
    // check useAutoRedirectToRoute()
    url,
    top,
    left,
  });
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

let expandTabId: number | undefined;

const EXPANDED_TAB_LOOKUP = 'ONEKEY_EXPANDED_TAB_LOOKUP';

export function setupExpandedTabLookup() {
  if (typeof chrome.runtime.getContexts === 'function') return;

  chrome.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      if (
        message !== EXPANDED_TAB_LOOKUP ||
        sender.id !== chrome.runtime.id ||
        sender.tab
      ) {
        return;
      }

      void chrome.tabs.getCurrent().then(
        (tab) => sendResponse(tab?.id),
        () => sendResponse(),
      );
      return true;
    },
  );
}

export function isExpandTabTradingPath(path: string | undefined) {
  return path === '/market' || path === '/perps';
}

async function findExpandTabId() {
  const supportsContexts = typeof chrome.runtime.getContexts === 'function';
  try {
    if (!supportsContexts) {
      // A live renderer can identify its own tab after the worker restarts.
      const tabId: unknown =
        await chrome.runtime.sendMessage(EXPANDED_TAB_LOOKUP);
      return typeof tabId === 'number' && Number.isInteger(tabId) && tabId >= 0
        ? tabId
        : undefined;
    }

    // Contexts expose our own document URLs without requiring the tabs permission.
    const expandPageUrl = chrome.runtime.getURL(
      `/${EXT_HTML_FILES.uiExpandTab}`,
    );
    const contexts = await chrome.runtime.getContexts({ frameIds: [0] });
    const expandTabs = contexts.filter(
      ({ tabId, documentUrl }) =>
        tabId >= 0 && documentUrl?.split(/[?#]/, 1)[0] === expandPageUrl,
    );
    return (
      expandTabs.find(({ tabId }) => tabId === expandTabId)?.tabId ??
      expandTabs[0]?.tabId
    );
  } catch (error) {
    // Chrome rejects messaging when no expanded renderer is open.
    if (
      !supportsContexts &&
      error instanceof Error &&
      error.message ===
        'Could not establish connection. Receiving end does not exist.'
    ) {
      return undefined;
    }
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'lookup',
      reason: supportsContexts
        ? 'context-query-failed'
        : 'renderer-message-failed',
    });
    return undefined;
  }
}
async function openExpandTab(
  routeInfo: IOpenUrlRouteInfo,
): Promise<chrome.tabs.Tab | undefined> {
  const url = buildExtRouteUrl(EXT_HTML_FILES.uiExpandTab, routeInfo);
  if (isExpandTabTradingPath(routeInfo.path)) {
    const tabId = await findExpandTabId();
    if (tabId !== undefined) {
      const tab = await new Promise<chrome.tabs.Tab | undefined>((resolve) => {
        chrome.tabs.update(tabId, { url, active: true }, (updatedTab) => {
          const lastError = chrome.runtime.lastError;
          if (lastError || !updatedTab) {
            defaultLogger.app.router.extensionExpandTabFallback({
              step: 'activate',
              reason: lastError?.message?.startsWith('No tab with id:')
                ? 'tab-closed'
                : 'update-failed',
            });
            resolve(undefined);
            return;
          }
          resolve(updatedTab);
        });
      });
      if (tab) {
        // Wallet handoffs must not inherit a tab now showing Market or Perps.
        if (expandTabId === tab.id) {
          expandTabId = undefined;
        }
        focusExistWindow({ windowId: tab.windowId });
        return tab;
      }
    }
    return openUrlInTab(url);
  }

  const tab = await openUrlInTab(url, { tabId: expandTabId });
  expandTabId = tab?.id;
  return tab;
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

function focusExistWindow({
  windowId,
}: {
  windowId: number | undefined | null;
}) {
  if (!windowId) {
    return;
  }
  chrome.windows.get(windowId, (win) => {
    // Reading lastError keeps Chrome from logging "Unchecked
    // runtime.lastError" when the window was already closed by the user.
    if (chrome.runtime.lastError || !win) {
      return;
    }
    void chrome.windows.update(windowId, {
      focused: true,
      // focused:true alone does not restore a minimized window
      state: win.state === 'minimized' ? 'normal' : undefined,
    });
  });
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
