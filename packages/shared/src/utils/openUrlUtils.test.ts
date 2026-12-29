import { openURL } from 'expo-linking';
import { dismissBrowser, openBrowserAsync } from 'expo-web-browser';

import appGlobals from '@onekeyhq/shared/src/appGlobals';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  dismissNativeInAppBrowser,
  getOneKeyStoreHandoffUrl,
  handleOneKeyStoreLink,
  openStoreUrl,
  openUrlExternal,
  openUrlInApp,
  openUrlInSystemBrowser,
  setForceSystemBrowserForDebug,
} from './openUrlUtils';

jest.mock('@onekeyhq/shared/src/platformEnv', () => {
  const env = {
    isNative: true,
    isNativeIOS: false,
    isNativeAndroid: false,
    isNativeBackgroundThread: false,
    isDesktop: false,
    isDesktopMac: false,
    isExtension: false,
  };
  return { __esModule: true, default: env };
});

jest.mock('expo-linking', () => ({
  canOpenURL: jest.fn().mockResolvedValue(true),
  openSettings: jest.fn().mockResolvedValue(undefined),
  openURL: jest.fn().mockResolvedValue(true),
}));

jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn().mockResolvedValue({ type: 'dismiss' }),
  dismissBrowser: jest.fn().mockResolvedValue({ type: 'dismiss' }),
  WebBrowserPresentationStyle: { OVER_FULL_SCREEN: 'overFullScreen' },
}));

const IN_APP_BROWSER_OPTIONS = {
  createTask: false,
  presentationStyle: 'overFullScreen',
  dismissButtonStyle: 'close',
  enableBarCollapsing: true,
};

const mockEnv = platformEnv as unknown as {
  isNative: boolean;
  isNativeIOS: boolean;
  isNativeBackgroundThread: boolean;
  isDesktopMac: boolean;
  isDesktop: boolean;
  isExtension: boolean;
};
const mockOpenURL = openURL as jest.Mock;
const mockOpenBrowserAsync = openBrowserAsync as jest.Mock;
const mockDismissBrowser = dismissBrowser as jest.Mock;

// The in-app browser call is fire-and-forget behind a dynamic import
// (compiled to a promise-wrapped require by swc), so drain the microtask
// queue before asserting.
const flushPromises = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

describe('store handoff', () => {
  const url = 'https://apps.apple.com/onekey';
  test('does not infer launch failure from Electron denying a new renderer', async () => {
    const open = jest.fn(() => null);
    const previous = globalThis.window;
    Object.assign(globalThis, { window: { open } });
    mockEnv.isNative = false;
    try {
      mockEnv.isDesktop = true;
      await expect(openStoreUrl(url)).resolves.toBeUndefined();
      mockEnv.isDesktop = false;
      await expect(openStoreUrl(url)).resolves.toBe(false);
      expect(open).toHaveBeenCalledTimes(2);
    } finally {
      mockEnv.isNative = true;
      mockEnv.isDesktop = false;
      Object.assign(globalThis, { window: previous });
    }
  });
  test('awaits native handoff, preserves rejection and declines non-HTTPS', async () => {
    mockOpenURL.mockRejectedValueOnce(new Error('Unavailable'));
    await expect(openStoreUrl('http://apps.apple.com/onekey')).resolves.toBe(
      false,
    );
    await expect(openStoreUrl(url)).rejects.toThrow('Unavailable');
    await expect(openStoreUrl(url)).resolves.toBe(true);
  });
});

