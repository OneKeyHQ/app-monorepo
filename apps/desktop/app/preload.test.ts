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

const originalIndexedDB = Object.getOwnPropertyDescriptor(
  globalThis,
  'indexedDB',
);

afterEach(() => {
  jest.useRealTimers();
  if (originalIndexedDB) {
    Object.defineProperty(globalThis, 'indexedDB', originalIndexedDB);
  } else {
    Reflect.deleteProperty(globalThis, 'indexedDB');
  }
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
    mockInvoke.mockReset();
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
    )?.[1] as (
      event: unknown,
      id: number,
      isOta: boolean,
      operationId?: string,
    ) => void;
    assert.ok(api?.setBootResetPromptWaiting);
    assert.ok(typeof onDocumentReady === 'function');
    const marker = {
      result:
        name === 'legacy wallet shell'
          ? { operationId: 'legacy-reset' }
          : undefined,
      onsuccess: () => {},
    };
    const open = {
      result: {
        transaction: () => ({ objectStore: () => ({ get: () => marker }) }),
        close: jest.fn(),
      },
      onsuccess: () => {},
    };
    const openControl = jest.fn(() => open);
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: { open: openControl },
    });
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
    expect(openControl).toHaveBeenCalledTimes(1);
    expect(mockInvoke).not.toHaveBeenCalled();
    receive({}, { deliveryId: 1, url: 'onekey-wallet://test' });
    expect(getLinks()).toEqual([]);
    mockInvoke.mockResolvedValueOnce(0);
    open.onsuccess();
    marker.onsuccess();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(mockInvoke).toHaveBeenCalledWith(
      ipcMessageKeys.BOOT_DEEP_LINKS_READY,
      2,
      marker.result?.operationId ?? null,
    );

    api.markBootSuccess();
    expect(
      mockSend.mock.calls.filter(
        ([channel]) =>
          channel === ipcMessageKeys.BOOT_RESET_PROMPT_WAITING ||
          channel === ipcMessageKeys.MARK_BOOT_SUCCESS,
      ),
    ).toEqual([
      [ipcMessageKeys.BOOT_RESET_PROMPT_WAITING, 2, true],
      [ipcMessageKeys.BOOT_RESET_PROMPT_WAITING, 2, false],
      [ipcMessageKeys.MARK_BOOT_SUCCESS, 2],
    ]);
    mockSend.mockClear();

    if (name === 'legacy wallet shell') {
      // Boot success can precede a planned reload. Keep isolation until
      // IndexedDB confirms that the marker for this operation was removed.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(openControl).toHaveBeenCalledTimes(2);
      open.onsuccess();
      marker.onsuccess();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(mockInvoke).toHaveBeenCalledTimes(1);

      marker.result = undefined;
      api.markBootSuccess();
      mockInvoke.mockResolvedValueOnce(0);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      open.onsuccess();
      marker.onsuccess();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(mockInvoke).toHaveBeenLastCalledWith(
        ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
        2,
        'legacy-reset',
        false,
      );
      mockSend.mockClear();
    }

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
    expect(mockInvoke).toHaveBeenCalledWith(
      ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
      2,
      'reset-fixture',
      true,
    );
    receive({}, { ...link, deliveryId: 2 });
    expect(getLinks().map(({ deliveryId }) => deliveryId)).toEqual([3]);
    expect(
      mockSend.mock.calls.filter(
        ([channel]) => channel === ipcMessageKeys.ACK_DEEP_LINK_URL,
      ),
    ).toHaveLength(1);
    acknowledge(3);

    const legacyLink = { ...link, deliveryId: 4 };
    receive({}, legacyLink);
    clear();
    expect(getLinks()).toEqual([]);
    expect(
      mockSend.mock.calls.filter(
        ([channel]) => channel === ipcMessageKeys.ACK_DEEP_LINK_URL,
      ),
    ).toHaveLength(3);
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

    assert.ok(api.setAppResetDeepLinkIsolation);
    const route = jest.fn();
    subscribe(route);
    const beforeReset = { ...link, deliveryId: 7 };
    receive({}, beforeReset);
    expect(route).toHaveBeenCalledWith(beforeReset);
    route.mockClear();

    const beginReply = Promise.withResolvers<number>();
    mockInvoke.mockReturnValueOnce(beginReply.promise);
    const beginning = api.setAppResetDeepLinkIsolation('active-fixture', true);
    expect(getLinks()).toEqual([]);
    receive({}, beforeReset);
    expect(route).not.toHaveBeenCalled();
    await Promise.resolve();
    beginReply.resolve(7);
    await beginning;
    receive({}, beforeReset);
    expect(getLinks()).toEqual([]);
    expect(route).not.toHaveBeenCalled();

    mockInvoke.mockResolvedValueOnce(7);
    await api.setAppResetDeepLinkIsolation('active-fixture', false);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(mockInvoke.mock.calls.slice(-2)).toEqual(
      [true, false].map((active) => [
        ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
        2,
        'active-fixture',
        active,
      ]),
    );
    receive({}, beforeReset);
    const afterReset = { ...link, deliveryId: 8 };
    receive({}, afterReset);
    expect(route.mock.calls).toEqual([[afterReset]]);
    expect(getLinks()).toEqual([afterReset]);
  },
);

