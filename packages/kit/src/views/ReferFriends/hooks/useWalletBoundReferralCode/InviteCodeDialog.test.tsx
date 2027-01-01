/**
 * @jest-environment jsdom
 */
/* eslint-disable import/first */

import type { ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';

import { InviteCodeDialog } from './InviteCodeDialog';

import type { IReferralCodeWalletInfo } from './types';
import type { IWalletWithReferralBindStatus } from './useFetchWalletsWithBoundStatus';

type ISelectItem = {
  value: string;
  disabled?: boolean;
};

type ISelectProps = {
  onChange?: (value: string) => void;
  items: ISelectItem[];
  value?: string;
};

type IFooterProps = {
  confirmButtonProps?: {
    disabled?: boolean;
  };
  onConfirm?: (params: { preventClose?: () => void }) => Promise<void>;
};

const mockForm = {
  getValues: jest.fn((name?: string) => (name ? '' : { referralCode: '' })),
  setValue: jest.fn(),
  watch: jest.fn(() => ({
    unsubscribe: jest.fn(),
  })),
  trigger: jest.fn(async () => true),
  setError: jest.fn(),
};

const mockInviteCodeDialogBag = globalThis as typeof globalThis & {
  __inviteCodeDialog?: {
    fetchReturn: {
      walletsWithStatus: IWalletWithReferralBindStatus[] | undefined;
      isLoading: boolean;
      refreshWalletsWithStatus?: (config?: {
        alwaysSetState?: boolean;
      }) => Promise<void>;
    };
    addEvmAddressFooterProps?: {
      wallet: IDBWallet;
      onCreated: () => Promise<unknown>;
    };
    selectProps?: ISelectProps;
    footerProps?: IFooterProps;
  };
};

function getMockBag() {
  if (!mockInviteCodeDialogBag.__inviteCodeDialog) {
    mockInviteCodeDialogBag.__inviteCodeDialog = {
      fetchReturn: {
        walletsWithStatus: [],
        isLoading: false,
      },
    };
  }
  return mockInviteCodeDialogBag.__inviteCodeDialog;
}

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  const Form = ({ children }: { children?: ReactNode }) => (
    <form>{children}</form>
  );
  (Form as any).Field = ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  );

  return {
    __esModule: true,
    Dialog: {
      Footer: (props: IFooterProps) => {
        getMockBag().footerProps = props;
        return (
          <button
            data-testid="confirm-button"
            disabled={props.confirmButtonProps?.disabled}
            type="button"
          >
            confirm
          </button>
        );
      },
    },
    Form,
    Icon: () => <span />,
    Input: () => <input />,
    Select: (props: ISelectProps) => {
      getMockBag().selectProps = props;
      return <div data-testid="wallet-select" />;
    },
    SizableText: ({ children }: { children?: ReactNode }) => (
      <div>{children}</div>
    ),
    Spinner: () => <div data-testid="spinner" />,
    XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
    useForm: () => mockForm,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      getCachedInviteCode: jest.fn(async () => undefined),
      setCachedInviteCode: jest.fn(async () => undefined),
      getInstallReferralAutoFill: jest.fn(async () => ({
        code: undefined,
        isCaptureResolved: true,
      })),
      consumeInstallReferralIfBound: jest.fn(async () => false),
      getPostConfig: jest.fn(async () => undefined),
      fetchPostConfig: jest.fn(async () => undefined),
    },
  },
}));

jest.mock('@onekeyhq/kit/src/components/WalletAvatar/WalletAvatar', () => ({
  WalletAvatar: () => <div data-testid="wallet-avatar" />,
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({
    result: null,
    isLoading: false,
  }),
}));

jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: () => ({
    navigationToMessageConfirmAsync: jest.fn(),
  }),
}));

jest.mock('./AllWalletsBoundEmpty', () => ({
  AllWalletsBoundEmpty: () => <div data-testid="all-bound" />,
  AllWalletsUnavailableEmpty: () => <div data-testid="all-unavailable" />,
}));

jest.mock('./NoWalletEmpty', () => ({
  NoWalletEmpty: () => <div data-testid="no-wallet" />,
}));

