/** @jest-environment jsdom */

import { act, fireEvent, render, waitFor } from '@testing-library/react';

import platformEnv from '@onekeyhq/shared/src/platformEnv';

import { ActionFooter } from './ActionFooter';

const mockSubmit = jest.fn();
const mockApprove = jest.fn();
let mockFooterOnPress: (() => void) | undefined;
const mockApproval = {
  ensureReadyToSubmit: async () => true,
  onApprove: mockApprove,
  shouldApprove: false,
  approving: false,
  approvalProgressStarted: false,
  isFormInteractionLocked: false,
  loadingAllowance: false,
};
const mockState = {
  accountId: 'account-a',
  networkId: 'evm--1',
  providerName: 'aave',
  borrowMarketAddress: 'market',
  borrowReserveAddress: 'reserve',
  action: 'supply',
  amountValue: '1',
  isEarnForm: true,
  isWithdrawAll: false,
  isRepayAll: false,
  submitting: false,
  isDisabled: false,
  isAmountInvalid: false,
  isInsufficientBalance: false,
  balance: '0.1',
  debtBalance: '2',
  decimals: 6,
  token: { address: '0xtoken', symbol: 'USDC', networkId: 'evm--1' },
  tokenInfo: {
    accountId: 'account-a',
    networkId: 'evm--1',
    balanceParsed: '0.1',
    balanceVerified: true,
  },
};
const mockResult = {
  checkAmountLoading: true,
  checkAmountResult: undefined as boolean | undefined,
  isCheckAmountMessageError: false,
  transactionConfirmationLoading: false,
};