function createMarkerRequests() {
  let openRequest: IDBOpenDBRequest;
  let readRequest: IDBRequest<unknown>;
  const open = jest.fn(() => {
    readRequest = { result: undefined } as IDBRequest<unknown>;
    openRequest = {
      result: {
        transaction: () => ({
          objectStore: () => ({ get: () => readRequest }),
        }),
        close: jest.fn(),
      },
      transaction: { abort: jest.fn() },
    } as unknown as IDBOpenDBRequest;
    return openRequest;
  });
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: { open },
  });
  return {
    open,
    failOpen: () => {
      openRequest.onerror?.(new Event('error'));
    },
    missing: () => {
      openRequest.onupgradeneeded?.(
        Object.assign(new Event('upgradeneeded'), {
          oldVersion: 0,
        }) as IDBVersionChangeEvent,
      );
      Object.defineProperty(openRequest, 'error', {
        value: new DOMException('', 'AbortError'),
      });
      openRequest.onerror?.(new Event('error'));
    },
    failRead: () => {
      openRequest.onsuccess?.(new Event('success'));
      readRequest.onerror?.(new Event('error'));
    },
    read: (value?: unknown) => {
      Object.defineProperty(readRequest, 'result', { value });
      openRequest.onsuccess?.(new Event('success'));
      readRequest.onsuccess?.(new Event('success'));
    },
  };
}

async function mountWalletPreload(
  inheritedResetId?: string,
  connectImmediately = true,
) {
  jest.useFakeTimers();
  mockOn.mockClear();
  mockInvoke.mockReset();
  mockSend.mockReset();
  mockExposeInMainWorld.mockClear();
  const originalOpener = Object.getOwnPropertyDescriptor(globalThis, 'opener');
  jest.replaceProperty(process, 'argv', [WALLET_SHELL_PRELOAD_ARGUMENT]);
  Object.defineProperty(process, 'isMainFrame', {
    configurable: true,
    value: true,
  });
  Object.defineProperty(globalThis, 'opener', {
    configurable: true,
    value: null,
  });
  try {
    await jest.isolateModulesAsync(async () => {
      await import('./preload');
    });
  } finally {
    if (originalOpener) {
      Object.defineProperty(globalThis, 'opener', originalOpener);
    } else {
      Reflect.deleteProperty(globalThis, 'opener');
    }
  }
  const api = mockExposeInMainWorld.mock.calls.find(
    ([key]) => key === 'desktopApi',
  )?.[1] as typeof globalThis.desktopApi;
  const connect = mockOn.mock.calls.find(
    ([key]) => key === ipcMessageKeys.BOOT_DOCUMENT_READY,
  )?.[1] as (
    _event: unknown,
    id: number,
    ota: boolean,
    operationId?: string,
  ) => void;
  assert.ok(
    api?.retryAppResetDeepLinkStartup &&
      api.setAppResetDeepLinkIsolation &&
      api.discardAppResetDeepLinks,
  );
  const requests = createMarkerRequests();
  const connectDocument = () => connect({}, 2, false, inheritedResetId);
  if (connectImmediately) connectDocument();
  return {
    requests,
    connectDocument,
    boot: api.markBootSuccess,
    retry: api.retryAppResetDeepLinkStartup,
    setIsolation: api.setAppResetDeepLinkIsolation,
    discardForReset: api.discardAppResetDeepLinks,
  };
}

