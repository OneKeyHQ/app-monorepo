import { ReactNativeDeviceUtils } from '@onekeyfe/react-native-device-utils';

import { appApiClient } from '../../appApiClient/appApiClient';
import { defaultLogger } from '../../logger/logger';
import appStorage from '../../storage/appStorage';
import { travelModeManager } from '../../travelMode';

import {
  getAppleAdsAttributionDebugInfo,
  reportAppleAdsInstallAttribution,
  resetAppleAdsAttributionSessionForTest,
} from './appleAds';

jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: {
    getAppleAdsAttributionToken: jest.fn(),
    getInstallationTime: jest.fn(),
    getInstallerPackageNameAsync: jest.fn(),
  },
}));

jest.mock('../../appApiClient/appApiClient', () => ({
  appApiClient: {
    getRawDataClient: jest.fn(),
  },
}));

jest.mock('../../logger/logger', () => ({
  defaultLogger: {
    app: {
      install: {
        appleAdsAttribution: jest.fn(),
      },
    },
  },
}));

jest.mock('../../storage/appStorage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(),
    setItem: jest.fn(),
  },
}));

jest.mock('../../travelMode', () => ({
  travelModeManager: {
    isMaskingDataSync: jest.fn(),
  },
}));

const getRawDataClientMock = jest.mocked(appApiClient.getRawDataClient);
const logAppleAdsMock = jest.spyOn(
  defaultLogger.app.install,
  'appleAdsAttribution',
);
const getReportedMock = jest.mocked(appStorage.getItem);
const markReportedMock = jest.mocked(appStorage.setItem);
const isMaskingDataSyncMock = jest.mocked(travelModeManager.isMaskingDataSync);
const postMock = jest.fn();
const getAttributionTokenMock = jest.spyOn(
  ReactNativeDeviceUtils,
  'getAppleAdsAttributionToken',
);
const getInstallationTimeMock = jest.spyOn(
  ReactNativeDeviceUtils,
  'getInstallationTime',
);
const getInstallerPackageNameAsyncMock = jest.spyOn(
  ReactNativeDeviceUtils,
  'getInstallerPackageNameAsync',
);
const installationTimeMs = Date.now();

