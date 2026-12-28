/** @jest-environment jsdom */

import { runInNewContext } from 'node:vm';

import {
  TRANSLATE_REQUEST_CHECK_TYPE,
  createTranslateRequestCheckScript,
} from './translateBridge';

type ITranslateInjectApi = {
  start: (lang: string, mode: string, session: string) => void;
  stop: () => void;
  restore: () => void;
  isRequestPending: (id: string, session: string) => boolean;
};

type ITranslateRequest = {
  type: string;
  id: string;
  sessionId: string;
  texts: string[];
};

const BATCH_DELAY_MS = 200;

const postMessage = jest.fn();
let translator: ITranslateInjectApi | undefined;

// The script is an IIFE that guards itself per page; each test loads a fresh
// copy, as a newly loaded document would.
function loadScript(): ITranslateInjectApi {
  const page = globalThis as unknown as {
    __onekeyTranslateInitialized?: boolean;
    __onekeyTranslate: ITranslateInjectApi;
  };
  delete page.__onekeyTranslateInitialized;
  jest.isolateModules(() => {
    jest.requireActual('./translateInject');
  });
  translator = page.__onekeyTranslate;
  return translator;
}

function sentRequests(): ITranslateRequest[] {
  return postMessage.mock.calls
    .map(([data]) => JSON.parse(data as string) as ITranslateRequest)
    .filter((message) => message.type === '$$ONEKEY_TRANSLATE_REQUEST');
}

function respond(message: {
  id: string;
  sessionId: string;
  translations?: string[];
  abort?: boolean;
}) {
  globalThis.dispatchEvent(
    new MessageEvent('message', {
      data: JSON.stringify({ type: '$$ONEKEY_TRANSLATE_RESPONSE', ...message }),
    }),
  );
}

async function flushMicrotasks() {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
}