const diagnostic = ipcMessageKeys.BOOT_DEEP_LINK_DIAGNOSTIC;
const resetIsolation = ipcMessageKeys.BOOT_DEEP_LINKS_RESET;

it('reports a delayed legacy reset connection once the document is trusted', async () => {
  const { requests, connectDocument, discardForReset, retry } =
    await mountWalletPreload(undefined, false);
  const beginning = discardForReset('private-marker-fixture');
  await jest.advanceTimersByTimeAsync(30_000);
  expect(mockInvoke).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();

  mockInvoke.mockResolvedValue(0);
  connectDocument();
  await beginning;
  expect(mockSend.mock.calls).toEqual([
    [diagnostic, 2, 'reset-begin', 'document-connect', 'timeout'],
    [diagnostic, 2, 'reset-begin', 'document-connect', 'ready'],
    [diagnostic, 2, 'reset-begin', 'isolation-begin', 'requested'],
    [diagnostic, 2, 'reset-begin', 'isolation-begin', 'isolated'],
  ]);
  expect(mockInvoke.mock.calls).toEqual([
    [resetIsolation, 2, 'private-marker-fixture', true],
  ]);
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  retry();
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  expect(jest.getTimerCount()).toBe(0);
});

it('keeps links blocked after a reset receipt timeout and applies a late receipt once', async () => {
  const { requests, setIsolation } = await mountWalletPreload();
  mockInvoke.mockResolvedValueOnce(0);
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  const getLinks = mockExposeInMainWorld.mock.calls.find(
    ([key]) => key === 'ONEKEY_DESKTOP_DEEP_LINKS_GETTER',
  )?.[1] as typeof globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER;
  const receive = mockOn.mock.calls.find(
    ([key]) => key === ipcMessageKeys.EVENT_OPEN_URL,
  )?.[1] as (event: unknown, data: IDesktopDeepLinkDelivery) => void;
  const link = { url: 'onekey-wallet://fixture', deliveryId: 4 };
  receive({}, link);
  expect(getLinks?.()).toEqual([link]);

  mockSend.mockClear();
  const reply = Promise.withResolvers<number>();
  mockInvoke.mockReturnValueOnce(reply.promise);
  const settled = jest.fn();
  const beginning = setIsolation('private-marker-fixture', true).then(settled);
  await jest.advanceTimersByTimeAsync(60_000);
  receive({}, { ...link, deliveryId: 5 });
  expect(getLinks?.()).toEqual([]);
  expect(settled).not.toHaveBeenCalled();
  expect(mockSend.mock.calls).toEqual([
    [diagnostic, 2, 'reset-begin', 'isolation-begin', 'requested'],
    [diagnostic, 2, 'reset-begin', 'isolation-begin', 'timeout'],
  ]);
  expect(mockInvoke.mock.calls.slice(1)).toEqual([
    [resetIsolation, 2, 'private-marker-fixture', true],
  ]);

  reply.resolve(4);
  await beginning;
  await jest.advanceTimersByTimeAsync(20_000);
  receive({}, link);
  expect(getLinks?.()).toEqual([]);
  expect(settled).toHaveBeenCalledTimes(1);
  expect(mockSend.mock.calls.slice(2)).toEqual([
    [diagnostic, 2, 'reset-begin', 'isolation-begin', 'isolated'],
  ]);
  expect(mockInvoke).toHaveBeenCalledTimes(2);
  expect(jest.getTimerCount()).toBe(0);
});

