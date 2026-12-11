/** @jest-environment jsdom */

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';

import extUtils from './extUtils';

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
  const updateTab = jest.fn();
  const createTab = jest.fn();
  const updateWindow = jest.fn();

  beforeEach(() => {
    Object.assign(chrome, {
      runtime: {
        getURL: (path: string) => origin + path,
        getContexts,
      },
      tabs: {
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
  });
});
