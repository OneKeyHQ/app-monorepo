import { Analytics } from '.';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import platformEnv from '../platformEnv';

const mockPost = jest.fn(() => Promise.resolve());
const mockGetDeviceCpuTier = jest.fn(() => 'high');
const mockGetDeviceInfo = jest.fn(() =>
  Promise.resolve({ deviceId: 'device-id' }),
);

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    create: () => ({ post: mockPost }),
  },
}));

jest.mock('../appGlobals', () => ({
  __esModule: true,
  default: {},
}));

jest.mock('../modules3rdParty/webEmebd/postMessage', () => ({
  EWebEmbedPostMessageType: { TrackEvent: 'TrackEvent' },
  postMessage: jest.fn(),
}));

jest.mock('../performance/devicePerformanceTier', () => ({
  getDeviceCpuTier: mockGetDeviceCpuTier,
}));

jest.mock('../platformEnv', () => ({
  __esModule: true,
  default: {
    appPlatform: 'web',
    buildNumber: '1',
    isDev: false,
    isE2E: false,
    isNative: false,
    isWeb: true,
    isWebEmbed: false,
    version: '1.0.0',
  },
}));

jest.mock('../request/InterceptorConsts', () => ({
  headerPlatform: 'web',
}));

jest.mock('../utils/ipTableUtils', () => ({
  isSupportIpTablePlatform: () => false,
}));

jest.mock('./deviceInfo', () => ({
  getDeviceInfo: () => mockGetDeviceInfo(),
}));

