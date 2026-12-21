import type { IInviteCodeValidity } from '@onekeyhq/shared/src/referralCode/type';

import type { IReferralCodeWalletInfo } from '../../hooks/useWalletBoundReferralCode/types';
import type {
  IWalletWithCheckedBindStatus,
  IWalletWithReferralBindStatus,
} from '../../hooks/useWalletBoundReferralCode/useFetchWalletsWithBoundStatus';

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
  // No wallet can bind as far as we know, but the wallet list or a wallet's
  // account could not be read, so one that can bind may be missing.
  | { kind: 'walletsUnavailable' }
  // Carries the account read with the list, so binding never waits on (or
  // fails in) a second read.
  | { kind: 'ready'; walletId: string; walletInfo: IReferralCodeWalletInfo };

export function getAcceptInviteViewState({
  validity,
  walletsWithStatus,
  isWalletReadFailed,
  pickedWalletId,
  activeWalletId,
}: {
  validity: IInviteCodeValidity | undefined;
  walletsWithStatus: IWalletWithReferralBindStatus[] | undefined;
  isWalletReadFailed: boolean;
  pickedWalletId: string | undefined;
  activeWalletId: string | undefined;
}): IAcceptInviteViewState {
  if (validity === 'invalid') {
    return { kind: 'invalid' };
  }
  // Held until the code check has answered too, so a dead code never shows
  // the accept button first.
  if (validity === undefined) {
    return { kind: 'loading' };
  }
  if (walletsWithStatus === undefined) {
    return isWalletReadFailed
      ? { kind: 'walletsUnavailable' }
      : { kind: 'loading' };
  }
  const bindable = walletsWithStatus.filter(
    (item): item is IWalletWithCheckedBindStatus => item.status === 'bindable',
  );
  if (bindable.length === 0) {
    if (walletsWithStatus.some((item) => item.status === 'unknown')) {
      return { kind: 'statusUnavailable' };
    }
    // Before "no wallet" or "all bound": the wallet left out may be one that
    // can bind.
    if (isWalletReadFailed) {
      return { kind: 'walletsUnavailable' };
    }
    if (walletsWithStatus.length === 0) {
      return { kind: 'noWallet' };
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
  return {
    kind: 'ready',
    walletId: selected.wallet.id,
    walletInfo: selected.walletInfo,
  };
}
