/** @jest-environment jsdom */

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import extUtils from './extUtils';

const mockFallback = jest.fn();

const mockValues: Record<string, string | number> = {};
let mockUuid = 0;
let mockIsBackground = true;
const mockGet = jest.fn(async (key: string) => ({ [key]: mockValues[key] }));
const mockSet = jest.fn(async (values: Record<string, string | number>) => {
  Object.assign(mockValues, values);
});

jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    get isExtensionBackground() {
      return mockIsBackground;
    },
  },
}));
jest.mock('@onekeyhq/shared/src/utils/sidePanelUtils', () => ({
  sidePanelState: { isOpen: false },
}));
jest.mock('../eventBus/appEventBus', () => ({
  EAppEventBusNames: {},
  appEventBus: {},
}));
jest.mock('../logger/logger', () => ({
  defaultLogger: {
    app: {
      router: {
        extensionExpandTabFallback: (...args: unknown[]) => {
          mockFallback(...args);
        },
      },
    },
  },
}));
jest.mock('./miscUtils', () => ({
  generateUUID: () => {
    mockUuid += 1;
    return `browser-${mockUuid}`;
  },
}));
jest.mock('./routeUtils', () => ({ buildModalRouteParams: jest.fn() }));

const chromeDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
const locksDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');

type ILookup = typeof import('./extensionExpandTabLookup');
type ILookupListener = Parameters<
  typeof chrome.runtime.onMessage.addListener
>[0];
type IConnectListener = Parameters<
  typeof chrome.runtime.onConnect.addListener
>[0];

function loadRendererLookup() {
  let lookup!: ILookup;
  jest.isolateModules(() => {
    lookup = jest.requireActual<ILookup>('./extensionExpandTabLookup');
  });
  return lookup;
}

function connectLookupRenderers(listeners: IConnectListener[]) {
  const workerMessage = jest.fn<void, [unknown]>();
  const peers = listeners.map((listen) => {
    const received = jest.fn<void, [(message: unknown) => void]>();
    const disconnected = jest.fn<void, [() => void]>();
    listen({
      name: 'ONEKEY_EXPANDED_TAB_LOOKUP',
      sender: { id: 'onekey' },
      onMessage: { addListener: received },
      onDisconnect: { addListener: disconnected },
      postMessage: workerMessage,
    } as unknown as chrome.runtime.Port);
    return { received, disconnected };
  });
  return {
    onMessage: {
      addListener: (receive: (message: unknown) => void) => {
        workerMessage.mockImplementation(receive);
      },
    },
    onDisconnect: { addListener: jest.fn() },
    postMessage: (message: unknown) => {
      peers.forEach(({ received }) => received.mock.lastCall?.[0](message));
    },
    disconnect: () => {
      peers.forEach(({ disconnected }) => disconnected.mock.lastCall?.[0]());
    },
  };
}

function withRuntimeError(message: string, callback: () => void) {
  Object.assign(chrome.runtime, { lastError: { message } });
  try {
    callback();
  } finally {
    Reflect.deleteProperty(chrome.runtime, 'lastError');
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUuid = 0;
  mockIsBackground = true;
  Object.keys(mockValues).forEach((key) => delete mockValues[key]);
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: { storage: { session: { get: mockGet, set: mockSet } } },
  });
});

afterAll(() => {
  if (chromeDescriptor)
    Object.defineProperty(globalThis, 'chrome', chromeDescriptor);
  else Reflect.deleteProperty(globalThis, 'chrome');
  if (locksDescriptor)
    Object.defineProperty(navigator, 'locks', locksDescriptor);
  else Reflect.deleteProperty(navigator, 'locks');
});

it('gives concurrent background callers one browser-session ID without Web Locks', async () => {
  const ids = await Promise.all([
    extUtils.getBrowserSessionId(),
    extUtils.getBrowserSessionId(),
    extUtils.getBrowserSessionId(),
  ]);

  expect(ids).toEqual(['browser-1', 'browser-1', 'browser-1']);
  expect(mockSet).toHaveBeenCalledTimes(1);
});

it('does not create a session ID in an independent UI runtime', async () => {
  mockIsBackground = false;

  await expect(extUtils.getBrowserSessionId()).resolves.toBeUndefined();

  expect(mockGet).not.toHaveBeenCalled();
  expect(mockSet).not.toHaveBeenCalled();
});

it('also keeps the Web Locks path coordinated by the background', async () => {
  const request = jest.fn(
    async (_key: string, callback: () => Promise<string | undefined>) =>
      callback(),
  );
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request },
  });

  await expect(
    Promise.all([
      extUtils.getBrowserSessionId(),
      extUtils.getBrowserSessionId(),
    ]),
  ).resolves.toEqual(['browser-1', 'browser-1']);

  expect(request).toHaveBeenCalledTimes(1);
  expect(mockSet).toHaveBeenCalledTimes(1);
});

it('reads a new browser-session ID after session storage is cleared', async () => {
  await expect(extUtils.getBrowserSessionId()).resolves.toBe('browser-1');
  Object.keys(mockValues).forEach((key) => delete mockValues[key]);
  await expect(extUtils.getBrowserSessionId()).resolves.toBe('browser-2');
});

it('retries after session storage becomes available again', async () => {
  mockGet.mockRejectedValueOnce(new OneKeyLocalError('Storage unavailable'));
  await expect(extUtils.getBrowserSessionId()).resolves.toBeUndefined();
  await expect(extUtils.getBrowserSessionId()).resolves.toBe('browser-1');
});

