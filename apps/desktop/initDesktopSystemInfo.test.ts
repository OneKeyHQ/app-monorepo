import type { IAppDeviceInfoData } from '@onekeyhq/shared/src/appDeviceInfo/types';

const mockGetSystemInfo = jest.fn();
let mockSystemInfoCallsBeforeFirstRead: number | undefined;
let mockFirstRead: Promise<IAppDeviceInfoData> | undefined;
const mockStartupOrder: string[] = [];

jest.mock('@onekeyhq/shared/src/polyfills', () => ({}));
jest.mock('@onekeyhq/shared/src/performance/init', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/hydration/hydrate', () => ({}));
jest.mock('@onekeyhq/kit-bg/src/desktopApis/instance/desktopApiProxy', () => {
  mockStartupOrder.push('proxy');
  return {
    __esModule: true,
    default: { system: { getSystemInfo: mockGetSystemInfo } },
  };
});
jest.mock(
  '@onekeyhq/shared/src/security/sesHarden/installDesktopRenderer',
  () => {
    mockStartupOrder.push('hardening');
    return {};
  },
);
jest.mock('@onekeyhq/shared/src/appDeviceInfo/desktopSystemInfoProbe', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/shared/src/appDeviceInfo/desktopSystemInfoProbe')
  >('@onekeyhq/shared/src/appDeviceInfo/desktopSystemInfoProbe');
  return {
    ...actual,
    registerDesktopSystemInfoProbe: jest
      .fn(actual.registerDesktopSystemInfoProbe)
      .mockImplementation((probe) => {
        mockStartupOrder.push('probe');
        actual.registerDesktopSystemInfoProbe(probe);
      }),
  };
});
jest.mock('@onekeyhq/shared/src/utils/freshInstallDetector', () => ({
  initFirstLaunchForApp: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/shared/src/appDeviceInfo/utils/expoDevice', () => ({
  getExpoDeviceResult: () => ({}),
}));
jest.mock('@onekeyhq/shared/src/appDeviceInfo/utils/uaParser', () => ({
  getUAParserResult: async () => ({
    browser: {},
    cpu: {},
    device: { model: 'Macintosh' },
    engine: {},
    os: { name: 'macOS' },
  }),
}));
jest.mock('expo', () => ({ registerRootComponent: jest.fn() }));
jest.mock(
  '#onekey-icon-assets',
  () => ({ preloadDesktopSidebarIcons: jest.fn() }),
  { virtual: true },
);
jest.mock('./App', () => {
  const { default: appDeviceInfo } = jest.requireActual<
    typeof import('@onekeyhq/shared/src/appDeviceInfo/appDeviceInfo')
  >('@onekeyhq/shared/src/appDeviceInfo/appDeviceInfo');

  mockStartupOrder.push('app');
  mockSystemInfoCallsBeforeFirstRead = mockGetSystemInfo.mock.calls.length;
  mockFirstRead = appDeviceInfo.getDeviceInfo();
  return { __esModule: true, default: () => null };
});

const rendererGlobals = ['location', 'desktopApi', 'desktopApiProxy'] as const;
const originalDescriptors = rendererGlobals.map((key) =>
  Object.getOwnPropertyDescriptor(globalThis, key),
);

beforeEach(() => {
  mockGetSystemInfo.mockReset();
  mockSystemInfoCallsBeforeFirstRead = undefined;
  mockFirstRead = undefined;
  mockStartupOrder.length = 0;
});

afterEach(() => {
  rendererGlobals.forEach((key, index) => {
    const descriptor = originalDescriptors[index];
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  });
});

it.each([
  { name: 'main', search: '', handshake: false, probe: true },
  { name: 'main with handshake', search: '', handshake: true, probe: true },
  { name: 'tray', search: '?render=tray', handshake: true, probe: false },
  {
    name: 'tray without handshake',
    search: '?render=tray',
    handshake: false,
    probe: false,
  },
])(
  'handles the first device info read in $name',
  async ({ search, handshake, probe }) => {
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      value: { search },
    });
    Object.defineProperty(globalThis, 'desktopApi', {
      configurable: true,
      value: handshake ? { sendTrayReady: jest.fn() } : {},
    });
    Object.defineProperty(globalThis, 'desktopApiProxy', {
      configurable: true,
      value: { system: { getSystemInfo: mockGetSystemInfo } },
    });
    mockGetSystemInfo.mockResolvedValue({
      system: { model: 'MacBook Pro' },
      os: { distro: 'macOS' },
    });

    await jest.isolateModulesAsync(async () => {
      await import('./index.js');
    });

    expect(mockSystemInfoCallsBeforeFirstRead).toBe(0);
    await expect(mockFirstRead).resolves.toMatchObject({
      displayName: probe ? 'MacBook Pro' : 'Macintosh',
    });
    expect(mockGetSystemInfo).toHaveBeenCalledTimes(probe ? 1 : 0);
    expect(mockStartupOrder).toEqual(
      probe
        ? ['proxy', 'hardening', 'probe', 'app']
        : ['proxy', 'hardening', 'app'],
    );
  },
);
