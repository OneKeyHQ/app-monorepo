/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { NoEvmAddressHint } from './NoEvmAddressHint';

const mockCreateAddress = jest.fn();
const mockEnsureLedgerCoreAppsReady = jest.fn<Promise<unknown>, unknown[]>();
const mockRecordPendingWalletCreations = jest.fn<Promise<void>, unknown[]>();

jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceReferralCode: {
      recordPendingWalletCreations: (...args: unknown[]) =>
        mockRecordPendingWalletCreations(...args),
    },
  },
}));

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => ({
  SizableText: ({
    children,
    onPress,
    testID,
  }: {
    children?: ReactNode;
    onPress?: () => void;
    testID?: string;
  }) =>
    onPress ? (
      <button type="button" data-testid={testID} onClick={onPress}>
        {children}
      </button>
    ) : (
      <span>{children}</span>
    ),
  XStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: ({ children }: { children?: ReactNode }) => (
    <>{children}</>
  ),
}));

jest.mock(
  '@onekeyhq/kit/src/components/AccountSelector/hooks/useAccountSelectorCreateAddress',
  () => ({
    useAccountSelectorCreateAddress: () => ({
      createAddress: mockCreateAddress,
    }),
  }),
);

jest.mock(
  '@onekeyhq/kit/src/provider/Container/ThirdPartyHardwareUiStateContainer/LedgerInstallCoreAppsDialog',
  () => ({
    ensureLedgerCoreAppsReady: (...args: unknown[]) =>
      mockEnsureLedgerCoreAppsReady(...args),
  }),
);

const walletOf = (vendor: EHardwareVendor) =>
  ({
    id: `hw-${vendor}`,
    name: vendor,
    associatedDeviceInfo: { vendor },
  }) as unknown as IDBWallet;
const ledger = walletOf(EHardwareVendor.ledger);
const trezor = walletOf(EHardwareVendor.trezor);
const created = { accounts: [{ id: 'evm-account' }] };

beforeEach(() => {
  jest.clearAllMocks();
  mockCreateAddress.mockResolvedValue(created);
  mockEnsureLedgerCoreAppsReady.mockResolvedValue({ ok: true });
  mockRecordPendingWalletCreations.mockResolvedValue(undefined);
});

// Taps the action and resolves whether the dialog was told to re-read.
async function tapAction(wallet: IDBWallet) {
  const onCreated = jest.fn(async () => {});
  render(<NoEvmAddressHint wallet={wallet} onCreated={onCreated} />);
  await act(async () => {
    fireEvent.click(screen.getByTestId('referral-create-evm-address'));
  });
  return onCreated.mock.calls.length > 0;
}

describe('NoEvmAddressHint', () => {
  it.each([
    [
      'Install Ethereum App on Ledger',
      ledger,
      'referral_ledger_install_eth_app__action',
    ],
    ['Create address elsewhere', trezor, 'global.create_address'],
  ])('labels the action %s', (_case, wallet, label) => {
    render(<NoEvmAddressHint wallet={wallet} onCreated={jest.fn()} />);
    expect(screen.getByTestId('referral-create-evm-address').textContent).toBe(
      label,
    );
  });

  it('offers a Ledger its Ethereum app, then adds the first EVM address', async () => {
    await expect(tapAction(ledger)).resolves.toBe(true);
    // The install dialog says why the app is needed and that binding goes on.
    expect(mockEnsureLedgerCoreAppsReady).toHaveBeenCalledWith({
      walletId: 'hw-ledger',
      requiredApps: ['Ethereum'],
      title: 'referral_ledger_eth_app__title',
      description: 'referral_ledger_eth_app__desc',
      isActive: expect.any(Function),
    });
    expect(mockCreateAddress).toHaveBeenCalledWith({
      num: 0,
      account: {
        walletId: 'hw-ledger',
        networkId: 'evm--1',
        indexedAccountId: undefined,
        deriveType: 'default',
      },
    });
  });

  it('stops when the Ethereum app install is declined', async () => {
    mockEnsureLedgerCoreAppsReady.mockResolvedValue({
      ok: false,
      reason: 'installNotCompleted',
    });
    await expect(tapAction(ledger)).resolves.toBe(false);
    expect(mockCreateAddress).not.toHaveBeenCalled();
  });

  it('still creates when the Ledger app list cannot be read', async () => {
    mockEnsureLedgerCoreAppsReady.mockResolvedValue({
      ok: false,
      reason: 'probeFailed',
    });
    await expect(tapAction(ledger)).resolves.toBe(true);
  });

  it('goes straight to creating the address for other vendors', async () => {
    await expect(tapAction(trezor)).resolves.toBe(true);
    expect(mockEnsureLedgerCoreAppsReady).not.toHaveBeenCalled();
  });

  it.each([
    ['the create flow fails', () => Promise.reject(new Error('rejected'))],
    ['no account was created', async () => ({ accounts: [] })],
  ])('does not report back when %s', async (_case, result) => {
    mockCreateAddress.mockImplementation(result);
    await expect(tapAction(trezor)).resolves.toBe(false);
  });

  // The server gets the wallet's creation time before the dialog reads its
  // bind window again, so an old wallet cannot bind past it.
  it('reports the creation record before the list is re-read', async () => {
    const order: string[] = [];
    mockRecordPendingWalletCreations.mockImplementation(async () => {
      order.push('record');
    });
    const onCreated = jest.fn(async () => {
      order.push('refresh');
    });
    render(<NoEvmAddressHint wallet={trezor} onCreated={onCreated} />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('referral-create-evm-address'));
    });

    expect(mockRecordPendingWalletCreations).toHaveBeenCalledWith({
      walletId: 'hw-trezor',
    });
    expect(order).toEqual(['record', 'refresh']);
  });

  // Another wallet was picked while the address was being added: the dialog
  // still has to re-read the list, or this wallet keeps showing no address.
  it('reports the new address after another wallet was picked', async () => {
    let finishCreate: (value: typeof created) => void = () => {};
    mockCreateAddress.mockReturnValue(
      new Promise((resolve) => {
        finishCreate = resolve;
      }),
    );
    const onCreated = jest.fn(async () => {});
    const { unmount } = render(
      <NoEvmAddressHint wallet={trezor} onCreated={onCreated} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('referral-create-evm-address'));
    });
    unmount();
    expect(onCreated).not.toHaveBeenCalled();

    await act(async () => {
      finishCreate(created);
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it('still refreshes when the creation record cannot be sent', async () => {
    mockRecordPendingWalletCreations.mockRejectedValue(new Error('offline'));
    await expect(tapAction(trezor)).resolves.toBe(true);
  });
});
