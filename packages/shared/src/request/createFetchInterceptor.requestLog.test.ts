import { INVOICE } from '@onekeyhq/shared/src/utils/lnUrlUtils.testFixtures';

import { checkRequestIsOneKeyDomain } from './Interceptor';
import requestHelper from './requestHelper';

import type { AxiosStatic } from 'axios';

const mockLogLines: string[] = [];

jest.mock('../logger/extensions', () => {
  const write = (line: string) => {
    mockLogLines.push(line);
  };
  return {
    getLoggerExtension: () => ({
      debug: write,
      info: write,
      warn: write,
      error: write,
    }),
  };
});

// As in a release build: every scene writes to the local log.
jest.mock('../logger/loggerConfig', () => ({
  loggerConfig: {
    isReady: true,
    shouldLog: () => true,
    colorfulLog: false,
    highlightDurationGt: '100',
  },
}));

jest.mock('./availabilityAggregator', () => ({
  recordAvailabilityOutcome: jest.fn(),
}));

jest.mock('./requestHelper', () => ({
  __esModule: true,
  default: {
    checkIsOneKeyDomain: jest.fn(async () => true),
    getDevSettingsPersistAtom: jest.fn(async () => ({
      enabled: false,
      settings: {},
    })),
  },
}));

jest.mock('./Interceptor', () => ({
  HEADER_REQUEST_ID_KEY: 'x-onekey-request-id',
  checkRequestIsOneKeyDomain: jest.fn(async () => true),
  getRequestHeaders: jest.fn(async () => ({
    'x-onekey-request-id': 'request-1',
  })),
}));

jest.mock('../locale/appLocale', () => ({
  appLocale: { intl: { formatMessage: ({ id }: { id: string }) => id } },
}));

jest.mock('../utils/systemTimeUtils', () => ({
  __esModule: true,
  default: { handleServerResponseDate: async () => undefined },
}));

jest.mock('../modules/NetworkThrottle', () => ({
  __esModule: true,
  NATIVE_SLOW_4G_LATENCY_MS: 0,
  default: {
    getNetworkThrottle: jest.fn(async () => ({ enabled: false })),
    setNetworkThrottle: jest.fn(),
  },
  getNetworkThrottleRuntimeConfig: () => ({ enabled: false }),
}));

jest.mock('../storage/appStorage', () => ({
  __esModule: true,
  default: { syncStorage: { getBoolean: jest.fn() } },
}));

jest.mock('../storage/instance/devSettingSyncStorageInstance', () => ({
  devSettingSyncStorage: { getBoolean: jest.fn() },
}));

jest.mock('@onekeyhq/shared/src/eventBus/appEventBus', () => ({
  EAppEventBusNames: { RefreshNetInfo: 'RefreshNetInfo' },
  appEventBus: { emit: jest.fn() },
}));

// No timer left behind by the debounced refresh after a network failure.
jest.mock('lodash', () => ({
  ...jest.requireActual<typeof import('lodash')>('lodash'),
  debounce: <T>(fn: T) => fn,
}));

const ORIGIN = 'https://wallet.onekeytest.com';
const PATH = '/wallet/v1/account/get-account';
// A line holds the first three parts of the path of a OneKey API URL.
const LOGGED = `${ORIGIN}/wallet/v1/account`;
const TYPED_TEXT = 'typed-search-words';
// The address and the extended public key of BIP32 test vector 1 (m), both
// published test values.
const ADDRESS = '15mKKb2eos1hWa6tisdPwwDC1a5J1y9nma';
const XPUB =
  'xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8';
const QUERY = `keywords=${TYPED_TEXT}&accountAddress=${ADDRESS}&xpub=${XPUB}`;
const FRAGMENT = `fragment-${TYPED_TEXT}`;
const FULL_URL = `${ORIGIN}${PATH}?${QUERY}#${FRAGMENT}`;

// The address of a custom RPC as a user can type it, with a made-up login and
// a made-up value in the path.
const LOGIN_USER = 'rpc-user-name';
const LOGIN_PASSWORD = 'rpc-pass-word';
const LOGIN = `${LOGIN_USER}:${LOGIN_PASSWORD}`;
const RPC_HOST = 'rpc.onekey.test';
const RPC_PATH_VALUE = 'rpc-path-value';
const RPC_PATH = `/v1/${RPC_PATH_VALUE}`;
const PLACEHOLDER = '<redacted-url>';

