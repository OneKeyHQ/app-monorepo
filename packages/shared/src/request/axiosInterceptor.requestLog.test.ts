import platformEnv from '../platformEnv';

import type { AxiosRequestConfig, AxiosResponse, AxiosStatic } from 'axios';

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

const SWAP_ENDPOINT = 'https://swap.onekeytest.com';
const TOKEN_DETAIL_PATH = '/swap/v1/token/detail';
const PROVIDERS_PATH = '/swap/v1/providers/list';
// A line holds the first three parts of the path.
const PROVIDERS_LOGGED = `${SWAP_ENDPOINT}/swap/v1/providers`;
// The master private key of BIP32 test vector 1, a published test vector. With
// `0x` it has the form of an Aptos token contract.
const HEX_64 =
  'e8f32e723decf4051aefac8e2c93c9c5b214313817cdb01a1494b917c8436b35';
const CONTRACT = `0x${HEX_64}`;
// The request of the token selector's lookup by contract address.
const LOOKUP_PARAMS = {
  protocol: 'Swap',
  networkId: 'aptos--1',
  contractAddress: CONTRACT,
  currency: 'usd',
};
// A service that repeats what it was sent, in both fields and in upper case.
const ANSWER_REPEATING_THE_CONTRACT = {
  code: CONTRACT,
  message: `invalid contractAddress ${CONTRACT} (${CONTRACT.toUpperCase()})`,
};

type IStubFetch = (url: unknown, init?: RequestInit) => Promise<Response>;
const stubFetch = jest.fn<ReturnType<IStubFetch>, Parameters<IStubFetch>>();
let axios: AxiosStatic;
// What the caller of the last request got.
let callerGot: { response?: AxiosResponse; error?: unknown } = {};

function answerWith(status: number, data: unknown): IStubFetch {
  return async () =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json' },
    });
}

async function waitFor(condition: () => boolean) {
  for (let turn = 0; turn < 200 && !condition(); turn += 1) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  }
}

// Sends one request the way the extension's background does: axios, the XHR
// shim, then the app's fetch. A request with a body is a POST. Returns the text
// of every request log line.
async function requestLogOf({
  path,
  params,
  body,
  fetch,
  config,
  afterSent,
}: {
  path: string;
  params?: Record<string, string>;
  body?: unknown;
  fetch: IStubFetch;
  config?: AxiosRequestConfig & { autoHandleError?: boolean };
  afterSent?: () => void;
}) {
  stubFetch.mockImplementation(fetch);
  const { autoHandleError, ...requestConfig } = config ?? {};
  const client = axios.create({
    baseURL: SWAP_ENDPOINT,
    ...(autoHandleError === undefined ? {} : { autoHandleError }),
  } as AxiosRequestConfig);
  callerGot = {};
  const request = (
    body === undefined
      ? client.get(path, { params, ...requestConfig })
      : client.post(path, body, { params, ...requestConfig })
  ).then(
    (response) => {
      callerGot = { response };
    },
    (error: unknown) => {
      callerGot = { error };
    },
  );
  if (afterSent) {
    await waitFor(() => stubFetch.mock.calls.length > 0);
    afterSent();
  }
  await request;
  // The logger writes a line on a later timer turn.
  await new Promise((resolve) => {
    setTimeout(resolve, 20);
  });
  return mockLogLines
    .filter((line) => line.startsWith('app => network => '))
    .map((line) => line.replace(/^.*? : {2}\["(.*)"\]$/u, '$1'));
}

// The 64 hex characters, in any case and with or without `0x`, in any line of
// any scene.
function expectNoContractInTheLog() {
  expect(stubFetch.mock.calls.length).toBeGreaterThan(0);
  expect(String(stubFetch.mock.calls[0][0])).toContain(
    `contractAddress=${CONTRACT}`,
  );
  expect(mockLogLines.join('\n').toLowerCase()).not.toContain(HEX_64);
}

