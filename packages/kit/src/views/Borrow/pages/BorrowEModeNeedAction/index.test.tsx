/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import BorrowEModeNeedAction from '.';

import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  function Box({ children }: { children?: ReactNode }) {
    return <div>{children}</div>;
  }
  function Text({ children }: { children?: ReactNode }) {
    return <span>{children}</span>;
  }
  const Page = Object.assign(Box, {
    Header: ({ title }: { title?: string }) => <h1>{title}</h1>,
    Body: Box,
    Footer: ({
      onConfirmText,
      onConfirm,
      confirmButtonProps,
    }: {
      onConfirmText?: string;
      onConfirm?: () => void;
      confirmButtonProps?: { loading?: boolean; disabled?: boolean };
    }) => (
      <button
        type="button"
        data-loading={String(Boolean(confirmButtonProps?.loading))}
        disabled={Boolean(confirmButtonProps?.disabled)}
        onClick={onConfirm}
      >
        {onConfirmText}
      </button>
    ),
  });
  return {
    Button: Box,
    Divider: () => null,
    Icon: () => null,
    Notice: ({ title }: { title?: string }) => <div>{title}</div>,
    NoticeGroup: Box,
    Page,
    SizableText: Text,
    Skeleton: () => null,
    Spinner: () => null,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ popStack: jest.fn(), pushModal: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppRoute', () => ({
  useAppRoute: () => ({
    params: {
      accountId: 'account-1',
      networkId: 'evm--1',
      provider: 'aave',
      marketAddress: '0xMarket',
      targetEModeId: 1,
      categoryLabel: 'Stablecoins',
    },
  }),
}));
let mockIsFocused = false;
let mockPendingVerified = true;
const mockRefreshPending = jest.fn(async () => undefined);
jest.mock('@onekeyhq/kit/src/hooks/usePrevious', () => ({
  usePrevious: (value: unknown) => value,
}));
jest.mock('@onekeyhq/kit/src/hooks/useRouteIsFocused', () => ({
  useRouteIsFocused: () => mockIsFocused,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Borrow/components/borrowReserve.utils',
  () => ({ buildBorrowTokenFromAsset: () => undefined }),
);
jest.mock('@onekeyhq/kit/src/views/Earn/hooks/useStakingPendingTxs', () => ({
  useStakingPendingTxsByInfo: () => ({
    pendingCount: 0,
    isLoading: false,
    isPendingHistoryVerified: mockPendingVerified,
    refreshPending: mockRefreshPending,
  }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  EJotaiContextStoreNames: { earn: 'earn' },
}));
jest.mock(
  '../../../Discovery/components/DiscoveryBrowserProviderMirror',
  () => ({
    DiscoveryBrowserProviderMirror: ({ children }: { children?: ReactNode }) =>
      children,
  }),
);
jest.mock('../../../Earn/EarnProviderMirror', () => ({
  EarnProviderMirror: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('../../../Staking/components/EarnFormFooter', () => ({
  EARN_FULL_WIDTH_BUTTONS: {},
  EARN_HALF_BUTTON: {},
}));
jest.mock('../../../Staking/components/ProtocolDetails/EarnAmountText', () => ({
  EarnAmountText: () => null,
}));
jest.mock('../../../Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({ earnAccount: undefined }),
}));
jest.mock('./EModeGetFundsAction', () => ({ EModeGetFundsAction: () => null }));
jest.mock('./EModeShortfallCard', () => ({ EModeShortfallCard: () => null }));
jest.mock('./useEModeFundingTx', () => ({
  shouldDisarmFundingIntentOnFocus: () => false,
  useEModeFundingTx: () => ({
    fundingTxKey: null,
    fundingBroadcasted: false,
    funding: false,
    fundingResolved: false,
    armFunding: () => undefined,
    markFundingBroadcasted: () => undefined,
    disarmFunding: () => undefined,
  }),
}));
jest.mock('./useEModeNeedActionFlow', () => ({
  useEModeNeedActionFlow: () => ({
    steps: [{ kind: 'switch', key: 'switch' }],
    stepIndex: 0,
    activeStep: { kind: 'switch', key: 'switch' },
    isBusy: false,
    settlingStepKey: null,
    approveSubStatus: null,
    shouldApprove: false,
    shortfallByKey: {},
    balanceByKey: {},
    activeShortfall: undefined,
    checkingActiveBalance: false,
    failedKey: null,
    submittedKey: null,
    run: () => undefined,
    disarm: () => undefined,
    refreshFundingBalances: () => undefined,
    check: {
      canSwitch: true,
      reasons: [],
      disableCollateralAssets: [],
      repayAssets: [],
      additionalRepayAssets: [],
      collateral: {},
      debt: {},
      maxLtv: {},
      healthFactor: {},
    },
    isChecking: false,
    hasCheckedOnce: true,
    refresh: async () => undefined,
  }),
}));

// The design has no text under the title: the steps follow it (MANAGE-07)
it('lists the steps under the title with no subtitle', () => {
  render(<BorrowEModeNeedAction />);
  expect(
    screen.getByText(ETranslations.defi_emode_need_action_title),
  ).toBeTruthy();
  expect(
    screen.getAllByText(ETranslations.defi_emode_switch_to__action).length,
  ).toBeGreaterThan(0);
  expect(
    screen.queryByText(ETranslations.defi_emode_need_action_subtitle, {
      exact: false,
    }),
  ).toBeNull();
  expect(
    screen.queryByText(ETranslations.defi_emode_confirm_each_step__desc, {
      exact: false,
    }),
  ).toBeNull();
});

it('offers Retry, not an endless spinner, when the pending-transaction read fails', async () => {
  mockIsFocused = true;
  mockPendingVerified = false;
  mockRefreshPending.mockClear();
  try {
    render(<BorrowEModeNeedAction />);
    const button = await screen.findByText(ETranslations.global_retry);
    await waitFor(() =>
      expect(button.getAttribute('data-loading')).toBe('false'),
    );
    expect((button as HTMLButtonElement).disabled).toBe(false);
    const before = mockRefreshPending.mock.calls.length;
    fireEvent.click(button);
    await waitFor(() =>
      expect(mockRefreshPending).toHaveBeenCalledTimes(before + 1),
    );
  } finally {
    mockIsFocused = false;
    mockPendingVerified = true;
  }
});
