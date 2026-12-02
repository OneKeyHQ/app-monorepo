/** @jest-environment jsdom */
import { act, render, screen, waitFor } from '@testing-library/react';

import { EarnExternalFundsGate } from './EarnExternalFundsGate.desktop';

import type { IEarnExternalFundsGateProps } from './EarnExternalFundsGate';

const mockAddress = jest.fn<Promise<string>, unknown[]>();
const mockPage = jest.fn<Promise<ReturnType<typeof page>>, unknown[]>();
let mockRevision = '1';
let mockValid = true;
const mockIsCurrent = () => mockValid;
const mockVerify = async () => mockValid;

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
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner.desktop',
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
jest.mock('./EarnAddFunds', () => ({
  EarnAddFunds: ({ shortfall }: { shortfall: string }) => (
    <div>Add {shortfall}</div>
  ),
}));

const token = {
  address: '0xabc',
  networkId: 'evm--1',
  decimals: 6,
  isNative: false,
  symbol: 'USDC',
} as IEarnExternalFundsGateProps['token'];
const props: IEarnExternalFundsGateProps = {
  accountId: 'external--1',
  networkId: 'evm--1',
  provider: 'aave',
  marketAddress: 'market',
  reserveAddress: 'reserve',
  token,
  amount: '5',
  formBalance: '2',
  children: <div>Original footer</div>,
};
const page = (balance = '2', info = token) => ({
  supply: { data: { balance, token: { info } } },
});

beforeEach(() => {
  mockRevision = '1';
  mockValid = true;
  mockAddress.mockReset().mockResolvedValue('0xowner');
  mockPage.mockReset().mockResolvedValue(page());
});

it('uses a fresh owner-bound balance when it matches the form', async () => {
  render(<EarnExternalFundsGate {...props} />);
  expect(await screen.findByText('Add 3')).toBeTruthy();
  expect(mockPage).toHaveBeenCalledWith(
    expect.objectContaining({
      accountId: 'external--1',
      expectedAccountAddress: '0xowner',
      type: 'supply',
    }),
  );
});

it.each([
  ['different balance', page('1')],
  ['invalid balance', page('NaN')],
  ['different token', page('2', { ...token, address: '0xdef' })],
  ['different decimals', page('2', { ...token, decimals: 18 })],
  ['different network', page('2', { ...token, networkId: 'evm--10' })],
])('retains the existing footer for %s', async (_label, response) => {
  mockPage.mockResolvedValue(response);
  render(<EarnExternalFundsGate {...props} />);
  await waitFor(() => expect(mockPage).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText('Original footer')).toBeTruthy();
  expect(screen.queryByText('Add 3')).toBeNull();
});

it('rejects a delayed result after the owner becomes stale', async () => {
  let resolvePage: ((value: ReturnType<typeof page>) => void) | undefined;
  mockPage.mockReturnValue(
    new Promise((resolve) => {
      resolvePage = resolve;
    }),
  );
  render(<EarnExternalFundsGate {...props} />);
  await waitFor(() => expect(resolvePage).toBeDefined());
  mockValid = false;
  await act(async () => {
    resolvePage?.(page());
  });
  expect(screen.getByText('Original footer')).toBeTruthy();
  expect(screen.queryByText('Add 3')).toBeNull();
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
  const view = render(<EarnExternalFundsGate {...props} />);
  await waitFor(() => expect(resolveFirst).toBeDefined());
  mockRevision = '2';
  view.rerender(<EarnExternalFundsGate {...props} />);
  await waitFor(() => expect(mockPage).toHaveBeenCalledTimes(2));
  mockRevision = '3';
  view.rerender(<EarnExternalFundsGate {...props} />);
  await waitFor(() => expect(mockPage).toHaveBeenCalledTimes(3));
  await act(async () => {
    resolveFirst?.(page());
  });
  expect(screen.getByText('Original footer')).toBeTruthy();
  expect(screen.queryByText('Add 3')).toBeNull();
});

it('retains the existing footer when the balance request fails', async () => {
  mockPage.mockRejectedValue(new Error('unavailable'));
  render(<EarnExternalFundsGate {...props} />);
  await waitFor(() => expect(mockPage).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByText('Original footer')).toBeTruthy();
});
