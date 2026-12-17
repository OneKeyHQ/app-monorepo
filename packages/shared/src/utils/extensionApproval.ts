import { OneKeyLocalError } from '../errors';

const REQUEST = 'onekey:read-standalone-approval';
const APPROVAL_HANDOFF_TIMEOUT_MS = 30_000;

// The background and the standalone UI have separate heaps. Never put the
// approval in navigation history, extension storage or a broadcast message.
export async function openApprovalWindow(
  query: string,
  create: (approvalId: string) => Promise<chrome.windows.Window>,
  options?: { onWindowCreated?: (windowId: number) => void },
) {
  const approvalId = globalThis.crypto.randomUUID();
  const page = chrome.runtime.getURL('/ui-standalone-window.html');
  return new Promise<chrome.windows.Window>((resolve, reject) => {
    let active = true;
    let openedWindow: chrome.windows.Window | undefined;
    let windowId: number | undefined;
    let opening: Promise<chrome.windows.Window> | undefined;
    const closedBeforeCreateResolved = new Set<number>();
    const timeout = setTimeout(() => fail(true), APPROVAL_HANDOFF_TIMEOUT_MS);

    function cleanup() {
      active = false;
      clearTimeout(timeout);
      chrome.runtime.onMessage.removeListener(receive);
      chrome.windows.onRemoved.removeListener(removed);
    }

    function fail(closeOrphan = false) {
      if (!active) return;
      const orphanId = closeOrphan ? windowId : undefined;
      cleanup();
      if (orphanId !== undefined) {
        void Promise.resolve(chrome.windows?.remove?.(orphanId)).catch(
          () => undefined,
        );
      }
      reject(new OneKeyLocalError('Approval window unavailable'));
    }

    function removed(id: number) {
      if (!active) return;
      if (windowId === undefined) {
        closedBeforeCreateResolved.add(id);
        return;
      }
      if (id === windowId) fail();
    }

    function receive(
      message: { type?: unknown; approvalId?: unknown } | null,
      sender: chrome.runtime.MessageSender,
      respond: (value?: string) => void,
    ) {
      if (
        !active ||
        message?.type !== REQUEST ||
        message.approvalId !== approvalId ||
        sender.id !== chrome.runtime.id ||
        sender.frameId !== 0 ||
        sender.url?.split('#')[0] !== page ||
        sender.tab?.windowId === undefined
      ) {
        return false;
      }
      if (openedWindow !== undefined && windowId !== undefined) {
        if (sender.tab.windowId !== windowId) return false;
        const win = openedWindow;
        cleanup();
        respond(query);
        resolve(win);
        return false;
      }
      if (!opening) return false;
      void opening
        .then((win) => {
          if (
            !active ||
            win.id === undefined ||
            win.id !== sender.tab?.windowId ||
            closedBeforeCreateResolved.has(win.id)
          ) {
            respond(undefined);
            return;
          }
          cleanup();
          respond(query);
          resolve(win);
        })
        .catch(() => {
          respond(undefined);
          fail();
        });
      return true;
    }

    chrome.runtime.onMessage.addListener(receive);
    chrome.windows.onRemoved.addListener(removed);

    try {
      opening = create(approvalId);
    } catch (error: unknown) {
      cleanup();
      reject(error);
      return;
    }

    void opening
      .then((win) => {
        if (!active) return;
        openedWindow = win;
        windowId = win.id;
        if (
          windowId === undefined ||
          closedBeforeCreateResolved.has(windowId)
        ) {
          fail();
          return;
        }
        closedBeforeCreateResolved.clear();
        options?.onWindowCreated?.(windowId);
      })
      .catch((error: unknown) => {
        if (!active) return;
        cleanup();
        reject(error);
      });
  });
}

// A single window hosts one request. Several mounted components read it
// synchronously, so finish the handoff before rendering the navigator.
let current: { id: string; query: string } | undefined;

export async function loadStandaloneApproval(hash: string) {
  const id = new URLSearchParams(hash.split('?')[1]).get('approvalId');
  if (!id) throw new OneKeyLocalError('Missing approval ID');
  const query: unknown = await chrome.runtime.sendMessage({
    type: REQUEST,
    approvalId: id,
  });
  if (typeof query !== 'string' || !query) {
    throw new OneKeyLocalError('Approval unavailable');
  }
  current = { id, query };
}

export function getStandaloneApproval(id: string) {
  return current?.id === id ? current.query : undefined;
}