describe('expand tab trading navigation', () => {
  type ITabCallback = (
    tab?: Pick<chrome.tabs.Tab, 'id' | 'windowId' | 'url' | 'pendingUrl'>,
  ) => void;
  const origin = 'chrome-extension://onekey';
  const windowId = 12;
  const getContexts = jest.fn();
  const getTab = jest.fn<void, [id: number, callback: ITabCallback]>();
  const sendMessage = jest.fn();
  const updateTab = jest.fn<
    void,
    [
      id: number,
      options: { url?: string; active: boolean },
      callback: ITabCallback,
    ]
  >();
  const createTab = jest.fn<
    void,
    [options: { url: string }, callback: ITabCallback]
  >();
  const getWindow = jest.fn<
    void,
    [id: number, callback: (win?: Pick<chrome.windows.Window, 'state'>) => void]
  >();
  const updateWindow = jest.fn();
  const lookup = 'ONEKEY_EXPANDED_TAB_LOOKUP';
  const walletReservationKey = 'onekeyWalletExpandTabId';
  const expandPage = `${origin}/ui-expand-tab.html`;
  const idleTab = { tabId: 23, documentUrl: expandPage };
  const selectedTab = { id: 23, windowId };
  let openExpandTab: typeof extUtils.openExpandTab;

  function restartWorker() {
    jest.isolateModules(() => {
      openExpandTab =
        jest.requireActual<typeof import('./extUtils')>('./extUtils').default
          .openExpandTab;
    });
  }

  function respondToWallet(identity: string, id = 23) {
    sendMessage.mockResolvedValueOnce({ id, identity });
  }

  beforeEach(() => {
    restartWorker();
    [
      getContexts,
      getTab,
      updateTab,
      createTab,
      getWindow,
      updateWindow,
    ].forEach((mock) => mock.mockReset());
    sendMessage.mockReset().mockResolvedValue(undefined);
    getWindow.mockImplementation((_id, callback) =>
      callback({ state: 'minimized' }),
    );
    updateWindow.mockResolvedValue({ id: windowId });
    Object.assign(chrome, {
      runtime: {
        id: 'onekey',
        getURL: (path: string) => origin + path,
        getContexts,
        sendMessage,
        connect: () => {
          const onDisconnect = jest.fn<void, [() => void]>();
          return {
            onDisconnect: { addListener: onDisconnect },
            onMessage: { addListener: jest.fn() },
            postMessage: () =>
              withRuntimeError(
                'Could not establish connection. Receiving end does not exist.',
                () => onDisconnect.mock.lastCall?.[0](),
              ),
            disconnect: jest.fn(),
          };
        },
      },
      tabs: {
        get: getTab,
        update: updateTab,
        create: createTab,
      },
      windows: {
        get: getWindow,
        update: updateWindow,
      },
    });
  });

  describe.each(['focusExistWindow', 'focusTab'] as const)('%s', (caller) => {
    const activate = async () => {
      if (caller === 'focusTab') {
        updateTab.mockImplementationOnce((_id, _options, callback) =>
          callback(selectedTab),
        );
        await expect(extUtils.focusTab(selectedTab.id)).resolves.toBe(true);
      } else {
        extUtils.focusExistWindow({ windowId });
      }
      // Window focus runs independently of the tab activation result.
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    };

    it.each([
      ['query throws', 'window-query-failed'],
      ['query lastError', 'window-query-failed'],
      ['query empty', 'window-query-failed'],
      ['update rejects', 'window-update-failed'],
      ['update empty', 'window-update-failed'],
    ] as const)(
      'logs one sanitized warning when %s',
      async (failure, reason) => {
        switch (failure) {
          case 'query throws':
            getWindow.mockImplementationOnce(() => {
              throw new OneKeyLocalError('Private window detail');
            });
            break;
          case 'query lastError':
            getWindow.mockImplementationOnce((_id, callback) =>
              withRuntimeError('Private window detail', () =>
                callback({ state: 'normal' }),
              ),
            );
            break;
          case 'query empty':
            getWindow.mockImplementationOnce((_id, callback) => callback());
            break;
          case 'update rejects':
            updateWindow.mockRejectedValueOnce(
              new Error('Private window detail'),
            );
            break;
          case 'update empty':
            updateWindow.mockResolvedValueOnce(undefined);
            break;
          default:
            break;
        }

        await activate();

        expect(getWindow).toHaveBeenCalledWith(windowId, expect.any(Function));
        expect(updateWindow).toHaveBeenCalledTimes(
          reason === 'window-query-failed' ? 0 : 1,
        );
        expect(mockFallback.mock.calls).toEqual([[{ step: 'focus', reason }]]);
      },
    );

    it('restores a minimized window without logging a warning', async () => {
      await activate();

      expect(updateWindow).toHaveBeenCalledWith(windowId, {
        focused: true,
        state: 'normal',
      });
      expect(mockFallback).not.toHaveBeenCalled();
    });
  });

  it('returns false without focusing a window if tab activation fails', async () => {
    updateTab.mockImplementationOnce((_id, _options, callback) =>
      withRuntimeError('No tab with id: 23.', () => callback(selectedTab)),
    );

    await expect(extUtils.focusTab(selectedTab.id)).resolves.toBe(false);
    expect(getWindow).not.toHaveBeenCalled();
    expect(mockFallback).not.toHaveBeenCalled();
  });

  it.each(['/market', '/perps'])(
    'activates an existing expand tab and restores its window for %s',
    async (path) => {
      getContexts.mockResolvedValueOnce([
        { tabId: 22, documentUrl: `${origin}/ui-popup.html` },
        { tabId: 23, documentUrl: `${origin}/ui-expand-tab.html#/` },
      ]);
      sendMessage.mockResolvedValueOnce(undefined).mockResolvedValueOnce(23);
      const tab = { id: 23, windowId };
      updateTab.mockImplementationOnce(
        (_id, _options, callback: (result: typeof tab) => void) =>
          callback(tab),
      );

      await expect(openExpandTab({ path })).resolves.toBe(tab);

      expect(updateTab).toHaveBeenCalledWith(
        23,
        { url: `${origin}/ui-expand-tab.html#${path}`, active: true },
        expect.any(Function),
      );
      expect(updateWindow).toHaveBeenCalledWith(windowId, {
        focused: true,
        state: 'normal',
      });
      expect(createTab).not.toHaveBeenCalled();
    },
  );

  it('opens a new expand tab when none exists', async () => {
    getContexts.mockResolvedValueOnce([]);
    const tab = { id: 24, windowId };
    createTab.mockImplementationOnce(
      (_options, callback: (result: typeof tab) => void) => callback(tab),
    );

    await expect(openExpandTab({ path: '/perps' })).resolves.toBe(tab);

    expect(createTab).toHaveBeenCalledWith(
      { url: `${origin}/ui-expand-tab.html#/perps` },
      expect.any(Function),
    );
    expect(updateTab).not.toHaveBeenCalled();
    expect(mockFallback).not.toHaveBeenCalled();
  });

  it('finds a live expanded renderer when getContexts is unavailable', async () => {
    Object.assign(chrome.runtime, { getContexts: undefined });
    sendMessage.mockResolvedValueOnce(23);
    const tab = { id: 23, windowId };
    updateTab.mockImplementationOnce(
      (_id, _options, callback: (result: typeof tab) => void) => callback(tab),
    );

    await expect(openExpandTab({ path: '/perps' })).resolves.toBe(tab);

    expect(sendMessage).toHaveBeenCalledWith({
      type: lookup,
      candidate: 'trading',
      tabIds: undefined,
      walletTabId: undefined,
    });
    expect(updateTab).toHaveBeenCalledWith(
      23,
      { url: `${origin}/ui-expand-tab.html#/perps`, active: true },
      expect.any(Function),
    );
    expect(createTab).not.toHaveBeenCalled();
  });

  it.each(['contexts', 'legacy'])(
    'prefers a trading renderer ahead of an idle candidate (%s)',
    async (api) => {
      if (api === 'legacy') {
        Object.assign(chrome.runtime, { getContexts: undefined });
      } else {
        getContexts.mockResolvedValueOnce([
          idleTab,
          { tabId: 24, documentUrl: `${expandPage}#/market` },
        ]);
      }
      sendMessage.mockImplementationOnce(
        async ({ candidate }: { candidate: string }) =>
          candidate === 'trading' ? 24 : 23,
      );
      const tab = { id: 24, windowId };
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(tab),
      );

      await expect(openExpandTab({ path: '/perps' })).resolves.toBe(tab);
      expect(updateTab).toHaveBeenCalledWith(
        24,
        { url: `${expandPage}#/perps`, active: true },
        expect.any(Function),
      );
      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(createTab).not.toHaveBeenCalled();
    },
  );

  it('opens a new tab when no expanded renderer responds on older Chrome', async () => {
    Object.assign(chrome.runtime, { getContexts: undefined });
    sendMessage.mockRejectedValueOnce(
      new Error(
        'Could not establish connection. Receiving end does not exist.',
      ),
    );
    const tab = { id: 24, windowId };
    createTab.mockImplementationOnce(
      (_options, callback: (result: typeof tab) => void) => callback(tab),
    );

    await expect(openExpandTab({ path: '/market' })).resolves.toBe(tab);

    expect(updateTab).not.toHaveBeenCalled();
    expect(mockFallback).not.toHaveBeenCalled();
    expect(createTab).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['context-query-failed', false],
    ['renderer-message-failed', true],
  ] as const)(
    'opens a tab and can reuse it after %s',
    async (reason, legacy) => {
      const tab = { id: 24, windowId };
      if (legacy) {
        Object.assign(chrome.runtime, { getContexts: undefined });
        sendMessage.mockRejectedValueOnce(new Error('Message port closed'));
        sendMessage.mockResolvedValueOnce(tab.id);
      } else {
        getContexts.mockRejectedValueOnce(new Error('Lookup rejected'));
        sendMessage.mockResolvedValueOnce(tab.id);
        getContexts.mockResolvedValueOnce([
          {
            tabId: tab.id,
            documentUrl: `${origin}/ui-expand-tab.html#/market`,
          },
        ]);
      }
      createTab.mockImplementationOnce(
        (_options, callback: (result: typeof tab) => void) => callback(tab),
      );
      updateTab.mockImplementationOnce(
        (_id, _options, callback: (result: typeof tab) => void) =>
          callback(tab),
      );

      await expect(openExpandTab({ path: '/market' })).resolves.toBe(tab);
      expect(updateTab).not.toHaveBeenCalled();
      await expect(openExpandTab({ path: '/perps' })).resolves.toBe(tab);

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(updateTab).toHaveBeenCalledTimes(1);
      expect(mockFallback).toHaveBeenCalledTimes(1);
      expect(mockFallback).toHaveBeenCalledWith({ step: 'lookup', reason });
    },
  );

  it.each([
    ['tab-closed', 'No tab with id: 23.'],
    ['update-failed', 'Tabs cannot be edited right now.'],
  ])(
    'opens a replacement after a tab update failure (%s)',
    async (reason, message) => {
      const tab = { id: 24, windowId };
      getContexts
        .mockResolvedValueOnce([
          { tabId: 23, documentUrl: `${origin}/ui-expand-tab.html` },
        ])
        .mockResolvedValueOnce([
          { tabId: tab.id, documentUrl: `${origin}/ui-expand-tab.html#/perps` },
        ]);
      sendMessage.mockResolvedValueOnce(23).mockResolvedValueOnce(tab.id);
      updateTab
        .mockImplementationOnce((_id, _options, callback: () => void) => {
          Object.assign(chrome.runtime, { lastError: { message } });
          callback();
          Reflect.deleteProperty(chrome.runtime, 'lastError');
        })
        .mockImplementationOnce(
          (_id, _options, callback: (result: typeof tab) => void) =>
            callback(tab),
        );
      createTab.mockImplementationOnce(
        (_options, callback: (result: typeof tab) => void) => callback(tab),
      );

      await expect(openExpandTab({ path: '/perps' })).resolves.toBe(tab);
      await expect(openExpandTab({ path: '/market' })).resolves.toBe(tab);

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(updateTab).toHaveBeenLastCalledWith(
        tab.id,
        { url: `${origin}/ui-expand-tab.html#/market`, active: true },
        expect.any(Function),
      );
      expect(mockFallback).toHaveBeenCalledTimes(1);
      expect(mockFallback).toHaveBeenCalledWith({ step: 'activate', reason });
    },
  );

  it('does not give wallet handoffs a rediscovered trading tab', async () => {
    const tradingTab = { id: 23, windowId };
    const walletTab = { id: 24, windowId };
    getContexts.mockResolvedValueOnce([
      { tabId: tradingTab.id, documentUrl: `${origin}/ui-expand-tab.html#/` },
    ]);
    sendMessage.mockResolvedValueOnce(undefined).mockResolvedValueOnce(23);
    updateTab.mockImplementationOnce(
      (_id, _options, callback: (result: typeof tradingTab) => void) =>
        callback(tradingTab),
    );
    createTab.mockImplementationOnce(
      (_options, callback: (result: typeof walletTab) => void) =>
        callback(walletTab),
    );

    await expect(openExpandTab({ path: '/perps' })).resolves.toBe(tradingTab);
    await expect(openExpandTab({ path: '/approval-list' })).resolves.toBe(
      walletTab,
    );

    expect(updateTab).toHaveBeenCalledTimes(1);
    expect(getTab).not.toHaveBeenCalled();
    expect(createTab).toHaveBeenCalledWith(
      { url: `${origin}/ui-expand-tab.html#/approval-list` },
      expect.any(Function),
    );
    expect(mockFallback).not.toHaveBeenCalled();
  });

  it.each([
    ['contexts', 'transient'],
    ['legacy', 'transient'],
    ['contexts', 'persistent'],
    ['legacy', 'persistent'],
  ] as const)(
    'leaves an idle wallet alone when the reservation read fails (%s, %s)',
    async (api, failure) => {
      if (api === 'legacy')
        Object.assign(chrome.runtime, { getContexts: undefined });
      const tradingTab = { id: 24, windowId };
      const tradingContext = { tabId: tradingTab.id, documentUrl: expandPage };
      const storageError = new OneKeyLocalError('Private storage detail');
      mockValues[walletReservationKey] = idleTab.tabId;
      mockGet.mockRejectedValueOnce(storageError);
      if (failure === 'persistent') {
        const throwRead = () => {
          throw storageError;
        };
        mockGet
          .mockImplementationOnce(throwRead)
          .mockImplementationOnce(throwRead);
      }
      let tradingOpen = false;
      getContexts.mockImplementation(async () =>
        tradingOpen ? [idleTab, tradingContext] : [idleTab],
      );
      sendMessage.mockImplementation(
        async ({ candidate }: { candidate: string }) => {
          if (candidate === 'idle') return idleTab.tabId;
          return tradingOpen ? tradingTab.id : undefined;
        },
      );
      createTab.mockImplementationOnce((_options, callback) => {
        tradingOpen = true;
        callback(tradingTab);
      });
      updateTab.mockImplementation((_id, _options, callback) =>
        callback(tradingTab),
      );
      try {
        await expect(openExpandTab({ path: '/market' })).resolves.toBe(
          tradingTab,
        );
        await expect(
          Promise.all([
            openExpandTab({ path: '/perps' }),
            openExpandTab({ path: '/market' }),
          ]),
        ).resolves.toEqual([tradingTab, tradingTab]);

        expect(createTab).toHaveBeenCalledTimes(1);
        expect(updateTab.mock.calls.map(([id]) => id)).toEqual([24, 24]);
        const tradingCandidates = failure === 'persistent' ? [23, 24] : [24];
        expect(sendMessage.mock.calls).toEqual([
          [
            {
              type: lookup,
              candidate: 'trading',
              tabIds: api === 'contexts' ? [23] : undefined,
              walletTabId: undefined,
            },
          ],
          ...Array.from({ length: 2 }, () => [
            {
              type: lookup,
              candidate: 'trading',
              tabIds: api === 'contexts' ? tradingCandidates : undefined,
              walletTabId: failure === 'persistent' ? undefined : 23,
            },
          ]),
        ]);
        expect(mockGet.mock.calls).toEqual(
          Array.from({ length: failure === 'persistent' ? 3 : 2 }, () => [
            walletReservationKey,
          ]),
        );
        expect(mockFallback.mock.calls).toEqual(
          Array.from({ length: failure === 'persistent' ? 3 : 1 }, () => [
            { step: 'wallet-reservation', reason: 'session-read-failed' },
          ]),
        );
      } finally {
        [getContexts, sendMessage, updateTab].forEach((mock) =>
          mock.mockReset(),
        );
      }
    },
  );

  it.each(['rejected', 'synchronous'])(
    'keeps a wallet reservation after a %s session write and retries',
    async (failure) => {
      const walletTab = {
        id: 23,
        windowId,
        url: `${expandPage}#/approval-list`,
      };
      const tradingTab = { id: 24, windowId };
      const error = new OneKeyLocalError('Private write detail');
      if (failure === 'rejected') mockSet.mockRejectedValueOnce(error);
      else
        mockSet.mockImplementationOnce(() => {
          throw error;
        });
      createTab
        .mockImplementationOnce((_options, callback) => callback(walletTab))
        .mockImplementationOnce((_options, callback) => callback(tradingTab));
      getContexts.mockResolvedValueOnce([idleTab]);
      getTab.mockImplementationOnce((_id, callback) => callback(walletTab));
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(walletTab),
      );

      await expect(openExpandTab({ path: '/approval-list' })).resolves.toBe(
        walletTab,
      );
      expect(mockValues[walletReservationKey]).toBeUndefined();
      await expect(openExpandTab({ path: '/market' })).resolves.toBe(
        tradingTab,
      );
      expect(sendMessage).not.toHaveBeenCalled();
      expect(updateTab).not.toHaveBeenCalled();
      respondToWallet('');
      await expect(openExpandTab({ path: '/approval-list' })).resolves.toBe(
        walletTab,
      );

      expect(mockGet.mock.calls).toEqual([[walletReservationKey]]);
      expect(mockValues[walletReservationKey]).toBe(walletTab.id);
      expect(createTab).toHaveBeenCalledTimes(2);
      expect(mockFallback.mock.calls).toEqual([
        [{ step: 'wallet-reservation', reason: 'session-write-failed' }],
      ]);
    },
  );

  it.each([
    [false, '/approval-list', '/bulk-send-addresses'],
    [true, '/approval-list', '/bulk-send-addresses'],
    [false, '/bulk-send-addresses', '/approval-list'],
    [true, '/bulk-send-addresses', '/approval-list'],
    [false, '/approval-list', '/approval-list'],
    [true, '/bulk-send-addresses', '/bulk-send-addresses'],
  ] as const)(
    'opens a fresh document for a different wallet target (restart: %s, %s to %s)',
    async (restart, firstPath, secondPath) => {
      const firstUrl = `${expandPage}#${firstPath}?accountId=account-one`;
      const secondUrl = `${expandPage}#${secondPath}?accountId=account-two`;
      const first = { id: 23, windowId, url: firstUrl };
      const second = { id: 24, windowId, url: secondUrl };
      createTab
        .mockImplementationOnce((_options, callback) => callback(first))
        .mockImplementationOnce((_options, callback) => callback(second));
      getTab.mockImplementationOnce((_id, callback) => callback(first));

      await expect(
        openExpandTab({
          path: firstPath,
          params: { accountId: 'account-one' },
        }),
      ).resolves.toBe(first);
      if (restart) restartWorker();
      await expect(
        openExpandTab({
          path: secondPath,
          params: { accountId: 'account-two' },
        }),
      ).resolves.toBe(second);

      expect(getTab.mock.calls.map(([id]) => id)).toEqual([first.id]);
      expect(createTab.mock.calls.map(([options]) => options.url)).toEqual([
        firstUrl,
        secondUrl,
      ]);
      expect(updateTab).not.toHaveBeenCalled();
      expect(getWindow).not.toHaveBeenCalled();
      expect(first.url).toBe(firstUrl);
      expect(mockValues[walletReservationKey]).toBe(second.id);
    },
  );

  describe.each(['approval-list', 'bulk-send-addresses', 'dust-sweep'])(
    '%s handoff identity',
    (candidate) => {
      const path = `/${candidate}`;
      const detail =
        candidate === 'bulk-send-addresses'
          ? { bulkSendMode: 'OneToMany' }
          : { walletId: 'wallet-one' };
      const params = {
        networkId: 'evm--1',
        ...detail,
        accountId: 'account-one',
      };
      const identity = new URLSearchParams(Object.entries(params));
      identity.sort();

      it.each([
        ['full hash', false, true],
        ['hidden query', true, true],
        ['root hash', true, true],
        ['bare root', false, true],
        ['different params', true, false],
        ['unconfirmed params', true, false],
      ] as const)(
        'handles %s (worker restart: %s)',
        async (state, restart, reused) => {
          const url = `${expandPage}#${path}?${identity}`;
          const wallet = { id: 23, windowId, url };
          const opened = { id: 24, windowId };
          createTab
            .mockImplementationOnce((_options, callback) => callback(wallet))
            .mockImplementationOnce((_options, callback) => callback(opened));
          await expect(
            openExpandTab({ path, params: Object.fromEntries(identity) }),
          ).resolves.toBe(wallet);
          if (restart) restartWorker();

          const visibleUrls = {
            'bare root': expandPage,
            'root hash': `${expandPage}#/`,
            'hidden query': `${expandPage}#${path}`,
            'full hash': url,
            'different params': url,
            'unconfirmed params': url,
          };
          getTab.mockImplementationOnce((_id, callback) =>
            callback({ ...wallet, url: visibleUrls[state] }),
          );
          if (state === 'different params') {
            respondToWallet(
              candidate === 'bulk-send-addresses'
                ? identity.toString().replace('OneToMany', 'ManyToOne')
                : identity.toString().replace('account-one', 'account-two'),
            );
          } else if (reused) {
            respondToWallet(identity.toString());
            updateTab.mockImplementationOnce((_id, _options, callback) =>
              callback(wallet),
            );
          }

          await expect(openExpandTab({ path, params })).resolves.toBe(
            reused ? wallet : opened,
          );
          expect(sendMessage.mock.calls).toEqual([
            [
              {
                type: lookup,
                candidate,
                tabIds: [wallet.id],
                walletTabId: undefined,
              },
            ],
          ]);
          expect(
            updateTab.mock.calls.map(([id, options]) => [id, options]),
          ).toEqual(reused ? [[wallet.id, { active: true }]] : []);
          expect(updateWindow).toHaveBeenCalledTimes(reused ? 1 : 0);
          expect(createTab).toHaveBeenCalledTimes(reused ? 1 : 2);
          expect(mockFallback).not.toHaveBeenCalled();
        },
      );
    },
  );

  it.each([
    ['/defi', 'openCategory=stable'],
    ['/defi', 'earnNetworkId=evm--1&earnSymbol=USDC'],
    ['/earn/ethereum/USDC/morpho', 'vault=vault-one'],
    [
      '/borrow/evm--1/USDC/aave',
      'marketAddress=market-one&reserveAddress=reserve-one',
    ],
  ])(
    'reuses a mounted %s request and forwards the new openAt (%s)',
    async (path, stableParams) => {
      const params = Object.fromEntries(new URLSearchParams(stableParams));
      const original = {
        id: 23,
        windowId,
        url: `${expandPage}#${path}?${stableParams}&openAt=1`,
      };
      const refreshed = {
        ...original,
        url: `${expandPage}#${path}?openAt=2&${stableParams}`,
      };
      createTab.mockImplementationOnce((_options, callback) =>
        callback(original),
      );
      await expect(
        openExpandTab({ path, params: { ...params, openAt: '1' } }),
      ).resolves.toBe(original);
      restartWorker();
      getTab.mockImplementationOnce((_id, callback) =>
        callback({ ...original, url: expandPage }),
      );
      respondToWallet(`${path}?${stableParams}`);
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(refreshed),
      );
      await expect(
        openExpandTab({ path, params: { openAt: '2', ...params } }),
      ).resolves.toBe(refreshed);

      expect(sendMessage.mock.calls).toEqual([
        [
          {
            type: lookup,
            candidate: 'earn',
            tabIds: [original.id],
            walletTabId: undefined,
          },
        ],
      ]);
      expect(createTab).toHaveBeenCalledTimes(1);
      expect(updateTab).toHaveBeenCalledWith(
        original.id,
        { active: true, url: refreshed.url },
        expect.any(Function),
      );
    },
  );

  it.each([
    ['different vault', undefined, undefined, true],
    ['pending document', undefined, '/defi', false],
    ['OneKey ID handoff', '/?oneKeyIdAuthFlow=login', undefined, false],
    ['Prime handoff', '/?prime_card_checkout=P1M', undefined, false],
    ['market detail', '/market/stock/example-stock', undefined, false],
  ] as const)(
    'keeps a separate Earn tab for a %s',
    async (_state, visiblePath, pendingPath, queriesRenderer) => {
      const path = '/earn/ethereum/USDC/morpho';
      const original = {
        id: 23,
        windowId,
        url: `${expandPage}#${visiblePath ?? `${path}?vault=old&openAt=1`}`,
      };
      const opened = { id: 24, windowId };
      mockValues[walletReservationKey] = original.id;
      getTab.mockImplementationOnce((_id, callback) =>
        callback({
          ...original,
          pendingUrl: pendingPath ? `${expandPage}#${pendingPath}` : undefined,
        }),
      );
      if (queriesRenderer) respondToWallet(`${path}?vault=old`);
      createTab.mockImplementationOnce((_options, callback) =>
        callback(opened),
      );

      await expect(
        openExpandTab({ path, params: { vault: 'new', openAt: '2' } }),
      ).resolves.toBe(opened);
      expect(updateTab).not.toHaveBeenCalled();
      expect(sendMessage).toHaveBeenCalledTimes(queriesRenderer ? 1 : 0);
    },
  );

  it('opens a new Earn home tab when the existing renderer declines reuse', async () => {
    const original = { id: 23, windowId, url: `${expandPage}#/ManagePosition` };
    const opened = { id: 24, windowId };
    const path = '/defi';
    mockValues[walletReservationKey] = original.id;
    getTab.mockImplementationOnce((_id, callback) => callback(original));
    createTab.mockImplementationOnce((_options, callback) => callback(opened));

    await expect(
      openExpandTab({ path, params: { openAt: '2' } }),
    ).resolves.toBe(opened);

    expect(sendMessage.mock.calls).toEqual([
      [
        {
          type: lookup,
          candidate: 'earn',
          tabIds: [original.id],
          walletTabId: undefined,
        },
      ],
    ]);
    expect(createTab).toHaveBeenCalledWith(
      { url: `${expandPage}#${path}?openAt=2` },
      expect.any(Function),
    );
    expect(updateTab).not.toHaveBeenCalled();
  });

  it.each([
    'same target',
    'closed during update',
    'changed document',
    'pending navigation',
    'missing tab',
  ])('validates a recovered wallet tab once (%s)', async (state) => {
    const url = `${expandPage}#/approval-list?networkId=evm--1`;
    const wallet = { id: 23, windowId, url };
    const replacement = { id: 24, windowId, url };
    mockValues[walletReservationKey] = wallet.id;
    getTab.mockImplementationOnce((_id, callback) =>
      callback(
        state === 'missing tab'
          ? undefined
          : {
              ...wallet,
              url:
                state === 'changed document' ? 'https://other.example/' : url,
              pendingUrl:
                state === 'pending navigation' ? `${expandPage}#/` : undefined,
            },
      ),
    );
    if (state === 'same target') {
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(wallet),
      );
    } else {
      createTab.mockImplementationOnce((_options, callback) =>
        callback(replacement),
      );
    }
    if (state === 'same target' || state === 'closed during update') {
      respondToWallet('networkId=evm--1');
    }
    if (state === 'closed during update') {
      updateTab.mockImplementationOnce((_id, _options, callback) => {
        Object.assign(chrome.runtime, {
          lastError: { message: 'No tab with id: 23.' },
        });
        callback();
        Reflect.deleteProperty(chrome.runtime, 'lastError');
      });
    }

    const reused = state === 'same target';
    await expect(
      openExpandTab({
        path: '/approval-list',
        params: { networkId: 'evm--1' },
      }),
    ).resolves.toBe(reused ? wallet : replacement);

    expect(getTab.mock.calls.map(([id]) => id)).toEqual([wallet.id]);
    if (reused || state === 'closed during update') {
      expect(updateTab).toHaveBeenCalledWith(
        wallet.id,
        { active: true },
        expect.any(Function),
      );
    } else {
      expect(updateTab).not.toHaveBeenCalled();
    }
    expect(createTab).toHaveBeenCalledTimes(reused ? 0 : 1);
    expect(mockValues[walletReservationKey]).toBe(
      reused ? wallet.id : replacement.id,
    );
    expect(mockFallback.mock.calls).toEqual(
      state === 'closed during update'
        ? [[{ step: 'activate', reason: 'tab-closed' }]]
        : [],
    );
  });

  it.each(['minimized', 'normal', 'query failed', 'update rejected'] as const)(
    'focuses the actual window of a recovered wallet tab (%s)',
    async (state) => {
      const url = `${expandPage}#/approval-list`;
      const existing = { id: 23, windowId: 11, url };
      const activated = { ...existing, windowId };
      mockValues[walletReservationKey] = existing.id;
      restartWorker();
      getTab.mockImplementationOnce((_id, callback) => callback(existing));
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(activated),
      );
      getWindow.mockImplementationOnce((_id, callback) =>
        callback(
          state === 'query failed'
            ? undefined
            : { state: state === 'minimized' ? 'minimized' : 'normal' },
        ),
      );
      if (state === 'update rejected') {
        updateWindow.mockRejectedValueOnce(
          new OneKeyLocalError('Private window detail'),
        );
      }

      respondToWallet('');
      await expect(openExpandTab({ path: '/approval-list' })).resolves.toBe(
        activated,
      );

      expect(getTab).toHaveBeenCalledTimes(1);
      expect(getWindow.mock.calls.map(([id]) => id)).toEqual([
        activated.windowId,
      ]);
      expect(updateWindow.mock.calls).toEqual(
        state === 'query failed'
          ? []
          : [
              [
                activated.windowId,
                {
                  focused: true,
                  state: state === 'minimized' ? 'normal' : undefined,
                },
              ],
            ],
      );
      expect(createTab).not.toHaveBeenCalled();
      expect(mockValues[walletReservationKey]).toBe(existing.id);
      const failure = {
        'query failed': 'window-query-failed',
        'update rejected': 'window-update-failed',
        minimized: undefined,
        normal: undefined,
      }[state];
      expect(mockFallback.mock.calls).toEqual(
        failure ? [[{ step: 'focus', reason: failure }]] : [],
      );
    },
  );

  it.each([
    { oneKeyIdAuthFlow: 'login' },
    { prime_subscription: '1' },
    { prime_card_checkout: 'P1M' },
  ])('preserves the dedicated hash handoff for %j', async (params) => {
    const url = `${expandPage}#/?${new URLSearchParams(Object.entries(params))}`;
    const wallet = { id: 23, windowId, url: expandPage };
    mockValues[walletReservationKey] = wallet.id;
    getTab.mockImplementationOnce((_id, callback) => callback(wallet));
    updateTab.mockImplementationOnce((_id, _options, callback) =>
      callback({ ...wallet, url }),
    );

    await expect(openExpandTab({ path: '/', params })).resolves.toMatchObject({
      id: wallet.id,
      url,
    });
    expect(updateTab).toHaveBeenCalledWith(
      wallet.id,
      { url, active: true },
      expect.any(Function),
    );
    expect(createTab).not.toHaveBeenCalled();
  });

  it('keeps the dedicated market-detail handoff on a market-detail page', async () => {
    const path = '/market/stock/example-stock';
    const url = `${expandPage}#${path}`;
    const wallet = {
      id: 23,
      windowId,
      url: `${expandPage}#/market/token/evm--1/0xabc`,
    };
    mockValues[walletReservationKey] = wallet.id;
    getTab.mockImplementationOnce((_id, callback) => callback(wallet));
    updateTab.mockImplementationOnce((_id, _options, callback) =>
      callback({ ...wallet, url }),
    );

    await expect(openExpandTab({ path })).resolves.toMatchObject({
      id: wallet.id,
      url,
    });
    expect(updateTab).toHaveBeenCalledWith(
      wallet.id,
      { url, active: true },
      expect.any(Function),
    );
    expect(createTab).not.toHaveBeenCalled();
  });
  it.each(['closed', 'empty', 'update rejected'])(
    'keeps the activated tab after window failure (%s)',
    async (failure) => {
      getContexts.mockResolvedValueOnce([idleTab]);
      sendMessage.mockResolvedValueOnce(23);
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(selectedTab),
      );
      if (failure === 'update rejected') {
        updateWindow.mockRejectedValueOnce(new Error('private window detail'));
      } else {
        getWindow.mockImplementationOnce((_id, callback) => {
          if (failure === 'closed') {
            Object.assign(chrome.runtime, {
              lastError: { message: 'private' },
            });
          }
          callback();
          Reflect.deleteProperty(chrome.runtime, 'lastError');
        });
      }

      await expect(openExpandTab({ path: '/market' })).resolves.toBe(
        selectedTab,
      );
      expect(createTab).not.toHaveBeenCalled();
      expect(mockFallback).toHaveBeenCalledTimes(1);
      expect(mockFallback).toHaveBeenCalledWith({
        step: 'focus',
        reason:
          failure === 'update rejected'
            ? 'window-update-failed'
            : 'window-query-failed',
      });
    },
  );

  it('reports a final create failure after a tab closes', async () => {
    getContexts.mockResolvedValueOnce([idleTab]);
    sendMessage.mockResolvedValueOnce(23);
    updateTab.mockImplementationOnce((_id, _options, callback) => {
      Object.assign(chrome.runtime, {
        lastError: { message: 'No tab with id: 23.' },
      });
      callback();
      Reflect.deleteProperty(chrome.runtime, 'lastError');
    });
    createTab.mockImplementationOnce((_options, callback) => {
      Object.assign(chrome.runtime, { lastError: { message: 'private URL' } });
      callback();
      Reflect.deleteProperty(chrome.runtime, 'lastError');
    });

    await expect(openExpandTab({ path: '/perps' })).resolves.toBeUndefined();
    expect(mockFallback.mock.calls).toEqual([
      [{ step: 'activate', reason: 'tab-closed' }],
      [{ step: 'create', reason: 'tab-create-failed' }],
    ]);
  });

  it.each(['direct create', 'after failed activation'])(
    'rejects a synchronous create failure %s and lets the next request reuse the reservation',
    async (stage) => {
      const wallet = { id: 23, windowId, url: `${expandPage}#/approval-list` };
      mockValues[walletReservationKey] = wallet.id;
      getTab.mockImplementationOnce((_id, callback) => callback(wallet));
      if (stage === 'after failed activation') {
        respondToWallet('');
        updateTab.mockImplementationOnce((_id, _options, callback) =>
          withRuntimeError('No tab with id: 23.', () => callback()),
        );
      }
      createTab.mockImplementationOnce(() => {
        throw new OneKeyLocalError('Private create detail');
      });

      await expect(
        openExpandTab({
          path: stage === 'direct create' ? '/dust-sweep' : '/approval-list',
        }),
      ).rejects.toThrow('Failed to create extension expand tab');
      expect(mockSet).not.toHaveBeenCalled();
      expect(mockValues[walletReservationKey]).toBe(wallet.id);
      expect(mockFallback.mock.calls).toEqual([
        ...(stage === 'after failed activation'
          ? [[{ step: 'activate', reason: 'tab-closed' }]]
          : []),
        [{ step: 'create', reason: 'tab-create-failed' }],
      ]);

      getTab.mockImplementationOnce((_id, callback) => callback(wallet));
      respondToWallet('');
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(wallet),
      );
      await expect(openExpandTab({ path: '/approval-list' })).resolves.toBe(
        wallet,
      );
      expect(createTab).toHaveBeenCalledTimes(1);
      expect(mockValues[walletReservationKey]).toBe(wallet.id);
    },
  );

  it.each(['synchronous error', 'unexpected lastError', 'closed tab'])(
    'diagnoses failed wallet tab queries and allows retry (%s)',
    async (failure) => {
      mockValues[walletReservationKey] = 23;
      const replacement = {
        id: 24,
        windowId,
        url: `${expandPage}#/dust-sweep`,
      };
      getTab.mockImplementationOnce((_id, callback) => {
        if (failure === 'synchronous error')
          throw new OneKeyLocalError('Private query detail');
        withRuntimeError(
          failure === 'closed tab'
            ? 'No tab with id: 23.'
            : 'Private API detail',
          () => callback(),
        );
      });
      createTab.mockImplementationOnce((_options, callback) =>
        callback(replacement),
      );
      await expect(openExpandTab({ path: '/dust-sweep' })).resolves.toBe(
        replacement,
      );
      expect(mockFallback.mock.calls).toEqual(
        failure === 'closed tab'
          ? []
          : [[{ step: 'lookup', reason: 'wallet-tab-query-failed' }]],
      );
      expect(sendMessage).not.toHaveBeenCalled();

      getTab.mockImplementationOnce((_id, callback) => callback(replacement));
      respondToWallet('', replacement.id);
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(replacement),
      );
      await expect(openExpandTab({ path: '/dust-sweep' })).resolves.toBe(
        replacement,
      );
      expect(createTab).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['fallback candidate', 'both candidates fail'])(
    'diagnoses port send exceptions once per lookup (%s)',
    async (state) => {
      getContexts
        .mockResolvedValueOnce([idleTab])
        .mockResolvedValueOnce([idleTab]);
      const postMessage = jest.fn(() => {
        throw new OneKeyLocalError('Private port detail');
      });
      const disconnect = jest.fn();
      const connect = jest.fn(() => ({
        onDisconnect: { addListener: jest.fn() },
        onMessage: { addListener: jest.fn() },
        postMessage,
        disconnect,
      }));
      Object.assign(chrome.runtime, { connect });
      if (state === 'fallback candidate') {
        sendMessage.mockResolvedValueOnce(undefined).mockResolvedValueOnce(23);
        updateTab.mockImplementationOnce((_id, _options, callback) =>
          callback(selectedTab),
        );
      } else {
        createTab.mockImplementationOnce((_options, callback) =>
          callback(selectedTab),
        );
      }
      await expect(openExpandTab({ path: '/market' })).resolves.toBe(
        selectedTab,
      );
      const ports = state === 'fallback candidate' ? 1 : 2;
      expect(postMessage).toHaveBeenCalledTimes(ports);
      expect(disconnect).toHaveBeenCalledTimes(ports);
      expect(mockFallback.mock.calls).toEqual([
        [{ step: 'lookup', reason: 'renderer-message-failed' }],
      ]);

      sendMessage.mockResolvedValueOnce(23);
      updateTab.mockImplementationOnce((_id, _options, callback) =>
        callback(selectedTab),
      );
      await expect(openExpandTab({ path: '/perps' })).resolves.toBe(
        selectedTab,
      );
      expect(connect).toHaveBeenCalledTimes(ports);
      expect(mockFallback).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['contexts', false],
    ['contexts', true],
    ['legacy', false],
    ['legacy', true],
  ] as const)(
    'keeps wallet and trading handoffs on separate tabs across worker restarts (%s, wallet first: %s)',
    async (api, walletFirst) => {
      type ITab = {
        id: number;
        windowId: number;
        url: string;
        candidate?: ReturnType<
          Parameters<ILookup['registerExpandedTabCandidate']>[0]
        >;
        listener?: ILookupListener;
      };

      const approvalUrl = `${expandPage}#/approval-list`;
      const tabs = new Map<number, ITab>();
      const tradingId = walletFirst ? 24 : 23;
      const walletId = walletFirst ? 23 : 24;
      let nextTabId = 23;
      let startingRenderer: ITab | undefined;
      if (api === 'legacy') {
        Object.assign(chrome.runtime, { getContexts: undefined });
      }
      Object.assign(chrome.runtime, {
        onMessage: {
          addListener: (listener: ILookupListener) => {
            if (startingRenderer) startingRenderer.listener = listener;
          },
        },
        onConnect: { addListener: jest.fn() },
      });
      Object.assign(chrome.tabs, {
        getCurrent: async () => startingRenderer,
      });
      getContexts.mockImplementation(async () =>
        Array.from(tabs.values())
          .toReversed()
          .map(({ id, url }) => ({
            tabId: id,
            documentUrl: url,
          })),
      );
      sendMessage.mockImplementation(async (message: unknown) => {
        return Array.from(tabs.values())
          .toReversed()
          .map((tab) => {
            let answer: unknown;
            tab.listener?.(message, { id: 'onekey' }, (id: unknown) => {
              answer = id;
            });
            return answer;
          })
          .find((answer) => answer !== undefined);
      });
      getTab.mockImplementation((id, callback) => callback(tabs.get(id)));
      createTab.mockImplementation(
        ({ url }: { url: string }, callback: (tab: ITab) => void) => {
          const tab: ITab = {
            id: nextTabId,
            windowId,
            url,
            candidate:
              url === approvalUrl
                ? { candidate: 'approval-list', identity: '' }
                : 'trading',
          };
          nextTabId += 1;
          tabs.set(tab.id, tab);
          startingRenderer = tab;
          const renderer = loadRendererLookup();
          renderer.registerExpandedTabCandidate(() => tab.candidate);
          void renderer.setupExpandedTabLookup().then(() => callback(tab));
        },
      );
      updateTab.mockImplementation((id, { url }, callback) => {
        const tab = tabs.get(id);
        if (tab && url) tab.url = url;
        callback(tab);
      });

      const openWallet = () => openExpandTab({ path: '/approval-list' });
      const openTrading = (path: string) => openExpandTab({ path });
      try {
        for (const path of ['/market', '/perps', '/market']) {
          const expectedWalletUrl = tabs.get(walletId)?.url ?? approvalUrl;
          const [first, second] = await Promise.all(
            walletFirst
              ? [openWallet(), openTrading(path)]
              : [openTrading(path), openWallet()],
          );
          expect(first?.id).toBe(walletFirst ? walletId : tradingId);
          expect(second?.id).toBe(walletFirst ? tradingId : walletId);
          expect(tabs.get(walletId)?.url).toBe(expectedWalletUrl);
          expect(tabs.get(walletId)?.candidate).toEqual({
            candidate: 'approval-list',
            identity: '',
          });
          // The approvals modal can be active even when linking shows the root.
          const approvalTab = tabs.get(walletId);
          if (approvalTab) approvalTab.url = expandPage;
          restartWorker();
        }
        expect(createTab).toHaveBeenCalledTimes(2);
        expect(getTab.mock.calls.map(([id]) => id)).toEqual([
          walletId,
          walletId,
        ]);
        expect(mockFallback).not.toHaveBeenCalled();
      } finally {
        [getContexts, sendMessage, getTab, createTab, updateTab].forEach(
          (mock) => mock.mockReset(),
        );
      }
    },
  );

  it('logs a failed renderer tab query once and falls back to creating a tab', async () => {
    Object.assign(chrome.runtime, {
      getContexts: undefined,
      onMessage: { addListener: jest.fn() },
      onConnect: { addListener: jest.fn() },
    });
    Object.assign(chrome.tabs, {
      getCurrent: jest
        .fn()
        .mockRejectedValue(new Error('private renderer detail')),
    });
    sendMessage.mockResolvedValue(undefined);
    const tab = { id: 24, windowId };
    createTab.mockImplementationOnce((_options, callback) => callback(tab));
    try {
      await loadRendererLookup().setupExpandedTabLookup();
      await expect(openExpandTab({ path: '/market' })).resolves.toBe(tab);
      expect(mockFallback.mock.calls).toEqual([
        [{ step: 'lookup', reason: 'renderer-tab-query-failed' }],
      ]);
    } finally {
      sendMessage.mockReset();
    }
  });

  it.each(['contexts', 'legacy'])(
    'rediscovers an existing renderer after its initial tab query failed (%s)',
    async (api) => {
      if (api === 'legacy')
        Object.assign(chrome.runtime, { getContexts: undefined });
      const getCurrent = jest
        .fn<Promise<{ id: number }>, []>()
        .mockRejectedValueOnce(new OneKeyLocalError('Private query detail'))
        .mockResolvedValue({ id: 23 });
      const connectListeners = jest.fn<void, [IConnectListener]>();
      const messageListeners = jest.fn<void, [ILookupListener]>();
      Object.assign(chrome.tabs, { getCurrent });
      Object.assign(chrome.runtime, {
        onMessage: { addListener: messageListeners },
        onConnect: { addListener: connectListeners },
        connect: () =>
          connectLookupRenderers(connectListeners.mock.calls.flat()),
      });
      getContexts
        .mockResolvedValueOnce([idleTab])
        .mockResolvedValueOnce([idleTab]);
      sendMessage
        .mockImplementationOnce(async () => undefined)
        .mockImplementationOnce(async (request: unknown) => {
          let answer: unknown;
          messageListeners.mock.lastCall?.[0](
            request,
            { id: 'onekey' },
            (id: unknown) => {
              answer = id;
            },
          );
          return answer;
        });
      updateTab
        .mockImplementationOnce((_id, _options, callback) =>
          callback(selectedTab),
        )
        .mockImplementationOnce((_id, _options, callback) =>
          callback(selectedTab),
        );
      const renderer = loadRendererLookup();
      renderer.registerExpandedTabCandidate(() => 'trading');
      await renderer.setupExpandedTabLookup();

      await expect(openExpandTab({ path: '/market' })).resolves.toBe(
        selectedTab,
      );
      restartWorker();
      await expect(openExpandTab({ path: '/perps' })).resolves.toBe(
        selectedTab,
      );

      expect(getCurrent).toHaveBeenCalledTimes(2);
      expect(messageListeners).toHaveBeenCalledTimes(1);
      expect(connectListeners).toHaveBeenCalledTimes(1);
      expect(updateTab.mock.calls.map(([id]) => id)).toEqual([23, 23]);
      expect(createTab).not.toHaveBeenCalled();
      expect(mockFallback.mock.calls).toEqual([
        [{ step: 'lookup', reason: 'renderer-tab-query-failed' }],
      ]);
    },
  );
});

