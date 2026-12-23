/** @jest-environment jsdom */

import { createElement } from 'react';

import LastActivityTracker from '.';

import { act, render } from '@testing-library/react';

const mockReport = jest.fn<Promise<void>, [string?, string?]>();
const mockRetry = jest.fn<Promise<void>, [string, string]>();
let mockOnActive: (() => void) | undefined;

jest.mock('./installAttribution', () => ({
  prefetchInstallInviteCode: () => Promise.resolve(),
  reportInstallAttribution: (endpoint?: string, id?: string) =>
    mockReport(endpoint, id),
  retryAppleAdsInstallAttribution: (endpoint: string, id: string) =>
    mockRetry(endpoint, id),
}));

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSetting: {
      getInstanceId: () => Promise.resolve('inst-1'),
      refreshLastActivity: () => Promise.resolve(),
    },
    serviceDevSetting: { getDevSetting: () => Promise.resolve({}) },
    serviceApp: {
      getEndpointInfo: () =>
        Promise.resolve({ endpoint: 'https://utility.onekey.so' }),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useHandleAppStateActive', () => ({
  useHandleAppStateActive: (callback?: () => void) => {
    mockOnActive = callback;
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useInterval', () => ({
  useInterval: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms/passwordLock', () => ({
  usePasswordAtom: () => [{}],
  usePasswordPersistAtom: () => [{}],
  useSystemIdleLockSupport: () => [false],
}));
jest.mock('@onekeyhq/shared/src/analytics', () => ({
  analytics: { init: jest.fn() },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    app: { page: { appStart: jest.fn(), jsVersion: jest.fn() } },
  },
}));
jest.mock('@onekeyhq/shared/src/modules/LaunchOptionsManager', () => ({
  __esModule: true,
  default: {
    getJSReadyTime: () => Promise.resolve(0),
    getUIVisibleTime: () => Promise.resolve(0),
  },
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/posthog', () => ({
  initPosthog: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/modules3rdParty/sentry', () => ({
  setUser: jest.fn(),
}));
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isNativeIOSStore: true },
}));

it('omits attribution exception messages at startup and on foreground retry', async () => {
  jest.useFakeTimers();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const token = 'synthetic-attribution-token';
  mockReport.mockRejectedValueOnce(new Error(`Startup failed: ${token}`));
  mockRetry.mockRejectedValueOnce(new Error(`Retry failed: ${token}`));

  try {
    render(createElement(LastActivityTracker));
    await act(async () => {
      await jest.runOnlyPendingTimersAsync();
    });

    expect(mockReport).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);

    await act(async () => {
      mockOnActive?.();
    });
    expect(mockRetry).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls).toEqual([
      ['[InstallAttribution] Attribution report failed'],
      ['[InstallAttribution] Attribution report failed'],
    ]);
  } finally {
    warn.mockRestore();
    jest.useRealTimers();
  }
});