async function waitForPostCount(expectedCount: number) {
  for (let i = 0; i < 10; i += 1) {
    if (mockPost.mock.calls.length >= expectedCount) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe('Analytics tier', () => {
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    mockPost.mockClear();
    mockPost.mockResolvedValue(undefined);
    mockGetDeviceCpuTier.mockClear();
    mockGetDeviceInfo.mockClear();
    mockGetDeviceCpuTier.mockReturnValue('high');
    mockGetDeviceInfo.mockResolvedValue({ deviceId: 'device-id' });
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  it('adds the resolved tier to event and profile requests', async () => {
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    analytics.trackEvent('testEvent', { tier: 1 });
    await waitForPostCount(1);

    expect(mockPost).toHaveBeenNthCalledWith(
      1,
      '/utility/v1/track/event',
      expect.objectContaining({
        eventName: 'testEvent',
        eventProps: expect.objectContaining({ tier: 3 }),
      }),
    );

    analytics.updateUserProfile({ hwWalletCount: 2 });
    await waitForPostCount(2);

    expect(mockPost).toHaveBeenNthCalledWith(
      2,
      '/utility/v1/track/attributes',
      expect.objectContaining({
        attributes: expect.objectContaining({ tier: 3 }),
      }),
    );
    expect(mockGetDeviceCpuTier).toHaveBeenCalledTimes(1);
  });

  it('sends dedupe fields in the body and keeps other events unchanged', async () => {
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    await analytics.trackEventAsync('availabilitySnapshot', {
      $insertId: 'snapshot-1',
      $timestamp: 1_700_000_000_000,
      api_wallet_ok: 3,
    });

    const [, body] = mockPost.mock.calls[0] as unknown as [
      string,
      {
        insertId?: string;
        timestamp?: number;
        eventProps: Record<string, unknown>;
      },
    ];
    expect(body.insertId).toBe('snapshot-1');
    expect(body.timestamp).toBe(1_700_000_000_000);
    expect(body.eventProps).toMatchObject({ api_wallet_ok: 3 });
    expect(body.eventProps).not.toHaveProperty('$insertId');
    expect(body.eventProps).not.toHaveProperty('$timestamp');

    await analytics.trackEventAsync('testEvent', { foo: 'bar' });

    const [, plainBody] = mockPost.mock.calls[1] as unknown as [
      string,
      Record<string, unknown>,
    ];
    expect(Object.keys(plainBody).toSorted()).toEqual([
      'eventName',
      'eventProps',
    ]);
  });

  it('shares complete device info across concurrent first requests', async () => {
    let resolveDeviceInfo:
      | ((deviceInfo: { deviceId: string }) => void)
      | undefined;
    mockGetDeviceInfo.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDeviceInfo = resolve;
      }),
    );
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    analytics.trackEvent('testEvent');
    analytics.updateUserProfile({ hwWalletCount: 2 });
    resolveDeviceInfo?.({ deviceId: 'device-id' });
    await waitForPostCount(2);

    expect(mockGetDeviceInfo).toHaveBeenCalledTimes(1);
    expect(mockGetDeviceCpuTier).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v1/track/event',
      expect.objectContaining({
        eventProps: expect.objectContaining({ tier: 3 }),
      }),
    );
    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v1/track/attributes',
      expect.objectContaining({
        attributes: expect.objectContaining({ tier: 3 }),
      }),
    );
  });

  it('waits for event delivery and propagates request failures', async () => {
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    await analytics.trackEventAsync('confirmedEvent', { source: 'campaign' });

    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v1/track/event',
      expect.objectContaining({
        eventName: 'confirmedEvent',
        eventProps: expect.objectContaining({ source: 'campaign' }),
      }),
    );

    mockPost.mockRejectedValueOnce(new OneKeyLocalError('network failed'));

    await expect(
      analytics.trackEventAsync('confirmedEvent', { source: 'campaign' }),
    ).rejects.toThrow('network failed');
  });

  it('rejects confirmed delivery before analytics is initialized', async () => {
    const analytics = new Analytics();

    await expect(analytics.trackEventAsync('confirmedEvent')).rejects.toThrow(
      'Analytics is not initialized',
    );
  });

  it('waits for profile delivery and propagates request failures', async () => {
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    await analytics.updateUserProfileAsync({
      isOneKeyIdLoggedIn: false,
      isPrimeActive: false,
    });

    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v1/track/attributes',
      expect.objectContaining({
        distinctId: 'instance-id',
        attributes: expect.objectContaining({
          isOneKeyIdLoggedIn: false,
          isPrimeActive: false,
        }),
      }),
    );

    mockPost.mockRejectedValueOnce(new OneKeyLocalError('network failed'));

    await expect(
      analytics.updateUserProfileAsync({
        isOneKeyIdLoggedIn: true,
        isPrimeActive: true,
      }),
    ).rejects.toThrow('network failed');
  });

  it('rejects confirmed profile delivery before analytics is initialized', async () => {
    const analytics = new Analytics();

    await expect(
      analytics.updateUserProfileAsync({ isOneKeyIdLoggedIn: false }),
    ).rejects.toThrow('Analytics is not initialized');
  });

  it('resolves whenInitialized after init and immediately when already ready', async () => {
    const analytics = new Analytics();
    let initialized = false;
    const pending = analytics.whenInitialized().then(() => {
      initialized = true;
    });

    expect(initialized).toBe(false);
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });
    await pending;
    expect(initialized).toBe(true);

    await expect(analytics.whenInitialized()).resolves.toBeUndefined();
  });

  it('sends events with the medium fallback when tier enrichment fails', async () => {
    mockGetDeviceCpuTier.mockImplementationOnce(() => {
      throw new OneKeyLocalError('segment runtime mismatch');
    });
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    analytics.trackEvent('testEvent');
    await waitForPostCount(1);

    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v1/track/event',
      expect.objectContaining({
        eventName: 'testEvent',
        eventProps: expect.objectContaining({
          deviceId: 'device-id',
          tier: 2,
        }),
      }),
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      '[Analytics] Failed to load device performance tier:',
      expect.any(Error),
    );
  });

  it('sends events when device info enrichment fails', async () => {
    mockGetDeviceInfo.mockRejectedValueOnce(
      new OneKeyLocalError('device info unavailable'),
    );
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    analytics.trackEvent('testEvent');
    await waitForPostCount(1);

    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v1/track/event',
      expect.objectContaining({
        eventName: 'testEvent',
        eventProps: expect.objectContaining({ tier: 3 }),
      }),
    );
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      '[Analytics] Failed to load device info:',
      expect.any(Error),
    );
  });
});