describe('expanded tab lookup responder', () => {
  it.each([
    ['synchronous failure', 'renderer-tab-query-failed'],
    ['missing ID', 'renderer-tab-id-invalid'],
    ['negative ID', 'renderer-tab-id-invalid'],
  ] as const)(
    'retries %s once for concurrent lookups and filters the resolved tab',
    async (failure, reason) => {
      const addMessageListener = jest.fn<void, [ILookupListener]>();
      const addConnectListener = jest.fn<void, [IConnectListener]>();
      const query = Promise.withResolvers<{ id: number }>();
      const getCurrent = jest
        .fn<Promise<{ id?: number }>, []>()
        .mockImplementationOnce(() => {
          if (failure === 'synchronous failure')
            throw new OneKeyLocalError('Private detail');
          return Promise.resolve(failure === 'negative ID' ? { id: -1 } : {});
        })
        .mockReturnValueOnce(query.promise);
      Object.assign(chrome, {
        runtime: {
          id: 'onekey',
          onMessage: { addListener: addMessageListener },
          onConnect: { addListener: addConnectListener },
        },
        tabs: { getCurrent },
      });
      const renderer = loadRendererLookup();
      let candidate: 'trading' | 'idle' = 'trading';
      renderer.registerExpandedTabCandidate(() => candidate);
      await renderer.setupExpandedTabLookup();
      await renderer.setupExpandedTabLookup();
      const peers = addConnectListener.mock.calls.flat();
      const request = {
        type: 'ONEKEY_EXPANDED_TAB_LOOKUP',
        candidate: 'trading',
      };
      const valid = connectLookupRenderers(peers);
      const reserved = connectLookupRenderers(peers);
      const excluded = connectLookupRenderers(peers);
      const changed = connectLookupRenderers(peers);
      const validAnswer = jest.fn();
      const otherAnswers = jest.fn();
      valid.onMessage.addListener(validAnswer);
      [reserved, excluded, changed].forEach((port) =>
        port.onMessage.addListener(otherAnswers),
      );
      changed.postMessage(request);
      candidate = 'idle';
      valid.postMessage({ ...request, candidate: 'idle', tabIds: [23] });
      reserved.postMessage({ ...request, candidate: 'idle', walletTabId: 23 });
      excluded.postMessage({ ...request, candidate: 'idle', tabIds: [24] });
      query.resolve({ id: 23 });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(validAnswer.mock.calls).toEqual([[23]]);
      expect(otherAnswers).not.toHaveBeenCalled();
      expect(getCurrent).toHaveBeenCalledTimes(2);
      expect(addMessageListener).toHaveBeenCalledTimes(1);
      expect(addConnectListener).toHaveBeenCalledTimes(1);
      expect(mockFallback.mock.calls).toEqual([[{ step: 'lookup', reason }]]);
    },
  );
  it('only lets the eligible renderer answer a matching internal request', async () => {
    const addListener = jest.fn<void, [ILookupListener]>();
    const getCurrent = jest.fn(async () => ({ id: 23 }));
    Object.assign(chrome, {
      runtime: {
        id: 'onekey',
        onMessage: { addListener },
        onConnect: { addListener: jest.fn() },
      },
      tabs: { getCurrent },
    });
    let candidate: 'trading' | 'idle' | undefined = 'idle';
    const lookup = loadRendererLookup();
    const unregister = lookup.registerExpandedTabCandidate(() => candidate);
    const request = { type: 'ONEKEY_EXPANDED_TAB_LOOKUP', candidate: 'idle' };
    try {
      await lookup.setupExpandedTabLookup();
      const listen = addListener.mock.lastCall?.[0];
      if (!listen) throw new OneKeyLocalError('Missing lookup listener');

      const answer = jest.fn();
      const sender = { id: 'onekey' };
      listen('unrelated', sender, answer);
      listen(request, { id: 'external' }, answer);
      listen(
        request,
        { ...sender, tab: { id: 99 } as chrome.tabs.Tab },
        answer,
      );
      listen({ ...request, walletTabId: 23 }, sender, answer);
      listen({ ...request, tabIds: [24] }, sender, answer);
      listen({ ...request, candidate: 'trading' }, sender, answer);
      candidate = undefined;
      listen(request, sender, answer);
      expect(answer).not.toHaveBeenCalled();
      expect(mockFallback).not.toHaveBeenCalled();

      candidate = 'idle';
      listen(request, sender, answer);
      expect(answer.mock.calls).toEqual([[23]]);
      expect(getCurrent).toHaveBeenCalledTimes(1);
    } finally {
      unregister();
    }
  });
});

