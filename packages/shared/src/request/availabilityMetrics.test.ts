import { OneKeyLocalError } from '../errors';
import platformEnv, { ERuntimeRole } from '../platformEnv';

import {
  createApiAvailabilityTiming,
  markApiAvailabilityIp,
  markApiAvailabilityProxy,
  markApiAvailabilityRoute,
  reportApiAvailabilityError,
  reportApiAvailabilityIpError,
  reportApiAvailabilityResponse,
  reportApiAvailabilityStream,
  setAvailabilityIpTableState,
} from './availabilityMetrics';

import type { IAvailabilityOutcome } from './availabilityAggregator';

const mockOutcomes: IAvailabilityOutcome[] = [];

jest.mock('./availabilityAggregator', () => ({
  AVAILABILITY_SLOW_MS: 3000,
  recordAvailabilityOutcome: (outcome: IAvailabilityOutcome) => {
    mockOutcomes.push(outcome);
  },
}));

let mockNetworkType: unknown = 'WIFI';

jest.mock('./availabilityNetworkType', () => ({
  getAvailabilityNetworkType: () => mockNetworkType,
  startAvailabilityNetworkTypeTracking: () => undefined,
}));

const env = platformEnv as { isNative?: boolean; runtimeRole: ERuntimeRole };
const originalEnv = { isNative: env.isNative, runtimeRole: env.runtimeRole };

function walletTiming() {
  const timing = createApiAvailabilityTiming({
    baseURL: 'https://wallet.onekeycn.com',
    url: '/wallet/v1/account/0xAbC123/history?cursor=9',
  });
  if (!timing) throw new OneKeyLocalError('expected a timing');
  return timing;
}

