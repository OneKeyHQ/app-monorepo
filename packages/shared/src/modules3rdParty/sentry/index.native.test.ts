type INativeSentryOptions = Parameters<
  typeof import('@sentry/react-native').init
>[0];

const initMock = jest.fn<void, [INativeSentryOptions]>();
const captureExceptionMock = jest.fn();
const nativeRejectionOptionsMock = jest.fn();

function passthrough<T>(value: T): T {
  return value;
}

jest.mock('@sentry/react-native', () => ({
  init: initMock,
  captureException: captureExceptionMock,
  reactNativeErrorHandlersIntegration: jest.fn((options) => ({
    name: 'ReactNativeErrorHandlers',
    options,
  })),
  nativeCrash: jest.fn(),
  reactNavigationIntegration: jest.fn(() => 'navigationIntegration'),
  withErrorBoundary: jest.fn(passthrough),
  withProfiler: jest.fn(passthrough),
  wrap: jest.fn(passthrough),
}));

// The repository's web Jest preset excludes native SDK ESM from transforms.
// Execute the installed helper source so its error normalization stays real.
jest.mock('@sentry/react-native/dist/js/utils/error', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('node:fs') as typeof import('node:fs');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const vm = require('node:vm') as typeof import('node:vm');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const swc = require('@swc/core') as typeof import('@swc/core');
  const source = fs.readFileSync(
    require.resolve('@sentry/react-native/dist/js/utils/error'),
    'utf8',
  );
  const { code } = swc.transformSync(source, {
    jsc: { target: 'es2022', parser: { syntax: 'ecmascript' } },
    module: { type: 'commonjs' },
  });
  const sdkExports = {};
  vm.runInNewContext(code, { exports: sdkExports });
  return sdkExports;
});

jest.mock('../../errors/nativePromiseRejectionTracker.native', () => ({
  setNativePromiseRejectionTrackingOptions: nativeRejectionOptionsMock,
}));

