/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';

import { useEarnDesktopGuideScope } from './useEarnDesktopGuideScope';

const ACCOUNT = 'external--eth--injected--example';
const A = '0x1111111111111111111111111111111111111111';
const B = '0x2222222222222222222222222222222222222222';
const mockGetEarnAccount = jest.fn();
const evmAccount = (address: string, chain: string) => ({
  id: ACCOUNT,
  name: ACCOUNT,
  type: undefined,
  path: '',
  coinType: '60',
  impl: 'evm',
  pub: '',
  address,
  createAtNetwork: chain,
  connectedAddresses: { [chain]: address, evm: address },
});
let mockActive: {
  ready: boolean;
  account: { id: string; address: string };
  dbAccount?: ReturnType<typeof evmAccount>;
} = { ready: true, account: { id: ACCOUNT, address: A } };
let mockSelected = {
  indexedAccountId: undefined as string | undefined,
  othersWalletAccountId: ACCOUNT,
};

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceStaking: {
      getEarnAccount: (...args: unknown[]): unknown =>
        mockGetEarnAccount(...args) as unknown,
    },
  },
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({ activeAccount: mockActive }),
  useSelectedAccount: () => ({ selectedAccount: mockSelected }),
}));

beforeEach(() => {
  mockGetEarnAccount.mockReset();
  mockActive = { ready: true, account: { id: ACCOUNT, address: A } };
  mockSelected = {
    indexedAccountId: undefined,
    othersWalletAccountId: ACCOUNT,
  };
});

test('never queries Base for an indexed account', () => {
  mockSelected = { indexedAccountId: 'index', othersWalletAccountId: '' };
  const { result } = renderHook(() =>
    useEarnDesktopGuideScope({
      accountId: 'hd--account',
      indexedAccountId: 'index',
    }),
  );
  expect(result.current).toEqual({ scope: 'index', isPending: false });
  expect(mockGetEarnAccount).not.toHaveBeenCalled();
});

test('waits for a fresh Base account and rejects stale A after A to B to A', async () => {
  let finishFirst: (v: unknown) => void = () => {};
  let finishThird: (v: unknown) => void = () => {};
  mockGetEarnAccount
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    )
    .mockResolvedValueOnce({ accountId: ACCOUNT, accountAddress: B })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishThird = resolve;
        }),
    );
  const { result, rerender } = renderHook(() =>
    useEarnDesktopGuideScope({ accountId: ACCOUNT }),
  );
  expect(result.current.isPending).toBe(true);
  mockActive = { ...mockActive, account: { id: ACCOUNT, address: B } };
  rerender();
  await waitFor(() => expect(result.current.isPending).toBe(false));
  expect(result.current.scope).toContain(B);
  mockActive = { ...mockActive, account: { id: ACCOUNT, address: A } };
  rerender();
  expect(result.current.isPending).toBe(true);
  await act(async () => finishFirst({ accountId: ACCOUNT, accountAddress: A }));
  expect(result.current.isPending).toBe(true);
  await act(async () => finishThird({ accountId: ACCOUNT, accountAddress: A }));
  expect(result.current.isPending).toBe(false);
  expect(result.current.scope).toContain(A);
});

test('looks the Base address up again when the wallet holds other addresses under the same ID', async () => {
  let finishNext: (v: unknown) => void = () => {};
  mockActive = { ...mockActive, dbAccount: evmAccount(A, 'evm--1') };
  mockGetEarnAccount
    .mockResolvedValueOnce({ accountId: ACCOUNT, accountAddress: A })
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishNext = resolve;
        }),
    );
  const { result, rerender } = renderHook(() =>
    useEarnDesktopGuideScope({ accountId: ACCOUNT }),
  );
  await waitFor(() => expect(result.current.isPending).toBe(false));
  mockActive = { ...mockActive, dbAccount: evmAccount(B, 'evm--1') };
  rerender();
  expect(result.current.isPending).toBe(true);
  await act(async () => finishNext({ accountId: ACCOUNT, accountAddress: B }));
  expect(result.current.isPending).toBe(false);
  expect(result.current.scope).toContain(B);
});

test('keeps the scope through a chain switch, asking nothing again', async () => {
  mockActive = { ...mockActive, dbAccount: evmAccount(A, 'evm--1') };
  mockGetEarnAccount.mockResolvedValue({
    accountId: ACCOUNT,
    accountAddress: A,
  });
  const { result, rerender } = renderHook(() =>
    useEarnDesktopGuideScope({ accountId: ACCOUNT }),
  );
  await waitFor(() => expect(result.current.isPending).toBe(false));
  const { scope } = result.current;
  mockActive = { ...mockActive, dbAccount: evmAccount(A, 'evm--8453') };
  rerender();
  act(() => {
    void appEventBus.emit(EAppEventBusNames.AccountUpdate, undefined);
  });
  expect(result.current).toEqual({ scope, isPending: false });
  expect(mockGetEarnAccount).toHaveBeenCalledTimes(1);
});

test('asks a wallet with no Base address once, not every 8 seconds', async () => {
  jest.useFakeTimers();
  const solana = 'external--sol--injected--phantom';
  mockActive = { ready: true, account: { id: solana, address: 'So1ana' } };
  mockSelected = { indexedAccountId: undefined, othersWalletAccountId: solana };
  mockGetEarnAccount.mockResolvedValue(null);
  try {
    const { result } = renderHook(() =>
      useEarnDesktopGuideScope({ accountId: solana }),
    );
    await act(async () => {
      await jest.advanceTimersByTimeAsync(40_000);
    });
    expect(mockGetEarnAccount).toHaveBeenCalledTimes(1);
    expect(result.current.isPending).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});

test('does not apply results until active and selected accounts match', () => {
  mockSelected = {
    indexedAccountId: undefined,
    othersWalletAccountId: 'external--eth--injected--other',
  };
  const { result } = renderHook(() =>
    useEarnDesktopGuideScope({ accountId: ACCOUNT }),
  );
  expect(result.current.isPending).toBe(true);
  expect(mockGetEarnAccount).not.toHaveBeenCalled();
});
