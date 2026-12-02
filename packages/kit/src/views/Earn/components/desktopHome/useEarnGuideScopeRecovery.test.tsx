/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  AccountSelectorJotaiProvider,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';

import { useEarnDesktopGuideScope } from './useEarnDesktopGuideScope.desktop';
import { useEarnGuideSelectorGuard } from './useEarnGuideSelectorGuard.desktop';

const mockResolveAccount = jest.fn();
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnAccount: (...args: unknown[]): unknown =>
        mockResolveAccount(...args) as unknown,
    },
  },
}));

it('recovers the external guide after a failed Base account lookup and retry', async () => {
  jest.useFakeTimers();
  const id = 'external--eth--injected--example';
  const address = '0x1111111111111111111111111111111111111111';
  const wallet = {
    id: 'external-wallet',
    name: 'external',
    type: 'external' as const,
    backuped: true,
    accounts: [],
    nextIds: {},
    walletNo: 0,
  };
  const dbAccount = {
    id,
    name: id,
    type: undefined,
    path: '',
    coinType: '60',
    impl: 'evm',
    pub: '',
    address,
  };
  const account = {
    ...dbAccount,
    addressDetail: {
      isValid: true,
      networkId: 'evm--8453',
      address,
      baseAddress: address,
      normalizedAddress: address,
      displayAddress: address,
      allowEmptyAddress: false,
    },
  };
  const store = createStore();
  store.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: wallet.id,
      othersWalletAccountId: id,
    },
  });
  store.set(activeAccountsAtom(), {
    0: {
      ...defaultActiveAccountInfo(),
      ready: true,
      wallet,
      dbAccount,
      account,
    },
  });
  mockResolveAccount.mockReset();
  mockResolveAccount
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ accountId: id, accountAddress: address });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AccountSelectorJotaiProvider store={store}>
      {children}
    </AccountSelectorJotaiProvider>
  );
  try {
    const { result, unmount } = renderHook(
      () => {
        const resolved = useEarnDesktopGuideScope({ accountId: id });
        const guard = useEarnGuideSelectorGuard({
          scope: resolved.scope,
          currentScope: resolved.scope,
          isScopePending: resolved.isPending,
        });
        return { resolved, guard };
      },
      { wrapper },
    );
    const pendingGuard = result.current.guard;
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockResolveAccount).toHaveBeenCalledTimes(1);
    expect(result.current.resolved.isPending).toBe(true);
    expect(pendingGuard.isCurrent()).toBe(false);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(8000);
    });
    expect(mockResolveAccount).toHaveBeenCalledTimes(2);
    expect(result.current.resolved.isPending).toBe(false);
    expect(result.current.guard.isCurrent()).toBe(true);
    expect(pendingGuard.isCurrent()).toBe(false);
    unmount();
  } finally {
    jest.useRealTimers();
  }
});
