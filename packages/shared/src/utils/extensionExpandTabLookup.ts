import { defaultLogger } from '../logger/logger';

const EXPANDED_TAB_LOOKUP = 'ONEKEY_EXPANDED_TAB_LOOKUP';
type IExpandTabCandidate = 'trading' | 'idle';

type IExpandTabLookupRequest = {
  type: typeof EXPANDED_TAB_LOOKUP;
  candidate: IExpandTabCandidate;
  tabIds?: number[];
  walletTabId?: number;
};

let readCandidate: (() => IExpandTabCandidate | undefined) | undefined;

export function registerExpandedTabCandidate(
  read: () => IExpandTabCandidate | undefined,
) {
  readCandidate = read;
  return () => {
    if (readCandidate === read) readCandidate = undefined;
  };
}

export function isExpandTabId(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0;
}

export function isExpandTabTradingPath(
  path: string | undefined,
): path is '/market' | '/perps' {
  return path === '/market' || path === '/perps';
}

export function getExpandTabHashPath(hash: string) {
  return hash.slice(1).split('?')[0];
}

function isLookupRequest(message: unknown): message is IExpandTabLookupRequest {
  if (!message || typeof message !== 'object') return false;
  const request = message as Partial<IExpandTabLookupRequest>;
  return (
    request.type === EXPANDED_TAB_LOOKUP &&
    (request.candidate === 'trading' || request.candidate === 'idle') &&
    (request.walletTabId === undefined || isExpandTabId(request.walletTabId)) &&
    (request.tabIds === undefined ||
      (Array.isArray(request.tabIds) && request.tabIds.every(isExpandTabId)))
  );
}

function getCandidate() {
  if (readCandidate) return readCandidate();
  // A renderer can receive a trading handoff before its navigator mounts.
  return isExpandTabTradingPath(getExpandTabHashPath(globalThis.location.hash))
    ? 'trading'
    : undefined;
}

export async function setupExpandedTabLookup() {
  let tab: chrome.tabs.Tab | undefined;
  try {
    tab = await chrome.tabs.getCurrent();
  } catch {
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'lookup',
      reason: 'renderer-tab-query-failed',
    });
    return;
  }
  const id = tab?.id;
  if (!isExpandTabId(id)) return;

  chrome.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      if (
        sender.id !== chrome.runtime.id ||
        sender.tab ||
        !isLookupRequest(message) ||
        id === message.walletTabId ||
        (message.tabIds && !message.tabIds.includes(id)) ||
        message.candidate !== getCandidate()
      ) {
        return;
      }
      sendResponse(id);
    },
  );
}

export async function findTradingExpandTabId(
  expandPageUrl: string,
  walletTabId: number | undefined,
) {
  let tabIds: number[] | undefined;
  if (typeof chrome.runtime.getContexts === 'function') {
    try {
      // Contexts narrow the query without the tabs permission. Only the
      // renderer can tell whether an expanded document is safe to reuse.
      const contexts = await chrome.runtime.getContexts({ frameIds: [0] });
      tabIds = contexts
        .filter(
          ({ tabId, documentUrl }) =>
            tabId !== walletTabId &&
            isExpandTabId(tabId) &&
            documentUrl?.split(/[?#]/, 1)[0] === expandPageUrl,
        )
        .map(({ tabId }) => tabId);
      if (!tabIds.length) return undefined;
    } catch {
      defaultLogger.app.router.extensionExpandTabFallback({
        step: 'lookup',
        reason: 'context-query-failed',
      });
      return undefined;
    }
  }

  // A broadcast delivers the first response. Ask trading renderers before
  // idle renderers so an idle tab cannot win against an existing trading tab.
  const candidates: IExpandTabCandidate[] = ['trading', 'idle'];
  for (const candidate of candidates) {
    try {
      const request: IExpandTabLookupRequest = {
        type: EXPANDED_TAB_LOOKUP,
        candidate,
        tabIds,
        walletTabId,
      };
      const id: unknown = await chrome.runtime.sendMessage(request);
      if (
        isExpandTabId(id) &&
        id !== walletTabId &&
        (!tabIds || tabIds.includes(id))
      ) {
        return id;
      }
    } catch (error) {
      if (
        error instanceof Error &&
        error.message ===
          'Could not establish connection. Receiving end does not exist.'
      ) {
        return undefined;
      }
      if (
        !(error instanceof Error) ||
        error.message !==
          'The message port closed before a response was received.'
      ) {
        defaultLogger.app.router.extensionExpandTabFallback({
          step: 'lookup',
          reason: 'renderer-message-failed',
        });
        return undefined;
      }
    }
  }
  return undefined;
}