describe('openUrlExternal (native)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEnv.isNative = true;
    mockEnv.isNativeIOS = true;
    mockEnv.isNativeBackgroundThread = false;
    setForceSystemBrowserForDebug(false);
  });

  test('opens https URLs in the in-app browser, trimmed, full screen', async () => {
    openUrlExternal('  https://help.onekey.so/hc  ');
    await flushPromises();
    await flushPromises();
    expect(mockOpenBrowserAsync).toHaveBeenCalledWith(
      'https://help.onekey.so/hc',
      IN_APP_BROWSER_OPTIONS,
    );
    expect(mockOpenURL).not.toHaveBeenCalled();
  });

  test('awaits the OS handoff and distinguishes invalid links from execution failures', async () => {
    const failure = new Error('Synthetic browser launch failure');
    mockOpenURL.mockRejectedValueOnce(failure);
    await expect(openUrlInSystemBrowser('https://')).resolves.toBe(false);
    expect(mockOpenURL).not.toHaveBeenCalled();
    await expect(openUrlInSystemBrowser('https://example.com')).rejects.toBe(
      failure,
    );
    await expect(openUrlInSystemBrowser('https://example.com')).resolves.toBe(
      true,
    );
    expect(mockOpenURL).toHaveBeenCalledTimes(2);
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
  });

  test('opens http URLs in the in-app browser', async () => {
    openUrlExternal('http://192.168.1.1/admin');
    await flushPromises();
    await flushPromises();
    expect(mockOpenBrowserAsync).toHaveBeenCalledWith(
      'http://192.168.1.1/admin',
      IN_APP_BROWSER_OPTIONS,
    );
  });

  test('hands non-http schemes to the OS', async () => {
    openUrlExternal('wc:abc123@2?relay-protocol=irn');
    openUrlExternal('mailto:hi@onekey.so');
    await flushPromises();
    await flushPromises();
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).toHaveBeenCalledTimes(2);
    expect(mockOpenURL).toHaveBeenCalledWith('wc:abc123@2?relay-protocol=irn');
    expect(mockOpenURL).toHaveBeenCalledWith('mailto:hi@onekey.so');
  });

  test('hands unparseable URLs to the OS', async () => {
    openUrlExternal('not a url at all');
    await flushPromises();
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).toHaveBeenCalledWith('not a url at all');
  });

  test('useSystemBrowser opt-out skips the in-app browser', async () => {
    openUrlExternal('https://accounts.google.com/o/oauth2/auth', {
      useSystemBrowser: true,
    });
    await flushPromises();
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).toHaveBeenCalledWith(
      'https://accounts.google.com/o/oauth2/auth',
    );
  });

  test.each([true, false])(
    'notifies the caller after a successful native system handoff only (success: %s)',
    async (success) => {
      if (!success) mockOpenURL.mockRejectedValueOnce(new Error('No browser'));
      const onNativeSystemBrowserOpened = jest.fn();
      openUrlExternal('https://onekey.so', {
        useSystemBrowser: true,
        onNativeSystemBrowserOpened,
      });
      expect(onNativeSystemBrowserOpened).not.toHaveBeenCalled();
      await flushPromises();
      expect(onNativeSystemBrowserOpened).toHaveBeenCalledTimes(
        success ? 1 : 0,
      );
    },
  );

  test('debug flag forces the system browser', async () => {
    setForceSystemBrowserForDebug(true);
    openUrlExternal('https://onekey.so');
    await flushPromises();
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).toHaveBeenCalledWith('https://onekey.so');
  });

  test('background JS runtime falls back to the system browser', async () => {
    mockEnv.isNativeBackgroundThread = true;
    openUrlExternal('https://onekey.so');
    await flushPromises();
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).toHaveBeenCalledWith('https://onekey.so');
  });

  test.each([
    'https://apps.apple.com/app/id1609559473',
    'https://itunes.apple.com/app/id1609559473',
    'https://testflight.apple.com/join/abc',
    'https://play.google.com/store/apps/details?id=so.onekey.app.wallet',
    'https://www.play.google.com/store/apps/details?id=so.onekey.app.wallet',
    'https://twitter.com/OneKeyHQ',
    'https://mobile.twitter.com/OneKeyHQ',
    'https://x.com/OneKeyHQ',
    'https://WWW.X.COM/OneKeyHQ',
    'https://t.me/OneKeyHQ',
    'https://telegram.me/OneKeyHQ',
    'https://discord.com/invite/onekey',
    'https://discordapp.com/invite/onekey',
    'https://Discord.gg/onekey',
    'https://firmware.onekey.so/',
  ])('store/social host goes to the OS: %s', async (url) => {
    openUrlExternal(url);
    await flushPromises();
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).toHaveBeenCalledWith(url);
  });

  test('falls back to the system browser when the in-app browser rejects', async () => {
    mockOpenBrowserAsync.mockRejectedValueOnce(
      new Error('No matching browser activity'),
    );
    openUrlExternal('https://onekey.so');
    await flushPromises();
    await flushPromises();
    expect(mockOpenBrowserAsync).toHaveBeenCalledTimes(1);
    expect(mockOpenURL).toHaveBeenCalledWith('https://onekey.so');
  });

  test('a successful in-app open reports a single inApp event', async () => {
    const openExternalUrlLog = jest.fn();
    appGlobals.$defaultLogger = {
      app: { page: { openExternalUrl: openExternalUrlLog } },
    } as unknown as typeof appGlobals.$defaultLogger;
    try {
      openUrlExternal('https://onekey.so');
      await flushPromises();
      await flushPromises();
      expect(openExternalUrlLog).toHaveBeenCalledTimes(1);
      expect(openExternalUrlLog).toHaveBeenCalledWith({
        host: 'onekey.so',
        method: 'inApp',
      });
    } finally {
      appGlobals.$defaultLogger = undefined;
    }
  });

  test('a failed in-app attempt reports only the system fallback', async () => {
    const openExternalUrlLog = jest.fn();
    appGlobals.$defaultLogger = {
      app: { page: { openExternalUrl: openExternalUrlLog } },
    } as unknown as typeof appGlobals.$defaultLogger;
    try {
      mockOpenBrowserAsync.mockRejectedValueOnce(
        new Error('No matching browser activity'),
      );
      openUrlExternal('https://onekey.so');
      await flushPromises();
      await flushPromises();
      expect(openExternalUrlLog).toHaveBeenCalledTimes(1);
      expect(openExternalUrlLog).toHaveBeenCalledWith({
        host: 'onekey.so',
        method: 'system',
      });
    } finally {
      appGlobals.$defaultLogger = undefined;
    }
  });

  test('a locked result (already presenting) triggers no fallback and no event', async () => {
    const openExternalUrlLog = jest.fn();
    appGlobals.$defaultLogger = {
      app: { page: { openExternalUrl: openExternalUrlLog } },
    } as unknown as typeof appGlobals.$defaultLogger;
    try {
      mockOpenBrowserAsync.mockResolvedValueOnce({ type: 'locked' });
      openUrlExternal('https://onekey.so');
      await flushPromises();
      await flushPromises();
      expect(mockOpenBrowserAsync).toHaveBeenCalledTimes(1);
      expect(mockOpenURL).not.toHaveBeenCalled();
      expect(openExternalUrlLog).not.toHaveBeenCalled();
    } finally {
      appGlobals.$defaultLogger = undefined;
    }
  });

  test.each([
    // eslint-disable-next-line no-script-url
    'javascript:alert(1)',
    '  JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'blob:https://onekey.so/123',
    'about:blank',
    'chrome://settings',
    'chrome-extension://abcdef/popup.html',
    'intent://scan/#Intent;scheme=zxing;end',
    // URL parsing removes embedded ASCII controls before interpreting the scheme.
    'java\nscript:alert(1)',
  ])('blocks dangerous external scheme on native: %s', async (url) => {
    openUrlExternal(url);
    await flushPromises();
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).not.toHaveBeenCalled();
  });

  test.each([
    // eslint-disable-next-line no-script-url
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'java\nscript:alert(1)',
    'wc:abc123@2?relay-protocol=irn',
    'macappstore://itunes.apple.com/app/id1234567890',
  ])('blocks dangerous external scheme on desktop/web: %s', async (url) => {
    mockEnv.isNative = false;
    const openSpy = jest.fn();
    (globalThis as unknown as { window?: { open: jest.Mock } }).window = {
      open: openSpy,
    };
    (mockEnv as unknown as { isDesktop: boolean }).isDesktop = true;
    try {
      openUrlExternal(url);
      await flushPromises();
      expect(openSpy).not.toHaveBeenCalled();
      expect(mockOpenURL).not.toHaveBeenCalled();
    } finally {
      delete (globalThis as unknown as { window?: unknown }).window;
      (mockEnv as unknown as { isDesktop: boolean }).isDesktop = false;
    }
  });

  test.each([
    { platform: 'web', isDesktop: false },
    { platform: 'desktop', isDesktop: true },
  ])('opens HTTP(S) and mailto URLs on $platform', ({ isDesktop }) => {
    mockEnv.isNative = false;
    (mockEnv as unknown as { isDesktop: boolean }).isDesktop = isDesktop;
    const openSpy = jest.fn();
    (globalThis as unknown as { window?: { open: jest.Mock } }).window = {
      open: openSpy,
    };
    try {
      openUrlExternal('https://onekey.so/path');
      openUrlExternal('http://onekey.so/path');
      openUrlExternal('mailto:hi@onekey.so');
      expect(openSpy).toHaveBeenCalledTimes(3);
      expect(openSpy).toHaveBeenCalledWith('mailto:hi@onekey.so', '_blank');
    } finally {
      delete (globalThis as unknown as { window?: unknown }).window;
      (mockEnv as unknown as { isDesktop: boolean }).isDesktop = false;
    }
  });
});

