/** @jest-environment jsdom */
/*
yarn jest packages/kit/src/components/AccountSelector/AccountSelectorTrigger/AccountSelectorRewardPopoverContent.test.tsx
*/
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AccountSelectorRewardPopoverContent from './AccountSelectorRewardPopoverContent';

type IMockWallet = {
  id: string;
  name: string;
  hiddenWallets?: IMockWallet[];
  botWallets?: IMockWallet[];
};

let mockWalletsResult: { wallets: IMockWallet[] } | undefined;
let mockFocusedWallet: string | undefined;
let mockActiveWalletId: string | undefined;
let mockPrepared: { linkNetworkDeriveType?: string } | undefined;
let mockIsLoading: boolean | undefined;
let capturedPrepare: (() => Promise<unknown>) | undefined;
let capturedWalletDetailsProps: Record<string, unknown> | undefined;

const mockRun = jest.fn();
const mockUpdateFocusedWallet = jest.fn(
  async ({ focusedWallet }: { focusedWallet: string | undefined }) => {
    mockFocusedWallet = focusedWallet;
  },
);

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    onPress,
    role,
    'aria-label': label,
  }: {
    children?: ReactNode;
    testID?: string;
    onPress?: () => void;
    role?: string;
    'aria-label'?: string;
  }) => (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div data-testid={testID} role={role} aria-label={label} onClick={onPress}>
      {children}
    </div>
  );
  return {
    Button: Box,
    ButtonFrame: ({
      children,
      testID,
      onPress,
      'aria-label': label,
    }: Parameters<typeof Box>[0]) => (
      <button
        type="button"
        data-testid={testID}
        aria-label={label}
        onClick={onPress}
      >
        {children}
      </button>
    ),
    Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
    ScrollView: Box,
    SizableText: Box,
    Spinner: () => <span data-testid="spinner" />,
    Stack: Box,
    XStack: Box,
    YStack: Box,
  };
});

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceNetwork: {
      getGlobalDeriveTypeOfNetwork: async () => 'default',
    },
  },
}));

jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({
  ListItem: ({
    children,
    testID,
    title,
    onPress,
  }: {
    children?: ReactNode;
    testID?: string;
    title?: string;
    onPress?: () => void;
  }) => (
    <button type="button" data-testid={testID} onClick={onPress}>
      {title}
      {children}
    </button>
  ),
}));

jest.mock('@onekeyhq/kit/src/components/WalletAvatar', () => ({
  WalletAvatar: () => null,
}));

jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (fn: () => Promise<unknown>) => {
    capturedPrepare = fn;
    return { result: mockPrepared, isLoading: mockIsLoading, run: mockRun };
  },
}));

jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useSelectedAccount: () => ({
    selectedAccount: { focusedWallet: mockFocusedWallet },
  }),
}));

jest.mock(
  '@onekeyhq/kit/src/states/jotai/contexts/accountSelector/actions',
  () => {
    const actions = {
      current: {
        updateSelectedAccountFocusedWallet: (params: {
          focusedWallet: string | undefined;
        }) => mockUpdateFocusedWallet(params),
        getActiveAccount: () => ({
          wallet: mockActiveWalletId ? { id: mockActiveWalletId } : undefined,
        }),
      },
    };
    return { useAccountSelectorActions: () => actions };
  },
);

jest.mock(
  '@onekeyhq/kit/src/views/AccountManagerStacks/pages/AccountSelectorStack/WalletDetails',
  () => ({
    WalletDetails: (props: Record<string, unknown>) => {
      capturedWalletDetailsProps = props;
      return <div data-testid="wallet-details" />;
    },
  }),
);

jest.mock(
  '@onekeyhq/kit/src/views/AccountManagerStacks/pages/AccountSelectorStack/WalletList/useAccountSelectorWallets',
  () => ({
    useAccountSelectorWallets: () => ({ walletsResult: mockWalletsResult }),
  }),
);

jest.mock('@onekeyhq/shared/src/utils/accountUtils', () => ({
  __esModule: true,
  default: {
    isWatchingWallet: ({ walletId }: { walletId?: string }) =>
      walletId === 'watching',
  },
}));

const TRON = 'tron--0x2b6653dc';
const closePopover = jest.fn();

function renderContent() {
  return render(
    <AccountSelectorRewardPopoverContent
      num={0}
      linkNetworkId={TRON}
      closePopover={closePopover}
    />,
  );
}

