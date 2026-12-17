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
  default: { isNative: false },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/states/jotai/contexts/accountSelector')
  >('@onekeyhq/kit/src/states/jotai/contexts/accountSelector'),
  useAccountSelectorContextData: () => ({ store: mockStore }),
}));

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
const setup = ({
  withoutBetter = false,
  from,
}: {
  withoutBetter?: boolean;
  from?: IEarnDesktopHoldOffer;
} = {}) => {
  const better = withoutBetter ? undefined : offer;
  const onContinue = jest.fn();
  const onUnavailable = jest.fn();
  const onAbortGrow = jest.fn();
  const render = renderHook(() =>
    useWithdrawContinuation({
      better,
      from,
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
  platformEnv.isNative = false;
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
  const { result, onContinue } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => select('b'));
  act(() => jest.runAllTimers());
  expect(result.current.withdrawn).toBeUndefined();
  act(() => result.current.handleDepositBetter());
  act(() => jest.runAllTimers());
  expect(onContinue).not.toHaveBeenCalled();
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

it('shows the withdraw done view without a better offer off native', () => {
  const { result, onUnavailable } = setup({ withoutBetter: true });
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => jest.runAllTimers());
  expect(onUnavailable).not.toHaveBeenCalled();
  expect(result.current.withdrawn).toEqual(
    expect.objectContaining({ amount: '10', offer: undefined }),
  );
});

// Native used to close here; every withdrawal now ends on the done view on
// every platform (GLOBAL-06, WD-01, P268)
it('shows the withdraw done view without a better offer on native', () => {
  platformEnv.isNative = true;
  const { result, onUnavailable } = setup({ withoutBetter: true });
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => jest.runAllTimers());
  expect(onUnavailable).not.toHaveBeenCalled();
  expect(result.current.withdrawn).toEqual(
    expect.objectContaining({ amount: '10', offer: undefined }),
  );
});

// A queued withdrawal ends on the done view too, its tokens still in the
// queue: no better rate to deposit them at (P269)
it('shows a queued withdrawal on the done view without the better offer on native', () => {
  platformEnv.isNative = true;
  const { result, onUnavailable } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10', isQueued: true }));
  act(() => jest.runAllTimers());
  expect(onUnavailable).not.toHaveBeenCalled();
  expect(result.current.withdrawn).toEqual(
    expect.objectContaining({ amount: '10', isQueued: true, offer: undefined }),
  );
});

it("keeps a queued withdrawal's claim day for the done view (G1.9)", () => {
  const { result } = setup();
  act(() =>
    result.current.handleWithdrawn({
      amount: '10',
      isQueued: true,
      claimableAt: 1_800_000_000_000,
    }),
  );
  act(() => jest.runAllTimers());
  expect(result.current.withdrawn).toEqual(
    expect.objectContaining({ isQueued: true, claimableAt: 1_800_000_000_000 }),
  );
});

it('closes when the withdrawal reports no amount', () => {
  const { result, onUnavailable } = setup();
  act(() => result.current.handleWithdrawn({ amount: '0' }));
  act(() => jest.runAllTimers());
  expect(onUnavailable).toHaveBeenCalledTimes(1);
  expect(result.current.withdrawn).toBeUndefined();
});

// WD-08: an instant way's fee leaves 0.995 of 1 U; the receipt and the
// better rate's Deposit both start from what reached the wallet
it('shows and continues with the amount the wallet receives', () => {
  const { result, onContinue } = setup();
  act(() =>
    result.current.handleWithdrawn({
      amount: '1',
      receivedAmount: '0.995',
      providerLogoURI: 'https://example.test/bitway.png',
    }),
  );
  act(() => jest.runAllTimers());
  expect(result.current.withdrawn).toEqual(
    expect.objectContaining({
      amount: '0.995',
      providerLogoURI: 'https://example.test/bitway.png',
    }),
  );
  act(() => result.current.handleDepositBetter());
  act(() => jest.runAllTimers());
  expect(onContinue).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '0.995', offer }),
  );
});

it('keeps the withdrawn amount when the received amount is unknown', () => {
  const { result } = setup();
  act(() =>
    result.current.handleWithdrawn({ amount: '1', receivedAmount: '0' }),
  );
  act(() => jest.runAllTimers());
  expect(result.current.withdrawn).toEqual(
    expect.objectContaining({ amount: '1' }),
  );
});

it('continues to a better offer on native', () => {
  platformEnv.isNative = true;
  const { result, onContinue, onUnavailable } = setup();
  act(() => result.current.handleWithdrawn({ amount: '10' }));
  act(() => jest.runAllTimers());
  act(() => result.current.handleDepositBetter());
  act(() => jest.runAllTimers());
  expect(onUnavailable).not.toHaveBeenCalled();
  expect(onContinue).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '10', offer }),
  );
});

// WD-15: the position's own offer names the receipt (Lido, Pendle) where no
// better rate was picked against it
it('names the receipt by the position offer without a better rate', () => {
  const positionOffer = { key: 'lido' } as IEarnDesktopHoldOffer;
  const { result } = setup({ withoutBetter: true, from: positionOffer });
  act(() => result.current.handleWithdrawn({ amount: '1' }));
  act(() => jest.runAllTimers());
  expect(result.current.withdrawn).toEqual(
    expect.objectContaining({ fromOffer: positionOffer, offer: undefined }),
  );
});
