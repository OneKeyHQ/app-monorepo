/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockFormProps = jest.fn<
  void,
  [{ isDisabled?: boolean; beforeFooter?: unknown }]
>();
const mockNotice = jest.fn<void, [INoticeProps]>();
const mockResolveFact = jest.fn<
  Promise<{ status: 'accepted'; txid: string } | { status: 'unknown' }>,
  [unknown]
>();
const mockDiagnostic = jest.fn();

type INoticeProps = {
  testID?: string;
  onRecheck: () => void;
  isRechecking?: boolean;
  canDismiss?: boolean;
  onDismiss?: () => Promise<unknown>;
};

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccountAddressForApi: () => Promise.resolve('0xaaa') },
    serviceSend: {
      resolveBroadcastAcceptanceFactByUuid: (params: unknown) =>
        mockResolveFact(params),
    },
    serviceStaking: {},
  },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: {
    staking: {
      page: {
        workflowDiagnostic: (...args: unknown[]): unknown =>
          mockDiagnostic(...args),
        unstaking: jest.fn(),
      },
    },
  },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _fn: unknown,
    _deps: unknown,
    options?: { initResult?: unknown },
  ) => ({ result: options?.initResult, isLoading: false }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({ navigationToTxConfirm: jest.fn() }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowHooks',
  () => ({
    useUniversalBorrowRepay: () => jest.fn(),
    useUniversalBorrowRepayWithCollateral: () => jest.fn(),
    useUniversalBorrowWithdraw: () => jest.fn(),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Borrow/components/ManagePosition', () => ({
  ManagePosition: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/BorrowRepayPosition',
  () => ({ BorrowRepayPosition: () => null }),
);
jest.mock('../../../components/EarnProtocolForms/Withdraw', () => ({
  EarnWithdrawForm: ({
    isDisabled,
    beforeFooter,
  }: {
    isDisabled?: boolean;
    beforeFooter?: import('react').ReactNode;
  }) => {
    mockFormProps({ isDisabled, beforeFooter });
    return <>{beforeFooter}</>;
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/EarnFundingUnknownNotice',
  () => {
    const actual = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Earn/components/EarnFundingUnknownNotice/useEarnFundingUnknownRecovery')
    >(
      '@onekeyhq/kit/src/views/Earn/components/EarnFundingUnknownNotice/useEarnFundingUnknownRecovery',
    );
    return {
      useEarnUnknownSendRecovery: actual.useEarnUnknownSendRecovery,
      EarnFundingUnknownNotice: (props: INoticeProps) => {
        mockNotice(props);
        return null;
      },
    };
  },
);
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout')
  >('@onekeyhq/kit/src/views/Earn/hooks/useEarnLayout'),
  useIsEarnDesktopDesign: () => false,
}));
jest.mock('../../../hooks/useBorrowApiParams', () => ({
  useBorrowApiParams: (params: { useBorrowApi?: boolean }) => ({
    isBorrow: Boolean(params.useBorrowApi),
    borrowApiParams: params,
  }),
}));
jest.mock('../../../hooks/useEarnWithdrawAssets', () => ({
  useEarnWithdrawAssets: () => ({ assets: [], status: 'idle' }),
}));
jest.mock('../../../hooks/useUniversalHooks', () => ({
  useUniversalWithdraw: () => jest.fn(),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

import { act, render, waitFor } from '@testing-library/react';

import type {
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import {
  getWithdrawSendKey,
  withdrawSendRegistry,
} from '../../../earnWithdrawTask/withdrawSendRegistry';

import { WithdrawSection } from './WithdrawSection';

const protocol = {
  provider: 'morpho',
  providerDetail: { name: 'Morpho', logoURI: '' },
  networkId: 'evm--1',
  symbol: 'USDC',
  vault: '0xVault',
  stakeTag: '',
  earnAccount: {
    accountId: 'account-1',
    networkId: 'evm--1',
    accountAddress: '0xaaa',
  },
} as IProtocolInfo;
const tokenInfo = {
  token: {
    symbol: 'USDC',
    address: '0xusdc',
    isNative: false,
    decimals: 6,
    logoURI: '',
  },
  balanceParsed: '100',
  price: '1',
} as IEarnTokenInfo;
const key = getWithdrawSendKey({
  accountId: 'account-1',
  networkId: 'evm--1',
  provider: 'morpho',
  vault: '0xvault',
});
const send = { accountId: 'account-1', networkId: 'evm--1', uuids: ['u1'] };
const lastNotice = () => mockNotice.mock.lastCall?.[0];
const lastForm = () => mockFormProps.mock.lastCall?.[0];

function renderSection(onRefreshTokenInfo = jest.fn()) {
  render(
    <WithdrawSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={protocol}
      onRefreshTokenInfo={onRefreshTokenInfo}
    />,
  );
  return onRefreshTokenInfo;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveFact.mockResolvedValue({ status: 'unknown' });
});
afterEach(() => {
  const blocked = withdrawSendRegistry.findBlocked(key);
  if (blocked) withdrawSendRegistry.settle(key, blocked.attemptId);
});

// WD-FOREIGN-3: a withdrawal whose send ended unknown holds the form, so the
// same withdrawal cannot be sent twice
it('holds the withdrawal form while a send from this position is unknown', () => {
  renderSection();
  expect(lastForm()?.isDisabled).toBe(false);
  expect(mockNotice).not.toHaveBeenCalled();
  act(() => withdrawSendRegistry.block(key, 'a1', send));
  expect(lastForm()?.isDisabled).toBe(true);
  expect(lastNotice()).toEqual(
    expect.objectContaining({ testID: 'withdraw-unknown', canDismiss: false }),
  );
});

it('offers Dismiss only after a Recheck, and frees the form once dismissed', async () => {
  act(() => withdrawSendRegistry.block(key, 'a1', send));
  const refresh = renderSection();
  await act(async () => {
    lastNotice()?.onRecheck();
  });
  await waitFor(() => expect(lastNotice()?.canDismiss).toBe(true));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(mockResolveFact).toHaveBeenCalledWith({
    uuid: 'u1',
    accountId: 'account-1',
    networkId: 'evm--1',
  });
  await act(async () => {
    await expect(lastNotice()?.onDismiss?.()).resolves.toBe(true);
  });
  expect(withdrawSendRegistry.findBlocked(key)).toBeUndefined();
  expect(lastForm()?.isDisabled).toBe(false);
  expect(mockDiagnostic).toHaveBeenCalledWith(
    expect.objectContaining({
      flow: 'withdrawal',
      step: 'abandonWithdrawal',
      reason: 'userDismissed',
    }),
  );
});

it('frees the form when a Recheck finds the withdrawal on record', async () => {
  mockResolveFact.mockResolvedValue({ status: 'accepted', txid: '0x1' });
  act(() => withdrawSendRegistry.block(key, 'a1', send));
  renderSection();
  await act(async () => {
    lastNotice()?.onRecheck();
  });
  await waitFor(() => expect(lastForm()?.isDisabled).toBe(false));
  expect(withdrawSendRegistry.findBlocked(key)).toBeUndefined();
});

it("does not hold another position's form", () => {
  act(() =>
    withdrawSendRegistry.block(
      getWithdrawSendKey({
        accountId: 'account-2',
        networkId: 'evm--1',
        provider: 'morpho',
        vault: '0xvault',
      }),
      'a2',
      send,
    ),
  );
  renderSection();
  expect(lastForm()?.isDisabled).toBe(false);
  act(() => {
    withdrawSendRegistry.settle(
      getWithdrawSendKey({
        accountId: 'account-2',
        networkId: 'evm--1',
        provider: 'morpho',
        vault: '0xvault',
      }),
      'a2',
    );
  });
});
