const mockGet = jest.fn<
  Promise<{
    headers: { date?: string | number; Date?: string; age?: string };
    status?: number;
    request?: { responseURL?: string };
  }>,
  [string, unknown]
>();
const mockEmit = jest.fn<void, [string, unknown]>();
const mockTimeCheckLog = jest.fn();
const mockTimeRefreshLog = jest.fn();
const mockGetClient = jest.fn(async () => ({
  get: mockGet,
  defaults: { baseURL: 'https://wallet.onekeycn.com', headers: {} },
}));
const mockTrustedDomain = jest.fn(async () => true);
const mockGetEndpoint = jest.fn(async () => 'https://wallet.onekeycn.com');
const mockOfficialWalletEndpoint = jest.fn(() => 'https://wallet.onekeycn.com');

jest.mock('../appApiClient/appApiClient', () => ({
  appApiClient: {
    getClient: () => mockGetClient(),
  },
}));

jest.mock('../config/appConfig', () => ({
  ONEKEY_HEALTH_CHECK_URL: '/wallet/v1/health',
}));

jest.mock('../config/endpointsMap', () => ({
  endpointsMap: {
    prod: { wallet: 'https://wallet.onekeycn.com' },
    test: { wallet: 'https://wallet.onekeytest.com' },
  },
  getEndpointsMap: async () => ({ wallet: mockOfficialWalletEndpoint() }),
  getEndpointByServiceName: () => mockGetEndpoint(),
}));

jest.mock('../eventBus/appEventBus', () => ({
  EAppEventBusNames: {
    LocalSystemTimeInvalid: 'LocalSystemTimeInvalid',
    LocalSystemTimeStatusChanged: 'LocalSystemTimeStatusChanged',
  },
  appEventBus: { emit: (...args: [string, unknown]) => mockEmit(...args) },
}));

jest.mock('../platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true, isDev: false, isExtension: false },
}));

jest.mock('../logger/logger', () => ({
  defaultLogger: {
    app: {
      systemTime: { check: mockTimeCheckLog, refresh: mockTimeRefreshLog },
    },
  },
}));

jest.mock('../request/requestHelper', () => ({
  __esModule: true,
  default: { checkIsOneKeyDomain: () => mockTrustedDomain() },
}));

jest.mock('../storage/appStorage', () => ({
  __esModule: true,
  default: {
    syncStorage: {
      getNumber: () => undefined,
      set: jest.fn(),
    },
  },
}));

const BASE_TIME = Date.parse('2030-01-01T00:00:00.000Z');
const MINUTE = 60_000;
const SLEEP_TIME = 12 * 60 * MINUTE;
let monotonicTime: number;
let systemTimeUtils: typeof import('./systemTimeUtils').default;

function expectNoTimeError() {
  expect(mockEmit).not.toHaveBeenCalledWith(
    'LocalSystemTimeInvalid',
    undefined,
  );
}

