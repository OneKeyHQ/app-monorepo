import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import DesktopApiSystem from './DesktopApiSystem';

import type { IDesktopApi } from './instance/IDesktopApi';

const mockOpenExternal = jest.fn<Promise<void>, [string]>();

jest.mock('electron', () => ({
  shell: { openExternal: (url: string) => mockOpenExternal(url) },
}));
jest.mock('@sentry/electron/main', () => ({}));
jest.mock('electron-log/main', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('systeminformation', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/desktop/app/libs/store', () => ({}));
jest.mock('@onekeyhq/desktop/app/libs/utils', () => ({}));
jest.mock('@onekeyhq/desktop/app/process', () => ({}));
jest.mock('@onekeyhq/desktop/app/resoucePath', () => ({}));

const originalPlatform = process.platform;

describe('DesktopApiSystem subscription management', () => {
  const createSystemApi = () =>
    new DesktopApiSystem({ desktopApi: {} as IDesktopApi });

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    mockOpenExternal.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  });

  it('opens the fixed native App Store subscriptions page on macOS', async () => {
    await expect(createSystemApi().openAppStoreSubscriptions()).resolves.toBe(
      true,
    );
    expect(mockOpenExternal).toHaveBeenCalledTimes(1);
    expect(mockOpenExternal).toHaveBeenCalledWith(
      'macappstores://apps.apple.com/account/subscriptions',
    );
  });

  it.each(['win32', 'linux'] as const)(
    'reports unsupported on %s without opening a URL',
    async (platform) => {
      Object.defineProperty(process, 'platform', { value: platform });
      await expect(createSystemApi().openAppStoreSubscriptions()).resolves.toBe(
        false,
      );
      expect(mockOpenExternal).not.toHaveBeenCalled();
    },
  );

  it('propagates native handoff failure so the caller can fall back', async () => {
    const error = new OneKeyLocalError('App Store unavailable');
    mockOpenExternal.mockRejectedValueOnce(error);
    await expect(createSystemApi().openAppStoreSubscriptions()).rejects.toBe(
      error,
    );
  });
});

describe('DesktopApiSystem reload', () => {
  it('passes operation IDs and pauses before reset reloads', async () => {
    const previous = globalThis.$desktopMainAppFunctions;
    const isolate = jest.fn(() => 42);
    const reload = jest.fn(() => {
      // An ordinary reload does not change the reset state.
      if (isolate.mock.calls.length) {
        expect(isolate).toHaveBeenLastCalledWith('reset-fixture', true);
      }
    });
    globalThis.$desktopMainAppFunctions = {
      ...previous,
      setAppResetDeepLinkIsolation: isolate,
      getSafelyBrowserWindow: () =>
        ({ reload }) as unknown as ReturnType<
          typeof previous.getSafelyBrowserWindow
        >,
    };
    try {
      const system = new DesktopApiSystem({ desktopApi: {} as IDesktopApi });
      await system.reload();
      expect(isolate).not.toHaveBeenCalled();
      await system.reload('reset-fixture');
      expect(reload).toHaveBeenCalledTimes(2);
      expect(isolate).toHaveBeenCalledTimes(1);
      await expect(
        system.setAppResetDeepLinkIsolation('reset-fixture', false),
      ).resolves.toBe(42);
      await expect(
        system.discardAppResetDeepLinks('legacy-fixture'),
      ).resolves.toBe(42);
      expect(isolate.mock.calls).toEqual([
        ['reset-fixture', true],
        ['reset-fixture', false],
        ['legacy-fixture', true],
      ]);
      await expect(
        system.setAppResetDeepLinkIsolation('', true),
      ).resolves.toBeUndefined();
      expect(isolate).toHaveBeenCalledTimes(3);
    } finally {
      globalThis.$desktopMainAppFunctions = previous;
    }
  });

  it('discards the reset inbox before reload and preserves it for a plain reload', async () => {
    const previous = globalThis.$desktopMainAppFunctions;
    const calls: string[] = [];
    globalThis.$desktopMainAppFunctions = {
      ...previous,
      setAppResetDeepLinkIsolation: undefined,
      discardAppResetDeepLinks: () => {
        calls.push('discard');
        return 42;
      },
      getSafelyBrowserWindow: () =>
        ({ reload: () => calls.push('reload') }) as unknown as ReturnType<
          typeof previous.getSafelyBrowserWindow
        >,
    };
    try {
      const system = new DesktopApiSystem({ desktopApi: {} as IDesktopApi });
      await system.reload();
      await system.reload('reset-fixture');
      expect(calls).toEqual(['reload', 'discard', 'reload']);
      await expect(
        system.discardAppResetDeepLinks('sweep-fixture'),
      ).resolves.toBe(42);
      expect(calls.at(-1)).toBe('discard');
    } finally {
      globalThis.$desktopMainAppFunctions = previous;
    }
  });
});
