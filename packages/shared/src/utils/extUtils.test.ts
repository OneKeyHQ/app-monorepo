/** @jest-environment jsdom */

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import extUtils, { setupExpandedTabLookup } from './extUtils';

const mockFallback = jest.fn();

const mockValues: Record<string, string> = {};
let mockUuid = 0;
let mockIsBackground = true;
const mockGet = jest.fn(async (key: string) => ({ [key]: mockValues[key] }));
const mockSet = jest.fn(async (values: Record<string, string>) => {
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
  const origin = 'chrome-extension://onekey';
  const windowId = 12;
  const getContexts = jest.fn();
  const getTab = jest.fn();
  const sendMessage = jest.fn();
  const updateTab = jest.fn();
  const createTab = jest.fn();
  const updateWindow = jest.fn();

  beforeEach(() => {
    Object.assign(chrome, {
      runtime: {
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
        get: (_id: number, callback: (win: { state: string }) => void) =>
          callback({ state: 'minimized' }),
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
      const tab = { id: 23, windowId };
      updateTab.mockImplementationOnce(
        (_id, _options, callback: (result: typeof tab) => void) =>
          callback(tab),
      );

      await expect(extUtils.openExpandTab({ path })).resolves.toBe(tab);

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

    await expect(extUtils.openExpandTab({ path: '/perps' })).resolves.toBe(tab);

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

    await expect(extUtils.openExpandTab({ path: '/perps' })).resolves.toBe(tab);

    expect(sendMessage).toHaveBeenCalledWith('ONEKEY_EXPANDED_TAB_LOOKUP');
    expect(updateTab).toHaveBeenCalledWith(
      23,
      { url: `${origin}/ui-expand-tab.html#/perps`, active: true },
      expect.any(Function),
    );
    expect(createTab).not.toHaveBeenCalled();
  });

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

    await expect(extUtils.openExpandTab({ path: '/market' })).resolves.toBe(
      tab,
    );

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

      await expect(extUtils.openExpandTab({ path: '/market' })).resolves.toBe(
        tab,
      );
      expect(updateTab).not.toHaveBeenCalled();
      await expect(extUtils.openExpandTab({ path: '/perps' })).resolves.toBe(
        tab,
      );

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

      await expect(extUtils.openExpandTab({ path: '/perps' })).resolves.toBe(
        tab,
      );
      await expect(extUtils.openExpandTab({ path: '/market' })).resolves.toBe(
        tab,
      );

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
    updateTab.mockImplementationOnce(
      (_id, _options, callback: (result: typeof tradingTab) => void) =>
        callback(tradingTab),
    );
    getTab.mockImplementationOnce(
      (_id, callback: (result: typeof tradingTab) => void) =>
        callback(tradingTab),
    );
    createTab.mockImplementationOnce(
      (_options, callback: (result: typeof walletTab) => void) =>
        callback(walletTab),
    );

    await expect(extUtils.openExpandTab({ path: '/perps' })).resolves.toBe(
      tradingTab,
    );
    await expect(
      extUtils.openExpandTab({ path: '/approval-list' }),
    ).resolves.toBe(walletTab);

    expect(updateTab).toHaveBeenCalledTimes(1);
    expect(getTab).not.toHaveBeenCalled();
    expect(createTab).toHaveBeenCalledWith(
      { url: `${origin}/ui-expand-tab.html#/approval-list` },
      expect.any(Function),
    );
  });
});

describe('expanded tab lookup responder', () => {
  it('returns its own tab ID only for an internal caller outside tabs', async () => {
    type Listener = Parameters<typeof chrome.runtime.onMessage.addListener>[0];
    const addListener = jest.fn<void, [Listener]>();
    const getCurrent = jest.fn(async () => ({ id: 23 }));
    Object.assign(chrome, {
      runtime: { id: 'onekey', onMessage: { addListener } },
      tabs: { getCurrent },
    });
    setupExpandedTabLookup();
    const listen = addListener.mock.lastCall?.[0];
    if (!listen) throw new OneKeyLocalError('Missing lookup listener');

    const answer = jest.fn();
    expect(listen('unrelated', { id: 'onekey' }, answer)).toBeUndefined();
    expect(
      listen('ONEKEY_EXPANDED_TAB_LOOKUP', { id: 'external' }, answer),
    ).toBeUndefined();
    expect(getCurrent).not.toHaveBeenCalled();

    const tabId = await new Promise((resolve) => {
      expect(
        listen('ONEKEY_EXPANDED_TAB_LOOKUP', { id: 'onekey' }, resolve),
      ).toBe(true);
    });
    expect(tabId).toBe(23);
  });
});
