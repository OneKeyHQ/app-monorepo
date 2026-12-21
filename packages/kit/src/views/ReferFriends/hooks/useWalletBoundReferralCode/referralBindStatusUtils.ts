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