type ILoggedUrlCase = { name: string; url: string; logged: string };
// One URL of each kind. `uriUtils.test.ts` holds the spellings of each.
const LOGGED_URL_CASES: ILoggedUrlCase[] = [
  {
    name: 'a login, a port, a query and a fragment',
    url: `http://${LOGIN}@127.0.0.1:8545${RPC_PATH}?${QUERY}#${FRAGMENT}`,
    logged: 'http://127.0.0.1:8545',
  },
  {
    name: 'a value in the path',
    url: `https://${RPC_HOST}${RPC_PATH}`,
    logged: `https://${RPC_HOST}`,
  },
  {
    name: 'a login in a URL that does not parse',
    url: `https://${LOGIN}@[${RPC_HOST}${RPC_PATH}?${QUERY}`,
    logged: PLACEHOLDER,
  },
  {
    name: 'a relative path',
    url: `${RPC_PATH}?${QUERY}#${FRAGMENT}`,
    logged: PLACEHOLDER,
  },
  {
    name: 'a data URL',
    url: `data:text/plain,${LOGIN}@${RPC_HOST}${RPC_PATH}?${QUERY}`,
    logged: 'data:',
  },
];

function parses(url: string) {
  try {
    return Boolean(new URL(url));
  } catch {
    return false;
  }
}

type IStubFetch = (resource: unknown, init?: RequestInit) => Promise<Response>;
const stubFetch = jest.fn<ReturnType<IStubFetch>, Parameters<IStubFetch>>();
let axios: AxiosStatic;

function answerWith(status: number, data: unknown): IStubFetch {
  return async () =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json' },
    });
}

function urlOf(resource: unknown) {
  if (typeof resource === 'string') return resource;
  return resource instanceof URL ? resource.href : (resource as Request).url;
}

// The text of every request log line written so far.
async function requestLogLines() {
  // The logger writes a line on a later timer turn.
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
  return mockLogLines
    .filter((line) => line.startsWith('app => network => '))
    .map((line) => line.replace(/^.*? : {2}\["(.*)"\]$/u, '$1'));
}

// The request left with its query, and no line of any scene holds a part of it.
function expectTheQueryOnlyInTheRequest() {
  expect(stubFetch).toHaveBeenCalledTimes(1);
  const sentUrl = urlOf(stubFetch.mock.calls[0][0]);
  expect(sentUrl).toContain(`${PATH}?`);
  expect(sentUrl).toContain(`keywords=${TYPED_TEXT}`);
  expect(sentUrl).toContain(`accountAddress=${ADDRESS}`);
  expect(sentUrl).toContain(`xpub=${XPUB}`);
  const log = mockLogLines.join('\n');
  expect(log).not.toContain(TYPED_TEXT);
  expect(log).not.toContain(ADDRESS);
  expect(log).not.toContain(XPUB);
  expect(log).not.toContain('?');
  expect(log).not.toContain('#');
}

// No line of any scene holds a part of the login, the path, the query or the
// fragment.
function expectOnlyTheHostInTheLog() {
  const log = mockLogLines.join('\n');
  expect(log).not.toContain(RPC_PATH_VALUE);
  expect(log).not.toContain(LOGIN_USER);
  expect(log).not.toContain(LOGIN_PASSWORD);
  expect(log).not.toContain(TYPED_TEXT);
  expect(log).not.toContain(ADDRESS);
  expect(log).not.toContain(XPUB);
}