describe('initSentry', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalLockdown = process.env.ONEKEY_MOBILE_LOCKDOWN;
  const originalHermes = Object.getOwnPropertyDescriptor(
    globalThis,
    'HermesInternal',
  );

  beforeEach(() => {
    initMock.mockClear();
    captureExceptionMock.mockClear();
    nativeRejectionOptionsMock.mockClear();
    jest.resetModules();
    process.env.NODE_ENV = 'production';
  });

  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  afterEach(() => {
    if (originalLockdown === undefined)
      delete process.env.ONEKEY_MOBILE_LOCKDOWN;
    else process.env.ONEKEY_MOBILE_LOCKDOWN = originalLockdown;
    if (originalHermes)
      Object.defineProperty(globalThis, 'HermesInternal', originalHermes);
    else Reflect.deleteProperty(globalThis, 'HermesInternal');
  });

  test.each([true, false])(
    'keeps Sentry rejection capture through the prepared native observer: hermes=%s',
    (hermes) => {
      Object.defineProperty(globalThis, 'HermesInternal', {
        configurable: true,
        value: { hasPromise: () => hermes },
      });
      delete process.env.ONEKEY_MOBILE_LOCKDOWN;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { initSentry } =
        require('./index.native') as typeof import('./index.native');
      initSentry();
      const integrations = initMock.mock.calls[0][0].integrations;
      expect(Array.isArray(integrations)).toBe(true);
      if (!Array.isArray(integrations)) return;
      expect(integrations[0]).toMatchObject({
        name: 'ReactNativeErrorHandlers',
        options: { onunhandledrejection: false },
      });
      integrations
        .find((integration) => integration.name === 'OneKeyNativePromiseErrors')
        ?.setupOnce?.();
      expect(nativeRejectionOptionsMock).toHaveBeenCalledTimes(1);
      const options = nativeRejectionOptionsMock.mock.calls[0][0] as {
        allRejections: boolean;
        onUnhandled: (id: number, error: unknown) => void;
        onHandled: (id: number) => void;
      };
      expect(options.allRejections).toBe(true);
      for (const rejection of [
        new Error('fixture'),
        { stack: 'fixture stack' },
        'fixture',
        undefined,
      ]) {
        options.onUnhandled(7, rejection);
        expect(captureExceptionMock).toHaveBeenLastCalledWith(rejection, {
          data: { id: 7 },
          originalException: rejection,
          syntheticException:
            rejection && typeof rejection === 'object' && 'stack' in rejection
              ? undefined
              : expect.objectContaining({ framesToPop: 3 }),
          mechanism: { handled: true, type: 'onunhandledrejection' },
        });
      }
      options.onHandled(7);
      expect(captureExceptionMock).toHaveBeenCalledTimes(4);
    },
  );

  test('rollback preserves the default Sentry integrations', () => {
    Object.defineProperty(globalThis, 'HermesInternal', {
      configurable: true,
      value: { hasPromise: () => true },
    });
    process.env.ONEKEY_MOBILE_LOCKDOWN = 'false';
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { initSentry } =
      require('./index.native') as typeof import('./index.native');
    initSentry();
    expect(initMock.mock.calls[0][0].integrations).toEqual([]);
    expect(nativeRejectionOptionsMock).not.toHaveBeenCalled();
  });

  test('omits tracesSampleRate and profilesSampleRate for React Native production init', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports, global-require
      const {
        initSentry,
      }: {
        initSentry: () => void;
      } = require('./index.native');

      initSentry();
    });

    expect(initMock).toHaveBeenCalledTimes(1);
    expect(initMock.mock.calls[0][0].tracesSampleRate).toBeUndefined();
    expect(initMock.mock.calls[0][0].profilesSampleRate).toBeUndefined();
    expect(initMock.mock.calls[0][0].autoInitializeNativeSdk).toBe(false);
    expect(initMock.mock.calls[0][0].enableNativeCrashHandling).toBeUndefined();
    expect(initMock.mock.calls[0][0].enableNdk).toBeUndefined();
    expect(initMock.mock.calls[0][0].enableAppHangTracking).toBeUndefined();
    expect(initMock.mock.calls[0][0].maxCacheItems).toBeUndefined();
    expect(initMock.mock.calls[0][0].attachScreenshot).toBe(false);
    expect(initMock.mock.calls[0][0].attachViewHierarchy).toBe(false);
    expect(initMock.mock.calls[0][0].sendDefaultPii).toBe(false);
  });

  test('sanitizes sensitive data with the React Native v10 event callback', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports, global-require
      const {
        initSentry,
      }: {
        initSentry: () => void;
      } = require('./index.native');

      initSentry();
    });

    const event = {
      type: undefined,
      breadcrumbs: [
        {
          category: 'navigation',
          data: { from: 'Home', to: 'WalletDetails' },
        },
      ],
      exception: {
        values: [
          {
            value:
              'secret 0x0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
            stacktrace: {
              frames: [
                {
                  context_line: 'abandon ability able',
                },
              ],
            },
          },
        ],
      },
    };
    const beforeSend = initMock.mock.calls[0][0].beforeSend;
    expect(beforeSend).toBeDefined();
    const result = beforeSend?.(event, {});

    expect(result).toBe(event);
    expect(event.exception.values[0].value).toBe('secret ****');
    expect(event.exception.values[0].stacktrace.frames[0].context_line).toBe(
      '**** **** ****',
    );
    expect(event.breadcrumbs).toEqual([]);
  });

  // Recorded breadcrumbs are copied to the native SDK, whose crash reports do
  // not pass through beforeSend.
  test('cuts a request URL as it is recorded', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports, global-require
      const {
        initSentry,
      }: {
        initSentry: () => void;
      } = require('./index.native');

      initSentry();
    });

    const beforeBreadcrumb = initMock.mock.calls[0][0].beforeBreadcrumb;
    expect(beforeBreadcrumb).toBeDefined();

    expect(
      [
        'https://utility.onekeycn.com/utility/v1/help-center/search?keyword=abandon%20ability%20able&limit=5',
        // The help center page the Perps guide search opens, as the risk check
        // sends it.
        'https://utility.onekeycn.com/utility/v1/discover/check-host?url=https:%2F%2Fhelp.onekey.so%3Fq%3Dabandon%2520ability%2520able&from=app',
        'https://prime.onekeytest.com/prime/v1/user/device/device-1',
        'https://user:pass@rpc.example.com:8545/v2/key-1?a=1',
        '/utility/v1/market/detail?queryId=1&networkId=evm--1',
      ].map((url) =>
        beforeBreadcrumb?.({
          category: 'xhr',
          type: 'http',
          data: { method: 'GET', url, status_code: 200 },
        }),
      ),
    ).toEqual(
      [
        'https://utility.onekeycn.com/utility/v1/help-center',
        'https://utility.onekeycn.com/utility/v1/discover',
        'https://prime.onekeytest.com/prime/v1/user',
        'https://rpc.example.com:8545',
        '<redacted-url>',
      ].map((url) => ({
        category: 'xhr',
        type: 'http',
        data: { method: 'GET', url, status_code: 200 },
      })),
    );

    const otherBreadcrumbs = [
      { category: 'navigation', data: { from: 'Home', to: 'WalletDetails' } },
      { category: 'touch', message: 'button' },
    ];
    expect(
      otherBreadcrumbs.map((breadcrumb) => beforeBreadcrumb?.(breadcrumb)),
    ).toEqual(otherBreadcrumbs);
  });

  test('records a contract lookup without its 32-byte hex', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports, global-require
      const {
        initSentry,
      }: {
        initSentry: () => void;
      } = require('./index.native');

      initSentry();
    });
    // secp256k1 private key 1: as text it has the form of a token contract.
    const hex64 = `0x${'0'.repeat(63)}1`;
    const detailUrl = 'https://swap.onekeycn.com/swap/v1/token/detail';
    const query = `?networkId=aptos--1&contractAddress=${hex64}`;
    const beforeBreadcrumb = initMock.mock.calls[0][0].beforeBreadcrumb;
    expect(beforeBreadcrumb).toBeDefined();

    // A request keeps neither its query nor the hex, in the URL or beside it.
    const recorded = beforeBreadcrumb?.({
      category: 'xhr',
      data: {
        method: 'GET',
        url: `${detailUrl}${query}`,
        'http.query': query,
        'http.fragment': '#top',
      },
    });
    expect(recorded?.data).toEqual({
      method: 'GET',
      url: 'https://swap.onekeycn.com/swap/v1/token',
    });
    expect(JSON.stringify(recorded)).not.toContain(hex64.slice(2));

    // The contract lookup redaction from #14977 still runs in this hook: a
    // relative URL of a breadcrumb that is not a request keeps its query, but
    // not the hex.
    expect(
      beforeBreadcrumb?.({
        category: 'console',
        data: { url: `/swap/v1/token/detail${query}` },
      })?.data,
    ).toEqual({
      url: '/swap/v1/token/detail?networkId=aptos--1&contractAddress=****',
    });
  });

  test.each([
    [false, 2, 'Operation was cancelled', 'main'],
    [true, 2, 'Operation was cancelled', 'bg'],
    [true, 201, 'Device was disconnected', 'bg'],
    [false, 102, 'Bluetooth is powered off', 'main'],
    [false, '2', 'Operation was cancelled', undefined],
    [false, 1000, 'Operation was cancelled', undefined],
  ])(
    'keeps the BLE rejection and adds bounded diagnostics: bg=%s, code=%s',
    (isBackground, errorCode, message, runtime) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { default: platformEnv } =
        require('../../platformEnv') as typeof import('../../platformEnv');
      platformEnv.isNativeBackgroundThread = isBackground;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { initSentry } =
        require('./index.native') as typeof import('./index.native');
      initSentry();

      const event = {
        type: undefined,
        exception: { values: [{ type: 'BleError', value: message }] },
        tags: { existing: 'tag' },
      };
      const originalException = Object.assign(new Error(message), {
        name: 'BleError',
        errorCode,
        reason: 'fixture with private native details',
      });
      const beforeSend = initMock.mock.calls[0][0].beforeSend;
      expect(beforeSend?.(event, { originalException })).toBe(event);
      expect(event.tags).toEqual({
        existing: 'tag',
        ...(runtime && {
          'ble.error_code': errorCode,
          'ble.js_runtime': runtime,
        }),
      });
    },
  );

  test.each([
    ['onunhandledrejection', 2, {}, true],
    [
      'onunhandledrejection',
      2,
      { reason: 'BLE frame write transaction replaced' },
      false,
    ],
    ['onunhandledrejection', 2, { attErrorCode: 3 }, false],
    ['onunhandledrejection', 2, { iosErrorCode: 7 }, false],
    ['onunhandledrejection', 2, { androidErrorCode: 133 }, false],
    [
      'onunhandledrejection',
      2,
      { cause: new Error('GATT write failed') },
      false,
    ],
    ['onunhandledrejection', 3, {}, false],
    ['onunhandledrejection', 201, {}, false],
    ['generic', 2, {}, false],
  ])(
    'filters bare BLE cancellations only: %s code=%s details=%o',
    (mechanism, errorCode, details, expectedDrop) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { initSentry } =
        require('./index.native') as typeof import('./index.native');
      initSentry();

      const message = 'Operation was cancelled';
      const event = {
        type: undefined,
        exception: {
          values: [
            {
              type: 'BleError',
              value: message,
              mechanism: { type: mechanism },
            },
          ],
        },
      };
      const originalException = Object.assign(new Error(message), {
        name: 'BleError',
        errorCode,
        attErrorCode: null,
        iosErrorCode: null,
        androidErrorCode: null,
        reason: null,
        ...details,
      });
      const beforeSend = initMock.mock.calls[0][0].beforeSend;
      const result = beforeSend?.(event, { originalException });
      expect(result).toBe(expectedDrop ? null : event);
      if (originalException.reason === 'BLE frame write transaction replaced') {
        expect(result).toMatchObject({
          tags: { 'ble.frame_write_replaced': true },
        });
      }
    },
  );
});
