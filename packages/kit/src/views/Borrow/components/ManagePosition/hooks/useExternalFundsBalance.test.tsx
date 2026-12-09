/** @jest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';

import { useExternalFundsBalance } from './useExternalFundsBalance';

import type { IUseExternalFundsBalanceParams } from './useExternalFundsBalance';

const mockAddress = jest.fn<Promise<string>, unknown[]>();
const mockPage = jest.fn<Promise<ReturnType<typeof page>>, unknown[]>();
let mockRevision = '1';
let mockValid = true;
const mockIsCurrent = () => mockValid;
const mockVerify = jest.fn(async () => mockValid);

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountAddressForApi: (...args: unknown[]) => mockAddress(...args),
    },
    serviceStaking: {
      getBorrowManagePage: (...args: unknown[]) => mockPage(...args),
    },
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner',
  () => ({
    useVerifiedExternalWalletOwner: () => ({
      ownerToken: 'owner',
      validationRevision: mockRevision,
      isReady: mockValid,
      isCurrent: mockIsCurrent,
      verifyCurrent: mockVerify,
    }),
  }),
);

const token = {
  address: '0xabc',
  networkId: 'evm--1',
  decimals: 6,
  isNative: false,
  symbol: 'USDC',
} as NonNullable<IUseExternalFundsBalanceParams['token']>;
const params: IUseExternalFundsBalanceParams = {
  enabled: true,
  accountId: 'external--1',
  action: 'supply',
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: 'market',
  reserveAddress: 'reserve',
  token,
  formBalance: '2',
};
const page = (balance = '2', info = token) => ({
  supply: { data: { balance, token: { info } } },
});

beforeEach(() => {
  mockRevision = '1';
  mockValid = true;
  mockVerify.mockClear();
  mockAddress.mockReset().mockResolvedValue('0xowner');
  mockPage.mockReset().mockResolvedValue(page());
});

it('counts a fresh owner-bound balance that matches the form', async () => {
  const { result } = renderHook(() => useExternalFundsBalance(params));
  await waitFor(() => expect(result.current.balance).toBe('2'));
  expect(mockPage).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: 'external--1',
      expectedAccountAddress: '0xowner',
      type: 'supply',
    }),
  );
});

it('reads nothing while the ways have no amount to fund', async () => {
  const { result } = renderHook(() =>
    useExternalFundsBalance({ ...params, enabled: false }),
  );
  await act(async () => {
    await Promise.resolve();
  });
  expect(mockPage).not.toHaveBeenCalled();
  expect(result.current.balance).toBeUndefined();
});

it.each([
  ['different balance', page('1')],
  ['invalid balance', page('NaN')],
  ['different token', page('2', { ...token, address: '0xdef' })],
  ['different decimals', page('2', { ...token, decimals: 18 })],
  ['different network', page('2', { ...token, networkId: 'evm--10' })],
])('counts no balance for a %s', async (_label, response) => {
  mockPage.mockResolvedValue(response);
  const { result } = renderHook(() => useExternalFundsBalance(params));
  await waitFor(() => expect(mockPage).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.balance).toBeUndefined();
});

it('rejects a delayed result after the owner becomes stale', async () => {
  let resolvePage: ((value: ReturnType<typeof page>) => void) | undefined;
  mockPage.mockReturnValue(
    new Promise((resolve) => {
      resolvePage = resolve;
    }),
  );
  const { result } = renderHook(() => useExternalFundsBalance(params));
  await waitFor(() => expect(resolvePage).toBeDefined());
  mockValid = false;
  await act(async () => {
    resolvePage?.(page());
  });
  expect(result.current.balance).toBeUndefined();
});

it('does not reuse a delayed result after an owner revision changes and changes back', async () => {
  let resolveFirst: ((value: ReturnType<typeof page>) => void) | undefined;
  mockPage
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    )
    .mockResolvedValue(page('1'));
  const view = renderHook(() => useExternalFundsBalance(params));
  await waitFor(() => expect(resolveFirst).toBeDefined());
  mockRevision = '2';
  view.rerender();
  await waitFor(() => expect(mockPage).toHaveBeenCalledTimes(2));
  mockRevision = '3';
  view.rerender();
  await waitFor(() => expect(mockPage).toHaveBeenCalledTimes(3));
  await act(async () => {
    resolveFirst?.(page());
  });
  expect(view.result.current.balance).toBeUndefined();
});

it('reads again for a new form balance and counts no stale one', async () => {
  const view = renderHook(
    (formBalance: string) =>
      useExternalFundsBalance({ ...params, formBalance }),
    { initialProps: '2' },
  );
  await waitFor(() => expect(view.result.current.balance).toBe('2'));
  mockPage.mockResolvedValue(page('3'));
  view.rerender('3');
  expect(view.result.current.balance).toBeUndefined();
  await waitFor(() => expect(view.result.current.balance).toBe('3'));
  expect(mockPage).toHaveBeenCalledTimes(2);
});

it('counts no balance when the request fails', async () => {
  mockPage.mockRejectedValue(new Error('unavailable'));
  const { result } = renderHook(() => useExternalFundsBalance(params));
  await waitFor(() => expect(mockPage).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  expect(result.current.balance).toBeUndefined();
});

it("holds a way to the wallet's owner and the form's own capability", async () => {
  let capabilityCurrent = true;
  const ownerCapability = {
    isCurrent: () => capabilityCurrent,
    verifyCurrent: jest.fn(async () => capabilityCurrent),
  };
  const { result } = renderHook(() =>
    useExternalFundsBalance({ ...params, ownerCapability }),
  );
  await expect(result.current.verifyCurrent()).resolves.toBe(true);
  expect(mockVerify).toHaveBeenCalled();
  expect(ownerCapability.verifyCurrent).toHaveBeenCalled();
  capabilityCurrent = false;
  expect(result.current.isCurrent()).toBe(false);
  await expect(result.current.verifyCurrent()).resolves.toBe(false);
  capabilityCurrent = true;
  mockValid = false;
  expect(result.current.isCurrent()).toBe(false);
});
