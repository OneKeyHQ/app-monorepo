import { createMessengerClient } from './messengerClient';
import { parseIntercomOpen } from './messengerModels';

jest.mock('../../errors', () => ({ OneKeyLocalError: Error }));
jest.mock('../../utils/miscUtils', () => ({
  generateUUID: () => 'request-id',
}));
const originalFetch = globalThis.fetch;
const fetchMock = jest.fn(
  async (_url: string, _options?: RequestInit) =>
    new Response(JSON.stringify({ user: { id: 'A' }, id: '42', cards: [] })),
);
beforeEach(() => {
  fetchMock
    .mockReset()
    .mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ user: { id: 'A' }, id: '42', cards: [] }),
        ),
    );
  globalThis.fetch = fetchMock as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});
const client = () =>
  createMessengerClient({
    appId: 'test',
    assertCurrent: async () => {},
    getIdentity: async () => ({ token: 'test-jwt' }),
    getLanguage: () => 'en',
    loadVisitor: async () => undefined,
    saveVisitor: async () => {},
    onUnread: () => {},
  });
it('coalesces concurrent initialization and encodes a stable message id for retries', async () => {
  const api = client();
  await Promise.all([api.boot(), api.boot()]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await api.api.createConversation({
    open: parseIntercomOpen({ new_conversation: { cta: { text: 'Send' } } }),
    message: {
      clientId: 'message-id',
      blocks: [{ type: 'paragraph', text: 'test' }],
    },
  });
  const body = new URLSearchParams(String(fetchMock.mock.calls[1][1]?.body));
  expect(body.get('Idempotency-Key')).toBe('message-id');
  expect(JSON.parse(body.get('blocks') || '[]')).toEqual([
    { type: 'paragraph', text: 'test' },
  ]);
  expect(fetchMock.mock.calls[1][1]?.credentials).toBe('omit');
});
it('never automatically retries an unacknowledged send', async () => {
  const api = client();
  await api.boot();
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  await expect(
    api.api.createConversation({
      open: parseIntercomOpen({ new_conversation: { cta: { text: 'Send' } } }),
      message: { clientId: 'message-id', blocks: [] },
    }),
  ).rejects.toThrow('offline');
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
it.each(['https://example.com', '../messages', 'conversations/../1', 'admins'])(
  'rejects ids outside the conversation contract: %s',
  async (path) => {
    const api = client();
    await api.boot();
    await expect(api.api.getConversation(path)).rejects.toThrow(
      'Invalid support conversation',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  },
);
it('does not expose response bodies containing credentials in errors', async () => {
  fetchMock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({ errors: [{ message: 'secret-test-token' }] }),
      { status: 401 },
    ),
  );
  await expect(client().boot()).rejects.toThrow('Support request failed (401)');
});

it('refreshes authentication on an explicit retry after expiry without replaying the failed mutation', async () => {
  const api = client();
  await api.boot();
  fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 }));
  await expect(
    api.api.createConversation({
      open: parseIntercomOpen({ new_conversation: { cta: { text: 'Send' } } }),
      message: { clientId: 'stable-id', blocks: [] },
    }),
  ).rejects.toThrow('(401)');
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await api.api.createConversation({
    open: parseIntercomOpen({ new_conversation: { cta: { text: 'Send' } } }),
    message: { clientId: 'stable-id', blocks: [] },
  });
  expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    '/messenger/web/ping',
    '/messenger/web/messages',
    '/messenger/web/ping',
    '/messenger/web/messages',
  ]);
});

