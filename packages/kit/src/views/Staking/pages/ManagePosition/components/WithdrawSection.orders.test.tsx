/** @jest-environment jsdom */
/* eslint-disable import/first */

const mockRisk = jest.fn<Promise<boolean>, [unknown]>();
let mockSheetsPhase = false;
const mockConfirm = jest.fn();
const mockCollateralConfirm = jest.fn();
const mockEarnConfirm = jest.fn();
const mockOrderForm = jest.fn<
  void,
  [
    {
      isDisabled?: boolean;
      onDone?: (done: { amount: string; claimableAt?: number }) => void;
    },
  ]
>();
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
jest.mock('../../../components/EarnWithdrawOrderForm', () => ({
  EarnWithdrawOrderForm: (props: {
    isDisabled?: boolean;
    onDone?: (done: { amount: string; claimableAt?: number }) => void;
  }) => {
    mockOrderForm(props);
    return null;
  },
}));
jest.mock('../../../components/EarnProtocolForms/Withdraw', () => ({
  EarnWithdrawForm: ({ onConfirm }: { onConfirm: unknown }) => {
    mockEarnConfirm(onConfirm);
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
// The phone design's withdraw sheet, as dev settings turn it on
jest.mock('@onekeyhq/kit/src/views/Earn/earnPhoneRollout', () => ({
  ...jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Earn/earnPhoneRollout')
  >('@onekeyhq/kit/src/views/Earn/earnPhoneRollout'),
  useEarnPhonePhase: (phase: string) => phase === 'sheets' && mockSheetsPhase,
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

import { render } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';
import {
  EStakingActionType,
  type IEarnTokenInfo,
  type IProtocolInfo,
} from '@onekeyhq/shared/types/staking';

import { WithdrawSection } from './WithdrawSection';

import type { IWithdrawSuccessInfo } from './WithdrawSection';

const orderProtocol = (provider: string) =>
  ({
    provider,
    providerDetail: { name: provider, logoURI: '' },
    networkId: 'sol--101',
    symbol: 'SOL',
    vault: '',
    stakeTag: '',
    withdrawAction: { type: EStakingActionType.WithdrawOrder },
    earnAccount: {
      accountId: 'account-1',
      networkId: 'sol--101',
      accountAddress: 'sol-address',
    },
  }) as unknown as IProtocolInfo;
const tokenInfo = {
  token: {
    symbol: 'SOL',
    address: '',
    isNative: true,
    decimals: 9,
    logoURI: 'https://example.test/sol.png',
  },
  balanceParsed: '10',
  price: '100',
} as IEarnTokenInfo;

const originalIsNative = platformEnv.isNative;
afterEach(() => {
  platformEnv.isNative = originalIsNative;
  mockSheetsPhase = false;
});
beforeEach(() => {
  jest.clearAllMocks();
  platformEnv.isNative = false;
});

function renderSection(
  provider: string,
  onSuccess = jest.fn<void, [IWithdrawSuccessInfo | undefined]>(),
) {
  render(
    <WithdrawSection
      accountId="account-1"
      networkId="sol--101"
      tokenInfo={tokenInfo}
      protocolInfo={orderProtocol(provider)}
      onSuccess={onSuccess}
    />,
  );
  return onSuccess;
}

// STAKE-03: a per-stake provider's withdraw side lists its stakes where the
// amount box is, and its done view waits for the claim
it('lists the stakes of a per-stake provider and hands up a queued withdrawal', () => {
  const onSuccess = renderSection('Everstake');
  expect(mockOrderForm).toHaveBeenCalled();
  expect(mockEarnConfirm).not.toHaveBeenCalled();
  const props = mockOrderForm.mock.lastCall?.[0];
  expect(props?.isDisabled).toBeFalsy();
  props?.onDone?.({ amount: '3', claimableAt: 1_900_000_000_000 });
  expect(onSuccess).toHaveBeenCalledWith({
    amount: '3',
    symbol: 'SOL',
    logoURI: 'https://example.test/sol.png',
    isQueued: true,
    claimableAt: 1_900_000_000_000,
  });
});

it("keeps Babylon's early withdrawal and native on the amount form", () => {
  renderSection('Babylon');
  expect(mockOrderForm).not.toHaveBeenCalled();
  expect(mockEarnConfirm).toHaveBeenCalled();

  jest.clearAllMocks();
  platformEnv.isNative = true;
  renderSection('Everstake');
  expect(mockOrderForm).not.toHaveBeenCalled();
  expect(mockEarnConfirm).toHaveBeenCalled();
});

// P252: the phone's withdraw sheet lists them on native too, once it ships;
// Babylon keeps its own pages
it("lists the stakes on native in the phone's withdraw sheet", () => {
  platformEnv.isNative = true;
  mockSheetsPhase = true;
  renderSection('Everstake');
  expect(mockOrderForm).toHaveBeenCalled();
  expect(mockEarnConfirm).not.toHaveBeenCalled();

  jest.clearAllMocks();
  renderSection('Babylon');
  expect(mockOrderForm).not.toHaveBeenCalled();
  expect(mockEarnConfirm).toHaveBeenCalled();
});