describe('availabilityMetrics', () => {
  beforeEach(() => {
    mockOutcomes.length = 0;
    mockNetworkType = 'WIFI';
    setAvailabilityIpTableState('unknown');
    Object.assign(env, originalEnv);
  });

  it('counts each IP attempt separately from a successful domain fallback', () => {
    const timing = walletTiming();
    markApiAvailabilityRoute(timing, 'sni');
    markApiAvailabilityIp(timing, '43.168.19.96');
    reportApiAvailabilityIpError(timing, { code: 'SNI_TLS_FAILED' });
    markApiAvailabilityRoute(timing, 'fallback');
    reportApiAvailabilityResponse({ timing, httpStatus: 200 });
    expect(mockOutcomes.filter(({ source }) => source === 'api_ip')).toEqual([
      expect.objectContaining({ target: '43.168.19.96', status: 'failed' }),
    ]);
    expect(mockOutcomes.find(({ source }) => source === 'api')).toMatchObject({
      status: 'ok',
    });
  });

  it('includes the configured IP in failed SNI request details without double counting', () => {
    const timing = walletTiming();
    markApiAvailabilityRoute(timing, 'sni');
    markApiAvailabilityIp(timing, '43.168.24.171');
    const error = { code: 'SNI_TLS_FAILED' };
    reportApiAvailabilityIpError(timing, error);
    reportApiAvailabilityError(timing, error);
    expect(
      mockOutcomes.filter(({ source }) => source === 'api_ip'),
    ).toHaveLength(1);
    expect(
      mockOutcomes.find(({ source }) => source === 'api')?.failure,
    ).toMatchObject({
      errorCode: 'sni_tls_failed',
      ip: '43.168.24.171',
    });
  });

  it.each([
    [200, 'ok'],
    [403, 'error'],
  ] as const)('attributes HTTP %s to its actual IP', (httpStatus, status) => {
    const timing = walletTiming();
    markApiAvailabilityRoute(timing, 'sni');
    markApiAvailabilityIp(timing, '43.168.19.96');
    reportApiAvailabilityResponse({ timing, httpStatus });
    expect(mockOutcomes.filter(({ source }) => source === 'api_ip')).toEqual([
      expect.objectContaining({ target: '43.168.19.96', status }),
    ]);
  });

  it('does not record a cancelled IP attempt as a network failure', () => {
    const timing = walletTiming();
    markApiAvailabilityIp(timing, '43.168.19.96');
    reportApiAvailabilityIpError(timing, { code: 'SNI_CANCELLED' });
    expect(mockOutcomes).toEqual([]);
  });

  it.each([
    ['wifi', 'WIFI'],
    ['cellular', 'cellular'],
    ['offline', 'none'],
    ['vpn', 'vpn'],
    ['other', 'bluetooth'],
    // Reported by the platform itself.
    ['unknown', 'unknown'],
    // A browser realm with no transport API, told apart from a reader that
    // produced nothing at all.
    ['unsupported', 'unsupported'],
    ['unread', undefined],
    ['unread', null],
  ])('reports api_net target %s', (target, type) => {
    mockNetworkType = type;
    reportApiAvailabilityResponse({ timing: walletTiming(), httpStatus: 200 });

    expect(mockOutcomes[1]).toEqual({
      source: 'api_net',
      target,
      status: 'ok',
    });
  });

  it.each([
    ['sslhandshake', 'javax.net.ssl.SSLHandshakeException: connection closed'],
    ['unknownhost', 'java.net.UnknownHostException: wallet.onekeycn.com'],
    ['connectionrefused', 'failed: ECONNREFUSED'],
    ['netunreach', 'connect ENETUNREACH'],
    ['failedtofetch', 'Failed to fetch'],
  ])('recovers the cause %s from a transport failure', (errorCode, message) => {
    reportApiAvailabilityError(walletTiming(), {
      code: 'ERR_NETWORK',
      message,
    });

    expect(mockOutcomes[0].failure).toEqual({
      detail: 'direct:/wallet/v1/account',
      errorCode,
    });
  });

  it('reads the cause a React Native fetch keeps on the request', () => {
    reportApiAvailabilityError(walletTiming(), {
      name: 'TypeError',
      message: 'Network request failed',
      request: {
        _response: 'javax.net.ssl.SSLHandshakeException: Chain validation',
      },
    });

    expect(mockOutcomes[0].failure?.errorCode).toBe('sslhandshake');
  });

  it('keeps a transport code that already says something, and never echoes text', () => {
    reportApiAvailabilityError(walletTiming(), {
      code: 'ERR_NETWORK',
      message: 'Network Error',
    });
    reportApiAvailabilityError(walletTiming(), {
      code: 'ERR_BAD_RESPONSE',
      response: { status: 502 },
    });

    expect(
      mockOutcomes
        .filter(({ source }) => source === 'api')
        .map(({ failure }) => failure?.errorCode),
    ).toEqual(['err_network', 'http_502']);
  });

  it('counts only allowlisted hosts with digit-free route groups', () => {
    expect(walletTiming()).toMatchObject({
      service: 'wallet',
      routeGroup: '/wallet/v1/account',
    });
    expect(
      createApiAvailabilityTiming({ url: 'https://evil.example/wallet' }),
    ).toBeUndefined();
    expect(
      createApiAvailabilityTiming({
        url: 'https://utility.onekeycn.com/utility/v1/track/event',
      }),
    ).toBeUndefined();
    expect(
      createApiAvailabilityTiming({
        url: 'https://wallet.onekeycn.com/wallet/v1/health',
      }),
    ).toBeUndefined();
    expect(
      createApiAvailabilityTiming({
        url: 'https://wallet.onekeycn.com/cdn-cgi/trace',
      }),
    ).toBeUndefined();
    expect(
      createApiAvailabilityTiming({
        url: 'https://swap.onekeytest.com/swap/v1/build-tx',
      }),
    ).toMatchObject({ endpoint: 'swapBuildTx', testEndpoint: true });
    expect(
      createApiAvailabilityTiming({
        baseURL: 'https://swap.onekeycn.com/swap/',
        url: 'v1/0xAbC123/quote',
      }),
    ).toMatchObject({ service: 'swap', routeGroup: '/swap/v1/:id' });
    expect(createApiAvailabilityTiming({ url: '/relative' })).toBeUndefined();
  });

  // The request log shares the host check and the first three path parts with
  // these metrics: what they report stays the same.
  it.each([
    // A service of the API, on both domains.
    [
      'https://wallet.onekeycn.com/wallet/v1/account/token/list',
      'wallet',
      '/wallet/v1/account',
    ],
    [
      'https://swap.onekeytest.com/swap/v1/quote/events?a=1#b',
      'swap',
      '/swap/v1/quote',
    ],
    [
      'https://notification.onekeycn.com/notification/v1/message/list',
      'notification',
      '/notification/v1/message',
    ],
    [
      'https://prime.onekeytest.com:8443/prime/v1/user/info',
      'prime',
      '/prime/v1/user',
    ],
    [
      'https://wallet.staging.onekeytest.com/wallet/v1/account',
      'wallet',
      '/wallet/v1/account',
    ],
    // Any other host of the API domains.
    ['https://config.onekeycn.com/data.json', 'onekeyApiOther', '/data.json'],
    [
      'https://tx.onekeytest.com/btc/address/bc1qexample0',
      'onekeyApiOther',
      '/btc/address/:id',
    ],
    // The other counted hosts.
    ['https://api.hyperliquid.xyz/info', 'hyperliquid', '/info'],
    [
      'https://project.supabase.co/auth/v1/token?grant_type=refresh_token',
      'supabase',
      '/auth/v1/token',
    ],
    ['https://onekey.so/download', 'onekeyWeb', '/download'],
    [
      'https://app.onekey.so/market/token/evm--1',
      'onekeyWeb',
      '/market/token/:id',
    ],
    // Paths.
    ['https://wallet.onekeycn.com', 'wallet', '/'],
    ['https://wallet.onekeycn.com/wallet/', 'wallet', '/wallet'],
    [
      'https://wallet.onekeycn.com//wallet//v1/account/list',
      'wallet',
      '/wallet/v1/account',
    ],
    [
      'https://wallet.onekeycn.com/Wallet/V1/Account/list',
      'wallet',
      '/wallet/v1/account',
    ],
    ['https://wallet.onekeycn.com/wallet/v1/0xabc', 'wallet', '/wallet/v1/:id'],
  ])('reports %s as %s %s', (url, service, routeGroup) => {
    expect(createApiAvailabilityTiming({ url })).toMatchObject({
      service,
      routeGroup,
    });
  });

  it.each([
    'https://onekeycn.com/wallet/v1/account',
    'https://evilonekeycn.com/wallet/v1/account',
    'https://wallet.onekeycn.com.evil.example/wallet/v1/account',
    'https://wallet.onekeycn.com./wallet/v1/account',
  ])('does not count %s', (url) => {
    expect(createApiAvailabilityTiming({ url })).toBeUndefined();
  });

  it.each([
    [
      'ok',
      () =>
        reportApiAvailabilityResponse({
          timing: walletTiming(),
          httpStatus: 200,
          isOneKeyApi: true,
          apiCode: 0,
        }),
      { status: 'ok', errorCode: undefined },
      'ok',
    ],
    [
      'api_error',
      () =>
        reportApiAvailabilityResponse({
          timing: walletTiming(),
          httpStatus: 200,
          isOneKeyApi: true,
          apiCode: 4001,
        }),
      { status: 'api_error', errorCode: 'api_4001' },
      'error',
    ],
    [
      'http_error',
      () =>
        reportApiAvailabilityError(walletTiming(), {
          code: 'ERR_BAD_RESPONSE',
          response: { status: 502 },
        }),
      { status: 'http_error', errorCode: 'http_502' },
      'error',
    ],
    [
      'timeout',
      () =>
        reportApiAvailabilityError(walletTiming(), { code: 'ECONNABORTED' }),
      { status: 'timeout', errorCode: 'econnaborted' },
      'failed',
    ],
    [
      'network_error',
      () =>
        reportApiAvailabilityError(walletTiming(), {
          code: -99_999,
          className: 'SniTlsFailed',
        }),
      { status: 'network_error', errorCode: 'snitlsfailed' },
      'failed',
    ],
  ])('classifies %s', (_name, report, expected, bucket) => {
    report();
    const [api, net] = mockOutcomes;
    expect(api).toMatchObject({
      source: 'api',
      target: 'wallet',
      status: expected.status,
    });
    expect(api.failure).toEqual(
      expected.errorCode
        ? { detail: 'direct:/wallet/v1/account', errorCode: expected.errorCode }
        : undefined,
    );
    expect(net).toEqual({ source: 'api_net', target: 'wifi', status: bucket });
    expect(mockOutcomes).toHaveLength(2);
  });

  it('gives critical endpoints their own counters and failure detail', () => {
    const timing = createApiAvailabilityTiming({
      baseURL: 'https://wallet.onekeycn.com',
      url: '/wallet/v1/account/send-transaction',
    });
    reportApiAvailabilityResponse({
      timing,
      httpStatus: 200,
      isOneKeyApi: true,
      apiCode: 80_001,
    });

    expect(mockOutcomes.slice(0, 2)).toEqual([
      expect.objectContaining({
        source: 'api',
        target: 'wallet',
        status: 'api_error',
        failure: { detail: 'direct:sendTransaction', errorCode: 'api_80001' },
      }),
      {
        source: 'api_endpoint',
        target: 'sendTransaction',
        status: 'error',
        durationMs: expect.any(Number),
      },
    ]);
  });

  it('counts bodies without a numeric OneKey code as ok', () => {
    reportApiAvailabilityResponse({
      timing: walletTiming(),
      httpStatus: 200,
      isOneKeyApi: true,
      apiCode: undefined,
    });
    expect(mockOutcomes[0]).toMatchObject({ status: 'ok' });
  });

  it('counts an abort by a timeout signal as a timeout', () => {
    reportApiAvailabilityError(
      walletTiming(),
      { name: 'AbortError' },
      { reason: { name: 'TimeoutError' } },
    );
    reportApiAvailabilityError(walletTiming(), { name: 'TimeoutError' });
    expect(
      mockOutcomes
        .filter(({ source }) => source === 'api')
        .map(({ status }) => status),
    ).toEqual(['timeout', 'timeout']);
  });

  it('counts the first result of a stream, and streams abandoned after 3s', () => {
    const timing = walletTiming();
    reportApiAvailabilityStream(timing, 'error', 503);
    reportApiAvailabilityStream(timing, 'ok');
    reportApiAvailabilityStream(walletTiming(), 'timeout');
    reportApiAvailabilityStream(walletTiming(), 'abandoned');
    const slowTiming = walletTiming();
    slowTiming.startedAt -= 3000;
    reportApiAvailabilityStream(slowTiming, 'abandoned');
    expect(
      mockOutcomes
        .filter(({ source }) => source === 'api')
        .map(({ status, failure }) => [status, failure?.errorCode]),
    ).toEqual([
      ['http_error', 'http_503'],
      ['timeout', 'sse_timeout'],
      ['timeout', 'sse_abandoned'],
    ]);
  });

  it('does not count cancellations and counts a request once', () => {
    for (const error of [
      { code: 'ERR_CANCELED' },
      { name: 'AbortError' },
      { code: 'SNI_CANCELLED' },
    ]) {
      reportApiAvailabilityError(walletTiming(), error);
    }
    expect(mockOutcomes).toHaveLength(0);

    const timing = walletTiming();
    reportApiAvailabilityResponse({ timing, httpStatus: 503 });
    reportApiAvailabilityError(timing, { response: { status: 503 } });
    expect(mockOutcomes.filter(({ source }) => source === 'api')).toHaveLength(
      1,
    );
  });

  it('adds route, proxy and IP Table breakdowns for requests the IP Table adapter handled', () => {
    setAvailabilityIpTableState('enabled');
    const timing = walletTiming();
    markApiAvailabilityRoute(timing, 'sni');
    markApiAvailabilityProxy(timing, false);

    reportApiAvailabilityError(timing, { code: 'ERR_NETWORK' });

    expect(mockOutcomes.slice(1)).toEqual([
      { source: 'api_net', target: 'wifi', status: 'failed' },
      {
        source: 'api_route',
        target: 'sni',
        status: 'failed',
        durationMs: expect.any(Number),
      },
      { source: 'api_proxy', target: 'off', status: 'failed' },
      { source: 'api_ip_table', target: 'enabled', status: 'failed' },
    ]);
    expect(mockOutcomes[0].failure?.detail).toBe('sni:/wallet/v1/account');
  });

  it('keeps IP Table breakdowns bg-owned in native split runtimes', () => {
    env.isNative = true;
    env.runtimeRole = ERuntimeRole.Main;
    const timing = walletTiming();
    markApiAvailabilityRoute(timing, 'domain');

    reportApiAvailabilityResponse({ timing, httpStatus: 200 });

    expect(mockOutcomes.map(({ source }) => source)).toEqual([
      'api',
      'api_net',
    ]);
  });
});
