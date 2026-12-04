/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { NativeFeeTopUp } from './NativeFeeTopUp.desktop';

const mockFeeOwner = {
  accountId: 'account-a',
  networkId: 'evm--1',
  feePayerAddress: '0xabc',
  feeFiatValue: '0.2',
};
const mockToken = {
  isNative: true,
  address: '',
  symbol: 'ETH',
  decimals: 18,
  name: 'Ether',
  networkId: 'evm--1',
};
const mockZero = { info: mockToken, balance: '0', balanceParsed: '0.0000' };
const mockDetails = jest.fn<Promise<unknown>, [unknown]>();
const mockPush = jest.fn<
  void,
  [string, { screen: string; params: { onClose: () => void } }]
>();
const mockEnvelope = jest.fn<Promise<boolean>, [unknown]>();
const mockVerify = jest.fn<Promise<boolean>, []>();
const mockCurrent = jest.fn<boolean, []>();
let mockAccount = '0xABC';
let mockRevision = 0;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    onPress,
  }: {
    children: ReactNode;
    onPress: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {children}
    </button>
  ),
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  XStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pushModal: mockPush,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceToken: {
    getNativeTokenAddress: () => Promise.resolve(''),
    fetchTokensDetails: (params: unknown) => mockDetails(params),
  },
}));
jest.mock(
  '@onekeyhq/kit/src/components/LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard',
  () => ({
    blockIfWalletLocalSecretEnvelopeUnavailable: (params: unknown) =>
      mockEnvelope(params),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision.desktop',
  () => ({
    useEarnSelectorRevision: () => ({
      version: mockRevision,
      isCurrent: mockCurrent,
      isAligned: true,
      captured: {
        active: { ready: true, wallet: { id: 'wallet-a' } },
        selected: { walletId: 'wallet-a' },
      },
    }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useVerifiedExternalWalletOwner.desktop',
  () => ({
    useVerifiedExternalWalletOwner: () => ({
      isReady: true,
      isCurrent: mockCurrent,
      verifyCurrent: mockVerify,
      validationRevision: '1',
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({
    earnAccount: {
      accountId: 'account-a',
      networkId: 'evm--1',
      walletId: 'wallet-a',
      accountAddress: mockAccount,
    },
    isError: false,
    isLoading: false,
  }),
}));

beforeEach(() => {
  mockAccount = '0xABC';
  mockRevision = 0;
  mockDetails.mockReset().mockResolvedValue([mockZero]);
  mockEnvelope.mockReset().mockResolvedValue(false);
  mockVerify.mockReset().mockResolvedValue(true);
  mockCurrent.mockReset().mockReturnValue(true);
  mockPush.mockReset();
});

it.each(['', '0', '-1', 'Infinity', 'invalid'])(
  'skips balance reads for a missing or non-positive fee (%s)',
  async (feeFiatValue) => {
    render(<NativeFeeTopUp {...mockFeeOwner} feeFiatValue={feeFiatValue} />);
    await act(async () => {});
    expect(mockDetails).not.toHaveBeenCalled();
    expect(screen.queryByRole('button')).toBeNull();
  },
);

it.each(
  [
    [],
    [{ ...mockZero, balanceParsed: undefined }],
    [{ ...mockZero, balanceParsed: '' }],
    [{ ...mockZero, balanceParsed: 'NaN' }],
    [{ ...mockZero, balance: '1', balanceParsed: '0.000000000000000001' }],
    [{ ...mockZero, balance: '1', balanceParsed: '0' }],
    [{ ...mockZero, info: { ...mockToken, isNative: false } }],
    [{ ...mockZero, info: { ...mockToken, networkId: 'evm--10' } }],
    [{ ...mockZero, info: { ...mockToken, accountId: 'account-b' } }],
    [{ ...mockZero, info: { ...mockToken, address: '0xother' } }],
  ].map((rows, i) => ({ rows, i })),
)(
  'omits the action for an unknown, positive or unrelated balance ($i)',
  async ({ rows }) => {
    mockDetails.mockResolvedValue(rows);
    render(<NativeFeeTopUp {...mockFeeOwner} />);
    await act(async () => {});
    expect(mockDetails).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button')).toBeNull();
  },
);

it('reads the current payer, opens the existing native funding menu and rereads balance on return', async () => {
  render(<NativeFeeTopUp {...mockFeeOwner} />);
  const topUp = await screen.findByRole('button', { name: 'global.top_up' });
  expect(screen.getByText(/0 ETH/)).toBeTruthy();
  expect(mockDetails).toHaveBeenCalledWith({
    accountId: 'account-a',
    networkId: 'evm--1',
    expectedAccountAddress: '0xabc',
    contractList: [''],
    withFrozenBalance: true,
  });
  fireEvent.click(topUp);
  await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
  const { screen: route, params } = mockPush.mock.calls[0][1];
  expect(route).toBe('ReceiveSelector');
  expect(params).toMatchObject({
    accountId: 'account-a',
    walletId: 'wallet-a',
    networkId: 'evm--1',
    token: mockToken,
  });
  mockDetails.mockResolvedValue([
    { ...mockZero, balance: '1', balanceParsed: '0.000000000000000001' },
  ]);
  await act(async () => {
    params.onClose();
  });
  expect(screen.queryByRole('button')).toBeNull();
});

it('drops a delayed balance after an account switch and avoids a read for a mismatched payer', async () => {
  let resolveBalance: ((items: (typeof mockZero)[]) => void) | undefined;
  mockDetails.mockReturnValue(
    new Promise<(typeof mockZero)[]>((resolve) => {
      resolveBalance = resolve;
    }),
  );
  const view = render(<NativeFeeTopUp {...mockFeeOwner} />);
  await waitFor(() => expect(mockDetails).toHaveBeenCalledTimes(1));
  mockAccount = '0xdef';
  mockRevision += 1;
  view.rerender(<NativeFeeTopUp {...mockFeeOwner} />);
  await act(async () => {
    resolveBalance?.([mockZero]);
  });
  expect(mockDetails).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button')).toBeNull();
});

it.each(['available', 'unknown', 'locked', 'owner changed'])(
  'does not open with a stale zero when the balance or owner changes (%s)',
  async (condition) => {
    render(<NativeFeeTopUp {...mockFeeOwner} />);
    const topUp = await screen.findByRole('button');
    if (condition === 'available')
      mockDetails.mockResolvedValue([
        { ...mockZero, balance: '1', balanceParsed: '1' },
      ]);
    if (condition === 'unknown')
      mockDetails.mockRejectedValue(new Error('Unavailable'));
    if (condition === 'locked') mockEnvelope.mockResolvedValue(true);
    if (condition === 'owner changed') mockVerify.mockResolvedValue(false);
    await act(async () => {
      fireEvent.click(topUp);
    });
    expect(mockPush).not.toHaveBeenCalled();
  },
);
