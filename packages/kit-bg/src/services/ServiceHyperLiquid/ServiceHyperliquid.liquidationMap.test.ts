import { appApiClient } from '@onekeyhq/shared/src/appApiClient/appApiClient';
import errorToastUtils from '@onekeyhq/shared/src/errors/utils/errorToastUtils';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import ServiceHyperliquid from './ServiceHyperliquid';

import type { IBackgroundApi } from '../../apis/IBackgroundApi';

jest.mock('p-timeout', () => ({
  __esModule: true,
  default: <T>(promise: Promise<T>) => promise,
}));
jest.mock('./hyperLiquidApiClients', () => ({ hyperLiquidApiClients: {} }));
jest.mock('@nktkas/hyperliquid', () => ({ HttpTransport: jest.fn() }));

describe('ServiceHyperliquid.getPerpLiquidationMap', () => {
  let service: ServiceHyperliquid;
  const previousScope = globalThis.$onekeyIsInBackground;
  const getMock = jest.fn();

  beforeEach(() => {
    globalThis.$onekeyIsInBackground = true;
    getMock.mockReset();
    service = new ServiceHyperliquid({
      backgroundApi: {
        simpleDb: {
          perp: {
            getPerpData: async () => ({}),
            setPerpData: jest.fn(),
          },
        },
      } as unknown as IBackgroundApi,
    });
    jest.spyOn(service, 'getClientEndpointInfo').mockResolvedValue({
      name: EServiceEndpointEnum.Utility,
      endpoint: 'https://utility.onekey-test.test',
    });
    jest.spyOn(appApiClient, 'getBasicClient').mockResolvedValue({
      get: getMock,
    } as unknown as Awaited<ReturnType<typeof appApiClient.getBasicClient>>);
  });

  afterEach(() => {
    globalThis.$onekeyIsInBackground = previousScope;
    jest.restoreAllMocks();
  });

  it('fetches liquidation map from Utility endpoint with expected query params', async () => {
    const payload = {
      coin: 'xyz:AAPL',
      status: 'ready' as const,
      snapshot: {
        snapshotId: 'snap-1',
        asOf: 1_797_500_361_000,
        nextAtEstimate: 1_797_501_081_000,
      },
      map: {
        market: 'xyz:AAPL',
        revision: 'snap-1.rev1',
        grid: { levelWidth: '0.0005', groupSizes: [1] },
        szDecimals: 3,
        collateral: 'USDC',
        markAtSnapshot: '328.45',
        tiers: ['0'],
        groups: {},
      },
      previousMap: null,
    };
    getMock.mockResolvedValueOnce({
      data: { code: 0, message: 'Success', data: payload },
    });

    const result = await service.getPerpLiquidationMap({
      coin: 'xyz:AAPL',
      includePrevious: true,
      expectedEndpoint: 'https://utility.onekey-test.test',
    });

    expect(result).toEqual(payload);
    expect(appApiClient.getBasicClient).toHaveBeenCalledWith({
      name: EServiceEndpointEnum.Utility,
      endpoint: 'https://utility.onekey-test.test',
      autoHandleError: false,
    });
    expect(getMock).toHaveBeenCalledWith(
      '/utility/v2/market/perps/liquidation-map',
      {
        params: { coin: 'xyz:AAPL', includePrevious: true },
        timeout: 15_000,
        ...(typeof AbortController === 'function'
          ? { signal: expect.any(AbortSignal) }
          : {}),
      },
    );
  });

  it('aborts when Utility endpoint changed before sending request', async () => {
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://other.endpoint.test',
      }),
    ).rejects.toThrow(
      'Utility endpoint changed during liquidation map request',
    );
    expect(getMock).not.toHaveBeenCalled();
  });

  it('maps code 30010 datasource failure and suppresses error toast on HTTP errors', async () => {
    getMock.mockResolvedValueOnce({
      data: { code: 30_010, message: 'Upstream failed', data: null },
    });
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toThrow('Perps liquidation map upstream unavailable');

    const toastSpy = jest
      .spyOn(errorToastUtils, 'toastIfErrorDisable')
      .mockImplementation(() => {});
    const httpErr = new Error('network error');
    getMock.mockRejectedValueOnce(httpErr);
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toThrow('network error');
    expect(toastSpy).toHaveBeenCalledWith(httpErr);

    getMock.mockResolvedValueOnce({ data: null });
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toThrow('Invalid Perps liquidation map response');
  });

  it('preserves httpStatusCode on non-2xx resolved SNI responses and rejected Axios errors', async () => {
    getMock.mockResolvedValueOnce({
      status: 429,
      data: { error: 'rate limited' },
    });
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toMatchObject({ httpStatusCode: 429, autoToast: false });

    getMock.mockResolvedValueOnce({ status: 503, data: null });
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toMatchObject({ httpStatusCode: 503, autoToast: false });

    getMock.mockResolvedValueOnce({ status: 0, data: null });
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toThrow('Perps liquidation map network error');

    const toastSpy = jest
      .spyOn(errorToastUtils, 'toastIfErrorDisable')
      .mockImplementation(() => {});
    const axios429 = Object.assign(new Error('Too Many Requests'), {
      response: { status: 429 },
    });
    getMock.mockRejectedValueOnce(axios429);
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toMatchObject({ httpStatusCode: 429, autoToast: false });
    expect(toastSpy).toHaveBeenCalledWith(axios429);

    const interceptor503 = Object.assign(
      new Error('OneKeyServer Unknown Error'),
      {
        httpStatusCode: 503,
        autoToast: false,
      },
    );
    getMock.mockRejectedValueOnce(interceptor503);
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toMatchObject({ httpStatusCode: 503, autoToast: false });
    expect(toastSpy).toHaveBeenCalledWith(interceptor503);

    const interceptorZero = Object.assign(
      new Error('OneKeyServer Unknown Error'),
      {
        httpStatusCode: 0,
        autoToast: false,
      },
    );
    getMock.mockRejectedValueOnce(interceptorZero);
    await expect(
      service.getPerpLiquidationMap({
        coin: 'BTC',
        expectedEndpoint: 'https://utility.onekey-test.test',
      }),
    ).rejects.toThrow('Perps liquidation map network error');
    expect(toastSpy).toHaveBeenCalledWith(interceptorZero);
  });

  it('enforces an end-to-end 15s deadline across preflight, client setup, and transport', async () => {
    jest.useFakeTimers();
    try {
      let observedSignal: AbortSignal | undefined;
      getMock.mockImplementationOnce(
        (_url: string, options?: { signal?: AbortSignal }) => {
          observedSignal = options?.signal;
          return new Promise(() => {});
        },
      );

      const caughtPromise = service
        .getPerpLiquidationMap({
          coin: 'BTC',
          expectedEndpoint: 'https://utility.onekey-test.test',
        })
        .catch((error: unknown) => error);
      await jest.advanceTimersByTimeAsync(15_000);
      const caught = await caughtPromise;
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).message).toBe(
        'Perps liquidation map request timeout',
      );
      expect(observedSignal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
