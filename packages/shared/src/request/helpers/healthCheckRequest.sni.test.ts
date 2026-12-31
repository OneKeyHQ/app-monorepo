import { withCustomUAHeaders } from '../customUA';

import { healthCheckRequest } from './healthCheckRequest.sni';
import { getSelectedIpForHost } from './ipTableAdapter';
import { isProxyActiveForUrl, isSniSupported, sniRequest } from './sniRequest';

jest.mock('./ipTableAdapter', () => ({
  getSelectedIpForHost: jest.fn(),
}));

jest.mock('../../logger/logger', () => ({
  defaultLogger: {
    ipTable: {
      request: {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      },
    },
  },
}));

jest.mock('./sniRequest', () => ({
  isProxyActiveForUrl: jest.fn(),
  isSniSupported: jest.fn(),
  sniRequest: jest.fn(),
}));

jest.mock('../customUA', () => ({
  withCustomUAHeaders: jest.fn(
    async (_url: string, headers: Record<string, string>) => headers,
  ),
}));

const mockedLogger = jest.requireMock('../../logger/logger') as {
  defaultLogger: {
    ipTable: {
      request: {
        info: jest.Mock;
        warn: jest.Mock;
        error: jest.Mock;
      };
    };
  };
};

const mockedGetSelectedIpForHost = getSelectedIpForHost as unknown as jest.Mock;
const mockedIsProxyActiveForUrl = isProxyActiveForUrl as jest.Mock;
const mockedIsSniSupported = isSniSupported as jest.Mock;
const mockedSniRequest = sniRequest as jest.Mock;
const mockedWithCustomUAHeaders = withCustomUAHeaders as jest.Mock;