jest.mock('../ManagePositionContext', () => ({
  useManagePositionContext: () => ({
    state: mockState,
    actionResult: mockResult,
    actions: { onSubmit: mockSubmit, setSubmitting: jest.fn() },
    approval: mockApproval,
  }),
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Supply' }),
}));
jest.mock('react-native', () => ({ Keyboard: { dismiss: jest.fn() } }));
jest.mock('./EarnAddFunds', () => ({
  EarnAddFunds: ({ shortfall }: { shortfall: string }) => (
    <button type="button">Add {shortfall}</button>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy',
  () => ({
    useEarnDesktopHomeCopy: () => ({ approveAnd: (label: string) => label }),
  }),
);
jest.mock('@onekeyhq/kit/src/views/Staking/components/EarnFormFooter', () => ({
  EarnFormActionPlacementContext: jest
    .requireActual<typeof import('react')>('react')
    .createContext('footer'),
  EarnFormFooter: ({
    confirmButtonProps,
  }: {
    confirmButtonProps: { onPress: () => void; disabled?: boolean };
  }) => {
    mockFooterOnPress = confirmButtonProps.onPress;
    return (
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        onClick={confirmButtonProps.onPress}
      >
        Supply
      </button>
    );
  },
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/StakeProgress', () => ({
  EStakeProgressStep: { approve: 0, deposit: 1 },
  StakeProgress: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/UniversalStake/EarnFormSummary',
  () => {
    const React = jest.requireActual<typeof import('react')>('react');
    return {
      EarnFormCompactContext: React.createContext(false),
      EarnFormSwitchingContext: React.createContext(false),
    };
  },
);

beforeEach(() => {
  mockSubmit.mockReset();
  mockSubmit.mockResolvedValue(undefined);
  mockState.amountValue = '1';
  mockState.accountId = 'account-a';
  mockState.action = 'supply';
  mockState.isEarnForm = true;
  mockState.balance = '0.1';
  mockState.tokenInfo.balanceParsed = '0.1';
  mockState.tokenInfo.balanceVerified = true;
  mockState.isInsufficientBalance = false;
  mockResult.checkAmountLoading = true;
  mockResult.checkAmountResult = undefined;
  mockApprove.mockReset();
  mockApproval.shouldApprove = false;
  mockApproval.approving = false;
  mockApproval.approvalProgressStarted = false;
  mockApproval.isFormInteractionLocked = false;
  mockApproval.loadingAllowance = false;
  mockFooterOnPress = undefined;
});

it('does not replace the transaction button during an approval', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    mockState.isInsufficientBalance = true;
    mockApproval.approving = true;
    const view = render(
      <ActionFooter isAmountFocused={false} isInModalContext />,
    );
    expect(view.queryByRole('button', { name: /Add/ })).toBeNull();
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('offers only the wallet shortfall on a repay within the verified debt', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    mockState.action = 'repay';
    mockState.isEarnForm = false;
    mockState.isInsufficientBalance = true;
    const view = render(
      <ActionFooter isAmountFocused={false} isInModalContext />,
    );
    expect(view.getByRole('button', { name: 'Add 0.9' })).toBeTruthy();
    mockState.amountValue = '3';
    view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
    expect(view.queryByRole('button', { name: /Add/ })).toBeNull();
    mockState.amountValue = '1';
    mockState.accountId = 'account-b';
    view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
    expect(view.queryByRole('button', { name: /Add/ })).toBeNull();
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('offers the exact shortfall only for a verified desktop Earn supply balance', () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    mockState.amountValue = '1.000001';
    mockState.isInsufficientBalance = true;
    const view = render(
      <ActionFooter isAmountFocused={false} isInModalContext />,
    );
    fireEvent.click(view.getByRole('button', { name: 'Add 0.900001' }));
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(mockApprove).not.toHaveBeenCalled();
    mockState.tokenInfo.balanceVerified = false;
    view.rerender(<ActionFooter isAmountFocused={false} isInModalContext />);
    expect(view.queryByRole('button', { name: 'Add 0.900001' })).toBeNull();
    expect(
      view.getByRole('button', { name: 'Supply' }).hasAttribute('disabled'),
    ).toBe(true);
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('continues a press only after its original amount passes validation', async () => {
  const view = render(<ActionFooter isAmountFocused={false} />);
  fireEvent.click(view.getByRole('button'));
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(<ActionFooter isAmountFocused={false} />);
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
});

it.each(['supply', 'withdraw', 'borrow', 'repay'])(
  'does not submit or approve %s when the amount check finishes without a result',
  async (action) => {
    const wasDesktop = platformEnv.isDesktop;
    platformEnv.isDesktop = true;
    try {
      mockState.action = action;
      mockState.isEarnForm = action === 'supply' || action === 'withdraw';
      mockApproval.shouldApprove = true;
      mockResult.checkAmountLoading = false;
      mockResult.checkAmountResult = undefined;
      const view = render(<ActionFooter isAmountFocused={false} />);
      const button = view.getByRole('button');
      expect(button.hasAttribute('disabled')).toBe(true);
      fireEvent.click(button);
      await act(async () => {
        mockFooterOnPress?.();
        await Promise.resolve();
      });
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(mockApprove).not.toHaveBeenCalled();
    } finally {
      platformEnv.isDesktop = wasDesktop;
    }
  },
);

it('continues a desktop press after the pending amount check succeeds', async () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const view = render(<ActionFooter isAmountFocused={false} />);
    fireEvent.click(view.getByRole('button'));
    expect(mockSubmit).not.toHaveBeenCalled();
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(<ActionFooter isAmountFocused={false} />);
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it('drops a desktop press when the pending check returns no result', async () => {
  const wasDesktop = platformEnv.isDesktop;
  platformEnv.isDesktop = true;
  try {
    const view = render(<ActionFooter isAmountFocused={false} />);
    fireEvent.click(view.getByRole('button'));
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = undefined;
    view.rerender(<ActionFooter isAmountFocused={false} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(view.getByRole('button').hasAttribute('disabled')).toBe(true);
  } finally {
    platformEnv.isDesktop = wasDesktop;
  }
});

it.each(['amount', 'account', 'change-back'])(
  'cancels a waiting press when its %s changes',
  async (change) => {
    const view = render(<ActionFooter isAmountFocused={false} />);
    fireEvent.click(view.getByRole('button'));
    if (change === 'account') mockState.accountId = 'account-b';
    else mockState.amountValue = '10';
    view.rerender(<ActionFooter isAmountFocused={false} />);
    if (change === 'change-back') {
      mockState.amountValue = '1';
      view.rerender(<ActionFooter isAmountFocused={false} />);
    }
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(<ActionFooter isAmountFocused={false} />);
    expect(mockSubmit).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole('button'));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  },
);

it('does not continue without a positive validation result', () => {
  const view = render(<ActionFooter isAmountFocused={false} />);
  fireEvent.click(view.getByRole('button'));
  mockResult.checkAmountLoading = false;
  view.rerender(<ActionFooter isAmountFocused={false} />);
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('does not replay an old manual press after the external owner changes away and back', async () => {
  let revision = 1;
  const oldOwner = {
    isCurrent: () => revision === 1,
    verifyCurrent: async () => revision === 1,
  };
  const view = render(
    <ActionFooter isAmountFocused={false} ownerCapability={oldOwner} />,
  );
  fireEvent.click(view.getByRole('button'));
  revision = 2;
  revision = 3;
  const newOwner = {
    isCurrent: () => revision === 3,
    verifyCurrent: async () => revision === 3,
  };
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <ActionFooter isAmountFocused={false} ownerCapability={newOwner} />,
  );
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('cancels a swap handoff when the amount changes, even if it changes back', () => {
  const onAutoSubmit = jest.fn();
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  mockState.amountValue = '2';
  view.rerender(footer());
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  mockState.amountValue = '1';
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('waits for the handoff amount and its validation before submitting once', async () => {
  const onAutoSubmit = jest.fn();
  mockState.amountValue = '';
  const view = render(
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady={false}
      onAutoSubmit={onAutoSubmit}
    />,
  );
  expect(onAutoSubmit).not.toHaveBeenCalled();
  mockState.amountValue = '1';
  mockResult.checkAmountResult = true;
  view.rerender(
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />,
  );
  expect(mockSubmit).not.toHaveBeenCalled();
  expect(onAutoSubmit).not.toHaveBeenCalled();
  mockResult.checkAmountLoading = false;
  view.rerender(
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />,
  );
  await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});

it('consumes the handoff when its external owner capability expires', () => {
  const onAutoSubmit = jest.fn();
  let current = true;
  const isAutoSubmitCurrent = () => current;
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      isAutoSubmitCurrent={isAutoSubmitCurrent}
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  current = false;
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('does not reuse a handoff after switching accounts and switching back', () => {
  const onAutoSubmit = jest.fn();
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  mockState.accountId = 'account-b';
  view.rerender(footer());
  mockState.accountId = 'account-a';
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  expect(mockSubmit).not.toHaveBeenCalled();
});

it('does not submit twice when a manual press and a handoff wait for the same check', async () => {
  const onAutoSubmit = jest.fn();
  const footer = () => (
    <ActionFooter
      isAmountFocused={false}
      autoSubmitKey={1}
      autoSubmitAmount="1"
      autoSubmitAmountReady
      onAutoSubmit={onAutoSubmit}
    />
  );
  const view = render(footer());
  fireEvent.click(view.getByRole('button'));
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(footer());
  await waitFor(() => expect(mockSubmit).toHaveBeenCalled());
  expect(mockSubmit).toHaveBeenCalledTimes(1);
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});
