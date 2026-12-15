/** @jest-environment jsdom */

import assert from 'node:assert/strict';

import { WALLET_SHELL_PRELOAD_ARGUMENT, ipcMessageKeys } from './config';

import type { IDesktopDeepLinkDelivery } from './libs/deepLinkHandler';

const mockOn = jest.fn<void, unknown[]>();
const mockInvoke = jest.fn<Promise<unknown>, unknown[]>();
const mockSend = jest.fn<void, unknown[]>();
const mockExposeInMainWorld = jest.fn<void, [string, unknown]>();
const mockInstallShellSelectAll = jest.fn(() => jest.fn());

jest.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (key: string, value: unknown) =>
      mockExposeInMainWorld(key, value),
  },
  ipcRenderer: {
    on: (...args: unknown[]) => mockOn(...args),
    send: (...args: unknown[]) => mockSend(...args),
    invoke: (...args: unknown[]) => mockInvoke(...args),
    sendSync: jest.fn(() => ({ platform: 'darwin' })),
  },
}));
jest.mock('./libs/shellSelectAll', () => ({
  installShellSelectAll: () => mockInstallShellSelectAll(),
}));

const originalMainFrame = Object.getOwnPropertyDescriptor(
  process,
  'isMainFrame',
);

afterEach(() => {
  jest.restoreAllMocks();
  if (originalMainFrame) {
    Object.defineProperty(process, 'isMainFrame', originalMainFrame);
  } else {
    Reflect.deleteProperty(process, 'isMainFrame');
  }
});

