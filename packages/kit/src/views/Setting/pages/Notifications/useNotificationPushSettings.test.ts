/** @jest-environment jsdom */

import * as React from 'react';

import { act, renderHook } from '@testing-library/react';

import type {
  INotificationPushSettings,
  INotificationPushSettingsPatch,
} from '@onekeyhq/shared/types/notification';

const mockFetch = jest.fn<Promise<INotificationPushSettings>, []>();
const mockUpdate = jest.fn<
  Promise<INotificationPushSettings>,
  [INotificationPushSettingsPatch]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNotification: {
      fetchServerNotificationSettings: () => mockFetch(),
      updateServerNotificationSettings: (
        patch: INotificationPushSettingsPatch,
      ) => mockUpdate(patch),
    },
  },
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  usePrimePersistAtom: () => [{ isLoggedIn: false, isLoggedInOnServer: false }],
}));

const categoryServer: INotificationPushSettings = {
  maxAccount: 20,
  pushEnabled: true,
  accountActivityPushEnabled: true,
  perpsEnabled: true,
  referralEnabled: true,
  serviceNotificationEnabled: true,
  priceAlertsEnabled: true,
  announcementEnabled: true,
  marketUpdatesEnabled: true,
  campaignsEnabled: true,
  dailyUpdateEnabled: true,
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type IHookModule = typeof import('./useNotificationPushSettings');

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

// The store is module state that outlives the page, so each test loads a
// fresh copy of it, sharing the renderer's React.
function loadModule() {
  let hookModule!: IHookModule;
  jest.isolateModules(() => {
    jest.doMock('react', () => React);
    hookModule = jest.requireActual<IHookModule>(
      './useNotificationPushSettings',
    );
  });
  return hookModule;
}

function renderStore(hookModule: IHookModule) {
  return renderHook(() => hookModule.useNotificationPushSettings());
}

function loadHook() {
  return renderStore(loadModule());
}

describe('useNotificationPushSettings', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends only the changed switches', async () => {
    mockFetch.mockResolvedValue(categoryServer);
    mockUpdate.mockResolvedValue({
      ...categoryServer,
      campaignsEnabled: false,
    });
    const { result } = loadHook();
    await flush();

    act(() => {
      result.current.updateSettings({ campaignsEnabled: false });
      result.current.updateSettings({ referralEnabled: false });
    });
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    await flush();

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith({
      campaignsEnabled: false,
      referralEnabled: false,
    });
  });

  it('keeps a saved edit when a later save fails', async () => {
    mockFetch.mockResolvedValue(categoryServer);
    const firstSave = deferred<INotificationPushSettings>();
    mockUpdate
      .mockReturnValueOnce(firstSave.promise)
      .mockRejectedValueOnce(new Error('network'));
    const { result } = loadHook();
    await flush();

    act(() => {
      result.current.updateSettings({ campaignsEnabled: false });
    });
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    // A second edit arrives while the first save is in flight.
    act(() => {
      result.current.updateSettings({ referralEnabled: false });
    });
    await act(async () => {
      firstSave.resolve({ ...categoryServer, campaignsEnabled: false });
    });
    await flush();

    expect(mockUpdate).toHaveBeenNthCalledWith(2, { referralEnabled: false });
    expect(result.current.settings?.campaignsEnabled).toBe(false);
    expect(result.current.settings?.referralEnabled).toBe(true);
  });

  it('ignores a reload that resolves after a newer one', async () => {
    const firstLoad = deferred<INotificationPushSettings>();
    mockFetch
      .mockReturnValueOnce(firstLoad.promise)
      .mockResolvedValueOnce({ ...categoryServer, campaignsEnabled: false });
    const hookModule = loadModule();
    // Reopening the page reloads while the first query is still pending.
    renderStore(hookModule).unmount();
    const { result } = renderStore(hookModule);
    await flush();
    await act(async () => {
      firstLoad.resolve(categoryServer);
    });
    await flush();

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(result.current.settings?.campaignsEnabled).toBe(false);
  });
});