describe('translateInject sessions', () => {
  let textNode: Node;
  // jest-setup.js stubs the global addEventListener; the script needs the
  // page's own one to receive the app's responses.
  const stubbedAddEventListener = globalThis.addEventListener;

  beforeAll(() => {
    delete (globalThis as unknown as { addEventListener?: unknown })
      .addEventListener;
  });

  afterAll(() => {
    globalThis.addEventListener = stubbedAddEventListener;
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    postMessage.mockReset();
    (
      globalThis as unknown as { ReactNativeWebView: unknown }
    ).ReactNativeWebView = { postMessage };
    document.body.innerHTML = '<p id="text">Hello world</p>';
    textNode = document.getElementById('text')?.firstChild as Node;
  });

  afterEach(() => {
    // Keeps the observers of this copy off the next test's document.
    translator?.stop();
    translator = undefined;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('writes back a request sent before the page followed a new session', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'session-a');
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    const [request] = sentRequests();
    expect(request).toMatchObject({
      sessionId: 'session-a',
      texts: ['Hello world'],
    });

    // The app took the load end and started another session on this document.
    translate.start('zh', 'replace', 'session-b');
    respond({
      id: request.id,
      sessionId: 'session-a',
      translations: ['你好世界'],
    });
    await flushMicrotasks();

    expect(textNode.nodeValue).toBe('你好世界');
  });

  it('sends the requests after the switch with the new session', () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'session-a');
    translate.start('zh', 'replace', 'session-b');
    jest.advanceTimersByTime(BATCH_DELAY_MS);

    expect(sentRequests()).toEqual([
      expect.objectContaining({ sessionId: 'session-b' }),
    ]);
  });

  it('drops a response of a stopped session', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'session-a');
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    const [request] = sentRequests();

    translate.stop();
    respond({
      id: request.id,
      sessionId: 'session-a',
      translations: ['你好世界'],
    });
    await flushMicrotasks();

    expect(textNode.nodeValue).toBe('Hello world');
  });

  it('drops a response whose session does not match the request', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'session-a');
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    const [request] = sentRequests();

    respond({
      id: request.id,
      sessionId: 'session-of-another-document',
      translations: ['你好世界'],
    });
    await flushMicrotasks();

    expect(textNode.nodeValue).toBe('Hello world');
  });

  it('clears an aborted batch without caching its original text as a translation', async () => {
    // jsdom lacks constructable stylesheet updates used by the spinner.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync = jest.fn();
    jest.spyOn(globalThis, 'CSSStyleSheet').mockReturnValue(sheet);
    const translate = loadScript();
    translate.start('zh', 'replace', 'session-a');
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    const [request] = sentRequests();
    expect(
      document.querySelector('[data-onekey-translate-loading]'),
    ).not.toBeNull();

    respond({ id: request.id, sessionId: 'session-a', abort: true });
    await flushMicrotasks();
    expect(textNode.nodeValue).toBe('Hello world');
    expect(
      document.querySelector('[data-onekey-translate-loading]'),
    ).toBeNull();

    // Following a new sid preserves the document cache. The same text in
    // newly added DOM must still reach the API after the earlier abort.
    translate.start('zh', 'replace', 'session-b');
    const addedText = document.createTextNode('Hello world');
    document.getElementById('text')?.appendChild(addedText);
    await flushMicrotasks();
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    const nextRequest = sentRequests()[1];
    expect(nextRequest).toMatchObject({
      sessionId: 'session-b',
      texts: ['Hello world'],
    });
    respond({
      id: nextRequest.id,
      sessionId: 'session-b',
      translations: ['你好世界'],
    });
    await flushMicrotasks();
    expect(addedText.nodeValue).toBe('你好世界');
  });

  it('ignores an abort with a mismatched sid and still accepts the billed answer', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'session-a');
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    const [request] = sentRequests();
    respond({ id: request.id, sessionId: 'session-b', abort: true });
    respond({
      id: request.id,
      sessionId: 'session-a',
      translations: ['你好世界'],
    });
    await flushMicrotasks();
    expect(textNode.nodeValue).toBe('你好世界');
  });

  it('confirms only a pending request in the current document, including a followed sid', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'session-a');
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    const [request] = sentRequests();
    translate.start('zh', 'replace', 'session-b');
    expect(translate.isRequestPending(request.id, 'session-a')).toBe(true);
    expect(translate.isRequestPending(request.id, 'session-b')).toBe(false);
    expect(translate.isRequestPending('unknown', 'session-a')).toBe(false);
    respond({ id: request.id, sessionId: 'session-a', abort: true });
    await flushMicrotasks();
    expect(translate.isRequestPending(request.id, 'session-a')).toBe(false);
  });

  it.each(['stop', 'timeout'] as const)(
    'does not confirm a request after %s',
    (end) => {
      const translate = loadScript();
      translate.start('zh', 'replace', 'session-a');
      jest.advanceTimersByTime(BATCH_DELAY_MS);
      const [request] = sentRequests();
      if (end === 'stop') translate.stop();
      else jest.advanceTimersByTime(15_000);
      expect(translate.isRequestPending(request.id, 'session-a')).toBe(false);
    },
  );

  it.each([false, true])(
    'probes the actual page context across document replacement (desktop: %s)',
    (desktop) => {
      const translate = loadScript();
      translate.start('zh', 'replace', 'session-a');
      jest.advanceTimersByTime(BATCH_DELAY_MS);
      const [request] = sentRequests();
      const receive = jest.fn();
      const bridge = desktop
        ? { console: { log: receive } }
        : { ReactNativeWebView: { postMessage: receive } };
      const script = createTranslateRequestCheckScript({
        checkId: 'check',
        requestId: request.id,
        sessionId: request.sessionId,
      });
      runInNewContext(script, { ...bridge, __onekeyTranslate: translate });
      // New document at any URL: no old script or old pending request exists.
      runInNewContext(script, bridge);
      const replies = receive.mock.calls.map(
        ([value]) =>
          JSON.parse(
            desktop
              ? String(value).replace('$$ONEKEY_TRANSLATE:', '')
              : String(value),
          ) as { type: string; id: string; pending: boolean },
      );
      expect(replies).toEqual([
        { type: TRANSLATE_REQUEST_CHECK_TYPE, id: 'check', pending: true },
        { type: TRANSLATE_REQUEST_CHECK_TYPE, id: 'check', pending: false },
      ]);
    },
  );
});