it.each(['failed', 'missing-receipt'] as const)(
  'reports reset isolation %s and clears the receipt timer',
  async (reason) => {
    const { requests, setIsolation } = await mountWalletPreload();
    mockInvoke.mockResolvedValueOnce(0);
    requests.read();
    await jest.advanceTimersByTimeAsync(0);
    mockSend.mockClear();

    const failure = new Error('private-reset-rejection');
    if (reason === 'failed') {
      mockInvoke.mockRejectedValueOnce(failure);
    } else {
      mockInvoke.mockResolvedValueOnce('private-invalid-receipt');
    }
    const beginning = setIsolation('private-marker-fixture', true);
    if (reason === 'failed') {
      await expect(beginning).rejects.toBe(failure);
    } else {
      await expect(beginning).rejects.toMatchObject({
        name: 'InvalidStateError',
      });
    }
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(20_000);
    expect(mockSend.mock.calls).toEqual([
      [diagnostic, 2, 'reset-begin', 'isolation-begin', 'requested'],
      [diagnostic, 2, 'reset-begin', 'isolation-begin', reason],
    ]);
  },
);

it('confirms isolation even when every reset diagnostic send throws', async () => {
  const { requests, connectDocument, setIsolation, retry } =
    await mountWalletPreload(undefined, false);
  mockSend.mockImplementation((channel) => {
    if (channel === diagnostic) {
      throw new TypeError('Log transport unavailable');
    }
  });
  const beginning = setIsolation('reset-fixture', true);
  await jest.advanceTimersByTimeAsync(10_000);
  mockInvoke.mockResolvedValue(0);
  connectDocument();
  requests.read();
  await expect(beginning).resolves.toBeUndefined();
  await jest.advanceTimersByTimeAsync(0);
  retry();
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  expect(jest.getTimerCount()).toBe(0);
});

it('keeps the delivery gate closed while either overlapping reset receipt is pending', async () => {
  const { requests, setIsolation } = await mountWalletPreload();
  mockInvoke.mockResolvedValueOnce(0);
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  mockSend.mockClear();

  const first = Promise.withResolvers<number>();
  const second = Promise.withResolvers<number>();
  mockInvoke
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const firstReset = setIsolation('reset-fixture', true);
  const secondReset = setIsolation('reset-fixture', true);
  const getLinks = mockExposeInMainWorld.mock.calls.find(
    ([key]) => key === 'ONEKEY_DESKTOP_DEEP_LINKS_GETTER',
  )?.[1] as typeof globalThis.ONEKEY_DESKTOP_DEEP_LINKS_GETTER;
  const receive = mockOn.mock.calls.find(
    ([key]) => key === ipcMessageKeys.EVENT_OPEN_URL,
  )?.[1] as (event: unknown, data: IDesktopDeepLinkDelivery) => void;
  const link = { url: 'onekey-wallet://fixture', deliveryId: 7 };

  await jest.advanceTimersByTimeAsync(5000);
  second.resolve(6);
  await secondReset;
  receive({}, link);
  expect(getLinks?.()).toEqual([]);
  await jest.advanceTimersByTimeAsync(15_000);
  expect(
    mockSend.mock.calls.filter((args) => args.at(-1) === 'timeout'),
  ).toEqual([[diagnostic, 2, 'reset-begin', 'isolation-begin', 'timeout']]);
  first.resolve(5);
  await firstReset;
  receive({}, { ...link, deliveryId: 6 });
  receive({}, link);
  expect(getLinks?.()).toEqual([link]);
  expect(
    mockInvoke.mock.calls.filter(([channel]) => channel === resetIsolation),
  ).toHaveLength(2);
  expect(jest.getTimerCount()).toBe(0);
});

