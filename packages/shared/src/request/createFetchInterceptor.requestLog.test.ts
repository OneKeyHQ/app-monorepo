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

const ORIGIN = 'https://wallet.onekey.test';
const PATH = '/wallet/v1/account/get-account';
const TYPED_TEXT = 'typed-search-words';
// The address and the extended public key of BIP32 test vector 1 (m), both
// published test values.
const ADDRESS = '15mKKb2eos1hWa6tisdPwwDC1a5J1y9nma';
const XPUB =
  'xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8';
const QUERY = `keywords=${TYPED_TEXT}&accountAddress=${ADDRESS}&xpub=${XPUB}`;
const FRAGMENT = `fragment-${TYPED_TEXT}`;
const FULL_URL = `${ORIGIN}${PATH}?${QUERY}#${FRAGMENT}`;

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
    it.each([200, 404])(
      'holds the origin and the path in the start and the end line of an answer with HTTP %i',
      async (status) => {
        stubFetch.mockImplementation(answerWith(status, { code: 0 }));
        const resource = createResource();

        const response = await fetch(resource);

        expect(response.status).toBe(status);
        expect(await requestLogLines()).toEqual([
          `fetch:GET:${ORIGIN}${PATH}, requestId: request-1`,
          `fetch:GET:${ORIGIN}${PATH}:${status}, requestId: request-1, responseCode: 0, errorMessage: `,
        ]);
        // The transport gets what the caller passed.
        expect(stubFetch.mock.calls[0][0]).toBe(resource);
        expectTheQueryOnlyInTheRequest();
      },
    );

    it('holds the origin and the path in the error line of a request that failed on the way', async () => {
      const failure = new TypeError('Failed to fetch');
      stubFetch.mockRejectedValue(failure);
      const resource = createResource();

      await expect(fetch(resource)).rejects.toBe(failure);

      expect(await requestLogLines()).toEqual([
        `fetch:GET:${ORIGIN}${PATH}, requestId: request-1`,
        `fetch:GET:${ORIGIN}${PATH}:-1, requestId: request-1, responseCode: 0, errorMessage: Failed to fetch`,
      ]);
      expect(stubFetch.mock.calls[0][0]).toBe(resource);
      expectTheQueryOnlyInTheRequest();
    });

    it('holds no query in the error line when the message of the failure names the URL', async () => {
      // Chromium's wording for a URL it cannot parse, in a service worker.
      const wording =
        "Failed to execute 'fetch' on 'WorkerGlobalScope': Failed to parse URL from ";
      const resource = createResource();
      const failure = new TypeError(`${wording}${urlOf(resource)}`);
      stubFetch.mockRejectedValue(failure);

      await expect(fetch(resource)).rejects.toBe(failure);

      expect(await requestLogLines()).toEqual([
        `fetch:GET:${ORIGIN}${PATH}, requestId: request-1`,
        `fetch:GET:${ORIGIN}${PATH}:-1, requestId: request-1, responseCode: 0, errorMessage: ${wording}${ORIGIN}${PATH}`,
      ]);
      // The caller still gets the engine's own message.
      expect(failure.message).toContain(`?${QUERY}`);
      expectTheQueryOnlyInTheRequest();
    });
  });

  describe('sent with Axios by a caller that writes the query into the URL', () => {
    const send = () =>
      axios
        .create({ baseURL: ORIGIN })
        .get(`${PATH}?${QUERY}#${FRAGMENT}`)
        .catch(() => undefined);

    it('holds the path in the lines of Axios and the origin and the path in the lines of fetch', async () => {
      stubFetch.mockImplementation(answerWith(200, { code: 0, data: [] }));

      await send();

      expect(await requestLogLines()).toEqual([
        `axios:get:${PATH}, requestId: request-1`,
        `fetch:GET:${ORIGIN}${PATH}, requestId: request-1`,
        `fetch:GET:${ORIGIN}${PATH}:200, requestId: request-1, responseCode: 0, errorMessage: `,
        `axios:get:${PATH}:200, requestId: request-1, responseCode: 0, errorMessage: `,
      ]);
      expectTheQueryOnlyInTheRequest();
    });

    it('holds the path in the error line of Axios for an answer with HTTP 400', async () => {
      stubFetch.mockImplementation(
        answerWith(400, { code: 4000, message: 'bad request' }),
      );

      await send();

      expect(await requestLogLines()).toEqual([
        `axios:get:${PATH}, requestId: request-1`,
        `fetch:GET:${ORIGIN}${PATH}, requestId: request-1`,
        `fetch:GET:${ORIGIN}${PATH}:400, requestId: request-1, responseCode: 0, errorMessage: `,
        `axios:get:${PATH}:400, requestId: request-1, responseCode: 4000, errorMessage: bad request`,
      ]);
      expectTheQueryOnlyInTheRequest();
    });
  });
});