it.each([
  ['wallet shell', true, false, null, true],
  ['legacy wallet shell', true, false, null, true],
  ['non-wallet window', false, false, null, true],
  ['tray', true, true, null, true],
  ['popup with inherited wallet arguments', true, false, {}, true],
  ['child frame', true, false, null, false],
] as const)(
  'scopes Select All and deep-link delivery to the wallet shell in %s',
  async (name, hasWalletArgument, isTray, opener, isMainFrame) => {
    jest.clearAllMocks();
    jest.replaceProperty(
      process,
      'argv',
      hasWalletArgument ? [WALLET_SHELL_PRELOAD_ARGUMENT] : [],
    );
    Object.defineProperty(process, 'isMainFrame', {
      configurable: true,
      value: isMainFrame,
    });
    const originalOpener = Object.getOwnPropertyDescriptor(
      globalThis,
      'opener',
    );
    Object.defineProperty(globalThis, 'opener', {
      configurable: true,
      value: opener,
    });
    globalThis.history.replaceState(null, '', isTray ? '/?render=tray' : '/');
    try {
      await jest.isolateModulesAsync(async () => {
        await import('./preload');
      });
    } finally {
      globalThis.history.replaceState(null, '', '/');
      if (originalOpener) {
        Object.defineProperty(globalThis, 'opener', originalOpener);
      } else {
        Reflect.deleteProperty(globalThis, 'opener');
      }
    }

    const expectedInstallations = name.endsWith('wallet shell') ? 1 : 0;
    expect(mockInstallShellSelectAll).toHaveBeenCalledTimes(
      expectedInstallations,
    );
    expect(
      mockOn.mock.calls.filter(
        ([channel]) => channel === ipcMessageKeys.EDIT_SELECT_ALL,
      ),
    ).toHaveLength(expectedInstallations);

    const deliveries = mockOn.mock.calls.filter(
      ([channel]) => channel === ipcMessageKeys.EVENT_OPEN_URL,
    );
    const deepLinkExports = new Map(
      mockExposeInMainWorld.mock.calls.filter(([key]) =>
        key.startsWith('ONEKEY_DESKTOP_DEEP_LINKS_'),
      ),
    );
    expect(deliveries).toHaveLength(expectedInstallations);
    if (!expectedInstallations) {
      expect(deepLinkExports.size).toBe(0);
      return;
    }

    const receive = deliveries[0][1] as (
      event: unknown,
      data: IDesktopDeepLinkDelivery,
    ) => void;
    const getLinks = deepLinkExports.get(
      'ONEKEY_DESKTOP_DEEP_LINKS_GETTER',
    ) as typeof globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER;
    const acknowledge = deepLinkExports.get(
      'ONEKEY_DESKTOP_DEEP_LINKS_ACK',
    ) as typeof globalThis.ONEKEY_DESKTOP_DEEP_LINKS_ACK;
    const clear = deepLinkExports.get(
      'ONEKEY_DESKTOP_DEEP_LINKS_CLEAR',
    ) as typeof globalThis.ONEKEY_DESKTOP_DEEP_LINKS_CLEAR;
    const subscribe = deepLinkExports.get(
      'ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE',
    ) as typeof globalThis.ONEKEY_DESKTOP_DEEP_LINKS_SUBSCRIBE;
    assert.ok(
      typeof receive === 'function' &&
        typeof getLinks === 'function' &&
        typeof acknowledge === 'function' &&
        typeof clear === 'function' &&
        typeof subscribe === 'function',
      'Wallet preload is missing the deep-link IPC bridge',
    );
    const api = mockExposeInMainWorld.mock.calls.find(
      ([key]) => key === 'desktopApi',
    )?.[1] as typeof globalThis.desktopApi;
    const onDocumentReady = mockOn.mock.calls.find(
      ([channel]) => channel === ipcMessageKeys.BOOT_DOCUMENT_READY,
    )?.[1] as (event: unknown, id: number, isOta: boolean) => void;
    assert.ok(api?.setBootResetPromptWaiting);
    assert.ok(typeof onDocumentReady === 'function');
    if (name === 'legacy wallet shell') {
      const choice = document.createElement('button');
      choice.setAttribute('data-testid', 'interrupted-reset-cancel');
      document.body.append(choice);
      onDocumentReady({}, 2, true);
      onDocumentReady({}, 3, true);
      choice.disabled = true;
      await Promise.resolve();
      expect(mockSend.mock.calls).toEqual([
        [ipcMessageKeys.BOOT_RESET_PROMPT_WAITING, 2, true],
      ]);
      choice.disabled = false;
      choice.setAttribute('aria-disabled', 'true');
      await Promise.resolve();
      expect(mockSend).toHaveBeenCalledTimes(1);
      choice.remove();
      await Promise.resolve();
    } else {
      api.setBootResetPromptWaiting(true);
      expect(mockSend).not.toHaveBeenCalled();
      onDocumentReady({}, 2, true);
      onDocumentReady({}, 3, true);
      api.setBootResetPromptWaiting(false);
    }
    api.markBootSuccess();
    expect(mockSend.mock.calls).toEqual([
      [ipcMessageKeys.BOOT_RESET_PROMPT_WAITING, 2, true],
      [ipcMessageKeys.BOOT_RESET_PROMPT_WAITING, 2, false],
      [ipcMessageKeys.MARK_BOOT_SUCCESS, 2],
    ]);
    mockSend.mockClear();

    const link = { deliveryId: 1, url: 'onekey-wallet://test' };
    receive({}, link);
    expect(getLinks()).toEqual([link]);
    expect(mockSend).not.toHaveBeenCalled();
    acknowledge(link.deliveryId);
    acknowledge(link.deliveryId);
    expect(getLinks()).toEqual([]);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith(
      ipcMessageKeys.ACK_DEEP_LINK_URL,
      link.deliveryId,
      'completed',
    );

    receive({}, { ...link, deliveryId: 2 });
    receive({}, { ...link, deliveryId: 3 });
    assert.ok(api.discardAppResetDeepLinks);
    mockInvoke.mockResolvedValueOnce(2);
    await api.discardAppResetDeepLinks('reset-fixture');
    expect(mockInvoke).toHaveBeenCalledWith('DESKTOP_API_CALL', {
      module: 'system',
      method: 'discardAppResetDeepLinks',
      params: ['reset-fixture'],
    });
    receive({}, { ...link, deliveryId: 2 });
    expect(getLinks().map(({ deliveryId }) => deliveryId)).toEqual([3]);
    expect(mockSend).toHaveBeenCalledTimes(1);
    acknowledge(3);

    const legacyLink = { ...link, deliveryId: 4 };
    receive({}, legacyLink);
    clear();
    expect(getLinks()).toEqual([]);
    expect(mockSend).toHaveBeenCalledTimes(3);
    expect(mockSend).toHaveBeenLastCalledWith(
      ipcMessageKeys.ACK_DEEP_LINK_URL,
      legacyLink.deliveryId,
      'legacy-handoff',
    );

    mockSend.mockClear();
    const completedByRoute = jest.fn();
    const unsubscribe = subscribe(completedByRoute);
    const liveLink = { ...link, deliveryId: 5 };
    receive({}, liveLink);
    expect(completedByRoute).toHaveBeenCalledWith(liveLink);
    expect(getLinks()).toEqual([liveLink]);
    expect(mockSend).not.toHaveBeenCalled();
    acknowledge(liveLink.deliveryId);
    expect(getLinks()).toEqual([]);
    expect(mockSend).toHaveBeenCalledTimes(1);

    unsubscribe();
    const oldRoute = jest.fn();
    api.addIpcEventListener(ipcMessageKeys.EVENT_OPEN_URL, oldRoute);
    const legacyLiveLink = { ...link, deliveryId: 6 };
    receive({}, legacyLiveLink);
    expect(oldRoute).toHaveBeenCalledWith(legacyLiveLink);
    expect(getLinks()).toEqual([]);
    expect(mockSend).toHaveBeenLastCalledWith(
      ipcMessageKeys.ACK_DEEP_LINK_URL,
      legacyLiveLink.deliveryId,
      'legacy-handoff',
    );
  },
);