it.each(['open', 'read', 'validation'])(
  'reports marker %s failure and completes startup after a recovery signal',
  async (stage) => {
    const { requests, retry } = await mountWalletPreload();
    if (stage === 'open') {
      requests.failOpen();
    } else if (stage === 'read') {
      requests.failRead();
    } else {
      requests.read({ operationId: { data: 'private-marker-fixture' } });
    }
    await jest.advanceTimersByTimeAsync(0);
    expect(mockSend.mock.calls).toEqual([
      [diagnostic, 2, 'startup', `marker-${stage}`, 'failed'],
    ]);
    expect(mockInvoke).not.toHaveBeenCalled();
    mockInvoke.mockResolvedValueOnce(0);
    retry();
    retry();
    expect(requests.open).toHaveBeenCalledTimes(2);
    requests.read();
    await jest.advanceTimersByTimeAsync(0);
    expect(mockInvoke.mock.calls).toEqual([
      [ipcMessageKeys.BOOT_DEEP_LINKS_READY, 2, null],
    ]);
    expect(mockSend.mock.calls.slice(1)).toEqual([
      [diagnostic, 2, 'startup', 'marker-open', 'retry'],
      [ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED, 2],
      [diagnostic, 2, 'startup', 'handshake', 'ready'],
    ]);
    expect(requests.open).toHaveBeenCalledTimes(2);
  },
);

it('accepts an absent control database even when reporting diagnostics throws', async () => {
  const { requests } = await mountWalletPreload();
  mockInvoke.mockResolvedValueOnce(0);
  mockSend.mockImplementation((channel) => {
    if (channel === diagnostic)
      throw new TypeError('Log transport unavailable');
  });
  requests.missing();
  await jest.advanceTimersByTimeAsync(0);
  expect(mockInvoke.mock.calls).toEqual([
    [ipcMessageKeys.BOOT_DEEP_LINKS_READY, 2, null],
  ]);
  expect(mockSend).toHaveBeenCalledWith(
    ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED,
    2,
  );
});

it('reports a pending IndexedDB open without starting overlapping reads', async () => {
  const { requests, boot, retry } = await mountWalletPreload();
  boot();
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockSend).toHaveBeenCalledWith(
    diagnostic,
    2,
    'startup',
    'marker-open',
    'timeout',
  );
  retry();
  await jest.advanceTimersByTimeAsync(30_000);
  expect(requests.open).toHaveBeenCalledTimes(1);
  expect(mockInvoke).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalledWith(
    ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED,
    2,
  );
  mockInvoke.mockResolvedValueOnce(0);
  requests.read();
  await jest.advanceTimersByTimeAsync(15_000);
  expect(mockSend).toHaveBeenCalledWith(
    ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED,
    2,
  );
});

it.each([
  ['rejects', 'failed'],
  ['hangs', 'timeout'],
  ['missing receipt', 'missing-receipt'],
] as const)(
  'retries a handshake that %s and accepts the document only after the receipt',
  async (failure, reason) => {
    const reply = Promise.withResolvers<unknown>();
    const { requests, boot } = await mountWalletPreload();
    mockInvoke.mockReturnValueOnce(reply.promise).mockResolvedValueOnce(0);
    requests.read();
    if (failure === 'rejects')
      reply.reject(new Error('private-rejection-fixture'));
    if (failure === 'missing receipt') reply.resolve('private-receipt-fixture');
    await jest.advanceTimersByTimeAsync(failure === 'hangs' ? 10_000 : 0);
    expect(mockSend.mock.calls).toEqual([
      [diagnostic, 2, 'startup', 'handshake', reason],
    ]);
    boot();
    requests.read();
    await jest.advanceTimersByTimeAsync(0);
    reply.resolve(0);
    await jest.advanceTimersByTimeAsync(0);
    expect(
      mockSend.mock.calls.filter(
        ([channel]) => channel === ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED,
      ),
    ).toEqual([[ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED, 2]]);
  },
);

