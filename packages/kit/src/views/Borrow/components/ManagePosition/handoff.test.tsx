/** @jest-environment jsdom */

import { StrictMode } from 'react';
import type { ReactNode } from 'react';

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import { ManagePosition } from '@onekeyhq/kit/src/views/Borrow/components/ManagePosition';

import { useManagePositionContext } from './ManagePositionContext';

const mockConfirm = jest.fn<
  Promise<boolean>,
  [import('./types').IManagePositionConfirmParams]
>(async () => true);
const mockApprovalParams = jest.fn();
const mockResult = {
  checkAmountLoading: true,
  checkAmountResult: undefined as boolean | undefined,
  isCheckAmountMessageError: false,
  transactionConfirmationLoading: false,
};

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => 'Supply' }),
}));
jest.mock('react-native', () => ({ Keyboard: { dismiss: jest.fn() } }));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopColorEase',
  () => ({ ANIMATE_ONLY_BG_COLOR: [] }),
);
jest.mock('@onekeyhq/components', () => ({
  SizableText: () => null,
  Stack: () => null,
  XStack: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/NetworkAvatar', () => ({
  NetworkAvatar: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('@onekeyhq/kit/src/components/Token/tokenSize', () => ({
  TOKEN_SIZE_MAP: {},
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/useEarnDesktopSurfaces',
  () => ({ useEarnDesktopSurfaces: () => ({}) }),
);
jest.mock('@onekeyhq/shared/src/platformEnv', () => ({
  __esModule: true,
  default: {
    ...jest.requireActual<typeof import('@onekeyhq/shared/src/platformEnv')>(
      '@onekeyhq/shared/src/platformEnv',
    ).default,
    isRuntimeBrowser: true,
  },
}));
jest.mock('@onekeyhq/kit/src/components/PercentageStageOnKeyboard', () => ({
  PercentageStageOnKeyboard: () => null,
  calcPercentBalance: () => '5',
}));
jest.mock(
  '@onekeyhq/kit/src/components/PercentageStageOnKeyboard/useAmountInputFocus',
  () => ({
    useAmountInputFocus: () => ({
      isAmountFocused: false,
      onAmountFocusChange: jest.fn(),
    }),
  }),
);
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsPersistAtom: () => [{ currencyInfo: { symbol: '$' } }],
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopHomeCopy',
  () => ({
    useEarnDesktopHomeCopy: () => ({ approveAnd: (label: string) => label }),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingFormWrapper',
  () => ({
    __esModule: true,
    default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/StakingAmountInput',
  () => ({
    useOnBlurAmountValue: () => jest.fn(),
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
  }) => (
    <button
      type="button"
      onClick={confirmButtonProps.onPress}
      disabled={confirmButtonProps.disabled}
    >
      Supply
    </button>
  ),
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
      EarnFormSummaryPart: ({ children }: { children?: ReactNode }) => (
        <div>{children}</div>
      ),
    };
  },
);
jest.mock('../UniversalBorrowAction', () => ({
  useUniversalBorrowAction: () => mockResult,
}));
jest.mock('./hooks/useBorrowApproval', () => ({
  useBorrowApproval: (params: unknown) => {
    mockApprovalParams(params);
    return { ensureReadyToSubmit: async () => true };
  },
}));
jest.mock('./hooks/useTokenSelector', () => ({
  useTokenSelector: () => ({
    selectorMode: 'disabled',
    tokenSelectorTriggerProps: {},
  }),
}));
jest.mock('./modules/InfoDisplaySection', () => ({
  InfoDisplaySection: () => null,
}));
jest.mock('./modules/AmountInputSection', () => ({
  AmountInputSection: () => {
    const { state, actions } = useManagePositionContext();
    return (
      <>
        <input
          aria-label="amount"
          value={state.amountValue}
          onChange={(event) => actions.onChangeAmountValue(event.target.value)}
        />
        <button type="button" onClick={actions.onMax}>
          Max
        </button>
        <button
          type="button"
          onClick={() => actions.onSelectPercentageStage(50)}
        >
          50%
        </button>
        <div
          role="button"
          tabIndex={0}
          onClick={state.tokenSelectorTriggerProps?.onPress}
          onKeyDown={state.tokenSelectorTriggerProps?.onKeyDown}
        >
          Pay with
        </div>
      </>
    );
  },
}));

const props = {
  accountId: 'account-a',
  networkId: 'evm--1',
  providerName: 'aave',
  borrowMarketAddress: 'market',
  borrowReserveAddress: 'reserve',
  action: 'supply' as const,
  balance: '10',
  initialAmount: '1',
  autoSubmitAmount: '1',
  autoSubmitKey: 1,
  isEarnForm: true,
  onConfirm: mockConfirm,
};

beforeEach(() => {
  mockConfirm.mockClear();
  mockApprovalParams.mockClear();
  mockResult.checkAmountLoading = true;
  mockResult.checkAmountResult = undefined;
});

it('binds approval to the account address supplied by the funding form', () => {
  const ownerCapability = {
    isCurrent: () => true,
    verifyCurrent: async () => true,
  };
  render(
    <ManagePosition
      {...props}
      decimals={6}
      accountAddress="0xowner"
      ownerCapability={ownerCapability}
    />,
  );
  expect(mockApprovalParams).toHaveBeenLastCalledWith(
    expect.objectContaining({ accountAddress: '0xowner', ownerCapability }),
  );
});

it('does not start the direct supply if its owner changes while verification is pending', async () => {
  const verification = Promise.withResolvers<boolean>();
  let revision = 1;
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const ownerCapability = {
    isCurrent: () => revision === 1,
    verifyCurrent: () => verification.promise,
  };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).not.toHaveBeenCalled());
  revision = 2;
  revision = 3;
  await act(async () => {
    verification.resolve(true);
    await verification.promise;
  });
  expect(mockConfirm).not.toHaveBeenCalled();
});

it('does not submit an old amount if the input changes during owner verification', async () => {
  const verification = Promise.withResolvers<boolean>();
  const verifyCurrent = jest.fn(() => verification.promise);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const ownerCapability = { isCurrent: () => true, verifyCurrent };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(verifyCurrent).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '2' } });
  await act(async () => {
    verification.resolve(true);
    await verification.promise;
  });
  expect(mockConfirm).not.toHaveBeenCalled();
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('2');
});

it('cancels the captured direct intent when Pay with opens by keyboard during verification', async () => {
  const verification = Promise.withResolvers<boolean>();
  const verifyCurrent = jest.fn(() => verification.promise);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const onTokenSelectorPress = jest.fn();
  const ownerCapability = { isCurrent: () => true, verifyCurrent };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
      onTokenSelectorPress={onTokenSelectorPress}
      payWithTrigger={{
        onKeyDown: () => {
          onTokenSelectorPress();
        },
      }}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(verifyCurrent).toHaveBeenCalled());
  fireEvent.keyDown(screen.getByText('Pay with'), { key: 'Enter' });
  expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
  await act(async () => {
    verification.resolve(true);
    await verification.promise;
  });
  expect(mockConfirm).not.toHaveBeenCalled();
});

