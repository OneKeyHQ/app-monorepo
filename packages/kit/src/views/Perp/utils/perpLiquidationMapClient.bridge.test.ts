import { JsBridgeBase } from '@onekeyfe/cross-inpage-provider-core';

import type { IBackgroundApi } from '@onekeyhq/kit-bg/src/apis/IBackgroundApi';
import ServiceHyperliquid from '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/ServiceHyperliquid';
import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import {
  PerpLiquidationMapClientError,
  fetchPerpLiquidationMapData,
  resetPerpLiquidationMapClient,
} from './perpLiquidationMapClient';

import type { IJsBridgeMessagePayload } from '@onekeyfe/cross-inpage-provider-types';

type IServiceParams = Parameters<
  ServiceHyperliquid['getPerpLiquidationMap']
>[0];

const mockGetPerpLiquidationMap = jest.fn<Promise<unknown>, [IServiceParams]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceHyperliquid: {
      getPerpLiquidationMap: (params: IServiceParams) =>
        mockGetPerpLiquidationMap(params),
    },
  },
}));
jest.mock('p-timeout', () => ({
  __esModule: true,
  default: <T>(promise: Promise<T>) => promise,
}));
jest.mock(
  '@onekeyhq/kit-bg/src/services/ServiceHyperLiquid/hyperLiquidApiClients',
  () => ({ hyperLiquidApiClients: {} }),
);
jest.mock('@nktkas/hyperliquid', () => ({ HttpTransport: jest.fn() }));

const ENDPOINT = 'https://utility.onekey-test.test';
const REWORDED = 'Reworded';

// The bridge between the extension's UI and its background: an error is made
// plain on one side, sent as text and rebuilt on the other.
class TestBridge extends JsBridgeBase {
  peer?: TestBridge;

  override sendPayload(payload: IJsBridgeMessagePayload | string) {
    this.peer?.receive(payload, { origin: 'test-peer', internal: true });
  }
}

describe('failures of ServiceHyperliquid.getPerpLiquidationMap across the background bridge', () => {
  const previousScope = globalThis.$onekeyIsInBackground;
  const getMock = jest.fn();
  // What the service threw, and what the UI side of the bridge got.
  let thrown: unknown;
  let received: unknown;

  beforeEach(() => {
    jest.useFakeTimers();
    // The bridge logs every error it carries.
    jest.spyOn(console, 'error').mockImplementation(() => {});
    globalThis.$onekeyIsInBackground = true;
    getMock.mockReset();
    thrown = undefined;
    received = undefined;
    resetPerpLiquidationMapClient();
    const service = new ServiceHyperliquid({
      backgroundApi: {
        simpleDb: {
          perp: { getPerpData: async () => ({}), setPerpData: jest.fn() },
        },
      } as unknown as IBackgroundApi,
    });
    jest.spyOn(service, 'getClientEndpointInfo').mockResolvedValue({
      name: EServiceEndpointEnum.Utility,
      endpoint: ENDPOINT,
    });
    jest.spyOn(appApiClient, 'getBasicClient').mockResolvedValue({
      get: getMock,
    } as unknown as Awaited<ReturnType<typeof appApiClient.getBasicClient>>);

    const background = new TestBridge({
      timeout: 0,
      receiveHandler: async ({ data }) => {
        try {
          return await service.getPerpLiquidationMap(data as IServiceParams);
        } catch (error) {
          thrown = error;
          // Its text is for logs: no wording of it decides the reason.
          if (error instanceof Error) error.message = REWORDED;
          throw error;
        }
      },
    });
    const ui = new TestBridge({ timeout: 0 });
    ui.peer = background;
    background.peer = ui;
    mockGetPerpLiquidationMap.mockImplementation(async (params) => {
      try {
        return await ui.request({ data: params });
      } catch (error) {
        received = error;
        throw error;
      }
    });
  });

  afterEach(() => {
    globalThis.$onekeyIsInBackground = previousScope;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  async function getFailureReason(endpoint = ENDPOINT) {
    const read = fetchPerpLiquidationMapData({ coin: 'BTC', endpoint }).then(
      () => 'resolved',
      (error: unknown) => {
        if (error instanceof PerpLiquidationMapClientError) return error.reason;
        throw error;
      },
    );
    // The service gives a request 15 seconds, the client 20.
    await jest.advanceTimersByTimeAsync(15_000);
    return read;
  }

  it.each([
    ['no answer in time', () => new Promise(() => {}), 'timeout'],
    ['no HTTP answer', async () => ({ status: 0, data: null }), 'network'],
    ['HTTP 503', async () => ({ status: 503, data: null }), 'network'],
    [
      'HTTP 503 from a rejected request',
      () => Promise.reject(Object.assign(new Error(), { httpStatusCode: 503 })),
      'network',
    ],
    ['HTTP 429', async () => ({ status: 429, data: null }), 'rateLimited'],
    ['HTTP 404', async () => ({ status: 404, data: null }), 'unexpected'],
    [
      'a backend without its data source',
      async () => ({ status: 200, data: { code: 30_010, data: null } }),
      'network',
    ],
    [
      'an answer in another shape',
      async () => ({ status: 200, data: { code: 0, data: null } }),
      'invalidResponse',
    ],
  ] as const)('tells %s by its code', async (_, respond, reason) => {
    getMock.mockImplementation(respond);

    expect(await getFailureReason()).toBe(reason);
    // Not the error the service threw: the bridge rebuilt it from its text.
    expect(thrown).toBeInstanceOf(Error);
    expect(received).not.toBe(thrown);
    expect(received).toMatchObject({ autoToast: false, message: REWORDED });
  });

  it('tells a Utility endpoint that changed by its code', async () => {
    expect(await getFailureReason('https://other.endpoint.test')).toBe(
      'network',
    );
    expect(received).toMatchObject({ autoToast: false, message: REWORDED });
    expect(getMock).not.toHaveBeenCalled();
  });
});