it('distinguishes a retained reset marker from a failed legacy recheck and retries release', async () => {
  const { requests, boot } = await mountWalletPreload('inherited-fixture');
  mockInvoke.mockResolvedValueOnce(0);
  const marker = { operationId: 'inherited-fixture' };
  requests.read(marker);
  boot();
  await jest.advanceTimersByTimeAsync(0);
  requests.read(marker);
  await jest.advanceTimersByTimeAsync(0);
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  expect(mockSend).toHaveBeenCalledWith(
    diagnostic,
    2,
    'legacy-recheck',
    'marker-read',
    'marker-present',
  );
  boot();
  requests.failRead();
  await jest.advanceTimersByTimeAsync(0);
  expect(mockSend).toHaveBeenCalledWith(
    diagnostic,
    2,
    'legacy-recheck',
    'marker-read',
    'failed',
  );
  expect(mockInvoke).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(5000);
  mockInvoke.mockRejectedValueOnce(new Error('private-release-fixture'));
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  expect(mockSend).toHaveBeenCalledWith(
    diagnostic,
    2,
    'legacy-recheck',
    'isolation-release',
    'failed',
  );
  await jest.advanceTimersByTimeAsync(5000);
  mockInvoke.mockResolvedValueOnce(0);
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  expect(mockSend).toHaveBeenCalledWith(
    diagnostic,
    2,
    'legacy-recheck',
    'isolation-release',
    'released',
  );
  expect(mockInvoke.mock.calls.slice(1)).toEqual(
    [1, 2].map(() => [
      ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
      2,
      'inherited-fixture',
      false,
    ]),
  );
});

it('retries explicit isolation release after a lost reply without rereading the deleted marker', async () => {
  const { requests, setIsolation } = await mountWalletPreload();
  mockInvoke.mockResolvedValueOnce(0);
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  mockInvoke.mockResolvedValueOnce(0);
  await setIsolation('reset-fixture', true);
  const reply = Promise.withResolvers<number>();
  mockInvoke.mockReturnValueOnce(reply.promise).mockResolvedValueOnce(0);
  await setIsolation('reset-fixture', false);
  await jest.advanceTimersByTimeAsync(10_000);
  expect(mockSend).toHaveBeenCalledWith(
    diagnostic,
    2,
    'reset-release',
    'isolation-release',
    'timeout',
  );
  await jest.advanceTimersByTimeAsync(5000);
  expect(mockSend).toHaveBeenCalledWith(
    diagnostic,
    2,
    'reset-release',
    'isolation-release',
    'released',
  );
  reply.resolve(0);
  await jest.advanceTimersByTimeAsync(0);
  expect(mockInvoke.mock.calls.slice(2)).toEqual(
    [1, 2].map(() => [
      ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
      2,
      'reset-fixture',
      false,
    ]),
  );
  expect(requests.open).toHaveBeenCalledTimes(1);
});

it('ignores a marker snapshot that completes after the reset has finished', async () => {
  const { requests, setIsolation } = await mountWalletPreload();
  mockInvoke.mockResolvedValue(0);
  await setIsolation('reset-fixture', true);
  await setIsolation('reset-fixture', false);
  requests.read({ operationId: 'reset-fixture' });
  await jest.advanceTimersByTimeAsync(0);
  expect(mockInvoke.mock.calls).toEqual(
    [true, false].map((active) => [
      ipcMessageKeys.BOOT_DEEP_LINKS_RESET,
      2,
      'reset-fixture',
      active,
    ]),
  );
  expect(requests.open).toHaveBeenCalledTimes(2);
  requests.read();
  await jest.advanceTimersByTimeAsync(0);
  expect(mockInvoke).toHaveBeenLastCalledWith(
    ipcMessageKeys.BOOT_DEEP_LINKS_READY,
    2,
    null,
  );
  expect(mockSend).toHaveBeenCalledWith(
    ipcMessageKeys.BOOT_DEEP_LINKS_ACCEPTED,
    2,
  );
});
