/** @jest-environment jsdom */
import type { ComponentProps, ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { TradeOrBuy } from '@onekeyhq/kit/src/views/Staking/components/TradeOrBuy';
import { EModalReceiveRoutes, EModalRoutes } from '@onekeyhq/shared/src/routes';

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
const mockReceivePush = jest.fn();
let mockReceiveDisabled = false;
let mockFocused = true;
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pushModal: mockReceivePush,
}));
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ isFocused: () => mockFocused }),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/WalletActions/WalletActionReceive',
  () => ({
    WalletActionReceive: ({
      customization,
      renderTrigger,
    }: {
      customization: { onPress: () => void };
      renderTrigger: (props: {
        disabled: boolean;
        onPress: () => void;
      }) => ReactNode;
    }) =>
      renderTrigger({
        disabled: mockReceiveDisabled,
        onPress: customization.onPress,
      }),
  }),
);

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }, values?: { amount?: string }) =>
      values?.amount ?? (id === 'global.trade' ? 'Trade' : id),
  }),
}));
jest.mock('@onekeyhq/components', () => ({
  Button: ({
    children,
    onPress,
    disabled,
  }: {
    children: ReactNode;
    onPress: () => void;
    disabled?: boolean;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {children}
    </button>
  ),
  XStack: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SizableText: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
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
      accountAddress: '0xverified',
      account: { indexedAccountId: 'indexed-a' },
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
jest.mock('@onekeyhq/kit/src/views/Staking/components/TradeOrBuy', () => {
  const actual = jest.requireActual<
    typeof import('@onekeyhq/kit/src/views/Staking/components/TradeOrBuy')
  >('@onekeyhq/kit/src/views/Staking/components/TradeOrBuy');
  return {
    TradeOrBuy: (args: ComponentProps<typeof actual.TradeOrBuy>) => {
      mockGuard = args.actionGuard;
      return <actual.TradeOrBuy {...args} />;
    },
  };
});
jest.mock(
  '@onekeyhq/kit/src/views/Home/components/HomeTokenListProvider/HomeTokenListProviderMirror',
  () => ({
    HomeTokenListProviderMirror: ({ children }: { children: ReactNode }) => (
      <>{children}</>
    ),
  }),
);
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({
    result: { isSupportSwap: true, isSupportCrossChain: false },
  }),
}));
jest.mock('@onekeyhq/kit/src/views/Staking/hooks/useHandleSwap', () => ({
  useHandleSwap: () => ({ handleSwap: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/accountSelector', () => ({
  useActiveAccount: () => ({
    activeAccount: { wallet: { id: 'wallet-a', type: 'hd' } },
  }),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  serviceSwap: { checkSupportSwap: jest.fn() },
}));
jest.mock(
  '@onekeyhq/kit/src/views/AssetDetails/pages/TokenDetails/ActionBuy',
  () => ({
    __esModule: true,
    default: () => <button type="button">Buy</button>,
  }),
);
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
  mockReceivePush.mockClear();
  mockReceiveDisabled = false;
  mockFocused = true;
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

it('opens the standard receive page locked to the funding account, network and exact token after owner verification', async () => {
  const verified = Promise.withResolvers<boolean>();
  const verifyCurrent = jest.fn(() => verified.promise);
  render(
    <EarnAddFunds
      {...props}
      ownerCapability={{ isCurrent: () => true, verifyCurrent }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '0.9 USDC' }));
  const receive = screen.getByRole('button', { name: 'global.receive' });
  fireEvent.click(receive);
  fireEvent.click(receive);
  expect(verifyCurrent).toHaveBeenCalledTimes(1);
  expect(mockReceivePush).not.toHaveBeenCalled();
  await act(async () => {
    verified.resolve(true);
    await verified.promise;
  });
  expect(mockReceivePush.mock.calls).toEqual([
    [
      EModalRoutes.ReceiveModal,
      {
        screen: EModalReceiveRoutes.ReceiveToken,
        params: {
          networkId: props.networkId,
          accountId: props.accountId,
          walletId: 'wallet-a',
          indexedAccountId: 'indexed-a',
          token: props.token,
          disableSelector: true,
          source: 'earn',
        },
      },
    ],
  ]);
});
it.each([
  'changed owner',
  'closed menu',
  'lost focus',
  'denied owner',
] as const)(
  'does not open receive across %s during external owner verification',
  async (reason) => {
    const verified = Promise.withResolvers<boolean>();
    const owner = {
      isCurrent: () => true,
      verifyCurrent: () => verified.promise,
    };
    const view = render(<EarnAddFunds {...props} ownerCapability={owner} />);
    const toggle = screen.getByRole('button', { name: '0.9 USDC' });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'global.receive' }));
    if (reason === 'changed owner') {
      mockVersion += 1;
      view.rerender(<EarnAddFunds {...props} ownerCapability={owner} />);
    }
    if (reason === 'closed menu') fireEvent.click(toggle);
    if (reason === 'lost focus') mockFocused = false;
    await act(async () => {
      verified.resolve(reason !== 'denied owner');
      await verified.promise;
    });
    expect(mockReceivePush).not.toHaveBeenCalled();
  },
);
it('retains the wallet Receive restriction while Trade remains accessible', () => {
  mockReceiveDisabled = true;
  render(<EarnAddFunds {...props} />);
  fireEvent.click(screen.getByRole('button', { name: '0.9 USDC' }));
  const receive = screen.getByRole('button', { name: 'global.receive' });
  expect(receive.hasAttribute('disabled')).toBe(true);
  fireEvent.click(receive);
  expect(mockReceivePush).not.toHaveBeenCalled();
  expect(
    screen.getByRole('button', { name: 'Trade' }).hasAttribute('disabled'),
  ).toBe(false);
});

it('keeps the existing standard Trade and Buy menu for callers without a Receive action', () => {
  render(
    <TradeOrBuy
      accountId={props.accountId}
      networkId={props.networkId}
      token={props.token}
    />,
  );
  expect(screen.getByRole('button', { name: 'Trade' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Buy' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'global.receive' })).toBeNull();
});
it('requires a contract for a non-native asset and accepts the network native token with no contract', async () => {
  const token = { ...props.token, address: '' };
  const view = render(<EarnAddFunds {...props} token={token} />);
  fireEvent.click(screen.getByRole('button', { name: '0.9 USDC' }));
  expect(
    screen
      .getByRole('button', { name: 'global.receive' })
      .hasAttribute('disabled'),
  ).toBe(true);
  view.rerender(
    <EarnAddFunds
      {...props}
      token={{ ...token, isNative: true, symbol: 'ETH' }}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '0.9 ETH' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'global.receive' }));
  });
  expect(mockReceivePush).toHaveBeenCalledWith(
    EModalRoutes.ReceiveModal,
    expect.objectContaining({
      params: expect.objectContaining({
        token: expect.objectContaining({
          symbol: 'ETH',
          isNative: true,
          address: '',
        }),
      }),
    }),
  );
});