beforeAll(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  // The extension's background has no XMLHttpRequest: axios sends through the
  // XHR shim, and so through the app's fetch and its log lines as well.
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

describe('the request log of the lookup by contract address', () => {
  it('holds the fixed route in place of the URL when the token is found', async () => {
    const lines = await requestLogOf({
      path: TOKEN_DETAIL_PATH,
      params: LOOKUP_PARAMS,
      fetch: answerWith(200, { code: 0, data: [] }),
    });

    expect(lines).toEqual([
      `axios:get:${TOKEN_DETAIL_PATH}, requestId: request-1`,
      `fetch:GET:${TOKEN_DETAIL_PATH}, requestId: request-1`,
      `fetch:GET:${TOKEN_DETAIL_PATH}:200, requestId: request-1, responseCode: 0, errorMessage: `,
      `axios:get:${TOKEN_DETAIL_PATH}:200, requestId: request-1, responseCode: 0, errorMessage: `,
    ]);
    expectNoContractInTheLog();
  });

  it.each([400, 500])(
    'holds the status of a failed request with HTTP %i, and neither the message nor the code of a service that repeats the contract',
    async (status) => {
      const lines = await requestLogOf({
        path: TOKEN_DETAIL_PATH,
        params: LOOKUP_PARAMS,
        fetch: answerWith(status, ANSWER_REPEATING_THE_CONTRACT),
      });

      expect(lines).toEqual([
        `axios:get:${TOKEN_DETAIL_PATH}, requestId: request-1`,
        `fetch:GET:${TOKEN_DETAIL_PATH}, requestId: request-1`,
        `fetch:GET:${TOKEN_DETAIL_PATH}:${status}, requestId: request-1, responseCode: 0, errorMessage: `,
        `axios:get:${TOKEN_DETAIL_PATH}:${status}, requestId: request-1, responseCode: , errorMessage: `,
      ]);
      expectNoContractInTheLog();
    },
  );

  it('holds neither the message nor the code of an answer with an error code', async () => {
    const lines = await requestLogOf({
      path: TOKEN_DETAIL_PATH,
      params: LOOKUP_PARAMS,
      fetch: answerWith(200, ANSWER_REPEATING_THE_CONTRACT),
      // A client that leaves error codes to its caller logs the answer itself.
      config: { autoHandleError: false },
    });

    expect(lines).toContain(
      `axios:get:${TOKEN_DETAIL_PATH}:200, requestId: request-1, responseCode: , errorMessage: `,
    );
    expectNoContractInTheLog();
  });

  it('holds neither the message nor the code of a network failure that names the URL', async () => {
    const lines = await requestLogOf({
      path: TOKEN_DETAIL_PATH,
      params: LOOKUP_PARAMS,
      fetch: async (url) => {
        throw Object.assign(new TypeError(`Failed to fetch ${String(url)}`), {
          code: `ERR_FAILED ${String(url)}`,
        });
      },
    });

    expect(lines).toEqual([
      `axios:get:${TOKEN_DETAIL_PATH}, requestId: request-1`,
      `fetch:GET:${TOKEN_DETAIL_PATH}, requestId: request-1`,
      `fetch:GET:${TOKEN_DETAIL_PATH}:, requestId: request-1, responseCode: 0, errorMessage: `,
    ]);
    expectNoContractInTheLog();
  });

  it('holds no message of an aborted request', async () => {
    const controller = new AbortController();
    const lines = await requestLogOf({
      path: TOKEN_DETAIL_PATH,
      params: LOOKUP_PARAMS,
      fetch: (url, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(
              new DOMException(
                `The request to ${String(url)} was aborted`,
                'AbortError',
              ),
            );
          });
        }),
      config: { signal: controller.signal },
      afterSent: () => controller.abort(),
    });

    expect(lines).toEqual([
      `axios:get:${TOKEN_DETAIL_PATH}, requestId: request-1`,
      `fetch:GET:${TOKEN_DETAIL_PATH}, requestId: request-1`,
      `fetch:GET:${TOKEN_DETAIL_PATH}:20, requestId: request-1, responseCode: 0, errorMessage: `,
    ]);
    expectNoContractInTheLog();
  });

  it('logs the status and the code of a failed request to another endpoint, and not the message', async () => {
    const lines = await requestLogOf({
      path: PROVIDERS_PATH,
      fetch: answerWith(400, { code: 4000, message: 'bad request' }),
    });

    expect(lines).toEqual([
      `axios:get:${PROVIDERS_LOGGED}, requestId: request-1`,
      `fetch:GET:${PROVIDERS_LOGGED}, requestId: request-1`,
      `fetch:GET:${PROVIDERS_LOGGED}:400, requestId: request-1, responseCode: 0, errorMessage: `,
      `axios:get:${PROVIDERS_LOGGED}:400, requestId: request-1, responseCode: 4000, errorMessage: `,
    ]);
  });

  // A development build on desktop and mobile also prints a timing line for
  // each request.
  describe('in the timing line of a development build', () => {
    const wasDesktop = platformEnv.isDesktop;
    const timingLines = () =>
      jest
        .mocked(console.log)
        .mock.calls.map((args) => args.map(String).join(' '))
        .filter((line) => line.includes('axios.response'));

    beforeEach(() => {
      platformEnv.isDesktop = true;
      jest.mocked(console.log).mockClear();
    });

    afterEach(() => {
      platformEnv.isDesktop = wasDesktop;
    });

    it.each([
      ['an error status', 400, {}],
      ['an error code', 200, { autoHandleError: false }],
    ])(
      'holds no code of a service that repeats the contract, with %s',
      async (_, status, config) => {
        await requestLogOf({
          path: TOKEN_DETAIL_PATH,
          params: LOOKUP_PARAMS,
          fetch: answerWith(status, ANSWER_REPEATING_THE_CONTRACT),
          config,
        });

        const lines = timingLines();
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain(`"statusCode":${status}`);
        expect(lines[0]).not.toContain('responseCode');
        expect(lines[0]).not.toContain('errorCode');
        expect(lines[0].toLowerCase()).not.toContain(HEX_64);
      },
    );

    it('keeps a number code of the lookup', async () => {
      await requestLogOf({
        path: TOKEN_DETAIL_PATH,
        params: LOOKUP_PARAMS,
        fetch: answerWith(200, { code: 0, data: [] }),
      });

      expect(timingLines()).toEqual([
        expect.stringContaining('"statusCode":200,"responseCode":0}'),
      ]);
    });

    it('keeps the codes of another endpoint as before', async () => {
      await requestLogOf({
        path: PROVIDERS_PATH,
        fetch: answerWith(400, { code: 'BAD_REQUEST', message: 'bad request' }),
      });

      expect(timingLines()).toEqual([
        expect.stringContaining(
          '"statusCode":400,"responseCode":"BAD_REQUEST","errorCode":"ERR_BAD_REQUEST"}',
        ),
      ]);
    });
  });
});