describe('Analytics page address', () => {
  const originalLocation = Object.getOwnPropertyDescriptor(
    globalThis,
    'location',
  );
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');

  afterEach(() => {
    platformEnv.isWeb = true;
    for (const [key, descriptor] of [
      ['location', originalLocation],
      ['window', originalWindow],
    ] as const) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  });

  it.each([
    [
      'https://app.onekey.so/prime/redeem?code=REDEEM-CODE#REDEEM-HASH',
      'https://app.onekey.so/prime/redeem',
    ],
    [
      'https://app.onekey.so/prime/redeem/?code=REDEEM-CODE#/REDEEM-HASH',
      'https://app.onekey.so/prime/redeem/',
    ],
    [
      'https://app.onekey.so/wallet?ref=email#section',
      'https://app.onekey.so/wallet',
    ],
    [
      'https://app.onekey.so/modal/SignatureConfirmModal/TxConfirmFromDApp?query=QUERY-TEXT',
      'https://app.onekey.so/modal/SignatureConfirmModal/TxConfirmFromDApp',
    ],
    [
      'https://app.onekey.so/market/token/evm--1/0xdac17f958d2ee523a2206206994597c13d831ec7?from=home',
      'https://app.onekey.so/market/token/evm--1/0xdac17f958d2ee523a2206206994597c13d831ec7',
    ],
    [
      'https://app.onekey.so/url-account/evm/0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
      'https://app.onekey.so/url-account/evm',
    ],
    ['https://app.onekey.so/', 'https://app.onekey.so/'],
    [
      'chrome-extension://extension-id/ui-standalone-window.html#/iOSFullScreen/DAppConnectionModal/NostrSignEventModal?query=QUERY-TEXT',
      'chrome-extension://extension-id/ui-standalone-window.html#/iOSFullScreen/DAppConnectionModal/NostrSignEventModal',
    ],
    [
      'chrome-extension://extension-id/ui-expand-tab.html#/onboarding/get-started',
      'chrome-extension://extension-id/ui-expand-tab.html#/onboarding/get-started',
    ],
    [
      'chrome-extension://extension-id/ui-expand-tab.html',
      'chrome-extension://extension-id/ui-expand-tab.html',
    ],
    [
      'file:///modal/SignatureConfirmModal/MessageConfirmFromDApp?query=QUERY-TEXT',
      'file:///modal/SignatureConfirmModal/MessageConfirmFromDApp',
    ],
    [
      'file:///Users/FOLDER-NAME/Library/Application%20Support/bundles/6.9.0/index.html',
      'file:///index.html',
    ],
    [
      'file:///C:/Users/FOLDER-NAME/AppData/Roaming/bundles/6.9.0/index.html#section',
      'file:///index.html',
    ],
  ])('sends the route of %s', async (href, expected) => {
    const location = new URL(href);
    platformEnv.isWeb = location.protocol === 'https:';
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: location,
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location },
    });
    mockPost.mockClear();
    mockPost.mockResolvedValue(undefined);
    mockGetDeviceCpuTier.mockReturnValue('high');
    mockGetDeviceInfo.mockResolvedValue({ deviceId: 'device-id' });
    const analytics = new Analytics();
    analytics.init({ instanceId: 'instance-id', baseURL: 'https://utility' });

    await analytics.trackEventAsync('primeEvent');

    expect(mockPost).toHaveBeenCalledWith(
      '/utility/v1/track/event',
      expect.objectContaining({
        eventProps: expect.objectContaining({ currentUrl: expected }),
      }),
    );
    expect(JSON.stringify(mockPost.mock.calls)).not.toMatch(
      /REDEEM-CODE|REDEEM-HASH|QUERY-TEXT|FOLDER-NAME/,
    );
    expect(globalThis.location.href).toBe(href);
  });
});
