/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockRisk = jest.fn<Promise<boolean>, [unknown]>();
const mockConfirm = jest.fn();
const mockCollateralConfirm = jest.fn();
const mockEarnConfirm = jest.fn();
const mockEarnForm = jest.fn();
const mockRepayWithCollateral = jest.fn<
  Promise<boolean>,
  [{ onSuccess?: () => void }]
>();
const mockHandleWithdraw = jest.fn<
  Promise<boolean>,
  [
    {
      onSuccess?: (txs?: unknown[], result?: { claimableAt?: number }) => void;
    },
  ]
>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: { getAccountAddressForApi: () => Promise.resolve('0xaaa') },
    serviceStaking: {
      borrowBuildWithdrawTransaction: () => Promise.resolve(),
      borrowBuildRepayTransaction: () => Promise.resolve(),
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
  '@onekeyhq/kit/src/views/Staking/components/EarnRiskWarningDialog',
  () => ({ useEarnRiskWarningGate: () => mockRisk }),
);
// The transaction lands: the confirmation task reports its success
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/borrowConfirmationTask',
  () => ({
    runBorrowConfirmationTask: async ({
      build,
      onSuccess,
    }: {
      build: () => Promise<void>;
      onSuccess?: (data: unknown[]) => void;
    }) => {
      await build();
      onSuccess?.([]);
      return true;
    },
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/borrowTransactionUtils',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowHooks',
  () => {
    const actual = jest.requireActual<
      typeof import('@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowWithdrawRepayHooks')
    >(
      '@onekeyhq/kit/src/views/Borrow/hooks/useUniversalBorrowWithdrawRepayHooks',
    );
    return {
      ...actual,
      useUniversalBorrowRepayWithCollateral: () => mockRepayWithCollateral,
    };
  },
);
jest.mock('@onekeyhq/kit/src/views/Borrow/components/ManagePosition', () => ({
  ManagePosition: ({ onConfirm }: { onConfirm: unknown }) => {
    mockConfirm(onConfirm);
    return null;
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/BorrowRepayPosition',
  () => ({
    BorrowRepayPosition: ({
      onWalletConfirm,
      onRepayWithCollateralConfirm,
    }: {
      onWalletConfirm: unknown;
      onRepayWithCollateralConfirm: unknown;
    }) => {
      mockConfirm(onWalletConfirm);
      mockCollateralConfirm(onRepayWithCollateralConfirm);
      return null;
    },
  }),
);
jest.mock('../../../components/EarnProtocolForms/Withdraw', () => ({
  EarnWithdrawForm: (props: { onConfirm: unknown }) => {
    mockEarnForm(props);
    mockEarnConfirm(props.onConfirm);
    return null;
  },
}));
// The jest components stub has no layout hooks: the form reads the phone
// design, as a narrow window does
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
  useUniversalWithdraw: () => mockHandleWithdraw,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

import { act, render } from '@testing-library/react';

import type { IRepayWithCollateralConfirmParams } from '@onekeyhq/kit/src/views/Borrow/components/BorrowRepayPosition';
import { ArbitrumSUSDai } from '@onekeyhq/shared/src/consts/addresses';
import type {
  IEarnTokenInfo,
  IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import { WithdrawSection } from './WithdrawSection';

import type { IWithdrawSuccessInfo } from './WithdrawSection';

const protocol = {
  provider: 'aave',
  providerDetail: { name: 'Aave', logoURI: '' },
  networkId: 'evm--1',
  symbol: 'USDC',
  vault: 'vault',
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
    logoURI: 'https://example.test/usdc.png',
  },
  balanceParsed: '100',
  price: '1',
} as IEarnTokenInfo;

type IConfirm = (params: { amount: string }) => Promise<boolean>;

beforeEach(() => {
  jest.clearAllMocks();
  mockRisk.mockResolvedValue(true);
  mockRepayWithCollateral.mockImplementation(async ({ onSuccess }) => {
    onSuccess?.();
    return true;
  });
  mockHandleWithdraw.mockImplementation(async ({ onSuccess }) => {
    onSuccess?.();
    return true;
  });
});

function renderBorrow(
  action: 'withdraw' | 'repay',
  onSuccess: (info?: IWithdrawSuccessInfo) => void,
) {
  render(
    <WithdrawSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={protocol}
      useBorrowApi
      borrowAction={action}
      borrowMarketAddress="market"
      borrowReserveAddress="reserve"
      onSuccess={onSuccess}
    />,
  );
}

// GLOBAL-15: a loan's Repay and Withdraw collateral hand their amount and
// token up, so the modal ends on their done view instead of closing
it.each([
  ['withdraw', 'withdraw'],
  ['repay', 'repay'],
] as const)(
  'hands up what the %s took for its done view',
  async (action, borrowAction) => {
    const onSuccess = jest.fn<void, [IWithdrawSuccessInfo | undefined]>();
    renderBorrow(action, onSuccess);
    const confirm = mockConfirm.mock.lastCall?.[0] as IConfirm;
    await act(async () => {
      await expect(confirm({ amount: '12.5' })).resolves.toBe(true);
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledWith({
      amount: '12.5',
      symbol: 'USDC',
      logoURI: 'https://example.test/usdc.png',
      borrowAction,
    });
  },
);

it('hands up a repayment with collateral as a repay', async () => {
  const onSuccess = jest.fn<void, [IWithdrawSuccessInfo | undefined]>();
  renderBorrow('repay', onSuccess);
  const confirm = mockCollateralConfirm.mock.lastCall?.[0] as (
    params: IRepayWithCollateralConfirmParams,
  ) => Promise<boolean>;
  await act(async () => {
    await expect(
      confirm({
        amount: '3',
        collateralReserveAddress: 'reserve-weth',
        slippageBps: 50,
        collateralAmount: '0.001',
        needsSetupLut: false,
        collateralAsset: {
          reserveAddress: 'reserve-weth',
          token: {
            address: '0xweth',
            name: 'Wrapped Ether',
            symbol: 'WETH',
            decimals: 18,
            logoURI: '',
          },
          supplied: { title: { text: '' }, description: { text: '' } },
        },
      }),
    ).resolves.toBe(true);
  });
  expect(onSuccess).toHaveBeenCalledWith({
    amount: '3',
    symbol: 'USDC',
    logoURI: 'https://example.test/usdc.png',
    borrowAction: 'repay',
  });
});

// WD-08: an instant withdrawal's done view shows what reaches the wallet,
// net of the way's fee (the form's You receive)
it("hands up a withdrawal's You receive beside the amount it took", async () => {
  const onSuccess = jest.fn<void, [IWithdrawSuccessInfo | undefined]>();
  render(
    <WithdrawSection
      accountId="account-1"
      networkId="evm--1"
      tokenInfo={tokenInfo}
      protocolInfo={protocol}
      onSuccess={onSuccess}
    />,
  );
  const confirm = mockEarnConfirm.mock.lastCall?.[0] as (params: {
    amount: string;
    withdrawAll: boolean;
    withdrawType?: 'instant' | 'queued';
    receiveAmount?: string;
  }) => Promise<boolean>;
  await act(async () => {
    await confirm({
      amount: '10',
      withdrawAll: false,
      withdrawType: 'instant',
      receiveAmount: '9.95',
    });
  });
  expect(onSuccess).toHaveBeenCalledWith(
    expect.objectContaining({
      amount: '10',
      receivedAmount: '9.95',
      isQueued: false,
    }),
  );
  expect(onSuccess.mock.lastCall?.[0]?.borrowAction).toBeUndefined();
});

// G1.9 (B7): a queued withdrawal's done view names the claim day its build
// reported; an instant one has none
it.each([
  ['queued', 1_800_000_000_000],
  ['instant', undefined],
] as const)(
  'hands up the claim day of a %s withdrawal',
  async (withdrawType, claimableAt) => {
    mockHandleWithdraw.mockImplementation(async ({ onSuccess }) => {
      onSuccess?.([], { claimableAt: 1_800_000_000_000 });
      return true;
    });
    const onSuccess = jest.fn<void, [IWithdrawSuccessInfo | undefined]>();
    render(
      <WithdrawSection
        accountId="account-1"
        networkId="evm--1"
        tokenInfo={tokenInfo}
        protocolInfo={protocol}
        onSuccess={onSuccess}
      />,
    );
    const confirm = mockEarnConfirm.mock.lastCall?.[0] as (params: {
      amount: string;
      withdrawAll: boolean;
      withdrawType?: 'instant' | 'queued';
    }) => Promise<boolean>;
    await act(async () => {
      await confirm({ amount: '10', withdrawAll: false, withdrawType });
    });
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSuccess.mock.lastCall?.[0]?.isQueued).toBe(
      withdrawType === 'queued',
    );
    expect(onSuccess.mock.lastCall?.[0]?.claimableAt).toBe(claimableAt);
  },
);

it.each([
  ['2.5', false],
  ['25', true],
] as const)(
  'submits %s sUSDai shares with the vault and USDai request symbol',
  async (amount, withdrawAll) => {
    const networkId = 'evm--42161';
    const onSuccess = jest.fn();
    render(
      <WithdrawSection
        accountId="account-1"
        networkId={networkId}
        tokenInfo={{
          ...tokenInfo,
          networkId,
          token: {
            ...tokenInfo.token,
            networkId,
            address: ArbitrumSUSDai,
            symbol: 'sUSDai',
            decimals: 18,
          },
        }}
        protocolInfo={{
          ...protocol,
          networkId,
          provider: 'usdai',
          symbol: 'USDai',
          vault: ArbitrumSUSDai,
          maxUnstakeAmount: '25',
          activeBalance: '28',
          protocolInputDecimals: 6,
        }}
        onSuccess={onSuccess}
      />,
    );
    expect(mockEarnForm).toHaveBeenLastCalledWith(
      expect.objectContaining({
        amountUnit: 'shares',
        balance: '25',
        decimals: 18,
        tokenSymbol: 'sUSDai',
        requestSymbol: 'USDai',
        withdrawAssetsReady: true,
        transactionInputTokenAddress: ArbitrumSUSDai,
      }),
    );
    const confirm = mockEarnConfirm.mock.lastCall?.[0] as (params: {
      amount: string;
      withdrawAll: boolean;
      withdrawType: 'queued';
    }) => Promise<boolean>;
    await act(async () => {
      await confirm({ amount, withdrawAll, withdrawType: 'queued' });
    });
    expect(mockHandleWithdraw).toHaveBeenCalledWith(
      expect.objectContaining({
        amount,
        withdrawAll,
        withdrawType: 'queued',
        symbol: 'USDai',
        protocolVault: ArbitrumSUSDai,
        inputTokenAddress: ArbitrumSUSDai,
      }),
    );
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        amount,
        symbol: 'sUSDai',
        isShareAmount: true,
        isQueued: true,
      }),
    );
  },
);
