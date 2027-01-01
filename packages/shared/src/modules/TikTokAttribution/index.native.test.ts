// cspell:ignore Postback
const mockPlatform = {
  isNativeMainThread: true,
  isNativeIOS: true,
  isDev: false,
  isNativeIOSStore: true,
  isE2E: false,
};
const mockInstaller = jest.fn();
const mockSuppressed = jest.fn();
const mockReadFile = jest.fn();
const mockExists = jest.fn();
const mockNativeModule = jest.fn();
jest.mock('react-native', () => ({
  TurboModuleRegistry: { get: mockNativeModule },
}));
jest.mock('@onekeyfe/react-native-device-utils', () => ({
  ReactNativeDeviceUtils: { getInstallerPackageNameAsync: mockInstaller },
}));
const mockFreshInstall = jest.fn(() => true);
const mockMasking = jest.fn(() => false);
const mockInitialize = jest.fn(async (_config: unknown) => ({ success: true }));
const mockTrackEvent = jest.fn(async (_event: string) => undefined);
const mockFlush = jest.fn(async () => undefined);
const mockGetItem = jest.fn(
  async (_key: string): Promise<string | null> => null,
);
const mockSetItem = jest.fn(async (_key: string, _value: string) => undefined);
const mockFetch = jest.fn();

jest.mock('../../platformEnv', () => ({
  __esModule: true,
  default: mockPlatform,
}));
jest.mock('../../utils/freshInstallDetector', () => ({
  isFreshInstallSync: () => mockFreshInstall(),
}));
jest.mock('../../travelMode', () => ({
  travelModeManager: { isMaskingDataSync: () => mockMasking() },
}));
jest.mock('../../storage/appStorage', () => ({
  __esModule: true,
  default: { getItem: mockGetItem, setItem: mockSetItem },
}));
jest.mock('../../modules3rdParty/react-native-file-logger', () => ({
  NativeLogger: { write: jest.fn() },
  LogLevel: { Info: 1, Warning: 2 },
}));
jest.mock('../../modules3rdParty/react-native-fs', () => ({
  __esModule: true,
  default: {
    MainBundlePath: '/app',
    DocumentDirectoryPath: '/documents',
    readFile: mockReadFile,
    exists: mockExists,
  },
}));
jest.mock('@tiktok-for-business/react-native-sdk', () => ({
  __esModule: true,
  default: {
    initialize: mockInitialize,
    trackEvent: mockTrackEvent,
    flush: mockFlush,
  },
}));

const config = () => ({
  version: 1,
  enabled: true,
  revision: 1,
  expiresAt: Date.now() + 10_000,
  measurementMode: 'nonTrackingInstall',
  ios: { appIds: ['123', '456'], sdkAccessToken: 'test-only' },
});

let originalFetch: typeof globalThis.fetch;

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  mockFreshInstall.mockReturnValue(true);
  mockMasking.mockReturnValue(false);
  mockPlatform.isNativeMainThread = true;
  mockPlatform.isNativeIOS = true;
  mockPlatform.isDev = false;
  mockPlatform.isE2E = false;
  mockPlatform.isNativeIOSStore = true;
  mockExists.mockResolvedValue(true);
  mockInstaller.mockResolvedValue('appStore');
  mockNativeModule.mockReturnValue({});
  mockSuppressed.mockResolvedValue(false);
  mockReadFile.mockResolvedValue(JSON.stringify(config()));
  mockGetItem.mockResolvedValue(null);
  mockFetch.mockResolvedValue({ ok: true, json: async () => config() });
  originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

async function start() {
  const { startTikTokInstallAttribution } = await import('./index.native');
  await Promise.all([
    startTikTokInstallAttribution(mockSuppressed),
    startTikTokInstallAttribution(mockSuppressed),
  ]);
}

it('initializes once with multiple accounts and emits only InstallApp', async () => {
  await start();
  expect(mockInitialize).toHaveBeenCalledTimes(1);
  expect(mockInitialize).toHaveBeenCalledWith(
    expect.objectContaining({
      tiktokAppId: ['123', '456'],
      disableAutoTrack: true,
      disablePayTrack: true,
      disableEnhancedDataPostbackTrack: true,
      ios: { disableSKAdNetworkSupport: true },
    }),
  );
  expect(mockTrackEvent).toHaveBeenCalledTimes(1);
  expect(mockTrackEvent).toHaveBeenCalledWith('InstallApp');
  expect(mockSetItem).toHaveBeenCalledTimes(1);
  expect(mockFlush).toHaveBeenCalledTimes(1);
});