describe('system time error notifications', () => {
  beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    mockGet.mockReset();
    mockGetClient.mockReset();
    mockGetClient.mockImplementation(async () => ({
      get: mockGet,
      defaults: { baseURL: 'https://wallet.onekeycn.com', headers: {} },
    }));
    jest.useFakeTimers({ doNotFake: ['performance'] });
    jest.setSystemTime(BASE_TIME);
    monotonicTime = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => monotonicTime);
    systemTimeUtils = (await import('./systemTimeUtils')).default;
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    mockEmit.mockClear();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([
    { origin: 'https://wallet.onekeycn.com', projected: true },
    { origin: 'https://unexpected.test', projected: false },
    { origin: 'https://wallet.onekeytest.com', projected: false },
    { origin: 'https://wallet.onekeycn.com', projected: false, badNonce: true },
    {
      origin: 'https://wallet.onekeycn.com',
      projected: false,
      cachedAge: '10',
    },
  ])(
    'backprojects only an exact first-party health receipt ($origin projected=$projected badNonce=$badNonce cachedAge=$cachedAge)',
    async ({ origin, projected, badNonce, cachedAge }) => {
      // Begin before the current runtime's first estimate.
      jest.resetModules();
      systemTimeUtils = (await import('./systemTimeUtils')).default;
      const assertLocalClock = BASE_TIME + 600;
      jest.setSystemTime(assertLocalClock);
      monotonicTime = 1000;
      const resolveTime =
        systemTimeUtils.captureColdCloudActionTime(assertLocalClock);
      mockGet.mockImplementation(async (_path, options) => {
        const params = (
          options as { params: { timestamp: number; nonce: string } }
        ).params;
        const responseURL = new URL('/wallet/v1/health', origin);
        responseURL.searchParams.set('_', 'system_time_utils');
        responseURL.searchParams.set('timestamp', String(params.timestamp));
        responseURL.searchParams.set(
          'nonce',
          badNonce ? 'different' : params.nonce,
        );
        monotonicTime += 250.25;
        jest.setSystemTime(assertLocalClock + 250);
        return {
          status: 200,
          request: { responseURL: responseURL.href },
          headers: { date: new Date(BASE_TIME).toUTCString(), age: cachedAge },
        };
      });
      await expect(systemTimeUtils.refreshServerTime()).resolves.toBe(true);
      monotonicTime += 300.25;
      expect(resolveTime?.()).toBe(
        projected ? BASE_TIME - 251 : assertLocalClock,
      );
      monotonicTime += MINUTE;
      expect(resolveTime?.()).toBe(
        projected ? BASE_TIME - 251 : assertLocalClock,
      );
    },
  );

  it.each([
    'normal-business-sample',
    'business-sample-ahead',
    'wall-jump',
    'monotonic-rewind',
    'health-source-change',
    'settings-source-invalidated',
    'stale-window',
    'explicit-reset',
  ] as const)(
    'keeps only a valid cold action receipt through interleaved updates: %s',
    async (scenario) => {
      jest.resetModules();
      systemTimeUtils = (await import('./systemTimeUtils')).default;
      const actionWall = BASE_TIME + 20 * MINUTE;
      jest.setSystemTime(actionWall);
      monotonicTime = 1000;
      const resolveTime =
        systemTimeUtils.captureColdCloudActionTime(actionWall);
      mockGet.mockImplementation(async (_path, options) => {
        const { params } = options as {
          params: { timestamp: number; nonce: string };
        };
        const responseURL = new URL(
          '/wallet/v1/health',
          scenario === 'health-source-change' && mockGet.mock.calls.length > 1
            ? 'https://wallet.onekeytest.com'
            : 'https://wallet.onekeycn.com',
        );
        responseURL.searchParams.set('_', 'system_time_utils');
        responseURL.searchParams.set('timestamp', String(params.timestamp));
        responseURL.searchParams.set('nonce', params.nonce);
        monotonicTime += 250;
        jest.setSystemTime(Date.now() + 250);
        return {
          status: 200,
          request: { responseURL: responseURL.href },
          headers: { date: new Date(BASE_TIME).toUTCString() },
        };
      });
      await expect(systemTimeUtils.refreshServerTime()).resolves.toBe(true);
      await systemTimeUtils.handleServerResponseDate({
        source: 'axios',
        url: 'https://wallet.onekeycn.com/wallet/v1/example',
        headerDate: new Date(
          scenario === 'business-sample-ahead'
            ? actionWall + MINUTE
            : BASE_TIME,
        ).toUTCString(),
      });
      if (scenario === 'business-sample-ahead') {
        expect(systemTimeUtils.lastServerTime).toBe(actionWall + MINUTE);
      }
      if (scenario === 'wall-jump') jest.setSystemTime(Date.now() + 2500);
      if (scenario === 'monotonic-rewind') monotonicTime = 1100;
      if (scenario === 'stale-window') {
        monotonicTime += MINUTE;
        jest.setSystemTime(Date.now() + MINUTE);
      }
      if (scenario === 'settings-source-invalidated')
        systemTimeUtils.invalidateColdCloudActionTime();
      if (scenario === 'explicit-reset')
        systemTimeUtils.lastServerTime = undefined;
      if (scenario === 'health-source-change') {
        mockGetEndpoint.mockResolvedValue('https://wallet.onekeytest.com');
        try {
          await expect(systemTimeUtils.refreshServerTime()).resolves.toBe(true);
        } finally {
          mockGetEndpoint.mockResolvedValue('https://wallet.onekeycn.com');
        }
      }
      const shouldProject =
        scenario === 'normal-business-sample' ||
        scenario === 'business-sample-ahead';
      expect(resolveTime?.()).toBe(
        shouldProject ? BASE_TIME - 250 : actionWall,
      );
    },
  );

  it('does not bind an old endpoint lookup still pending at a settings change', async () => {
    jest.resetModules();
    systemTimeUtils = (await import('./systemTimeUtils')).default;
    const actionWall = BASE_TIME + 20 * MINUTE;
    jest.setSystemTime(actionWall);
    let releaseOldEndpoint: (endpoint: string) => void = () => undefined;
    mockGetEndpoint.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          releaseOldEndpoint = resolve;
        }),
    );
    mockGet.mockImplementation(async (_path, options) => {
      const { params } = options as {
        params: { timestamp: number; nonce: string };
      };
      const responseURL = new URL(
        '/wallet/v1/health',
        'https://wallet.onekeycn.com',
      );
      responseURL.searchParams.set('_', 'system_time_utils');
      responseURL.searchParams.set('timestamp', String(params.timestamp));
      responseURL.searchParams.set('nonce', params.nonce);
      monotonicTime += 250;
      jest.setSystemTime(Date.now() + 250);
      return {
        status: 200,
        request: { responseURL: responseURL.href },
        headers: { date: new Date(BASE_TIME).toUTCString() },
      };
    });
    const oldRefresh = systemTimeUtils.refreshServerTime();
    expect(mockGet).not.toHaveBeenCalled();
    systemTimeUtils.invalidateColdCloudActionTime();
    const resolveTimeForNewSource =
      systemTimeUtils.captureColdCloudActionTime(actionWall);
    releaseOldEndpoint('https://wallet.onekeycn.com');
    await expect(oldRefresh).resolves.toBe(true);
    expect(systemTimeUtils.lastServerTime).toBe(BASE_TIME);
    expect(resolveTimeForNewSource?.()).toBe(actionWall);
  });

  it('does not backproject an unverified in-process or persisted estimate', async () => {
    jest.resetModules();
    systemTimeUtils = (await import('./systemTimeUtils')).default;
    const actionWall = BASE_TIME + 500;
    systemTimeUtils.lastServerTime = BASE_TIME;
    const resolveTime = systemTimeUtils.captureColdCloudActionTime(actionWall);
    expect(resolveTime).toBeDefined();
    monotonicTime += 100;
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    expect(resolveTime?.()).toBe(actionWall);
  });

  it('keeps initial and periodic healthy time checks silent', async () => {
    mockGet.mockImplementation(async () => ({
      headers: { date: new Date(Date.now()).toUTCString() },
    }));
    systemTimeUtils.startServerTimeInterval();

    for (let i = 0; i < 3; i += 1) {
      monotonicTime += 5 * MINUTE;
      await jest.advanceTimersByTimeAsync(5 * MINUTE);
    }

    expect(mockGet).toHaveBeenCalledTimes(4);
    expect(systemTimeUtils.systemTimeStatus).toBe('VALID');
    expect(mockTimeCheckLog).not.toHaveBeenCalled();
    expect(mockTimeRefreshLog).not.toHaveBeenCalled();
  });

  it('logs the first anomaly and recovery while bounding rapid state changes', () => {
    for (let i = 0; i < 20; i += 1) {
      monotonicTime += 1000;
      jest.setSystemTime(Date.now() + 1000);
      systemTimeUtils.updateServerTime({
        serverTime: BASE_TIME,
        localTime: BASE_TIME + 20 * MINUTE,
      });
      systemTimeUtils.updateServerTime({
        serverTime: BASE_TIME,
        localTime: BASE_TIME,
      });
    }

    expect(mockTimeCheckLog).toHaveBeenCalledTimes(2);
    expect(mockTimeCheckLog).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ status: 'INVALID', differenceMs: 20 * MINUTE }),
    );
    expect(mockTimeCheckLog).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ previousStatus: 'INVALID', status: 'VALID' }),
    );

    monotonicTime += MINUTE;
    jest.setSystemTime(Date.now() + MINUTE);
    systemTimeUtils.updateServerTime({
      serverTime: BASE_TIME,
      localTime: BASE_TIME + 20 * MINUTE,
    });
    expect(mockTimeCheckLog).toHaveBeenCalledTimes(3);
    expect(mockTimeCheckLog).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'INVALID', suppressedCount: 19 }),
    );
  });

  it('retains a rate-limited recovery for the next healthy check', () => {
    systemTimeUtils.updateServerTime({
      serverTime: BASE_TIME,
      localTime: BASE_TIME + 20 * MINUTE,
    });
    monotonicTime += MINUTE;
    jest.setSystemTime(Date.now() + MINUTE);
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    systemTimeUtils.updateServerTime({
      serverTime: BASE_TIME,
      localTime: BASE_TIME + 20 * MINUTE,
    });
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    expect(mockTimeCheckLog).toHaveBeenCalledTimes(3);

    monotonicTime += MINUTE;
    jest.setSystemTime(Date.now() + MINUTE);
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    expect(mockTimeCheckLog).toHaveBeenCalledTimes(4);
    expect(mockTimeCheckLog).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'VALID', suppressedCount: 1 }),
    );
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    expect(mockTimeCheckLog).toHaveBeenCalledTimes(4);
  });

  it('bounds repeated refresh failures and reports the suppressed count', async () => {
    mockGet.mockRejectedValue(new Error('Offline'));
    for (let i = 0; i < 10; i += 1) {
      await expect(systemTimeUtils.refreshServerTime()).rejects.toThrow(
        'Offline',
      );
    }
    expect(mockTimeRefreshLog).toHaveBeenCalledTimes(1);

    monotonicTime += MINUTE;
    jest.setSystemTime(Date.now() + MINUTE);
    await expect(systemTimeUtils.refreshServerTime()).rejects.toThrow(
      'Offline',
    );
    expect(mockTimeRefreshLog).toHaveBeenCalledTimes(2);
    expect(mockTimeRefreshLog).toHaveBeenLastCalledWith(
      expect.objectContaining({ result: 'request-error', suppressedCount: 9 }),
    );
  });

  it.each(['network failure', 'missing Date'])(
    'does not blame the local clock after sleep and %s, preserving sync guards',
    async (failure) => {
      if (failure === 'network failure') {
        mockGet.mockRejectedValue(new Error('Offline after resume'));
      } else {
        mockGet.mockResolvedValue({ headers: {} });
      }
      systemTimeUtils.startServerTimeInterval();
      jest.setSystemTime(BASE_TIME + SLEEP_TIME);
      monotonicTime += 5 * MINUTE;
      await jest.advanceTimersByTimeAsync(5 * MINUTE);

      expectNoTimeError();
      expect(systemTimeUtils.systemTimeStatus).toBe('INVALID');
      expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);
      expect(mockEmit).toHaveBeenCalledWith('LocalSystemTimeStatusChanged', {
        status: 'INVALID',
        isTimeErrorConfirmed: false,
      });
      expect(systemTimeUtils.getEstimatedServerTime()).toBe(
        BASE_TIME + 5 * MINUTE,
      );
      expect(systemTimeUtils.getCorrectedCloudSyncNow()).toEqual({
        time: BASE_TIME + 5 * MINUTE,
        source: 'estimated',
      });
      expect(
        systemTimeUtils.isCloudSyncDataTimeFuturePoisoned({
          dataTime: BASE_TIME + SLEEP_TIME,
          tolerance: 10 * MINUTE,
        }),
      ).toBe(true);
      expect(systemTimeUtils.getTimeNow()).toBe(BASE_TIME + 1);
    },
  );

  it('keeps an awake clock valid when the periodic request fails', async () => {
    mockGet.mockRejectedValue(new Error('Offline'));
    systemTimeUtils.startServerTimeInterval();
    monotonicTime += 5 * MINUTE;
    await jest.advanceTimersByTimeAsync(5 * MINUTE);

    expectNoTimeError();
    expect(systemTimeUtils.systemTimeStatus).toBe('VALID');
  });

  it.each([10 * MINUTE, 20 * MINUTE, -20 * MINUTE])(
    'still reports a local clock offset of %i ms confirmed by a fresh response',
    async (offset) => {
      jest.setSystemTime(BASE_TIME + offset);
      mockGet.mockResolvedValue({
        headers: { date: new Date(BASE_TIME).toUTCString() },
      });

      await expect(systemTimeUtils.refreshServerTime()).resolves.toBe(true);

      expect(systemTimeUtils.systemTimeStatus).toBe('INVALID');
      expect(systemTimeUtils.isTimeErrorConfirmed).toBe(true);
      expect(mockEmit).toHaveBeenLastCalledWith(
        'LocalSystemTimeInvalid',
        undefined,
      );
    },
  );

  it('recovers through the existing time update when a fresh response arrives after sleep', async () => {
    mockGet.mockRejectedValueOnce(new Error('Offline after resume'));
    systemTimeUtils.startServerTimeInterval();
    jest.setSystemTime(BASE_TIME + SLEEP_TIME);
    monotonicTime += 5 * MINUTE;
    await jest.advanceTimersByTimeAsync(5 * MINUTE);
    expect(systemTimeUtils.systemTimeStatus).toBe('INVALID');

    const now = Date.now();
    mockGet.mockResolvedValue({
      headers: { date: new Date(now).toUTCString() },
    });
    await systemTimeUtils.refreshServerTime();

    expectNoTimeError();
    expect(systemTimeUtils.systemTimeStatus).toBe('VALID');
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);
    expect(systemTimeUtils.lastServerTime).toBe(now);
    expect(systemTimeUtils.getCorrectedCloudSyncNow()).toEqual({
      time: now,
      source: 'estimated',
    });
  });

  it.each([SLEEP_TIME, -SLEEP_TIME])(
    'does not notify when wall time jumps by %i ms during the health request',
    async (elapsed) => {
      mockGet.mockImplementation(async () => {
        jest.setSystemTime(BASE_TIME + elapsed);
        monotonicTime += 1000;
        return { headers: { date: new Date(BASE_TIME).toUTCString() } };
      });

      await expect(systemTimeUtils.refreshServerTime()).resolves.toBe(true);

      expectNoTimeError();
      expect(systemTimeUtils.systemTimeStatus).toBe('INVALID');
      expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);
      expect(systemTimeUtils.lastServerTime).toBe(BASE_TIME);
      expect(mockTimeRefreshLog).toHaveBeenCalledWith(
        expect.objectContaining({
          result: 'stale-response',
          requestDurationMs: elapsed,
        }),
      );
    },
  );

  it('does not notify for an old business response while preserving its time update', async () => {
    jest.setSystemTime(BASE_TIME + SLEEP_TIME);

    await systemTimeUtils.handleServerResponseDate({
      source: 'axios',
      headerDate: new Date(BASE_TIME).toUTCString(),
      url: 'https://wallet.onekeycn.com/wallet/v1/network/list',
    });

    expectNoTimeError();
    expect(systemTimeUtils.systemTimeStatus).toBe('INVALID');
    expect(systemTimeUtils.lastServerTime).toBe(BASE_TIME);
  });

  it('notifies once when the health response also passes through the interceptor', async () => {
    jest.setSystemTime(BASE_TIME + 20 * MINUTE);
    const date = new Date(BASE_TIME).toUTCString();
    mockGet.mockImplementation(async () => {
      await systemTimeUtils.handleServerResponseDate({
        source: 'axios',
        headerDate: date,
        url: 'https://wallet.onekeycn.com/wallet/v1/health',
      });
      return { headers: { date } };
    });

    await systemTimeUtils.refreshServerTime();

    expect(
      mockEmit.mock.calls.filter(([name]) => name === 'LocalSystemTimeInvalid'),
    ).toHaveLength(1);
  });

  it('confirms a real clock error despite slow client setup and a network retry', async () => {
    jest.setSystemTime(BASE_TIME + 20 * MINUTE);
    mockGetClient.mockImplementation(async () => {
      jest.setSystemTime(Date.now() + 20_000);
      monotonicTime += 20_000;
      return {
        get: mockGet,
        defaults: { baseURL: 'https://wallet.onekeycn.com', headers: {} },
      };
    });
    mockGet.mockImplementation(async () => {
      jest.setSystemTime(Date.now() + 11_000);
      monotonicTime += 11_000;
      return {
        headers: { date: new Date(BASE_TIME + 31_000).toUTCString() },
      };
    });

    await systemTimeUtils.refreshServerTime();

    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(true);
    expect(mockEmit).toHaveBeenCalledWith('LocalSystemTimeStatusChanged', {
      status: 'INVALID',
      isTimeErrorConfirmed: true,
    });
    expect(mockEmit).toHaveBeenCalledWith('LocalSystemTimeInvalid', undefined);
    expect(mockTimeRefreshLog).not.toHaveBeenCalled();
  });

  it('checks the clock on startup even when a business response already seeded it', async () => {
    jest.setSystemTime(BASE_TIME + 20 * MINUTE);
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    expect(systemTimeUtils.hasFreshServerTimeInCurrentProcess()).toBe(true);
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);
    mockGet.mockResolvedValue({
      headers: { date: new Date(BASE_TIME).toUTCString() },
    });

    systemTimeUtils.startServerTimeInterval();
    await jest.advanceTimersByTimeAsync(0);

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(true);
    expect(mockEmit).toHaveBeenCalledWith('LocalSystemTimeInvalid', undefined);
  });

  it('shares the startup refresh with a concurrent freshness request', async () => {
    let resolveRefresh: (value: boolean) => void = () => undefined;
    const refreshPromise = new Promise<boolean>((resolve) => {
      resolveRefresh = resolve;
    });
    const refreshServerTime = jest
      .spyOn(systemTimeUtils, 'refreshServerTime')
      .mockReturnValue(refreshPromise);
    jest
      .spyOn(systemTimeUtils, 'hasFreshServerTimeInCurrentProcess')
      .mockReturnValue(false);

    systemTimeUtils.startServerTimeInterval();
    const ensurePromise = systemTimeUtils.ensureFreshServerTime();

    expect(refreshServerTime).toHaveBeenCalledTimes(1);

    resolveRefresh(true);
    await expect(ensurePromise).resolves.toBe(true);
  });

  it('uses raw steady ticks in an extension regardless of its wall-derived time origin', async () => {
    jest.replaceProperty(
      (await import('../platformEnv')).default,
      'isExtension',
      true,
    );
    const { getLocalMonotonicTimeMs } = await import('./systemTimeUtils');
    const origin = jest
      .spyOn(performance, 'timeOrigin', 'get')
      .mockReturnValue(BASE_TIME);
    monotonicTime = 750.5;
    expect(getLocalMonotonicTimeMs()).toBe(750.5);
    origin.mockReturnValue(BASE_TIME + 60_000);
    monotonicTime = 250.5;
    expect(getLocalMonotonicTimeMs()).toBe(250.5);
    origin.mockReturnValue(NaN);
    expect(getLocalMonotonicTimeMs()).toBe(250.5);
    monotonicTime = NaN;
    expect(getLocalMonotonicTimeMs()).toBeUndefined();
  });

  it('keeps a 35-second-old quote expired when a business Date arrives ten seconds late', async () => {
    mockGet.mockResolvedValueOnce({
      status: 200,
      headers: { date: new Date(BASE_TIME).toUTCString() },
    });
    await systemTimeUtils.refreshServerTime();
    const now = BASE_TIME + 35_000;
    jest.setSystemTime(now);
    monotonicTime += 35_000;
    await systemTimeUtils.handleServerResponseDate({
      source: 'axios',
      headerDate: new Date(now - 10_000).toUTCString(),
      url: 'https://wallet.onekeycn.com/wallet/v1/example',
    });
    expect(systemTimeUtils.getEstimatedServerTime()).toBe(now - 10_000);
    await expect(
      systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
    ).resolves.toEqual({
      earliestMs: now,
      latestMs: now + 1000,
      localTimeMs: now,
      localMonotonicTimeMs: monotonicTime,
    });
    expect(mockGet).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'recalibrates after sleep even if a business Date arrived just after wake (online=%s)',
    async (online) => {
      mockGet.mockResolvedValueOnce({
        status: 200,
        headers: { date: new Date(BASE_TIME).toUTCString() },
      });
      await systemTimeUtils.refreshServerTime();
      const now = BASE_TIME + 45_000;
      jest.setSystemTime(now);
      await systemTimeUtils.handleServerResponseDate({
        source: 'axios',
        headerDate: new Date(now - 10_000).toUTCString(),
        url: 'https://wallet.onekeycn.com/wallet/v1/example',
      });
      expect(systemTimeUtils.getEstimatedServerTime()).toBe(now - 10_000);
      if (online) {
        mockGet.mockResolvedValueOnce({
          status: 200,
          headers: { date: new Date(now).toUTCString() },
        });
      } else {
        mockGet.mockRejectedValueOnce(new Error('Offline'));
      }
      const expected = online
        ? {
            earliestMs: now,
            latestMs: now + 1000,
            localTimeMs: now,
            localMonotonicTimeMs: monotonicTime,
          }
        : undefined;
      await expect(
        Promise.all([
          systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
          systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
        ]),
      ).resolves.toEqual([expected, expected]);
      expect(mockGet).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    [6000, 6000, true],
    [15_000, 15_000, true],
    [15_001, 15_001, false],
    [15_001, 14_900, false],
  ] as const)(
    'bounds the full selected-IP timeout and domain fallback (wall=%i, monotonic=%i, valid=%s)',
    async (wallMs, monotonicMs, valid) => {
      jest.resetModules();
      systemTimeUtils = (await import('./systemTimeUtils')).default;
      const localStart = BASE_TIME + 31_000;
      const domainTime = BASE_TIME + 5000;
      jest.setSystemTime(localStart);
      const cloudTime = systemTimeUtils.captureColdCloudActionTime(localStart);
      mockGet.mockImplementationOnce(async (path, options) => {
        const { params, timeout } = options as {
          params: { timestamp: number; nonce: string; _: string };
          timeout: number;
        };
        expect(timeout).toBe(5000);
        const responseURL = new URL(path, 'https://wallet.onekeycn.com');
        Object.entries(params).forEach(([key, value]) =>
          responseURL.searchParams.set(key, String(value)),
        );
        jest.setSystemTime(localStart + wallMs);
        monotonicTime += monotonicMs;
        return {
          status: 200,
          request: { responseURL: responseURL.href },
          headers: { date: new Date(domainTime).toUTCString() },
        };
      });
      await expect(
        systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
      ).resolves.toEqual(
        valid
          ? {
              earliestMs: domainTime,
              latestMs: domainTime + 1000 + Math.max(wallMs, monotonicMs),
              localTimeMs: localStart + wallMs,
              localMonotonicTimeMs: 1000 + monotonicMs,
            }
          : undefined,
      );
      expect(cloudTime?.()).toBe(localStart);
      expect(mockGet).toHaveBeenCalledTimes(1);
    },
  );

  it.each([-31_000, 31_000])(
    'bounds HTTP Date and round-trip uncertainty across a fixed %i ms offset on selected IP',
    async (deviceOffset) => {
      jest.setSystemTime(BASE_TIME + deviceOffset);
      mockGet.mockImplementationOnce(async () => {
        monotonicTime += 420.25;
        jest.setSystemTime(Date.now() + 420);
        return {
          status: 200,
          request: {},
          headers: { Date: new Date(BASE_TIME).toUTCString() },
        };
      });
      await expect(
        systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
      ).resolves.toEqual({
        earliestMs: BASE_TIME,
        latestMs: BASE_TIME + 1421,
        localTimeMs: BASE_TIME + deviceOffset + 420,
        localMonotonicTimeMs: 1420.25,
      });
      jest.setSystemTime(Date.now() + 45_000);
      monotonicTime += 45_000;
      await expect(
        systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
      ).resolves.toEqual({
        earliestMs: BASE_TIME + 45_000,
        latestMs: BASE_TIME + 46_421,
        localTimeMs: BASE_TIME + deviceOffset + 45_420,
        localMonotonicTimeMs: 46_420.25,
      });
      expect(mockGet).toHaveBeenCalledTimes(1);
    },
  );

  it.each([false, true])(
    'accepts a timed health response via the configured development proxy (extension=%s)',
    async (extension) => {
      const platform = (await import('../platformEnv')).default;
      jest.replaceProperty(platform, 'isDev', true);
      jest.replaceProperty(platform, 'isExtension', extension);
      jest.replaceProperty(process, 'env', {
        ...process.env,
        ONEKEY_PROXY: 'true',
      });
      const location = Object.getOwnPropertyDescriptor(globalThis, 'location');
      const origin = extension
        ? 'http://localhost:3180'
        : 'http://localhost:3001';
      Object.defineProperty(globalThis, 'location', {
        configurable: true,
        value: { origin },
      });
      try {
        mockGetClient.mockResolvedValueOnce({
          get: mockGet,
          defaults: {
            baseURL: extension ? origin : '/',
            headers: { 'X-OneKey-Dev-Proxy': 'https://wallet.onekeycn.com' },
          },
        });
        mockGet.mockImplementationOnce(async (path, options) => {
          const { params } = options as {
            params: { timestamp: number; nonce: string; _: string };
          };
          const url = new URL(path, origin);
          Object.entries(params).forEach(([key, value]) =>
            url.searchParams.set(key, String(value)),
          );
          return {
            status: 200,
            request: { responseURL: url.href },
            headers: { date: new Date(BASE_TIME).toUTCString() },
          };
        });
        await expect(
          systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
        ).resolves.toEqual({
          earliestMs: BASE_TIME,
          latestMs: BASE_TIME + 1000,
          localTimeMs: BASE_TIME,
          localMonotonicTimeMs: monotonicTime,
        });
      } finally {
        if (location) Object.defineProperty(globalThis, 'location', location);
        else Reflect.deleteProperty(globalThis, 'location');
      }
    },
  );

  it('does not confirm a delayed response when both clocks include sleep', async () => {
    mockGet.mockImplementation(async () => {
      jest.setSystemTime(Date.now() + SLEEP_TIME);
      monotonicTime += SLEEP_TIME;
      return { headers: { date: new Date(BASE_TIME).toUTCString() } };
    });

    await systemTimeUtils.refreshServerTime();

    expectNoTimeError();
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);
    expect(mockTimeRefreshLog).toHaveBeenCalledWith(
      expect.objectContaining({ result: 'stale-response' }),
    );
  });

  it.each([
    {
      label: 'a delayed health response',
      wallElapsed: 45_000,
      monotonicElapsed: 45_000,
      recovers: true,
    },
    {
      label: 'a health response spanning clock suspension',
      wallElapsed: 10_000,
      monotonicElapsed: 0,
      recovers: false,
    },
  ])(
    'does not use $label for short-lived data',
    async ({ wallElapsed, monotonicElapsed, recovers }) => {
      const wakeTime = BASE_TIME + wallElapsed;
      mockGet.mockImplementationOnce(async () => {
        jest.setSystemTime(wakeTime);
        monotonicTime += monotonicElapsed;
        return {
          status: 200,
          headers: { date: new Date(BASE_TIME).toUTCString() },
        };
      });
      await expect(systemTimeUtils.refreshServerTime()).resolves.toBe(true);
      await systemTimeUtils.handleServerResponseDate({
        source: 'axios',
        headerDate: new Date(BASE_TIME).toUTCString(),
        url: 'https://wallet.onekeycn.com/wallet/v1/health',
      });
      expect(systemTimeUtils.getEstimatedServerTime()).toBe(BASE_TIME);

      if (recovers) {
        mockGet.mockResolvedValueOnce({
          status: 200,
          headers: { date: new Date(wakeTime).toUTCString() },
        });
      } else {
        mockGet.mockRejectedValueOnce(new Error('Offline'));
      }
      const expected = recovers
        ? {
            earliestMs: wakeTime,
            latestMs: wakeTime + 1000,
            localTimeMs: wakeTime,
            localMonotonicTimeMs: monotonicTime,
          }
        : undefined;
      await expect(
        systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
      ).resolves.toEqual(expected);
      if (recovers) {
        await expect(
          systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
        ).resolves.toEqual(expected);
      }
      expect(mockGet).toHaveBeenCalledTimes(2);
    },
  );

  it.each([SLEEP_TIME, -MINUTE])(
    'records another anomaly after a wall-clock change of %i ms with no monotonic advance',
    async (elapsed) => {
      mockGet.mockRejectedValue(new Error('Offline'));
      await expect(systemTimeUtils.refreshServerTime()).rejects.toThrow(
        'Offline',
      );
      systemTimeUtils.updateServerTime({
        serverTime: BASE_TIME,
        localTime: BASE_TIME + 20 * MINUTE,
      });
      jest.setSystemTime(Date.now() + elapsed);

      await expect(systemTimeUtils.refreshServerTime()).rejects.toThrow(
        'Offline',
      );
      systemTimeUtils.updateServerTime({
        serverTime: BASE_TIME,
        localTime: BASE_TIME + 20 * MINUTE,
      });

      expect(mockTimeRefreshLog).toHaveBeenCalledTimes(2);
      expect(mockTimeCheckLog).toHaveBeenCalledTimes(2);
    },
  );

  it('clears display confirmation on recovery without changing the sync status rules', async () => {
    jest.setSystemTime(BASE_TIME + 20 * MINUTE);
    mockGet.mockResolvedValue({
      headers: { date: new Date(BASE_TIME).toUTCString() },
    });
    await systemTimeUtils.refreshServerTime();
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(true);

    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(true);

    systemTimeUtils.updateServerTime({ serverTime: Date.now() });

    expect(systemTimeUtils.systemTimeStatus).toBe('VALID');
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);
    expect(mockEmit).toHaveBeenLastCalledWith('LocalSystemTimeStatusChanged', {
      status: 'VALID',
      isTimeErrorConfirmed: false,
    });
  });

  it('revokes previous confirmation when sleep leaves only an estimated comparison', async () => {
    jest.setSystemTime(BASE_TIME + 20 * MINUTE);
    mockGet.mockResolvedValueOnce({
      headers: { date: new Date(BASE_TIME).toUTCString() },
    });
    systemTimeUtils.startServerTimeInterval();
    await jest.advanceTimersByTimeAsync(0);
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(true);
    mockEmit.mockClear();
    mockGet.mockRejectedValue(new Error('Offline after resume'));
    jest.setSystemTime(Date.now() + SLEEP_TIME);

    await jest.advanceTimersByTimeAsync(5 * MINUTE);

    expectNoTimeError();
    expect(systemTimeUtils.systemTimeStatus).toBe('INVALID');
    expect(systemTimeUtils.isTimeErrorConfirmed).toBe(false);
    expect(mockEmit).toHaveBeenCalledWith('LocalSystemTimeStatusChanged', {
      status: 'INVALID',
      isTimeErrorConfirmed: false,
    });
  });
});

