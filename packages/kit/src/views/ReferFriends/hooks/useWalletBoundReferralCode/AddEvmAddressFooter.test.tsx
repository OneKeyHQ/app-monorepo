/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IDialogFooterProps } from '@onekeyhq/components/src/composite/Dialog/type';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import { EHardwareVendor } from '@onekeyhq/shared/types/device';

import { AddEvmAddressFooter } from './AddEvmAddressFooter';

const mockCreateAddress = jest.fn();
const mockEnsureLedgerCoreAppsReady = jest.fn<Promise<unknown>, unknown[]>();

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

const mockPreventClose = jest.fn();

jest.mock('@onekeyhq/components', () => ({
  Dialog: {
    Footer: ({
      onConfirm,
      onConfirmText,
      confirmButtonProps,
    }: IDialogFooterProps) => (
      <button
        type="button"
        data-testid="confirm"
        data-loading={String(Boolean(confirmButtonProps?.loading))}
        onClick={() => {
          void onConfirm?.({ preventClose: mockPreventClose } as never);
        }}
      >
        {onConfirmText}
      </button>
    ),
  },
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
});

// Taps the action and resolves whether the dialog was told to re-read.
async function tapAction(wallet: IDBWallet) {
  const onCreated = jest.fn(async () => {});
  render(<AddEvmAddressFooter wallet={wallet} onCreated={onCreated} />);
  await act(async () => {
    fireEvent.click(screen.getByTestId('confirm'));
  });
  return onCreated.mock.calls.length > 0;
}

describe('AddEvmAddressFooter', () => {
  it.each([ledger, trezor])(
    'names the next step the same for every vendor ($name)',
    (wallet) => {
      render(<AddEvmAddressFooter wallet={wallet} onCreated={jest.fn()} />);
      expect(screen.getByTestId('confirm').textContent).toBe(
        'referral_add_eth_address__action',
      );
    },
  );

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

  it('keeps the progress until the dialog has re-read the list', async () => {
    let finishReading: () => void = () => {};
    const onCreated = () =>
      new Promise<void>((resolve) => {
        finishReading = resolve;
      });
    render(<AddEvmAddressFooter wallet={trezor} onCreated={onCreated} />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('confirm'));
    });
    expect(screen.getByTestId('confirm').dataset.loading).toBe('true');
    await act(async () => {
      finishReading();
    });
    expect(screen.getByTestId('confirm').dataset.loading).toBe('false');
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
      <AddEvmAddressFooter wallet={trezor} onCreated={onCreated} />,
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('confirm'));
      fireEvent.click(screen.getByTestId('confirm'));
    });
    // The dialog stays open and shows the progress on the button; a second tap
    // neither starts another flow nor ends the progress.
    expect(mockPreventClose).toHaveBeenCalledTimes(2);
    expect(mockCreateAddress).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('confirm').dataset.loading).toBe('true');
    unmount();
    expect(onCreated).not.toHaveBeenCalled();

    await act(async () => {
      finishCreate(created);
    });
    expect(onCreated).toHaveBeenCalledTimes(1);
  });
});
