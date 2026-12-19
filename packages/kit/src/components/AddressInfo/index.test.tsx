/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { AddressInfo, SwitchHomeAccountButton } from '.';

import { act, render, screen } from '@testing-library/react';

import { buildAddressMapInfoKey } from '@onekeyhq/shared/src/utils/historyUtils';

const mockConfirmAccountSelect = jest.fn(async (_params: unknown) => false);
const mockToastError = jest.fn();
const mockNavigation = {
  navigate: jest.fn(),
  popStack: jest.fn(),
};
let capturedPress: (() => void | Promise<void>) | undefined;
let capturedConfirm: (() => void | Promise<void>) | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: () => '' }),
}));

jest.mock('@onekeyhq/components', () => ({
  Badge: ({ children }: { children?: ReactNode }) => children ?? null,
  Dialog: {
    show: ({ onConfirm }: { onConfirm?: () => void | Promise<void> }) => {
      capturedConfirm = onConfirm;
    },
  },
  Stack: ({
    children,
    onPress,
  }: {
    children?: ReactNode;
    onPress?: () => void | Promise<void>;
  }) => {
    capturedPress = onPress;
    return children ?? null;
  },
  Toast: {
    error: (params: unknown) => {
      mockToastError(params);
    },
  },
  XStack: ({
    children,
    width,
    justifyContent,
    flex,
  }: {
    children?: ReactNode;
    width?: string;
    justifyContent?: string;
    flex?: number;
  }) => (
    <div
      data-testid="address-names"
      data-width={width}
      data-justify={justifyContent}
      data-flex={flex}
    >
      {children}
    </div>
  ),
}));

jest.mock('../../background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getDBAccountSafe: async () => ({ id: 'account-1' }),
      getIndexedAccountByAccount: async () => ({ id: 'hd-1--0' }),
      getIndexedAccountSafe: async () => undefined,
    },
  },
}));

jest.mock('../../hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => mockNavigation,
}));

jest.mock('../../hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));

jest.mock('../../states/jotai/contexts/accountSelector/actions', () => ({
  useAccountSelectorActions: () => ({
    current: {
      confirmAccountSelect: (params: unknown) =>
        mockConfirmAccountSelect(params),
    },
  }),
}));

jest.mock('../AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) =>
    children ?? null,
}));

jest.mock('../AddressBadge', () => ({ AddressBadge: () => null }));

describe('SwitchHomeAccountButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    capturedPress = undefined;
    capturedConfirm = undefined;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('silently aborts when a superseded account selection returns false', async () => {
    render(
      <SwitchHomeAccountButton
        accountId="account-1"
        walletAccountName="Account 1"
      >
        account
      </SwitchHomeAccountButton>,
    );

    await act(async () => {
      await capturedPress?.();
      await capturedConfirm?.();
      jest.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(mockConfirmAccountSelect).toHaveBeenCalledTimes(1);
    expect(mockConfirmAccountSelect).toHaveBeenCalledWith(
      expect.objectContaining({ throwOnError: true }),
    );
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('shows an error when account selection throws', async () => {
    mockConfirmAccountSelect.mockRejectedValueOnce(
      new Error('wallet unavailable'),
    );
    render(
      <SwitchHomeAccountButton
        accountId="account-1"
        walletAccountName="Account 1"
      >
        account
      </SwitchHomeAccountButton>,
    );

    await act(async () => {
      await capturedPress?.();
      await capturedConfirm?.();
      jest.advanceTimersByTime(300);
      await Promise.resolve();
    });

    expect(mockToastError).toHaveBeenCalledTimes(1);
  });
});

// OK-69830: under a value at the row's end the names lined up at its left, and a wrapper only as wide as they were
// wrapped the last one on a rounding, where the row had room for it.
describe('AddressInfo alignment', () => {
  const address = '0xb44da22b153b5da1dae9d';
  const networkId = 'evm--42161';
  const addressMap = {
    [buildAddressMapInfoKey({ address, networkId })]: {
      label: 'Binance',
      type: 'default',
      icon: '',
    },
  } as unknown as Parameters<typeof AddressInfo>[0]['addressMap'];

  it('spans the row and lines the names up as the value when told how', () => {
    render(
      <AddressInfo
        address={address}
        networkId={networkId}
        addressMap={addressMap}
        align="flex-end"
      />,
    );
    const names = screen.getByTestId('address-names');
    expect(names.dataset.width).toBe('100%');
    expect(names.dataset.justify).toBe('flex-end');
    expect(names.dataset.flex).toBeUndefined();
  });

  it('keeps its own layout elsewhere', () => {
    render(
      <AddressInfo
        address={address}
        networkId={networkId}
        addressMap={addressMap}
      />,
    );
    const names = screen.getByTestId('address-names');
    expect(names.dataset.flex).toBe('1');
    expect(names.dataset.width).toBeUndefined();
    expect(names.dataset.justify).toBeUndefined();
  });
});
