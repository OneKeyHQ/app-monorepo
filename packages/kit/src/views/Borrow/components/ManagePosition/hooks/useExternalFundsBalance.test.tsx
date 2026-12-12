/** @jest-environment jsdom */
import { renderHook } from '@testing-library/react';

import { useExternalFundsBalance } from './useExternalFundsBalance';

import type { IUseExternalFundsBalanceParams } from './useExternalFundsBalance';

let mockValid = true;
const mockIsCurrent = () => mockValid;
const mockVerify = jest.fn(async () => mockValid);

jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner',
  () => ({
    useVerifiedExternalWalletOwner: () => ({
      isReady: mockValid,
      isCurrent: mockIsCurrent,
      verifyCurrent: mockVerify,
    }),
  }),
);

const params: IUseExternalFundsBalanceParams = {
  enabled: true,
  accountId: 'external--1',
  verifiedBalance: '2',
};

beforeEach(() => {
  mockValid = true;
  mockVerify.mockClear();
});

it("counts the form's own balance while the owner it was read for holds", () => {
  const view = renderHook(
    (verifiedBalance: string | undefined) =>
      useExternalFundsBalance({ ...params, verifiedBalance }),
    { initialProps: '2' as string | undefined },
  );
  expect(view.result.current.balance).toBe('2');
  // An accruing token read again a wei higher counts at once
  view.rerender('2.000001');
  expect(view.result.current.balance).toBe('2.000001');
  view.rerender(undefined);
  expect(view.result.current.balance).toBeUndefined();
});

it.each([
  ['the ways have no amount to fund', { enabled: false }],
  ['the account is no external wallet', { accountId: undefined }],
])('counts nothing while %s', (_label, change) => {
  const { result } = renderHook(() =>
    useExternalFundsBalance({ ...params, ...change }),
  );
  expect(result.current.balance).toBeUndefined();
});

it('counts nothing once the owner no longer holds the wallet', () => {
  const view = renderHook(() => useExternalFundsBalance(params));
  expect(view.result.current.balance).toBe('2');
  mockValid = false;
  view.rerender();
  expect(view.result.current.balance).toBeUndefined();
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
  expect(result.current.balance).toBe('2');
  await expect(result.current.verifyCurrent()).resolves.toBe(false);
  capabilityCurrent = true;
  mockValid = false;
  expect(result.current.isCurrent()).toBe(false);
});
