/** @jest-environment jsdom */

import { act, renderHook } from '@testing-library/react';

import { resetStockFundedNetworksForTest } from '../utils/swapStockFundedNetworks';

import {
  useSwapStockFundedNetworks,
  useSwapStockFundingAccount,
} from './useSwapStockFundedNetworks';

const mockFetch = jest.fn<Promise<string[]>, [unknown]>();
let mockSelectedAccount:
  | {
      walletId?: string;
      indexedAccountId?: string;
      othersWalletAccountId?: string;
      deriveType?: string;
    }
  | undefined;

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceSwap: {
      getStockFundedPayNetworkIds: (params: unknown) =>
        mockFetch(params).then((fundedNetworkIds: string[]) => ({
          fundedNetworkIds,
          failedNetworkIds: [],
        })),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({ selectedAccount: mockSelectedAccount }),
}));

const networkIds = ['evm--1', 'evm--56'];
type IProps = Parameters<typeof useSwapStockFundedNetworks>[0];
const renderNetworks = (props: IProps = { networkIds }) =>
  renderHook((next: IProps) => useSwapStockFundedNetworks(next), {
    initialProps: props,
  });

beforeEach(() => {
  jest.useFakeTimers();
  resetStockFundedNetworksForTest();
  mockFetch.mockReset().mockResolvedValue(['evm--1']);
  mockSelectedAccount = {
    walletId: 'wallet',
    indexedAccountId: 'account',
    deriveType: 'default',
  };
});
afterEach(() => {
  jest.useRealTimers();
});

it('describes the selected account, stable across renders', () => {
  const { result, rerender } = renderHook(() => useSwapStockFundingAccount());
  const first = result.current;
  expect(first.indexedAccountId).toBe('account');
  expect(first.accountKey).toContain('wallet');
  rerender();
  expect(result.current).toBe(first);

  mockSelectedAccount = { walletId: 'watching', othersWalletAccountId: 'db' };
  rerender();
  expect(result.current).toMatchObject({
    indexedAccountId: undefined,
    otherWalletTypeAccountId: 'db',
  });
});

it('is unsettled until the first answer, then reports the funded networks', async () => {
  const { result } = renderNetworks();
  expect(result.current.isSettled).toBe(false);
  expect(result.current.fundedNetworkIds).toBeUndefined();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(result.current.isSettled).toBe(true);
  expect(result.current.fundedNetworkIds).toEqual(new Set(['evm--1']));
  expect(result.current.lookup.peek(networkIds)).toEqual(new Set(['evm--1']));
});

it('settles without an answer after three seconds and picks up a late one', async () => {
  let finish: (ids: string[]) => void = () => undefined;
  mockFetch.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const { result } = renderNetworks();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(2999);
  });
  expect(result.current.isSettled).toBe(false);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1);
  });
  expect(result.current.isSettled).toBe(true);
  expect(result.current.fundedNetworkIds).toBeUndefined();

  await act(async () => {
    finish(['evm--56']);
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(result.current.fundedNetworkIds).toEqual(new Set(['evm--56']));
});

it('settles after three seconds with the networks that answered', async () => {
  mockFetch.mockImplementation((params) =>
    (params as { networkIds: string[] }).networkIds[0] === 'evm--56'
      ? new Promise(() => undefined)
      : Promise.resolve(['evm--1']),
  );
  const { result } = renderNetworks();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(2999);
  });
  expect(result.current.isSettled).toBe(false);
  expect(result.current.fundedNetworkIds).toBeUndefined();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1);
  });
  expect(result.current.isSettled).toBe(true);
  expect(result.current.fundedNetworkIds).toEqual(new Set(['evm--1']));
});

it('is settled at once on a revisit within the same app run', async () => {
  const first = renderNetworks();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  first.unmount();
  const { result } = renderNetworks();
  expect(result.current.isSettled).toBe(true);
  expect(result.current.fundedNetworkIds).toEqual(new Set(['evm--1']));
  // One request per network, none on the revisit.
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

it('waits again on a revisit once the answer has aged, then falls back to it', async () => {
  const first = renderNetworks();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  first.unmount();
  jest.advanceTimersByTime(60_000);
  mockFetch.mockReturnValue(new Promise(() => undefined));
  const { result } = renderNetworks();
  expect(result.current.isSettled).toBe(false);
  expect(result.current.fundedNetworkIds).toBeUndefined();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(3000);
  });
  expect(result.current.isSettled).toBe(true);
  expect(result.current.fundedNetworkIds).toEqual(new Set(['evm--1']));
});

it('starts over for another list of networks', async () => {
  const { result, rerender } = renderNetworks();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  mockFetch.mockReturnValue(new Promise(() => undefined));
  rerender({ networkIds: [...networkIds, 'sol--101'] });
  expect(result.current.isSettled).toBe(false);
  expect(result.current.fundedNetworkIds).toBeUndefined();
});

it.each([
  ['disabled', { networkIds, enabled: false }],
  ['there is no network to ask about', { networkIds: [] }],
  ['one network leaves nothing to decide', { networkIds: ['evm--1'] }],
])('asks nothing and is settled when %s', async (_name, props) => {
  const { result } = renderNetworks(props);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(result.current.isSettled).toBe(true);
  expect(result.current.fundedNetworkIds).toBeUndefined();
  expect(mockFetch).not.toHaveBeenCalled();
});

it('is settled with nothing funded when no account is selected', async () => {
  mockSelectedAccount = undefined;
  const { result } = renderNetworks();
  expect(result.current.isSettled).toBe(true);
  expect(result.current.fundedNetworkIds).toEqual(new Set());
  expect(mockFetch).not.toHaveBeenCalled();
});