it('preserves support request context once per client without exposing it in a URL', async () => {
  const api = client();
  const metadata = { instanceId: 'test-install', requestId: 'test-order' };
  await Promise.all([api.setContext(metadata), api.setContext(metadata)]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const [url, options] = fetchMock.mock.calls[1];
  expect(url).toBe('https://api-iam.intercom.io/messenger/web/events');
  expect(
    JSON.parse(
      new URLSearchParams(String(options?.body)).get('event_list') || '{}',
    ),
  ).toEqual({ data: [{ event_name: 'client info', metadata }] });
});

it('drops an expired anonymous session from memory and storage before refreshing', async () => {
  const now = 1_700_000_000_000;
  const time = jest.spyOn(Date, 'now').mockReturnValue(now);
  const visitor = {
    anonymousId: 'old-visitor',
    anonymousSession: 'old-session',
    expiresAt: now + 120_000,
  };
  const saveVisitor = jest.fn(async () => {});
  const api = createMessengerClient({
    appId: 'test',
    assertCurrent: async () => {},
    getIdentity: async () => ({}),
    getLanguage: () => 'en',
    loadVisitor: async () => visitor,
    saveVisitor,
    onUnread: () => {},
  });
  fetchMock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        user: { id: 'old', anonymous_id: visitor.anonymousId },
        anonymous_session: visitor.anonymousSession,
        session_expiry: visitor.expiresAt / 1000,
      }),
    ),
  );
  await api.boot();
  expect(
    new URLSearchParams(String(fetchMock.mock.calls[0][1]?.body)).get(
      'anonymous_session',
    ),
  ).toBe('old-session');
  time.mockReturnValue(visitor.expiresAt);
  fetchMock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        user: { id: 'new', anonymous_id: 'new-visitor' },
        anonymous_session: 'new-session',
        session_expiry: (now + 3_600_000) / 1000,
      }),
    ),
  );
  await api.api.getHome();
  const ping = new URLSearchParams(String(fetchMock.mock.calls[1][1]?.body));
  expect(ping.has('anonymous_session')).toBe(false);
  expect(JSON.parse(ping.get('user_data') || '{}')).toEqual({
    language_override: 'en',
  });
  expect(saveVisitor).toHaveBeenLastCalledWith({
    anonymousId: 'new-visitor',
    anonymousSession: 'new-session',
    expiresAt: now + 3_600_000,
  });
  expect(
    new URLSearchParams(String(fetchMock.mock.calls[2][1]?.body)).get(
      'anonymous_session',
    ),
  ).toBe('new-session');
});

it('keeps the visitor of a pending boot provisional, so no other call talks as it early', async () => {
  const now = 1_700_000_000_000;
  const time = jest.spyOn(Date, 'now').mockReturnValue(now);
  const own = {
    anonymousId: 'own-visitor',
    anonymousSession: 'own-session',
    expiresAt: now + 120_000,
  };
  const replacement = {
    anonymousId: 'next-visitor',
    anonymousSession: 'next-session',
    expiresAt: now + 3_600_000,
  };
  let stored = own;
  const api = createMessengerClient({
    appId: 'test',
    assertCurrent: async () => {},
    getIdentity: async () => ({}),
    getLanguage: () => 'en',
    loadVisitor: async () => stored,
    saveVisitor: async () => {},
    onUnread: () => {},
  });
  fetchMock.mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        user: { id: 'own', anonymous_id: own.anonymousId },
        anonymous_session: own.anonymousSession,
        session_expiry: own.expiresAt / 1000,
      }),
    ),
  );
  await api.boot();
  // Within a minute of its expiry the visitor is renewed although the last
  // boot is recent, and another window has saved a replacement meanwhile.
  time.mockReturnValue(own.expiresAt - 30_000);
  stored = replacement;
  let releasePing!: (response: Response) => void;
  fetchMock
    .mockImplementation(
      async () =>
        new Response(JSON.stringify({ conversations: [], cards: [] })),
    )
    .mockImplementationOnce(
      () =>
        new Promise<Response>((done) => {
          releasePing = done;
        }),
    );
  const home = api.api.getHome();
  await new Promise<void>((done) => setImmediate(done));
  const inbox = api.api.listConversations();
  await new Promise<void>((done) => setImmediate(done));
  // Only the renewing ping talks as the replacement while the boot is pending.
  expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    '/messenger/web/ping',
    '/messenger/web/ping',
  ]);
  expect(
    new URLSearchParams(String(fetchMock.mock.calls[1][1]?.body)).get(
      'anonymous_session',
    ),
  ).toBe('next-session');
  releasePing(
    new Response(
      JSON.stringify({
        user: { id: 'next', anonymous_id: replacement.anonymousId },
        anonymous_session: replacement.anonymousSession,
        session_expiry: replacement.expiresAt / 1000,
      }),
    ),
  );
  await Promise.all([home, inbox]);
  expect(
    fetchMock.mock.calls
      .slice(2)
      .map(([url]) => new URL(url).pathname)
      .toSorted(),
  ).toEqual(['/messenger/web/conversations', '/messenger/web/home']);
});