describe('Apple Ads install attribution', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetAppleAdsAttributionSessionForTest();
    isMaskingDataSyncMock.mockReturnValue(false);
    getInstallationTimeMock.mockResolvedValue(installationTimeMs);
    getInstallerPackageNameAsyncMock.mockResolvedValue('appStore');
    getReportedMock.mockResolvedValue(null);
    markReportedMock.mockResolvedValue(undefined);
    getAttributionTokenMock.mockResolvedValue('QXBwbGVBdHRyaWJ1dGlvbkRhdGE=');
    getRawDataClientMock.mockResolvedValue({ post: postMock } as never);
    postMock.mockResolvedValue({
      data: { code: 0, data: { handled: true, delivery: 'server' } },
    });
  });

  it('marks the install handled after Utility confirms server-side delivery', async () => {
    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );

    expect(postMock).toHaveBeenCalledWith(
      '/utility/v1/install-attribution/apple-ads',
      {
        attributionToken: 'QXBwbGVBdHRyaWJ1dGlvbkRhdGE=',
        installedAt: installationTimeMs,
      },
      { headers: { 'x-onekey-instance-id': 'installation-123' } },
    );
    expect(markReportedMock).toHaveBeenCalledWith(
      'install_attr_apple_ads_v1',
      '1',
    );
    expect(logAppleAdsMock).toHaveBeenCalledWith(
      expect.objectContaining({ step: 'start', session: 'ready' }),
    );
    expect(logAppleAdsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'request_token',
        installer: 'appStore',
        installedAt: installationTimeMs,
      }),
    );
    expect(logAppleAdsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'exchange_start',
        installer: 'appStore',
        installedAt: installationTimeMs,
        tokenLength: 'QXBwbGVBdHRyaWJ1dGlvbkRhdGE='.length,
      }),
    );
    expect(logAppleAdsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'handled',
        code: 0,
        installer: 'appStore',
        installedAt: installationTimeMs,
      }),
    );
    // Raw attribution tokens must never be logged to local diagnostics.
    expect(JSON.stringify(logAppleAdsMock.mock.calls)).not.toContain(
      'QXBwbGVBdHRyaWJ1dGlvbkRhdGE=',
    );

    // Subsequent foreground calls short-circuit without hitting storage again.
    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );
    expect(getReportedMock).toHaveBeenCalledTimes(1);
  });

  it('skips safely on older OTA native hosts missing DeviceUtils methods', async () => {
    (
      ReactNativeDeviceUtils as unknown as {
        getAppleAdsAttributionToken?: unknown;
      }
    ).getAppleAdsAttributionToken = undefined;
    try {
      await reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'installation-123',
      );
      await reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'installation-123',
      );
    } finally {
      (
        ReactNativeDeviceUtils as unknown as {
          getAppleAdsAttributionToken?: unknown;
        }
      ).getAppleAdsAttributionToken = getAttributionTokenMock;
    }

    expect(getReportedMock).not.toHaveBeenCalled();
    expect(postMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
    expect(logAppleAdsMock).toHaveBeenCalledWith({
      step: 'skip',
      reason: 'unsupported_native',
    });
  });

  it('skips when Travel Mode is masking persistence', async () => {
    isMaskingDataSyncMock.mockReturnValueOnce(true);

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'ephemeral-uuid',
    );

    expect(getReportedMock).not.toHaveBeenCalled();
    expect(getInstallerPackageNameAsyncMock).not.toHaveBeenCalled();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('truncates sub-millisecond native installation timestamps to integer ms', async () => {
    getInstallationTimeMock.mockResolvedValueOnce(installationTimeMs + 0.789);

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );

    expect(postMock).toHaveBeenCalledWith(
      '/utility/v1/install-attribution/apple-ads',
      {
        attributionToken: 'QXBwbGVBdHRyaWJ1dGlvbkRhdGE=',
        installedAt: installationTimeMs,
      },
      { headers: { 'x-onekey-instance-id': 'installation-123' } },
    );
  });

  it.each([0, -100, Number.NaN])(
    'rejects invalid installation timestamp %s without marking handled',
    async (badTimestamp) => {
      getInstallationTimeMock.mockResolvedValueOnce(badTimestamp);

      await expect(
        reportAppleAdsInstallAttribution('https://utility.onekey.so', 'inst-1'),
      ).rejects.toThrow('Apple Ads installation time is invalid');

      expect(getAttributionTokenMock).not.toHaveBeenCalled();
      expect(markReportedMock).not.toHaveBeenCalled();
    },
  );

  it('skips a future installation timestamp beyond skew without marking handled', async () => {
    getInstallationTimeMock.mockResolvedValueOnce(Date.now() + 10 * 60 * 1000);

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );
    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );

    expect(getInstallationTimeMock).toHaveBeenCalledTimes(1);
    expect(getAttributionTokenMock).not.toHaveBeenCalled();
    expect(postMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it('refreshes a rejected token on the next attempt and keeps the installation identity', async () => {
    getAttributionTokenMock
      .mockResolvedValueOnce('first')
      .mockResolvedValueOnce('fresh');
    postMock.mockResolvedValueOnce({ data: { code: 30_012, data: null } });
    const report = () =>
      reportAppleAdsInstallAttribution('https://utility.onekey.so', 'inst-1');

    await expect(report()).resolves.toBe('retry');
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(markReportedMock).not.toHaveBeenCalled();

    await report();
    await report();
    expect(getAttributionTokenMock).toHaveBeenCalledTimes(2);
    expect(postMock).toHaveBeenCalledTimes(2);
    expect(postMock).toHaveBeenNthCalledWith(
      2,
      '/utility/v1/install-attribution/apple-ads',
      { attributionToken: 'fresh', installedAt: installationTimeMs },
      { headers: { 'x-onekey-instance-id': 'inst-1' } },
    );
    expect(markReportedMock).toHaveBeenCalledTimes(1);
  });

  it('stops after a second token rejection until the next session', async () => {
    postMock.mockResolvedValue({ data: { code: 30_012, data: null } });
    const report = () =>
      reportAppleAdsInstallAttribution('https://utility.onekey.so', 'inst-1');

    await expect(report()).resolves.toBe('retry');
    await expect(report()).resolves.toBeUndefined();
    await report();
    expect(postMock).toHaveBeenCalledTimes(2);
    expect(getAttributionTokenMock).toHaveBeenCalledTimes(2);
    expect(markReportedMock).not.toHaveBeenCalled();

    resetAppleAdsAttributionSessionForTest();
    await expect(report()).resolves.toBe('retry');
    expect(postMock).toHaveBeenCalledTimes(3);
  });

  it('stops retrying in-session on a permanent 400 response without persisting handled', async () => {
    postMock.mockResolvedValueOnce({
      data: {
        code: 400,
        message: 'Invalid installation timestamp',
        data: null,
      },
    });

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );
    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );

    expect(postMock).toHaveBeenCalledTimes(1);
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it('settles only this session when Axios rejects the permanent HTTP 400', async () => {
    postMock.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          code: 400,
          message: 'Invalid installation timestamp',
          data: null,
        },
      },
    });
    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );
    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(getAttributionTokenMock).toHaveBeenCalledTimes(1);
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it.each([
    [503, 400],
    [400, 503],
  ])('keeps HTTP %i with code %i retryable', async (status, code) => {
    const error = { isAxiosError: true, response: { status, data: { code } } };
    postMock.mockRejectedValueOnce(error);
    await expect(
      reportAppleAdsInstallAttribution('https://utility.onekey.so', 'inst-1'),
    ).rejects.toBe(error);
    expect(markReportedMock).not.toHaveBeenCalled();
    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );
    expect(postMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    undefined,
    { handled: false, delivery: 'server' },
    { handled: true, attribution: true, duplicate: false },
    { handled: true },
  ])('leaves an incomplete exchange retryable: %o', async (data) => {
    postMock.mockResolvedValueOnce({ data: { data } });

    await expect(
      reportAppleAdsInstallAttribution('https://utility.onekey.so', 'inst-1'),
    ).rejects.toThrow('Apple Ads attribution exchange is incomplete');

    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'omits echoed tokens from response diagnostics (confirmed: %s)',
    async (confirmed) => {
      const token = 'synthetic-attribution-token';
      getAttributionTokenMock.mockResolvedValueOnce(token);
      postMock.mockResolvedValueOnce({
        data: {
          code: token,
          data: confirmed
            ? { handled: true, delivery: 'server' }
            : { handled: token, delivery: token },
        },
      });

      const report = reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'inst-1',
      );
      if (confirmed) {
        await expect(report).resolves.toBeUndefined();
        expect(markReportedMock).toHaveBeenCalledTimes(1);
        expect(logAppleAdsMock).toHaveBeenLastCalledWith(
          expect.objectContaining({ step: 'handled', code: undefined }),
        );
      } else {
        await expect(report).rejects.toThrow(
          'Apple Ads attribution exchange is incomplete',
        );
        expect(markReportedMock).not.toHaveBeenCalled();
        expect(logAppleAdsMock).toHaveBeenLastCalledWith(
          expect.objectContaining({
            step: 'error',
            reason: 'incomplete_exchange',
            code: undefined,
          }),
        );
      }
      expect(JSON.stringify(logAppleAdsMock.mock.calls)).not.toContain(token);
    },
  );

  it.each(['testFlight', 'other', 'unknown'] as const)(
    'proceeds without gating on installer %s and records installer in local logs',
    async (installer) => {
      getInstallerPackageNameAsyncMock.mockResolvedValueOnce(installer);

      await reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'inst-1',
      );

      expect(getInstallationTimeMock).toHaveBeenCalledTimes(1);
      expect(getAttributionTokenMock).toHaveBeenCalledTimes(1);
      expect(postMock).toHaveBeenCalledTimes(1);
      expect(markReportedMock).toHaveBeenCalledWith(
        'install_attr_apple_ads_v1',
        '1',
      );
      expect(logAppleAdsMock).toHaveBeenCalledWith(
        expect.objectContaining({
          step: 'handled',
          installer,
        }),
      );
    },
  );

  it('continues when best-effort installer lookup fails', async () => {
    getInstallerPackageNameAsyncMock.mockRejectedValueOnce(
      new Error('StoreKit unavailable'),
    );

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );

    expect(postMock).toHaveBeenCalledTimes(1);
    expect(logAppleAdsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        step: 'handled',
        installer: 'error',
      }),
    );
  });

  it('returns debug info including token and metadata for dev settings', async () => {
    getInstallerPackageNameAsyncMock.mockResolvedValueOnce('testFlight');
    getInstallationTimeMock.mockResolvedValueOnce(installationTimeMs + 0.5);
    getReportedMock.mockResolvedValueOnce('1');

    const info = await getAppleAdsAttributionDebugInfo();

    expect(info).toEqual({
      token: 'QXBwbGVBdHRyaWJ1dGlvbkRhdGE=',
      installedAt: installationTimeMs,
      installer: 'testFlight',
      reported: true,
    });
  });

  it('reuses the installation ID and timestamp when retrying across UTC dates', async () => {
    const installedAt = new Date('2026-11-17T12:00:00.000Z').getTime();
    getInstallationTimeMock.mockResolvedValue(installedAt);
    markReportedMock.mockRejectedValueOnce(new Error('storage unavailable'));

    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-11-17T23:59:59.000Z'));
      await expect(
        reportAppleAdsInstallAttribution('https://utility.onekey.so', 'inst-1'),
      ).rejects.toThrow('storage unavailable');
      jest.setSystemTime(new Date('2026-11-18T00:00:01.000Z'));
      await reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'inst-1',
      );
    } finally {
      jest.useRealTimers();
    }

    for (const retry of [1, 2]) {
      expect(postMock).toHaveBeenNthCalledWith(
        retry,
        '/utility/v1/install-attribution/apple-ads',
        expect.objectContaining({ installedAt }),
        { headers: { 'x-onekey-instance-id': 'inst-1' } },
      );
    }
  });

  it('does not mark the request handled when utility delivery fails', async () => {
    const token = 'synthetic-attribution-token';
    const error = new Error(`network failed: ${token}`);
    getAttributionTokenMock.mockResolvedValueOnce(token);
    postMock.mockRejectedValueOnce(error);

    await expect(
      reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'installation-123',
      ),
    ).rejects.toBe(error);

    expect(markReportedMock).not.toHaveBeenCalled();
    expect(logAppleAdsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        step: 'error',
        reason: 'exchange_request_failed',
      }),
    );
    expect(JSON.stringify(logAppleAdsMock.mock.calls)).not.toContain(token);
  });

  it('retries when Utility could not enqueue the event', async () => {
    postMock.mockRejectedValueOnce(new Error('queue is unavailable'));

    await expect(
      reportAppleAdsInstallAttribution('https://utility.onekey.so', 'inst-1'),
    ).rejects.toThrow('queue is unavailable');
    expect(markReportedMock).not.toHaveBeenCalled();

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'inst-1',
    );
    expect(postMock).toHaveBeenCalledTimes(2);
    expect(markReportedMock).toHaveBeenCalledTimes(1);
  });

  it('marks an old installation without requesting a token', async () => {
    getInstallationTimeMock.mockResolvedValue(
      Date.now() - 8 * 24 * 60 * 60 * 1000,
    );

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );

    expect(getAttributionTokenMock).not.toHaveBeenCalled();
    expect(postMock).not.toHaveBeenCalled();
    expect(markReportedMock).toHaveBeenCalledWith(
      'install_attr_apple_ads_v1',
      '1',
    );
  });

  it('skips attribution already handled', async () => {
    getReportedMock.mockResolvedValue('1');

    await reportAppleAdsInstallAttribution(
      'https://utility.onekey.so',
      'installation-123',
    );

    expect(getInstallationTimeMock).not.toHaveBeenCalled();
    expect(getAttributionTokenMock).not.toHaveBeenCalled();
    expect(postMock).not.toHaveBeenCalled();
  });

  it('does not mark a missing attribution token as handled', async () => {
    getAttributionTokenMock.mockResolvedValueOnce(undefined);

    await expect(
      reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'installation-123',
      ),
    ).rejects.toThrow('Apple Ads attribution token is empty');

    expect(postMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
  });

  it('does not mark a failed token request as handled', async () => {
    const token = 'synthetic-attribution-token';
    const error = new Error(`AdServices failed: ${token}`);
    getAttributionTokenMock.mockRejectedValueOnce(error);

    await expect(
      reportAppleAdsInstallAttribution(
        'https://utility.onekey.so',
        'installation-123',
      ),
    ).rejects.toBe(error);

    expect(postMock).not.toHaveBeenCalled();
    expect(markReportedMock).not.toHaveBeenCalled();
    expect(logAppleAdsMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        step: 'error',
        reason: 'token_request_failed',
      }),
    );
    expect(JSON.stringify(logAppleAdsMock.mock.calls)).not.toContain(token);
  });
});
