import { AxiosError } from 'axios';

import type {
  AxiosAdapter,
  AxiosRequestConfig,
  AxiosStatic,
  InternalAxiosRequestConfig,
} from 'axios';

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

const SWAP_ENDPOINT = 'https://swap.onekey.test';
const TOKEN_DETAIL_PATH = '/swap/v1/token/detail';
const TOKEN_LIST_PATH = '/swap/v1/tokens';
// secp256k1 private key 1, a published test vector. It has the form of an
// Aptos token contract.
const HEX_64 = `0x${'0'.repeat(63)}1`;
const SERVICE_MESSAGE = `invalid contractAddress ${HEX_64}`;
// The request of the token selector's lookup by contract address.
const LOOKUP_PARAMS = {
  protocol: 'Swap',
  networkId: 'aptos--1',
  contractAddress: HEX_64,
  currency: 'usd',
};

let axios: AxiosStatic;

function answerWith(status: number, data: unknown): AxiosAdapter {
  return async (config: InternalAxiosRequestConfig) => {
    const response = {
      data,
      status,
      statusText: '',
      headers: {},
      config,
      request: {},
    };
    if (status >= 200 && status < 300) {
      return response;
    }
    // What axios's own adapters do with a status outside 2xx.
    throw new AxiosError(
      `Request failed with status code ${status}`,
      status >= 500 ? AxiosError.ERR_BAD_RESPONSE : AxiosError.ERR_BAD_REQUEST,
      config,
      {},
      response,
    );
  };
}

async function logLinesOf({
  path,
  status,
  data,
  clientConfig,
}: {
  path: string;
  status: number;
  data: unknown;
  clientConfig?: AxiosRequestConfig & { autoHandleError?: boolean };
}) {
  const client = axios.create({
    baseURL: SWAP_ENDPOINT,
    adapter: answerWith(status, data),
    ...clientConfig,
  });
  await client.get(path, { params: LOOKUP_PARAMS }).catch(() => undefined);
  // The logger writes a line on a later timer turn.
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  return mockLogLines.filter((line) => line.includes(`${path}:${status}`));
}

describe('the request log of the lookup by contract address', () => {
  beforeAll(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    axios = (await import('axios')).default;
    await import('./axiosInterceptor');
  });

  beforeEach(() => {
    mockLogLines.length = 0;
  });

  it.each([400, 500])(
    'keeps the path, status and request id of a failed request with HTTP %i, and not the message of the service',
    async (status) => {
      const lines = await logLinesOf({
        path: TOKEN_DETAIL_PATH,
        status,
        data: { code: 4000, message: SERVICE_MESSAGE },
      });

      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(
        `axios:get:${TOKEN_DETAIL_PATH}:${status}, requestId: request-1, responseCode: 4000, errorMessage: `,
      );
      expect(lines[0]).not.toContain('invalid contractAddress');
      expect(mockLogLines.join('\n').toLowerCase()).not.toContain(
        HEX_64.slice(2),
      );
    },
  );

  it('keeps no message of the service for an answer with an error code', async () => {
    const lines = await logLinesOf({
      path: TOKEN_DETAIL_PATH,
      status: 200,
      data: { code: 4000, message: SERVICE_MESSAGE },
      // A client that leaves error codes to its caller logs the answer itself.
      clientConfig: { autoHandleError: false },
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(
      `axios:get:${TOKEN_DETAIL_PATH}:200, requestId: request-1, responseCode: 4000, errorMessage: `,
    );
    expect(mockLogLines.join('\n').toLowerCase()).not.toContain(
      HEX_64.slice(2),
    );
  });

  it.each([400, 500])(
    'still logs the message of the service for a failed request to another endpoint with HTTP %i',
    async (status) => {
      const lines = await logLinesOf({
        path: TOKEN_LIST_PATH,
        status,
        data: { code: 4000, message: 'keywords is too long' },
      });

      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(
        `axios:get:${TOKEN_LIST_PATH}:${status}, requestId: request-1, responseCode: 4000, errorMessage: keywords is too long`,
      );
    },
  );

  it('still logs the message of the service for an answer with an error code from another endpoint', async () => {
    const lines = await logLinesOf({
      path: TOKEN_LIST_PATH,
      status: 200,
      data: { code: 4000, message: 'keywords is too long' },
      clientConfig: { autoHandleError: false },
    });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('errorMessage: keywords is too long');
  });
});
