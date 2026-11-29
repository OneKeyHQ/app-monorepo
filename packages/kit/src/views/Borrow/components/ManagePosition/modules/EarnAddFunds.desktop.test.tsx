/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { EarnAddFunds } from './EarnAddFunds.desktop';

import type { IEarnAddFundsProps } from './EarnAddFunds';

let mockVersion = 1;
let mockAccountId = 'account-a';
let mockLoading = false;
let mockError = false;
let mockGuard:
  | {
      isCurrent: () => boolean;
      verifyCurrent: () => Promise<boolean>;
      walletId: string;
      walletType?: string;
    }
  | undefined;
const mockRefresh = jest.fn();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: (_: unknown, values?: { amount?: string }) =>
      values?.amount ?? 'Retry',
  }),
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
  YStack: ({ children, id }: { children: ReactNode; id: string }) => (
    <div id={id}>{children}</div>
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Earn/hooks/useEarnSelectorRevision.desktop',
  () => ({
    useEarnSelectorRevision: () => {
      const version = mockVersion;
      return {
        version,
        isAligned: true,
        isCurrent: () => mockVersion === version,
        captured: {
          selected: { walletId: 'wallet-a' },
          active: { ready: true, wallet: { id: 'wallet-a', type: 'hd' } },
        },
      };
    },
  }),
);
jest.mock('@onekeyhq/kit/src/views/Staking/hooks/useEarnAccount', () => ({
  useEarnAccount: () => ({
    earnAccount: {
      accountId: mockAccountId,
      networkId: 'evm--1',
      walletId: 'wallet-a',
    },
    isLoading: mockLoading,
    isError: mockError,
    refreshAccount: mockRefresh,
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/EarnFormFooter', () => ({
  EarnFormFooter: ({
    extraContent,
    confirmText,
    confirmButtonProps,
  }: {
    extraContent: ReactNode;
    confirmText: string;
    confirmButtonProps: {
      disabled: boolean;
      onPress: () => void;
      'aria-expanded': boolean;
      'aria-controls': string;
    };
  }) => (
    <>
      {extraContent}
      <button
        type="button"
        disabled={confirmButtonProps.disabled}
        onClick={confirmButtonProps.onPress}
        aria-expanded={confirmButtonProps['aria-expanded']}
        aria-controls={confirmButtonProps['aria-controls']}
      >
        {confirmText}
      </button>
    </>
  ),
}));
jest.mock('@onekeyhq/kit/src/views/Staking/components/TradeOrBuy', () => ({
  TradeOrBuy: ({ actionGuard }: { actionGuard: typeof mockGuard }) => {
    mockGuard = actionGuard;
    return <button type="button">Trade</button>;
  },
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/hooks/useCommittedEarnScopeGuard',
  () => {
    const React = jest.requireActual<typeof import('react')>('react');
    return {
      useCommittedEarnScopeGuard: (key: string) => {
        const current = React.useRef(key);
        current.current = key;
        return React.useMemo(
          () => ({ isCurrent: () => current.current === key }),
          [key],
        );
      },
    };
  },
);

const props: IEarnAddFundsProps = {
  accountId: 'account-a',
  networkId: 'evm--1',
  token: {
    name: 'USD Coin',
    symbol: 'USDC',
    address: '0xtoken',
    decimals: 6,
    isNative: false,
    networkId: 'evm--1',
  },
  shortfall: '0.9',
};

beforeEach(() => {
  mockVersion = 1;
  mockAccountId = 'account-a';
  mockLoading = false;
  mockError = false;
  mockGuard = undefined;
  mockRefresh.mockReset();
});

it('expands the existing options and invalidates old actions on collapse and reopen', () => {
  render(<EarnAddFunds {...props} />);
  const button = screen.getByRole('button', { name: '0.9 USDC' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(
    document.getElementById(button.getAttribute('aria-controls') ?? ''),
  ).toBeTruthy();
  fireEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByRole('button', { name: 'Trade' })).toBeTruthy();
  const oldGuard = mockGuard;
  expect(oldGuard?.isCurrent()).toBe(true);
  expect(oldGuard?.walletId).toBe('wallet-a');
  expect(oldGuard?.walletType).toBe('hd');
  fireEvent.click(button);
  expect(screen.queryByRole('button', { name: 'Trade' })).toBeNull();
  expect(oldGuard?.isCurrent()).toBe(false);
  fireEvent.click(button);
  expect(mockGuard?.isCurrent()).toBe(true);
  expect(oldGuard?.isCurrent()).toBe(false);
});

it('invalidates a pending owner verification after account selection changes', async () => {
  let finish: ((valid: boolean) => void) | undefined;
  const verifyCurrent = jest.fn(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(
    <EarnAddFunds
      {...props}
      ownerCapability={{ isCurrent: () => true, verifyCurrent }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '0.9 USDC' }));
  const pending = mockGuard?.verifyCurrent();
  act(() => {
    mockVersion += 1;
    view.rerender(
      <EarnAddFunds
        {...props}
        ownerCapability={{ isCurrent: () => true, verifyCurrent }}
      />,
    );
    finish?.(true);
  });
  await expect(pending).resolves.toBe(false);
  expect(screen.queryByRole('button', { name: 'Trade' })).toBeNull();
});

it('does not revive an old action when the options close and reopen during verification', async () => {
  const result = Promise.withResolvers<boolean>();
  const view = render(
    <EarnAddFunds
      {...props}
      ownerCapability={{
        isCurrent: () => true,
        verifyCurrent: () => result.promise,
      }}
    />,
  );
  const button = screen.getByRole('button', { name: '0.9 USDC' });
  fireEvent.click(button);
  const oldRequest = mockGuard?.verifyCurrent();
  fireEvent.click(button);
  fireEvent.click(button);
  result.resolve(true);
  await expect(oldRequest).resolves.toBe(false);
  expect(screen.getByRole('button', { name: 'Trade' })).toBeTruthy();
  view.unmount();
});

it('does not enable funding for an unresolved or different account', () => {
  mockAccountId = 'account-b';
  const view = render(<EarnAddFunds {...props} />);
  const button = screen.getByRole('button', { name: '0.9 USDC' });
  expect(button.hasAttribute('disabled')).toBe(true);
  mockAccountId = 'account-a';
  mockLoading = true;
  view.rerender(<EarnAddFunds {...props} />);
  expect(button.hasAttribute('disabled')).toBe(true);
  mockLoading = false;
  view.rerender(<EarnAddFunds {...props} />);
  expect(button.hasAttribute('disabled')).toBe(false);
});