describe('OneKey store deep links', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEnv.isNative = true;
    mockEnv.isNativeIOS = false;
    mockEnv.isNativeBackgroundThread = false;
    mockEnv.isDesktopMac = false;
    setForceSystemBrowserForDebug(false);
  });

  const appleLinks = [
    // onekey.so Mac App Store button (OK-64036)
    'macappstore://itunes.apple.com/app/id1609559473?mt=12',
    // App Store web page redirect in the iOS DApp browser (OK-63168)
    'itms-appss://apps.apple.com/us/app/onekey-open-source-wallet/id1609559473',
    'itms-apps://apps.apple.com/app/id1609559473',
    'ITMS-APPS://APPS.APPLE.COM/cn/app/onekey/id1609559473?pt=1&ct=2',
  ];

  test.each(appleLinks)('maps %s to the Mac App Store on macOS', (url) => {
    mockEnv.isNative = false;
    mockEnv.isDesktopMac = true;
    expect(getOneKeyStoreHandoffUrl(url)).toBe(
      'macappstore://itunes.apple.com/app/id1609559473?mt=12',
    );
  });

  test.each(appleLinks)('maps %s to the App Store app on iOS', (url) => {
    mockEnv.isNativeIOS = true;
    expect(getOneKeyStoreHandoffUrl(url)).toBe(
      'itms-apps://apps.apple.com/app/id1609559473',
    );
  });

  test.each(appleLinks)(
    'maps %s to the App Store web page elsewhere',
    (url) => {
      expect(getOneKeyStoreHandoffUrl(url)).toBe(
        'https://apps.apple.com/app/id1609559473',
      );
    },
  );

  test.each([
    'market://details?id=so.onekey.app.wallet',
    'market://details?id=so.onekey.app.wallet&referrer=utm_source%3Donekey.so',
    'market://details?referrer=x&id=so.onekey.app.wallet',
  ])('maps %s to the Play Store listing', (url) => {
    expect(getOneKeyStoreHandoffUrl(url)).toBe(
      'https://play.google.com/store/apps/details?id=so.onekey.app.wallet',
    );
  });

  test.each([
    'itms-apps://apps.apple.com/app/id1234567890',
    'itms-apps://apps.apple.com/app/id16095594730',
    'itms-apps://apps.apple.com/app/id1609559473abc',
    'itms-apps://apps.apple.com.example.com/app/id1609559473',
    'itms-apps://example.com@apps.apple.com/app/id1609559473',
    'itms-apps://apps.apple.com/app/other?next=/id1609559473',
    'https://apps.apple.com/app/id1609559473',
    'macappstores://apps.apple.com/account/subscriptions',
    'market://details?id=com.example.wallet',
    'market://details?id=so.onekey.app.wallet.fake',
    'market://details?xid=so.onekey.app.wallet',
    'x-safari-https://redirect.x.com/OneKeyHQ',
    'http://onekey.so',
  ])('leaves %s to the existing policy', (url) => {
    expect(getOneKeyStoreHandoffUrl(url)).toBeUndefined();
  });

  test('opens the canonical link, not the page-supplied one', () => {
    mockEnv.isNativeIOS = true;
    expect(
      handleOneKeyStoreLink(
        'itms-appss://apps.apple.com/us/app/onekey-open-source-wallet/id1609559473?ct=other',
      ),
    ).toBe(true);
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).toHaveBeenCalledTimes(1);
    expect(mockOpenURL).toHaveBeenCalledWith(
      'itms-apps://apps.apple.com/app/id1609559473',
    );
  });

  test('Mac App Store handoff opens only the fixed OneKey listing', () => {
    mockEnv.isNative = false;
    mockEnv.isDesktopMac = true;
    const openSpy = jest.fn();
    (globalThis as unknown as { window?: { open: jest.Mock } }).window = {
      open: openSpy,
    };
    try {
      expect(
        handleOneKeyStoreLink(
          'macappstore://itunes.apple.com/app/id1609559473?ct=untrusted',
        ),
      ).toBe(true);
      expect(openSpy).toHaveBeenCalledWith(
        'macappstore://itunes.apple.com/app/id1609559473?mt=12',
        '_blank',
      );
      expect(
        handleOneKeyStoreLink(
          'macappstore://itunes.apple.com/app/id1234567890',
        ),
      ).toBe(false);
      expect(openSpy).toHaveBeenCalledTimes(1);
    } finally {
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });

  test('drops the link from an embedded frame without opening the store', () => {
    mockEnv.isNativeIOS = true;
    expect(
      handleOneKeyStoreLink('itms-apps://apps.apple.com/app/id1609559473', {
        isTopFrame: false,
      }),
    ).toBe(true);
    expect(mockOpenBrowserAsync).not.toHaveBeenCalled();
    expect(mockOpenURL).not.toHaveBeenCalled();
  });

  test.each([true, false])(
    'leaves other links to the block page (isTopFrame: %s)',
    (isTopFrame) => {
      expect(
        handleOneKeyStoreLink('itms-apps://apps.apple.com/app/id1234567890', {
          isTopFrame,
        }),
      ).toBe(false);
      expect(mockOpenURL).not.toHaveBeenCalled();
    },
  );
});

