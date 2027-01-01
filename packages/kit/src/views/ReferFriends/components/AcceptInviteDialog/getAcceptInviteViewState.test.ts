import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';

import { getAcceptInviteViewState } from './getAcceptInviteViewState';

import type { IReferralCodeWalletInfo } from '../../hooks/useWalletBoundReferralCode/types';
import type {
  IWalletWithCheckedBindStatus,
  IWalletWithReferralBindStatus,
} from '../../hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus';

function walletInfo(id: string): IReferralCodeWalletInfo {
  return {
    wallet: { id, name: id } as IDBWallet,
    walletId: id,
    networkId: 'evm--1',
    accountId: `${id}--m/44'/60'/0'/0/0`,
    address: `0x${id}`,
    isBtcOnlyWallet: false,
  };
}

function wallet(
  id: string,
  status: IWalletWithCheckedBindStatus['status'],
): IWalletWithCheckedBindStatus {
  return {
    wallet: { id, name: id } as IDBWallet,
    walletInfo: walletInfo(id),
    isBound: status === 'bound',
    status,
  };
}

function noAddressWallet(id: string): IWalletWithReferralBindStatus {
  return {
    wallet: { id, name: id } as IDBWallet,
    isBound: false,
    status: 'noAddress',
  };
}

function ready(id: string) {
  return { kind: 'ready', walletId: id, walletInfo: walletInfo(id) };
}

function needsAddress(id: string) {
  return { kind: 'needsAddress', wallet: { id, name: id } };
}

const base = {
  validity: 'valid' as const,
  isWalletReadFailed: false,
  pickedWalletId: undefined,
  activeWalletId: undefined,
};

describe('getAcceptInviteViewState', () => {
  it('shows an invalid code before the wallets have loaded', () => {
    expect(
      getAcceptInviteViewState({
        ...base,
        validity: 'invalid',
        walletsWithStatus: undefined,
      }),
    ).toEqual({ kind: 'invalid' });
  });

  it('waits for both the code check and the wallets', () => {
    expect(
      getAcceptInviteViewState({
        ...base,
        validity: undefined,
        walletsWithStatus: [wallet('a', 'bindable')],
      }),
    ).toEqual({ kind: 'loading' });
    expect(
      getAcceptInviteViewState({ ...base, walletsWithStatus: undefined }),
    ).toEqual({ kind: 'loading' });
  });

  it('lets an unknown code check through to binding', () => {
    expect(
      getAcceptInviteViewState({
        ...base,
        validity: 'unknown',
        walletsWithStatus: [wallet('a', 'bindable')],
      }),
    ).toEqual(ready('a'));
  });

  // A Ledger with only Bitcoin can bind once its EVM address is added.
  it.each([
    {
      name: 'it is the only wallet',
      wallets: [noAddressWallet('ledger')],
      expected: needsAddress('ledger'),
    },
    {
      name: 'no other wallet can bind',
      wallets: [wallet('a', 'expired'), noAddressWallet('ledger')],
      expected: needsAddress('ledger'),
    },
    {
      name: 'it is the active wallet',
      wallets: [wallet('a', 'bindable'), noAddressWallet('ledger')],
      activeWalletId: 'ledger',
      expected: needsAddress('ledger'),
    },
    {
      name: 'another wallet can bind already',
      wallets: [noAddressWallet('ledger'), wallet('a', 'bindable')],
      expected: ready('a'),
    },
    {
      name: 'another status failed to load',
      wallets: [noAddressWallet('ledger'), wallet('a', 'unknown')],
      expected: { kind: 'statusUnavailable' },
    },
  ])(
    'handles a wallet without an EVM address when $name',
    ({ wallets, activeWalletId, expected }) => {
      expect(
        getAcceptInviteViewState({
          ...base,
          walletsWithStatus: wallets,
          activeWalletId,
        }),
      ).toEqual(expected);
    },
  );

  it('asks for a wallet when there is none', () => {
    expect(
      getAcceptInviteViewState({ ...base, walletsWithStatus: [] }),
    ).toEqual({ kind: 'noWallet' });
  });

  it.each([
    {
      name: 'every wallet is bound',
      wallets: [wallet('a', 'bound'), wallet('b', 'bound')],
      kind: 'allBound',
    },
    {
      name: 'a wallet is past the bind window',
      wallets: [wallet('a', 'bound'), wallet('b', 'expired')],
      kind: 'notApplicable',
    },
    {
      name: 'a status failed to load',
      wallets: [wallet('a', 'expired'), wallet('b', 'unknown')],
      kind: 'statusUnavailable',
    },
  ])('has nothing to bind when $name', ({ wallets, kind }) => {
    expect(
      getAcceptInviteViewState({ ...base, walletsWithStatus: wallets }),
    ).toEqual({ kind });
  });

  // OK-68797: a read failure must not read as "no wallet" or keep loading.
  it('offers a retry when the wallet list could not be read', () => {
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: undefined,
        isWalletReadFailed: true,
      }),
    ).toEqual({ kind: 'walletsUnavailable' });
  });

  it.each([
    { name: 'no other wallet', wallets: [] },
    { name: 'the others are bound', wallets: [wallet('a', 'bound')] },
    {
      name: 'the others are past the window',
      wallets: [wallet('a', 'expired')],
    },
  ])(
    'offers a retry when an account could not be read and $name',
    ({ wallets }) => {
      expect(
        getAcceptInviteViewState({
          ...base,
          walletsWithStatus: wallets,
          isWalletReadFailed: true,
        }),
      ).toEqual({ kind: 'walletsUnavailable' });
    },
  );

  it('still binds a readable wallet when another could not be read', () => {
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: [wallet('a', 'bound'), wallet('b', 'bindable')],
        isWalletReadFailed: true,
      }),
    ).toEqual(ready('b'));
  });

  // OK-68799: the ready state always carries the account to sign with.
  it("hands the selected wallet's account to the ready state", () => {
    const state = getAcceptInviteViewState({
      ...base,
      walletsWithStatus: [wallet('a', 'bindable'), wallet('b', 'bindable')],
      pickedWalletId: 'b',
    });
    expect(state.kind === 'ready' && state.walletInfo.walletId).toBe('b');
  });

  // OK-68806: switching wallets hands over the new account in the same
  // render, so the accept button never drops to disabled in between.
  it('switches the signing account together with the picked wallet', () => {
    const wallets = [wallet('a', 'bindable'), wallet('b', 'bindable')];
    const before = getAcceptInviteViewState({
      ...base,
      walletsWithStatus: wallets,
      pickedWalletId: 'a',
    });
    const after = getAcceptInviteViewState({
      ...base,
      walletsWithStatus: wallets,
      pickedWalletId: 'b',
    });
    expect(before).toEqual(ready('a'));
    expect(after).toEqual(ready('b'));
  });

  it('prefers the picked wallet, then the active one, then the first bindable', () => {
    const wallets = [
      wallet('bound', 'bound'),
      wallet('first', 'bindable'),
      wallet('active', 'bindable'),
      wallet('picked', 'bindable'),
    ];
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: wallets,
        pickedWalletId: 'picked',
        activeWalletId: 'active',
      }),
    ).toEqual(ready('picked'));
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: wallets,
        activeWalletId: 'active',
      }),
    ).toEqual(ready('active'));
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: wallets,
        activeWalletId: 'bound',
      }),
    ).toEqual(ready('first'));
  });

  it('drops a pick that can no longer bind', () => {
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: [wallet('picked', 'bound'), wallet('b', 'bindable')],
        pickedWalletId: 'picked',
      }),
    ).toEqual(ready('b'));
  });
});
