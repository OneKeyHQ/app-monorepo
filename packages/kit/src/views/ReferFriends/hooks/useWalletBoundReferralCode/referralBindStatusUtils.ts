import type {
  IWalletReferralBindListStatus,
  IWalletWithReferralBindStatus,
} from './useFetchWalletsWithBoundStatus';

export type IReferralBindDisplayStatus =
  | 'bind'
  | 'bound'
  | 'notApplicable'
  // A wallet that can never take a referral code (QR, watch-only, imported,
  // external, hidden hardware, TON mnemonic).
  | 'unsupported'
  // Third-party hardware that needs its first EVM address created first.
  | 'noAddress'
  | 'unknown';

type IReferralBindState = {
  isBound?: boolean;
  bindable?: boolean;
  bindWindowReason?: string;
};

export function isBindWindowExpiredError(
  error:
    | {
        message?: string;
        data?: { message?: string; messageId?: string };
      }
    | null
    | undefined,
): boolean {
  return (
    error?.data?.messageId === 'exceeded_bind_window' ||
    error?.data?.message === 'exceeded_bind_window' ||
    error?.message === 'exceeded_bind_window'
  );
}

export function canBindReferralCode(
  status: IReferralBindState | null | undefined,
): boolean {
  return Boolean(
    status &&
    !status.isBound &&
    status.bindable === true &&
    !hasExceededBindWindowReason(status),
  );
}

function hasExceededBindWindowReason(
  status: IReferralBindState | null | undefined,
): boolean {
  return status?.bindWindowReason === 'exceeded_bind_window';
}

export function isReferralBindNotApplicable(
  status: IReferralBindState | null | undefined,
): boolean {
  return Boolean(
    status && !status.isBound && hasExceededBindWindowReason(status),
  );
}

export function getReferralBindDisplayStatus(
  status: IReferralBindState | null | undefined,
): IReferralBindDisplayStatus {
  if (status?.isBound) {
    return 'bound';
  }
  if (isReferralBindNotApplicable(status)) {
    return 'notApplicable';
  }
  if (canBindReferralCode(status)) {
    return 'bind';
  }
  return 'unknown';
}

// Bound, past the bind window or of unknown status: listed but cannot be
// selected. A wallet without an EVM address can: the primary button adds it.
export function isSelectableToBind(status: IWalletReferralBindListStatus) {
  return status === 'bindable' || status === 'noAddress';
}

// The wallet a bind dialog starts on: the first preferred one that can bind or
// only needs an address, so another wallet is never bound in its place;
// otherwise the first that can bind, then the first that only needs an address.
export function findWalletToBind(
  wallets: IWalletWithReferralBindStatus[],
  preferredWalletIds: (string | undefined)[],
): IWalletWithReferralBindStatus | undefined {
  const selectable = wallets.filter((item) => isSelectableToBind(item.status));
  for (const walletId of preferredWalletIds) {
    const preferred = selectable.find((item) => item.wallet.id === walletId);
    if (preferred) return preferred;
  }
  return selectable.find((item) => item.status === 'bindable') ?? selectable[0];
}