describe('after a language change', () => {
  const visitor = {
    anonymousId: 'own-visitor',
    anonymousSession: 'own-session',
    expiresAt: 9_999_999_999_000,
  };
  const sent = () =>
    fetchMock.mock.calls.map(([url, options]) => {
      const body = new URLSearchParams(String(options?.body));
      const user = JSON.parse(body.get('user_data') || '{}') as {
        language_override: string;
        anonymous_id: string;
      };
      return {
        path: new URL(url).pathname.replace('/messenger/web/', ''),
        language: user.language_override,
        visitor: user.anonymous_id,
      };
    });
  let language: string;
  const create = () =>
    createMessengerClient({
      appId: 'test',
      assertCurrent: async () => {},
      getIdentity: async () => ({}),
      getLanguage: () => language,
      loadVisitor: async () => visitor,
      saveVisitor: async () => {},
      onUnread: () => {},
    });
  const pong = () =>
    new Response(
      JSON.stringify({
        user: { id: 'own', anonymous_id: visitor.anonymousId },
        anonymous_session: visitor.anonymousSession,
        session_expiry: visitor.expiresAt / 1000,
        cards: [],
      }),
    );
  beforeEach(() => {
    language = 'zh-CN';
    fetchMock.mockImplementation(async () => pong());
  });

  it('asks for the new language as the same visitor, on a new session object', async () => {
    const messenger = create();
    await messenger.boot();
    const chinese = messenger.api;
    await chinese.getHome();
    language = 'en';
    expect(messenger.getLanguage()).toBe('zh-CN');
    await messenger.boot();
    expect(messenger.getLanguage()).toBe('en');
    expect(messenger.api).not.toBe(chinese);
    await messenger.api.getHome();
    // A screen that still holds the previous object keeps working.
    await chinese.refreshUnread();
    expect(sent()).toEqual([
      { path: 'ping', language: 'zh-CN', visitor: 'own-visitor' },
      { path: 'home', language: 'zh-CN', visitor: 'own-visitor' },
      { path: 'ping', language: 'en', visitor: 'own-visitor' },
      { path: 'home', language: 'en', visitor: 'own-visitor' },
      { path: 'conversations/unread', language: 'en', visitor: 'own-visitor' },
    ]);
  });

  it('does not settle for a boot that started in the previous language', async () => {
    const messenger = create();
    let releasePing!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((done) => {
          releasePing = done;
        }),
    );
    const booting = messenger.boot();
    await new Promise<void>((done) => setImmediate(done));
    language = 'en';
    const home = messenger.api.getHome();
    releasePing(pong());
    await Promise.all([booting, home]);
    expect(sent()).toEqual([
      { path: 'ping', language: 'zh-CN', visitor: 'own-visitor' },
      { path: 'ping', language: 'en', visitor: 'own-visitor' },
      { path: 'home', language: 'en', visitor: 'own-visitor' },
    ]);
  });

  it('waits for a boot in another language when the app has switched back meanwhile', async () => {
    const messenger = create();
    await messenger.boot();
    let releasePing!: (response: Response) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((done) => {
          releasePing = done;
        }),
    );
    language = 'en';
    const switching = messenger.boot();
    await new Promise<void>((done) => setImmediate(done));
    language = 'zh-CN';
    const back = messenger.boot().then(() => messenger.api);
    await new Promise<void>((done) => setImmediate(done));
    releasePing(pong());
    await switching;
    // The session handed out is the one that stays current.
    expect(await back).toBe(messenger.api);
    expect(messenger.getLanguage()).toBe('zh-CN');
    await messenger.api.getHome();
    expect(sent().map((request) => [request.path, request.language])).toEqual([
      ['ping', 'zh-CN'],
      ['ping', 'en'],
      ['ping', 'zh-CN'],
      ['home', 'zh-CN'],
    ]);
  });
});