describe('the request log of the Add Token lookup', () => {
  const TOKEN_SEARCH_PATH = '/wallet/v1/account/token/search';
  const TOKEN_SEARCH_BATCH_PATH = '/wallet/v1/account/token/search-batch';
  const TOKEN_SEARCH_BATCH_LOGGED = `${SWAP_ENDPOINT}/wallet/v1/account`;
  // The Add Token form's lookup on Starknet, where the form takes 32-byte hex.
  const SEARCH_BODY = {
    networkId: 'starknet--0x534e5f4d41494e',
    accountAddress: '',
    contractList: [CONTRACT],
  };

  function expectNoContractInTheLogOfTheSearch() {
    expect(stubFetch.mock.calls.length).toBeGreaterThan(0);
    expect(String(stubFetch.mock.calls[0][1]?.body)).toContain(CONTRACT);
    expect(mockLogLines.join('\n').toLowerCase()).not.toContain(HEX_64);
  }

  it('holds the fixed route in place of the URL when the token is found', async () => {
    const lines = await requestLogOf({
      path: TOKEN_SEARCH_PATH,
      body: SEARCH_BODY,
      fetch: answerWith(200, { code: 0, data: [] }),
    });

    expect(lines).toEqual([
      `axios:post:${TOKEN_SEARCH_PATH}, requestId: request-1`,
      `fetch:POST:${TOKEN_SEARCH_PATH}, requestId: request-1`,
      `fetch:POST:${TOKEN_SEARCH_PATH}:200, requestId: request-1, responseCode: 0, errorMessage: `,
      `axios:post:${TOKEN_SEARCH_PATH}:200, requestId: request-1, responseCode: 0, errorMessage: `,
    ]);
    expectNoContractInTheLogOfTheSearch();
  });

  it.each([400, 500])(
    'holds the status of a failed request with HTTP %i, and neither the message nor the code of a service that repeats the contract',
    async (status) => {
      const lines = await requestLogOf({
        path: TOKEN_SEARCH_PATH,
        body: SEARCH_BODY,
        fetch: answerWith(status, ANSWER_REPEATING_THE_CONTRACT),
      });

      expect(lines).toEqual([
        `axios:post:${TOKEN_SEARCH_PATH}, requestId: request-1`,
        `fetch:POST:${TOKEN_SEARCH_PATH}, requestId: request-1`,
        `fetch:POST:${TOKEN_SEARCH_PATH}:${status}, requestId: request-1, responseCode: 0, errorMessage: `,
        `axios:post:${TOKEN_SEARCH_PATH}:${status}, requestId: request-1, responseCode: , errorMessage: `,
      ]);
      expectNoContractInTheLogOfTheSearch();
    },
  );

  it('holds neither the message nor the code of an answer with an error code', async () => {
    const lines = await requestLogOf({
      path: TOKEN_SEARCH_PATH,
      body: SEARCH_BODY,
      fetch: answerWith(200, ANSWER_REPEATING_THE_CONTRACT),
      config: { autoHandleError: false },
    });

    expect(lines).toContain(
      `axios:post:${TOKEN_SEARCH_PATH}:200, requestId: request-1, responseCode: , errorMessage: `,
    );
    expectNoContractInTheLogOfTheSearch();
  });

  it('logs the status and the code of a failed request of the batch lookup, and not the message', async () => {
    const lines = await requestLogOf({
      path: TOKEN_SEARCH_BATCH_PATH,
      body: { networkId: 'evm--1', contractList: [], queries: [] },
      fetch: answerWith(400, { code: 4000, message: 'bad request' }),
    });

    expect(lines).toEqual([
      `axios:post:${TOKEN_SEARCH_BATCH_LOGGED}, requestId: request-1`,
      `fetch:POST:${TOKEN_SEARCH_BATCH_LOGGED}, requestId: request-1`,
      `fetch:POST:${TOKEN_SEARCH_BATCH_LOGGED}:400, requestId: request-1, responseCode: 0, errorMessage: `,
      `axios:post:${TOKEN_SEARCH_BATCH_LOGGED}:400, requestId: request-1, responseCode: 4000, errorMessage: `,
    ]);
  });
});