describe('standalone approval handoff', () => {
  const page = 'chrome-extension://onekey/ui-standalone-window.html';
  const query = JSON.stringify({ message: 'private-payload' });
  const create = jest.fn(async (_options: chrome.windows.CreateData) => ({
    id: 42,
  }));
  const remove = jest.fn(async (_windowId: number) => undefined);
  const onMessage = {
    addListener: jest.fn<void, [ILookupListener]>(),
    removeListener: jest.fn(),
  };
  const onRemoved = {
    addListener: jest.fn<void, [(id: number) => void]>(),
    removeListener: jest.fn(),
  };
  const sender = {
    id: 'onekey',
    url: page,
    frameId: 0,
    tab: { windowId: 42 },
  } as chrome.runtime.MessageSender;

  const uuid = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID');
  afterEach(() => {
    jest.useRealTimers();
    if (uuid) Object.defineProperty(globalThis.crypto, 'randomUUID', uuid);
    else Reflect.deleteProperty(globalThis.crypto, 'randomUUID');
  });
  beforeEach(() => {
    Object.defineProperty(globalThis.crypto, 'randomUUID', {
      configurable: true,
      value: () => 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    });
    Object.assign(chrome, {
      runtime: {
        id: 'onekey',
        getURL: (path: string) => `chrome-extension://onekey${path}`,
        onMessage,
      },
      windows: { create, remove, onRemoved },
    });
  });

  it('sends the query only once to the matching extension window', async () => {
    const { loadStandaloneApproval, getStandaloneApproval } =
      await import('./extensionApproval');
    const opened = extUtils.openStandaloneWindow({
      routes: ['modal', 'sign'],
      params: { query },
    });
    await Promise.resolve();
    await Promise.resolve();
    const url = new URL(create.mock.calls[0][0].url as string);
    expect(url.hash).toMatch(/^#\/modal\/sign\?approvalId=[\da-f-]+$/iu);
    expect(url.href).not.toContain('private-payload');
    const id = url.hash.split('=')[1];
    const receive = onMessage.addListener.mock.calls[0][0];
    const reply = jest.fn();
    const sendMessage = async (message: unknown) => {
      for (const invalid of [
        { id: 'other' },
        { url: 'https://example.org' },
        { frameId: 1 },
        { tab: { windowId: 2 } },
      ]) {
        receive(
          message,
          { ...sender, ...invalid } as chrome.runtime.MessageSender,
          reply,
        );
      }
      await Promise.resolve();
      expect(reply).not.toHaveBeenCalled();
      return new Promise<string>((resolve) => {
        receive(message, sender, resolve);
        receive(message, sender, reply);
      });
    };
    Object.assign(chrome.runtime, { sendMessage });
    await loadStandaloneApproval(url.hash);
    await expect(opened).resolves.toEqual({ id: 42 });
    expect(getStandaloneApproval(id)).toBe(query);
    expect(getStandaloneApproval('other')).toBeUndefined();
    expect(reply).not.toHaveBeenCalled();
    expect(onMessage.removeListener).toHaveBeenCalledWith(receive);
    expect(onRemoved.removeListener).toHaveBeenCalledTimes(1);
  });

  it('rejects and releases the listener if the popup closes before delivery', async () => {
    const opened = extUtils.openStandaloneWindow({ params: { query } });
    await Promise.resolve();
    await Promise.resolve();
    const close = onRemoved.addListener.mock.calls[0][0];
    close(13);
    expect(onMessage.removeListener).not.toHaveBeenCalled();
    close(42);
    await expect(opened).rejects.toThrow('Approval window unavailable');
    expect(onMessage.removeListener).toHaveBeenCalledTimes(1);
  });

  it('cleans up if the popup fails to open', async () => {
    create.mockRejectedValueOnce(new OneKeyLocalError('popup unavailable'));
    await expect(
      extUtils.openStandaloneWindow({ params: { query } }),
    ).rejects.toThrow('popup unavailable');
    expect(onMessage.removeListener).toHaveBeenCalledTimes(1);
    expect(onRemoved.removeListener).toHaveBeenCalledTimes(1);
  });

  it('notifies onWindowCreated before delivery and rejects immediately if closed before create resolves', async () => {
    let resolveCreate!: (win: { id: number }) => void;
    create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const onWindowCreated = jest.fn();
    const opened = extUtils.openStandaloneWindow(
      { params: { query } },
      { onWindowCreated },
    );
    await Promise.resolve();
    const close = onRemoved.addListener.mock.calls[0][0];
    close(42);
    resolveCreate({ id: 42 });
    await expect(opened).rejects.toThrow('Approval window unavailable');
    expect(onWindowCreated).not.toHaveBeenCalled();
    expect(onMessage.removeListener).toHaveBeenCalledTimes(1);
    expect(onRemoved.removeListener).toHaveBeenCalledTimes(1);
  });

  it('settles async responses cleanly when a mismatched sender races window creation', async () => {
    let resolveCreate!: (win: { id: number }) => void;
    create.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const onWindowCreated = jest.fn();
    const opened = extUtils.openStandaloneWindow(
      { routes: ['modal', 'sign'], params: { query } },
      { onWindowCreated },
    );
    await Promise.resolve();
    const receive = onMessage.addListener.mock.calls[0][0];
    const mismatchedReply = jest.fn();
    const validReply = jest.fn();
    const message = {
      type: 'onekey:read-standalone-approval',
      approvalId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    };
    expect(
      receive(
        message,
        { ...sender, tab: { windowId: 99 } } as chrome.runtime.MessageSender,
        mismatchedReply,
      ),
    ).toBe(true);
    expect(receive(message, sender, validReply)).toBe(true);
    resolveCreate({ id: 42 });
    await expect(opened).resolves.toEqual({ id: 42 });
    expect(mismatchedReply).toHaveBeenCalledWith(undefined);
    expect(validReply).toHaveBeenCalledWith(query);
    expect(onWindowCreated).toHaveBeenCalledWith(42);
  });

  it('closes the orphaned popup window and rejects on handoff timeout', async () => {
    jest.useFakeTimers();
    const onWindowCreated = jest.fn();
    const opened = extUtils.openStandaloneWindow(
      { params: { query } },
      { onWindowCreated },
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(onWindowCreated).toHaveBeenCalledWith(42);
    jest.advanceTimersByTime(30_000);
    await expect(opened).rejects.toThrow('Approval window unavailable');
    expect(remove).toHaveBeenCalledWith(42);
    expect(onMessage.removeListener).toHaveBeenCalledTimes(1);
    expect(onRemoved.removeListener).toHaveBeenCalledTimes(1);
  });
});