describe('translateInject restart on the same document', () => {
  // Minimal IntersectionObserver: `scrollTo` reports an element as visible to
  // the observers that are observing it, as the browser would.
  let observers: Set<FakeIntersectionObserver>;

  class FakeIntersectionObserver {
    targets = new Set<Element>();

    constructor(
      readonly callback: (
        entries: Array<{ target: Element; isIntersecting: boolean }>,
      ) => void,
    ) {
      observers.add(this);
    }

    observe(target: Element) {
      this.targets.add(target);
    }

    unobserve(target: Element) {
      this.targets.delete(target);
    }

    disconnect() {
      this.targets.clear();
      observers.delete(this);
    }
  }

  function scrollTo(id: string) {
    const target = document.getElementById(id) as Element;
    observers.forEach((observer) => {
      if (observer.targets.has(target)) {
        observer.callback([{ target, isIntersecting: true }]);
      }
    });
  }

  // Sends the queued batch and answers every request not answered yet.
  async function answerRequests(prefix: string) {
    await flushMicrotasks();
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    for (const request of sentRequests()) {
      respond({
        id: request.id,
        sessionId: request.sessionId,
        translations: request.texts.map((text) => `${prefix}:${text}`),
      });
    }
    await flushMicrotasks();
  }

  const textOf = (id: string) => document.getElementById(id)?.textContent;
  const stubbedAddEventListener = globalThis.addEventListener;
  const page = globalThis as unknown as {
    IntersectionObserver?: unknown;
    ReactNativeWebView: unknown;
    requestIdleCallback?: unknown;
  };
  let idleCallbacks: Array<() => void>;
  const originalRequestIdleCallback = page.requestIdleCallback;
  const originalIntersectionObserver = page.IntersectionObserver;

  beforeAll(() => {
    delete (globalThis as unknown as { addEventListener?: unknown })
      .addEventListener;
  });

  afterAll(() => {
    globalThis.addEventListener = stubbedAddEventListener;
    page.IntersectionObserver = originalIntersectionObserver;
    page.requestIdleCallback = originalRequestIdleCallback;
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    postMessage.mockReset();
    page.ReactNativeWebView = { postMessage };
    observers = new Set();
    page.IntersectionObserver = FakeIntersectionObserver;
    idleCallbacks = [];
    page.requestIdleCallback = (callback: () => void) =>
      idleCallbacks.push(callback);
    document.body.innerHTML =
      '<p id="top">Top text</p><p id="below">Text below the fold</p>';
  });

  afterEach(() => {
    translator?.stop();
    translator = undefined;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('translates text first scrolled to after switching engines (OK-69087)', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'ai');
    scrollTo('top');
    jest.advanceTimersByTime(BATCH_DELAY_MS);
    // AI unavailable: the app restores the page, then starts the standard
    // engine on the same document.
    const [request] = sentRequests();
    respond({ id: request.id, sessionId: 'ai', abort: true });
    await flushMicrotasks();
    translate.restore();
    translate.start('zh', 'replace', 'standard');

    scrollTo('top');
    await answerRequests('std');
    expect(textOf('top')).toBe('std:Top text');

    scrollTo('below');
    await answerRequests('std');
    expect(textOf('below')).toBe('std:Text below the fold');
  });

  it('translates a page update of a restored text after a restart', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'ai');
    scrollTo('top');
    await answerRequests('ai');
    expect(textOf('top')).toBe('ai:Top text');

    translate.restore();
    expect(textOf('top')).toBe('Top text');
    translate.start('zh', 'replace', 'standard');
    // The page changes the text before it is translated again.
    (document.getElementById('top')?.firstChild as Text).nodeValue = 'New text';
    await answerRequests('std');

    expect(textOf('top')).toBe('std:New text');
  });

  it('translates content added right before a restart', async () => {
    const translate = loadScript();
    translate.start('zh', 'replace', 'ai');
    const added = document.createElement('p');
    added.id = 'added';
    added.textContent = 'Added text';
    document.body.appendChild(added);
    await flushMicrotasks();

    // The scan of added elements waits for an idle moment: it runs after the
    // page was restored.
    expect(idleCallbacks).toHaveLength(1);
    translate.restore();
    idleCallbacks.forEach((callback) => callback());
    // The user presses the switch action a while later.
    jest.advanceTimersByTime(20_000);
    await flushMicrotasks();
    expect(sentRequests()).toHaveLength(0);
    translate.start('zh', 'replace', 'standard');

    scrollTo('added');
    await answerRequests('std');
    expect(textOf('added')).toBe('std:Added text');
  });
});
