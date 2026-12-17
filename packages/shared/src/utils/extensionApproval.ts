import { OneKeyLocalError } from '../errors';

const REQUEST = 'onekey:read-standalone-approval';

// The background and the standalone UI have separate heaps. Never put the
// approval in navigation history, extension storage or a broadcast message.
export async function openApprovalWindow(
  query: string,
  create: (approvalId: string) => Promise<chrome.windows.Window>,
) {
  const approvalId = globalThis.crypto.randomUUID();
  const opening = create(approvalId);
  const page = chrome.runtime.getURL('/ui-standalone-window.html');
  return new Promise<chrome.windows.Window>((resolve, reject) => {
    let active = true;
    let windowId: number | undefined;
    const timeout = setTimeout(fail, 30_000);

    function cleanup() {
      active = false;
      clearTimeout(timeout);
      chrome.runtime.onMessage.removeListener(receive);
      chrome.windows.onRemoved.removeListener(removed);
    }

    function fail() {
      cleanup();
      reject(new OneKeyLocalError('Approval window unavailable'));
    }

    function removed(id: number) {
      if (id === windowId) fail();
    }

    function receive(
      message: { type?: unknown; approvalId?: unknown } | null,
      sender: chrome.runtime.MessageSender,
      respond: (value: string) => void,
    ) {
      if (
        message?.type !== REQUEST ||
        message.approvalId !== approvalId ||
        sender.id !== chrome.runtime.id ||
        sender.frameId !== 0 ||
        sender.url?.split('#')[0] !== page ||
        sender.tab?.windowId === undefined
      ) {
        return false;
      }
      void opening
        .then((win) => {
          if (!active || win.id !== sender.tab?.windowId) return;
          cleanup();
          respond(query);
          resolve(win);
        })
        .catch(fail);
      return true;
    }

    chrome.runtime.onMessage.addListener(receive);
    chrome.windows.onRemoved.addListener(removed);
    void opening
      .then((win) => {
        windowId = win.id;
        if (windowId === undefined) fail();
      })
      .catch((error: unknown) => {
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