it('does not clear the input when an earlier owner transaction finishes later', async () => {
  const pending = Promise.withResolvers<boolean>();
  mockConfirm.mockReturnValueOnce(pending.promise);
  let current = true;
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  const ownerCapability = {
    isCurrent: () => current,
    verifyCurrent: async () => current,
  };
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={ownerCapability}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  current = false;
  await act(async () => {
    pending.resolve(true);
    await pending.promise;
  });
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('1');
});

it('invalidates a submitted external-wallet intent when the amount changes during preparation', async () => {
  const pending = Promise.withResolvers<boolean>();
  mockConfirm.mockReturnValueOnce(pending.promise);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      ownerCapability={{
        isCurrent: () => true,
        verifyCurrent: async () => true,
      }}
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  const request = mockConfirm.mock.lastCall?.[0];
  expect(request?.isSubmitCurrent?.()).toBe(true);
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '2' } });
  expect(request?.isSubmitCurrent?.()).toBe(false);
  await act(async () => {
    pending.resolve(false);
    await pending.promise;
  });
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('2');
});

it('retains the swapped amount after confirmation is handed off', async () => {
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  render(
    <ManagePosition
      {...props}
      autoSubmitKey={undefined}
      decimals={6}
      preserveSubmittedAmount
    />,
  );
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  await act(async () => {
    await Promise.resolve();
  });
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('1');
});

it('clears an ordinary submitted amount after confirmation is handed off', async () => {
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  render(<ManagePosition {...props} autoSubmitKey={undefined} decimals={6} />);
  fireEvent.click(screen.getByText('Supply'));
  await waitFor(() =>
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      '',
    ),
  );
});