jest.mock('./useFetchWalletsWithBoundStatus', () => ({
  useFetchWalletsWithBoundStatus: () => getMockBag().fetchReturn,
}));

jest.mock('./AddEvmAddressFooter', () => ({
  AddEvmAddressFooter: (props: {
    wallet: IDBWallet;
    onCreated: () => Promise<unknown>;
  }) => {
    getMockBag().addEvmAddressFooterProps = props;
    return <div data-testid="add-evm-address-footer" />;
  },
}));

function createWalletInfo(wallet: IDBWallet): IReferralCodeWalletInfo {
  return {
    wallet,
    walletId: wallet.id,
    networkId: 'evm--1',
    accountId: `${wallet.id}--m/44'/60'/0'/0/0`,
    address: `0x${wallet.id}`,
    isBtcOnlyWallet: false,
  };
}

function createWallet(id: string, name = id): IDBWallet {
  return {
    id,
    name,
  } as IDBWallet;
}

describe('InviteCodeDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockForm.getValues.mockImplementation(((name?: string) =>
      name ? '' : { referralCode: '' }) as never);
    mockInviteCodeDialogBag.__inviteCodeDialog = {
      fetchReturn: {
        walletsWithStatus: [],
        isLoading: false,
      },
    };
  });

  it('disables unknown wallet rows and the apply action', () => {
    const unknownWallet = createWallet('hd-unknown', 'Unknown Wallet');
    const bindableWallet = createWallet('hd-bindable', 'Bindable Wallet');

    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: unknownWallet,
          walletInfo: createWalletInfo(unknownWallet),
          isBound: false,
          status: 'unknown',
        },
        {
          wallet: bindableWallet,
          walletInfo: createWalletInfo(bindableWallet),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
      ],
    };

    render(
      <InviteCodeDialog
        wallet={unknownWallet}
        confirmBindReferralCode={jest.fn()}
      />,
    );

    expect(getMockBag().selectProps?.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          value: 'hd-unknown',
          disabled: true,
        }),
        expect.objectContaining({
          value: 'hd-bindable',
          disabled: false,
        }),
      ]),
    );
    expect(getMockBag().footerProps?.confirmButtonProps?.disabled).toBe(true);
    const confirmButton = screen.getByTestId(
      'confirm-button',
    ) as HTMLButtonElement;
    expect(confirmButton.disabled).toBe(true);
  });

  it('treats all unknown wallets as unavailable', () => {
    const unknownWallet = createWallet('hd-unknown', 'Unknown Wallet');

    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: unknownWallet,
          walletInfo: createWalletInfo(unknownWallet),
          isBound: false,
          status: 'unknown',
        },
      ],
    };

    render(
      <InviteCodeDialog
        wallet={unknownWallet}
        confirmBindReferralCode={jest.fn()}
      />,
    );

    expect(screen.getByTestId('all-unavailable')).toBeTruthy();
    expect(getMockBag().selectProps).toBeUndefined();
  });

  // A Ledger with only Bitcoin is not past the 14-day window: keep the form
  // and say it needs an EVM address instead of the "not applicable" empty state.
  it('keeps the form for a wallet that only needs an EVM address', () => {
    const ledger = createWallet('hw-ledger', 'Ledger');
    const refreshWalletsWithStatus = jest.fn(async () => {});
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        { wallet: ledger, isBound: false, status: 'noAddress' },
      ],
      refreshWalletsWithStatus,
    };

    render(<InviteCodeDialog confirmBindReferralCode={jest.fn()} />);

    expect(screen.queryByTestId('all-unavailable')).toBeNull();
    expect(getMockBag().selectProps?.value).toBe('hw-ledger');
    expect(getMockBag().selectProps?.items).toEqual([
      expect.objectContaining({
        value: 'hw-ledger',
        description: 'wallet.no_address',
        // Selectable, so its "add the address" button can be reached.
        disabled: false,
      }),
    ]);
    expect(screen.getByTestId('add-evm-address-footer')).toBeTruthy();
    expect(getMockBag().addEvmAddressFooterProps?.wallet).toBe(ledger);
    // The primary button is the next step: no disabled Apply next to it.
    expect(screen.queryByTestId('confirm-button')).toBeNull();
    // Each field keeps its label: "Bind to" and "Code".
    expect(screen.getByText('referral.apply_referral_code_code')).toBeTruthy();

    // Adding the address re-reads the list, so the wallet can bind.
    void getMockBag().addEvmAddressFooterProps?.onCreated();
    expect(refreshWalletsWithStatus).toHaveBeenCalledWith({
      alwaysSetState: true,
    });
  });

  // Opened from the wallet menu on a wallet that only needs an address: once
  // it is added, Apply signs with the account the list was re-read for.
  it('binds with the new EVM account once the address was added', async () => {
    const ledger = createWallet('hw-ledger', 'Ledger');
    const confirmBindReferralCode = jest.fn(async () => {});
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        { wallet: ledger, isBound: false, status: 'noAddress' },
      ],
    };
    const { rerender } = render(
      <InviteCodeDialog
        wallet={ledger}
        confirmBindReferralCode={confirmBindReferralCode}
      />,
    );
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: ledger,
          walletInfo: createWalletInfo(ledger),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
      ],
    };
    rerender(
      <InviteCodeDialog
        wallet={ledger}
        confirmBindReferralCode={confirmBindReferralCode}
      />,
    );
    expect(getMockBag().footerProps?.confirmButtonProps?.disabled).toBe(false);

    mockForm.getValues.mockImplementation(((name?: string) =>
      name ? 'CODE42' : { referralCode: 'CODE42' }) as never);
    await getMockBag().footerProps?.onConfirm?.({});
    expect(confirmBindReferralCode).toHaveBeenCalledWith(
      expect.objectContaining({
        referralCode: 'CODE42',
        walletInfo: createWalletInfo(ledger),
      }),
    );
  });

  it.each([
    ['the active wallet when it can still bind', 'hd-active', 'hd-active'],
    ['the first bindable wallet otherwise', 'hd-bound', 'hd-first'],
    ['the first bindable wallet without a preference', undefined, 'hd-first'],
  ])('opens without a wallet on %s', (_case, preferredWalletId, expected) => {
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: createWallet('hd-bound'),
          walletInfo: createWalletInfo(createWallet('hd-bound')),
          isBound: true,
          status: 'bound',
        },
        {
          wallet: createWallet('hd-first'),
          walletInfo: createWalletInfo(createWallet('hd-first')),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
        {
          wallet: createWallet('hd-active'),
          walletInfo: createWalletInfo(createWallet('hd-active')),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
      ],
    };

    render(
      <InviteCodeDialog
        preferredWalletId={preferredWalletId}
        confirmBindReferralCode={jest.fn()}
      />,
    );

    expect(getMockBag().selectProps?.value).toBe(expected);
  });

  // Perks opens the dialog on the active wallet: one that only needs an
  // address stays selected, not swapped for another wallet that can bind.
  it('keeps a preferred wallet that only needs an EVM address', () => {
    const ledger = createWallet('hw-ledger', 'Ledger');
    const hd = createWallet('hd-1', 'HD');
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: hd,
          walletInfo: createWalletInfo(hd),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
        { wallet: ledger, isBound: false, status: 'noAddress' },
      ],
    };

    render(
      <InviteCodeDialog
        preferredWalletId="hw-ledger"
        confirmBindReferralCode={jest.fn()}
      />,
    );

    expect(getMockBag().selectProps?.value).toBe('hw-ledger');
    expect(getMockBag().addEvmAddressFooterProps?.wallet).toBe(ledger);
    expect(screen.queryByTestId('confirm-button')).toBeNull();
  });

  // The wallet the dialog opened with is no longer in the list (e.g. a Bot
  // Wallet deactivated by sync): nothing may sign in its place.
  it('does not sign when the selected wallet left the list', async () => {
    const bot = createWallet('hd-bot', 'Bot');
    const other = createWallet('hd-other', 'Other');
    const confirmBindReferralCode = jest.fn(async () => {});
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: other,
          walletInfo: createWalletInfo(other),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
      ],
    };

    render(
      <InviteCodeDialog
        wallet={bot}
        confirmBindReferralCode={confirmBindReferralCode}
      />,
    );

    expect(getMockBag().footerProps?.confirmButtonProps?.disabled).toBe(true);
    mockForm.getValues.mockImplementation(((name?: string) =>
      name ? 'CODE42' : { referralCode: 'CODE42' }) as never);
    const preventClose = jest.fn();
    await getMockBag().footerProps?.onConfirm?.({ preventClose });
    expect(confirmBindReferralCode).not.toHaveBeenCalled();
    expect(preventClose).toHaveBeenCalled();
  });

  // Apply signs with the account of the row picked right now.
  it('signs with the selected bindable row', async () => {
    const hd = createWallet('hd-1', 'HD');
    const ledger = createWallet('hw-ledger', 'Ledger');
    const confirmBindReferralCode = jest.fn(async () => {});
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: hd,
          walletInfo: createWalletInfo(hd),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
        {
          wallet: ledger,
          walletInfo: createWalletInfo(ledger),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
      ],
    };

    render(
      <InviteCodeDialog
        wallet={ledger}
        confirmBindReferralCode={confirmBindReferralCode}
      />,
    );

    mockForm.getValues.mockImplementation(((name?: string) =>
      name ? 'CODE42' : { referralCode: 'CODE42' }) as never);
    await getMockBag().footerProps?.onConfirm?.({});
    expect(confirmBindReferralCode).toHaveBeenCalledWith(
      expect.objectContaining({ walletInfo: createWalletInfo(ledger) }),
    );
  });

  // The address just added turns out to be bound already (same seed bound
  // elsewhere): the dialog stays on that wallet, not on another that can bind.
  it('stays on the wallet whose address was just added', async () => {
    const ledger = createWallet('hw-ledger', 'Ledger');
    const hd = createWallet('hd-1', 'HD');
    const hdRow = {
      wallet: hd,
      walletInfo: createWalletInfo(hd),
      isBound: false,
      bindable: true,
      status: 'bindable' as const,
    };
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        hdRow,
        { wallet: ledger, isBound: false, status: 'noAddress' },
      ],
      refreshWalletsWithStatus: jest.fn(async () => {}),
    };
    const { rerender } = render(
      <InviteCodeDialog
        preferredWalletId="hw-ledger"
        confirmBindReferralCode={jest.fn()}
      />,
    );

    await act(async () => {
      await getMockBag().addEvmAddressFooterProps?.onCreated();
    });
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        hdRow,
        {
          wallet: ledger,
          walletInfo: createWalletInfo(ledger),
          isBound: true,
          status: 'bound',
        },
      ],
    };
    rerender(
      <InviteCodeDialog
        preferredWalletId="hw-ledger"
        confirmBindReferralCode={jest.fn()}
      />,
    );

    expect(getMockBag().selectProps?.value).toBe('hw-ledger');
    expect(getMockBag().footerProps?.confirmButtonProps?.disabled).toBe(true);
  });

  it('keeps the wallet picked while another one got its address', async () => {
    const ledger = createWallet('hw-ledger', 'Ledger');
    const hd = createWallet('hd-1', 'HD');
    const refreshWalletsWithStatus = jest.fn(async () => {});
    getMockBag().fetchReturn = {
      isLoading: false,
      walletsWithStatus: [
        {
          wallet: hd,
          walletInfo: createWalletInfo(hd),
          isBound: false,
          bindable: true,
          status: 'bindable',
        },
        { wallet: ledger, isBound: false, status: 'noAddress' },
      ],
      refreshWalletsWithStatus,
    };
    render(
      <InviteCodeDialog wallet={ledger} confirmBindReferralCode={jest.fn()} />,
    );
    const onCreated = getMockBag().addEvmAddressFooterProps?.onCreated;
    act(() => {
      getMockBag().selectProps?.onChange?.('hd-1');
    });

    await act(async () => {
      await onCreated?.();
    });

    expect(getMockBag().selectProps?.value).toBe('hd-1');
    expect(refreshWalletsWithStatus).toHaveBeenCalledTimes(1);
  });
});
