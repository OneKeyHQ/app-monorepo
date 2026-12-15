import { defaultLogger } from '../logger/logger';

const EXPANDED_TAB_LOOKUP = 'ONEKEY_EXPANDED_TAB_LOOKUP';
const EXPANDED_TAB_LOOKUP_RETRY_MS = 200;
type IWalletTabCandidate =
  | 'approval-list'
  | 'bulk-send-addresses'
  | 'dust-sweep';
type IExpandTabCandidate = 'trading' | 'idle' | IWalletTabCandidate;
export type IWalletExpandTabReservation = number | undefined | 'unavailable';

type IExpandTabLookupRequest = {
  type: typeof EXPANDED_TAB_LOOKUP;
  candidate: IExpandTabCandidate;
  tabIds?: number[];
  walletTabId?: number;
};

let readCandidate: (() => IExpandTabCandidate | undefined) | undefined;
let rendererTabId: number | undefined;
let rendererTabQuery: Promise<number | undefined> | undefined;
let lookupInstalled = false;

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

function isWalletTabCandidate(
  candidate: unknown,
): candidate is IWalletTabCandidate {
  return (
    candidate === 'approval-list' ||
    candidate === 'bulk-send-addresses' ||
    candidate === 'dust-sweep'
  );
}

function isLookupRequest(message: unknown): message is IExpandTabLookupRequest {
  if (!message || typeof message !== 'object') return false;
  const request = message as Partial<IExpandTabLookupRequest>;
  return (
    request.type === EXPANDED_TAB_LOOKUP &&
    (request.candidate === 'trading' ||
      request.candidate === 'idle' ||
      (request.tabIds?.length === 1 &&
        isWalletTabCandidate(request.candidate))) &&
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

async function queryRendererTabId() {
  let id: unknown;
  try {
    id = (await chrome.tabs.getCurrent())?.id;
  } catch {
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'lookup',
      reason: 'renderer-tab-query-failed',
    });
    return undefined;
  }
  if (!isExpandTabId(id)) {
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'lookup',
      reason: 'renderer-tab-id-invalid',
    });
    return undefined;
  }
  rendererTabId = id;
  return id;
}

function getRendererTabId() {
  if (rendererTabId !== undefined) return Promise.resolve(rendererTabId);
  rendererTabQuery ??= queryRendererTabId().finally(() => {
    rendererTabQuery = undefined;
  });
  return rendererTabQuery;
}

function isEligibleTabId(
  id: unknown,
  request: IExpandTabLookupRequest,
): id is number {
  return (
    isExpandTabId(id) &&
    id !== request.walletTabId &&
    (!request.tabIds || request.tabIds.includes(id))
  );
}

export async function setupExpandedTabLookup() {
  if (lookupInstalled) return;
  lookupInstalled = true;

  chrome.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      if (
        sender.id === chrome.runtime.id &&
        !sender.tab &&
        isLookupRequest(message) &&
        isEligibleTabId(rendererTabId, message) &&
        message.candidate === getCandidate()
      ) {
        sendResponse(rendererTabId);
      }
    },
  );

  // A one-off message accepts only the first response. A port lets a renderer
  // with a pending ID query stay silent on a miss without consuming that reply.
  chrome.runtime.onConnect.addListener((port) => {
    if (
      port.name !== EXPANDED_TAB_LOOKUP ||
      port.sender?.id !== chrome.runtime.id ||
      port.sender.tab
    ) {
      return;
    }
    let disconnected = false;
    port.onDisconnect.addListener(() => {
      disconnected = true;
    });
    port.onMessage.addListener((message: unknown) => {
      if (!isLookupRequest(message) || message.candidate !== getCandidate()) {
        return;
      }
      void getRendererTabId()
        .then((id) => {
          if (
            !disconnected &&
            isEligibleTabId(id, message) &&
            message.candidate === getCandidate()
          ) {
            port.postMessage(id);
          }
        })
        .catch(() => {
          defaultLogger.app.router.extensionExpandTabFallback({
            step: 'lookup',
            reason: 'renderer-message-failed',
          });
        });
    });
  });
  await getRendererTabId();
}

export async function findTradingExpandTabId(
  expandPageUrl: string,
  reservation: IWalletExpandTabReservation,
) {
  const walletTabId = reservation === 'unavailable' ? undefined : reservation;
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
  return findExpandedTabCandidate(
    reservation === 'unavailable' ? ['trading'] : ['trading', 'idle'],
    tabIds,
    walletTabId,
  );
}

export async function isExpandedWalletTab(tabId: number, hash: string) {
  if (!hash.startsWith('#/')) return false;
  const candidate = hash.slice(2);
  if (candidate !== '' && !isWalletTabCandidate(candidate)) return false;
  return (
    (await findExpandedTabCandidate([candidate || 'idle'], [tabId])) === tabId
  );
}

function retryExpandedTabLookup(request: IExpandTabLookupRequest) {
  return new Promise<number | undefined>((resolve) => {
    const port = chrome.runtime.connect({ name: EXPANDED_TAB_LOOKUP });
    const timer = setTimeout(finish, EXPANDED_TAB_LOOKUP_RETRY_MS);
    let finished = false;
    function finish(id?: number) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(id);
      port.disconnect();
    }
    port.onDisconnect.addListener(() => {
      // Without a receiver Chrome sets lastError. A clean disconnect may be
      // from just one of several receiving contexts.
      if (chrome.runtime.lastError) finish();
    });
    port.onMessage.addListener((id: unknown) => {
      if (isEligibleTabId(id, request)) finish(id);
    });
    try {
      port.postMessage(request);
    } catch {
      finish();
    }
  });
}

async function findExpandedTabCandidate(
  candidates: IExpandTabCandidate[],
  tabIds: number[] | undefined,
  walletTabId?: number,
) {
  for (const candidate of candidates) {
    try {
      const request: IExpandTabLookupRequest = {
        type: EXPANDED_TAB_LOOKUP,
        candidate,
        tabIds,
        walletTabId,
      };
      const id: unknown = await chrome.runtime
        .sendMessage(request)
        .catch((error: unknown) => {
          if (
            error instanceof Error &&
            error.message ===
              'The message port closed before a response was received.'
          ) {
            return undefined;
          }
          throw error;
        });
      if (isEligibleTabId(id, request)) return id;
      const recovered = await retryExpandedTabLookup(request);
      if (recovered !== undefined) return recovered;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message ===
          'Could not establish connection. Receiving end does not exist.'
      ) {
        return undefined;
      }
      defaultLogger.app.router.extensionExpandTabFallback({
        step: 'lookup',
        reason: 'renderer-message-failed',
      });
      return undefined;
    }
  }
  return undefined;
}
