import axios from 'axios';

import { OneKeyServerApiError } from '@onekeyhq/shared/src/errors';
import { EServiceEndpointEnum } from '@onekeyhq/shared/types/endpoint';

import ServiceSwap from './ServiceSwap';

describe('ServiceSwap mainland IP check', () => {
  const previousBackgroundScope = globalThis.$onekeyIsInBackground;

  beforeAll(() => {
    globalThis.$onekeyIsInBackground = true;
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(() => {
    globalThis.$onekeyIsInBackground = previousBackgroundScope;
  });

  function createService() {
    const service = new ServiceSwap({ backgroundApi: {} });
    const client = axios.create();
    const request = jest.spyOn(client, 'get');
    const getClient = jest
      .spyOn(service, 'getClient')
      .mockResolvedValue(client);
    return { service, request, getClient };
  }

  it('reads the current region on every call without sending wallet context', async () => {
    const { service, request, getClient } = createService();
    request
      .mockResolvedValueOnce({
        data: { code: 0, data: { isChinaMainland: true } },
      })
      .mockResolvedValueOnce({
        data: { code: 0, data: { isChinaMainland: false } },
      })
      .mockResolvedValueOnce({
        data: { code: 0, data: { isChinaMainland: true } },
      });

    await expect(service.checkMainlandIp()).resolves.toBe(true);
    await expect(service.checkMainlandIp()).resolves.toBe(false);
    await expect(service.checkMainlandIp()).resolves.toBe(true);
    expect(getClient).toHaveBeenCalledWith(EServiceEndpointEnum.Swap);
    expect(request).toHaveBeenCalledTimes(3);
    expect(request).toHaveBeenLastCalledWith('/swap/v1/check/mainland-ip', {
      timeout: 10_000,
      autoHandleError: false,
    });
  });

  it.each([
    { code: 1, data: { isChinaMainland: false } },
    { code: 0, data: { isChinaMainland: 'false' } },
    { code: 0, data: {} },
    { code: 0, data: null },
  ])('rejects an invalid region result: %j', async (data) => {
    const { service, request } = createService();
    request.mockResolvedValue({ data });

    await expect(service.checkMainlandIp()).rejects.toThrow(
      'Invalid Swap mainland IP check response',
    );
  });

  it('propagates a timeout so the caller can offer a retry', async () => {
    const { service, request } = createService();
    const timeout = new Error('Request timed out');
    request.mockRejectedValue(timeout);

    await expect(service.checkMainlandIp()).rejects.toThrow(timeout);
  });

  it('propagates an HTTP failure without showing an automatic toast', async () => {
    const { service, request } = createService();
    const error = new OneKeyServerApiError({
      autoToast: true,
      httpStatusCode: 403,
    });
    request.mockRejectedValue(error);

    await expect(service.checkMainlandIp()).rejects.toBe(error);
    expect(error.autoToast).toBe(false);
  });
});
