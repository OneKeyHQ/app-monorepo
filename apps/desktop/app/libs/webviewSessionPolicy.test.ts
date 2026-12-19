import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  configureOverlaySessionPermissions,
  configureWebviewSessionDeviceAndDownloadPolicy,
} from './webviewSessionPolicy';

import type { DownloadItem, Event, WebContents } from 'electron';

function createMockSession() {
  let permissionCheckHandler: ((...args: unknown[]) => boolean) | undefined;
  let permissionRequestHandler:
    | ((
        webContents: unknown,
        permission: string,
        callback: (granted: boolean) => void,
      ) => void)
    | undefined;
  let devicePermissionHandler: ((...args: unknown[]) => boolean) | undefined;
  const listeners = new Map<
    string,
    Array<(event: Event, item: DownloadItem, webContents: WebContents) => void>
  >();

  return {
    session: {
      setPermissionCheckHandler: jest.fn((handler) => {
        permissionCheckHandler = handler;
      }),
      setPermissionRequestHandler: jest.fn((handler) => {
        permissionRequestHandler = handler;
      }),
      setDevicePermissionHandler: jest.fn((handler) => {
        devicePermissionHandler = handler;
      }),
      removeAllListeners: jest.fn((channel?: string) => {
        if (channel) {
          listeners.delete(channel);
        } else {
          listeners.clear();
        }
      }),
      on: jest.fn((channel: string, listener: any) => {
        const current = listeners.get(channel) ?? [];
        current.push(listener);
        listeners.set(channel, current);
      }),
    } as any,
    getPermissionCheckHandler: () => permissionCheckHandler,
    getPermissionRequestHandler: () => permissionRequestHandler,
    getDevicePermissionHandler: () => devicePermissionHandler,
    emitWillDownload: (
      item: Partial<DownloadItem>,
      webContents: { readonly id: number } = { id: 2 },
    ) => {
      const preventDefault = jest.fn();
      const event = { preventDefault } as unknown as Event;
      for (const listener of listeners.get('will-download') ?? []) {
        listener(event, item as DownloadItem, webContents as WebContents);
      }
      return { preventDefault };
    },
    getListenerCount: (channel: string) =>
      (listeners.get(channel) ?? []).length,
  };
}

describe('webviewSessionPolicy', () => {
  it('denies all permission, device, and download requests on overlaySession without stacking listeners', () => {
    const mock = createMockSession();

    configureOverlaySessionPermissions(mock.session);
    configureOverlaySessionPermissions(mock.session);

    expect(mock.getListenerCount('will-download')).toBe(1);
    expect(mock.getPermissionCheckHandler()?.()).toBe(false);
    expect(mock.getDevicePermissionHandler()?.()).toBe(false);

    const requestCallback = jest.fn();
    mock.getPermissionRequestHandler()?.({}, 'media', requestCallback);
    expect(requestCallback).toHaveBeenCalledWith(false);

    const { preventDefault } = mock.emitWillDownload({
      hasUserGesture: () => true,
      getURL: () => 'https://example.com/file.pdf',
    });
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('denies device permissions and blocks automatic downloads on webviewSession while allowing user-gesture downloads', () => {
    const mock = createMockSession();
    const onBlocked = jest.fn();

    configureWebviewSessionDeviceAndDownloadPolicy({
      webviewSession: mock.session,
      onAutomaticDownloadBlocked: onBlocked,
    });

    expect(mock.getDevicePermissionHandler()?.()).toBe(false);

    const automatic = mock.emitWillDownload({
      hasUserGesture: () => false,
      getURL: () => 'https://dapp.example/payload.bin',
    });
    expect(automatic.preventDefault).toHaveBeenCalledTimes(1);
    expect(onBlocked).toHaveBeenCalledTimes(1);

    const userGesture = mock.emitWillDownload({
      hasUserGesture: () => true,
      getURL: () => 'https://dapp.example/export.csv',
    });
    expect(userGesture.preventDefault).not.toHaveBeenCalled();
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it('replaces the DApp download listener on reconfiguration', () => {
    const mock = createMockSession();
    const previousOnBlocked = jest.fn();
    const onBlocked = jest.fn();

    configureWebviewSessionDeviceAndDownloadPolicy({
      webviewSession: mock.session,
      onAutomaticDownloadBlocked: previousOnBlocked,
    });
    configureWebviewSessionDeviceAndDownloadPolicy({
      webviewSession: mock.session,
      onAutomaticDownloadBlocked: onBlocked,
    });

    const { preventDefault } = mock.emitWillDownload({
      hasUserGesture: () => false,
    });
    expect(mock.getListenerCount('will-download')).toBe(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(previousOnBlocked).not.toHaveBeenCalled();
    expect(onBlocked).toHaveBeenCalledTimes(1);
  });

  it.each<[string, number]>([
    ['source', 10],
    ['new', 11],
    ['unrelated', 12],
  ])(
    'requires a download gesture in the %s tab for redirects and retries',
    (_tab, id) => {
      const mock = createMockSession();
      configureWebviewSessionDeviceAndDownloadPolicy({
        webviewSession: mock.session,
      });

      const initialUrl = 'https://dapp.example/export?id=1';
      const finalUrl = 'https://cdn.dapp.example/export.csv';
      const getURL = jest.fn(() => finalUrl);
      const getURLChain = jest.fn(() => [initialUrl, finalUrl]);
      const item = { getURL, getURLChain, hasUserGesture: () => false };

      const first = mock.emitWillDownload(item, { id });
      const retry = mock.emitWillDownload(item, { id });
      const gestured = mock.emitWillDownload(
        { ...item, hasUserGesture: () => true },
        { id },
      );

      expect(first.preventDefault).toHaveBeenCalledTimes(1);
      expect(retry.preventDefault).toHaveBeenCalledTimes(1);
      expect(gestured.preventDefault).not.toHaveBeenCalled();
      expect(getURL).not.toHaveBeenCalled();
      expect(getURLChain).not.toHaveBeenCalled();
    },
  );

  it('blocks a download even when the initiating WebContents is destroyed', () => {
    const mock = createMockSession();
    configureWebviewSessionDeviceAndDownloadPolicy({
      webviewSession: mock.session,
    });

    const destroyedContents = {
      get id(): number {
        throw new OneKeyLocalError('WebContents is destroyed');
      },
    };
    const { preventDefault } = mock.emitWillDownload(
      { hasUserGesture: () => false },
      destroyedContents,
    );
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });
});