describe('hardware verification time', () => {
  beforeEach(async () => {
    jest.resetModules();
    jest.clearAllMocks();
    mockGet.mockReset();
    mockTrustedDomain.mockResolvedValue(true);
    mockOfficialWalletEndpoint.mockReturnValue('https://wallet.onekeycn.com');
    mockGetEndpoint.mockResolvedValue('https://wallet.onekeycn.com');
    mockGetClient.mockImplementation(async () => ({
      get: mockGet,
      defaults: { baseURL: 'https://wallet.onekeycn.com', headers: {} },
    }));
    jest.useFakeTimers({ doNotFake: ['performance'] });
    jest.setSystemTime(BASE_TIME);
    monotonicTime = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => monotonicTime);
    systemTimeUtils = (await import('./systemTimeUtils')).default;
    mockGet.mockImplementation(async () => ({
      status: 200,
      headers: { date: new Date(BASE_TIME).toUTCString() },
    }));
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it.each([-316_000, 0, 316_000])(
    'uses server time with local offset %i ms',
    async (offset) => {
      jest.setSystemTime(BASE_TIME + offset);
      expect(await systemTimeUtils.getHardwareVerificationTime()).toBe(
        BASE_TIME,
      );
    },
  );

  it('refreshes on every retry even with a previously valid cached sample', async () => {
    systemTimeUtils.updateServerTime({ serverTime: BASE_TIME - 60_000 });
    await systemTimeUtils.getHardwareVerificationTime();
    jest.setSystemTime(BASE_TIME + SLEEP_TIME);
    await systemTimeUtils.getHardwareVerificationTime();
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(mockGet.mock.calls[0][1]).not.toEqual(mockGet.mock.calls[1][1]);
  });

  it('accounts for bounded network latency using monotonic elapsed time', async () => {
    mockGet.mockImplementation(async () => {
      monotonicTime += 400;
      jest.setSystemTime(BASE_TIME + 400);
      return {
        status: 200,
        headers: { date: new Date(BASE_TIME).toUTCString() },
      };
    });
    expect(await systemTimeUtils.getHardwareVerificationTime()).toBe(
      BASE_TIME + 200,
    );
  });

  it.each([
    [6000, 6000],
    [-1, 0],
    [NaN, 0],
    [Infinity, 0],
    [0, SLEEP_TIME],
    [0, -316_000],
  ])(
    'rejects uncertain elapsed clocks (%i, %i)',
    async (perfDelta, wallDelta) => {
      mockGet.mockImplementation(async () => {
        monotonicTime += perfDelta;
        jest.setSystemTime(BASE_TIME + wallDelta);
        return {
          status: 200,
          headers: { date: new Date(BASE_TIME).toUTCString() },
        };
      });
      expect(
        await systemTimeUtils.getHardwareVerificationTime(),
      ).toBeUndefined();
    },
  );

  it.each([
    undefined,
    '',
    'invalid',
    '123',
    123,
    '0',
    'Thu, 01 Jan 1970 00:00:00 GMT',
  ])(
    'returns no server time for unavailable or invalid Date %s',
    async (date) => {
      systemTimeUtils.updateServerTime({ serverTime: BASE_TIME });
      mockGet.mockResolvedValue({ status: 200, headers: { date } });
      expect(
        await systemTimeUtils.getHardwareVerificationTime(),
      ).toBeUndefined();
    },
  );

  it.each(['1', '-1', 'invalid'])(
    'rejects cached/invalid Age %s',
    async (age) => {
      mockGet.mockResolvedValue({
        status: 200,
        headers: { date: new Date(BASE_TIME).toUTCString(), age },
      });
      expect(
        await systemTimeUtils.getHardwareVerificationTime(),
      ).toBeUndefined();
    },
  );

  it('rejects a failed health response', async () => {
    mockGet.mockResolvedValue({
      status: 503,
      headers: { date: new Date(BASE_TIME).toUTCString() },
    });
    expect(await systemTimeUtils.getHardwareVerificationTime()).toBeUndefined();
  });

  it('propagates network failures and timeouts for retry', async () => {
    mockGet.mockRejectedValue(new Error('timeout'));
    await expect(systemTimeUtils.getHardwareVerificationTime()).rejects.toThrow(
      'timeout',
    );
  });

  it('does not request time without a reliable monotonic clock', async () => {
    monotonicTime = NaN;
    expect(await systemTimeUtils.getHardwareVerificationTime()).toBeUndefined();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('does not request an untrusted source', async () => {
    mockTrustedDomain.mockResolvedValue(false);
    expect(await systemTimeUtils.getHardwareVerificationTime()).toBeUndefined();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('accepts case-insensitive HTTP headers', async () => {
    mockGet.mockImplementation(async (url, config) => ({
      status: 200,
      headers: { Date: new Date(BASE_TIME).toUTCString() },
      request: {
        responseURL: `https://wallet.onekeycn.com${url}?${new URLSearchParams(
          (config as { params: Record<string, string> }).params,
        ).toString()}`,
      },
    }));
    expect(await systemTimeUtils.getHardwareVerificationTime()).toBe(BASE_TIME);
  });

  it('uses the current Wallet base path for time verification', async () => {
    const endpoint = 'https://wallet-new.example.invalid/gateway';
    mockGetEndpoint.mockResolvedValue(endpoint);
    mockOfficialWalletEndpoint.mockReturnValue(endpoint);
    mockGetClient.mockResolvedValue({
      get: mockGet,
      defaults: { baseURL: endpoint, headers: {} },
    });
    mockGet.mockImplementation(async (url, config) => ({
      status: 200,
      headers: { date: new Date(BASE_TIME).toUTCString() },
      request: {
        responseURL: `${endpoint}${url}?${new URLSearchParams(
          (config as { params: Record<string, string> }).params,
        ).toString()}`,
      },
    }));
    expect(await systemTimeUtils.getHardwareVerificationTime()).toBe(BASE_TIME);
    await expect(
      systemTimeUtils.getServerTimeBoundsWithClockRecovery(),
    ).resolves.toMatchObject({
      earliestMs: BASE_TIME,
      latestMs: BASE_TIME + 1000,
    });
  });

  it.each([
    'http://wallet.onekeycn.com/wallet/v1/health',
    'https://other.example.com/health',
  ])('rejects an XHR redirect to %s', async (responseURL) => {
    mockGet.mockResolvedValue({
      status: 200,
      headers: { date: new Date(BASE_TIME).toUTCString() },
      request: { responseURL },
    });
    expect(await systemTimeUtils.getHardwareVerificationTime()).toBeUndefined();
  });

  it.each(['http://wallet.onekeycn.com', 'https://custom.example.com'])(
    'rejects an insecure or custom endpoint %s even if the runtime whitelist allows it',
    async (endpoint) => {
      mockGetEndpoint.mockResolvedValue(endpoint);
      expect(
        await systemTimeUtils.getHardwareVerificationTime(),
      ).toBeUndefined();
      expect(mockGet).not.toHaveBeenCalled();
    },
  );
});