describe('the request log of a request whose URL holds a query', () => {
  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    // The extension's background has no XMLHttpRequest: axios sends through
    // the XHR shim, and so through the app's fetch and its log lines as well.
    Reflect.deleteProperty(globalThis, 'XMLHttpRequest');
    await import('../polyfills/xhrShim/xhrShimV1');
    globalThis.fetch = stubFetch as unknown as typeof fetch;
    await import('./fetchInterceptor');
    axios = (await import('axios')).default;
    await import('./axiosInterceptor');
  });

  beforeEach(() => {
    mockLogLines.length = 0;
    stubFetch.mockReset();
  });

  describe.each([
    ['a string', () => FULL_URL],
    ['a URL', () => new URL(FULL_URL)],
    ['a Request', () => new Request(FULL_URL)],
  ])('sent with fetch as %s', (_kind, createResource) => {
    it('holds the origin and three path parts in the start and the end line of an answer with HTTP 200', async () => {
      stubFetch.mockImplementation(answerWith(200, { code: 0 }));
      const resource = createResource();

      const response = await fetch(resource);

      expect(response.status).toBe(200);
      expect(await requestLogLines()).toEqual([
        `fetch:GET:${LOGGED}, requestId: request-1`,
        `fetch:GET:${LOGGED}:200, requestId: request-1, responseCode: 0, errorMessage: `,
      ]);
      // The transport gets what the caller passed.
      expect(stubFetch.mock.calls[0][0]).toBe(resource);
      expectTheQueryOnlyInTheRequest();
    });
  });

  it('holds the origin and three path parts in the end line of an answer with HTTP 404', async () => {
    stubFetch.mockImplementation(answerWith(404, { code: 0 }));

    const response = await fetch(FULL_URL);

    expect(response.status).toBe(404);
    expect(await requestLogLines()).toEqual([
      `fetch:GET:${LOGGED}, requestId: request-1`,
      `fetch:GET:${LOGGED}:404, requestId: request-1, responseCode: 0, errorMessage: `,
    ]);
    expectTheQueryOnlyInTheRequest();
  });

  describe('sent with Axios by a caller that writes the query into the URL', () => {
    const send = () =>
      axios
        .create({ baseURL: ORIGIN })
        .get(`${PATH}?${QUERY}#${FRAGMENT}`)
        .catch(() => undefined);

    it('holds the origin and three path parts in the lines of Axios and of fetch', async () => {
      stubFetch.mockImplementation(answerWith(200, { code: 0, data: [] }));

      await send();

      expect(await requestLogLines()).toEqual([
        `axios:get:${LOGGED}, requestId: request-1`,
        `fetch:GET:${LOGGED}, requestId: request-1`,
        `fetch:GET:${LOGGED}:200, requestId: request-1, responseCode: 0, errorMessage: `,
        `axios:get:${LOGGED}:200, requestId: request-1, responseCode: 0, errorMessage: `,
      ]);
      expectTheQueryOnlyInTheRequest();
    });

    it('holds the origin and three path parts in the error line of Axios for an answer with HTTP 400', async () => {
      stubFetch.mockImplementation(
        answerWith(400, { code: 4000, message: 'bad request' }),
      );

      await send();

      expect(await requestLogLines()).toEqual([
        `axios:get:${LOGGED}, requestId: request-1`,
        `fetch:GET:${LOGGED}, requestId: request-1`,
        `fetch:GET:${LOGGED}:400, requestId: request-1, responseCode: 0, errorMessage: `,
        `axios:get:${LOGGED}:400, requestId: request-1, responseCode: 4000, errorMessage: `,
      ]);
      expectTheQueryOnlyInTheRequest();
    });
  });

  // The interceptors pass the URL as given. The transport reads `\` as `/`, and so
  // must the log scene.
  it('holds no invoice when the decode route is given with a backslash', async () => {
    stubFetch.mockImplementation(answerWith(200, { code: 0, data: {} }));
    const origin = 'https://lightning.onekeytest.com';
    const path = `/invoices\\decode/${INVOICE}?${QUERY}`;
    const logged = `${origin}/invoices/decode`;

    await fetch(`${origin}${path}`);
    await axios.create({ baseURL: origin }).get(path);

    expect(await requestLogLines()).toEqual([
      `fetch:GET:${logged}`,
      `fetch:GET:${logged}:200`,
      `axios:get:${logged}`,
      `fetch:GET:${logged}`,
      `fetch:GET:${logged}:200`,
      `axios:get:${logged}:200`,
    ]);
  });

  // A custom RPC is not a OneKey service, and its address can hold a login.
  describe('sent to another service, with a URL that can hold a login', () => {
    const ANSWER = { jsonrpc: '2.0', id: 0, result: '0x1' };
    // Chromium's wording for a URL with a login, in a service worker.
    const REFUSAL =
      "Failed to execute 'fetch' on 'WorkerGlobalScope': Request cannot be constructed from a URL that includes credentials: ";
    const [{ url: LOGIN_URL, logged: LOGIN_URL_LOGGED }] = LOGGED_URL_CASES;
    // As Expo's fetch words a URL that `java.net.URL` refuses on Android, with
    // the authority that the parser names. The lines around the parser's
    // message are read in the sources of Expo; no device ran this.
    const androidRefusal = (authority: string) =>
      new Error(
        [
          "fetch failed: Call to function 'NativeRequest.start' has been rejected.",
          '→ Caused by: The 2nd argument cannot be cast to type class java.net.URL (received class java.lang.String)',
          `→ Caused by: java.net.MalformedURLException: Invalid authority field: ${authority}`,
        ].join('\n'),
      );
    // As JsonRPCRequest sends the check of a custom RPC.
    const post = (url: string) =>
      axios({ url, method: 'POST', data: '{}' }).catch(() => undefined);

    beforeEach(() => {
      jest.mocked(checkRequestIsOneKeyDomain).mockResolvedValue(false);
      jest.mocked(requestHelper.checkIsOneKeyDomain).mockResolvedValue(false);
    });

    afterEach(() => {
      jest.mocked(checkRequestIsOneKeyDomain).mockResolvedValue(true);
      jest.mocked(requestHelper.checkIsOneKeyDomain).mockResolvedValue(true);
    });

    describe.each([
      ['a string', LOGGED_URL_CASES, (url: string) => url],
      [
        'a URL',
        LOGGED_URL_CASES.filter(({ url }) => parses(url)),
        (url: string) => new URL(url),
      ],
      [
        // React Native's Request keeps the text it was given, where a
        // browser's refuses a login and resolves the rest.
        'a Request that keeps the URL as given',
        LOGGED_URL_CASES,
        (url: string) => ({ url }) as Request,
      ],
    ])('with fetch as %s', (_kind, cases, createResource) => {
      it.each(cases)('holds $logged for $name', async ({ url, logged }) => {
        stubFetch.mockImplementation(answerWith(200, ANSWER));
        const resource = createResource(url);

        await fetch(resource);

        expect(await requestLogLines()).toEqual([
          `fetch:GET:${logged}, requestId: `,
          `fetch:GET:${logged}:200, requestId: , responseCode: 0, errorMessage: `,
        ]);
        // The transport gets what the caller passed.
        expect(stubFetch).toHaveBeenCalledTimes(1);
        expect(stubFetch.mock.calls[0][0]).toBe(resource);
        expectOnlyTheHostInTheLog();
      });
    });

    it.each(LOGGED_URL_CASES)(
      'with Axios holds $logged for $name',
      async ({ url, logged }) => {
        stubFetch.mockImplementation(answerWith(200, ANSWER));

        await post(url);

        expect(await requestLogLines()).toEqual([
          `axios:post:${logged}, requestId: `,
          `fetch:POST:${logged}, requestId: `,
          `fetch:POST:${logged}:200, requestId: , responseCode: 0, errorMessage: `,
          `axios:post:${logged}:200, requestId: , responseCode: 0, errorMessage: `,
        ]);
        // The transport gets what the caller passed.
        expect(stubFetch.mock.calls.map(([resource]) => resource)).toEqual([
          url,
        ]);
        expectOnlyTheHostInTheLog();
      },
    );

    it('holds the host alone in the error line of Axios for an answer with HTTP 401', async () => {
      stubFetch.mockImplementation(
        answerWith(401, { code: 4010, message: 'unauthorized' }),
      );

      await post(LOGIN_URL);

      expect(await requestLogLines()).toEqual([
        `axios:post:${LOGIN_URL_LOGGED}, requestId: `,
        `fetch:POST:${LOGIN_URL_LOGGED}, requestId: `,
        `fetch:POST:${LOGIN_URL_LOGGED}:401, requestId: , responseCode: 0, errorMessage: `,
        `axios:post:${LOGIN_URL_LOGGED}:401, requestId: , responseCode: 4010, errorMessage: `,
      ]);
      expect(stubFetch.mock.calls[0][0]).toBe(LOGIN_URL);
      expectOnlyTheHostInTheLog();
    });

    it('holds the host of a URL that axios refuses to send', async () => {
      await expect(
        axios({ url: `https:${LOGIN}@${RPC_HOST}${RPC_PATH}`, method: 'POST' }),
      ).rejects.toMatchObject({ code: 'ERR_INVALID_URL' });

      expect(await requestLogLines()).toEqual([
        `axios:post:https://${RPC_HOST}, requestId: `,
      ]);
      expect(stubFetch).not.toHaveBeenCalled();
      expectOnlyTheHostInTheLog();
    });

    // The error line of a failed fetch holds fixed words only, never the
    // message of the engine.
    it('holds the name of the error when its message names the whole URL', async () => {
      const failure = new TypeError(`${REFUSAL}${LOGIN_URL}`);
      stubFetch.mockRejectedValue(failure);

      await expect(fetch(LOGIN_URL)).rejects.toBe(failure);

      expect(await requestLogLines()).toEqual([
        `fetch:GET:${LOGIN_URL_LOGGED}, requestId: `,
        `fetch:GET:${LOGIN_URL_LOGGED}:-1, requestId: , responseCode: 0, errorMessage: TypeError`,
      ]);
      // The caller still gets the engine's own message.
      expect(failure.message).toContain(`${LOGIN}@`);
      expectOnlyTheHostInTheLog();
    });

    it('holds no code of the error that is text', async () => {
      const failure = Object.assign(new TypeError(`${REFUSAL}${LOGIN_URL}`), {
        code: `ERR_FAILED ${LOGIN_URL}`,
      });
      stubFetch.mockRejectedValue(failure);

      await expect(fetch(LOGIN_URL)).rejects.toBe(failure);

      expect(await requestLogLines()).toEqual([
        `fetch:GET:${LOGIN_URL_LOGGED}, requestId: `,
        `fetch:GET:${LOGIN_URL_LOGGED}:, requestId: , responseCode: 0, errorMessage: TypeError`,
      ]);
      expectOnlyTheHostInTheLog();
    });

    it('holds the name of the error when its message names a part of the URL', async () => {
      // A tab between an IPv6 host and its port. The URL parser of the log
      // removes it. `java.net.URL`, which gets the URL from Expo's fetch on
      // Android, refuses it and names the login: Java 17's parser ran this
      // URL, and Android 35 has the same code.
      const url = `https://${LOGIN}@[::1]\t:8545${RPC_PATH}?${QUERY}`;
      const logged = 'https://[::1]:8545';
      const failure = androidRefusal(`${LOGIN}@[::1]\t:8545`);
      stubFetch.mockRejectedValue(failure);

      await expect(fetch(url)).rejects.toBe(failure);

      expect(await requestLogLines()).toEqual([
        `fetch:GET:${logged}, requestId: `,
        `fetch:GET:${logged}:-1, requestId: , responseCode: 0, errorMessage: Error`,
      ]);
      expect(failure.message).toContain(`${LOGIN}@`);
      expectOnlyTheHostInTheLog();
    });

    it('holds the token of a known cause after the name of the error', async () => {
      // As Expo's fetch words a host that Android cannot resolve, read in the
      // sources of Expo; no device ran this.
      const failure = new Error(
        `fetch failed: java.net.UnknownHostException: Unable to resolve host "${RPC_HOST}": No address associated with hostname`,
      );
      const token = 'unknownhost';
      stubFetch.mockRejectedValue(failure);

      await expect(
        fetch(`https://${LOGIN}@${RPC_HOST}${RPC_PATH}`),
      ).rejects.toBe(failure);

      expect(await requestLogLines()).toEqual([
        `fetch:GET:https://${RPC_HOST}, requestId: `,
        `fetch:GET:https://${RPC_HOST}:-1, requestId: , responseCode: 0, errorMessage: Error: ${token}`,
      ]);
      expectOnlyTheHostInTheLog();
    });

    it('holds the name alone when the URL holds a word of a known cause', async () => {
      // `dns` is a word of the cause table, here in the login that
      // `java.net.URL` names. No name lookup failed.
      const login = `dns-${LOGIN}`;
      const logged = 'https://[::1]:8545';
      const failure = androidRefusal(`${login}@[::1]\t:8545`);
      stubFetch.mockRejectedValue(failure);

      await expect(
        fetch(`https://${login}@[::1]\t:8545${RPC_PATH}`),
      ).rejects.toBe(failure);

      expect(await requestLogLines()).toEqual([
        `fetch:GET:${logged}, requestId: `,
        `fetch:GET:${logged}:-1, requestId: , responseCode: 0, errorMessage: Error`,
      ]);
      expectOnlyTheHostInTheLog();
    });

    it('holds the host alone in the lines of a custom RPC check that the extension background refuses to send', async () => {
      stubFetch.mockImplementation(async (resource) => {
        throw new TypeError(`${REFUSAL}${urlOf(resource)}`);
      });

      await post(LOGIN_URL);

      expect(await requestLogLines()).toEqual([
        `axios:post:${LOGIN_URL_LOGGED}, requestId: `,
        `fetch:POST:${LOGIN_URL_LOGGED}, requestId: `,
        `fetch:POST:${LOGIN_URL_LOGGED}:-1, requestId: , responseCode: 0, errorMessage: TypeError`,
      ]);
      expect(stubFetch.mock.calls[0][0]).toBe(LOGIN_URL);
      expectOnlyTheHostInTheLog();
    });
  });
});