describe('healthCheckRequest.sni proxy preflight and fail-closed behavior', () => {
  const fetchMock = jest.fn();
  let consoleLogSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleLogSpy = jest
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);
    globalThis.fetch = fetchMock as never;
    fetchMock.mockResolvedValue({
      status: 204,
      ok: true,
    });
    mockedIsSniSupported.mockReturnValue(true);
    mockedIsProxyActiveForUrl.mockResolvedValue(false);
    mockedGetSelectedIpForHost.mockResolvedValue('93.184.216.34');
    mockedSniRequest.mockResolvedValue({
      statusCode: 200,
      headers: {},
      body: '',
    });
  });

  afterEach(() => {
    consoleLogSpy.mockRestore();
    jest.clearAllMocks();
  });

  test('falls back before IP selection when proxy preflight is active', async () => {
    mockedIsProxyActiveForUrl.mockResolvedValue(true);

    await expect(
      healthCheckRequest({ url: 'https://api.example.com/health' }),
    ).resolves.toEqual({
      status: 204,
      ok: true,
    });

    expect(mockedGetSelectedIpForHost).not.toHaveBeenCalled();
    expect(mockedSniRequest).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('keeps legacy SNI path when proxy preflight capability is missing', async () => {
    mockedIsProxyActiveForUrl.mockResolvedValue(null);

    await expect(
      healthCheckRequest({ url: 'https://api.example.com/health' }),
    ).resolves.toEqual({
      status: 200,
      ok: true,
    });

    expect(mockedGetSelectedIpForHost).toHaveBeenCalledWith('api.example.com');
    expect(mockedSniRequest).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('records the Ray ID from a forbidden SNI response without falling back', async () => {
    mockedSniRequest.mockResolvedValue({
      statusCode: 403,
      headers: { 'CF-Ray': '230b030023ae2822-SJC' },
      body: '',
    });

    await expect(
      healthCheckRequest({
        url: 'https://wallet.onekeycn.com/wallet/v1/health',
      }),
    ).resolves.toEqual({ status: 403, ok: false });

    expect(
      mockedLogger.defaultLogger.ipTable.request.info,
    ).toHaveBeenLastCalledWith({
      info: expect.stringMatching(
        /hostname=wallet\.onekeycn\.com.*decision=sni.*statusCode=403 cfRay=230b030023ae2822-SJC/,
      ),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('omits the Ray ID from successful SNI response logs', async () => {
    mockedSniRequest.mockResolvedValue({
      statusCode: 200,
      headers: { 'cf-ray': '230b030023ae2822-SJC' },
      body: '',
    });

    await healthCheckRequest({
      url: 'https://wallet.onekeycn.com/wallet/v1/health',
    });

    expect(
      mockedLogger.defaultLogger.ipTable.request.info,
    ).toHaveBeenLastCalledWith({
      info: expect.not.stringContaining('cfRay='),
    });
  });

  test('removes non-string headers before crossing the native boundary', async () => {
    await healthCheckRequest({
      url: 'https://api.example.com/health',
      headers: {
        valid: 'value',
        missing: undefined,
        empty: null,
      } as unknown as Record<string, string>,
    });

    expect(mockedSniRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: { valid: 'value' },
      }),
    );
  });

  test('injects the OneKey User-Agent into SNI health probes', async () => {
    mockedWithCustomUAHeaders.mockImplementationOnce(
      async (_url: string, headers: Record<string, string>) => ({
        ...headers,
        'User-Agent': 'OneKey iOS 6.6.1',
      }),
    );

    await healthCheckRequest({
      url: 'https://api.example.com/health',
      headers: { valid: 'value' },
    });

    expect(mockedWithCustomUAHeaders).toHaveBeenCalledWith(
      'https://api.example.com/health',
      { valid: 'value' },
    );
    expect(mockedSniRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: { valid: 'value', 'User-Agent': 'OneKey iOS 6.6.1' },
      }),
    );
  });

  test('removes non-string headers from the fetch fallback', async () => {
    mockedIsProxyActiveForUrl.mockResolvedValue(true);

    await healthCheckRequest({
      url: 'https://api.example.com/health',
      headers: {
        valid: 'value',
        missing: undefined,
      } as unknown as Record<string, string>,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.com/health',
      expect.objectContaining({ headers: { valid: 'value' } }),
    );
  });

  test('falls back before IP selection when proxy preflight errors', async () => {
    mockedIsProxyActiveForUrl.mockRejectedValue(new Error('preflight failed'));

    await expect(
      healthCheckRequest({ url: 'https://api.example.com/health' }),
    ).resolves.toEqual({
      status: 204,
      ok: true,
    });

    expect(mockedGetSelectedIpForHost).not.toHaveBeenCalled();
    expect(mockedSniRequest).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('does not fallback when SNI returns a fail-closed error', async () => {
    mockedSniRequest.mockRejectedValue(
      Object.assign(new Error('TLS failed'), {
        code: 'SNI_TLS_FAILED',
      }),
    );

    await expect(
      healthCheckRequest({ url: 'https://api.example.com/health' }),
    ).rejects.toMatchObject({
      code: 'SNI_TLS_FAILED',
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('does not replay POST when SNI returns no response', async () => {
    mockedSniRequest.mockResolvedValue(null);

    await expect(
      healthCheckRequest({
        url: 'https://api.example.com/health',
        method: 'POST',
      }),
    ).rejects.toThrow('fallback disabled to avoid replay');

    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      mockedLogger.defaultLogger.ipTable.request.warn,
    ).toHaveBeenCalledTimes(1);
    expect(
      mockedLogger.defaultLogger.ipTable.request.error,
    ).not.toHaveBeenCalled();
  });

  test('does not replay POST after an ambiguous SNI error', async () => {
    const error = new Error('connection lost after write');
    mockedSniRequest.mockRejectedValue(error);

    await expect(
      healthCheckRequest({
        url: 'https://api.example.com/health',
        method: 'POST',
      }),
    ).rejects.toBe(error);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  test('keeps the GET fallback after a non-fail-closed SNI error', async () => {
    mockedSniRequest.mockRejectedValue(new Error('connection lost'));

    await expect(
      healthCheckRequest({ url: 'https://api.example.com/health' }),
    ).resolves.toEqual({
      status: 204,
      ok: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
