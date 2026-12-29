/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import type { IBorrowReserveDetail } from '@onekeyhq/shared/types/staking';

import { ReserveSideRail } from './ReserveSideRail';

import type { IReserveSideButtons } from './reserveFormSides';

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
      variant,
      onPress,
    }: {
      children?: ReactNode;
      testID?: string;
      disabled?: boolean;
      variant?: string;
      onPress?: () => void;
    }) => (
      <button
        type="button"
        data-testid={testID}
        data-variant={variant}
        disabled={disabled}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    SizableText: ({ children }: { children?: ReactNode }) => (
      <span>{children}</span>
    ),
    XStack: Box,
    YStack: Box,
  };
});
jest.mock('@onekeyhq/kit/src/components/NumberSizeableTextWrapper', () => ({
  __esModule: true,
  default: ({
    children,
    formatterOptions,
  }: {
    children?: ReactNode;
    formatterOptions?: { tokenSymbol?: string };
  }) => (
    <span>
      {children} {formatterOptions?.tokenSymbol}
    </span>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({ text }: { text?: { text?: string } }) => (
      <span>{text?.text}</span>
    ),
  }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnTooltip',
  () => ({ EarnTooltip: () => null }),
);
jest.mock('../hooks/useBorrowChartData', () => ({
  useApyLabels: () => ({
    supplyApyLabel: 'Supply APY',
    borrowApyLabel: 'Borrow APY',
  }),
}));

const sides: IReserveSideButtons[] = [
  {
    side: 'supply',
    exit: { action: 'withdraw', isPrimary: false, isDisabled: false },
    main: { action: 'supply', isPrimary: true, isDisabled: false },
  },
  {
    side: 'borrow',
    exit: { action: 'repay', isPrimary: false, isDisabled: false },
    main: { action: 'borrow', isPrimary: false, isDisabled: false },
  },
];
const userInfo = {
  walletBalance: {
    title: { text: '2.863946 USDT' },
    description: { text: '$2.86' },
    button: {
      type: 'supply',
      disabled: false,
      text: { text: 'Supply' },
      data: { balance: '2.863946' },
    },
  },
  availableBorrowBalance: {
    title: { text: '0.5286 USDT' },
    description: { text: '$0.52' },
  },
  suppliedBalance: { title: { text: '0 USDT' } },
  borrowedBalance: { title: { text: '0 USDT' } },
} as unknown as IBorrowReserveDetail['userInfo'];

const renderRail = (
  props: Partial<Parameters<typeof ReserveSideRail>[0]> = {},
) => {
  const onAction = jest.fn();
  render(
    <ReserveSideRail
      sides={sides}
      rates={{ supply: '3.06', borrow: '4.18' }}
      userInfo={userInfo}
      symbol="USDT"
      onAction={onAction}
      {...props}
    />,
  );
  return onAction;
};

// 12-11: each way in stands under what it spends, so the balance is there
// before anything is supplied
it('shows the wallet balance over Supply and what may be borrowed over Borrow', () => {
  const onAction = renderRail();
  expect(screen.getByTestId('borrow-reserve-supply-side').textContent).toBe(
    'Supply APY3.06%global_wallet_balance2.863946 USDTdefi_supply',
  );
  // The server's own words where it sends no raw amount
  expect(screen.getByTestId('borrow-reserve-borrow-side').textContent).toBe(
    'Borrow APY4.18%defi_available_to_borrow0.5286 USDTglobal_borrow',
  );
  fireEvent.click(screen.getByTestId('borrow-reserve-supply'));
  expect(onAction).toHaveBeenLastCalledWith('supply');
  fireEvent.click(screen.getByTestId('borrow-reserve-borrow'));
  expect(onAction).toHaveBeenLastCalledWith('borrow');
});

it('holds no way out: Withdraw and Repay stand on the rows of Your position', () => {
  renderRail();
  expect(screen.queryByTestId('borrow-reserve-withdraw')).toBeNull();
  expect(screen.queryByTestId('borrow-reserve-repay')).toBeNull();
});

it('keeps the rates and the buttons for a guest, with no balance to show', () => {
  renderRail({ userInfo: undefined });
  expect(screen.queryByTestId('borrow-reserve-supply-balance')).toBeNull();
  expect(screen.getByTestId('borrow-reserve-supply-side').textContent).toBe(
    'Supply APY3.06%defi_supply',
  );
  expect(
    screen.getByTestId('borrow-reserve-supply').getAttribute('data-variant'),
  ).toBe('primary');
});
