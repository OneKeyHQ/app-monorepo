/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { createStore } from 'jotai';

import {
  activeAccountEpochAtom,
  activeAccountsAtom,
  defaultActiveAccountInfo,
  defaultSelectedAccount,
  selectedAccountsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/accountSelector';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { useWithdrawContinuation } from './useWithdrawContinuation';

import type { IEarnDesktopHoldOffer } from '../../../Earn/components/desktopHome/earnDesktopHome.utils';

const mockStore = createStore();
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: { isDesktop: true },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({ store: mockStore }),
}));
jest.mock('../../../Earn/hooks/useEarnSelectorRevision', () =>
  jest.requireActual<
    typeof import('../../../Earn/hooks/useEarnSelectorRevision.desktop')
  >('../../../Earn/hooks/useEarnSelectorRevision.desktop'),
);

const offer = { key: 'better' } as IEarnDesktopHoldOffer;
const select = (id: string) => {
  mockStore.set(selectedAccountsAtom(), {
    0: {
      ...defaultSelectedAccount(),
      walletId: `wallet-${id}`,
      indexedAccountId: `indexed-${id}`,
    },
  });
};
const setup = () => {
  const onContinue = jest.fn();
  const onUnavailable = jest.fn();
  const onAbortGrow = jest.fn();
  const render = renderHook(() =>
    useWithdrawContinuation({
      better: offer,
      leaveFormThen: (action) => {
        setTimeout(action, 150);
      },
      growIntoRouter: (action) => {
        setTimeout(action, 150);
      },
      onContinue,
      onUnavailable,
      onAbortGrow,
    }),
  );
  return { ...render, onContinue, onUnavailable, onAbortGrow };
};
beforeEach(() => {
  jest.useFakeTimers();
  platformEnv.isDesktop = true;
  select('a');
  mockStore.set(activeAccountsAtom(), {
    0: { ...defaultActiveAccountInfo(), ready: true },
  });
  mockStore.set(activeAccountEpochAtom(), { 0: 1 });
});
afterEach(() => jest.useRealTimers());

it('continues with the withdrawn amount when the account is unchanged', () => {
  const { result, onContinue } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => jest.advanceTimersByTime(150));
  expect(result.current.depositDisabled).toBe(false);
  act(() => result.current.handleDepositBetter());
  act(() => jest.advanceTimersByTime(150));
  expect(onContinue).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '10', offer }),
  );
});

it('drops an old success after an account round trip before React commits', () => {
  const { result } = setup();
  const success = result.current.handleWithdrawn;
  act(() => {
    select('b');
    select('a');
    success({ amount: '10' });
    jest.runAllTimers();
  });
  expect(result.current.withdrawn).toBeUndefined();
});

it('rejects a switch during the receipt animation', () => {
  const { result } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => select('b'));
  act(() => jest.runAllTimers());
  expect(result.current.withdrawn).toBeUndefined();
});

it('disables an existing receipt after a switch away and back', () => {
  const { result, onContinue } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => jest.runAllTimers());
  act(() => {
    select('b');
    select('a');
  });
  expect(result.current.depositDisabled).toBe(true);
  act(() => result.current.handleDepositBetter());
  act(() => jest.runAllTimers());
  expect(onContinue).not.toHaveBeenCalled();
});

it('cancels the continuation if the account changes during the grow animation', () => {
  const { result, onContinue, onAbortGrow } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => jest.runAllTimers());
  act(() => result.current.handleDepositBetter());
  act(() => select('b'));
  act(() => jest.runAllTimers());
  expect(onContinue).not.toHaveBeenCalled();
  expect(onAbortGrow).toHaveBeenCalledTimes(1);
});

it('does not treat an epoch-only refresh as an account change', () => {
  const { result, onContinue } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => mockStore.set(activeAccountEpochAtom(), { 0: 2 }));
  act(() => jest.runAllTimers());
  act(() => result.current.handleDepositBetter());
  act(() => jest.runAllTimers());
  expect(onContinue).toHaveBeenCalledTimes(1);
});

it('does not continue if the owner unmounts during the grow animation', () => {
  const first = setup();
  act(() => first.result.current.handleWithdrawn({ amount: '10' }));
  act(() => jest.runAllTimers());
  act(() => first.result.current.handleDepositBetter());
  first.unmount();
  act(() => jest.runAllTimers());
  expect(first.onContinue).not.toHaveBeenCalled();
});

it('preserves the non-desktop continuation path', () => {
  platformEnv.isDesktop = false;
  const second = setup();
  act(() => second.result.current.handleWithdrawn({ amount: '10' }));
  act(() => select('b'));
  act(() => jest.runAllTimers());
  act(() => second.result.current.handleDepositBetter());
  act(() => jest.runAllTimers());
  expect(second.onContinue).toHaveBeenCalledTimes(1);
});