describe('the request log of a service that repeats the account address in its message', () => {
  // The first Ethereum address of the BIP39 reference phrase (`abandon` x11,
  // `about`), a published test vector.
  const ADDRESS = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94';
  // The account details lookup, with the address in its query.
  const ACCOUNT_PATH = '/wallet/v1/account/get-account';
  const ACCOUNT_LOGGED = `${SWAP_ENDPOINT}/wallet/v1/account`;
  // The deposit history lookup, whose client leaves error codes to its caller.
  const DEPOSIT_PATH = '/wallet/v1/perp/unifold/deposit-executions';
  const DEPOSIT_LOGGED = `${SWAP_ENDPOINT}/wallet/v1/perp`;
  const ANSWER_REPEATING_THE_ADDRESS = {
    code: 4000,
    message: `account ${ADDRESS} not found`,
  };

  // The address went out in the query, and no line of any scene holds it.
  function expectNoAddressInTheLog(param: string) {
    expect(stubFetch.mock.calls.length).toBeGreaterThan(0);
    expect(String(stubFetch.mock.calls[0][0])).toContain(`${param}=${ADDRESS}`);
    expect(mockLogLines.join('\n').toLowerCase()).not.toContain(
      ADDRESS.slice(2).toLowerCase(),
    );
  }

  it.each([400, 500])(
    'holds the status, the code and the request ID of a failed request with HTTP %i, and not the message',
    async (status) => {
      const lines = await requestLogOf({
        path: ACCOUNT_PATH,
        params: { networkId: 'evm--1', accountAddress: ADDRESS },
        fetch: answerWith(status, ANSWER_REPEATING_THE_ADDRESS),
      });

      expect(lines).toEqual([
        `axios:get:${ACCOUNT_LOGGED}, requestId: request-1`,
        `fetch:GET:${ACCOUNT_LOGGED}, requestId: request-1`,
        `fetch:GET:${ACCOUNT_LOGGED}:${status}, requestId: request-1, responseCode: 0, errorMessage: `,
        `axios:get:${ACCOUNT_LOGGED}:${status}, requestId: request-1, responseCode: 4000, errorMessage: `,
      ]);
      expectNoAddressInTheLog('accountAddress');
    },
  );

  it('gives the caller of a failed request the answer with its message', async () => {
    await requestLogOf({
      path: ACCOUNT_PATH,
      params: { networkId: 'evm--1', accountAddress: ADDRESS },
      fetch: answerWith(400, ANSWER_REPEATING_THE_ADDRESS),
    });

    expect(callerGot.error).toMatchObject({
      response: { status: 400, data: ANSWER_REPEATING_THE_ADDRESS },
    });
  });

  it('holds the status, the code and the request ID of an answer with an error code, and not the message', async () => {
    const lines = await requestLogOf({
      path: DEPOSIT_PATH,
      params: { recipientAddress: ADDRESS },
      fetch: answerWith(200, ANSWER_REPEATING_THE_ADDRESS),
      config: { autoHandleError: false },
    });

    expect(lines).toEqual([
      `axios:get:${DEPOSIT_LOGGED}, requestId: request-1`,
      `fetch:GET:${DEPOSIT_LOGGED}, requestId: request-1`,
      `fetch:GET:${DEPOSIT_LOGGED}:200, requestId: request-1, responseCode: 0, errorMessage: `,
      `axios:get:${DEPOSIT_LOGGED}:200, requestId: request-1, responseCode: 4000, errorMessage: `,
    ]);
    expectNoAddressInTheLog('recipientAddress');
    // The caller reads the message from the answer, as before.
    expect(callerGot.response?.data).toEqual(ANSWER_REPEATING_THE_ADDRESS);
  });

  it.each([
    ['a failed request with HTTP 400', 400, {}],
    ['an answer with an error code', 200, { autoHandleError: false }],
  ])('holds no code that is text, for %s', async (_, status, config) => {
    const answer = {
      code: `UNKNOWN_RECIPIENT ${ADDRESS}`,
      message: `recipient ${ADDRESS} not found`,
    };
    const lines = await requestLogOf({
      path: DEPOSIT_PATH,
      params: { recipientAddress: ADDRESS },
      fetch: answerWith(status, answer),
      config,
    });

    expect(lines).toContain(
      `axios:get:${DEPOSIT_LOGGED}:${status}, requestId: request-1, responseCode: , errorMessage: `,
    );
    expectNoAddressInTheLog('recipientAddress');
    // The caller gets the answer with its code.
    expect(callerGot.response?.data ?? callerGot.error).toMatchObject(
      status === 200 ? answer : { response: { data: answer } },
    );
  });

  it('gives the caller of a client that handles error codes an error with the message', async () => {
    await requestLogOf({
      path: DEPOSIT_PATH,
      params: { recipientAddress: ADDRESS },
      fetch: answerWith(200, ANSWER_REPEATING_THE_ADDRESS),
    });

    expect(callerGot.error).toMatchObject({
      className: 'OneKeyServerApiError',
      message: ANSWER_REPEATING_THE_ADDRESS.message,
      code: 4000,
      requestId: 'request-1',
    });
    expectNoAddressInTheLog('recipientAddress');
  });
});

