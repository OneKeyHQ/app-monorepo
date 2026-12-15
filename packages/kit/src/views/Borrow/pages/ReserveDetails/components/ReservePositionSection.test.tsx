/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';
import BigNumber from 'bignumber.js';

import type { IEarnPositionTotalEarned } from '@onekeyhq/kit/src/views/Earn/hooks/usePortfolioEarnings';

import { ReservePositionSection } from './ReservePositionSection';

import type { IReservePositionRow } from '../hooks/useReserveAccountPosition';

let mockHideValue = false;
let mockHasHistory = true;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: new Proxy({}, { get: (_target, property) => property }),
}));
jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
  }: {
    children?: ReactNode;
    testID?: string;
  }) => <div data-testid={testID}>{children}</div>;
  return {
    Button: ({
      children,
      testID,
      disabled,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      disabled?: boolean;
      onPress?: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Icon: () => null,
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  useCurrency: () => ({ symbol: '$' }),
}));
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/desktopHome/earnDesktopPressable',
  () => ({ buildKeyboardPressProps: () => ({}) }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/EarnTotalEarned/earnTotalEarned.utils',
  () => ({
    hasEarnTotalEarnedHistory: () => mockHasHistory,
    isEarnTotalEarnedDataUsable: () => true,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/EarnTotalEarned/EarnTotalEarnedValue',
  () => ({
    EarnTotalEarnedValue: ({
      value,
      testID,
    }: {
      value: string;
      testID?: string;
    }) => <span data-testid={testID}>{value}</span>,
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/EarnTotalEarned/EarnTotalEarnedWindow',
  () => ({
    EarnTotalEarnedWindow: ({
      children,
      syncing,
    }: {
      children?: ReactNode;
      syncing?: boolean;
    }) => (
      <div data-testid="total-earned-window" data-syncing={String(syncing)}>
        {children}
      </div>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({
    DottedUnderlineText: ({ children }: { children?: ReactNode }) => (
      <span data-testid="dotted-label">{children}</span>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({ text }: { text?: { text?: string } }) => (
      <span>{text?.text}</span>
    ),
  }),
);
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useSettingsValuePersistAtom: () => [{ hideValue: mockHideValue }],
}));
jest.mock('../../../components/borrowBalance.utils', () => ({
  getBorrowBalanceRawAmount: (balance: { amount?: string }) => balance.amount,
}));
jest.mock('./reservePosition.utils', () => ({
  estimateReserveEarnings24h: () => new BigNumber('0.0007'),
}));

const supplied = {
  token: { symbol: 'USDC', logoURI: 'usdc.png' },
  balance: { amount: '2.9128', fiatValue: '2.91' },
  apy: '2.55',
} as unknown as IReservePositionRow;
const totalEarned = {
  value: '0.0214',
  syncing: false,
  data: { unit: { tokenSymbol: 'USDC' } },
} as unknown as IEarnPositionTotalEarned;

const renderSection = (
  props: Partial<Parameters<typeof ReservePositionSection>[0]> = {},
) =>
  render(
    <ReservePositionSection
      isWide={false}
      networkId="evm--1"
      supplied={supplied}
      onOpenPortfolio={() => undefined}
      {...props}
    />,
  );

beforeEach(() => {
  mockHideValue = false;
  mockHasHistory = true;
});

// 12-06 state A: until the server counts the supply, a day's estimate
it('keeps the 24h estimate without a Total earned figure', () => {
  renderSection();
  expect(screen.getByTestId('borrow-reserve-position-24h')).toBeTruthy();
  expect(
    screen.queryByTestId('borrow-reserve-position-total-earned'),
  ).toBeNull();
});

// State B (P295's cells, as the vault page's): Total earned in the 24h
// cell's place, never both, its periods a press away
it('puts Total earned in the 24h estimate’s place once the server counts it', () => {
  renderSection({ totalEarned });
  expect(screen.queryByTestId('borrow-reserve-position-24h')).toBeNull();
  const cell = screen.getByTestId('borrow-reserve-position-total-earned');
  expect(cell.textContent).toContain('earn_referral_total_earned');
  expect(
    screen.getByTestId('borrow-reserve-position-total-earned-value')
      .textContent,
  ).toBe('0.0214');
  expect(screen.getByTestId('total-earned-window')).toBeTruthy();
  expect(screen.getByTestId('dotted-label').textContent).toBe(
    'earn_referral_total_earned',
  );
});

it('opens nothing for a supply that has earned nothing yet, or while amounts are hidden', () => {
  mockHasHistory = false;
  const { unmount } = renderSection({ totalEarned });
  expect(screen.queryByTestId('total-earned-window')).toBeNull();
  expect(screen.queryByTestId('dotted-label')).toBeNull();
  unmount();

  mockHasHistory = true;
  mockHideValue = true;
  renderSection({ totalEarned });
  expect(screen.queryByTestId('total-earned-window')).toBeNull();
});

it('says why a syncing figure waits (D833)', () => {
  mockHideValue = true;
  renderSection({ totalEarned: { ...totalEarned, syncing: true } });
  expect(
    screen.getByTestId('total-earned-window').getAttribute('data-syncing'),
  ).toBe('true');
});

it('leads with the Health Factor alone where a loan rides on the supply', () => {
  renderSection({ totalEarned, health: { text: '1.78' } });
  expect(screen.getByTestId('borrow-reserve-position-health')).toBeTruthy();
  expect(
    screen.queryByTestId('borrow-reserve-position-total-earned'),
  ).toBeNull();
  expect(screen.queryByTestId('borrow-reserve-position-24h')).toBeNull();
});

// 12-11: a holding's way out stands on its own row, as a vault page's and My
// portfolio's do, and opens its window; none where the account holds none
describe("the wide page's ways out", () => {
  const borrowed = {
    token: { symbol: 'USDC', logoURI: 'usdc.png' },
    balance: { amount: '0.9138', fiatValue: '0.91' },
  } as unknown as IReservePositionRow;
  const exit = (action: 'withdraw' | 'repay', isDisabled = false) => ({
    action,
    isPrimary: false,
    isDisabled,
  });

  it('puts Withdraw on what is supplied and Repay on what is borrowed', () => {
    const onAction = jest.fn();
    renderSection({
      isWide: true,
      borrowed,
      exits: { withdraw: exit('withdraw'), repay: exit('repay') },
      onAction,
    });
    fireEvent.click(screen.getByTestId('borrow-reserve-withdraw'));
    expect(onAction).toHaveBeenLastCalledWith('withdraw');
    fireEvent.click(screen.getByTestId('borrow-reserve-repay'));
    expect(onAction).toHaveBeenLastCalledWith('repay');
    expect(screen.getByTestId('borrow-reserve-withdraw').textContent).toBe(
      'global_withdraw',
    );
    expect(screen.getByTestId('borrow-reserve-repay').textContent).toBe(
      'defi_repay',
    );
  });

  it('shows only the way out the account has, held off where the window cannot open', () => {
    const onAction = jest.fn();
    renderSection({
      isWide: true,
      exits: { withdraw: exit('withdraw', true) },
      onAction,
    });
    const withdraw = screen.getByTestId<HTMLButtonElement>(
      'borrow-reserve-withdraw',
    );
    expect(withdraw.disabled).toBe(true);
    expect(screen.queryByTestId('borrow-reserve-repay')).toBeNull();
  });

  it('keeps the narrow page free of them: its foot holds the buttons', () => {
    renderSection({
      borrowed,
      exits: { withdraw: exit('withdraw'), repay: exit('repay') },
      onAction: jest.fn(),
    });
    expect(screen.queryByTestId('borrow-reserve-withdraw')).toBeNull();
    expect(screen.queryByTestId('borrow-reserve-repay')).toBeNull();
  });
});
