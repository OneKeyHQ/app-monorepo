import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';

import { getAcceptInviteViewState } from './getAcceptInviteViewState';

import type { IWalletWithReferralBindStatus } from '../../hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus';

function wallet(
  id: string,
  status: IWalletWithReferralBindStatus['status'],
): IWalletWithReferralBindStatus {
  return {
    wallet: { id, name: id } as IDBWallet,
    isBound: status === 'bound',
    status,
  };
}

const base = {
  validity: 'valid' as const,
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
    ).toEqual({ kind: 'ready', walletId: 'a' });
  });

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
    ).toEqual({ kind: 'ready', walletId: 'picked' });
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: wallets,
        activeWalletId: 'active',
      }),
    ).toEqual({ kind: 'ready', walletId: 'active' });
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: wallets,
        activeWalletId: 'bound',
      }),
    ).toEqual({ kind: 'ready', walletId: 'first' });
  });

  it('drops a pick that can no longer bind', () => {
    expect(
      getAcceptInviteViewState({
        ...base,
        walletsWithStatus: [wallet('picked', 'bound'), wallet('b', 'bindable')],
        pickedWalletId: 'picked',
      }),
    ).toEqual({ kind: 'ready', walletId: 'b' });
  });
});
