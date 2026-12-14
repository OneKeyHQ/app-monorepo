/** @jest-environment jsdom */

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import {
  registerExpandedTabCandidate,
  setupExpandedTabLookup,
} from './extensionExpandTabLookup';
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
    tab?: Pick<chrome.tabs.Tab, 'id' | 'windowId' | 'url'>,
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
      options: { url: string; active: boolean },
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

  beforeEach(() => {
    restartWorker();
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

  it.each([
    ['contexts', false],
    ['contexts', true],
    ['legacy', false],
    ['legacy', true],
  ] as const)(
    'keeps wallet and trading handoffs on separate tabs across worker restarts (%s, wallet first: %s)',
    async (api, walletFirst) => {
      type IListener = Parameters<
        typeof chrome.runtime.onMessage.addListener
      >[0];
      type ITab = {
        id: number;
        windowId: number;
        url: string;
        candidate?: 'trading' | 'idle';
        listener?: IListener;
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
          addListener: (listener: IListener) => {
            if (startingRenderer) startingRenderer.listener = listener;
          },
        },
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
            const unregister = registerExpandedTabCandidate(
              () => tab.candidate,
            );
            tab.listener?.(message, { id: 'onekey' }, (id: unknown) => {
              answer = id;
            });
            unregister();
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
            candidate: url === approvalUrl ? undefined : 'trading',
          };
          nextTabId += 1;
          tabs.set(tab.id, tab);
          startingRenderer = tab;
          void setupExpandedTabLookup().then(() => callback(tab));
        },
      );
      updateTab.mockImplementation((id, { url }, callback) => {
        const tab = tabs.get(id);
        if (tab) tab.url = url;
        callback(tab);
      });

      const openWallet = () => openExpandTab({ path: '/approval-list' });
      const openTrading = (path: string) => openExpandTab({ path });
      try {
        for (const path of ['/market', '/perps', '/market']) {
          const [first, second] = await Promise.all(
            walletFirst
              ? [openWallet(), openTrading(path)]
              : [openTrading(path), openWallet()],
          );
          expect(first?.id).toBe(walletFirst ? walletId : tradingId);
          expect(second?.id).toBe(walletFirst ? tradingId : walletId);
          expect(tabs.get(walletId)?.url).toBe(approvalUrl);
          // The approvals modal can be active even when linking shows the root.
          const approvalTab = tabs.get(walletId);
          if (approvalTab) approvalTab.url = expandPage;
          restartWorker();
        }
        expect(createTab).toHaveBeenCalledTimes(2);
        expect(mockFallback).not.toHaveBeenCalled();
      } finally {
        [getContexts, sendMessage, getTab, createTab, updateTab].forEach(
          (mock) => mock.mockReset(),
        );
      }
    },
  );

  it('logs a failed renderer tab query once and falls back to creating a tab', async () => {
    Object.assign(chrome.runtime, { getContexts: undefined });
    Object.assign(chrome.tabs, {
      getCurrent: jest
        .fn()
        .mockRejectedValue(new Error('private renderer detail')),
    });
    sendMessage.mockResolvedValue(undefined);
    const tab = { id: 24, windowId };
    createTab.mockImplementationOnce((_options, callback) => callback(tab));
    try {
      await setupExpandedTabLookup();
      await expect(openExpandTab({ path: '/market' })).resolves.toBe(tab);
      expect(mockFallback.mock.calls).toEqual([
        [{ step: 'lookup', reason: 'renderer-tab-query-failed' }],
      ]);
    } finally {
      sendMessage.mockReset();
    }
  });
});

describe('expanded tab lookup responder', () => {
  it('only lets the eligible renderer answer a matching internal request', async () => {
    type Listener = Parameters<typeof chrome.runtime.onMessage.addListener>[0];
    const addListener = jest.fn<void, [Listener]>();
    const getCurrent = jest.fn(async () => ({ id: 23 }));
    Object.assign(chrome, {
      runtime: { id: 'onekey', onMessage: { addListener } },
      tabs: { getCurrent },
    });
    let candidate: 'trading' | 'idle' | undefined = 'idle';
    const unregister = registerExpandedTabCandidate(() => candidate);
    const request = { type: 'ONEKEY_EXPANDED_TAB_LOOKUP', candidate: 'idle' };
    try {
      await setupExpandedTabLookup();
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