describe('AccountSelectorRewardPopoverContent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockWalletsResult = {
      wallets: [
        {
          id: 'hw-1',
          name: 'Classic',
          hiddenWallets: [{ id: 'hw-1-hidden', name: 'Hidden #1' }],
        },
        {
          id: 'hw-2',
          name: 'Mini',
          hiddenWallets: [{ id: 'hw-2-hidden', name: 'Hidden #1' }],
        },
        { id: 'hd-1', name: 'App wallet' },
        { id: 'watching', name: 'Watchlist' },
      ],
    };
    mockFocusedWallet = 'hd-1';
    mockActiveWalletId = 'hd-1';
    mockPrepared = { linkNetworkDeriveType: 'default' };
    mockIsLoading = false;
    capturedPrepare = undefined;
    capturedWalletDetailsProps = undefined;
  });

  it('lists the accounts of the focused wallet with the linked network as its configuration', () => {
    renderContent();

    expect(
      screen.getByTestId('reward-account-wallet-trigger').textContent,
    ).toBe('App wallet');
    expect(capturedWalletDetailsProps).toMatchObject({
      num: 0,
      variant: 'compact',
      onAccountSelected: closePopover,
      selectorParams: {
        linkNetwork: true,
        linkNetworkId: TRON,
        linkNetworkDeriveType: 'default',
        editable: false,
      },
    });
  });

  it('focuses the wallet of the active account before the list shows', async () => {
    mockPrepared = undefined;
    mockIsLoading = true;
    mockActiveWalletId = 'hw-1';
    renderContent();
    expect(screen.getByTestId('spinner')).toBeTruthy();
    expect(screen.queryByTestId('wallet-details')).toBeNull();

    await expect(capturedPrepare?.()).resolves.toEqual({
      linkNetworkDeriveType: 'default',
    });

    expect(mockUpdateFocusedWallet).toHaveBeenCalledWith(
      expect.objectContaining({ num: 0, focusedWallet: 'hw-1' }),
    );
  });

  it('offers a retry when the popover could not be prepared', () => {
    mockPrepared = undefined;
    renderContent();

    fireEvent.click(screen.getByTestId('reward-account-popover-retry'));

    expect(mockRun).toHaveBeenCalledTimes(1);
  });

  it('swaps the account list for the wallets, nested ones included and the watchlist left out', async () => {
    const user = userEvent.setup();
    renderContent();

    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByTestId('reward-account-wallet-trigger'),
    );
    await user.keyboard('{Enter}');

    expect(screen.queryByTestId('wallet-details')).toBeNull();
    expect(screen.getByTestId('reward-account-wallet-hw-1')).toBeTruthy();
    expect(
      screen.getByTestId('reward-account-wallet-hw-1-hidden'),
    ).toBeTruthy();
    expect(screen.queryByTestId('reward-account-wallet-watching')).toBeNull();
    // Only the focused wallet carries the check.
    expect(
      screen
        .getByTestId('reward-account-wallet-hd-1')
        .querySelector('[data-testid="icon-CheckRadioSolid"]'),
    ).toBeTruthy();
    expect(screen.getAllByTestId('icon-CheckRadioSolid')).toHaveLength(1);

    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'global.back' }),
    );
    await user.keyboard(' ');
    expect(screen.getByTestId('wallet-details')).toBeTruthy();
    expect(mockUpdateFocusedWallet).not.toHaveBeenCalled();
  });

  it('selects the hidden wallet from its device group when names repeat', async () => {
    renderContent();
    fireEvent.click(screen.getByTestId('reward-account-wallet-trigger'));

    const classic = within(screen.getByRole('group', { name: 'Classic' }));
    const mini = within(screen.getByRole('group', { name: 'Mini' }));
    expect(classic.getByRole('button', { name: 'Hidden #1' })).toBe(
      screen.getByTestId('reward-account-wallet-hw-1-hidden'),
    );
    expect(mini.getByRole('button', { name: 'Mini' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(mini.getByRole('button', { name: 'Hidden #1' }));
    });

    expect(mockUpdateFocusedWallet).toHaveBeenCalledWith(
      expect.objectContaining({ num: 0, focusedWallet: 'hw-2-hidden' }),
    );
    expect(screen.getByTestId('wallet-details')).toBeTruthy();
    expect(
      screen.getByTestId('reward-account-wallet-trigger').textContent,
    ).toBe('Hidden #1');
  });

  it('moves the focus off the watchlist to the first wallet it lists', () => {
    mockFocusedWallet = 'watching';
    renderContent();

    expect(mockUpdateFocusedWallet).toHaveBeenCalledWith(
      expect.objectContaining({ num: 0, focusedWallet: 'hw-1' }),
    );
  });

  it('waits for the wallets before moving the focus', () => {
    mockFocusedWallet = 'watching';
    mockWalletsResult = undefined;
    renderContent();

    expect(mockUpdateFocusedWallet).not.toHaveBeenCalled();
    expect(screen.getByTestId('reward-account-wallet-trigger')).toBeTruthy();
  });

  it('shows no wallet row when there is no wallet to switch to', () => {
    mockWalletsResult = { wallets: [{ id: 'watching', name: 'Watchlist' }] };
    renderContent();

    expect(screen.queryByTestId('reward-account-wallet-trigger')).toBeNull();
    expect(screen.getByTestId('wallet-details')).toBeTruthy();
  });
});
