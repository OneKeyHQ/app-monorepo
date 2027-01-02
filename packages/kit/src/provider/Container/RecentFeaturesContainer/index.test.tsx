/** @jest-environment jsdom */

import { RecentFeaturesContainer } from '.';

import { act, render } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { ERootRoutes, ETabRoutes } from '@onekeyhq/shared/src/routes';

const FAKE_PHRASE = 'apple banana cherry';

const mockRecord = jest.fn();
let mockRouterChange: (() => void) | undefined;
let mockState: unknown;
let mockIsReady = true;
const mockListeners = new Map<string, () => void>();
let mockTravelMode = false;

jest.mock('@onekeyhq/components', () => ({
  useOnRouterChange: (callback: () => void) => {
    mockRouterChange = callback;
  },
  rootNavigationRef: {
    current: {
      isReady: () => mockIsReady,
      getRootState: () => mockState,
      addListener: (event: string, listener: () => void) => {
        mockListeners.set(event, listener);
        return () => mockListeners.delete(event);
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      recordRecentFeature: (params: unknown) => mockRecord(params) as unknown,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/utils/isTravelModeActive', () => ({
  isTravelModeActive: () => mockTravelMode,
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isExtension: false },
}));
const mockLog = jest.fn();
jest.mock('@onekeyhq/shared/src/logger/logger', () => {
  const create = (): unknown =>
    new Proxy((...args: unknown[]) => mockLog(...args) as unknown, {
      get: () => create(),
    });
  return { defaultLogger: create() };
});

const TABS = [ETabRoutes.Home, ETabRoutes.DeviceManagement];
const onTab = (tab: ETabRoutes, params?: object) => ({
  index: 0,
  routes: [
    {
      key: 'main',
      name: ERootRoutes.Main,
      state: {
        index: TABS.indexOf(tab),
        routes: TABS.map((name) => ({ key: name, name, params })),
      },
    },
  ],
});
const go = (state: unknown) =>
  act(() => {
    mockState = state;
    mockRouterChange?.();
  });

describe('RecentFeaturesContainer', () => {
  const consoleSpies = (['log', 'warn', 'error', 'info', 'debug'] as const).map(
    (method) => jest.spyOn(console, method).mockImplementation(() => undefined),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    mockRecord.mockResolvedValue(undefined);
    mockRouterChange = undefined;
    mockTravelMode = false;
    mockIsReady = true;
    Object.assign(platformEnv, { isExtension: false });
  });
  afterAll(() => consoleSpies.forEach((spy) => spy.mockRestore()));

  it('sends the id of an opened feature and nothing else', () => {
    render(<RecentFeaturesContainer />);
    go(onTab(ETabRoutes.Home));
    go(onTab(ETabRoutes.DeviceManagement, { mnemonic: FAKE_PHRASE }));
    expect(mockRecord.mock.calls).toEqual([[{ id: 'device' }]]);
  });

  it('ignores what changes before the navigation is ready', () => {
    mockIsReady = false;
    render(<RecentFeaturesContainer />);
    go(onTab(ETabRoutes.Home));
    go(onTab(ETabRoutes.DeviceManagement));
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('reads where the app started once the navigation is ready', () => {
    mockIsReady = false;
    render(<RecentFeaturesContainer />);
    go(onTab(ETabRoutes.Home));
    mockIsReady = true;
    act(() => mockListeners.get('ready')?.());
    expect(mockRecord).not.toHaveBeenCalled();
    // Without the start to compare with, this would be taken for it.
    go(onTab(ETabRoutes.DeviceManagement));
    expect(mockRecord.mock.calls).toEqual([[{ id: 'device' }]]);
  });

  it('never calls the background in travel mode', () => {
    mockTravelMode = true;
    render(<RecentFeaturesContainer />);
    go(onTab(ETabRoutes.Home));
    go(onTab(ETabRoutes.DeviceManagement));
    expect(mockRecord).not.toHaveBeenCalled();
  });

  it('does not listen in the extension', () => {
    Object.assign(platformEnv, { isExtension: true });
    render(<RecentFeaturesContainer />);
    expect(mockRouterChange).toBeUndefined();
  });

  it('swallows a refusal from the background', async () => {
    const onUnhandled = jest.fn();
    process.on('unhandledRejection', onUnhandled);
    mockRecord.mockRejectedValue(new Error('Unknown error'));
    render(<RecentFeaturesContainer />);
    go(onTab(ETabRoutes.Home));
    expect(() => go(onTab(ETabRoutes.DeviceManagement))).not.toThrow();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    process.off('unhandledRejection', onUnhandled);
    expect(mockRecord).toHaveBeenCalledTimes(1);
    expect(onUnhandled).not.toHaveBeenCalled();
  });

  it('leaks nothing from the params, even when reading the state fails', () => {
    render(<RecentFeaturesContainer />);
    go(onTab(ETabRoutes.Home));
    const broken = {
      index: 1,
      routes: [
        { key: 'main', name: ERootRoutes.Main },
        {
          key: 'm1',
          name: ERootRoutes.Modal,
          params: { mnemonic: FAKE_PHRASE },
          get state(): never {
            throw new OneKeyLocalError(FAKE_PHRASE);
          },
        },
      ],
    };
    expect(() => go(broken)).not.toThrow();
    // Not even without the message: an error logged whole carries it.
    [mockLog, ...consoleSpies].forEach((log) =>
      expect(log).not.toHaveBeenCalled(),
    );
    go(onTab(ETabRoutes.DeviceManagement, { mnemonic: FAKE_PHRASE }));

    expect(defaultLogger).toBeDefined();
    const seen = [mockRecord, mockLog, ...consoleSpies].map(
      (fn) => fn.mock.calls,
    );
    expect(JSON.stringify(seen)).not.toContain('banana');
    expect(mockLog).not.toHaveBeenCalled();
  });
});
