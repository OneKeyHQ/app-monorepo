import { defaultLogger } from '../logger/logger';

import { isWalletExpandTabTarget } from './extensionExpandTabTargets';

import type { IWalletExpandTabTarget } from './extensionExpandTabTargets';

const EXPANDED_TAB_LOOKUP = 'ONEKEY_EXPANDED_TAB_LOOKUP';
const EXPANDED_TAB_LOOKUP_RETRY_MS = 200;
const NO_RECEIVER =
  'Could not establish connection. Receiving end does not exist.';
const NO_RESPONSE = 'The message port closed before a response was received.';
type ITargetedExpandTabCandidate = IWalletExpandTabTarget | 'earn';
type IExpandTabCandidate = 'trading' | 'idle' | ITargetedExpandTabCandidate;
type IExpandTabCandidateState =
  | 'trading'
  | 'idle'
  | { candidate: ITargetedExpandTabCandidate; identity: string };
export type IWalletExpandTabReservation = number | undefined | 'unavailable';

type IExpandTabLookupRequest = {
  type: typeof EXPANDED_TAB_LOOKUP;
  candidate: IExpandTabCandidate;
  tabIds?: number[];
  walletTabId?: number;
};

let readCandidate: (() => IExpandTabCandidateState | undefined) | undefined;
let rendererTabId: number | undefined;
let rendererTabQuery: Promise<number | undefined> | undefined;
let lookupInstalled = false;

export function registerExpandedTabCandidate(
  read: () => IExpandTabCandidateState | undefined,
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
    (request.candidate === 'trading' ||
      request.candidate === 'idle' ||
      (request.tabIds?.length === 1 &&
        (request.candidate === 'earn' ||
          isWalletExpandTabTarget(request.candidate)))) &&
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

function getLookupResponse(id: unknown, request: IExpandTabLookupRequest) {
  if (!isEligibleTabId(id, request)) return undefined;
  const candidate = getCandidate();
  if (typeof candidate === 'object') {
    if (candidate.candidate === request.candidate) {
      // The identity goes only to the requester, never in the broadcast query.
      return { id, identity: candidate.identity };
    }
  } else if (candidate === request.candidate) {
    return id;
  }
  return undefined;
}

export async function setupExpandedTabLookup() {
  if (lookupInstalled) return;
  lookupInstalled = true;

  chrome.runtime.onMessage.addListener(
    (message: unknown, sender, sendResponse) => {
      if (
        sender.id === chrome.runtime.id &&
        !sender.tab &&
        isLookupRequest(message)
      ) {
        const response = getLookupResponse(rendererTabId, message);
        if (response !== undefined) sendResponse(response);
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
      if (!isLookupRequest(message)) return;
      const candidate = getCandidate();
      if (
        message.candidate !==
        (typeof candidate === 'object' ? candidate.candidate : candidate)
      )
        return;
      void getRendererTabId()
        .then((id) => {
          if (disconnected) return;
          const response = getLookupResponse(id, message);
          if (response !== undefined) port.postMessage(response);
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

export async function isExpandedWalletTab(
  tabId: number,
  candidate: 'idle' | ITargetedExpandTabCandidate,
  identity?: string,
) {
  return (
    (await findExpandedTabCandidate(
      [candidate],
      [tabId],
      undefined,
      identity,
    )) === tabId
  );
}

function getMatchingTabId(
  response: unknown,
  request: IExpandTabLookupRequest,
  identity: string | undefined,
) {
  if (identity === undefined) {
    return isEligibleTabId(response, request) ? response : undefined;
  }
  if (!response || typeof response !== 'object') return undefined;
  const reply = response as { id?: unknown; identity?: unknown };
  return reply.identity === identity && isEligibleTabId(reply.id, request)
    ? reply.id
    : undefined;
}

function retryExpandedTabLookup(
  request: IExpandTabLookupRequest,
  identity: string | undefined,
) {
  return new Promise<number | undefined>((resolve, reject) => {
    const port = chrome.runtime.connect({ name: EXPANDED_TAB_LOOKUP });
    const timer = setTimeout(() => finish(), EXPANDED_TAB_LOOKUP_RETRY_MS);
    let finished = false;
    function finish(id?: number, failed = false) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (failed) reject(new Error('Expanded tab lookup failed'));
      else resolve(id);
      port.disconnect();
    }
    port.onDisconnect.addListener(() => {
      // Without a receiver Chrome sets lastError. A clean disconnect may be
      // from just one of several receiving contexts.
      const lastError = chrome.runtime.lastError;
      if (lastError) {
        finish(
          undefined,
          lastError.message !== NO_RECEIVER &&
            lastError.message !== NO_RESPONSE,
        );
      }
    });
    port.onMessage.addListener((response: unknown) => {
      const id = getMatchingTabId(response, request, identity);
      if (id !== undefined) finish(id);
    });
    try {
      port.postMessage(request);
    } catch {
      finish(undefined, true);
    }
  });
}

async function findExpandedTabCandidate(
  candidates: IExpandTabCandidate[],
  tabIds: number[] | undefined,
  walletTabId?: number,
  identity?: string,
) {
  let reportedFailure = false;
  const reportFailure = () => {
    if (reportedFailure) return;
    reportedFailure = true;
    defaultLogger.app.router.extensionExpandTabFallback({
      step: 'lookup',
      reason: 'renderer-message-failed',
    });
  };
  for (const candidate of candidates) {
    const request: IExpandTabLookupRequest = {
      type: EXPANDED_TAB_LOOKUP,
      candidate,
      tabIds,
      walletTabId,
    };
    try {
      const id: unknown = await chrome.runtime
        .sendMessage(request)
        .catch((error: unknown) => {
          if (error instanceof Error && error.message === NO_RESPONSE) {
            return undefined;
          }
          throw error;
        });
      const match = getMatchingTabId(id, request, identity);
      if (match !== undefined) return match;
    } catch (error) {
      if (error instanceof Error && error.message === NO_RECEIVER) {
        return undefined;
      }
      reportFailure();
      return undefined;
    }
    try {
      const recovered = await retryExpandedTabLookup(request, identity);
      if (recovered !== undefined) return recovered;
    } catch {
      reportFailure();
    }
  }
  return undefined;
}