describe('dismissNativeInAppBrowser', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEnv.isNative = true;
    mockEnv.isNativeBackgroundThread = false;
  });

  test('dismisses the browser on iOS', async () => {
    mockEnv.isNativeIOS = true;
    dismissNativeInAppBrowser();
    await flushPromises();
    expect(mockDismissBrowser).toHaveBeenCalledTimes(1);
  });

  test('is a no-op off iOS', async () => {
    mockEnv.isNativeIOS = false;
    dismissNativeInAppBrowser();
    await flushPromises();
    expect(mockDismissBrowser).not.toHaveBeenCalled();
  });

  test('swallows dismiss errors (nothing to dismiss)', async () => {
    mockEnv.isNativeIOS = true;
    mockDismissBrowser.mockRejectedValueOnce(new Error('No browser open'));
    expect(() => dismissNativeInAppBrowser()).not.toThrow();
    await flushPromises();
    await flushPromises();
    expect(mockDismissBrowser).toHaveBeenCalledTimes(1);
  });
});

describe('openUrlInApp (extension)', () => {
  const mockNavigate = jest.fn();
  const mockTabsCreate = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockEnv.isNative = false;
    mockEnv.isExtension = true;
    Object.assign(appGlobals, {
      $navigationRef: { current: { navigate: mockNavigate } },
    });
    Object.assign(globalThis, { chrome: { tabs: { create: mockTabsCreate } } });
  });

  afterEach(() => {
    mockEnv.isNative = true;
    mockEnv.isExtension = false;
  });

  it('still opens ordinary links in a browser tab', () => {
    openUrlInApp('https://onekey.so/', 'OneKey');
    expect(mockTabsCreate).toHaveBeenCalledWith({
      url: 'https://onekey.so/',
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