describe('empty-body adapter responses (e.g. SNI non-2xx)', () => {
  const LIQUIDATION_MAP_PATH = '/utility/v2/market/perps/liquidation-map';
  const LIQUIDATION_MAP_LOGGED = `${SWAP_ENDPOINT}/utility/v2/market`;
  const createEmptyBodyAdapter =
    (
      status: number,
      statusText: string,
      data: unknown = null,
    ): AxiosRequestConfig['adapter'] =>
    async (reqConfig) => ({
      data,
      status,
      statusText,
      headers: reqConfig.headers,
      config: reqConfig,
    });
  const emptyBodySni503Adapter = createEmptyBodyAdapter(
    503,
    'Service Unavailable',
  );
  const emptyBodySni503Config: AxiosRequestConfig & {
    autoHandleError: boolean;
  } = {
    autoHandleError: false,
    adapter: emptyBodySni503Adapter,
  };

  it('rejects empty-body SNI non-2xx responses on OneKey domains by default when autoHandleError is enabled', async () => {
    await requestLogOf({
      path: LIQUIDATION_MAP_PATH,
      params: { coin: 'BTC' },
      fetch: answerWith(200, {}),
      config: {
        adapter: emptyBodySni503Adapter,
      },
    });

    expect(callerGot.response).toBeUndefined();
    expect(callerGot.error).toMatchObject({
      className: 'OneKeyServerApiError',
      httpStatusCode: 503,
      autoToast: false,
      message: 'OneKeyServer Unknown Error',
      requestId: 'request-1',
    });
  });

  it('rejects empty-body SNI non-2xx responses on OneKey domains even when autoHandleError is false and recovers on retry', async () => {
    await requestLogOf({
      path: LIQUIDATION_MAP_PATH,
      params: { coin: 'BTC' },
      fetch: answerWith(200, {}),
      config: emptyBodySni503Config,
    });

    expect(callerGot.response).toBeUndefined();
    expect(callerGot.error).toMatchObject({
      className: 'OneKeyServerApiError',
      httpStatusCode: 503,
      autoToast: false,
      message: 'OneKeyServer Unknown Error',
      requestId: 'request-1',
    });

    await requestLogOf({
      path: LIQUIDATION_MAP_PATH,
      params: { coin: 'BTC' },
      fetch: answerWith(200, { code: 0, data: [] }),
      config: { autoHandleError: false },
    });

    expect(callerGot.error).toBeUndefined();
    expect(callerGot.response).toMatchObject({
      status: 200,
      data: { code: 0, data: [] },
    });
  });

  it('passes through empty-body HTTP 204 responses on OneKey domains when autoHandleError is false', async () => {
    const lines = await requestLogOf({
      path: LIQUIDATION_MAP_PATH,
      params: { coin: 'BTC' },
      fetch: answerWith(200, {}),
      config: {
        autoHandleError: false,
        adapter: createEmptyBodyAdapter(204, 'No Content'),
      },
    });

    expect(callerGot.error).toBeUndefined();
    expect(callerGot.response).toMatchObject({
      status: 204,
      data: null,
    });
    expect(lines).toContain(
      `axios:get:${LIQUIDATION_MAP_LOGGED}:204, requestId: request-1, responseCode: 0, errorMessage: `,
    );
  });

  it.each([
    ['empty body', null],
    ['raw text body', 'upstream timeout'],
  ])(
    'passes through non-2xx %s on OneKey domains when autoHandleError is false and validateStatus accepts it',
    async (_, responseData) => {
      const lines = await requestLogOf({
        path: LIQUIDATION_MAP_PATH,
        params: { coin: 'BTC' },
        fetch: answerWith(200, {}),
        config: {
          autoHandleError: false,
          validateStatus: () => true,
          adapter: createEmptyBodyAdapter(
            503,
            'Service Unavailable',
            responseData,
          ),
        },
      });

      expect(callerGot.error).toBeUndefined();
      expect(callerGot.response).toMatchObject({
        status: 503,
        data: responseData,
      });
      expect(lines).toContain(
        `axios:get:${LIQUIDATION_MAP_LOGGED}:503, requestId: request-1, responseCode: 0, errorMessage: `,
      );
    },
  );

  it('passes through empty-body SNI non-2xx responses on non-OneKey domains without throwing', async () => {
    const { checkRequestIsOneKeyDomain } = jest.requireMock<{
      checkRequestIsOneKeyDomain: jest.Mock<Promise<boolean>>;
    }>('./Interceptor');
    checkRequestIsOneKeyDomain.mockResolvedValue(false);

    try {
      const lines = await requestLogOf({
        path: LIQUIDATION_MAP_PATH,
        params: { coin: 'BTC' },
        fetch: answerWith(200, {}),
        config: emptyBodySni503Config,
      });

      expect(callerGot.error).toBeUndefined();
      expect(callerGot.response).toMatchObject({
        status: 503,
        data: null,
      });
      expect(lines).toContain(
        `axios:get:${LIQUIDATION_MAP_LOGGED}:503, requestId: , responseCode: 0, errorMessage: `,
      );
    } finally {
      checkRequestIsOneKeyDomain.mockResolvedValue(true);
    }
  });
});
