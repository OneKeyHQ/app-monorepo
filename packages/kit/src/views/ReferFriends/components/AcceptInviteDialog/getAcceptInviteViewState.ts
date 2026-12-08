import type { IInviteCodeValidity } from '@onekeyhq/shared/src/referralCode/type';

import type { IWalletWithReferralBindStatus } from '../../hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus';

export type IAcceptInviteViewState =
  | { kind: 'loading' }
  // The server says the code does not exist or its inviter is unavailable.
  | { kind: 'invalid' }
  | { kind: 'noWallet' }
  | { kind: 'allBound' }
  // No wallet can bind, and at least one is past the 14-day window.
  | { kind: 'notApplicable' }
  // No wallet can bind as far as we know, but some statuses failed to load.
  | { kind: 'statusUnavailable' }
  | { kind: 'ready'; walletId: string };

export function getAcceptInviteViewState({
  validity,
  walletsWithStatus,
  pickedWalletId,
  activeWalletId,
}: {
  validity: IInviteCodeValidity | undefined;
  walletsWithStatus: IWalletWithReferralBindStatus[] | undefined;
  pickedWalletId: string | undefined;
  activeWalletId: string | undefined;
}): IAcceptInviteViewState {
  if (validity === 'invalid') {
    return { kind: 'invalid' };
  }
  // Held until the code check has answered too, so a dead code never shows
  // the accept button first.
  if (validity === undefined || walletsWithStatus === undefined) {
    return { kind: 'loading' };
  }
  if (walletsWithStatus.length === 0) {
    return { kind: 'noWallet' };
  }
  const bindable = walletsWithStatus.filter(
    (item) => item.status === 'bindable',
  );
  if (bindable.length === 0) {
    if (walletsWithStatus.some((item) => item.status === 'unknown')) {
      return { kind: 'statusUnavailable' };
    }
    if (walletsWithStatus.every((item) => item.status === 'bound')) {
      return { kind: 'allBound' };
    }
    return { kind: 'notApplicable' };
  }
  // The wallet the user picked, else the active one, else the first that
  // can bind. A pick that stops being bindable after a refresh falls through.
  const selected =
    bindable.find((item) => item.wallet.id === pickedWalletId) ??
    bindable.find((item) => item.wallet.id === activeWalletId) ??
    bindable[0];
  return { kind: 'ready', walletId: selected.wallet.id };
}