it('applies the handoff after decimals arrive and submits once after validation', async () => {
  const onAutoSubmit = jest.fn();
  const view = render(
    <StrictMode>
      <ManagePosition {...props} onAutoSubmit={onAutoSubmit} />
    </StrictMode>,
  );
  expect(mockConfirm).not.toHaveBeenCalled();
  view.rerender(
    <StrictMode>
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />
    </StrictMode>,
  );
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('1');
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <StrictMode>
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />
    </StrictMode>,
  );
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledTimes(1));
  expect(mockConfirm).toHaveBeenCalledWith(
    expect.objectContaining({ amount: '1' }),
  );
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});

it('keeps an edit made before decimals arrive and cancels the automatic handoff', () => {
  const onAutoSubmit = jest.fn();
  const view = render(
    <ManagePosition {...props} onAutoSubmit={onAutoSubmit} />,
  );
  fireEvent.change(screen.getByLabelText('amount'), { target: { value: '2' } });
  view.rerender(
    <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
  );
  expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe('2');
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
  );
  expect(mockConfirm).not.toHaveBeenCalled();
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
});

it.each([
  ['Max', '10'],
  ['50%', '5'],
])(
  'keeps a %s choice made before decimals arrive and cancels automatic submission',
  (label, expected) => {
    const onAutoSubmit = jest.fn();
    const view = render(
      <ManagePosition {...props} onAutoSubmit={onAutoSubmit} />,
    );
    fireEvent.click(screen.getByText(label));
    view.rerender(
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
    );
    expect((screen.getByLabelText('amount') as HTMLInputElement).value).toBe(
      expected,
    );
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(
      <ManagePosition {...props} decimals={6} onAutoSubmit={onAutoSubmit} />,
    );
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  },
);

it('cancels automatic submission before opening the payment token picker', () => {
  const onAutoSubmit = jest.fn();
  const onTokenSelectorPress = jest.fn();
  const view = render(
    <ManagePosition
      {...props}
      decimals={6}
      onAutoSubmit={onAutoSubmit}
      onTokenSelectorPress={onTokenSelectorPress}
    />,
  );
  fireEvent.click(screen.getByText('Pay with'));
  expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
  expect(onAutoSubmit).toHaveBeenCalledTimes(1);
  mockResult.checkAmountLoading = false;
  mockResult.checkAmountResult = true;
  view.rerender(
    <ManagePosition
      {...props}
      decimals={6}
      onAutoSubmit={onAutoSubmit}
      onTokenSelectorPress={onTokenSelectorPress}
    />,
  );
  expect(mockConfirm).not.toHaveBeenCalled();
});

it.each(['Enter', ' '])(
  'cancels the handoff before opening Pay with using %s',
  (key) => {
    const onAutoSubmit = jest.fn();
    const onTokenSelectorPress = jest.fn();
    const oldKeyHandler = jest.fn(() => {
      onTokenSelectorPress();
    });
    const view = render(
      <ManagePosition
        {...props}
        decimals={6}
        onAutoSubmit={onAutoSubmit}
        onTokenSelectorPress={onTokenSelectorPress}
        payWithTrigger={{ onKeyDown: oldKeyHandler }}
      />,
    );
    fireEvent.keyDown(screen.getByText('Pay with'), { key });
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
    expect(onAutoSubmit.mock.invocationCallOrder[0]).toBeLessThan(
      onTokenSelectorPress.mock.invocationCallOrder[0],
    );
    mockResult.checkAmountLoading = false;
    mockResult.checkAmountResult = true;
    view.rerender(
      <ManagePosition
        {...props}
        decimals={6}
        onAutoSubmit={onAutoSubmit}
        onTokenSelectorPress={onTokenSelectorPress}
        payWithTrigger={{ onKeyDown: oldKeyHandler }}
      />,
    );
    expect(mockConfirm).not.toHaveBeenCalled();
  },
);

it.each(['Enter', ' '])(
  'cancels the handoff using the default Pay with %s shortcut',
  (key) => {
    const onAutoSubmit = jest.fn();
    const onTokenSelectorPress = jest.fn();
    render(
      <ManagePosition
        {...props}
        decimals={6}
        onAutoSubmit={onAutoSubmit}
        onTokenSelectorPress={onTokenSelectorPress}
      />,
    );
    fireEvent.keyDown(screen.getByText('Pay with'), { key });
    expect(onAutoSubmit).toHaveBeenCalledTimes(1);
    expect(onTokenSelectorPress).toHaveBeenCalledTimes(1);
    expect(onAutoSubmit.mock.invocationCallOrder[0]).toBeLessThan(
      onTokenSelectorPress.mock.invocationCallOrder[0],
    );
  },
);