it('does not initialize on an existing installation, including upgrades', async () => {
  mockFreshInstall.mockReturnValue(false);
  await start();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('does not initialize Android before its native privacy audit', async () => {
  mockPlatform.isNativeIOS = false;
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('does not initialize in the background JS runtime', async () => {
  mockPlatform.isNativeMainThread = false;
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('fails closed on a remote outage', async () => {
  mockFetch.mockResolvedValue({ ok: false });
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('does not submit a second event when the SDK retries the original account list', async () => {
  mockFreshInstall.mockReturnValue(false);
  mockGetItem.mockResolvedValue(
    JSON.stringify({
      revision: 1,
      appIds: ['123', '456'],
      retryUntil: Date.now() + 1000,
      testMode: false,
    }),
  );
  await start();
  expect(mockInitialize).toHaveBeenCalledTimes(1);
  expect(mockTrackEvent).not.toHaveBeenCalled();
  expect(mockFlush).toHaveBeenCalledTimes(1);
});

it('never replays an existing install queue into changed accounts', async () => {
  mockFreshInstall.mockReturnValue(false);
  mockGetItem.mockResolvedValue(
    JSON.stringify({
      revision: 1,
      appIds: ['789'],
      retryUntil: Date.now() + 1000,
      testMode: false,
    }),
  );
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('uses the release bundle by default when there is no remote override', async () => {
  mockFetch.mockResolvedValue({ ok: false, status: 404 });
  mockReadFile.mockResolvedValue(JSON.stringify(config().ios));
  await start();
  expect(mockReadFile).toHaveBeenCalledWith(
    '/app/tiktok-attribution.json',
    'utf8',
  );
  expect(mockInitialize).toHaveBeenCalledWith(
    expect.objectContaining({
      tiktokAppId: ['123', '456'],
      debug: { enabled: false, logLevel: 'none' },
    }),
  );
  expect(mockTrackEvent).toHaveBeenCalledTimes(1);
});

it.each([{ enabled: false }, { ...config(), expiresAt: 1 }, {}])(
  'does not fall back to bundled credentials when the override is disabled or invalid',
  async (value) => {
    mockFetch.mockResolvedValue({ ok: true, json: async () => value });
    await start();
    expect(mockReadFile).not.toHaveBeenCalled();
    expect(mockInitialize).not.toHaveBeenCalled();
  },
);

it.each(['testFlight', 'other', 'unknown'])(
  'excludes %s installations',
  async (installer) => {
    mockInstaller.mockResolvedValue(installer);
    await start();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockInitialize).not.toHaveBeenCalled();
  },
);

it('does not send after app reset', async () => {
  mockSuppressed.mockResolvedValue(true);
  await start();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('stops before SDK initialization if reset starts during the config fetch', async () => {
  mockFetch.mockImplementationOnce(async () => {
    mockSuppressed.mockResolvedValue(true);
    return { ok: true, json: async () => config() };
  });
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('does not flush if reset begins while the SDK accepts the event', async () => {
  mockTrackEvent.mockImplementationOnce(async () => {
    mockSuppressed.mockResolvedValue(true);
    return undefined;
  });
  await start();
  expect(mockTrackEvent).toHaveBeenCalledTimes(1);
  expect(mockFlush).not.toHaveBeenCalled();
});

it('caps the first submission at 24 hours even for a longer override', async () => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ...config(), expiresAt: now + 2 * day }),
    });
    mockSetItem.mockImplementationOnce(async () => {
      clock.mockReturnValue(now + day);
      return undefined;
    });
    await start();
    expect(mockSetItem).toHaveBeenCalledTimes(1);
    expect(mockTrackEvent).not.toHaveBeenCalled();
    expect(mockFlush).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
});

it('fails closed if reset state cannot be read', async () => {
  mockSuppressed.mockRejectedValue(new Error('unavailable'));
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('never loads the SDK in an old native shell', async () => {
  mockNativeModule.mockReturnValue(null);
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('never submits E2E events', async () => {
  mockPlatform.isE2E = true;
  await start();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('only reads test configuration in development', async () => {
  mockPlatform.isDev = true;
  mockPlatform.isNativeIOSStore = false;
  await start();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockInitialize).toHaveBeenCalledWith(
    expect.objectContaining({
      debug: { enabled: true, logLevel: 'none' },
    }),
  );
});

it('never falls back to production in development without a test file', async () => {
  mockPlatform.isDev = true;
  mockExists.mockResolvedValue(false);
  await start();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockInitialize).not.toHaveBeenCalled();
});

it('does not request config in travel mode', async () => {
  mockMasking.mockReturnValue(true);
  await start();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockInitialize).not.toHaveBeenCalled();
});
