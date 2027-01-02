/** @jest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';

import { resetOnboardingModal } from '@onekeyhq/components';
import { EOAuthSocialLoginProvider } from '@onekeyhq/shared/src/consts/authConsts';
import { isKeylessWebLoginCurrent } from '@onekeyhq/shared/src/keylessWallet/keylessWebUtils';
import platformEnv from '@onekeyhq/shared/src/platformEnv';
import { assert } from '@onekeyhq/shared/src/utils/assertUtils';
import type { IExternalConnectionInfo } from '@onekeyhq/shared/types/externalWallet.types';

import keylessWebPendingLoginCache from './keylessWebPendingLoginCache';
import { useConnectExternalWallet } from './useConnectExternalWallet';
import { useKeylessWebAutoConnectHashCleanup } from './useKeylessWebFlow';

import type backgroundApiProxy from '../../background/instance/backgroundApiProxy';

const mockConnect = jest.fn<Promise<unknown>, [unknown]>();
const mockSelectAccount = jest.fn();
const mockAddExternalAccount = jest.fn<
  ReturnType<typeof backgroundApiProxy.serviceAccount.addExternalAccount>,
  Parameters<typeof backgroundApiProxy.serviceAccount.addExternalAccount>
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Connect wallet' }),
}));
jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({}));
jest.mock('@onekeyhq/shared/src/keylessWallet/keylessWebBridge', () => ({}));
jest.mock('../useRouteIsFocused', () => ({ useRouteIsFocused: () => true }));
jest.mock('./useOneKeyWalletDetection', () => ({}));

jest.mock('@onekeyhq/components', () => ({
  Toast: { error: jest.fn() },
  resetOnboardingModal: jest.fn(),
}));

jest.mock('@onekeyhq/kit/src/hooks/useUserWalletProfile', () => ({
  useUserWalletProfile: () => ({ isSoftwareWalletOnlyUser: true }),
}));

jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useOnboardingConnectWalletLoadingAtom: () => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    return useState(false);
  },
}));

jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    account: {
      wallet: {
        onboard: jest.fn(),
        addWalletStarted: jest.fn(),
        walletAdded: jest.fn(),
      },
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: { getAccountCompatibleNetwork: jest.fn() },
}));

jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceDappSide: {
      connectExternalWallet: (arg: unknown) => mockConnect(arg),
    },
    serviceSetting: {
      acceptTermsConsent: jest.fn(async () => undefined),
    },
    serviceAccount: {
      addExternalAccount: (
        ...args: Parameters<
          typeof backgroundApiProxy.serviceAccount.addExternalAccount
        >
      ) => mockAddExternalAccount(...args),
    },
  },
}));

jest.mock('../../states/jotai/contexts/accountSelector/actionsLazy', () => ({
  useAccountSelectorLazyAction: () => mockSelectAccount,
}));

jest.mock('../../states/jotai/contexts/accountSelector/atoms', () => ({
  useSelectedAccount: () => ({ selectedAccount: { networkId: 'evm--1' } }),
}));

function deferred<T = never>() {
  let resolve = (_value: T) => {};
  let reject = (_error: Error) => {};
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

it.each([
  ['active', true],
  ['cancelled before reply', true],
  ['cancelled during selection', true],
  ['active', false],
  ['cancelled before reply', false],
  ['cancelled during selection', false],
] as const)(
  'checks the pending Keyless login at commit when %s (provider supplied: %s)',
  async (state, withProvider) => {
    jest.clearAllMocks();
    const response = deferred<unknown>();
    mockConnect.mockReturnValueOnce(response.promise);
    mockAddExternalAccount.mockResolvedValue({
      accounts: [{ id: 'external-account' }],
    } as Awaited<
      ReturnType<typeof backgroundApiProxy.serviceAccount.addExternalAccount>
    >);
    if (state === 'cancelled during selection') {
      mockSelectAccount.mockImplementationOnce(
        async (_name: string, payload: { shouldCommit: () => boolean }) => {
          keylessWebPendingLoginCache.clearKeylessPendingLogin();
          expect(payload.shouldCommit()).toBe(false);
        },
      );
    }
    const { result } = renderHook(() => useConnectExternalWallet());
    await act(async () => {
      const connection = result.current.connectToWalletForKeylessSilently(
        { walletConnect: { isNewConnection: true } } as IExternalConnectionInfo,
        withProvider
          ? { provider: EOAuthSocialLoginProvider.Google, nonce: 'login' }
          : undefined,
      );
      expect(keylessWebPendingLoginCache.readKeylessPendingLogin()?.nonce).toBe(
        withProvider ? 'login' : undefined,
      );
      if (state === 'cancelled before reply') {
        keylessWebPendingLoginCache.clearKeylessPendingLogin();
      }
      response.resolve({ accountInfo: { addresses: { 'evm--1': '0x1234' } } });
      await expect(connection).resolves.toBe(state === 'active');
    });
    const started = state === 'cancelled before reply' ? 0 : 1;
    expect(mockAddExternalAccount).toHaveBeenCalledTimes(started);
    if (started) {
      const { webKeylessLoginId } = mockAddExternalAccount.mock.calls[0][0];
      assert(typeof webKeylessLoginId === 'number');
      expect(isKeylessWebLoginCurrent(webKeylessLoginId)).toBe(false);
    }
    expect(mockSelectAccount).toHaveBeenCalledTimes(started);
    expect(resetOnboardingModal).toHaveBeenCalledTimes(
      state === 'active' ? 1 : 0,
    );
    expect(
      keylessWebPendingLoginCache.readKeylessPendingLogin(),
    ).toBeUndefined();
    mockAddExternalAccount.mockReset();
  },
);

it.each([
  ['providerless Keyless', false],
  ['ordinary external', true],
] as const)(
  'applies sunset only to Keyless while waiting for a %s connection',
  async (_, allowed) => {
    jest.clearAllMocks();
    const previousMode = platformEnv.isWebDappMode;
    platformEnv.isWebDappMode = true;
    const response = deferred<unknown>();
    mockConnect.mockReturnValueOnce(response.promise);
    mockAddExternalAccount.mockResolvedValue({
      accounts: [{ id: 'external-account' }],
    } as Awaited<
      ReturnType<typeof backgroundApiProxy.serviceAccount.addExternalAccount>
    >);
    try {
      const { result, rerender } = renderHook(
        (isSunset: boolean) => {
          useKeylessWebAutoConnectHashCleanup(isSunset);
          return useConnectExternalWallet();
        },
        { initialProps: false },
      );
      const info = {
        walletConnect: { isNewConnection: true },
      } as IExternalConnectionInfo;
      let connection: Promise<boolean> | undefined;
      act(() => {
        connection = allowed
          ? result.current.connectToWallet(info)
          : result.current.connectToWalletForKeylessSilently(info, {
              nonce: 'no-provider',
            });
      });
      rerender(true);
      rerender(false);
      await act(async () => {
        response.resolve({
          accountInfo: { addresses: { 'evm--1': '0x1234' } },
        });
        await expect(connection).resolves.toBe(allowed);
      });
      expect(mockAddExternalAccount).toHaveBeenCalledTimes(allowed ? 1 : 0);
      if (allowed) {
        expect(mockAddExternalAccount.mock.calls[0][0]).not.toHaveProperty(
          'webKeylessLoginId',
        );
      }
      expect(mockSelectAccount).toHaveBeenCalledTimes(allowed ? 1 : 0);
      expect(resetOnboardingModal).toHaveBeenCalledTimes(allowed ? 1 : 0);
    } finally {
      mockAddExternalAccount.mockReset();
      platformEnv.isWebDappMode = previousMode;
    }
  },
);

it('cancels a providerless login inside the background save even after reactivation', async () => {
  jest.clearAllMocks();
  const previousMode = platformEnv.isWebDappMode;
  platformEnv.isWebDappMode = true;
  const saving = deferred<undefined>();
  mockConnect.mockResolvedValueOnce({
    accountInfo: { addresses: { 'evm--1': '0x1234' } },
  });
  mockAddExternalAccount.mockReturnValueOnce(saving.promise);
  try {
    const { result, rerender } = renderHook(
      (isSunset: boolean) => {
        useKeylessWebAutoConnectHashCleanup(isSunset);
        return useConnectExternalWallet();
      },
      { initialProps: false },
    );
    let connection: Promise<boolean> | undefined;
    act(() => {
      connection = result.current.connectToWalletForKeylessSilently({
        evmInjected: { global: 'ethereum', name: 'OneKey' },
      });
    });
    await waitFor(() =>
      expect(mockAddExternalAccount).toHaveBeenCalledTimes(1),
    );
    const { webKeylessLoginId } = mockAddExternalAccount.mock.calls[0][0];
    assert(typeof webKeylessLoginId === 'number');
    expect(isKeylessWebLoginCurrent(webKeylessLoginId)).toBe(true);
    rerender(true);
    rerender(false);
    expect(isKeylessWebLoginCurrent(webKeylessLoginId)).toBe(false);
    await act(async () => {
      saving.resolve(undefined);
      await expect(connection).resolves.toBe(false);
    });
    expect(mockSelectAccount).not.toHaveBeenCalled();
    expect(resetOnboardingModal).not.toHaveBeenCalled();
  } finally {
    platformEnv.isWebDappMode = previousMode;
  }
});

it('handles a background veto even before the UI observes sunset', async () => {
  jest.clearAllMocks();
  mockConnect.mockResolvedValueOnce({
    accountInfo: { addresses: { 'evm--1': '0x1234' } },
  });
  mockAddExternalAccount.mockResolvedValueOnce(undefined);
  const { result } = renderHook(() => useConnectExternalWallet());
  await act(async () => {
    await expect(
      result.current.connectToWalletForKeylessSilently({
        evmInjected: { global: 'ethereum', name: 'OneKey' },
      }),
    ).resolves.toBe(false);
  });
  expect(mockSelectAccount).not.toHaveBeenCalled();
  expect(resetOnboardingModal).not.toHaveBeenCalled();
});

it('does not commit an older successful connection after a retry starts', async () => {
  jest.clearAllMocks();
  const first = deferred<unknown>();
  mockConnect
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(new Promise(() => undefined));
  const info = {
    walletConnect: { isNewConnection: true },
  } as IExternalConnectionInfo;
  const { result, unmount } = renderHook(() => useConnectExternalWallet());
  let oldResult: Promise<unknown> | undefined;
  act(() => {
    oldResult = result.current.connectToWallet(info);
  });
  act(() => {
    void result.current.connectToWallet(info);
  });
  await act(async () => {
    first.resolve({ accountInfo: { addresses: { 'evm--1': '0x1234' } } });
    await expect(oldResult).resolves.toBe(false);
  });
  expect(mockAddExternalAccount).not.toHaveBeenCalled();
  expect(mockSelectAccount).not.toHaveBeenCalled();
  expect(resetOnboardingModal).not.toHaveBeenCalled();
  expect(result.current.loading).toBe(true);
  unmount();
});

it('does not select an older account if a retry starts while it is being saved', async () => {
  jest.clearAllMocks();
  type ISavedAccount = Awaited<
    ReturnType<typeof backgroundApiProxy.serviceAccount.addExternalAccount>
  >;
  const saving = deferred<ISavedAccount>();
  mockAddExternalAccount.mockReturnValueOnce(saving.promise);
  mockConnect
    .mockResolvedValueOnce({
      accountInfo: { addresses: { 'evm--1': '0x1234' } },
    })
    .mockReturnValueOnce(new Promise(() => undefined));
  const info = {
    walletConnect: { isNewConnection: true },
  } as IExternalConnectionInfo;
  const { result, unmount } = renderHook(() => useConnectExternalWallet());
  let oldResult: Promise<unknown> | undefined;
  act(() => {
    oldResult = result.current.connectToWallet(info);
  });
  await waitFor(() => expect(mockAddExternalAccount).toHaveBeenCalledTimes(1));
  act(() => {
    void result.current.connectToWallet(info);
  });
  await act(async () => {
    saving.resolve({ accounts: [{ id: 'old-account' }] } as ISavedAccount);
    await expect(oldResult).resolves.toBe(false);
  });
  expect(mockSelectAccount).not.toHaveBeenCalled();
  expect(resetOnboardingModal).not.toHaveBeenCalled();
  expect(result.current.loading).toBe(true);
  unmount();
});

it('keeps retry loading when an older connection settles', async () => {
  jest.useFakeTimers();
  const first = deferred();
  const second = deferred();
  mockConnect
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(second.promise);
  const info = {
    walletConnect: { isNewConnection: true },
  } as IExternalConnectionInfo;
  const { result, unmount } = renderHook(() => useConnectExternalWallet());
  let oldResult: Promise<unknown> | undefined;
  let retryResult: Promise<unknown> | undefined;
  act(() => {
    oldResult = result.current
      .connectToWallet(info)
      .catch((error: unknown) => error);
  });
  act(() => {
    retryResult = result.current
      .connectToWallet(info)
      .catch((error: unknown) => error);
  });
  await act(async () => {
    first.reject(new Error('Old connection failed'));
    await oldResult;
    jest.advanceTimersByTime(1000);
  });
  expect(result.current.loading).toBe(true);
  expect(result.current.localLoading).toBe(true);
  await act(async () => {
    second.reject(new Error('Current connection failed'));
    await retryResult;
    jest.advanceTimersByTime(1000);
  });
  expect(result.current.loading).toBe(false);
  unmount();
  jest.useRealTimers();
});

it('prevents a queued older selection from committing after a retry starts', async () => {
  jest.clearAllMocks();
  const queued = deferred<void>();
  const committed = jest.fn();
  mockSelectAccount.mockImplementationOnce(
    async (_name: string, payload: { shouldCommit?: () => boolean }) => {
      await queued.promise;
      if (!payload.shouldCommit || payload.shouldCommit()) committed();
    },
  );
  mockAddExternalAccount.mockResolvedValueOnce({
    accounts: [{ id: 'old-account' }],
  } as Awaited<
    ReturnType<typeof backgroundApiProxy.serviceAccount.addExternalAccount>
  >);
  mockConnect
    .mockResolvedValueOnce({
      accountInfo: { addresses: { 'evm--1': '0x1234' } },
    })
    .mockReturnValueOnce(new Promise(() => undefined));
  const info = {
    walletConnect: { isNewConnection: true },
  } as IExternalConnectionInfo;
  const { result, unmount } = renderHook(() => useConnectExternalWallet());
  let oldResult: Promise<unknown> | undefined;
  act(() => {
    oldResult = result.current.connectToWallet(info);
  });
  await waitFor(() => expect(mockSelectAccount).toHaveBeenCalledTimes(1));
  act(() => {
    void result.current.connectToWallet(info);
  });
  await act(async () => {
    queued.resolve();
    await expect(oldResult).resolves.toBe(false);
  });
  expect(committed).not.toHaveBeenCalled();
  expect(resetOnboardingModal).not.toHaveBeenCalled();
  unmount();
});
